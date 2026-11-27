import { useState } from "react";
import { useAccount, usePublicClient, useWriteContract } from "wagmi";
import { GOVERNOR, MULTISIG, USDC, VAULT, erc20Abi, governorAbi, multisigAbi, pactAbi, vaultAbi } from "../lib/contracts";
import { friendly } from "../lib/errors";

/**
 * Multi-step transactions with one status line. Each step waits for its receipt
 * before the next, so "approve then join" and "propose then vote" just work.
 */
export function useTx() {
  const { address } = useAccount();
  const client = usePublicClient();
  const { writeContractAsync } = useWriteContract();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function send(args: Parameters<typeof writeContractAsync>[0]) {
    if (!client) throw new Error("No connection to Base Sepolia.");
    const hash = await writeContractAsync(args);
    const r = await client.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error("The transaction reverted.");
    return r;
  }

  async function run(label: string, steps: (say: (s: string) => void) => Promise<string | void>) {
    setErr(null);
    setDone(null);
    setBusy(label);
    try {
      const msg = await steps(setBusy);
      setDone(msg || null);
    } catch (e) {
      setErr(friendly(e));
    } finally {
      setBusy(null);
    }
  }

  // ------------------------------------------------------------ the steps

  /** Approve USDC if needed, then stake into the pact. */
  const join = (pactId: bigint, index: number, stake: bigint) =>
    run("Checking your allowance…", async (say) => {
      if (!client || !address) throw new Error("Connect your wallet first.");
      const allowance = await client.readContract({ address: USDC, abi: erc20Abi, functionName: "allowance", args: [address, VAULT] });
      if (allowance < stake) {
        say("Approve the USDC in your wallet…");
        await send({ address: USDC, abi: erc20Abi, functionName: "approve", args: [VAULT, stake] });
      }
      say("Staking…");
      await send({ address: VAULT, abi: pactAbi, functionName: "joinPact", args: [pactId, BigInt(index)] });
      return "You're in.";
    });

  /** MockGovernor: one vote per proposal per address, so open a fresh one if needed. */
  const vote = () =>
    run("Voting…", async (say) => {
      if (!client || !address) throw new Error("Connect your wallet first.");
      let pid = await client.readContract({ address: GOVERNOR, abi: governorAbi, functionName: "proposalCount" });
      const voted = pid > 0n && (await client.readContract({ address: GOVERNOR, abi: governorAbi, functionName: "hasVoted", args: [pid, address] }));
      if (pid === 0n || voted) {
        say("Opening a fresh proposal…");
        await send({ address: GOVERNOR, abi: governorAbi, functionName: "propose", args: ["MeltDawn proposal"] });
        pid = await client.readContract({ address: GOVERNOR, abi: governorAbi, functionName: "proposalCount" });
        say("Voting…");
      }
      await send({ address: GOVERNOR, abi: governorAbi, functionName: "castVote", args: [pid, 1] });
      return "Vote cast. Reactive is relaying it to the vault; give it a minute.";
    });

  /** MockMultisig: approve the latest open transaction, or propose one first. */
  const sign = () =>
    run("Signing…", async (say) => {
      if (!client || !address) throw new Error("Connect your wallet first.");
      const isSigner = await client.readContract({ address: MULTISIG, abi: multisigAbi, functionName: "isSigner", args: [address] });
      if (!isSigner) throw new Error("This wallet isn't a signer on the bond's multisig. Deploy one with your signers (script 6) and set VITE_MULTISIG.");
      let tx = await client.readContract({ address: MULTISIG, abi: multisigAbi, functionName: "txCount" });
      let usable = false;
      if (tx > 0n) {
        const [mine, executed] = await Promise.all([
          client.readContract({ address: MULTISIG, abi: multisigAbi, functionName: "approvedBy", args: [tx, address] }),
          client.readContract({ address: MULTISIG, abi: multisigAbi, functionName: "executed", args: [tx] }),
        ]);
        usable = !mine && !executed;
      }
      if (!usable) {
        say("Proposing the transaction on the multisig…");
        await send({ address: MULTISIG, abi: multisigAbi, functionName: "propose", args: ["Release the grants funds"] });
        tx = await client.readContract({ address: MULTISIG, abi: multisigAbi, functionName: "txCount" });
        say("Signing…");
      }
      await send({ address: MULTISIG, abi: multisigAbi, functionName: "approve", args: [tx] });
      return "Signed. Reactive is relaying it to the vault; your seal appears in a minute.";
    });

  const closeOut = (commitmentId: bigint) =>
    run("Closing it out…", async () => {
      await send({ address: VAULT, abi: vaultAbi, functionName: "settle", args: [commitmentId] });
      return "Closed. Any refund is in the claim bar.";
    });

  return { busy, err, done, run, send, join, vote, sign, closeOut, address, client };
}

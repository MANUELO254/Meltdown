// Reads the pledge or pact from Base Sepolia, and signs Done as the referee.
import { createPublicClient, createWalletClient, http, parseAbi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { goalFromText, hashFromText, taskRef } from "./track.ts";

const env = (k: string) => (process.env[k] ?? "").trim();
const addr = (k: string) => {
  const v = env(k);
  return /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as `0x${string}`) : null;
};

export const VAULT = addr("VAULT");
export const PROOF_OF_DONE = addr("PROOF_OF_DONE");
export const DECLARATIONS = addr("DECLARATIONS");
export const PACT_DECLARATIONS = addr("PACT_DECLARATIONS");

const key = env("AGENT_PRIVATE_KEY");
export const account = /^0x[0-9a-fA-F]{64}$/.test(key) ? privateKeyToAccount(key as Hex) : null;

const transport = http(env("RPC_URL") || "https://sepolia.base.org");
export const pub = createPublicClient({ chain: baseSepolia, transport });
const wallet = account ? createWalletClient({ account, chain: baseSepolia, transport }) : null;

const vaultAbi = parseAbi([
  // only the first four fields of the commitment are read; the rest of the tuple is ignored
  "function commitments(uint256 id) view returns (address owner, uint8 status, uint8 milestonesTotal, uint8 milestonesHit)",
  "struct Terms { address token; uint128 stake; uint16 rateBps; uint16 capBps; uint32 period; uint64 deadline; uint32 grace; uint32 expiryDelay; }",
  "struct Pact { address creator; address cause; uint8 status; uint8 size; uint8 joined; uint8 doneCount; uint8 closedCount; uint128 pot; Terms terms; }",
  "function pact(uint256 pactId) view returns (Pact p, address[] members, uint256[] commitmentIds)",
]);
const declAbi = parseAbi([
  "struct Declaration { address doer; address watcher; bytes32 taskRef; bytes32 salt; uint64 declaredAt; string text; }",
  "function declarationOf(uint256 commitmentId) view returns (Declaration)",
]);
const pactDeclAbi = parseAbi([
  "struct Declaration { address creator; address referee; bytes32 salt; uint64 declaredAt; string text; }",
  "function declarationOf(uint256 pactId) view returns (Declaration)",
]);
const podAbi = parseAbi(["function attest(address doer, bytes32 taskRef)"]);

const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** Everything the referee needs to judge one person on one track. */
export type Subject = {
  kind: "solo" | "pact";
  id: bigint;
  doer: `0x${string}`;
  /** The fingerprint of the whole task: attesting it completes the commitment. */
  ref: `0x${string}`;
  trackHash: `0x${string}`;
  goal: string;
  /** Solo pledges get on-chain milestones per step; pacts only take the final step on-chain. */
  milestones: boolean;
  open: boolean;
  deadline?: number;
};

export async function soloSubject(id: bigint): Promise<Subject> {
  if (!VAULT || !DECLARATIONS) throw new Error("The referee isn’t configured for solo pledges (VAULT, DECLARATIONS).");
  const d = await pub.readContract({ address: DECLARATIONS, abi: declAbi, functionName: "declarationOf", args: [id] });
  if (!d.doer || /^0x0+$/.test(d.doer)) throw new Error(`Pledge ${id} has no declaration yet. Finish sealing it first.`);
  if (!account || !same(d.watcher, account.address)) throw new Error(`Pledge ${id} isn’t judged by this referee.`);
  const hash = hashFromText(d.text);
  if (!hash) throw new Error(`Pledge ${id} has no track.`);
  const [owner, status] = await pub.readContract({ address: VAULT, abi: vaultAbi, functionName: "commitments", args: [id] });
  if (!same(owner, d.doer)) throw new Error("That declaration doesn’t match the pledge’s owner.");
  return { kind: "solo", id, doer: d.doer, ref: d.taskRef, trackHash: hash, goal: goalFromText(d.text), milestones: true, open: status === 1 };
}

export async function pactSubject(id: bigint, member: `0x${string}`): Promise<Subject> {
  if (!VAULT || !PACT_DECLARATIONS) throw new Error("The referee isn’t configured for duels (VAULT, PACT_DECLARATIONS).");
  const d = await pub.readContract({ address: PACT_DECLARATIONS, abi: pactDeclAbi, functionName: "declarationOf", args: [id] });
  if (!d.creator || /^0x0+$/.test(d.creator)) throw new Error(`Duel ${id} has no declaration yet.`);
  if (!account || !same(d.referee, account.address)) throw new Error(`Duel ${id} isn’t judged by this referee.`);
  const hash = hashFromText(d.text);
  if (!hash) throw new Error(`Duel ${id} has no track.`);
  const [p, members, ids] = await pub.readContract({ address: VAULT, abi: vaultAbi, functionName: "pact", args: [id] });
  const k = members.findIndex((m) => same(m, member));
  if (k < 0) throw new Error("That address isn’t in this duel.");
  let open = false;
  if (ids[k] && ids[k] > 0n) {
    const [, status] = await pub.readContract({ address: VAULT, abi: vaultAbi, functionName: "commitments", args: [ids[k]] });
    open = status === 1;
  }
  return {
    kind: "pact",
    id,
    doer: members[k],
    ref: taskRef(members[k], d.text, d.salt),
    trackHash: hash,
    goal: goalFromText(d.text),
    milestones: false,
    open: open && p.status === 2,
    deadline: Number(p.terms.deadline),
  };
}

export async function pactMembers(id: bigint): Promise<`0x${string}`[]> {
  if (!VAULT) return [];
  const [, members] = await pub.readContract({ address: VAULT, abi: vaultAbi, functionName: "pact", args: [id] });
  return [...members];
}

// one transaction at a time, so nonces never collide
let queue: Promise<unknown> = Promise.resolve();

export function attest(doer: `0x${string}`, ref: `0x${string}`): Promise<`0x${string}`> {
  const job = queue.then(async () => {
    if (!wallet || !account || !PROOF_OF_DONE) throw new Error("The referee has no wallet (AGENT_PRIVATE_KEY) or PROOF_OF_DONE set.");
    const hash = await wallet.writeContract({ address: PROOF_OF_DONE, abi: podAbi, functionName: "attest", args: [doer, ref] });
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error("The Done transaction reverted.");
    return hash;
  });
  queue = job.catch(() => undefined);
  return job;
}

/** Each verdict is signed, so the log can't be quietly rewritten later. */
export async function sign(message: string): Promise<`0x${string}` | null> {
  return account ? account.signMessage({ message }) : null;
}

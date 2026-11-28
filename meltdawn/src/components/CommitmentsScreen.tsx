import { useEffect, useState } from "react";
import { useAccount, usePublicClient, useReadContract, useReadContracts, useWaitForTransactionReceipt, useWriteContract } from "wagmi";
import { DECLARATIONS, EXPLORER, GOVERNOR, USDC, VAULT, declarationsAbi, governorAbi, vaultAbi } from "../lib/contracts";
import { clearPending, loadPending, type Pending } from "../lib/declare";
import { useCommitments, useNow } from "../hooks/useCommitments";
import { cap, fmtUsdc, melted, nextStepAt, shortAddr, type Commitment } from "../lib/melt";
import { LavaLamp } from "./LavaLamp";
import { Odometer } from "./Odometer";
import { friendly } from "../lib/errors";
import { goalFromText, hashFromText } from "../lib/track";
import { TrackProof } from "./TrackProof";

export type Decl = { watcher: `0x${string}`; text: string; taskRef?: `0x${string}`; declaredAt?: number };

function Burning({ c, now, decl, pending }: { c: Commitment; now: bigint; decl?: Decl; pending?: Pending }) {
  const { address } = useAccount();
  const client = usePublicClient();
  const { writeContractAsync } = useWriteContract();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const { data: proposalCount } = useReadContract({
    address: GOVERNOR,
    abi: governorAbi,
    functionName: "proposalCount",
    query: { refetchInterval: 10000 },
  });
  const { data: alreadyVoted } = useReadContract({
    address: GOVERNOR,
    abi: governorAbi,
    functionName: "hasVoted",
    args: proposalCount && address ? [proposalCount, address] : undefined,
    query: { enabled: !!proposalCount && !!address, refetchInterval: 10000 },
  });

  const gone = melted(c, now);
  const atFloor = gone >= cap(c);
  const before = now < c.bleedStart;
  const expired = now >= c.expiry;
  const step = (c.stake * c.rateBps) / 10_000n;
  // _settle melts up to the expiry, never past it: mirror that exactly
  const refundIfClosed = c.stake - melted(c, c.expiry);
  const target = before ? c.bleedStart : nextStepAt(c, now);
  const caption = before ? "until the heat comes on" : `until the siphon pulls the next ${fmtUsdc(step)}`;

  async function run(label: string, fn: () => Promise<void>) {
    setErr(null);
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      setErr(friendly(e));
      setBusy(null);
    }
  }

  /** MockGovernor allows one vote per proposal per address. If the latest one
   *  already has our vote, open a fresh proposal first, then vote on it. */
  const vote = () =>
    run("Voting…", async () => {
      if (!client) throw new Error("No connection to Base Sepolia.");
      let pid = proposalCount ?? 0n;
      if (pid === 0n || alreadyVoted) {
        setBusy("Opening a fresh proposal…");
        const h = await writeContractAsync({ address: GOVERNOR, abi: governorAbi, functionName: "propose", args: ["MeltDawn proposal"] });
        await client.waitForTransactionReceipt({ hash: h });
        pid = await client.readContract({ address: GOVERNOR, abi: governorAbi, functionName: "proposalCount" });
        setBusy("Voting…");
      }
      const h2 = await writeContractAsync({ address: GOVERNOR, abi: governorAbi, functionName: "castVote", args: [pid, 1] });
      await client.waitForTransactionReceipt({ hash: h2 });
      setBusy("Vote cast. Reactive is relaying it; this card closes when the vault hears it.");
    });

  const closeOut = () =>
    run("Closing it out…", async () => {
      if (!client) throw new Error("No connection to Base Sepolia.");
      const h = await writeContractAsync({ address: VAULT, abi: vaultAbi, functionName: "settle", args: [c.id] });
      await client.waitForTransactionReceipt({ hash: h });
      setBusy("Closed. Your refund is in the claim bar above.");
    });

  const rawWords = decl?.text ?? pending?.text;
  const isTrack = !!decl && !!hashFromText(decl.text);
  const words = rawWords ? goalFromText(rawWords) : rawWords;
  const watcherOf = decl?.watcher ?? pending?.watcher;

  /** The pledge was sealed but its words never reached the Declarations contract. */
  const finishDeclare = () =>
    run("Telling your watcher…", async () => {
      if (!client || !pending || !DECLARATIONS) throw new Error("Nothing to finish here.");
      const h = await writeContractAsync({
        address: DECLARATIONS,
        abi: declarationsAbi,
        functionName: "declare",
        args: [c.id, pending.watcher, pending.salt, pending.text],
      });
      await client.waitForTransactionReceipt({ hash: h });
      if (address) clearPending(address, pending.id);
      setBusy("Done. Your watcher can see it now.");
    });

  const statusText = expired ? "Expired · needs closing" : before ? "Warming up" : atFloor ? "At the floor" : "Heating";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 30, alignItems: "flex-start" }}>
      <LavaLamp c={c} now={now} />

      <section style={{ flex: "1 1 400px", minWidth: 0, display: "flex", flexDirection: "column", gap: 22, paddingTop: 22 }}>
        <div className="rise" style={{ animationDelay: ".1s" }}>
          <div className="status">
            <i />
            {statusText}
          </div>
          {words ? (
            <h1 className="serif pledge-title" style={{ fontSize: words.length > 60 ? 32 : words.length > 30 ? 40 : 50 }}>
              “{words}”
            </h1>
          ) : (
            <h1 className="serif" style={{ margin: "14px 0 0", fontSize: 50, lineHeight: 1.05, fontWeight: 900, letterSpacing: "-.02em" }}>
              Vote on <em style={{ fontWeight: 500 }}>the proposal</em>
            </h1>
          )}
          {watcherOf && (
            <div className="muted" style={{ fontSize: 15, marginTop: 8 }}>
              {isTrack ? `Judged by the AI referee · ${shortAddr(watcherOf)}` : `Watched by ${shortAddr(watcherOf)}`}
            </div>
          )}
        </div>

        <div className="rise" style={{ animationDelay: ".18s", display: "flex", gap: 34, flexWrap: "wrap" }}>
          <div>
            <div className="big" style={{ color: "var(--accent)" }}>{fmtUsdc(c.stake - gone)}</div>
            <div className="muted" style={{ fontSize: 14, marginTop: 4 }}>still in the lamp</div>
          </div>
          <div>
            <div className="big" style={{ color: "#B8441A" }}>{fmtUsdc(gone)}</div>
            <div className="muted" style={{ fontSize: 14, marginTop: 4 }}>siphoned off</div>
          </div>
        </div>

        <div className="rise" style={{ animationDelay: ".26s" }}>
          {expired ? (
            <div className="odo" style={{ fontSize: 16, lineHeight: 1.5 }}>
              Past its expiry, so it can’t be saved now. Close it out and {fmtUsdc(refundIfClosed)} comes back to you.
            </div>
          ) : atFloor ? (
            <div className="odo" style={{ fontSize: 16, lineHeight: 1.5 }}>
              It has hit the floor. Nothing more can melt. {decl ? "Once your watcher confirms, the rest comes back." : "Vote to close it and take the rest back."}
            </div>
          ) : (
            <Odometer seconds={Number((target ?? now) - now)} caption={caption} />
          )}
        </div>

        {err && <div className="err">{err}</div>}

        {expired ? (
          <button className="cta rise" style={{ animationDelay: ".34s" }} disabled={!!busy} onClick={closeOut}>
            {busy ?? `Close it out · get ${fmtUsdc(refundIfClosed)} back`}
          </button>
        ) : isTrack ? (
          <div className="muted rise" style={{ fontSize: 15, lineHeight: 1.5 }}>
            Prove each step below. Every step the AI referee passes is written on-chain and slows the melt; the last one stops it.
          </div>
        ) : decl ? (
          <WaitingForWatcher watcher={decl.watcher} />
        ) : pending ? (
          <button className="cta rise" style={{ animationDelay: ".34s" }} disabled={!!busy} onClick={finishDeclare}>
            {busy ?? "Finish sealing: tell your watcher"}
          </button>
        ) : (
          <button className="cta rise" style={{ animationDelay: ".34s" }} disabled={!!busy} onClick={vote}>
            {busy ?? "Vote, and cut the heat"}
          </button>
        )}
      </section>
    </div>
    {isTrack && decl && <TrackProof c={c} decl={decl} now={now} />}
    </div>
  );
}

function WaitingForWatcher({ watcher }: { watcher: `0x${string}` }) {
  const url = `${location.origin}${location.pathname}?tab=watching`;
  const [copied, setCopied] = useState(false);
  return (
    <div className="waiting rise" style={{ animationDelay: ".34s" }}>
      <div>
        <div className="serif" style={{ fontSize: 22, fontWeight: 700 }}>Waiting for {shortAddr(watcher)}</div>
        <div className="muted" style={{ fontSize: 14, marginTop: 4 }}>
          Done it? Send your watcher this link. They connect their wallet and press “Yes, they did it”.
        </div>
      </div>
      <button
        className="ghost"
        onClick={() => {
          navigator.clipboard?.writeText(url).then(() => setCopied(true), () => setCopied(false));
          setTimeout(() => setCopied(false), 1600);
        }}
      >
        {copied ? "Copied" : "Copy the link"}
      </button>
    </div>
  );
}

function Receipt({ c, words }: { c: Commitment; words?: string }) {
  const done = c.status === 2;
  const label = done ? "DONE" : c.status === 3 ? "EXPIRED" : "CANCELLED";
  return (
    <div className="receipt rise">
      <div style={{ fontSize: 12, letterSpacing: ".12em", color: "var(--faint)" }}>RECEIPT · PLEDGE Nº {String(c.id).padStart(3, "0")}</div>
      {words && <div className="serif" style={{ fontSize: 17, fontStyle: "italic", margin: "8px 0 2px", fontFamily: "var(--serif)" }}>“{words}”</div>}
      <div className="row" style={{ marginTop: 10 }}>
        <span>Staked</span>
        <span>{fmtUsdc(c.stake)}</span>
      </div>
      <div className="row" style={{ color: "#B8441A" }}>
        <span>Melted</span>
        <span>−{fmtUsdc(c.meltedPaid)}</span>
      </div>
      <div className="row total">
        <span>Back to you</span>
        <span>{fmtUsdc(c.stake - c.meltedPaid)}</span>
      </div>
      <div className={`stampmark${done ? "" : " bad"}`} aria-label={label}>
        {label}
      </div>
    </div>
  );
}

export function CommitmentsScreen({ onCreate }: { onCreate: () => void }) {
  const { address } = useAccount();
  const now = useNow();
  const all = useCommitments();
  // pact commitments live on the Duel and Signer bond screens
  const open = all.open.filter((c) => c.pactId === 0n);
  const closed = all.closed.filter((c) => c.pactId === 0n);
  const isLoading = all.isLoading;

  // the words and watcher of free-text pledges
  const soloIds = [...open, ...closed].map((c) => c.id);
  const { data: decls } = useReadContracts({
    contracts: soloIds.map((id) => ({ address: DECLARATIONS as `0x${string}`, abi: declarationsAbi, functionName: "declarationOf" as const, args: [id] as const })),
    query: { enabled: !!DECLARATIONS && soloIds.length > 0, refetchInterval: 15000 },
  });
  const declOf = new Map<string, Decl>();
  decls?.forEach((r, i) => {
    if (r.status !== "success") return;
    const d = r.result as { doer: string; watcher: `0x${string}`; taskRef: `0x${string}`; declaredAt: bigint | number; text: string };
    if (d.doer && d.doer !== "0x0000000000000000000000000000000000000000")
      declOf.set(String(soloIds[i]), { watcher: d.watcher, text: d.text, taskRef: d.taskRef, declaredAt: Number(d.declaredAt) });
  });
  const pendings = loadPending(address);
  const pendingOf = (id: bigint) => (declOf.has(String(id)) ? undefined : pendings.find((p) => p.id === String(id)));

  const { data: claimable, refetch } = useReadContract({
    address: VAULT,
    abi: vaultAbi,
    functionName: "claimable",
    args: address ? [USDC, address] : undefined,
    query: { enabled: !!address, refetchInterval: 8000 },
  });
  const { writeContract, data: hash, isPending } = useWriteContract();
  const { isSuccess } = useWaitForTransactionReceipt({ hash });
  useEffect(() => {
    if (isSuccess) refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuccess]);

  if (!address) {
    return (
      <main style={{ maxWidth: 1060, textAlign: "center", paddingTop: 80 }}>
        <h1 className="serif" style={{ fontSize: 40 }}>Connect to see your pledges.</h1>
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 1060, display: "flex", flexDirection: "column", gap: 28, paddingTop: 8 }}>
      {claimable !== undefined && claimable > 0n && (
        <div className="claimbar rise">
          <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            <span className="muted" style={{ fontSize: 15 }}>Waiting for you</span>
            <span className="serif" style={{ fontSize: 40, fontWeight: 900, color: "var(--accent)" }}>{fmtUsdc(claimable)}</span>
          </div>
          <button
            className="cta"
            style={{ width: "auto", padding: "16px 32px", fontSize: 17 }}
            disabled={isPending}
            onClick={() => writeContract({ address: VAULT, abi: vaultAbi, functionName: "claim", args: [USDC] })}
          >
            {isPending ? "Claiming…" : "Claim it"}
          </button>
        </div>
      )}

      {isLoading && <div className="muted">Reading the vault…</div>}

      {open.map((c) => (
        <Burning key={String(c.id)} c={c} now={now} decl={declOf.get(String(c.id))} pending={pendingOf(c.id)} />
      ))}

      {!isLoading && open.length === 0 && (
        <section className="rise" style={{ textAlign: "center", padding: "60px 0 20px" }}>
          <h1 className="serif" style={{ fontSize: 46, fontWeight: 900, margin: 0 }}>
            Nothing is <em style={{ fontWeight: 500 }}>melting.</em>
          </h1>
          <p className="muted" style={{ fontSize: 17 }}>Every lamp is cold. Seal a pledge to light one.</p>
          <button className="cta" style={{ maxWidth: 320 }} onClick={onCreate}>
            Seal a pledge
          </button>
        </section>
      )}

      {closed.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: 20 }}>
          {closed.slice(0, 6).map((c) => (
            <Receipt key={String(c.id)} c={c} words={(() => { const t = declOf.get(String(c.id))?.text; return t ? goalFromText(t) : undefined; })()} />
          ))}
        </div>
      )}

      <a className="link" style={{ fontSize: 14 }} href={`${EXPLORER}/address/${VAULT}`} target="_blank" rel="noreferrer">
        See the vault on Basescan
      </a>
    </main>
  );
}

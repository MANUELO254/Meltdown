import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { DECLARATIONS, PROOF_OF_DONE, VAULT, declarationsAbi, proofOfDoneAbi, vaultAbi } from "../lib/contracts";
import { cap, countdown, fmtUsdc, melted, shortAddr, toCommitment, type Commitment } from "../lib/melt";
import { useNow } from "../hooks/useCommitments";
import { useTx } from "../hooks/useTx";

type Decl = { doer: `0x${string}`; watcher: `0x${string}`; taskRef: `0x${string}`; text: string; declaredAt: bigint };

/** The doer's seal on the letter: whole, dripping while their stake melts, or slumped. */
function DoerSeal({ state }: { state: "whole" | "melting" | "floor" | "done" | "lapsed" }) {
  if (state === "melting" || state === "floor" || state === "lapsed") {
    return (
      <div className={`waxmelt watch${state === "lapsed" ? " dry" : ""}`} aria-hidden="true">
        <div className="waxmelt-goo">
          <div className="waxblob" />
          <span className="waxrun" />
          {state === "melting" && <span className="waxdrop" />}
        </div>
      </div>
    );
  }
  return (
    <svg viewBox="0 0 120 120" width="74" height="74" aria-hidden="true" className={state === "done" ? "bond-seal" : ""} style={{ position: "relative", left: 0, top: 0, filter: "drop-shadow(0 5px 5px rgba(80,40,0,.3))" }}>
      <path d="M60 6C76 3 92 12 100 24C113 32 116 50 111 63C117 78 106 95 93 101C82 112 62 115 49 110C33 114 18 103 12 90C2 79 4 59 9 48C4 33 15 18 28 12C37 6 48 8 60 6Z" fill="url(#amberWax)" />
      <circle cx="60" cy="60" r="33" fill="none" stroke="rgba(60,30,0,.35)" strokeWidth="3" />
      <path d="M60 39A21 21 0 0 1 60 81A12 21 0 0 0 60 39Z" fill="rgba(60,30,0,.4)" transform="translate(1.5 1.5)" />
      <path d="M60 39A21 21 0 0 1 60 81A12 21 0 0 0 60 39Z" fill="#E3A24A" />
      <ellipse cx="44" cy="34" rx="14" ry="7" fill="rgba(255,255,255,.3)" transform="rotate(-30 44 34)" />
    </svg>
  );
}

export function WatchCard({ id, d, c, now, i }: { id: bigint; d: Decl; c: Commitment; now: bigint; i: number }) {
  const tx = useTx();
  const deadline = c.bleedStart; // presets use grace = one period; bleedStart is when melting begins
  const gone = melted(c, now);
  const open = c.status === 1;
  const expired = open && now >= c.expiry;

  const state = c.status === 2 ? "done" : c.status === 3 || expired ? "lapsed" : now < c.bleedStart ? "whole" : gone >= cap(c) ? "floor" : "melting";

  const line = {
    whole: `Nothing has melted. Melting starts in ${countdown(Number(deadline - now))}.`,
    melting: `${fmtUsdc(gone)} of their ${fmtUsdc(c.stake)} has melted so far, and it keeps going until you confirm or it reaches half.`,
    floor: `Half of their stake (${fmtUsdc(gone)}) has melted. Confirming still returns the rest.`,
    done: `You confirmed it. They got ${fmtUsdc(c.stake - c.meltedPaid)} back.`,
    lapsed: `Never confirmed. ${fmtUsdc(c.status === 3 ? c.meltedPaid : gone)} melted away.`,
  }[state];

  return (
    <article className="paper watch-card rise" style={{ animationDelay: `${0.08 * i}s`, rotate: `${i % 2 ? 0.6 : -0.6}deg` }}>
      <svg className="grain" style={{ opacity: 0.5 }} aria-hidden="true">
        <rect width="100%" height="100%" filter="url(#grain)" />
      </svg>
      <div className="watch-body">
        <div className="eyebrow" style={{ letterSpacing: ".14em" }}>
          PLEDGE Nº {String(id).padStart(3, "0")} · FROM {shortAddr(d.doer)} · {fmtUsdc(c.stake)} USDC AT STAKE
        </div>
        <blockquote className="serif watch-quote">“{d.text}”</blockquote>
        <div className="muted" style={{ fontSize: 15, lineHeight: 1.5 }}>{line}</div>

        {open && !expired && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 6 }}>
            {tx.err && <div className="err">{tx.err}</div>}
            {tx.done ? (
              <div className="okmsg">{tx.done}</div>
            ) : (
              <button
                className="cta"
                disabled={!!tx.busy}
                onClick={() =>
                  tx.run("Confirm in your wallet…", async () => {
                    await tx.send({ address: PROOF_OF_DONE, abi: proofOfDoneAbi, functionName: "attest", args: [d.doer, d.taskRef] });
                    return "Confirmed. Reactive is relaying it to the vault; this card updates within a minute.";
                  })
                }
              >
                {tx.busy ?? "Yes, they did it"}
              </button>
            )}
            <div className="muted" style={{ fontSize: 13 }}>If they didn’t, do nothing. Their stake melts on its own.</div>
          </div>
        )}
      </div>
      <div className="watch-seal">
        <DoerSeal state={state} />
        {state === "done" && <div className="stampmark" style={{ position: "static", marginTop: 10, animationDelay: ".2s" }}>DONE</div>}
      </div>
    </article>
  );
}

export function WatchingScreen() {
  const { address } = useAccount();
  const now = useNow();
  const on = !!DECLARATIONS;

  const { data: ids, isLoading } = useReadContract({
    address: DECLARATIONS as `0x${string}`,
    abi: declarationsAbi,
    functionName: "watching",
    args: address ? [address] : undefined,
    query: { enabled: on && !!address, refetchInterval: 10000 },
  });
  const list = [...(ids ?? [])].reverse(); // newest first

  const { data: decls } = useReadContracts({
    contracts: list.map((id) => ({ address: DECLARATIONS as `0x${string}`, abi: declarationsAbi, functionName: "declarationOf" as const, args: [id] as const })),
    query: { enabled: on && list.length > 0, refetchInterval: 10000 },
  });
  const { data: comms } = useReadContracts({
    contracts: list.map((id) => ({ address: VAULT, abi: vaultAbi, functionName: "commitments" as const, args: [id] as const })),
    query: { enabled: list.length > 0, refetchInterval: 8000 },
  });

  const rows = list
    .map((id, i) => {
      const dr = decls?.[i];
      const cr = comms?.[i];
      if (dr?.status !== "success" || cr?.status !== "success") return null;
      return { id, d: dr.result as unknown as Decl, c: toCommitment(id, cr.result as readonly unknown[]) };
    })
    .filter((r): r is { id: bigint; d: Decl; c: Commitment } => r !== null);

  const active = rows.filter((r) => r.c.status === 1);
  const past = rows.filter((r) => r.c.status !== 1);

  return (
    <main style={{ maxWidth: 820, display: "flex", flexDirection: "column", gap: 26, paddingTop: 4 }}>
      <div className="rise" style={{ textAlign: "center" }}>
        <h1 className="serif" style={{ margin: 0, fontSize: 50, fontWeight: 900, letterSpacing: "-.02em" }}>
          You’re the <em style={{ fontWeight: 500, color: "var(--accent)" }}>watcher.</em>
        </h1>
        <p className="muted" style={{ fontSize: 17, margin: "8px auto 0", maxWidth: 560 }}>
          These people put money on their word and named you to judge it. Only you can confirm, and only these exact words.
        </p>
      </div>

      {!on ? (
        <div className="err">Watching needs the Declarations contract. Deploy it (contracts repo, script 8) and set VITE_DECLARATIONS.</div>
      ) : !address ? (
        <div className="muted" style={{ textAlign: "center" }}>Connect the wallet you were named with.</div>
      ) : isLoading ? (
        <div className="muted" style={{ textAlign: "center" }}>Reading…</div>
      ) : rows.length === 0 && list.length === 0 ? (
        <div className="muted" style={{ textAlign: "center", fontSize: 16 }}>
          Nobody has named you as their watcher yet. When someone does, their pledge appears here.
        </div>
      ) : null}

      {active.map((r, i) => (
        <WatchCard key={String(r.id)} id={r.id} d={r.d} c={r.c} now={now} i={i} />
      ))}

      {past.length > 0 && (
        <>
          <div className="eyebrow" style={{ textAlign: "center", marginTop: 10 }}>PAST</div>
          {past.map((r, i) => (
            <WatchCard key={String(r.id)} id={r.id} d={r.d} c={r.c} now={now} i={i + active.length} />
          ))}
        </>
      )}
    </main>
  );
}

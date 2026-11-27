import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { useNow } from "../hooks/useCommitments";
import { usePacts, myIndex, type Member, type Pact } from "../hooks/usePacts";
import { useTx } from "../hooks/useTx";
import { MULTISIG } from "../lib/contracts";
import { countdown, fmtUsdc, melted, shortAddr } from "../lib/melt";
import { ClaimBar, FinishPactSetup, InviteLink, PactForm, PactPicker, RefereeWait } from "./PactKit";

type Mark = "empty" | "waiting" | "melting" | "signed" | "lapsed" | "refunded";

function markOf(m: Member, now: bigint): Mark {
  const c = m.commitment;
  if (!c) return "empty";
  if (c.status === 2) return "signed";
  if (c.status === 3) return "lapsed";
  if (c.status === 4) return "refunded";
  return now < c.bleedStart ? "waiting" : "melting";
}

const SIGS = [
  "M4 26 C14 6 22 36 32 20 S48 6 56 22 C62 32 70 12 80 16 S96 34 106 20 C114 10 124 28 136 22 S154 10 164 20 C172 28 186 18 204 22",
  "M6 22 C10 10 18 10 22 22 S30 34 40 18 C46 8 54 30 64 24 C78 14 82 30 96 20 S120 8 128 24 C134 32 146 16 160 20 S184 28 196 16",
  "M4 18 C20 34 26 4 40 20 C48 30 52 14 62 16 S78 30 92 18 C104 8 110 26 124 22 C134 20 142 10 150 22 S170 30 188 14",
];

function PlumSeal({ delay }: { delay: number }) {
  return (
    <svg viewBox="0 0 120 120" width="66" height="66" role="img" aria-label="Sealed" className="bond-seal" style={{ animationDelay: `${delay}s` }}>
      <path d="M60 6C76 3 92 12 100 24C113 32 116 50 111 63C117 78 106 95 93 101C82 112 62 115 49 110C33 114 18 103 12 90C2 79 4 59 9 48C4 33 15 18 28 12C37 6 48 8 60 6Z" fill="url(#plumWax)" />
      <circle cx="60" cy="60" r="33" fill="none" stroke="rgba(40,8,24,.38)" strokeWidth="3" />
      <circle cx="60" cy="60" r="33" fill="none" stroke="rgba(255,255,255,.28)" strokeWidth="1.4" transform="translate(-1.5 -1.5)" />
      <path d="M60 39A21 21 0 0 1 60 81A12 21 0 0 0 60 39Z" fill="rgba(40,8,24,.42)" transform="translate(1.5 1.5)" />
      <path d="M60 39A21 21 0 0 1 60 81A12 21 0 0 0 60 39Z" fill="#B85A8B" />
      <ellipse cx="44" cy="34" rx="14" ry="7" fill="rgba(255,255,255,.3)" transform="rotate(-30 44 34)" />
    </svg>
  );
}

function MeltingSeal({ dry }: { dry?: boolean }) {
  return (
    <div className={`waxmelt${dry ? " dry" : ""}`} aria-hidden="true">
      <div className="waxmelt-goo">
        <div className="waxblob" />
        <span className="waxrun" />
        {!dry && <span className="waxdrop" />}
      </div>
    </div>
  );
}

function Row({ m, i, now, you, refereed }: { m: Member; i: number; now: bigint; you: boolean; refereed: boolean }) {
  const k = markOf(m, now);
  const c = m.commitment;
  const lost = c ? melted(c, now) : 0n;
  const note = {
    empty: "hasn’t staked yet",
    waiting: refereed ? "staked · waiting for the referee" : "staked · waiting for the signature",
    melting: `${refereed ? "not confirmed" : "not signed"} · melting · −${fmtUsdc(lost)}`,
    signed: "",
    lapsed: `${refereed ? "never confirmed" : "never signed"} · −${fmtUsdc(lost)}`,
    refunded: "refunded",
  }[k];
  return (
    <div className="bond-row rise" style={{ animationDelay: `${0.1 + i * 0.08}s` }}>
      <div className="bond-name" style={{ color: k === "melting" || k === "lapsed" ? "#B8441A" : k === "empty" ? "var(--faint)" : "var(--ink)", fontWeight: you ? 700 : 600 }}>
        {you ? "You" : shortAddr(m.address)}
      </div>
      <div className="bond-sig">
        {k === "signed" ? (
          <svg viewBox="0 0 210 40" width="210" height="40" aria-hidden="true">
            <path d={SIGS[i % SIGS.length]} className="ink" fill="none" stroke="#2A3A5E" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ animationDelay: `${0.3 + i * 0.5}s` }} />
          </svg>
        ) : (
          <span className="bond-note" style={{ fontStyle: k === "melting" || k === "lapsed" ? "italic" : "normal" }}>{note}</span>
        )}
      </div>
      <div className="bond-slot">
        {k === "signed" ? <PlumSeal delay={1.2 + i * 0.5} /> : k === "melting" ? <MeltingSeal /> : k === "lapsed" ? <MeltingSeal dry /> : <div className={`slot-dash${k === "waiting" ? " pulse" : ""}`} />}
      </div>
    </div>
  );
}

export function BondView({ p, now }: { p: Pact; now: bigint }) {
  const { address } = useAccount();
  const tx = useTx();
  const mi = myIndex(p, address);
  const me = mi >= 0 ? p.members[mi] : null;
  const mc = me?.commitment ?? null;
  const forming = p.status === 1;
  const cancelled = p.status === 4;
  const bleed = p.terms.deadline + BigInt(p.terms.grace);

  const signed = p.members.filter((m) => m.commitment?.status === 2).length;
  const lateMelt = p.members.reduce((s, m) => s + (m.commitment && m.commitment.status !== 2 ? melted(m.commitment, now) : 0n), 0n);
  const each = signed > 0 ? lateMelt / BigInt(signed) : lateMelt;
  const anyMelting = p.members.some((m) => markOf(m, now) === "melting");

  let action: React.ReactNode = null;
  if (me && mi >= 0) {
    if (forming && !mc && now < p.terms.deadline) {
      action = (
        <button className="cta" disabled={!!tx.busy} onClick={() => tx.join(p.id, mi, p.terms.stake)}>
          {tx.busy ?? `Stake ${fmtUsdc(p.terms.stake)} to join`}
        </button>
      );
    } else if (forming && mc && now >= bleed) {
      action = (
        <button className="cta" disabled={!!tx.busy} onClick={() => tx.closeOut(mc.id)}>
          {tx.busy ?? "Not everyone joined · call it off"}
        </button>
      );
    } else if (mc && mc.status === 1 && now >= mc.expiry) {
      action = (
        <button className="cta" disabled={!!tx.busy} onClick={() => tx.closeOut(mc.id)}>
          {tx.busy ?? "Out of time · close it out"}
        </button>
      );
    } else if (mc && mc.status === 1 && !forming && p.decl) {
      action = <RefereeWait referee={p.decl.referee} who="you" />;
    } else if (mc && mc.status === 1 && !forming) {
      action = (
        <button className="cta" disabled={!!tx.busy} onClick={() => tx.sign()}>
          {tx.busy ?? "Sign on the multisig, press your seal"}
        </button>
      );
    }
  }

  return (
    <div className="bond-layout">
      <section className="paper bond-doc rise">
        <svg className="grain" style={{ opacity: 0.55 }} aria-hidden="true">
          <rect width="100%" height="100%" filter="url(#grain)" />
        </svg>
        <div style={{ position: "relative" }}>
          <div className="eyebrow" style={{ letterSpacing: ".16em" }}>
            SIGNER BOND Nº {String(p.id).padStart(3, "0")} · {p.size} SIGNERS · {fmtUsdc(p.terms.stake)} USDC EACH
          </div>
          <div className="serif" style={{ marginTop: 12, fontSize: p.decl && p.decl.text.length > 40 ? 28 : 34, lineHeight: 1.15, fontWeight: 700, overflowWrap: "anywhere" }}>
            {p.decl ? (
              <>
                Everyone <em style={{ fontWeight: 500 }}>{p.decl.text}</em>
              </>
            ) : (
              <>
                Everyone <em style={{ fontWeight: 500 }}>signs the multisig</em>
              </>
            )}
          </div>
          <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
            {p.decl ? `Judged by ${shortAddr(p.decl.referee)}, who isn’t in the bond.` : "Proved on-chain: each signature is the proof."}
          </div>
          <div className="muted" style={{ fontSize: 14, marginTop: 6 }}>
            {cancelled
              ? "Called off: not everyone joined in time. Every stake was refunded."
              : forming
                ? `Everyone must stake within ${countdown(Number(p.terms.deadline - now))}.`
                : now < bleed
                  ? `${p.decl ? "Get it done" : "Sign"} within ${countdown(Number(bleed - now))} and nothing melts.`
                  : p.decl
                    ? "Time is up. Unconfirmed seals are melting."
                    : "Signing time is up. Unsigned seals are melting."}
          </div>
        </div>
        <div style={{ position: "relative", marginTop: 18 }}>
          {p.members.map((m, i) => (
            <Row key={m.address} m={m} i={i} now={now} you={m.address.toLowerCase() === address?.toLowerCase()} refereed={!!p.decl} />
          ))}
        </div>
      </section>

      <aside className="bond-side rise" style={{ animationDelay: ".2s" }}>
        <div>
          <div className="serif" style={{ fontSize: 84, lineHeight: 0.9, fontWeight: 900, color: "var(--accent)", letterSpacing: "-.03em" }}>
            {signed}
            <span style={{ fontSize: 40, color: "var(--faint)", fontWeight: 500 }}> / {p.size}</span>
          </div>
          <div className="muted" style={{ fontSize: 15, marginTop: 6 }}>{p.decl ? "confirmed" : "seals pressed"}</div>
        </div>
        <div style={{ height: 1, background: "var(--line)" }} />
        <div>
          <div className="muted" style={{ fontSize: 15 }}>
            {signed > 0
              ? `What the late ones melt is split among those who ${p.decl ? "finished" : "signed"}.`
              : `Whatever melts goes to the first to ${p.decl ? "be confirmed" : "sign"}.`}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 10 }}>
            {anyMelting && (
              <div className="risers" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <span key={i} style={{ animationDelay: `${i * 0.85}s` }}>
                    <i style={{ animationDelay: `${i * 0.85}s` }} />
                  </span>
                ))}
              </div>
            )}
            <div className="serif" style={{ fontSize: 52, lineHeight: 1.05, fontWeight: 900, color: "var(--accent)" }}>
              +{fmtUsdc(each)} <span style={{ fontSize: 20, fontWeight: 500, fontStyle: "italic" }}>{signed > 1 ? "each" : ""}</span>
            </div>
          </div>
        </div>
        {tx.err && <div className="err">{tx.err}</div>}
        {tx.done && <div className="okmsg">{tx.done}</div>}
        {action}
        {!p.decl && p.creator.toLowerCase() === address?.toLowerCase() && <FinishPactSetup pactId={p.id} />}
        {forming && <InviteLink tab="bond" pactId={p.id} />}
        {!p.decl && <div className="muted" style={{ fontSize: 12 }}>Signatures happen on multisig {shortAddr(MULTISIG)}.</div>}
      </aside>
    </div>
  );
}

export function BondScreen({ initialPact }: { initialPact: bigint | null }) {
  const { address } = useAccount();
  const now = useNow();
  const { pacts, isLoading } = usePacts();
  const bonds = pacts.filter((p) => p.kind === "bond");
  const [sel, setSel] = useState<bigint | null>(initialPact);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (sel === null && !creating && bonds.length) setSel(bonds[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bonds.length]);

  const choose = (id: bigint | null) => {
    setSel(id);
    setCreating(id === null);
    const u = new URL(location.href);
    u.searchParams.set("tab", "bond");
    if (id === null) u.searchParams.delete("pact");
    else u.searchParams.set("pact", String(id));
    history.replaceState(null, "", u);
  };

  const current = bonds.find((b) => b.id === sel) ?? null;

  if (!address) {
    return (
      <main style={{ maxWidth: 1060, textAlign: "center", paddingTop: 80 }}>
        <h1 className="serif" style={{ fontSize: 40 }}>Connect to see your bonds.</h1>
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 1080, display: "flex", flexDirection: "column", alignItems: "center", gap: 20, paddingTop: 0 }}>
      <ClaimBar />
      <PactPicker label="BONDS" pacts={bonds} selected={creating ? null : sel} onSelect={choose} onNew={() => choose(null)} />
      {isLoading && !bonds.length ? (
        <div className="muted">Reading the vault…</div>
      ) : current && !creating ? (
        <BondView p={current} now={now} />
      ) : sel !== null && !creating && !current ? (
        <div className="muted" style={{ textAlign: "center" }}>
          Bond Nº {String(sel)} isn’t one of yours, or it’s still loading.
        </div>
      ) : (
        <PactForm kind="bond" onCreated={(id) => choose(id)} />
      )}
    </main>
  );
}



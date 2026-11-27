import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { useNow } from "../hooks/useCommitments";
import { usePacts, myIndex, type Member, type Pact } from "../hooks/usePacts";
import { useTx } from "../hooks/useTx";
import { cap, countdown, fmtUsdc, melted, shortAddr } from "../lib/melt";
import { ClaimBar, FinishPactSetup, InviteLink, PactForm, PactPicker, RefereeWait } from "./PactKit";

type Heat = "empty" | "warming" | "melting" | "floor" | "done" | "expired" | "cancelled";

function heatOf(m: Member, now: bigint): Heat {
  const c = m.commitment;
  if (!c) return "empty";
  if (c.status === 2) return "done";
  if (c.status === 3) return "expired";
  if (c.status === 4) return "cancelled";
  if (now < c.bleedStart) return "warming";
  return melted(c, now) >= cap(c) ? "floor" : "melting";
}
const lampOn = (h: Heat) => h === "warming" || h === "melting" || h === "floor";

// ------------------------------------------------------------------ the scene

const MOTES: [number, number, number, number, number][] = [
  [120, 40, 14, -10, 7], [150, 90, -12, 16, 9], [176, 60, 10, 12, 6], [104, 150, -8, -14, 11], [196, 170, 16, -8, 8], [140, 210, -10, 10, 10],
  [80, 230, 12, -12, 7.5], [220, 230, -14, -10, 9.5], [160, 130, 8, 14, 12], [132, 70, -6, 18, 8.5], [210, 110, 12, 10, 10.5], [96, 190, 10, -16, 9],
];
const SPARKS: [number, number, number, number][] = [
  [-38, -58, 2.6, 0], [26, -70, 3.1, -1.1], [-14, -84, 2.9, -2], [44, -48, 3.4, -0.6], [-52, -40, 2.7, -1.6],
];

function Lamp({ cx, on }: { cx: number; on: boolean }) {
  return (
    <div className={`lampgroup${on ? " on" : ""}`} style={{ left: cx - 75 }} aria-hidden="true">
      {on && (
        <>
          <div className="beam" />
          <div className="beam-motes">
            {MOTES.map((m, i) => (
              <span
                key={i}
                className="mote"
                style={{ left: m[0], top: m[1], width: i % 3 ? 2 : 3, height: i % 3 ? 2 : 3, "--mx": `${m[2]}px`, "--my": `${m[3]}px`, animationDuration: `${m[4]}s`, animationDelay: `${-i * 0.7}s` } as React.CSSProperties}
              />
            ))}
          </div>
        </>
      )}
      <span className="cable" />
      <span className="lampcap" />
      <div className="shade" />
      <div className={`rim${on ? " on" : ""}`}>{!on && <span className="ember" />}</div>
      <span className={`led${on ? " on" : ""}`} />
      <span className={`lamptag${on ? " on" : ""}`}>{on ? "ON" : "OFF"}</span>
    </div>
  );
}

function CoolIngot({ cx, label, dull }: { cx: number; label: string; dull?: boolean }) {
  return (
    <svg viewBox="0 0 160 80" width="160" height="80" aria-hidden="true" className={`ingot${dull ? " dull" : ""}`} style={{ left: cx - 80 }}>
      <polygon points="26,6 134,6 148,26 12,26" fill="url(#goldTop)" />
      <polygon points="12,26 148,26 158,70 2,70" fill="url(#goldFront)" />
      <polyline points="12,26 148,26" stroke="#FFF1C0" strokeWidth="1.5" fill="none" />
      <text x="80" y="57" textAnchor="middle" fontFamily="JetBrains Mono,monospace" fontSize="15" fontWeight="600" fill="rgba(255,238,190,.55)">{label}</text>
      <text x="80" y="56" textAnchor="middle" fontFamily="JetBrains Mono,monospace" fontSize="15" fontWeight="600" fill="rgba(110,70,10,.55)">{label}</text>
      {!dull && (
        <g clipPath="url(#ingotClip)">
          <rect x="-60" y="0" width="50" height="80" fill="url(#sheenGrad)" transform="skewX(-20)">
            <animate attributeName="x" values="-60;220;220" keyTimes="0;.5;1" dur="4s" repeatCount="indefinite" />
          </rect>
        </g>
      )}
    </svg>
  );
}

function MoltenIngot({ cx, side, floor }: { cx: number; side: "left" | "right"; floor: boolean }) {
  const pool = side === "right" ? { left: 0, width: 196, transformOrigin: "100% 50%" } : { left: 110, width: 160, transformOrigin: "0% 50%" };
  return (
    <>
      <div className="hotzone" style={{ left: cx - 130 }} aria-hidden="true">
        <div className="hot-goo">
          <div className="pool-molten" style={pool} />
          <div className="hot-body" />
          <span className="hot-run" style={{ left: 76, top: 62, width: 14, "--h": "52px", animationDuration: "5s" } as React.CSSProperties} />
          <span className="hot-run" style={{ left: 132, top: 64, width: 12, "--h": "46px", animationDuration: "6.5s", animationDelay: "1s" } as React.CSSProperties} />
          <span className="hot-run" style={{ left: 190, top: 60, width: 13, "--h": "54px", animationDuration: "5.5s", animationDelay: "2s" } as React.CSSProperties} />
        </div>
        <div className="hot-shimmer" />
      </div>
      {!floor && (
        <div aria-hidden="true" style={{ position: "absolute", left: cx + 5, top: 384, width: 0, height: 0 }}>
          {SPARKS.map((s, i) => (
            <span key={i} className="spark" style={{ "--sx": `${s[0]}px`, "--sy": `${s[1]}px`, animationDuration: `${s[2]}s`, animationDelay: `${s[3]}s` } as React.CSSProperties} />
          ))}
        </div>
      )}
    </>
  );
}

function Station({ cx, side, m, now }: { cx: number; side: "left" | "right"; m: Member; now: bigint }) {
  const h = heatOf(m, now);
  const c = m.commitment;
  const left = c ? c.stake - melted(c, now) : 0n;
  return (
    <>
      {lampOn(h) && <div className="wallglow" style={{ left: cx }} aria-hidden="true" />}
      <Lamp cx={cx} on={lampOn(h)} />
      {h === "empty" || h === "cancelled" ? (
        <div className="ghostingot" style={{ left: cx - 80 }}>{h === "empty" ? "no stake yet" : "refunded"}</div>
      ) : h === "melting" || h === "floor" ? (
        <MoltenIngot cx={cx} side={side} floor={h === "floor"} />
      ) : (
        <>
          {h === "warming" && <div className="warmglow" style={{ left: cx - 90 }} aria-hidden="true" />}
          <CoolIngot cx={cx} label={fmtUsdc(left)} dull={h === "expired"} />
        </>
      )}
    </>
  );
}

function HeatLamps({ a, b, now, crucible }: { a: Member; b: Member; now: bigint; crucible: bigint }) {
  return (
    <section className="stage rise" role="img" aria-label={`Duel. ${describe(a, now)} ${describe(b, now)} ${fmtUsdc(crucible)} has melted into the shared crucible.`}>
      <div className="tray-front" aria-hidden="true" />
      <div className="tray-top" aria-hidden="true" />
      <Station cx={230} side="left" m={a} now={now} />
      <Station cx={570} side="right" m={b} now={now} />
      <svg viewBox="0 0 110 84" width="110" height="84" aria-hidden="true" className="crucible">
        <path d="M7 16 C 9 46 16 76 55 78 C 94 76 101 46 103 16 Z" fill="#2E2836" />
        <path d="M7 16 C 9 46 16 76 55 78 C 70 77 80 72 87 62 C 70 68 30 64 18 40 Z" fill="#4A4258" />
        <ellipse cx="55" cy="16" rx="48" ry="11" fill="#5A5368" />
        {crucible > 0n ? (
          <>
            <ellipse cx="55" cy="17" rx="42" ry="8" fill="url(#molten)">
              <animate attributeName="rx" values="41;42.5;41" dur="3s" repeatCount="indefinite" />
            </ellipse>
            <ellipse cx="46" cy="15" rx="14" ry="2.6" fill="rgba(255,255,240,.8)">
              <animate attributeName="cx" values="40;62;40" dur="5s" repeatCount="indefinite" />
            </ellipse>
          </>
        ) : (
          <ellipse cx="55" cy="17" rx="42" ry="8" fill="#1E1A26" />
        )}
      </svg>
    </section>
  );
}

function describe(m: Member, now: bigint) {
  const h = heatOf(m, now);
  const who = shortAddr(m.address);
  return {
    empty: `${who} hasn't staked.`,
    warming: `${who}'s lamp is on but nothing has melted yet.`,
    melting: `${who}'s gold is melting.`,
    floor: `${who}'s gold has melted to the floor.`,
    done: `${who} switched their lamp off.`,
    expired: `${who} ran out of time.`,
    cancelled: `${who} was refunded.`,
  }[h];
}

// ------------------------------------------------------------------ the screen

export function DuelView({ p, now }: { p: Pact; now: bigint }) {
  const { address } = useAccount();
  const tx = useTx();
  const mi = myIndex(p, address);
  const meIdx = mi >= 0 ? mi : 0;
  const me = p.members[meIdx];
  const them = p.members[meIdx === 0 ? 1 : 0];
  const name = (m: Member) => (m.address.toLowerCase() === address?.toLowerCase() ? "You" : shortAddr(m.address));

  const hm = heatOf(me, now);
  const ht = heatOf(them, now);
  const crucible = p.members.reduce((s, m) => s + (m.commitment ? melted(m.commitment, now) : 0n), 0n);
  const bleed = p.terms.deadline + BigInt(p.terms.grace);
  const forming = p.status === 1;
  const cancelled = p.status === 4;

  let headline: React.ReactNode;
  if (cancelled) headline = <>Called <em>off.</em></>;
  else if (forming && hm === "empty") headline = mi >= 0 ? <>Stake to <em>light your lamp.</em></> : <>A duel between <em>others.</em></>;
  else if (forming) headline = <>Waiting for <em>{name(them)}</em> to stake.</>;
  else if (hm === "done" && ht === "done") headline = <>Both lamps <em>off.</em></>;
  else if (hm === "done") headline = <>You killed the heat <em>first.</em></>;
  else if (ht === "done") headline = <>{name(them)} killed the heat <em>first.</em></>;
  else if (hm === "expired" && ht === "expired") headline = <>Nobody <em>finished.</em></>;
  else if (hm === "warming" && ht === "warming") headline = <>The heat <em>is on.</em></>;
  else headline = <>Both of you are <em>melting.</em></>;

  const winner = p.members.find((m) => m.commitment?.status === 2);
  const crucibleNote = cancelled
    ? "Nothing melted. Every stake went back."
    : winner
      ? `goes to ${name(winner) === "You" ? "you" : name(winner)}`
      : p.decl
        ? "goes to whoever the referee confirms first"
        : "goes to whoever votes first";

  const mc = me.commitment;
  let action: React.ReactNode = null;
  if (mi >= 0) {
    if (forming && hm === "empty" && now < p.terms.deadline) {
      action = (
        <button className="cta" disabled={!!tx.busy} onClick={() => tx.join(p.id, meIdx, p.terms.stake)}>
          {tx.busy ?? `Stake ${fmtUsdc(p.terms.stake)} to ${p.creator.toLowerCase() === address?.toLowerCase() ? "light your lamp" : "accept"}`}
        </button>
      );
    } else if (forming && now >= bleed && mc) {
      action = (
        <button className="cta" disabled={!!tx.busy} onClick={() => tx.closeOut(mc.id)}>
          {tx.busy ?? "They never joined · call it off and get your stake back"}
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
        <button className="cta" disabled={!!tx.busy} onClick={() => tx.vote()}>
          {tx.busy ?? "Vote, and kill your lamp"}
        </button>
      );
    }
  }

  const sub =
    forming && now < p.terms.deadline
      ? `Both must stake within ${countdown(Number(p.terms.deadline - now))}, or it’s called off.`
      : !forming && !cancelled && (hm === "warming" || ht === "warming")
        ? `Melting starts in ${countdown(Number(bleed - now))}. Vote before then and you lose nothing.`
        : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, width: "100%" }}>
      <h1 className="serif duel-h">{headline}</h1>
      <div className="pact-goal">
        {p.decl ? (
          <>
            The race: whoever <b style={{ color: "var(--ink)" }}>{p.decl.text}</b> first · judged by {shortAddr(p.decl.referee)}
          </>
        ) : (
          <>The race: whoever votes on the proposal first · proved on-chain</>
        )}
      </div>
      {sub && <div className="muted" style={{ fontSize: 16 }}>{sub}</div>}

      <HeatLamps a={me} b={them} now={now} crucible={crucible} />

      <div className="duel-labels rise" style={{ animationDelay: ".2s" }}>
        {[me, them].map((m) => {
          const h = heatOf(m, now);
          const c = m.commitment;
          const lost = c ? melted(c, now) : 0n;
          const text = {
            empty: "hasn’t staked yet",
            warming: `lamp on · ${fmtUsdc(c?.stake ?? 0n)} still whole`,
            melting: `under heat · ${fmtUsdc(lost)} lost`,
            floor: `at the floor · ${fmtUsdc(lost)} lost`,
            done: `lamp off · ${fmtUsdc((c?.stake ?? 0n) - lost)} kept`,
            expired: `out of time · ${fmtUsdc(lost)} lost`,
            cancelled: "refunded",
          }[h];
          return (
            <div key={m.address} style={{ textAlign: "center", width: 300 }}>
              <div className="serif" style={{ fontSize: 24, fontWeight: 900 }}>{name(m)}</div>
              <div style={{ fontSize: 15, fontWeight: 600, color: lampOn(h) || h === "expired" ? "#B8441A" : "var(--accent)" }}>{text}</div>
            </div>
          );
        })}
      </div>

      <div className="crucible-pill rise" style={{ animationDelay: ".3s" }}>
        <span className="muted" style={{ fontSize: 15 }}>The crucible</span>
        <span className="serif" style={{ fontSize: 40, fontWeight: 900, color: "var(--accent)" }}>{fmtUsdc(crucible)}</span>
        <span className="muted" style={{ fontSize: 15 }}>{crucibleNote}</span>
      </div>

      <div style={{ width: "100%", maxWidth: 460, display: "flex", flexDirection: "column", gap: 12, marginTop: 14 }}>
        {tx.err && <div className="err">{tx.err}</div>}
        {tx.done && <div className="okmsg">{tx.done}</div>}
        {action}
        {!p.decl && p.creator.toLowerCase() === address?.toLowerCase() && <FinishPactSetup pactId={p.id} />}
        {forming && (them.commitment === null || me.commitment === null) && <InviteLink tab="duel" pactId={p.id} />}
      </div>
    </div>
  );
}

export function DuelScreen({ initialPact }: { initialPact: bigint | null }) {
  const { address } = useAccount();
  const now = useNow();
  const { pacts, isLoading } = usePacts();
  const duels = pacts.filter((p) => p.kind === "duel");
  const [sel, setSel] = useState<bigint | null>(initialPact);
  const [creating, setCreating] = useState(false);

  // default to the newest duel once they load
  useEffect(() => {
    if (sel === null && !creating && duels.length) setSel(duels[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duels.length]);

  const choose = (id: bigint | null) => {
    setSel(id);
    setCreating(id === null);
    const u = new URL(location.href);
    u.searchParams.set("tab", "duel");
    if (id === null) u.searchParams.delete("pact");
    else u.searchParams.set("pact", String(id));
    history.replaceState(null, "", u);
  };

  const current = duels.find((d) => d.id === sel) ?? null;

  if (!address) {
    return (
      <main style={{ maxWidth: 960, textAlign: "center", paddingTop: 80 }}>
        <h1 className="serif" style={{ fontSize: 40 }}>Connect to duel.</h1>
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 960, display: "flex", flexDirection: "column", alignItems: "center", gap: 18, paddingTop: 0 }}>
      <ClaimBar />
      <PactPicker label="DUELS" pacts={duels} selected={creating ? null : sel} onSelect={choose} onNew={() => choose(null)} />
      {isLoading && !duels.length ? (
        <div className="muted">Reading the vault…</div>
      ) : current && !creating ? (
        <DuelView p={current} now={now} />
      ) : sel !== null && !creating && !current ? (
        <div className="muted" style={{ textAlign: "center" }}>
          Duel Nº {String(sel)} isn’t one of yours, or it’s still loading.
        </div>
      ) : (
        <PactForm kind="duel" onCreated={(id) => choose(id)} />
      )}
    </main>
  );
}

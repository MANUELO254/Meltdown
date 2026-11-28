// Duels as a 16-bit race. Two to ten runners race the same track; the first the AI herald (or the
// chain) clears on the last step takes the pot.
import { useEffect, useRef, useState } from "react";
import { useAccount } from "wagmi";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNow } from "../hooks/useCommitments";
import { usePacts, myIndex, same, type Member, type Pact } from "../hooks/usePacts";
import { useTx } from "../hooks/useTx";
import { useReferee } from "../hooks/useReferee";
import { fmtUsdc, melted, shortAddr } from "../lib/melt";
import { fileToSubmission, pactLog, pactProgress, submitProof, type Entry } from "../lib/agent";
import { goalFromText, hashFromText, proofCode, taskRef } from "../lib/track";
import { PixelRace, type Phase, type Pulse, type Racer } from "../race/PixelRace";
import { look, raceColours } from "../race/sprite";
import { useTrack } from "./TrackProof";
import { ICON, Ico, KIND } from "./TrackPlanner";
import { hm, dayShort, when } from "./TrackMap";
import { ClaimBar, FinishPactSetup, InviteLink, PactForm, PactPicker, RefereeWait } from "./PactKit";

const p2 = (n: number) => String(Math.floor(n)).padStart(2, "0");
function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  if (s >= 86400) return `${Math.floor(s / 86400)}D${p2((s % 86400) / 3600)}H`;
  if (s >= 3600) return `${p2(s / 3600)}H${p2((s % 3600) / 60)}M`;
  return `${p2(s / 60)}:${p2(s % 60)}`;
}
const hudName = (a: string) => `0X${a.slice(2, 6).toUpperCase()}`;

/** The proof box for my next step in an AI-judged duel. */
function PactProof({ p, me, step, total, title, rule, kind, code, onResult }: {
  p: Pact; me: `0x${string}`; step: number; total: number; title: string; rule: string; kind: keyof typeof KIND; code: string; onResult: (e: Entry) => void;
}) {
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function send() {
    setErr(null);
    setBusy(true);
    try {
      const r = await submitProof({ kind: "pact", id: p.id, member: me, step, submission: { link: link.trim() || undefined, note: note.trim() || undefined, file: file ? await fileToSubmission(file) : undefined } });
      onResult(r.entry);
      if (r.entry.pass) {
        setLink("");
        setNote("");
        setFile(null);
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="serif" style={{ fontSize: 21, fontWeight: 700, lineHeight: 1.25 }}>
        Step {step} of {total}: {title}
      </div>
      <div style={{ fontSize: 14, lineHeight: 1.45, color: "#3A463D" }}>
        <span className="tk-label">PROOF THAT COUNTS · </span>
        {rule}
      </div>
      <div className={`tk-chip${KIND[kind].strong ? "" : " weak"}`} style={{ alignSelf: "flex-start" }}>
        <Ico d={ICON[kind]} size={14} />
        {KIND[kind].label}
      </div>
      <div className="tk-code">
        Put your code <b>{code}</b> anywhere in your proof. It shows the work is yours, not a rival’s.
      </div>
      <input className="tk-field" placeholder="A link the AI can open" value={link} onChange={(e) => setLink(e.target.value)} disabled={busy} />
      <label className="ghost tk-filebtn">
        <Ico d={ICON.file} size={14} /> {file ? file.name : "Attach a PDF, image or text file"}
        <input type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.txt,.md,.csv,application/pdf,image/*,text/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <textarea className="tk-field" rows={2} placeholder="A note for the herald (optional)" value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} />
      {err && <div className="err">{err}</div>}
      <button className="cta" style={{ fontSize: 15, padding: 14 }} disabled={busy || (!link.trim() && !file && !note.trim())} onClick={send}>
        {busy ? "The AI herald is checking…" : `Send proof for step ${step}`}
      </button>
    </div>
  );
}

export function RaceView({ p, now }: { p: Pact; now: bigint }) {
  const { address } = useAccount();
  const tx = useTx();
  const qc = useQueryClient();
  const { referee } = useReferee();
  const t = Number(now);
  const hash = p.decl ? hashFromText(p.decl.text) : null;
  const track = useTrack(hash);
  const aiPact = !!hash && !!p.decl;
  const N = track ? track.steps.length : 1;
  const goal = p.decl ? goalFromText(p.decl.text) : "votes on the proposal";

  const { data: prog } = useQuery({ queryKey: ["progress", String(p.id)], queryFn: () => pactProgress(p.id), enabled: aiPact, refetchInterval: 8000 });
  const logs = useQueries({
    queries: aiPact ? p.members.map((m) => ({ queryKey: ["log", "pact", String(p.id), m.address.toLowerCase()], queryFn: () => pactLog(p.id, m.address), refetchInterval: 10_000 })) : [],
  });

  const mi = myIndex(p, address);
  const bleed = p.terms.deadline + BigInt(p.terms.grace);
  const done = (m: Member) => m.commitment?.status === 2;
  const finishers = p.members.filter(done).sort((a, b) => Number((a.commitment?.closedAt ?? 0n) - (b.commitment?.closedAt ?? 0n)));
  const winner = finishers[0] ?? null;

  let phase: Phase = "race";
  if (p.status === 1 || p.status === 4) phase = "ready";
  else if (winner) phase = "finish";
  else if (now >= bleed) phase = "melting";

  const progressOf = (m: Member) => {
    if (done(m)) return N;
    const fromAgent = prog?.members.find((x) => same(x.address, m.address))?.passed ?? 0;
    return Math.min(fromAgent, N - 1);
  };

  // ---- the order on screen: me first, so I'm always P1 on the left
  const order = mi >= 0 ? [p.members[mi], ...p.members.filter((_, i) => i !== mi)] : p.members;
  const byProg = [...order].sort((a, b) => progressOf(b) - progressOf(a));
  const racers: Racer[] = order.map((m) => {
    const c = m.commitment;
    const lost = c ? melted(c, now) : 0n;
    const won = !!winner && same(winner.address, m.address);
    const isMe = same(m.address, address);
    const rankIdx = winner ? (done(m) ? finishers.indexOf(m) : -1) : byProg.indexOf(m);
    return {
      addr: m.address,
      label: isMe ? "YOU" : hudName(m.address),
      short: m.address.slice(2, 6).toUpperCase(),
      me: isMe,
      joined: !!c,
      progress: progressOf(m),
      won,
      frac: c && c.stake > 0n ? Number(c.stake - lost) / Number(c.stake) : 1,
      melting: !!c && c.status === 1 && now >= c.bleedStart,
      stakeText: !c ? "--" : won ? "WON" : fmtUsdc(c.stake - lost),
      rank: phase === "ready" ? "" : won ? "1ST" : rankIdx >= 0 ? String(rankIdx + 1) : "",
    };
  });

  // ---- one-shot moments: a step cleared, the start, time's up, the finish
  const [pulse, setPulse] = useState<Pulse | null>(null);
  const prev = useRef<{ phase: Phase; prog: number[] } | null>(null);
  const progKey = racers.map((r) => r.progress).join(",");
  useEffect(() => {
    const cur = { phase, prog: racers.map((r) => r.progress) };
    const before = prev.current;
    prev.current = cur;
    const key = Date.now();
    if (!before) {
      setPulse({ key, kind: phase === "race" ? "go" : phase === "melting" ? "spill" : phase === "finish" ? "finish" : "join" });
      return;
    }
    if (before.phase !== phase) {
      setPulse({ key, kind: phase === "race" ? "go" : phase === "melting" ? "spill" : phase === "finish" ? "finish" : "join" });
      return;
    }
    const who = cur.prog.findIndex((v, i) => v > (before.prog[i] ?? 0));
    if (who >= 0) {
      const r = racers[who];
      setPulse({ key, kind: "checkpoint", who, from: before.prog[who] ?? 0, line1: `${r.me ? "YOU" : r.label} CLEARED STEP ${cur.prog[who]}`, line2: aiPact ? "AI HERALD ✓" : "PROVED ON-CHAIN ✓" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, progKey]);

  const pot = p.members.reduce((acc, m) => acc + (m.commitment ? melted(m.commitment, now) : 0n), 0n);
  const timer =
    phase === "finish" ? "DONE" : phase === "melting" ? "MELT" : p.status === 4 ? "OFF" : t < Number(p.terms.deadline) ? clock(Number(p.terms.deadline) - t) : `G${clock(Number(bleed) - t)}`;
  const winnerIsMe = !!winner && same(winner.address, address);

  // ---- the herald's calls: every member's verdicts, newest first
  const calls: { at: number; text: string; pass: boolean }[] = [];
  logs.forEach((q, i) => {
    const m = p.members[i];
    const who = same(m.address, address) ? "You" : shortAddr(m.address);
    (q.data?.log ?? []).forEach((e) =>
      calls.push({ at: e.at, pass: e.pass, text: e.pass ? `${who} cleared step ${e.step}${e.chain?.what === "done" ? ": the final step, signed on-chain" : ""}.` : `${who} sent step ${e.step}: not yet. ${e.say}` }),
    );
  });
  if (winner) calls.push({ at: Number(winner.commitment?.closedAt ?? 0n), pass: true, text: `${same(winner.address, address) ? "You" : shortAddr(winner.address)} finished first. The pot is theirs.` });
  calls.sort((a, b) => b.at - a.at);

  // ---- my move
  const me = mi >= 0 ? p.members[mi] : null;
  const mc = me?.commitment ?? null;
  const myNext = me ? progressOf(me) : 0;
  const myLog = mi >= 0 && aiPact ? logs[mi]?.data?.log ?? [] : [];
  const lastMine = myLog.length ? myLog[myLog.length - 1] : null;
  const myCode = aiPact && me && p.decl ? proofCode(taskRef(me.address, p.decl.text, p.decl.salt)) : null;
  const forming = p.status === 1;

  let move: React.ReactNode = null;
  if (mi < 0) move = <div className="muted">You’re watching this race. Only the runners can stake or send proof.</div>;
  else if (p.status === 4) move = <div className="muted">Called off: not everyone staked in time. Every stake was refunded.</div>;
  else if (forming && !mc && now < bleed) {
    move = (
      <>
        <div className="serif" style={{ fontSize: 21, fontWeight: 700 }}>Stake to take your lane</div>
        <div className="muted" style={{ fontSize: 14, lineHeight: 1.5 }}>
          The race starts when every lane is full. If anyone hasn’t staked before the melt would begin, it’s called off and everyone is refunded.
        </div>
        <button className="cta" disabled={!!tx.busy} onClick={() => tx.join(p.id, mi, p.terms.stake)}>
          {tx.busy ?? `Stake ${fmtUsdc(p.terms.stake)} USDC`}
        </button>
      </>
    );
  } else if (forming && mc && now >= bleed) {
    move = (
      <button className="cta" disabled={!!tx.busy} onClick={() => tx.closeOut(mc.id)}>
        {tx.busy ?? "Not everyone joined · call it off and get your stake back"}
      </button>
    );
  } else if (forming) {
    move = (
      <>
        <div className="serif" style={{ fontSize: 21, fontWeight: 700 }}>Waiting for the last stake</div>
        <div className="muted" style={{ fontSize: 14, lineHeight: 1.5 }}>
          {p.members.filter((m) => !m.commitment).length} lane{p.members.filter((m) => !m.commitment).length === 1 ? "" : "s"} still empty. Send the invite.
        </div>
      </>
    );
  } else if (mc && mc.status === 1 && now >= mc.expiry) {
    move = (
      <button className="cta" disabled={!!tx.busy} onClick={() => tx.closeOut(mc.id)}>
        {tx.busy ?? "Out of time · close it out"}
      </button>
    );
  } else if (mc && mc.status === 2) {
    move = (
      <>
        <div className="serif" style={{ fontSize: 21, fontWeight: 700 }}>{winnerIsMe ? "You won the race" : "You finished"}</div>
        <div className="muted" style={{ fontSize: 14, lineHeight: 1.5 }}>
          {winnerIsMe ? "The pot is yours: claim it above. Anyone still running keeps melting, and what they melt now is shared with everyone who finishes." : "Your melt stopped. You share in what the runners still out there lose."}
        </div>
      </>
    );
  } else if (mc && mc.status === 1 && aiPact && track && myCode && me) {
    const s = track.steps[Math.min(myNext, N - 1)];
    move = (
      <>
        {lastMine && !lastMine.pass && (
          <div className="tk-chainline no" style={{ marginTop: 0 }}>
            <Ico d={ICON.warn} size={16} />
            <span>Step {lastMine.step}, not yet: {lastMine.say}</span>
          </div>
        )}
        <PactProof
          p={p}
          me={me.address}
          step={myNext + 1}
          total={N}
          title={s.title}
          rule={s.proof}
          kind={s.kind}
          code={myCode}
          onResult={() => {
            qc.invalidateQueries({ queryKey: ["progress", String(p.id)] });
            qc.invalidateQueries({ queryKey: ["log", "pact", String(p.id)] });
          }}
        />
      </>
    );
  } else if (mc && mc.status === 1 && p.decl && !aiPact) {
    move = <RefereeWait referee={p.decl.referee} who="you" />;
  } else if (mc && mc.status === 1) {
    move = (
      <button className="cta" disabled={!!tx.busy} onClick={() => tx.vote()}>
        {tx.busy ?? "Vote, and cross the line"}
      </button>
    );
  }

  const cols = raceColours(order.map((m) => m.address));
  const stepsList = track ? track.steps : [{ title: "Vote on the proposal", due: Number(p.terms.deadline), proof: "", kind: "link" as const, effort: 0 }];

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18, width: "100%" }}>
      <section style={{ textAlign: "center" }} className="rise">
        <div className="eyebrow" style={{ letterSpacing: ".2em" }}>
          {p.members.length === 2 ? "A DUEL" : `A RACE OF ${p.members.length}`} · DUEL Nº {String(p.id).padStart(3, "0")} · {fmtUsdc(p.terms.stake)} EACH ·{" "}
          {aiPact ? "JUDGED BY THE AI HERALD" : p.decl ? `JUDGED BY ${shortAddr(p.decl.referee)}` : "PROVED ON-CHAIN"}
        </div>
        <h1 className="serif duel-h" style={{ marginTop: 6 }}>
          Whoever <em>{goal}</em> first takes the pot.
        </h1>
        <div className="muted" style={{ fontSize: 15 }}>
          {phase === "ready"
            ? p.status === 4
              ? "Called off. Everyone was refunded."
              : `Everyone stakes by ${when(Number(p.terms.deadline))}, or it’s called off.`
            : phase === "race"
              ? t < Number(p.terms.deadline)
                ? `Deadline ${when(Number(p.terms.deadline))}. Uncleared stakes melt after that${p.terms.grace ? ` and a grace period` : ""}.`
                : `Past the deadline: melting starts at ${hm(Number(bleed))}.`
              : phase === "melting"
                ? "Time’s up: every uncleared stake is melting into the pot."
                : winnerIsMe
                  ? "You crossed the line first."
                  : `${winner ? shortAddr(winner.address) : "Someone"} crossed the line first.`}
        </div>
      </section>

      <PixelRace
        racers={racers}
        steps={N}
        phase={phase}
        timer={timer}
        timerTone={phase === "melting" ? "melt" : phase === "finish" ? "done" : "plain"}
        pot={phase === "finish" ? "TAKEN" : fmtUsdc(pot)}
        pulse={pulse}
        tag={`DUEL Nº ${String(p.id).padStart(3, "0")} · ${p.members.length === 2 ? "1P vs 2P" : `${p.members.length} PLAYERS`}`}
        aria={
          phase === "ready"
            ? "Runners waiting at the start line."
            : phase === "race"
              ? "The race is on."
              : phase === "melting"
                ? "Time is up. Coins spill from every runner who hasn't finished and fall into the pot."
                : `${winnerIsMe ? "You cross" : "A runner crosses"} the finish line first.`
        }
        finishTitle="FINISH!"
        finishSub={winnerIsMe ? "YOU TAKE THE POT" : `${winner ? hudName(winner.address) : ""} TAKES THE POT`}
      />

      <section className="rc-panels rise" style={{ animationDelay: ".1s" }}>
        <div className="rc-panel">
          <div className="tk-eyebrow" style={{ color: "var(--accent)" }}>THE SHARED TRACK</div>
          <div className="muted" style={{ fontSize: 13, marginTop: -6 }}>{aiPact ? "Drafted and judged by the AI herald" : "One step, proved on-chain"}</div>
          {stepsList.map((s, j) => (
            <div key={j} className="rc-steprow">
              <svg width="14" height="22" viewBox="0 0 5 9" shapeRendering="crispEdges" aria-hidden="true" style={{ flex: "none", color: myNext > j ? "#E7B84B" : "#C9BFA6" }}>
                <path d="M2 3h1v6h-1z" fill="#2A1F3D" />
                <path d="M1 0h3v1h1v2h-1v1h-3v-1h-1v-2h1z" fill="currentColor" />
              </svg>
              <span style={{ flex: 1 }}>
                <b>{j + 1}.</b> {s.title}
                {track && <span style={{ display: "block", fontSize: 12, color: "var(--faint)" }}>Due {dayShort(s.due)} · {hm(s.due)}</span>}
              </span>
              <span style={{ display: "flex", gap: 3 }}>
                {order
                  .map((m, oi) => ({ m, col: cols[oi] }))
                  .filter(({ m }) => m.commitment && progressOf(m) > j)
                  .map(({ m, col }) => (
                    <span key={m.address} title={shortAddr(m.address)} style={{ width: 10, height: 10, borderRadius: 3, background: look(m.address, col).body, boxShadow: "0 0 0 1.5px #2A1F3D" }} />
                  ))}
              </span>
            </div>
          ))}
        </div>
        <div className="rc-panel dark">
          <div className="rc-px" style={{ fontSize: 10, color: "#C9B6FF", letterSpacing: ".06em" }}>THE HERALD’S CALLS</div>
          {calls.length === 0 && <div style={{ fontSize: 14, color: "#B9AEE6" }}>{forming ? "The race starts when every lane is full." : "No proof sent yet. First to clear the track takes the pot."}</div>}
          {calls.slice(0, 6).map((c, i) => (
            <div key={i} className="rc-feedrow" style={{ opacity: Math.max(0.5, 1 - i * 0.12) }}>
              <span className="rc-feedt">{dayShort(c.at)} {hm(c.at)}</span>
              <span style={{ color: c.pass ? "#EDE8FF" : "#FFB59A" }}>{c.text}</span>
            </div>
          ))}
        </div>
        <div className="rc-panel">
          <div className="tk-eyebrow muted">YOUR MOVE</div>
          {tx.err && <div className="err">{tx.err}</div>}
          {tx.done && <div className="okmsg">{tx.done}</div>}
          {move}
          {p.creator.toLowerCase() === address?.toLowerCase() && <FinishPactSetup pactId={p.id} />}
          {forming && <InviteLink tab="duel" pactId={p.id} />}
          {aiPact && referee && p.decl && !same(p.decl.referee, referee) && (
            <div className="muted" style={{ fontSize: 12 }}>This duel names a different AI referee ({shortAddr(p.decl.referee)}) than the one this app is connected to.</div>
          )}
        </div>
      </section>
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
        <h1 className="serif" style={{ fontSize: 40 }}>Connect to race.</h1>
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 1100, display: "flex", flexDirection: "column", alignItems: "center", gap: 18, paddingTop: 0 }}>
      <ClaimBar />
      <PactPicker label="DUELS" pacts={duels} selected={creating ? null : sel} onSelect={choose} onNew={() => choose(null)} />
      {isLoading && !duels.length ? (
        <div className="muted">Reading the vault…</div>
      ) : current && !creating ? (
        <RaceView key={String(current.id)} p={current} now={now} />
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

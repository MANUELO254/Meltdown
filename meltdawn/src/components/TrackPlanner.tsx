// The AI referee drafts a track sized to the deadline; you edit it until you seal it.
import { useEffect, useState } from "react";
import { draft as askDraft, type Draft } from "../lib/agent";
import { MAX_STEPS, type ProofKind, type Step } from "../lib/track";
import type { Preset } from "../lib/presets";
import { TrackMap, span, when } from "./TrackMap";

export const ICON: Record<string, string> = {
  cal: "M3 4h10v9H3z M3 7h10 M6 2v3 M10 2v3",
  clock: "M2 8a6 6 0 1 0 12 0a6 6 0 1 0-12 0 M8 5v3l2 2",
  flag: "M4 14V2 M4 3h8l-2 3 2 3H4",
  shield: "M8 2l5 2v4c0 3-2.5 5-5 6-2.5-1-5-3-5-6V4z",
  warn: "M8 2l6.5 11h-13z M8 6v3.5 M8 11.2v.3",
  heat: "M8 14c-2.5 0-4-1.7-4-3.8 0-2.5 2.2-3.6 2.6-6.2 1.6 1 2.2 2.6 2 4 .7-.4 1.2-1 1.4-1.8 1.2 1 2 2.4 2 4 0 2.1-1.5 3.8-4 3.8z",
  users: "M5.5 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M2 13c0-2 1.6-3.5 3.5-3.5S9 11 9 13 M11 7a1.8 1.8 0 1 0 0-3.6 M10.5 9.6c1.9 0 3.5 1.4 3.5 3.4",
  link: "M7 9a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-.8.8 M9 7a3 3 0 0 0-4.2 0l-2 2a3 3 0 0 0 4.2 4.2l.8-.8",
  image: "M2 3h12v10H2z M2 11l3.5-3.5 3 3 2-2 3.5 3.5 M10.5 5.5a1 1 0 1 0 .01 0",
  file: "M4 2h5l3 3v9H4z M9 2v3h3",
  text: "M3 4h10 M3 7h10 M3 10h6",
  lock: "M4 7h8v7H4z M5.5 7V5a2.5 2.5 0 0 1 5 0v2",
  chain: "M6.5 9.5l3-3 M7 4.5l1.2-1.2a2.8 2.8 0 0 1 4 4L11 8.5 M9 11.5l-1.2 1.2a2.8 2.8 0 0 1-4-4L5 7.5",
};

export function Ico({ d, size = 16, color = "currentColor" }: { d: string; size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none" }}>
      <path d={d} />
    </svg>
  );
}

export const KIND: Record<ProofKind, { label: string; strong: boolean }> = {
  link: { label: "The AI opens and checks it", strong: true },
  file: { label: "The AI reads the file", strong: true },
  image: { label: "Image only, so easier to fake", strong: false },
  text: { label: "A written note, the weakest proof", strong: false },
};

export type PlannerValue = { steps: Step[]; level: Draft["verdict"]["level"]; draftedAt: number } | null;

export const toLocalInput = (t: number) => {
  const d = new Date(t * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** What happens on-chain when step i (0-based) passes. */
export function effectOf(i: number, n: number, preset: Preset, duel: boolean): string {
  if (duel) return i === n - 1 ? "On-chain: the first cleared here takes the pot" : "Checked by the AI herald, kept in the verdict log";
  if (i === n - 1) return "On-chain: passing it calls off the melt";
  const r = (preset.rateBps / 100) * ((n - 1 - i) / n);
  return `On-chain milestone: if late, melt drops to ${Math.round(r * 10) / 10}% ${preset.per}`;
}

export function TrackPlanner({
  goal,
  deadline,
  setDeadline,
  setGoal,
  preset,
  players,
  stakeLabel,
  locked,
  sealed,
  refereeOk,
  onChange,
}: {
  goal: string;
  deadline: number;
  setDeadline: (t: number) => void;
  setGoal: (g: string) => void;
  preset: Preset;
  players: number;
  stakeLabel: string;
  locked: boolean;
  sealed: boolean;
  refereeOk: boolean;
  onChange: (v: PlannerValue) => void;
}) {
  const duel = players > 1;
  const [notes, setNotes] = useState("");
  const [d, setD] = useState<Draft | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [animating, setAnimating] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);

  const late = steps.some((s) => s.due > deadline);
  const level: Draft["verdict"]["level"] | null = d ? (late ? "bad" : d.verdict.level === "bad" ? "tight" : d.verdict.level) : null;

  useEffect(() => {
    onChange(d && steps.length ? { steps, level: level ?? "tight", draftedAt: d.now } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps, level, d]);

  async function run() {
    setErr(null);
    setBusy(true);
    try {
      const r = await askDraft({ goal, notes, deadline, preset: { id: preset.id, name: preset.name, rate: preset.rate, per: preset.per }, players });
      setD(r);
      setSteps(r.steps);
      setAnimating(true);
      setTimeout(() => setAnimating(false), 2600);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const edit = (i: number, patch: Partial<Step>) => setSteps((ss) => ss.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const remove = (i: number) => setSteps((ss) => ss.filter((_, k) => k !== i));
  const add = () =>
    setSteps((ss) => {
      const prev = ss.length ? ss[ss.length - 1].due : Math.floor(Date.now() / 1000);
      const due = Math.min(deadline - 60, prev + Math.max(60, Math.floor((deadline - prev) / 2)));
      return [...ss, { title: "Another step", proof: "Describe exactly what will count as proof.", kind: "link", due, effort: 1 }];
    });

  const now = d?.now ?? Math.floor(Date.now() / 1000);
  const empty = !d;
  const graceLabel = preset.grace ? `+ ${span(preset.grace)} grace` : "no grace";
  const VC = { ok: ["#2E7D4F", "#DCEFE3", "#1F5A39"], tight: ["#C98A1E", "#F8EBCB", "#6E4A0E"], bad: ["#B8441A", "#FBE1D3", "#7E2C0F"] } as const;
  const vc = VC[level ?? "ok"];
  const quick = [
    { label: "10 min", sec: 600 },
    { label: "1 hour", sec: 3600 },
    { label: "6 hours", sec: 6 * 3600 },
    { label: "3 days", sec: 3 * 86400 },
    { label: "2 weeks", sec: 14 * 86400 },
  ];

  return (
    <section className={`tk-card rise${sealed ? " sealed" : ""}`}>
      <div className="tk-head">
        <div>
          <div className="tk-eyebrow">
            {empty ? (duel ? "THE SHARED TRACK · NOT DRAFTED YET" : "YOUR TRACK · NOT DRAFTED YET") : `${duel ? "THE SHARED TRACK" : "YOUR TRACK"} · ${sealed ? "SEALED" : busy ? "DRAFTING" : `DRAFTED BY THE ${duel ? "AI HERALD" : "AI REFEREE"}`}`}
          </div>
          <div className="serif tk-title">
            {empty ? "The AI fits your steps between now and the deadline" : `${steps.length} checkpoint${steps.length === 1 ? "" : "s"} before ${when(deadline)}`}
          </div>
          <div className="muted" style={{ fontSize: 14, marginTop: 4 }}>
            {empty
              ? "It reads your goal, your notes and the heat, then sizes the steps to the time you have."
              : duel
                ? "Everyone races these exact steps. The first the herald clears on the last step takes the pot."
                : "Each step names the proof that counts, so “done” is never up for debate later."}
          </div>
        </div>
        {level && !sealed && (
          <div className="tk-verdict" style={{ background: vc[1], color: vc[2] }}>
            <span style={{ background: vc[0], boxShadow: `0 0 0 4px ${vc[0]}33` }} />
            <span>
              <b style={{ fontSize: 16 }}>{late ? "Won’t fit" : d!.verdict.head}</b>
              <br />
              <span style={{ fontSize: 13 }}>{late ? "A step lands after the deadline" : d!.verdict.sub}</span>
            </span>
          </div>
        )}
      </div>

      {!sealed && (
        <div className="tk-inputs">
          <label className="field" style={{ flex: "1 1 320px" }}>
            <span>Notes for the planner (optional)</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="About 3,000 words. My notes for 3.1 are already done." disabled={locked || busy} maxLength={600} />
          </label>
          <div className="field" style={{ flex: "1 1 320px" }}>
            <span>Deadline</span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              {quick.map((q) => (
                <button key={q.label} type="button" className="chipsm" disabled={locked || busy} onClick={() => setDeadline(Math.floor(Date.now() / 1000) + q.sec)}>
                  {q.label}
                </button>
              ))}
              <input
                type="datetime-local"
                className="tk-date"
                value={toLocalInput(deadline)}
                disabled={locked || busy}
                onChange={(e) => {
                  const t = Math.floor(new Date(e.target.value).getTime() / 1000);
                  if (Number.isFinite(t)) setDeadline(t);
                }}
              />
            </div>
          </div>
        </div>
      )}

      <div style={{ marginTop: 12 }}>
        <TrackMap
          start={now}
          deadline={deadline}
          steps={steps.map((s) => ({ due: s.due, state: s.due > deadline ? "late" : "plan" }))}
          graceText={graceLabel}
          iceText={stakeLabel}
          iceSub={`then ${preset.rate} ${preset.per}`}
          drafting={animating}
          empty={empty}
          label={empty ? "An empty track from now to the deadline." : `A track of ${steps.length} dated checkpoints before the deadline.`}
        />
      </div>

      {d && d.why.length > 0 && (
        <div className="tk-why">
          <div className="tk-eyebrow muted">HOW IT SIZED YOUR TRACK</div>
          <div className="tk-whygrid">
            {[...d.why, ...(duel ? [{ icon: "users", text: `One track for all ${players} of you, so nobody gets an easier one` }] : [])].map((w, i) => (
              <div key={i} className={`tk-whyitem${w.icon === "warn" ? " warn" : ""}${animating ? " tk-fade" : ""}`} style={animating ? { animationDelay: `${0.2 + i * 0.4}s` } : undefined}>
                <Ico d={ICON[w.icon] ?? ICON.flag} size={18} color={w.icon === "warn" ? "#B8441A" : "var(--accent)"} />
                <span>{w.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {level === "bad" && !sealed && (
        <div className="tk-fix">
          <div style={{ flex: "1 1 280px" }}>
            <b>This won’t fit before the deadline.</b> Your stake would start melting before you finish. Pick one:
          </div>
          {d?.fixes?.deadline && (
            <button type="button" className="tk-fixbtn" disabled={locked} onClick={() => setDeadline(d.fixes!.deadline!)}>
              Move the deadline to {when(d.fixes.deadline)}
            </button>
          )}
          {d?.fixes?.goal && (
            <button type="button" className="tk-fixbtn ghosty" disabled={locked} onClick={() => setGoal(d.fixes!.goal!)}>
              Shrink the goal: “{d.fixes.goal}”
            </button>
          )}
          <span className="muted" style={{ fontSize: 13 }}>Then draft again.</span>
        </div>
      )}

      {steps.length > 0 && (
        <div className="tk-cards">
          {steps.map((s, i) => {
            const isLate = s.due > deadline;
            const k = KIND[s.kind];
            const open = editing === i && !sealed && !locked;
            return (
              <div key={i} className={`tk-step${isLate ? " late" : ""}${animating ? " rise" : ""}`} style={animating ? { animationDelay: `${0.5 + i * 0.25}s` } : undefined}>
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <span className="tk-badge" style={{ background: isLate ? "#B8441A" : "var(--accent)" }}>{i + 1}</span>
                  {open ? (
                    <input className="tk-edit serif" value={s.title} maxLength={60} onChange={(e) => edit(i, { title: e.target.value })} />
                  ) : (
                    <span className="serif tk-steptitle">{s.title}</span>
                  )}
                  {sealed && <Ico d={ICON.lock} color="#8C8577" />}
                </div>
                <div className="tk-due" style={{ color: isLate ? "#B8441A" : "var(--accent-deep)" }}>
                  {open ? (
                    <input type="datetime-local" className="tk-date" value={toLocalInput(s.due)} onChange={(e) => edit(i, { due: Math.floor(new Date(e.target.value).getTime() / 1000) })} />
                  ) : isLate ? (
                    `Lands ${when(s.due)}, ${span(s.due - deadline)} after the deadline`
                  ) : (
                    `Due ${when(s.due)}`
                  )}
                </div>
                <div style={{ fontSize: 14, lineHeight: 1.45, color: "#3A463D" }}>
                  <span className="tk-label">PROOF · </span>
                  {open ? (
                    <textarea className="tk-edit" rows={2} maxLength={200} value={s.proof} onChange={(e) => edit(i, { proof: e.target.value })} />
                  ) : (
                    s.proof
                  )}
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", marginTop: "auto" }}>
                  {open ? (
                    <select className="tk-kind" value={s.kind} onChange={(e) => edit(i, { kind: e.target.value as ProofKind })}>
                      <option value="link">A link the AI opens</option>
                      <option value="file">A file (PDF, text)</option>
                      <option value="image">A photo or screenshot</option>
                      <option value="text">A written note</option>
                    </select>
                  ) : (
                    <span className={`tk-chip${k.strong ? "" : " weak"}`}>
                      <Ico d={ICON[s.kind]} size={14} />
                      {k.label}
                    </span>
                  )}
                  <span style={{ fontSize: 12, color: "#8C8577" }}>≈ {s.effort} h of work</span>
                </div>
                <div className={`tk-effect${isLate ? " late" : ""}`}>
                  <Ico d={ICON.chain} size={14} />
                  {effectOf(i, steps.length, preset, duel)}
                </div>
                {!sealed && !locked && (
                  <div className="tk-editrow">
                    <button type="button" onClick={() => setEditing(open ? null : i)}>{open ? "Done editing" : "Edit"}</button>
                    {steps.length > 1 && (
                      <button type="button" className="quiet" onClick={() => { setEditing(null); remove(i); }}>
                        Remove
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {!sealed && !locked && steps.length < MAX_STEPS && (
            <button type="button" className="tk-add" onClick={add}>
              + Add a step
            </button>
          )}
        </div>
      )}

      {err && <div className="err" style={{ marginTop: 14 }}>{err}</div>}
      {!sealed && (
        <div style={{ display: "flex", justifyContent: "center", marginTop: 18 }}>
          <button type="button" className={d ? "ghost" : "cta"} style={{ maxWidth: 420 }} disabled={busy || locked || !goal.trim() || !refereeOk || deadline <= Math.floor(Date.now() / 1000) + 60} onClick={run}>
            {busy ? "Sizing it to your deadline…" : d ? "Redraft from scratch" : duel ? "Draft the shared track" : "Draft my track"}
          </button>
        </div>
      )}
      {!refereeOk && !sealed && <div className="muted" style={{ fontSize: 13, textAlign: "center", marginTop: 8 }}>The AI referee isn’t reachable. Start it (agent/: npm start) or set VITE_AGENT_URL.</div>}
    </section>
  );
}

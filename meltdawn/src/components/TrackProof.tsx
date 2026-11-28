// A pledge judged by the AI referee: its sealed steps, the proof box, the referee's desk and the record.
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EXPLORER } from "../lib/contracts";
import { fileToSubmission, getTrack, putTrack, recallTrack, soloLog, submitProof, type Entry } from "../lib/agent";
import { goalFromText, hashFromText, proofCode, type Track } from "../lib/track";
import { cap, fmtUsdc, melted, shortAddr, type Commitment } from "../lib/melt";
import { PRESETS } from "../lib/presets";
import { TrackMap, hm, dayShort, span, when, type FlagState } from "./TrackMap";
import { ICON, Ico, KIND } from "./TrackPlanner";

export type TrackDecl = { watcher: `0x${string}`; text: string; taskRef?: `0x${string}`; declaredAt?: number };

/** Fetches the sealed track: from this browser first, then from the referee. Re-sends it if the referee lost it. */
export function useTrack(hash: `0x${string}` | null) {
  const q = useQuery({
    queryKey: ["track", hash],
    enabled: !!hash,
    staleTime: Infinity,
    queryFn: async (): Promise<Track> => {
      const local = recallTrack(hash!);
      if (local) {
        putTrack(local).catch(() => undefined);
        return local;
      }
      return (await getTrack(hash!)).track;
    },
  });
  return q.data ?? null;
}

const stamp = (t: number) => `${dayShort(t)} · ${hm(t)}`;

function LoopStrip({ entry, landed, last }: { entry: Entry; landed: boolean; last: boolean }) {
  const nodes = [
    { head: "Proof passes", sub: `The AI referee checked step ${entry.step} against the sealed track`, ref: `proof ${entry.digest.slice(0, 6)}…`, icon: "M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z M8 6.2a1.8 1.8 0 1 0 .01 0" },
    { head: "“Done” signed on Base", sub: last ? "ProofOfDone.attest(you, taskRef)" : `ProofOfDone.attest(you, stepRef ${entry.step})`, ref: entry.chain ? `tx ${entry.chain.tx.slice(0, 6)}…${entry.chain.tx.slice(-4)}` : "", icon: "M3 13l1-3.5 7-7 2.5 2.5-7 7z M9.5 4l2.5 2.5", href: entry.chain ? `${EXPLORER}/tx/${entry.chain.tx}` : undefined },
    { head: "Reactive relays it", sub: "Lasna sees the Done event and calls back the vault", ref: "Lasna · 5318007", icon: "M2 5h9l-2.5-2.5 M14 11H5l2.5 2.5" },
    { head: landed ? (last ? "Melt called off" : "Melt rate cut") : "Waiting for the callback", sub: landed ? (last ? "The vault closed your pledge as kept" : "MilestoneHit: the vault counts this step") : "Usually under a minute", ref: "", icon: "M8 1.5v13 M2.4 4.8l11.2 6.4 M2.4 11.2l11.2-6.4" },
  ];
  return (
    <section className="tk-loop rise">
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
        <div className="tk-loophead">THE LOOP THAT JUST RAN ON-CHAIN</div>
        <div style={{ fontSize: 13, color: "#a9c6d0" }}>{last ? "Final step: the melt is called off" : `Step ${entry.step}: a milestone that slows your melt`}</div>
      </div>
      <div className="tk-loopgrid">
        <div className="tk-looprail" aria-hidden="true">
          <span />
        </div>
        {nodes.map((n, i) => (
          <div key={i} className="tk-loopnode">
            <div className={`tk-loopdot${i === 3 ? (landed ? " ok" : " wait") : ""}`} style={{ animationDelay: `${i * 0.8}s` }}>
              <Ico d={n.icon} size={24} color="#14303B" />
            </div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{n.head}</div>
            <div style={{ fontSize: 13, lineHeight: 1.4, color: "#a9c6d0" }}>{n.sub}</div>
            {n.href ? (
              <a className="tk-loopref" href={n.href} target="_blank" rel="noreferrer">
                {n.ref}
              </a>
            ) : (
              <div className="tk-loopref">{n.ref}</div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

export function TrackProof({ c, decl, now }: { c: Commitment; decl: TrackDecl; now: bigint }) {
  const hash = hashFromText(decl.text);
  const track = useTrack(hash);
  const qc = useQueryClient();
  const { data: logData } = useQuery({ queryKey: ["log", "solo", String(c.id)], queryFn: () => soloLog(c.id), refetchInterval: 10_000 });
  const log = logData?.log ?? [];
  const passed = logData?.passed ?? 0;

  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Entry | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setFresh(null);
  }, [c.id]);

  if (!hash) return null;
  if (!track) {
    return (
      <div className="waiting rise">
        <div className="muted">Loading the sealed track from the AI referee…</div>
      </div>
    );
  }

  const n = track.steps.length;
  const t = Number(now);
  const done = c.status === 2;
  const preset = PRESETS.find((p) => p.id === track.preset) ?? PRESETS[1];
  const nextIdx = passed; // 0-based index of the step to prove next
  const lastFor = (i: number) => [...log].reverse().find((e) => e.step === i + 1);
  const pastDeadline = t > track.deadline;

  const state = (i: number): FlagState => {
    if (done || i < passed) return "pass";
    if (i === nextIdx) {
      const l = lastFor(i);
      if (l && !l.pass) return "fail";
      return pastDeadline ? "miss" : "next";
    }
    return "wait";
  };

  const gone = melted(c, now);
  const melting = !done && now > c.bleedStart && gone < cap(c);
  const rateIfLate = c.milestonesTotal ? (preset.rateBps / 100) * ((c.milestonesTotal - c.milestonesHit) / c.milestonesTotal) : preset.rateBps / 100;
  const rateText = `${Math.round(rateIfLate * 10) / 10}% ${preset.per}`;

  const latest = fresh ?? (log.length ? log[log.length - 1] : null);
  const landed = !!latest?.chain && (latest.chain.what === "done" ? c.status === 2 : c.milestonesHit >= latest.step);
  const code = decl.taskRef ? proofCode(decl.taskRef) : null;

  async function send() {
    setErr(null);
    setBusy(true);
    try {
      const sub = { link: link.trim() || undefined, note: note.trim() || undefined, file: file ? await fileToSubmission(file) : undefined };
      const r = await submitProof({ kind: "solo", id: c.id, step: nextIdx + 1, submission: sub });
      setFresh(r.entry);
      if (r.entry.pass) {
        setLink("");
        setNote("");
        setFile(null);
        if (fileRef.current) fileRef.current.value = "";
      }
      qc.invalidateQueries({ queryKey: ["log", "solo", String(c.id)] });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const desk = latest;
  const tone = !desk ? "wait" : desk.pass ? "ok" : "no";
  const toneC = { ok: ["var(--accent)", "var(--accent-deep)", "#cfe3ea"], no: ["#B8441A", "#7E2C0F", "#EBB59B"], wait: ["#C98A1E", "#6E4A0E", "#EBD39B"] }[tone];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <section className="tk-card rise" style={{ padding: "14px 26px 10px" }}>
        <TrackMap
          start={decl.declaredAt ?? Math.min(track.steps[0].due - 3600, track.deadline - 3600)}
          deadline={track.deadline}
          steps={track.steps.map((s, i) => ({ due: s.due, state: state(i) }))}
          now={done ? undefined : t}
          graceText={preset.grace ? `+ ${span(preset.grace)} grace` : "no grace"}
          iceText={done ? "kept" : `${fmtUsdc(c.stake - gone)} USDC`}
          iceSub={done ? "melt called off" : melting ? `melting ${rateText}` : `then ${rateText}`}
          melting={melting}
          label={`${n} sealed checkpoints. ${passed} passed.`}
        />
      </section>

      {latest?.pass && latest.chain && <LoopStrip entry={latest} landed={landed} last={latest.chain.what === "done"} />}

      <section className="tk-two rise">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="tk-eyebrow muted" style={{ margin: "2px 4px" }}>THE SEALED STEPS</div>
          {track.steps.map((s, i) => {
            const st = state(i);
            const open = i === nextIdx && !done;
            const l = lastFor(i);
            const passEntry = log.find((e) => e.step === i + 1 && e.pass);
            const status = { pass: passEntry ? `Passed ${stamp(passEntry.at)}` : "Passed", fail: "Not yet · send again", next: "Due next", wait: "Waiting", miss: "Missed · still open", plan: "", late: "" }[st];
            return (
              <div key={i} className={`tk-row ${st}${open ? " open" : ""}`}>
                <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                  <span className={`tk-rowbadge ${st}`}>{i + 1}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="serif" style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.2 }}>{s.title}</div>
                    <div style={{ fontSize: 13, color: "var(--faint)", marginTop: 2 }}>Due {when(s.due)}</div>
                  </div>
                  <span className={`tk-pill ${st}`}>{status}</span>
                </div>
                {open && (
                  <div className="tk-proofbox">
                    <div style={{ fontSize: 14, lineHeight: 1.45, color: "#3A463D" }}>
                      <span className="tk-label">PROOF THAT COUNTS · </span>
                      {s.proof}
                    </div>
                    <div className={`tk-chip${KIND[s.kind].strong ? "" : " weak"}`} style={{ alignSelf: "flex-start" }}>
                      <Ico d={ICON[s.kind]} size={14} />
                      {KIND[s.kind].label}
                    </div>
                    {code && (
                      <div className="tk-code">
                        Put your code <b>{code}</b> anywhere in your proof: in the doc, the file or the photo. It shows the work is yours.
                      </div>
                    )}
                    <input className="tk-field" placeholder="Paste a link the AI can open (shared with anyone)" value={link} onChange={(e) => setLink(e.target.value)} disabled={busy} />
                    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                      <label className="ghost tk-filebtn">
                        <Ico d={ICON.file} size={14} /> {file ? file.name : "Attach a PDF, image or text file"}
                        <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.txt,.md,.csv,application/pdf,image/*,text/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                      </label>
                    </div>
                    <textarea className="tk-field" rows={2} placeholder="Add a note for the referee (optional)" value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} />
                    {err && <div className="err">{err}</div>}
                    <button className="cta" style={{ fontSize: 16, padding: 14 }} disabled={busy || (!link.trim() && !file && !note.trim())} onClick={send}>
                      {busy ? "The AI referee is checking…" : l && !l.pass ? "Send again to the AI referee" : "Send to the AI referee"}
                    </button>
                    <div style={{ fontSize: 12, color: "var(--faint)", lineHeight: 1.45 }}>
                      {st === "miss"
                        ? "Late proof still counts: the melt stops the moment the last step passes. What has already melted stays melted."
                        : st === "fail"
                          ? "Send again as often as you like, until the deadline and through the grace period."
                          : `The checkpoint is guidance; only the final deadline (${when(track.deadline)}) starts the melt.`}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="tk-eyebrow muted" style={{ margin: "2px 4px" }}>THE REFEREE’S DESK</div>
          <div className={`tk-desk${tone === "no" && fresh ? " shake" : ""}`} style={{ borderColor: toneC[2] }}>
            <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
              <div className="tk-deskicon" style={{ background: toneC[0] }}>
                <Ico d={tone === "ok" ? "M3.5 8.5l3 3 6-7" : tone === "no" ? "M4.5 4.5l7 7 M11.5 4.5l-7 7" : ICON.clock} size={28} color="#fff" />
              </div>
              <div>
                <div className="tk-label">{desk ? `STEP ${desk.step} · ${track.steps[desk.step - 1]?.title.toUpperCase()}` : `STEP 1 · ${track.steps[0].title.toUpperCase()}`}</div>
                <div className="serif" style={{ fontSize: 28, fontWeight: 900, lineHeight: 1.1, color: toneC[1] }}>
                  {done ? "Track complete" : desk ? (desk.pass ? "Passed" : "Not yet") : "Waiting for your proof"}
                </div>
              </div>
            </div>
            {desk && desk.checks.length > 0 && (
              <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 8 }}>
                {desk.checks.map((k, i) => (
                  <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.4 }}>
                    <span className="tk-checkdot" style={{ background: k.ok ? "var(--accent)" : "#B8441A" }}>
                      <Ico d={k.ok ? "M3.5 8.5l3 3 6-7" : "M4.5 4.5l7 7 M11.5 4.5l-7 7"} size={12} color="#fff" />
                    </span>
                    <span>{k.text}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="serif" style={{ marginTop: 16, fontStyle: "italic", fontSize: 18, lineHeight: 1.45, color: "#2B3A30" }}>
              “
              {desk
                ? desk.say
                : `Send your proof for step 1 when it’s ready. I’ll check it against exactly what you sealed${code ? `, so remember your code ${code}` : ""}.`}
              ”
            </div>
            <div className={`tk-chainline ${tone}`}>
              <Ico d={ICON.chain} size={16} />
              <span>
                {done
                  ? "On-chain: task done · your pledge closed as kept"
                  : desk?.chain
                    ? desk.chain.what === "done"
                      ? landed
                        ? "On-chain: task done · your pledge closed as kept"
                        : "On-chain: “done” signed · waiting for Reactive to call back the vault"
                      : `On-chain: milestone ${desk.step} ${landed ? "hit" : "signed, landing shortly"} · if you’re late, you’d melt ${rateText}`
                    : desk && !desk.pass
                      ? `Nothing goes on-chain for a failed check. If you’re late, you’d melt ${rateText}.`
                      : `${c.milestonesHit} of ${c.milestonesTotal} milestones hit · if you’re late, you’d melt ${rateText}`}
              </span>
            </div>
            {desk && (
              <div className="tk-deskmeta">
                <span>{stamp(desk.at)} · checked against sealed step {desk.step}</span>
                <span style={{ fontFamily: "var(--mono)" }}>signed by {shortAddr(decl.watcher)}</span>
              </div>
            )}
          </div>

          <div className="tk-record">
            <div className="tk-recordhead">EVERY VERDICT, ON THE RECORD</div>
            {log.length === 0 && <div style={{ fontSize: 14, color: "#6B6352", padding: "8px 0" }}>Nothing judged yet.</div>}
            {[...log]
              .reverse()
              .slice(0, 6)
              .map((e, i) => (
                <div key={i} className="tk-recordrow">
                  <span className="tk-recordt">{stamp(e.at)}</span>
                  <span className="tk-recorddot" style={{ background: e.pass ? "var(--accent)" : "#B8441A" }} />
                  <span style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: 1.35 }}>
                    <b>
                      Step {e.step} {e.pass ? "passed" : "not yet"}
                    </b>
                    <span style={{ color: "#6B6352" }}> · {e.chain ? (e.chain.what === "done" ? "task done" : "milestone hit") : e.evidence}</span>
                  </span>
                  {e.chain ? (
                    <a className="tk-recordhash" href={`${EXPLORER}/tx/${e.chain.tx}`} target="_blank" rel="noreferrer">
                      {e.chain.tx.slice(0, 6)}…{e.chain.tx.slice(-4)}
                    </a>
                  ) : (
                    <span className="tk-recordhash">{e.digest.slice(0, 6)}…</span>
                  )}
                </div>
              ))}
            <div style={{ fontSize: 12, color: "var(--faint)", marginTop: 8, lineHeight: 1.45 }}>
              Each verdict is signed by the referee and stores a fingerprint of the proof it saw, so anyone can re-run the check.
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export { goalFromText };

import { useRef, useState } from "react";
import { isAddress, parseEventLogs } from "viem";
import { useAccount, useReadContract } from "wagmi";
import {
  ANY,
  CHAIN_ID,
  DECLARATIONS,
  DONE,
  GOVERNOR,
  PROOF_OF_DONE,
  SINK,
  USDC,
  VAULT,
  VOTECAST,
  commitmentCreatedAbi,
  declarationsAbi,
  erc20Abi,
  vaultAbi,
} from "../lib/contracts";
import { PRESETS, termsFor, type PresetId } from "../lib/presets";
import { fmtUsdc, shortAddr } from "../lib/melt";
import { MAX_TEXT, clearPending, newSalt, savePending, taskRef, textBytes } from "../lib/declare";
import { declText, stepRef, trackHash, type Track } from "../lib/track";
import { putTrack, rememberTrack } from "../lib/agent";
import { useReferee } from "../hooks/useReferee";
import { TrackPlanner, toLocalInput, type PlannerValue } from "./TrackPlanner";
import { when } from "./TrackMap";
import { useTx } from "../hooks/useTx";
import { HEAT, HeatDial } from "./HeatDial";
import { IceBlock } from "./IceBlock";

const STAKES = [1_000_000n, 2_000_000n, 5_000_000n];
const DEADLINES = [
  { text: "two minutes", mins: 2 },
  { text: "an hour", mins: 60 },
  { text: "a day", mins: 1440 },
  { text: "a week", mins: 10080 },
];
type What = "ai" | "own" | "vote";

function Seal() {
  return (
    <svg className="seal" viewBox="0 0 120 120" width="120" height="120" role="img" aria-label="Sealed">
      <defs>
        <radialGradient id="seal-wax" cx="36%" cy="30%" r="75%">
          <stop offset="0" stopColor="#6FC08F" />
          <stop offset=".45" style={{ stopColor: "var(--accent)" }} />
          <stop offset="1" stopColor="#174A2E" />
        </radialGradient>
      </defs>
      <path d="M60 6C76 3 92 12 100 24C113 32 116 50 111 63C117 78 106 95 93 101C82 112 62 115 49 110C33 114 18 103 12 90C2 79 4 59 9 48C4 33 15 18 28 12C37 6 48 8 60 6Z" fill="url(#seal-wax)" />
      <circle cx="60" cy="60" r="34" fill="none" stroke="rgba(10,40,22,.35)" strokeWidth="3" />
      <circle cx="60" cy="60" r="34" fill="none" stroke="rgba(255,255,255,.28)" strokeWidth="1.4" transform="translate(-1.5 -1.5)" />
      <path d="M60 39A21 21 0 0 1 60 81A12 21 0 0 0 60 39Z" fill="rgba(10,40,22,.4)" transform="translate(1.5 1.5)" />
      <path d="M60 39A21 21 0 0 1 60 81A12 21 0 0 0 60 39Z" fill="#4FAE77" />
      <ellipse cx="44" cy="34" rx="14" ry="7" fill="rgba(255,255,255,.28)" transform="rotate(-30 44 34)" />
    </svg>
  );
}

export function CreateScreen({ onDone }: { onDone: () => void }) {
  const { address, chainId } = useAccount();
  const tx = useTx();
  const freeTextOn = !!DECLARATIONS;
  const { referee } = useReferee();
  const aiOn = freeTextOn && !!referee;

  // ---- the pledge: editable until it's sealed
  const [what, setWhat] = useState<What>(freeTextOn ? "ai" : "vote");
  const [deadlineAt, setDeadlineAt] = useState(() => Math.floor(Date.now() / 1000) + 3 * 86400);
  const [plan, setPlan] = useState<PlannerValue>(null);
  const [text, setText] = useState("");
  const [watcher, setWatcher] = useState("");
  const [si, setSi] = useState(1);
  const [di, setDi] = useState(0);
  const [dial, setDial] = useState<PresetId>("normal");
  const [demo, setDemo] = useState(true);
  const [sealed, setSealed] = useState<{ id: bigint; sentence: string } | null>(null);
  const locked = !!sealed || !!tx.busy;

  const stake = STAKES[si];
  const dl = DEADLINES[di];
  const presetId: PresetId = demo ? "demo" : dial;
  const preset = PRESETS.find((p) => p.id === presetId)!;
  const heat = HEAT[presetId];

  const { data: nextId } = useReadContract({ address: VAULT, abi: vaultAbi, functionName: "nextId" });
  const { data: balance } = useReadContract({
    address: USDC,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 10000 },
  });

  // ---- validation
  const words = text.trim();
  const nBytes = textBytes(words);
  const w = watcher.trim();
  const watcherOk = isAddress(w) && w.toLowerCase() !== address?.toLowerCase();
  const nowS = Math.floor(Date.now() / 1000);
  const aiOk =
    nBytes > 0 &&
    nBytes <= 200 &&
    aiOn &&
    !!plan &&
    plan.level !== "bad" &&
    deadlineAt > nowS + 60 &&
    plan.steps.every((s) => s.due > nowS && s.due <= deadlineAt);
  const pledgeOk = what === "vote" ? true : what === "ai" ? aiOk : nBytes > 0 && nBytes <= MAX_TEXT && watcherOk;
  const tooPoor = balance !== undefined && balance < stake;
  const ready = !!address && chainId === CHAIN_ID && !tooPoor && pledgeOk;

  const whatPhrase = what === "vote" ? "vote on the proposal" : words || "…";
  const judge = what === "vote" ? "the chain proves it" : what === "ai" ? "the AI referee checks my proof, step by step" : `${watcherOk ? shortAddr(w) : "my watcher"} decides if I did it`;
  const sentence =
    what === "ai"
      ? `I will ${whatPhrase} by ${when(deadlineAt)}, or let ${fmtUsdc(stake)} USDC melt — and ${judge}.`
      : `I will ${whatPhrase} within ${dl.text}, or let ${fmtUsdc(stake)} USDC melt — and ${judge}.`;

  function seal() {
    tx.run("Checking your allowance…", async (say) => {
      if (!tx.client || !address) throw new Error("Connect your wallet first.");
      const allowance = await tx.client.readContract({ address: USDC, abi: erc20Abi, functionName: "allowance", args: [address, VAULT] });
      if (allowance < stake) {
        say("Approve the USDC in your wallet…");
        await tx.send({ address: USDC, abi: erc20Abi, functionName: "approve", args: [VAULT, stake] });
      }

      if (what === "ai") {
        if (!plan || !referee || !DECLARATIONS) throw new Error("Draft a track first.");
        if (deadlineAt <= Math.floor(Date.now() / 1000) + 30) throw new Error("The deadline has passed. Pick a new one and draft again.");
        const track: Track = { v: 1, goal: words, deadline: deadlineAt, preset: presetId, steps: plan.steps };
        const hash = trackHash(track);
        const text = declText(words, hash);
        const salt = newSalt();
        const ref = taskRef(address, text, salt);
        const spec = (r: `0x${string}`) => ({
          chainId: BigInt(CHAIN_ID),
          emitter: PROOF_OF_DONE,
          topic0: DONE,
          topic1: BigInt(address),
          topic2: BigInt(referee),
          topic3: BigInt(r),
        });
        say("Sending your track to the referee…");
        rememberTrack(hash, track);
        await putTrack(track);
        say("Sealing: confirm in your wallet…");
        const receipt = await tx.send({
          address: VAULT,
          abi: vaultAbi,
          functionName: "createSolo",
          args: [termsFor(preset, USDC, stake, BigInt(deadlineAt)), SINK, spec(ref), plan.steps.map((_, i) => spec(stepRef(ref, i + 1)))],
        });
        const created = parseEventLogs({ abi: commitmentCreatedAbi, logs: receipt.logs, eventName: "CommitmentCreated" });
        const id = created[0]?.args.id;
        if (id === undefined) throw new Error("Sealed, but the new pledge's number wasn't in the receipt. Check Commitments.");
        savePending(address, { id: String(id), watcher: referee, salt, text });
        say("Last step: writing the track into your pledge (one more confirmation)…");
        await tx.send({ address: DECLARATIONS, abi: declarationsAbi, functionName: "declare", args: [id, referee, salt, text] });
        clearPending(address, String(id));
        setSealed({ id, sentence });
        return;
      }

      const deadline = BigInt(Math.floor(Date.now() / 1000) + dl.mins * 60);
      const salt = newSalt();
      const watcherAddr = w as `0x${string}`;
      const task =
        what === "vote"
          ? { chainId: BigInt(CHAIN_ID), emitter: GOVERNOR, topic0: VOTECAST, topic1: BigInt(address), topic2: ANY, topic3: ANY }
          : {
              chainId: BigInt(CHAIN_ID),
              emitter: PROOF_OF_DONE,
              topic0: DONE,
              topic1: BigInt(address),
              topic2: BigInt(watcherAddr),
              topic3: BigInt(taskRef(address, words, salt)),
            };

      say("Sealing: confirm in your wallet…");
      const receipt = await tx.send({
        address: VAULT,
        abi: vaultAbi,
        functionName: "createSolo",
        args: [termsFor(preset, USDC, stake, deadline), SINK, task, []],
      });
      const created = parseEventLogs({ abi: commitmentCreatedAbi, logs: receipt.logs, eventName: "CommitmentCreated" });
      const id = created[0]?.args.id;
      if (id === undefined) throw new Error("Sealed, but the new pledge's number wasn't in the receipt. Check Commitments.");

      if (what === "own" && DECLARATIONS) {
        savePending(address, { id: String(id), watcher: watcherAddr, salt, text: words });
        say("Last step: telling your watcher (one more confirmation)…");
        await tx.send({ address: DECLARATIONS, abi: declarationsAbi, functionName: "declare", args: [id, watcherAddr, salt, words] });
        clearPending(address, String(id));
      }
      setSealed({ id, sentence });
    });
  }

  function startOver() {
    setSealed(null);
    setText("");
    setPlan(null);
  }

  const cycle = (fn: () => void) => () => {
    if (!locked) fn();
  };

  const coins = Number(stake / 1_000_000n);
  const pledgeNo = String(sealed ? sealed.id : Number(nextId ?? 0n) + 1).padStart(3, "0");
  const half = fmtUsdc(stake / 2n);

  return (
    <>
      <div className="warmth" aria-hidden="true" style={{ background: `radial-gradient(ellipse,rgba(255,190,110,${heat.warmth}),rgba(255,190,110,0) 62%)` }} />

      <main style={{ maxWidth: what === "ai" ? 1100 : 780, display: "flex", flexDirection: "column", alignItems: "center", gap: 30 }}>
        {/* ---------------------------------------------------- the pledge */}
        <section className="rise" style={{ position: "relative", width: "100%", maxWidth: 660 }}>
          <div className="paper" style={{ transform: "rotate(-1.2deg)", padding: "38px 46px 58px" }}>
            <svg className="grain" style={{ opacity: 0.55, borderRadius: 6 }} aria-hidden="true">
              <rect width="100%" height="100%" filter="url(#grain)" />
            </svg>
            <div className="eyebrow" style={{ position: "relative", display: "flex", justifyContent: "space-between", letterSpacing: ".16em" }}>
              <span>PLEDGE Nº {pledgeNo}</span>
              <span>{sealed ? "SEALED · CAN’T BE CHANGED" : "EDITABLE UNTIL SEALED"}</span>
            </div>

            <div className="pledge serif">
              <span>I will</span>
              {what !== "vote" ? (
                <textarea
                  className="pledge-input"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="finish chapter 3 of my thesis"
                  rows={Math.min(4, Math.max(1, Math.ceil((text.length || 1) / 30)))}
                  maxLength={what === "ai" ? 200 : MAX_TEXT}
                  disabled={locked}
                  aria-label="What you will do"
                />
              ) : (
                <em className="pledge-fixed">vote on the proposal</em>
              )}
              <span>
                {what === "ai" ? (
                  <>
                    by <DeadlineToken value={deadlineAt} onChange={setDeadlineAt} disabled={locked} />
                  </>
                ) : (
                  <>
                    within{" "}
                    <button type="button" className="token gold" aria-label="Change deadline" disabled={locked} onClick={cycle(() => setDi((di + 1) % DEADLINES.length))}>
                      {dl.text}
                    </button>
                  </>
                )}
                , or let{" "}
                <button type="button" className="token green" aria-label="Change stake" disabled={locked} onClick={cycle(() => setSi((si + 1) % 3))}>
                  {fmtUsdc(stake)} USDC
                </button>{" "}
                melt —
              </span>
              {what === "ai" ? (
                <span className="pledge-judge">and the AI referee checks my proof, step by step.</span>
              ) : what === "own" ? (
                <span className="pledge-judge">
                  and{" "}
                  <input
                    className="watcher-input"
                    value={watcher}
                    onChange={(e) => setWatcher(e.target.value)}
                    placeholder="0x… my watcher"
                    spellCheck={false}
                    disabled={locked}
                    aria-label="Your watcher's address"
                  />{" "}
                  decides if I did it.
                </span>
              ) : (
                <span className="pledge-judge">and the chain proves it.</span>
              )}
            </div>

            {!sealed && (
              <div className="whatpicks">
                <button type="button" className={`chipsm${what === "ai" ? " on" : ""}`} disabled={!aiOn || locked} onClick={() => setWhat("ai")}>
                  AI referee · it drafts my track
                </button>
                <button type="button" className={`chipsm${what === "own" ? " on" : ""}`} disabled={!freeTextOn || locked} onClick={() => setWhat("own")}>
                  Write my own · a watcher confirms
                </button>
                <button type="button" className={`chipsm${what === "vote" ? " on" : ""}`} disabled={locked} onClick={() => setWhat("vote")}>
                  Vote on a proposal · proved on-chain
                </button>
              </div>
            )}

            {what === "ai" && !sealed && (
              <div className="pledge-hints">
                {words && nBytes > 200 && <span className="bad">Keep the goal under 200 bytes; put detail in the planner’s notes.</span>}
                {!aiOn && <span className="bad">The AI referee needs the Declarations contract (VITE_DECLARATIONS) and the referee service running (VITE_AGENT_URL).</span>}
                {deadlineAt <= nowS + 60 && <span className="bad">That deadline has passed. Tap the date to pick a new one.</span>}
                <span>Tap the date to set your deadline, then draft your track below. Each step you pass is written on-chain and slows the melt; the last one stops it.</span>
              </div>
            )}

            {what === "own" && !sealed && (
              <div className="pledge-hints">
                {words && nBytes > MAX_TEXT && <span className="bad">Too long: {nBytes}/{MAX_TEXT} bytes.</span>}
                {w && !isAddress(w) && <span className="bad">The watcher needs a full 0x address.</span>}
                {w && isAddress(w) && w.toLowerCase() === address?.toLowerCase() && <span className="bad">You can’t watch yourself.</span>}
                {!freeTextOn && <span className="bad">Free-text pledges need the Declarations contract (script 8) and VITE_DECLARATIONS.</span>}
                <span>Your watcher presses “Yes, they did it” on their Watching tab. Nobody else’s confirmation counts.</span>
              </div>
            )}

            <div className="sig" style={{ position: "relative", marginTop: 26, maxWidth: 300 }}>
              <svg viewBox="0 0 220 44" width="220" height="44" aria-hidden="true" style={{ display: "block" }}>
                <path
                  d="M4 30 C18 6 26 40 38 22 S56 8 62 26 C66 36 74 14 84 18 S98 36 108 22 C116 12 124 30 134 24 S150 10 160 22 C168 30 178 20 190 24"
                  fill="none"
                  stroke="#2A3A5E"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeDasharray="420"
                  strokeDashoffset={sealed ? 0 : 420}
                />
              </svg>
              <div style={{ borderTop: "1.5px solid #CFC3A7", marginTop: 2, paddingTop: 6, fontSize: 13, color: "var(--faint)" }}>
                Signed · {address ? shortAddr(address) : "your wallet"}
              </div>
            </div>

            <div style={{ position: "absolute", right: 36, bottom: -34, width: 120, height: 120 }}>
              {sealed ? (
                <>
                  <span className="seal-ring" aria-hidden="true" />
                  <Seal />
                </>
              ) : (
                <div className="seal-slot">SEAL</div>
              )}
            </div>
          </div>

          <div aria-hidden="true" style={{ position: "absolute", right: -26, top: -38, width: 104, height: 44 + (coins - 1) * 14, transform: "rotate(4deg)" }}>
            {Array.from({ length: coins }, (_, i) => (
              <div key={`${si}-${i}`} className="coin" style={{ bottom: i * 14, animationDelay: `${i * 0.08}s` }}>
                <span>
                  <i style={{ animationDelay: `${i * 0.45}s` }} />
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* ---------------------------------------------------- the heat */}
        <section className="rise" style={{ animationDelay: ".15s", width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
          <div className="eyebrow">DIAL IN THE HEAT</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "center", justifyContent: "center" }}>
            <HeatDial value={presetId} onChange={(p) => !locked && setDial(p)} locked={demo || locked} />
            <IceBlock drip={heat.drip} label={`Your stake frozen in ice, melting ${preset.rate} ${preset.per}`} />
          </div>
          <div className="muted" style={{ fontSize: 16, marginTop: -6 }}>
            Melts {preset.rate} {preset.per} after the deadline. Never past {half}.
          </div>
        </section>

        {/* ---------------------------------------------------- the track */}
        {what === "ai" && (
          <TrackPlanner
            goal={words}
            deadline={deadlineAt}
            setDeadline={(t) => !locked && setDeadlineAt(t)}
            setGoal={(g) => !locked && setText(g)}
            preset={preset}
            players={1}
            stakeLabel={`${fmtUsdc(stake)} USDC`}
            locked={locked}
            sealed={!!sealed}
            refereeOk={aiOn}
            onChange={setPlan}
          />
        )}

        {/* ---------------------------------------------------- the seal */}
        <div className="rise" style={{ animationDelay: ".3s", width: "100%", maxWidth: 480, display: "flex", flexDirection: "column", gap: 14, alignItems: "center" }}>
          {!sealed && address && pledgeOk && !tooPoor && (
            <div className="locking-in">
              <span className="eyebrow">YOU’RE LOCKING IN</span>
              <q className="serif">{sentence}</q>
            </div>
          )}
          {tx.err && <div className="err" style={{ width: "100%" }}>{tx.err}</div>}

          {!address ? (
            <div className="muted">Connect your wallet to seal a pledge.</div>
          ) : tooPoor ? (
            <div className="err" style={{ width: "100%" }}>
              You hold {fmtUsdc(balance ?? 0n)} USDC. Top up at{" "}
              <a className="link" href="https://faucet.circle.com" target="_blank" rel="noreferrer">
                faucet.circle.com
              </a>{" "}
              (Base Sepolia).
            </div>
          ) : sealed ? (
            <>
              <button className="cta" onClick={onDone}>
                Sealed. Watch it melt
              </button>
              <button className="ghost" onClick={startOver}>
                Seal another pledge
              </button>
            </>
          ) : (
            <button className="cta" disabled={!ready || !!tx.busy} onClick={seal}>
              {tx.busy ?? (what === "ai" ? `Seal the track · stake ${fmtUsdc(stake)} USDC` : `Seal it with ${fmtUsdc(stake)} USDC`)}
            </button>
          )}

          {!sealed && (
            <label style={{ fontSize: 14, color: "var(--muted)", display: "flex", gap: 8, alignItems: "center" }}>
              <input type="checkbox" checked={demo} disabled={locked} onChange={(e) => setDemo(e.target.checked)} />
              Demo speed: melts by the minute
            </label>
          )}
        </div>
      </main>
    </>
  );
}

/** The deadline in the pledge sentence: tap it to pick a date and time. */
function DeadlineToken({ value, onChange, disabled }: { value: number; onChange: (t: number) => void; disabled: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const open = () => {
    const el = ref.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
      el.click();
    }
  };
  return (
    <span className="token-date">
      <button type="button" className="token gold" aria-label={`Deadline: ${when(value)}. Change it`} disabled={disabled} onClick={open}>
        {when(value)}
        {!disabled && (
          <svg className="token-cal" width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <path d="M3 4h10v9H3z M3 7h10 M6 2v3 M10 2v3" />
          </svg>
        )}
      </button>
      <input
        ref={ref}
        type="datetime-local"
        className="token-date-input"
        tabIndex={-1}
        aria-hidden="true"
        min={toLocalInput(Math.floor(Date.now() / 1000) + 300)}
        value={toLocalInput(value)}
        disabled={disabled}
        onChange={(e) => {
          const t = Math.floor(new Date(e.target.value).getTime() / 1000);
          if (Number.isFinite(t)) onChange(t);
        }}
      />
    </span>
  );
}

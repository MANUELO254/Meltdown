import { useState } from "react";
import { isAddress, parseEventLogs } from "viem";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import {
  ANY,
  APPROVED,
  BOND_CAUSE,
  CHAIN_ID,
  DONE,
  DUEL_CAUSE,
  GOVERNOR,
  MULTISIG,
  PACT_DECLARATIONS,
  PROOF_OF_DONE,
  USDC,
  VAULT,
  VOTECAST,
  multisigAbi,
  pactAbi,
  pactCreatedAbi,
  pactDeclarationsAbi,
  vaultAbi,
} from "../lib/contracts";
import { MAX_TEXT, clearPactPending, loadPactPending, newSalt, savePactPending, taskRef, textBytes } from "../lib/declare";
import { PRESETS, termsFor, type PresetId } from "../lib/presets";
import { fmtUsdc, shortAddr } from "../lib/melt";
import { useTx } from "../hooks/useTx";
import type { Pact, PactKind } from "../hooks/usePacts";
import { useReferee } from "../hooks/useReferee";
import { declText, trackHash, type Track } from "../lib/track";
import { putTrack, rememberTrack } from "../lib/agent";
import { TrackPlanner, type PlannerValue } from "./TrackPlanner";

// ---------------------------------------------------------------- claim bar

export function ClaimBar() {
  const { address } = useAccount();
  const tx = useTx();
  const { data: claimable, refetch } = useReadContract({
    address: VAULT,
    abi: vaultAbi,
    functionName: "claimable",
    args: address ? [USDC, address] : undefined,
    query: { enabled: !!address, refetchInterval: 8000 },
  });
  if (!claimable || claimable === 0n) return null;
  return (
    <div className="claimbar rise">
      <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
        <span className="muted" style={{ fontSize: 15 }}>Waiting for you</span>
        <span className="serif" style={{ fontSize: 40, fontWeight: 900, color: "var(--accent)" }}>{fmtUsdc(claimable)}</span>
      </div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        {tx.err && <span className="err" style={{ padding: "8px 12px" }}>{tx.err}</span>}
        <button
          className="cta"
          style={{ width: "auto", padding: "16px 32px", fontSize: 17 }}
          disabled={!!tx.busy}
          onClick={() =>
            tx.run("Claiming…", async () => {
              await tx.send({ address: VAULT, abi: vaultAbi, functionName: "claim", args: [USDC] });
              await refetch();
            })
          }
        >
          {tx.busy ?? "Claim it"}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- picker + invite

export function PactPicker({
  pacts,
  selected,
  onSelect,
  onNew,
  label,
}: {
  pacts: Pact[];
  selected: bigint | null;
  onSelect: (id: bigint) => void;
  onNew: () => void;
  label: string;
}) {
  if (pacts.length === 0) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "center" }}>
      <span className="eyebrow" style={{ marginRight: 4 }}>YOUR {label}</span>
      {pacts.map((p) => (
        <button key={String(p.id)} className={`chipsm${p.id === selected ? " on" : ""}`} onClick={() => onSelect(p.id)}>
          Nº {String(p.id).padStart(3, "0")}
        </button>
      ))}
      <button className={`chipsm${selected === null ? " on" : ""}`} onClick={onNew}>
        + New
      </button>
    </div>
  );
}

export function InviteLink({ tab, pactId }: { tab: string; pactId: bigint }) {
  const url = `${location.origin}${location.pathname}?tab=${tab}&pact=${pactId}`;
  const [copied, setCopied] = useState(false);
  return (
    <div className="invite">
      <span className="eyebrow">INVITE LINK</span>
      <code>{url}</code>
      <button
        className="ghost"
        onClick={() => {
          navigator.clipboard?.writeText(url).then(
            () => setCopied(true),
            () => setCopied(false),
          );
          setTimeout(() => setCopied(false), 1600);
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- referee pieces

export function RefereeWait({ referee, who }: { referee: `0x${string}`; who: string }) {
  const url = `${location.origin}${location.pathname}?tab=watching`;
  const [copied, setCopied] = useState(false);
  return (
    <div className="waiting">
      <div>
        <div className="serif" style={{ fontSize: 20, fontWeight: 700 }}>Waiting for the referee, {shortAddr(referee)}</div>
        <div className="muted" style={{ fontSize: 14, marginTop: 4 }}>
          Done it? Send them this link. They confirm {who} on their Watching tab.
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

/** The pact was created but its goal never reached PactDeclarations: let the creator finish. */
export function FinishPactSetup({ pactId }: { pactId: bigint }) {
  const { address } = useAccount();
  const tx = useTx();
  const pending = loadPactPending(address).find((x) => x.pactId === String(pactId));
  if (!pending || !PACT_DECLARATIONS) return null;
  return (
    <>
      {tx.err && <div className="err">{tx.err}</div>}
      <button
        className="cta"
        disabled={!!tx.busy}
        onClick={() =>
          tx.run("Telling the referee…", async () => {
            await tx.send({ address: PACT_DECLARATIONS as `0x${string}`, abi: pactDeclarationsAbi, functionName: "declare", args: [pactId, pending.referee, pending.salt, pending.text] });
            if (address) clearPactPending(address, pending.pactId);
            return "Done. The referee can see it now.";
          })
        }
      >
        {tx.busy ?? tx.done ?? "Finish setting up: tell the referee"}
      </button>
    </>
  );
}

// ---------------------------------------------------------------- the create form

const STAKES = [1_000_000n, 2_000_000n, 5_000_000n];
// Pacts need time for everyone to join before the deadline, so the shortest is 10 minutes.
const JOIN_BY = [
  { label: "10 min", text: "ten minutes", mins: 10 },
  { label: "1 hour", text: "an hour", mins: 60 },
  { label: "1 day", text: "a day", mins: 1440 },
  { label: "1 week", text: "a week", mins: 10080 },
];
const SPEEDS: PresetId[] = ["long", "normal", "urgent"];
type What = "ai" | "own" | "chain";

function chainTask(kind: PactKind, member: `0x${string}`) {
  const who = BigInt(member);
  return kind === "duel"
    ? { chainId: BigInt(CHAIN_ID), emitter: GOVERNOR, topic0: VOTECAST, topic1: who, topic2: ANY, topic3: ANY }
    : { chainId: BigInt(CHAIN_ID), emitter: MULTISIG, topic0: APPROVED, topic1: ANY, topic2: who, topic3: ANY };
}

function refereeTask(member: `0x${string}`, referee: `0x${string}`, text: string, salt: `0x${string}`) {
  return {
    chainId: BigInt(CHAIN_ID),
    emitter: PROOF_OF_DONE,
    topic0: DONE,
    topic1: BigInt(member),
    topic2: BigInt(referee),
    topic3: BigInt(taskRef(member, text, salt)),
  };
}

export function PactForm({ kind, onCreated }: { kind: "duel" | "bond"; onCreated: (id: bigint) => void }) {
  const { address } = useAccount();
  const tx = useTx();
  const ownOn = !!PACT_DECLARATIONS;
  const { referee: aiReferee } = useReferee();
  const aiOn = kind === "duel" && ownOn && !!aiReferee;

  // everything here is editable until the pact is created
  const [what, setWhat] = useState<What>(kind === "duel" && ownOn ? "ai" : ownOn ? "own" : "chain");
  const [deadlineAt, setDeadlineAt] = useState(() => Math.floor(Date.now() / 1000) + 3 * 86400);
  const [plan, setPlan] = useState<PlannerValue>(null);
  const [goal, setGoal] = useState("");
  const [referee, setReferee] = useState("");
  const [others, setOthers] = useState("");
  const [si, setSi] = useState(1);
  const [ji, setJi] = useState(0);
  const [speed, setSpeed] = useState<PresetId>("normal");
  const [demo, setDemo] = useState(true);
  const locked = !!tx.busy;

  const entries = others.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
  const bad = entries.filter((a) => !isAddress(a));
  const good = entries.filter((a) => isAddress(a)) as `0x${string}`[];
  const members: `0x${string}`[] = address ? [address] : [];
  for (const a of good) if (!members.some((m) => m.toLowerCase() === a.toLowerCase())) members.push(a);

  const max = 10;
  const countOk = members.length >= 2 && members.length <= max;

  // own goal: a neutral referee who is not in the pact
  const words = goal.trim();
  const nBytes = textBytes(words);
  const r = referee.trim();
  const refIsMember = isAddress(r) && members.some((m) => m.toLowerCase() === r.toLowerCase());
  const refOk = isAddress(r) && !refIsMember;
  const ownOk = nBytes > 0 && nBytes <= MAX_TEXT && refOk;
  const nowS = Math.floor(Date.now() / 1000);
  const aiOk =
    aiOn &&
    nBytes > 0 &&
    nBytes <= 200 &&
    !!plan &&
    plan.level !== "bad" &&
    deadlineAt > nowS + 300 &&
    !members.some((m) => m.toLowerCase() === aiReferee?.toLowerCase()) &&
    plan.steps.every((st) => st.due > nowS && st.due <= deadlineAt);

  // chain goal for a bond: every member must be a signer on the multisig
  const { data: signerChecks } = useReadContracts({
    contracts: members.map((m) => ({ address: MULTISIG, abi: multisigAbi, functionName: "isSigner" as const, args: [m] as const })),
    query: { enabled: kind === "bond" && what === "chain" && members.length > 0 },
  });
  const notSigners =
    kind === "bond" && what === "chain"
      ? members.filter((_, i) => signerChecks?.[i]?.status === "success" && signerChecks[i].result === false)
      : [];

  const preset = PRESETS.find((p) => p.id === (demo ? "demo" : speed))!;
  const stake = STAKES[si];
  const ok = !!address && countOk && bad.length === 0 && notSigners.length === 0 && (what === "chain" || (what === "ai" ? aiOk : ownOk));

  const chainPhrase = kind === "duel" ? "votes on the proposal" : "signs the multisig";
  const others_n = members.length - 1;
  const signersWord = `${members.length} ${members.length === 1 ? "signer" : "signers"}`;

  function create() {
    tx.run("Creating…", async (say) => {
      if (!tx.client || !address) throw new Error("Connect your wallet first.");
      if (what === "ai") {
        if (!plan || !aiReferee || !PACT_DECLARATIONS) throw new Error("Draft the shared track first.");
        if (deadlineAt <= Math.floor(Date.now() / 1000) + 120) throw new Error("The deadline is too close. Pick a new one and draft again.");
        const track: Track = { v: 1, goal: words, deadline: deadlineAt, preset: preset.id, steps: plan.steps };
        const hash = trackHash(track);
        const text = declText(words, hash);
        const salt = newSalt();
        say("Sending the track to the AI herald…");
        rememberTrack(hash, track);
        await putTrack(track);
        say("Confirm in your wallet…");
        const receipt = await tx.send({
          address: VAULT,
          abi: pactAbi,
          functionName: "createPact",
          args: [termsFor(preset, USDC, stake, BigInt(deadlineAt)), DUEL_CAUSE, members, members.map((m) => refereeTask(m, aiReferee, text, salt))],
        });
        const created = parseEventLogs({ abi: pactCreatedAbi, logs: receipt.logs, eventName: "PactCreated" });
        const id = created[0]?.args.pactId ?? (await tx.client.readContract({ address: VAULT, abi: pactAbi, functionName: "nextPactId" }));
        savePactPending(address, { pactId: String(id), referee: aiReferee, salt, text });
        say("Last step: writing the track into the duel (one more confirmation)…");
        await tx.send({ address: PACT_DECLARATIONS, abi: pactDeclarationsAbi, functionName: "declare", args: [id, aiReferee, salt, text] });
        clearPactPending(address, String(id));
        onCreated(id);
        return;
      }
      const deadline = BigInt(Math.floor(Date.now() / 1000) + JOIN_BY[ji].mins * 60);
      const salt = newSalt();
      const refAddr = r as `0x${string}`;
      const tasks = members.map((m) => (what === "own" ? refereeTask(m, refAddr, words, salt) : chainTask(kind, m)));

      say("Confirm in your wallet…");
      const receipt = await tx.send({
        address: VAULT,
        abi: pactAbi,
        functionName: "createPact",
        args: [termsFor(preset, USDC, stake, deadline), kind === "duel" ? DUEL_CAUSE : BOND_CAUSE, members, tasks],
      });
      const created = parseEventLogs({ abi: pactCreatedAbi, logs: receipt.logs, eventName: "PactCreated" });
      const id = created[0]?.args.pactId ?? (await tx.client.readContract({ address: VAULT, abi: pactAbi, functionName: "nextPactId" }));

      if (what === "own" && PACT_DECLARATIONS) {
        savePactPending(address, { pactId: String(id), referee: refAddr, salt, text: words });
        say("Last step: telling the referee (one more confirmation)…");
        await tx.send({ address: PACT_DECLARATIONS, abi: pactDeclarationsAbi, functionName: "declare", args: [id, refAddr, salt, words] });
        clearPactPending(address, String(id));
      }
      onCreated(id);
    });
  }

  const goalInput =
    what !== "chain" ? (
      <textarea
        className="pledge-input"
        value={goal}
        onChange={(e) => setGoal(e.target.value)}
        placeholder={kind === "duel" ? "finishes chapter 3" : "submits their quarterly report"}
        rows={Math.min(3, Math.max(1, Math.ceil((goal.length || 1) / 28)))}
        maxLength={what === "ai" ? 200 : MAX_TEXT}
        disabled={locked}
        aria-label={kind === "duel" ? "What the race is" : "What everyone must do"}
        style={{ fontSize: "inherit" }}
      />
    ) : (
      <em style={{ color: "var(--accent)" }}>{chainPhrase}</em>
    );

  return (
    <div style={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: 24 }}>
    <section className="paper rise" style={{ width: "100%", maxWidth: 640, padding: "34px 40px 38px", rotate: "-.6deg" }}>
      <svg className="grain" style={{ opacity: 0.5 }} aria-hidden="true">
        <rect width="100%" height="100%" filter="url(#grain)" />
      </svg>
      <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 20 }}>
        <div className="eyebrow" style={{ display: "flex", justifyContent: "space-between" }}>
          <span>{kind === "duel" ? "A NEW DUEL" : "A NEW SIGNER BOND"}</span>
          <span>EDITABLE UNTIL CREATED</span>
        </div>

        <div className="serif pact-sentence">
          {kind === "duel" ? (
            <>
              <span>Whoever</span>
              {goalInput}
              <span>first takes the pot.</span>
            </>
          ) : (
            <>
              <span>Everyone</span>
              {goalInput}
              <span>, or their seal melts for the rest.</span>
            </>
          )}
        </div>

        <div className="whatpicks" style={{ marginTop: 0 }}>
          {kind === "duel" && (
            <button type="button" className={`chipsm${what === "ai" ? " on" : ""}`} disabled={!aiOn || locked} onClick={() => setWhat("ai")}>
              AI herald · drafts a shared track
            </button>
          )}
          <button type="button" className={`chipsm${what === "own" ? " on" : ""}`} disabled={!ownOn || locked} onClick={() => setWhat("own")}>
            Write our own · a referee confirms
          </button>
          <button type="button" className={`chipsm${what === "chain" ? " on" : ""}`} disabled={locked} onClick={() => setWhat("chain")}>
            {kind === "duel" ? "Vote on a proposal" : "Sign the multisig"} · proved on-chain
          </button>
        </div>
        {!ownOn && <div className="pledge-hints"><span className="bad">Write-your-own pacts need PactDeclarations (script 9) and VITE_PACT_DECLARATIONS.</span></div>}

        <label className="field">
          <span>{kind === "duel" ? "Who you’re racing: one address per line, up to 9" : "The other members, one per line"}</span>
          <textarea value={others} onChange={(e) => setOthers(e.target.value)} placeholder={"0x…\n0x…"} rows={kind === "duel" ? 2 : 3} spellCheck={false} disabled={locked} />
        </label>
        {bad.length > 0 && <div className="err">Not an address: {bad.join(", ")}</div>}
        {entries.length > 0 && others_n === 0 && bad.length === 0 && <div className="err">Add at least one other {kind === "duel" ? "racer" : "member"}: you’re already in.</div>}
        {members.length > max && <div className="err">At most {max} people, you included.</div>}
        {what === "ai" && aiReferee && members.some((m) => m.toLowerCase() === aiReferee.toLowerCase()) && <div className="err">The AI herald can’t race.</div>}
        {notSigners.length > 0 && (
          <div className="err">
            Not signers on the multisig ({shortAddr(MULTISIG)}): {notSigners.map((a) => shortAddr(a)).join(", ")}.
          </div>
        )}

        {what === "own" && (
          <label className="field">
            <span>The referee: someone outside the {kind === "duel" ? "duel" : "bond"} who confirms each person</span>
            <input value={referee} onChange={(e) => setReferee(e.target.value)} placeholder="0x…" spellCheck={false} disabled={locked} />
          </label>
        )}
        {what === "own" && refIsMember && <div className="err">The referee can’t be in the {kind === "duel" ? "duel" : "bond"}: they’d be judging their own share.</div>}
        {what === "own" && r && !isAddress(r) && <div className="err">The referee needs a full 0x address.</div>}
        {what === "own" && words && nBytes > MAX_TEXT && <div className="err">Too long: {nBytes}/{MAX_TEXT} bytes.</div>}

        <div className="formrow">
          <span>Each stakes</span>
          <div className="chips">
            {STAKES.map((v, i) => (
              <button key={i} className={`chipsm${i === si ? " on" : ""}`} disabled={locked} onClick={() => setSi(i)}>
                {fmtUsdc(v, 0)} USDC
              </button>
            ))}
          </div>
        </div>
        {what !== "ai" && (
        <div className="formrow">
          <span>Everyone joins, and it’s due, within</span>
          <div className="chips">
            {JOIN_BY.map((d, i) => (
              <button key={i} className={`chipsm${i === ji ? " on" : ""}`} disabled={locked} onClick={() => setJi(i)}>
                {d.label}
              </button>
            ))}
          </div>
        </div>
        )}
        <div className="formrow">
          <span>Melt speed</span>
          <div className="chips">
            {SPEEDS.map((id) => {
              const p = PRESETS.find((x) => x.id === id)!;
              return (
                <button key={id} disabled={demo || locked} className={`chipsm${!demo && id === speed ? " on" : ""}`} onClick={() => setSpeed(id)}>
                  {p.name} · {p.rate} {p.per}
                </button>
              );
            })}
          </div>
        </div>
        <label style={{ fontSize: 14, color: "var(--muted)", display: "flex", gap: 8, alignItems: "center" }}>
          <input type="checkbox" checked={demo} disabled={locked} onChange={(e) => setDemo(e.target.checked)} />
          Demo speed: melts 10% a minute
        </label>

      </div>
    </section>

    {what === "ai" && (
      <TrackPlanner
        goal={words}
        deadline={deadlineAt}
        setDeadline={(t) => !locked && setDeadlineAt(t)}
        setGoal={(g) => !locked && setGoal(g)}
        preset={preset}
        players={Math.max(2, members.length)}
        stakeLabel={`${fmtUsdc(stake)} each`}
        locked={locked}
        sealed={false}
        refereeOk={aiOn}
        onChange={setPlan}
      />
    )}

    <div style={{ width: "100%", maxWidth: 520, display: "flex", flexDirection: "column", gap: 10 }}>
      {tx.err && <div className="err">{tx.err}</div>}
      <button className="cta" disabled={!ok || !!tx.busy} onClick={create}>
        {tx.busy ??
          (kind === "duel"
            ? `${what === "ai" ? "Seal the track and throw down the challenge" : "Throw down the challenge"} · ${fmtUsdc(stake)} each`
            : `Draw up the bond · ${signersWord} · ${fmtUsdc(stake)} each`)}
      </button>
      <div className="muted" style={{ fontSize: 13, textAlign: "center" }}>
        Creating it costs nothing{what !== "chain" ? " beyond gas (two confirmations: create, then write the goal down)" : ""}. Everyone, you
        included, then stakes to join. If someone doesn’t join before the melt would start, it’s called off and every stake is refunded.
      </div>
    </div>
    </div>
  );
}

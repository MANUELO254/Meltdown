import { useState } from "react";
import { isAddress } from "viem";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import {
  ANY,
  APPROVED,
  BOND_CAUSE,
  CHAIN_ID,
  DUEL_CAUSE,
  GOVERNOR,
  MULTISIG,
  USDC,
  VAULT,
  VOTECAST,
  multisigAbi,
  pactAbi,
  vaultAbi,
} from "../lib/contracts";
import { PRESETS, termsFor, type PresetId } from "../lib/presets";
import { fmtUsdc, shortAddr } from "../lib/melt";
import { useTx } from "../hooks/useTx";
import type { Pact, PactKind } from "../hooks/usePacts";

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

// ---------------------------------------------------------------- the create form

const STAKES = [1_000_000n, 2_000_000n, 5_000_000n];
// Pacts need time for everyone to join before the deadline, so the shortest is 10 minutes.
const JOIN_BY = [
  { label: "10 min", mins: 10 },
  { label: "1 hour", mins: 60 },
  { label: "1 day", mins: 1440 },
];
const SPEEDS: PresetId[] = ["long", "normal", "urgent"];

function taskFor(kind: PactKind, member: `0x${string}`) {
  const who = BigInt(member);
  return kind === "duel"
    ? { chainId: BigInt(CHAIN_ID), emitter: GOVERNOR, topic0: VOTECAST, topic1: who, topic2: ANY, topic3: ANY }
    : { chainId: BigInt(CHAIN_ID), emitter: MULTISIG, topic0: APPROVED, topic1: ANY, topic2: who, topic3: ANY };
}

export function PactForm({ kind, onCreated }: { kind: "duel" | "bond"; onCreated: (id: bigint) => void }) {
  const { address } = useAccount();
  const tx = useTx();
  const [others, setOthers] = useState("");
  const [si, setSi] = useState(1);
  const [ji, setJi] = useState(0);
  const [speed, setSpeed] = useState<PresetId>("normal");
  const [demo, setDemo] = useState(true);

  const entries = others
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const bad = entries.filter((a) => !isAddress(a));
  const good = entries.filter((a) => isAddress(a)) as `0x${string}`[];
  const members: `0x${string}`[] = address ? [address] : [];
  for (const a of good) if (!members.some((m) => m.toLowerCase() === a.toLowerCase())) members.push(a);

  const needed = kind === "duel" ? 2 : 2;
  const max = kind === "duel" ? 2 : 10;
  const countOk = members.length >= needed && members.length <= max;

  // for a bond, every member must be a signer on the multisig
  const { data: signerChecks } = useReadContracts({
    contracts: members.map((m) => ({ address: MULTISIG, abi: multisigAbi, functionName: "isSigner" as const, args: [m] as const })),
    query: { enabled: kind === "bond" && members.length > 0 },
  });
  const notSigners = kind === "bond" ? members.filter((_, i) => signerChecks?.[i]?.status === "success" && signerChecks[i].result === false) : [];

  const preset = PRESETS.find((p) => p.id === (demo ? "demo" : speed))!;
  const stake = STAKES[si];
  const ok = !!address && countOk && bad.length === 0 && notSigners.length === 0;

  function create() {
    tx.run("Creating…", async (say) => {
      if (!tx.client || !address) throw new Error("Connect your wallet first.");
      const deadline = BigInt(Math.floor(Date.now() / 1000) + JOIN_BY[ji].mins * 60);
      say("Confirm in your wallet…");
      await tx.send({
        address: VAULT,
        abi: pactAbi,
        functionName: "createPact",
        args: [termsFor(preset, USDC, stake, deadline), kind === "duel" ? DUEL_CAUSE : BOND_CAUSE, members, members.map((m) => taskFor(kind, m))],
      });
      const id = await tx.client.readContract({ address: VAULT, abi: pactAbi, functionName: "nextPactId" });
      onCreated(id);
    });
  }

  return (
    <section className="paper rise" style={{ width: "100%", maxWidth: 620, padding: "34px 40px 38px", rotate: "-.6deg" }}>
      <svg className="grain" style={{ opacity: 0.5 }} aria-hidden="true">
        <rect width="100%" height="100%" filter="url(#grain)" />
      </svg>
      <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 20 }}>
        <div className="eyebrow">{kind === "duel" ? "A NEW DUEL" : "A NEW SIGNER BOND"}</div>
        <h2 className="serif" style={{ margin: 0, fontSize: 34, lineHeight: 1.15, fontWeight: 700 }}>
          {kind === "duel" ? (
            <>
              Whoever <em style={{ color: "var(--accent)" }}>votes first</em> takes what the other melts.
            </>
          ) : (
            <>
              Everyone <em style={{ color: "var(--accent)" }}>signs</em>, or their seal melts for the rest.
            </>
          )}
        </h2>

        <label className="field">
          <span>{kind === "duel" ? "Your opponent’s address" : "The other signers, one per line"}</span>
          {kind === "duel" ? (
            <input value={others} onChange={(e) => setOthers(e.target.value)} placeholder="0x…" spellCheck={false} />
          ) : (
            <textarea value={others} onChange={(e) => setOthers(e.target.value)} placeholder={"0x…\n0x…"} rows={3} spellCheck={false} />
          )}
        </label>
        {bad.length > 0 && <div className="err">Not an address: {bad.join(", ")}</div>}
        {notSigners.length > 0 && (
          <div className="err">
            Not signers on the multisig ({shortAddr(MULTISIG)}): {notSigners.map((a) => shortAddr(a)).join(", ")}. Deploy one with these
            signers (script 6) and set VITE_MULTISIG.
          </div>
        )}

        <div className="formrow">
          <span>Each stakes</span>
          <div className="chips">
            {STAKES.map((v, i) => (
              <button key={i} className={`chipsm${i === si ? " on" : ""}`} onClick={() => setSi(i)}>
                {fmtUsdc(v, 0)} USDC
              </button>
            ))}
          </div>
        </div>
        <div className="formrow">
          <span>{kind === "duel" ? "Join and vote within" : "Join and sign within"}</span>
          <div className="chips">
            {JOIN_BY.map((d, i) => (
              <button key={i} className={`chipsm${i === ji ? " on" : ""}`} onClick={() => setJi(i)}>
                {d.label}
              </button>
            ))}
          </div>
        </div>
        <div className="formrow">
          <span>Melt speed</span>
          <div className="chips">
            {SPEEDS.map((id) => {
              const p = PRESETS.find((x) => x.id === id)!;
              return (
                <button key={id} disabled={demo} className={`chipsm${!demo && id === speed ? " on" : ""}`} onClick={() => setSpeed(id)}>
                  {p.name} · {p.rate} {p.per}
                </button>
              );
            })}
          </div>
        </div>
        <label style={{ fontSize: 14, color: "var(--muted)", display: "flex", gap: 8, alignItems: "center" }}>
          <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} />
          Demo speed: melts 10% a minute
        </label>

        {tx.err && <div className="err">{tx.err}</div>}
        <button className="cta" disabled={!ok || !!tx.busy} onClick={create}>
          {tx.busy ??
            (kind === "duel"
              ? `Throw down the challenge · ${fmtUsdc(stake)} each`
              : `Draw up the bond · ${members.length} signers · ${fmtUsdc(stake)} each`)}
        </button>
        <div className="muted" style={{ fontSize: 13, textAlign: "center" }}>
          Creating it costs nothing. Everyone, you included, then stakes to join. If someone doesn’t join in time, the pact is called off
          and every stake is refunded.
        </div>
      </div>
    </section>
  );
}

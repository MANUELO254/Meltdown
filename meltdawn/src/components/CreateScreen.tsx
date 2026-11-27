import { useEffect, useState } from "react";
import { useAccount, useReadContract, useWaitForTransactionReceipt, useWriteContract } from "wagmi";
import { ANY, CHAIN_ID, GOVERNOR, SINK, USDC, VAULT, VOTECAST, erc20Abi, vaultAbi } from "../lib/contracts";
import { PRESETS, termsFor, type PresetId } from "../lib/presets";
import { fmtUsdc } from "../lib/melt";
import { HEAT, HeatDial } from "./HeatDial";
import { friendly } from "../lib/errors";
import { IceBlock } from "./IceBlock";

const STAKES = [1_000_000n, 2_000_000n, 5_000_000n];
const DEADLINES = [
  { text: "two minutes", mins: 2 },
  { text: "an hour", mins: 60 },
  { text: "a day", mins: 1440 },
];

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
  const [si, setSi] = useState(1);
  const [di, setDi] = useState(0);
  const [dial, setDial] = useState<PresetId>("normal");
  const [demo, setDemo] = useState(true);

  const stake = STAKES[si];
  const dl = DEADLINES[di];
  const presetId: PresetId = demo ? "demo" : dial;
  const preset = PRESETS.find((p) => p.id === presetId)!;
  const heat = HEAT[presetId];

  const { data: nextId } = useReadContract({ address: VAULT, abi: vaultAbi, functionName: "nextId" });
  const { data: allowance, refetch: refetchAllowance } = useReadContract({
    address: USDC,
    abi: erc20Abi,
    functionName: "allowance",
    args: address ? [address, VAULT] : undefined,
    query: { enabled: !!address },
  });
  const { data: balance } = useReadContract({
    address: USDC,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  const { writeContract, data: hash, isPending, error, reset } = useWriteContract();
  const { isLoading: mining, isSuccess } = useWaitForTransactionReceipt({ hash });
  const [action, setAction] = useState<"approve" | "stake" | null>(null);
  const sealed = isSuccess && action === "stake";
  const busy = isPending || mining;

  useEffect(() => {
    if (isSuccess && action === "approve") {
      refetchAllowance();
      setAction(null);
      reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuccess, action]);

  const needsApproval = (allowance ?? 0n) < stake;
  const tooPoor = balance !== undefined && balance < stake;
  const ready = !!address && chainId === CHAIN_ID && !tooPoor;

  function approve() {
    setAction("approve");
    writeContract({ address: USDC, abi: erc20Abi, functionName: "approve", args: [VAULT, stake] });
  }

  function seal() {
    if (!address) return;
    const deadline = BigInt(Math.floor(Date.now() / 1000) + dl.mins * 60);
    setAction("stake");
    writeContract({
      address: VAULT,
      abi: vaultAbi,
      functionName: "createSolo",
      args: [
        termsFor(preset, USDC, stake, deadline),
        SINK,
        { chainId: BigInt(CHAIN_ID), emitter: GOVERNOR, topic0: VOTECAST, topic1: BigInt(address), topic2: ANY, topic3: ANY },
        [],
      ],
    });
  }

  // changing the pledge after sealing starts a fresh one
  function change(fn: () => void) {
    if (sealed) {
      setAction(null);
      reset();
    }
    fn();
  }

  const coins = Number(stake / 1_000_000n);
  const pledgeNo = String(Number(nextId ?? 0n) + 1).padStart(3, "0");
  const half = fmtUsdc(stake / 2n);

  return (
    <>
      <div className="warmth" aria-hidden="true" style={{ background: `radial-gradient(ellipse,rgba(255,190,110,${heat.warmth}),rgba(255,190,110,0) 62%)` }} />

      <main style={{ maxWidth: 780, display: "flex", flexDirection: "column", alignItems: "center", gap: 34 }}>
        {/* ---------------------------------------------------- the pledge */}
        <section className="rise" style={{ position: "relative", width: "100%", maxWidth: 640 }}>
          <div className="paper" style={{ transform: "rotate(-1.2deg)", padding: "40px 46px 54px" }}>
            <svg className="grain" style={{ opacity: 0.55, borderRadius: 6 }} aria-hidden="true">
              <rect width="100%" height="100%" filter="url(#grain)" />
            </svg>
            <div className="eyebrow" style={{ position: "relative", display: "flex", justifyContent: "space-between", letterSpacing: ".16em" }}>
              <span>PLEDGE Nº {pledgeNo}</span>
              <span>BASE SEPOLIA</span>
            </div>
            <p className="serif" style={{ position: "relative", margin: "22px 0 0", fontSize: 38, lineHeight: 1.38, fontWeight: 500, letterSpacing: "-.01em" }}>
              I will <em style={{ fontWeight: 700, color: "var(--accent)" }}>vote on the proposal</em> within{" "}
              <button type="button" className="token gold" aria-label="Change deadline" onClick={() => change(() => setDi((di + 1) % 3))}>
                {dl.text}
              </button>
              , or let{" "}
              <button type="button" className="token green" aria-label="Change stake" onClick={() => change(() => setSi((si + 1) % 3))}>
                {fmtUsdc(stake)} USDC
              </button>{" "}
              melt — never more than half.
            </p>

            <div className="sig" style={{ position: "relative", marginTop: 34, maxWidth: 300 }}>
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
                Signed · {address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "your wallet"}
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
            <HeatDial value={presetId} onChange={setDial} locked={demo} />
            <IceBlock drip={heat.drip} label={`Your stake frozen in ice, melting ${preset.rate} ${preset.per}`} />
          </div>
          <div className="muted" style={{ fontSize: 16, marginTop: -6 }}>
            Melts {preset.rate} {preset.per} after the deadline. Never past {half}.
          </div>
        </section>

        {/* ---------------------------------------------------- the action */}
        <div className="rise" style={{ animationDelay: ".3s", width: "100%", maxWidth: 440, display: "flex", flexDirection: "column", gap: 14, alignItems: "center" }}>
          {error && (
            <div className="err" style={{ width: "100%" }}>
              {friendly(error)}
            </div>
          )}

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
            <button className="cta" onClick={onDone}>
              Sealed. Watch it melt
            </button>
          ) : needsApproval ? (
            <button className="cta" disabled={!ready || busy} onClick={approve}>
              {busy ? "Approving…" : `Approve ${fmtUsdc(stake)} USDC`}
            </button>
          ) : (
            <button className="cta" disabled={!ready || busy} onClick={seal}>
              {busy ? "Sealing…" : `Seal it with ${fmtUsdc(stake)} USDC`}
            </button>
          )}

          <label style={{ fontSize: 14, color: "var(--muted)", display: "flex", gap: 8, alignItems: "center" }}>
            <input type="checkbox" checked={demo} onChange={(e) => change(() => setDemo(e.target.checked))} />
            Demo speed: melts by the minute
          </label>
        </div>
      </main>
    </>
  );
}

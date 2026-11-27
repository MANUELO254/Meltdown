import { useAccount, useConnect, useDisconnect, useReadContract, useSwitchChain } from "wagmi";
import { CHAIN_ID, USDC, erc20Abi } from "../lib/contracts";
import { fmtUsdc, shortAddr } from "../lib/melt";

export type Tab = "create" | "commitments" | "watching" | "duel" | "bond";

const TABS: { id: Tab; label: string }[] = [
  { id: "create", label: "Create" },
  { id: "commitments", label: "Commitments" },
  { id: "watching", label: "Watching" },
  { id: "duel", label: "Duel" },
  { id: "bond", label: "Signer bond" },
];

/** The waxing moon: a crescent lit on the right. */
export function Moon({ size = 24 }: { size?: number }) {
  return (
    <svg className="moon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" style={{ fill: "var(--accent)" }} opacity=".16" />
      <path d="M12 3A9 9 0 0 1 12 21A5 9 0 0 0 12 3Z" style={{ fill: "var(--accent)" }} />
    </svg>
  );
}

export function Header({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const { address, chainId, isConnected } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  const wrongChain = isConnected && chainId !== CHAIN_ID;

  const { data: balance } = useReadContract({
    address: USDC,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address && !wrongChain, refetchInterval: 10000 },
  });

  const injected = connectors[0];

  return (
    <header className="hdr">
      <div className="brand">
        <Moon />
        <span>
          Melt<em>Dawn</em>
        </span>
      </div>

      <nav className="nav">
        {TABS.map((t) => (
          <button key={t.id} className={t.id === tab ? "on" : ""} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {wrongChain && (
          <button className="pill warn" onClick={() => switchChain({ chainId: CHAIN_ID })}>
            Switch to Base Sepolia
          </button>
        )}
        {isConnected && !wrongChain && balance !== undefined && <span className="pill">{fmtUsdc(balance)} USDC</span>}
        {isConnected ? (
          <button className="pill" style={{ cursor: "pointer" }} onClick={() => disconnect()} title="Disconnect">
            {shortAddr(address)}
          </button>
        ) : (
          <button
            className="pill"
            style={{ cursor: "pointer", fontWeight: 600 }}
            disabled={isPending || !injected}
            onClick={() => injected && connect({ connector: injected })}
          >
            {isPending ? "Connecting…" : "Connect wallet"}
          </button>
        )}
      </div>
    </header>
  );
}

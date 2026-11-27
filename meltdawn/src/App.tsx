import { useState } from "react";
import { Header, type Tab } from "./components/Header";
import { CreateScreen } from "./components/CreateScreen";
import { CommitmentsScreen } from "./components/CommitmentsScreen";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { DuelScreen } from "./components/DuelScreen";
import { BondScreen } from "./components/BondScreen";
import { WatchingScreen } from "./components/WatchingScreen";

/** Shared SVG pieces: paper grain, the lava metaball filter, and gradients. */
export function Defs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <filter id="grain">
          <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="3" stitchTiles="stitch" />
          <feColorMatrix values="0 0 0 0 .42  0 0 0 0 .36  0 0 0 0 .28  0 0 0 .2 0" />
        </filter>
        {/* Blur, then crush alpha: blobs merge and pinch apart like real lava. */}
        <filter id="goo-lava" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="7" result="b" />
          <feColorMatrix in="b" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -12" result="g" />
          <feComposite in="SourceGraphic" in2="g" operator="atop" />
        </filter>
        <linearGradient id="heat" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#5DB7E0" />
          <stop offset=".5" stopColor="#F2B84B" />
          <stop offset="1" stopColor="#E0552E" />
        </linearGradient>
        {/* duel: molten metal + heat haze */}
        <filter id="goo-metal" x="-25%" y="-30%" width="150%" height="160%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="b" />
          <feColorMatrix in="b" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" result="g" />
          <feComposite in="SourceGraphic" in2="g" operator="atop" />
        </filter>
        <filter id="haze" x="-15%" y="-30%" width="130%" height="160%">
          <feTurbulence type="turbulence" baseFrequency="0.014 0.07" numOctaves="2" seed="4" result="t">
            <animate attributeName="baseFrequency" dur="3.2s" values="0.014 0.07;0.018 0.1;0.012 0.06;0.014 0.07" repeatCount="indefinite" />
          </feTurbulence>
          <feDisplacementMap in="SourceGraphic" in2="t" scale="7" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <linearGradient id="goldTop" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFF4C6" />
          <stop offset=".45" stopColor="#F2C65A" />
          <stop offset="1" stopColor="#D9A231" />
        </linearGradient>
        <linearGradient id="goldFront" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#E5B444" />
          <stop offset=".55" stopColor="#B9852A" />
          <stop offset="1" stopColor="#8A5A12" />
        </linearGradient>
        <linearGradient id="sheenGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".85" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id="ingotClip">
          <polygon points="26,6 134,6 148,26 12,26" />
          <polygon points="12,26 148,26 158,70 2,70" />
        </clipPath>
        <radialGradient id="molten" cx="50%" cy="40%" r="60%">
          <stop offset="0" stopColor="#FFFBE0" />
          <stop offset=".35" stopColor="#FFD25A" />
          <stop offset=".75" stopColor="#FF8A2A" />
          <stop offset="1" stopColor="#C2410C" />
        </radialGradient>
        {/* signer bond: plum wax */}
        <filter id="goo-wax" x="-30%" y="-30%" width="160%" height="180%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="4" result="b" />
          <feColorMatrix in="b" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -9" result="g" />
          <feComposite in="SourceGraphic" in2="g" operator="atop" />
        </filter>
        <radialGradient id="amberWax" cx="36%" cy="30%" r="75%">
          <stop offset="0" stopColor="#F6C878" />
          <stop offset=".45" stopColor="#B7791F" />
          <stop offset="1" stopColor="#6B3F06" />
        </radialGradient>
        <radialGradient id="plumWax" cx="36%" cy="30%" r="75%">
          <stop offset="0" stopColor="#D68AB2" />
          <stop offset=".45" stopColor="#9B3D6E" />
          <stop offset="1" stopColor="#4E1734" />
        </radialGradient>
        <linearGradient id="copper" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F3B58A" />
          <stop offset=".45" stopColor="#B8642E" />
          <stop offset="1" stopColor="#7A3A14" />
        </linearGradient>
      </defs>
    </svg>
  );
}

const TABS: Tab[] = ["create", "commitments", "watching", "duel", "bond"];

/** Invite links look like ?tab=duel&pact=4, so a second wallet lands on the right pact. */
function fromUrl(): { tab: Tab; pact: bigint | null } {
  const q = new URLSearchParams(location.search);
  const t = q.get("tab") as Tab | null;
  const p = q.get("pact");
  return { tab: t && TABS.includes(t) ? t : "create", pact: p && /^\d+$/.test(p) ? BigInt(p) : null };
}

export default function App() {
  const [{ tab, pact }, setNav] = useState(fromUrl);
  const setTab = (t: Tab) => {
    const u = new URL(location.href);
    u.searchParams.set("tab", t);
    u.searchParams.delete("pact");
    history.replaceState(null, "", u);
    setNav({ tab: t, pact: null });
  };

  return (
    <div className={`app theme-${tab}`}>
      <Defs />
      <svg className="grain" aria-hidden="true">
        <rect width="100%" height="100%" filter="url(#grain)" />
      </svg>

      <Header tab={tab} setTab={setTab} />

      <ErrorBoundary key={tab}>
        {tab === "create" ? (
          <CreateScreen onDone={() => setTab("commitments")} />
        ) : tab === "commitments" ? (
          <CommitmentsScreen onCreate={() => setTab("create")} />
        ) : tab === "watching" ? (
          <WatchingScreen />
        ) : tab === "duel" ? (
          <DuelScreen initialPact={pact} />
        ) : (
          <BondScreen initialPact={pact} />
        )}
      </ErrorBoundary>
    </div>
  );
}

// The track drawn as a trail from "now" to the deadline: one flag per step, a buffer before the
// deadline, the grace period, and the stake waiting in ice at the end.

export type FlagState = "plan" | "late" | "pass" | "fail" | "next" | "wait" | "miss";

const DN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const p2 = (n: number) => String(n).padStart(2, "0");
export const hm = (t: number) => {
  const d = new Date(t * 1000);
  return `${p2(d.getHours())}:${p2(d.getMinutes())}`;
};
export const dayShort = (t: number) => {
  const d = new Date(t * 1000);
  return `${DN[d.getDay()]} ${d.getDate()}`;
};
export const dayLong = (t: number) =>
  new Date(t * 1000).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
export const when = (t: number) => `${dayLong(t)}, ${hm(t)}`;

/** "26½ hours", "45 minutes", "3 days" */
export function span(sec: number): string {
  const s = Math.max(0, sec);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} minute${Math.round(s / 60) === 1 ? "" : "s"}`;
  if (s < 3 * 86400) {
    const h = s / 3600, w = Math.floor(h), half = h - w >= 0.25 && h - w < 0.75, up = h - w >= 0.75;
    const n = up ? w + 1 : w;
    return `${n || ""}${half ? "½" : ""} hour${n === 1 && !half ? "" : "s"}`;
  }
  const d = Math.round(s / 86400);
  return `${d} days`;
}

const X0 = 70, XR = 790;
const yOf = (x: number) => 160 + 15 * Math.sin((x - X0) / 92);
const seg = (a: number, b: number) => {
  let d = "";
  const n = Math.max(2, Math.ceil((b - a) / 7));
  for (let i = 0; i <= n; i++) {
    const x = a + ((b - a) * i) / n;
    d += `${i ? " L" : "M"}${x.toFixed(1)} ${yOf(x).toFixed(1)}`;
  }
  return d;
};

const TICKS = [60, 300, 600, 1800, 3600, 3 * 3600, 6 * 3600, 12 * 3600, 86400, 2 * 86400, 7 * 86400];

export function TrackMap({
  start,
  deadline,
  steps,
  now,
  graceText,
  iceText,
  iceSub,
  drafting,
  empty,
  melting,
  label,
}: {
  start: number;
  deadline: number;
  steps: { due: number; state: FlagState }[];
  /** Live views: where "now" is. */
  now?: number;
  graceText: string;
  iceText: string;
  iceSub: string;
  drafting?: boolean;
  empty?: boolean;
  melting?: boolean;
  label: string;
}) {
  const total = Math.max(60, deadline - start);
  const last = steps.length ? steps[steps.length - 1].due : deadline;
  const lateMode = !empty && last > deadline;
  const spanS = lateMode ? (last - start) * 1.04 : total;
  const pxs = (XR - X0) / spanS;
  const xOf = (t: number) => X0 + Math.max(0, t - start) * pxs;
  const xD = xOf(deadline);
  const lastX = xOf(last);

  const step = TICKS.find((s) => spanS / s <= 8) ?? 7 * 86400;
  const ticks: { x: number; label: string }[] = [];
  const first = Math.ceil(start / step) * step;
  for (let t = first; t < start + spanS; t += step) {
    const d = new Date(t * 1000);
    const lab = step >= 86400 ? `${DN[d.getDay()]} ${d.getDate()}` : spanS > 86400 ? `${DN[d.getDay()]} ${p2(d.getHours())}h` : hm(t);
    ticks.push({ x: xOf(t), label: lab });
  }

  const flagLabel = (t: number) => (total < 86400 ? hm(t) : total < 7 * 86400 ? `${DN[new Date(t * 1000).getDay()]} ${hm(t)}` : dayShort(t));
  const color = (s: FlagState) =>
    s === "late" || s === "fail" || s === "miss" ? "#B8441A" : s === "wait" ? "#C9BFA6" : "var(--accent)";
  const showBuffer = !empty && !lateMode && steps.length > 0 && !now;
  const nowX = now !== undefined ? Math.min(Math.max(xOf(now), X0), 872) : null;

  return (
    <div role="img" aria-label={label} style={{ position: "relative" }}>
      <svg viewBox="0 0 1000 272" width="100%" style={{ display: "block", overflow: "visible" }}>
        <defs>
          <pattern id="tk-hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="3.5" height="9" fill="rgba(184,68,26,.16)" />
          </pattern>
          <linearGradient id="tk-ice" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#FFFFFF" />
            <stop offset=".4" stopColor="#DDF1FA" />
            <stop offset="1" stopColor="#A9D6EC" />
          </linearGradient>
          <linearGradient id="tk-goldbar" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#A86F14" />
            <stop offset=".35" stopColor="#FBE39A" />
            <stop offset=".6" stopColor="#E7B84B" />
            <stop offset="1" stopColor="#96600F" />
          </linearGradient>
        </defs>

        {lateMode && (
          <>
            <rect x={xD} y="46" width={lastX + 30 - xD} height="188" rx="10" fill="url(#tk-hatch)" />
            <text x={(xD + lastX + 30) / 2} y="226" textAnchor="middle" fontSize="12" fontWeight="700" fill="#B8441A" letterSpacing="1.2">
              PAST THE DEADLINE
            </text>
          </>
        )}
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={t.x} x2={t.x} y1="238" y2="230" stroke="#CFC3A7" strokeWidth="1.4" />
            <text x={t.x} y="262" textAnchor="middle" fontSize="12" fill="#8C8577">
              {t.label}
            </text>
          </g>
        ))}
        <line x1="40" x2={lateMode ? lastX + 30 : xD} y1="238" y2="238" stroke="#E3D8C1" strokeWidth="1.4" />

        <path
          d={seg(X0, xD)}
          fill="none"
          stroke="var(--accent-soft)"
          strokeWidth="16"
          strokeLinecap="round"
          pathLength={1}
          strokeDasharray="1 1"
          className={drafting ? "tk-draw" : undefined}
        />
        <path
          d={seg(X0, xD)}
          fill="none"
          stroke={empty ? "#C9BFA6" : "var(--accent)"}
          strokeWidth="3"
          strokeLinecap="round"
          pathLength={1}
          strokeDasharray={empty ? ".012 .012" : "1 1"}
          className={drafting ? "tk-draw" : undefined}
        />
        {nowX !== null && nowX > X0 && <path d={seg(X0, Math.min(nowX, xD))} fill="none" stroke="var(--accent-deep)" strokeWidth="5" strokeLinecap="round" />}
        <path d={seg(xD, 872)} fill="none" stroke={lateMode || melting ? "#B8441A" : "#C98A1E"} strokeWidth="3" strokeLinecap="round" strokeDasharray="7 7" />
        {showBuffer && (
          <g className={drafting ? "tk-show" : undefined}>
            <path d={seg(lastX, xD)} fill="none" stroke="var(--accent)" strokeOpacity=".28" strokeWidth="16" strokeLinecap="round" />
            <text x={xD - 8} y={yOf((lastX + xD) / 2) + 34} textAnchor="end" fontSize="12" fontWeight="700" fill="var(--accent-deep)">
              {span(deadline - last)} buffer
            </text>
          </g>
        )}

        <g transform={`translate(${X0} ${yOf(X0)})`}>
          <circle r="8" fill="var(--accent)" className="tk-ping" />
          <circle r="7" fill="var(--accent)" stroke="#FFFDF6" strokeWidth="3" />
          <text y="30" textAnchor="middle" fontSize="12" fontWeight="700" fill="#1E2A22">
            {now !== undefined ? "SEALED" : "NOW"}
          </text>
          <text y="45" textAnchor="middle" fontSize="11" fill="#8C8577">
            {dayShort(start)} · {hm(start)}
          </text>
        </g>

        <g transform={`translate(${xD} 44)`}>
          <line y1="-6" y2="194" stroke="#1E2A22" strokeWidth="2.2" />
          <rect x="-62" y="-44" width="124" height="38" rx="8" fill="#1E2A22" />
          <text y="-29" textAnchor="middle" fontSize="10" fontWeight="700" fill="#F6E3A8" letterSpacing="1.4">
            DEADLINE
          </text>
          <text y="-14" textAnchor="middle" fontSize="12" fontWeight="600" fill="#FFFDF6">
            {dayShort(deadline)} · {hm(deadline)}
          </text>
        </g>

        <text x={(Math.max(xD, lateMode ? lastX + 30 : xD) + 872) / 2 + (lateMode ? 0 : 6)} y={yOf(836) - 22} textAnchor="middle" fontSize="12" fontWeight="600" fill={lateMode || melting ? "#B8441A" : "#C98A1E"}>
          {lateMode ? "melting" : graceText}
        </text>

        <g transform="translate(918 146)">
          <g className={melting ? "tk-melt fast" : "tk-melt"}>
            <rect x="-30" y="-30" width="60" height="58" rx="14" fill="url(#tk-ice)" stroke="#A9D6EC" strokeWidth="1.5" />
            <ellipse cx="0" cy="2" rx="17" ry="7" fill="url(#tk-goldbar)" opacity=".85" transform="rotate(-12)" />
            <path d="M-20 -20 h18" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity=".9" />
          </g>
          <ellipse cx="0" cy="32" rx={melting ? 46 : 36} ry="6" fill="rgba(150,205,232,.45)" />
          <circle cx="-8" cy="30" r="3" fill="#BFE3F3" className="tk-drop" />
          {melting && <circle cx="10" cy="30" r="2.6" fill="#9ED0E8" className="tk-drop late" />}
          <text y="56" textAnchor="middle" fontFamily="var(--serif)" fontSize="16" fontWeight="900" fill="#1E2A22">
            {iceText}
          </text>
          <text y="72" textAnchor="middle" fontSize="11" fill="#8C8577">
            {iceSub}
          </text>
        </g>

        {empty && (
          <text x={(X0 + xD) / 2} y="112" textAnchor="middle" fontFamily="var(--serif)" fontStyle="italic" fontSize="20" fill="#8C8577">
            your checkpoints will land here
          </text>
        )}

        {!empty &&
          steps.map((s, i) => {
            const x = xOf(s.due), y = yOf(x);
            const top = i % 2 ? -84 : -56;
            const c = color(s.state);
            const delay = 0.3 + ((x - X0) / (XR - X0)) * 1.5;
            const mark =
              s.state === "pass" ? "M-4.5 .5l3 3 6-6.5" : s.state === "fail" ? "M-3.5 -3.5l7 7 M3.5 -3.5l-7 7" : s.state === "miss" ? "M0 -4v4.5 M0 3.6v.4" : "";
            const filled = s.state === "pass" || s.state === "fail" || s.state === "miss";
            return (
              <g key={i} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
                <g className={drafting ? "tk-pop" : undefined} style={drafting ? { animationDelay: `${delay.toFixed(2)}s` } : undefined}>
                  <line y1="0" y2={top} stroke="#6B4626" strokeWidth="2.4" strokeLinecap="round" opacity={s.state === "wait" ? 0.45 : 1} />
                  <g transform={`translate(0 ${top})`}>
                    <path fill={c} d="M1 0 C 11 -3 21 3 34 0 L 27 9 L 34 18 C 21 21 11 15 1 18 Z">
                      <animate
                        attributeName="d"
                        dur={`${1.5 + (i % 3) * 0.3}s`}
                        repeatCount="indefinite"
                        values="M1 0 C 11 -3 21 3 34 0 L 27 9 L 34 18 C 21 21 11 15 1 18 Z;M1 0 C 11 3 21 -3 34 1 L 27 10 L 34 19 C 21 15 11 21 1 18 Z;M1 0 C 11 -3 21 3 34 0 L 27 9 L 34 18 C 21 21 11 15 1 18 Z"
                      />
                    </path>
                    <text x="13" y="13" textAnchor="middle" fontSize="11" fontWeight="700" fill="#FFFFFF">
                      {i + 1}
                    </text>
                  </g>
                  <text x="-3" y={top - 10} textAnchor="start" fontSize="12" fontWeight="600" fill={s.state === "late" ? "#B8441A" : "#5A6359"}>
                    {flagLabel(s.due)}
                  </text>
                  <circle r={filled ? 10 : 6.5} fill={filled ? c : "#FFFDF6"} stroke={c} strokeWidth={filled ? 2.5 : 3} className={s.state === "next" ? "tk-next" : undefined} />
                  {mark && <path d={mark} fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />}
                </g>
              </g>
            );
          })}

        {nowX !== null && nowX - X0 > 46 && (
          <g transform={`translate(${nowX.toFixed(1)} ${(yOf(nowX) + 16).toFixed(1)})`}>
            <path d="M0 0 L-7 10 H7 Z" fill={melting ? "#B8441A" : "#1E2A22"} />
            <text y="26" textAnchor="middle" fontSize="11" fontWeight="700" fill="#1E2A22">
              NOW
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

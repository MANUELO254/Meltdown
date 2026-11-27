import type { PresetId } from "../lib/presets";

export type Heat = { frac: number; color: string; rate: string; per: string; drip: number; warmth: number };

/** How each preset looks on the dial and in the ice. */
export const HEAT: Record<PresetId, Heat> = {
  long: { frac: 0.125, color: "#5DB7E0", rate: "15%", per: "PER WEEK", drip: 4.2, warmth: 0.16 },
  normal: { frac: 0.5, color: "#F2B84B", rate: "10%", per: "PER DAY", drip: 2.6, warmth: 0.3 },
  urgent: { frac: 0.875, color: "#E0552E", rate: "2%", per: "PER HOUR", drip: 1.3, warmth: 0.46 },
  demo: { frac: 1, color: "#E0552E", rate: "10%", per: "PER MIN", drip: 0.9, warmth: 0.52 },
};

const ARC = 402.1; // 240° of a r=96 circle
const CIRC = 603.2;
/** The 240° arc from 150° (lower left) clockwise over the top to 30° (lower right).
 *  Drawn as a path rather than a rotated circle, so the left-to-right heat
 *  gradient stays cold on the left and hot on the right. */
const ARC_PATH = "M36.86 168 A96 96 0 1 1 203.14 168";

const DETENTS: { id: PresetId; name: string; per: string; style: React.CSSProperties }[] = [
  { id: "long", name: "Long goal", per: "15% a week", style: { left: 4, top: 132, width: 76, textAlign: "right" } },
  { id: "normal", name: "Normal", per: "10% a day", style: { left: 150, top: 0, width: 80, textAlign: "center" } },
  { id: "urgent", name: "Urgent", per: "2% an hour", style: { left: 300, top: 132, width: 76, textAlign: "left" } },
];

export function HeatDial({
  value,
  onChange,
  locked,
}: {
  value: PresetId;
  onChange: (p: PresetId) => void;
  /** Demo speed forces the dial to max and disables the detents. */
  locked?: boolean;
}) {
  const h = HEAT[value];
  const angle = 150 + h.frac * 240;

  const ticks = Array.from({ length: 25 }, (_, i) => {
    const a = ((150 + i * 10) * Math.PI) / 180;
    const major = i % 6 === 0;
    const r2 = major ? 66 : 70;
    return {
      x1: 120 + 76 * Math.cos(a),
      y1: 120 + 76 * Math.sin(a),
      x2: 120 + r2 * Math.cos(a),
      y2: 120 + r2 * Math.sin(a),
      lit: i / 24 <= h.frac,
      major,
    };
  });

  return (
    <div className="dial">
      <svg viewBox="0 0 240 240" width="240" height="240" aria-hidden="true" style={{ position: "absolute", left: 70, top: 30, overflow: "visible" }}>
        <path d={ARC_PATH} fill="none" stroke="#E3D8C1" strokeWidth="14" strokeLinecap="round" />
        <path
          className="dial-arc"
          d={ARC_PATH}
          fill="none"
          stroke="url(#heat)"
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={`${(h.frac * ARC).toFixed(1)} ${CIRC}`}
          style={{ filter: `drop-shadow(0 0 6px ${h.color})` }}
        />
        {ticks.map((t, i) => (
          <line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke={t.lit ? "#7A7466" : "#D6CBB3"} strokeWidth={t.major ? 2.2 : 1.3} strokeLinecap="round" />
        ))}
      </svg>

      <div className="knob" aria-hidden="true">
        <div className="knob-turn" style={{ transform: `rotate(${angle - 270}deg)` }}>
          <span className="knob-notch" style={{ background: h.color, boxShadow: `0 0 8px ${h.color}` }} />
        </div>
        <div className="knob-screen">
          <b style={{ color: h.color, textShadow: `0 0 10px ${h.color}` }}>{h.rate}</b>
          <small>{h.per}</small>
        </div>
      </div>

      {DETENTS.map((d) => (
        <button
          key={d.id}
          type="button"
          className={`detent${d.id === value ? " on" : ""}`}
          aria-pressed={d.id === value}
          disabled={locked}
          onClick={() => onChange(d.id)}
          style={{ ...d.style, "--dc": HEAT[d.id].color } as React.CSSProperties}
        >
          <b>{d.name}</b>
          <small>{d.per}</small>
        </button>
      ))}
    </div>
  );
}

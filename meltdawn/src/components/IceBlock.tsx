/** The stake frozen in ice. `drip` is seconds per drop cycle: hotter, faster. */
const SPOTS: [number, number, number, number][] = [
  // left, top, drift x, slide distance
  [44, 72, 4, 120],
  [96, 58, -3, 140],
  [140, 88, 2, 108],
  [70, 66, 0, 132],
];

export function IceBlock({ drip, label }: { drip: number; label: string }) {
  return (
    <div className="ice-stage" role="img" aria-label={label}>
      <div className="puddle" />
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: 228,
          width: 120,
          height: 18,
          marginLeft: -60,
          borderRadius: "50%",
          background: "rgba(210,236,248,.35)",
          filter: "blur(4px)",
        }}
      />
      {SPOTS.map((s, i) => (
        <span
          key={`r${i}`}
          className="ripple"
          style={{ left: s[0] + s[2] + 4, animationDuration: `${drip}s`, animationDelay: `${-((i * drip) / 4)}s` }}
        />
      ))}

      <div className="ice">
        <div className="ice-coin" />
        <div className="ice-frost" />
        <svg viewBox="0 0 150 158" width="150" height="158" style={{ position: "absolute", inset: 0 }} aria-hidden="true">
          <path d="M22 30 L48 52 L44 78 M48 52 L74 46 M96 110 L118 92 L134 104 M118 92 L112 70" fill="none" stroke="rgba(255,255,255,.75)" strokeWidth="1.2" />
          <circle cx="104" cy="40" r="2.2" fill="rgba(255,255,255,.85)" />
          <circle cx="34" cy="116" r="1.6" fill="rgba(255,255,255,.85)" />
          <circle cx="118" cy="128" r="2.6" fill="rgba(255,255,255,.7)" />
          <circle cx="62" cy="128" r="1.4" fill="rgba(255,255,255,.8)" />
        </svg>
        <div className="ice-wet" />
        <div style={{ position: "absolute", left: 10, top: 8, width: 70, height: 10, borderRadius: 8, background: "rgba(255,255,255,.85)", filter: "blur(1.5px)" }} />
      </div>

      {SPOTS.map((s, i) => (
        <span
          key={`b${i}`}
          className="bead"
          style={
            {
              left: s[0],
              top: s[1],
              "--bx": `${s[2]}px`,
              "--by": `${s[3]}px`,
              animationDuration: `${drip}s`,
              animationDelay: `${-((i * drip) / 4)}s`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

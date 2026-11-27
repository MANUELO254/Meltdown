import { cap, fmtUsdc, melted, type Commitment } from "../lib/melt";

// [left, width, height, rise, drift, seconds, delay]
const BLOBS: [number, number, number, number, number, number, number][] = [
  [56, 46, 48, -232, 10, 14, -2],
  [96, 34, 36, -270, -14, 17, -9],
  [34, 28, 30, -196, 18, 12, -5],
  [104, 52, 50, -150, -10, 19, -13],
  [76, 22, 24, -288, 6, 11, -7],
  [20, 38, 36, -120, 14, 16, -11],
];
// [left, drift, seconds, delay]
const BUBBLES: [number, number, number, number][] = [
  [40, 6, 7, -1],
  [120, -8, 9, -4],
  [88, 4, 8, -6],
  [62, -5, 10, -2.5],
  [140, -10, 11, -8],
];
const PIPE = "M254 470 C 298 470 300 396 350 400 L350 432";
const VIAL_H = 116;

/**
 * The stake as a lava lamp. Lava = what is still yours. A copper siphon pulls
 * each melt step out into a vial marked up to the cap.
 */
export function LavaLamp({ c, now }: { c: Commitment; now: bigint }) {
  const gone = melted(c, now);
  const ceiling = cap(c);
  const leftFrac = Number(((c.stake - gone) * 1000n) / c.stake) / 1000;
  const vialFrac = ceiling > 0n ? Number((gone * 1000n) / ceiling) / 1000 : 0;

  const open = c.status === 1;
  const draining = open && now > c.bleedStart && gone < ceiling;
  const blobs = BLOBS.slice(0, Math.max(2, Math.round(BLOBS.length * leftFrac)));
  const lit = Math.round(leftFrac * 10);
  const fillPx = Math.round(vialFrac * (VIAL_H - 8));
  const poolH = Math.round(22 + 30 * leftFrac);

  const label =
    `Lava lamp holding ${fmtUsdc(c.stake - gone)} of ${fmtUsdc(c.stake)} USDC. ` +
    `${fmtUsdc(gone)} has drained into a vial that holds at most ${fmtUsdc(ceiling)}.`;

  return (
    <section className="lamp rise" role="img" aria-label={label}>
      {open && <div className="lamp-aura" aria-hidden="true" />}

      {/* cap */}
      <div aria-hidden="true" className="metal" style={{ left: 120, top: 40, width: 100, height: 52, clipPath: "polygon(22px 0,78px 0,93px 52px,7px 52px)" }} />
      <span aria-hidden="true" style={{ position: "absolute", left: 142, top: 36, width: 56, height: 9, borderRadius: "50%", background: "radial-gradient(ellipse,#9FD4E4,#1F6F8B)" }} />

      {/* glass + lava */}
      <div aria-hidden="true" className={`glass${open ? "" : " cold"}`}>
        {open && <div className="bulb" />}
        <div className="lava-layer">
          <div className="lava" style={{ left: 8, bottom: 0, width: 164, height: poolH, borderRadius: "50% 50% 0 0 / 80% 80% 0 0" }} />
          {blobs.map((b, i) => (
            <span
              key={i}
              className="lava blob"
              style={
                {
                  left: b[0],
                  width: b[1],
                  height: b[2],
                  "--rise": `${Math.round(b[3] * Math.max(leftFrac, 0.6))}px`,
                  "--dx": `${b[4]}px`,
                  animationDuration: `${b[5]}s`,
                  animationDelay: `${b[6]}s`,
                } as React.CSSProperties
              }
            />
          ))}
          <span className="lava cap" style={{ left: 64, top: 6, width: 50, height: 26 }} />
        </div>
        {open &&
          BUBBLES.map((b, i) => (
            <span key={i} className="bubble" style={{ left: b[0], "--bx": `${b[1]}px`, animationDuration: `${b[2]}s`, animationDelay: `${b[3]}s` } as React.CSSProperties} />
          ))}
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(90deg,rgba(60,40,10,.2),rgba(60,40,10,0) 14%,rgba(60,40,10,0) 84%,rgba(60,40,10,.24))" }} />
        <div style={{ position: "absolute", left: 34, top: 40, width: 12, height: 250, borderRadius: 8, background: "linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,.75),rgba(255,255,255,0))", transform: "rotate(-4deg)" }} />
        <div style={{ position: "absolute", left: 142, top: 120, width: 5, height: 150, borderRadius: 6, background: "linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,.5),rgba(255,255,255,0))", transform: "rotate(5deg)" }} />
      </div>

      {/* base */}
      <div aria-hidden="true" style={{ position: "absolute", left: 66, top: 426, width: 208, height: 12, borderRadius: "50%", background: "linear-gradient(90deg,#0B2F3C,#5BAFCB 40%,#BDE6F2 48%,#1F6F8B 70%,#0B2F3C)" }} />
      <div aria-hidden="true" className="metal" style={{ left: 70, top: 432, width: 200, height: 118, clipPath: "polygon(25px 0,175px 0,200px 118px,0 118px)" }} />
      <div aria-hidden="true" style={{ position: "absolute", left: 58, top: 542, width: 224, height: 22, borderRadius: "50%", background: "radial-gradient(ellipse,rgba(10,40,52,.45),rgba(10,40,52,0) 70%)" }} />

      <div className="leds" aria-hidden="true">
        {Array.from({ length: 10 }, (_, i) => (
          <i key={i} className={[i < lit ? "lit" : "", i === lit - 1 && draining ? "edge" : "", i === 4 ? "floor" : ""].join(" ")} />
        ))}
      </div>
      <div aria-hidden="true" style={{ position: "absolute", left: 97, top: 500, width: 158, display: "flex", justifyContent: "space-between", fontFamily: "var(--mono)", fontSize: 10, color: "#BDE6F2", letterSpacing: ".08em" }}>
        <span>0</span>
        <span style={{ color: "#F2C565" }}>FLOOR</span>
        <span>{fmtUsdc(c.stake)}</span>
      </div>

      {/* siphon */}
      <svg aria-hidden="true" width="420" height="610" style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        <path d={PIPE} fill="none" stroke="#5A2A0C" strokeWidth="11" strokeLinecap="round" />
        <path d={PIPE} fill="none" stroke="url(#copper)" strokeWidth="8" strokeLinecap="round" />
        <path d="M256 467 C 296 467 300 393 348 397" fill="none" stroke="rgba(255,226,200,.75)" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="254" cy="470" r="8" fill="#7A3A14" />
        <circle cx="252.5" cy="468.5" r="3" fill="#F3B58A" />
      </svg>
      {draining && <span className="siphon-blob" aria-hidden="true" />}

      {/* vial */}
      <div className="vial" aria-hidden="true">
        <div className="vial-fill" style={{ height: fillPx }}>
          {fillPx > 0 && (
            <svg viewBox="0 0 200 10" preserveAspectRatio="none" className="wave" style={{ top: -6, height: 10 }}>
              <path d="M0 6C12 1 38 1 50 6S88 11 100 6 138 1 150 6 188 11 200 6V10H0Z" fill="#E07A50" />
            </svg>
          )}
        </div>
        {draining && <span className="vial-drop" style={{ "--fall": `${VIAL_H - fillPx - 10}px` } as React.CSSProperties} />}
        <span style={{ position: "absolute", left: 6, top: 8, width: 5, height: 94, borderRadius: 4, background: "linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,.8),rgba(255,255,255,0))" }} />
      </div>
      <div aria-hidden="true" style={{ position: "absolute", left: 376, top: 436, height: 112, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} style={{ width: i ? 6 : 10, height: i ? 1.5 : 2, background: i ? "#B5A585" : "#C99A2E" }} />
        ))}
      </div>
      <div style={{ position: "absolute", left: 390, top: 430, fontFamily: "var(--mono)", fontSize: 10, color: "#96600F" }}>{fmtUsdc(ceiling)}</div>
      <div style={{ position: "absolute", left: 300, top: 560, width: 100, textAlign: "center", fontSize: 12, color: "var(--clay-deep)", fontWeight: 600 }}>{fmtUsdc(gone)} drained</div>
    </section>
  );
}

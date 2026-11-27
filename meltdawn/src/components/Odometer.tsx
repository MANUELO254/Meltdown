/** Mechanical countdown: each digit is a 0–9 strip that rolls, with a little overshoot. */
export function Odometer({ seconds, caption }: { seconds: number; caption: string }) {
  const s = Math.max(0, Math.floor(seconds));
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  const chars = `${hh}:${mm}:${ss}`.split("");

  return (
    <div className="odo">
      <div className="odo-row" role="timer" aria-label={`${Number(hh)} hours ${Number(mm)} minutes ${Number(ss)} seconds ${caption}`}>
        {chars.map((ch, i) =>
          ch === ":" ? (
            <span key={i} className="odo-sep" aria-hidden="true">
              :
            </span>
          ) : (
            <span key={i} className="odo-digit" aria-hidden="true">
              <span className="odo-strip" style={{ transform: `translateY(${-Number(ch) * 56}px)` }}>
                {"0123456789".split("").map((n) => (
                  <span key={n}>{n}</span>
                ))}
              </span>
            </span>
          ),
        )}
      </div>
      <div style={{ fontSize: 14, color: "#9FC4D1", marginTop: 10 }}>{caption}</div>
    </div>
  );
}

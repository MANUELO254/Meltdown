// The duel as a 16-bit race. A versus HUD up top (or player cards for groups), a dawn zone
// scrolling behind the runners, checkpoint lamps for the shared track, and the pot.
import { useEffect, useState } from "react";
import { headIcon, look, raceColours, sprite, type Paths } from "./sprite";
import { play, setSound, soundOn } from "./sfx";

export type Racer = {
  addr: `0x${string}`;
  /** Shown in the HUD: "YOU", "0X17BD" */
  label: string;
  /** Four characters for small cards */
  short: string;
  me: boolean;
  joined: boolean;
  /** Steps cleared, 0..steps */
  progress: number;
  won: boolean;
  /** 0..1 of the stake still whole */
  frac: number;
  melting: boolean;
  stakeText: string;
  rank: string;
};

export type Pulse = { key: number; kind: "go" | "checkpoint" | "spill" | "finish" | "join"; who?: number; from?: number; line1?: string; line2?: string };
export type Phase = "ready" | "race" | "melting" | "finish";

function G({ paths }: { paths: Paths }) {
  return (
    <>
      {paths.map((p, i) => (
        <path key={i} d={p.d} fill={p.c} />
      ))}
    </>
  );
}

// ------------------------------------------------------------------ scenery (static)
const STARS = [[12, 4], [40, 9], [66, 3], [97, 12], [130, 6], [171, 10], [205, 4], [244, 8], [276, 3], [301, 11], [22, 20], [258, 19]];
const SUN = (() => {
  const out: { x: number; y: number; w: number; c: string }[] = [];
  for (let y = 60; y < 84; y++) {
    if ([74, 78, 81].includes(y)) continue;
    const dy = 84 - y, half = Math.round(Math.sqrt(Math.max(0, 24 * 24 - dy * dy)));
    out.push({ x: 236 - half, y, w: half * 2, c: y < 68 ? "#FFF1A8" : y < 76 ? "#FFD36E" : "#FFA866" });
  }
  return out;
})();
function ridge(base: number, amp: number, seed: number, step: number) {
  let d = "M0 120 ", hi = "";
  for (let x = 0; x <= 640; x += step) {
    const y = Math.round(base - amp * (0.55 + 0.45 * Math.sin((x + seed) / 37) * Math.cos((x + seed) / 23)));
    d += `L${x} ${y} L${x + step} ${y} `;
    hi += `M${x} ${y}h${step}v1h-${step}z`;
  }
  return [d + "L640 120 Z", hi];
}
const [MTN, MTN_HI] = ridge(86, 26, 0, 8);
const [HILL, HILL_HI] = ridge(100, 12, 90, 4);
const TREES = Array.from({ length: 28 }, (_, i) => {
  const x = 6 + i * 23;
  return { x, y: Math.round(100 - 12 * (0.55 + 0.45 * Math.sin((x + 90) / 37) * Math.cos((x + 90) / 23))) - 6 };
});
const CLOUDS = [[10, 20], [90, 30], [170, 16], [250, 34], [330, 20], [410, 30], [490, 16], [570, 34]];
const RIPPLES = Array.from({ length: 72 }, (_, i) => {
  const x = i * 9, y = 112 + ((x * 7) % 60);
  return { x, y, w: 3 + (x % 5), c: Math.abs((x % 320) - 236) < 34 && y < 130 ? "#FFD98E" : "#8F82CC" };
});

function groundsFor(n: number): number[] {
  if (n <= 2) return [112, 168];
  if (n <= 4) return [72, 96, 120, 144].slice(0, n);
  const top = 62, bottom = 134, gap = (bottom - top) / (n - 1);
  return Array.from({ length: n }, (_, i) => Math.round(top + i * gap));
}

export function PixelRace({
  racers,
  steps,
  phase,
  timer,
  timerTone,
  pot,
  pulse,
  tag,
  aria,
  finishTitle,
  finishSub,
}: {
  racers: Racer[];
  steps: number;
  phase: Phase;
  timer: string;
  timerTone: "plain" | "melt" | "done";
  pot: string;
  pulse: Pulse | null;
  tag: string;
  aria: string;
  finishTitle: string;
  finishSub: string;
}) {
  const [sound, setS] = useState(soundOn);
  const [replay, setReplay] = useState(0);
  const n = racers.length;
  const cols = raceColours(racers.map((r) => r.addr));
  const duel = n <= 2;
  const s = duel ? 2 : 1;
  const grounds = groundsFor(n);
  const N = Math.max(1, steps);

  useEffect(() => {
    if (!pulse) return;
    play(pulse.kind === "join" ? "join" : pulse.kind === "spill" ? "spill" : pulse.kind);
  }, [pulse?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const k = `${pulse?.key ?? 0}-${replay}`;
  const paused = phase === "ready" ? { animationPlayState: "paused" as const } : undefined;

  const finishX = duel ? 270 : 276;
  const finishTop = duel ? 50 : 48;
  const finishBottom = grounds[grounds.length - 1] + (duel ? 12 : 4);
  const x0 = duel ? 14 : 22, x5 = finishX - 20 * s + 4;
  const xOf = (p: number) => Math.round(x0 + ((x5 - x0) * Math.min(p, N)) / N);
  const T = phase === "melting" ? 0.52 : 0.36;

  // ---- HUD numbers
  const mapY = duel ? 40 : 34;
  const mx = (p: number) => 40 + Math.round((240 * Math.min(p, N)) / N);
  const me = racers.findIndex((r) => r.me);
  const meP = me >= 0 ? racers[me].progress : 0;
  const potW = pot.length * 8 + 7;
  const potCoinX = Math.round(160 - potW / 2);

  const seen: Record<number, number> = {};
  const heads = racers
    .map((r) => {
      if (!r.joined) return null;
      const pr = Math.min(r.progress, N);
      seen[pr] = (seen[pr] || 0) + 1;
      return { tf: `translate(${mx(pr) - 4 + (seen[pr] - 1) * 5} ${mapY + 4 + ((seen[pr] - 1) % 2) * 3})`, paths: headIcon(r.addr, cols[racers.indexOf(r)]) };
    })
    .filter(Boolean)
    .reverse() as { tf: string; paths: Paths }[];

  const winner = racers.findIndex((r) => r.won);
  const youX = duel ? 30 : 20, youY = duel ? 18 : 160;

  const replayNow = () => {
    setReplay((x) => x + 1);
    play(phase === "finish" ? "finish" : phase === "melting" ? "spill" : phase === "race" ? "go" : "join");
  };

  return (
    <section className="rc-console rise">
      <div className="rc-bezel">
        <div role="img" aria-label={aria} className="rc-screen">
          <svg viewBox="0 0 320 180" width="100%" shapeRendering="crispEdges" style={{ display: "block", imageRendering: "pixelated", background: "#2B2366" }}>
            <defs>
              <symbol id="rc-coin" viewBox="0 0 5 5" width="5" height="5">
                <path d="M1 0h3v1h1v3h-1v1h-3v-1h-1v-3h1z" fill="#B7791F" />
                <path d="M1 1h3v3h-3z" fill="#FFD23F" />
                <path d="M1 1h1v1h-1z" fill="#FFF6C2" />
                <path d="M3 2h1v2h-1z" fill="#E0A21F" />
              </symbol>
              <symbol id="rc-cloud" viewBox="0 0 24 8" width="24" height="8">
                <path d="M6 2h4v-2h6v2h3v2h3v2h2v2h-24v-2h2v-2h4z" fill="#FFE9D6" opacity=".9" />
                <path d="M0 7h24v1h-24z" fill="#F4B9A8" />
              </symbol>
              <symbol id="rc-tree" viewBox="0 0 5 8" width="5" height="8">
                <path d="M2 0h1v1h1v2h1v2h-5v-2h1v-2h1z" fill="#1F5A52" />
                <path d="M2 5h1v3h-1z" fill="#3B2A25" />
              </symbol>
              <symbol id="rc-lamp" viewBox="0 0 5 9" width="5" height="9">
                <path d="M2 3h1v6h-1z" fill="#2A1F3D" />
                <path d="M1 0h3v1h1v2h-1v1h-3v-1h-1v-2h1z" fill="currentColor" />
                <path d="M1 1h1v1h-1z" fill="#FFFFFF" opacity=".7" />
              </symbol>
              <symbol id="rc-lock" viewBox="0 0 5 6" width="5" height="6">
                <path d="M1 0h3v1h1v2h-1v-2h-3v2h-1v-2h1z" fill="#2A1F3D" />
                <path d="M0 2h5v4h-5z" fill="#2A1F3D" />
                <path d="M1 3h3v2h-3z" fill="#C9B6FF" />
                <path d="M2 3h1v1h-1z" fill="#2A1F3D" />
              </symbol>
            </defs>

            {/* sky */}
            {[[0, 16, "#2B2366"], [16, 14, "#3B2C7E"], [30, 12, "#5A3794"], [42, 10, "#8A4699"], [52, 9, "#C25E95"], [61, 8, "#E8778C"], [69, 7, "#F7957C"], [76, 6, "#FFB877"], [82, 100, "#FFD98E"]].map(([y, h, c]) => (
              <rect key={y as number} y={y as number} width="320" height={h as number} fill={c as string} />
            ))}
            {STARS.map(([x, y], i) => (
              <rect key={i} x={x} y={y} width="1" height="1" fill="#FFF3D6" className="rc-twinkle" style={{ animationDuration: `${1.6 + (i % 4) * 0.5}s`, animationDelay: `${i * 0.3}s` }} />
            ))}
            {SUN.map((r, i) => (
              <rect key={i} x={r.x} y={r.y} width={r.w} height="1" fill={r.c} />
            ))}
            <g className="rc-scroll" style={{ animationDuration: "60s", ...paused }}>
              {CLOUDS.map(([x, y], i) => (
                <use key={i} href="#rc-cloud" x={x} y={y} />
              ))}
            </g>
            <g className="rc-scroll" style={{ animationDuration: "34s", ...paused }}>
              <path d={MTN} fill="#4A3A8C" />
              <path d={MTN_HI} fill="#6C56B3" />
            </g>
            <g className="rc-scroll" style={{ animationDuration: "14s", ...paused }}>
              <path d={HILL} fill="#2F7A6E" />
              <path d={HILL_HI} fill="#4FA48A" />
              {TREES.map((t, i) => (
                <use key={i} href="#rc-tree" x={t.x} y={t.y} />
              ))}
            </g>
            <rect x="0" y="108" width="320" height="72" fill="#6E63B0" />
            <rect x="0" y="108" width="320" height="2" fill="#9A86C9" />
            <rect x="0" y="126" width="320" height="54" fill="#5E549E" />
            <rect x="206" y="110" width="60" height="16" fill="#E8889A" opacity=".55" />
            <g className="rc-scroll" style={{ animationDuration: "60s", ...paused }}>
              {RIPPLES.map((r, i) => (
                <rect key={i} x={r.x} y={r.y} width={r.w} height="1" fill={r.c} />
              ))}
            </g>

            {/* lanes */}
            {grounds.map((gy, i) => {
              const grass = duel ? 3 : 2, soil = duel ? (i === 1 ? 12 : 7) : n <= 4 ? 4 : 3;
              return (
                <g key={i}>
                  <rect x="0" y={gy} width="320" height={grass} fill="#7CCB5A" />
                  <rect x="0" y={gy} width="320" height="1" fill="#B4EC86" />
                  <rect x="0" y={gy + grass} width="320" height={soil} fill="#8A5A3C" />
                  <g className="rc-tile" style={{ animationDuration: phase === "ready" ? "1s" : ".32s", ...paused }}>
                    {Array.from({ length: 21 }, (_, j) => (
                      <g key={j}>
                        <rect x={j * 16} y={gy + grass + 1} width="6" height="1" fill="#5E3A28" opacity=".55" />
                        {soil > 4 && <rect x={j * 16 + 8} y={gy + grass + 4} width="6" height="1" fill="#5E3A28" opacity=".55" />}
                      </g>
                    ))}
                  </g>
                </g>
              );
            })}

            {/* finish line */}
            {Array.from({ length: Math.ceil((finishBottom - finishTop) / 3) }, (_, r) =>
              [0, 1].map((c) => <rect key={`${r}-${c}`} x={finishX + 1 + c * 3} y={finishTop + r * 3} width="3" height="3" fill={(r + c) % 2 ? "#1A1333" : "#FFFFFF"} />),
            )}
            <rect x={finishX} y={finishTop} width="1" height={finishBottom - finishTop} fill="#2A1F3D" />

            {/* speed lines */}
            {phase !== "ready" &&
              grounds.flatMap((gy, i) =>
                [0, 1].map((j) => (
                  <rect key={`${i}-${j}`} x={200 + j * 60} y={gy - (duel ? 14 + j * 12 : 6 + j * 4)} width={10 + j * 6} height="1" fill="#FFFFFF" className="rc-zip" style={{ animationDuration: `${0.7 + j * 0.2}s`, animationDelay: `${-(i * 0.23 + j * 0.4)}s` }} />
                )),
              )}

            {/* runners */}
            {racers.map((r, i) => {
              const gy = grounds[i];
              const ty = gy - 19 * s + (duel ? 0 : 1);
              if (!r.joined) {
                return (
                  <g key={r.addr} className="rc-blink">
                    <text x={duel ? 160 : 150} y={duel ? gy - 20 : gy - 2} textAnchor="middle" className="rc-px rc-ol" fontSize="8" fill="#FFFFFF">
                      {duel ? `${r.label} HASN’T STAKED` : `${r.label} · STAKE TO JOIN`}
                    </text>
                    {duel && (
                      <text x="160" y={gy - 8} textAnchor="middle" className="rc-px rc-ol" fontSize="8" fill="#FFD23F">
                        STAKE TO JOIN
                      </text>
                    )}
                  </g>
                );
              }
              const won = r.won;
              const mood = won ? "joy" : r.melting ? "worry" : null;
              const x = won ? finishX + 3 : xOf(r.progress);
              const dashing = pulse?.kind === "checkpoint" && pulse.who === i && pulse.from !== undefined;
              const fromDx = dashing ? (xOf(pulse!.from!) - x) / s : 0;
              const idle = phase === "ready" || won || r.progress >= N;
              return (
                <g key={r.addr} transform={`translate(${x} ${ty}) scale(${s})`}>
                  <g key={dashing ? k : "still"} className={dashing ? "rc-dash" : undefined} style={dashing ? ({ "--from": `${fromDx.toFixed(1)}px` } as React.CSSProperties) : undefined}>
                    {dashing &&
                      [1, 2, 3].map((j) => (
                        <g key={j} transform={`translate(${-10 * j} 0)`}>
                          <g className="rc-ghost">
                            <G paths={sprite(r.addr, j % 4, null, cols[i])} />
                          </g>
                        </g>
                      ))}
                    {!idle &&
                      [0, 1].map((j) => <rect key={j} x={4 + j * 4} y="17" width="2" height="2" fill="#FFF3D6" className="rc-dust" style={{ animationDuration: `${(T * 2).toFixed(2)}s`, animationDelay: `${-j * T}s` }} />)}
                    <g className={won ? "rc-jump" : phase === "ready" ? "rc-bob" : undefined}>
                      {[0, 1, 2, 3].map((f) => (
                        <g key={f} className={idle ? undefined : "rc-frame"} style={idle ? { opacity: f === (won ? 1 : 0) ? 1 : 0 } : { animationDuration: `${T}s`, animationDelay: `${-(f * T) / 4}s` }}>
                          <G paths={sprite(r.addr, f, mood, cols[i])} />
                        </g>
                      ))}
                    </g>
                  </g>
                </g>
              );
            })}

            {/* "YOU" marker for groups */}
            {!duel &&
              me >= 0 &&
              racers[me].joined &&
              !racers[me].won &&
              (() => {
                const x = xOf(racers[me].progress), gy = grounds[me];
                return (
                  <g className="rc-bob">
                    <path d={`M${x + 23} ${gy - 9}h1v-1h1v-1h1v7h-1v-1h-1v-1h-1z`} fill="#C9B6FF" />
                    <text x={x + 41} y={gy - 4} textAnchor="middle" className="rc-px rc-ol" fontSize="8" fill="#FFFFFF">
                      YOU
                    </text>
                  </g>
                );
              })()}

            {/* coins spilling from melting runners */}
            {racers.map((r, i) =>
              r.joined && r.melting && !r.won
                ? [0, 1, 2].map((j) => (
                    <g key={`${i}-${j}`} transform={`translate(${xOf(r.progress) + 3 * s} ${grounds[i] - 19 * s + 8 * s}) scale(${duel ? 1.4 : 1})`}>
                      <use href="#rc-coin" className="rc-spill" style={{ animationDelay: `${(0.3 + j * 0.5 + i * 0.17).toFixed(2)}s` }} />
                    </g>
                  ))
                : null,
            )}

            {/* the pot pours to the winner */}
            {phase === "finish" &&
              winner >= 0 &&
              racers[winner].me &&
              [0, 1, 2, 3, 4, 5].map((j) => (
                <use
                  key={`${k}-${j}`}
                  href="#rc-coin"
                  x="158"
                  y="26"
                  className="rc-pour"
                  style={{ "--mx": `${(youX - 158) / 2}px`, "--my": `${duel ? -14 : 40}px`, "--ex": `${youX - 158}px`, "--ey": `${youY - 26}px`, animationDelay: `${(0.9 + j * 0.16).toFixed(2)}s` } as React.CSSProperties}
                />
              ))}
            {phase === "finish" &&
              winner >= 0 &&
              Array.from({ length: 16 }, (_, j) => (
                <rect
                  key={`${k}-c${j}`}
                  x={finishX + 13 + 10 * s - 30 + ((j * 7) % 60)}
                  y={duel ? 44 : 40}
                  width="2"
                  height="2"
                  fill={["#FFD23F", "#9F8BFF", "#7CF0A0", "#FF8FB1", "#FFFFFF"][j % 5]}
                  className="rc-fall"
                  style={{ "--dx": `${((j % 5) - 2) * 6}px`, animationDuration: `${1.6 + (j % 4) * 0.3}s`, animationDelay: `${(j * 0.13).toFixed(2)}s` } as React.CSSProperties}
                />
              ))}

            {/* HUD */}
            <rect x="0" y="0" width="320" height={duel ? 34 : 28} fill="#120D28" opacity=".38" />
            {duel &&
              racers.map((r, i) => {
                const left = i === 0;
                const barIn = left ? 31 : 185;
                const fillW = Math.round(104 * (r.won ? 1 : r.joined ? r.frac : 0));
                const chipW = r.melting && !r.won ? 6 : 0;
                const fillX = left ? barIn : barIn + 104 - fillW;
                const chipX = left ? barIn + fillW : barIn + 104 - fillW - chipW;
                return (
                  <g key={r.addr}>
                    <rect x={left ? 4 : 294} y="3" width="22" height="20" fill="#1A1333" />
                    <rect x={left ? 5 : 295} y="4" width="20" height="18" fill={r.joined ? look(r.addr, cols[i]).body : "#3A2F66"} />
                    {r.joined && (
                      <g transform={left ? "translate(5 4)" : "translate(315 4) scale(-1 1)"}>
                        <G paths={sprite(r.addr, 0, r.won ? "joy" : r.melting ? "worry" : null, cols[i])} />
                      </g>
                    )}
                    <text x={left ? 30 : 290} y="11" textAnchor={left ? "start" : "end"} className="rc-px rc-ol" fontSize="8" fill="#FFFFFF">
                      {r.joined ? r.label : "???"}
                    </text>
                    <rect x={left ? 30 : 184} y="13" width="106" height="9" fill="#1A1333" />
                    <rect x={barIn} y="14" width="104" height="7" fill="#3A2F66" />
                    <rect x={fillX} y="14" width={fillW} height="7" fill="#FFD23F" />
                    <rect x={fillX} y="14" width={fillW} height="1" fill="#FFF3B0" />
                    <rect x={fillX} y="20" width={fillW} height="1" fill="#D9961C" />
                    {chipW > 0 && <rect x={chipX} y="14" width={chipW} height="7" fill="#FF7A4A" className="rc-chip" />}
                    <rect x={barIn + 52} y="13" width="1" height="9" fill="#1A1333" />
                    <use href="#rc-lock" x={barIn + 50} y="15" />
                    {Array.from({ length: Math.min(N, 10) }, (_, j) => {
                      const w = N > 5 ? 4 : 6, gap = w + 1;
                      const px = left ? 30 + j * gap : 290 - w - j * gap;
                      return (
                        <g key={j}>
                          <rect x={px} y="25" width={w} height="4" fill="#1A1333" />
                          <rect x={px + 1} y="26" width={w - 2} height="2" fill={j < r.progress ? "#9F8BFF" : "#3A2F66"} />
                        </g>
                      );
                    })}
                    <text x={left ? 74 : 246} y="31" textAnchor={left ? "start" : "end"} className="rc-px rc-ol" fontSize="8" fill={r.won ? "#7CF0A0" : r.melting ? "#FF9F7A" : "#FFFFFF"}>
                      {r.stakeText}
                    </text>
                  </g>
                );
              })}
            <rect x="134" y="2" width="52" height="20" fill="#1A1333" />
            <rect x="135" y="3" width="50" height="18" fill={timerTone === "melt" ? "#B8441A" : timerTone === "done" ? "#7CF0A0" : "#2B2366"} />
            <text x="160" y="16" textAnchor="middle" className={`rc-px${timerTone === "melt" ? " rc-blink" : ""}`} fontSize="8" fill={timerTone === "melt" ? "#FFD23F" : timerTone === "done" ? "#1A1333" : "#FFFFFF"}>
              {timer}
            </text>
            <use href="#rc-coin" x={potCoinX} y="25" />
            <text x={potCoinX + 7} y="31" className="rc-px rc-ol" fontSize="8" fill="#FFD23F">
              {pot}
            </text>
            {!duel && (
              <>
                <text x="6" y="16" className="rc-px rc-ol" fontSize="8" fill="#FFFFFF">
                  RACE OF {n}
                </text>
                <text x="314" y="16" textAnchor="end" className="rc-px rc-ol" fontSize="8" fill="#C9B6FF">
                  {N} STEP{N === 1 ? "" : "S"}
                </text>
              </>
            )}

            {/* course map */}
            <rect x="38" y={mapY} width="244" height="4" fill="#1A1333" />
            <rect x="40" y={mapY + 1} width="240" height="2" fill="#8C7BC9" />
            <rect x="40" y={mapY + 1} width={Math.round((240 * Math.min(meP, N)) / N)} height="2" fill="#FFD23F" />
            {Array.from({ length: N - 1 }, (_, i) => i + 1).map((i) => (
              <use key={i} href="#rc-lamp" x={mx(i) - 2} y={mapY - 8} style={{ color: meP >= i ? "#FFD23F" : "#6E6496", filter: meP >= i ? "drop-shadow(0 0 2px #FFD23F)" : undefined }} />
            ))}
            <text x="40" y={mapY - 2} textAnchor="middle" className="rc-px rc-ol" fontSize="8" fill="#FFFFFF">
              S
            </text>
            {Array.from({ length: 4 }, (_, r) => [0, 1, 2].map((c) => <rect key={`${r}${c}`} x={281 + c * 2} y={mapY - 8 + r * 2} width="2" height="2" fill={(r + c) % 2 ? "#1A1333" : "#FFFFFF"} />))}
            {heads.map((h, i) => (
              <g key={i} transform={h.tf}>
                <G paths={h.paths} />
              </g>
            ))}

            {/* group cards */}
            {!duel && (
              <>
                <rect x="0" y="146" width="320" height="34" fill="#120D28" opacity=".55" />
                {racers.map((r, i) => {
                  const cw = Math.floor((312 - (n - 1) * 2) / n);
                  const x = 4 + i * (cw + 2);
                  const barW = cw - 6;
                  const fillW = Math.round(barW * (r.won ? 1 : r.joined ? r.frac : 0));
                  const chipW = r.melting && !r.won ? 3 : 0;
                  const roomy = cw >= 44;
                  return (
                    <g key={r.addr}>
                      <rect x={x} y="149" width={cw} height="29" fill={r.me ? "#9F8BFF" : "#3A2F66"} />
                      <rect x={x + 1} y="150" width={cw - 2} height="27" fill="#231A48" />
                      {r.joined && (
                        <g transform={`translate(${x + 3} 152)`}>
                          <G paths={headIcon(r.addr, cols[i])} />
                        </g>
                      )}
                      {roomy && (
                        <text x={x + 13} y="159" className="rc-px" fontSize="8" fill="#FFFFFF">
                          {r.joined ? (r.me ? "YOU" : r.short) : "?"}
                        </text>
                      )}
                      <rect x={x + 3} y="162" width={barW} height="5" fill="#3A2F66" />
                      <rect x={x + 3} y="162" width={fillW} height="5" fill="#FFD23F" />
                      {chipW > 0 && <rect x={x + 3 + fillW} y="162" width={chipW} height="5" fill="#FF7A4A" className="rc-chip" />}
                      <rect x={x + 3 + Math.round(barW / 2)} y="161" width="1" height="7" fill="#1A1333" />
                      {Array.from({ length: Math.min(N, 5) }, (_, j) => (
                        <rect key={j} x={x + 3 + j * 5} y="170" width="4" height="3" fill={j < Math.round((r.progress / N) * Math.min(N, 5)) ? "#9F8BFF" : "#3A2F66"} />
                      ))}
                      <text x={x + cw - 3} y="176" textAnchor="end" className="rc-px" fontSize="8" fill="#FFD23F">
                        {r.rank}
                      </text>
                    </g>
                  );
                })}
              </>
            )}

            {/* one-shots */}
            {pulse?.kind === "go" && (
              <g key={`go-${k}`} className="rc-go">
                <text x="160" y="104" textAnchor="middle" className="rc-px rc-ol" fontSize="24" fill="#FFD23F" style={{ strokeWidth: 4 }}>
                  GO!
                </text>
              </g>
            )}
            {pulse?.kind === "checkpoint" &&
              (() => {
                const cx = duel ? 160 : 216, y = duel ? 47 : 46, w = 140;
                return (
                  <g key={`cp-${k}`} className="rc-pop">
                    <rect x={cx - w / 2} y={y} width={w} height="22" fill="#1A1333" />
                    <rect x={cx - w / 2 + 1} y={y + 1} width={w - 2} height="20" fill="#5B4BC4" />
                    <text x={cx} y={y + 10} textAnchor="middle" className="rc-px" fontSize="8" fill="#FFFFFF">
                      {pulse.line1}
                    </text>
                    <text x={cx} y={y + 19} textAnchor="middle" className="rc-px" fontSize="8" fill="#FFD23F">
                      {pulse.line2}
                    </text>
                  </g>
                );
              })()}
            {pulse?.kind === "spill" && (
              <g key={`sp-${k}`} className="rc-pop" style={{ animationDuration: "2.4s", animationDelay: ".1s" }}>
                <text x="160" y={duel ? 68 : 64} textAnchor="middle" className="rc-px rc-ol" fontSize="16" fill="#FF9F7A" style={{ strokeWidth: 3 }}>
                  TIME’S UP
                </text>
                <text x="160" y={duel ? 81 : 77} textAnchor="middle" className="rc-px rc-ol" fontSize="8" fill="#FFFFFF">
                  UNCLEARED STAKES MELT
                </text>
              </g>
            )}
            {phase === "finish" && (
              <g key={`fin-${k}`} className="rc-stay">
                <text x="160" y={duel ? 68 : 64} textAnchor="middle" className="rc-px rc-ol" fontSize="16" fill="#FFD23F" style={{ strokeWidth: 3 }}>
                  {finishTitle}
                </text>
                <text x="160" y={duel ? 81 : 77} textAnchor="middle" className="rc-px rc-ol" fontSize="8" fill="#FFFFFF">
                  {finishSub}
                </text>
              </g>
            )}
          </svg>
          <div aria-hidden="true" className="rc-scan" />
        </div>
      </div>
      <div className="rc-foot">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="rc-led" />
          <span className="rc-px" style={{ fontSize: 12, color: "#E6DDFF", letterSpacing: ".05em" }}>MELTDAWN</span>
          <span style={{ fontFamily: "var(--mono)", fontSize: 12, color: "#9F93D6" }}>{tag}</span>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button type="button" className="rc-btn" onClick={replayNow}>
            <span className="rc-px" style={{ fontSize: 10 }}>REPLAY</span>
          </button>
          <button
            type="button"
            className={`rc-btn${sound ? " on" : ""}`}
            aria-pressed={sound}
            onClick={() => {
              const on = !sound;
              setS(on);
              setSound(on);
              if (on) play("on", true);
            }}
          >
            <svg width="18" height="18" viewBox="0 0 9 9" shapeRendering="crispEdges" aria-hidden="true">
              <path d="M0 3h2l2-2h1v7h-1l-2-2h-2z" fill="currentColor" />
              <path d={sound ? "M6 3h1v3h-1z M8 2h1v5h-1z" : "M6 3h1v1h-1z M8 3h1v1h-1z M7 4h1v1h-1z M6 5h1v1h-1z M8 5h1v1h-1z"} fill="currentColor" />
            </svg>
            <span className="rc-px" style={{ fontSize: 10 }}>{sound ? "SOUND ON" : "SOUND OFF"}</span>
          </button>
        </div>
      </div>
    </section>
  );
}

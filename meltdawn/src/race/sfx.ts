// Arcade sounds made in the browser: no audio files. Muted until the player turns them on.
let ac: AudioContext | null = null;
const KEY = "meltdawn:sound";

export const soundOn = () => {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
};
export const setSound = (on: boolean) => {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* ignore */
  }
};

export type Sfx = "on" | "join" | "go" | "checkpoint" | "spill" | "finish";

export function play(kind: Sfx, force = false) {
  if (!force && !soundOn()) return;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  try {
    ac = ac ?? new AC();
    if (ac.state === "suspended") void ac.resume();
    const t0 = ac.currentTime + 0.02;
    const tone = (f: number, t: number, d: number, type: OscillatorType = "square", v = 0.05) => {
      const o = ac!.createOscillator(), g = ac!.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, t0 + t);
      g.gain.setValueAtTime(v, t0 + t);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + t + d);
      o.connect(g);
      g.connect(ac!.destination);
      o.start(t0 + t);
      o.stop(t0 + t + d + 0.03);
    };
    ({
      on: () => { tone(880, 0, 0.07); tone(1320, 0.08, 0.1); },
      join: () => { tone(1047, 0, 0.06); tone(1397, 0.07, 0.12); },
      go: () => { tone(523, 0, 0.14); tone(523, 0.3, 0.14); tone(784, 0.6, 0.35); },
      checkpoint: () => { tone(988, 0, 0.08); tone(1319, 0.08, 0.08); tone(1568, 0.16, 0.22); },
      spill: () => { tone(660, 0, 0.1, "triangle", 0.07); tone(440, 0.12, 0.2, "triangle", 0.07); for (let i = 0; i < 8; i++) tone(1400 - i * 110, 0.5 + i * 0.06, 0.07, "square", 0.035); },
      finish: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.1, 0.12)); tone(784, 0.5, 0.12); tone(1047, 0.62, 0.4); for (let i = 0; i < 6; i++) tone(1800 - i * 60, 0.9 + i * 0.07, 0.05, "square", 0.03); },
    })[kind]();
  } catch {
    /* audio is a nice-to-have */
  }
}

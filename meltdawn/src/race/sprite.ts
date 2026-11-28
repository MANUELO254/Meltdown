// Original 16-bit runners, generated from a wallet address: colour, ears, scarf, shoes, markings.
import { keccak256 } from "viem";
export type Paths = { c: string; d: string }[];
export type Mood = "joy" | "worry" | null;

const BODY = ["#F07A5A", "#5CC9A0", "#A98BE0", "#F2C14E", "#E46A9A", "#9CCB4A", "#3FA7A3", "#F08A2C", "#8E5BB5", "#D9B27A", "#7C8CE8", "#C8553D"];
export const BODY_COUNT = BODY.length;
const SCARF = ["#E04848", "#FFD23F", "#3B3355", "#FF8FB1", "#4CC3D9", "#7CDB5C", "#FFFFFF", "#6A4CE0"];
const SHOE = ["#3B3355", "#FFFFFF", "#4CC3D9", "#FFD23F", "#7CDB5C", "#6A4CE0"];

const mix = (c: string, t: string, a: number) => {
  const p = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const x = p(c), y = p(t);
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * a).toString(16).padStart(2, "0")).join("");
};

const looks = new Map<string, string>();
/** Looks come from a hash of the address, so similar-looking addresses still get different runners. */
export function look(addr: string, bodyIdx?: number) {
  const a = addr.toLowerCase();
  let hex = looks.get(a);
  if (!hex) {
    hex = /^0x[0-9a-f]{40}$/.test(a) ? keccak256(a as `0x${string}`) : a;
    looks.set(a, hex);
  }
  const h = (i: number) => parseInt(hex!.slice(2 + i * 2, 4 + i * 2), 16) || 0;
  return { body: BODY[(bodyIdx ?? h(0)) % 12], bodyIdx: h(0) % 12, scarf: SCARF[h(1) % 8], shoe: SHOE[h(2) % 6], ears: h(3) % 4, mark: h(4) % 3 };
}

function toPaths(grid: string[][], C: Record<string, string>): Paths {
  const by: Record<string, string[]> = {};
  grid.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x];
      if (c === ".") {
        x++;
        continue;
      }
      let w = 1;
      while (x + w < row.length && row[x + w] === c) w++;
      (by[c] = by[c] || []).push(`M${x} ${y}h${w}v1h-${w}z`);
      x += w;
    }
  });
  return Object.keys(by).map((c) => ({ c: C[c], d: by[c].join("") }));
}

const cache = new Map<string, Paths>();

/** 20 × 19 pixels, facing right. Frames 0–3 make the run cycle. */
export function sprite(addr: string, frame: number, mood: Mood = null, bodyIdx?: number): Paths {
  const key = `${addr.toLowerCase()}|${frame}|${mood}|${bodyIdx}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const L = look(addr, bodyIdx);
  const C: Record<string, string> = {
    O: "#2A1F3D", B: L.body, D: mix(L.body, "#2A1F3D", 0.3), L: mix(L.body, "#FFFFFF", 0.5), W: mix(L.body, "#FFF6E0", 0.65),
    E: "#FFFFFF", P: "#2A1F3D", S: L.scarf, T: mix(L.scarf, "#2A1F3D", 0.32), K: L.shoe, k: mix(L.shoe, "#2A1F3D", 0.4), w: "#FFF6E0",
    R: "#FF7A9A", V: "#2A1F3D", v: "#9FF0FF", A: "#FFD23F", M: "#B8442E",
  };
  const bob = frame % 2, W = 20, H = 19, X = 4;
  const BODYT = [".....OOOOOO.....", "...OOLLBBBBOO...", "..OLLBBBBBEEEO..", "..OLBBBBBEEPPEO.", ".OLBBBBBBEEPEEO.", ".OBBBBBBBBEEEEO.", ".OBBBBBBBBBBOOO.", ".OSSSSSSSSSSSO..", ".OTTTTTTTTTTO...", "..ODDWWWWBBO....", "...OOOOOOOO....."];
  const TAIL = [["..SSSS", "TTT..."], [".SSSSS", "..TTT."], ["SSS.SS", "...TT."], ["..SSSS", ".TTTT."]][frame % 4];
  const EARS = [
    ["................", "...OO....OO.....", "...OLO..OBO....."],
    ["................", "...OOO...OOO....", "...OLO...OBO...."],
    ["...OO....OO.....", "...OLO...OBO....", "...OLO...OBO...."],
    ["..........A.....", ".........AAA....", "..........O....."],
  ][L.ears];
  const g = Array.from({ length: H }, () => Array<string>(W).fill("."));
  const put = (x: number, y: number, c: string) => {
    if (x >= 0 && x < W && y >= 0 && y < H && c !== ".") g[y][x] = c;
  };
  EARS.forEach((row, y) => [...row].forEach((c, x) => put(x + X, y + bob, c)));
  BODYT.forEach((row, y) => [...row].forEach((c, x) => put(x + X, y + 3 + bob, c)));
  [...TAIL[0]].forEach((c, x) => put(x, 10 + bob, c));
  [...TAIL[1]].forEach((c, x) => put(x, 11 + bob, c));
  if (L.mark === 1) {
    put(X + 11, 9 + bob, "R");
    put(X + 12, 9 + bob, "R");
  }
  if (L.mark === 2) {
    for (let x = X + 3; x <= X + 14; x++) put(x, 6 + bob, "V");
    for (let x = X + 9; x <= X + 14; x++) put(x, 7 + bob, "V");
    put(X + 11, 6 + bob, "v");
    put(X + 12, 6 + bob, "v");
  }
  if (mood === "worry") {
    put(X + 12, 9 + bob, "O");
    put(X + 13, 9 + bob, "B");
    put(X + 13, 4 + bob, "O");
    put(X + 3, 4 + bob, "E");
  }
  if (mood === "joy") {
    if (L.mark !== 2) {
      put(X + 11, 6 + bob, "O");
      put(X + 12, 6 + bob, "O");
      put(X + 11, 7 + bob, "E");
      put(X + 12, 7 + bob, "E");
    }
    put(X + 12, 9 + bob, "M");
    put(X + 13, 9 + bob, "M");
  }
  const LEGS = [
    [[X + 6, X + 3, 17], [X + 9, X + 12, 17]],
    [[X + 6, X + 6, 17], [X + 9, X + 9, 16]],
    [[X + 6, X + 11, 17], [X + 9, X + 4, 16]],
    [[X + 6, X + 8, 16], [X + 9, X + 9, 17]],
  ][frame % 4];
  LEGS.forEach(([hx, fx, fy], i) => {
    const hy = 14 + bob;
    for (let y = hy; y < fy; y++) put(Math.round(hx + ((fx - hx) * (y - hy + 1)) / (fy - hy + 1)), y, "O");
    const sc = i ? "K" : "k";
    [-1, 0, 1].forEach((dd) => {
      put(fx + dd, fy, sc);
      put(fx + dd, fy + 1, "w");
    });
    put(fx + 2, fy, "O");
    put(fx + 2, fy + 1, "O");
  });
  const out = toPaths(g, C);
  cache.set(key, out);
  return out;
}

/** An 8 × 6 head for the course map and the player cards. */
export function headIcon(addr: string, bodyIdx?: number): Paths {
  const L = look(addr, bodyIdx);
  return toPaths(
    [".OOOOOO.", "OBBBBEEO", "OBBBBEPO", "OBBBBBBO", "OSSSSSSO", ".OOOOOO."].map((r) => [...r]),
    { O: "#1A1333", B: L.body, E: "#FFFFFF", P: "#1A1333", S: L.scarf },
  );
}

/** Body colours for one race: each runner keeps its own colour unless another runner already has it. */
export function raceColours(addrs: string[]): number[] {
  const used = new Set<number>();
  return addrs.map((a) => {
    let i = look(a).bodyIdx;
    while (used.has(i) && used.size < BODY.length) i = (i + 1) % BODY.length;
    used.add(i);
    return i;
  });
}

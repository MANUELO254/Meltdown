// Plain JSON files under ./data. Enough for a referee that judges a few hundred pledges.
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import type { Track } from "./track.ts";

const ROOT = process.env.DATA_DIR || join(process.cwd(), "data");
mkdirSync(join(ROOT, "tracks"), { recursive: true });
mkdirSync(join(ROOT, "log"), { recursive: true });

function write(path: string, value: unknown) {
  const tmp = path + ".tmp";
  writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameSync(tmp, path);
}
function read<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export const saveTrack = (hash: string, t: Track) => write(join(ROOT, "tracks", `${hash.toLowerCase()}.json`), t);
export const loadTrack = (hash: string) => read<Track | null>(join(ROOT, "tracks", `${hash.toLowerCase()}.json`), null);

export type Entry = {
  at: number;
  step: number;
  pass: boolean;
  checks: { ok: boolean; text: string }[];
  say: string;
  evidence: string;
  /** sha256 of what was judged, so anyone holding the proof can show it's the same */
  digest: string;
  /** "milestone" cuts the melt rate, "done" completes the task; absent when nothing went on-chain */
  chain?: { what: "milestone" | "done"; tx: `0x${string}` };
  sig?: `0x${string}` | null;
};

const logPath = (key: string) => join(ROOT, "log", `${key.toLowerCase().replace(/[^a-z0-9-]/g, "")}.json`);
export const loadLog = (key: string) => read<Entry[]>(logPath(key), []);
export function appendLog(key: string, e: Entry) {
  const all = loadLog(key);
  all.push(e);
  write(logPath(key), all);
}

/** Highest step passed in order (0 = none). */
export function passed(log: Entry[]): number {
  let n = 0;
  for (const e of [...log].sort((a, b) => a.at - b.at)) if (e.pass && e.step === n + 1) n = e.step;
  return n;
}

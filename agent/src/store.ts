// Where the referee keeps tracks and verdicts.
//   On your machine: JSON files under ./data.
//   On Vercel (or anywhere with Upstash Redis): Redis over its REST API, so it works from serverless functions.
// Redis is used whenever KV_REST_API_URL / KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL / _TOKEN) are set.
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import type { Track } from "./track";

const REDIS_URL = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/$/, "");
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
export const BACKEND: "redis" | "files" = REDIS_URL && REDIS_TOKEN ? "redis" : "files";

async function redis<T = unknown>(...cmd: (string | number)[]): Promise<T> {
  const res = await fetch(REDIS_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${REDIS_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(cmd.map(String)),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => ({}))) as { result?: T; error?: string };
  if (!res.ok || data.error) throw new Error(`Storage error: ${data.error ?? res.status}`);
  return data.result as T;
}

// ------------------------------------------------------------------ files
const ROOT = process.env.DATA_DIR || (process.env.VERCEL ? "/tmp/meltdawn-data" : join(process.cwd(), "data"));
let made = false;
function dir(sub: string) {
  if (!made) {
    mkdirSync(join(ROOT, "tracks"), { recursive: true });
    mkdirSync(join(ROOT, "log"), { recursive: true });
    made = true;
  }
  return join(ROOT, sub);
}
const safe = (k: string) => k.toLowerCase().replace(/[^a-z0-9-]/g, "");
function writeJson(path: string, value: unknown) {
  const tmp = path + ".tmp";
  writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameSync(tmp, path);
}
function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

// ------------------------------------------------------------------ tracks
export async function saveTrack(hash: string, t: Track) {
  if (BACKEND === "redis") await redis("SET", `md:track:${safe(hash)}`, JSON.stringify(t));
  else writeJson(join(dir("tracks"), `${safe(hash)}.json`), t);
}
export async function loadTrack(hash: string): Promise<Track | null> {
  if (BACKEND === "redis") {
    const s = await redis<string | null>("GET", `md:track:${safe(hash)}`);
    return s ? (JSON.parse(s) as Track) : null;
  }
  return readJson<Track | null>(join(dir("tracks"), `${safe(hash)}.json`), null);
}

// ------------------------------------------------------------------ verdict logs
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

export async function loadLog(key: string): Promise<Entry[]> {
  if (BACKEND === "redis") {
    const items = await redis<string[]>("LRANGE", `md:log:${safe(key)}`, 0, -1);
    return (items ?? []).map((s) => JSON.parse(s) as Entry);
  }
  return readJson<Entry[]>(join(dir("log"), `${safe(key)}.json`), []);
}
export async function appendLog(key: string, e: Entry) {
  if (BACKEND === "redis") {
    await redis("RPUSH", `md:log:${safe(key)}`, JSON.stringify(e));
    return;
  }
  const path = join(dir("log"), `${safe(key)}.json`);
  const all = readJson<Entry[]>(path, []);
  all.push(e);
  writeJson(path, all);
}

/** Highest step passed in order (0 = none). */
export function passed(log: Entry[]): number {
  let n = 0;
  for (const e of [...log].sort((a, b) => a.at - b.at)) if (e.pass && e.step === n + 1) n = e.step;
  return n;
}

// ------------------------------------------------------------------ locks and limits
// One judgement per person at a time, and one on-chain transaction at a time (so nonces never collide).
// In memory on one machine; in Redis when several serverless copies may run at once.
const local = new Map<string, Promise<unknown>>();

export async function withLock<R>(name: string, fn: () => Promise<R>, holdMs = 280_000): Promise<R> {
  if (BACKEND === "files") {
    const prev = local.get(name) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    local.set(name, next.catch(() => undefined));
    return next;
  }
  const key = `md:lock:${safe(name)}`;
  const me = Math.random().toString(36).slice(2);
  const until = Date.now() + holdMs;
  for (;;) {
    const ok = await redis<string | null>("SET", key, me, "NX", "PX", holdMs);
    if (ok === "OK") break;
    if (Date.now() > until) throw new Error("The referee is busy with this one. Try again in a moment.");
    await new Promise((r) => setTimeout(r, 400));
  }
  try {
    return await fn();
  } finally {
    // release only if it's still ours
    const cur = await redis<string | null>("GET", key).catch(() => null);
    if (cur === me) await redis("DEL", key).catch(() => undefined);
  }
}

const hits = new Map<string, number[]>();
/** Gentle per-IP limits, so a stranger can't spend the AI quota. Returns false when over. */
export async function allow(bucket: string, ip: string, perHour: number): Promise<boolean> {
  if (BACKEND === "redis") {
    const key = `md:rl:${safe(bucket)}:${safe(ip.replace(/[.:]/g, "-"))}:${Math.floor(Date.now() / 3_600_000)}`;
    const n = await redis<number>("INCR", key);
    if (n === 1) await redis("EXPIRE", key, 3700).catch(() => undefined);
    return n <= perHour;
  }
  const k = bucket + ip, now = Date.now();
  const recent = (hits.get(k) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= perHour) return false;
  recent.push(now);
  hits.set(k, recent);
  return true;
}

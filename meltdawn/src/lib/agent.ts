// Talks to the AI referee service (agent/ in the contracts repo).
import type { Step, Track } from "./track";

const env = import.meta.env as Record<string, string | undefined>;
export const AGENT_URL = (env.VITE_AGENT_URL ?? "http://localhost:8787").replace(/\/$/, "");

export type Health = { ok: boolean; referee: `0x${string}` | null; model: string; ai: boolean; solo: boolean; duels: boolean };

export type Draft = {
  now: number;
  steps: Step[];
  verdict: { level: "ok" | "tight" | "bad"; head: string; sub: string };
  why: { icon: string; text: string }[];
  fixes?: { deadline?: number; goal?: string };
};

export type Entry = {
  at: number;
  step: number;
  pass: boolean;
  checks: { ok: boolean; text: string }[];
  say: string;
  evidence: string;
  digest: string;
  chain?: { what: "milestone" | "done"; tx: `0x${string}` };
  sig?: `0x${string}` | null;
};

export type Submission = { link?: string; note?: string; file?: { name: string; type: string; data: string } };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(AGENT_URL + path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  } catch {
    throw new Error(`Can’t reach the AI referee at ${AGENT_URL}. Is it running? (agent/: npm start)`);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `The referee answered ${res.status}.`);
  return data;
}

export const health = () => call<Health>("/health");

export const draft = (args: {
  goal: string;
  notes: string;
  deadline: number;
  preset: { id: string; name: string; rate: string; per: string };
  players: number;
}) => call<Draft>("/draft", { method: "POST", body: JSON.stringify({ ...args, tzOffset: -new Date().getTimezoneOffset() }) });

export const putTrack = (track: Track) => call<{ hash: `0x${string}` }>("/tracks", { method: "POST", body: JSON.stringify({ track }) });
export const getTrack = (hash: string) => call<{ track: Track }>(`/tracks/${hash}`);

export const soloLog = (id: bigint) => call<{ passed: number; log: Entry[] }>(`/log/solo/${id}`);
export const pactLog = (id: bigint, member: string) => call<{ passed: number; log: Entry[] }>(`/log/pact/${id}/${member.toLowerCase()}`);
export const pactProgress = (id: bigint) =>
  call<{ members: { address: `0x${string}`; passed: number; lastAt: number }[] }>(`/progress/pact/${id}`);

export const submitProof = (args: { kind: "solo" | "pact"; id: bigint; member?: string; step: number; submission: Submission }) =>
  call<{ entry: Entry; passed: number }>("/proof", {
    method: "POST",
    body: JSON.stringify({ ...args, id: String(args.id) }),
  });

/** Tracks are kept in the browser too, so a pledge never loses its track if the referee restarts. */
const tkey = (hash: string) => `meltdawn:track:${hash.toLowerCase()}`;
export function rememberTrack(hash: string, t: Track) {
  try {
    localStorage.setItem(tkey(hash), JSON.stringify(t));
  } catch {
    /* storage unavailable */
  }
}
export function recallTrack(hash: string): Track | null {
  try {
    const s = localStorage.getItem(tkey(hash));
    return s ? (JSON.parse(s) as Track) : null;
  } catch {
    return null;
  }
}

export async function fileToSubmission(f: File): Promise<Submission["file"]> {
  // the referee may run on Vercel, which refuses requests over 4.5 MB; base64 adds a third
  if (f.size > 3_000_000) throw new Error("That file is too big (3 MB max). Export a smaller PDF, or share a link instead.");
  const buf = new Uint8Array(await f.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { name: f.name, type: f.type, data: btoa(bin) };
}

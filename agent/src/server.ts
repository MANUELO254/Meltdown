// MeltDawn's AI referee. Drafts tracks, judges proof, signs Done on Base Sepolia.
//   npm install && cp .env.example .env   (fill it in)
//   npm start
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import type { Entry } from "./store.ts";

// a tiny .env loader, so there's nothing else to install
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const { PROVIDER, HAS_KEY, modelLabel, draftTrack, judge } = await import("./ai.ts");
const { gather } = await import("./evidence.ts");
const chain = await import("./chain.ts");
const store = await import("./store.ts");
const T = await import("./track.ts");

const PORT = Number(process.env.PORT || 8787);
const ORIGINS = (process.env.ALLOWED_ORIGIN || "http://localhost:5173").split(",").map((s) => s.trim());

class Http extends Error {
  constructor(public code: number, msg: string) {
    super(msg);
  }
}

function cors(req: IncomingMessage, res: ServerResponse) {
  const o = req.headers.origin ?? "";
  if (ORIGINS.includes("*") || ORIGINS.includes(o)) res.setHeader("access-control-allow-origin", o || "*");
  res.setHeader("vary", "origin");
  res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type");
}

function send(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function body<T>(req: IncomingMessage, limit = 16_000_000): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new Http(413, "That’s too big to send.");
    chunks.push(c as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as T;
  } catch {
    throw new Http(400, "Bad JSON.");
  }
}

// gentle per-IP limits, so a stranger can't spend the API key
const hits = new Map<string, number[]>();
function limit(req: IncomingMessage, bucket: string, perHour: number) {
  const ip = (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0].trim() || req.socket.remoteAddress || "?";
  const k = bucket + ip;
  const now = Date.now();
  const recent = (hits.get(k) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= perHour) throw new Http(429, "Slow down a little: too many requests this hour.");
  recent.push(now);
  hits.set(k, recent);
}

// one judgement at a time per person, so a double click can't attest twice
const locks = new Map<string, Promise<unknown>>();
function serial<R>(key: string, fn: () => Promise<R>): Promise<R> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  locks.set(key, next.catch(() => undefined));
  return next;
}

const isAddr = (s: unknown): s is `0x${string}` => typeof s === "string" && /^0x[0-9a-fA-F]{40}$/.test(s);
const keyOf = (s: { kind: string; id: bigint; doer: string }) => (s.kind === "solo" ? `c-${s.id}` : `p-${s.id}-${s.doer.toLowerCase()}`);

async function route(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x");
  const parts = url.pathname.split("/").filter(Boolean);

  if (req.method === "GET" && url.pathname === "/health") {
    return send(res, 200, {
      ok: true,
      referee: chain.account?.address ?? null,
      provider: PROVIDER,
      model: modelLabel(),
      ai: HAS_KEY,
      solo: !!chain.DECLARATIONS,
      duels: !!chain.PACT_DECLARATIONS,
    });
  }

  if (req.method === "POST" && url.pathname === "/draft") {
    limit(req, "draft", 40);
    const b = await body<{ goal?: string; notes?: string; deadline?: number; preset?: { id: string; name: string; rate: string; per: string }; players?: number; tzOffset?: number }>(req, 100_000);
    const goal = String(b.goal ?? "").trim();
    if (!goal) throw new Http(400, "Write a goal first.");
    if (goal.length > 200) throw new Http(400, "Keep the goal under 200 characters; put the detail in the notes.");
    const now = Math.floor(Date.now() / 1000);
    const deadline = Number(b.deadline);
    if (!Number.isFinite(deadline) || deadline <= now + 30) throw new Http(400, "The deadline has to be in the future.");
    const draft = await draftTrack({
      goal,
      notes: String(b.notes ?? "").slice(0, 600),
      now,
      deadline: Math.floor(deadline),
      preset: b.preset ?? { id: "normal", name: "Normal", rate: "10%", per: "a day" },
      players: Math.max(1, Math.min(10, Number(b.players) || 1)),
      tzOffset: Math.max(-840, Math.min(840, Number(b.tzOffset) || 0)),
    });
    return send(res, 200, { now, ...draft });
  }

  if (req.method === "POST" && url.pathname === "/tracks") {
    limit(req, "tracks", 60);
    const b = await body<{ track?: unknown }>(req, 100_000);
    if (!T.validTrack(b.track)) throw new Http(400, "That isn’t a valid track.");
    const hash = T.trackHash(b.track);
    store.saveTrack(hash, b.track);
    return send(res, 200, { hash });
  }

  if (req.method === "GET" && parts[0] === "tracks" && parts[1]) {
    const t = store.loadTrack(parts[1]);
    return t ? send(res, 200, { track: t }) : send(res, 404, { error: "No track with that fingerprint here." });
  }

  // GET /log/solo/:id   GET /log/pact/:id/:member
  if (req.method === "GET" && parts[0] === "log") {
    const key = parts[1] === "solo" ? `c-${parts[2]}` : `p-${parts[2]}-${String(parts[3] ?? "").toLowerCase()}`;
    const log = store.loadLog(key);
    return send(res, 200, { passed: store.passed(log), log });
  }

  // GET /progress/pact/:id  → how many steps each member has cleared
  if (req.method === "GET" && parts[0] === "progress" && parts[1] === "pact" && /^\d+$/.test(parts[2] ?? "")) {
    const members = await chain.pactMembers(BigInt(parts[2]));
    return send(res, 200, {
      members: members.map((m) => {
        const log = store.loadLog(`p-${parts[2]}-${m.toLowerCase()}`);
        const last = [...log].reverse().find((e) => e.pass);
        return { address: m, passed: store.passed(log), lastAt: last?.at ?? 0 };
      }),
    });
  }

  if (req.method === "POST" && url.pathname === "/proof") {
    limit(req, "proof", 60);
    const b = await body<{ kind?: string; id?: string | number; member?: string; step?: number; submission?: { link?: string; note?: string; file?: { name: string; type: string; data: string } } }>(req);
    if (!/^\d+$/.test(String(b.id ?? ""))) throw new Http(400, "Which pledge or duel?");
    const id = BigInt(String(b.id));
    const subject =
      b.kind === "pact"
        ? isAddr(b.member)
          ? await chain.pactSubject(id, b.member)
          : (() => { throw new Http(400, "Which member?"); })()
        : await chain.soloSubject(id);

    return serial(keyOf(subject), async () => {
      if (!subject.open) throw new Http(409, subject.kind === "pact" ? "This duel isn’t running: everyone must stake first, and it can’t be over." : "This pledge is already closed.");
      const track = store.loadTrack(subject.trackHash);
      if (!track) throw new Http(404, "The referee doesn’t have this track. Open the pledge in the app once so it can send it.");
      if (T.trackHash(track) !== subject.trackHash) throw new Http(409, "The stored track doesn’t match the sealed fingerprint.");

      const key = keyOf(subject);
      const log = store.loadLog(key);
      const done = store.passed(log);
      const stepNo = Number(b.step);
      if (!Number.isInteger(stepNo) || stepNo < 1 || stepNo > track.steps.length) throw new Http(400, "No such step.");
      if (stepNo <= done) throw new Http(409, `Step ${stepNo} has already passed.`);
      if (stepNo > done + 1) throw new Http(409, `Clear step ${done + 1} first. Steps pass in order.`);

      const sub = b.submission ?? {};
      const evidence = await gather(sub).catch((e: Error) => {
        throw new Http(400, e.message);
      });
      const step = track.steps[stepNo - 1];
      const verdict = await judge({ goal: subject.goal, stepNo, steps: track.steps.length, step, code: T.proofCode(subject.ref), evidence });

      const entry: Entry = {
        at: Math.floor(Date.now() / 1000),
        step: stepNo,
        pass: verdict.pass,
        checks: verdict.checks,
        say: verdict.say,
        evidence: evidence.summary,
        digest: createHash("sha256").update(JSON.stringify(sub)).digest("hex"),
      };

      if (verdict.pass) {
        const last = stepNo === track.steps.length;
        if (last) entry.chain = { what: "done", tx: await chain.attest(subject.doer, subject.ref) };
        else if (subject.milestones) entry.chain = { what: "milestone", tx: await chain.attest(subject.doer, T.stepRef(subject.ref, stepNo)) };
      }
      entry.sig = await chain.sign(JSON.stringify({ key, track: subject.trackHash, ...entry, sig: undefined }));
      store.appendLog(key, entry);
      return send(res, 200, { entry, passed: verdict.pass ? stepNo : done });
    });
  }

  send(res, 404, { error: "Not found." });
}

createServer(async (req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }
  try {
    await route(req, res);
  } catch (e) {
    const code = e instanceof Http ? e.code : 500;
    const msg = e instanceof Error ? e.message : String(e);
    if (code === 500) console.error(e);
    if (!res.headersSent) send(res, code, { error: msg });
  }
}).listen(PORT, () => {
  console.log(`MeltDawn referee on http://localhost:${PORT}`);
  console.log(`  wallet   ${chain.account?.address ?? "MISSING (set AGENT_PRIVATE_KEY)"}`);
  console.log(`  ai       ${PROVIDER} · ${modelLabel()}${HAS_KEY ? "" : `  (MISSING ${PROVIDER === "gemini" ? "GEMINI_API_KEY" : "ANTHROPIC_API_KEY"})`}`);
  console.log(`  solo     ${chain.DECLARATIONS ?? "off (set DECLARATIONS)"}`);
  console.log(`  duels    ${chain.PACT_DECLARATIONS ?? "off (set PACT_DECLARATIONS)"}`);
});

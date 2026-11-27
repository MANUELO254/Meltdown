// A TypeScript copy of MeltMath.melted, so the UI can show the melt tick by tick
// without asking the chain every second. The contract stays the source of truth:
// useCommitments re-reads it every few seconds.

const BPS = 10_000n;

export type Commitment = {
  id: bigint;
  owner: `0x${string}`;
  status: number; // 0 None, 1 Open, 2 Done, 3 Expired, 4 Cancelled
  milestonesTotal: number;
  milestonesHit: number;
  token: `0x${string}`;
  sink: `0x${string}`;
  pactId: bigint;
  bleedStart: bigint;
  expiry: bigint;
  cpTime: bigint;
  closedAt: bigint;
  stake: bigint;
  meltedPaid: bigint;
  cpMelted: bigint;
  period: bigint;
  rateBps: bigint;
  capBps: bigint;
};

/**
 * Turns the 18-field tuple from `commitments(id)` into something readable.
 *
 * viem decodes small integers (uint8, uint16, uint32) as JS numbers and larger
 * ones (uint64, uint128) as BigInts. Convert every field explicitly: a stray
 * number mixed into BigInt maths throws "Cannot mix BigInt and other types".
 */
type Num = number | bigint;
const big = (v: unknown) => BigInt(v as Num);
const num = (v: unknown) => Number(v as Num);

export function toCommitment(id: bigint, r: readonly unknown[]): Commitment {
  return {
    id,
    owner: r[0] as `0x${string}`,
    status: num(r[1]),
    milestonesTotal: num(r[2]),
    milestonesHit: num(r[3]),
    token: r[5] as `0x${string}`,
    sink: r[6] as `0x${string}`,
    pactId: big(r[7]),
    bleedStart: big(r[8]),
    expiry: big(r[9]),
    cpTime: big(r[10]),
    closedAt: big(r[11]),
    stake: big(r[12]),
    meltedPaid: big(r[13]),
    cpMelted: big(r[14]),
    period: big(r[15]),
    rateBps: big(r[16]),
    capBps: big(r[17]),
  };
}

export function cap(c: Commitment): bigint {
  return (c.stake * c.capBps) / BPS;
}

/** What has melted at time `t` (unix seconds). Mirrors MeltMath.melted. */
export function melted(c: Commitment, t: bigint): bigint {
  if (c.status !== 1) return c.meltedPaid; // closed: nothing moves any more
  if (t <= c.bleedStart) return c.cpMelted;

  const ceiling = cap(c);
  const periodsNow = (t - c.bleedStart) / c.period;
  const periodsCp =
    c.cpTime > c.bleedStart ? (c.cpTime - c.bleedStart) / c.period : 0n;
  const effRate =
    c.milestonesTotal === 0
      ? c.rateBps
      : (c.rateBps * BigInt(c.milestonesTotal - c.milestonesHit)) /
        BigInt(c.milestonesTotal);

  const m = c.cpMelted + (c.stake * effRate * (periodsNow - periodsCp)) / BPS;
  return m > ceiling ? ceiling : m;
}

/** Unix seconds when the next melt step lands, or null if it can't melt again. */
export function nextStepAt(c: Commitment, t: bigint): bigint | null {
  if (c.status !== 1) return null;
  if (melted(c, t) >= cap(c)) return null;
  if (t <= c.bleedStart) return c.bleedStart + c.period;
  const periodsNow = (t - c.bleedStart) / c.period;
  return c.bleedStart + (periodsNow + 1n) * c.period;
}

export const STATUS = ["None", "Open", "Done", "Expired", "Cancelled"];

// ---------------------------------------------------------------- formatting

/** USDC has 6 decimals. */
export function fmtUsdc(v: bigint, dp = 2): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const whole = a / 1_000_000n;
  const frac = (a % 1_000_000n).toString().padStart(6, "0").slice(0, dp);
  return (neg ? "-" : "") + whole.toString() + (dp ? "." + frac : "");
}

export function parseUsdc(s: string): bigint {
  const [w, f = ""] = s.trim().split(".");
  const frac = (f + "000000").slice(0, 6);
  return BigInt(w || "0") * 1_000_000n + BigInt(frac || "0");
}

/** "3d 4h", "14h 20m", "2m 05s" */
export function countdown(seconds: number): string {
  if (seconds <= 0) return "now";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

export function shortAddr(a?: string): string {
  return a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "";
}

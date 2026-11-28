// The track format and its fingerprints. The referee service has an identical copy (agent/src/track.ts):
// if you change one, change both, or the hashes stop matching.
import { encodeAbiParameters, keccak256, toBytes } from "viem";

export type ProofKind = "link" | "file" | "image" | "text";

export type Step = {
  title: string;
  /** What counts as proof, in words the referee will judge against. */
  proof: string;
  kind: ProofKind;
  /** Unix seconds. Guidance only: the vault enforces the final deadline, not these. */
  due: number;
  /** Rough hours of work, from the planner. */
  effort: number;
};

export type Track = {
  v: 1;
  goal: string;
  /** Unix seconds; the commitment's deadline. */
  deadline: number;
  /** Preset id: urgent | normal | long | demo. */
  preset: string;
  steps: Step[];
};

/** At most this many steps: MeltVault.MAX_MILESTONES. */
export const MAX_STEPS = 5;
export const MAX_TEXT = 280;
const SEP = " · track ";

/** Fixed key order, so the same track always hashes the same. */
export function canonical(t: Track): string {
  return JSON.stringify({
    v: 1,
    goal: t.goal,
    deadline: t.deadline,
    preset: t.preset,
    steps: t.steps.map((s) => ({ title: s.title, proof: s.proof, kind: s.kind, due: s.due, effort: s.effort })),
  });
}

export const trackHash = (t: Track): `0x${string}` => keccak256(toBytes(canonical(t)));

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** The declaration text: the goal, then the track's fingerprint. Fits Declarations.MAX_TEXT. */
export function declText(goal: string, hash: `0x${string}`): string {
  let g = goal.trim().replace(/\s+/g, " ");
  const room = MAX_TEXT - bytes(SEP + hash);
  while (bytes(g) > room) g = g.slice(0, -1);
  return g + SEP + hash;
}

/** Pulls the fingerprint back out of a declaration, or null for a plain free-text pledge. */
export function hashFromText(text: string): `0x${string}` | null {
  const m = /track (0x[0-9a-fA-F]{64})\s*$/.exec(text);
  return m ? (m[1].toLowerCase() as `0x${string}`) : null;
}

export const goalFromText = (text: string) => text.replace(/ · track 0x[0-9a-fA-F]{64}\s*$/, "");

/** Mirrors Declarations.taskRef / PactDeclarations.taskRef. */
export function taskRef(doer: `0x${string}`, text: string, salt: `0x${string}`): `0x${string}` {
  return keccak256(
    encodeAbiParameters([{ type: "address" }, { type: "bytes32" }, { type: "bytes32" }], [doer, keccak256(toBytes(text)), salt]),
  );
}

/** The fingerprint for step i (1-based): a vault milestone, so passing it cuts the melt rate. */
export function stepRef(ref: `0x${string}`, i: number): `0x${string}` {
  return keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [ref, BigInt(i)]));
}

/** A short code the doer puts in their proof, so nobody can pass off someone else's work. */
export const proofCode = (ref: `0x${string}`) => "MD-" + ref.slice(2, 8).toUpperCase();

export function validTrack(t: unknown): t is Track {
  const x = t as Track;
  return (
    !!x &&
    x.v === 1 &&
    typeof x.goal === "string" &&
    x.goal.trim().length > 0 &&
    Number.isInteger(x.deadline) &&
    typeof x.preset === "string" &&
    Array.isArray(x.steps) &&
    x.steps.length >= 1 &&
    x.steps.length <= MAX_STEPS &&
    x.steps.every(
      (s) =>
        typeof s.title === "string" &&
        s.title.length > 0 &&
        s.title.length <= 120 &&
        typeof s.proof === "string" &&
        s.proof.length > 0 &&
        s.proof.length <= 300 &&
        ["link", "file", "image", "text"].includes(s.kind) &&
        Number.isInteger(s.due) &&
        typeof s.effort === "number",
    )
  );
}

import { encodeAbiParameters, keccak256, toBytes, toHex } from "viem";

/** Mirrors Declarations.taskRef: keccak256(abi.encode(doer, keccak256(bytes(text)), salt)). */
export function taskRef(doer: `0x${string}`, text: string, salt: `0x${string}`): `0x${string}` {
  return keccak256(
    encodeAbiParameters([{ type: "address" }, { type: "bytes32" }, { type: "bytes32" }], [doer, keccak256(toBytes(text)), salt]),
  );
}

export function newSalt(): `0x${string}` {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

export const MAX_TEXT = 280;
export const textBytes = (s: string) => new TextEncoder().encode(s).length;

/**
 * A pledge is sealed (createSolo) before its words are stored (declare). If the second
 * step is interrupted, the words are kept here so the Commitments tab can finish it.
 */
export type Pending = { id: string; watcher: `0x${string}`; salt: `0x${string}`; text: string };
const key = (doer: string) => `meltdawn:pending:${doer.toLowerCase()}`;

export function loadPending(doer?: string): Pending[] {
  if (!doer) return [];
  try {
    return JSON.parse(localStorage.getItem(key(doer)) ?? "[]") as Pending[];
  } catch {
    return [];
  }
}
export function savePending(doer: string, p: Pending) {
  try {
    const all = loadPending(doer).filter((x) => x.id !== p.id);
    localStorage.setItem(key(doer), JSON.stringify([...all, p]));
  } catch {
    /* storage unavailable: the declare step just can't be resumed later */
  }
}
export function clearPending(doer: string, id: string) {
  try {
    localStorage.setItem(key(doer), JSON.stringify(loadPending(doer).filter((x) => x.id !== id)));
  } catch {
    /* ignore */
  }
}

/** Same idea for pacts: created (createPact) before the goal is stored (declare). */
export type PactPending = { pactId: string; referee: `0x${string}`; salt: `0x${string}`; text: string };
const pkey = (creator: string) => `meltdawn:pactpending:${creator.toLowerCase()}`;

export function loadPactPending(creator?: string): PactPending[] {
  if (!creator) return [];
  try {
    return JSON.parse(localStorage.getItem(pkey(creator)) ?? "[]") as PactPending[];
  } catch {
    return [];
  }
}
export function savePactPending(creator: string, p: PactPending) {
  try {
    const all = loadPactPending(creator).filter((x) => x.pactId !== p.pactId);
    localStorage.setItem(pkey(creator), JSON.stringify([...all, p]));
  } catch {
    /* ignore */
  }
}
export function clearPactPending(creator: string, pactId: string) {
  try {
    localStorage.setItem(pkey(creator), JSON.stringify(loadPactPending(creator).filter((x) => x.pactId !== pactId)));
  } catch {
    /* ignore */
  }
}

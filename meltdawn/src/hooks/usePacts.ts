import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { BOND_CAUSE, DUEL_CAUSE, VAULT, pactAbi, vaultAbi } from "../lib/contracts";
import { toCommitment, type Commitment } from "../lib/melt";

export type PactKind = "duel" | "bond" | "other";
/** 0 None, 1 Forming, 2 Active, 3 Finished, 4 Cancelled */
export const PACT_STATUS = ["None", "Forming", "Active", "Finished", "Cancelled"];

export type Member = {
  index: number;
  address: `0x${string}`;
  /** 0n until they join */
  commitmentId: bigint;
  commitment: Commitment | null;
};

export type Pact = {
  id: bigint;
  kind: PactKind;
  creator: `0x${string}`;
  cause: `0x${string}`;
  status: number;
  size: number;
  joined: number;
  doneCount: number;
  pot: bigint;
  terms: {
    token: `0x${string}`;
    stake: bigint;
    rateBps: number;
    capBps: number;
    period: number;
    deadline: bigint;
    grace: number;
    expiryDelay: number;
  };
  members: Member[];
};

const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

function kindOf(cause: string): PactKind {
  if (same(cause, DUEL_CAUSE)) return "duel";
  if (same(cause, BOND_CAUSE)) return "bond";
  return "other";
}

type RawPact = readonly [
  {
    creator: `0x${string}`;
    cause: `0x${string}`;
    status: number;
    size: number;
    joined: number;
    doneCount: number;
    closedCount: number;
    pot: bigint;
    terms: Record<string, unknown>;
  },
  readonly `0x${string}`[],
  readonly bigint[],
];

/**
 * Every pact the connected wallet created or is invited to, with each member's
 * live commitment. Pacts are few, so one multicall over all of them is fine.
 */
export function usePacts() {
  const { address } = useAccount();

  const { data: nextPactId } = useReadContract({
    address: VAULT,
    abi: pactAbi,
    functionName: "nextPactId",
    query: { refetchInterval: 8000 },
  });
  const n = nextPactId ? Number(nextPactId) : 0;
  const pactIds = Array.from({ length: n }, (_, i) => BigInt(i + 1));

  const { data: rawPacts, isLoading } = useReadContracts({
    contracts: pactIds.map((id) => ({ address: VAULT, abi: pactAbi, functionName: "pact" as const, args: [id] as const })),
    query: { enabled: n > 0, refetchInterval: 8000 },
  });

  // decode, keep the ones that involve me
  const decoded: Omit<Pact, "members">[] = [];
  const memberLists: { addrs: readonly `0x${string}`[]; ids: readonly bigint[] }[] = [];
  rawPacts?.forEach((r, i) => {
    if (r.status !== "success") return;
    const [p, addrs, ids] = r.result as unknown as RawPact;
    const involved = same(p.creator, address) || addrs.some((a) => same(a, address));
    if (!address || !involved) return;
    const t = p.terms;
    decoded.push({
      id: pactIds[i],
      kind: kindOf(p.cause),
      creator: p.creator,
      cause: p.cause,
      status: Number(p.status),
      size: Number(p.size),
      joined: Number(p.joined),
      doneCount: Number(p.doneCount),
      pot: BigInt(p.pot),
      terms: {
        token: t.token as `0x${string}`,
        stake: BigInt(t.stake as bigint),
        rateBps: Number(t.rateBps),
        capBps: Number(t.capBps),
        period: Number(t.period),
        deadline: BigInt(t.deadline as bigint),
        grace: Number(t.grace),
        expiryDelay: Number(t.expiryDelay),
      },
    });
    memberLists.push({ addrs, ids: ids.map((x) => BigInt(x)) });
  });

  // every member commitment across those pacts, in one multicall
  const commitmentIds = memberLists.flatMap((m) => m.ids.filter((id) => id !== 0n));
  const { data: rawCommitments } = useReadContracts({
    contracts: commitmentIds.map((id) => ({ address: VAULT, abi: vaultAbi, functionName: "commitments" as const, args: [id] as const })),
    query: { enabled: commitmentIds.length > 0, refetchInterval: 8000 },
  });
  const byId = new Map<string, Commitment>();
  rawCommitments?.forEach((r, i) => {
    if (r.status === "success") byId.set(String(commitmentIds[i]), toCommitment(commitmentIds[i], r.result as readonly unknown[]));
  });

  const pacts: Pact[] = decoded.map((p, i) => ({
    ...p,
    members: memberLists[i].addrs.map((a, idx) => {
      const cid = memberLists[i].ids[idx] ?? 0n;
      return { index: idx, address: a, commitmentId: cid, commitment: cid ? byId.get(String(cid)) ?? null : null };
    }),
  }));
  pacts.sort((a, b) => Number(b.id - a.id));

  return { pacts, nextPactId: nextPactId ?? 0n, isLoading };
}

export function myIndex(p: Pact, me?: string): number {
  return p.members.findIndex((m) => same(m.address, me));
}

export { same };

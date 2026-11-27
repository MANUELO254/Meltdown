import { useEffect, useState } from "react";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { VAULT, vaultAbi } from "../lib/contracts";
import { toCommitment, type Commitment } from "../lib/melt";

/** A clock that ticks once a second, so melt figures count up on their own. */
export function useNow(): bigint {
  const [now, setNow] = useState(() => BigInt(Math.floor(Date.now() / 1000)));
  useEffect(() => {
    const t = setInterval(
      () => setNow(BigInt(Math.floor(Date.now() / 1000))),
      1000,
    );
    return () => clearInterval(t);
  }, []);
  return now;
}

/**
 * Every commitment belonging to the connected wallet.
 *
 * Reads nextId, then asks for each commitment in one multicall. That beats
 * scanning logs: public RPCs cap how many blocks a log query may span, and the
 * ids here are small. Swap to a log scan if this ever grows past a few hundred.
 */
export function useCommitments() {
  const { address } = useAccount();

  const { data: nextId } = useReadContract({
    address: VAULT,
    abi: vaultAbi,
    functionName: "nextId",
    query: { refetchInterval: 8000 },
  });

  const count = nextId ? Number(nextId) : 0;
  const ids = Array.from({ length: count }, (_, i) => BigInt(i + 1));

  const { data, refetch, isLoading } = useReadContracts({
    contracts: ids.map((id) => ({
      address: VAULT,
      abi: vaultAbi,
      functionName: "commitments" as const,
      args: [id] as const,
    })),
    query: { enabled: count > 0, refetchInterval: 8000 },
  });

  const mine: Commitment[] = [];
  if (data && address) {
    data.forEach((res, i) => {
      if (res.status !== "success") return;
      const c = toCommitment(ids[i], res.result as readonly unknown[]);
      if (c.owner.toLowerCase() === address.toLowerCase()) mine.push(c);
    });
  }
  mine.sort((a, b) => Number(b.id - a.id));

  return {
    all: mine,
    open: mine.filter((c) => c.status === 1),
    closed: mine.filter((c) => c.status > 1),
    isLoading,
    refetch,
  };
}

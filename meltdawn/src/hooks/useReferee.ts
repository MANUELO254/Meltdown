import { useQuery } from "@tanstack/react-query";
import { health } from "../lib/agent";

/** The AI referee's address and what it's set up for. null while it can't be reached. */
export function useReferee() {
  const q = useQuery({ queryKey: ["referee"], queryFn: health, refetchInterval: 30_000, retry: 1 });
  return { referee: q.data?.referee ?? null, health: q.data ?? null, error: q.error as Error | null, loading: q.isLoading };
}

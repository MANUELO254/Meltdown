/** Wallet and RPC errors, reworded for people. */
export function friendly(e: unknown): string {
  const raw =
    (e as { shortMessage?: string })?.shortMessage ?? (e as Error)?.message ?? String(e);

  if (/user rejected|user denied|rejected the request/i.test(raw)) {
    return "You cancelled it in your wallet.";
  }
  if (/exceeds max transaction gas limit|gas required exceeds|execution reverted|reverted/i.test(raw)) {
    return `Your wallet tested this and it would fail on-chain, so nothing was sent. (${raw})`;
  }
  if (/insufficient funds/i.test(raw)) {
    return "Not enough Base Sepolia ETH for gas.";
  }
  return raw;
}

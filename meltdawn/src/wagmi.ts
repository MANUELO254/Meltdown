import { http, createConfig } from "wagmi";
import { baseSepolia } from "wagmi/chains";
import { injected } from "wagmi/connectors";

export const config = createConfig({
  chains: [baseSepolia],
  connectors: [injected()],
  transports: {
    // Swap in an Alchemy/QuickNode URL here if the public RPC rate-limits you.
    [baseSepolia.id]: http(import.meta.env.VITE_RPC_URL as string | undefined),
  },
});

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}

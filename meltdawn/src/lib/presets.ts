// Mirrors src/Presets.sol. Keep the two in step.

export type PresetId = "urgent" | "normal" | "long" | "demo";

export const CAP_BPS = 5000;

export type Preset = {
  id: PresetId;
  name: string;
  rate: string;
  per: string;
  rateBps: number;
  period: number;
  grace: number;
  /** Shown only when demo mode is on. */
  demoOnly?: boolean;
  badge: { bg: string; fg: string };
};

export const PRESETS: Preset[] = [
  {
    id: "urgent",
    name: "Urgent",
    rate: "2%",
    per: "an hour",
    rateBps: 200,
    period: 3600,
    grace: 3600,
    badge: { bg: "#F6C7B6", fg: "#8A2F12" },
  },
  {
    id: "normal",
    name: "Normal",
    rate: "10%",
    per: "a day",
    rateBps: 1000,
    period: 86400,
    grace: 86400,
    badge: { bg: "#CBE6CB", fg: "#1E5A37" },
  },
  {
    id: "long",
    name: "Long goal",
    rate: "15%",
    per: "a week",
    rateBps: 1500,
    period: 604800,
    grace: 604800,
    badge: { bg: "#CFE0F2", fg: "#244C78" },
  },
  {
    id: "demo",
    name: "Demo",
    rate: "10%",
    per: "a minute",
    rateBps: 1000,
    period: 60,
    grace: 0,
    demoOnly: true,
    badge: { bg: "#EADCF2", fg: "#5B3A78" },
  },
];

export function periodsToCap(rateBps: number): number {
  return Math.ceil(CAP_BPS / rateBps);
}

export type Terms = {
  token: `0x${string}`;
  stake: bigint;
  rateBps: number;
  capBps: number;
  period: number;
  deadline: bigint;
  grace: number;
  expiryDelay: number;
};

/**
 * Full terms for a preset. The commitment closes as failed one period after the
 * cap is reached, so every preset can melt all the way to its cap.
 */
export function termsFor(
  p: Preset,
  token: `0x${string}`,
  stake: bigint,
  deadline: bigint,
): Terms {
  return {
    token,
    stake,
    rateBps: p.rateBps,
    capBps: CAP_BPS,
    period: p.period,
    deadline,
    grace: p.grace,
    expiryDelay: p.grace + (periodsToCap(p.rateBps) + 1) * p.period,
  };
}

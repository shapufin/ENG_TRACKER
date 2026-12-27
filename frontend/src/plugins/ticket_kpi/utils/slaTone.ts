import type { Tone } from "@/components/ui/tone";

/** Same rule as the scorecard's SLA colouring: 100% target, "watch" from 80% of it. */
export const SLA_WATCH_PCT = 80;

export const slaTone = (pct: number): Tone =>
  pct >= 100 ? "success" : pct >= SLA_WATCH_PCT ? "warning" : "danger";

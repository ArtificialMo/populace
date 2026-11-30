import type { ScriptStep } from "../input/scripted.ts";

/**
 * Default choreography for automated release gameplay videos (12 s).
 * Future releases should update this sequence to showcase newly implemented features.
 */
export const SHOWCASE_STEPS: ScriptStep[] = [
  { t: 1.4, moveY: 1 },
  { t: 1.2, moveY: 1, sprint: 1, lookYaw: 0.25 },
  { t: 0.9, moveY: 1, sprint: 1, jump: true },
  { t: 0.7, moveY: 1, sprint: 1, lookYaw: -0.35 },
  { t: 0.9, moveY: 1, sprint: 1, jump: true },
  { t: 1.1, moveY: 1, sprint: 1, lookYaw: 0.55 },
  { t: 0.9, moveY: 1, sprint: 1, jump: true },
  { t: 1.0, moveY: 1, lookYaw: -0.45 },
  { t: 0.9, moveY: 1, sprint: 1, jump: true },
  { t: 1.2, moveY: 1, sprint: 1, lookYaw: 0.4 },
  { t: 0.9, moveY: 1, sprint: 1, jump: true },
  { t: 1.4, moveY: 1, lookYaw: 0.3 },
];

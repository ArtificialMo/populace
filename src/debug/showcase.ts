import type { ScriptStep } from "../input/scripted.ts";

/**
 * Default choreography for automated release gameplay videos (12 s).
 * Showcases sprinting >2 s to transform into Car Mode, double-jumping with a 360° spin,
 * morphing into the robot-parts skateboard on rail approach, grinding with blazing sparks,
 * and chaining flips across the 3-tier vertical rail park.
 */
export const SHOWCASE_STEPS: ScriptStep[] = [
  // Sprint straight ahead for >2.4 s so the robot transforms into Car Mode and zooms!
  { t: 2.5, moveY: 1, sprint: 1, lookYaw: 0.15 },
  // Carve right in Car Mode toward the starter launch ramp and hop out into a 360° double jump!
  { t: 0.7, moveX: 0.65, moveY: 0.75, sprint: 1, lookYaw: -0.35 },
  { t: 0.3, moveY: 1, sprint: 1, jump: true },
  { t: 0.55, moveY: 1, sprint: 1, jump: true, lookYaw: 0.3 },
  // Grind up the rail as the robot-parts skateboard with massive sparks!
  { t: 1.1, moveY: 1, sprint: 1, lookYaw: -0.25 },
  { t: 0.7, moveY: 1, sprint: 1, trick: true, lookYaw: 0.25 },
  // Double-jump off the rail into a quick trick and chain onto the Tier-2 wave rail!
  { t: 0.26, moveY: 1, sprint: 1, jump: true },
  { t: 0.48, moveY: 1, sprint: 1, jump: true, lookYaw: 0.3 },
  { t: 1.6, moveY: 1, sprint: 1, lookYaw: -0.35 },
  { t: 0.75, moveY: 1, sprint: 1, trick: true, lookYaw: 0.3 },
  { t: 1.5, moveY: 1, sprint: 1, lookYaw: 0.25 },
  { t: 1.56, moveY: 1, sprint: 1 },
];

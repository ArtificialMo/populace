import type { ScriptStep } from "../input/scripted.ts";

/**
 * Default choreography for automated release gameplay videos (12 s).
 * Showcases the 3-tier vertical rail park, grinding with massive sparks,
 * double-jumping off a rail into a random quick trick, chaining onto higher
 * sky rails, and building the live combo meter.
 */
export const SHOWCASE_STEPS: ScriptStep[] = [
  // Sprint diagonally toward the Starter Launch Ramp (x = 2.5, z = 3.5..16.0) and hop on.
  { t: 0.85, moveX: 0.52, moveY: 0.86, sprint: 1 },
  { t: 0.45, moveX: 0.35, moveY: 0.94, sprint: 1, jump: true },
  // Grind up the starter launch ramp with blazing sparks + rising combo meter!
  { t: 0.75, moveY: 1, sprint: 1, lookYaw: 0.25 },
  // Pull off an on-rail flip trick mid-climb.
  { t: 0.7, moveY: 1, sprint: 1, trick: true, lookYaw: -0.2 },
  // Jump off the rail, then DOUBLE JUMP mid-air to trigger a random quick trick onto the Tier-2 Mid-Sky Wave!
  { t: 0.28, moveY: 1, sprint: 1, jump: true },
  { t: 0.45, moveY: 1, sprint: 1, jump: true, lookYaw: 0.3 },
  // Hold a Long Grind along the undulating Tier-2 Mid-Sky Wave rail!
  { t: 1.5, moveY: 1, sprint: 1, lookYaw: -0.35 },
  { t: 0.75, moveY: 1, sprint: 1, trick: true, lookYaw: 0.3 },
  // Double-jump off the wave peak up toward the Tier-3 Apex Sky Spine!
  { t: 0.28, moveX: -0.25, moveY: 0.95, sprint: 1, jump: true },
  { t: 0.55, moveX: -0.35, moveY: 0.92, sprint: 1, jump: true, lookYaw: -0.4 },
  { t: 1.6, moveY: 1, sprint: 1, lookYaw: -0.35 },
  { t: 0.75, moveY: 1, sprint: 1, trick: true, lookYaw: 0.3 },
  { t: 1.6, moveY: 1, sprint: 1, lookYaw: 0.25 },
  { t: 1.49, moveY: 1, sprint: 1, jump: true },
];

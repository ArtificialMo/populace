import type { ScriptStep } from "../input/scripted.ts";

/**
 * Default choreography for automated release gameplay videos (12 s).
 * Showcases rail grinding with massive flashy sparks, on-rail flips/tricks,
 * and rail-to-rail transfers across the starter and wave rails.
 */
export const SHOWCASE_STEPS: ScriptStep[] = [
  // Sprint diagonally toward the starter rail (x = 2.5, z = 3.5..16.5) and hop on.
  { t: 0.85, moveX: 0.52, moveY: 0.86, sprint: 1 },
  { t: 0.45, moveX: 0.35, moveY: 0.94, sprint: 1, jump: true },
  // Grind the starter rail with blazing sparks!
  { t: 0.65, moveY: 1, sprint: 1, lookYaw: 0.25 },
  // Pull off a flashy on-rail flip trick mid-grind.
  { t: 0.75, moveY: 1, sprint: 1, trick: true, lookYaw: -0.25 },
  // Another trick before launching off the end toward the wave roller rail.
  { t: 0.7, moveY: 1, sprint: 1, trick: true },
  { t: 0.55, moveY: 1, sprint: 1, jump: true },
  // Mid-air flip onto the wave roller rail!
  { t: 0.55, moveY: 1, sprint: 1, trick: true, lookYaw: 0.35 },
  // Ride the undulating wave rail with huge sparks.
  { t: 1.4, moveY: 1, sprint: 1, lookYaw: -0.35 },
  { t: 0.75, moveY: 1, sprint: 1, trick: true, lookYaw: 0.3 },
  { t: 1.2, moveY: 1, sprint: 1, lookYaw: -0.25 },
  // Pop off with a big air flip and carve back toward the skyline arc.
  { t: 0.55, moveX: 0.4, moveY: 0.9, sprint: 1, jump: true },
  { t: 0.65, moveX: 0.4, moveY: 0.9, sprint: 1, trick: true, lookYaw: 0.5 },
  { t: 1.5, moveY: 1, sprint: 1, lookYaw: 0.35 },
  { t: 1.45, moveY: 1, sprint: 1, jump: true, lookYaw: -0.3 },
];

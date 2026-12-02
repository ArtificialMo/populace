import type { ScriptStep } from "../input/scripted.ts";

/**
 * Default choreography for automated release gameplay videos (12 s).
 * Showcases Car Mode (>2 s sprint), predictive raycast Boat Mode across the
 * East Cove water lagoon, and Skateboard rail grinding with transform flourishes.
 */
export const SHOWCASE_STEPS: ScriptStep[] = [
  // Sprint east-southeast for >2.2 s -> transforms into Car Mode with flourish, then raycast-morphs into Boat Mode entering East Cove water!
  { t: 2.6, moveX: 0.94, moveY: -0.34, sprint: 1, lookYaw: 0.35 },
  // Glide across the shimmering East Cove lagoon as the robot-parts boat!
  { t: 2.0, moveX: 0.2, moveY: 0.98, sprint: 1, lookYaw: -0.45 },
  // Carve north-west back out of the water (raycast exits boat mode before shore) toward the starter rail!
  { t: 1.8, moveX: -0.7, moveY: 0.72, sprint: 1, lookYaw: -0.3 },
  // Jump & double-jump with a 360° spin onto the rail (raycast enters skateboard mode ahead of contact)!
  { t: 0.3, moveY: 1, sprint: 1, jump: true },
  { t: 0.55, moveY: 1, sprint: 1, jump: true, lookYaw: 0.35 },
  { t: 1.5, moveY: 1, sprint: 1, lookYaw: -0.25 },
  { t: 0.75, moveY: 1, sprint: 1, trick: true, lookYaw: 0.3 },
  { t: 2.5, moveY: 1, sprint: 1, lookYaw: -0.2 },
];

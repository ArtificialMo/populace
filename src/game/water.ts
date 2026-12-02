/**
 * Water lagoons — pure TypeScript geometry & predictive raycast queries (no engine imports).
 *
 * Keeps spawn `(0, 0, 0)` and the straight `+Z` walkway completely dry while placing
 * two large, scenic lagoons beside the east and west rail lines for seamless rail-to-boat
 * and car-to-boat play.
 */
export interface WaterZone {
  readonly id: string;
  readonly cx: number;
  readonly cz: number;
  readonly radius: number;
  readonly surfaceY: number;
}

const DEFAULT_WATER: readonly WaterZone[] = [
  // East Cove Lagoon — sits right beside the East Express Drop-In rail for rail-to-boat launches!
  { id: "east-cove", cx: 18, cz: -4, radius: 11.5, surfaceY: 0.04 },
  // West Oasis Lagoon — sits beside the South Return Arch and West Staircase.
  { id: "west-oasis", cx: -19, cz: -12, radius: 10.5, surfaceY: 0.04 },
];

export function getDefaultWaterZones(): readonly WaterZone[] {
  return DEFAULT_WATER;
}

/** Returns the water zone containing `(x, z)`, or null if on dry floor. */
export function waterAt(zones: readonly WaterZone[], x: number, z: number): WaterZone | null {
  for (let i = 0; i < zones.length; i++) {
    const w = zones[i]!;
    const dx = x - w.cx;
    const dz = z - w.cz;
    if (dx * dx + dz * dz <= w.radius * w.radius) return w;
  }
  return null;
}

/**
 * Predictive raycast along horizontal velocity `(vx, vz)` over `lookahead` seconds.
 * Returns whether the ray predicts entering water (when currently dry) or exiting
 * water onto shore (when currently in water) before the character reaches the edge.
 */
export function raycastWater(
  zones: readonly WaterZone[],
  x: number,
  z: number,
  vx: number,
  vz: number,
  lookahead: number,
): { hitWater: boolean; leavingWater: boolean } {
  const currentlyIn = waterAt(zones, x, z) !== null;
  const speed = Math.hypot(vx, vz);
  if (speed < 0.25) return { hitWater: currentlyIn, leavingWater: false };
  // Sample 5 points along the forward ray up to `lookahead` seconds.
  const steps = 5;
  let willBeIn = false;
  let willBeOut = false;
  for (let i = 1; i <= steps; i++) {
    const t = (i / steps) * lookahead;
    const px = x + vx * t;
    const pz = z + vz * t;
    const inW = waterAt(zones, px, pz) !== null;
    if (inW) willBeIn = true;
    else willBeOut = true;
  }
  return {
    hitWater: !currentlyIn && willBeIn,
    leavingWater: currentlyIn && willBeOut,
  };
}

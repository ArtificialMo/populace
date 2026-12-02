/**
 * Grind rails — pure TypeScript geometry & spatial queries (no engine imports).
 *
 * Each rail is a smooth 3D Catmull-Rom curve sampled into evenly-spaced arc-length
 * segments with precomputed unit tangents and an AABB for fast rejection.
 * Both `CharacterController` (physics/latching) and `src/render/railsMesh.ts`
 * (merged procedural tube + stanchion geometry) read from this single source of truth.
 */
import { clamp } from "../core/math.ts";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RailSample {
  x: number;
  y: number;
  z: number;
  /** Cumulative arc length from rail start (m). */
  s: number;
  /** Unit tangent along increasing s. */
  tx: number;
  ty: number;
  tz: number;
}

export interface Rail {
  readonly id: string;
  readonly radius: number;
  readonly length: number;
  readonly samples: readonly RailSample[];
  /** Indices into `samples` where support posts connect down to y = 0. */
  readonly supportIndices: readonly number[];
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface RailLatch {
  rail: Rail;
  s: number;
  point: RailSample;
  distSq: number;
}

export const RAIL_RADIUS = 0.048;

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/** Build a sampled Rail from 3D control points. */
export function buildRail(id: string, controlPoints: readonly Vec3[], radius = RAIL_RADIUS, stepsPerSpan = 10): Rail {
  const n = controlPoints.length;
  const raw: Vec3[] = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = controlPoints[Math.max(0, i - 1)]!;
    const p1 = controlPoints[i]!;
    const p2 = controlPoints[i + 1]!;
    const p3 = controlPoints[Math.min(n - 1, i + 2)]!;
    const steps = i === n - 2 ? stepsPerSpan : stepsPerSpan;
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      raw.push({
        x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
        y: catmullRom(p0.y, p1.y, p2.y, p3.y, t),
        z: catmullRom(p0.z, p1.z, p2.z, p3.z, t),
      });
    }
  }
  raw.push({ ...controlPoints[n - 1]! });

  const samples: RailSample[] = [];
  let s = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < raw.length; i++) {
    const p = raw[i]!;
    if (i > 0) {
      const prev = raw[i - 1]!;
      s += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
    }
    const prev = raw[Math.max(0, i - 1)]!;
    const next = raw[Math.min(raw.length - 1, i + 1)]!;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    samples.push({ x: p.x, y: p.y, z: p.z, s, tx: dx / len, ty: dy / len, tz: dz / len });
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }

  // Place support posts near the ends and roughly every 4.5 m along the rail.
  const supportIndices: number[] = [];
  const totalLen = s;
  const postCount = Math.max(2, Math.round(totalLen / 4.5) + 1);
  for (let p = 0; p < postCount; p++) {
    const targetS = postCount === 1 ? totalLen * 0.5 : (p / (postCount - 1)) * (totalLen - 0.5) + 0.25;
    let best = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const diff = Math.abs(samples[i]!.s - targetS);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = i;
      }
    }
    if (supportIndices[supportIndices.length - 1] !== best) supportIndices.push(best);
  }

  return { id, radius, length: totalLen, samples, supportIndices, minX, maxX, minY, maxY, minZ, maxZ };
}

/** Sample position and unit tangent at arc-length `s` along a rail. */
export function sampleRail(rail: Rail, s: number, out?: RailSample): RailSample {
  const clamped = clamp(s, 0, rail.length);
  const samples = rail.samples;
  // Binary search for segment containing `clamped`.
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid]!.s <= clamped) lo = mid;
    else hi = mid;
  }
  const a = samples[lo]!;
  const b = samples[hi]!;
  const span = b.s - a.s;
  const u = span > 1e-6 ? (clamped - a.s) / span : 0;
  const tx = a.tx + (b.tx - a.tx) * u;
  const ty = a.ty + (b.ty - a.ty) * u;
  const tz = a.tz + (b.tz - a.tz) * u;
  const tLen = Math.hypot(tx, ty, tz) || 1;
  const res = out ?? { x: 0, y: 0, z: 0, s: 0, tx: 0, ty: 0, tz: 1 };
  res.x = a.x + (b.x - a.x) * u;
  res.y = a.y + (b.y - a.y) * u;
  res.z = a.z + (b.z - a.z) * u;
  res.s = clamped;
  res.tx = tx / tLen;
  res.ty = ty / tLen;
  res.tz = tz / tLen;
  return res;
}

/**
 * Find the closest rail point within latching distance of the robot's feet `(x, y, z)`.
 * Only latches when feet are close to the rail horizontally and within the vertical capture
 * band (including swept downward crossings so fast falls never tunnel through a rail).
 */
export function findGrindLatch(
  rails: readonly Rail[],
  x: number,
  y: number,
  z: number,
  prevY: number,
  latchRadius: number,
  heightAbove: number,
  heightBelow: number,
  excludeId: string | null,
): RailLatch | null {
  const r2 = latchRadius * latchRadius;
  let best: RailLatch | null = null;
  const sweepTop = Math.max(prevY, y) + heightAbove;
  const sweepBot = Math.min(prevY, y) - heightBelow;

  for (let ri = 0; ri < rails.length; ri++) {
    const rail = rails[ri]!;
    if (rail.id === excludeId) continue;
    if (
      x < rail.minX - latchRadius ||
      x > rail.maxX + latchRadius ||
      z < rail.minZ - latchRadius ||
      z > rail.maxZ + latchRadius ||
      sweepTop < rail.minY ||
      sweepBot > rail.maxY + rail.radius
    ) {
      continue;
    }

    const samples = rail.samples;
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i]!;
      const b = samples[i + 1]!;
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const abLenSq = abx * abx + abz * abz;
      const t = abLenSq > 1e-8 ? clamp(((x - a.x) * abx + (z - a.z) * abz) / abLenSq, 0, 1) : 0;
      const px = a.x + abx * t;
      const py = a.y + (b.y - a.y) * t + rail.radius;
      const pz = a.z + abz * t;

      const dx = x - px;
      const dz = z - pz;
      const horizSq = dx * dx + dz * dz;
      if (horizSq > r2) continue;

      const dy = y - py;
      const crossedDown = prevY >= py - 0.08 && y <= py + heightAbove;
      if (!crossedDown && (dy > heightAbove || dy < -heightBelow)) continue;

      const score = horizSq + dy * dy * 0.5;
      if (!best || score < best.distSq) {
        const s = a.s + (b.s - a.s) * t;
        best = { rail, s, point: sampleRail(rail, s), distSq: score };
      }
    }
  }
  return best;
}

/**
 * Returns true if the airborne robot is close enough to a rail to anticipate
 * entering a grind (starts the smooth robot -> skateboard morph just before contact).
 */
export function isApproachingRail(
  rails: readonly Rail[],
  x: number,
  y: number,
  z: number,
  radius: number,
  heightAbove: number,
  heightBelow: number,
  excludeId: string | null,
): boolean {
  const r2 = radius * radius;
  for (let ri = 0; ri < rails.length; ri++) {
    const rail = rails[ri]!;
    if (rail.id === excludeId) continue;
    if (
      x < rail.minX - radius ||
      x > rail.maxX + radius ||
      z < rail.minZ - radius ||
      z > rail.maxZ + radius ||
      y + heightBelow < rail.minY ||
      y - heightAbove > rail.maxY + rail.radius
    ) {
      continue;
    }
    const samples = rail.samples;
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i]!;
      const b = samples[i + 1]!;
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const abLenSq = abx * abx + abz * abz;
      const t = abLenSq > 1e-8 ? clamp(((x - a.x) * abx + (z - a.z) * abz) / abLenSq, 0, 1) : 0;
      const dx = x - (a.x + abx * t);
      const dz = z - (a.z + abz * t);
      if (dx * dx + dz * dz > r2) continue;
      const dy = y - (a.y + (b.y - a.y) * t + rail.radius);
      if (dy <= heightAbove && dy >= -heightBelow) return true;
    }
  }
  return false;
}

/**
 * Predictive ballistic raycast along `(vx, vy, vz)` with downward gravity `g` over
 * `lookahead` seconds. Returns true if the predicted trajectory will intersect any
 * rail's capture volume before the character arrives, so the 0.5 s skateboard
 * transform begins smoothly ahead of contact.
 */
export function raycastRailTrajectory(
  rails: readonly Rail[],
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  gravity: number,
  lookahead: number,
  radius: number,
  excludeId: string | null,
): boolean {
  const steps = 6;
  for (let i = 1; i <= steps; i++) {
    const t = (i / steps) * lookahead;
    const px = x + vx * t;
    const py = y + vy * t - 0.5 * gravity * t * t;
    const pz = z + vz * t;
    if (py < 0.2) break;
    if (isApproachingRail(rails, px, py, pz, radius, 0.55, 0.45, excludeId)) {
      return true;
    }
  }
  return false;
}

let cachedRails: readonly Rail[] | null = null;

/**
 * The Populace Vertical Rail Park — 11 interconnected rails across 3 height tiers
 * (Tier 1: 0.7–1.6 m, Tier 2: 1.8–2.9 m, Tier 3: 3.1–4.5 m sky lines).
 *
 * Designed for continuous combo flow, double-jump climbs, and rail-to-rail transfers,
 * while keeping spawn `(0, 0, 0)` and the straight `+Z` walkway open at ground level.
 */
export function getDefaultRails(): readonly Rail[] {
  if (cachedRails) return cachedRails;
  cachedRails = [
    // 1. Starter Launch Ramp (Tier 1 -> Tier 2): right ahead-right, climbs smoothly toward the sky line.
    buildRail("starter-launch", [
      { x: 2.5, y: 0.72, z: 3.5 },
      { x: 2.5, y: 1.05, z: 9.8 },
      { x: 2.5, y: 1.72, z: 16.0 },
    ], RAIL_RADIUS, 6),

    // 2. Mid-Sky Wave Chain (Tier 2): directly ahead of starter launch for effortless double-jump chains.
    buildRail("mid-sky-wave", [
      { x: 2.5, y: 1.85, z: 18.8 },
      { x: 2.5, y: 2.65, z: 24.5 },
      { x: 2.5, y: 2.05, z: 30.0 },
      { x: 2.5, y: 2.95, z: 35.5 },
    ], RAIL_RADIUS, 7),

    // 3. Apex Sky Spine (Tier 3): towering 4.4 m centerpiece arch curving from the wave rail back west.
    buildRail("apex-sky-spine", [
      { x: 2.0, y: 3.1, z: 37.5 },
      { x: -4.5, y: 4.35, z: 34.0 },
      { x: -10.5, y: 4.15, z: 26.5 },
      { x: -13.0, y: 3.25, z: 18.5 },
    ], RAIL_RADIUS, 7),

    // 4. Welcome S-Climb (Tier 1 -> Tier 2): ahead-left sweeping S-curve rising into the west tiers.
    buildRail("welcome-s-climb", [
      { x: -2.8, y: 0.72, z: 4.0 },
      { x: -4.8, y: 1.35, z: 10.0 },
      { x: -3.2, y: 1.95, z: 16.0 },
      { x: -7.5, y: 2.35, z: 21.5 },
    ], RAIL_RADIUS, 7),

    // 5. West Staircase Low (Tier 1): entry into the triple-step parallel transfer ladder.
    buildRail("stair-low", [
      { x: -9.5, y: 0.78, z: 1.5 },
      { x: -9.5, y: 1.05, z: 8.5 },
      { x: -9.5, y: 0.85, z: 15.5 },
    ], RAIL_RADIUS, 5),

    // 6. West Staircase Mid (Tier 2): parallel 2.4 m west & 1.1 m higher for side-transfer double jumps.
    buildRail("stair-mid", [
      { x: -11.9, y: 1.85, z: 3.0 },
      { x: -11.9, y: 2.25, z: 10.0 },
      { x: -11.9, y: 1.95, z: 17.0 },
    ], RAIL_RADIUS, 5),

    // 7. West Staircase Sky (Tier 3): top step of the transfer ladder, feeds straight into the Sky Bridge!
    buildRail("stair-sky", [
      { x: -14.3, y: 3.05, z: 4.5 },
      { x: -14.3, y: 3.45, z: 11.5 },
      { x: -14.3, y: 3.15, z: 18.5 },
    ], RAIL_RADIUS, 5),

    // 8. Overhead Sky Bridge (Tier 3): spans high across the entire arena from West Sky to East Corkscrew.
    buildRail("sky-bridge", [
      { x: -12.5, y: 3.15, z: 8.5 },
      { x: -4.0, y: 3.65, z: 10.5 },
      { x: 4.5, y: 3.65, z: 10.5 },
      { x: 12.5, y: 3.2, z: 8.5 },
    ], RAIL_RADIUS, 7),

    // 9. East Helical Climb (Tier 1 -> Tier 3): long sweeping spiral climbing from 0.72 m up to 3.55 m!
    buildRail("east-helical-climb", [
      { x: 6.8, y: 0.72, z: 2.0 },
      { x: 12.2, y: 1.55, z: 6.5 },
      { x: 14.5, y: 2.65, z: 13.5 },
      { x: 11.0, y: 3.55, z: 19.5 },
    ], RAIL_RADIUS, 7),

    // 10. East Express Drop-In (Tier 3 -> Tier 1): blazing downhill plunge for max speed & sparks!
    buildRail("east-express-drop", [
      { x: 13.5, y: 3.25, z: 6.0 },
      { x: 13.0, y: 2.35, z: -2.0 },
      { x: 9.5, y: 1.35, z: -9.5 },
      { x: 3.5, y: 0.8, z: -13.5 },
    ], RAIL_RADIUS, 7),

    // 11. South Return Arch (Tier 1 -> Tier 2 -> Tier 1): loops south-west back toward spawn & West Staircase.
    buildRail("south-return-arch", [
      { x: 1.5, y: 0.78, z: -13.5 },
      { x: -4.5, y: 1.95, z: -14.0 },
      { x: -9.0, y: 1.45, z: -8.5 },
      { x: -9.5, y: 0.78, z: -1.5 },
    ], RAIL_RADIUS, 7),
  ];
  return cachedRails;
}

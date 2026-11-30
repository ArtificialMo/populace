/**
 * World collision query. Version 001 is an infinite flat plane at y = 0.
 * When the community adds terrain or objects, implement this interface
 * (heightfield, or Havok shape casts) and the controller keeps working.
 */
export interface GroundHit {
  height: number;
  /** Surface normal (unit). */
  nx: number;
  ny: number;
  nz: number;
}

export interface World {
  groundAt(x: number, z: number): GroundHit | null;
}

const FLAT_HIT: GroundHit = Object.freeze({ height: 0, nx: 0, ny: 1, nz: 0 });

export const flatWorld: World = {
  groundAt: () => FLAT_HIT,
};

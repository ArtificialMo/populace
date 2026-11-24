/**
 * SOUND MIX (src/audio/sound.ts): levels for the procedural sound. 0 silences a group.
 * Community requests like "louder footsteps" or "quieter beeps" are satisfied here.
 */
export const sound = {
  master: 0.45,
  steps: 0.26,
  chirps: 0.38,
  servo: 0.1,
  /** Natural variation per hit: pitch and length (+/- fraction), loudness (up to -fraction). */
  pitchVariation: 0.1,
  lengthVariation: 0.2,
  volumeVariation: 0.25,
} as const;

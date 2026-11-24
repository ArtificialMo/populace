/**
 * SOUND MIX (src/audio/sound.ts): levels for the procedural sound. 0 silences a group.
 * Community requests like "louder footsteps" or "less wind" are satisfied here.
 */
export const sound = {
  master: 0.7,
  steps: 0.35,
  chirps: 0.5,
  servo: 0.18,
  wind: 0.09,
} as const;

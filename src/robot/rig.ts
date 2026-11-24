/**
 * Robot skeleton dimensions (metres), shared by the model and the (pure) gait maths.
 * Proportions: ~1.35 m tall, chibi head, short limbs.
 */
export const RIG = {
  thigh: 0.18,
  shin: 0.175,
  ankleHeight: 0.055,
  hipWidth: 0.085,
  pelvisHeight: 0.41,
  shoulderWidth: 0.205,
  shoulderHeight: 0.27,
  upperArm: 0.13,
  forearm: 0.12,
  neckHeight: 0.375,
  headCenter: 0.255,
} as const;

/** Foot contact points relative to the ankle (foot mesh in robotModel.ts). m */
export const FOOT = {
  /** Sole height below the ankle origin. */
  sole: -0.055,
  /** Heel contact (pivot for heel strike). */
  heelZ: -0.055,
  /** Toe-tip contact (pivot for push-off; the foot is rigid, so it rolls on its tip). */
  toeZ: 0.1,
} as const;

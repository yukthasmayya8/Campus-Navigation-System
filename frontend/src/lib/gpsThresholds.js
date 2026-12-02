/**
 * Shared GPS and spatial decision thresholds.
 *
 * Keeping these in one place makes the conservative interpretation of browser
 * accuracy explicit. Browser-reported accuracy is an estimate, not a guaranteed
 * error bound, so safety-related thresholds use a multiplier where noted.
 */
export const GPS_THRESHOLDS = Object.freeze({
  captureTargetM: 20,
  captureMaxM: 30,
  captureStaleMs: 15000,
  navigationMaxM: 30,
  /** A fix older than this is not trusted for route maths (~10 s target). */
  navigationStaleMs: 10000,
  /** Walking implausibility limit; a jump needs consensus fixes to override it. */
  walkingMaxSpeedMps: 4,
  jumpConsensusFixes: 3,
  jumpConsensusM: 15,
  /** Above this reported accuracy no off-path claim is made. */
  weakAccuracyM: 25,
  suggestionMaxAccuracyM: 25,
  suggestionMaxDistanceM: 80,
  boundaryAccuracyM: 30,
  buildingStaleMs: 15000,
  ambiguousGapM: 12,
  hysteresisM: 15,
  switchFixes: 3,
  offPathBaseM: 30,
  offPathClearFixes: 2,
  offPathClearFactor: 0.5,
  arrivalBaseM: 15,
  arrivalConfirmFixes: 2,
  progressHysteresisM: 3,
  matchCandidateDistanceM: 100,
  segmentSwitchMarginM: 5,
  /** Conservative multiplier for estimated horizontal accuracy. */
  accuracySafetyFactor: 2,
  arrivalAccuracyAllowanceM: 5,
});

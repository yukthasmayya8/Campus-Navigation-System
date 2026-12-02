import { PositionFilter } from './positionFilter.js';
import { locateOnPath, pathLength, segmentsLength, haversine } from './geo.js';
import { GPS_THRESHOLDS } from './gpsThresholds.js';

const asSegments = (points = [], segments = []) => {
  const usable = Array.isArray(segments) ? segments.filter((s) => Array.isArray(s) && s.length) : [];
  if (usable.length) return usable;
  return points.length ? [points] : [];
};

/**
 * Follows a recorded path: filtered position, monotonic progress, off-path and
 * arrival detection. Stored geometry is never edited: the projection is a
 * display/progress aid only.
 *
 * A recorded GPS gap is not walkable evidence, so it is excluded from the
 * remaining distance and can never make the tracker report arrival at the end
 * of an earlier segment.
 */
export class PathTracker {
  constructor(points, {
    segments,
    offPathMeters = GPS_THRESHOLDS.offPathBaseM,
    offPathFixes = GPS_THRESHOLDS.jumpConsensusFixes,
    offPathClearFixes = GPS_THRESHOLDS.offPathClearFixes,
    offPathClearFactor = GPS_THRESHOLDS.offPathClearFactor,
    arrivalMeters = GPS_THRESHOLDS.arrivalBaseM,
    arrivalConfirmFixes = GPS_THRESHOLDS.arrivalConfirmFixes,
    weakAccuracyM = GPS_THRESHOLDS.weakAccuracyM,
    progressHysteresisM = GPS_THRESHOLDS.progressHysteresisM,
    maxCandidateDistanceM = GPS_THRESHOLDS.matchCandidateDistanceM,
    destinationEntrance = null,
    now = () => Date.now(),
  } = {}) {
    this.points = points || [];
    this.segments = asSegments(this.points, segments);
    this.opts = {
      offPathMeters, offPathFixes, offPathClearFixes, offPathClearFactor,
      arrivalMeters, arrivalConfirmFixes, weakAccuracyM, progressHysteresisM,
      maxCandidateDistanceM, destinationEntrance, now,
    };
    this.strikes = 0;
    this.clearStrikes = 0;
    this.arrivalStrikes = 0;
    this.arrived = false;
    this.maxProgress = 0;
    this.weakSignal = false;
    this.lastMatch = null;

    this.offsets = [];
    this.suffix = new Array(this.segments.length + 1).fill(0);
    let offset = 0;
    this.segments.forEach((seg, i) => { this.offsets.push(offset); offset += seg.length; this.suffix[i] = 0; });
    for (let i = this.segments.length - 1; i >= 0; i -= 1) {
      this.suffix[i] = this.suffix[i + 1] + pathLength(this.segments[i]);
    }
    this.totalLength = this.suffix[0] || 0;
  }

  update(fix) {
    if (!this.filter) this.filter = new PositionFilter({ now: this.opts.now });
    const accepted = this.filter.accept(fix);
    if (!accepted.ok) return { ok: false, reason: accepted.reason };

    const accuracy = accepted.accuracy;
    // Accuracy widens the corridor, but a weak fix must never produce an
    // off-path claim. The UI shows "GPS signal weak" instead.
    this.weakSignal = accuracy > this.opts.weakAccuracyM;
    const matchThreshold = Math.max(this.opts.offPathMeters, accuracy * GPS_THRESHOLDS.accuracySafetyFactor);
    const candidates = [];
    this.segments.forEach((segment, segmentIndex) => {
      if (!segment.length) return;
      const loc = locateOnPath(accepted.position, segment);
      if (!Number.isFinite(loc.distance)) return;
      candidates.push({
        distance: loc.distance,
        segment: (this.offsets[segmentIndex] || 0) + Math.max(0, loc.segment || 0),
        segmentIndex,
        segmentPoint: loc.segment || 0,
        remaining: loc.remaining + (this.suffix[segmentIndex + 1] || 0),
        projected: loc.point,
      });
    });
    if (!candidates.length) return { ok: false, reason: 'no_path' };

    const valid = candidates.filter((c) => c.distance <= Math.max(this.opts.maxCandidateDistanceM, matchThreshold * 2));
    const pool = valid.length ? valid : candidates;
    const nearest = pool.slice().sort((a, b) => a.distance - b.distance)[0];

    // Segment hysteresis: a tiny distance advantage on an adjacent segment is
    // not enough to abandon the current map-matched segment.
    let best = nearest;
    if (this.lastMatch) {
      const current = pool.find((c) => c.segmentIndex === this.lastMatch.segmentIndex);
      if (current && current.distance <= nearest.distance + GPS_THRESHOLDS.segmentSwitchMarginM
          && current.distance <= matchThreshold) best = current;
    }
    const advancedSegment = this.lastMatch ? best.segmentIndex > this.lastMatch.segmentIndex : false;

    this.lastMatch = {
      segmentIndex: best.segmentIndex,
      segmentPoint: best.segmentPoint,
      projected: best.projected,
      timestamp: Number.isFinite(fix.timestamp) ? fix.timestamp : Date.now(),
      distance: best.distance,
    };

    // Forward-only progress with hysteresis: noise/backtracking cannot move the
    // dot backwards, and a jump to a later segment needs either a confident fix
    // or a clear advance along the recorded polyline.
    const progress = Math.max(0, this.totalLength - best.remaining);
    const confident = best.distance <= accuracy;
    if (progress > this.maxProgress + this.opts.progressHysteresisM || (confident && progress > this.maxProgress)
        || advancedSegment) {
      this.maxProgress = progress;
    }
    const remaining = Math.max(0, this.totalLength - this.maxProgress);

    // Off-path needs sustained evidence, and clears only after consecutive
    // clearly-on-path fixes (hysteresis), so the banner cannot flap.
    const clearThreshold = matchThreshold * this.opts.offPathClearFactor;
    if (!this.weakSignal && best.distance > matchThreshold) {
      this.strikes += 1;
      this.clearStrikes = 0;
    } else if (!this.weakSignal && best.distance <= clearThreshold) {
      this.clearStrikes += 1;
      if (this.clearStrikes >= this.opts.offPathClearFixes) this.strikes = 0;
    } else {
      this.clearStrikes = 0;
    }

    // Arrival: near the END of the recorded path AND near the surveyed
    // entrance (when supplied), confirmed by consecutive fixes.
    const arrivalThreshold = Math.max(this.opts.arrivalMeters, accuracy);
    const entrance = this.opts.destinationEntrance;
    const entranceOk = !entrance || haversine(accepted.position, entrance) <= arrivalThreshold;
    const onLastSegment = best.segmentIndex === this.segments.length - 1;
    const qualifies = !this.weakSignal && onLastSegment && remaining <= arrivalThreshold
      && best.distance <= arrivalThreshold && entranceOk;
    this.arrivalStrikes = qualifies ? this.arrivalStrikes + 1 : 0;
    if (this.arrivalStrikes >= this.opts.arrivalConfirmFixes) this.arrived = true;

    const matchConfidence = best.distance <= accuracy ? 'high'
      : best.distance <= Math.max(this.opts.offPathMeters, accuracy * 2) ? 'moderate' : 'low';

    return {
      ok: true,
      position: accepted.position, // filtered device position
      raw: accepted.raw,
      projected: best.projected, // display-only point on the route
      accuracy,
      filteredSpeed: accepted.filteredSpeed,
      rawSpeed: accepted.rawSpeed,
      stationary: accepted.stationary,
      distanceFromPath: Math.round(best.distance),
      remainingMeters: Math.round(remaining),
      progressMeters: Math.round(this.maxProgress),
      totalMeters: Math.round(this.totalLength),
      offPath: this.strikes >= this.opts.offPathFixes,
      weakSignal: this.weakSignal,
      arrived: this.arrived,
      segment: best.segment,
      segmentIndex: best.segmentIndex,
      segmentCount: this.segments.length,
      matchConfidence,
    };
  }
}

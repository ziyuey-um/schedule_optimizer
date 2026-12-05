import {
  AssignmentType,
  BlockRole,
  Chronotype,
  EffortSize,
  StudentProfile,
  TaskBlock,
} from '../types/scheduler';

export const EFFORT_PRESETS: Record<
  Exclude<EffortSize, 'custom'>,
  { label: string; minHours: number; likelyHours: number; maxHours: number }
> = {
  xs: { label: 'Quick (~0.5–1.5h)', minHours: 0.5, likelyHours: 1.0, maxHours: 1.5 },
  s: { label: 'Light (~1–2.2h)', minHours: 1.0, likelyHours: 1.5, maxHours: 2.25 },
  m: { label: 'Standard (~1.5–3.2h)', minHours: 1.5, likelyHours: 2.25, maxHours: 3.25 },
  l: { label: 'Heavy (~2.5–4.5h)', minHours: 2.5, likelyHours: 3.5, maxHours: 4.75 },
  xl: { label: 'Deep (~4–7h)', minHours: 4.0, likelyHours: 5.0, maxHours: 7.0 },
};

/**
 * Computes FSRS power-law retrievability R(t, S) in [0, 1].
 * R(t, S) = (1 + factor * (t / S))^(-w), where factor = 0.9^(-1/w) - 1
 * ensures R(S, S) = 0.90.
 */
export function fsrsRetrievability(
  elapsedDays: number,
  stabilityDays: number,
  decayW = 0.5
): number {
  if (elapsedDays <= 0) return 1;
  const safeS = Math.max(0.25, stabilityDays);
  const w = Math.max(0.1, Math.min(1.5, decayW));
  const factor = Math.pow(0.9, -1 / w) - 1;
  return Math.pow(1 + factor * (elapsedDays / safeS), -w);
}

/**
 * Normalizes a difficulty rank/level (1..N, typically 1..5 where higher is harder) to [0, 1].
 */
export function normalizeDifficulty(rank: number, totalClasses: number): number {
  const scaleMax = Math.max(5, totalClasses);
  const clamped = Math.max(1, Math.min(scaleMax, rank));
  return (clamped - 1) / (scaleMax - 1);
}

/**
 * Counts nocturnal sleep boundaries between two continuous day timestamps.
 */
export function countSleepBoundaries(
  startDayTime: number,
  endDayTime: number,
  sleepStartHour: number
): number {
  if (endDayTime <= startDayTime) return 0;
  const sleepFraction = sleepStartHour / 24;
  let count = 0;
  const minDay = Math.floor(startDayTime) - 1;
  const maxDay = Math.ceil(endDayTime) + 1;
  for (let d = minDay; d <= maxDay; d++) {
    const sleepMark = d + sleepFraction;
    if (sleepMark > startDayTime && sleepMark <= endDayTime) {
      count += 1;
    }
  }
  return count;
}

/**
 * Cepeda et al. (2008) spacing gain + sleep-dependent consolidation + Roediger & Karpicke
 * testing-effect & diminishing-returns curve for repeated Practice Exams.
 */
export function updatedStabilityAfterSession(params: {
  prevStabilityDays: number;
  gapSincePrevDays: number | null;
  sleepCrossingsSincePrev: number;
  difficultyNorm: number;
  horizonDays: number;
  role: BlockRole;
  type: AssignmentType;
  practiceAttemptIndex?: number;
}): number {
  const {
    prevStabilityDays,
    gapSincePrevDays,
    sleepCrossingsSincePrev,
    difficultyNorm,
    horizonDays,
    role,
    type,
    practiceAttemptIndex = 1,
  } = params;

  if (gapSincePrevDays === null) {
    const typeBase = type === 'exam' ? 2.2 : type === 'presentation' ? 2.0 : 1.5;
    const roleBoost = role === 'practice_exam' ? 1.25 : 1.0;
    const diffFactor = 1.15 - 0.35 * difficultyNorm;
    return Math.max(0.6, Math.max(prevStabilityDays, typeBase * roleBoost * diffFactor));
  }

  const targetOptimalLag = Math.max(0.75, Math.min(2.0, 0.18 * Math.max(3, horizonDays)));
  const ratio = gapSincePrevDays / targetOptimalLag;
  let spacingGain = 1.0;
  if (gapSincePrevDays < 0.15) {
    spacingGain = 1.08;
  } else if (ratio <= 1.5) {
    spacingGain = 1.15 + 0.95 * Math.sin((Math.PI / 2) * Math.min(1, ratio));
  } else {
    spacingGain = Math.max(1.35, 2.1 - 0.15 * (ratio - 1.5));
  }

  const sleepBonus =
    sleepCrossingsSincePrev > 0 ? 1 + 0.22 * Math.min(2, sleepCrossingsSincePrev) : 0.88;

  // Power-law / Retrieval Effort diminishing returns across repeated practice exams:
  // 1st test yields the largest testing-effect boost (~1.35x); subsequent tests flatten out.
  const peDiminishingBonus = 1 + 0.36 / Math.pow(Math.max(1, practiceAttemptIndex), 1.1);

  const roleBonus =
    role === 'practice_exam'
      ? peDiminishingBonus
      : role === 'spaced_review'
      ? 1.16
      : role === 'warmup'
      ? 1.06
      : role === 'notes_review'
      ? 0.96
      : 1.0;

  const difficultyDamping = 1.05 - 0.22 * difficultyNorm;

  return Math.min(35, prevStabilityDays * spacingGain * sleepBonus * roleBonus * difficultyDamping);
}

/**
 * Diminishing-returns retrieval mastery curve (0..1) as a function of how many practice exams
 * were completed vs. passive notes-only preparation (Roediger & Karpicke / Power Law of Practice).
 */
export function practiceExamMasteryFactor(
  completedPracticeExams: number,
  didNotesReview: boolean
): number {
  const baseFromNotes = didNotesReview ? 0.56 : 0.42;
  if (completedPracticeExams <= 0) return baseFromNotes;
  // Negatively accelerated saturation curve: 1st test -> ~0.82, 2nd -> ~0.92, 3rd -> ~0.96, 4th -> ~0.98
  const gain = (1 - baseFromNotes) * (1 - Math.exp(-0.92 * completedPracticeExams));
  return Math.min(1, baseFromNotes + gain);
}

/**
 * Returns default peak focus hours for a chronotype preset.
 */
export function getChronotypePresetHours(chronotype: Chronotype): {
  peakStartHour: number;
  peakEndHour: number;
} {
  switch (chronotype) {
    case 'morning':
      return { peakStartHour: 8.5, peakEndHour: 12.5 };
    case 'afternoon':
      return { peakStartHour: 13.5, peakEndHour: 17.5 };
    case 'evening':
      return { peakStartHour: 18.5, peakEndHour: 22.5 };
    case 'custom':
    default:
      return { peakStartHour: 9, peakEndHour: 13 };
  }
}

/**
 * Circadian cognitive efficiency curve in [0.72, 1.0].
 */
export function circadianEfficiency(hourOfDay: number, profile: StudentProfile): number {
  const h = ((hourOfDay % 24) + 24) % 24;
  const peakMid = (profile.peakStartHour + profile.peakEndHour) / 2;
  const peakHalfWidth = Math.max(1.5, (profile.peakEndHour - profile.peakStartHour) / 2);

  const rawDist = Math.abs(h - peakMid);
  const dist = Math.min(rawDist, 24 - rawDist);

  if (dist <= peakHalfWidth) {
    return 1.0 - 0.04 * Math.pow(dist / peakHalfWidth, 2);
  }

  const outsideDist = Math.min(10, dist - peakHalfWidth);
  const falloff = 0.22 * (1 - Math.cos((Math.PI * outsideDist) / 10)) * 0.5;
  return Math.max(0.72, 0.96 - falloff);
}

/**
 * Cognitive fatigue multiplier (>= 1.0) on effective task duration from continuous
 * unbroken session length, difficulty, and circadian efficiency (no daily max cap).
 */
export function fatigueTimeMultiplier(params: {
  continuousSessionHours: number;
  difficultyNorm: number;
  circadianEff: number;
}): number {
  const {
    continuousSessionHours,
    difficultyNorm,
    circadianEff,
  } = params;

  const sessionExcess = Math.max(0, continuousSessionHours - 1.25);
  const sessionPenalty = 0.09 * Math.pow(sessionExcess, 1.3);

  const difficultyAmplifier = 0.65 + 0.85 * difficultyNorm;
  const circadianSlowdown = 1 / Math.max(0.72, circadianEff);

  return Math.min(2.1, circadianSlowdown * (1 + difficultyAmplifier * sessionPenalty));
}

/**
 * Context-switching cost (hours) between consecutive tasks or resuming after a study-block stop.
 */
export function contextSwitchCostHours(
  prev: TaskBlock | null,
  next: TaskBlock,
  baseSwitchMinutes: number,
  gapHoursSincePrev: number,
  isResumingPreemptedSameBlock = false
): number {
  const baseHours = baseSwitchMinutes / 60;
  if (isResumingPreemptedSameBlock) {
    // Re-orienting to a paused assignment in the next study block
    return baseHours * 0.45;
  }
  if (!prev) {
    return baseHours * 0.25;
  }
  if (gapHoursSincePrev >= 0.5) {
    return baseHours * 0.3;
  }
  if (prev.assignmentId === next.assignmentId) {
    return 0;
  }
  if (prev.classId === next.classId && prev.type === next.type) {
    return baseHours * 0.25;
  }
  if (prev.classId === next.classId) {
    return baseHours * 0.55;
  }
  if (prev.type === next.type) {
    return baseHours * 0.8;
  }
  return baseHours;
}

/**
 * Context-reload / mental warm-up cost (hours) incurred when splitting continuous
 * execution of the same assignment across separate study blocks or interruptions.
 */
export function splitContextWarmupHours(params: {
  gapDays: number;
  difficultyNorm: number;
  baseSwitchMinutes: number;
}): number {
  const { gapDays, difficultyNorm, baseSwitchMinutes } = params;
  const baseHours = Math.max(0.1, baseSwitchMinutes / 60);
  const decayFactor = Math.min(1.6, 0.45 + Math.max(0, gapDays));
  const diffFactor = 0.85 + 0.55 * difficultyNorm;
  return baseHours * 0.8 * decayFactor * diffFactor;
}

/**
 * Presentation warm-up time at delivery.
 */
export function presentationWarmupHours(params: {
  nominalPrepHours: number;
  elapsedSinceLastPrepDays: number;
  stabilityDays: number;
  decayW: number;
}): { warmupHours: number; retrievability: number } {
  const { nominalPrepHours, elapsedSinceLastPrepDays, stabilityDays, decayW } = params;
  const dt = Math.max(0, elapsedSinceLastPrepDays);
  const r = fsrsRetrievability(dt, stabilityDays, decayW);

  const residualFloor = 0.1;
  const relearnScale = Math.min(1.6, 0.22 + 0.18 * nominalPrepHours);
  const warmupHours = residualFloor + relearnScale * (1 - r);

  return { warmupHours, retrievability: r };
}

/**
 * Retroactive interference factor when different high-memory material immediately follows
 * within the same waking window without a sleep boundary.
 */
export function retroactiveInterferenceRetentionFactor(params: {
  followedImmediatelyByDifferentClass: boolean;
  sameWakingPeriod: boolean;
  isHighMemoryTask: boolean;
}): number {
  const { followedImmediatelyByDifferentClass, sameWakingPeriod, isHighMemoryTask } = params;
  if (!isHighMemoryTask || !sameWakingPeriod) return 1.0;
  if (followedImmediatelyByDifferentClass) return 0.88;
  return 0.95;
}

/**
 * Estimates deadline confidence [0..1] given expected finish time, deadline,
 * and effort overrun spread (maxHours - likelyHours).
 */
export function estimateDeadlineConfidence(params: {
  expectedFinishDays: number;
  deadlineDays: number;
  overrunSpreadHours: number;
}): number {
  const { expectedFinishDays, deadlineDays, overrunSpreadHours } = params;
  const slackHours = (deadlineDays - expectedFinishDays) * 24;
  if (slackHours < 0) {
    return Math.max(0.02, 0.45 * Math.exp(slackHours / 2));
  }
  const sigma = Math.max(0.35, overrunSpreadHours * 0.65);
  const z = slackHours / sigma;
  // Smooth logistic approximation of normal CDF for z >= 0
  return Math.min(0.99, 1 / (1 + Math.exp(-1.7 * z)));
}

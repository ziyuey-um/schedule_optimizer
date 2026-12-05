import { describe, expect, it } from 'vitest';
import {
  circadianEfficiency,
  countSleepBoundaries,
  fatigueTimeMultiplier,
  fsrsRetrievability,
  practiceExamMasteryFactor,
  presentationWarmupHours,
  splitContextWarmupHours,
  updatedStabilityAfterSession,
} from '../cognitiveCurves';
import { decomposeAssignments, solveOptimalSchedule } from '../optimizer';
import {
  addDaysISO,
  getClassDefaultHour,
  getMondayOfWeekISO,
  getWeekDatesISO,
  getWeekdayFromISO,
  intervalsOverlap,
  resolveClassHwDeadlineForWeek,
  resolveClassSessionsForDate,
  resolveEffectiveAssignmentsForWeek,
  resolveStudyBlocksForWeek,
} from '../studyBlockGenerator';
import { createDefaultPreset } from '../../data/presets';

describe('Cognitive Curves', () => {
  it('satisfies FSRS power-law calibration R(0,S)=1 and R(S,S)=0.90', () => {
    expect(fsrsRetrievability(0, 3.0, 0.5)).toBe(1);
    expect(fsrsRetrievability(3.0, 3.0, 0.5)).toBeCloseTo(0.9, 6);
    expect(fsrsRetrievability(5.0, 5.0, 0.7)).toBeCloseTo(0.9, 6);
    expect(fsrsRetrievability(6.0, 3.0, 0.5)).toBeLessThan(0.9);
  });

  it('counts nocturnal sleep boundaries accurately', () => {
    expect(countSleepBoundaries(0.75, 1 + 10 / 24, 23.5)).toBe(1);
    expect(countSleepBoundaries(0.35, 0.75, 23.5)).toBe(0);
    expect(countSleepBoundaries(0.5, 2.5, 23.5)).toBe(2);
  });

  it('exhibits diminishing marginal returns across repeated practice exams', () => {
    const m0 = practiceExamMasteryFactor(0, true);
    const m1 = practiceExamMasteryFactor(1, true);
    const m2 = practiceExamMasteryFactor(2, true);
    const m3 = practiceExamMasteryFactor(3, true);
    const m4 = practiceExamMasteryFactor(4, true);

    expect(m1 - m0).toBeGreaterThan(m2 - m1);
    expect(m2 - m1).toBeGreaterThan(m3 - m2);
    expect(m3 - m2).toBeGreaterThan(m4 - m3);
  });

  it('rewards sleep-spaced practice exams over passive notes review', () => {
    const notes = updatedStabilityAfterSession({
      prevStabilityDays: 2.0,
      gapSincePrevDays: 1.2,
      sleepCrossingsSincePrev: 1,
      difficultyNorm: 0.5,
      horizonDays: 7,
      role: 'notes_review',
      type: 'exam',
    });

    const practiceExam = updatedStabilityAfterSession({
      prevStabilityDays: 2.0,
      gapSincePrevDays: 1.2,
      sleepCrossingsSincePrev: 1,
      difficultyNorm: 0.5,
      horizonDays: 7,
      role: 'practice_exam',
      type: 'exam',
      practiceAttemptIndex: 1,
    });

    expect(practiceExam).toBeGreaterThan(notes);
  });

  it('penalizes high-difficulty tasks more severely during long continuous sessions', () => {
    const easyLong = fatigueTimeMultiplier({
      continuousSessionHours: 3.0,
      difficultyNorm: 0.0,
      circadianEff: 0.9,
    });
    const hardLong = fatigueTimeMultiplier({
      continuousSessionHours: 3.0,
      difficultyNorm: 1.0,
      circadianEff: 0.9,
    });
    expect(hardLong).toBeGreaterThan(easyLong);
  });

  it('increases presentation warm-up time as delay grows', () => {
    const fresh = presentationWarmupHours({
      nominalPrepHours: 2.5,
      elapsedSinceLastPrepDays: 0.1,
      stabilityDays: 2.5,
      decayW: 0.5,
    });
    const stale = presentationWarmupHours({
      nominalPrepHours: 2.5,
      elapsedSinceLastPrepDays: 4.0,
      stabilityDays: 2.5,
      decayW: 0.5,
    });
    expect(stale.warmupHours).toBeGreaterThan(fresh.warmupHours);
    expect(stale.retrievability).toBeLessThan(fresh.retrievability);
  });

  it('peaks circadian efficiency during chronotype peak window', () => {
    const preset = createDefaultPreset('2026-12-04');
    const inPeak = circadianEfficiency(10.0, preset.profile);
    const offPeak = circadianEfficiency(22.0, preset.profile);
    expect(inPeak).toBeGreaterThan(offPeak);
  });
});

describe('Absolute Multi-Week Calendar & Optimizer', () => {
  it('applies one-time study block skips & additions only on that specific future week', () => {
    const preset = createDefaultPreset('2026-12-04');
    const nextWeekISO = addDaysISO('2026-12-04', 7);
    const targetDate = addDaysISO(nextWeekISO, 1);

    const baseWeekBlocks = resolveStudyBlocksForWeek(
      preset.recurringStudyBlocks,
      preset.calendarOverrides,
      '2026-12-04',
      7
    );
    const firstNextWeekBlock = resolveStudyBlocksForWeek(
      preset.recurringStudyBlocks,
      preset.calendarOverrides,
      nextWeekISO,
      7
    ).find((b) => b.dateISO === targetDate)!;

    const overrides = {
      ...preset.calendarOverrides,
      skippedRecurringIdsByDate: { [targetDate]: [firstNextWeekBlock.sourceId] },
      oneTimeStudyBlocks: [
        { id: 'ots-1', dateISO: targetDate, startHour: 20, endHour: 22, label: 'One-Time' },
      ],
    };

    // Current week remains completely untouched!
    const currentWeekAfter = resolveStudyBlocksForWeek(
      preset.recurringStudyBlocks,
      overrides,
      '2026-12-04',
      7
    );
    expect(currentWeekAfter).toHaveLength(baseWeekBlocks.length);

    // Next week reflects the single-date skip + single-date addition
    const nextWeekAfter = resolveStudyBlocksForWeek(
      preset.recurringStudyBlocks,
      overrides,
      nextWeekISO,
      7
    );
    expect(nextWeekAfter.some((b) => b.sourceId === firstNextWeekBlock.sourceId && b.dateISO === targetDate)).toBe(false);
    expect(nextWeekAfter.some((b) => b.id === 'ots-1' && b.dateISO === targetDate)).toBe(true);
  });

  it('supports single-week recurring homework deadline overrides and projects class exams', () => {
    const preset = createDefaultPreset('2026-12-04');
    const algoClass = preset.classes.find((c) => c.id === 'cls-algo')!;
    const nextWeekISO = addDaysISO('2026-12-04', 7);

    const defaultRule = resolveClassHwDeadlineForWeek(
      algoClass,
      nextWeekISO,
      preset.calendarOverrides
    )!;
    const overriddenDate = addDaysISO(defaultRule.dateISO, 1);

    const overrides = {
      ...preset.calendarOverrides,
      recurringHwOverrides: {
        [`${algoClass.id}_${nextWeekISO}`]: {
          deadlineDateISO: overriddenDate,
          deadlineHour: 18,
        },
      },
    };

    const thisWeekRule = resolveClassHwDeadlineForWeek(algoClass, '2026-12-04', overrides)!;
    const nextWeekRule = resolveClassHwDeadlineForWeek(algoClass, nextWeekISO, overrides)!;

    expect(thisWeekRule.isOverridden).toBe(false);
    expect(nextWeekRule.isOverridden).toBe(true);
    expect(nextWeekRule.dateISO).toBe(overriddenDate);
    expect(nextWeekRule.hour).toBe(18);

    const eff = resolveEffectiveAssignmentsForWeek(
      preset.assignments,
      preset.classes,
      preset.calendarOverrides,
      preset.profile
    );
    expect(eff.some((a) => a.title === 'Algorithms Midterm 1')).toBe(true);
  });

  it('optimizes the best number of practice exams k* <= available when toggle is enabled', () => {
    const preset = createDefaultPreset('2026-12-04');
    const studyBlocks = resolveStudyBlocksForWeek(
      preset.recurringStudyBlocks,
      preset.calendarOverrides,
      preset.profile.planningStartDateISO,
      7
    );
    const effAssignments = resolveEffectiveAssignmentsForWeek(
      preset.assignments,
      preset.classes,
      preset.calendarOverrides,
      preset.profile
    );

    const result = solveOptimalSchedule(preset.classes, effAssignments, studyBlocks, preset.profile);
    const examOutcome = result.assignmentOutcomes.find((o) => o.type === 'exam');
    expect(examOutcome).toBeDefined();
    expect(examOutcome!.availablePracticeExamCount).toBe(4);
    expect(examOutcome!.chosenPracticeExamCount).toBeGreaterThanOrEqual(1);
    expect(examOutcome!.chosenPracticeExamCount).toBeLessThanOrEqual(4);
    expect(result.metrics.totalOvertimeCrunchHours).toBe(0);
  });

  it('respects difficultyOverride and stops cleanly at study block boundaries', () => {
    const preset = createDefaultPreset('2026-12-04');
    const effAssignments = resolveEffectiveAssignmentsForWeek(
      preset.assignments,
      preset.classes,
      preset.calendarOverrides,
      preset.profile
    ).map((a) => (a.id === 'asg-5' ? { ...a, difficultyOverride: 5 } : a));

    const blocks = decomposeAssignments(
      effAssignments,
      [],
      preset.classes,
      preset.profile
    );
    expect(blocks.find((b) => b.assignmentId === 'asg-5')?.difficultyNorm).toBe(1.0);

    const tinyBlocks = [
      { id: 's1', day: 0, dateISO: '2026-12-04', startHour: 9, endHour: 10, isRecurring: false, sourceId: 's1' },
      { id: 's2', day: 0, dateISO: '2026-12-04', startHour: 14, endHour: 15, isRecurring: false, sourceId: 's2' },
      { id: 's3', day: 1, dateISO: '2026-12-05', startHour: 9, endHour: 10, isRecurring: false, sourceId: 's3' },
      { id: 's4', day: 1, dateISO: '2026-12-05', startHour: 14, endHour: 15, isRecurring: false, sourceId: 's4' },
    ];
    const singleTask = [effAssignments.find((a) => a.id === 'asg-4')!];
    const result = solveOptimalSchedule(preset.classes, singleTask, tinyBlocks, preset.profile);

    expect(result.feasible).toBe(true);
    expect(result.orderedBlocks.some((b) => b.pausedAtBlockEnd)).toBe(true);
    expect(result.metrics.totalOvertimeCrunchHours).toBe(0);
  });

  it('displays Mon–Sun weeks, excludes past days from scheduling, and never overlaps study with classes', () => {
    // Saturday 2026-12-05 -> Monday of that week is 2026-11-30
    const monday = getMondayOfWeekISO('2026-12-05');
    expect(monday).toBe('2026-11-30');
    const week = getWeekDatesISO(monday);
    expect(week).toHaveLength(7);
    expect(getWeekdayFromISO(week[0])).toBe(0); // Mon
    expect(getWeekdayFromISO(week[6])).toBe(6); // Sun

    const preset = createDefaultPreset('2026-12-07'); // Monday
    const cls = preset.classes[0];
    // Force a recurring study block straight over Monday's 10:00-11:30 class!
    const overlappingStudy = [
      {
        id: 'rsb-overlap-test',
        dayOfWeek: 0,
        startHour: 9,
        endHour: 13,
        label: 'Overlapping Study',
      },
    ];

    const resolved = resolveStudyBlocksForWeek(
      overlappingStudy,
      preset.calendarOverrides,
      preset.profile.planningStartDateISO,
      7,
      [cls]
    );

    for (const sb of resolved) {
      const dayClasses = resolveClassSessionsForDate([cls], preset.calendarOverrides, sb.dateISO);
      for (const cSess of dayClasses) {
        expect(intervalsOverlap(sb.startHour, sb.endHour, cSess.startHour, cSess.endHour)).toBe(
          false
        );
      }
    }

    // Check past days before todayDateISO are never scheduled by optimizer
    const midWeekProfile = {
      ...preset.profile,
      todayDateISO: '2026-12-09', // Wednesday
      planningStartDateISO: '2026-12-07', // Mon of same week
    };
    const res = solveOptimalSchedule(
      preset.classes,
      resolveEffectiveAssignmentsForWeek(
        preset.assignments,
        preset.classes,
        preset.calendarOverrides,
        midWeekProfile
      ),
      resolveStudyBlocksForWeek(
        preset.recurringStudyBlocks,
        preset.calendarOverrides,
        midWeekProfile.planningStartDateISO,
        7,
        preset.classes
      ),
      midWeekProfile,
      preset.calendarOverrides
    );
    for (const blk of res.orderedBlocks) {
      const dateISO = addDaysISO(midWeekProfile.planningStartDateISO, blk.day);
      expect(dateISO >= midWeekProfile.todayDateISO).toBe(true);
    }
  });

  it('populates reviewDays for early-completed exams and presentations', () => {
    const preset = createDefaultPreset('2026-12-07');
    const effAssignments = resolveEffectiveAssignmentsForWeek(
      preset.assignments,
      preset.classes,
      preset.calendarOverrides,
      preset.profile
    );
    const studyBlocks = resolveStudyBlocksForWeek(
      preset.recurringStudyBlocks,
      preset.calendarOverrides,
      preset.profile.planningStartDateISO,
      7,
      preset.classes
    );
    const result = solveOptimalSchedule(
      preset.classes,
      effAssignments,
      studyBlocks,
      preset.profile,
      preset.calendarOverrides
    );
    const examOutcome = result.assignmentOutcomes.find((o) => o.type === 'exam');
    expect(examOutcome?.reviewDays.length).toBeGreaterThan(0);
  });

  it('starts overtime crunch study at overtimeStartHour (default 6:45 PM) and honors series split dates', () => {
    const preset = createDefaultPreset('2026-12-05'); // Sat -> 7-day plan Dec 5..Dec 11
    expect(preset.profile.planningStartDateISO).toBe('2026-12-05');
    expect(preset.profile.overtimeStartHour).toBe(18.75);

    const hwOnly = [preset.assignments.find((a) => a.id === 'asg-2')!];
    // Zero study blocks forces overtime -> must start at 18.75 (6:45 PM) or later!
    const otResult = solveOptimalSchedule(preset.classes, hwOnly, [], preset.profile);
    expect(otResult.orderedBlocks.length).toBeGreaterThan(0);
    for (const blk of otResult.orderedBlocks) {
      expect(blk.isLateNightOvertime).toBe(true);
      expect(blk.startHour).toBeGreaterThanOrEqual(18.75);
    }

    // Custom overtime start at 20:00 (8:00 PM)
    const customOtProfile = { ...preset.profile, overtimeStartHour: 20.0 };
    const customOtRes = solveOptimalSchedule(preset.classes, hwOnly, [], customOtProfile);
    for (const blk of customOtRes.orderedBlocks) {
      expect(blk.startHour).toBeGreaterThanOrEqual(20.0);
    }

    // Recurring series split via untilDateISO / effectiveFromDateISO ("this & all future")
    const splitBlocks = [
      { id: 'rsb-split', dayOfWeek: 0, startHour: 15, endHour: 17, untilDateISO: '2026-12-06' },
      {
        id: 'rsb-split-v2',
        dayOfWeek: 0,
        startHour: 16,
        endHour: 18,
        effectiveFromDateISO: '2026-12-07',
      },
    ];
    const week1 = resolveStudyBlocksForWeek(splitBlocks, preset.calendarOverrides, '2026-11-30', 7);
    const week2 = resolveStudyBlocksForWeek(splitBlocks, preset.calendarOverrides, '2026-12-07', 7);
    expect(week1.find((b) => b.dateISO === '2026-11-30')?.startHour).toBe(15);
    expect(week2.find((b) => b.dateISO === '2026-12-07')?.startHour).toBe(16);

    // Presentation defaults to class begin time & supports empty candidateDates
    const neuroCls = preset.classes.find((c) => c.id === 'cls-neuro')!;
    expect(getClassDefaultHour(neuroCls, '2026-12-08')).toBe(13.5);
    const noCandPres = {
      ...preset.assignments.find((a) => a.id === 'asg-3')!,
      classId: neuroCls.id,
      deadlineHour: getClassDefaultHour(neuroCls, '2026-12-08'),
      presentationDates: [],
    };
    const sbList = resolveStudyBlocksForWeek(
      preset.recurringStudyBlocks,
      preset.calendarOverrides,
      preset.profile.planningStartDateISO,
      7,
      preset.classes
    );
    const presRes = solveOptimalSchedule(preset.classes, [noCandPres], sbList, preset.profile);
    expect(presRes.assignmentOutcomes[0].presentationBreakdown).toHaveLength(1);
    expect(presRes.assignmentOutcomes[0].presentationBreakdown[0].hour).toBe(13.5);
  });

  it('defaults preset homeworks to non-splittable, penalizes split context warm-up, and schedules rehearsal blocks', () => {
    const preset = createDefaultPreset('2026-12-05');
    for (const hw of preset.assignments.filter((a) => a.type === 'homework')) {
      expect(hw.splittable).toBe(false);
    }

    const warmupCost = splitContextWarmupHours({
      gapDays: 1.0,
      difficultyNorm: 0.75,
      baseSwitchMinutes: 15,
    });
    expect(warmupCost).toBeGreaterThan(0.2);

    // Non-splittable presentation 4 days out should still schedule an explicit warmup rehearsal block
    const nonSplitPres = {
      ...preset.assignments.find((a) => a.id === 'asg-3')!,
      splittable: false,
      presentationDates: [],
      deadlineDateISO: '2026-12-09',
    };
    const sbList = resolveStudyBlocksForWeek(
      preset.recurringStudyBlocks,
      preset.calendarOverrides,
      preset.profile.planningStartDateISO,
      7,
      preset.classes
    );
    const res = solveOptimalSchedule(preset.classes, [nonSplitPres], sbList, preset.profile);
    expect(res.orderedBlocks.some((b) => b.block.role === 'warmup')).toBe(true);
  });
});

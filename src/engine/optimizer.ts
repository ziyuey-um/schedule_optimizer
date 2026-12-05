import {
  Assignment,
  AssignmentOutcome,
  CalendarOverrides,
  CourseClass,
  DailyLoadSummary,
  ReviewDayHint,
  ScheduleMetrics,
  ScheduleResult,
  ScheduledTaskBlock,
  StudentProfile,
  StudyBlock,
  TaskBlock,
} from '../types/scheduler';
import {
  circadianEfficiency,
  contextSwitchCostHours,
  countSleepBoundaries,
  fatigueTimeMultiplier,
  fsrsRetrievability,
  normalizeDifficulty,
  practiceExamMasteryFactor,
  presentationWarmupHours,
  retroactiveInterferenceRetentionFactor,
  splitContextWarmupHours,
  updatedStabilityAfterSession,
} from './cognitiveCurves';
import {
  addDaysISO,
  diffDaysISO,
  formatShortDate,
  resolveClassSessionsForDate,
} from './studyBlockGenerator';

export const EMPIRICAL_FSRS_DECAY_W = 0.5;

function createRng(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getAssignmentDeadlineDays(a: Assignment, profile: StudentProfile): number {
  const dayOffset = Math.max(0, diffDaysISO(a.deadlineDateISO, profile.planningStartDateISO));
  return dayOffset + a.deadlineHour / 24;
}

function getEarliestPresentationDays(a: Assignment, profile: StudentProfile): number {
  if (a.presentationDates.length === 0) return getAssignmentDeadlineDays(a, profile);
  return Math.min(
    ...a.presentationDates.map(
      (p) => Math.max(0, diffDaysISO(p.dateISO, profile.planningStartDateISO)) + p.hour / 24
    )
  );
}

function getNormalizedPresentationDates(a: Assignment, profile: StudentProfile) {
  if (a.presentationDates.length === 0) {
    const day = Math.max(0, diffDaysISO(a.deadlineDateISO, profile.planningStartDateISO));
    return [{ day, dateISO: a.deadlineDateISO, hour: a.deadlineHour, probability: 1 }];
  }
  const totalW = a.presentationDates.reduce((acc, d) => acc + Math.max(0.01, d.weight), 0);
  return a.presentationDates.map((d) => ({
    day: Math.max(0, diffDaysISO(d.dateISO, profile.planningStartDateISO)),
    dateISO: d.dateISO,
    hour: d.hour,
    probability: Math.max(0.01, d.weight) / totalW,
  }));
}

function resolveAssignmentDifficulty(
  a: Assignment,
  cls: CourseClass | undefined,
  totalClasses: number
): { diffNorm: number; label: string } {
  if (a.difficultyOverride !== null && a.difficultyOverride !== undefined) {
    const clamped = Math.max(1, Math.min(5, a.difficultyOverride));
    const labels = ['Very Easy', 'Easy', 'Moderate', 'Hard', 'Very Hard'];
    return {
      diffNorm: (clamped - 1) / 4,
      label: `Custom ${clamped}/5 (${labels[clamped - 1]})`,
    };
  }
  const rank = cls ? cls.difficultyRank : 1;
  return {
    diffNorm: normalizeDifficulty(rank, totalClasses),
    label: `Class #${rank}/${Math.max(1, totalClasses)}`,
  };
}

/**
 * Decomposes active assignments into TaskBlocks.
 * Accepts optional `practiceCountOverride` map when searching optimal practice exam counts.
 */
export function decomposeAssignments(
  assignments: Assignment[],
  studyBlocks: StudyBlock[],
  classes: CourseClass[],
  profile: StudentProfile,
  practiceCountOverride?: Record<string, number>
): TaskBlock[] {
  const maxStudyBlockDur =
    studyBlocks.length > 0
      ? Math.max(...studyBlocks.map((s) => s.endHour - s.startHour))
      : 2.0;

  const assignmentMap = new Map(assignments.map((a) => [a.id, a]));
  const classMap = new Map(classes.map((c) => [c.id, c]));
  const totalClasses = classes.length;
  const blocks: TaskBlock[] = [];
  let seq = 0;

  for (const a of assignments) {
    if (a.completed) continue;
    const remFrac = a.remainingFraction ?? 1;
    if (remFrac <= 0.01) continue;

    const deadlineDays = getAssignmentDeadlineDays(a, profile);
    const cls = classMap.get(a.classId);
    const { diffNorm, label: diffLabel } = resolveAssignmentDifficulty(a, cls, totalClasses);

    const startDaysOffset = Math.max(
      0,
      diffDaysISO(profile.todayDateISO, profile.planningStartDateISO)
    );

    if (a.type === 'exam') {
      const cfg = a.examConfig ?? {
        reviewNotesAndHw: true,
        reviewEffortHours: Math.max(1.0, a.likelyHours * 0.45),
        practiceExamCount: 1,
        autoOptimizePracticeCount: false,
        practiceExamHours: 1.25,
        linkedHomeworkIds: [],
      };

      let phase = 0;
      if (cfg.reviewNotesAndHw && cfg.reviewEffortHours > 0) {
        const linkedNames = cfg.linkedHomeworkIds
          .map((id) => assignmentMap.get(id)?.title)
          .filter(Boolean);
        const reviewLabel =
          linkedNames.length > 0
            ? `${a.title}: Notes & HW Review`
            : `${a.title}: Notes Review`;

        const revHours = Math.max(0.25, cfg.reviewEffortHours * remFrac);
        const chunks = a.splittable
          ? Math.max(
              1,
              Math.round(revHours / Math.min(1.5, Math.max(0.75, maxStudyBlockDur * 0.85)))
            )
          : 1;
        const perChunk = Math.round((revHours / chunks) * 100) / 100;

        for (let k = 0; k < chunks; k++) {
          blocks.push({
            id: `${a.id}-rev-${k}`,
            assignmentId: a.id,
            classId: a.classId,
            title: chunks > 1 ? `${reviewLabel} (${k + 1}/${chunks})` : reviewLabel,
            type: 'exam',
            role: 'notes_review',
            nominalHours: perChunk,
            minHours: perChunk * 0.7,
            maxHours: perChunk * 1.4,
            difficultyNorm: diffNorm,
            difficultyLabel: diffLabel,
            preferUninterrupted: !a.splittable,
            phaseOrder: phase,
            hardDeadlineDays: deadlineDays,
            sequenceHint: seq++,
          });
        }
        phase += 1;
      }

      const rawPECount =
        practiceCountOverride?.[a.id] !== undefined
          ? practiceCountOverride[a.id]
          : Math.max(0, Math.round(cfg.practiceExamCount));
      const remainingPE =
        practiceCountOverride?.[a.id] !== undefined
          ? rawPECount
          : Math.max(0, rawPECount > 0 ? Math.ceil(rawPECount * remFrac) : 0);
      const peDur = Math.max(0.5, cfg.practiceExamHours);
      for (let p = 0; p < remainingPE; p++) {
        blocks.push({
          id: `${a.id}-pe-${p}`,
          assignmentId: a.id,
          classId: a.classId,
          title: `${a.title}: Practice Exam #${p + 1}`,
          type: 'exam',
          role: 'practice_exam',
          nominalHours: peDur,
          minHours: peDur * 0.85,
          maxHours: peDur * 1.2,
          difficultyNorm: diffNorm,
          difficultyLabel: diffLabel,
          preferUninterrupted: true,
          phaseOrder: phase++,
          hardDeadlineDays: deadlineDays,
          sequenceHint: seq++,
          practiceAttemptIndex: p + 1,
        });
      }

      // If no practice exams are scheduled and exam is >= 1.5 days away, schedule a concise rehearsal block
      if (remainingPE === 0 && deadlineDays - startDaysOffset >= 1.5) {
        blocks.push({
          id: `${a.id}-rehearsal`,
          assignmentId: a.id,
          classId: a.classId,
          title: `${a.title}: Rehearsal Review`,
          type: 'exam',
          role: 'spaced_review',
          nominalHours: 0.45,
          minHours: 0.35,
          maxHours: 0.65,
          difficultyNorm: diffNorm,
          difficultyLabel: diffLabel,
          preferUninterrupted: true,
          phaseOrder: phase++,
          hardDeadlineDays: deadlineDays,
          sequenceHint: seq++,
        });
      }

      if (phase === 0) {
        blocks.push({
          id: `${a.id}-b0`,
          assignmentId: a.id,
          classId: a.classId,
          title: `${a.title}: Self-Study`,
          type: 'exam',
          role: 'notes_review',
          nominalHours: Math.max(0.25, a.likelyHours * remFrac),
          minHours: a.minHours * remFrac,
          maxHours: a.maxHours * remFrac,
          difficultyNorm: diffNorm,
          difficultyLabel: diffLabel,
          preferUninterrupted: false,
          phaseOrder: 0,
          hardDeadlineDays: deadlineDays,
          sequenceHint: seq++,
        });
      }
      continue;
    }

    const totalHours = Math.max(0.25, a.likelyHours * remFrac);
    const spreadRatio = a.maxHours / Math.max(0.25, a.likelyHours);
    const minRatio = a.minHours / Math.max(0.25, a.likelyHours);

    let coreHours = totalHours;
    let tailBlock: TaskBlock | null = null;

    if (a.type === 'presentation') {
      const earliestPres = Math.max(deadlineDays, getEarliestPresentationDays(a, profile));
      if (totalHours >= 0.75 && earliestPres - startDaysOffset >= 0.85) {
        const warmupHours = Math.min(0.6, Math.max(0.35, Math.round(totalHours * 0.22 * 4) / 4));
        coreHours = Math.max(0.35, totalHours - warmupHours);
        tailBlock = {
          id: `${a.id}-warmup`,
          assignmentId: a.id,
          classId: a.classId,
          title: `${a.title} (Rehearsal)`,
          type: 'presentation',
          role: 'warmup',
          nominalHours: warmupHours,
          minHours: warmupHours * 0.8,
          maxHours: warmupHours * 1.25,
          difficultyNorm: diffNorm,
          difficultyLabel: diffLabel,
          preferUninterrupted: true,
          phaseOrder: 1,
          hardDeadlineDays: earliestPres,
          sequenceHint: 0,
        };
      }
    } else if (a.memoryWeight >= 0.5 && totalHours >= 1.25 && deadlineDays - startDaysOffset >= 1.8) {
      // High-retention non-HW task needing follow-up rehearsal after sleeping
      const rehHours = 0.35;
      coreHours = Math.max(0.5, totalHours - rehHours);
      tailBlock = {
        id: `${a.id}-rehearsal`,
        assignmentId: a.id,
        classId: a.classId,
        title: `${a.title} (Rehearsal)`,
        type: a.type,
        role: 'spaced_review',
        nominalHours: rehHours,
        minHours: 0.25,
        maxHours: 0.5,
        difficultyNorm: diffNorm,
        difficultyLabel: diffLabel,
        preferUninterrupted: true,
        phaseOrder: 1,
        hardDeadlineDays: deadlineDays,
        sequenceHint: 0,
      };
    }

    if (!a.splittable || coreHours <= Math.max(0.5, a.minChunkHours) * 1.15) {
      blocks.push({
        id: `${a.id}-b0`,
        assignmentId: a.id,
        classId: a.classId,
        title: a.title,
        type: a.type,
        role: 'core',
        nominalHours: coreHours,
        minHours: coreHours * minRatio,
        maxHours: coreHours * spreadRatio,
        difficultyNorm: diffNorm,
        difficultyLabel: diffLabel,
        preferUninterrupted: !a.splittable,
        phaseOrder: 0,
        hardDeadlineDays: deadlineDays,
        sequenceHint: seq++,
      });
      if (tailBlock) {
        tailBlock.sequenceHint = seq++;
        blocks.push(tailBlock);
      }
      continue;
    }

    const minChunk = Math.max(0.5, a.minChunkHours);
    const idealChunk = Math.max(minChunk, Math.min(1.5, maxStudyBlockDur * 0.85));
    const numChunks = Math.max(1, Math.round(coreHours / idealChunk));
    const chunkSize = Math.round((coreHours / numChunks) * 100) / 100;

    let remaining = coreHours;
    for (let k = 0; k < numChunks; k++) {
      const dur =
        k === numChunks - 1 ? Math.max(0.25, Math.round(remaining * 100) / 100) : chunkSize;
      remaining -= dur;
      blocks.push({
        id: `${a.id}-c${k}`,
        assignmentId: a.id,
        classId: a.classId,
        title: numChunks > 1 ? `${a.title} (${k + 1}/${numChunks})` : a.title,
        type: a.type,
        role: 'core',
        nominalHours: dur,
        minHours: dur * minRatio,
        maxHours: dur * spreadRatio,
        difficultyNorm: diffNorm,
        difficultyLabel: diffLabel,
        preferUninterrupted: false,
        phaseOrder: 0,
        hardDeadlineDays: deadlineDays,
        sequenceHint: seq++,
      });
    }

    if (tailBlock) {
      tailBlock.sequenceHint = seq++;
      blocks.push(tailBlock);
    }
  }

  return blocks;
}

interface InternalEval {
  feasible: boolean;
  penalty: number;
  orderedBlocks: ScheduledTaskBlock[];
  assignmentOutcomes: AssignmentOutcome[];
  dailyLoads: DailyLoadSummary[];
  metrics: ScheduleMetrics;
}

function buildRationale(
  block: TaskBlock,
  circEff: number,
  switchCost: number,
  hour: number,
  sleepStartHour: number,
  isResumed: boolean,
  isOvertime: boolean
): string {
  if (isOvertime) {
    return 'Study blocks before deadline are full — overtime study starts from night break';
  }
  if (isResumed) {
    return 'Resumed after stopping at previous study block end';
  }
  if (block.role === 'practice_exam') {
    return 'Active retrieval practice exam after sleep consolidation';
  }
  if (block.role === 'notes_review') {
    return 'Self-directed notes & homework review before practice exam';
  }
  if (block.role === 'warmup') {
    return 'Pre-presentation rehearsal to minimize warm-up lag';
  }
  if (block.role === 'spaced_review') {
    return 'Spaced retrieval after sleep consolidation';
  }
  if (block.difficultyNorm >= 0.65 && circEff >= 0.94) {
    return 'High-difficulty task placed in peak focus window';
  }
  if (hour >= sleepStartHour - 3.5 && (block.type === 'exam' || block.type === 'presentation')) {
    return 'Pre-sleep encoding shields against interference';
  }
  if (switchCost <= 0.08) {
    return 'Clustered to avoid context-switching cost';
  }
  return 'Scheduled inside available study block';
}

function evaluateAllocation(
  allocation: TaskBlock[][],
  sortedStudyBlocks: StudyBlock[],
  classes: CourseClass[],
  assignments: Assignment[],
  profile: StudentProfile,
  chosenPECounts?: Record<string, number>
): InternalEval {
  const classMap = new Map(classes.map((c) => [c.id, c]));
  const totalClasses = classes.length;
  const decayW = EMPIRICAL_FSRS_DECAY_W;

  let precedencePenalty = 0;
  let uninterruptedSplitPenalty = 0;
  let totalCoreSplitPenalty = 0;
  const lastCoreEndDaysByAsg = new Map<string, number>();

  const dailyAvail = new Array<number>(profile.horizonDays).fill(0);
  const dailyEffective = new Array<number>(profile.horizonDays).fill(0);
  const dailyNominal = new Array<number>(profile.horizonDays).fill(0);
  const dailyOvertime = new Array<number>(profile.horizonDays).fill(0);
  const dailyHighLoad = new Array<number>(profile.horizonDays).fill(0);
  const dailyPeakFatigue = new Array<number>(profile.horizonDays).fill(1);

  for (const sb of sortedStudyBlocks) {
    if (sb.day >= 0 && sb.day < profile.horizonDays) {
      dailyAvail[sb.day] += Math.max(0, sb.endHour - sb.startHour);
    }
  }

  const orderedBlocks: ScheduledTaskBlock[] = [];
  const sessionsByAssignment = new Map<string, ScheduledTaskBlock[]>();
  for (const a of assignments) {
    sessionsByAssignment.set(a.id, []);
  }

  interface CarryItem {
    block: TaskBlock;
    remainingNominal: number;
    segmentIndex: number;
  }
  let carryQueue: CarryItem[] = [];
  const completedTaskIds = new Set<string>();
  const segmentsByTaskId = new Map<string, ScheduledTaskBlock[]>();
  const overtimeHoursByAssignment = new Map<string, number>();

  let totalEffectiveWorkHours = 0;
  let totalOvertimeCrunchHours = 0;
  let totalSwitchCostHours = 0;

  const minOvertimeStartDays = Math.max(
    0,
    diffDaysISO(profile.todayDateISO, profile.planningStartDateISO)
  );
  const otBaseHour = Math.max(
    12,
    Math.min(23.5, profile.overtimeStartHour ?? 18.75)
  );
  const overtimeCursorByDay = new Map<number, number>();

  const flushLateNightOvertime = (items: CarryItem[], deadlineLimitDays: number) => {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const block = item.block;
      const diffNorm = block.difficultyNorm;

      const crunchFatigue = 1.45 + 0.4 * diffNorm;
      const effHours = Math.max(0.25, item.remainingNominal * crunchFatigue);

      const effectiveDeadlineDays = Math.min(deadlineLimitDays, block.hardDeadlineDays);
      const rawDlDay = Math.floor(effectiveDeadlineDays);
      const dlHour = (effectiveDeadlineDays - rawDlDay) * 24;

      // Pick day <= effectiveDeadlineDays where evening starting at otBaseHour (6:45 PM default) precedes deadline
      let targetDay =
        dlHour >= otBaseHour + 0.35 ? rawDlDay : rawDlDay - 1;
      targetDay = Math.max(
        Math.floor(minOvertimeStartDays),
        Math.min(profile.horizonDays - 1, targetDay)
      );

      // Walk across candidate evenings starting from targetDay (or earlier if full)
      let startHour = overtimeCursorByDay.get(targetDay) ?? otBaseHour;
      const existingBusyOnDay = orderedBlocks
        .filter((ob) => ob.day === targetDay)
        .map((ob) => ({ start: ob.startHour, end: ob.endHour }))
        .sort((a, b) => a.start - b.start);

      for (const busy of existingBusyOnDay) {
        if (busy.end > startHour && busy.start <= startHour + 0.1) {
          startHour = Math.max(startHour, busy.end);
        }
      }

      if (startHour >= 23.75 && targetDay > Math.floor(minOvertimeStartDays)) {
        targetDay -= 1;
        startHour = overtimeCursorByDay.get(targetDay) ?? otBaseHour;
      }

      const capEnd = targetDay === rawDlDay ? Math.min(24, Math.max(otBaseHour + 0.25, dlHour)) : 24;
      startHour = Math.max(otBaseHour, Math.min(capEnd - 0.25, startHour));
      const endHour = Math.min(capEnd, startHour + effHours);
      overtimeCursorByDay.set(targetDay, endHour);

      const day = targetDay;

      const scheduled: ScheduledTaskBlock = {
        block,
        studyBlockId: `overtime-d${day}`,
        day,
        startHour,
        endHour,
        effectiveHours: effHours,
        completedNominalHours: item.remainingNominal,
        pausedAtBlockEnd: false,
        isLateNightOvertime: true,
        segmentIndex: item.segmentIndex,
        segmentTotal: item.segmentIndex,
        switchCostHours: 0,
        circadianEfficiency: 0.72,
        fatigueMultiplier: crunchFatigue,
        rationale: buildRationale(
          block,
          0.72,
          0,
          startHour,
          profile.sleepStartHour,
          false,
          true
        ),
      };

      orderedBlocks.push(scheduled);
      sessionsByAssignment.get(block.assignmentId)?.push(scheduled);
      const segs = segmentsByTaskId.get(block.id) ?? [];
      segs.push(scheduled);
      segmentsByTaskId.set(block.id, segs);

      completedTaskIds.add(block.id);
      totalEffectiveWorkHours += effHours;
      totalOvertimeCrunchHours += effHours;
      overtimeHoursByAssignment.set(
        block.assignmentId,
        (overtimeHoursByAssignment.get(block.assignmentId) ?? 0) + effHours
      );

      if (day >= 0 && day < profile.horizonDays) {
        dailyEffective[day] += effHours;
        dailyNominal[day] += item.remainingNominal;
        dailyOvertime[day] += effHours;
        dailyHighLoad[day] += effHours;
        dailyPeakFatigue[day] = Math.max(dailyPeakFatigue[day], crunchFatigue);
      }
    }
  };

  for (let sIdx = 0; sIdx < sortedStudyBlocks.length; sIdx++) {
    const sb = sortedStudyBlocks[sIdx];
    const sbStartDays = sb.day + sb.startHour / 24;

    const urgentBeforeSlot: CarryItem[] = [];
    const stillWaiting: CarryItem[] = [];
    for (const c of carryQueue) {
      if (sbStartDays >= c.block.hardDeadlineDays - 0.01) {
        urgentBeforeSlot.push(c);
      } else {
        stillWaiting.push(c);
      }
    }
    if (urgentBeforeSlot.length > 0) {
      const maxDl = Math.max(...urgentBeforeSlot.map((u) => u.block.hardDeadlineDays));
      flushLateNightOvertime(urgentBeforeSlot, maxDl);
    }

    const slotAssigned = [...(allocation[sIdx] ?? [])].map((b) => ({
      block: b,
      remainingNominal: b.nominalHours,
      segmentIndex: 1,
    }));
    const itemsForSlot: CarryItem[] = [...stillWaiting, ...slotAssigned].sort((a, b) => {
      if (Math.abs(a.block.hardDeadlineDays - b.block.hardDeadlineDays) > 0.01) {
        return a.block.hardDeadlineDays - b.block.hardDeadlineDays;
      }
      return a.block.phaseOrder - b.block.phaseOrder;
    });
    carryQueue = [];

    if (itemsForSlot.length === 0) continue;

    let cursor = sb.startHour;
    let prevBlock: TaskBlock | null = null;
    let continuousSessionHours = 0;

    for (let idx = 0; idx < itemsForSlot.length; idx++) {
      const item = itemsForSlot[idx];
      const block = item.block;
      const isResumed = item.segmentIndex > 1;
      const roomLeft = sb.endHour - cursor;

      if (sb.day + cursor / 24 >= block.hardDeadlineDays - 1e-4) {
        flushLateNightOvertime([item], block.hardDeadlineDays);
        continue;
      }

      if (roomLeft <= 0.12) {
        carryQueue.push(...itemsForSlot.slice(idx));
        break;
      }

      const diffNorm = block.difficultyNorm;
      const gapFromPrev = prevBlock ? 0 : 1.0;
      let switchCost = contextSwitchCostHours(
        prevBlock,
        block,
        profile.switchCostMinutes,
        gapFromPrev,
        isResumed && prevBlock === null
      );

      // Penalize splitting continuous execution across separate study blocks/gaps because
      // the student must re-warm mental context before productive work resumes.
      const isCoreExec = block.role === 'core' || block.role === 'notes_review';
      const priorCoreEnd = lastCoreEndDaysByAsg.get(block.assignmentId);
      if (isCoreExec && priorCoreEnd !== undefined && prevBlock?.assignmentId !== block.assignmentId) {
        const gapSinceCore = Math.max(0, sb.day + cursor / 24 - priorCoreEnd);
        const warmupCost = splitContextWarmupHours({
          gapDays: gapSinceCore,
          difficultyNorm: diffNorm,
          baseSwitchMinutes: profile.switchCostMinutes,
        });
        switchCost += warmupCost;
        totalCoreSplitPenalty += 4.5 + 3.0 * diffNorm;
      }

      if (roomLeft - switchCost <= 0.08) {
        carryQueue.push(...itemsForSlot.slice(idx));
        break;
      }

      const estMidHour =
        cursor + switchCost + Math.min(roomLeft - switchCost, item.remainingNominal) * 0.5;
      const circEff = circadianEfficiency(estMidHour, profile);

      const fatigueMult = fatigueTimeMultiplier({
        continuousSessionHours,
        difficultyNorm: diffNorm,
        circadianEff: circEff,
      });

      const neededEffective = item.remainingNominal * fatigueMult;
      const maxBeforeDeadline = Math.max(
        0,
        (block.hardDeadlineDays - (sb.day + (cursor + switchCost) / 24)) * 24
      );
      const availableForWork = Math.min(roomLeft - switchCost, maxBeforeDeadline);

      if (availableForWork <= 0.05) {
        flushLateNightOvertime([item], block.hardDeadlineDays);
        continue;
      }

      const fitsCompletely = neededEffective <= availableForWork + 1e-4;
      const actualEffective = fitsCompletely ? neededEffective : availableForWork;
      const completedNominal = fitsCompletely
        ? item.remainingNominal
        : actualEffective / fatigueMult;

      const startHour = cursor + switchCost;
      const endHour = startHour + actualEffective;
      const pausedAtBlockEnd = !fitsCompletely;

      if (pausedAtBlockEnd && block.preferUninterrupted) {
        uninterruptedSplitPenalty += 12;
      }

      const scheduled: ScheduledTaskBlock = {
        block,
        studyBlockId: sb.id,
        day: sb.day,
        startHour,
        endHour,
        effectiveHours: actualEffective,
        completedNominalHours: completedNominal,
        pausedAtBlockEnd,
        isLateNightOvertime: false,
        segmentIndex: item.segmentIndex,
        segmentTotal: item.segmentIndex,
        switchCostHours: switchCost,
        circadianEfficiency: circEff,
        fatigueMultiplier: fatigueMult,
        rationale: buildRationale(
          block,
          circEff,
          switchCost,
          startHour,
          profile.sleepStartHour,
          isResumed,
          false
        ),
      };

      orderedBlocks.push(scheduled);
      sessionsByAssignment.get(block.assignmentId)?.push(scheduled);
      const segs = segmentsByTaskId.get(block.id) ?? [];
      segs.push(scheduled);
      segmentsByTaskId.set(block.id, segs);

      totalEffectiveWorkHours += actualEffective + switchCost;
      totalSwitchCostHours += switchCost;

      if (sb.day >= 0 && sb.day < profile.horizonDays) {
        dailyEffective[sb.day] += actualEffective + switchCost;
        dailyNominal[sb.day] += completedNominal;
        if (diffNorm >= 0.5 || block.type === 'exam') {
          dailyHighLoad[sb.day] += actualEffective;
        }
        dailyPeakFatigue[sb.day] = Math.max(dailyPeakFatigue[sb.day], fatigueMult);
      }

      cursor = endHour;
      continuousSessionHours += actualEffective;
      prevBlock = block;
      if (isCoreExec) {
        lastCoreEndDaysByAsg.set(block.assignmentId, sb.day + endHour / 24);
      }

      if (fitsCompletely) {
        completedTaskIds.add(block.id);
      } else {
        carryQueue.push({
          block,
          remainingNominal: Math.max(0.05, item.remainingNominal - completedNominal),
          segmentIndex: item.segmentIndex + 1,
        });
        carryQueue.push(...itemsForSlot.slice(idx + 1));
        break;
      }
    }
  }

  if (carryQueue.length > 0) {
    for (const c of carryQueue) {
      flushLateNightOvertime([c], c.block.hardDeadlineDays);
    }
  }

  orderedBlocks.sort((a, b) => a.day + a.startHour / 24 - (b.day + b.startHour / 24));

  for (const segs of segmentsByTaskId.values()) {
    segs.sort((a, b) => a.day + a.startHour / 24 - (b.day + b.startHour / 24));
    segs.forEach((s, idx) => {
      s.segmentIndex = idx + 1;
      s.segmentTotal = segs.length;
    });
  }

  const assignmentOutcomes: AssignmentOutcome[] = [];
  let weightedConsolidationSum = 0;
  let memoryWeightSum = 0;
  let totalExpectedWarmupHours = 0;
  let totalWorstCaseWarmupHours = 0;
  let longTermSum = 0;
  let longTermCount = 0;

  const classHomeworkFinishByClass = new Map<string, number>();
  for (const a of assignments) {
    if (a.type === 'homework') {
      const sess = sessionsByAssignment.get(a.id) ?? [];
      if (sess.length > 0) {
        const last = sess[sess.length - 1];
        classHomeworkFinishByClass.set(a.classId, last.day + last.endHour / 24);
      }
    }
  }

  for (const a of assignments) {
    const cls = classMap.get(a.classId);
    const { diffNorm, label: diffLabel } = resolveAssignmentDifficulty(a, cls, totalClasses);
    const sessions = (sessionsByAssignment.get(a.id) ?? []).sort(
      (x, y) => x.day + x.startHour / 24 - (y.day + y.startHour / 24)
    );

    const deadlineDays = getAssignmentDeadlineDays(a, profile);

    for (let k = 1; k < sessions.length; k++) {
      const prevS = sessions[k - 1];
      const curS = sessions[k];
      if (curS.block.phaseOrder < prevS.block.phaseOrder) {
        precedencePenalty += 220;
      }
    }

    let stability = cls ? cls.longTermStabilityDays * 0.55 : 1.5;
    let sleepCrossingsTotal = 0;
    let interferenceFactor = 1.0;

    for (let k = 0; k < sessions.length; k++) {
      const cur = sessions[k];
      const curEnd = cur.day + cur.endHour / 24;

      if (k === 0) {
        stability = updatedStabilityAfterSession({
          prevStabilityDays: stability,
          gapSincePrevDays: null,
          sleepCrossingsSincePrev: 0,
          difficultyNorm: diffNorm,
          horizonDays: profile.horizonDays,
          role: cur.block.role,
          type: a.type,
          practiceAttemptIndex: cur.block.practiceAttemptIndex,
        });
      } else {
        const prev = sessions[k - 1];
        const prevEnd = prev.day + prev.endHour / 24;
        const gapDays = Math.max(0, curEnd - prevEnd);
        const sleeps = countSleepBoundaries(prevEnd, curEnd, profile.sleepStartHour);
        sleepCrossingsTotal += sleeps;

        stability = updatedStabilityAfterSession({
          prevStabilityDays: stability,
          gapSincePrevDays: gapDays,
          sleepCrossingsSincePrev: sleeps,
          difficultyNorm: diffNorm,
          horizonDays: profile.horizonDays,
          role: cur.block.role,
          type: a.type,
          practiceAttemptIndex: cur.block.practiceAttemptIndex,
        });
      }

      if (cur.isLateNightOvertime) {
        stability *= 0.85;
      }

      const globalIdx = orderedBlocks.indexOf(cur);
      if (globalIdx >= 0 && globalIdx < orderedBlocks.length - 1) {
        const nextGlobal = orderedBlocks[globalIdx + 1];
        const curEndDays = cur.day + cur.endHour / 24;
        const nextStartDays = nextGlobal.day + nextGlobal.startHour / 24;
        const sleepsBetween = countSleepBoundaries(
          curEndDays,
          nextStartDays,
          profile.sleepStartHour
        );
        const sameWaking = sleepsBetween === 0 && nextStartDays - curEndDays < 0.15;
        const factor = retroactiveInterferenceRetentionFactor({
          followedImmediatelyByDifferentClass: nextGlobal.block.classId !== cur.block.classId,
          sameWakingPeriod: sameWaking,
          isHighMemoryTask: a.type !== 'homework',
        });
        interferenceFactor = Math.min(interferenceFactor, factor);
      }
    }

    if (a.type === 'exam' && sessions.length > 0) {
      const hwFinish = classHomeworkFinishByClass.get(a.classId);
      const lastExamSess = sessions[sessions.length - 1];
      if (hwFinish !== undefined && hwFinish < lastExamSess.day + lastExamSess.startHour / 24) {
        stability *= 1.12;
      }
    }

    const lastEndDays =
      sessions.length > 0
        ? sessions[sessions.length - 1].day + sessions[sessions.length - 1].endHour / 24
        : 0;

    let targetEvalDays = deadlineDays;
    let expectedWarmup = 0;
    let worstCaseWarmup = 0;
    const presentationBreakdown: AssignmentOutcome['presentationBreakdown'] = [];

    if (a.type === 'presentation') {
      const candidates = getNormalizedPresentationDates(a, profile);
      targetEvalDays = candidates.reduce(
        (acc, c) => acc + c.probability * (c.day + c.hour / 24),
        0
      );

      for (const cand of candidates) {
        const candDays = cand.day + cand.hour / 24;
        const priorSessions = sessions.filter(
          (s) => s.day + s.endHour / 24 <= candDays + 1e-4
        );
        const refDays =
          priorSessions.length > 0
            ? priorSessions[priorSessions.length - 1].day +
              priorSessions[priorSessions.length - 1].endHour / 24
            : lastEndDays;

        const { warmupHours, retrievability } = presentationWarmupHours({
          nominalPrepHours: a.likelyHours,
          elapsedSinceLastPrepDays: Math.max(0, candDays - refDays),
          stabilityDays: stability,
          decayW: decayW,
        });

        expectedWarmup += cand.probability * warmupHours;
        worstCaseWarmup = Math.max(worstCaseWarmup, warmupHours);
        presentationBreakdown.push({
          day: cand.day,
          dateISO: cand.dateISO,
          hour: cand.hour,
          probability: cand.probability,
          warmupHours,
          retrievability,
        });
      }
      totalExpectedWarmupHours += expectedWarmup;
      totalWorstCaseWarmupHours += worstCaseWarmup;
    }

    // Active consolidated sleep cycles require follow-up retrieval/rehearsal after sleeping
    // (1 initial night stabilizes; passive wait nights without rehearsal still suffer forgetting).
    const firstPostSleep =
      sessions.length > 0
        ? Math.min(
            1,
            countSleepBoundaries(
              sessions[sessions.length - 1].day + sessions[sessions.length - 1].endHour / 24,
              targetEvalDays,
              profile.sleepStartHour
            )
          )
        : 0;
    const totalSleepCrossings = sleepCrossingsTotal + (sleepCrossingsTotal === 0 ? firstPostSleep : 0);

    const elapsedToTarget = Math.max(0, targetEvalDays - lastEndDays);
    const retrievabilityAtTarget =
      sessions.length > 0
        ? fsrsRetrievability(elapsedToTarget, stability, decayW) * interferenceFactor
        : 0;

    const spacingDepthBonus = Math.min(0.18, 0.06 * sleepCrossingsTotal);
    let consolidationScore = Math.min(
      1,
      Math.max(0, retrievabilityAtTarget * 0.86 + spacingDepthBonus)
    );

    // For exams, incorporate diminishing-returns testing-effect mastery curve
    let chosenPE: number | undefined;
    let availPE: number | undefined;
    if (a.type === 'exam') {
      const peSessions = new Set(
        sessions.filter((s) => s.block.role === 'practice_exam').map((s) => s.block.id)
      ).size;
      const didNotes = sessions.some((s) => s.block.role === 'notes_review');
      const mastery = practiceExamMasteryFactor(peSessions, didNotes);
      consolidationScore = Math.min(1, consolidationScore * (0.45 + 0.55 * mastery));
      chosenPE = chosenPECounts?.[a.id] ?? peSessions;
      availPE = a.examConfig?.practiceExamCount ?? peSessions;
    }

    // Long-term semester readiness across ALL future exams of this class
    const futureExams = (cls?.exams ?? [])
      .map((ex) => diffDaysISO(ex.dateISO, profile.planningStartDateISO))
      .filter((d) => d > profile.horizonDays - 1);

    let longTermRetention = retrievabilityAtTarget;
    if (futureExams.length > 0) {
      const nearestFutureDays = Math.min(...futureExams);
      longTermRetention = fsrsRetrievability(nearestFutureDays, stability, decayW);
      longTermSum += longTermRetention;
      longTermCount += 1;
    }

    let effMemWeight = a.memoryWeight;
    if (futureExams.some((d) => d <= 21)) {
      effMemWeight = Math.min(1, effMemWeight + 0.15);
    }

    weightedConsolidationSum += effMemWeight * consolidationScore;
    memoryWeightSum += effMemWeight;

    const effectiveWorkSum = sessions.reduce((acc, s) => acc + s.effectiveHours, 0);
    const overtimeHours = overtimeHoursByAssignment.get(a.id) ?? 0;
    const remFrac = a.remainingFraction ?? 1;
    const displayedLikely =
      a.type === 'exam' && chosenPE !== undefined
        ? (a.examConfig?.reviewNotesAndHw ? a.examConfig.reviewEffortHours * remFrac : 0) +
          chosenPE * (a.examConfig?.practiceExamHours ?? 1.25)
        : a.likelyHours * remFrac;

    // Identify scheduled follow-up review/warm-up days AND early-completion refresh hints
    const reviewDays: ReviewDayHint[] = [];
    const seenReviewKeys = new Set<string>();
    const addReviewHint = (hint: ReviewDayHint) => {
      const key = `${hint.dateISO}_${hint.role}`;
      if (seenReviewKeys.has(key)) return;
      seenReviewKeys.add(key);
      reviewDays.push(hint);
    };

    const firstCoreDay = sessions.length > 0 ? sessions[0].day : 0;
    for (const s of sessions) {
      const dateISO = addDaysISO(profile.planningStartDateISO, s.day);
      if (s.block.role === 'practice_exam') {
        addReviewHint({
          day: s.day,
          dateISO,
          startHour: s.startHour,
          label: `${formatShortDate(dateISO, profile.todayDateISO)} (Practice Exam)`,
          role: 'practice_exam',
          isScheduledBlock: true,
        });
      } else if (s.block.role === 'warmup') {
        addReviewHint({
          day: s.day,
          dateISO,
          startHour: s.startHour,
          label: `${formatShortDate(dateISO, profile.todayDateISO)} (Warm-Up)`,
          role: 'warmup',
          isScheduledBlock: true,
        });
      } else if (s.block.role === 'spaced_review' || (s.day > firstCoreDay && s.segmentIndex > 1)) {
        addReviewHint({
          day: s.day,
          dateISO,
          startHour: s.startHour,
          label: `${formatShortDate(dateISO, profile.todayDateISO)} (Review/Continue)`,
          role: s.block.role,
          isScheduledBlock: true,
        });
      }
    }

    // Only flag recommended extra rehearsal if none scheduled AND recall/gap actually needs refreshing
    const gapToTargetDays = targetEvalDays - lastEndDays;
    const needsExtraRefresh =
      sessions.length > 0 &&
      gapToTargetDays >= 1.25 &&
      (retrievabilityAtTarget < 0.88 || a.type === 'presentation');
    if (needsExtraRefresh) {
      const finishDayFloor = Math.floor(lastEndDays);
      const targetDayFloor = Math.min(profile.horizonDays - 1, Math.floor(targetEvalDays));

      if (a.type === 'presentation') {
        const warmDay = Math.max(finishDayFloor + 1, targetDayFloor);
        const warmDateISO = addDaysISO(profile.planningStartDateISO, warmDay);
        if (!reviewDays.some((r) => r.role === 'warmup')) {
          addReviewHint({
            day: warmDay,
            dateISO: warmDateISO,
            startHour: 9,
            label: `${formatShortDate(warmDateISO, profile.todayDateISO)} (Rehearsal Needed)`,
            role: 'warmup',
            isScheduledBlock: false,
          });
        }
      } else if (a.type === 'exam' || a.memoryWeight >= 0.45) {
        if (!reviewDays.some((r) => r.isScheduledBlock && r.day > firstCoreDay)) {
          const midDay = Math.min(
            targetDayFloor,
            Math.max(finishDayFloor + 1, Math.round(lastEndDays + gapToTargetDays * 0.55))
          );
          const midDateISO = addDaysISO(profile.planningStartDateISO, midDay);
          addReviewHint({
            day: midDay,
            dateISO: midDateISO,
            startHour: 18,
            label: `${formatShortDate(midDateISO, profile.todayDateISO)} (Rehearsal Recommended)`,
            role: 'spaced_review',
            isScheduledBlock: false,
          });
        }
      }
    }

    assignmentOutcomes.push({
      assignmentId: a.id,
      title: a.title,
      className: cls?.name ?? 'Class',
      classColor: cls?.color ?? '#6366f1',
      type: a.type,
      difficultyNorm: diffNorm,
      difficultyLabel: diffLabel,
      likelyHours: displayedLikely,
      maxHours: a.maxHours * remFrac,
      effectiveWorkHours: effectiveWorkSum,
      overtimeCrunchHours: overtimeHours,
      retrievabilityAtTarget,
      consolidationScore,
      sleepCrossings: totalSleepCrossings,
      updatedStabilityDays: stability,
      longTermSemesterRetention: longTermRetention,
      chosenPracticeExamCount: chosenPE,
      availablePracticeExamCount: availPE,
      expectedWarmupHours: expectedWarmup,
      worstCaseWarmupHours: worstCaseWarmup,
      reviewDays: reviewDays.sort((x, y) => x.day - y.day),
      presentationBreakdown,
      meetsDeadline: true,
      completionTimeDays: lastEndDays,
      deadlineTimeDays: deadlineDays,
    });
  }

  const weightedConsolidationScore =
    memoryWeightSum > 0 ? (weightedConsolidationSum / memoryWeightSum) * 100 : 100;
  const longTermSemesterScore =
    longTermCount > 0 ? (longTermSum / longTermCount) * 100 : weightedConsolidationScore;

  const totalCompletionHours = totalEffectiveWorkHours + totalExpectedWarmupHours;

  const wSum = Math.max(
    0.01,
    profile.weights.consolidation + profile.weights.warmup + profile.weights.totalTime
  );
  const wCons = profile.weights.consolidation / wSum;
  const wWarm = profile.weights.warmup / wSum;
  const wTime = profile.weights.totalTime / wSum;

  const totalNominalHours = Math.max(
    1,
    assignments.reduce((acc, a) => acc + a.likelyHours * (a.remainingFraction ?? 1), 0)
  );

  const consTerm = weightedConsolidationScore * 0.85 + longTermSemesterScore * 0.15;
  const warmupPenaltyTerm =
    (totalExpectedWarmupHours * 0.7 + totalWorstCaseWarmupHours * 0.3) * 28;
  const timePenaltyTerm =
    ((totalCompletionHours - totalNominalHours * 0.8) / totalNominalHours) * 45;
  const overtimePenalty = totalOvertimeCrunchHours * 600;

  const compositeObjective =
    wCons * consTerm -
    wWarm * warmupPenaltyTerm -
    wTime * timePenaltyTerm -
    overtimePenalty -
    uninterruptedSplitPenalty -
    totalCoreSplitPenalty;

  const totalHardPenalty = precedencePenalty;
  const feasible = totalHardPenalty < 1e-3;

  const dailyLoads: DailyLoadSummary[] = [];
  for (let d = 0; d < profile.horizonDays; d++) {
    dailyLoads.push({
      day: d,
      availableHours: dailyAvail[d],
      scheduledEffectiveHours: dailyEffective[d],
      scheduledNominalHours: dailyNominal[d],
      overtimeHours: dailyOvertime[d],
      highLoadHours: dailyHighLoad[d],
      peakFatigueMultiplier: dailyPeakFatigue[d],
    });
  }

  return {
    feasible,
    penalty: totalHardPenalty,
    orderedBlocks,
    assignmentOutcomes,
    dailyLoads,
    metrics: {
      weightedConsolidationScore,
      totalExpectedWarmupHours,
      totalWorstCaseWarmupHours,
      totalEffectiveWorkHours,
      totalOvertimeCrunchHours,
      totalSwitchCostHours,
      totalCompletionHours,
      longTermSemesterScore,
      compositeObjective,
    },
  };
}

function buildEdfAllocation(
  taskBlocks: TaskBlock[],
  sortedStudyBlocks: StudyBlock[]
): TaskBlock[][] {
  const allocation: TaskBlock[][] = sortedStudyBlocks.map(() => []);
  const remainingCap = sortedStudyBlocks.map((s) => Math.max(0, s.endHour - s.startHour));

  const sortedTasks = [...taskBlocks].sort((a, b) => {
    if (a.hardDeadlineDays !== b.hardDeadlineDays) {
      return a.hardDeadlineDays - b.hardDeadlineDays;
    }
    if (a.phaseOrder !== b.phaseOrder) {
      return a.phaseOrder - b.phaseOrder;
    }
    return a.sequenceHint - b.sequenceHint;
  });

  for (const task of sortedTasks) {
    if (sortedStudyBlocks.length === 0) break;
    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let sIdx = 0; sIdx < sortedStudyBlocks.length; sIdx++) {
      const sb = sortedStudyBlocks[sIdx];
      const sbStartDays = sb.day + sb.startHour / 24;
      if (sbStartDays >= task.hardDeadlineDays - 0.01) continue;

      const hasRoom =
        remainingCap[sIdx] >= task.nominalHours * 1.05
          ? 60
          : remainingCap[sIdx] > 0.25
          ? 25
          : 0;
      const earlierBias = -sIdx * 0.4;
      const score = 100 + hasRoom + remainingCap[sIdx] * 3 + earlierBias;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = sIdx;
      }
    }
    allocation[bestIdx].push(task);
    remainingCap[bestIdx] = Math.max(0, remainingCap[bestIdx] - task.nominalHours * 1.05);
  }

  return allocation;
}

function cloneAllocation(alloc: TaskBlock[][]): TaskBlock[][] {
  return alloc.map((slot) => [...slot]);
}

function scoreEval(e: InternalEval): number {
  return e.metrics.compositeObjective - e.penalty;
}

function runSingleOptimization(
  classes: CourseClass[],
  activeAssignments: Assignment[],
  sortedStudyBlocks: StudyBlock[],
  profile: StudentProfile,
  practiceCountOverride?: Record<string, number>,
  saIterations?: number
): { bestEval: InternalEval; edfEval: InternalEval } {
  const taskBlocks = decomposeAssignments(
    activeAssignments,
    sortedStudyBlocks,
    classes,
    profile,
    practiceCountOverride
  );

  if (sortedStudyBlocks.length === 0) {
    const sortedTasks = [...taskBlocks].sort((a, b) => a.hardDeadlineDays - b.hardDeadlineDays);
    const virtualEval = evaluateAllocation(
      [sortedTasks],
      [{ id: 'virtual-empty', day: 0, dateISO: profile.planningStartDateISO, startHour: 0, endHour: 0, isRecurring: false, sourceId: 'virtual' }],
      classes,
      activeAssignments,
      profile,
      practiceCountOverride
    );
    return { bestEval: virtualEval, edfEval: virtualEval };
  }

  const edfAlloc = buildEdfAllocation(taskBlocks, sortedStudyBlocks);
  const edfEval = evaluateAllocation(
    edfAlloc,
    sortedStudyBlocks,
    classes,
    activeAssignments,
    profile,
    practiceCountOverride
  );

  const rng = createRng(20261204);
  let currentAlloc = cloneAllocation(edfAlloc);
  let currentEval = edfEval;
  let bestAlloc = cloneAllocation(currentAlloc);
  let bestEval = currentEval;

  const numSlots = sortedStudyBlocks.length;
  const iterations = saIterations ?? Math.min(2400, Math.max(900, taskBlocks.length * 140));

  for (let iter = 0; iter < iterations; iter++) {
    const progress = iter / iterations;
    const temp = 28 * Math.pow(0.015, progress);

    const candidate = cloneAllocation(currentAlloc);
    const nonEmptyIndices = candidate
      .map((arr, idx) => (arr.length > 0 ? idx : -1))
      .filter((idx) => idx >= 0);

    if (nonEmptyIndices.length === 0) break;

    const moveType = rng();
    const srcIdx = nonEmptyIndices[Math.floor(rng() * nonEmptyIndices.length)];
    const srcArr = candidate[srcIdx];
    const itemIdx = Math.floor(rng() * srcArr.length);
    const item = srcArr[itemIdx];

    if (moveType < 0.6 && numSlots > 1) {
      const feasibleDest = sortedStudyBlocks
        .map((sb, idx) => ({ sb, idx }))
        .filter(
          ({ sb, idx }) =>
            idx !== srcIdx && sb.day + sb.startHour / 24 < item.hardDeadlineDays - 0.01
        );
      if (feasibleDest.length === 0) continue;

      const dstIdx = feasibleDest[Math.floor(rng() * feasibleDest.length)].idx;
      srcArr.splice(itemIdx, 1);
      const insertPos = Math.floor(rng() * (candidate[dstIdx].length + 1));
      candidate[dstIdx].splice(insertPos, 0, item);
    } else if (moveType < 0.88 && nonEmptyIndices.length > 1) {
      const dstIdx = nonEmptyIndices[Math.floor(rng() * nonEmptyIndices.length)];
      const dstArr = candidate[dstIdx];
      const itemIdx2 = Math.floor(rng() * dstArr.length);
      if (srcIdx === dstIdx && itemIdx === itemIdx2) continue;
      const item2 = dstArr[itemIdx2];
      const sb1 = sortedStudyBlocks[srcIdx];
      const sb2 = sortedStudyBlocks[dstIdx];
      if (
        sb2.day + sb2.startHour / 24 >= item.hardDeadlineDays - 0.01 ||
        sb1.day + sb1.startHour / 24 >= item2.hardDeadlineDays - 0.01
      ) {
        continue;
      }
      srcArr[itemIdx] = item2;
      dstArr[itemIdx2] = item;
    } else {
      if (srcArr.length < 2) continue;
      const idx2 = Math.floor(rng() * srcArr.length);
      const tmp = srcArr[itemIdx];
      srcArr[itemIdx] = srcArr[idx2];
      srcArr[idx2] = tmp;
    }

    const candEval = evaluateAllocation(
      candidate,
      sortedStudyBlocks,
      classes,
      activeAssignments,
      profile,
      practiceCountOverride
    );

    const delta = scoreEval(candEval) - scoreEval(currentEval);
    if (delta >= 0 || rng() < Math.exp(delta / Math.max(0.05, temp))) {
      currentAlloc = candidate;
      currentEval = candEval;
      if (scoreEval(candEval) > scoreEval(bestEval)) {
        bestAlloc = cloneAllocation(candidate);
        bestEval = candEval;
      }
    }
  }

  for (let sIdx = 0; sIdx < bestAlloc.length; sIdx++) {
    const items = bestAlloc[sIdx];
    if (items.length >= 2 && items.length <= 4) {
      const perms = permute(items);
      for (const p of perms) {
        const candidate = cloneAllocation(bestAlloc);
        candidate[sIdx] = p;
        const candEval = evaluateAllocation(
          candidate,
          sortedStudyBlocks,
          classes,
          activeAssignments,
          profile,
          practiceCountOverride
        );
        if (scoreEval(candEval) > scoreEval(bestEval)) {
          bestAlloc = candidate;
          bestEval = candEval;
        }
      }
    }
  }

  return { bestEval, edfEval };
}

export function solveOptimalSchedule(
  classes: CourseClass[],
  assignments: Assignment[],
  studyBlocks: StudyBlock[],
  profile: StudentProfile,
  calendarOverrides: CalendarOverrides = {
    skippedRecurringIdsByDate: {},
    oneTimeStudyBlocks: [],
    oneTimeClassSessions: [],
    recurringHwOverrides: {},
  }
): ScheduleResult {
  const activeAssignments = assignments.filter(
    (a) => !a.completed && (a.remainingFraction ?? 1) > 0.01
  );

  // Guarantee: never schedule on past dates (< todayDateISO) and never overlap any class session
  const nonOverlappingStudyBlocks: StudyBlock[] = [];
  for (const sb of studyBlocks) {
    if (sb.day < 0 || sb.day >= profile.horizonDays || sb.endHour <= sb.startHour) continue;
    if (sb.dateISO < profile.todayDateISO) continue;
    const dayClasses = resolveClassSessionsForDate(classes, calendarOverrides, sb.dateISO).map(
      (s) => ({ start: s.startHour, end: s.endHour })
    );
    if (dayClasses.length === 0) {
      nonOverlappingStudyBlocks.push(sb);
      continue;
    }
    let fragments = [{ start: sb.startHour, end: sb.endHour }];
    for (const busy of dayClasses) {
      const nextFrags: Array<{ start: number; end: number }> = [];
      for (const f of fragments) {
        if (busy.end <= f.start || busy.start >= f.end) {
          nextFrags.push(f);
        } else {
          if (busy.start > f.start) nextFrags.push({ start: f.start, end: busy.start });
          if (busy.end < f.end) nextFrags.push({ start: busy.end, end: f.end });
        }
      }
      fragments = nextFrags;
    }
    fragments
      .filter((f) => f.end - f.start >= 0.45)
      .forEach((f, idx) => {
        nonOverlappingStudyBlocks.push({
          ...sb,
          id: fragments.length === 1 ? sb.id : `${sb.id}__c${idx}`,
          startHour: Math.round(f.start * 4) / 4,
          endHour: Math.round(f.end * 4) / 4,
        });
      });
  }

  const sortedStudyBlocks = nonOverlappingStudyBlocks.sort((a, b) =>
    a.day !== b.day ? a.day - b.day : a.startHour - b.startHour
  );

  if (activeAssignments.length === 0) {
    return {
      feasible: true,
      infeasibilityReasons: [],
      orderedBlocks: [],
      assignmentOutcomes: [],
      dailyLoads: Array.from({ length: profile.horizonDays }, (_, d) => ({
        day: d,
        availableHours: sortedStudyBlocks
          .filter((s) => s.day === d)
          .reduce((acc, s) => acc + (s.endHour - s.startHour), 0),
        scheduledEffectiveHours: 0,
        scheduledNominalHours: 0,
        overtimeHours: 0,
        highLoadHours: 0,
        peakFatigueMultiplier: 1,
      })),
      metrics: {
        weightedConsolidationScore: 100,
        totalExpectedWarmupHours: 0,
        totalWorstCaseWarmupHours: 0,
        totalEffectiveWorkHours: 0,
        totalOvertimeCrunchHours: 0,
        totalSwitchCostHours: 0,
        totalCompletionHours: 0,
        longTermSemesterScore: 100,
        compositeObjective: 100,
      },
      baselineComparison: null,
    };
  }

  // Identify exams with `autoOptimizePracticeCount: true`
  const autoExams = activeAssignments.filter(
    (a) =>
      a.type === 'exam' &&
      a.examConfig?.autoOptimizePracticeCount &&
      (a.examConfig?.practiceExamCount ?? 0) >= 1
  );

  let chosenPEMap: Record<string, number> = {};
  if (autoExams.length > 0 && sortedStudyBlocks.length > 0) {
    // Coordinate search over each auto-optimized exam's practice count k in [1..K_max]
    for (const ex of autoExams) {
      chosenPEMap[ex.id] = Math.min(2, ex.examConfig?.practiceExamCount ?? 1);
    }

    for (const ex of autoExams) {
      const maxK = Math.max(1, Math.round(ex.examConfig?.practiceExamCount ?? 1));
      const remFrac = ex.remainingFraction ?? 1;
      const capK = Math.max(1, Math.ceil(maxK * remFrac));
      let bestK = chosenPEMap[ex.id];
      let bestScore = -Infinity;

      for (let k = 1; k <= capK; k++) {
        const trialMap = { ...chosenPEMap, [ex.id]: k };
        const { bestEval } = runSingleOptimization(
          classes,
          activeAssignments,
          sortedStudyBlocks,
          profile,
          trialMap,
          700
        );
        const sc = scoreEval(bestEval);
        if (sc > bestScore) {
          bestScore = sc;
          bestK = k;
        }
      }
      chosenPEMap = { ...chosenPEMap, [ex.id]: bestK };
    }
  }

  const finalOverride = Object.keys(chosenPEMap).length > 0 ? chosenPEMap : undefined;
  const { bestEval, edfEval } = runSingleOptimization(
    classes,
    activeAssignments,
    sortedStudyBlocks,
    profile,
    finalOverride
  );

  return {
    feasible: bestEval.feasible,
    infeasibilityReasons: [],
    orderedBlocks: bestEval.orderedBlocks,
    assignmentOutcomes: bestEval.assignmentOutcomes,
    dailyLoads: bestEval.dailyLoads,
    metrics: bestEval.metrics,
    baselineComparison:
      sortedStudyBlocks.length > 0
        ? {
            edfMetrics: edfEval.metrics,
            consolidationGainPct:
              bestEval.metrics.weightedConsolidationScore -
              edfEval.metrics.weightedConsolidationScore,
            warmupSavedHours:
              edfEval.metrics.totalExpectedWarmupHours -
              bestEval.metrics.totalExpectedWarmupHours,
            totalTimeSavedHours:
              edfEval.metrics.totalCompletionHours - bestEval.metrics.totalCompletionHours,
          }
        : null,
  };
}

function permute<T>(arr: T[]): T[][] {
  if (arr.length <= 1) return [arr];
  const res: T[][] = [];
  for (let i = 0; i < arr.length; i++) {
    const rest = arr.filter((_, idx) => idx !== i);
    for (const p of permute(rest)) {
      res.push([arr[i], ...p]);
    }
  }
  return res;
}

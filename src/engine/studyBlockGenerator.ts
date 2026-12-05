import {
  Assignment,
  CalendarOverrides,
  ClassExamMilestone,
  CourseClass,
  RecurringStudyBlock,
  StudentProfile,
  StudyBlock,
} from '../types/scheduler';

interface Interval {
  start: number;
  end: number;
}

export const WEEKDAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

export function addDaysISO(baseISO: string, offsetDays: number): string {
  const dt = parseISODate(baseISO);
  dt.setDate(dt.getDate() + offsetDays);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function diffDaysISO(targetISO: string, baseISO: string): number {
  const t = parseISODate(targetISO);
  const b = parseISODate(baseISO);
  const utcT = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcT - utcB) / 86400000);
}

/** Mon=0 .. Sun=6 */
export function getWeekdayFromISO(iso: string): number {
  const jsDay = parseISODate(iso).getDay();
  return (jsDay + 6) % 7;
}

/** Returns the Monday (YYYY-MM-DD) of the Mon–Sun week containing `iso`. */
export function getMondayOfWeekISO(iso: string): string {
  return addDaysISO(iso, -getWeekdayFromISO(iso));
}

/** Returns all 7 YYYY-MM-DD dates from Mon..Sun starting at `mondayISO`. */
export function getWeekDatesISO(mondayISO: string): string[] {
  const start = getMondayOfWeekISO(mondayISO);
  return Array.from({ length: 7 }, (_, i) => addDaysISO(start, i));
}

/** Returns true if interval [aStart, aEnd] strictly overlaps [bStart, bEnd]. */
export function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return Math.min(aEnd, bEnd) - Math.max(aStart, bStart) > 1e-4;
}

/**
 * Returns the class begin hour on `dateISO` if one exists, otherwise its earliest
 * recurring session start hour, or 10:00 if no sessions are scheduled yet.
 */
export function getClassDefaultHour(
  cls: CourseClass | undefined,
  dateISO?: string,
  overrides?: CalendarOverrides
): number {
  if (!cls) return 10;
  if (dateISO && overrides) {
    const onDate = resolveClassSessionsForDate([cls], overrides, dateISO);
    if (onDate.length > 0) return onDate[0].startHour;
  }
  if (dateISO) {
    const wd = getWeekdayFromISO(dateISO);
    const sameWd = cls.weeklySessions.find((ws) => ws.dayOfWeek === wd);
    if (sameWd) return sameWd.startHour;
  }
  return cls.weeklySessions[0]?.startHour ?? 10;
}

export function formatShortDate(iso: string, todayISO?: string): string {
  const dt = parseISODate(iso);
  const wd = WEEKDAY_NAMES[(dt.getDay() + 6) % 7];
  const mon = MONTH_NAMES[dt.getMonth()];
  const day = dt.getDate();
  if (todayISO) {
    const diff = diffDaysISO(iso, todayISO);
    if (diff === 0) return `Today (${mon} ${day})`;
    if (diff === 1) return `Tmrw (${mon} ${day})`;
  }
  return `${wd}, ${mon} ${day}`;
}

export function getDayLabel(
  dayIndex: number,
  windowStartISO: string,
  todayISO?: string
): string {
  const iso = addDaysISO(windowStartISO, dayIndex);
  return formatShortDate(iso, todayISO ?? windowStartISO);
}

function subtractBusyIntervals(base: Interval, busyList: Interval[]): Interval[] {
  let free: Interval[] = [{ ...base }];
  const sorted = [...busyList].sort((a, b) => a.start - b.start);

  for (const busy of sorted) {
    const nextFree: Interval[] = [];
    for (const slot of free) {
      if (busy.end <= slot.start || busy.start >= slot.end) {
        nextFree.push(slot);
      } else {
        if (busy.start > slot.start) {
          nextFree.push({ start: slot.start, end: busy.start });
        }
        if (busy.end < slot.end) {
          nextFree.push({ start: busy.end, end: slot.end });
        }
      }
    }
    free = nextFree;
  }

  return free.filter((s) => s.end - s.start >= 0.5);
}

/**
 * Generates a fixed recurring weekly study block template around recurring class sessions & sleep.
 */
export function generateRecurringStudyBlocks(
  classes: CourseClass[],
  profile: StudentProfile
): RecurringStudyBlock[] {
  const blocks: RecurringStudyBlock[] = [];
  const awakeStart = Math.max(5, Math.min(12, profile.sleepEndHour));
  const awakeEnd =
    profile.sleepStartHour > awakeStart ? Math.min(24, profile.sleepStartHour) : 23.5;

  let counter = 1;
  for (let weekday = 0; weekday < 7; weekday++) {
    const busy: Interval[] = [];
    for (const cls of classes) {
      for (const session of cls.weeklySessions) {
        if (session.dayOfWeek === weekday) {
          busy.push({
            start: Math.max(awakeStart, session.startHour - 0.25),
            end: Math.min(awakeEnd, session.endHour + 0.25),
          });
        }
      }
    }
    busy.push({ start: 12.25, end: 13.0 });
    busy.push({ start: 18.0, end: 18.75 });

    const freeSlots = subtractBusyIntervals({ start: awakeStart, end: awakeEnd }, busy);
    for (const slot of freeSlots) {
      const roundedStart = Math.round(slot.start * 4) / 4;
      const roundedEnd = Math.round(slot.end * 4) / 4;
      if (roundedEnd - roundedStart >= 0.75) {
        blocks.push({
          id: `rsb-${weekday}-${counter++}`,
          dayOfWeek: weekday,
          startHour: roundedStart,
          endHour: roundedEnd,
          label:
            roundedStart < 12
              ? 'Morning Study'
              : roundedStart < 17
              ? 'Afternoon Study'
              : 'Evening Study',
        });
      }
    }
  }

  return blocks;
}

/**
 * Resolves concrete StudyBlocks for any 7-day calendar window [weekStartISO .. +horizonDays-1],
 * applying one-time skips/additions from CalendarOverrides AND strictly subtracting any class
 * sessions occurring on each date so a study block never overlaps a class.
 */
export function resolveStudyBlocksForWeek(
  recurringStudyBlocks: RecurringStudyBlock[],
  overrides: CalendarOverrides,
  weekStartISO: string,
  horizonDays = 7,
  classes: CourseClass[] = []
): StudyBlock[] {
  const result: StudyBlock[] = [];
  for (let day = 0; day < horizonDays; day++) {
    const dateISO = addDaysISO(weekStartISO, day);
    const weekday = getWeekdayFromISO(dateISO);
    const skipped = new Set(overrides.skippedRecurringIdsByDate[dateISO] ?? []);
    const classBusy: Interval[] =
      classes.length > 0
        ? resolveClassSessionsForDate(classes, overrides, dateISO).map((sess) => ({
            start: sess.startHour,
            end: sess.endHour,
          }))
        : [];

    const rawBlocks: StudyBlock[] = [];

    for (const rsb of recurringStudyBlocks) {
      if (rsb.effectiveFromDateISO && dateISO < rsb.effectiveFromDateISO) continue;
      if (rsb.untilDateISO && dateISO > rsb.untilDateISO) continue;
      if (rsb.dayOfWeek === weekday && !skipped.has(rsb.id)) {
        rawBlocks.push({
          id: `${rsb.id}__${dateISO}`,
          day,
          dateISO,
          startHour: rsb.startHour,
          endHour: rsb.endHour,
          isRecurring: true,
          sourceId: rsb.id,
          label: rsb.label,
        });
      }
    }

    for (const ots of overrides.oneTimeStudyBlocks) {
      if (ots.dateISO === dateISO) {
        rawBlocks.push({
          id: ots.id,
          day,
          dateISO,
          startHour: ots.startHour,
          endHour: ots.endHour,
          isRecurring: false,
          sourceId: ots.id,
          label: ots.label ?? 'One-Time Study',
        });
      }
    }

    for (const block of rawBlocks) {
      if (classBusy.length === 0) {
        result.push(block);
        continue;
      }
      const trimmedParts = subtractBusyIntervals(
        { start: block.startHour, end: block.endHour },
        classBusy
      );
      trimmedParts.forEach((part, idx) => {
        result.push({
          ...block,
          id: trimmedParts.length === 1 ? block.id : `${block.id}__p${idx}`,
          startHour: Math.round(part.start * 4) / 4,
          endHour: Math.round(part.end * 4) / 4,
        });
      });
    }
  }
  return result.sort((a, b) => (a.day !== b.day ? a.day - b.day : a.startHour - b.startHour));
}

export interface ResolvedClassSession {
  id: string;
  sourceId: string;
  cls: CourseClass;
  dateISO: string;
  startHour: number;
  endHour: number;
  isRecurring: boolean;
}

/**
 * Resolves recurring & one-time class sessions for a specific calendar dateISO.
 */
export function resolveClassSessionsForDate(
  classes: CourseClass[],
  overrides: CalendarOverrides,
  dateISO: string
): ResolvedClassSession[] {
  const weekday = getWeekdayFromISO(dateISO);
  const skipped = new Set(overrides.skippedRecurringIdsByDate[dateISO] ?? []);
  const classMap = new Map(classes.map((c) => [c.id, c]));
  const out: ResolvedClassSession[] = [];

  for (const cls of classes) {
    for (const ws of cls.weeklySessions) {
      if (ws.effectiveFromDateISO && dateISO < ws.effectiveFromDateISO) continue;
      if (ws.untilDateISO && dateISO > ws.untilDateISO) continue;
      if (ws.dayOfWeek === weekday && !skipped.has(ws.id)) {
        out.push({
          id: `${ws.id}__${dateISO}`,
          sourceId: ws.id,
          cls,
          dateISO,
          startHour: ws.startHour,
          endHour: ws.endHour,
          isRecurring: true,
        });
      }
    }
  }

  for (const otc of overrides.oneTimeClassSessions) {
    if (otc.dateISO === dateISO) {
      const cls = classMap.get(otc.classId);
      if (cls) {
        out.push({
          id: otc.id,
          sourceId: otc.id,
          cls,
          dateISO,
          startHour: otc.startHour,
          endHour: otc.endHour,
          isRecurring: false,
        });
      }
    }
  }

  return out;
}

/**
 * Finds the exact dateISO in [weekStartISO .. weekStartISO+6] matching a target weekday (0=Mon..6=Sun),
 * applying any single-week recurring HW override if present.
 */
export function resolveClassHwDeadlineForWeek(
  cls: CourseClass,
  weekStartISO: string,
  overrides: CalendarOverrides
): { dateISO: string; hour: number; isOverridden: boolean; skipped: boolean } | null {
  if (cls.defaultHwDueWeekday === null || cls.defaultHwDueWeekday === undefined) return null;
  const key = `${cls.id}_${weekStartISO}`;
  const ov = overrides.recurringHwOverrides[key];
  if (ov) {
    return {
      dateISO: ov.deadlineDateISO,
      hour: ov.deadlineHour,
      isOverridden: true,
      skipped: !!ov.skipped,
    };
  }
  const startWd = getWeekdayFromISO(weekStartISO);
  const offset = (cls.defaultHwDueWeekday - startWd + 7) % 7;
  return {
    dateISO: addDaysISO(weekStartISO, offset),
    hour: cls.defaultHwDueHour,
    isOverridden: false,
    skipped: false,
  };
}

/**
 * Resolves effective assignments for the active planning week:
 * - Applies `inheritClassHwDeadline` so homeworks inherit their class's global weekday due date
 *   (unless overridden for that specific week).
 * - Projects any ClassExamMilestone (Midterm / Final) whose dateISO falls inside the planning week!
 */
export function resolveEffectiveAssignmentsForWeek(
  assignments: Assignment[],
  classes: CourseClass[],
  overrides: CalendarOverrides,
  profile: StudentProfile
): Assignment[] {
  const weekStartISO = profile.planningStartDateISO;
  const weekEndISO = addDaysISO(weekStartISO, profile.horizonDays - 1);
  const classMap = new Map(classes.map((c) => [c.id, c]));

  const resolved: Assignment[] = assignments.map((a) => {
    if (a.type === 'homework' && a.inheritClassHwDeadline) {
      const cls = classMap.get(a.classId);
      if (cls) {
        const hwRule = resolveClassHwDeadlineForWeek(cls, weekStartISO, overrides);
        if (hwRule && !hwRule.skipped) {
          return {
            ...a,
            deadlineDateISO: hwRule.dateISO,
            deadlineHour: hwRule.hour,
          };
        }
      }
    }
    return a;
  });

  // Auto-include any class Exam milestone (Midterm / Final) falling inside this week if not already linked
  for (const cls of classes) {
    for (const ex of cls.exams) {
      if (ex.dateISO >= weekStartISO && ex.dateISO <= weekEndISO) {
        const alreadyInAssignments = resolved.some(
          (a) =>
            a.type === 'exam' &&
            a.classId === cls.id &&
            a.deadlineDateISO === ex.dateISO &&
            a.title.toLowerCase() === ex.title.toLowerCase()
        );
        if (!alreadyInAssignments) {
          resolved.push(examMilestoneToAssignment(cls, ex, resolved));
        }
      }
    }
  }

  return resolved;
}

export function examMilestoneToAssignment(
  cls: CourseClass,
  ex: ClassExamMilestone,
  existingAssignments: Assignment[]
): Assignment {
  const classHwIds = existingAssignments
    .filter((a) => a.classId === cls.id && a.type === 'homework')
    .map((a) => a.id);

  const peDur = 1.25;
  return {
    id: `exam-milestone-${ex.id}`,
    classId: cls.id,
    title: ex.title,
    type: 'exam',
    effortSize: 'l',
    minHours: ex.reviewEffortHours * 0.75 + ex.practiceExamCount * peDur * 0.85,
    likelyHours: ex.reviewEffortHours + ex.practiceExamCount * peDur,
    maxHours: ex.reviewEffortHours * 1.3 + ex.practiceExamCount * peDur * 1.15,
    deadlineDateISO: ex.dateISO,
    deadlineHour: ex.hour,
    difficultyOverride: null,
    splittable: true,
    minChunkHours: 1.0,
    memoryWeight: 1.0,
    remainingFraction: 1,
    presentationDates: [],
    examConfig: {
      reviewNotesAndHw: true,
      reviewEffortHours: ex.reviewEffortHours,
      practiceExamCount: ex.practiceExamCount,
      autoOptimizePracticeCount: ex.autoOptimizePracticeCount,
      practiceExamHours: peDur,
      linkedHomeworkIds: classHwIds,
    },
  };
}

export function formatHour(hourDecimal: number): string {
  const clamped = Math.max(0, Math.min(23.99, hourDecimal));
  const h = Math.floor(clamped);
  const m = Math.round((clamped - h) * 60);
  const hh = m === 60 ? h + 1 : h;
  const mm = m === 60 ? 0 : m;
  return `${String(hh % 24).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function hourToTimeString(hourDecimal: number): string {
  return formatHour(hourDecimal);
}

export function timeStringToHour(timeStr: string): number {
  const [hh, mm] = timeStr.split(':').map(Number);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return 12;
  return Math.max(0, Math.min(23.99, hh + mm / 60));
}

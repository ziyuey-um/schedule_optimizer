export type AssignmentType = 'homework' | 'exam' | 'presentation';

export type EffortSize = 'xs' | 's' | 'm' | 'l' | 'xl' | 'custom';

export type Chronotype = 'morning' | 'afternoon' | 'evening' | 'custom';

export type BlockRole =
  | 'core'
  | 'notes_review'
  | 'practice_exam'
  | 'spaced_review'
  | 'warmup';

export interface WeeklyClassSession {
  id: string;
  /** 0 = Mon .. 6 = Sun */
  dayOfWeek: number;
  startHour: number;
  endHour: number;
  /** Inclusive start date YYYY-MM-DD when editing "this & all future events" */
  effectiveFromDateISO?: string;
  /** Inclusive end date YYYY-MM-DD when splitting a recurring series */
  untilDateISO?: string;
}

export interface OneTimeClassSession {
  id: string;
  classId: string;
  dateISO: string;
  startHour: number;
  endHour: number;
}

export interface ClassExamMilestone {
  id: string;
  title: string; // e.g., "Midterm 1", "Midterm 2", "Final Exam"
  dateISO: string;
  hour: number;
  practiceExamCount: number;
  autoOptimizePracticeCount: boolean;
  reviewEffortHours: number;
}

export interface CourseClass {
  id: string;
  name: string;
  color: string;
  /** Ordered difficulty rank: 1 = easiest, N = hardest */
  difficultyRank: number;
  /** Recurring weekly class schedule */
  weeklySessions: WeeklyClassSession[];
  /** Internal FSRS topic retention strength in days */
  longTermStabilityDays: number;
  /** Multiple exams per class (Midterms + Final) */
  exams: ClassExamMilestone[];
  /** Global weekly homework due weekday (0=Mon..6=Sun), or null if none */
  defaultHwDueWeekday: number | null;
  /** Default weekly homework due clock hour */
  defaultHwDueHour: number;
}

export interface PresentationCandidateDate {
  id: string;
  dateISO: string;
  hour: number;
  weight: number;
}

export interface ExamStudyConfig {
  reviewNotesAndHw: boolean;
  reviewEffortHours: number;
  /** Total practice exams provided by the class */
  practiceExamCount: number;
  /** Toggle: let optimizer pick optimal k* <= practiceExamCount using diminishing returns */
  autoOptimizePracticeCount: boolean;
  practiceExamHours: number;
  linkedHomeworkIds: string[];
}

export interface Assignment {
  id: string;
  classId: string;
  title: string;
  type: AssignmentType;
  effortSize: EffortSize;
  minHours: number;
  likelyHours: number;
  maxHours: number;
  deadlineDateISO: string;
  deadlineHour: number;
  /** If true on a homework, inherits class's defaultHwDueWeekday & defaultHwDueHour for the active week */
  inheritClassHwDeadline?: boolean;
  /** Optional per-assignment difficulty override (1..5); null = inherit class difficulty */
  difficultyOverride: number | null;
  splittable: boolean;
  minChunkHours: number;
  memoryWeight: number;
  completed?: boolean;
  remainingFraction?: number;
  presentationDates: PresentationCandidateDate[];
  examConfig?: ExamStudyConfig;
}

export interface RecurringStudyBlock {
  id: string;
  /** 0 = Mon .. 6 = Sun */
  dayOfWeek: number;
  startHour: number;
  endHour: number;
  label?: string;
  /** Inclusive start date YYYY-MM-DD when editing "this & all future events" */
  effectiveFromDateISO?: string;
  /** Inclusive end date YYYY-MM-DD when splitting a recurring series */
  untilDateISO?: string;
}

export interface OneTimeStudyBlock {
  id: string;
  dateISO: string;
  startHour: number;
  endHour: number;
  label?: string;
}

export interface StudyBlock {
  id: string;
  /** Day offset 0..horizonDays-1 from active week start */
  day: number;
  dateISO: string;
  startHour: number;
  endHour: number;
  isRecurring: boolean;
  sourceId: string;
  label?: string;
}

export interface RecurringHwWeekOverride {
  deadlineDateISO: string;
  deadlineHour: number;
  skipped?: boolean;
  title?: string;
}

export interface CalendarOverrides {
  /** Exact dateISO -> list of recurring studyBlock/classSession IDs skipped on that single date */
  skippedRecurringIdsByDate: Record<string, string[]>;
  /** Exact dateISO -> one-time study blocks added only for that date */
  oneTimeStudyBlocks: OneTimeStudyBlock[];
  /** Exact dateISO -> one-time class sessions added only for that date */
  oneTimeClassSessions: OneTimeClassSession[];
  /** Key `${classId}_${weekStartISO}` -> single-week deadline override for recurring HW */
  recurringHwOverrides: Record<string, RecurringHwWeekOverride>;
}

export interface ObjectiveWeights {
  consolidation: number;
  warmup: number;
  totalTime: number;
}

export interface StudentProfile {
  /** Today's real date YYYY-MM-DD */
  todayDateISO: string;
  /** Start date of the 7-day window currently targeted for scheduling (todayDateISO) */
  planningStartDateISO: string;
  horizonDays: number;
  sleepStartHour: number;
  sleepEndHour: number;
  /** Clock hour (decimal, default 18.75 = 6:45 PM) from which overtime crunch study begins */
  overtimeStartHour: number;
  chronotype: Chronotype;
  peakStartHour: number;
  peakEndHour: number;
  forgettingDecayW: number;
  switchCostMinutes: number;
  weights: ObjectiveWeights;
}

export interface TaskBlock {
  id: string;
  assignmentId: string;
  classId: string;
  title: string;
  type: AssignmentType;
  role: BlockRole;
  nominalHours: number;
  minHours: number;
  maxHours: number;
  difficultyNorm: number;
  difficultyLabel: string;
  preferUninterrupted: boolean;
  phaseOrder: number;
  hardDeadlineDays: number;
  sequenceHint: number;
  practiceAttemptIndex?: number;
}

export interface ScheduledTaskBlock {
  block: TaskBlock;
  studyBlockId: string;
  day: number;
  startHour: number;
  endHour: number;
  effectiveHours: number;
  completedNominalHours: number;
  pausedAtBlockEnd: boolean;
  isLateNightOvertime: boolean;
  segmentIndex: number;
  segmentTotal: number;
  switchCostHours: number;
  circadianEfficiency: number;
  fatigueMultiplier: number;
  rationale: string;
}

export interface ReviewDayHint {
  day: number;
  dateISO: string;
  startHour: number;
  label: string;
  role: BlockRole;
  isScheduledBlock: boolean;
}

export interface AssignmentOutcome {
  assignmentId: string;
  title: string;
  className: string;
  classColor: string;
  type: AssignmentType;
  difficultyNorm: number;
  difficultyLabel: string;
  likelyHours: number;
  maxHours: number;
  effectiveWorkHours: number;
  overtimeCrunchHours: number;
  retrievabilityAtTarget: number;
  consolidationScore: number;
  sleepCrossings: number;
  updatedStabilityDays: number;
  longTermSemesterRetention: number;
  chosenPracticeExamCount?: number;
  availablePracticeExamCount?: number;
  expectedWarmupHours: number;
  worstCaseWarmupHours: number;
  reviewDays: ReviewDayHint[];
  presentationBreakdown: Array<{
    day: number;
    dateISO: string;
    hour: number;
    probability: number;
    warmupHours: number;
    retrievability: number;
  }>;
  meetsDeadline: boolean;
  completionTimeDays: number;
  deadlineTimeDays: number;
}

export interface DailyLoadSummary {
  day: number;
  availableHours: number;
  scheduledEffectiveHours: number;
  scheduledNominalHours: number;
  overtimeHours: number;
  highLoadHours: number;
  peakFatigueMultiplier: number;
}

export interface ScheduleMetrics {
  weightedConsolidationScore: number;
  totalExpectedWarmupHours: number;
  totalWorstCaseWarmupHours: number;
  totalEffectiveWorkHours: number;
  totalOvertimeCrunchHours: number;
  totalSwitchCostHours: number;
  totalCompletionHours: number;
  longTermSemesterScore: number;
  compositeObjective: number;
}

export interface ScheduleResult {
  feasible: boolean;
  infeasibilityReasons: string[];
  orderedBlocks: ScheduledTaskBlock[];
  assignmentOutcomes: AssignmentOutcome[];
  dailyLoads: DailyLoadSummary[];
  metrics: ScheduleMetrics;
  baselineComparison: {
    edfMetrics: ScheduleMetrics;
    consolidationGainPct: number;
    warmupSavedHours: number;
    totalTimeSavedHours: number;
  } | null;
}

export interface AppState {
  classes: CourseClass[];
  assignments: Assignment[];
  recurringStudyBlocks: RecurringStudyBlock[];
  calendarOverrides: CalendarOverrides;
  profile: StudentProfile;
}

import { AppState } from '../types/scheduler';
import {
  addDaysISO,
  generateRecurringStudyBlocks,
  getTodayISO,
  getWeekdayFromISO,
} from '../engine/studyBlockGenerator';

export function createDefaultPreset(baseDateISO = getTodayISO()): AppState {
  // Work plan calculates and displays 7 days starting from (including) Today
  const planningStartDateISO = baseDateISO;

  const profile: AppState['profile'] = {
    todayDateISO: baseDateISO,
    planningStartDateISO,
    horizonDays: 7,
    sleepStartHour: 23.5,
    sleepEndHour: 7.5,
    overtimeStartHour: 18.75, // 6:45 PM night break / overtime start
    chronotype: 'morning',
    peakStartHour: 8.5,
    peakEndHour: 12.5,
    forgettingDecayW: 0.5,
    switchCostMinutes: 15,
    weights: {
      consolidation: 0.45,
      warmup: 0.3,
      totalTime: 0.25,
    },
  };

  const baseWd = getWeekdayFromISO(baseDateISO);
  const algoHwWd = (baseWd + 2) % 7;
  const neuroHwWd = (baseWd + 3) % 7;
  const econHwWd = (baseWd + 5) % 7;

  const classes: AppState['classes'] = [
    {
      id: 'cls-algo',
      name: 'Algorithms & Complexity',
      color: '#6366f1',
      difficultyRank: 5,
      longTermStabilityDays: 2.2,
      defaultHwDueWeekday: algoHwWd,
      defaultHwDueHour: 23.98,
      exams: [
        {
          id: 'ex-algo-mt1',
          title: 'Algorithms Midterm 1',
          dateISO: addDaysISO(planningStartDateISO, 4), // Fri
          hour: 10,
          practiceExamCount: 4,
          autoOptimizePracticeCount: true,
          reviewEffortHours: 2.0,
        },
        {
          id: 'ex-algo-final',
          title: 'Algorithms Final Exam',
          dateISO: addDaysISO(planningStartDateISO, 21),
          hour: 9,
          practiceExamCount: 3,
          autoOptimizePracticeCount: true,
          reviewEffortHours: 3.5,
        },
      ],
      weeklySessions: [
        { id: 'ws-1', dayOfWeek: 0, startHour: 10, endHour: 11.5 },
        { id: 'ws-2', dayOfWeek: 2, startHour: 10, endHour: 11.5 },
        { id: 'ws-3', dayOfWeek: 4, startHour: 10, endHour: 11.5 },
      ],
    },
    {
      id: 'cls-neuro',
      name: 'Cognitive Neuroscience',
      color: '#10b981',
      difficultyRank: 4,
      longTermStabilityDays: 2.8,
      defaultHwDueWeekday: neuroHwWd,
      defaultHwDueHour: 23.98,
      exams: [
        {
          id: 'ex-neuro-mt1',
          title: 'Neuro Midterm',
          dateISO: addDaysISO(planningStartDateISO, 14),
          hour: 13.5,
          practiceExamCount: 2,
          autoOptimizePracticeCount: true,
          reviewEffortHours: 2.0,
        },
        {
          id: 'ex-neuro-final',
          title: 'Neuro Final Exam',
          dateISO: addDaysISO(planningStartDateISO, 28),
          hour: 14,
          practiceExamCount: 2,
          autoOptimizePracticeCount: true,
          reviewEffortHours: 3.0,
        },
      ],
      weeklySessions: [
        { id: 'ws-4', dayOfWeek: 1, startHour: 13.5, endHour: 15 },
        { id: 'ws-5', dayOfWeek: 3, startHour: 13.5, endHour: 15 },
      ],
    },
    {
      id: 'cls-econ',
      name: 'Econometrics',
      color: '#f59e0b',
      difficultyRank: 3,
      longTermStabilityDays: 3.1,
      defaultHwDueWeekday: econHwWd,
      defaultHwDueHour: 23.98,
      exams: [
        {
          id: 'ex-econ-final',
          title: 'Econometrics Final',
          dateISO: addDaysISO(planningStartDateISO, 25),
          hour: 10,
          practiceExamCount: 2,
          autoOptimizePracticeCount: true,
          reviewEffortHours: 2.5,
        },
      ],
      weeklySessions: [
        { id: 'ws-6', dayOfWeek: 0, startHour: 14, endHour: 15.5 },
        { id: 'ws-7', dayOfWeek: 2, startHour: 14, endHour: 15.5 },
      ],
    },
    {
      id: 'cls-comm',
      name: 'Technical Communication',
      color: '#ec4899',
      difficultyRank: 2,
      longTermStabilityDays: 3.4,
      defaultHwDueWeekday: null,
      defaultHwDueHour: 23.98,
      exams: [],
      weeklySessions: [
        { id: 'ws-8', dayOfWeek: 1, startHour: 10, endHour: 11.5 },
        { id: 'ws-9', dayOfWeek: 3, startHour: 10, endHour: 11.5 },
      ],
    },
  ];

  const day2ISO = addDaysISO(planningStartDateISO, 2);
  const day3ISO = addDaysISO(planningStartDateISO, 3);
  const day5ISO = addDaysISO(planningStartDateISO, 5);
  const day6ISO = addDaysISO(planningStartDateISO, 6);

  const assignments: AppState['assignments'] = [
    {
      id: 'asg-2',
      classId: 'cls-algo',
      title: 'Problem Set 5: Network Flows',
      type: 'homework',
      effortSize: 'm',
      minHours: 1.5,
      likelyHours: 2.25,
      maxHours: 3.25,
      deadlineDateISO: day2ISO,
      deadlineHour: 23.98,
      inheritClassHwDeadline: true,
      difficultyOverride: null,
      splittable: false,
      minChunkHours: 2.25,
      memoryWeight: 0.35,
      remainingFraction: 1,
      presentationDates: [],
    },
    {
      id: 'asg-3',
      classId: 'cls-comm',
      title: 'Research Pitch Presentation',
      type: 'presentation',
      effortSize: 'm',
      minHours: 1.5,
      likelyHours: 2.25,
      maxHours: 3.25,
      deadlineDateISO: day2ISO,
      deadlineHour: 23.98,
      difficultyOverride: null,
      splittable: true,
      minChunkHours: 0.5,
      memoryWeight: 0.85,
      remainingFraction: 1,
      presentationDates: [
        { id: 'pd-1', dateISO: day3ISO, hour: 10, weight: 0.34 },
        { id: 'pd-2', dateISO: day5ISO, hour: 10, weight: 0.33 },
        { id: 'pd-3', dateISO: day6ISO, hour: 14, weight: 0.33 },
      ],
    },
    {
      id: 'asg-4',
      classId: 'cls-neuro',
      title: 'Lab Report: Memory Consolidation',
      type: 'homework',
      effortSize: 's',
      minHours: 1.25,
      likelyHours: 1.75,
      maxHours: 2.5,
      deadlineDateISO: day3ISO,
      deadlineHour: 23.98,
      inheritClassHwDeadline: true,
      difficultyOverride: null,
      splittable: false,
      minChunkHours: 1.75,
      memoryWeight: 0.3,
      remainingFraction: 1,
      presentationDates: [],
    },
    {
      id: 'asg-5',
      classId: 'cls-econ',
      title: 'Regression Problem Set 4',
      type: 'homework',
      effortSize: 'm',
      minHours: 1.5,
      likelyHours: 2.0,
      maxHours: 3.0,
      deadlineDateISO: day5ISO,
      deadlineHour: 23.98,
      inheritClassHwDeadline: true,
      difficultyOverride: null,
      splittable: false,
      minChunkHours: 2.0,
      memoryWeight: 0.25,
      remainingFraction: 1,
      presentationDates: [],
    },
  ];

  const recurringStudyBlocks = generateRecurringStudyBlocks(classes, profile);

  return {
    classes,
    assignments,
    recurringStudyBlocks,
    calendarOverrides: {
      skippedRecurringIdsByDate: {},
      oneTimeStudyBlocks: [],
      oneTimeClassSessions: [],
      recurringHwOverrides: {},
    },
    profile,
  };
}

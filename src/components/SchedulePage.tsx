import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Clock,
  Copy,
  Eraser,
  FilePlus2,
  FileText,
  Flag,
  GraduationCap,
  Mic,
  Palette,
  Plus,
  RefreshCw,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppState,
  Assignment,
  CalendarOverrides,
  Chronotype,
  CourseClass,
  EffortSize,
  RecurringStudyBlock,
  StudentProfile,
} from '../types/scheduler';
import { EFFORT_PRESETS, getChronotypePresetHours } from '../engine/cognitiveCurves';
import {
  WEEKDAY_NAMES,
  addDaysISO,
  formatHour,
  formatShortDate,
  getClassDefaultHour,
  getDayLabel,
  getMondayOfWeekISO,
  getTodayISO,
  getWeekdayFromISO,
  intervalsOverlap,
  resolveClassHwDeadlineForWeek,
  resolveClassSessionsForDate,
  resolveStudyBlocksForWeek,
} from '../engine/studyBlockGenerator';
import { InfoTip } from './InfoTip';
import { QuickDatePicker, QuickTimePicker } from './DateTimeQuickPicker';

interface SchedulePageProps {
  classes: CourseClass[];
  assignments: Assignment[];
  recurringStudyBlocks: RecurringStudyBlock[];
  calendarOverrides: CalendarOverrides;
  profile: StudentProfile;
  onChangeClasses: (next: CourseClass[]) => void;
  onChangeAssignments: (next: Assignment[]) => void;
  onChangeRecurringStudyBlocks: (next: RecurringStudyBlock[]) => void;
  onChangeCalendarOverrides: (next: CalendarOverrides) => void;
  onChangeProfile: (next: StudentProfile) => void;
  onUpdateState: (updater: (prev: AppState) => AppState) => void;
  onSyncStudyBlocks: () => void;
  onClearStudyBlocks: () => void;
  onNewBlankCalendar: () => void;
  onGoToAssignments: () => void;
}

const PX_PER_HOUR = 46;
const PALETTE = [
  '#6366f1',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#06b6d4',
  '#8b5cf6',
  '#f97316',
  '#ef4444',
];

const DIFFICULTY_LEVELS = [
  { level: 1, short: '1', label: 'Very Easy', color: '#10b981' },
  { level: 2, short: '2', label: 'Easy', color: '#06b6d4' },
  { level: 3, short: '3', label: 'Moderate', color: '#f59e0b' },
  { level: 4, short: '4', label: 'Hard', color: '#f97316' },
  { level: 5, short: '5', label: 'Hardest', color: '#ef4444' },
];

type EventKind = 'study' | 'class' | 'exam' | 'presentation' | 'homework';
type RecurringApplyMode = 'this_only' | 'all_future';

interface EventModalDraft {
  mode: 'create' | 'edit';
  origKind?: EventKind;
  origId?: string;
  origSourceId?: string;
  origClassId?: string;
  origDateISO: string;
  origIsRecurring: boolean;
  kind: EventKind;
  scope: 'recurring' | 'one_time';
  recurringApplyMode: RecurringApplyMode;
  dateISO: string;
  startHour: number;
  endHour: number;
  classId: string;
  newClassName: string;
  title: string;
  practiceExamCount: number;
  autoOptimizePracticeCount: boolean;
  effortSize: Exclude<EffortSize, 'custom'>;
  splittable: boolean;
}

interface ClipboardEventPayload {
  kind: EventKind;
  scope: 'recurring' | 'one_time';
  durationHours: number;
  classId: string;
  title: string;
  practiceExamCount: number;
  autoOptimizePracticeCount: boolean;
  effortSize: Exclude<EffortSize, 'custom'>;
  splittable: boolean;
}

type DragState =
  | {
      kind: 'create';
      day: number;
      anchorHour: number;
      currentHour: number;
    }
  | {
      kind: 'move-study';
      id: string;
      sourceId: string;
      isRecurring: boolean;
      origDateISO: string;
      day: number;
      startHour: number;
      duration: number;
      offsetHours: number;
      startX: number;
      startY: number;
      moved: boolean;
    }
  | {
      kind: 'resize-study';
      id: string;
      sourceId: string;
      isRecurring: boolean;
      dateISO: string;
      day: number;
      startHour: number;
      endHour: number;
      moved: boolean;
    }
  | {
      kind: 'move-class';
      classId: string;
      sessionId: string;
      sourceId: string;
      isRecurring: boolean;
      origDateISO: string;
      day: number;
      startHour: number;
      duration: number;
      offsetHours: number;
      startX: number;
      startY: number;
      moved: boolean;
    }
  | {
      kind: 'resize-class';
      classId: string;
      sessionId: string;
      sourceId: string;
      isRecurring: boolean;
      dateISO: string;
      day: number;
      startHour: number;
      endHour: number;
      moved: boolean;
    };

type SelectedItem =
  | { kind: 'study'; id: string; sourceId: string; isRecurring: boolean; dateISO: string }
  | {
      kind: 'class';
      classId: string;
      sessionId: string;
      sourceId: string;
      isRecurring: boolean;
      dateISO: string;
    }
  | { kind: 'exam'; classId: string; examId: string; dateISO: string }
  | { kind: 'presentation'; assignmentId: string; dateISO: string }
  | { kind: 'homework'; assignmentId: string; dateISO: string }
  | { kind: 'hw-rule'; classId: string; dateISO: string }
  | null;

type ContextMenuState =
  | {
      kind: 'event';
      x: number;
      y: number;
      item: NonNullable<SelectedItem>;
    }
  | {
      kind: 'slot';
      x: number;
      y: number;
      dateISO: string;
      hour: number;
    }
  | null;

function snapQuarter(h: number): number {
  return Math.round(h * 4) / 4;
}

export const SchedulePage: React.FC<SchedulePageProps> = ({
  classes,
  assignments,
  recurringStudyBlocks,
  calendarOverrides,
  profile,
  onChangeClasses,
  onChangeAssignments,
  onChangeRecurringStudyBlocks,
  onChangeCalendarOverrides,
  onChangeProfile,
  onUpdateState,
  onSyncStudyBlocks,
  onClearStudyBlocks,
  onNewBlankCalendar,
  onGoToAssignments,
}) => {
  const thisWeekMondayISO = getMondayOfWeekISO(profile.todayDateISO);
  const [viewWeekStartISO, setViewWeekStartISO] = useState<string>(thisWeekMondayISO);
  const [editScope, setEditScope] = useState<'recurring' | 'one_time'>('recurring');
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id ?? '');
  const [drag, setDrag] = useState<DragState | null>(null);
  const [selectedItem, setSelectedItem] = useState<SelectedItem>(null);
  const [lastSlotAnchor, setLastSlotAnchor] = useState<{ dateISO: string; hour: number }>({
    dateISO: profile.todayDateISO,
    hour: 14,
  });
  const [eventModal, setEventModal] = useState<EventModalDraft | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<NonNullable<SelectedItem> | null>(
    null
  );
  const [clipboard, setClipboard] = useState<ClipboardEventPayload | null>(null);
  const [hwRuleModalClassId, setHwRuleModalClassId] = useState<string | null>(null);
  const [newClassName, setNewClassName] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);

  const dayRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [openColorClassId, setOpenColorClassId] = useState<string | null>(null);

  useEffect(() => {
    setViewWeekStartISO(getMondayOfWeekISO(profile.todayDateISO));
  }, [profile.todayDateISO]);

  const minHour = Math.max(5, Math.floor(Math.min(profile.sleepEndHour - 0.5, 7)));
  const maxHour = 24;
  const totalHours = maxHour - minHour;
  const canvasHeight = totalHours * PX_PER_HOUR;

  const toTop = (hour: number) => Math.max(0, (hour - minHour) * PX_PER_HOUR);
  const toHeight = (start: number, end: number) =>
    Math.max(18, (Math.min(maxHour, end) - Math.max(minHour, start)) * PX_PER_HOUR);

  const activeClassId = classes.some((c) => c.id === selectedClassId)
    ? selectedClassId
    : classes[0]?.id ?? '';

  const viewStudyBlocks = useMemo(
    () =>
      resolveStudyBlocksForWeek(
        recurringStudyBlocks,
        calendarOverrides,
        viewWeekStartISO,
        profile.horizonDays,
        classes
      ),
    [recurringStudyBlocks, calendarOverrides, viewWeekStartISO, profile.horizonDays, classes]
  );

  const jumpToWeek = (targetDateISO: string) => {
    const monday = getMondayOfWeekISO(targetDateISO);
    setViewWeekStartISO(monday);
    setSelectedItem(null);
    setEventModal(null);
    setEditScope(monday === thisWeekMondayISO ? 'recurring' : 'one_time');
  };

  interface ClassConflict {
    className: string;
    startHour: number;
    endHour: number;
  }

  const hasClassConflict = useCallback(
    (
      dateISO: string,
      startHour: number,
      endHour: number,
      ignoreClassSourceId?: string
    ): ClassConflict | null => {
      const daySess = resolveClassSessionsForDate(classes, calendarOverrides, dateISO);
      for (const s of daySess) {
        if (ignoreClassSourceId && s.sourceId === ignoreClassSourceId) continue;
        if (intervalsOverlap(startHour, endHour, s.startHour, s.endHour)) {
          return { className: s.cls.name, startHour: s.startHour, endHour: s.endHour };
        }
      }
      return null;
    },
    [classes, calendarOverrides]
  );

  const pointerToHour = useCallback(
    (clientY: number, dayEl: HTMLDivElement | null): number => {
      if (!dayEl) return minHour;
      const rect = dayEl.getBoundingClientRect();
      const relY = Math.max(0, Math.min(canvasHeight, clientY - rect.top));
      return snapQuarter(minHour + relY / PX_PER_HOUR);
    },
    [canvasHeight, minHour]
  );

  const pointerToDay = useCallback(
    (clientX: number, fallbackDay: number): number => {
      for (let d = 0; d < profile.horizonDays; d++) {
        const el = dayRefs.current[d];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (clientX >= rect.left && clientX <= rect.right) {
          return d;
        }
      }
      return fallbackDay;
    },
    [profile.horizonDays]
  );

  const skipRecurringOnDate = useCallback(
    (dateISO: string, sourceId: string) => {
      const prevList = calendarOverrides.skippedRecurringIdsByDate[dateISO] ?? [];
      if (prevList.includes(sourceId)) return;
      onChangeCalendarOverrides({
        ...calendarOverrides,
        skippedRecurringIdsByDate: {
          ...calendarOverrides.skippedRecurringIdsByDate,
          [dateISO]: [...prevList, sourceId],
        },
      });
    },
    [calendarOverrides, onChangeCalendarOverrides]
  );

  const buildPayloadFromSelected = useCallback((): ClipboardEventPayload | null => {
    if (!selectedItem) return null;
    if (selectedItem.kind === 'study') {
      const sb = viewStudyBlocks.find((x) => x.id === selectedItem.id);
      if (!sb) return null;
      return {
        kind: 'study',
        scope: sb.isRecurring ? 'recurring' : 'one_time',
        durationHours: Math.max(0.5, sb.endHour - sb.startHour),
        classId: activeClassId,
        title: sb.label ?? 'Study Session',
        practiceExamCount: 2,
        autoOptimizePracticeCount: true,
        effortSize: 'm',
        splittable: true,
      };
    }
    if (selectedItem.kind === 'class') {
      const sess = resolveClassSessionsForDate(classes, calendarOverrides, selectedItem.dateISO).find(
        (s) => s.id === selectedItem.sessionId
      );
      if (!sess) return null;
      return {
        kind: 'class',
        scope: sess.isRecurring ? 'recurring' : 'one_time',
        durationHours: Math.max(0.5, sess.endHour - sess.startHour),
        classId: sess.cls.id,
        title: sess.cls.name,
        practiceExamCount: 2,
        autoOptimizePracticeCount: true,
        effortSize: 'm',
        splittable: true,
      };
    }
    if (selectedItem.kind === 'exam') {
      const cls = classes.find((c) => c.id === selectedItem.classId);
      const ex = cls?.exams.find((e) => e.id === selectedItem.examId);
      if (!cls || !ex) return null;
      return {
        kind: 'exam',
        scope: 'one_time',
        durationHours: 1.5,
        classId: cls.id,
        title: `${ex.title} (Copy)`,
        practiceExamCount: ex.practiceExamCount,
        autoOptimizePracticeCount: ex.autoOptimizePracticeCount,
        effortSize: 'l',
        splittable: true,
      };
    }
    if (selectedItem.kind === 'presentation' || selectedItem.kind === 'homework') {
      const a = assignments.find((x) => x.id === selectedItem.assignmentId);
      if (!a) return null;
      return {
        kind: a.type,
        scope: 'one_time',
        durationHours: 1.0,
        classId: a.classId,
        title: `${a.title} (Copy)`,
        practiceExamCount: 2,
        autoOptimizePracticeCount: true,
        effortSize: a.effortSize === 'custom' ? 'm' : a.effortSize,
        splittable: a.splittable,
      };
    }
    return null;
  }, [selectedItem, viewStudyBlocks, activeClassId, classes, calendarOverrides, assignments]);

  const openEditModalForSelected = useCallback(
    (item: SelectedItem) => {
      if (!item) return;
      if (item.kind === 'hw-rule') {
        setHwRuleModalClassId(item.classId);
        return;
      }
      if (item.kind === 'study') {
        const sb = viewStudyBlocks.find((x) => x.id === item.id);
        if (!sb) return;
        setEventModal({
          mode: 'edit',
          origKind: 'study',
          origId: sb.id,
          origSourceId: sb.sourceId,
          origDateISO: sb.dateISO,
          origIsRecurring: sb.isRecurring,
          kind: 'study',
          scope: sb.isRecurring ? 'recurring' : 'one_time',
          recurringApplyMode: 'this_only',
          dateISO: sb.dateISO,
          startHour: sb.startHour,
          endHour: sb.endHour,
          classId: activeClassId,
          newClassName: '',
          title: sb.label ?? 'Study Block',
          practiceExamCount: 2,
          autoOptimizePracticeCount: true,
          effortSize: 'm',
          splittable: false,
        });
      } else if (item.kind === 'class') {
        const sess = resolveClassSessionsForDate(classes, calendarOverrides, item.dateISO).find(
          (s) => s.id === item.sessionId
        );
        if (!sess) return;
        setEventModal({
          mode: 'edit',
          origKind: 'class',
          origId: sess.id,
          origSourceId: sess.sourceId,
          origClassId: sess.cls.id,
          origDateISO: sess.dateISO,
          origIsRecurring: sess.isRecurring,
          kind: 'class',
          scope: sess.isRecurring ? 'recurring' : 'one_time',
          recurringApplyMode: 'this_only',
          dateISO: sess.dateISO,
          startHour: sess.startHour,
          endHour: sess.endHour,
          classId: sess.cls.id,
          newClassName: '',
          title: sess.cls.name,
          practiceExamCount: 2,
          autoOptimizePracticeCount: true,
          effortSize: 'm',
          splittable: false,
        });
      } else if (item.kind === 'exam') {
        const cls = classes.find((c) => c.id === item.classId);
        const ex = cls?.exams.find((e) => e.id === item.examId);
        if (!cls || !ex) return;
        setEventModal({
          mode: 'edit',
          origKind: 'exam',
          origId: ex.id,
          origSourceId: ex.id,
          origClassId: cls.id,
          origDateISO: ex.dateISO,
          origIsRecurring: false,
          kind: 'exam',
          scope: 'one_time',
          recurringApplyMode: 'this_only',
          dateISO: ex.dateISO,
          startHour: ex.hour,
          endHour: Math.min(23.75, ex.hour + 1.5),
          classId: cls.id,
          newClassName: '',
          title: ex.title,
          practiceExamCount: ex.practiceExamCount,
          autoOptimizePracticeCount: ex.autoOptimizePracticeCount,
          effortSize: 'l',
          splittable: true,
        });
      } else if (item.kind === 'presentation' || item.kind === 'homework') {
        const a = assignments.find((x) => x.id === item.assignmentId);
        if (!a) return;
        const startHr =
          a.type === 'presentation'
            ? a.presentationDates.find((pd) => pd.dateISO === item.dateISO)?.hour ?? a.deadlineHour
            : Math.max(8, Math.min(22, a.deadlineHour - 1));
        setEventModal({
          mode: 'edit',
          origKind: a.type,
          origId: a.id,
          origSourceId: a.id,
          origClassId: a.classId,
          origDateISO: item.dateISO,
          origIsRecurring: false,
          kind: a.type,
          scope: 'one_time',
          recurringApplyMode: 'this_only',
          dateISO: item.dateISO,
          startHour: Math.min(23.5, Math.max(6, startHr)),
          endHour: Math.min(23.75, Math.max(7, startHr + 1)),
          classId: a.classId,
          newClassName: '',
          title: a.title,
          practiceExamCount: a.examConfig?.practiceExamCount ?? 2,
          autoOptimizePracticeCount: a.examConfig?.autoOptimizePracticeCount ?? true,
          effortSize: a.effortSize === 'custom' ? 'm' : a.effortSize,
          splittable: a.splittable,
        });
      }
    },
    [viewStudyBlocks, activeClassId, classes, calendarOverrides, assignments]
  );

  const pasteClipboardAt = useCallback(
    (payload: ClipboardEventPayload, targetDateISO: string, targetStartHour: number) => {
      const endHour = Math.min(23.75, targetStartHour + payload.durationHours);
      const weekday = getWeekdayFromISO(targetDateISO);

      if (payload.kind === 'study') {
        const conflict = hasClassConflict(targetDateISO, targetStartHour, endHour);
        if (conflict) {
          setNoticeBanner(
            `Cannot paste Study Block into ${conflict.className} (${formatHour(
              conflict.startHour
            )}–${formatHour(conflict.endHour)}). Select an open slot.`
          );
          return;
        }
        setNoticeBanner(null);
        if (payload.scope === 'recurring') {
          onChangeRecurringStudyBlocks([
            ...recurringStudyBlocks,
            {
              id: `rsb-${Date.now()}`,
              dayOfWeek: weekday,
              startHour: targetStartHour,
              endHour,
              label: payload.title || 'Weekly Study',
            },
          ]);
        } else {
          onChangeCalendarOverrides({
            ...calendarOverrides,
            oneTimeStudyBlocks: [
              ...calendarOverrides.oneTimeStudyBlocks,
              {
                id: `ots-${Date.now()}`,
                dateISO: targetDateISO,
                startHour: targetStartHour,
                endHour,
                label: payload.title || 'Pasted Study',
              },
            ],
          });
        }
      } else if (payload.kind === 'class') {
        const clsId = classes.some((c) => c.id === payload.classId)
          ? payload.classId
          : activeClassId;
        if (!clsId) return;
        if (payload.scope === 'recurring') {
          onChangeClasses(
            classes.map((c) =>
              c.id === clsId
                ? {
                    ...c,
                    weeklySessions: [
                      ...c.weeklySessions,
                      {
                        id: `ws-${Date.now()}`,
                        dayOfWeek: weekday,
                        startHour: targetStartHour,
                        endHour,
                      },
                    ],
                  }
                : c
            )
          );
        } else {
          onChangeCalendarOverrides({
            ...calendarOverrides,
            oneTimeClassSessions: [
              ...calendarOverrides.oneTimeClassSessions,
              {
                id: `otc-${Date.now()}`,
                classId: clsId,
                dateISO: targetDateISO,
                startHour: targetStartHour,
                endHour,
              },
            ],
          });
        }
      } else if (payload.kind === 'exam') {
        const clsId = classes.some((c) => c.id === payload.classId)
          ? payload.classId
          : activeClassId;
        if (!clsId) return;
        onChangeClasses(
          classes.map((c) =>
            c.id === clsId
              ? {
                  ...c,
                  exams: [
                    ...c.exams,
                    {
                      id: `ex-${Date.now()}`,
                      title: payload.title || `${c.name} Exam`,
                      dateISO: targetDateISO,
                      hour: targetStartHour,
                      practiceExamCount: payload.practiceExamCount,
                      autoOptimizePracticeCount: payload.autoOptimizePracticeCount,
                      reviewEffortHours: 2.0,
                    },
                  ],
                }
              : c
          )
        );
      } else {
        const clsId = classes.some((c) => c.id === payload.classId)
          ? payload.classId
          : activeClassId;
        if (!clsId) return;
        const preset = EFFORT_PRESETS[payload.effortSize];
        const newAsg: Assignment = {
          id: `asg-${Date.now()}`,
          classId: clsId,
          title: payload.title || (payload.kind === 'presentation' ? 'Presentation' : 'Homework'),
          type: payload.kind,
          effortSize: payload.effortSize,
          minHours: preset.minHours,
          likelyHours: preset.likelyHours,
          maxHours: preset.maxHours,
          deadlineDateISO: targetDateISO,
          deadlineHour: payload.kind === 'presentation' ? targetStartHour : 23.98,
          difficultyOverride: null,
          splittable: payload.splittable,
          minChunkHours: payload.splittable ? 1.0 : preset.likelyHours,
          memoryWeight: payload.kind === 'presentation' ? 0.85 : 0.3,
          remainingFraction: 1,
          presentationDates:
            payload.kind === 'presentation'
              ? [
                  {
                    id: `pd-${Date.now()}`,
                    dateISO: targetDateISO,
                    hour: targetStartHour,
                    weight: 1,
                  },
                ]
              : [],
        };
        onChangeAssignments([...assignments, newAsg]);
      }

      setNoticeBanner(
        `Pasted "${payload.title}" onto ${formatShortDate(targetDateISO, profile.todayDateISO)} at ${formatHour(
          targetStartHour
        )}.`
      );
    },
    [
      hasClassConflict,
      recurringStudyBlocks,
      calendarOverrides,
      classes,
      activeClassId,
      assignments,
      profile.todayDateISO,
      onChangeRecurringStudyBlocks,
      onChangeCalendarOverrides,
      onChangeClasses,
      onChangeAssignments,
    ]
  );

  // Delete currently selected item
  const deleteSelectedItem = useCallback(
    (forceApplyMode?: RecurringApplyMode) => {
      if (!selectedItem) return;
      if (selectedItem.kind === 'study') {
        const blk = viewStudyBlocks.find((s) => s.id === selectedItem.id);
        if (!blk) return;
        const mode: RecurringApplyMode =
          forceApplyMode ??
          (editScope === 'one_time' || viewWeekStartISO !== thisWeekMondayISO
            ? 'this_only'
            : 'all_future');

        if (!blk.isRecurring) {
          onChangeCalendarOverrides({
            ...calendarOverrides,
            oneTimeStudyBlocks: calendarOverrides.oneTimeStudyBlocks.filter(
              (s) => s.id !== blk.sourceId
            ),
          });
        } else if (mode === 'this_only') {
          skipRecurringOnDate(blk.dateISO, blk.sourceId);
        } else {
          // Delete this & all future weeks
          const prevDay = addDaysISO(blk.dateISO, -1);
          onChangeRecurringStudyBlocks(
            recurringStudyBlocks.flatMap((s) => {
              if (s.id !== blk.sourceId) return [s];
              if (s.effectiveFromDateISO && prevDay < s.effectiveFromDateISO) return [];
              if (blk.dateISO <= viewWeekStartISO && !s.effectiveFromDateISO) return [];
              return [{ ...s, untilDateISO: prevDay }];
            })
          );
        }
      } else if (selectedItem.kind === 'class') {
        const sess = resolveClassSessionsForDate(classes, calendarOverrides, selectedItem.dateISO).find(
          (s) => s.id === selectedItem.sessionId
        );
        if (!sess) return;
        const mode: RecurringApplyMode =
          forceApplyMode ??
          (editScope === 'one_time' || viewWeekStartISO !== thisWeekMondayISO
            ? 'this_only'
            : 'all_future');

        if (!sess.isRecurring) {
          onChangeCalendarOverrides({
            ...calendarOverrides,
            oneTimeClassSessions: calendarOverrides.oneTimeClassSessions.filter(
              (s) => s.id !== sess.sourceId
            ),
          });
        } else if (mode === 'this_only') {
          skipRecurringOnDate(selectedItem.dateISO, sess.sourceId);
        } else {
          const prevDay = addDaysISO(selectedItem.dateISO, -1);
          onChangeClasses(
            classes.map((c) =>
              c.id === sess.cls.id
                ? {
                    ...c,
                    weeklySessions: c.weeklySessions.flatMap((ws) => {
                      if (ws.id !== sess.sourceId) return [ws];
                      if (ws.effectiveFromDateISO && prevDay < ws.effectiveFromDateISO) return [];
                      if (selectedItem.dateISO <= viewWeekStartISO && !ws.effectiveFromDateISO) {
                        return [];
                      }
                      return [{ ...ws, untilDateISO: prevDay }];
                    }),
                  }
                : c
            )
          );
        }
      } else if (selectedItem.kind === 'exam') {
        onChangeClasses(
          classes.map((c) =>
            c.id === selectedItem.classId
              ? { ...c, exams: c.exams.filter((ex) => ex.id !== selectedItem.examId) }
              : c
          )
        );
      } else if (selectedItem.kind === 'presentation' || selectedItem.kind === 'homework') {
        onChangeAssignments(assignments.filter((a) => a.id !== selectedItem.assignmentId));
      }
      setSelectedItem(null);
      setEventModal(null);
    },
    [
      selectedItem,
      viewStudyBlocks,
      editScope,
      viewWeekStartISO,
      thisWeekMondayISO,
      calendarOverrides,
      recurringStudyBlocks,
      classes,
      assignments,
      onChangeCalendarOverrides,
      onChangeRecurringStudyBlocks,
      onChangeClasses,
      onChangeAssignments,
      skipRecurringOnDate,
    ]
  );

  // Keyboard shortcuts: Delete/Backspace, Ctrl+C (copy), Ctrl+V (paste), Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTextInput =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable;

      if (e.key === 'Escape') {
        setEventModal(null);
        setContextMenu(null);
        setPendingDeleteItem(null);
        setHwRuleModalClassId(null);
        setSelectedItem(null);
        setOpenColorClassId(null);
        return;
      }

      if (isTextInput) return;

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'c' && selectedItem) {
        const payload = buildPayloadFromSelected();
        if (payload) {
          e.preventDefault();
          setClipboard(payload);
          setNoticeBanner(
            `Copied "${payload.title}". Right-click any slot to Paste (or Ctrl+V).`
          );
        }
        return;
      }

      if (mod && key === 'v' && clipboard) {
        e.preventDefault();
        pasteClipboardAt(clipboard, lastSlotAnchor.dateISO, lastSlotAnchor.hour);
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedItem) {
        e.preventDefault();
        if (
          (selectedItem.kind === 'study' || selectedItem.kind === 'class') &&
          selectedItem.isRecurring
        ) {
          setPendingDeleteItem(selectedItem);
        } else {
          deleteSelectedItem();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedItem,
    clipboard,
    lastSlotAnchor,
    buildPayloadFromSelected,
    pasteClipboardAt,
    deleteSelectedItem,
  ]);

  useEffect(() => {
    if (!contextMenu) return;
    const closeMenu = () => setContextMenu(null);
    window.addEventListener('mousedown', closeMenu);
    return () => window.removeEventListener('mousedown', closeMenu);
  }, [contextMenu]);

  useEffect(() => {
    if (!drag) return;

    const handleMove = (e: MouseEvent) => {
      setDrag((prev) => {
        if (!prev) return null;
        if (prev.kind === 'create') {
          const hr = pointerToHour(e.clientY, dayRefs.current[prev.day]);
          return { ...prev, currentHour: Math.max(minHour, Math.min(maxHour, hr)) };
        }
        if (prev.kind === 'move-study' || prev.kind === 'move-class') {
          const dist = Math.hypot(e.clientX - prev.startX, e.clientY - prev.startY);
          const moved = prev.moved || dist > 4;
          if (!moved) return prev;
          const targetDay = pointerToDay(e.clientX, prev.day);
          const rawHr = pointerToHour(e.clientY, dayRefs.current[targetDay]) - prev.offsetHours;
          const clampedStart = Math.max(
            minHour,
            Math.min(maxHour - prev.duration, snapQuarter(rawHr))
          );
          return { ...prev, day: targetDay, startHour: clampedStart, moved: true };
        }
        if (prev.kind === 'resize-study' || prev.kind === 'resize-class') {
          const hr = pointerToHour(e.clientY, dayRefs.current[prev.day]);
          return {
            ...prev,
            moved: true,
            endHour: Math.max(prev.startHour + 0.5, Math.min(maxHour, hr)),
          };
        }
        return prev;
      });
    };

    const handleUp = () => {
      const prev = drag;
      setDrag(null);
      if (!prev) return;

      if (prev.kind === 'create') {
        const rawStart = Math.min(prev.anchorHour, prev.currentHour);
        const rawEnd = Math.max(prev.anchorHour, prev.currentHour);
        const start = Math.max(minHour, snapQuarter(rawStart));
        const end =
          rawEnd - rawStart < 0.25
            ? Math.min(maxHour, start + 1.5)
            : Math.min(maxHour, Math.max(start + 0.5, snapQuarter(rawEnd)));

        const dateISO = addDaysISO(viewWeekStartISO, prev.day);
        setLastSlotAnchor({ dateISO, hour: start });
        const conflict = hasClassConflict(dateISO, start, end);

        setEventModal({
          mode: 'create',
          origDateISO: dateISO,
          origIsRecurring: false,
          kind: conflict ? 'exam' : 'study',
          scope: viewWeekStartISO === thisWeekMondayISO ? editScope : 'one_time',
          recurringApplyMode: 'this_only',
          dateISO,
          startHour: start,
          endHour: end,
          classId: activeClassId,
          newClassName: '',
          title: '',
          practiceExamCount: 2,
          autoOptimizePracticeCount: true,
          effortSize: 'm',
          splittable: false,
        });
        return;
      }

      if (prev.kind === 'move-study') {
        if (!prev.moved) {
          // Single click selects event cleanly (right-click or double-click opens actions/edit)
          return;
        }
        const newDateISO = addDaysISO(viewWeekStartISO, prev.day);
        const newWeekday = getWeekdayFromISO(newDateISO);
        const conflict = hasClassConflict(newDateISO, prev.startHour, prev.startHour + prev.duration);
        if (conflict) {
          setNoticeBanner(
            `Cannot move Study Block into ${conflict.className} (${formatHour(
              conflict.startHour
            )}–${formatHour(conflict.endHour)}).`
          );
          return;
        }
        setNoticeBanner(null);

        if (!prev.isRecurring) {
          onChangeCalendarOverrides({
            ...calendarOverrides,
            oneTimeStudyBlocks: calendarOverrides.oneTimeStudyBlocks.map((s) =>
              s.id === prev.sourceId
                ? {
                    ...s,
                    dateISO: newDateISO,
                    startHour: prev.startHour,
                    endHour: prev.startHour + prev.duration,
                  }
                : s
            ),
          });
        } else if (editScope === 'one_time' || viewWeekStartISO !== thisWeekMondayISO) {
          const prevSkipped = calendarOverrides.skippedRecurringIdsByDate[prev.origDateISO] ?? [];
          onChangeCalendarOverrides({
            ...calendarOverrides,
            skippedRecurringIdsByDate: {
              ...calendarOverrides.skippedRecurringIdsByDate,
              [prev.origDateISO]: prevSkipped.includes(prev.sourceId)
                ? prevSkipped
                : [...prevSkipped, prev.sourceId],
            },
            oneTimeStudyBlocks: [
              ...calendarOverrides.oneTimeStudyBlocks,
              {
                id: `ots-${Date.now()}`,
                dateISO: newDateISO,
                startHour: prev.startHour,
                endHour: prev.startHour + prev.duration,
                label: 'Study Block (1x)',
              },
            ],
          });
        } else {
          onChangeRecurringStudyBlocks(
            recurringStudyBlocks.map((s) =>
              s.id === prev.sourceId
                ? {
                    ...s,
                    dayOfWeek: newWeekday,
                    startHour: prev.startHour,
                    endHour: prev.startHour + prev.duration,
                  }
                : s
            )
          );
        }
      } else if (prev.kind === 'resize-study') {
        if (!prev.moved) return;
        const conflict = hasClassConflict(prev.dateISO, prev.startHour, prev.endHour);
        const cappedEnd = conflict ? Math.max(prev.startHour + 0.5, conflict.startHour) : prev.endHour;
        if (conflict) {
          setNoticeBanner(
            `Study Block clipped before ${conflict.className} (${formatHour(conflict.startHour)}).`
          );
        } else {
          setNoticeBanner(null);
        }

        if (!prev.isRecurring) {
          onChangeCalendarOverrides({
            ...calendarOverrides,
            oneTimeStudyBlocks: calendarOverrides.oneTimeStudyBlocks.map((s) =>
              s.id === prev.sourceId ? { ...s, endHour: cappedEnd } : s
            ),
          });
        } else if (editScope === 'one_time' || viewWeekStartISO !== thisWeekMondayISO) {
          const prevSkipped = calendarOverrides.skippedRecurringIdsByDate[prev.dateISO] ?? [];
          onChangeCalendarOverrides({
            ...calendarOverrides,
            skippedRecurringIdsByDate: {
              ...calendarOverrides.skippedRecurringIdsByDate,
              [prev.dateISO]: prevSkipped.includes(prev.sourceId)
                ? prevSkipped
                : [...prevSkipped, prev.sourceId],
            },
            oneTimeStudyBlocks: [
              ...calendarOverrides.oneTimeStudyBlocks,
              {
                id: `ots-${Date.now()}`,
                dateISO: prev.dateISO,
                startHour: prev.startHour,
                endHour: cappedEnd,
                label: 'Study Block (1x)',
              },
            ],
          });
        } else {
          onChangeRecurringStudyBlocks(
            recurringStudyBlocks.map((s) =>
              s.id === prev.sourceId ? { ...s, endHour: cappedEnd } : s
            )
          );
        }
      } else if (prev.kind === 'move-class') {
        if (!prev.moved) {
          // Single click selects event cleanly (right-click or double-click opens actions/edit)
          return;
        }
        const newDateISO = addDaysISO(viewWeekStartISO, prev.day);
        const newWeekday = getWeekdayFromISO(newDateISO);
        if (!prev.isRecurring) {
          onChangeCalendarOverrides({
            ...calendarOverrides,
            oneTimeClassSessions: calendarOverrides.oneTimeClassSessions.map((s) =>
              s.id === prev.sourceId
                ? {
                    ...s,
                    dateISO: newDateISO,
                    startHour: prev.startHour,
                    endHour: prev.startHour + prev.duration,
                  }
                : s
            ),
          });
        } else if (editScope === 'one_time' || viewWeekStartISO !== thisWeekMondayISO) {
          const prevSkipped = calendarOverrides.skippedRecurringIdsByDate[prev.origDateISO] ?? [];
          onChangeCalendarOverrides({
            ...calendarOverrides,
            skippedRecurringIdsByDate: {
              ...calendarOverrides.skippedRecurringIdsByDate,
              [prev.origDateISO]: prevSkipped.includes(prev.sourceId)
                ? prevSkipped
                : [...prevSkipped, prev.sourceId],
            },
            oneTimeClassSessions: [
              ...calendarOverrides.oneTimeClassSessions,
              {
                id: `otc-${Date.now()}`,
                classId: prev.classId,
                dateISO: newDateISO,
                startHour: prev.startHour,
                endHour: prev.startHour + prev.duration,
              },
            ],
          });
        } else {
          onChangeClasses(
            classes.map((c) =>
              c.id === prev.classId
                ? {
                    ...c,
                    weeklySessions: c.weeklySessions.map((ws) =>
                      ws.id === prev.sourceId
                        ? {
                            ...ws,
                            dayOfWeek: newWeekday,
                            startHour: prev.startHour,
                            endHour: prev.startHour + prev.duration,
                          }
                        : ws
                    ),
                  }
                : c
            )
          );
        }
      } else if (prev.kind === 'resize-class') {
        if (!prev.moved) return;
        if (!prev.isRecurring) {
          onChangeCalendarOverrides({
            ...calendarOverrides,
            oneTimeClassSessions: calendarOverrides.oneTimeClassSessions.map((s) =>
              s.id === prev.sourceId ? { ...s, endHour: prev.endHour } : s
            ),
          });
        } else {
          onChangeClasses(
            classes.map((c) =>
              c.id === prev.classId
                ? {
                    ...c,
                    weeklySessions: c.weeklySessions.map((ws) =>
                      ws.id === prev.sourceId ? { ...ws, endHour: prev.endHour } : ws
                    ),
                  }
                : c
            )
          );
        }
      }
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [
    drag,
    selectedItem,
    editScope,
    activeClassId,
    classes,
    recurringStudyBlocks,
    calendarOverrides,
    viewWeekStartISO,
    thisWeekMondayISO,
    profile.horizonDays,
    minHour,
    maxHour,
    hasClassConflict,
    pointerToDay,
    pointerToHour,
    openEditModalForSelected,
    onChangeClasses,
    onChangeRecurringStudyBlocks,
    onChangeCalendarOverrides,
  ]);

  // Unified Save Handler for BOTH Creating & Editing (with Type Mutation & This-Only vs All-Future Scope!)
  const saveEventModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventModal) return;
    const draft = eventModal;
    const safeEnd = Math.max(draft.startHour + 0.5, draft.endHour);
    const weekday = getWeekdayFromISO(draft.dateISO);

    // Prevent study block overlapping class
    if (draft.kind === 'study') {
      const ignoreId =
        draft.mode === 'edit' && draft.origKind === 'class' ? draft.origSourceId : undefined;
      const conflict = hasClassConflict(draft.dateISO, draft.startHour, safeEnd, ignoreId);
      if (conflict) {
        setNoticeBanner(
          `Blocked: Study session overlaps ${conflict.className} (${formatHour(
            conflict.startHour
          )}–${formatHour(conflict.endHour)}).`
        );
        return;
      }
    }
    setNoticeBanner(null);

    onUpdateState((prev) => {
      let nextClasses = [...prev.classes];
      let nextAssignments = [...prev.assignments];
      let nextRecurringStudy = [...prev.recurringStudyBlocks];
      let nextOverrides: CalendarOverrides = {
        ...prev.calendarOverrides,
        skippedRecurringIdsByDate: { ...prev.calendarOverrides.skippedRecurringIdsByDate },
        oneTimeStudyBlocks: [...prev.calendarOverrides.oneTimeStudyBlocks],
        oneTimeClassSessions: [...prev.calendarOverrides.oneTimeClassSessions],
      };

      // Step 1: If editing, remove / split original occurrence
      let preservedAssignment: Assignment | undefined;
      if (draft.mode === 'edit' && draft.origKind && draft.origSourceId) {
        if (draft.origKind === 'study') {
          if (!draft.origIsRecurring) {
            nextOverrides.oneTimeStudyBlocks = nextOverrides.oneTimeStudyBlocks.filter(
              (s) => s.id !== draft.origSourceId
            );
          } else if (draft.recurringApplyMode === 'this_only') {
            const list = nextOverrides.skippedRecurringIdsByDate[draft.origDateISO] ?? [];
            if (!list.includes(draft.origSourceId)) {
              nextOverrides.skippedRecurringIdsByDate[draft.origDateISO] = [
                ...list,
                draft.origSourceId,
              ];
            }
          } else {
            // "This & all future events": keep history < origDateISO intact, end old series on origDateISO - 1
            const prevDay = addDaysISO(draft.origDateISO, -1);
            nextRecurringStudy = nextRecurringStudy.flatMap((rsb) => {
              if (rsb.id !== draft.origSourceId) return [rsb];
              if (rsb.effectiveFromDateISO && prevDay < rsb.effectiveFromDateISO) return [];
              return [{ ...rsb, untilDateISO: prevDay }];
            });
          }
        } else if (draft.origKind === 'class') {
          if (!draft.origIsRecurring) {
            nextOverrides.oneTimeClassSessions = nextOverrides.oneTimeClassSessions.filter(
              (s) => s.id !== draft.origSourceId
            );
          } else if (draft.recurringApplyMode === 'this_only') {
            const list = nextOverrides.skippedRecurringIdsByDate[draft.origDateISO] ?? [];
            if (!list.includes(draft.origSourceId)) {
              nextOverrides.skippedRecurringIdsByDate[draft.origDateISO] = [
                ...list,
                draft.origSourceId,
              ];
            }
          } else {
            const prevDay = addDaysISO(draft.origDateISO, -1);
            nextClasses = nextClasses.map((c) =>
              c.id === draft.origClassId
                ? {
                    ...c,
                    weeklySessions: c.weeklySessions.flatMap((ws) => {
                      if (ws.id !== draft.origSourceId) return [ws];
                      if (ws.effectiveFromDateISO && prevDay < ws.effectiveFromDateISO) return [];
                      return [{ ...ws, untilDateISO: prevDay }];
                    }),
                  }
                : c
            );
          }
        } else if (draft.origKind === 'exam') {
          nextClasses = nextClasses.map((c) =>
            c.id === draft.origClassId
              ? { ...c, exams: c.exams.filter((ex) => ex.id !== draft.origSourceId) }
              : c
          );
        } else if (draft.origKind === 'presentation' || draft.origKind === 'homework') {
          preservedAssignment = nextAssignments.find((a) => a.id === draft.origSourceId);
          nextAssignments = nextAssignments.filter((a) => a.id !== draft.origSourceId);
        }
      }

      // Step 2: Resolve class if target kind needs one
      let targetClassId = draft.classId;
      if (draft.kind !== 'study' && (draft.newClassName.trim() || !targetClassId)) {
        const newClsId = `cls-${Date.now()}`;
        const newCls: CourseClass = {
          id: newClsId,
          name: draft.newClassName.trim() || `Course ${nextClasses.length + 1}`,
          color: PALETTE[nextClasses.length % PALETTE.length],
          difficultyRank: 3,
          longTermStabilityDays: 2.5,
          defaultHwDueWeekday: null,
          defaultHwDueHour: 23.98,
          exams: [],
          weeklySessions: [],
        };
        nextClasses = [...nextClasses, newCls];
        targetClassId = newClsId;
      }
      const targetCls = nextClasses.find((c) => c.id === targetClassId);

      // Step 3: Insert new / updated / mutated event
      if (draft.kind === 'study') {
        const label =
          draft.title.trim() ||
          (draft.scope === 'recurring' ? 'Weekly Study' : 'Study Session');
        if (draft.scope === 'recurring') {
          nextRecurringStudy.push({
            id: `rsb-${Date.now()}`,
            dayOfWeek: weekday,
            startHour: draft.startHour,
            endHour: safeEnd,
            label,
            effectiveFromDateISO:
              draft.mode === 'edit' && draft.origIsRecurring && draft.recurringApplyMode === 'all_future'
                ? draft.dateISO
                : undefined,
          });
        } else {
          nextOverrides.oneTimeStudyBlocks.push({
            id: `ots-${Date.now()}`,
            dateISO: draft.dateISO,
            startHour: draft.startHour,
            endHour: safeEnd,
            label,
          });
        }
      } else if (draft.kind === 'class') {
        if (draft.scope === 'recurring') {
          nextClasses = nextClasses.map((c) =>
            c.id === targetClassId
              ? {
                  ...c,
                  weeklySessions: [
                    ...c.weeklySessions,
                    {
                      id: `ws-${Date.now()}`,
                      dayOfWeek: weekday,
                      startHour: draft.startHour,
                      endHour: safeEnd,
                      effectiveFromDateISO:
                        draft.mode === 'edit' &&
                        draft.origIsRecurring &&
                        draft.recurringApplyMode === 'all_future'
                          ? draft.dateISO
                          : undefined,
                    },
                  ],
                }
              : c
          );
        } else {
          nextOverrides.oneTimeClassSessions.push({
            id: `otc-${Date.now()}`,
            classId: targetClassId,
            dateISO: draft.dateISO,
            startHour: draft.startHour,
            endHour: safeEnd,
          });
        }
      } else if (draft.kind === 'exam') {
        const exTitle = draft.title.trim() || `${targetCls?.name ?? 'Class'} Exam`;
        nextClasses = nextClasses.map((c) =>
          c.id === targetClassId
            ? {
                ...c,
                exams: [
                  ...c.exams,
                  {
                    id: `ex-${Date.now()}`,
                    title: exTitle,
                    dateISO: draft.dateISO,
                    hour: draft.startHour,
                    practiceExamCount: draft.practiceExamCount,
                    autoOptimizePracticeCount: draft.autoOptimizePracticeCount,
                    reviewEffortHours: 2.0,
                  },
                ],
              }
            : c
        );
      } else {
        const preset = EFFORT_PRESETS[draft.effortSize];
        const isPres = draft.kind === 'presentation';
        const asgTitle =
          draft.title.trim() ||
          `${targetCls?.name ?? 'Class'} ${isPres ? 'Presentation' : 'Homework'}`;
        const updatedPds = isPres
          ? preservedAssignment?.type === 'presentation' &&
            preservedAssignment.presentationDates.length > 0
            ? preservedAssignment.presentationDates.map((pd, i) =>
                i === 0 ? { ...pd, dateISO: draft.dateISO, hour: draft.startHour } : pd
              )
            : []
          : [];

        const newAsg: Assignment = {
          id: preservedAssignment?.id ?? `asg-${Date.now()}`,
          classId: targetClassId,
          title: asgTitle,
          type: isPres ? 'presentation' : 'homework',
          effortSize: draft.effortSize,
          minHours: preset.minHours,
          likelyHours: preset.likelyHours,
          maxHours: preset.maxHours,
          deadlineDateISO: draft.dateISO,
          deadlineHour: isPres ? draft.startHour : draft.endHour >= 23.5 ? 23.98 : draft.endHour,
          inheritClassHwDeadline: false,
          difficultyOverride: preservedAssignment?.difficultyOverride ?? null,
          splittable: draft.splittable,
          minChunkHours: draft.splittable ? 1.0 : preset.likelyHours,
          memoryWeight: isPres ? 0.85 : 0.3,
          remainingFraction: preservedAssignment?.remainingFraction ?? 1,
          presentationDates: updatedPds,
        };
        nextAssignments.push(newAsg);
      }

      return {
        ...prev,
        classes: nextClasses,
        assignments: nextAssignments,
        recurringStudyBlocks: nextRecurringStudy,
        calendarOverrides: nextOverrides,
      };
    });

    setSelectedItem(null);
    setEventModal(null);
  };

  const addClass = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassName.trim()) return;
    const id = `cls-${Date.now()}`;
    const nextClass: CourseClass = {
      id,
      name: newClassName.trim(),
      color: PALETTE[classes.length % PALETTE.length],
      difficultyRank: 3,
      longTermStabilityDays: 2.5,
      exams: [],
      defaultHwDueWeekday: null,
      defaultHwDueHour: 23.98,
      weeklySessions: [],
    };
    onChangeClasses([...classes, nextClass]);
    setSelectedClassId(id);
    setNewClassName('');
  };

  const addExamToClass = (classId: string, defaultDateISO?: string) => {
    onChangeClasses(
      classes.map((c) => {
        if (c.id !== classId) return c;
        const count = c.exams.length + 1;
        return {
          ...c,
          exams: [
            ...c.exams,
            {
              id: `ex-${Date.now()}`,
              title: count === 1 ? `${c.name} Midterm` : `${c.name} Exam ${count}`,
              dateISO: defaultDateISO ?? profile.todayDateISO,
              hour: 10,
              practiceExamCount: 2,
              autoOptimizePracticeCount: true,
              reviewEffortHours: 2.0,
            },
          ],
        };
      })
    );
  };

  const updateChronotype = (c: Chronotype) => {
    if (c === 'custom') {
      onChangeProfile({ ...profile, chronotype: c });
      return;
    }
    const preset = getChronotypePresetHours(c);
    onChangeProfile({
      ...profile,
      chronotype: c,
      peakStartHour: preset.peakStartHour,
      peakEndHour: preset.peakEndHour,
    });
  };

  const sortedClasses = [...classes].sort((a, b) => b.difficultyRank - a.difficultyRank);

  const totalStudyHours = viewStudyBlocks.reduce(
    (acc, s) => acc + Math.max(0, s.endHour - s.startHour),
    0
  );

  const hwRuleModalClass =
    hwRuleModalClassId ? classes.find((c) => c.id === hwRuleModalClassId) ?? null : null;

  const isViewingThisWeek = viewWeekStartISO === thisWeekMondayISO;
  const planEndISO = addDaysISO(profile.todayDateISO, profile.horizonDays - 1);
  const otHour = profile.overtimeStartHour ?? 18.75;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Top Action & Multi-Week Navigation Bar */}
      <div className="card">
        <div className="card-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <h2 className="card-title">
              <Calendar size={18} /> Step 1: Absolute Schedule Calendar (Mon – Sun)
            </h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              <strong>Drag any slot</strong> to create · <strong>Single-click</strong> an event to
              select · <strong>Right-click</strong> (or double-click) for Edit, Copy, Paste, Mutate
              &amp; Delete. Active 7-day work plan:{' '}
              <strong style={{ color: '#6ee7b7' }}>
                {formatShortDate(profile.todayDateISO, profile.todayDateISO)} –{' '}
                {formatShortDate(planEndISO, profile.todayDateISO)}
              </strong>
              .
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-success btn-sm" onClick={onSyncStudyBlocks}>
              <RefreshCw size={14} /> Auto-Fill Weekly Study
            </button>
            <button type="button" className="btn btn-sm" onClick={onClearStudyBlocks}>
              <Eraser size={14} /> Clear Study
            </button>
            <button type="button" className="btn btn-danger btn-sm" onClick={onNewBlankCalendar}>
              <FilePlus2 size={14} /> New Blank Calendar
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={onGoToAssignments}>
              Next: Assignments <ArrowRight size={14} />
            </button>
          </div>
        </div>

        {/* Mon–Sun Multi-Week Bar + Quick Jump-to-Week + Clipboard Pill */}
        <div
          className="form-row"
          style={{
            padding: '10px 12px',
            background: 'var(--surface-2)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => jumpToWeek(addDaysISO(viewWeekStartISO, -7))}
              title="Previous week (Mon–Sun)"
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              className={`btn btn-sm ${isViewingThisWeek ? 'btn-primary' : ''}`}
              onClick={() => jumpToWeek(thisWeekMondayISO)}
            >
              This Week
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => jumpToWeek(addDaysISO(viewWeekStartISO, 7))}
              title="Next week (Mon–Sun)"
            >
              <ChevronRight size={14} />
            </button>

            <QuickDatePicker
              value={viewWeekStartISO}
              onChange={jumpToWeek}
              todayDateISO={profile.todayDateISO}
              showFutureWeekPresets
              compact
            />

            <strong style={{ fontSize: '0.84rem', marginLeft: 4 }}>
              {formatShortDate(viewWeekStartISO, profile.todayDateISO)} –{' '}
              {formatShortDate(addDaysISO(viewWeekStartISO, 6), profile.todayDateISO)}
            </strong>
          </div>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              paddingLeft: 8,
              borderLeft: '1px solid var(--border)',
            }}
          >
            <span className="muted" style={{ fontSize: '0.74rem', marginRight: 2 }}>
              Drag/Move Scope:
            </span>
            <button
              type="button"
              className={`btn btn-sm ${editScope === 'recurring' ? 'btn-primary' : ''}`}
              onClick={() => setEditScope('recurring')}
            >
              Repeat Weekly
            </button>
            <button
              type="button"
              className={`btn btn-sm ${editScope === 'one_time' ? 'btn-primary' : ''}`}
              onClick={() => setEditScope('one_time')}
            >
              This Date Only
            </button>
          </div>

          {clipboard && (
            <button
              type="button"
              className="btn btn-sm btn-success"
              onClick={() =>
                pasteClipboardAt(clipboard, lastSlotAnchor.dateISO, lastSlotAnchor.hour)
              }
              title={`Paste onto ${lastSlotAnchor.dateISO} at ${formatHour(lastSlotAnchor.hour)} (Ctrl+V)`}
            >
              <ClipboardPaste size={13} /> Paste &quot;{clipboard.title}&quot;
            </button>
          )}

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowSettings((v) => !v)}
            style={{ marginLeft: 'auto' }}
          >
            <Sliders size={13} /> Sleep &amp; Overtime ({formatHour(otHour)})
          </button>
          <span className="muted">
            Week Study: <strong className="positive">{totalStudyHours.toFixed(1)}h</strong>
          </span>
        </div>

        {noticeBanner && (
          <div
            style={{
              marginTop: 10,
              padding: '8px 12px',
              borderRadius: 8,
              background: 'rgba(245, 158, 11, 0.14)',
              border: '1px solid rgba(245, 158, 11, 0.45)',
              color: '#fcd34d',
              fontSize: '0.82rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span>{noticeBanner}</span>
            <button
              type="button"
              className="btn btn-sm"
              style={{ padding: '2px 7px' }}
              onClick={() => setNoticeBanner(null)}
            >
              <X size={12} />
            </button>
          </div>
        )}

        {showSettings && (
          <div
            style={{
              marginTop: 12,
              padding: 14,
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
              borderRadius: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div className="grid-4">
              <div className="field">
                <label>
                  Today&apos;s Date
                  <InfoTip text="Work plan always optimizes 7 days starting from (including) this Today date." />
                </label>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <QuickDatePicker
                    value={profile.todayDateISO}
                    todayDateISO={profile.todayDateISO}
                    onChange={(iso) =>
                      onChangeProfile({
                        ...profile,
                        todayDateISO: iso,
                        planningStartDateISO: iso,
                      })
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      const t = getTodayISO();
                      onChangeProfile({
                        ...profile,
                        todayDateISO: t,
                        planningStartDateISO: t,
                      });
                    }}
                  >
                    Today
                  </button>
                </div>
              </div>

              <div className="field">
                <label>
                  Overtime Starts (Night Break)
                  <InfoTip text="Default 6:45 PM (18:45). Whenever study blocks before a deadline saturate, overtime crunch study starts from this hour onward." />
                </label>
                <QuickTimePicker
                  valueHour={otHour}
                  minHour={15}
                  maxHour={23}
                  allowEndOfDay={false}
                  onChange={(hr) => onChangeProfile({ ...profile, overtimeStartHour: hr })}
                />
              </div>

              <div className="field">
                <label>
                  Sleep Start → Wake
                  <InfoTip text="Nocturnal sleep acts as a consolidation boundary that stabilizes memories." />
                </label>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <QuickTimePicker
                    valueHour={profile.sleepStartHour}
                    minHour={18}
                    maxHour={23.75}
                    allowEndOfDay={false}
                    compact
                    onChange={(hr) => onChangeProfile({ ...profile, sleepStartHour: hr })}
                  />
                  <span className="muted">→</span>
                  <QuickTimePicker
                    valueHour={profile.sleepEndHour}
                    minHour={4}
                    maxHour={13}
                    allowEndOfDay={false}
                    compact
                    onChange={(hr) => onChangeProfile({ ...profile, sleepEndHour: hr })}
                  />
                </div>
              </div>

              <div className="field">
                <label>
                  Peak Focus Window
                  <InfoTip text="Time of day when alertness peaks; harder tasks go here to avoid fatigue slowdown." />
                </label>
                <select
                  value={profile.chronotype}
                  onChange={(e) => updateChronotype(e.target.value as Chronotype)}
                >
                  <option value="morning">Morning (08:30–12:30)</option>
                  <option value="afternoon">Afternoon (13:30–17:30)</option>
                  <option value="evening">Evening (18:30–22:30)</option>
                  <option value="custom">Custom Peak</option>
                </select>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Workspace: Left Classes (Same height + scrollable) + Right Mon–Sun Calendar */}
      <div className="sched-split">
        <div
          className="card sched-sidebar-card"
          style={{ padding: 14, maxHeight: canvasHeight + 60, overflowY: 'auto' }}
        >
          <div className="card-header" style={{ marginBottom: 10 }}>
            <h3 className="card-title" style={{ fontSize: '0.94rem' }}>
              <BookOpen size={16} /> Classes &amp; Rules
            </h3>
          </div>

          <form onSubmit={addClass} style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
            <input
              type="text"
              placeholder="New class name..."
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
              style={{
                flex: 1,
                minWidth: 0,
                background: 'var(--bg)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
                padding: '6px 9px',
                borderRadius: 8,
                fontSize: '0.82rem',
              }}
            />
            <button type="submit" className="btn btn-primary btn-sm">
              <Plus size={14} />
            </button>
          </form>

          {classes.length === 0 ? (
            <p className="muted">
              Add a class above, or drag on the calendar grid to create one!
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {sortedClasses.map((cls) => {
                const isSelected = activeClassId === cls.id;
                const diffInfo =
                  DIFFICULTY_LEVELS.find((d) => d.level === cls.difficultyRank) ??
                  DIFFICULTY_LEVELS[2];

                return (
                  <div
                    key={cls.id}
                    onClick={() => setSelectedClassId(cls.id)}
                    style={{
                      padding: '9px 10px',
                      borderRadius: 9,
                      background: isSelected ? 'var(--surface-3)' : 'var(--surface-2)',
                      borderTop: `1px solid ${isSelected ? cls.color : 'var(--border)'}`,
                      borderRight: `1px solid ${isSelected ? cls.color : 'var(--border)'}`,
                      borderBottom: `1px solid ${isSelected ? cls.color : 'var(--border)'}`,
                      borderLeft: `4px solid ${cls.color}`,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        className="color-dot-btn"
                        style={{ background: cls.color }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenColorClassId((prev) => (prev === cls.id ? null : cls.id));
                        }}
                        title="Change class color"
                      >
                        <Palette size={10} color="#fff" />
                      </button>

                      <input
                        type="text"
                        value={cls.name}
                        aria-label="Class name"
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          onChangeClasses(
                            classes.map((c) =>
                              c.id === cls.id ? { ...c, name: e.target.value } : c
                            )
                          )
                        }
                        style={{
                          flex: 1,
                          minWidth: 0,
                          background: 'transparent',
                          border: '1px solid transparent',
                          color: 'var(--text)',
                          fontWeight: 700,
                          fontSize: '0.84rem',
                          padding: '2px 4px',
                          borderRadius: 5,
                        }}
                        onFocus={(e) => {
                          e.currentTarget.style.background = 'var(--bg)';
                          e.currentTarget.style.borderColor = 'var(--accent)';
                        }}
                        onBlur={(e) => {
                          e.currentTarget.style.background = 'transparent';
                          e.currentTarget.style.borderColor = 'transparent';
                        }}
                      />

                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        style={{ padding: '2px 5px' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onChangeClasses(classes.filter((c) => c.id !== cls.id));
                        }}
                        title="Delete Class"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>

                    {openColorClassId === cls.id && (
                      <div className="color-swatch-row" onClick={(e) => e.stopPropagation()}>
                        {PALETTE.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className={`color-swatch ${cls.color === hex ? 'active' : ''}`}
                            style={{ background: hex }}
                            onClick={() => {
                              onChangeClasses(
                                classes.map((c) => (c.id === cls.id ? { ...c, color: hex } : c))
                              );
                              setOpenColorClassId(null);
                            }}
                          />
                        ))}
                        <label className="custom-color-label" title="Pick custom color">
                          +
                          <input
                            type="color"
                            value={cls.color}
                            onChange={(e) =>
                              onChangeClasses(
                                classes.map((c) =>
                                  c.id === cls.id ? { ...c, color: e.target.value } : c
                                )
                              )
                            }
                            style={{ opacity: 0, width: 0, height: 0, position: 'absolute' }}
                          />
                        </label>
                      </div>
                    )}

                    <div style={{ marginTop: 7 }} onClick={(e) => e.stopPropagation()}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: '0.7rem',
                          color: 'var(--text-muted)',
                          marginBottom: 3,
                        }}
                      >
                        <span>
                          Difficulty:{' '}
                          <strong style={{ color: diffInfo.color }}>{diffInfo.label}</strong>
                        </span>
                        <span>{cls.weeklySessions.length} classes/wk</span>
                      </div>
                      <div className="diff-bar">
                        {DIFFICULTY_LEVELS.map((d) => {
                          const active = cls.difficultyRank === d.level;
                          return (
                            <button
                              key={d.level}
                              type="button"
                              className={`diff-pill ${active ? 'active' : ''}`}
                              style={{
                                borderColor: active ? d.color : 'var(--border)',
                                background: active ? `${d.color}33` : 'var(--bg)',
                                color: active ? '#fff' : 'var(--text-muted)',
                              }}
                              onClick={() =>
                                onChangeClasses(
                                  classes.map((c) =>
                                    c.id === cls.id ? { ...c, difficultyRank: d.level } : c
                                  )
                                )
                              }
                            >
                              {d.short}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div
                      style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 5, marginTop: 8 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                        Weekly HW Due Day
                        <select
                          value={cls.defaultHwDueWeekday ?? ''}
                          onChange={(e) =>
                            onChangeClasses(
                              classes.map((c) =>
                                c.id === cls.id
                                  ? {
                                      ...c,
                                      defaultHwDueWeekday:
                                        e.target.value === '' ? null : Number(e.target.value),
                                    }
                                  : c
                              )
                            )
                          }
                          style={{
                            width: '100%',
                            marginTop: 2,
                            background: 'var(--bg)',
                            border: '1px solid var(--border)',
                            color: 'var(--text)',
                            borderRadius: 6,
                            padding: '4px 5px',
                            fontSize: '0.74rem',
                          }}
                        >
                          <option value="">None</option>
                          {WEEKDAY_NAMES.map((wd, wdIdx) => (
                            <option key={wdIdx} value={wdIdx}>
                              Every {wd}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          Due Time
                        </span>
                        <QuickTimePicker
                          compact
                          disabled={cls.defaultHwDueWeekday === null}
                          valueHour={cls.defaultHwDueHour}
                          onChange={(hr) =>
                            onChangeClasses(
                              classes.map((c) =>
                                c.id === cls.id ? { ...c, defaultHwDueHour: hr } : c
                              )
                            )
                          }
                        />
                      </div>
                    </div>

                    <div
                      style={{
                        marginTop: 8,
                        paddingTop: 7,
                        borderTop: '1px solid var(--border)',
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          marginBottom: 4,
                        }}
                      >
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                          <GraduationCap size={12} style={{ verticalAlign: 'middle' }} /> Exams (
                          {cls.exams.length})
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: '2px 6px', fontSize: '0.7rem' }}
                          onClick={() => addExamToClass(cls.id)}
                        >
                          <Plus size={11} /> Exam
                        </button>
                      </div>

                      {cls.exams.map((ex) => (
                        <div
                          key={ex.id}
                          style={{
                            background: 'var(--bg)',
                            border: '1px solid var(--border)',
                            borderRadius: 6,
                            padding: '5px 6px',
                            marginTop: 4,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
                          }}
                        >
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                            <input
                              type="text"
                              value={ex.title}
                              onChange={(e) =>
                                onChangeClasses(
                                  classes.map((c) =>
                                    c.id === cls.id
                                      ? {
                                          ...c,
                                          exams: c.exams.map((x) =>
                                            x.id === ex.id ? { ...x, title: e.target.value } : x
                                          ),
                                        }
                                      : c
                                  )
                                )
                              }
                              style={{
                                flex: 1,
                                minWidth: 0,
                                background: 'var(--surface)',
                                border: '1px solid var(--border)',
                                color: 'var(--text)',
                                borderRadius: 4,
                                padding: '2px 5px',
                                fontSize: '0.74rem',
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              style={{ padding: '2px 5px' }}
                              onClick={() =>
                                onChangeClasses(
                                  classes.map((c) =>
                                    c.id === cls.id
                                      ? { ...c, exams: c.exams.filter((x) => x.id !== ex.id) }
                                      : c
                                  )
                                )
                              }
                            >
                              <Trash2 size={10} />
                            </button>
                          </div>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            <QuickDatePicker
                              compact
                              value={ex.dateISO}
                              todayDateISO={profile.todayDateISO}
                              onChange={(iso) =>
                                onChangeClasses(
                                  classes.map((c) =>
                                    c.id === cls.id
                                      ? {
                                          ...c,
                                          exams: c.exams.map((x) =>
                                            x.id === ex.id ? { ...x, dateISO: iso } : x
                                          ),
                                        }
                                      : c
                                  )
                                )
                              }
                            />
                            <QuickTimePicker
                              compact
                              allowEndOfDay={false}
                              valueHour={ex.hour}
                              onChange={(hr) =>
                                onChangeClasses(
                                  classes.map((c) =>
                                    c.id === cls.id
                                      ? {
                                          ...c,
                                          exams: c.exams.map((x) =>
                                            x.id === ex.id ? { ...x, hour: hr } : x
                                          ),
                                        }
                                      : c
                                  )
                                )
                              }
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Mon–Sun Interactive Calendar */}
        <div className="cal-scroll" style={{ userSelect: 'none' }}>
          <div
            className="cal-grid"
            style={{
              gridTemplateColumns: `56px repeat(${profile.horizonDays}, minmax(125px, 1fr))`,
            }}
          >
            <div className="cal-corner">Time</div>
            {Array.from({ length: profile.horizonDays }, (_, day) => {
              const dateISO = addDaysISO(viewWeekStartISO, day);
              const isPast = dateISO < profile.todayDateISO;
              const isIn7DayPlan = dateISO >= profile.todayDateISO && dateISO <= planEndISO;
              const dayTotal = viewStudyBlocks
                .filter((s) => s.day === day)
                .reduce((acc, s) => acc + (s.endHour - s.startHour), 0);
              return (
                <div
                  key={day}
                  className="cal-day-header"
                  style={{
                    opacity: isPast ? 0.55 : 1,
                    borderBottomColor: isIn7DayPlan ? 'rgba(16, 185, 129, 0.55)' : undefined,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>
                      {getDayLabel(day, viewWeekStartISO, profile.todayDateISO)}
                    </div>
                    <div className="muted" style={{ fontSize: '0.71rem' }}>
                      {isPast ? 'Past day' : `${dayTotal.toFixed(1)}h study`}
                    </div>
                  </div>
                  {classes.length > 0 && !isPast && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                      onClick={() => addExamToClass(activeClassId, dateISO)}
                      title={`Add Midterm/Final on ${dateISO}`}
                    >
                      +Exam
                    </button>
                  )}
                </div>
              );
            })}

            <div className="cal-time-col" style={{ height: canvasHeight }}>
              {Array.from({ length: totalHours + 1 }, (_, i) => {
                const hr = minHour + i;
                if (hr >= maxHour) return null;
                return (
                  <div key={hr} className="cal-hour-label" style={{ top: i * PX_PER_HOUR }}>
                    {formatHour(hr)}
                  </div>
                );
              })}
            </div>

            {Array.from({ length: profile.horizonDays }, (_, day) => {
              const dateISO = addDaysISO(viewWeekStartISO, day);
              const isPast = dateISO < profile.todayDateISO;
              const dayClasses = resolveClassSessionsForDate(
                classes,
                calendarOverrides,
                dateISO
              );
              const dayStudyBlocks = viewStudyBlocks.filter((sb) => sb.day === day);

              const dayExams = classes.flatMap((c) =>
                c.exams
                  .filter((ex) => ex.dateISO === dateISO)
                  .map((ex) => ({ cls: c, ex }))
              );

              const dayPresentations = assignments.filter(
                (a) =>
                  a.type === 'presentation' &&
                  (a.deadlineDateISO === dateISO ||
                    a.presentationDates.some((pd) => pd.dateISO === dateISO))
              );

              const dayHomeworks = assignments.filter(
                (a) => a.type === 'homework' && a.deadlineDateISO === dateISO
              );

              const dayHwRules = classes
                .map((c) => ({
                  cls: c,
                  rule: resolveClassHwDeadlineForWeek(c, viewWeekStartISO, calendarOverrides),
                }))
                .filter((x) => x.rule && !x.rule.skipped && x.rule.dateISO === dateISO);

              return (
                <div
                  key={day}
                  ref={(el) => {
                    dayRefs.current[day] = el;
                  }}
                  className="cal-day-col"
                  style={{
                    height: canvasHeight,
                    cursor: 'crosshair',
                    background: isPast ? 'rgba(15, 23, 42, 0.45)' : undefined,
                  }}
                  onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    const hr = pointerToHour(e.clientY, dayRefs.current[day]);
                    setSelectedItem(null);
                    setContextMenu(null);
                    setEventModal(null);
                    setLastSlotAnchor({ dateISO, hour: hr });
                    setDrag({ kind: 'create', day, anchorHour: hr, currentHour: hr });
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const hr = pointerToHour(e.clientY, dayRefs.current[day]);
                    setLastSlotAnchor({ dateISO, hour: hr });
                    setContextMenu({
                      kind: 'slot',
                      x: e.clientX,
                      y: e.clientY,
                      dateISO,
                      hour: hr,
                    });
                  }}
                >
                  {Array.from({ length: totalHours }, (_, i) => (
                    <div key={i} className="cal-hour-line" style={{ top: i * PX_PER_HOUR }} />
                  ))}

                  <div
                    className="cal-peak-band"
                    style={{
                      top: toTop(profile.peakStartHour),
                      height: toHeight(profile.peakStartHour, profile.peakEndHour),
                    }}
                  />

                  {/* Overtime Start Threshold Line */}
                  {otHour >= minHour && otHour < maxHour && (
                    <div
                      className="cal-overtime-line"
                      style={{ top: toTop(otHour) }}
                      title={`Overtime / Night Break starts at ${formatHour(otHour)}`}
                    >
                      {day === 0 && (
                        <span className="cal-overtime-tag">Overtime ≥ {formatHour(otHour)}</span>
                      )}
                    </div>
                  )}

                  {profile.sleepEndHour > minHour && (
                    <div
                      className="cal-sleep-band"
                      style={{ top: 0, height: toHeight(minHour, profile.sleepEndHour) }}
                    />
                  )}
                  {profile.sleepStartHour < maxHour && (
                    <div
                      className="cal-sleep-band"
                      style={{
                        top: toTop(profile.sleepStartHour),
                        height: toHeight(profile.sleepStartHour, maxHour),
                      }}
                    >
                      <span className="cal-sleep-label">Sleep</span>
                    </div>
                  )}

                  {drag?.kind === 'create' && drag.day === day && (() => {
                    const s = Math.min(drag.anchorHour, drag.currentHour);
                    const e = Math.max(s + 0.5, Math.max(drag.anchorHour, drag.currentHour));
                    return (
                      <div
                        className="cal-ghost-block"
                        style={{ top: toTop(s), height: toHeight(s, e) }}
                      >
                        {formatHour(s)}–{formatHour(e)} (Release to choose)
                      </div>
                    );
                  })()}

                  {/* Class Sessions */}
                  {dayClasses.map((sess) => {
                    const isMovingThis =
                      drag?.kind === 'move-class' && drag.sessionId === sess.id;
                    const isResizingThis =
                      drag?.kind === 'resize-class' && drag.sessionId === sess.id;

                    if (drag?.kind === 'move-class' && drag.sessionId === sess.id && drag.day !== day) {
                      return null;
                    }

                    const start = isMovingThis ? drag.startHour : sess.startHour;
                    const end = isMovingThis
                      ? drag.startHour + drag.duration
                      : isResizingThis
                      ? drag.endHour
                      : sess.endHour;
                    const isSel =
                      selectedItem?.kind === 'class' && selectedItem.sessionId === sess.id;

                    return (
                      <div
                        key={sess.id}
                        className={`cal-class-block cal-interactive ${isSel ? 'selected' : ''}`}
                        style={{
                          top: toTop(start),
                          height: toHeight(start, end),
                          borderLeftColor: sess.cls.color,
                          background: `${sess.cls.color}30`,
                          opacity: isPast ? 0.62 : 1,
                        }}
                        onMouseDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          setContextMenu(null);
                          setSelectedItem({
                            kind: 'class',
                            classId: sess.cls.id,
                            sessionId: sess.id,
                            sourceId: sess.sourceId,
                            isRecurring: sess.isRecurring,
                            dateISO,
                          });
                          const clickHr = pointerToHour(e.clientY, dayRefs.current[day]);
                          setDrag({
                            kind: 'move-class',
                            classId: sess.cls.id,
                            sessionId: sess.id,
                            sourceId: sess.sourceId,
                            isRecurring: sess.isRecurring,
                            origDateISO: dateISO,
                            day,
                            startHour: sess.startHour,
                            duration: sess.endHour - sess.startHour,
                            offsetHours: Math.max(0, clickHr - sess.startHour),
                            startX: e.clientX,
                            startY: e.clientY,
                            moved: false,
                          });
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          const sel: SelectedItem = {
                            kind: 'class',
                            classId: sess.cls.id,
                            sessionId: sess.id,
                            sourceId: sess.sourceId,
                            isRecurring: sess.isRecurring,
                            dateISO,
                          };
                          setSelectedItem(sel);
                          openEditModalForSelected(sel);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const sel: NonNullable<SelectedItem> = {
                            kind: 'class',
                            classId: sess.cls.id,
                            sessionId: sess.id,
                            sourceId: sess.sourceId,
                            isRecurring: sess.isRecurring,
                            dateISO,
                          };
                          setSelectedItem(sel);
                          setContextMenu({
                            kind: 'event',
                            x: e.clientX,
                            y: e.clientY,
                            item: sel,
                          });
                        }}
                        title="Click to select · Right-click for actions · Drag to move"
                      >
                        <div className="cal-block-title" style={{ color: 'var(--text)' }}>
                          <BookOpen size={11} /> {sess.cls.name}
                          {!sess.isRecurring && ' (1x)'}
                        </div>
                        <div className="cal-block-time">
                          {formatHour(start)}–{formatHour(end)}
                        </div>
                        <div
                          className="cal-resize-handle"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDrag({
                              kind: 'resize-class',
                              classId: sess.cls.id,
                              sessionId: sess.id,
                              sourceId: sess.sourceId,
                              isRecurring: sess.isRecurring,
                              dateISO,
                              day,
                              startHour: sess.startHour,
                              endHour: sess.endHour,
                              moved: false,
                            });
                          }}
                        />
                      </div>
                    );
                  })}

                  {/* Study Blocks */}
                  {dayStudyBlocks.map((sb) => {
                    const isMovingThis = drag?.kind === 'move-study' && drag.id === sb.id;
                    const isResizingThis = drag?.kind === 'resize-study' && drag.id === sb.id;

                    if (drag?.kind === 'move-study' && drag.id === sb.id && drag.day !== day) {
                      return null;
                    }

                    const start = isMovingThis ? drag.startHour : sb.startHour;
                    const end = isMovingThis
                      ? drag.startHour + drag.duration
                      : isResizingThis
                      ? drag.endHour
                      : sb.endHour;
                    const isSel = selectedItem?.kind === 'study' && selectedItem.id === sb.id;

                    return (
                      <div
                        key={sb.id}
                        className={`cal-study-block cal-interactive ${isSel ? 'selected' : ''}`}
                        style={{
                          top: toTop(start),
                          height: toHeight(start, end),
                          zIndex: 3,
                          opacity: isPast ? 0.52 : 1,
                          background: sb.isRecurring
                            ? 'rgba(16, 185, 129, 0.16)'
                            : 'rgba(6, 182, 212, 0.2)',
                          borderColor: sb.isRecurring
                            ? 'rgba(16, 185, 129, 0.5)'
                            : 'rgba(34, 211, 238, 0.65)',
                        }}
                        onMouseDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          setContextMenu(null);
                          setSelectedItem({
                            kind: 'study',
                            id: sb.id,
                            sourceId: sb.sourceId,
                            isRecurring: sb.isRecurring,
                            dateISO,
                          });
                          const clickHr = pointerToHour(e.clientY, dayRefs.current[day]);
                          setDrag({
                            kind: 'move-study',
                            id: sb.id,
                            sourceId: sb.sourceId,
                            isRecurring: sb.isRecurring,
                            origDateISO: dateISO,
                            day,
                            startHour: sb.startHour,
                            duration: sb.endHour - sb.startHour,
                            offsetHours: Math.max(0, clickHr - sb.startHour),
                            startX: e.clientX,
                            startY: e.clientY,
                            moved: false,
                          });
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          const sel: SelectedItem = {
                            kind: 'study',
                            id: sb.id,
                            sourceId: sb.sourceId,
                            isRecurring: sb.isRecurring,
                            dateISO,
                          };
                          setSelectedItem(sel);
                          openEditModalForSelected(sel);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const sel: NonNullable<SelectedItem> = {
                            kind: 'study',
                            id: sb.id,
                            sourceId: sb.sourceId,
                            isRecurring: sb.isRecurring,
                            dateISO,
                          };
                          setSelectedItem(sel);
                          setContextMenu({
                            kind: 'event',
                            x: e.clientX,
                            y: e.clientY,
                            item: sel,
                          });
                        }}
                        title="Click to select · Right-click for actions · Drag to move"
                      >
                        <div className="cal-study-header">
                          <span style={{ fontWeight: 600 }}>
                            {sb.label || (sb.isRecurring ? 'Study' : '1x Study')} ·{' '}
                            {formatHour(start)}–{formatHour(end)}
                          </span>
                        </div>
                        <div
                          className="cal-resize-handle"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDrag({
                              kind: 'resize-study',
                              id: sb.id,
                              sourceId: sb.sourceId,
                              isRecurring: sb.isRecurring,
                              dateISO,
                              day,
                              startHour: sb.startHour,
                              endHour: sb.endHour,
                              moved: false,
                            });
                          }}
                        />
                      </div>
                    );
                  })}

                  {/* Exam Pins */}
                  {dayExams.map(({ cls, ex }) => {
                    const isSel = selectedItem?.kind === 'exam' && selectedItem.examId === ex.id;
                    return (
                      <button
                        key={ex.id}
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setContextMenu(null);
                          setSelectedItem({
                            kind: 'exam',
                            classId: cls.id,
                            examId: ex.id,
                            dateISO,
                          });
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          const sel: SelectedItem = {
                            kind: 'exam',
                            classId: cls.id,
                            examId: ex.id,
                            dateISO,
                          };
                          setSelectedItem(sel);
                          openEditModalForSelected(sel);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const sel: NonNullable<SelectedItem> = {
                            kind: 'exam',
                            classId: cls.id,
                            examId: ex.id,
                            dateISO,
                          };
                          setSelectedItem(sel);
                          setContextMenu({
                            kind: 'event',
                            x: e.clientX,
                            y: e.clientY,
                            item: sel,
                          });
                        }}
                        className={`cal-pin ${isSel ? 'selected-pin' : ''}`}
                        style={{
                          top: toTop(Math.min(23.5, Math.max(minHour, ex.hour))),
                          borderTopColor: cls.color,
                          pointerEvents: 'auto',
                          background: 'transparent',
                          borderLeft: 'none',
                          borderRight: 'none',
                          borderBottom: 'none',
                          padding: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                        title="Click to select · Right-click for actions"
                      >
                        <span className="cal-pin-tag" style={{ background: cls.color }}>
                          <GraduationCap size={10} /> {ex.title} ({formatHour(ex.hour)})
                        </span>
                      </button>
                    );
                  })}

                  {/* Presentation Pins */}
                  {dayPresentations.map((pres) => {
                    const cls = classes.find((c) => c.id === pres.classId);
                    const slot =
                      pres.presentationDates.find((pd) => pd.dateISO === dateISO)?.hour ??
                      pres.deadlineHour;
                    const isSel =
                      selectedItem?.kind === 'presentation' &&
                      selectedItem.assignmentId === pres.id;
                    return (
                      <button
                        key={`pres-${pres.id}`}
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setContextMenu(null);
                          setSelectedItem({
                            kind: 'presentation',
                            assignmentId: pres.id,
                            dateISO,
                          });
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          const sel: SelectedItem = {
                            kind: 'presentation',
                            assignmentId: pres.id,
                            dateISO,
                          };
                          setSelectedItem(sel);
                          openEditModalForSelected(sel);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const sel: NonNullable<SelectedItem> = {
                            kind: 'presentation',
                            assignmentId: pres.id,
                            dateISO,
                          };
                          setSelectedItem(sel);
                          setContextMenu({
                            kind: 'event',
                            x: e.clientX,
                            y: e.clientY,
                            item: sel,
                          });
                        }}
                        className={`cal-pin cal-pin-pres ${isSel ? 'selected-pin' : ''}`}
                        style={{
                          top: toTop(Math.min(23.5, Math.max(minHour, slot))),
                          pointerEvents: 'auto',
                          background: 'transparent',
                          borderLeft: 'none',
                          borderRight: 'none',
                          borderBottom: 'none',
                          padding: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                        title="Click to select · Right-click for actions"
                      >
                        <span className="cal-pin-tag" style={{ background: '#ec4899' }}>
                          <Mic size={10} /> {cls?.name ?? 'Pres'}: {pres.title} (
                          {formatHour(slot)})
                        </span>
                      </button>
                    );
                  })}

                  {/* Individual Homework Due Pins */}
                  {dayHomeworks.map((hw) => {
                    const cls = classes.find((c) => c.id === hw.classId);
                    const isSel =
                      selectedItem?.kind === 'homework' && selectedItem.assignmentId === hw.id;
                    return (
                      <button
                        key={`hw-asg-${hw.id}`}
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setContextMenu(null);
                          setSelectedItem({
                            kind: 'homework',
                            assignmentId: hw.id,
                            dateISO,
                          });
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          const sel: SelectedItem = {
                            kind: 'homework',
                            assignmentId: hw.id,
                            dateISO,
                          };
                          setSelectedItem(sel);
                          openEditModalForSelected(sel);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const sel: NonNullable<SelectedItem> = {
                            kind: 'homework',
                            assignmentId: hw.id,
                            dateISO,
                          };
                          setSelectedItem(sel);
                          setContextMenu({
                            kind: 'event',
                            x: e.clientX,
                            y: e.clientY,
                            item: sel,
                          });
                        }}
                        className={`cal-pin ${isSel ? 'selected-pin' : ''}`}
                        style={{
                          top: toTop(Math.min(23.6, Math.max(minHour, hw.deadlineHour))),
                          borderTopColor: cls?.color ?? '#3b82f6',
                          pointerEvents: 'auto',
                          background: 'transparent',
                          borderLeft: 'none',
                          borderRight: 'none',
                          borderBottom: 'none',
                          padding: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                        title="Click to select · Right-click for actions"
                      >
                        <span
                          className="cal-pin-tag"
                          style={{ background: cls?.color ?? '#3b82f6' }}
                        >
                          <FileText size={10} /> {hw.title} ({formatHour(hw.deadlineHour)})
                        </span>
                      </button>
                    );
                  })}

                  {/* Recurring Weekly HW Rule Pins */}
                  {dayHwRules.map(({ cls, rule }) => (
                    <button
                      key={`hw-rule-${cls.id}`}
                      type="button"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setContextMenu(null);
                        setSelectedItem({ kind: 'hw-rule', classId: cls.id, dateISO });
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setHwRuleModalClassId(cls.id);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const sel: NonNullable<SelectedItem> = {
                          kind: 'hw-rule',
                          classId: cls.id,
                          dateISO,
                        };
                        setSelectedItem(sel);
                        setContextMenu({
                          kind: 'event',
                          x: e.clientX,
                          y: e.clientY,
                          item: sel,
                        });
                      }}
                      className="cal-pin"
                      style={{
                        top: toTop(Math.min(23.75, Math.max(minHour, rule!.hour))),
                        borderTopColor: cls.color,
                        pointerEvents: 'auto',
                        background: 'transparent',
                        borderLeft: 'none',
                        borderRight: 'none',
                        borderBottom: 'none',
                        padding: 0,
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                      title="Click to select · Right-click for HW rule actions"
                    >
                      <span className="cal-pin-tag" style={{ background: cls.color }}>
                        <Flag size={10} /> {cls.name} HW Rule {rule!.isOverridden ? '(1x)' : ''} ·{' '}
                        {formatHour(rule!.hour)}
                      </span>
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* UNIFIED CREATE / EDIT EVENT MODAL */}
      {eventModal && (
        <div className="modal-backdrop" onMouseDown={() => setEventModal(null)}>
          <form
            className="modal-card"
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={saveEventModal}
          >
            <div className="card-header" style={{ marginBottom: 10 }}>
              <h3 className="card-title" style={{ fontSize: '1rem' }}>
                {eventModal.mode === 'create' ? (
                  <>
                    <Plus size={16} color="#818cf8" /> Create Event on{' '}
                    {formatShortDate(eventModal.dateISO, profile.todayDateISO)}
                  </>
                ) : (
                  <>
                    <Sliders size={16} color="#818cf8" /> Edit / Re-Organize Event
                  </>
                )}
              </h3>
              <div style={{ display: 'flex', gap: 6 }}>
                {eventModal.mode === 'edit' && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      const payload: ClipboardEventPayload = {
                        kind: eventModal.kind,
                        scope: eventModal.scope,
                        durationHours: Math.max(0.5, eventModal.endHour - eventModal.startHour),
                        classId: eventModal.classId,
                        title: eventModal.title || 'Copied Event',
                        practiceExamCount: eventModal.practiceExamCount,
                        autoOptimizePracticeCount: eventModal.autoOptimizePracticeCount,
                        effortSize: eventModal.effortSize,
                        splittable: eventModal.splittable,
                      };
                      setClipboard(payload);
                      setNoticeBanner(
                        `Copied "${payload.title}". Click/drag any destination slot to paste.`
                      );
                    }}
                    title="Copy event (Ctrl+C)"
                  >
                    <Copy size={13} /> Copy
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setEventModal(null)}
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            {eventModal.mode === 'create' && clipboard && (
              <div style={{ marginBottom: 12 }}>
                <button
                  type="button"
                  className="btn btn-success btn-sm"
                  style={{ width: '100%', justifyContent: 'center' }}
                  onClick={() => {
                    pasteClipboardAt(clipboard, eventModal.dateISO, eventModal.startHour);
                    setEventModal(null);
                  }}
                >
                  <ClipboardPaste size={14} /> Paste Copied &quot;{clipboard.title}&quot; (
                  {clipboard.kind}) Here
                </button>
              </div>
            )}

            {/* Event Type Segmented Control — Mutates seamlessly in both Create and Edit! */}
            <div className="muted" style={{ fontSize: '0.73rem', marginBottom: 4 }}>
              Event Type {eventModal.mode === 'edit' ? '(switch type to mutate/re-organize)' : ''}:
            </div>
            <div
              className="segmented-tabs"
              style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', marginBottom: 12 }}
            >
              {(
                [
                  { key: 'study', label: 'Study', icon: Clock },
                  { key: 'class', label: 'Class', icon: BookOpen },
                  { key: 'exam', label: 'Exam', icon: GraduationCap },
                  { key: 'presentation', label: 'Pres.', icon: Mic },
                  { key: 'homework', label: 'HW', icon: FileText },
                ] as Array<{ key: EventKind; label: string; icon: React.ElementType }>
              ).map((tab) => {
                const Icon = tab.icon;
                const active = eventModal.kind === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    className={`seg-tab ${active ? 'active' : ''}`}
                    onClick={() => {
                      let nextStart = eventModal.startHour;
                      if (tab.key === 'presentation' && eventModal.origKind !== 'class') {
                        const cls = classes.find((c) => c.id === eventModal.classId) ?? classes[0];
                        nextStart = getClassDefaultHour(cls, eventModal.dateISO, calendarOverrides);
                      }
                      setEventModal({
                        ...eventModal,
                        kind: tab.key,
                        splittable:
                          eventModal.mode === 'create'
                            ? tab.key !== 'homework'
                            : eventModal.splittable,
                        startHour: nextStart,
                        endHour: Math.max(nextStart + 0.5, eventModal.endHour),
                      });
                    }}
                  >
                    <Icon size={12} /> {tab.label}
                  </button>
                );
              })}
            </div>

            {eventModal.kind === 'study' &&
              hasClassConflict(
                eventModal.dateISO,
                eventModal.startHour,
                eventModal.endHour,
                eventModal.mode === 'edit' && eventModal.origKind === 'class'
                  ? eventModal.origSourceId
                  : undefined
              ) && (
                <div
                  style={{
                    marginBottom: 10,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'rgba(239, 68, 68, 0.16)',
                    border: '1px solid rgba(239, 68, 68, 0.45)',
                    color: '#fca5a5',
                    fontSize: '0.78rem',
                  }}
                >
                  This time overlaps a scheduled class! Study sessions cannot overlap classes.
                </div>
              )}

            {/* Recurring Modification Prompt: Modify This Only vs Modify All Future Events */}
            {eventModal.mode === 'edit' && eventModal.origIsRecurring && (
              <div
                style={{
                  marginBottom: 12,
                  padding: '9px 10px',
                  borderRadius: 9,
                  background: 'var(--bg)',
                  border: '1px solid rgba(99, 102, 241, 0.45)',
                }}
              >
                <div
                  className="muted"
                  style={{ fontSize: '0.74rem', fontWeight: 600, marginBottom: 6 }}
                >
                  This is a repeating weekly event. Apply changes to:
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      eventModal.recurringApplyMode === 'this_only' ? 'btn-primary' : ''
                    }`}
                    onClick={() =>
                      setEventModal({ ...eventModal, recurringApplyMode: 'this_only' })
                    }
                  >
                    This Event Only ({eventModal.origDateISO})
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      eventModal.recurringApplyMode === 'all_future' ? 'btn-primary' : ''
                    }`}
                    onClick={() =>
                      setEventModal({ ...eventModal, recurringApplyMode: 'all_future' })
                    }
                  >
                    This &amp; All Future Events
                  </button>
                </div>
              </div>
            )}

            <div className="form-row" style={{ marginBottom: 12 }}>
              <div className="field">
                <label>Date</label>
                <QuickDatePicker
                  value={eventModal.dateISO}
                  todayDateISO={profile.todayDateISO}
                  onChange={(iso) => setEventModal({ ...eventModal, dateISO: iso })}
                />
              </div>
              <div className="field">
                <label>Start / Due Time</label>
                <QuickTimePicker
                  valueHour={eventModal.startHour}
                  allowEndOfDay={eventModal.kind === 'homework'}
                  onChange={(hr) =>
                    setEventModal({
                      ...eventModal,
                      startHour: hr,
                      endHour: Math.max(hr + 0.5, eventModal.endHour),
                    })
                  }
                />
              </div>
              {(eventModal.kind === 'study' || eventModal.kind === 'class') && (
                <div className="field">
                  <label>End Time</label>
                  <QuickTimePicker
                    valueHour={eventModal.endHour}
                    minHour={eventModal.startHour + 0.5}
                    allowEndOfDay={false}
                    onChange={(hr) => setEventModal({ ...eventModal, endHour: hr })}
                  />
                </div>
              )}
            </div>

            {eventModal.kind !== 'study' && (
              <div className="form-row" style={{ marginBottom: 12 }}>
                <div className="field" style={{ flex: 1 }}>
                  <label>Class</label>
                  <select
                    value={eventModal.classId}
                    onChange={(e) => setEventModal({ ...eventModal, classId: e.target.value })}
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                    <option value="">+ Create New Class...</option>
                  </select>
                </div>
                {(!eventModal.classId || classes.length === 0) && (
                  <div className="field" style={{ flex: 1 }}>
                    <label>New Class Name</label>
                    <input
                      type="text"
                      placeholder="e.g., Physics 101"
                      value={eventModal.newClassName}
                      onChange={(e) =>
                        setEventModal({ ...eventModal, newClassName: e.target.value })
                      }
                    />
                  </div>
                )}
              </div>
            )}

            {eventModal.kind !== 'class' && (
              <div className="field" style={{ marginBottom: 12 }}>
                <label>
                  {eventModal.kind === 'study'
                    ? 'Label'
                    : eventModal.kind === 'exam'
                    ? 'Exam Title'
                    : eventModal.kind === 'presentation'
                    ? 'Presentation Title'
                    : 'Homework Title'}
                </label>
                <input
                  type="text"
                  placeholder="Title..."
                  value={eventModal.title}
                  onChange={(e) => setEventModal({ ...eventModal, title: e.target.value })}
                />
              </div>
            )}

            {eventModal.kind === 'exam' && (
              <div className="form-row" style={{ marginBottom: 12, alignItems: 'center' }}>
                <div className="field" style={{ width: 130 }}>
                  <label>Practice Exams</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={eventModal.practiceExamCount}
                    onChange={(e) =>
                      setEventModal({
                        ...eventModal,
                        practiceExamCount: Math.max(0, Number(e.target.value)),
                      })
                    }
                  />
                </div>
                <label className="pill-toggle">
                  <input
                    type="checkbox"
                    checked={eventModal.autoOptimizePracticeCount}
                    onChange={(e) =>
                      setEventModal({
                        ...eventModal,
                        autoOptimizePracticeCount: e.target.checked,
                      })
                    }
                  />
                  Auto-optimize optimal #
                </label>
              </div>
            )}

            {(eventModal.kind === 'homework' || eventModal.kind === 'presentation') && (
              <div className="form-row" style={{ marginBottom: 12, alignItems: 'center' }}>
                <div className="field" style={{ width: 175 }}>
                  <label>Approx. Effort</label>
                  <select
                    value={eventModal.effortSize}
                    onChange={(e) =>
                      setEventModal({
                        ...eventModal,
                        effortSize: e.target.value as Exclude<EffortSize, 'custom'>,
                      })
                    }
                  >
                    {(Object.keys(EFFORT_PRESETS) as Array<Exclude<EffortSize, 'custom'>>).map(
                      (k) => (
                        <option key={k} value={k}>
                          {EFFORT_PRESETS[k].label}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <label className="pill-toggle">
                  <input
                    type="checkbox"
                    checked={eventModal.splittable}
                    onChange={(e) =>
                      setEventModal({ ...eventModal, splittable: e.target.checked })
                    }
                  />
                  Splittable across sessions
                </label>
              </div>
            )}

            {(eventModal.kind === 'study' || eventModal.kind === 'class') && (
              <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${
                    eventModal.scope === 'recurring' ? 'btn-primary' : ''
                  }`}
                  onClick={() => setEventModal({ ...eventModal, scope: 'recurring' })}
                >
                  Repeat Weekly ({WEEKDAY_NAMES[getWeekdayFromISO(eventModal.dateISO)]})
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${
                    eventModal.scope === 'one_time' ? 'btn-primary' : ''
                  }`}
                  onClick={() => setEventModal({ ...eventModal, scope: 'one_time' })}
                >
                  One-Time ({eventModal.dateISO})
                </button>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              {eventModal.mode === 'edit' ? (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() =>
                    deleteSelectedItem(
                      eventModal.origIsRecurring ? eventModal.recurringApplyMode : undefined
                    )
                  }
                >
                  <Trash2 size={13} />{' '}
                  {eventModal.origIsRecurring
                    ? eventModal.recurringApplyMode === 'this_only'
                      ? 'Delete This Date Only'
                      : 'Delete This & All Future'
                    : 'Delete Event'}
                </button>
              ) : (
                <span />
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setEventModal(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm">
                  {eventModal.mode === 'create' ? 'Create Event' : 'Save Changes'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Weekly HW Rule Single-Week Override Modal */}
      {hwRuleModalClass && (() => {
        const hwRule = resolveClassHwDeadlineForWeek(
          hwRuleModalClass,
          viewWeekStartISO,
          calendarOverrides
        );
        if (!hwRule) return null;
        const key = `${hwRuleModalClass.id}_${viewWeekStartISO}`;
        return (
          <div className="modal-backdrop" onMouseDown={() => setHwRuleModalClassId(null)}>
            <div className="modal-card" onMouseDown={(e) => e.stopPropagation()}>
              <div className="card-header" style={{ marginBottom: 10 }}>
                <h3 className="card-title" style={{ fontSize: '0.98rem' }}>
                  <Flag size={16} color={hwRuleModalClass.color} /> {hwRuleModalClass.name} HW
                  (This Week)
                </h3>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setHwRuleModalClassId(null)}
                >
                  <X size={14} />
                </button>
              </div>
              <div className="form-row" style={{ marginBottom: 12 }}>
                <div className="field">
                  <label>Due Date (Week of {viewWeekStartISO})</label>
                  <QuickDatePicker
                    value={hwRule.dateISO}
                    minDateISO={viewWeekStartISO}
                    todayDateISO={profile.todayDateISO}
                    onChange={(iso) =>
                      onChangeCalendarOverrides({
                        ...calendarOverrides,
                        recurringHwOverrides: {
                          ...calendarOverrides.recurringHwOverrides,
                          [key]: {
                            deadlineDateISO: iso,
                            deadlineHour: hwRule.hour,
                          },
                        },
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label>Due Time</label>
                  <QuickTimePicker
                    valueHour={hwRule.hour}
                    onChange={(hr) =>
                      onChangeCalendarOverrides({
                        ...calendarOverrides,
                        recurringHwOverrides: {
                          ...calendarOverrides.recurringHwOverrides,
                          [key]: {
                            deadlineDateISO: hwRule.dateISO,
                            deadlineHour: hr,
                          },
                        },
                      })
                    }
                  />
                </div>
              </div>
              {hwRule.isOverridden && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const nextOv = { ...calendarOverrides.recurringHwOverrides };
                    delete nextOv[key];
                    onChangeCalendarOverrides({
                      ...calendarOverrides,
                      recurringHwOverrides: nextOv,
                    });
                  }}
                >
                  Reset to Weekly Default
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* RIGHT-CLICK FLOATING CONTEXT MENU */}
      {contextMenu && (
        <div
          className="context-menu"
          style={{
            top: Math.min(window.innerHeight - 230, Math.max(8, contextMenu.y)),
            left: Math.min(window.innerWidth - 220, Math.max(8, contextMenu.x)),
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {contextMenu.kind === 'event' ? (
            <>
              <button
                type="button"
                className="ctx-item"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  setSelectedItem(target);
                  openEditModalForSelected(target);
                }}
              >
                <Sliders size={13} />{' '}
                {contextMenu.item.kind === 'hw-rule'
                  ? 'Edit HW Rule This Week…'
                  : 'Edit / Mutate Event…'}
              </button>
              {contextMenu.item.kind !== 'hw-rule' && (
                <>
                  <button
                    type="button"
                    className="ctx-item"
                    onClick={() => {
                      const payload = buildPayloadFromSelected();
                      setContextMenu(null);
                      if (payload) {
                        setClipboard(payload);
                        setNoticeBanner(
                          `Copied "${payload.title}". Right-click any slot to Paste (or Ctrl+V).`
                        );
                      }
                    }}
                  >
                    <Copy size={13} /> Copy Event (Ctrl+C)
                  </button>
                  <button
                    type="button"
                    className="ctx-item"
                    onClick={() => {
                      const payload = buildPayloadFromSelected();
                      const srcDate = contextMenu.item.dateISO;
                      setContextMenu(null);
                      if (payload) {
                        const nextDate = addDaysISO(srcDate, 1);
                        const defaultHr =
                          contextMenu.item.kind === 'presentation'
                            ? getClassDefaultHour(
                                classes.find((c) => c.id === payload.classId),
                                nextDate,
                                calendarOverrides
                              )
                            : lastSlotAnchor.hour;
                        pasteClipboardAt(payload, nextDate, defaultHr);
                      }
                    }}
                  >
                    <ClipboardPaste size={13} /> Duplicate Next Day
                  </button>
                  <div className="ctx-divider" />
                  {(contextMenu.item.kind === 'study' || contextMenu.item.kind === 'class') &&
                  contextMenu.item.isRecurring ? (
                    <>
                      <button
                        type="button"
                        className="ctx-item ctx-danger"
                        onClick={() => {
                          setContextMenu(null);
                          deleteSelectedItem('this_only');
                        }}
                      >
                        <Trash2 size={13} /> Delete This Date Only
                      </button>
                      <button
                        type="button"
                        className="ctx-item ctx-danger"
                        onClick={() => {
                          setContextMenu(null);
                          deleteSelectedItem('all_future');
                        }}
                      >
                        <Trash2 size={13} /> Delete This &amp; All Future
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="ctx-item ctx-danger"
                      onClick={() => {
                        setContextMenu(null);
                        deleteSelectedItem();
                      }}
                    >
                      <Trash2 size={13} /> Delete Event (Del)
                    </button>
                  )}
                </>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="ctx-item"
                onClick={() => {
                  const { dateISO, hour } = contextMenu;
                  setContextMenu(null);
                  const conflict = hasClassConflict(dateISO, hour, Math.min(23.75, hour + 1.5));
                  setEventModal({
                    mode: 'create',
                    origDateISO: dateISO,
                    origIsRecurring: false,
                    kind: conflict ? 'exam' : 'study',
                    scope: viewWeekStartISO === thisWeekMondayISO ? editScope : 'one_time',
                    recurringApplyMode: 'this_only',
                    dateISO,
                    startHour: hour,
                    endHour: Math.min(23.75, hour + 1.5),
                    classId: activeClassId,
                    newClassName: '',
                    title: '',
                    practiceExamCount: 2,
                    autoOptimizePracticeCount: true,
                    effortSize: 'm',
                    splittable: false,
                  });
                }}
              >
                <Plus size={13} /> Create Event at {formatHour(contextMenu.hour)}…
              </button>
              {clipboard && (
                <button
                  type="button"
                  className="ctx-item"
                  onClick={() => {
                    const { dateISO, hour } = contextMenu;
                    setContextMenu(null);
                    pasteClipboardAt(clipboard, dateISO, hour);
                  }}
                >
                  <ClipboardPaste size={13} /> Paste &quot;{clipboard.title}&quot; at{' '}
                  {formatHour(contextMenu.hour)}
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* DELETE KEY SCOPE PROMPT FOR RECURRING EVENTS */}
      {pendingDeleteItem && (
        <div className="modal-backdrop" onMouseDown={() => setPendingDeleteItem(null)}>
          <div className="modal-card" onMouseDown={(e) => e.stopPropagation()}>
            <div className="card-header" style={{ marginBottom: 10 }}>
              <h3 className="card-title" style={{ fontSize: '0.98rem' }}>
                <Trash2 size={16} color="#f87171" /> Delete Repeating Event
              </h3>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setPendingDeleteItem(null)}
              >
                <X size={14} />
              </button>
            </div>
            <p className="muted" style={{ marginBottom: 14 }}>
              This is a repeating weekly event. Do you want to delete only{' '}
              <strong>{pendingDeleteItem.dateISO}</strong> or delete this &amp; all future weeks?
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setPendingDeleteItem(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ borderColor: 'rgba(245, 158, 11, 0.5)', color: '#fcd34d' }}
                onClick={() => {
                  setPendingDeleteItem(null);
                  deleteSelectedItem('this_only');
                }}
              >
                Delete This Event Only ({pendingDeleteItem.dateISO})
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  setPendingDeleteItem(null);
                  deleteSelectedItem('all_future');
                }}
              >
                Delete This &amp; All Future Events
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

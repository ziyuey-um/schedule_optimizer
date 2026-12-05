import React, { useEffect, useState } from 'react';
import { ClipboardList, FileText, GraduationCap, Mic, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  Assignment,
  AssignmentType,
  CalendarOverrides,
  CourseClass,
  EffortSize,
  ExamStudyConfig,
  StudentProfile,
} from '../types/scheduler';
import { EFFORT_PRESETS } from '../engine/cognitiveCurves';
import {
  addDaysISO,
  examMilestoneToAssignment,
  formatHour,
  formatShortDate,
  getClassDefaultHour,
  resolveClassHwDeadlineForWeek,
} from '../engine/studyBlockGenerator';
import { InfoTip } from './InfoTip';
import { QuickDatePicker, QuickTimePicker } from './DateTimeQuickPicker';

interface AssignmentsPanelProps {
  assignments: Assignment[];
  classes: CourseClass[];
  calendarOverrides: CalendarOverrides;
  profile: StudentProfile;
  onChangeAssignments: (next: Assignment[]) => void;
}

const DEFAULT_MEMORY_WEIGHT: Record<AssignmentType, number> = {
  homework: 0.3,
  exam: 1.0,
  presentation: 0.85,
};

function defaultExamConfig(classHomeworks: Assignment[]): ExamStudyConfig {
  return {
    reviewNotesAndHw: true,
    reviewEffortHours: 2.0,
    practiceExamCount: 2,
    autoOptimizePracticeCount: true,
    practiceExamHours: 1.25,
    linkedHomeworkIds: classHomeworks.map((h) => h.id),
  };
}

export const AssignmentsPanel: React.FC<AssignmentsPanelProps> = ({
  assignments,
  classes,
  calendarOverrides,
  profile,
  onChangeAssignments,
}) => {
  const weekStartISO = profile.todayDateISO;
  const maxDateISO = addDaysISO(weekStartISO, profile.horizonDays - 1);
  const earliestAllowedISO = profile.todayDateISO;

  const [title, setTitle] = useState('');
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [type, setType] = useState<AssignmentType>('homework');
  const [effortSize, setEffortSize] = useState<Exclude<EffortSize, 'custom'>>('m');
  const [practiceExamCount, setPracticeExamCount] = useState(2);
  const [autoOptimizePracticeCount, setAutoOptimizePracticeCount] = useState(true);
  const [deadlineDateISO, setDeadlineDateISO] = useState(() => {
    const candidate = addDaysISO(weekStartISO, 3);
    return candidate >= earliestAllowedISO ? candidate : maxDateISO;
  });
  const [deadlineHour, setDeadlineHour] = useState(23.98);
  const [inheritClassHwDeadline, setInheritClassHwDeadline] = useState(true);
  const [difficultyOverride, setDifficultyOverride] = useState<number | null>(null);
  const [splittable, setSplittable] = useState(false);

  // Sync default deadline whenever the active Mon–Sun planning week changes on Page 1
  useEffect(() => {
    setDeadlineDateISO((prev) => {
      if (prev >= earliestAllowedISO && prev <= maxDateISO) return prev;
      const mid = addDaysISO(weekStartISO, 3);
      return mid >= earliestAllowedISO ? mid : maxDateISO;
    });
  }, [weekStartISO, earliestAllowedISO, maxDateISO]);

  const classMap = new Map(classes.map((c) => [c.id, c]));

  const addAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || classes.length === 0) return;

    const chosenClassId = classMap.has(classId) ? classId : classes[0].id;
    const chosenClass = classMap.get(chosenClassId);
    const preset = EFFORT_PRESETS[effortSize];
    const classHws = assignments.filter(
      (a) => a.classId === chosenClassId && a.type === 'homework'
    );

    let finalDate = deadlineDateISO;
    let finalHour = deadlineHour;
    let useInherit = false;
    if (type === 'homework' && inheritClassHwDeadline && chosenClass) {
      const rule = resolveClassHwDeadlineForWeek(chosenClass, weekStartISO, calendarOverrides);
      if (rule && !rule.skipped) {
        finalDate = rule.dateISO;
        finalHour = rule.hour;
        useInherit = true;
      }
    }

    const newItem: Assignment = {
      id: `asg-${Date.now()}`,
      classId: chosenClassId,
      title: title.trim(),
      type,
      effortSize,
      minHours: preset.minHours,
      likelyHours: type === 'exam' ? 2.0 + practiceExamCount * 1.25 : preset.likelyHours,
      maxHours: type === 'exam' ? 2.5 + practiceExamCount * 1.5 : preset.maxHours,
      deadlineDateISO: finalDate,
      deadlineHour: finalHour,
      inheritClassHwDeadline: useInherit,
      difficultyOverride,
      splittable,
      minChunkHours: splittable ? 1.0 : preset.likelyHours,
      memoryWeight: DEFAULT_MEMORY_WEIGHT[type],
      remainingFraction: 1,
      presentationDates: [],
      examConfig:
        type === 'exam'
          ? {
              ...defaultExamConfig(classHws),
              practiceExamCount,
              autoOptimizePracticeCount,
            }
          : undefined,
    };

    onChangeAssignments([...assignments, newItem]);
    setTitle('');
  };

  const updateAssignment = (id: string, patch: Partial<Assignment>) => {
    onChangeAssignments(assignments.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  const applyEffortSize = (a: Assignment, size: EffortSize) => {
    if (size === 'custom') {
      updateAssignment(a.id, { effortSize: 'custom' });
      return;
    }
    const p = EFFORT_PRESETS[size];
    updateAssignment(a.id, {
      effortSize: size,
      minHours: p.minHours,
      likelyHours: p.likelyHours,
      maxHours: p.maxHours,
    });
  };

  const addPresentationDate = (a: Assignment) => {
    const cls = classMap.get(a.classId);
    const lastISO =
      a.presentationDates.length > 0
        ? a.presentationDates[a.presentationDates.length - 1].dateISO
        : a.deadlineDateISO;
    const candidateISO = addDaysISO(lastISO, 1);
    const clampedISO = candidateISO > maxDateISO ? maxDateISO : candidateISO;
    const defaultHr = getClassDefaultHour(cls, clampedISO, calendarOverrides);
    updateAssignment(a.id, {
      presentationDates: [
        ...a.presentationDates,
        { id: `pd-${Date.now()}`, dateISO: clampedISO, hour: defaultHr, weight: 1 },
      ],
    });
  };

  const removePresentationDate = (a: Assignment, pdId: string) => {
    updateAssignment(a.id, {
      presentationDates: a.presentationDates.filter((p) => p.id !== pdId),
    });
  };

  if (classes.length === 0) {
    return (
      <div className="card">
        <p className="muted" style={{ margin: 0 }}>
          No classes defined yet. Go to <strong>1. Schedule</strong> and add at least one class
          first.
        </p>
      </div>
    );
  }

  // Class exams falling inside this planning week that aren't explicitly customized in assignments yet
  const weekClassExams = classes.flatMap((cls) =>
    cls.exams
      .filter((ex) => ex.dateISO >= weekStartISO && ex.dateISO <= maxDateISO)
      .filter(
        (ex) =>
          !assignments.some(
            (a) =>
              a.type === 'exam' &&
              a.classId === cls.id &&
              a.deadlineDateISO === ex.dateISO &&
              a.title.toLowerCase() === ex.title.toLowerCase()
          )
      )
      .map((ex) => ({ cls, ex }))
  );

  const selectedCreateClass = classMap.get(classId) ?? classes[0];
  const selectedCreateHwRule = selectedCreateClass
    ? resolveClassHwDeadlineForWeek(selectedCreateClass, weekStartISO, calendarOverrides)
    : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <ClipboardList size={18} /> Assignments for{' '}
              {formatShortDate(weekStartISO, profile.todayDateISO)} –{' '}
              {formatShortDate(maxDateISO, profile.todayDateISO)}
            </h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              All fields remain editable after adding. Homeworks can inherit your class&apos;s
              global weekday due date (or alter just this week). Exams can auto-optimize the best
              number of practice exams.
            </p>
          </div>
        </div>

        <form onSubmit={addAssignment} className="form-row">
          <div className="field" style={{ flex: '1 1 200px' }}>
            <label>Title</label>
            <input
              type="text"
              placeholder="e.g., Midterm, Problem Set 6, Pitch Deck"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="field" style={{ width: 165 }}>
            <label>Class</label>
            <select
              value={classId}
              onChange={(e) => {
                const nextClsId = e.target.value;
                setClassId(nextClsId);
                if (type === 'presentation') {
                  const cls = classMap.get(nextClsId);
                  setDeadlineHour(getClassDefaultHour(cls, deadlineDateISO, calendarOverrides));
                }
              }}
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (#{c.difficultyRank}/{classes.length})
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ width: 140 }}>
            <label>Type</label>
            <select
              value={type}
              onChange={(e) => {
                const next = e.target.value as AssignmentType;
                setType(next);
                setSplittable(next !== 'homework');
                if (next === 'presentation') {
                  const cls = classMap.get(classId) ?? classes[0];
                  setDeadlineHour(getClassDefaultHour(cls, deadlineDateISO, calendarOverrides));
                } else if (next === 'exam') {
                  setDeadlineHour(10);
                } else {
                  setDeadlineHour(23.98);
                }
              }}
            >
              <option value="homework">Homework</option>
              <option value="exam">Exam (Self-Study)</option>
              <option value="presentation">Presentation</option>
            </select>
          </div>
          {type === 'exam' ? (
            <>
              <div className="field" style={{ width: 130 }}>
                <label>Practice Exams</label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={practiceExamCount}
                  onChange={(e) => setPracticeExamCount(Math.max(0, Number(e.target.value)))}
                />
              </div>
              <label className="pill-toggle" style={{ paddingBottom: 8 }}>
                <input
                  type="checkbox"
                  checked={autoOptimizePracticeCount}
                  onChange={(e) => setAutoOptimizePracticeCount(e.target.checked)}
                />
                Auto-optimize #
                <InfoTip text="Picks the optimal number of practice exams using diminishing-returns retrieval curves vs. time & fatigue cost." />
              </label>
            </>
          ) : (
            <div className="field" style={{ width: 165 }}>
              <label>
                Approx. Effort
                <InfoTip text="Rough effort tier because exact duration isn't known upfront." />
              </label>
              <select
                value={effortSize}
                onChange={(e) => setEffortSize(e.target.value as Exclude<EffortSize, 'custom'>)}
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
          )}

          <div className="field" style={{ width: 165 }}>
            <label>
              Difficulty
              <InfoTip text="Inherits class difficulty by default, or pick a 1–5 override." />
            </label>
            <select
              value={difficultyOverride ?? 'inherit'}
              onChange={(e) =>
                setDifficultyOverride(
                  e.target.value === 'inherit' ? null : Number(e.target.value)
                )
              }
            >
              <option value="inherit">Inherit from Class</option>
              <option value="5">5 — Very Hard</option>
              <option value="4">4 — Hard</option>
              <option value="3">3 — Moderate</option>
              <option value="2">2 — Easy</option>
              <option value="1">1 — Very Easy</option>
            </select>
          </div>

          {type === 'homework' && selectedCreateHwRule && !selectedCreateHwRule.skipped && (
            <label className="pill-toggle" style={{ paddingBottom: 8 }}>
              <input
                type="checkbox"
                checked={inheritClassHwDeadline}
                onChange={(e) => setInheritClassHwDeadline(e.target.checked)}
              />
              Inherit {selectedCreateClass.name} Due Day (
              {formatShortDate(selectedCreateHwRule.dateISO, profile.todayDateISO)})
            </label>
          )}

          {!(type === 'homework' && selectedCreateHwRule && inheritClassHwDeadline) && (
            <>
              <div className="field" style={{ minWidth: 135 }}>
                <label>{type === 'exam' ? 'Exam Date' : 'Due Date'}</label>
                <QuickDatePicker
                  value={deadlineDateISO}
                  minDateISO={earliestAllowedISO}
                  todayDateISO={profile.todayDateISO}
                  onChange={(iso) => setDeadlineDateISO(iso)}
                />
              </div>
              <div className="field" style={{ minWidth: 115 }}>
                <label>{type === 'exam' ? 'Exam Start Time' : 'Due Time'}</label>
                <QuickTimePicker
                  valueHour={deadlineHour}
                  allowEndOfDay={type !== 'exam'}
                  onChange={(hr) => setDeadlineHour(hr)}
                />
              </div>
            </>
          )}

          <label className="pill-toggle" style={{ paddingBottom: 8 }}>
            <input
              type="checkbox"
              checked={splittable}
              onChange={(e) => setSplittable(e.target.checked)}
            />
            Splittable
          </label>
          <button type="submit" className="btn btn-primary">
            <Plus size={15} /> Add
          </button>
        </form>
      </div>

      {/* Auto-projected Class Exams from Page 1 */}
      {weekClassExams.length > 0 && (
        <div className="card" style={{ borderColor: 'rgba(245, 158, 11, 0.45)' }}>
          <div className="card-header" style={{ marginBottom: 8 }}>
            <h3 className="card-title" style={{ fontSize: '0.94rem' }}>
              <GraduationCap size={17} color="#fbbf24" /> Scheduled Class Exams This Week (Auto-Included)
            </h3>
            <span className="muted">From Page 1 Class Exams</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {weekClassExams.map(({ cls, ex }) => (
              <div
                key={ex.id}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 12px',
                  borderRadius: 8,
                  background: 'var(--surface-2)',
                  borderLeft: `4px solid ${cls.color}`,
                }}
              >
                <div>
                  <strong>{ex.title}</strong>{' '}
                  <span className="muted">
                    ({cls.name}) · {formatShortDate(ex.dateISO, profile.todayDateISO)} at{' '}
                    {formatHour(ex.hour)} · {ex.practiceExamCount} practice exams provided (
                    {ex.autoOptimizePracticeCount ? 'Auto-optimize #' : 'Use all'})
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() =>
                    onChangeAssignments([
                      ...assignments,
                      examMilestoneToAssignment(cls, ex, assignments),
                    ])
                  }
                >
                  Customize Exam Settings Here
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Editable Assignment Cards */}
      {assignments.map((a) => {
        const cls = classMap.get(a.classId);
        const sameClassHws = assignments.filter(
          (h) => h.classId === a.classId && h.type === 'homework'
        );
        const hwRule =
          cls && a.type === 'homework'
            ? resolveClassHwDeadlineForWeek(cls, weekStartISO, calendarOverrides)
            : null;
        const effectiveDateISO =
          a.type === 'homework' && a.inheritClassHwDeadline && hwRule && !hwRule.skipped
            ? hwRule.dateISO
            : a.deadlineDateISO;
        const effectiveHour =
          a.type === 'homework' && a.inheritClassHwDeadline && hwRule && !hwRule.skipped
            ? hwRule.hour
            : a.deadlineHour;

        return (
          <div
            key={a.id}
            className="card"
            style={{ borderLeft: `4px solid ${cls?.color ?? '#6366f1'}` }}
          >
            <div className="card-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: 1 }}>
                <span
                  className={`badge ${
                    a.type === 'exam'
                      ? 'badge-exam'
                      : a.type === 'presentation'
                      ? 'badge-pres'
                      : 'badge-hw'
                  }`}
                >
                  {a.type === 'exam' ? (
                    <>
                      <GraduationCap size={12} /> EXAM
                    </>
                  ) : a.type === 'presentation' ? (
                    <>
                      <Mic size={12} /> PRESENTATION
                    </>
                  ) : (
                    <>
                      <FileText size={12} /> HOMEWORK
                    </>
                  )}
                </span>
                <input
                  type="text"
                  value={a.title}
                  onChange={(e) => updateAssignment(a.id, { title: e.target.value })}
                  aria-label="Edit assignment title"
                  style={{
                    background: 'var(--bg)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)',
                    fontSize: '0.96rem',
                    fontWeight: 700,
                    padding: '4px 9px',
                    borderRadius: 7,
                    minWidth: 220,
                    flex: '0 1 320px',
                  }}
                />
                <span className="muted">
                  {cls?.name ?? 'Unknown'} ·{' '}
                  {a.difficultyOverride !== null
                    ? `Custom Difficulty ${a.difficultyOverride}/5`
                    : `Inherited Class Difficulty #${cls?.difficultyRank ?? '?'}/${classes.length}`}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => onChangeAssignments(assignments.filter((x) => x.id !== a.id))}
              >
                <Trash2 size={14} /> Remove
              </button>
            </div>

            <div className="form-row">
              <div className="field" style={{ width: 165 }}>
                <label>Class</label>
                <select
                  value={a.classId}
                  onChange={(e) => updateAssignment(a.id, { classId: e.target.value })}
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field" style={{ width: 135 }}>
                <label>Type</label>
                <select
                  value={a.type}
                  onChange={(e) => {
                    const nextType = e.target.value as AssignmentType;
                    const nextPresHour =
                      nextType === 'presentation'
                        ? getClassDefaultHour(cls, a.deadlineDateISO, calendarOverrides)
                        : a.deadlineHour;
                    updateAssignment(a.id, {
                      type: nextType,
                      memoryWeight: DEFAULT_MEMORY_WEIGHT[nextType],
                      deadlineHour: nextPresHour,
                      examConfig:
                        nextType === 'exam'
                          ? a.examConfig ?? defaultExamConfig(sameClassHws)
                          : undefined,
                      presentationDates:
                        nextType === 'presentation' ? a.presentationDates : [],
                    });
                  }}
                >
                  <option value="homework">Homework</option>
                  <option value="exam">Exam (Self-Study)</option>
                  <option value="presentation">Presentation</option>
                </select>
              </div>

              <div className="field" style={{ width: 175 }}>
                <label>
                  Difficulty
                  <InfoTip text="Inherited from class rank by default; override here to re-rank this assignment." />
                </label>
                <select
                  value={a.difficultyOverride ?? 'inherit'}
                  onChange={(e) =>
                    updateAssignment(a.id, {
                      difficultyOverride:
                        e.target.value === 'inherit' ? null : Number(e.target.value),
                    })
                  }
                >
                  <option value="inherit">
                    Inherit ({cls?.name ?? 'Class'} #{cls?.difficultyRank ?? '?'})
                  </option>
                  <option value="5">5 — Very Hard</option>
                  <option value="4">4 — Hard</option>
                  <option value="3">3 — Moderate</option>
                  <option value="2">2 — Easy</option>
                  <option value="1">1 — Very Easy</option>
                </select>
              </div>

              {a.type !== 'exam' && (
                <>
                  <div className="field" style={{ width: 165 }}>
                    <label>Approx. Effort</label>
                    <select
                      value={a.effortSize}
                      onChange={(e) => applyEffortSize(a, e.target.value as EffortSize)}
                    >
                      {(Object.keys(EFFORT_PRESETS) as Array<Exclude<EffortSize, 'custom'>>).map(
                        (k) => (
                          <option key={k} value={k}>
                            {EFFORT_PRESETS[k].label}
                          </option>
                        )
                      )}
                      <option value="custom">Custom Range</option>
                    </select>
                  </div>

                  {a.effortSize === 'custom' && (
                    <div className="field" style={{ width: 205 }}>
                      <label>Min / Likely / Max (hrs)</label>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <input
                          type="number"
                          step={0.25}
                          min={0.25}
                          value={a.minHours}
                          onChange={(e) =>
                            updateAssignment(a.id, { minHours: Number(e.target.value) })
                          }
                          style={{ width: 64 }}
                        />
                        <input
                          type="number"
                          step={0.25}
                          min={0.25}
                          value={a.likelyHours}
                          onChange={(e) =>
                            updateAssignment(a.id, { likelyHours: Number(e.target.value) })
                          }
                          style={{ width: 64 }}
                        />
                        <input
                          type="number"
                          step={0.25}
                          min={0.25}
                          value={a.maxHours}
                          onChange={(e) =>
                            updateAssignment(a.id, { maxHours: Number(e.target.value) })
                          }
                          style={{ width: 64 }}
                        />
                      </div>
                    </div>
                  )}
                </>
              )}

              {a.type === 'homework' && hwRule && !hwRule.skipped && (
                <label className="pill-toggle" style={{ paddingBottom: 8 }}>
                  <input
                    type="checkbox"
                    checked={!!a.inheritClassHwDeadline}
                    onChange={(e) =>
                      updateAssignment(a.id, {
                        inheritClassHwDeadline: e.target.checked,
                        deadlineDateISO: e.target.checked ? hwRule.dateISO : a.deadlineDateISO,
                        deadlineHour: e.target.checked ? hwRule.hour : a.deadlineHour,
                      })
                    }
                  />
                  Inherit Weekly Due Day
                  <InfoTip text="Uses the class's weekly homework due weekday. Uncheck or edit the date below to override only this week's assignment." />
                </label>
              )}

              <div className="field" style={{ minWidth: 135 }}>
                <label>{a.type === 'exam' ? 'Exam Date' : 'Due Date'}</label>
                <QuickDatePicker
                  value={effectiveDateISO}
                  minDateISO={earliestAllowedISO}
                  todayDateISO={profile.todayDateISO}
                  onChange={(newISO) => {
                    updateAssignment(a.id, {
                      inheritClassHwDeadline: false,
                      deadlineDateISO: newISO,
                      presentationDates: a.presentationDates.map((pd) =>
                        pd.dateISO < newISO ? { ...pd, dateISO: newISO } : pd
                      ),
                    });
                  }}
                />
              </div>

              <div className="field" style={{ minWidth: 115 }}>
                <label>{a.type === 'exam' ? 'Exam Start Time' : 'Due Time'}</label>
                <QuickTimePicker
                  valueHour={effectiveHour}
                  allowEndOfDay={a.type !== 'exam'}
                  onChange={(hr) =>
                    updateAssignment(a.id, {
                      inheritClassHwDeadline: false,
                      deadlineHour: hr,
                    })
                  }
                />
              </div>

              <div className="field" style={{ width: 130 }}>
                <label>
                  Memory Priority ({Math.round(a.memoryWeight * 100)}%)
                  <InfoTip text="How heavily the optimizer prioritizes retention for this task." />
                </label>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={a.memoryWeight}
                  onChange={(e) =>
                    updateAssignment(a.id, { memoryWeight: Number(e.target.value) })
                  }
                />
              </div>

              <label className="pill-toggle" style={{ paddingBottom: 8 }}>
                <input
                  type="checkbox"
                  checked={a.splittable}
                  onChange={(e) => updateAssignment(a.id, { splittable: e.target.checked })}
                />
                Allow spacing split
              </label>

              {a.splittable && (
                <div className="field" style={{ width: 100 }}>
                  <label>Min Chunk (h)</label>
                  <input
                    type="number"
                    step={0.25}
                    min={0.5}
                    max={4}
                    value={a.minChunkHours}
                    onChange={(e) =>
                      updateAssignment(a.id, {
                        minChunkHours: Math.max(0.5, Number(e.target.value)),
                      })
                    }
                  />
                </div>
              )}
            </div>

            {a.type === 'exam' && (
              <div
                style={{
                  marginTop: 12,
                  paddingTop: 12,
                  borderTop: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div className="muted" style={{ fontWeight: 600 }}>
                  Self-Directed Exam Preparation (Notes &amp; HW Review + Provided Practice Exams)
                </div>
                <div className="form-row">
                  <label className="pill-toggle" style={{ paddingBottom: 8 }}>
                    <input
                      type="checkbox"
                      checked={a.examConfig?.reviewNotesAndHw ?? true}
                      onChange={(e) => {
                        const prevCfg = a.examConfig ?? defaultExamConfig(sameClassHws);
                        const nextCfg = { ...prevCfg, reviewNotesAndHw: e.target.checked };
                        updateAssignment(a.id, {
                          examConfig: nextCfg,
                          likelyHours:
                            (nextCfg.reviewNotesAndHw ? nextCfg.reviewEffortHours : 0) +
                            nextCfg.practiceExamCount * nextCfg.practiceExamHours,
                        });
                      }}
                    />
                    Review Class Notes &amp; Homeworks
                  </label>

                  {(a.examConfig?.reviewNotesAndHw ?? true) && (
                    <div className="field" style={{ width: 150 }}>
                      <label>Review Budget (hrs)</label>
                      <input
                        type="number"
                        step={0.5}
                        min={0.5}
                        max={10}
                        value={a.examConfig?.reviewEffortHours ?? 2.0}
                        onChange={(e) => {
                          const prevCfg = a.examConfig ?? defaultExamConfig(sameClassHws);
                          const rev = Math.max(0.5, Number(e.target.value));
                          const nextCfg = { ...prevCfg, reviewEffortHours: rev };
                          updateAssignment(a.id, {
                            examConfig: nextCfg,
                            likelyHours:
                              rev + nextCfg.practiceExamCount * nextCfg.practiceExamHours,
                            maxHours:
                              rev * 1.3 + nextCfg.practiceExamCount * nextCfg.practiceExamHours * 1.15,
                          });
                        }}
                      />
                    </div>
                  )}

                  <div className="field" style={{ width: 165 }}>
                    <label>Provided Practice Exams</label>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      value={a.examConfig?.practiceExamCount ?? 2}
                      onChange={(e) => {
                        const prevCfg = a.examConfig ?? defaultExamConfig(sameClassHws);
                        const cnt = Math.max(0, Math.round(Number(e.target.value)));
                        const nextCfg = { ...prevCfg, practiceExamCount: cnt };
                        updateAssignment(a.id, {
                          examConfig: nextCfg,
                          likelyHours:
                            (nextCfg.reviewNotesAndHw ? nextCfg.reviewEffortHours : 0) +
                            cnt * nextCfg.practiceExamHours,
                          maxHours:
                            (nextCfg.reviewNotesAndHw ? nextCfg.reviewEffortHours * 1.3 : 0) +
                            cnt * nextCfg.practiceExamHours * 1.15,
                        });
                      }}
                    />
                  </div>

                  <div className="field" style={{ width: 155 }}>
                    <label>Each Practice Exam (hrs)</label>
                    <input
                      type="number"
                      step={0.25}
                      min={0.5}
                      max={4}
                      value={a.examConfig?.practiceExamHours ?? 1.25}
                      onChange={(e) => {
                        const prevCfg = a.examConfig ?? defaultExamConfig(sameClassHws);
                        const dur = Math.max(0.5, Number(e.target.value));
                        const nextCfg = { ...prevCfg, practiceExamHours: dur };
                        updateAssignment(a.id, {
                          examConfig: nextCfg,
                          likelyHours:
                            (nextCfg.reviewNotesAndHw ? nextCfg.reviewEffortHours : 0) +
                            nextCfg.practiceExamCount * dur,
                        });
                      }}
                    />
                  </div>

                  <label className="pill-toggle" style={{ paddingBottom: 8 }}>
                    <input
                      type="checkbox"
                      checked={a.examConfig?.autoOptimizePracticeCount ?? true}
                      onChange={(e) => {
                        const prevCfg = a.examConfig ?? defaultExamConfig(sameClassHws);
                        updateAssignment(a.id, {
                          examConfig: {
                            ...prevCfg,
                            autoOptimizePracticeCount: e.target.checked,
                          },
                        });
                      }}
                    />
                    <Sparkles size={13} color="#818cf8" /> Auto-optimize # of practice exams
                    <InfoTip text="Uses the Roediger-Karpicke testing effect & diminishing-returns curve to choose the optimal subset k* ≤ provided practice exams, balancing recall gain against fatigue and time." />
                  </label>
                </div>

                {sameClassHws.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                    <span className="muted">Linked Homeworks to Review:</span>
                    {sameClassHws.map((hw) => {
                      const linked = a.examConfig?.linkedHomeworkIds.includes(hw.id) ?? false;
                      return (
                        <label key={hw.id} className="pill-toggle">
                          <input
                            type="checkbox"
                            checked={linked}
                            onChange={(e) => {
                              const prevCfg = a.examConfig ?? defaultExamConfig(sameClassHws);
                              const nextIds = e.target.checked
                                ? [...prevCfg.linkedHomeworkIds, hw.id]
                                : prevCfg.linkedHomeworkIds.filter((x) => x !== hw.id);
                              updateAssignment(a.id, {
                                examConfig: { ...prevCfg, linkedHomeworkIds: nextIds },
                              });
                            }}
                          />
                          {hw.title}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {a.type === 'presentation' && (
              <div
                style={{
                  marginTop: 12,
                  paddingTop: 12,
                  borderTop: '1px solid var(--border)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
                  }}
                >
                  <span className="muted">
                    Uncertain Candidate Dates (optional — leave empty to use the Due Date &amp;{' '}
                    class time {formatHour(a.deadlineHour)}, or add possible presentation dates)
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => addPresentationDate(a)}
                  >
                    <Plus size={13} /> Add Candidate Date
                  </button>
                </div>
                {a.presentationDates.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: '0.78rem' }}>
                    No candidate dates set — scheduled once on{' '}
                    <strong>
                      {formatShortDate(a.deadlineDateISO, profile.todayDateISO)} at{' '}
                      {formatHour(a.deadlineHour)}
                    </strong>
                    . Click &quot;Add Candidate Date&quot; only if presentation day is uncertain.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {(() => {
                      const totalWt = a.presentationDates.reduce(
                        (acc, x) => acc + Math.max(0.1, x.weight),
                        0
                      );
                      return a.presentationDates.map((pd) => {
                        const pct = Math.round((Math.max(0.1, pd.weight) / totalWt) * 100);
                        return (
                          <div
                            key={pd.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              background: 'var(--bg)',
                              border: '1px solid var(--border)',
                              borderRadius: 8,
                              padding: '6px 8px',
                            }}
                          >
                            <QuickDatePicker
                              compact
                              value={pd.dateISO}
                              minDateISO={a.deadlineDateISO}
                              todayDateISO={profile.todayDateISO}
                              onChange={(val) => {
                                const clamped =
                                  val < a.deadlineDateISO ? a.deadlineDateISO : val;
                                updateAssignment(a.id, {
                                  presentationDates: a.presentationDates.map((x) =>
                                    x.id === pd.id ? { ...x, dateISO: clamped } : x
                                  ),
                                });
                              }}
                            />
                            <QuickTimePicker
                              compact
                              allowEndOfDay={false}
                              valueHour={pd.hour}
                              onChange={(hr) =>
                                updateAssignment(a.id, {
                                  presentationDates: a.presentationDates.map((x) =>
                                    x.id === pd.id ? { ...x, hour: hr } : x
                                  ),
                                })
                              }
                            />
                            <span className="muted" style={{ fontSize: '0.72rem' }}>
                              Chance:
                            </span>
                            <select
                              value={
                                pd.weight <= 0.6
                                  ? '0.5'
                                  : pd.weight <= 1.4
                                  ? '1'
                                  : pd.weight <= 2.4
                                  ? '2'
                                  : '3'
                              }
                              onChange={(e) =>
                                updateAssignment(a.id, {
                                  presentationDates: a.presentationDates.map((x) =>
                                    x.id === pd.id ? { ...x, weight: Number(e.target.value) } : x
                                  ),
                                })
                              }
                              style={{
                                background: 'var(--surface)',
                                color: 'var(--text)',
                                border: '1px solid var(--border)',
                                borderRadius: 6,
                                padding: '3px 5px',
                                fontSize: '0.73rem',
                              }}
                            >
                              <option value="0.5">Unlikely (0.5×)</option>
                              <option value="1">Equal (1×)</option>
                              <option value="2">Likely (2×)</option>
                              <option value="3">Very Likely (3×)</option>
                            </select>
                            <span
                              className="badge badge-pres"
                              style={{ fontSize: '0.68rem', padding: '1px 6px' }}
                            >
                              {pct}%
                            </span>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => removePresentationDate(a, pd.id)}
                              title="Remove candidate date"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        );
                      });
                    })()}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

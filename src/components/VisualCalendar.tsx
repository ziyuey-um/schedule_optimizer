import React, { useState } from 'react';
import {
  BookOpen,
  Clock,
  Flag,
  Flame,
  Mic,
  PauseCircle,
  RotateCw,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  Assignment,
  CalendarOverrides,
  CourseClass,
  ScheduleResult,
  ScheduledTaskBlock,
  StudentProfile,
  StudyBlock,
} from '../types/scheduler';
import {
  addDaysISO,
  diffDaysISO,
  formatHour,
  getDayLabel,
  resolveClassSessionsForDate,
} from '../engine/studyBlockGenerator';
import { InfoTip } from './InfoTip';

interface VisualCalendarProps {
  result: ScheduleResult;
  classes: CourseClass[];
  assignments: Assignment[];
  studyBlocks: StudyBlock[];
  calendarOverrides: CalendarOverrides;
  profile: StudentProfile;
}

const PX_PER_HOUR = 46;

export const VisualCalendar: React.FC<VisualCalendarProps> = ({
  result,
  classes,
  assignments,
  studyBlocks,
  calendarOverrides,
  profile,
}) => {
  const [selectedSegment, setSelectedSegment] = useState<ScheduledTaskBlock | null>(
    result.orderedBlocks[0] ?? null
  );

  const classMap = new Map(classes.map((c) => [c.id, c]));
  const outcomeMap = new Map(result.assignmentOutcomes.map((o) => [o.assignmentId, o]));
  const weekStartISO = profile.planningStartDateISO;
  const otHour = profile.overtimeStartHour ?? 18.75;

  const minHour = Math.max(5, Math.floor(Math.min(profile.sleepEndHour - 0.5, 7)));
  const maxHour = 24;
  const totalHours = maxHour - minHour;
  const canvasHeight = totalHours * PX_PER_HOUR;

  const toTop = (hour: number) => Math.max(0, (hour - minHour) * PX_PER_HOUR);
  const toHeight = (start: number, end: number) =>
    Math.max(18, (Math.min(maxHour, end) - Math.max(minHour, start)) * PX_PER_HOUR);

  const stepNumberMap = new Map<ScheduledTaskBlock, number>();
  result.orderedBlocks.forEach((b, idx) => stepNumberMap.set(b, idx + 1));

  const activeSeg =
    selectedSegment && result.orderedBlocks.includes(selectedSegment)
      ? selectedSegment
      : result.orderedBlocks[0] ?? null;

  const activeOutcome = activeSeg ? outcomeMap.get(activeSeg.block.assignmentId) : null;
  const activeClass = activeSeg ? classMap.get(activeSeg.block.classId) : null;

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="card-header" style={{ flexWrap: 'wrap' }}>
        <div>
          <h2 className="card-title">
            <Clock size={18} /> Tentative 7-Day Assignment Calendar (Including Today)
            <InfoTip text="Calculates 7 days starting today. Placements are tentative; overtime crunch study starts from your Night Break hour (default 6:45 PM) only when study blocks before a deadline saturate." />
          </h2>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Click any tentative session block to inspect why the algorithm placed it there.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: '0.76rem' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              className="legend-dot"
              style={{
                background:
                  'repeating-linear-gradient(135deg, rgba(100,116,139,0.35), rgba(100,116,139,0.35) 3px, rgba(30,41,59,0.4) 3px, rgba(30,41,59,0.4) 6px)',
                border: '1px dotted #94a3b8',
              }}
            />
            Fixed Class (Busy)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              className="legend-dot"
              style={{
                background: 'linear-gradient(135deg, rgba(99,102,241,0.55), rgba(16,185,129,0.45))',
                border: '1.5px solid #c7d2fe',
              }}
            />
            Scheduled Study Session (#1, #2…)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              className="legend-dot"
              style={{ background: 'rgba(16, 185, 129, 0.14)', border: '1px dashed #10b981' }}
            />
            Study Block Window
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              className="legend-dot"
              style={{ background: 'rgba(250, 204, 21, 0.25)', border: '1px solid #f59e0b' }}
            />
            Peak Focus ({formatHour(profile.peakStartHour)}–{formatHour(profile.peakEndHour)})
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              className="legend-dot"
              style={{ background: 'rgba(239, 68, 68, 0.22)', border: '1px solid #ef4444' }}
            />
            Late-Night Crunch
          </span>
        </div>
      </div>

      <div className="cal-layout">
        <div className="cal-scroll">
          <div
            className="cal-grid"
            style={{
              gridTemplateColumns: `56px repeat(${profile.horizonDays}, minmax(132px, 1fr))`,
            }}
          >
            <div className="cal-corner">Time</div>
            {Array.from({ length: profile.horizonDays }, (_, day) => {
              const dl = result.dailyLoads[day];
              const dateISO = addDaysISO(weekStartISO, day);
              const isPast = dateISO < profile.todayDateISO;
              return (
                <div
                  key={day}
                  className="cal-day-header"
                  style={isPast ? { opacity: 0.52 } : undefined}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>
                      {getDayLabel(day, weekStartISO, profile.todayDateISO)}
                    </div>
                    <div className="muted" style={{ fontSize: '0.72rem' }}>
                      {isPast
                        ? 'Past'
                        : dl
                        ? `${dl.scheduledEffectiveHours.toFixed(1)}h / ${dl.availableHours.toFixed(1)}h`
                        : '0.0h'}
                    </div>
                  </div>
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
              const dateISO = addDaysISO(weekStartISO, day);
              const dayClasses = resolveClassSessionsForDate(classes, calendarOverrides, dateISO);
              const dayStudyBlocks = studyBlocks.filter((sb) => sb.day === day);
              const dayScheduled = result.orderedBlocks.filter((b) => b.day === day);

              const dayDeadlines = assignments.filter(
                (a) => diffDaysISO(a.deadlineDateISO, weekStartISO) === day
              );
              const dayPresCandidates = assignments.flatMap((a) =>
                a.type === 'presentation'
                  ? a.presentationDates
                      .filter((pd) => diffDaysISO(pd.dateISO, weekStartISO) === day)
                      .map((pd) => ({ assignment: a, pd }))
                  : []
              );

              const isPast = dateISO < profile.todayDateISO;
              return (
                <div
                  key={day}
                  className="cal-day-col"
                  style={{
                    height: canvasHeight,
                    background: isPast ? 'rgba(15, 23, 42, 0.45)' : undefined,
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

                  {dayClasses.map((sess) => (
                    <div
                      key={sess.id}
                      className="cal-class-block cal-class-block-p3"
                      style={{
                        top: toTop(sess.startHour),
                        height: toHeight(sess.startHour, sess.endHour),
                        borderLeftColor: sess.cls.color,
                      }}
                    >
                      <div className="cal-block-title" style={{ color: '#94a3b8' }}>
                        <BookOpen size={10} />
                        <span style={{ opacity: 0.75, fontSize: '0.62rem', fontWeight: 700 }}>
                          CLASS
                        </span>
                        <span>{sess.cls.name}</span>
                      </div>
                      <div className="cal-block-time">
                        {formatHour(sess.startHour)}–{formatHour(sess.endHour)}
                      </div>
                    </div>
                  ))}

                  {dayStudyBlocks.map((sb) => (
                    <div
                      key={sb.id}
                      className="cal-study-block"
                      style={{
                        top: toTop(sb.startHour),
                        height: toHeight(sb.startHour, sb.endHour),
                        opacity: isPast ? 0.35 : 0.7,
                      }}
                    >
                      <div className="cal-study-header">
                        <span>
                          {sb.isRecurring ? 'Study Window' : '1x Study'} {formatHour(sb.startHour)}–
                          {formatHour(sb.endHour)}
                        </span>
                      </div>
                    </div>
                  ))}

                  {dayScheduled.map((seg, i) => {
                    const cls = classMap.get(seg.block.classId);
                    const stepNo = stepNumberMap.get(seg) ?? i + 1;
                    const isSelected = activeSeg === seg;
                    const heightPx = toHeight(seg.startHour, seg.endHour);
                    const isRehearsal =
                      seg.block.role === 'warmup' ||
                      seg.block.role === 'spaced_review' ||
                      seg.block.role === 'practice_exam';
                    const accentHex = seg.isLateNightOvertime
                      ? '#ef4444'
                      : cls?.color ?? '#6366f1';

                    return (
                      <button
                        key={`${seg.block.id}-${i}`}
                        type="button"
                        onClick={() => setSelectedSegment(seg)}
                        className={`cal-task-block cal-study-session-p3 ${
                          isSelected ? 'selected' : ''
                        } ${seg.isLateNightOvertime ? 'cal-overtime-block' : ''} ${
                          isRehearsal ? 'cal-rehearsal-session' : ''
                        }`}
                        style={{
                          top: toTop(seg.startHour),
                          height: heightPx,
                          borderTopColor: `${accentHex}aa`,
                          borderRightColor: `${accentHex}aa`,
                          borderBottomColor: `${accentHex}aa`,
                          borderLeftColor: accentHex,
                          background: seg.isLateNightOvertime
                            ? 'linear-gradient(135deg, rgba(239, 68, 68, 0.42), rgba(127, 29, 29, 0.65))'
                            : isRehearsal
                            ? `linear-gradient(135deg, rgba(16, 185, 129, 0.28), ${accentHex}44)`
                            : `linear-gradient(135deg, ${accentHex}55, #111827eb)`,
                        }}
                      >
                        <div className="cal-task-top">
                          <span
                            className="cal-step-pill"
                            style={{ background: accentHex, color: '#fff', borderColor: 'transparent' }}
                          >
                            #{stepNo}
                          </span>
                          {isRehearsal && (
                            <span
                              className="cal-rehearsal-pill"
                              title="Scheduled rehearsal / active retrieval session"
                            >
                              <RotateCw size={9} />{' '}
                              {seg.block.role === 'practice_exam'
                                ? 'PRACTICE'
                                : seg.block.role === 'warmup'
                                ? 'WARM-UP'
                                : 'REHEARSAL'}
                            </span>
                          )}
                          <span className="cal-task-name">{seg.block.title}</span>
                          {seg.isLateNightOvertime && (
                            <span title="Stays late before deadline">
                              <Flame size={12} color="#fca5a5" />
                            </span>
                          )}
                          {seg.pausedAtBlockEnd && (
                            <span title="Stops at study block end & resumes later">
                              <PauseCircle size={12} color="#fbbf24" />
                            </span>
                          )}
                        </div>
                        {heightPx >= 36 && (
                          <div className="cal-task-meta">
                            {isRehearsal ? 'Rehearsal' : 'Study'} · {formatHour(seg.startHour)}–
                            {formatHour(seg.endHour)}
                            {seg.segmentTotal > 1
                              ? ` · Part ${seg.segmentIndex}/${seg.segmentTotal}`
                              : ''}
                          </div>
                        )}
                      </button>
                    );
                  })}

                  {dayDeadlines.map((a) => {
                    const cls = classMap.get(a.classId);
                    const pinHour = Math.min(23.8, Math.max(minHour, a.deadlineHour));
                    return (
                      <div
                        key={`dl-${a.id}`}
                        className="cal-pin"
                        style={{
                          top: toTop(pinHour),
                          borderColor: cls?.color ?? '#ef4444',
                        }}
                      >
                        <span
                          className="cal-pin-tag"
                          style={{ background: cls?.color ?? '#ef4444' }}
                        >
                          <Flag size={10} /> {a.type === 'exam' ? 'EXAM' : 'DUE'}{' '}
                          {formatHour(a.deadlineHour)}: {a.title}
                        </span>
                      </div>
                    );
                  })}

                  {dayPresCandidates.map(({ assignment, pd }) => (
                    <div
                      key={`pd-${pd.id}`}
                      className="cal-pin cal-pin-pres"
                      style={{ top: toTop(Math.min(23.5, Math.max(minHour, pd.hour))) }}
                    >
                      <span className="cal-pin-tag" style={{ background: '#ec4899' }}>
                        <Mic size={10} /> Pres? {formatHour(pd.hour)}: {assignment.title}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>

        <div className="cal-inspector">
          <div
            style={{
              fontWeight: 700,
              fontSize: '0.92rem',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Sparkles size={15} color="#818cf8" /> Session Inspector
          </div>
          {!activeSeg ? (
            <p className="muted">
              No sessions scheduled yet. Add classes/study blocks on Page 1 and assignments on Page 2.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 9,
                  background: 'var(--bg)',
                  borderLeft: `4px solid ${
                    activeSeg.isLateNightOvertime ? '#ef4444' : activeClass?.color ?? '#6366f1'
                  }`,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{activeSeg.block.title}</div>
                <div className="muted" style={{ marginTop: 2 }}>
                  {activeClass?.name} · {activeSeg.block.difficultyLabel}
                </div>
                <div style={{ marginTop: 6, fontSize: '0.82rem' }}>
                  <strong>
                    {getDayLabel(activeSeg.day, weekStartISO, profile.todayDateISO)}
                  </strong>{' '}
                  · {formatHour(activeSeg.startHour)} – {formatHour(activeSeg.endHour)}
                </div>
              </div>

              <div className="inspector-row">
                <span className="muted">Why Placed Here</span>
                <span style={{ fontSize: '0.8rem', textAlign: 'right' }}>
                  {activeSeg.rationale}
                </span>
              </div>
              <div className="inspector-row">
                <span className="muted">Tentative Duration</span>
                <strong>{activeSeg.effectiveHours.toFixed(2)}h</strong>
              </div>
              <div className="inspector-row">
                <span className="muted">
                  Circadian Focus
                  <InfoTip text="Alertness efficiency based on your chronotype peak window." />
                </span>
                <span
                  className="positive"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <Zap size={12} /> {Math.round(activeSeg.circadianEfficiency * 100)}%
                </span>
              </div>
              <div className="inspector-row">
                <span className="muted">
                  Fatigue Multiplier
                  <InfoTip text="Slowdown factor from cumulative daily workload and task difficulty." />
                </span>
                <span>{activeSeg.fatigueMultiplier.toFixed(2)}×</span>
              </div>
              <div className="inspector-row">
                <span className="muted">Schedule Status</span>
                <span>
                  {activeSeg.isLateNightOvertime ? (
                    <span className="danger-text">Late-Night Crunch</span>
                  ) : activeSeg.pausedAtBlockEnd ? (
                    <span className="warn-text">Stops at block end</span>
                  ) : (
                    <span className="positive">Fits in study block</span>
                  )}
                </span>
              </div>

              {activeOutcome && (
                <div
                  style={{
                    marginTop: 4,
                    paddingTop: 10,
                    borderTop: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div className="inspector-row">
                    <span className="muted">
                      Recall at Target
                      <InfoTip text="FSRS power-law predicted probability of recalling this material at the exam or presentation." />
                    </span>
                    <strong
                      className={
                        activeOutcome.retrievabilityAtTarget >= 0.85 ? 'positive' : 'warn-text'
                      }
                    >
                      {Math.round(activeOutcome.retrievabilityAtTarget * 100)}%
                    </strong>
                  </div>
                  <div className="inspector-row">
                    <span className="muted">Sleep Consolidation</span>
                    <span>{activeOutcome.sleepCrossings} nights</span>
                  </div>
                  {activeOutcome.chosenPracticeExamCount !== undefined && (
                    <div className="inspector-row">
                      <span className="muted">Practice Exams Used</span>
                      <strong className="positive">
                        {activeOutcome.chosenPracticeExamCount} of{' '}
                        {activeOutcome.availablePracticeExamCount}
                      </strong>
                    </div>
                  )}
                  {activeOutcome.reviewDays.length > 0 && (
                    <div style={{ marginTop: 4 }}>
                      <div className="muted" style={{ fontSize: '0.75rem', marginBottom: 4 }}>
                        Review / Warm-Up Days:
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {activeOutcome.reviewDays.map((rd) => (
                          <span
                            key={`${rd.dateISO}-${rd.role}`}
                            className={`review-day-chip ${rd.isScheduledBlock ? 'scheduled' : ''}`}
                          >
                            {rd.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

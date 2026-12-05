import React from 'react';
import {
  ArrowLeft,
  Brain,
  CheckCircle2,
  Flame,
  Info,
  PauseCircle,
  Sparkles,
} from 'lucide-react';
import {
  Assignment,
  CalendarOverrides,
  CourseClass,
  ScheduleResult,
  StudentProfile,
  StudyBlock,
} from '../types/scheduler';
import { formatHour, getDayLabel } from '../engine/studyBlockGenerator';
import { CognitiveCharts } from './CognitiveCharts';
import { VisualCalendar } from './VisualCalendar';
import { InfoTip } from './InfoTip';

interface OrderPageProps {
  result: ScheduleResult;
  classes: CourseClass[];
  assignments: Assignment[];
  studyBlocks: StudyBlock[];
  calendarOverrides: CalendarOverrides;
  profile: StudentProfile;
  onToggleAssignmentCompleted: (assignmentId: string) => void;
  onUpdateRemainingFraction: (assignmentId: string, fraction: number) => void;
  onBackToAssignments: () => void;
}

export const OrderPage: React.FC<OrderPageProps> = ({
  result,
  classes,
  assignments,
  studyBlocks,
  calendarOverrides,
  profile,
  onToggleAssignmentCompleted,
  onUpdateRemainingFraction,
  onBackToAssignments,
}) => {
  const classMap = new Map(classes.map((c) => [c.id, c]));
  const outcomeMap = new Map(result.assignmentOutcomes.map((o) => [o.assignmentId, o]));
  const cmp = result.baselineComparison;
  const completedAssignments = assignments.filter((a) => a.completed);
  const weekStartISO = profile.planningStartDateISO;

  return (
    <div>
      <div
        className="card"
        style={{
          marginBottom: 16,
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div>
          <strong style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={17} color="#818cf8" /> Step 3: Optimal Order &amp; Tentative Calendar
          </strong>
          <div
            className="muted"
            style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <Info size={14} color="#fbbf24" />
            <span>
              Calendar times are <strong>tentative</strong>. Give iterative feedback below (e.g.,
              50% left, 25% left, or Done) as you work to re-optimize the rest of your week.
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={onBackToAssignments}>
            <ArrowLeft size={14} /> Edit Assignments
          </button>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid-4">
        <div className="kpi-card">
          <div className="kpi-label">
            Memory Consolidation
            <InfoTip text="Weighted score combining FSRS recall at exam/presentation time with nocturnal sleep spacing and testing-effect mastery." />
          </div>
          <div className="kpi-value">{result.metrics.weightedConsolidationScore.toFixed(1)}%</div>
          <div className="kpi-sub">
            {cmp ? (
              <span className={cmp.consolidationGainPct >= 0 ? 'positive' : 'warn-text'}>
                {cmp.consolidationGainPct >= 0 ? '+' : ''}
                {cmp.consolidationGainPct.toFixed(1)}% vs naive EDF
              </span>
            ) : (
              'FSRS + Sleep + Testing Effect'
            )}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            Expected Pres. Warm-Up
            <InfoTip text="Average re-familiarization time needed across your uncertain candidate presentation dates." />
          </div>
          <div className="kpi-value">
            {Math.round(result.metrics.totalExpectedWarmupHours * 60)} min
          </div>
          <div className="kpi-sub">
            Worst-case: {Math.round(result.metrics.totalWorstCaseWarmupHours * 60)}m
            {cmp && cmp.warmupSavedHours > 0.01 && (
              <span className="positive"> · -{Math.round(cmp.warmupSavedHours * 60)}m saved</span>
            )}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            Est. Total Completion
            <InfoTip text="Effective study hours including fatigue, context-switch overhead, and presentation warm-up." />
          </div>
          <div className="kpi-value">{result.metrics.totalCompletionHours.toFixed(2)}h</div>
          <div className="kpi-sub">
            {result.metrics.totalOvertimeCrunchHours > 0.05 ? (
              <span className="danger-text">
                Includes {result.metrics.totalOvertimeCrunchHours.toFixed(1)}h late-night crunch
              </span>
            ) : (
              <span className="positive">0h late-night overtime needed</span>
            )}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            Upcoming Exam Readiness
            <InfoTip text="Projected recall across future Midterms & Finals set on Page 1." />
          </div>
          <div className="kpi-value">{result.metrics.longTermSemesterScore.toFixed(1)}%</div>
          <div className="kpi-sub">
            Planning week: {getDayLabel(0, weekStartISO, profile.todayDateISO)}
          </div>
        </div>
      </div>

      {/* Optimal Step-by-Step Order List */}
      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Sparkles size={18} /> Optimal Completion Order ({result.orderedBlocks.length} Tentative
              Sessions)
            </h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Follow this order inside your study blocks. For exams with auto-optimization enabled,
              only the optimal subset of practice exams is scheduled.
            </p>
          </div>
        </div>

        {result.orderedBlocks.length === 0 ? (
          <p className="muted">
            No active sessions left. Add assignments on Page 2 or restore completed items below.
          </p>
        ) : (
          <div className="order-list">
            {result.orderedBlocks.map((sb, idx) => {
              const cls = classMap.get(sb.block.classId);
              return (
                <div
                  key={`${sb.block.id}-${idx}`}
                  className="order-item"
                  style={{
                    borderLeft: `4px solid ${
                      sb.isLateNightOvertime ? '#ef4444' : cls?.color ?? '#6366f1'
                    }`,
                  }}
                >
                  <div className="order-num">#{idx + 1}</div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{sb.block.title}</strong>
                      <span
                        className={`badge ${
                          sb.block.type === 'exam'
                            ? 'badge-exam'
                            : sb.block.type === 'presentation'
                            ? 'badge-pres'
                            : 'badge-hw'
                        }`}
                      >
                        {sb.block.type}
                      </span>
                      {sb.block.role !== 'core' && (
                        <span className="badge badge-role">
                          {sb.block.role === 'practice_exam'
                            ? 'Practice Exam (Retrieval)'
                            : sb.block.role === 'notes_review'
                            ? 'Notes & HW Review'
                            : sb.block.role === 'warmup'
                            ? 'Rehearsal / Warm-Up'
                            : 'Scheduled Rehearsal'}
                        </span>
                      )}
                      {sb.isLateNightOvertime && (
                        <span
                          className="badge"
                          style={{
                            background: 'rgba(239, 68, 68, 0.18)',
                            color: '#fca5a5',
                            borderColor: 'rgba(239, 68, 68, 0.45)',
                          }}
                        >
                          <Flame size={11} /> Stays late before deadline
                        </span>
                      )}
                      {sb.pausedAtBlockEnd && (
                        <span
                          className="badge"
                          style={{
                            background: 'rgba(245, 158, 11, 0.16)',
                            color: '#fcd34d',
                            borderColor: 'rgba(245, 158, 11, 0.4)',
                          }}
                        >
                          <PauseCircle size={11} /> Stops at block end
                        </span>
                      )}
                      <span className="muted">
                        {cls?.name} ({sb.block.difficultyLabel})
                      </span>
                    </div>
                    <div className="muted" style={{ marginTop: 4 }}>
                      <Brain size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                      {sb.rationale} · Peak {Math.round(sb.circadianEfficiency * 100)}% · Fatigue{' '}
                      {sb.fatigueMultiplier.toFixed(2)}×
                      {sb.segmentTotal > 1 && ` · Part ${sb.segmentIndex}/${sb.segmentTotal}`}
                    </div>
                    {(() => {
                      const out = outcomeMap.get(sb.block.assignmentId);
                      const futureReviews = (out?.reviewDays ?? []).filter(
                        (rd) => rd.day > sb.day
                      );
                      if (futureReviews.length === 0) return null;
                      return (
                        <div
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: 5,
                            marginTop: 5,
                            alignItems: 'center',
                          }}
                        >
                          <span className="muted" style={{ fontSize: '0.72rem', fontWeight: 600 }}>
                            Review / Warm-up after:
                          </span>
                          {futureReviews.map((rd) => (
                            <span
                              key={`${rd.dateISO}-${rd.role}`}
                              className={`review-day-chip ${rd.isScheduledBlock ? 'scheduled' : ''}`}
                            >
                              {rd.label}
                            </span>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                  <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                      Tentative: {getDayLabel(sb.day, weekStartISO, profile.todayDateISO)}
                    </div>
                    <div className="muted">
                      {formatHour(sb.startHour)} – {formatHour(sb.endHour)} (
                      {sb.effectiveHours.toFixed(2)}h)
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {completedAssignments.length > 0 && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <div className="muted" style={{ marginBottom: 6 }}>
              Completed (Click to restore):
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {completedAssignments.map((ca) => (
                <button
                  key={ca.id}
                  type="button"
                  className="btn btn-sm btn-success"
                  onClick={() => onToggleAssignmentCompleted(ca.id)}
                >
                  <CheckCircle2 size={13} /> {ca.title}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Tentative Assignment Calendar */}
      <VisualCalendar
        result={result}
        classes={classes}
        assignments={assignments.filter((a) => !a.completed)}
        studyBlocks={studyBlocks}
        calendarOverrides={calendarOverrides}
        profile={profile}
      />

      {/* Iterative User Feedback & Consolidation Table */}
      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-header">
          <h3 className="card-title">
            Iterative Progress Feedback &amp; Consolidation
            <InfoTip text="Update how much work remains on any assignment as you go. The optimizer immediately recalculates the remaining order and tentative calendar." />
          </h3>
        </div>
        {result.assignmentOutcomes.length === 0 ? (
          <p className="muted">No active assignments to track.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Assignment</th>
                  <th>
                    Iterative Progress Feedback
                    <InfoTip text="Click how much work is still remaining (or Done) to re-optimize live." />
                  </th>
                  <th>Difficulty</th>
                  <th>Practice Exams</th>
                  <th>
                    Recall at Target
                    <InfoTip text="Predicted FSRS recall at the exam or presentation." />
                  </th>
                  <th>Sleep Cycles</th>
                  <th>
                    Review / Warm-Up Days
                    <InfoTip text="Follow-up spaced review, practice exams, or presentation warm-up days scheduled/recommended after initial completion." />
                  </th>
                  <th>
                    Late-Night Overtime
                    <InfoTip text="Hours worked past normal study blocks right before the deadline." />
                  </th>
                  <th>Pres. Warm-Up</th>
                </tr>
              </thead>
              <tbody>
                {result.assignmentOutcomes.map((o) => {
                  const rawAsg = assignments.find((x) => x.id === o.assignmentId);
                  const remFrac = rawAsg?.remainingFraction ?? 1;
                  return (
                    <tr key={o.assignmentId}>
                      <td>
                        <span
                          style={{
                            display: 'inline-block',
                            width: 8,
                            height: 8,
                            borderRadius: 99,
                            background: o.classColor,
                            marginRight: 8,
                          }}
                        />
                        <strong>{o.title}</strong>
                        <div className="muted" style={{ fontSize: '0.74rem' }}>
                          {o.className} · ~{o.likelyHours.toFixed(1)}h
                        </div>
                      </td>
                      <td>
                        {rawAsg ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                            {[1, 0.75, 0.5, 0.25].map((f) => (
                              <button
                                key={f}
                                type="button"
                                className={`btn btn-sm ${
                                  Math.abs(remFrac - f) < 0.05 ? 'btn-primary' : ''
                                }`}
                                style={{ padding: '3px 7px', fontSize: '0.74rem' }}
                                onClick={() => onUpdateRemainingFraction(o.assignmentId, f)}
                              >
                                {Math.round(f * 100)}% left
                              </button>
                            ))}
                            <button
                              type="button"
                              className="btn btn-sm btn-success"
                              style={{ padding: '3px 8px', fontSize: '0.74rem' }}
                              onClick={() => onToggleAssignmentCompleted(o.assignmentId)}
                            >
                              <CheckCircle2 size={12} /> Done
                            </button>
                          </div>
                        ) : (
                          <span className="muted">Class Exam Milestone</span>
                        )}
                      </td>
                      <td>
                        <span className="muted">{o.difficultyLabel}</span>
                      </td>
                      <td>
                        {o.chosenPracticeExamCount !== undefined ? (
                          <strong className="positive">
                            {o.chosenPracticeExamCount} / {o.availablePracticeExamCount} optimal
                          </strong>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <strong
                          className={
                            o.retrievabilityAtTarget >= 0.85 ? 'positive' : 'warn-text'
                          }
                        >
                          {Math.round(o.retrievabilityAtTarget * 100)}%
                        </strong>
                      </td>
                      <td>{o.sleepCrossings} nights</td>
                      <td>
                        {o.reviewDays.length > 0 ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                            {o.reviewDays.map((rd) => (
                              <span
                                key={`${rd.dateISO}-${rd.role}`}
                                className={`review-day-chip ${rd.isScheduledBlock ? 'scheduled' : ''}`}
                              >
                                {rd.label}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="muted" style={{ fontSize: '0.74rem' }}>
                            No extra rehearsal needed
                          </span>
                        )}
                      </td>
                      <td>
                        {o.overtimeCrunchHours > 0.05 ? (
                          <span className="danger-text">
                            +{o.overtimeCrunchHours.toFixed(2)}h
                          </span>
                        ) : (
                          <span className="positive">0h</span>
                        )}
                      </td>
                      <td>
                        {o.type === 'presentation'
                          ? `${Math.round(o.expectedWarmupHours * 60)}m avg (${Math.round(
                              o.worstCaseWarmupHours * 60
                            )}m max)`
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <CognitiveCharts
        result={result}
        assignments={assignments.filter((a) => !a.completed)}
        classes={classes}
        profile={profile}
      />
    </div>
  );
};

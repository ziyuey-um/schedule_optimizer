import React from 'react';
import {
  Assignment,
  CourseClass,
  ScheduleResult,
  StudentProfile,
} from '../types/scheduler';
import { fsrsRetrievability } from '../engine/cognitiveCurves';
import { EMPIRICAL_FSRS_DECAY_W } from '../engine/optimizer';
import { diffDaysISO, getDayLabel } from '../engine/studyBlockGenerator';

interface CognitiveChartsProps {
  result: ScheduleResult;
  assignments: Assignment[];
  classes: CourseClass[];
  profile: StudentProfile;
}

export const CognitiveCharts: React.FC<CognitiveChartsProps> = ({
  result,
  assignments,
  profile,
}) => {
  const weekStartISO = profile.planningStartDateISO;
  const highMemAssignments = assignments.filter(
    (a) => a.type === 'exam' || a.type === 'presentation'
  );
  const outcomesMap = new Map(result.assignmentOutcomes.map((o) => [o.assignmentId, o]));

  const w = 540;
  const h = 210;
  const padL = 42;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxDay = Math.max(1, profile.horizonDays);

  const curvePaths = highMemAssignments.map((a) => {
    const outcome = outcomesMap.get(a.id);
    const sessions = result.orderedBlocks
      .filter((b) => b.block.assignmentId === a.id)
      .sort((x, y) => x.day + x.endHour / 24 - (y.day + y.endHour / 24));

    const pts: string[] = [];
    const steps = 60;
    const baseStability = outcome ? Math.max(1.2, outcome.updatedStabilityDays * 0.55) : 1.8;

    for (let s = 0; s <= steps; s++) {
      const tDay = (s / steps) * maxDay;
      const prior = sessions.filter((blk) => blk.day + blk.endHour / 24 <= tDay);
      let r = 0;
      if (prior.length > 0) {
        const last = prior[prior.length - 1];
        const lastT = last.day + last.endHour / 24;
        const stab =
          prior.length >= sessions.length && outcome
            ? outcome.updatedStabilityDays
            : baseStability * Math.pow(1.45, prior.length - 1);
        r = fsrsRetrievability(tDay - lastT, stab, EMPIRICAL_FSRS_DECAY_W);
      }
      const x = padL + (tDay / maxDay) * plotW;
      const y = padT + (1 - r) * plotH;
      pts.push(`${s === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
    }

    const dlDays = Math.max(0, diffDaysISO(a.deadlineDateISO, weekStartISO));
    return {
      id: a.id,
      title: a.title,
      color: outcome?.classColor ?? '#6366f1',
      path: pts.join(' '),
      targetX: padL + (Math.min(maxDay, dlDays + a.deadlineHour / 24) / maxDay) * plotW,
    };
  });

  const maxDailyCap = Math.max(
    4,
    ...result.dailyLoads.map((d) => Math.max(d.availableHours, d.scheduledEffectiveHours)),
    1
  );

  const presOutcomes = result.assignmentOutcomes.filter((o) => o.type === 'presentation');

  return (
    <div className="grid-2" style={{ marginTop: 16 }}>
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">FSRS Retrievability &amp; Sleep Consolidation</h3>
          <span className="muted">Exams &amp; Presentations</span>
        </div>
        {highMemAssignments.length === 0 ? (
          <p className="muted">Add an Exam or Presentation to inspect forgetting curves.</p>
        ) : (
          <>
            <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto' }}>
              {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
                const y = padT + (1 - tick) * plotH;
                return (
                  <g key={tick}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={w - padR}
                      y2={y}
                      stroke="#253256"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padL - 6}
                      y={y + 4}
                      fill="#9aa9c9"
                      fontSize="10"
                      textAnchor="end"
                    >
                      {Math.round(tick * 100)}%
                    </text>
                  </g>
                );
              })}

              {Array.from({ length: maxDay + 1 }, (_, d) => {
                const x = padL + (d / maxDay) * plotW;
                return (
                  <g key={d}>
                    <line x1={x} y1={padT} x2={x} y2={h - padB} stroke="#1f2c4d" />
                    <text
                      x={x}
                      y={h - 10}
                      fill="#9aa9c9"
                      fontSize="10"
                      textAnchor="middle"
                    >
                      D{d}
                    </text>
                  </g>
                );
              })}

              {curvePaths.map((c) => (
                <g key={c.id}>
                  <path
                    d={c.path}
                    fill="none"
                    stroke={c.color}
                    strokeWidth={2.5}
                    strokeLinejoin="round"
                  />
                  <line
                    x1={c.targetX}
                    y1={padT}
                    x2={c.targetX}
                    y2={h - padB}
                    stroke={c.color}
                    strokeOpacity={0.45}
                    strokeDasharray="4 2"
                  />
                </g>
              ))}
            </svg>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 6 }}>
              {curvePaths.map((c) => (
                <span
                  key={c.id}
                  style={{ fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 99,
                      background: c.color,
                      display: 'inline-block',
                    }}
                  />
                  {c.title}
                </span>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Daily Scheduled Study Load</h3>
          <span className="muted">Scheduled vs. Study Blocks</span>
        </div>
        <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto' }}>
          {[0, 2, 4, 6, 8].map((hr) => {
            if (hr > maxDailyCap) return null;
            const y = padT + (1 - hr / maxDailyCap) * plotH;
            return (
              <g key={hr}>
                <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#253256" strokeDasharray="3 3" />
                <text x={padL - 6} y={y + 4} fill="#9aa9c9" fontSize="10" textAnchor="end">
                  {hr}h
                </text>
              </g>
            );
          })}

          {result.dailyLoads.map((dl, idx) => {
            const slotW = plotW / Math.max(1, result.dailyLoads.length);
            const barW = Math.min(34, slotW * 0.45);
            const cx = padL + idx * slotW + slotW / 2;

            const availH = (dl.availableHours / maxDailyCap) * plotH;
            const effH = (dl.scheduledEffectiveHours / maxDailyCap) * plotH;

            return (
              <g key={dl.day}>
                <rect
                  x={cx - barW / 2 - 4}
                  y={padT + plotH - availH}
                  width={barW + 8}
                  height={availH}
                  rx={4}
                  fill="rgba(148, 163, 184, 0.14)"
                  stroke="rgba(148, 163, 184, 0.35)"
                />
                <rect
                  x={cx - barW / 2}
                  y={padT + plotH - effH}
                  width={barW}
                  height={effH}
                  rx={4}
                  fill="#6366f1"
                />
                <text x={cx} y={h - 10} fill="#9aa9c9" fontSize="9.5" textAnchor="middle">
                  {getDayLabel(dl.day, weekStartISO, profile.todayDateISO).split(',')[0]}
                </text>
              </g>
            );
          })}
        </svg>
        <div className="muted" style={{ marginTop: 6 }}>
          Shaded outline = available study blocks; solid bar = scheduled effective hours.
        </div>
      </div>

      {presOutcomes.length > 0 && (
        <div className="card" style={{ gridColumn: '1 / -1' }}>
          <div className="card-header">
            <h3 className="card-title">Uncertain Presentation Date Warm-Up Risk</h3>
            <span className="muted">Expected vs. Candidate-Date Warm-Up Time</span>
          </div>
          <div className="grid-3">
            {presOutcomes.map((po) => (
              <div key={po.assignmentId} className="kpi-card">
                <div style={{ fontWeight: 600, marginBottom: 6 }}>{po.title}</div>
                <div className="muted" style={{ marginBottom: 8 }}>
                  Expected Warm-Up:{' '}
                  <strong style={{ color: '#e6ecf8' }}>
                    {Math.round(po.expectedWarmupHours * 60)} min
                  </strong>{' '}
                  | Worst-Case:{' '}
                  <strong className="warn-text">
                    {Math.round(po.worstCaseWarmupHours * 60)} min
                  </strong>
                </div>
                {po.presentationBreakdown.map((bd, i) => (
                  <div
                    key={i}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '0.79rem',
                      padding: '4px 0',
                      borderTop: '1px solid var(--border)',
                    }}
                  >
                    <span>
                      {getDayLabel(bd.day, weekStartISO, profile.todayDateISO)} (
                      {Math.round(bd.probability * 100)}%)
                    </span>
                    <span>
                      Recall {Math.round(bd.retrievability * 100)}% · Warm-up{' '}
                      <strong>{Math.round(bd.warmupHours * 60)}m</strong>
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

import React from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Assignment, CalendarOverrides, CourseClass, StudentProfile } from '../types/scheduler';
import { AssignmentsPanel } from './AssignmentsPanel';

interface AssignmentsPageProps {
  assignments: Assignment[];
  classes: CourseClass[];
  calendarOverrides: CalendarOverrides;
  profile: StudentProfile;
  onChangeAssignments: (next: Assignment[]) => void;
  onBackToSchedule: () => void;
  onGoToOrder: () => void;
}

export const AssignmentsPage: React.FC<AssignmentsPageProps> = ({
  assignments,
  classes,
  calendarOverrides,
  profile,
  onChangeAssignments,
  onBackToSchedule,
  onGoToOrder,
}) => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        className="card"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div>
          <strong style={{ fontSize: '1rem' }}>
            Step 2: Weekly Assignments, Self-Directed Exams &amp; Presentations
          </strong>
          <div className="muted">
            Edit any assignment field anytime, inherit class homework due weekdays, and toggle
            auto-optimization of practice exam count.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={onBackToSchedule}>
            <ArrowLeft size={14} /> Back to Schedule
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={onGoToOrder}>
            Compute Optimal Order <ArrowRight size={14} />
          </button>
        </div>
      </div>

      <AssignmentsPanel
        assignments={assignments}
        classes={classes}
        calendarOverrides={calendarOverrides}
        profile={profile}
        onChangeAssignments={onChangeAssignments}
      />
    </div>
  );
};

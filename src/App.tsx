import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Calendar,
  ClipboardList,
  Copy,
  Download,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { AppState } from './types/scheduler';
import { createDefaultPreset } from './data/presets';
import {
  addDaysISO,
  formatShortDate,
  generateRecurringStudyBlocks,
  getTodayISO,
  resolveEffectiveAssignmentsForWeek,
  resolveStudyBlocksForWeek,
} from './engine/studyBlockGenerator';
import { EMPIRICAL_FSRS_DECAY_W, solveOptimalSchedule } from './engine/optimizer';
import { SchedulePage } from './components/SchedulePage';
import { AssignmentsPage } from './components/AssignmentsPage';
import { OrderPage } from './components/OrderPage';
import { ErrorBoundary } from './components/ErrorBoundary';

type PageKey = 'schedule' | 'assignments' | 'order';

const STORAGE_KEY = 'chronoslearn-scheduler-v8';
const MAX_HISTORY = 40;

function sanitizeAppState(raw: Partial<AppState> | null | undefined): AppState {
  const today = getTodayISO();
  const fallback = createDefaultPreset(today);
  if (!raw || typeof raw !== 'object') return fallback;

  const todayDateISO =
    typeof raw.profile?.todayDateISO === 'string' && raw.profile.todayDateISO.includes('-')
      ? raw.profile.todayDateISO
      : today;
  // Work plan always calculates 7 days starting from (including) today
  const planningStartDateISO = todayDateISO;

  const profile = {
    ...fallback.profile,
    ...(raw.profile ?? {}),
    todayDateISO,
    planningStartDateISO,
    overtimeStartHour: Number.isFinite(raw.profile?.overtimeStartHour)
      ? raw.profile!.overtimeStartHour
      : 18.75,
    forgettingDecayW: EMPIRICAL_FSRS_DECAY_W,
    weights: {
      ...fallback.profile.weights,
      ...(raw.profile?.weights ?? {}),
    },
  };

  const classes = Array.isArray(raw.classes)
    ? raw.classes.map((c, idx) => ({
        ...c,
        difficultyRank: Number.isFinite(c.difficultyRank) ? c.difficultyRank : idx + 1,
        longTermStabilityDays: Number.isFinite(c.longTermStabilityDays)
          ? c.longTermStabilityDays
          : 2.5,
        exams: Array.isArray(c.exams) ? c.exams : [],
        defaultHwDueWeekday:
          c.defaultHwDueWeekday !== undefined ? c.defaultHwDueWeekday : null,
        defaultHwDueHour: Number.isFinite(c.defaultHwDueHour) ? c.defaultHwDueHour : 23.98,
        weeklySessions: Array.isArray(c.weeklySessions) ? c.weeklySessions : [],
      }))
    : fallback.classes;

  const assignments = Array.isArray(raw.assignments)
    ? raw.assignments.map((a) => ({
        ...a,
        minHours: Number.isFinite(a.minHours) ? a.minHours : 1.0,
        likelyHours: Number.isFinite(a.likelyHours) ? a.likelyHours : 2.0,
        maxHours: Number.isFinite(a.maxHours) ? a.maxHours : 3.0,
        deadlineDateISO:
          typeof a.deadlineDateISO === 'string' && a.deadlineDateISO.includes('-')
            ? a.deadlineDateISO
            : addDaysISO(planningStartDateISO, 2),
        difficultyOverride:
          a.difficultyOverride !== undefined ? a.difficultyOverride : null,
        remainingFraction: Number.isFinite(a.remainingFraction) ? a.remainingFraction : 1,
        presentationDates: Array.isArray(a.presentationDates)
          ? a.presentationDates.map((pd) => ({
              ...pd,
              dateISO:
                typeof pd.dateISO === 'string' && pd.dateISO.includes('-')
                  ? pd.dateISO
                  : addDaysISO(planningStartDateISO, 3),
            }))
          : [],
      }))
    : fallback.assignments;

  const recurringStudyBlocks = Array.isArray(raw.recurringStudyBlocks)
    ? raw.recurringStudyBlocks
    : fallback.recurringStudyBlocks;

  const calendarOverrides = {
    skippedRecurringIdsByDate: raw.calendarOverrides?.skippedRecurringIdsByDate ?? {},
    oneTimeStudyBlocks: Array.isArray(raw.calendarOverrides?.oneTimeStudyBlocks)
      ? raw.calendarOverrides.oneTimeStudyBlocks
      : [],
    oneTimeClassSessions: Array.isArray(raw.calendarOverrides?.oneTimeClassSessions)
      ? raw.calendarOverrides.oneTimeClassSessions
      : [],
    recurringHwOverrides: raw.calendarOverrides?.recurringHwOverrides ?? {},
  };

  return { classes, assignments, recurringStudyBlocks, calendarOverrides, profile };
}

function loadInitialState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return sanitizeAppState(JSON.parse(raw) as Partial<AppState>);
    }
  } catch {
    // ignore storage errors
  }
  return createDefaultPreset();
}

interface HistoryState {
  past: AppState[];
  present: AppState;
  future: AppState[];
}

export function App() {
  const [history, setHistory] = useState<HistoryState>(() => ({
    past: [],
    present: loadInitialState(),
    future: [],
  }));
  const [activePage, setActivePage] = useState<PageKey>('schedule');
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportFilename, setExportFilename] = useState('');
  const [exportCopied, setExportCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const state = history.present;

  const setState = useCallback((updater: AppState | ((prev: AppState) => AppState)) => {
    setHistory((h) => {
      const next = typeof updater === 'function' ? updater(h.present) : updater;
      if (next === h.present) return h;
      const nextPast = [...h.past, h.present];
      if (nextPast.length > MAX_HISTORY) {
        nextPast.shift();
      }
      return {
        past: nextPast,
        present: next,
        future: [],
      };
    });
  }, []);

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.past.length === 0) return h;
      const previous = h.past[h.past.length - 1];
      return {
        past: h.past.slice(0, -1),
        present: previous,
        future: [h.present, ...h.future],
      };
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((h) => {
      if (h.future.length === 0) return h;
      const next = h.future[0];
      return {
        past: [...h.past, h.present],
        present: next,
        future: h.future.slice(1),
      };
    });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
  }, [state]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTextInput =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable;
      if (isTextInput) return;

      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const activeStudyBlocks = useMemo(
    () =>
      resolveStudyBlocksForWeek(
        state.recurringStudyBlocks,
        state.calendarOverrides,
        state.profile.planningStartDateISO,
        state.profile.horizonDays,
        state.classes
      ),
    [
      state.recurringStudyBlocks,
      state.calendarOverrides,
      state.profile.planningStartDateISO,
      state.profile.horizonDays,
      state.classes,
    ]
  );

  const effectiveAssignments = useMemo(
    () =>
      resolveEffectiveAssignmentsForWeek(
        state.assignments,
        state.classes,
        state.calendarOverrides,
        state.profile
      ),
    [state.assignments, state.classes, state.calendarOverrides, state.profile]
  );

  const scheduleResult = useMemo(
    () =>
      solveOptimalSchedule(
        state.classes,
        effectiveAssignments,
        activeStudyBlocks,
        state.profile,
        state.calendarOverrides
      ),
    [state.classes, effectiveAssignments, activeStudyBlocks, state.profile, state.calendarOverrides]
  );

  const handleSyncStudyBlocks = () => {
    const generated = generateRecurringStudyBlocks(state.classes, state.profile);
    setState((prev) => ({ ...prev, recurringStudyBlocks: generated }));
  };

  const handleClearStudyBlocks = () => {
    setState((prev) => ({
      ...prev,
      recurringStudyBlocks: [],
      calendarOverrides: {
        ...prev.calendarOverrides,
        oneTimeStudyBlocks: [],
      },
    }));
  };

  const handleNewBlankCalendar = () => {
    setState((prev) => ({
      ...prev,
      classes: [],
      assignments: [],
      recurringStudyBlocks: [],
      calendarOverrides: {
        skippedRecurringIdsByDate: {},
        oneTimeStudyBlocks: [],
        oneTimeClassSessions: [],
        recurringHwOverrides: {},
      },
    }));
  };

  const handleReset = () => {
    setState(createDefaultPreset());
  };

  const handleOpenExport = () => {
    setExportFilename(`chronoslearn-${state.profile.todayDateISO}.json`);
    setExportCopied(false);
    setExportModalOpen(true);
  };

  const handleConfirmExport = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawName = exportFilename.trim() || `chronoslearn-${state.profile.todayDateISO}`;
    const safeName = rawName.replace(/[<>:"/\\|?*]+/g, '_');
    const finalName = safeName.toLowerCase().endsWith('.json') ? safeName : `${safeName}.json`;
    const jsonText = JSON.stringify(state, null, 2);

    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = finalName;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 2000);
    setExportModalOpen(false);
  };

  const handleCopyExportJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(state, null, 2));
      setExportCopied(true);
    } catch {
      // clipboard fallback ignored
    }
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as Partial<AppState>;
        setState(sanitizeAppState(parsed));
      } catch {
        // invalid JSON ignored
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleToggleCompleted = (assignmentId: string) => {
    setState((prev) => ({
      ...prev,
      assignments: prev.assignments.map((a) =>
        a.id === assignmentId
          ? {
              ...a,
              completed: !a.completed,
              remainingFraction: a.completed ? 1 : a.remainingFraction ?? 1,
            }
          : a
      ),
    }));
  };

  const handleUpdateRemainingFraction = (assignmentId: string, fraction: number) => {
    setState((prev) => ({
      ...prev,
      assignments: prev.assignments.map((a) =>
        a.id === assignmentId
          ? { ...a, completed: false, remainingFraction: fraction }
          : a
      ),
    }));
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1>
            <Brain size={24} color="#818cf8" /> ChronosLearn — Cognitive Assignment Scheduler
          </h1>
          <p>
            1. Mon–Sun Schedule → 2. Assignments → 3. 7-Day Plan Including Today (
            {formatShortDate(state.profile.todayDateISO, state.profile.todayDateISO)} –{' '}
            {formatShortDate(addDaysISO(state.profile.todayDateISO, 6), state.profile.todayDateISO)})
          </p>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-sm"
            disabled={history.past.length === 0}
            onClick={handleUndo}
            title="Undo (Ctrl+Z)"
            style={history.past.length === 0 ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
          >
            <Undo2 size={14} /> Undo
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={history.future.length === 0}
            onClick={handleRedo}
            title="Redo (Ctrl+Y)"
            style={
              history.future.length === 0 ? { opacity: 0.45, cursor: 'not-allowed' } : undefined
            }
          >
            <Redo2 size={14} /> Redo
          </button>
          <button type="button" className="btn btn-sm" onClick={handleOpenExport}>
            <Download size={14} /> Export JSON
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} /> Import JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={handleImport}
          />
          <button type="button" className="btn btn-sm" onClick={handleReset}>
            <RotateCcw size={14} /> Reset Demo Preset
          </button>
        </div>
      </header>

      <nav className="tabs">
        <button
          type="button"
          className={`tab-btn ${activePage === 'schedule' ? 'active' : ''}`}
          onClick={() => setActivePage('schedule')}
        >
          <Calendar size={16} /> 1. Schedule ({state.classes.length} Classes ·{' '}
          {activeStudyBlocks.length} Study Blocks)
        </button>
        <button
          type="button"
          className={`tab-btn ${activePage === 'assignments' ? 'active' : ''}`}
          onClick={() => setActivePage('assignments')}
        >
          <ClipboardList size={16} /> 2. Assignments ({effectiveAssignments.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${activePage === 'order' ? 'active' : ''}`}
          onClick={() => setActivePage('order')}
        >
          <Sparkles size={16} /> 3. Order &amp; Tentative Calendar
        </button>
      </nav>

      <ErrorBoundary onReset={handleReset}>
        {activePage === 'schedule' && (
          <SchedulePage
            classes={state.classes}
            assignments={state.assignments}
            recurringStudyBlocks={state.recurringStudyBlocks}
            calendarOverrides={state.calendarOverrides}
            profile={state.profile}
            onChangeClasses={(next) => setState((p) => ({ ...p, classes: next }))}
            onChangeAssignments={(next) => setState((p) => ({ ...p, assignments: next }))}
            onChangeRecurringStudyBlocks={(next) =>
              setState((p) => ({ ...p, recurringStudyBlocks: next }))
            }
            onChangeCalendarOverrides={(next) =>
              setState((p) => ({ ...p, calendarOverrides: next }))
            }
            onChangeProfile={(next) =>
              setState((p) => ({
                ...p,
                profile: {
                  ...next,
                  planningStartDateISO: next.todayDateISO,
                },
              }))
            }
            onUpdateState={(updater) => setState(updater)}
            onSyncStudyBlocks={handleSyncStudyBlocks}
            onClearStudyBlocks={handleClearStudyBlocks}
            onNewBlankCalendar={handleNewBlankCalendar}
            onGoToAssignments={() => setActivePage('assignments')}
          />
        )}

        {activePage === 'assignments' && (
          <AssignmentsPage
            assignments={state.assignments}
            classes={state.classes}
            calendarOverrides={state.calendarOverrides}
            profile={state.profile}
            onChangeAssignments={(next) => setState((p) => ({ ...p, assignments: next }))}
            onBackToSchedule={() => setActivePage('schedule')}
            onGoToOrder={() => setActivePage('order')}
          />
        )}

        {activePage === 'order' && (
          <OrderPage
            result={scheduleResult}
            classes={state.classes}
            assignments={effectiveAssignments}
            studyBlocks={activeStudyBlocks}
            calendarOverrides={state.calendarOverrides}
            profile={state.profile}
            onToggleAssignmentCompleted={handleToggleCompleted}
            onUpdateRemainingFraction={handleUpdateRemainingFraction}
            onBackToAssignments={() => setActivePage('assignments')}
          />
        )}
      </ErrorBoundary>

      {exportModalOpen && (
        <div className="modal-backdrop" onMouseDown={() => setExportModalOpen(false)}>
          <form
            className="modal-card"
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={handleConfirmExport}
          >
            <div className="card-header" style={{ marginBottom: 10 }}>
              <h3 className="card-title" style={{ fontSize: '0.98rem' }}>
                <Download size={16} color="#818cf8" /> Export Schedule JSON
              </h3>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setExportModalOpen(false)}
              >
                <X size={14} />
              </button>
            </div>
            <div className="field" style={{ marginBottom: 14 }}>
              <label>File Name</label>
              <input
                type="text"
                autoFocus
                value={exportFilename}
                onChange={(e) => setExportFilename(e.target.value)}
                placeholder="chronoslearn-schedule.json"
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleCopyExportJson}
              >
                <Copy size={13} /> {exportCopied ? 'Copied JSON!' : 'Copy JSON'}
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setExportModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm">
                  <Download size={14} /> Download
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default App;

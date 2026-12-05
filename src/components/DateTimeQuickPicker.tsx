import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import {
  WEEKDAY_NAMES,
  addDaysISO,
  formatHour,
  formatShortDate,
  getMondayOfWeekISO,
  parseISODate,
} from '../engine/studyBlockGenerator';

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function toISODate(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatHour12(hourDecimal: number): string {
  const clamped = Math.max(0, Math.min(23.99, hourDecimal));
  const h24 = Math.floor(clamped);
  const m = Math.round((clamped - h24) * 60);
  const realH = m === 60 ? (h24 + 1) % 24 : h24;
  const realM = m === 60 ? 0 : m;
  if (hourDecimal >= 23.95) return '11:59 PM';
  const ampm = realH >= 12 ? 'PM' : 'AM';
  const h12 = realH % 12 === 0 ? 12 : realH % 12;
  return `${h12}:${String(realM).padStart(2, '0')} ${ampm}`;
}

interface QuickDatePickerProps {
  value: string;
  onChange: (iso: string) => void;
  minDateISO?: string;
  todayDateISO?: string;
  compact?: boolean;
  alignRight?: boolean;
  /** Shows Today / +1 Wk / +2 Wks / +4 Wks quick jump pills */
  showFutureWeekPresets?: boolean;
}

export const QuickDatePicker: React.FC<QuickDatePickerProps> = ({
  value,
  onChange,
  minDateISO,
  todayDateISO,
  compact = false,
  alignRight = false,
  showFutureWeekPresets = false,
}) => {
  const [open, setOpen] = useState(false);
  const [flipLeft, setFlipLeft] = useState(alignRight);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const baseAnchor = useMemo(() => parseISODate(value || todayDateISO || '2026-12-07'), [
    value,
    todayDateISO,
  ]);
  const [viewYear, setViewYear] = useState(baseAnchor.getFullYear());
  const [viewMonth, setViewMonth] = useState(baseAnchor.getMonth());

  useEffect(() => {
    if (open) {
      const dt = parseISODate(value || todayDateISO || '2026-12-07');
      setViewYear(dt.getFullYear());
      setViewMonth(dt.getMonth());
      const rect = wrapRef.current?.getBoundingClientRect();
      if (rect) {
        setFlipLeft(alignRight || rect.left + 275 > window.innerWidth);
      }
    }
  }, [open, value, todayDateISO, alignRight]);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocDown);
    return () => window.removeEventListener('mousedown', onDocDown);
  }, [open]);

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startWeekday = (firstOfMonth.getDay() + 6) % 7; // Mon=0..Sun=6
    const gridStart = new Date(viewYear, viewMonth, 1 - startWeekday);
    return Array.from({ length: 42 }, (_, idx) => {
      const dt = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + idx);
      return {
        iso: toISODate(dt),
        dayNum: dt.getDate(),
        inMonth: dt.getMonth() === viewMonth,
      };
    });
  }, [viewYear, viewMonth]);

  const refToday = todayDateISO ?? value;

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const quickPresets = showFutureWeekPresets
    ? [
        { label: 'This Wk', iso: getMondayOfWeekISO(refToday) },
        { label: '+1 Wk', iso: addDaysISO(getMondayOfWeekISO(refToday), 7) },
        { label: '+2 Wks', iso: addDaysISO(getMondayOfWeekISO(refToday), 14) },
        { label: '+3 Wks', iso: addDaysISO(getMondayOfWeekISO(refToday), 21) },
        { label: 'Finals (+4w)', iso: addDaysISO(getMondayOfWeekISO(refToday), 28) },
      ]
    : [
        { label: 'Today', iso: refToday },
        { label: 'Tmrw', iso: addDaysISO(refToday, 1) },
        { label: '+3d', iso: addDaysISO(refToday, 3) },
        { label: '+7d', iso: addDaysISO(refToday, 7) },
      ];

  return (
    <div ref={wrapRef} className="quick-picker-wrap">
      <button
        type="button"
        className={`quick-picker-btn ${compact ? 'compact' : ''}`}
        onClick={() => setOpen((o) => !o)}
      >
        <Calendar size={13} color="#818cf8" />
        <span>{formatShortDate(value, todayDateISO)}</span>
      </button>

      {open && (
        <div
          className="quick-picker-popover"
          style={flipLeft ? { right: 0, left: 'auto' } : { left: 0 }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="qp-presets">
            {quickPresets.map((p) => {
              const disabled = !!minDateISO && p.iso < minDateISO;
              return (
                <button
                  key={p.label}
                  type="button"
                  disabled={disabled}
                  className={`qp-chip ${p.iso === value ? 'active' : ''}`}
                  onClick={() => {
                    onChange(p.iso);
                    setOpen(false);
                  }}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="qp-cal-header">
            <button type="button" className="qp-nav" onClick={() => shiftMonth(-1)}>
              <ChevronLeft size={14} />
            </button>
            <strong>
              {FULL_MONTHS[viewMonth]} {viewYear}
            </strong>
            <button type="button" className="qp-nav" onClick={() => shiftMonth(1)}>
              <ChevronRight size={14} />
            </button>
          </div>

          <div className="qp-weekdays">
            {WEEKDAY_NAMES.map((w) => (
              <div key={w}>{w.slice(0, 2)}</div>
            ))}
          </div>

          <div className="qp-days-grid">
            {calendarCells.map((cell) => {
              const isSelected = cell.iso === value;
              const isToday = cell.iso === refToday;
              const isDisabled = !!minDateISO && cell.iso < minDateISO;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={isDisabled}
                  className={`qp-day-cell ${cell.inMonth ? '' : 'outside'} ${
                    isSelected ? 'selected' : ''
                  } ${isToday ? 'today' : ''}`}
                  onClick={() => {
                    onChange(cell.iso);
                    setOpen(false);
                  }}
                >
                  {cell.dayNum}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

interface QuickTimePickerProps {
  valueHour: number;
  onChange: (hour: number) => void;
  minHour?: number;
  maxHour?: number;
  disabled?: boolean;
  compact?: boolean;
  allowEndOfDay?: boolean;
}

export const QuickTimePicker: React.FC<QuickTimePickerProps> = ({
  valueHour,
  onChange,
  minHour = 6,
  maxHour = 23.75,
  disabled = false,
  compact = false,
  allowEndOfDay = true,
}) => {
  const [open, setOpen] = useState(false);
  const [flipLeft, setFlipLeft] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const rect = wrapRef.current?.getBoundingClientRect();
    if (rect) {
      setFlipLeft(rect.left + 225 > window.innerWidth);
    }
    const onDocDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocDown);
    return () => window.removeEventListener('mousedown', onDocDown);
  }, [open]);

  const slots = useMemo(() => {
    const out: number[] = [];
    for (let h = minHour; h <= maxHour + 1e-4; h += 0.25) {
      out.push(Math.round(h * 4) / 4);
    }
    if (allowEndOfDay && !out.some((x) => Math.abs(x - 23.98) < 0.05)) {
      out.push(23.98);
    }
    return out;
  }, [minHour, maxHour, allowEndOfDay]);

  const timePresets = [
    { label: '9 AM', hour: 9 },
    { label: '12 PM', hour: 12 },
    { label: '2 PM', hour: 14 },
    { label: '5 PM', hour: 17 },
    { label: '9 PM', hour: 21 },
    ...(allowEndOfDay ? [{ label: '11:59 PM', hour: 23.98 }] : []),
  ].filter((p) => p.hour >= minHour && (p.hour <= maxHour || (allowEndOfDay && p.hour > 23.9)));

  return (
    <div ref={wrapRef} className="quick-picker-wrap">
      <button
        type="button"
        disabled={disabled}
        className={`quick-picker-btn ${compact ? 'compact' : ''}`}
        onClick={() => !disabled && setOpen((o) => !o)}
        style={disabled ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
      >
        <Clock size={12} color="#34d399" />
        <span>{formatHour12(valueHour)}</span>
      </button>

      {open && !disabled && (
        <div
          className="quick-picker-popover quick-time-popover"
          style={flipLeft ? { right: 0, left: 'auto' } : { left: 0 }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="qp-presets" style={{ marginBottom: 6 }}>
            {timePresets.map((p) => (
              <button
                key={p.label}
                type="button"
                className={`qp-chip ${Math.abs(valueHour - p.hour) < 0.05 ? 'active' : ''}`}
                onClick={() => {
                  onChange(p.hour);
                  setOpen(false);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="qp-time-list">
            {slots.map((hr) => {
              const active = Math.abs(valueHour - hr) < 0.12;
              return (
                <button
                  key={hr}
                  type="button"
                  className={`qp-time-opt ${active ? 'active' : ''}`}
                  onClick={() => {
                    onChange(hr);
                    setOpen(false);
                  }}
                >
                  <span>{formatHour12(hr)}</span>
                  <span className="muted" style={{ fontSize: '0.7rem' }}>
                    {hr >= 23.95 ? '23:59' : formatHour(hr)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

import React, { forwardRef, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar as CalendarIcon, ChevronDown, ChevronLeft, ChevronRight, Lock, X } from 'lucide-react';
import { MONTH_NAMES } from '../utils/timeCalculations';

export interface ModernDatePickerProps {
  value: string; // YYYY-MM-DD or ''
  onChange: (value: string) => void;
  label?: string;
  modalTitle?: string;
  placeholder?: string;
  size?: 'xs' | 'sm' | 'md';
  disabled?: boolean;
  error?: boolean;
  required?: boolean;
  clearable?: boolean;
  /** When set, locks the calendar strictly to this month/year and shows only its dates. */
  lockToMonth?: { year: number; monthIndex: number };
  /** 0 = Sunday (default) through 6 = Saturday */
  firstDayOfWeek?: number;
  className?: string;
  triggerClassName?: string;
  ariaLabel?: string;
  id?: string;
  title?: string;
  showIcon?: boolean;
  showChevron?: boolean;
}

const WEEKDAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseIsoDate(raw: string): { year: number; monthIndex: number; day: number } | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return null;
  const [yStr, mStr, dStr] = raw.trim().split('-');
  const year = Number(yStr);
  const monthIndex = Number(mStr) - 1;
  const day = Number(dStr);
  if (!Number.isFinite(year) || monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) {
    return null;
  }
  const probe = new Date(year, monthIndex, day);
  if (probe.getFullYear() !== year || probe.getMonth() !== monthIndex || probe.getDate() !== day) {
    return null;
  }
  return { year, monthIndex, day };
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export const ModernDatePicker = forwardRef<HTMLButtonElement, ModernDatePickerProps>(
  (
    {
      value,
      onChange,
      label,
      modalTitle,
      placeholder = 'Select date',
      size = 'md',
      disabled = false,
      error = false,
      required = false,
      clearable = false,
      lockToMonth,
      firstDayOfWeek = 0,
      className = '',
      triggerClassName = '',
      ariaLabel,
      id,
      title,
      showIcon = true,
      showChevron = true,
    },
    forwardedRef
  ) => {
    const internalRef = useRef<HTMLButtonElement | null>(null);
    const setCombinedRef = (node: HTMLButtonElement | null) => {
      internalRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    };

    const today = useMemo(() => {
      const now = new Date();
      return {
        year: now.getFullYear(),
        monthIndex: now.getMonth(),
        day: now.getDate(),
        iso: toIsoDate(now.getFullYear(), now.getMonth(), now.getDate()),
      };
    }, []);

    const parsedValue = useMemo(() => parseIsoDate(value), [value]);

    const [isOpen, setIsOpen] = useState(false);
    const [pickerMode, setPickerMode] = useState<'days' | 'months' | 'years'>('days');
    const [viewYear, setViewYear] = useState<number>(
      lockToMonth ? lockToMonth.year : parsedValue ? parsedValue.year : today.year
    );
    const [viewMonth, setViewMonth] = useState<number>(
      lockToMonth ? lockToMonth.monthIndex : parsedValue ? parsedValue.monthIndex : today.monthIndex
    );

    const activeYear = lockToMonth ? lockToMonth.year : viewYear;
    const activeMonth = lockToMonth ? lockToMonth.monthIndex : viewMonth;

    const closeModal = () => {
      setIsOpen(false);
      setPickerMode('days');
    };

    const openModal = () => {
      if (disabled) return;
      if (lockToMonth) {
        setViewYear(lockToMonth.year);
        setViewMonth(lockToMonth.monthIndex);
      } else if (parsedValue) {
        setViewYear(parsedValue.year);
        setViewMonth(parsedValue.monthIndex);
      } else {
        setViewYear(today.year);
        setViewMonth(today.monthIndex);
      }
      setPickerMode('days');
      setIsOpen(true);
    };

    useEffect(() => {
      if (!isOpen) return;
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeModal();
          internalRef.current?.focus();
        }
      };
      window.addEventListener('keydown', handleKeyDown, true);
      return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [isOpen]);

    const normalizedFirstDay = ((firstDayOfWeek % 7) + 7) % 7;

    const orderedWeekdays = useMemo(() => {
      const cols: Array<{ label: string; dayIndex: number }> = [];
      for (let i = 0; i < 7; i++) {
        const dayIndex = (normalizedFirstDay + i) % 7;
        cols.push({ label: WEEKDAY_LABELS[dayIndex], dayIndex });
      }
      return cols;
    }, [normalizedFirstDay]);

    const calendarCells = useMemo(() => {
      const firstOfMonth = new Date(activeYear, activeMonth, 1);
      const startDow = firstOfMonth.getDay();
      const leadingBlanks = (startDow - normalizedFirstDay + 7) % 7;
      const daysInMonth = new Date(activeYear, activeMonth + 1, 0).getDate();

      const cells: Array<{ day: number | null; iso: string | null; dow: number }> = [];
      for (let i = 0; i < leadingBlanks; i++) {
        cells.push({ day: null, iso: null, dow: (normalizedFirstDay + i) % 7 });
      }
      for (let d = 1; d <= daysInMonth; d++) {
        const dow = (startDow + d - 1) % 7;
        cells.push({ day: d, iso: toIsoDate(activeYear, activeMonth, d), dow });
      }
      const trailingBlanks = (7 - (cells.length % 7)) % 7;
      for (let i = 0; i < trailingBlanks; i++) {
        const dow = (normalizedFirstDay + ((cells.length) % 7)) % 7;
        cells.push({ day: null, iso: null, dow });
      }
      return cells;
    }, [activeYear, activeMonth, normalizedFirstDay]);

    const yearRangeStart = Math.floor(activeYear / 12) * 12;
    const yearGrid = useMemo(
      () => Array.from({ length: 12 }, (_, idx) => yearRangeStart + idx),
      [yearRangeStart]
    );

    const handleSelectDay = (day: number) => {
      if (lockToMonth && (activeYear !== lockToMonth.year || activeMonth !== lockToMonth.monthIndex)) {
        return;
      }
      const iso = toIsoDate(activeYear, activeMonth, day);
      onChange(iso);
      closeModal();
      internalRef.current?.focus();
    };

    const handlePrevMonth = () => {
      if (lockToMonth) return;
      if (viewMonth === 0) {
        setViewMonth(11);
        setViewYear((y) => y - 1);
      } else {
        setViewMonth((m) => m - 1);
      }
    };

    const handleNextMonth = () => {
      if (lockToMonth) return;
      if (viewMonth === 11) {
        setViewMonth(0);
        setViewYear((y) => y + 1);
      } else {
        setViewMonth((m) => m + 1);
      }
    };

    const isTodayAllowed =
      !lockToMonth || (today.year === lockToMonth.year && today.monthIndex === lockToMonth.monthIndex);

    const sizeClasses =
      size === 'xs'
        ? 'h-8 px-2 text-[11px] sm:text-xs rounded-lg gap-1.5'
        : size === 'sm'
        ? 'h-9 px-2.5 text-xs rounded-xl gap-1.5'
        : 'h-10 px-2.5 sm:px-3 text-xs sm:text-sm rounded-xl gap-2';

    const resolvedTitle = modalTitle || label || ariaLabel || placeholder || 'Select Date';

    const modalContent = isOpen ? (
      <div
        data-modern-select-open="true"
        className="fixed inset-0 z-[120] modal-backdrop-safe flex items-center justify-center p-3 sm:p-4 bg-slate-950/45 dark:bg-black/70 hc-dark:bg-black/85 hc-amber:bg-black/85 backdrop-blur-xs animate-fade-in"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            closeModal();
          }
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={resolvedTitle}
          className="w-full max-w-[340px] sm:max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white shadow-2xl overflow-hidden animate-scale-in flex flex-col"
          onMouseDown={(e) => e.stopPropagation()}
        >
          {/* Modal Header matching ModernSelect */}
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30 hc-light:border-slate-300 bg-slate-50/80 dark:bg-slate-950/60 hc-dark:bg-black hc-amber:bg-black hc-light:bg-slate-50 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="shrink-0 text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black flex items-center">
                <CalendarIcon className="w-4 h-4" />
              </span>
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black truncate">
                {resolvedTitle}
              </h3>
            </div>
            <button
              type="button"
              onClick={closeModal}
              aria-label="Close date picker"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 dark:hover:text-slate-100 dark:hover:bg-slate-800 hc-dark:text-white hc-amber:text-amber-300 transition shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Month / Year Bar */}
          <div className="px-3.5 pt-3 pb-2 flex items-center justify-between gap-1.5 border-b border-slate-100 dark:border-slate-800/80 hc-dark:border-white/15 hc-amber:border-amber-400/20 hc-light:border-slate-200">
            {lockToMonth ? (
              <div className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/40 hc-dark:bg-white/10 hc-amber:bg-amber-400/15 hc-light:bg-slate-100 border border-indigo-200/70 dark:border-indigo-800/60 hc-dark:border-white/40 hc-amber:border-amber-400/50">
                <span className="text-xs sm:text-sm font-bold text-indigo-950 dark:text-indigo-100 hc-dark:text-white hc-amber:text-amber-100 hc-light:text-black tabular-nums truncate">
                  {MONTH_NAMES[activeMonth]} {activeYear}
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-200 shrink-0">
                  <Lock className="w-3 h-3" />
                  <span>Selected month</span>
                </span>
              </div>
            ) : pickerMode === 'years' ? (
              <>
                <button
                  type="button"
                  onClick={() => setViewYear((y) => y - 12)}
                  aria-label="Previous 12 years"
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/60 text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPickerMode('days')}
                  className="px-2.5 py-1 rounded-lg text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer tabular-nums"
                >
                  {yearRangeStart} &ndash; {yearRangeStart + 11}
                </button>
                <button
                  type="button"
                  onClick={() => setViewYear((y) => y + 12)}
                  aria-label="Next 12 years"
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/60 text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            ) : pickerMode === 'months' ? (
              <>
                <button
                  type="button"
                  onClick={() => setViewYear((y) => y - 1)}
                  aria-label="Previous year"
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/60 text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPickerMode('years')}
                  className="px-2.5 py-1 rounded-lg text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer tabular-nums inline-flex items-center gap-1"
                >
                  <span>{activeYear}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewYear((y) => y + 1)}
                  aria-label="Next year"
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/60 text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  aria-label="Previous month"
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/60 text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="flex items-center gap-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setPickerMode('months')}
                    className="px-2 py-1 rounded-lg text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300 transition cursor-pointer truncate inline-flex items-center gap-1"
                  >
                    <span>{MONTH_NAMES[activeMonth]}</span>
                    <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerMode('years')}
                    className="px-2 py-1 rounded-lg text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300 transition cursor-pointer tabular-nums inline-flex items-center gap-1 shrink-0"
                  >
                    <span>{activeYear}</span>
                    <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  aria-label="Next month"
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/60 text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>

          {/* Calendar Body */}
          <div className="p-3.5">
            {!lockToMonth && pickerMode === 'months' ? (
              <div className="grid grid-cols-3 gap-2">
                {SHORT_MONTHS.map((mLabel, idx) => {
                  const isCurrent = idx === activeMonth;
                  return (
                    <button
                      key={mLabel}
                      type="button"
                      onClick={() => {
                        setViewMonth(idx);
                        setPickerMode('days');
                      }}
                      className={`h-10 rounded-xl text-xs font-bold transition cursor-pointer ${
                        isCurrent
                          ? 'bg-indigo-600 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-800/70 hc-dark:bg-black hc-dark:border hc-dark:border-white/30 hc-amber:bg-black hc-amber:border hc-amber:border-amber-400/30 text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-100 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-200'
                      }`}
                    >
                      {mLabel}
                    </button>
                  );
                })}
              </div>
            ) : !lockToMonth && pickerMode === 'years' ? (
              <div className="grid grid-cols-3 gap-2">
                {yearGrid.map((yr) => {
                  const isCurrent = yr === activeYear;
                  return (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => {
                        setViewYear(yr);
                        setPickerMode('months');
                      }}
                      className={`h-10 rounded-xl text-xs font-bold tabular-nums transition cursor-pointer ${
                        isCurrent
                          ? 'bg-indigo-600 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-800/70 hc-dark:bg-black hc-dark:border hc-dark:border-white/30 hc-amber:bg-black hc-amber:border hc-amber:border-amber-400/30 text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-100 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-200'
                      }`}
                    >
                      {yr}
                    </button>
                  );
                })}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-7 gap-1 mb-1.5 text-center">
                  {orderedWeekdays.map((col) => {
                    const isWeekendCol = col.dayIndex === 0 || col.dayIndex === 6;
                    return (
                      <div
                        key={col.label}
                        className={`text-[10px] font-bold uppercase tracking-wider py-1 ${
                          isWeekendCol
                            ? 'text-rose-500 dark:text-rose-400 hc-dark:text-white/80 hc-amber:text-amber-300'
                            : 'text-slate-400 dark:text-slate-500 hc-dark:text-white/70 hc-amber:text-amber-200/80'
                        }`}
                      >
                        {col.label}
                      </div>
                    );
                  })}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {calendarCells.map((cell, idx) => {
                    if (cell.day === null || cell.iso === null) {
                      return <div key={`blank-${idx}`} className="aspect-square" aria-hidden="true" />;
                    }
                    const isSelected = cell.iso === value;
                    const isToday = cell.iso === today.iso;
                    const isWeekend = cell.dow === 0 || cell.dow === 6;
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        onClick={() => handleSelectDay(cell.day!)}
                        aria-label={`${MONTH_NAMES[activeMonth]} ${cell.day}, ${activeYear}`}
                        aria-pressed={isSelected}
                        className={`aspect-square w-full rounded-xl text-xs font-semibold tabular-nums flex items-center justify-center transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 ${
                          isSelected
                            ? 'bg-indigo-600 text-white font-bold shadow-sm ring-2 ring-indigo-500/25 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white'
                            : isToday
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-200 ring-1 ring-indigo-400/70 dark:ring-indigo-500/60 font-bold hover:bg-indigo-100 dark:hover:bg-indigo-900/70 hc-dark:border hc-dark:border-white hc-dark:text-white hc-amber:border hc-amber:border-amber-400 hc-amber:text-amber-200'
                            : isWeekend
                            ? 'text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 hc-dark:text-white hc-amber:text-amber-100 hc-light:text-black'
                        }`}
                      >
                        {cell.day}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* Footer shortcuts */}
          <div className="px-3.5 py-2.5 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/20 hc-amber:border-amber-400/25 hc-light:border-slate-200 bg-slate-50/70 dark:bg-slate-950/50 hc-dark:bg-black hc-amber:bg-black flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5">
              {isTodayAllowed && (
                <button
                  type="button"
                  onClick={() => {
                    onChange(today.iso);
                    closeModal();
                    internalRef.current?.focus();
                  }}
                  className="px-2.5 py-1 rounded-lg font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/80 dark:hover:bg-indigo-950/60 hc-dark:text-white hc-dark:border hc-dark:border-white/40 hc-amber:text-amber-300 hc-amber:border hc-amber:border-amber-400/40 transition cursor-pointer"
                >
                  Today
                </button>
              )}
              {clearable && !required && value && (
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    closeModal();
                    internalRef.current?.focus();
                  }}
                  className="px-2.5 py-1 rounded-lg font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
            <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500 hc-dark:text-white/70 hc-amber:text-amber-200/70 tabular-nums truncate">
              {parsedValue ? value : 'No date selected'}
            </span>
          </div>
        </div>
      </div>
    ) : null;

    return (
      <div className={`min-w-0 ${className}`}>
        {label && (
          <label
            htmlFor={id}
            className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 hc-dark:text-white/80 hc-amber:text-amber-300/90 hc-light:text-slate-800 mb-1 truncate"
          >
            {label}
          </label>
        )}
        <button
          ref={setCombinedRef}
          id={id}
          type="button"
          disabled={disabled}
          title={title}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-label={ariaLabel || label || placeholder}
          aria-required={required || undefined}
          onClick={openModal}
          className={`w-full ${sizeClasses} border flex items-center justify-between select-none transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
            disabled
              ? 'bg-slate-100 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed opacity-75'
              : error
              ? 'bg-white dark:bg-slate-950 border-rose-400 dark:border-rose-500 text-slate-800 dark:text-slate-100 cursor-pointer ring-2 ring-rose-500/15'
              : isOpen
              ? 'bg-white dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white border-indigo-500 ring-2 ring-indigo-500/15 text-slate-900 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black cursor-pointer'
              : 'bg-white dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white border-slate-200 dark:border-slate-700 hc-dark:border-white/40 hc-amber:border-amber-400/50 hc-light:border-slate-400 text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black hover:border-slate-300 dark:hover:border-slate-600 cursor-pointer'
          } ${triggerClassName}`}
        >
          <span className="flex items-center gap-1.5 min-w-0 flex-1 text-left">
            {showIcon && (
              <span className="shrink-0 text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black flex items-center">
                <CalendarIcon className={size === 'xs' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
              </span>
            )}
            <span
              className={`truncate font-mono tabular-nums ${
                parsedValue
                  ? 'font-semibold'
                  : 'font-sans font-normal text-slate-400 dark:text-slate-500'
              }`}
            >
              {parsedValue ? value : placeholder}
            </span>
          </span>
          {showChevron && (
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500 hc-dark:text-white hc-amber:text-amber-300 transition-transform duration-150 ${
                isOpen ? 'rotate-180 text-indigo-500 dark:text-indigo-400' : ''
              }`}
            />
          )}
        </button>

        {modalContent && typeof document !== 'undefined'
          ? createPortal(modalContent, document.body)
          : null}
      </div>
    );
  }
);

ModernDatePicker.displayName = 'ModernDatePicker';

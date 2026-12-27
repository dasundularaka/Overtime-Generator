import React, { useEffect, useState } from 'react';
import { Calendar, Clock, X } from 'lucide-react';
import {
  combineLocalPartsToIso,
  formatScheduleDateTime,
  getAnimationScheduleState,
  getLocalDateWeekday,
  getTodayLocalDateStr,
  splitIsoToLocalParts,
} from '../services/animationSettingsService';
import { ModernDatePicker } from './ModernDatePicker';
import { ScrollableTimePicker, TimePickerPreset } from './ScrollableTimePicker';

const START_TIME_PRESETS: TimePickerPreset[] = [
  { label: '12:00 AM', hour: 12, minute: 0, period: 'AM' },
  { label: '08:00 AM', hour: 8, minute: 0, period: 'AM' },
  { label: '09:00 AM', hour: 9, minute: 0, period: 'AM' },
  { label: '06:00 PM', hour: 6, minute: 0, period: 'PM' },
];

const END_TIME_PRESETS: TimePickerPreset[] = [
  { label: '12:00 PM', hour: 12, minute: 0, period: 'PM' },
  { label: '05:00 PM', hour: 5, minute: 0, period: 'PM' },
  { label: '09:00 PM', hour: 9, minute: 0, period: 'PM' },
  { label: '11:59 PM', hour: 11, minute: 59, period: 'PM' },
];

export interface ScheduleDateTimeCardsProps {
  idPrefix: string;
  startAt?: string;
  endAt?: string;
  invalidOrder?: boolean;
  firstDayOfWeek?: number;
  onChangeSchedule: (next: { startAt?: string; endAt?: string }) => void;
}

export const ScheduleDateTimeCards: React.FC<ScheduleDateTimeCardsProps> = ({
  idPrefix,
  startAt,
  endAt,
  invalidOrder = false,
  firstDayOfWeek = 0,
  onChangeSchedule,
}) => {
  const startParts = splitIsoToLocalParts(startAt);
  const endParts = splitIsoToLocalParts(endAt);

  const startWeekday = getLocalDateWeekday(startParts.date);
  const endWeekday = getLocalDateWeekday(endParts.date);

  const hasStart = Boolean(startParts.date);
  const hasEnd = Boolean(endParts.date);

  const handleStartDateChange = (nextDate: string) => {
    if (!nextDate) {
      onChangeSchedule({ startAt: undefined, endAt });
      return;
    }
    const nextIso = combineLocalPartsToIso(nextDate, startParts.time, '00:00');
    onChangeSchedule({ startAt: nextIso, endAt });
  };

  const handleStartTimeChange = (nextTime: string) => {
    if (!nextTime) {
      if (!startParts.date) {
        onChangeSchedule({ startAt: undefined, endAt });
      } else {
        onChangeSchedule({
          startAt: combineLocalPartsToIso(startParts.date, '00:00', '00:00'),
          endAt,
        });
      }
      return;
    }
    const baseDate = startParts.date || getTodayLocalDateStr();
    onChangeSchedule({
      startAt: combineLocalPartsToIso(baseDate, nextTime, '00:00'),
      endAt,
    });
  };

  const handleEndDateChange = (nextDate: string) => {
    if (!nextDate) {
      onChangeSchedule({ startAt, endAt: undefined });
      return;
    }
    const nextIso = combineLocalPartsToIso(nextDate, endParts.time, '23:59');
    onChangeSchedule({ startAt, endAt: nextIso });
  };

  const handleEndTimeChange = (nextTime: string) => {
    if (!nextTime) {
      if (!endParts.date) {
        onChangeSchedule({ startAt, endAt: undefined });
      } else {
        onChangeSchedule({
          startAt,
          endAt: combineLocalPartsToIso(endParts.date, '23:59', '23:59'),
        });
      }
      return;
    }
    const baseDate = endParts.date || startParts.date || getTodayLocalDateStr();
    onChangeSchedule({
      startAt,
      endAt: combineLocalPartsToIso(baseDate, nextTime, '23:59'),
    });
  };

  const startCardClass = invalidOrder
    ? 'border-rose-400 dark:border-rose-500 ring-1 ring-rose-400/30 bg-rose-50/15 dark:bg-rose-950/15'
    : hasStart
    ? 'border-emerald-300/90 dark:border-emerald-800/70 bg-white dark:bg-slate-900 shadow-xs'
    : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900';

  const endCardClass = invalidOrder
    ? 'border-rose-400 dark:border-rose-500 ring-1 ring-rose-400/30 bg-rose-50/15 dark:bg-rose-950/15'
    : hasEnd
    ? 'border-indigo-300/90 dark:border-indigo-800/70 bg-white dark:bg-slate-900 shadow-xs'
    : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900';

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {/* Start Date & Time Card */}
      <div
        className={`rounded-2xl border p-3.5 space-y-3 transition-colors hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400 hc-light:bg-white hc-light:border-black ${startCardClass}`}
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-bold text-slate-900 dark:text-white hc-light:text-black">
              Start
            </span>
            {startWeekday ? (
              <>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                  ·
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                  {startWeekday}
                </span>
              </>
            ) : (
              <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                Optional
              </span>
            )}
          </div>
          {hasStart && (
            <button
              type="button"
              onClick={() => onChangeSchedule({ startAt: undefined, endAt })}
              aria-label="Clear start date and time"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer shrink-0 whitespace-nowrap"
            >
              <X className="w-3 h-3" />
              <span>Clear</span>
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          <ModernDatePicker
            id={`${idPrefix}-start-date`}
            size="md"
            value={startParts.date}
            onChange={handleStartDateChange}
            label="Start Date"
            modalTitle="Select Start Date"
            placeholder="Select date"
            clearable
            firstDayOfWeek={firstDayOfWeek}
            error={invalidOrder}
            ariaLabel="Start Date"
          />

          <div>
            <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hc-dark:text-white/80 hc-amber:text-amber-300/90 hc-light:text-slate-800 flex items-center gap-1.5 mb-1">
              <Clock className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Start Time</span>
            </label>
            <ScrollableTimePicker
              isTimeIn={true}
              portalToBody={true}
              value={startParts.time}
              onChange={handleStartTimeChange}
              label="Start Time"
              placeholder="Select time"
              error={invalidOrder}
              quickPresets={START_TIME_PRESETS}
              triggerClassName="h-10 px-3 text-xs sm:text-sm"
            />
          </div>
        </div>
      </div>

      {/* End Date & Time Card */}
      <div
        className={`rounded-2xl border p-3.5 space-y-3 transition-colors hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400 hc-light:bg-white hc-light:border-black ${endCardClass}`}
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-bold text-slate-900 dark:text-white hc-light:text-black">
              End
            </span>
            {endWeekday ? (
              <>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                  ·
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                  {endWeekday}
                </span>
              </>
            ) : (
              <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                Optional
              </span>
            )}
          </div>
          {hasEnd && (
            <button
              type="button"
              onClick={() => onChangeSchedule({ startAt, endAt: undefined })}
              aria-label="Clear end date and time"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer shrink-0 whitespace-nowrap"
            >
              <X className="w-3 h-3" />
              <span>Clear</span>
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          <ModernDatePicker
            id={`${idPrefix}-end-date`}
            size="md"
            value={endParts.date}
            onChange={handleEndDateChange}
            label="End Date"
            modalTitle="Select End Date"
            placeholder="Select date"
            clearable
            firstDayOfWeek={firstDayOfWeek}
            error={invalidOrder}
            ariaLabel="End Date"
          />

          <div>
            <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hc-dark:text-white/80 hc-amber:text-amber-300/90 hc-light:text-slate-800 flex items-center gap-1.5 mb-1">
              <Clock className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>End Time</span>
            </label>
            <ScrollableTimePicker
              isTimeIn={false}
              portalToBody={true}
              value={endParts.time}
              onChange={handleEndTimeChange}
              label="End Time"
              placeholder="Select time"
              error={invalidOrder}
              quickPresets={END_TIME_PRESETS}
              triggerClassName="h-10 px-3 text-xs sm:text-sm"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

interface AnimationDurationControlProps {
  idPrefix: string;
  label?: string;
  description?: string;
  enabled: boolean;
  startAt?: string;
  endAt?: string;
  firstDayOfWeek?: number;
  onChangeSchedule: (next: { startAt?: string; endAt?: string }) => void;
}

export const AnimationDurationControl: React.FC<AnimationDurationControlProps> = ({
  idPrefix,
  label = 'Start & End Schedule',
  description = 'Choose optional Start and End dates & times. Leave blank to keep Always On.',
  enabled,
  startAt,
  endAt,
  firstDayOfWeek = 0,
  onChangeSchedule,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const hasSchedule = Boolean(startAt || endAt);

  useEffect(() => {
    if (!enabled || !hasSchedule) return;
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 10000);
    return () => clearInterval(t);
  }, [enabled, hasSchedule, startAt, endAt]);

  const state = getAnimationScheduleState({ enabled, startAt, endAt }, nowMs);
  const isInvalidOrder = Boolean(
    startAt &&
      endAt &&
      !Number.isNaN(Date.parse(startAt)) &&
      !Number.isNaN(Date.parse(endAt)) &&
      Date.parse(endAt) <= Date.parse(startAt)
  );

  const statusMeta = (() => {
    if (isInvalidOrder) {
      return {
        text: 'End date & time must be after Start date & time.',
        className: 'text-rose-600 dark:text-rose-400',
      };
    }
    if (!hasSchedule) {
      return {
        text: enabled ? 'Always On · no schedule limit' : 'Always On when enabled',
        className: 'text-slate-500 dark:text-slate-400',
      };
    }
    if (!enabled) {
      return {
        text: `Disabled · ${startAt ? `Starts ${formatScheduleDateTime(startAt)}` : 'Starts immediately'}${
          endAt ? ` · Ends ${formatScheduleDateTime(endAt)}` : ''
        }`,
        className: 'text-slate-500 dark:text-slate-400',
      };
    }
    if (state === 'scheduled') {
      return {
        text: `Scheduled · starts ${formatScheduleDateTime(startAt)}`,
        className: 'text-indigo-600 dark:text-indigo-400',
      };
    }
    if (state === 'ended') {
      return {
        text: `Ended · ${formatScheduleDateTime(endAt)}`,
        className: 'text-amber-600 dark:text-amber-400',
      };
    }
    return {
      text: endAt
        ? `Active now · ends ${formatScheduleDateTime(endAt)}`
        : `Active now · started ${formatScheduleDateTime(startAt)}`,
      className: 'text-emerald-600 dark:text-emerald-400',
    };
  })();

  return (
    <div className="px-5 py-4 sm:px-6 space-y-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
            <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{label}</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
            {description}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className={`text-xs font-semibold tabular-nums ${statusMeta.className}`}>
            {statusMeta.text}
          </span>
          {hasSchedule && (
            <button
              type="button"
              onClick={() => onChangeSchedule({ startAt: undefined, endAt: undefined })}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear Both</span>
            </button>
          )}
        </div>
      </div>

      <ScheduleDateTimeCards
        idPrefix={idPrefix}
        startAt={startAt}
        endAt={endAt}
        invalidOrder={isInvalidOrder}
        firstDayOfWeek={firstDayOfWeek}
        onChangeSchedule={onChangeSchedule}
      />
    </div>
  );
};

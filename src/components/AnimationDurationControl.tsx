import React, { useEffect, useState } from 'react';
import { Calendar, X } from 'lucide-react';
import {
  dateTimeLocalValueToIso,
  formatScheduleDateTime,
  getAnimationScheduleState,
  isoToDateTimeLocalValue,
} from '../services/animationSettingsService';

interface AnimationDurationControlProps {
  idPrefix: string;
  label?: string;
  description?: string;
  enabled: boolean;
  startAt?: string;
  endAt?: string;
  onChangeSchedule: (next: { startAt?: string; endAt?: string }) => void;
}

export const AnimationDurationControl: React.FC<AnimationDurationControlProps> = ({
  idPrefix,
  label = 'Start & End Schedule',
  description = 'Choose optional Start and End dates & times. Leave blank to keep Always On.',
  enabled,
  startAt,
  endAt,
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
        text: enabled ? 'Always On (no schedule limit)' : 'No schedule set — Always On when enabled',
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
        text: `Scheduled — starts ${formatScheduleDateTime(startAt)}`,
        className: 'text-indigo-600 dark:text-indigo-400',
      };
    }
    if (state === 'ended') {
      return {
        text: `Ended on ${formatScheduleDateTime(endAt)}`,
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

  const startLocal = isoToDateTimeLocalValue(startAt);
  const endLocal = isoToDateTimeLocalValue(endAt);

  return (
    <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
      <div className="md:col-span-5 space-y-1">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
          <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span>{label}</span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
          {description}
        </p>
        <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={`text-[11px] font-semibold ${statusMeta.className}`}>
            {statusMeta.text}
          </span>
          {hasSchedule && (
            <button
              type="button"
              onClick={() => onChangeSchedule({ startAt: undefined, endAt: undefined })}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`${idPrefix}-start-at`}
              className="text-[11px] font-semibold text-slate-700 dark:text-slate-300"
            >
              Start Date &amp; Time
            </label>
            {startAt && (
              <button
                type="button"
                onClick={() => onChangeSchedule({ startAt: undefined, endAt })}
                className="text-[10px] font-semibold text-slate-400 hover:text-rose-500 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
          <input
            id={`${idPrefix}-start-at`}
            type="datetime-local"
            value={startLocal}
            onChange={(e) =>
              onChangeSchedule({
                startAt: dateTimeLocalValueToIso(e.target.value),
                endAt,
              })
            }
            className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-white dark:[color-scheme:dark] focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`${idPrefix}-end-at`}
              className="text-[11px] font-semibold text-slate-700 dark:text-slate-300"
            >
              End Date &amp; Time
            </label>
            {endAt && (
              <button
                type="button"
                onClick={() => onChangeSchedule({ startAt, endAt: undefined })}
                className="text-[10px] font-semibold text-slate-400 hover:text-rose-500 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
          <input
            id={`${idPrefix}-end-at`}
            type="datetime-local"
            value={endLocal}
            min={startLocal || undefined}
            onChange={(e) =>
              onChangeSchedule({
                startAt,
                endAt: dateTimeLocalValueToIso(e.target.value),
              })
            }
            className={`w-full h-9 rounded-xl border bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-white dark:[color-scheme:dark] focus:ring-1 focus:outline-hidden ${
              isInvalidOrder
                ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500'
                : 'border-slate-200 dark:border-slate-700 focus:border-indigo-500 focus:ring-indigo-500'
            }`}
          />
        </div>
      </div>
    </div>
  );
};

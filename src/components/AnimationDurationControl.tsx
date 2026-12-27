import React, { useEffect, useState } from 'react';
import { Clock, RotateCcw } from 'lucide-react';
import {
  formatAnimationDuration,
  formatCountdownClock,
  getAnimationRemainingSeconds,
} from '../services/animationSettingsService';

export const ANIMATION_DURATION_PRESETS: Array<{ label: string; seconds: number }> = [
  { label: 'Always On', seconds: 0 },
  { label: '10s', seconds: 10 },
  { label: '30s', seconds: 30 },
  { label: '1m', seconds: 60 },
  { label: '2m', seconds: 120 },
  { label: '5m', seconds: 300 },
  { label: '15m', seconds: 900 },
  { label: '30m', seconds: 1800 },
  { label: '1h', seconds: 3600 },
];

interface AnimationDurationControlProps {
  idPrefix: string;
  label?: string;
  description?: string;
  enabled: boolean;
  durationSeconds?: number;
  enabledAt?: string;
  onChangeDuration: (seconds: number) => void;
  onRestartTimer?: () => void;
}

export const AnimationDurationControl: React.FC<AnimationDurationControlProps> = ({
  idPrefix,
  label = 'Display Duration',
  description = 'Automatically stop this animation after a set duration, or leave Always On.',
  enabled,
  durationSeconds = 0,
  enabledAt,
  onChangeDuration,
  onRestartTimer,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const safeDuration = Math.max(0, Math.min(86400, Math.round(Number(durationSeconds) || 0)));

  useEffect(() => {
    if (!enabled || safeDuration <= 0) return;
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [enabled, safeDuration, enabledAt]);

  const remaining = enabled
    ? getAnimationRemainingSeconds({ enabled, durationSeconds: safeDuration, enabledAt }, nowMs)
    : 0;
  const isExpired = enabled && safeDuration > 0 && remaining !== null && remaining <= 0;

  const hrs = Math.floor(safeDuration / 3600);
  const mins = Math.floor((safeDuration % 3600) / 60);
  const secs = safeDuration % 60;

  const setHms = (h: number, m: number, s: number) => {
    const clampedH = Math.max(0, Math.min(24, Math.floor(Number.isFinite(h) ? h : 0)));
    const clampedM = Math.max(0, Math.min(59, Math.floor(Number.isFinite(m) ? m : 0)));
    const clampedS = Math.max(0, Math.min(59, Math.floor(Number.isFinite(s) ? s : 0)));
    const total = Math.min(86400, clampedH * 3600 + clampedM * 60 + clampedS);
    onChangeDuration(total);
  };

  return (
    <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
      <div className="md:col-span-5 space-y-1">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
          <Clock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span>{label}</span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
          {description}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span
            className={`text-[11px] font-mono font-semibold tabular-nums ${
              isExpired
                ? 'text-amber-600 dark:text-amber-400'
                : enabled && safeDuration > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {safeDuration === 0
              ? 'Always On'
              : !enabled
              ? `Runs for ${formatAnimationDuration(safeDuration)} when enabled`
              : isExpired
              ? 'Timer completed'
              : `Remaining: ${formatCountdownClock(remaining ?? safeDuration)}`}
          </span>
          {enabled && safeDuration > 0 && onRestartTimer && (
            <button
              type="button"
              onClick={onRestartTimer}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{isExpired ? 'Replay' : 'Restart timer'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="md:col-span-7 space-y-3">
        {/* Preset buttons */}
        <div className="flex flex-wrap gap-1.5">
          {ANIMATION_DURATION_PRESETS.map((preset) => {
            const active = safeDuration === preset.seconds;
            return (
              <button
                key={preset.seconds}
                type="button"
                onClick={() => onChangeDuration(preset.seconds)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                  active
                    ? 'border-indigo-600 bg-indigo-50/80 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hc-dark:bg-zinc-900 hc-dark:border-amber-300 hc-dark:text-amber-300 hc-light:border-black hc-light:text-black'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Custom Hours / Minutes / Seconds inputs */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-0.5">
            Custom:
          </span>
          <label className="inline-flex items-center gap-1">
            <input
              id={`${idPrefix}-dur-h`}
              type="number"
              min={0}
              max={24}
              value={hrs}
              onChange={(e) => setHms(parseInt(e.target.value, 10) || 0, mins, secs)}
              className="w-14 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs font-mono tabular-nums text-slate-900 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
            />
            <span className="text-[11px] text-slate-500 dark:text-slate-400">h</span>
          </label>
          <label className="inline-flex items-center gap-1">
            <input
              id={`${idPrefix}-dur-m`}
              type="number"
              min={0}
              max={59}
              value={mins}
              onChange={(e) => setHms(hrs, parseInt(e.target.value, 10) || 0, secs)}
              className="w-14 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs font-mono tabular-nums text-slate-900 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
            />
            <span className="text-[11px] text-slate-500 dark:text-slate-400">m</span>
          </label>
          <label className="inline-flex items-center gap-1">
            <input
              id={`${idPrefix}-dur-s`}
              type="number"
              min={0}
              max={59}
              value={secs}
              onChange={(e) => setHms(hrs, mins, parseInt(e.target.value, 10) || 0)}
              className="w-14 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs font-mono tabular-nums text-slate-900 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
            />
            <span className="text-[11px] text-slate-500 dark:text-slate-400">s</span>
          </label>
        </div>
      </div>
    </div>
  );
};

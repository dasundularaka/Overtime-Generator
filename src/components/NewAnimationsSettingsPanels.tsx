import React, { useState } from 'react';
import { Calendar, Check, Flame, Heart, Sparkles, Type, X } from 'lucide-react';
import {
  HeartsStyle,
  LanternStyle,
  ScreenAnimationSettings,
  SweetsStyle,
  WatermarkStyle,
} from '../types';
import { dateTimeLocalValueToIso } from '../services/animationSettingsService';
import { AnimationDurationControl } from './AnimationDurationControl';

interface AnimationPanelProps {
  settings: ScreenAnimationSettings;
  updateDraft: (updater: (prev: ScreenAnimationSettings) => ScreenAnimationSettings) => void;
  commitToggle: (
    updater: (prev: ScreenAnimationSettings) => ScreenAnimationSettings,
    statusLabel?: string
  ) => Promise<void> | void;
}

export const GlobalAnimationDurationBar: React.FC<{
  onApplyToAll: (schedule: { startAt?: string; endAt?: string }) => void;
}> = ({ onApplyToAll }) => {
  const [globalStart, setGlobalStart] = useState('');
  const [globalEnd, setGlobalEnd] = useState('');
  const [rangeError, setRangeError] = useState<string | null>(null);

  const handleApply = () => {
    const startAt = dateTimeLocalValueToIso(globalStart);
    const endAt = dateTimeLocalValueToIso(globalEnd);
    if (startAt && endAt && Date.parse(endAt) <= Date.parse(startAt)) {
      setRangeError('End date & time must be after Start date & time.');
      return;
    }
    setRangeError(null);
    onApplyToAll({ startAt, endAt });
  };

  const handleClear = () => {
    setGlobalStart('');
    setGlobalEnd('');
    setRangeError(null);
    onApplyToAll({ startAt: undefined, endAt: undefined });
  };

  return (
    <div className="px-5 py-3.5 sm:px-6 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 hc-dark:bg-black hc-light:bg-white space-y-2.5">
      <div className="flex items-center gap-2">
        <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
          Set Start &amp; End Schedule for All Animations
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto] gap-2 items-end">
        <div className="space-y-1">
          <label
            htmlFor="global-anim-start"
            className="text-[11px] font-medium text-slate-600 dark:text-slate-400 block"
          >
            Start Date &amp; Time
          </label>
          <input
            id="global-anim-start"
            type="datetime-local"
            value={globalStart}
            onChange={(e) => {
              setGlobalStart(e.target.value);
              setRangeError(null);
            }}
            className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-2.5 text-xs text-slate-900 dark:text-white dark:[color-scheme:dark] focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
          />
        </div>
        <div className="space-y-1">
          <label
            htmlFor="global-anim-end"
            className="text-[11px] font-medium text-slate-600 dark:text-slate-400 block"
          >
            End Date &amp; Time
          </label>
          <input
            id="global-anim-end"
            type="datetime-local"
            value={globalEnd}
            min={globalStart || undefined}
            onChange={(e) => {
              setGlobalEnd(e.target.value);
              setRangeError(null);
            }}
            className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-2.5 text-xs text-slate-900 dark:text-white dark:[color-scheme:dark] focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
          />
        </div>
        <button
          type="button"
          onClick={handleApply}
          className="h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
        >
          Apply to All
        </button>
        <button
          type="button"
          onClick={handleClear}
          className="h-9 px-3 inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
        >
          <X className="w-3.5 h-3.5" />
          <span>Clear All</span>
        </button>
      </div>
      {rangeError && (
        <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">{rangeError}</p>
      )}
    </div>
  );
};

/* ==================== 4. HEARTS FALLING ==================== */
export const HeartsAnimationPanel: React.FC<AnimationPanelProps> = ({
  settings,
  updateDraft,
  commitToggle,
}) => {
  const cfg = settings.hearts;
  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
      {/* Enable Toggle */}
      <div className="px-4 sm:px-6 py-4 flex items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-800 text-rose-600 dark:text-rose-400 shrink-0">
            <Heart className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
              Enable Hearts Falling
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
              Shower soft swaying hearts gently across the application viewport.
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.enabled}
          aria-label="Enable hearts falling animation"
          onClick={() => {
            const nextEnabled = !cfg.enabled;
            void commitToggle(
              (prev) => ({
                ...prev,
                hearts: {
                  ...prev.hearts,
                  enabled: nextEnabled,
                },
              }),
              `Hearts falling animation ${nextEnabled ? 'enabled' : 'turned off'} globally.`
            );
          }}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-hidden ${
            cfg.enabled ? 'bg-indigo-600 hc-dark:bg-amber-300 hc-light:bg-black' : 'bg-slate-200 dark:bg-slate-700'
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white hc-dark:bg-black shadow-2xs transition ${
              cfg.enabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Style */}
      <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
        <div className="md:col-span-5">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">Heart Style</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
            Select glossy, double-layered, outlined, or mixed hearts.
          </p>
        </div>
        <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {(
            [
              { id: 'mixed', label: 'Mixed Blend', desc: 'Classic, double & outline hearts' },
              { id: 'classic', label: 'Classic Glossy', desc: 'Soft shaded floating hearts' },
              { id: 'double', label: 'Double Heart', desc: 'Nested dual-tone heart glow' },
              { id: 'outline', label: 'Minimal Outline', desc: 'Airy translucent line hearts' },
            ] as Array<{ id: HeartsStyle; label: string; desc: string }>
          ).map((opt) => {
            const selected = cfg.style === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateDraft((p) => ({ ...p, hearts: { ...p.hearts, style: opt.id } }))}
                className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                  selected
                    ? 'border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/40 hc-dark:bg-zinc-900 hc-dark:border-amber-300 hc-light:border-black ring-1 ring-indigo-600 hc-dark:ring-amber-300 hc-light:ring-black'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hc-dark:bg-black hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">{opt.label}</span>
                  {selected && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{opt.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Color */}
      <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
        <div className="md:col-span-5">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">Heart Colour</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Use a romantic multicolor palette or pick a single custom hue.
          </p>
        </div>
        <div className="md:col-span-7 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => updateDraft((p) => ({ ...p, hearts: { ...p.hearts, color: 'multicolor' } }))}
            className={`px-3 h-9 rounded-xl border text-xs font-semibold transition cursor-pointer ${
              cfg.color === 'multicolor'
                ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 ring-1 ring-indigo-600'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
            }`}
          >
            Multicolor
          </button>
          {['#E11D48', '#EC4899', '#F43F5E', '#BE123C', '#A855F7', '#F59E0B'].map((hex) => {
            const active = cfg.color.toLowerCase() === hex.toLowerCase();
            return (
              <button
                key={hex}
                type="button"
                aria-label={`Select heart color ${hex}`}
                onClick={() => updateDraft((p) => ({ ...p, hearts: { ...p.hearts, color: hex } }))}
                className={`w-9 h-9 rounded-xl border flex items-center justify-center transition cursor-pointer ${
                  active ? 'border-slate-900 dark:border-white ring-2 ring-indigo-500 ring-offset-1' : 'border-slate-200 dark:border-slate-700 hover:scale-105'
                }`}
                style={{ backgroundColor: hex }}
              >
                {active && <Check className="w-4 h-4 text-white drop-shadow-xs" />}
              </button>
            );
          })}
          <label className="inline-flex items-center gap-2 px-2.5 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs cursor-pointer">
            <input
              type="color"
              value={cfg.color === 'multicolor' ? '#E11D48' : cfg.color}
              onChange={(e) => updateDraft((p) => ({ ...p, hearts: { ...p.hearts, color: e.target.value } }))}
              className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
            />
            <span className="font-mono text-xs">{cfg.color === 'multicolor' ? 'Custom' : cfg.color.toUpperCase()}</span>
          </label>
        </div>
      </div>

      {/* Speed */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="hearts-speed-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Falling Speed
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">How quickly hearts drift downward.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="hearts-speed-range"
            type="range"
            min={0.2}
            max={3.0}
            step={0.1}
            value={cfg.speed}
            onChange={(e) => updateDraft((p) => ({ ...p, hearts: { ...p.hearts, speed: parseFloat(e.target.value) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {cfg.speed.toFixed(1)}x
          </span>
        </div>
      </div>

      {/* Size */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="hearts-size-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Heart Size
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">Base pixel diameter of each falling heart.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="hearts-size-range"
            type="range"
            min={8}
            max={36}
            step={1}
            value={cfg.size}
            onChange={(e) => updateDraft((p) => ({ ...p, hearts: { ...p.hearts, size: parseInt(e.target.value, 10) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {cfg.size}px
          </span>
        </div>
      </div>

      {/* Transparency */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="hearts-alpha-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Animation Transparency
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">Opacity of hearts overlay.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="hearts-alpha-range"
            type="range"
            min={0.1}
            max={1.0}
            step={0.05}
            value={cfg.transparency}
            onChange={(e) => updateDraft((p) => ({ ...p, hearts: { ...p.hearts, transparency: parseFloat(e.target.value) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {Math.round(cfg.transparency * 100)}%
          </span>
        </div>
      </div>

      {/* Interval */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="hearts-interval-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Shower Interval
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">0s for continuous falling, or pulse periodically.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="hearts-interval-range"
            type="range"
            min={0}
            max={120}
            step={5}
            value={cfg.intervalSeconds}
            onChange={(e) => updateDraft((p) => ({ ...p, hearts: { ...p.hearts, intervalSeconds: parseInt(e.target.value, 10) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-24 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {cfg.intervalSeconds === 0 ? 'Continuous' : `Every ${cfg.intervalSeconds}s`}
          </span>
        </div>
      </div>

      {/* Schedule */}
      <AnimationDurationControl
        idPrefix="hearts"
        enabled={cfg.enabled}
        startAt={cfg.startAt}
        endAt={cfg.endAt}
        onChangeSchedule={({ startAt, endAt }) =>
          updateDraft((p) => ({
            ...p,
            hearts: {
              ...p.hearts,
              startAt,
              endAt,
            },
          }))
        }
      />
    </div>
  );
};

/* ==================== 5. TRADITIONAL SWEETS FALLING ==================== */
export const SweetsAnimationPanel: React.FC<AnimationPanelProps> = ({
  settings,
  updateDraft,
  commitToggle,
}) => {
  const cfg = settings.sweets;
  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
      <div className="px-4 sm:px-6 py-4 flex items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800 text-amber-600 dark:text-amber-400 shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
              Enable Traditional Sweets Falling
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Celebrate with falling Konda Kevum, Kokis, and diamond Aluwa sweets across the screen.
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.enabled}
          aria-label="Enable traditional sweets falling animation"
          onClick={() => {
            const nextEnabled = !cfg.enabled;
            void commitToggle(
              (prev) => ({
                ...prev,
                sweets: {
                  ...prev.sweets,
                  enabled: nextEnabled,
                },
              }),
              `Traditional sweets animation ${nextEnabled ? 'enabled' : 'turned off'} globally.`
            );
          }}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-hidden ${
            cfg.enabled ? 'bg-indigo-600 hc-dark:bg-amber-300 hc-light:bg-black' : 'bg-slate-200 dark:bg-slate-700'
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white hc-dark:bg-black shadow-2xs transition ${
              cfg.enabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Style */}
      <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
        <div className="md:col-span-5">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">Sweet Selection</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Choose a festive Avurudu mix or a single traditional sweet.
          </p>
        </div>
        <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {(
            [
              { id: 'mixed', label: 'Avurudu Mix', desc: 'Konda Kevum, Kokis & Aluwa together' },
              { id: 'kevum', label: 'Konda Kevum', desc: 'Golden-brown traditional oil cakes' },
              { id: 'kokis', label: 'Kokis', desc: 'Crispy golden floral rosette wheels' },
              { id: 'aluwa', label: 'Aluwa', desc: 'Diamond-cut ivory cashew sweets' },
            ] as Array<{ id: SweetsStyle; label: string; desc: string }>
          ).map((opt) => {
            const selected = cfg.style === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateDraft((p) => ({ ...p, sweets: { ...p.sweets, style: opt.id } }))}
                className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                  selected
                    ? 'border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/40 hc-dark:bg-zinc-900 hc-dark:border-amber-300 hc-light:border-black ring-1 ring-indigo-600 hc-dark:ring-amber-300 hc-light:ring-black'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hc-dark:bg-black hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">{opt.label}</span>
                  {selected && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{opt.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Speed */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="sweets-speed-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Falling Speed
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">Adjust how swiftly sweets tumble down.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="sweets-speed-range"
            type="range"
            min={0.2}
            max={3.0}
            step={0.1}
            value={cfg.speed}
            onChange={(e) => updateDraft((p) => ({ ...p, sweets: { ...p.sweets, speed: parseFloat(e.target.value) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {cfg.speed.toFixed(1)}x
          </span>
        </div>
      </div>

      {/* Size */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="sweets-size-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Sweet Size
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">Scale of each Kevum, Kokis, or Aluwa piece.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="sweets-size-range"
            type="range"
            min={12}
            max={42}
            step={1}
            value={cfg.size}
            onChange={(e) => updateDraft((p) => ({ ...p, sweets: { ...p.sweets, size: parseInt(e.target.value, 10) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {cfg.size}px
          </span>
        </div>
      </div>

      {/* Transparency */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="sweets-alpha-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Animation Transparency
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">Control overall opacity of falling sweets.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="sweets-alpha-range"
            type="range"
            min={0.1}
            max={1.0}
            step={0.05}
            value={cfg.transparency}
            onChange={(e) => updateDraft((p) => ({ ...p, sweets: { ...p.sweets, transparency: parseFloat(e.target.value) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {Math.round(cfg.transparency * 100)}%
          </span>
        </div>
      </div>

      {/* Interval */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="sweets-interval-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Sweet Shower Interval
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">0s for continuous falling, or schedule periodic bursts.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="sweets-interval-range"
            type="range"
            min={0}
            max={120}
            step={5}
            value={cfg.intervalSeconds}
            onChange={(e) => updateDraft((p) => ({ ...p, sweets: { ...p.sweets, intervalSeconds: parseInt(e.target.value, 10) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-24 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {cfg.intervalSeconds === 0 ? 'Continuous' : `Every ${cfg.intervalSeconds}s`}
          </span>
        </div>
      </div>

      <AnimationDurationControl
        idPrefix="sweets"
        enabled={cfg.enabled}
        startAt={cfg.startAt}
        endAt={cfg.endAt}
        onChangeSchedule={({ startAt, endAt }) =>
          updateDraft((p) => ({
            ...p,
            sweets: {
              ...p.sweets,
              startAt,
              endAt,
            },
          }))
        }
      />
    </div>
  );
};

/* ==================== 6. WATERMARK BANNERS ==================== */
export const WatermarkAnimationPanel: React.FC<AnimationPanelProps> = ({
  settings,
  updateDraft,
  commitToggle,
}) => {
  const cfg = settings.watermark;
  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
      <div className="px-4 sm:px-6 py-4 flex items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 shrink-0">
            <Type className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
              Enable Watermark Banner
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Show custom greeting words or seasonal banners overlaid softly across the screen.
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.enabled}
          aria-label="Enable watermark banner animation"
          onClick={() => {
            const nextEnabled = !cfg.enabled;
            void commitToggle(
              (prev) => ({
                ...prev,
                watermark: {
                  ...prev.watermark,
                  enabled: nextEnabled,
                },
              }),
              `Watermark banner ${nextEnabled ? 'enabled' : 'turned off'} globally.`
            );
          }}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-hidden ${
            cfg.enabled ? 'bg-indigo-600 hc-dark:bg-amber-300 hc-light:bg-black' : 'bg-slate-200 dark:bg-slate-700'
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white hc-dark:bg-black shadow-2xs transition ${
              cfg.enabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Custom Words */}
      <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
        <div className="md:col-span-5">
          <label htmlFor="watermark-custom-text" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Custom Words / Message
          </label>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Supports English, Sinhala, Tamil, and festive messages (up to 80 characters).
          </p>
        </div>
        <div className="md:col-span-7 space-y-2">
          <input
            id="watermark-custom-text"
            type="text"
            maxLength={80}
            value={cfg.text}
            placeholder="e.g. Happy New Year! • සුබ අලුත් අවුරුද්දක් වේවා!"
            onChange={(e) =>
              updateDraft((p) => ({
                ...p,
                watermark: { ...p.watermark, text: e.target.value.slice(0, 80) },
              }))
            }
            className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs sm:text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
          />
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {[
              'Happy New Year!',
              'සුබ අලුත් අවුරුද්දක් වේවා!',
              'Happy Vesak!',
              "Season's Greetings",
              'Happy Valentine\'s Day',
            ].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => updateDraft((p) => ({ ...p, watermark: { ...p.watermark, text: sample } }))}
                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:border-indigo-500 cursor-pointer"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Style */}
      <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
        <div className="md:col-span-5">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">Banner Layout</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Choose how your custom words appear across the viewport.
          </p>
        </div>
        <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {(
            [
              { id: 'diagonal', label: 'Diagonal Grid', desc: 'Repeating angled watermark pattern' },
              { id: 'marquee', label: 'Scrolling Ribbons', desc: 'Smooth top & bottom banner tickers' },
              { id: 'center', label: 'Center Display', desc: 'Large subtle floating centerpiece text' },
              { id: 'corners', label: 'Corner Badges', desc: 'Clean framed corner greeting tags' },
            ] as Array<{ id: WatermarkStyle; label: string; desc: string }>
          ).map((opt) => {
            const selected = cfg.style === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateDraft((p) => ({ ...p, watermark: { ...p.watermark, style: opt.id } }))}
                className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                  selected
                    ? 'border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/40 hc-dark:bg-zinc-900 hc-dark:border-amber-300 hc-light:border-black ring-1 ring-indigo-600 hc-dark:ring-amber-300 hc-light:ring-black'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hc-dark:bg-black hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">{opt.label}</span>
                  {selected && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{opt.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Color */}
      <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
        <div className="md:col-span-5">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">Text &amp; Banner Colour</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Tint color for watermark text and ribbons.</p>
        </div>
        <div className="md:col-span-7 flex flex-wrap items-center gap-2">
          {['#6366F1', '#E11D48', '#F59E0B', '#10B981', '#0EA5E9', '#A855F7'].map((hex) => {
            const active = cfg.color.toLowerCase() === hex.toLowerCase();
            return (
              <button
                key={hex}
                type="button"
                aria-label={`Select watermark color ${hex}`}
                onClick={() => updateDraft((p) => ({ ...p, watermark: { ...p.watermark, color: hex } }))}
                className={`w-9 h-9 rounded-xl border flex items-center justify-center transition cursor-pointer ${
                  active ? 'border-slate-900 dark:border-white ring-2 ring-indigo-500 ring-offset-1' : 'border-slate-200 dark:border-slate-700 hover:scale-105'
                }`}
                style={{ backgroundColor: hex }}
              >
                {active && <Check className="w-4 h-4 text-white drop-shadow-xs" />}
              </button>
            );
          })}
          <label className="inline-flex items-center gap-2 px-2.5 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs cursor-pointer">
            <input
              type="color"
              value={cfg.color}
              onChange={(e) => updateDraft((p) => ({ ...p, watermark: { ...p.watermark, color: e.target.value } }))}
              className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
            />
            <span className="font-mono text-xs">{cfg.color.toUpperCase()}</span>
          </label>
        </div>
      </div>

      {/* Size */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="watermark-size-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Text Size
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">Scale factor for watermark words.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="watermark-size-range"
            type="range"
            min={0.6}
            max={2.0}
            step={0.05}
            value={cfg.size}
            onChange={(e) => updateDraft((p) => ({ ...p, watermark: { ...p.watermark, size: parseFloat(e.target.value) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {cfg.size.toFixed(2)}x
          </span>
        </div>
      </div>

      {/* Speed */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="watermark-speed-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Scroll / Drift Speed
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">Controls diagonal drift and ticker speed.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="watermark-speed-range"
            type="range"
            min={0.2}
            max={3.0}
            step={0.1}
            value={cfg.speed}
            onChange={(e) => updateDraft((p) => ({ ...p, watermark: { ...p.watermark, speed: parseFloat(e.target.value) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {cfg.speed.toFixed(1)}x
          </span>
        </div>
      </div>

      {/* Transparency */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="watermark-alpha-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Watermark Opacity
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">Keep subtle so tables and forms remain easy to read.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="watermark-alpha-range"
            type="range"
            min={0.05}
            max={0.85}
            step={0.02}
            value={cfg.transparency}
            onChange={(e) => updateDraft((p) => ({ ...p, watermark: { ...p.watermark, transparency: parseFloat(e.target.value) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {Math.round(cfg.transparency * 100)}%
          </span>
        </div>
      </div>

      <AnimationDurationControl
        idPrefix="watermark"
        enabled={cfg.enabled}
        startAt={cfg.startAt}
        endAt={cfg.endAt}
        onChangeSchedule={({ startAt, endAt }) =>
          updateDraft((p) => ({
            ...p,
            watermark: {
              ...p.watermark,
              startAt,
              endAt,
            },
          }))
        }
      />
    </div>
  );
};

/* ==================== 7. FLOATING LANTERNS ==================== */
export const LanternsAnimationPanel: React.FC<AnimationPanelProps> = ({
  settings,
  updateDraft,
  commitToggle,
}) => {
  const cfg = settings.lanterns;
  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
      <div className="px-4 sm:px-6 py-4 flex items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-50 dark:bg-orange-950/50 border border-orange-200/80 dark:border-orange-800 text-orange-600 dark:text-orange-400 shrink-0">
            <Flame className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
              Enable Floating Lanterns
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Release glowing Sky, Vesak Kooduwa, and Lotus lanterns drifting softly upward.
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.enabled}
          aria-label="Enable floating lanterns animation"
          onClick={() => {
            const nextEnabled = !cfg.enabled;
            void commitToggle(
              (prev) => ({
                ...prev,
                lanterns: {
                  ...prev.lanterns,
                  enabled: nextEnabled,
                },
              }),
              `Floating lanterns animation ${nextEnabled ? 'enabled' : 'turned off'} globally.`
            );
          }}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-hidden ${
            cfg.enabled ? 'bg-indigo-600 hc-dark:bg-amber-300 hc-light:bg-black' : 'bg-slate-200 dark:bg-slate-700'
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white hc-dark:bg-black shadow-2xs transition ${
              cfg.enabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Style */}
      <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
        <div className="md:col-span-5">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">Lantern Style</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Choose Sky lanterns, Vesak Kooduwa with swaying tassels, Lotus lanterns, or mixed.
          </p>
        </div>
        <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {(
            [
              { id: 'mixed', label: 'Festive Mix', desc: 'Sky, Vesak Kooduwa & Lotus lanterns' },
              { id: 'vesak', label: 'Vesak Kooduwa', desc: 'Octagonal lantern with flowing frills' },
              { id: 'sky', label: 'Sky Lantern', desc: 'Warm rising glowing paper lantern' },
              { id: 'lotus', label: 'Lotus Lantern', desc: 'Layered glowing petal lantern' },
            ] as Array<{ id: LanternStyle; label: string; desc: string }>
          ).map((opt) => {
            const selected = cfg.style === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateDraft((p) => ({ ...p, lanterns: { ...p.lanterns, style: opt.id } }))}
                className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                  selected
                    ? 'border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/40 hc-dark:bg-zinc-900 hc-dark:border-amber-300 hc-light:border-black ring-1 ring-indigo-600 hc-dark:ring-amber-300 hc-light:ring-black'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hc-dark:bg-black hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">{opt.label}</span>
                  {selected && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{opt.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Color */}
      <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
        <div className="md:col-span-5">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">Lantern Colour</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Choose multicolor glow or one custom color.</p>
        </div>
        <div className="md:col-span-7 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => updateDraft((p) => ({ ...p, lanterns: { ...p.lanterns, color: 'multicolor' } }))}
            className={`px-3 h-9 rounded-xl border text-xs font-semibold transition cursor-pointer ${
              cfg.color === 'multicolor'
                ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 ring-1 ring-indigo-600'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
            }`}
          >
            Multicolor
          </button>
          {['#F59E0B', '#FB923C', '#F43F5E', '#FACC15', '#EC4899', '#38BDF8'].map((hex) => {
            const active = cfg.color.toLowerCase() === hex.toLowerCase();
            return (
              <button
                key={hex}
                type="button"
                aria-label={`Select lantern color ${hex}`}
                onClick={() => updateDraft((p) => ({ ...p, lanterns: { ...p.lanterns, color: hex } }))}
                className={`w-9 h-9 rounded-xl border flex items-center justify-center transition cursor-pointer ${
                  active ? 'border-slate-900 dark:border-white ring-2 ring-indigo-500 ring-offset-1' : 'border-slate-200 dark:border-slate-700 hover:scale-105'
                }`}
                style={{ backgroundColor: hex }}
              >
                {active && <Check className="w-4 h-4 text-white drop-shadow-xs" />}
              </button>
            );
          })}
          <label className="inline-flex items-center gap-2 px-2.5 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs cursor-pointer">
            <input
              type="color"
              value={cfg.color === 'multicolor' ? '#F59E0B' : cfg.color}
              onChange={(e) => updateDraft((p) => ({ ...p, lanterns: { ...p.lanterns, color: e.target.value } }))}
              className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
            />
            <span className="font-mono text-xs">{cfg.color === 'multicolor' ? 'Custom' : cfg.color.toUpperCase()}</span>
          </label>
        </div>
      </div>

      {/* Count */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="lanterns-count-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Lantern Count
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">Number of lanterns floating across the sky.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="lanterns-count-range"
            type="range"
            min={3}
            max={20}
            step={1}
            value={cfg.count}
            onChange={(e) => updateDraft((p) => ({ ...p, lanterns: { ...p.lanterns, count: parseInt(e.target.value, 10) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {cfg.count}
          </span>
        </div>
      </div>

      {/* Speed */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="lanterns-speed-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Rising Speed
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">Adjust how gracefully lanterns ascend.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="lanterns-speed-range"
            type="range"
            min={0.2}
            max={3.0}
            step={0.1}
            value={cfg.speed}
            onChange={(e) => updateDraft((p) => ({ ...p, lanterns: { ...p.lanterns, speed: parseFloat(e.target.value) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {cfg.speed.toFixed(1)}x
          </span>
        </div>
      </div>

      {/* Size */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="lanterns-size-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Lantern Size
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">Visual scale factor of the lanterns.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="lanterns-size-range"
            type="range"
            min={0.6}
            max={2.0}
            step={0.05}
            value={cfg.size}
            onChange={(e) => updateDraft((p) => ({ ...p, lanterns: { ...p.lanterns, size: parseFloat(e.target.value) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {cfg.size.toFixed(2)}x
          </span>
        </div>
      </div>

      {/* Transparency */}
      <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
        <div className="md:col-span-5">
          <label htmlFor="lanterns-alpha-range" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Animation Transparency
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">Overall opacity and glow strength.</span>
        </div>
        <div className="md:col-span-7 flex items-center gap-3">
          <input
            id="lanterns-alpha-range"
            type="range"
            min={0.1}
            max={1.0}
            step={0.05}
            value={cfg.transparency}
            onChange={(e) => updateDraft((p) => ({ ...p, lanterns: { ...p.lanterns, transparency: parseFloat(e.target.value) } }))}
            className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
            {Math.round(cfg.transparency * 100)}%
          </span>
        </div>
      </div>

      <AnimationDurationControl
        idPrefix="lanterns"
        enabled={cfg.enabled}
        startAt={cfg.startAt}
        endAt={cfg.endAt}
        onChangeSchedule={({ startAt, endAt }) =>
          updateDraft((p) => ({
            ...p,
            lanterns: {
              ...p.lanterns,
              startAt,
              endAt,
            },
          }))
        }
      />
    </div>
  );
};

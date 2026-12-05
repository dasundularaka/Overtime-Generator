import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';

export interface FilterPopoverButtonProps {
  activeCount: number;
  onReset?: () => void;
  title?: string;
  subtitle?: string;
  label?: string;
  children: React.ReactNode;
  size?: 'sm' | 'md';
  className?: string;
  showLabelOnMobile?: boolean;
}

export const FilterPopoverButton: React.FC<FilterPopoverButtonProps> = ({
  activeCount,
  onReset,
  title = 'Filters',
  subtitle,
  label = 'Filter',
  children,
  size = 'md',
  className = '',
  showLabelOnMobile = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Don't close filter modal if a nested ModernSelect modal is currently open
        if (document.querySelector('[data-modern-select-open="true"]')) {
          return;
        }
        e.preventDefault();
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const isActive = activeCount > 0;
  const sizeClass =
    size === 'sm'
      ? 'h-9 px-2.5 sm:px-3 text-xs rounded-xl'
      : 'h-10 px-2.5 sm:px-3.5 text-xs sm:text-sm rounded-xl';

  const modal = isOpen ? (
    <div
      className="fixed inset-0 z-[110] modal-backdrop-safe flex items-center justify-center p-3 sm:p-4 bg-slate-950/45 dark:bg-black/70 hc-dark:bg-black/85 hc-amber:bg-black/85 backdrop-blur-xs animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          setIsOpen(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white shadow-2xl overflow-hidden animate-scale-in max-h-[85dvh] flex flex-col"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30 hc-light:border-slate-300 bg-slate-50/80 dark:bg-slate-950/60 hc-dark:bg-black hc-amber:bg-black shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 hc-dark:bg-white/15 hc-amber:bg-amber-400/15 flex items-center justify-center text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black truncate">
                  {title}
                </h3>
                {isActive && (
                  <span className="text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-md bg-indigo-600 text-white dark:bg-indigo-500">
                    {activeCount}
                  </span>
                )}
              </div>
              {subtitle && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            aria-label="Close filters"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 dark:hover:text-slate-100 dark:hover:bg-slate-800 hc-dark:text-white hc-amber:text-amber-300 transition shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 overflow-y-auto overscroll-contain flex-1">
          {children}
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30 hc-light:border-slate-300 bg-slate-50/70 dark:bg-slate-950/60 hc-dark:bg-black hc-amber:bg-black shrink-0">
          {onReset && isActive ? (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          ) : (
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              {isActive ? `${activeCount} active` : 'All items shown'}
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-xs font-semibold shadow-xs transition cursor-pointer hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white"
          >
            Apply Filters
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        aria-expanded={isOpen}
        aria-label={isActive ? `${title} (${activeCount} active)` : title}
        className={`shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-1.5 border font-semibold transition cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${sizeClass} ${
          isActive
            ? 'border-indigo-300 dark:border-indigo-500/60 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-indigo-50 dark:bg-indigo-500/15 hc-dark:bg-white/15 hc-amber:bg-amber-400/15 hc-light:bg-slate-200 text-indigo-700 dark:text-indigo-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black shadow-2xs'
            : 'border-slate-200 dark:border-slate-700 hc-dark:border-white/40 hc-amber:border-amber-400/50 hc-light:border-slate-400 bg-white dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black hover:bg-slate-50 dark:hover:bg-slate-800/80 hover:border-slate-300 dark:hover:border-slate-600'
        } ${className}`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
        <span className={showLabelOnMobile ? 'inline' : 'hidden min-[420px]:inline'}>
          {label}
        </span>
        {isActive && (
          <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-md text-[10px] font-bold tabular-nums bg-indigo-600 text-white dark:bg-indigo-500 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white">
            {activeCount}
          </span>
        )}
      </button>
      {modal && typeof document !== 'undefined' ? createPortal(modal, document.body) : null}
    </>
  );
};

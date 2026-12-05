import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface ModernSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  code?: string;
  disabled?: boolean;
  disabledReason?: string;
  searchText?: string;
}

export interface ModernSelectProps {
  options: ModernSelectOption[];
  value: string;
  onChange: (value: string) => void;
  label?: string;
  modalTitle?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  icon?: React.ReactNode;
  searchable?: boolean;
  size?: 'xs' | 'sm' | 'md';
  disabled?: boolean;
  error?: boolean;
  className?: string;
  triggerClassName?: string;
  ariaLabel?: string;
  id?: string;
}

export const ModernSelect: React.FC<ModernSelectProps> = ({
  options,
  value,
  onChange,
  label,
  modalTitle,
  placeholder = 'Select an option',
  searchPlaceholder = 'Search options...',
  emptyText = 'No matching options found.',
  icon,
  searchable,
  size = 'md',
  disabled = false,
  error = false,
  className = '',
  triggerClassName = '',
  ariaLabel,
  id,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const showSearch = searchable !== undefined ? searchable : options.length > 6;

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const haystack = `${opt.label} ${opt.sublabel || ''} ${opt.code || ''} ${opt.searchText || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [options, query]);

  const closeModal = () => {
    setIsOpen(false);
    setQuery('');
    setHighlightedIndex(-1);
  };

  useEffect(() => {
    if (!isOpen) return;

    const currentIdx = filteredOptions.findIndex(
      (opt) => opt.value === value && !opt.disabled
    );
    setHighlightedIndex(currentIdx >= 0 ? currentIdx : -1);

    const timer = window.setTimeout(() => {
      if (showSearch && window.innerWidth >= 640) {
        searchInputRef.current?.focus();
      }
      const selectedEl = listRef.current?.querySelector('[data-selected="true"]');
      if (selectedEl instanceof HTMLElement) {
        selectedEl.scrollIntoView({ block: 'nearest' });
      }
    }, 30);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
        triggerRef.current?.focus();
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const enabledIndices = filteredOptions
          .map((opt, idx) => (opt.disabled ? -1 : idx))
          .filter((idx) => idx !== -1);
        if (enabledIndices.length === 0) return;

        const pos = enabledIndices.indexOf(highlightedIndex);
        let nextIdx: number;
        if (e.key === 'ArrowDown') {
          nextIdx = pos === -1 || pos === enabledIndices.length - 1
            ? enabledIndices[0]
            : enabledIndices[pos + 1];
        } else {
          nextIdx = pos <= 0
            ? enabledIndices[enabledIndices.length - 1]
            : enabledIndices[pos - 1];
        }
        setHighlightedIndex(nextIdx);
        const itemEl = listRef.current?.querySelector(`[data-opt-index="${nextIdx}"]`);
        if (itemEl instanceof HTMLElement) {
          itemEl.scrollIntoView({ block: 'nearest' });
        }
        return;
      }

      if (e.key === 'Enter' && highlightedIndex >= 0) {
        const opt = filteredOptions[highlightedIndex];
        if (opt && !opt.disabled) {
          e.preventDefault();
          onChange(opt.value);
          closeModal();
          triggerRef.current?.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, filteredOptions, highlightedIndex, onChange]);

  const sizeClasses =
    size === 'xs'
      ? 'h-8 px-2 text-[11px] sm:text-xs rounded-lg gap-1.5'
      : size === 'sm'
      ? 'h-9 px-2.5 text-xs rounded-xl gap-1.5'
      : 'h-10 px-2.5 sm:px-3 text-xs sm:text-sm rounded-xl gap-2';

  const resolvedTitle = modalTitle || label || ariaLabel || placeholder || 'Select';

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
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white shadow-2xl overflow-hidden animate-scale-in max-h-[82dvh] sm:max-h-[72dvh] flex flex-col"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30 hc-light:border-slate-300 bg-slate-50/80 dark:bg-slate-950/60 hc-dark:bg-black hc-amber:bg-black hc-light:bg-slate-50 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {icon && (
              <span className="shrink-0 text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black flex items-center">
                {icon}
              </span>
            )}
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black truncate">
              {resolvedTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close selector"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 dark:hover:text-slate-100 dark:hover:bg-slate-800 hc-dark:text-white hc-amber:text-amber-300 transition shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {showSearch && (
          <div className="p-3 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/20 hc-amber:border-amber-400/25 hc-light:border-slate-200 bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black shrink-0">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightedIndex(-1);
                }}
                placeholder={searchPlaceholder}
                className="w-full h-9 pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/60 hc-light:border-slate-400 bg-slate-50 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-xs sm:text-sm text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-100 hc-light:text-black placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        <div
          ref={listRef}
          role="listbox"
          aria-label={resolvedTitle}
          className="overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800/80 hc-dark:divide-white/15 hc-amber:divide-amber-400/20 hc-light:divide-slate-200 flex-1"
        >
          {filteredOptions.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs sm:text-sm text-slate-400 dark:text-slate-500">
              {emptyText}
            </div>
          ) : (
            filteredOptions.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightedIndex && !opt.disabled;
              const isDisabled = Boolean(opt.disabled);

              return (
                <button
                  key={`${opt.value}-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={isDisabled}
                  disabled={isDisabled}
                  data-selected={isSelected ? 'true' : undefined}
                  data-opt-index={idx}
                  onMouseEnter={() => {
                    if (!isDisabled) setHighlightedIndex(idx);
                  }}
                  onClick={() => {
                    if (isDisabled) return;
                    onChange(opt.value);
                    closeModal();
                    triggerRef.current?.focus();
                  }}
                  className={`w-full px-4 py-2.5 sm:py-3 flex items-center justify-between gap-3 text-left transition ${
                    isDisabled
                      ? 'bg-slate-100/80 dark:bg-slate-800/50 hc-dark:bg-white/5 hc-amber:bg-amber-950/20 text-slate-400 dark:text-slate-500 cursor-not-allowed opacity-70'
                      : isSelected
                      ? 'bg-indigo-50/90 dark:bg-indigo-500/20 hc-dark:bg-white/20 hc-amber:bg-amber-400/20 hc-light:bg-slate-200 text-indigo-900 dark:text-indigo-100 hc-dark:text-white hc-amber:text-amber-100 hc-light:text-black font-semibold cursor-pointer'
                      : isHighlighted
                      ? 'bg-slate-100 dark:bg-slate-800/80 hc-dark:bg-white/10 hc-amber:bg-amber-400/10 text-slate-900 dark:text-slate-100 cursor-pointer'
                      : 'bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-100 hc-light:text-black hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`text-xs sm:text-sm truncate ${isSelected && !isDisabled ? 'font-bold' : 'font-medium'}`}>
                        {opt.label}
                      </span>
                      {opt.code && (
                        <span
                          className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded shrink-0 ${
                            isDisabled
                              ? 'bg-slate-200/80 dark:bg-slate-700/60 text-slate-400'
                              : isSelected
                              ? 'bg-indigo-100 dark:bg-indigo-500/30 text-indigo-700 dark:text-indigo-200'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {opt.code}
                        </span>
                      )}
                    </div>
                    {opt.sublabel && (
                      <p
                        className={`text-[11px] truncate mt-0.5 ${
                          isDisabled
                            ? 'text-slate-400 dark:text-slate-500'
                            : isSelected
                            ? 'text-indigo-600/90 dark:text-indigo-300/90'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {opt.sublabel}
                      </p>
                    )}
                  </div>

                  <div className="shrink-0 flex items-center gap-1.5">
                    {isDisabled && opt.disabledReason && (
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500 bg-slate-200/80 dark:bg-slate-700/70 px-1.5 py-0.5 rounded">
                        {opt.disabledReason}
                      </span>
                    )}
                    {isSelected && (
                      <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black" />
                    )}
                  </div>
                </button>
              );
            })
          )}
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
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel || label || placeholder}
        onClick={() => {
          if (!disabled) setIsOpen(true);
        }}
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
        <span className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 text-left">
          {icon && (
            <span className="shrink-0 text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black flex items-center">
              {icon}
            </span>
          )}
          <span
            className={`truncate ${
              selectedOption
                ? 'font-semibold'
                : 'font-normal text-slate-400 dark:text-slate-500'
            }`}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-slate-400 dark:text-slate-500 hc-dark:text-white hc-amber:text-amber-300 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-indigo-500 dark:text-indigo-400' : ''
          }`}
        />
      </button>

      {modalContent && typeof document !== 'undefined'
        ? createPortal(modalContent, document.body)
        : null}
    </div>
  );
};

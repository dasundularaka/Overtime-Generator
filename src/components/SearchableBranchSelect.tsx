import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Building2, Search, X, Check, ChevronDown, Plus, MapPin } from 'lucide-react';
import { Branch } from '../types';

interface SearchableBranchSelectProps {
  value: string;
  branchCode?: string;
  branches: Branch[];
  onChange: (branchName: string, branchCode: string) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  compact?: boolean;
  dropdownAlign?: 'left' | 'right';
}

export const SearchableBranchSelect: React.FC<SearchableBranchSelectProps> = ({
  value,
  branchCode,
  branches,
  onChange,
  placeholder = 'Search or select branch...',
  disabled = false,
  required = false,
  className = '',
  compact = false,
  dropdownAlign = 'left',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Close when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Focus search input when dropdown opens
  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      setHighlightedIndex(0);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  }, [isOpen]);

  // Find currently selected branch object
  const currentBranch = useMemo(() => {
    return branches.find(b => b.name.toLowerCase() === (value || '').toLowerCase());
  }, [branches, value]);

  // Filter branches based on query (name, code, or address)
  const filteredBranches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return [...branches].sort((a, b) => a.name.localeCompare(b.name));
    }
    return branches
      .filter(b => {
        const nameMatch = b.name.toLowerCase().includes(q);
        const codeMatch = b.branchCode.toLowerCase().includes(q);
        const addressMatch = b.address ? b.address.toLowerCase().includes(q) : false;
        return nameMatch || codeMatch || addressMatch;
      })
      .sort((a, b) => {
        // Prioritize exact prefix match
        const aStarts = a.name.toLowerCase().startsWith(q) || a.branchCode.toLowerCase().startsWith(q);
        const bStarts = b.name.toLowerCase().startsWith(q) || b.branchCode.toLowerCase().startsWith(q);
        if (aStarts && !bStarts) return -1;
        if (!aStarts && bStarts) return 1;
        return a.name.localeCompare(b.name);
      });
  }, [branches, searchQuery]);

  // Reset highlighted index on query change
  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery]);

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex(prev => Math.min(prev + 1, filteredBranches.length - 1));
      // Scroll into view
      scrollHighlightedIntoView(highlightedIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex(prev => Math.max(prev - 1, 0));
      scrollHighlightedIntoView(highlightedIndex - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredBranches.length > 0 && highlightedIndex >= 0 && highlightedIndex < filteredBranches.length) {
        const selected = filteredBranches[highlightedIndex];
        handleSelectBranch(selected.name, selected.branchCode);
      } else if (searchQuery.trim()) {
        handleSelectBranch(searchQuery.trim(), '');
      }
    }
  };

  const scrollHighlightedIntoView = (index: number) => {
    if (!listRef.current) return;
    const items = listRef.current.querySelectorAll('[data-branch-item]');
    if (items[index]) {
      items[index].scrollIntoView({ block: 'nearest' });
    }
  };

  const handleSelectBranch = (selectedName: string, selectedCode: string) => {
    onChange(selectedName, selectedCode);
    setIsOpen(false);
  };

  const displayCode = branchCode || currentBranch?.branchCode || '';

  return (
    <div ref={containerRef} className={`relative ${isOpen ? 'z-[100]' : 'z-20'} ${className}`} onKeyDown={handleKeyDown}>
      {/* Trigger Button */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen(!isOpen)}
        className={`w-full rounded-xl border text-left text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black font-medium flex items-center justify-between gap-2 transition cursor-pointer ${
          compact ? 'px-2.5 py-1 text-xs' : 'px-3 py-2 text-sm'
        } ${
          isOpen
            ? 'border-indigo-500 ring-2 ring-indigo-500/20 hc-dark:border-white hc-amber:border-amber-300 hc-light:border-black'
            : 'border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black hover:border-slate-400 dark:hover:border-slate-500'
        } ${disabled ? 'opacity-60 cursor-not-allowed bg-slate-100 dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <Building2 className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300 hc-light:text-black shrink-0`} />
          {value ? (
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <span className={`truncate font-semibold text-slate-900 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black ${compact ? 'text-xs' : 'text-sm'}`}>
                {value}
              </span>
              {displayCode && (
                <span className="font-mono text-[9px] font-bold text-indigo-700 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black bg-indigo-50 dark:bg-indigo-950/60 hc-dark:bg-black hc-light:bg-white border border-indigo-200 dark:border-indigo-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black px-1 py-0.2 rounded shrink-0">
                  #{displayCode}
                </span>
              )}
            </div>
          ) : (
            <span className={`text-slate-400 dark:text-slate-500 hc-amber:text-amber-300/70 hc-light:text-slate-700 font-sans font-normal truncate ${compact ? 'text-xs' : 'text-sm'}`}>
              {placeholder}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 text-slate-400 dark:text-slate-500 hc-light:text-black">
          <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isOpen ? 'rotate-180 text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300' : ''}`} />
        </div>
      </button>

      {/* Hidden input to support HTML form validation if required */}
      {required && (
        <input
          tabIndex={-1}
          autoComplete="off"
          style={{ opacity: 0, width: 0, height: 0, position: 'absolute' }}
          value={value}
          onChange={() => {}}
          required={required}
        />
      )}

      {/* Searchable Dropdown Popover (Centered modal auto-adjusted for all screen sizes) */}
      {isOpen && (
        <div
          className="fixed inset-0 z-[100] modal-backdrop-safe flex items-center justify-center bg-black/40 dark:bg-black/75 backdrop-blur-xs p-3 sm:p-4 animate-fade-in"
          onClick={() => setIsOpen(false)}
        >
          <div
            className="relative w-full max-w-md modal-panel-safe bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black overflow-hidden flex flex-col ring-1 ring-slate-900/10 animate-scale-in"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/30 hc-light:border-black flex items-center justify-between bg-slate-50/80 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black hc-light:bg-slate-100">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300 hc-light:text-black" />
                <span className="text-xs font-bold text-slate-800 dark:text-white hc-amber:text-amber-200 hc-light:text-black">Select Branch</span>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1 rounded-lg text-slate-400 dark:text-slate-400 hc-light:text-black hover:text-slate-600 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search Header */}
            <div className="p-3 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/20 hc-amber:border-amber-400/20 hc-light:border-black bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 hc-light:text-black absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={inputRef}
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search branch name, code, or city..."
                  className="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black rounded-xl focus:bg-white dark:focus:bg-slate-950 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black placeholder:text-slate-400"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hc-light:text-black p-0.5 rounded cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Match Counter Badge */}
              <div className="flex items-center justify-between mt-2 px-1 text-[11px] text-slate-500 dark:text-slate-400 hc-amber:text-amber-300/80 hc-light:text-black">
                <span>
                  {filteredBranches.length} {filteredBranches.length === 1 ? 'branch' : 'branches'} available
                </span>
                {searchQuery && (
                  <span className="text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300 hc-light:text-black font-medium truncate max-w-[180px]">Filtering &quot;{searchQuery}&quot;</span>
                )}
              </div>
            </div>

          {/* Branch Options List */}
          <div ref={listRef} className="max-h-[min(14rem,42dvh)] sm:max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 hc-dark:divide-white/15 hc-amber:divide-amber-400/20 hc-light:divide-black/20 py-1" role="listbox">
            {filteredBranches.length > 0 ? (
              filteredBranches.map((b, idx) => {
                const isSelected = b.name.toLowerCase() === (value || '').toLowerCase();
                const isHighlighted = idx === highlightedIndex;

                return (
                  <button
                    key={b.id || `${b.name}-${idx}`}
                    data-branch-item
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelectBranch(b.name, b.branchCode)}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 transition cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50/80 dark:bg-indigo-950/60 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-indigo-950 dark:text-indigo-100 font-semibold'
                        : isHighlighted
                          ? 'bg-slate-50 dark:bg-slate-800/90 hc-dark:bg-white/15 hc-amber:bg-amber-400/20 hc-light:bg-slate-100 text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black'
                          : 'text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black hover:bg-slate-50 dark:hover:bg-slate-800/80'
                    }`}
                    role="option"
                    aria-selected={isSelected}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div className={`mt-0.5 p-1 rounded-lg shrink-0 ${isSelected ? 'bg-indigo-100 dark:bg-indigo-900 hc-dark:bg-black hc-dark:text-white hc-amber:bg-black hc-amber:text-amber-300 hc-light:bg-white hc-light:text-black text-indigo-700 dark:text-indigo-200' : 'bg-slate-100 dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black text-slate-500 dark:text-slate-400 hc-light:text-black'}`}>
                        <Building2 className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold truncate">{b.name}</span>
                          <span className={`font-mono text-[10px] font-bold px-1 py-0.5 rounded shrink-0 border ${isSelected ? 'bg-white/80 dark:bg-slate-900/80 hc-dark:bg-black hc-dark:text-white hc-amber:bg-black hc-amber:text-amber-200 hc-light:bg-white hc-light:text-black border-slate-200 dark:border-slate-700' : 'text-slate-600 dark:text-slate-300 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black bg-slate-100 dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white border-slate-200 dark:border-slate-700 hc-dark:border-white/60 hc-amber:border-amber-400/60 hc-light:border-black'}`}>
                            #{b.branchCode}
                          </span>
                        </div>
                        {b.address && (
                          <div className={`flex items-center gap-1 text-[10px] truncate mt-0.5 ${isSelected ? 'opacity-80' : 'text-slate-400 dark:text-slate-500 hc-amber:text-amber-300/70 hc-light:text-slate-700'}`}>
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span className="truncate">{b.address}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {isSelected && (
                      <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 hc-dark:text-black hc-amber:text-black hc-light:text-white shrink-0 ml-2" />
                    )}
                  </button>
                );
              })
            ) : (
              <div className="p-4 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 hc-light:text-black">No branches match &quot;{searchQuery}&quot;</p>
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => handleSelectBranch(searchQuery.trim(), '')}
                    className="mt-2.5 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white border border-indigo-200 dark:border-indigo-700 hc-light:border-black text-indigo-700 dark:text-indigo-200 text-xs font-semibold hover:bg-indigo-100 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Use &quot;{searchQuery.trim()}&quot; as custom branch
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    )}
  </div>
  );
};

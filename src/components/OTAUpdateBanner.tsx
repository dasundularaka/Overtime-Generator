import React, { useEffect, useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import {
  applyOtaUpdate,
  getOtaState,
  OtaState,
  subscribeOtaState,
} from '../services/otaUpdateService';

export const OTAUpdateBanner: React.FC = () => {
  const [otaState, setOtaState] = useState<OtaState>(getOtaState());
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);

  useEffect(() => {
    return subscribeOtaState(setOtaState);
  }, []);

  if (otaState.status === 'applying') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:bottom-5 left-3 right-3 sm:left-auto sm:right-4 z-[70] sm:max-w-xs sm:w-auto rounded-2xl bg-slate-900 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-white hc-amber:text-amber-200 hc-light:text-black px-4 py-3 shadow-2xl border border-slate-700/80 hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black flex items-center gap-3 animate-fade-in"
      >
        <div className="w-8 h-8 rounded-xl bg-indigo-600/30 hc-light:bg-black border border-indigo-400/30 hc-dark:border-white hc-amber:border-amber-400 flex items-center justify-center shrink-0">
          <RefreshCw className="w-4 h-4 text-indigo-300 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-white animate-spin" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-bold text-white hc-amber:text-amber-200 hc-light:text-black leading-tight">Updating Application...</p>
          <p className="text-[11px] text-slate-300 hc-dark:text-white/80 hc-amber:text-amber-300/80 hc-light:text-black truncate mt-0.5">
            Applying latest release seamlessly
          </p>
        </div>
      </div>
    );
  }

  if (
    otaState.status === 'ready_with_unsaved' &&
    otaState.availableVersion &&
    dismissedVersion !== otaState.availableVersion
  ) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:bottom-5 left-3 right-3 sm:left-auto sm:right-4 z-[70] sm:max-w-sm sm:w-full rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black text-slate-900 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black p-3.5 sm:p-4 shadow-2xl border border-indigo-200 dark:border-indigo-700 hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black flex flex-col gap-3 animate-fade-in"
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white border border-indigo-100 dark:border-indigo-800 flex items-center justify-center shrink-0 text-indigo-600 dark:text-indigo-400">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black">New Update Ready</p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 hc-dark:text-white/90 hc-amber:text-amber-300/90 hc-light:text-black leading-relaxed mt-0.5">
                {otaState.releaseNotes ||
                  'A new version was released. It will apply automatically once your draft is saved.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDismissedVersion(otaState.availableVersion)}
            className="p-1 rounded-lg text-slate-400 dark:text-slate-400 hc-light:text-black hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
            aria-label="Dismiss update notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setDismissedVersion(otaState.availableVersion)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-slate-50 dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black text-xs font-semibold transition cursor-pointer"
          >
            Finish Editing First
          </button>
          <button
            type="button"
            onClick={() => applyOtaUpdate()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-white text-xs font-bold shadow-xs transition cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Apply Now</span>
          </button>
        </div>
      </div>
    );
  }

  return null;
};

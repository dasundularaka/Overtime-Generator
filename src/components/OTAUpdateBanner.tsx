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
        className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:bottom-4 left-0 right-0 z-[130] pointer-events-none flex justify-center px-2 sm:px-4"
      >
        <div className="pointer-events-auto inline-flex items-center gap-1.5 sm:gap-2.5 h-8 sm:h-9 md:h-10 max-w-[calc(100vw-1rem)] sm:max-w-[min(86vw,24rem)] px-3 sm:px-4 rounded-full bg-slate-950/95 dark:bg-[#171f2e]/95 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-white dark:text-slate-100 hc-amber:text-amber-300 hc-light:text-black border border-indigo-400/50 dark:border-indigo-400/45 hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black shadow-[0_12px_30px_rgba(2,6,23,0.45)] dark:shadow-[0_14px_34px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-md animate-fade-in">
          <RefreshCw className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-indigo-300 hc-amber:text-amber-300 hc-light:text-black animate-spin shrink-0" />
          <span className="text-[11px] sm:text-xs md:text-[13px] font-semibold truncate">
            Updating application...
          </span>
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
        className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:bottom-4 left-0 right-0 z-[130] pointer-events-none flex justify-center px-2 sm:px-4"
      >
        <div className="pointer-events-auto inline-flex items-center gap-1.5 sm:gap-2.5 h-8 sm:h-9 md:h-10 lg:h-11 max-w-[calc(100vw-1rem)] sm:max-w-[min(88vw,30rem)] pl-2.5 sm:pl-3.5 md:pl-4 pr-1.5 sm:pr-2 rounded-full bg-slate-950/95 dark:bg-[#171f2e]/95 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-white dark:text-slate-100 hc-amber:text-amber-200 hc-light:text-black border border-indigo-400/60 dark:border-indigo-400/50 hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black shadow-[0_14px_34px_rgba(2,6,23,0.48)] dark:shadow-[0_16px_38px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-md animate-fade-in">
          <Sparkles className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-indigo-300 hc-amber:text-amber-300 hc-light:text-black shrink-0" />
          <span className="text-[11px] sm:text-xs md:text-[13px] font-semibold truncate">
            New update ready
          </span>
          <button
            type="button"
            onClick={() => applyOtaUpdate()}
            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-indigo-500 hover:bg-indigo-400 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-white text-[10px] sm:text-[11px] font-bold transition cursor-pointer shrink-0"
          >
            <RefreshCw className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            <span>Update</span>
          </button>
          <button
            type="button"
            onClick={() => setDismissedVersion(otaState.availableVersion)}
            className="p-0.5 sm:p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/15 hc-amber:text-amber-300 hc-light:text-black hc-light:hover:bg-zinc-200 transition cursor-pointer shrink-0"
            aria-label="Dismiss update notice"
          >
            <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return null;
};

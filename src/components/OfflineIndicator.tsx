import React, { useEffect, useRef } from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { notifyBackOnline, notifyOffline } from '../utils/appNotifications';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const prevOnlineRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (prevOnlineRef.current === null) {
      prevOnlineRef.current = isOnline;
      if (!isOnline) {
        notifyOffline();
      }
      return;
    }

    if (prevOnlineRef.current && !isOnline) {
      notifyOffline();
    } else if (!prevOnlineRef.current && isOnline) {
      notifyBackOnline();
    }

    prevOnlineRef.current = isOnline;
  }, [isOnline]);

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:bottom-4 left-0 right-0 z-[125] pointer-events-none flex justify-center px-2 sm:px-4"
    >
      <div className="pointer-events-auto inline-flex items-center gap-1.5 sm:gap-2 h-7 sm:h-8 md:h-9 max-w-[calc(100vw-1rem)] sm:max-w-[min(86vw,26rem)] px-2.5 sm:px-3.5 md:px-4 rounded-full bg-slate-950/95 dark:bg-[#171f2e]/95 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-white dark:text-slate-100 hc-amber:text-amber-300 hc-light:text-black border border-amber-400/60 dark:border-amber-400/50 hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black shadow-[0_10px_28px_rgba(2,6,23,0.45)] dark:shadow-[0_14px_34px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-md animate-fade-in">
        <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
        <WifiOff className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-300 hc-light:text-black shrink-0" />
        <span className="text-[10px] sm:text-[11px] md:text-xs font-semibold truncate">
          Offline Mode &bull; Saving locally
        </span>
      </div>
    </div>
  );
};

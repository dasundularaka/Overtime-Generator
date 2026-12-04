import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom,0px))] md:bottom-4 left-3 right-3 sm:left-4 sm:right-auto max-w-[calc(100vw-1.5rem)] sm:max-w-md z-50 flex items-center gap-2 rounded-lg bg-amber-600 hc-dark:bg-black hc-dark:border-2 hc-dark:border-white hc-amber:bg-amber-400 hc-amber:text-black hc-amber:border-2 hc-amber:border-black hc-light:bg-black hc-light:text-white hc-light:border-2 hc-light:border-black px-3 sm:px-3.5 py-2 text-[11px] sm:text-xs font-semibold text-white shadow-xl">
      <WifiOff className="w-4 h-4 shrink-0 text-amber-200 hc-amber:text-black hc-light:text-white" />
      <span className="leading-snug">Offline Mode — All claims &amp; PDFs generate locally in your browser.</span>
    </div>
  );
};

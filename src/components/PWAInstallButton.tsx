import React, { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // If already running as an installed PWA, hide the button
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop flow
  if (isInstallable) {
    return (
      <button
        onClick={install}
        className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 transition cursor-pointer"
        title="Install Overtime Claim Manager to your home screen or desktop"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden min-[380px]:inline">Install App</span>
      </button>
    );
  }

  // iOS Safari flow
  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer"
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden min-[380px]:inline">Install (iOS)</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 dark:bg-black/80 p-3 sm:p-4 backdrop-blur-xs">
            <div className="w-full max-w-sm modal-panel-safe overflow-y-auto rounded-2xl bg-white p-5 sm:p-6 shadow-2xl dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black">Install on iPhone / iPad</h3>
              <div className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300 hc-dark:text-white/90 hc-amber:text-amber-200/90 hc-light:text-black">
                <p className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-100 dark:bg-indigo-950/60 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-indigo-700 dark:text-indigo-200 text-xs font-bold shrink-0">1</span>
                  Tap the <strong>Share</strong> button in the Safari toolbar.
                </p>
                <p className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-100 dark:bg-indigo-950/60 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-indigo-700 dark:text-indigo-200 text-xs font-bold shrink-0">2</span>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </p>
                <p className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-100 dark:bg-indigo-950/60 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-indigo-700 dark:text-indigo-200 text-xs font-bold shrink-0">3</span>
                  Enjoy fast, offline overtime claims anytime!
                </p>
              </div>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl bg-slate-900 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 transition cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

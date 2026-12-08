import React from 'react';
import { AnimatedClockIcon } from './AnimatedClockIcon';
import { useTheme } from '../context/ThemeContext';

interface LoadingScreenProps {
  message?: string;
  subMessage?: string;
  isFadingOut?: boolean;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  message = 'Initializing Overtime Claim Manager...',
  subMessage = 'Connecting to database & loading profile...',
  isFadingOut = false,
}) => {
  const { isDark, resolvedTheme } = useTheme();
  const iconColor =
    resolvedTheme === 'hc-amber'
      ? '#FFE066'
      : resolvedTheme === 'hc-dark'
      ? '#FFFFFF'
      : isDark
      ? '#EDF1F7'
      : '#000000';

  return (
    <div
      className={`fixed inset-0 z-[120] flex flex-col items-center justify-center select-none overflow-hidden transition-opacity duration-300 ease-in-out ${
        isFadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      role="status"
      aria-live="polite"
    >
      {/* 50% transparent base backdrop blur */}
      <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-md" />

      {/* Animated background spreading outward from center across whole screen */}
      <div className="absolute inset-0 bg-white dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white animate-white-spread pointer-events-none" />

      {/* Center content */}
      <div className="relative z-10 flex flex-col items-center max-w-sm w-full text-center space-y-4 px-6 animate-scale-in">
        {/* Logo container */}
        <div className="relative flex h-28 w-28 sm:h-32 sm:w-32 items-center justify-center rounded-full bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200/80 dark:border-slate-700/90 hc-dark:border-white hc-light:border-black shadow-2xl shadow-slate-300/60 dark:shadow-[0_24px_60px_-14px_rgba(0,0,0,0.85)] p-4 ring-2 ring-slate-100 dark:ring-indigo-400/20 overflow-hidden">
          <div className="absolute inset-0 bg-radial from-slate-50 dark:from-indigo-500/12 via-transparent to-transparent pointer-events-none" />
          <AnimatedClockIcon className="relative z-10 w-16 h-16 sm:w-20 sm:h-20" color={iconColor} />
        </div>

        {/* Branded Loading Typography */}
        <div className="space-y-1.5 animate-fade-in">
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-slate-100 hc-dark:text-white hc-light:text-black hc-amber:text-amber-200 tracking-tight drop-shadow-2xs">
            Overtime Claim Manager
          </h2>
          <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hc-dark:text-amber-300 hc-light:text-blue-800 hc-amber:text-amber-300">
            {message}
          </p>
          {subMessage && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black font-medium">
              {subMessage}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

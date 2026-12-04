import React from 'react';
import { AlertTriangle, Trash2, X, HelpCircle, Loader2 } from 'lucide-react';

export type ConfirmationVariant = 'danger' | 'warning' | 'info';

interface ConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: ConfirmationVariant;
  isLoading?: boolean;
  details?: { label: string; value: string; showCaution?: boolean }[];
}

export const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  variant = 'danger',
  isLoading = false,
  details,
}) => {
  if (!isOpen) return null;

  const getVariantStyles = () => {
    switch (variant) {
      case 'danger':
        return {
          icon: Trash2,
          iconBg: 'bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-300 border-rose-200 dark:border-rose-800',
          btnBg: 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-600/20 shadow-lg hc-light:bg-rose-700',
        };
      case 'warning':
        return {
          icon: AlertTriangle,
          iconBg: 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
          btnBg: 'bg-amber-600 hover:bg-amber-700 text-white shadow-amber-600/20 shadow-lg',
        };
      case 'info':
      default:
        return {
          icon: HelpCircle,
          iconBg: 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
          btnBg: 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-600/20 shadow-lg hc-light:bg-blue-800',
        };
    }
  };

  const { icon: Icon, iconBg, btnBg } = getVariantStyles();

  return (
    <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 dark:bg-black/75 backdrop-blur-xs animate-fade-in">
      <div className="relative w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white p-5 sm:p-6 shadow-2xl border border-slate-200/80 dark:border-slate-800 hc-dark:border-white hc-light:border-black animate-scale-in modal-panel-safe max-h-[90dvh] overflow-y-auto">
        {/* Close cross button */}
        <button
          onClick={onClose}
          disabled={isLoading}
          aria-label="Close modal"
          className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header Icon + Title */}
        <div className="flex items-start gap-3 sm:gap-4">
          <div className={`flex h-11 w-11 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-2xl border ${iconBg}`}>
            <Icon className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="flex-1 min-w-0 pr-5">
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white hc-light:text-black tracking-tight break-words">
              {title}
            </h3>
            <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black leading-relaxed">
              {message}
            </p>
          </div>
        </div>

        {/* Optional Context Details Card */}
        {details && details.length > 0 && (
          <div className="mt-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 hc-dark:bg-zinc-950 hc-light:bg-slate-50 border border-slate-100 dark:border-slate-700 hc-dark:border-white/70 hc-light:border-black p-3.5 space-y-1.5 text-xs">
            {details.map((item, idx) => (
              <div key={idx} className="flex items-start justify-between gap-2.5">
                <span className="text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black font-medium flex items-center gap-1.5 shrink-0">
                  {item.showCaution && (
                    <span title="Holiday/Sunday Overridden" className="inline-flex items-center">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    </span>
                  )}
                  <span>{item.label}</span>
                </span>
                <span className="font-semibold text-slate-800 dark:text-slate-100 hc-dark:text-white hc-light:text-black font-mono text-right min-w-0 flex-1 break-all sm:break-words">{item.value}</span>
              </div>
            ))}
          </div>
        )}

        {/* Action Buttons */}
        <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5 sm:gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/60 hc-light:border-black">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-light:border-black text-xs font-semibold text-slate-700 dark:text-slate-200 hc-dark:text-white hc-light:text-black hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isLoading}
            className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${btnBg}`}
          >
            {isLoading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Processing...</span>
              </>
            ) : (
              <span>{confirmText}</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

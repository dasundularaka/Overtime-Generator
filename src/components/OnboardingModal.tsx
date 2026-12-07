import React from 'react';
import {
  Upload,
  Move,
  Save,
  FileCheck,
  CheckCircle2,
  X,
  ArrowRight,
  Printer,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface OnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  isAdmin?: boolean;
  onGoToDesigner: () => void;
  onGoToNewClaim: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  onClose,
  isAdmin = false,
  onGoToDesigner,
  onGoToNewClaim,
}) => {
  const { userProfile } = useAuth();
  if (!isOpen) return null;

  const isOpUser = userProfile?.claimType === 'OP';
  const claimTitle = isOpUser ? 'Out of Pocket' : 'Overtime';
  const claimLower = isOpUser ? 'out of pocket' : 'overtime';

  const steps = [
    {
      num: 1,
      title: 'Upload Official Blank Form',
      desc: `In the Template Designer, upload a scanned PNG/JPG or clean PDF copy of your company’s paper ${claimLower} claim form. (A high-resolution standard official template is also preloaded ready for immediate testing!)`,
      icon: Upload,
      color: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
    },
    {
      num: 2,
      title: 'Configure & Calibrate Fields',
      desc: 'Drag fields directly over your form’s boxes or adjust precise millimeter (X, Y) coordinates. Set font size, bold style, alignment, and calibrate the 31-day table rows.',
      icon: Move,
      color: 'bg-indigo-500/10 text-indigo-600 border-indigo-500/20',
    },
    {
      num: 3,
      title: 'Save & Test Print',
      desc: 'Click "Save Template" and use the "Test Print" button to verify your paper alignment. If your office printer shifts margins, enter millimeter offsets in Printer Calibration.',
      icon: Save,
      color: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20',
    },
    {
      num: 4,
      title: `Create Your ${claimTitle} Claims`,
      desc: `Select an employee, pick the month, and type your daily ${claimLower}. The app calculates hours automatically and generates a 100% print-ready A4 PDF with your data placed on the form!`,
      icon: FileCheck,
      color: 'bg-purple-500/10 text-purple-600 border-purple-500/20',
    },
  ];

  return (
    <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-xs">
      <div className="relative w-full max-w-2xl modal-panel-safe rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-5 sm:p-8 shadow-2xl border border-slate-200 dark:border-slate-700 hc-light:border-2 hc-light:border-black hc-dark:border-white hc-amber:border-amber-400 overflow-y-auto max-h-[90dvh] flex flex-col">
        {/* Header background accent */}
        <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-blue-600 via-indigo-600 to-emerald-500" />

        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-2 text-slate-400 dark:text-slate-300 hc-light:text-black hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Title */}
        <div className="text-center sm:text-left mb-5 sm:mb-6 pr-4 sm:pr-6">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-500/20 hc-light:bg-zinc-100 text-indigo-700 dark:text-indigo-200 hc-amber:text-amber-300 hc-light:text-black text-xs font-semibold mb-2 border border-indigo-100 dark:border-indigo-500/30 hc-light:border-black">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Welcome to {claimTitle} Claim Manager</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-300 hc-light:text-black tracking-tight">
            How It Works
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 hc-dark:text-zinc-200 hc-amber:text-amber-200/80 hc-light:text-black">
            Replace manual handwriting on paper {claimLower} sheets with digital accuracy and automated A4 PDF overlay.
          </p>
        </div>

        {/* 4 Steps Container */}
        <div className="space-y-3.5 overflow-y-auto pr-1">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.num}
                className="flex items-start gap-3 sm:gap-4 p-3 sm:p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700 hc-light:border-black hc-dark:border-white/30 hc-amber:border-amber-400/40 bg-slate-50/70 dark:bg-slate-800/60 hc-dark:bg-zinc-950 hc-amber:bg-amber-950/20 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                <div
                  className={`flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl border ${step.color} shadow-xs`}
                >
                  <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-400 hc-light:text-slate-700">
                      Step {step.num}
                    </span>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white hc-amber:text-amber-300 hc-light:text-black">
                      {step.title}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 hc-dark:text-zinc-200 hc-amber:text-amber-100 hc-light:text-black mt-1 leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Printing Notice Reminder */}
        <div className="mt-4 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 hc-light:bg-amber-100 border border-amber-200/80 dark:border-amber-700 hc-light:border-black text-amber-900 dark:text-amber-200 hc-light:text-black text-xs flex items-center gap-2.5">
          <Printer className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-400 hc-light:text-black" />
          <span>
            <strong>Pro Tip:</strong> When printing generated claim PDFs, always select <strong>&quot;Actual Size&quot; / 100% scale</strong> in your printer dialog to prevent misalignment.
          </span>
        </div>

        {/* Footer CTAs */}
        <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800 hc-light:border-black/30 flex flex-col sm:flex-row items-center justify-between gap-3">
          {isAdmin ? (
            <button
              onClick={() => {
                onClose();
                onGoToDesigner();
              }}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hc-light:border-black bg-white dark:bg-slate-950 hc-dark:bg-black text-slate-700 dark:text-slate-200 hc-light:text-black text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <span>Open Template Designer</span>
            </button>
          ) : (
            <div className="text-xs text-slate-400 dark:text-slate-400 hc-light:text-slate-800">
              Assigned form template is pre-calibrated for your account.
            </div>
          )}

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              onClick={() => {
                onClose();
                onGoToNewClaim();
              }}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hc-light:bg-black hc-dark:bg-sky-400 hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hover:bg-indigo-700 text-white text-xs font-semibold shadow-md transition cursor-pointer"
            >
              <span>Start First Claim</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Calendar,
  Download,
  FileText,
  History,
  Loader2,
  Settings,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ClaimRecord, LeaveCategory, RoleRate, TemplateConfig } from '../types';
import { NavigationTab } from './Navbar';
import { getCallingName } from '../utils/userNameHelper';
import {
  fetchRoleRatesFromFirestore,
  matchUserRoleRate,
  subscribeToRoleRates,
} from '../utils/branchRoleManager';
import {
  buildAuthoritativeDateMap,
  computeUserLeaveBalances,
  subscribeToLeaveCategories,
  subscribeToUserClaims,
} from '../services/leaveService';
import { subscribeToTemplates } from '../services/templateService';
import { resolveTemplateForClaimType } from '../utils/defaultTemplate';
import { generateOvertimePdf } from '../utils/pdfGenerator';
import { recordAuditLog } from '../utils/auditLogger';
import {
  formatDisplayDate,
  formatMinutesToTime,
  GENERAL_SHIFT_END,
  GENERAL_SHIFT_START,
  MONTH_NAMES,
} from '../utils/timeCalculations';
import { getActiveTemplate, getSettings } from '../utils/storage';
import { CardGridSkeleton } from './Skeleton';

interface MyProfilePageProps {
  onNavigate: (tab: NavigationTab) => void;
  onEditClaim?: (claim: ClaimRecord) => void;
}

function getPreviousCalendarMonth(): { month: string; year: number } {
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return {
    month: MONTH_NAMES[prev.getMonth()],
    year: prev.getFullYear(),
  };
}

function getClaimTotalAmount(claim: ClaimRecord): number {
  if (typeof claim.totalOtPayment === 'number' && Number.isFinite(claim.totalOtPayment)) {
    return claim.totalOtPayment;
  }
  const a = typeof claim.otPaymentDueA === 'number' && Number.isFinite(claim.otPaymentDueA) ? claim.otPaymentDueA : 0;
  const b = typeof claim.otPaymentDueB === 'number' && Number.isFinite(claim.otPaymentDueB) ? claim.otPaymentDueB : 0;
  const dp = typeof claim.daysPayTotal === 'number' && Number.isFinite(claim.daysPayTotal) ? claim.daysPayTotal : 0;
  return Math.round((a + b + dp) * 100) / 100;
}

function formatRs(amount: number): string {
  return `Rs. ${Number(amount || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const MyProfilePage: React.FC<MyProfilePageProps> = ({ onNavigate }) => {
  const { currentUser, userProfile, isAdmin, isSuperAdmin } = useAuth();
  const settings = useMemo(() => getSettings(), []);
  const defaultPeriod = useMemo(() => getPreviousCalendarMonth(), []);

  const [selectedYear, setSelectedYear] = useState<number>(() => defaultPeriod.year);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => defaultPeriod.month);
  const [userClaims, setUserClaims] = useState<ClaimRecord[]>([]);
  const [claimsLoaded, setClaimsLoaded] = useState<boolean>(false);
  const [leaveCategories, setLeaveCategories] = useState<LeaveCategory[]>([]);
  const [roleRates, setRoleRates] = useState<RoleRate[]>([]);
  const [templates, setTemplates] = useState<TemplateConfig[]>(() => [getActiveTemplate()]);
  const [downloadingClaimId, setDownloadingClaimId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    const unsubClaims = subscribeToUserClaims(
      userProfile?.id || currentUser?.uid,
      userProfile?.employeeNumber || userProfile?.pfNumber,
      (list) => {
        setUserClaims(list);
        setClaimsLoaded(true);
      }
    );
    const unsubLeaves = subscribeToLeaveCategories(setLeaveCategories);
    fetchRoleRatesFromFirestore().then(setRoleRates).catch(() => {});
    const unsubRoles = subscribeToRoleRates(setRoleRates);
    const unsubTemplates = subscribeToTemplates((list) => {
      if (list.length > 0) setTemplates(list);
    });

    return () => {
      unsubClaims();
      unsubLeaves();
      unsubRoles();
      unsubTemplates();
    };
  }, [userProfile?.id, currentUser?.uid, userProfile?.employeeNumber, userProfile?.pfNumber]);

  const matchedRole = useMemo(
    () => matchUserRoleRate(userProfile, roleRates),
    [userProfile, roleRates]
  );

  const isOpUser = (userProfile?.claimType || matchedRole?.claimType) === 'OP';
  const isRatesLocked = !isOpUser && Boolean(userProfile?.isRatesLocked || matchedRole?.isRatesLocked);

  const yearOptions = useMemo(() => {
    const currentYr = new Date().getFullYear();
    const set = new Set<number>([currentYr - 2, currentYr - 1, currentYr, currentYr + 1, defaultPeriod.year]);
    userClaims.forEach((c) => {
      if (typeof c.year === 'number' && Number.isFinite(c.year) && c.year >= 2000) {
        set.add(c.year);
      }
    });
    return Array.from(set).sort((a, b) => b - a);
  }, [userClaims, defaultPeriod.year]);

  // Submitted claim sheets only (excludes drafts & rejected), strictly isolated by user claim type
  const submittedYearClaims = useMemo(() => {
    return userClaims
      .filter(
        (c) =>
          Number(c.year) === selectedYear &&
          c.status !== 'draft' &&
          c.status !== 'rejected' &&
          (isOpUser ? c.claimType === 'OP' : c.claimType !== 'OP')
      )
      .sort((a, b) => {
        const mDiff = MONTH_NAMES.indexOf(b.month) - MONTH_NAMES.indexOf(a.month);
        if (mDiff !== 0) return mDiff;
        return new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime();
      });
  }, [userClaims, selectedYear, isOpUser]);

  // Period-filtered submitted claim sheets (defaults to last month)
  const submittedPeriodClaims = useMemo(() => {
    if (selectedMonth === 'ALL') return submittedYearClaims;
    return submittedYearClaims.filter((c) => c.month === selectedMonth);
  }, [submittedYearClaims, selectedMonth]);

  const periodLabel = selectedMonth === 'ALL' ? `All ${selectedYear}` : `${selectedMonth} ${selectedYear}`;

  // OT / OP Claimed Summary strictly isolated by claim type and selected period
  const claimSummary = useMemo(() => {
    if (isOpUser) {
      let totalMinutes = 0;
      let totalDays = 0;
      let totalAllowance = 0;
      submittedPeriodClaims.forEach((c) => {
        totalMinutes += Number(c.totalMinutes) || 0;
        totalDays += Number(c.otDaysCount) || 0;
        totalAllowance += getClaimTotalAmount(c);
      });
      return {
        count: submittedPeriodClaims.length,
        totalMinutes,
        totalHoursFormatted: formatMinutesToTime(totalMinutes, settings.otDisplayFormat || 'hhmm'),
        totalDecimalHours: parseFloat((totalMinutes / 60).toFixed(2)),
        totalDays,
        totalAmount: Math.round(totalAllowance * 100) / 100,
        colAMinutes: 0,
        colBMinutes: 0,
        paymentA: 0,
        paymentB: 0,
        daysPayCount: 0,
        daysPayTotal: 0,
      };
    }

    let totalMinutes = 0;
    let totalDays = 0;
    let totalAmount = 0;
    let colAMinutes = 0;
    let colBMinutes = 0;
    let paymentA = 0;
    let paymentB = 0;
    let daysPayCount = 0;
    let daysPayTotal = 0;

    submittedPeriodClaims.forEach((c) => {
      totalMinutes += Number(c.totalMinutes) || 0;
      totalDays += Number(c.otDaysCount) || 0;
      totalAmount += getClaimTotalAmount(c);
      paymentA += Number(c.otPaymentDueA) || 0;
      paymentB += Number(c.otPaymentDueB) || 0;
      daysPayCount += Number(c.daysPayCount) || 0;
      daysPayTotal += Number(c.daysPayTotal) || 0;

      if (Array.isArray(c.rows)) {
        c.rows.forEach((r) => {
          if (r.isLeave) return;
          if (r.isSpecialAssignment || r.isHolidayOverride) {
            colBMinutes += Number(r.totalMinutes) || 0;
          } else {
            colAMinutes += Number(r.totalMinutes) || 0;
          }
        });
      }
    });

    return {
      count: submittedPeriodClaims.length,
      totalMinutes,
      totalHoursFormatted: formatMinutesToTime(totalMinutes, settings.otDisplayFormat || 'hhmm'),
      totalDecimalHours: parseFloat((totalMinutes / 60).toFixed(2)),
      totalDays,
      totalAmount: Math.round(totalAmount * 100) / 100,
      colAMinutes,
      colBMinutes,
      paymentA: Math.round(paymentA * 100) / 100,
      paymentB: Math.round(paymentB * 100) / 100,
      daysPayCount,
      daysPayTotal: Math.round(daysPayTotal * 100) / 100,
    };
  }, [submittedPeriodClaims, isOpUser, settings.otDisplayFormat]);

  // Leave Balances for selectedYear (role overrides calculated internally without showing Leave Policy labels)
  const leaveBalances = useMemo(
    () => computeUserLeaveBalances(userClaims, leaveCategories, selectedYear, undefined, matchedRole),
    [userClaims, leaveCategories, selectedYear, matchedRole]
  );

  const leaveTotals = useMemo(() => {
    const capped = leaveBalances.filter((b) => !b.isUnlimited);
    const totalQuota = capped.reduce((acc, b) => acc + (b.totalAllowed || 0), 0);
    const totalUsedAll = Math.round(leaveBalances.reduce((acc, b) => acc + b.used, 0) * 100) / 100;
    const totalUsedCapped = capped.reduce((acc, b) => acc + b.used, 0);
    const totalBalance = Math.round((totalQuota - totalUsedCapped) * 100) / 100;
    return {
      totalQuota: Math.round(totalQuota * 100) / 100,
      totalUsedAll,
      totalBalance,
    };
  }, [leaveBalances]);

  // Attendance & Punctuality Breakdown scoped to selectedYear and selectedMonth (when specific month chosen)
  const attendanceStats = useMemo(() => {
    const map = buildAuthoritativeDateMap(userClaims, selectedYear);
    const targetMonthIndex = selectedMonth === 'ALL' ? -1 : MONTH_NAMES.indexOf(selectedMonth);
    const monthPrefix =
      targetMonthIndex >= 0
        ? `${selectedYear}-${String(targetMonthIndex + 1).padStart(2, '0')}-`
        : null;

    let claimedDays = 0;
    let workedNoClaimDays = 0;
    let fullLeaveDays = 0;
    let halfDayFirstCount = 0;
    let halfDaySecondCount = 0;
    let managerApprovedCount = 0;

    map.forEach(({ row, isClaimedRow }, dateKey) => {
      if (monthPrefix && !dateKey.startsWith(monthPrefix)) return;
      if (row.isLeave) {
        fullLeaveDays += 1;
        return;
      }
      if (row.halfDaySession === 'first') halfDayFirstCount += 1;
      if (row.halfDaySession === 'second') halfDaySecondCount += 1;
      if (row.approvedByManager) managerApprovedCount += 1;

      if (isClaimedRow) {
        claimedDays += 1;
      } else if ((row.totalWorkMinutes || 0) > 0 || (row.startTime && row.endTime)) {
        workedNoClaimDays += 1;
      }
    });

    return {
      claimedDays,
      workedNoClaimDays,
      fullLeaveDays,
      halfDayCount: halfDayFirstCount + halfDaySecondCount,
      halfDayFirstCount,
      halfDaySecondCount,
      managerApprovedCount,
    };
  }, [userClaims, selectedYear, selectedMonth]);

  const resolveTemplate = (claim: ClaimRecord): TemplateConfig => {
    if (claim.claimType === 'OT' || claim.claimType === 'OP') {
      return resolveTemplateForClaimType(claim.claimType, templates);
    }
    return (
      templates.find((t) => t.id === claim.templateId) ||
      templates.find((t) => t.isDefault) ||
      templates[0] ||
      getActiveTemplate()
    );
  };

  const handleDownloadClaimPdf = async (claim: ClaimRecord) => {
    if (downloadingClaimId) return;
    setDownloadingClaimId(claim.id);
    setDownloadError(null);
    try {
      const templateToUse = resolveTemplate(claim);
      const { url, filename } = await generateOvertimePdf(claim, templateToUse);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => {
        if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
      }, 10000);

      recordAuditLog({
        action: 'CLAIM_EXPORT_PDF',
        actionLabel: 'Downloaded Claim PDF from My Profile',
        targetType: 'claim',
        targetId: claim.id,
        targetDescription: `${claim.month} ${claim.year} (${claim.employeeName})`,
      }).catch(() => {});
    } catch (err: any) {
      setDownloadError(err?.message || 'Unable to generate PDF right now.');
      setTimeout(() => setDownloadError(null), 5000);
    } finally {
      setDownloadingClaimId(null);
    }
  };

  if (!userProfile) {
    return (
      <div className="space-y-6 pb-16">
        <CardGridSkeleton count={4} />
      </div>
    );
  }

  const callingName = getCallingName(userProfile, 'Team Member');
  const initials = callingName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'TM';
  const pfNumber = userProfile.employeeNumber || userProfile.pfNumber || '—';
  const shiftStart = userProfile.shiftStartTime || settings.shiftStartTime || GENERAL_SHIFT_START;
  const shiftEnd = userProfile.shiftEndTime || settings.shiftEndTime || GENERAL_SHIFT_END;
  const accessRoleLabel = isSuperAdmin ? 'Super Admin' : isAdmin ? 'Administrator' : 'Staff Member';
  const designationLabel = userProfile.designation || matchedRole?.name || 'Team Member';
  const branchLabel = `${userProfile.branch || 'Head Office'}${userProfile.branchCode ? ` (${userProfile.branchCode})` : ''}`;
  const memberSince = userProfile.createdAt
    ? formatDisplayDate(userProfile.createdAt.split('T')[0])
    : '—';

  const fixedHourlyRate = matchedRole?.hourlyRateWorkingDays || userProfile.hourlyRate || 0;
  const fixedDaysPay = matchedRole?.daysPaymentNonWorkingDays || userProfile.daysPay || 0;

  return (
    <div className="space-y-6 pb-16">
      {/* Executive Profile Header & Unified Ledger Strip */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden">
        {/* Top Atmospheric Accent Bar */}
        <div className="px-5 py-6 sm:px-7 sm:py-7 bg-gradient-to-br from-slate-50 via-white to-indigo-50/50 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/25 hc-dark:bg-none hc-amber:bg-none hc-light:bg-none border-b border-slate-200/80 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/40 hc-light:border-black">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="flex items-start sm:items-center gap-4 sm:gap-5 min-w-0">
              {userProfile.photoURL ? (
                <img
                  src={userProfile.photoURL}
                  alt={callingName}
                  className="h-16 w-16 sm:h-[72px] sm:w-[72px] rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="h-16 w-16 sm:h-[72px] sm:w-[72px] rounded-2xl bg-slate-900 dark:bg-indigo-600 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-white flex items-center justify-center text-xl sm:text-2xl font-bold tracking-tight shrink-0">
                  {initials}
                </div>
              )}

              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black truncate">
                    {callingName}
                  </h1>
                  <span className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black tabular-nums">
                    PF {pfNumber}
                  </span>
                </div>

                {userProfile.name && userProfile.name.trim() !== callingName.trim() && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80">
                    {userProfile.name}
                  </p>
                )}

                <p className="text-xs text-slate-600 dark:text-slate-300 hc-dark:text-neutral-200 hc-amber:text-amber-200/90 hc-light:text-black flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium text-slate-800 dark:text-slate-100">{designationLabel}</span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">&middot;</span>
                  <span>{branchLabel}</span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">&middot;</span>
                  <span>{accessRoleLabel}</span>
                  {userProfile.email && (
                    <>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">&middot;</span>
                      <span className="truncate">{userProfile.email}</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Single-Line Month & Year Period Control (Defaults to Last Calendar Month) */}
            <div className="shrink-0 self-start lg:self-center">
              <div className="inline-flex flex-nowrap items-center gap-2 bg-white dark:bg-slate-800/90 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black rounded-xl px-3 py-2 whitespace-nowrap">
                <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 shrink-0" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-400 hidden sm:inline">
                  Period
                </span>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  aria-label="Select claim month"
                  className="bg-transparent text-xs font-semibold text-slate-900 dark:text-white hc-amber:text-amber-200 outline-none cursor-pointer pr-1"
                >
                  <option value="ALL" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                    All Months
                  </option>
                  {MONTH_NAMES.map((m) => (
                    <option key={m} value={m} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                      {m}
                    </option>
                  ))}
                </select>
                <span aria-hidden="true" className="h-3.5 w-px bg-slate-200 dark:bg-slate-700 shrink-0" />
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  aria-label="Select claim year"
                  className="bg-transparent font-mono text-xs font-bold text-slate-900 dark:text-white hc-amber:text-amber-200 outline-none cursor-pointer tabular-nums"
                >
                  {yearOptions.map((yr) => (
                    <option key={yr} value={yr} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Unified 4-Metric Ledger Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-slate-800 hc-dark:divide-white/25 hc-amber:divide-amber-400/30 hc-light:divide-black">
          <div className="px-5 py-4 sm:px-6 sm:py-5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 block">
              {isOpUser ? 'Logged OP Hours' : 'Claimed OT Hours'}
            </span>
            <div className="mt-1.5 text-2xl font-bold tracking-tight text-indigo-700 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black font-mono tabular-nums">
              {claimSummary.totalHoursFormatted}
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {claimSummary.totalDecimalHours.toFixed(2)} decimal hrs &middot; {claimSummary.totalDays}{' '}
              {claimSummary.totalDays === 1 ? 'day' : 'days'} ({periodLabel})
            </p>
          </div>

          <div className="px-5 py-4 sm:px-6 sm:py-5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 block">
              {isOpUser ? 'OP Allowance Claimed' : 'Claimed OT Amount'}
            </span>
            <div className="mt-1.5 text-2xl font-bold tracking-tight text-emerald-700 dark:text-emerald-400 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black font-mono tabular-nums">
              {formatRs(claimSummary.totalAmount)}
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {isOpUser
                ? `Form 10610 (${periodLabel})`
                : `Col A ${formatRs(claimSummary.paymentA)} · Col B + DP ${formatRs(claimSummary.paymentB + claimSummary.daysPayTotal)}`}
            </p>
          </div>

          <div className="px-5 py-4 sm:px-6 sm:py-5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 block">
              Submitted Sheets
            </span>
            <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black font-mono tabular-nums">
              {claimSummary.count}
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {selectedMonth === 'ALL'
                ? `${selectedYear} finalized submissions`
                : `${submittedYearClaims.length} submitted across ${selectedYear}`}
            </p>
          </div>

          <div className="px-5 py-4 sm:px-6 sm:py-5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 block">
              Leave Balance ({selectedYear})
            </span>
            <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black font-mono tabular-nums">
              {leaveTotals.totalBalance}{' '}
              <span className="text-sm font-semibold text-slate-400 dark:text-slate-500">
                / {leaveTotals.totalQuota}d
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {leaveTotals.totalUsedAll} days used (incl. 0.5 Half Days)
            </p>
          </div>
        </div>
      </section>

      {/* Main Content Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Rail: Personal Information & Attendance Breakdown */}
        <div className="lg:col-span-4 space-y-6">
          {/* Personal & Role Details (Leave Policy omitted per design) */}
          <section className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                Personal Information
              </h2>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-400">
                {userProfile.claimType || 'OT'} Profile
              </span>
            </div>

            <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 hc-dark:divide-white/15 text-xs">
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Full Name</dt>
                <dd className="font-semibold text-slate-900 dark:text-white text-right">{userProfile.name || '—'}</dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Calling Name</dt>
                <dd className="font-semibold text-slate-900 dark:text-white text-right">{callingName}</dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">PF Number</dt>
                <dd className="font-mono font-bold text-slate-900 dark:text-white text-right tabular-nums">{pfNumber}</dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Email</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200 text-right truncate max-w-[195px]">
                  {userProfile.email}
                </dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Department</dt>
                <dd className="font-semibold text-slate-900 dark:text-white text-right">{userProfile.department || '—'}</dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Branch Office</dt>
                <dd className="font-semibold text-slate-900 dark:text-white text-right">{branchLabel}</dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Designation</dt>
                <dd className="font-semibold text-slate-900 dark:text-white text-right">{designationLabel}</dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Claim Format</dt>
                <dd className="font-semibold text-slate-900 dark:text-white text-right">
                  {isOpUser ? 'OP Allowance (10610)' : 'Overtime Claim (10756)'}
                </dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Shift Schedule</dt>
                <dd className="font-mono font-bold text-slate-900 dark:text-white text-right tabular-nums">
                  {shiftStart} &ndash; {shiftEnd}
                </dd>
              </div>
              {!isOpUser && (
                <>
                  <div className="px-5 py-3 flex items-center justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400">Daily OT Cap</dt>
                    <dd className="font-mono font-bold text-slate-900 dark:text-white text-right tabular-nums">
                      {(userProfile.maxOtHoursPerDay ?? 2.0).toFixed(1)} hrs / day
                    </dd>
                  </div>
                  <div className="px-5 py-3 flex items-center justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400">Rate Mode</dt>
                    <dd
                      className={`font-semibold text-right ${
                        isRatesLocked
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {isRatesLocked ? 'Fixed (Locked)' : 'Entered in Claim'}
                    </dd>
                  </div>
                  {isRatesLocked && (
                    <div className="px-5 py-3 flex items-center justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">Fixed Rates</dt>
                      <dd className="font-mono font-bold text-slate-900 dark:text-white text-right tabular-nums">
                        {formatRs(fixedHourlyRate)}/hr &middot; {formatRs(fixedDaysPay)}/day
                      </dd>
                    </div>
                  )}
                </>
              )}
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Member Since</dt>
                <dd className="font-medium text-slate-700 dark:text-slate-300 text-right tabular-nums">{memberSince}</dd>
              </div>
            </dl>
          </section>

          {/* Attendance & Saved Duties Summary */}
          <section className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                Attendance ({periodLabel})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('calendar')}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <span>Calendar</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 dark:divide-slate-800 hc-dark:divide-white/20 text-xs">
              <div className="p-4">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Claimed Days</span>
                <span className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums block">
                  {attendanceStats.claimedDays}
                </span>
              </div>
              <div className="p-4">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Worked (No Claim)</span>
                <span className="mt-1 text-xl font-bold text-amber-700 dark:text-amber-400 font-mono tabular-nums block">
                  {attendanceStats.workedNoClaimDays}
                </span>
              </div>
              <div className="p-4">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Full Leave Days</span>
                <span className="mt-1 text-xl font-bold text-rose-700 dark:text-rose-400 font-mono tabular-nums block">
                  {attendanceStats.fullLeaveDays}
                </span>
              </div>
              <div className="p-4">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Half Days</span>
                <span className="mt-1 text-xl font-bold text-indigo-700 dark:text-indigo-400 font-mono tabular-nums block">
                  {attendanceStats.halfDayCount}
                </span>
                {attendanceStats.halfDayCount > 0 && (
                  <span className="mt-0.5 block text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                    1ˢᵗ: {attendanceStats.halfDayFirstCount} &middot; 2ⁿᵈ: {attendanceStats.halfDaySecondCount}
                  </span>
                )}
              </div>
            </div>

            {attendanceStats.managerApprovedCount > 0 && (
              <div className="px-5 py-2.5 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between tabular-nums">
                <span>Manager-Approved Late / Early Dep.</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {attendanceStats.managerApprovedCount}
                </span>
              </div>
            )}

            <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Saved Duties
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="text-[11px] font-semibold text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Settings className="w-3 h-3" />
                  <span>Edit</span>
                </button>
              </div>
              <div className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-400">Weekdays</span>
                  <span className="font-medium truncate max-w-[200px] text-right">
                    {userProfile.defaultWeekdayReason || settings.defaultWeekdayReason || 'Not set'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-400">Saturdays</span>
                  <span className="font-medium truncate max-w-[200px] text-right">
                    {userProfile.defaultSaturdayReason || settings.defaultSaturdayReason || 'Saturday Duty'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-400">Holidays</span>
                  <span className="font-medium truncate max-w-[200px] text-right">
                    {userProfile.defaultHolidayReason || settings.defaultHolidayReason || 'Holiday Name'}
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Right Canvas: Submitted Claim Sheets + Annual Leave Summary */}
        <div className="lg:col-span-8 space-y-6">
          {/* Submitted Claim Sheets Section */}
          <section className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                  {isOpUser
                    ? `Submitted OP Claim Sheets — ${periodLabel}`
                    : `Submitted OT Claim Sheets — ${periodLabel}`}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isOpUser
                    ? 'Form 10610 out-of-pocket hours, allowances & printable A4 PDFs'
                    : 'Form 10756 regular (Col A), special/holiday (Col B), days pay & printable A4 PDFs'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                <History className="w-3.5 h-3.5" />
                <span>Claim History</span>
              </button>
            </div>

            {!isOpUser ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 border-b border-slate-100 dark:border-slate-800 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800 text-xs">
                <div className="p-4">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Col A (Regular OT)</span>
                  <span className="mt-1 font-mono font-bold text-base text-slate-900 dark:text-white block tabular-nums">
                    {formatMinutesToTime(claimSummary.colAMinutes, settings.otDisplayFormat || 'hhmm')}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatRs(claimSummary.paymentA)}
                  </span>
                </div>
                <div className="p-4">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Col B (Special / Hol.)</span>
                  <span className="mt-1 font-mono font-bold text-base text-slate-900 dark:text-white block tabular-nums">
                    {formatMinutesToTime(claimSummary.colBMinutes, settings.otDisplayFormat || 'hhmm')}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatRs(claimSummary.paymentB)}
                  </span>
                </div>
                <div className="p-4">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Days Pay</span>
                  <span className="mt-1 font-mono font-bold text-base text-slate-900 dark:text-white block tabular-nums">
                    {claimSummary.daysPayCount} {claimSummary.daysPayCount === 1 ? 'day' : 'days'}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatRs(claimSummary.daysPayTotal)}
                  </span>
                </div>
                <div className="p-4">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Total Claimed</span>
                  <span className="mt-1 font-mono font-bold text-base text-emerald-700 dark:text-emerald-400 block tabular-nums">
                    {formatRs(claimSummary.totalAmount)}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {claimSummary.count} {claimSummary.count === 1 ? 'sheet' : 'sheets'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 border-b border-slate-100 dark:border-slate-800 divide-x divide-slate-100 dark:divide-slate-800 text-xs">
                <div className="p-4">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">OP Worked Hours</span>
                  <span className="mt-1 font-mono font-bold text-base text-slate-900 dark:text-white block tabular-nums">
                    {claimSummary.totalHoursFormatted}
                  </span>
                </div>
                <div className="p-4">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">OP Claimed Days</span>
                  <span className="mt-1 font-mono font-bold text-base text-slate-900 dark:text-white block tabular-nums">
                    {claimSummary.totalDays} days
                  </span>
                </div>
                <div className="p-4">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Total OP Allowance</span>
                  <span className="mt-1 font-mono font-bold text-base text-emerald-700 dark:text-emerald-400 block tabular-nums">
                    {formatRs(claimSummary.totalAmount)}
                  </span>
                </div>
              </div>
            )}

            {downloadError && (
              <div className="mx-5 mt-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{downloadError}</span>
              </div>
            )}

            {!claimsLoaded ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Loading {periodLabel} submitted claim sheets...
              </div>
            ) : submittedPeriodClaims.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  No submitted {isOpUser ? 'OP' : 'OT'} claim sheet for {periodLabel}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  {selectedMonth !== 'ALL' && submittedYearClaims.length > 0
                    ? `You have ${submittedYearClaims.length} submitted ${submittedYearClaims.length === 1 ? 'sheet' : 'sheets'} in ${selectedYear}. Switch the month filter to view all.`
                    : 'Only finalized submitted claim sheets appear here for download.'}
                </p>
                {selectedMonth !== 'ALL' && submittedYearClaims.length > 0 && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setSelectedMonth('ALL')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer"
                    >
                      <span>View All {selectedYear} Sheets</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-5">Year &amp; Month</th>
                      <th className="py-3 px-5 text-right">{isOpUser ? 'OP Hours' : 'Hours'}</th>
                      <th className="py-3 px-5 text-right">Amount</th>
                      <th className="py-3 px-5 text-right">Download</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {submittedPeriodClaims.map((c) => {
                      const amt = getClaimTotalAmount(c);
                      const isDownloading = downloadingClaimId === c.id;
                      return (
                        <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                          <td className="py-3.5 px-5 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            <span className="font-mono text-slate-500 dark:text-slate-400 mr-2 tabular-nums">
                              {c.year}
                            </span>
                            <span>{c.month}</span>
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                            {c.totalHoursFormatted || '00:00'}
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                            {formatRs(amt)}
                          </td>
                          <td className="py-3.5 px-5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleDownloadClaimPdf(c)}
                              disabled={Boolean(downloadingClaimId)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:border-indigo-300 dark:hover:border-indigo-700 text-indigo-700 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                            >
                              {isDownloading ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                              <span>{isDownloading ? 'Preparing...' : 'Download'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Annual Leave Summary Table (No Leave Policy label or badge clutter) */}
          <section className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                  Leave Summary &amp; Balances &mdash; {selectedYear}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Includes full leave entries and 0.5 Half Day (Privilege / Casual) deductions
                </p>
              </div>
              {leaveTotals.totalBalance < 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Exceeds Quota</span>
                </span>
              )}
            </div>

            {leaveBalances.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No leave categories configured yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-5">Category</th>
                      <th className="py-3 px-5 text-right">Allowed</th>
                      <th className="py-3 px-5 text-right">Used</th>
                      <th className="py-3 px-5 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {leaveBalances.map((item) => {
                      const isOver = !item.isUnlimited && item.balance !== null && item.balance < 0;
                      const isLow =
                        !item.isUnlimited &&
                        item.balance !== null &&
                        item.balance >= 0 &&
                        item.balance <= 2;
                      const pct =
                        !item.isUnlimited && item.totalAllowed && item.totalAllowed > 0
                          ? Math.min(100, Math.round((item.used / item.totalAllowed) * 100))
                          : 0;

                      return (
                        <tr key={item.categoryId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                          <td className="py-3.5 px-5">
                            <span className="font-semibold text-slate-900 dark:text-white block">
                              {item.categoryName}
                            </span>
                            {!item.isUnlimited && item.totalAllowed !== null && item.totalAllowed > 0 && (
                              <div className="mt-1.5 w-full max-w-[180px] h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    isOver ? 'bg-rose-600' : isLow ? 'bg-amber-500' : 'bg-emerald-500'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                            {item.isUnlimited ? 'Unlimited' : `${item.totalAllowed} d`}
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono font-semibold text-rose-700 dark:text-rose-300 tabular-nums whitespace-nowrap">
                            {item.used} d
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                            {item.isUnlimited ? (
                              <span className="text-indigo-700 dark:text-indigo-300">Unlimited</span>
                            ) : (
                              <span
                                className={
                                  isOver
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : isLow
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }
                              >
                                {item.balance} d
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

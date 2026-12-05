import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Download,
  FileText,
  History,
  Loader2,
  Settings,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  AttendancePolicySettings,
  ClaimRecord,
  Holiday,
  LeaveCategory,
  RoleRate,
  TemplateConfig,
} from '../types';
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
import { DEFAULT_ANNUAL_HOLIDAYS, subscribeToHolidays } from '../services/holidayService';
import {
  computeMonthlyLateEarlyUsage,
  getCachedAttendancePolicySettings,
  subscribeToAttendancePolicySettings,
} from '../services/attendancePolicyService';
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

function getPreviousCalendarMonth(): { month: string; monthIndex: number; year: number } {
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return {
    month: MONTH_NAMES[prev.getMonth()],
    monthIndex: prev.getMonth(),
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

const LIQUID_ISLAND_CLASS =
  'relative overflow-hidden rounded-3xl bg-white/65 dark:bg-slate-900/55 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white backdrop-blur-xl backdrop-saturate-150 border border-white/80 dark:border-white/15 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-[0_12px_36px_-12px_rgba(15,23,42,0.12),inset_0_1px_0_0_rgba(255,255,255,0.9)] dark:shadow-[0_14px_38px_-14px_rgba(0,0,0,0.65),inset_0_1px_0_0_rgba(255,255,255,0.14)] hc-dark:shadow-none hc-amber:shadow-none hc-light:shadow-none';

const LIQUID_METRIC_ISLAND_CLASS =
  `${LIQUID_ISLAND_CLASS} p-4 sm:p-5 transition-transform duration-300 hover:-translate-y-0.5 min-w-0`;

const LiquidSpecularSheen: React.FC = () => (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-br from-white/55 via-transparent to-indigo-50/25 dark:from-white/[0.07] dark:via-transparent dark:to-indigo-500/[0.06] hc-dark:hidden hc-amber:hidden hc-light:hidden"
  />
);

export const MyProfilePage: React.FC<MyProfilePageProps> = ({ onNavigate }) => {
  const { currentUser, userProfile, isAdmin, isSuperAdmin } = useAuth();
  const settings = useMemo(() => getSettings(), []);

  const currentYear = useMemo(() => new Date().getFullYear(), []);
  const lastMonthPeriod = useMemo(() => getPreviousCalendarMonth(), []);

  const [userClaims, setUserClaims] = useState<ClaimRecord[]>([]);
  const [claimsLoaded, setClaimsLoaded] = useState<boolean>(false);
  const [leaveCategories, setLeaveCategories] = useState<LeaveCategory[]>([]);
  const [roleRates, setRoleRates] = useState<RoleRate[]>([]);
  const [calendarHolidays, setCalendarHolidays] = useState<Holiday[]>(() =>
    DEFAULT_ANNUAL_HOLIDAYS.map((h, i) => ({
      ...h,
      id: h.date || `hol_${i}`,
      createdAt: '2026-01-01T00:00:00.000Z',
    }))
  );
  const [attendancePolicy, setAttendancePolicy] = useState<AttendancePolicySettings>(() =>
    getCachedAttendancePolicySettings()
  );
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
    const unsubHolidays = subscribeToHolidays((list) => {
      if (list.length > 0) setCalendarHolidays(list);
    });
    const unsubAttPolicy = subscribeToAttendancePolicySettings(setAttendancePolicy);
    fetchRoleRatesFromFirestore().then(setRoleRates).catch(() => {});
    const unsubRoles = subscribeToRoleRates(setRoleRates);
    const unsubTemplates = subscribeToTemplates((list) => {
      if (list.length > 0) setTemplates(list);
    });

    return () => {
      unsubClaims();
      unsubLeaves();
      unsubHolidays();
      unsubAttPolicy();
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

  // Current year submitted claim sheets (excludes drafts & rejected), sorted Z-A (descending)
  const currentYearSubmittedClaims = useMemo(() => {
    return userClaims
      .filter(
        (c) =>
          Number(c.year) === currentYear &&
          c.status !== 'draft' &&
          c.status !== 'rejected' &&
          (isOpUser ? c.claimType === 'OP' : c.claimType !== 'OP')
      )
      .sort((a, b) => {
        const idxA = MONTH_NAMES.indexOf(a.month);
        const idxB = MONTH_NAMES.indexOf(b.month);
        if (idxB !== idxA) return idxB - idxA;
        const nameCmp = (b.month || '').localeCompare(a.month || '');
        if (nameCmp !== 0) return nameCmp;
        return new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime();
      });
  }, [userClaims, currentYear, isOpUser]);

  // Last month submitted claims only (used for default Claim Details, KPIs & Attendance)
  const lastMonthSubmittedClaims = useMemo(() => {
    return userClaims.filter(
      (c) =>
        Number(c.year) === lastMonthPeriod.year &&
        c.month === lastMonthPeriod.month &&
        c.status !== 'draft' &&
        c.status !== 'rejected' &&
        (isOpUser ? c.claimType === 'OP' : c.claimType !== 'OP')
    );
  }, [userClaims, lastMonthPeriod.year, lastMonthPeriod.month, isOpUser]);

  // Claim Details Summary strictly for Last Month
  const lastMonthSummary = useMemo(() => {
    if (isOpUser) {
      let totalMinutes = 0;
      let totalDays = 0;
      let totalAllowance = 0;
      lastMonthSubmittedClaims.forEach((c) => {
        totalMinutes += Number(c.totalMinutes) || 0;
        totalDays += Number(c.otDaysCount) || 0;
        totalAllowance += getClaimTotalAmount(c);
      });
      return {
        count: lastMonthSubmittedClaims.length,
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

    lastMonthSubmittedClaims.forEach((c) => {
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
      count: lastMonthSubmittedClaims.length,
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
  }, [lastMonthSubmittedClaims, isOpUser, settings.otDisplayFormat]);

  const holidayDateSet = useMemo(() => {
    const s = new Set<string>();
    calendarHolidays.forEach((h) => {
      const ds = (h?.date || '').trim();
      if (ds) s.add(ds);
    });
    return s;
  }, [calendarHolidays]);

  // Annual Leave Balances for Current Year (working-day-only, clamped >= 0, A-Z)
  const leaveBalances = useMemo(
    () =>
      computeUserLeaveBalances(
        userClaims,
        leaveCategories,
        currentYear,
        undefined,
        matchedRole,
        holidayDateSet
      ),
    [userClaims, leaveCategories, currentYear, matchedRole, holidayDateSet]
  );

  const leaveTotals = useMemo(() => {
    const capped = leaveBalances.filter((b) => !b.isUnlimited);
    const totalQuota = capped.reduce((acc, b) => acc + (b.totalAllowed || 0), 0);
    const totalUsedAll = Math.round(leaveBalances.reduce((acc, b) => acc + b.used, 0) * 100) / 100;
    const totalBalance =
      Math.round(capped.reduce((acc, b) => acc + Math.max(0, b.balance ?? 0), 0) * 100) / 100;
    return {
      totalQuota: Math.round(totalQuota * 100) / 100,
      totalUsedAll,
      totalBalance,
    };
  }, [leaveBalances]);

  const lastMonthLateEarly = useMemo(
    () =>
      computeMonthlyLateEarlyUsage(
        userClaims,
        lastMonthPeriod.year,
        lastMonthPeriod.monthIndex,
        attendancePolicy,
        {
          shiftStartTime: userProfile?.shiftStartTime,
          shiftEndTime: userProfile?.shiftEndTime,
          holidayDates: holidayDateSet,
        }
      ).summary,
    [
      userClaims,
      lastMonthPeriod.year,
      lastMonthPeriod.monthIndex,
      attendancePolicy,
      userProfile?.shiftStartTime,
      userProfile?.shiftEndTime,
      holidayDateSet,
    ]
  );

  // Attendance Breakdown scoped strictly to Last Month
  const lastMonthAttendance = useMemo(() => {
    const map = buildAuthoritativeDateMap(userClaims, lastMonthPeriod.year);
    const monthPrefix = `${lastMonthPeriod.year}-${String(lastMonthPeriod.monthIndex + 1).padStart(2, '0')}-`;

    let claimedDays = 0;
    let workedNoClaimDays = 0;
    let fullLeaveDays = 0;
    let halfDayFirstCount = 0;
    let halfDaySecondCount = 0;
    let managerApprovedCount = 0;

    map.forEach(({ row, isClaimedRow }, dateKey) => {
      if (!dateKey.startsWith(monthPrefix)) return;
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
  }, [userClaims, lastMonthPeriod.year, lastMonthPeriod.monthIndex]);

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
  const fullName = userProfile.name?.trim() || callingName;
  const initials =
    fullName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'TM';
  const pfNumber = userProfile.employeeNumber || userProfile.pfNumber || '—';
  const strippedPfNumber =
    pfNumber !== '—' ? pfNumber.trim().replace(/^pf[\s:-]*/i, '') || pfNumber.trim() : '—';
  const shiftStart = userProfile.shiftStartTime || settings.shiftStartTime || GENERAL_SHIFT_START;
  const shiftEnd = userProfile.shiftEndTime || settings.shiftEndTime || GENERAL_SHIFT_END;
  const systemRoleLabel = isSuperAdmin ? 'Super Admin' : isAdmin ? 'Admin' : 'User';
  const designationLabel = userProfile.designation || matchedRole?.name || 'Team Member';
  const branchLabel = `${userProfile.branch || 'Head Office'}${userProfile.branchCode ? ` (${userProfile.branchCode})` : ''}`;
  const memberSince = userProfile.createdAt
    ? formatDisplayDate(userProfile.createdAt.split('T')[0])
    : '—';

  const lastMonthLabel = `${lastMonthPeriod.month} ${lastMonthPeriod.year}`;
  const fixedHourlyRate = matchedRole?.hourlyRateWorkingDays || userProfile.hourlyRate || 0;
  const fixedDaysPay = matchedRole?.daysPaymentNonWorkingDays || userProfile.daysPay || 0;

  return (
    <div className="relative isolate space-y-5 pb-16">
      {/* Subtle Ambient Liquid Mesh Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-14 bottom-0 -z-10 overflow-hidden hc-dark:hidden hc-amber:hidden hc-light:hidden"
      >
        <div className="absolute -top-24 left-[8%] h-72 w-72 rounded-full bg-indigo-400/20 dark:bg-indigo-500/15 blur-3xl" />
        <div className="absolute top-28 right-[10%] h-80 w-80 rounded-full bg-sky-400/20 dark:bg-sky-500/15 blur-3xl" />
        <div className="absolute bottom-10 left-[32%] h-72 w-72 rounded-full bg-violet-400/15 dark:bg-violet-500/10 blur-3xl" />
      </div>

      {/* Island 1: Identity Island (Left: Profile Image, Right: Full Name, Email, Numeric PF, System Role) */}
      <section className={`${LIQUID_ISLAND_CLASS} p-4 sm:p-6`}>
        <LiquidSpecularSheen />
        <div className="relative z-10 flex flex-row items-center gap-3.5 sm:gap-5 lg:gap-6 min-w-0">
          {userProfile.photoURL ? (
            <img
              src={userProfile.photoURL}
              alt={fullName}
              className="h-16 w-16 sm:h-20 sm:w-20 lg:h-24 lg:w-24 rounded-2xl object-cover border border-white/80 dark:border-white/20 shadow-sm shrink-0"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="h-16 w-16 sm:h-20 sm:w-20 lg:h-24 lg:w-24 rounded-2xl bg-gradient-to-br from-slate-900 to-indigo-700 dark:from-indigo-500 dark:to-sky-600 hc-dark:bg-none hc-dark:bg-white hc-dark:text-black hc-amber:bg-none hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-none hc-light:bg-black hc-light:text-white text-white flex items-center justify-center text-lg sm:text-2xl lg:text-3xl font-bold tracking-tight shadow-md shrink-0">
              {initials}
            </div>
          )}

          <div className="min-w-0 flex-1 min-h-[4rem] sm:min-h-[5rem] lg:min-h-[6rem] flex flex-col justify-center gap-0.5 sm:gap-1">
            <h1 className="text-base sm:text-xl lg:text-2xl font-bold tracking-tight text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black truncate leading-tight">
              {fullName}
            </h1>

            {userProfile.email && (
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 hc-dark:text-neutral-200 hc-amber:text-amber-200/90 hc-light:text-black truncate leading-snug">
                {userProfile.email}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs sm:text-sm leading-snug">
              <span className="font-mono font-bold text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black tabular-nums">
                {strippedPfNumber}
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">&middot;</span>
              <span className="font-semibold text-indigo-700 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black">
                {systemRoleLabel}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Islands 2–5: 4 Detached Metric Liquid Islands */}
      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Island 2: Last Month Hours */}
        <section className={LIQUID_METRIC_ISLAND_CLASS}>
          <LiquidSpecularSheen />
          <div className="relative z-10 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 block truncate">
              {isOpUser ? 'Logged OP Hours' : 'Claimed OT Hours'}
            </span>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-indigo-700 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black font-mono tabular-nums truncate">
              {lastMonthSummary.totalHoursFormatted}
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {lastMonthSummary.totalDecimalHours.toFixed(2)} hrs &middot; {lastMonthSummary.totalDays}{' '}
              {lastMonthSummary.totalDays === 1 ? 'day' : 'days'} ({lastMonthLabel})
            </p>
          </div>
        </section>

        {/* Island 3: Last Month Amount */}
        <section className={LIQUID_METRIC_ISLAND_CLASS}>
          <LiquidSpecularSheen />
          <div className="relative z-10 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 block truncate">
              {isOpUser ? 'OP Allowance Claimed' : 'Claimed OT Amount'}
            </span>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-emerald-700 dark:text-emerald-400 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black font-mono tabular-nums truncate">
              {formatRs(lastMonthSummary.totalAmount)}
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {isOpUser
                ? `Form 10610 (${lastMonthLabel})`
                : `Col A ${formatRs(lastMonthSummary.paymentA)} · Col B + DP ${formatRs(
                    lastMonthSummary.paymentB + lastMonthSummary.daysPayTotal
                  )}`}
            </p>
          </div>
        </section>

        {/* Island 4: Current Year Submitted Sheets */}
        <section className={LIQUID_METRIC_ISLAND_CLASS}>
          <LiquidSpecularSheen />
          <div className="relative z-10 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 block truncate">
              Submitted Sheets ({currentYear})
            </span>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black font-mono tabular-nums truncate">
              {currentYearSubmittedClaims.length}
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {currentYearSubmittedClaims.length > 0
                ? `Latest: ${currentYearSubmittedClaims[0].month} ${currentYearSubmittedClaims[0].year}`
                : `${currentYear} finalized sheets`}
            </p>
          </div>
        </section>

        {/* Island 5: Current Year Leave Balance */}
        <section className={LIQUID_METRIC_ISLAND_CLASS}>
          <LiquidSpecularSheen />
          <div className="relative z-10 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 block truncate">
              Leave Balance ({currentYear})
            </span>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black font-mono tabular-nums truncate">
              {leaveTotals.totalBalance}{' '}
              <span className="text-sm font-semibold text-slate-400 dark:text-slate-500">
                / {leaveTotals.totalQuota}d
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {leaveTotals.totalUsedAll} days used (incl. 0.5 Half Days)
            </p>
          </div>
        </section>
      </div>

      {/* Main Content Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Rail (3 Standalone Liquid Islands) */}
        <div className="lg:col-span-4 space-y-5">
          {/* Island 6: Personal Information */}
          <section className={LIQUID_ISLAND_CLASS}>
            <LiquidSpecularSheen />
            <div className="relative z-10">
              <div className="px-5 py-4 border-b border-slate-200/60 dark:border-white/10 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                  Personal Information
                </h2>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-400">
                  {userProfile.claimType || 'OT'} Profile
                </span>
              </div>

              <dl className="divide-y divide-slate-200/50 dark:divide-white/10 hc-dark:divide-white/15 text-xs">
                <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Full Name</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white text-right min-w-0 flex-1 truncate">{userProfile.name || '—'}</dd>
                </div>
                <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Calling Name</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white text-right min-w-0 flex-1 truncate">{callingName}</dd>
                </div>
                <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">PF Number</dt>
                  <dd className="font-mono font-bold text-slate-900 dark:text-white text-right tabular-nums min-w-0 flex-1 truncate">{pfNumber}</dd>
                </div>
                <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Email</dt>
                  <dd className="font-medium text-slate-800 dark:text-slate-200 text-right truncate min-w-0 flex-1">
                    {userProfile.email}
                  </dd>
                </div>
                <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Department</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white text-right min-w-0 flex-1 truncate">{userProfile.department || '—'}</dd>
                </div>
                <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Branch Office</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white text-right min-w-0 flex-1 truncate">{branchLabel}</dd>
                </div>
                <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Designation</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white text-right min-w-0 flex-1 truncate">{designationLabel}</dd>
                </div>
                <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Claim Format</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white text-right min-w-0 flex-1 truncate">
                    {isOpUser ? 'OP Allowance (10610)' : 'Overtime Claim (10756)'}
                  </dd>
                </div>
                <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Shift Schedule</dt>
                  <dd className="font-mono font-bold text-slate-900 dark:text-white text-right tabular-nums min-w-0 flex-1 truncate">
                    {shiftStart} &ndash; {shiftEnd}
                  </dd>
                </div>
                {!isOpUser && (
                  <>
                    <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400 shrink-0">Daily OT Cap</dt>
                      <dd className="font-mono font-bold text-slate-900 dark:text-white text-right tabular-nums">
                        {(userProfile.maxOtHoursPerDay ?? 2.0).toFixed(1)} hrs / day
                      </dd>
                    </div>
                    <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400 shrink-0">Rate Mode</dt>
                      <dd
                        className={`font-semibold text-right min-w-0 flex-1 truncate ${
                          isRatesLocked
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {isRatesLocked ? 'Fixed (Locked)' : 'Entered in Claim'}
                      </dd>
                    </div>
                    {isRatesLocked && (
                      <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400 shrink-0">Fixed Rates</dt>
                        <dd className="font-mono font-bold text-slate-900 dark:text-white text-right tabular-nums min-w-0 flex-1 truncate">
                          {formatRs(fixedHourlyRate)}/hr &middot; {formatRs(fixedDaysPay)}/day
                        </dd>
                      </div>
                    )}
                  </>
                )}
                <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Member Since</dt>
                  <dd className="font-medium text-slate-700 dark:text-slate-300 text-right tabular-nums">{memberSince}</dd>
                </div>
              </dl>
            </div>
          </section>

          {/* Island 7: Last Month Attendance Summary */}
          <section className={LIQUID_ISLAND_CLASS}>
            <LiquidSpecularSheen />
            <div className="relative z-10">
              <div className="px-5 py-4 border-b border-slate-200/60 dark:border-white/10 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                  Attendance ({lastMonthLabel})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('calendar')}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-300 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>Calendar</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 divide-x divide-y divide-slate-200/50 dark:divide-white/10 hc-dark:divide-white/20 text-xs">
                <div className="p-4">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Claimed Days</span>
                  <span className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums block">
                    {lastMonthAttendance.claimedDays}
                  </span>
                </div>
                <div className="p-4">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Worked (No Claim)</span>
                  <span className="mt-1 text-xl font-bold text-amber-700 dark:text-amber-400 font-mono tabular-nums block">
                    {lastMonthAttendance.workedNoClaimDays}
                  </span>
                </div>
                <div className="p-4">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Full Leave Days</span>
                  <span className="mt-1 text-xl font-bold text-rose-700 dark:text-rose-400 font-mono tabular-nums block">
                    {lastMonthAttendance.fullLeaveDays}
                  </span>
                </div>
                <div className="p-4">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Half Days</span>
                  <span className="mt-1 text-xl font-bold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums block">
                    {lastMonthAttendance.halfDayCount}
                  </span>
                  {lastMonthAttendance.halfDayCount > 0 && (
                    <span className="mt-0.5 block text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                      1ˢᵗ: {lastMonthAttendance.halfDayFirstCount} &middot; 2ⁿᵈ: {lastMonthAttendance.halfDaySecondCount}
                    </span>
                  )}
                </div>
              </div>

              <div className="px-5 py-2.5 border-t border-slate-200/50 dark:border-white/10 text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2 tabular-nums flex-wrap">
                <span>Late + Early Dep. Quota</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {lastMonthLateEarly.isUnlimited
                    ? `${lastMonthLateEarly.combinedUsed} Used (Unlimited)`
                    : `${String(lastMonthLateEarly.combinedUsed).padStart(2, '0')} / ${String(lastMonthLateEarly.maxAllowed ?? 3).padStart(2, '0')} (Late ${lastMonthLateEarly.lateCount} · Early ${lastMonthLateEarly.earlyDepCount})`}
                  {!lastMonthLateEarly.isUnlimited && lastMonthLateEarly.isExceeded && (
                    <span className="ml-1.5 text-amber-600 dark:text-amber-400">
                      &bull; {lastMonthLateEarly.excessCount} Half Day
                    </span>
                  )}
                </span>
              </div>
              {lastMonthAttendance.managerApprovedCount > 0 && (
                <div className="px-5 py-2.5 border-t border-slate-200/50 dark:border-white/10 text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between tabular-nums">
                  <span>Manager-Approved Late / Early Dep.</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {lastMonthAttendance.managerApprovedCount}
                  </span>
                </div>
              )}
            </div>
          </section>

          {/* Island 8: Saved Default Duties */}
          <section className={LIQUID_ISLAND_CLASS}>
            <LiquidSpecularSheen />
            <div className="relative z-10">
              <div className="px-5 py-4 border-b border-slate-200/60 dark:border-white/10 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                  Saved Default Duties
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-300 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              </div>
              <dl className="divide-y divide-slate-200/50 dark:divide-white/10 hc-dark:divide-white/15 text-xs">
                <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Weekdays</dt>
                  <dd className="font-medium text-slate-900 dark:text-white truncate min-w-0 flex-1 text-right">
                    {userProfile.defaultWeekdayReason || settings.defaultWeekdayReason || 'Not set'}
                  </dd>
                </div>
                <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Saturdays</dt>
                  <dd className="font-medium text-slate-900 dark:text-white truncate min-w-0 flex-1 text-right">
                    {userProfile.defaultSaturdayReason || settings.defaultSaturdayReason || 'Saturday Duty'}
                  </dd>
                </div>
                <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Holidays</dt>
                  <dd className="font-medium text-slate-900 dark:text-white truncate min-w-0 flex-1 text-right">
                    {userProfile.defaultHolidayReason || settings.defaultHolidayReason || 'Holiday Name'}
                  </dd>
                </div>
              </dl>
            </div>
          </section>
        </div>

        {/* Right Canvas (3 Standalone Liquid Islands) */}
        <div className="lg:col-span-8 space-y-5">
          {/* Island 9: Last Month Claim Details Breakdown */}
          <section className={LIQUID_ISLAND_CLASS}>
            <LiquidSpecularSheen />
            <div className="relative z-10">
              <div className="px-5 py-4 border-b border-slate-200/60 dark:border-white/10 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                    {isOpUser
                      ? `OP Claim Details — ${lastMonthLabel}`
                      : `OT Claim Details — ${lastMonthLabel}`}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {isOpUser
                      ? 'Last month finalized Form 10610 hours and allowance'
                      : 'Last month finalized Form 10756 regular (Col A), special/holiday (Col B) & days pay'}
                  </p>
                </div>
              </div>

              {!isOpUser ? (
                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/50 dark:divide-white/10 text-xs">
                  <div className="p-4 sm:p-5 min-w-0">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">Col A (Regular OT)</span>
                    <span className="mt-1 font-mono font-bold text-base text-slate-900 dark:text-white block tabular-nums">
                      {formatMinutesToTime(lastMonthSummary.colAMinutes, settings.otDisplayFormat || 'hhmm')}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums truncate block">
                      {formatRs(lastMonthSummary.paymentA)}
                    </span>
                  </div>
                  <div className="p-4 sm:p-5 min-w-0">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">Col B (Special / Hol.)</span>
                    <span className="mt-1 font-mono font-bold text-base text-slate-900 dark:text-white block tabular-nums">
                      {formatMinutesToTime(lastMonthSummary.colBMinutes, settings.otDisplayFormat || 'hhmm')}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums truncate block">
                      {formatRs(lastMonthSummary.paymentB)}
                    </span>
                  </div>
                  <div className="p-4 sm:p-5 min-w-0">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">Days Pay</span>
                    <span className="mt-1 font-mono font-bold text-base text-slate-900 dark:text-white block tabular-nums">
                      {lastMonthSummary.daysPayCount} {lastMonthSummary.daysPayCount === 1 ? 'day' : 'days'}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums truncate block">
                      {formatRs(lastMonthSummary.daysPayTotal)}
                    </span>
                  </div>
                  <div className="p-4 sm:p-5 min-w-0">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">Total Claimed</span>
                    <span className="mt-1 font-mono font-bold text-base text-emerald-700 dark:text-emerald-400 block tabular-nums truncate">
                      {formatRs(lastMonthSummary.totalAmount)}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {lastMonthSummary.count} {lastMonthSummary.count === 1 ? 'sheet' : 'sheets'}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/50 dark:divide-white/10 text-xs">
                  <div className="p-4 sm:p-5 min-w-0">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">OP Worked Hours</span>
                    <span className="mt-1 font-mono font-bold text-base text-slate-900 dark:text-white block tabular-nums">
                      {lastMonthSummary.totalHoursFormatted}
                    </span>
                  </div>
                  <div className="p-4 sm:p-5 min-w-0">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">OP Claimed Days</span>
                    <span className="mt-1 font-mono font-bold text-base text-slate-900 dark:text-white block tabular-nums">
                      {lastMonthSummary.totalDays} days
                    </span>
                  </div>
                  <div className="p-4 sm:p-5 min-w-0">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Total OP Allowance</span>
                    <span className="mt-1 font-mono font-bold text-base text-emerald-700 dark:text-emerald-400 block tabular-nums truncate">
                      {formatRs(lastMonthSummary.totalAmount)}
                    </span>
                  </div>
                </div>
              )}

              {claimsLoaded && lastMonthSubmittedClaims.length === 0 && (
                <div className="px-5 py-3 border-t border-slate-200/50 dark:border-white/10 text-[11px] text-slate-500 dark:text-slate-400">
                  No submitted {isOpUser ? 'OP' : 'OT'} claim recorded for {lastMonthLabel}.
                </div>
              )}
            </div>
          </section>

          {/* Island 10: Current Year Claimed Sheets (Sorted Z-A) */}
          <section className={LIQUID_ISLAND_CLASS}>
            <LiquidSpecularSheen />
            <div className="relative z-10">
              <div className="px-5 py-4 border-b border-slate-200/60 dark:border-white/10 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                    {isOpUser
                      ? `Claimed OP Sheets — ${currentYear}`
                      : `Claimed OT Sheets — ${currentYear}`}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Finalized submissions for {currentYear} ordered Z&ndash;A for A4 PDF download
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('history')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-300 hover:underline cursor-pointer whitespace-nowrap"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Claim History</span>
                </button>
              </div>

              {downloadError && (
                <div className="mx-5 mt-4 p-3 rounded-xl bg-rose-50/90 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{downloadError}</span>
                </div>
              )}

              {!claimsLoaded ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Loading {currentYear} submitted claim sheets...
                </div>
              ) : currentYearSubmittedClaims.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    No submitted {isOpUser ? 'OP' : 'OT'} claim sheets for {currentYear}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Finalized {currentYear} submissions will appear here ready for PDF download.
                  </p>
                </div>
              ) : (
                <>
                  {/* Mobile Cards (< sm) */}
                  <div className="sm:hidden divide-y divide-slate-200/50 dark:divide-white/10 text-xs">
                    {currentYearSubmittedClaims.map((c) => {
                      const amt = getClaimTotalAmount(c);
                      const isDownloading = downloadingClaimId === c.id;
                      return (
                        <div key={`m-${c.id}`} className="p-4 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-white truncate">
                              <span className="font-mono text-slate-500 dark:text-slate-400 mr-1.5 tabular-nums">{c.year}</span>
                              {c.month}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono tabular-nums mt-0.5 flex items-center gap-2 flex-wrap">
                              <span>{c.totalHoursFormatted || '00:00'}</span>
                              <span>&bull;</span>
                              <span className="font-bold text-emerald-700 dark:text-emerald-400">{formatRs(amt)}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDownloadClaimPdf(c)}
                            disabled={Boolean(downloadingClaimId)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/80 dark:border-white/15 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white/75 dark:bg-white/10 hc-dark:bg-black hc-amber:bg-black hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black text-xs font-semibold shadow-xs transition cursor-pointer disabled:opacity-50 shrink-0"
                          >
                            {isDownloading ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            <span>{isDownloading ? 'PDF...' : 'PDF'}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop / Tablet Table (>= sm) */}
                  <div className="hidden sm:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200/60 dark:border-white/10 bg-white/35 dark:bg-white/[0.03] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          <th className="py-3 px-4 sm:px-5">Year &amp; Month</th>
                          <th className="py-3 px-4 sm:px-5 text-right">{isOpUser ? 'OP Hours' : 'Hours'}</th>
                          <th className="py-3 px-4 sm:px-5 text-right">Amount</th>
                          <th className="py-3 px-4 sm:px-5 text-right">Download</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/50 dark:divide-white/10">
                        {currentYearSubmittedClaims.map((c) => {
                          const amt = getClaimTotalAmount(c);
                          const isDownloading = downloadingClaimId === c.id;
                          return (
                            <tr
                              key={c.id}
                              className="hover:bg-white/45 dark:hover:bg-white/[0.05] transition-colors"
                            >
                              <td className="py-3.5 px-4 sm:px-5 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                                <span className="font-mono text-slate-500 dark:text-slate-400 mr-2 tabular-nums">
                                  {c.year}
                                </span>
                                <span>{c.month}</span>
                              </td>
                              <td className="py-3.5 px-4 sm:px-5 text-right font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                                {c.totalHoursFormatted || '00:00'}
                              </td>
                              <td className="py-3.5 px-4 sm:px-5 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                                {formatRs(amt)}
                              </td>
                              <td className="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => handleDownloadClaimPdf(c)}
                                  disabled={Boolean(downloadingClaimId)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/80 dark:border-white/15 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white/75 dark:bg-white/10 hc-dark:bg-black hc-amber:bg-black hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:border-indigo-300 dark:hover:border-indigo-700 text-indigo-700 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black text-xs font-semibold shadow-xs transition cursor-pointer disabled:opacity-50"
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
                </>
              )}
            </div>
          </section>

          {/* Island 11: Current Year Leave Summary */}
          <section className={LIQUID_ISLAND_CLASS}>
            <LiquidSpecularSheen />
            <div className="relative z-10">
              <div className="px-5 py-4 border-b border-slate-200/60 dark:border-white/10 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                    Leave Summary &amp; Balances &mdash; {currentYear}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Working days only &bull; Includes full leave entries and 0.5 Half Day deductions (A&ndash;Z)
                  </p>
                </div>
              </div>

              {leaveBalances.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No leave categories configured yet.
                </div>
              ) : (
                <>
                  {/* Mobile Cards (< sm) */}
                  <div className="sm:hidden divide-y divide-slate-200/50 dark:divide-white/10 text-xs">
                    {leaveBalances.map((item) => {
                      const safeBalance = item.balance === null ? null : Math.max(0, item.balance);
                      const isEmpty = !item.isUnlimited && safeBalance !== null && safeBalance <= 0;
                      const isLow =
                        !item.isUnlimited &&
                        safeBalance !== null &&
                        safeBalance > 0 &&
                        safeBalance <= 2;
                      const pct =
                        !item.isUnlimited && item.totalAllowed && item.totalAllowed > 0
                          ? Math.min(100, Math.round((item.used / item.totalAllowed) * 100))
                          : 0;
                      return (
                        <div key={`lm-${item.categoryId}`} className="p-4 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white truncate">
                              {item.categoryName}
                            </span>
                            <span className="font-mono font-bold tabular-nums shrink-0">
                              {item.isUnlimited ? (
                                <span className="text-indigo-700 dark:text-indigo-300">Unlimited</span>
                              ) : (
                                <span
                                  className={
                                    isEmpty
                                      ? 'text-slate-400 dark:text-slate-500'
                                      : isLow
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-emerald-700 dark:text-emerald-400'
                                  }
                                >
                                  {safeBalance} d left
                                </span>
                              )}
                            </span>
                          </div>
                          {!item.isUnlimited && item.totalAllowed !== null && item.totalAllowed > 0 && (
                            <div className="w-full h-1.5 rounded-full bg-slate-200/70 dark:bg-white/10 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  isEmpty ? 'bg-slate-400' : isLow ? 'bg-amber-500' : 'bg-emerald-500'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          )}
                          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            <span>Allowed: {item.isUnlimited ? 'Unlimited' : `${item.totalAllowed} d`}</span>
                            <span className="text-rose-700 dark:text-rose-300">Used: {item.used} d</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop / Tablet Table (>= sm) */}
                  <div className="hidden sm:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200/60 dark:border-white/10 bg-white/35 dark:bg-white/[0.03] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          <th className="py-3 px-4 sm:px-5">Category</th>
                          <th className="py-3 px-4 sm:px-5 text-right">Allowed</th>
                          <th className="py-3 px-4 sm:px-5 text-right">Used</th>
                          <th className="py-3 px-4 sm:px-5 text-right">Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/50 dark:divide-white/10">
                        {leaveBalances.map((item) => {
                          const safeBalance = item.balance === null ? null : Math.max(0, item.balance);
                          const isEmpty = !item.isUnlimited && safeBalance !== null && safeBalance <= 0;
                          const isLow =
                            !item.isUnlimited &&
                            safeBalance !== null &&
                            safeBalance > 0 &&
                            safeBalance <= 2;
                          const pct =
                            !item.isUnlimited && item.totalAllowed && item.totalAllowed > 0
                              ? Math.min(100, Math.round((item.used / item.totalAllowed) * 100))
                              : 0;

                          return (
                            <tr
                              key={item.categoryId}
                              className="hover:bg-white/45 dark:hover:bg-white/[0.05] transition-colors"
                            >
                              <td className="py-3.5 px-4 sm:px-5">
                                <span className="font-semibold text-slate-900 dark:text-white block">
                                  {item.categoryName}
                                </span>
                                {!item.isUnlimited && item.totalAllowed !== null && item.totalAllowed > 0 && (
                                  <div className="mt-1.5 w-full max-w-[180px] h-1.5 rounded-full bg-slate-200/70 dark:bg-white/10 overflow-hidden">
                                    <div
                                      className={`h-full rounded-full transition-all ${
                                        isEmpty ? 'bg-slate-400' : isLow ? 'bg-amber-500' : 'bg-emerald-500'
                                      }`}
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                )}
                              </td>
                              <td className="py-3.5 px-4 sm:px-5 text-right font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                                {item.isUnlimited ? 'Unlimited' : `${item.totalAllowed} d`}
                              </td>
                              <td className="py-3.5 px-4 sm:px-5 text-right font-mono font-semibold text-rose-700 dark:text-rose-300 tabular-nums whitespace-nowrap">
                                {item.used} d
                              </td>
                              <td className="py-3.5 px-4 sm:px-5 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                                {item.isUnlimited ? (
                                  <span className="text-indigo-700 dark:text-indigo-300">Unlimited</span>
                                ) : (
                                  <span
                                    className={
                                      isEmpty
                                        ? 'text-slate-400 dark:text-slate-500'
                                        : isLow
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-emerald-700 dark:text-emerald-400'
                                    }
                                  >
                                    {safeBalance} d
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

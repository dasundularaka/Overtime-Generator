import React, { useEffect, useMemo, useState } from 'react';
import {
  User,
  Mail,
  Building2,
  Briefcase,
  Clock,
  Calendar,
  CalendarOff,
  FileText,
  KeyRound,
  PlusCircle,
  History,
  Settings,
  Banknote,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Lock,
  Unlock,
  ArrowUpRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ClaimRecord, LeaveCategory, RoleRate } from '../types';
import { NavigationTab } from './Navbar';
import { PasswordResetModal } from './PasswordResetModal';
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
import {
  formatDisplayDate,
  formatMinutesToTime,
  GENERAL_SHIFT_END,
  GENERAL_SHIFT_START,
  MONTH_NAMES,
} from '../utils/timeCalculations';
import { getSettings } from '../utils/storage';
import { CardGridSkeleton } from './Skeleton';

interface MyProfilePageProps {
  onNavigate: (tab: NavigationTab) => void;
  onEditClaim?: (claim: ClaimRecord) => void;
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

export const MyProfilePage: React.FC<MyProfilePageProps> = ({
  onNavigate,
  onEditClaim,
}) => {
  const { currentUser, userProfile, isAdmin, isSuperAdmin, refreshUserProfile } = useAuth();
  const settings = useMemo(() => getSettings(), []);

  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());
  const [userClaims, setUserClaims] = useState<ClaimRecord[]>([]);
  const [claimsLoaded, setClaimsLoaded] = useState<boolean>(false);
  const [leaveCategories, setLeaveCategories] = useState<LeaveCategory[]>([]);
  const [roleRates, setRoleRates] = useState<RoleRate[]>([]);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState<boolean>(false);
  const [passwordChangedNotice, setPasswordChangedNotice] = useState<boolean>(false);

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

    return () => {
      unsubClaims();
      unsubLeaves();
      unsubRoles();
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
    const set = new Set<number>([currentYr - 2, currentYr - 1, currentYr, currentYr + 1]);
    userClaims.forEach((c) => {
      if (typeof c.year === 'number' && Number.isFinite(c.year) && c.year >= 2000) {
        set.add(c.year);
      }
    });
    return Array.from(set).sort((a, b) => b - a);
  }, [userClaims]);

  // Filter claims for selected year matching user's claim type (non-rejected)
  const yearClaims = useMemo(() => {
    return userClaims
      .filter((c) => Number(c.year) === selectedYear && c.status !== 'rejected')
      .sort((a, b) => {
        const mDiff = MONTH_NAMES.indexOf(b.month) - MONTH_NAMES.indexOf(a.month);
        if (mDiff !== 0) return mDiff;
        return new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime();
      });
  }, [userClaims, selectedYear]);

  const finalizedYearClaims = useMemo(
    () => yearClaims.filter((c) => c.status !== 'draft'),
    [yearClaims]
  );
  const draftYearClaimsCount = useMemo(
    () => yearClaims.filter((c) => c.status === 'draft').length,
    [yearClaims]
  );

  // OT / OP Claimed Summary strictly isolated by claim type
  const claimSummary = useMemo(() => {
    const targetList = finalizedYearClaims.filter((c) =>
      isOpUser ? c.claimType === 'OP' : c.claimType !== 'OP'
    );

    if (isOpUser) {
      let totalMinutes = 0;
      let totalDays = 0;
      let totalAllowance = 0;
      targetList.forEach((c) => {
        totalMinutes += Number(c.totalMinutes) || 0;
        totalDays += Number(c.otDaysCount) || 0;
        totalAllowance += getClaimTotalAmount(c);
      });
      return {
        count: targetList.length,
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

    targetList.forEach((c) => {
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
      count: targetList.length,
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
  }, [finalizedYearClaims, isOpUser, settings.otDisplayFormat]);

  // Leave Balances with Matched Role Overrides & 0.5 Half Day Deductions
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

  // Attendance & Punctuality Breakdown for selected year
  const attendanceStats = useMemo(() => {
    const map = buildAuthoritativeDateMap(userClaims, selectedYear);
    let claimedDays = 0;
    let workedNoClaimDays = 0;
    let fullLeaveDays = 0;
    let halfDayFirstCount = 0;
    let halfDaySecondCount = 0;
    let managerApprovedCount = 0;

    map.forEach(({ row, isClaimedRow }) => {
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
  }, [userClaims, selectedYear]);

  if (!userProfile) {
    return (
      <div className="space-y-6 pb-16">
        <CardGridSkeleton count={4} />
      </div>
    );
  }

  const callingName = getCallingName(userProfile, 'Team Member');
  const pfNumber = userProfile.employeeNumber || userProfile.pfNumber || '—';
  const shiftStart = userProfile.shiftStartTime || settings.shiftStartTime || GENERAL_SHIFT_START;
  const shiftEnd = userProfile.shiftEndTime || settings.shiftEndTime || GENERAL_SHIFT_END;
  const accessRoleLabel = isSuperAdmin ? 'Super Admin' : isAdmin ? 'Administrator' : 'Standard User';
  const memberSince = userProfile.createdAt
    ? formatDisplayDate(userProfile.createdAt.split('T')[0])
    : '—';

  const statusStyles: Record<ClaimRecord['status'], string> = {
    completed: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    approved: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
    submitted: 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
    draft: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    rejected: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Header Identity Card */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            {userProfile.photoURL ? (
              <img
                src={userProfile.photoURL}
                alt={callingName}
                className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl bg-indigo-600 hc-light:bg-black hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white flex items-center justify-center text-xl sm:text-2xl font-bold shrink-0">
                {callingName.slice(0, 2).toUpperCase()}
              </div>
            )}

            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black truncate">
                  {callingName}
                </h1>
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/60 text-slate-800 dark:text-slate-200 hc-amber:text-amber-200 border border-slate-200 dark:border-slate-700 tabular-nums">
                  {pfNumber}
                </span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400">
                  {accessRoleLabel}
                </span>
              </div>

              {userProfile.name && userProfile.name.trim() !== callingName.trim() && (
                <p className="text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80">
                  Official Sheet Name: <span className="font-semibold text-slate-700 dark:text-slate-200">{userProfile.name}</span>
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300 hc-dark:text-neutral-300 hc-amber:text-amber-200/85 pt-0.5">
                <span className="inline-flex items-center gap-1.5">
                  <Briefcase className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{userProfile.designation || matchedRole?.name || 'Staff Member'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>
                    {userProfile.branch || 'Head Office'}
                    {userProfile.branchCode ? ` (${userProfile.branchCode})` : ''}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{userProfile.email}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/80 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                aria-label="Select summary year"
                className="bg-transparent text-xs font-bold text-slate-800 dark:text-white hc-amber:text-amber-200 outline-none cursor-pointer tabular-nums"
              >
                {yearOptions.map((yr) => (
                  <option key={yr} value={yr} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setIsPasswordModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 bg-white dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 text-xs font-semibold transition cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Change Password</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('new-claim')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-white text-xs font-bold transition cursor-pointer"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>New {isOpUser ? 'OP' : 'OT'} Claim</span>
            </button>
          </div>
        </div>

        {passwordChangedNotice && (
          <div className="mt-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-semibold">Your password has been updated cleanly.</span>
          </div>
        )}
      </div>

      {/* Top 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80">
            <span className="font-medium">
              {isOpUser ? `Logged OP Hours (${selectedYear})` : `Claimed OT Hours (${selectedYear})`}
            </span>
            <Clock className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black font-mono tabular-nums">
            {claimSummary.totalHoursFormatted}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {claimSummary.totalDecimalHours.toFixed(2)} decimal hrs &bull; {claimSummary.totalDays} claimed days
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80">
            <span className="font-medium">
              {isOpUser ? `OP Allowance Claimed (${selectedYear})` : `Total OT Amount (${selectedYear})`}
            </span>
            <Banknote className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black font-mono tabular-nums">
            {formatRs(claimSummary.totalAmount)}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {isOpUser
              ? 'Form 10610 Out-of-Pocket Allowance'
              : `Col A ${formatRs(claimSummary.paymentA)} • Col B + DP ${formatRs(claimSummary.paymentB + claimSummary.daysPayTotal)}`}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80">
            <span className="font-medium">Claims Submitted ({selectedYear})</span>
            <FileText className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black font-mono tabular-nums">
            {claimSummary.count}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {draftYearClaimsCount > 0 ? `${draftYearClaimsCount} active draft saved` : 'No pending drafts'}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80">
            <span className="font-medium">Leave Balance ({selectedYear})</span>
            <CalendarOff className="w-4 h-4 text-rose-500 dark:text-rose-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black font-mono tabular-nums">
            {leaveTotals.totalBalance} <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">/ {leaveTotals.totalQuota}d</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {leaveTotals.totalUsedAll} days used (incl. 0.5 Half Days)
          </p>
        </div>
      </div>

      {/* Main Content Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Personal Info & Attendance / Defaults */}
        <div className="lg:col-span-5 space-y-6">
          {/* Personal & Organizational Details */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                  Personal &amp; Role Information
                </h2>
              </div>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {userProfile.claimType || 'OT'} Profile
              </span>
            </div>

            <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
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
                <dd className="font-medium text-slate-800 dark:text-slate-200 text-right truncate max-w-[210px]">{userProfile.email}</dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Department</dt>
                <dd className="font-semibold text-slate-900 dark:text-white text-right">{userProfile.department || '—'}</dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Branch Office</dt>
                <dd className="font-semibold text-slate-900 dark:text-white text-right">
                  {userProfile.branch || '—'}
                  {userProfile.branchCode ? ` (${userProfile.branchCode})` : ''}
                </dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Designation / Role</dt>
                <dd className="font-semibold text-slate-900 dark:text-white text-right">
                  {userProfile.designation || matchedRole?.name || '—'}
                </dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Leave Policy</dt>
                <dd className="font-semibold text-right">
                  {matchedRole?.isLeaveOverrideEnabled ? (
                    <span className="text-indigo-700 dark:text-indigo-300">
                      Role Custom (&ldquo;Different than Usual&rdquo;)
                    </span>
                  ) : (
                    <span className="text-slate-700 dark:text-slate-200">Standard System Quotas</span>
                  )}
                </dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Claim Template</dt>
                <dd className="font-semibold text-slate-900 dark:text-white text-right">
                  {isOpUser ? 'OP Allowance (Form 10610)' : 'Overtime Claim (Form 10756)'}
                </dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Assigned Shift</dt>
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
                    <dt className="text-slate-500 dark:text-slate-400">OT Rate Mode</dt>
                    <dd className="font-semibold text-right inline-flex items-center gap-1.5">
                      {isRatesLocked ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                          <Lock className="w-3.5 h-3.5" />
                          <span>Fixed (Locked)</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                          <Unlock className="w-3.5 h-3.5" />
                          <span>Unlocked (Entered in Claim)</span>
                        </span>
                      )}
                    </dd>
                  </div>
                  {isRatesLocked && (
                    <div className="px-5 py-3 flex items-center justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">Fixed Rates</dt>
                      <dd className="font-mono font-bold text-slate-900 dark:text-white text-right tabular-nums">
                        {formatRs(matchedRole?.hourlyRateWorkingDays || userProfile.hourlyRate || 0)}/hr &bull;{' '}
                        {formatRs(matchedRole?.daysPaymentNonWorkingDays || userProfile.daysPay || 0)}/day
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
          </div>

          {/* Attendance Insights & Default Reasons */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                  Attendance Insights ({selectedYear})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('calendar')}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Open Calendar</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Claimed Days</span>
                <span className="mt-0.5 text-lg font-bold text-emerald-700 dark:text-emerald-300 font-mono tabular-nums">
                  {attendanceStats.claimedDays}
                </span>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Worked (No Claim)</span>
                <span className="mt-0.5 text-lg font-bold text-amber-700 dark:text-amber-300 font-mono tabular-nums">
                  {attendanceStats.workedNoClaimDays}
                </span>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Full Leave Days</span>
                <span className="mt-0.5 text-lg font-bold text-rose-700 dark:text-rose-300 font-mono tabular-nums">
                  {attendanceStats.fullLeaveDays}
                </span>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Half Days Logged</span>
                <span className="mt-0.5 text-lg font-bold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums">
                  {attendanceStats.halfDayCount}
                </span>
                {attendanceStats.halfDayCount > 0 && (
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                    1ˢᵗ: {attendanceStats.halfDayFirstCount} &bull; 2ⁿᵈ: {attendanceStats.halfDaySecondCount}
                  </span>
                )}
              </div>
            </div>

            {attendanceStats.managerApprovedCount > 0 && (
              <div className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between tabular-nums">
                <span>Manager-Approved Late / Early Dep. Entries</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {attendanceStats.managerApprovedCount}
                </span>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-700 dark:text-slate-200">Saved Default Duties</span>
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="text-[11px] font-semibold text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Settings className="w-3 h-3" />
                  <span>Preferences</span>
                </button>
              </div>
              <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Weekdays:</span>
                  <span className="font-medium truncate max-w-[220px]">
                    {userProfile.defaultWeekdayReason || settings.defaultWeekdayReason || 'Not set'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Saturdays:</span>
                  <span className="font-medium truncate max-w-[220px]">
                    {userProfile.defaultSaturdayReason || settings.defaultSaturdayReason || 'Saturday Duty'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Holidays:</span>
                  <span className="font-medium truncate max-w-[220px]">
                    {userProfile.defaultHolidayReason || settings.defaultHolidayReason || 'Holiday Name'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: OT/OP Claimed Summary + Annual Leave Summary */}
        <div className="lg:col-span-7 space-y-6">
          {/* OT / OP Claimed Summary */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                  {isOpUser ? `Out of Pocket (OP) Claimed Summary — ${selectedYear}` : `Overtime (OT) Claimed Summary — ${selectedYear}`}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isOpUser
                    ? 'Form 10610 submissions, worked hours & allowances'
                    : 'Form 10756 regular (Col A), special/holiday (Col B) & days pay summary'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                <span>Full Claim History</span>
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
                    {claimSummary.count} {claimSummary.count === 1 ? 'claim' : 'claims'}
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

            {!claimsLoaded ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Loading {selectedYear} claim records...
              </div>
            ) : yearClaims.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  No claims recorded for {selectedYear}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Start a new {isOpUser ? 'OP' : 'OT'} claim to track timesheets, overtime, and leaves.
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigate('new-claim')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition cursor-pointer"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>Prepare New Claim</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-4">Period</th>
                      <th className="py-2.5 px-4">Claim #</th>
                      <th className="py-2.5 px-4 text-right">{isOpUser ? 'OP Hours' : 'Hours'}</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                      <th className="py-2.5 px-4 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {yearClaims.slice(0, 8).map((c) => {
                      const amt = getClaimTotalAmount(c);
                      return (
                        <tr
                          key={c.id}
                          onClick={() => onEditClaim?.(c)}
                          className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition ${
                            onEditClaim ? 'cursor-pointer' : ''
                          }`}
                        >
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                            {c.month} {c.year}
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                            {c.claimNumber}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                            {c.totalHoursFormatted || '00:00'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatRs(amt)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${
                                statusStyles[c.status] || statusStyles.draft
                              }`}
                            >
                              {c.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Leave Entitlements & Balances Card */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                  Leave Summary &amp; Balances — {selectedYear}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {matchedRole?.isLeaveOverrideEnabled
                    ? `Reflects custom leave quotas configured for ${matchedRole.name} (incl. 0.5 Half Day deductions)`
                    : 'Includes full leave entries and 0.5 Half Day (Privilege / Casual) deductions'}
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
                      <th className="py-2.5 px-4">Category</th>
                      <th className="py-2.5 px-4 text-right">Allowed</th>
                      <th className="py-2.5 px-4 text-right">Used</th>
                      <th className="py-2.5 px-4 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {leaveBalances.map((item) => {
                      const isOver = !item.isUnlimited && item.balance !== null && item.balance < 0;
                      const isLow = !item.isUnlimited && item.balance !== null && item.balance >= 0 && item.balance <= 2;
                      const pct =
                        !item.isUnlimited && item.totalAllowed && item.totalAllowed > 0
                          ? Math.min(100, Math.round((item.used / item.totalAllowed) * 100))
                          : 0;

                      return (
                        <tr key={item.categoryId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {item.categoryName}
                              </span>
                              {item.isRoleCustom && (
                                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70">
                                  Role Custom
                                </span>
                              )}
                            </div>
                            {!item.isUnlimited && item.totalAllowed !== null && item.totalAllowed > 0 && (
                              <div className="mt-1.5 w-full max-w-[160px] h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    isOver ? 'bg-rose-600' : isLow ? 'bg-amber-500' : 'bg-emerald-500'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                            {item.isUnlimited ? 'Unlimited' : `${item.totalAllowed} d`}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-rose-700 dark:text-rose-300 tabular-nums">
                            {item.used} d
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold tabular-nums">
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
          </div>
        </div>
      </div>

      {/* Optional Change Password Modal */}
      <PasswordResetModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
        onPasswordChanged={async () => {
          await refreshUserProfile();
          setIsPasswordModalOpen(false);
          setPasswordChangedNotice(true);
          setTimeout(() => setPasswordChangedNotice(false), 4500);
        }}
      />
    </div>
  );
};

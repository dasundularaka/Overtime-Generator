import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  ArrowUpRight,
  Calendar,
  CalendarCheck2,
  CalendarOff,
  ChevronRight,
  Clock,
  Download,
  FileText,
  History,
  Loader2,
  MessageSquareText,
  Settings,
  X,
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
  formatUserDesignationDisplay,
} from '../utils/branchRoleManager';
import {
  buildAuthoritativeDateMap,
  computeUserLeaveBalances,
  getUserUsedLeaveEntries,
  isCarryOverRole,
  subscribeToLeaveCategories,
  subscribeToUserClaims,
  UsedLeaveDetailEntry,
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

function formatLeaveDays(value: number): string {
  const rounded = Math.round(Number(value || 0) * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toString();
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseLeaveDateBadge(dateStr: string): { dayNum: string; monthShort: string; shortLabel: string } {
  const parts = (dateStr || '').split('-');
  if (parts.length === 3) {
    const mIdx = Number(parts[1]) - 1;
    const dayNum = parts[2].padStart(2, '0');
    const monthShort = SHORT_MONTHS[mIdx] || parts[1];
    return { dayNum, monthShort, shortLabel: `${Number(parts[2])} ${monthShort}` };
  }
  return { dayNum: '--', monthShort: '---', shortLabel: dateStr || '—' };
}

function getClaimStatusBadge(status: ClaimRecord['status']): { label: string; className: string } {
  switch (status) {
    case 'completed':
      return {
        label: 'Completed',
        className:
          'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400 hc-light:bg-white hc-light:text-black hc-light:border-black',
      };
    case 'approved':
      return {
        label: 'Approved',
        className:
          'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800/70 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400 hc-light:bg-white hc-light:text-black hc-light:border-black',
      };
    case 'submitted':
      return {
        label: 'Submitted',
        className:
          'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/70 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400 hc-light:bg-white hc-light:text-black hc-light:border-black',
      };
    case 'draft':
    default:
      return {
        label: 'Draft',
        className:
          'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400 hc-light:bg-white hc-light:text-black hc-light:border-black',
      };
  }
}

const LIQUID_ISLAND_CLASS =
  'relative overflow-hidden rounded-3xl bg-white/65 dark:bg-slate-900/75 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white backdrop-blur-xl backdrop-saturate-150 border border-white/80 dark:border-white/[0.09] hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-[0_12px_36px_-12px_rgba(15,23,42,0.12),inset_0_1px_0_0_rgba(255,255,255,0.9)] dark:shadow-[0_16px_42px_-16px_rgba(0,0,0,0.75),inset_0_1px_0_0_rgba(255,255,255,0.08)] hc-dark:shadow-none hc-amber:shadow-none hc-light:shadow-none';

const LIQUID_METRIC_ISLAND_CLASS =
  `${LIQUID_ISLAND_CLASS} p-4 sm:p-5 transition-transform duration-300 hover:-translate-y-0.5 min-w-0`;

const LiquidSpecularSheen: React.FC = () => (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-br from-white/55 via-transparent to-indigo-50/25 dark:from-white/[0.05] dark:via-transparent dark:to-indigo-400/[0.05] hc-dark:hidden hc-amber:hidden hc-light:hidden"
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
  const [selectedLeaveYear, setSelectedLeaveYear] = useState<number>(() => new Date().getFullYear());
  const [selectedLeaveCategoryId, setSelectedLeaveCategoryId] = useState<string | null>(null);
  const [leaveDetailFilter, setLeaveDetailFilter] = useState<'all' | 'full' | 'half'>('all');
  const [leaveDetailSort, setLeaveDetailSort] = useState<'desc' | 'asc'>('desc');

  useEffect(() => {
    if (!selectedLeaveCategoryId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedLeaveCategoryId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedLeaveCategoryId]);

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

  const isCarryOverLeaveRole = useMemo(
    () => isCarryOverRole(matchedRole, userProfile?.roleName || userProfile?.designation),
    [matchedRole, userProfile?.roleName, userProfile?.designation]
  );

  const leaveResetOptions = useMemo(
    () => ({
      ...(userProfile?.leaveBalanceResetDate
        ? {
            resetDate: userProfile.leaveBalanceResetDate,
            resetAt: userProfile.leaveBalanceResetAt,
          }
        : {}),
      carryOverAcrossYears: isCarryOverLeaveRole,
    }),
    [userProfile?.leaveBalanceResetDate, userProfile?.leaveBalanceResetAt, isCarryOverLeaveRole]
  );

  const isLeaveResetActiveForSelectedYear = Boolean(
    leaveResetOptions.resetDate &&
      (isCarryOverLeaveRole
        ? selectedLeaveYear >= Number(leaveResetOptions.resetDate.slice(0, 4))
        : Number(leaveResetOptions.resetDate.slice(0, 4)) === selectedLeaveYear)
  );

  // Annual Leave Balances for Current Year (working-day-only, clamped >= 0, A-Z)
  const leaveBalances = useMemo(
    () =>
      computeUserLeaveBalances(
        userClaims,
        leaveCategories,
        currentYear,
        undefined,
        matchedRole,
        holidayDateSet,
        leaveResetOptions
      ),
    [userClaims, leaveCategories, currentYear, matchedRole, holidayDateSet, leaveResetOptions]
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

  const availableLeaveYears = useMemo(() => {
    const yearSet = new Set<number>([currentYear]);
    userClaims.forEach((c) => {
      if (c && c.status !== 'rejected' && typeof c.year === 'number' && Number.isFinite(c.year)) {
        yearSet.add(c.year);
      }
    });
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [userClaims, currentYear]);

  const leaveCategoryMap = useMemo(() => {
    const m = new Map<string, LeaveCategory>();
    leaveCategories.forEach((cat) => m.set(cat.id, cat));
    return m;
  }, [leaveCategories]);

  const displayedLeaveBalances = useMemo(
    () =>
      selectedLeaveYear === currentYear
        ? leaveBalances
        : computeUserLeaveBalances(
            userClaims,
            leaveCategories,
            selectedLeaveYear,
            undefined,
            matchedRole,
            holidayDateSet,
            leaveResetOptions
          ),
    [selectedLeaveYear, currentYear, leaveBalances, userClaims, leaveCategories, matchedRole, holidayDateSet, leaveResetOptions]
  );

  const usedLeaveEntriesByCategory = useMemo(() => {
    const allEntries = getUserUsedLeaveEntries(
      userClaims,
      leaveCategories,
      selectedLeaveYear,
      holidayDateSet,
      leaveResetOptions
    );
    const grouped = new Map<string, UsedLeaveDetailEntry[]>();
    allEntries.forEach((entry) => {
      const list = grouped.get(entry.categoryId) || [];
      list.push(entry);
      grouped.set(entry.categoryId, list);
    });
    return grouped;
  }, [userClaims, leaveCategories, selectedLeaveYear, holidayDateSet]);

  const defaultWorkReasonSet = useMemo(() => {
    const values = [
      userProfile?.defaultWeekdayReason,
      userProfile?.defaultSaturdayReason,
      userProfile?.defaultHolidayReason,
      settings.defaultWeekdayReason,
      settings.defaultSaturdayReason,
      settings.defaultHolidayReason,
      'Saturday Duty',
      "Saturday Duty (Day's Pay)",
      'Sunday',
      'Holiday',
      'Public Holiday',
    ];
    const s = new Set<string>();
    values.forEach((v) => {
      const clean = (v || '').trim().toLowerCase();
      if (clean) s.add(clean);
    });
    return s;
  }, [
    userProfile?.defaultWeekdayReason,
    userProfile?.defaultSaturdayReason,
    userProfile?.defaultHolidayReason,
    settings.defaultWeekdayReason,
    settings.defaultSaturdayReason,
    settings.defaultHolidayReason,
  ]);

  const selectedLeaveBalance = useMemo(
    () =>
      selectedLeaveCategoryId
        ? displayedLeaveBalances.find((b) => b.categoryId === selectedLeaveCategoryId) || null
        : null,
    [selectedLeaveCategoryId, displayedLeaveBalances]
  );

  const selectedLeaveCategoryMeta = useMemo(
    () => (selectedLeaveCategoryId ? leaveCategoryMap.get(selectedLeaveCategoryId) || null : null),
    [selectedLeaveCategoryId, leaveCategoryMap]
  );

  const selectedLeaveEntries = useMemo(() => {
    if (!selectedLeaveCategoryId) return [];
    const base = usedLeaveEntriesByCategory.get(selectedLeaveCategoryId) || [];
    const filtered =
      leaveDetailFilter === 'full'
        ? base.filter((e) => e.kind === 'full')
        : leaveDetailFilter === 'half'
        ? base.filter((e) => e.kind !== 'full')
        : base;
    return [...filtered].sort((a, b) =>
      leaveDetailSort === 'desc' ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)
    );
  }, [selectedLeaveCategoryId, usedLeaveEntriesByCategory, leaveDetailFilter, leaveDetailSort]);

  const openLeaveCategoryDetail = (categoryId: string) => {
    setLeaveDetailFilter('all');
    setLeaveDetailSort('desc');
    setSelectedLeaveCategoryId(categoryId);
  };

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
  const designationLabel = formatUserDesignationDisplay(userProfile, roleRates, matchedRole?.name || 'Team Member');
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

          {/* Island 11: Leave Categories — Separate Card View */}
          <section className="space-y-3.5">
            <div className={LIQUID_ISLAND_CLASS}>
              <LiquidSpecularSheen />
              <div className="relative z-10 px-4 sm:px-5 py-4 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                    Leave Categories &amp; Balances &mdash; {selectedLeaveYear}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Working days only &bull; Select any category card to view used leave dates &amp; details
                    {isCarryOverLeaveRole && (
                      <>
                        {' '}
                        &bull;{' '}
                        <span className="font-semibold text-indigo-700 dark:text-indigo-300 hc-amber:text-amber-300">
                          No Jan 1 reset (carries over across years until role changes)
                        </span>
                      </>
                    )}
                    {isLeaveResetActiveForSelectedYear && leaveResetOptions.resetDate && (
                      <>
                        {' '}
                        &bull; Balance reset on{' '}
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                          {leaveResetOptions.resetDate}
                        </span>{' '}
                        (role change; past leaves kept in history)
                      </>
                    )}
                  </p>
                </div>

                {availableLeaveYears.length > 1 && (
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/60 dark:bg-white/10 hc-dark:bg-black hc-dark:border hc-dark:border-white hc-amber:bg-black hc-amber:border hc-amber:border-amber-400 hc-light:bg-slate-100 hc-light:border hc-light:border-black">
                    {availableLeaveYears.slice(0, 4).map((yr) => {
                      const active = yr === selectedLeaveYear;
                      return (
                        <button
                          key={yr}
                          type="button"
                          onClick={() => setSelectedLeaveYear(yr)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold tabular-nums transition cursor-pointer ${
                            active
                              ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-xs hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {yr}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {displayedLeaveBalances.length === 0 ? (
              <div className={`${LIQUID_ISLAND_CLASS} p-8 text-center`}>
                <LiquidSpecularSheen />
                <div className="relative z-10 space-y-2">
                  <CalendarOff className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    No leave categories configured yet.
                  </p>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                {displayedLeaveBalances.map((item) => {
                  const catMeta = leaveCategoryMap.get(item.categoryId);
                  const catEntries = usedLeaveEntriesByCategory.get(item.categoryId) || [];
                  const fullCount = catEntries.filter((e) => e.kind === 'full').length;
                  const halfCount = catEntries.filter((e) => e.kind !== 'full').length;
                  const latestEntry = catEntries[0] || null;
                  const latestBadge = latestEntry ? parseLeaveDateBadge(latestEntry.date) : null;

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

                  const iconWrapClass = item.isUnlimited
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/60'
                    : isEmpty
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                    : isLow
                    ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60'
                    : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60';

                  const balanceTextClass = item.isUnlimited
                    ? 'text-indigo-700 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black'
                    : isEmpty
                    ? 'text-slate-500 dark:text-slate-400'
                    : isLow
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400';

                  const barFillClass = isEmpty
                    ? 'fill-slate-400 dark:fill-slate-500'
                    : isLow
                    ? 'fill-amber-500'
                    : 'fill-emerald-500';

                  const breakdownParts: string[] = [];
                  if (fullCount > 0) breakdownParts.push(`${fullCount} full`);
                  if (halfCount > 0) breakdownParts.push(`${halfCount} half`);
                  const breakdownText =
                    breakdownParts.length > 0 ? breakdownParts.join(' • ') : 'No leaves used';

                  return (
                    <button
                      key={item.categoryId}
                      type="button"
                      onClick={() => openLeaveCategoryDetail(item.categoryId)}
                      className={`${LIQUID_ISLAND_CLASS} group text-left w-full p-4 sm:p-5 flex flex-col justify-between gap-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-300/90 dark:hover:border-indigo-500/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer`}
                      aria-label={`View used ${item.categoryName} details for ${selectedLeaveYear}`}
                    >
                      <LiquidSpecularSheen />

                      {/* Top: Icon + Name + Description + Chevron */}
                      <div className="relative z-10 flex items-start justify-between gap-3 w-full">
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 hc-dark:bg-black hc-dark:border-white hc-dark:text-white hc-amber:bg-black hc-amber:border-amber-400 hc-amber:text-amber-300 hc-light:bg-white hc-light:border-black hc-light:text-black ${iconWrapClass}`}
                          >
                            <CalendarOff className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h3 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 truncate">
                                {item.categoryName}
                              </h3>
                              {item.isRoleCustom && (
                                <span className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/70 px-1.5 py-0.5 rounded-md">
                                  Role quota
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2 leading-snug">
                              {catMeta?.description ||
                                (item.isUnlimited
                                  ? 'No annual cap on approved working-day requests'
                                  : 'Annual working-day leave entitlement')}
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-indigo-600 dark:group-hover:text-indigo-300 group-hover:translate-x-0.5 transition shrink-0 mt-1" />
                      </div>

                      {/* Middle: Remaining Headline + Progress */}
                      <div className="relative z-10 space-y-2 w-full">
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex items-baseline gap-1.5 min-w-0">
                            {item.isUnlimited ? (
                              <span className={`text-lg sm:text-xl font-bold tracking-tight ${balanceTextClass}`}>
                                Unlimited
                              </span>
                            ) : (
                              <>
                                <span className={`font-mono text-2xl font-bold tabular-nums leading-none ${balanceTextClass}`}>
                                  {formatLeaveDays(safeBalance ?? 0)}
                                </span>
                                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                  {(safeBalance ?? 0) === 1 ? 'day left' : 'days left'}
                                </span>
                              </>
                            )}
                          </div>
                          <span className="text-[11px] font-mono font-semibold tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                            {item.isUnlimited
                              ? `${catEntries.length} ${catEntries.length === 1 ? 'record' : 'records'}`
                              : `${pct}% used`}
                          </span>
                        </div>

                        {!item.isUnlimited && item.totalAllowed !== null && item.totalAllowed > 0 && (
                          <svg
                            viewBox="0 0 100 6"
                            preserveAspectRatio="none"
                            className="w-full h-1.5 rounded-full overflow-hidden block"
                            aria-hidden="true"
                          >
                            <rect
                              x="0"
                              y="0"
                              width="100"
                              height="6"
                              className="fill-slate-200/80 dark:fill-white/10 hc-dark:fill-white/25 hc-amber:fill-amber-400/25 hc-light:fill-slate-300"
                            />
                            {pct > 0 && (
                              <rect x="0" y="0" width={pct} height="6" rx="3" className={barFillClass} />
                            )}
                          </svg>
                        )}
                      </div>

                      {/* Stats Strip: Allowed / Used / Balance */}
                      <div className="relative z-10 grid grid-cols-3 gap-2 p-2.5 rounded-2xl bg-slate-100/70 dark:bg-white/[0.04] border border-slate-200/60 dark:border-white/10 hc-dark:bg-black hc-dark:border-white/40 hc-amber:bg-black hc-amber:border-amber-400/40 hc-light:bg-slate-50 hc-light:border-black/40 w-full">
                        <div className="min-w-0">
                          <span className="block text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                            Allowed
                          </span>
                          <span className="block mt-0.5 font-mono text-xs font-bold text-slate-800 dark:text-slate-100 tabular-nums truncate">
                            {item.isUnlimited ? '∞' : `${formatLeaveDays(item.totalAllowed ?? 0)} d`}
                          </span>
                        </div>
                        <div className="min-w-0 border-x border-slate-200/70 dark:border-white/10 px-2">
                          <span className="block text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                            Used
                          </span>
                          <span className="block mt-0.5 font-mono text-xs font-bold text-rose-700 dark:text-rose-300 tabular-nums truncate">
                            {formatLeaveDays(item.used)} d
                          </span>
                        </div>
                        <div className="min-w-0 text-right">
                          <span className="block text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                            Balance
                          </span>
                          <span className={`block mt-0.5 font-mono text-xs font-bold tabular-nums truncate ${balanceTextClass}`}>
                            {item.isUnlimited ? '∞' : `${formatLeaveDays(safeBalance ?? 0)} d`}
                          </span>
                        </div>
                      </div>

                      {/* Bottom Footer: Breakdown + Latest Date + View cue */}
                      <div className="relative z-10 flex items-center justify-between gap-2 pt-0.5 text-[11px] w-full">
                        <span className="text-slate-500 dark:text-slate-400 truncate">
                          {breakdownText}
                          {latestBadge ? ` • Last: ${latestBadge.shortLabel}` : ''}
                        </span>
                        <span className="font-semibold text-indigo-600 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black shrink-0 group-hover:underline">
                          {catEntries.length > 0 ? 'View leaves' : 'Details'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Used Leave Details Modal */}
      {selectedLeaveBalance && (() => {
        const allCatEntries = usedLeaveEntriesByCategory.get(selectedLeaveBalance.categoryId) || [];
        const fullEntriesCount = allCatEntries.filter((e) => e.kind === 'full').length;
        const halfEntriesCount = allCatEntries.filter((e) => e.kind !== 'full').length;
        const safeBal =
          selectedLeaveBalance.balance === null ? null : Math.max(0, selectedLeaveBalance.balance);
        const modalPct =
          !selectedLeaveBalance.isUnlimited &&
          selectedLeaveBalance.totalAllowed &&
          selectedLeaveBalance.totalAllowed > 0
            ? Math.min(100, Math.round((selectedLeaveBalance.used / selectedLeaveBalance.totalAllowed) * 100))
            : 0;
        const isModalEmpty = !selectedLeaveBalance.isUnlimited && safeBal !== null && safeBal <= 0;
        const isModalLow =
          !selectedLeaveBalance.isUnlimited && safeBal !== null && safeBal > 0 && safeBal <= 2;

        return (
          <div
            className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center p-3 sm:p-5 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs animate-fade-in"
            onClick={() => setSelectedLeaveCategoryId(null)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="leave-detail-modal-title"
          >
            <div
              className="w-full max-w-2xl modal-panel-safe bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white rounded-3xl shadow-2xl border border-slate-200/80 dark:border-white/15 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden flex flex-col max-h-[90dvh]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-5 py-4 border-b border-slate-200/70 dark:border-white/10 hc-dark:border-white/30 hc-amber:border-amber-400/30 flex items-start justify-between gap-3 shrink-0">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/70 text-indigo-600 dark:text-indigo-300 hc-dark:bg-black hc-dark:border-white hc-dark:text-white hc-amber:bg-black hc-amber:border-amber-400 hc-amber:text-amber-300 hc-light:bg-white hc-light:border-black hc-light:text-black flex items-center justify-center shrink-0">
                    <CalendarOff className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3
                        id="leave-detail-modal-title"
                        className="text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 truncate"
                      >
                        {selectedLeaveBalance.categoryName}
                      </h3>
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 tabular-nums">
                        {selectedLeaveYear}
                      </span>
                      {selectedLeaveBalance.isRoleCustom && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                          Role Custom Quota
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {selectedLeaveCategoryMeta?.description ||
                        'Used leave entries across submitted and draft claim sheets (working days only).'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedLeaveCategoryId(null)}
                  className="p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer shrink-0"
                  aria-label="Close leave details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Summary Metrics */}
              <div className="px-5 py-4 bg-slate-50/80 dark:bg-white/[0.03] border-b border-slate-200/70 dark:border-white/10 hc-dark:bg-black hc-amber:bg-black hc-light:bg-slate-50 space-y-3 shrink-0">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200/70 dark:border-white/10 hc-dark:bg-black hc-dark:border-white/50 hc-amber:bg-black hc-amber:border-amber-400/50 hc-light:border-black/50">
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400 block">
                      Allowed
                    </span>
                    <span className="font-mono text-sm sm:text-base font-bold text-slate-900 dark:text-white tabular-nums mt-0.5 block">
                      {selectedLeaveBalance.isUnlimited
                        ? 'Unlimited'
                        : `${formatLeaveDays(selectedLeaveBalance.totalAllowed ?? 0)} d`}
                    </span>
                  </div>
                  <div className="p-3 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200/70 dark:border-white/10 hc-dark:bg-black hc-dark:border-white/50 hc-amber:bg-black hc-amber:border-amber-400/50 hc-light:border-black/50">
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400 block">
                      Used
                    </span>
                    <span className="font-mono text-sm sm:text-base font-bold text-rose-700 dark:text-rose-300 tabular-nums mt-0.5 block">
                      {formatLeaveDays(selectedLeaveBalance.used)} d
                    </span>
                  </div>
                  <div className="p-3 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200/70 dark:border-white/10 hc-dark:bg-black hc-dark:border-white/50 hc-amber:bg-black hc-amber:border-amber-400/50 hc-light:border-black/50">
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400 block">
                      Balance
                    </span>
                    <span
                      className={`font-mono text-sm sm:text-base font-bold tabular-nums mt-0.5 block ${
                        selectedLeaveBalance.isUnlimited
                          ? 'text-indigo-700 dark:text-indigo-300'
                          : isModalEmpty
                          ? 'text-slate-500 dark:text-slate-400'
                          : isModalLow
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {selectedLeaveBalance.isUnlimited
                        ? 'Unlimited'
                        : `${formatLeaveDays(safeBal ?? 0)} d`}
                    </span>
                  </div>
                  <div className="p-3 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200/70 dark:border-white/10 hc-dark:bg-black hc-dark:border-white/50 hc-amber:bg-black hc-amber:border-amber-400/50 hc-light:border-black/50">
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400 block">
                      Entries
                    </span>
                    <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 tabular-nums mt-0.5 block">
                      {allCatEntries.length === 0
                        ? '0'
                        : `${fullEntriesCount}F / ${halfEntriesCount}H`}
                    </span>
                  </div>
                </div>

                {!selectedLeaveBalance.isUnlimited &&
                  selectedLeaveBalance.totalAllowed !== null &&
                  selectedLeaveBalance.totalAllowed > 0 && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        <span>Quota utilization</span>
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {formatLeaveDays(selectedLeaveBalance.used)} /{' '}
                          {formatLeaveDays(selectedLeaveBalance.totalAllowed)} days ({modalPct}%)
                        </span>
                      </div>
                      <svg
                        viewBox="0 0 100 6"
                        preserveAspectRatio="none"
                        className="w-full h-2 rounded-full overflow-hidden block"
                        aria-hidden="true"
                      >
                        <rect
                          x="0"
                          y="0"
                          width="100"
                          height="6"
                          className="fill-slate-200 dark:fill-white/10"
                        />
                        {modalPct > 0 && (
                          <rect
                            x="0"
                            y="0"
                            width={modalPct}
                            height="6"
                            rx="3"
                            className={
                              isModalEmpty
                                ? 'fill-slate-400'
                                : isModalLow
                                ? 'fill-amber-500'
                                : 'fill-emerald-500'
                            }
                          />
                        )}
                      </svg>
                    </div>
                  )}
              </div>

              {/* Filter & Sort Controls (shown when there are entries) */}
              {allCatEntries.length > 0 && (
                <div className="px-5 py-2.5 border-b border-slate-200/60 dark:border-white/10 flex items-center justify-between gap-2 flex-wrap shrink-0 text-xs">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                      {selectedLeaveEntries.length}{' '}
                      {selectedLeaveEntries.length === 1 ? 'record' : 'records'}
                    </span>
                    {fullEntriesCount > 0 && halfEntriesCount > 0 && (
                      <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-white/10">
                        {(
                          [
                            { id: 'all', label: `All (${allCatEntries.length})` },
                            { id: 'full', label: `Full (${fullEntriesCount})` },
                            { id: 'half', label: `Half (${halfEntriesCount})` },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setLeaveDetailFilter(opt.id)}
                            className={`px-2 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                              leaveDetailFilter === opt.id
                                ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-xs'
                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setLeaveDetailSort((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/15 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer"
                  >
                    <ArrowUpDown className="w-3 h-3" />
                    <span>{leaveDetailSort === 'desc' ? 'Newest first' : 'Oldest first'}</span>
                  </button>
                </div>
              )}

              {/* Body: Used Leave Entries */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
                {selectedLeaveEntries.length === 0 ? (
                  <div className="py-10 px-4 text-center space-y-2.5">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/60 text-emerald-600 dark:text-emerald-300 flex items-center justify-center mx-auto">
                      <CalendarCheck2 className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      No {selectedLeaveBalance.categoryName} used in {selectedLeaveYear}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
                      Working-day full leaves and 0.5 half-day deductions recorded in your claim sheets will appear here with dates and full details.
                    </p>
                  </div>
                ) : (
                  selectedLeaveEntries.map((entry) => {
                    const badge = parseLeaveDateBadge(entry.date);
                    const statusBadge = getClaimStatusBadge(entry.claimStatus);
                    const isHalf = entry.kind !== 'full';
                    const cleanedNote = entry.note.trim();
                    const isAutoDefaultNote =
                      cleanedNote !== '' && defaultWorkReasonSet.has(cleanedNote.toLowerCase());
                    const visibleNote = isHalf
                      ? cleanedNote
                      : isAutoDefaultNote
                      ? ''
                      : cleanedNote;
                    const showRawLabel =
                      entry.rawLeaveType.toLowerCase() !== entry.categoryName.toLowerCase();

                    return (
                      <div
                        key={`${entry.date}-${entry.claimId}-${entry.kind}`}
                        className="p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] hc-dark:bg-black hc-dark:border-white/60 hc-amber:bg-black hc-amber:border-amber-400/60 hc-light:bg-white hc-light:border-black flex flex-col sm:flex-row sm:items-start gap-3"
                      >
                        {/* Date Tile */}
                        <div className="flex sm:flex-col items-center sm:justify-center gap-2 sm:gap-0.5 sm:w-14 sm:min-w-[3.5rem] px-3 py-1.5 sm:px-2 sm:py-2 rounded-xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-white/10 text-center shrink-0">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
                            {badge.monthShort}
                          </span>
                          <span className="font-mono text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-none tabular-nums">
                            {badge.dayNum}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            {entry.dayOfWeek}
                          </span>
                        </div>

                        {/* Details */}
                        <div className="flex-1 min-w-0 space-y-2">
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                                  {formatDisplayDate(entry.date)}
                                </span>
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                                    isHalf
                                      ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70'
                                      : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70'
                                  }`}
                                >
                                  {entry.kindLabel}
                                </span>
                                {showRawLabel && (
                                  <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                    ({entry.rawLeaveType})
                                  </span>
                                )}
                                {entry.isBeforeRoleReset && (
                                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 hc-amber:text-amber-300/80">
                                    &middot; Saved before role change (not deducted)
                                  </span>
                                )}
                              </div>

                              {entry.halfDayTrigger === 'quota_exceeded' && (
                                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 mt-0.5">
                                  Auto-deducted due to monthly Late / Early Departure limit exceeded
                                </p>
                              )}
                            </div>

                            <span
                              className={`font-mono text-xs font-bold tabular-nums px-2 py-0.5 rounded-lg border shrink-0 ${
                                entry.isBeforeRoleReset
                                  ? 'text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 line-through'
                                  : 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border-rose-200/80 dark:border-rose-800/60'
                              }`}
                              title={
                                entry.isBeforeRoleReset
                                  ? 'Kept in history from previous role; not deducted after balance reset'
                                  : undefined
                              }
                            >
                              -{formatLeaveDays(entry.deduction)} d
                            </span>
                          </div>

                          {/* Meta grid: claim sheet, times, status */}
                          <div className="flex items-center gap-x-3 gap-y-1.5 flex-wrap text-[11px] text-slate-600 dark:text-slate-300">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="font-medium">
                                {entry.claimMonth ? `${entry.claimMonth} ${entry.claimYear}` : `${entry.claimYear}`}
                              </span>
                            </span>

                            {entry.claimNumber && (
                              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                <FileText className="w-3 h-3 shrink-0" />
                                <span>{entry.claimNumber}</span>
                              </span>
                            )}

                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md border ${statusBadge.className}`}
                            >
                              {statusBadge.label}
                            </span>

                            <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                              {entry.claimType === 'OP' ? 'OP Sheet' : 'OT Sheet'}
                            </span>

                            {(entry.startTime || entry.endTime) && (
                              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-700 dark:text-slate-200">
                                <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>
                                  Worked {entry.startTime || '--:--'} &ndash; {entry.endTime || '--:--'}
                                </span>
                              </span>
                            )}
                          </div>

                          {/* Note / Reason */}
                          {visibleNote && (
                            <div className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200/70 dark:border-white/10 text-[11px] text-slate-700 dark:text-slate-200 flex items-start gap-1.5">
                              <MessageSquareText className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                              <span className="min-w-0 break-words">
                                <span className="font-semibold text-slate-500 dark:text-slate-400 mr-1">
                                  {isHalf ? 'Duty note:' : 'Leave note:'}
                                </span>
                                {visibleNote}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Footer */}
              <div className="px-5 py-3 border-t border-slate-200/70 dark:border-white/10 bg-slate-50/60 dark:bg-white/[0.02] flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Total deducted:{' '}
                  <strong className="font-mono text-slate-800 dark:text-slate-100 tabular-nums">
                    {formatLeaveDays(selectedLeaveBalance.used)}{' '}
                    {selectedLeaveBalance.used === 1 ? 'day' : 'days'}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedLeaveCategoryId(null)}
                  className="px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-xs font-semibold hover:opacity-90 transition cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

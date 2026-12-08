import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Calendar as CalendarIcon,
  Trash2,
  Edit2,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Search,
  X,
} from 'lucide-react';
import { CalendarGridSkeleton } from './Skeleton';
import {
  subscribeToHolidays,
  saveHoliday,
  deleteHoliday,
} from '../services/holidayService';
import {
  subscribeToHolidayCategories,
  resolveHolidayCategory,
  getHolidayColorTheme,
} from '../services/holidayCategoryService';
import { subscribeToCalendarSettings } from '../services/calendarSettingsService';
import { ClaimRecord, FirstDayOfWeek, Holiday, HolidayCategory, HolidayType, OvertimeRow } from '../types';
import { useAuth } from '../context/AuthContext';
import { recordAuditLog } from '../utils/auditLogger';
import { ConfirmationModal } from './ConfirmationModal';
import { MONTH_NAMES, DAYS_SHORT, formatMinutesToTime } from '../utils/timeCalculations';
import { subscribeToUserClaims, buildAuthoritativeDateMap } from '../services/leaveService';
import { ModernSelect } from './ModernSelect';
import { ModernDatePicker } from './ModernDatePicker';

type CalendarSubmissionKind = 'claimed' | 'attended_no_claim' | 'leave' | 'half_day' | null;

/**
 * Small crisp half-filled circle icon indicating 1st half (left filled)
 * vs 2nd half (right filled) leave session.
 */
const HalfDaySessionIcon: React.FC<{ session: 'first' | 'second'; className?: string }> = ({
  session,
  className = 'w-2.5 h-2.5 sm:w-3 sm:h-3',
}) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
    className={`shrink-0 ${className}`}
  >
    <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.75" />
    {session === 'first' ? (
      <path d="M8 1.5 A6.5 6.5 0 0 0 8 14.5 Z" fill="currentColor" />
    ) : (
      <path d="M8 1.5 A6.5 6.5 0 0 1 8 14.5 Z" fill="currentColor" />
    )}
  </svg>
);

function resolveCalendarSubmissionKind(
  submission: { claim: ClaimRecord; row: OvertimeRow; isClaimedRow: boolean } | null | undefined,
  isWorkingDay: boolean
): CalendarSubmissionKind {
  if (!submission) return null;
  const { claim, row } = submission;
  const mins = row.totalMinutes || 0;
  const isAttended =
    (row.totalWorkMinutes || 0) > 0 ||
    (Boolean(row.startTime?.trim()) && Boolean(row.endTime?.trim()));

  const isClaimableMin15 = (() => {
    if (row.isLeave || row.halfDaySession) return false;
    if (claim.claimType === 'OP') {
      const isLegacyOp =
        row.opAmount === undefined &&
        mins === 0 &&
        (row.daysPaymentAmount || 0) > 0;
      return mins >= 15 || isLegacyOp;
    }
    const specialHoursStr = (row.specialAssignmentHours || '').trim();
    const hasSpecialHours =
      specialHoursStr !== '' &&
      specialHoursStr !== '0' &&
      specialHoursStr !== '00:00';
    const hasQualifiedDaysPay =
      Boolean(row.isDaysPayment && (row.totalWorkMinutes || 0) >= 360) ||
      (row.daysPaymentAmount || 0) > 0;
    const hasHolidayOverrideWork =
      Boolean(row.isHolidayOverride && (row.totalWorkMinutes || 0) >= 15);
    return mins >= 15 || hasSpecialHours || hasQualifiedDaysPay || hasHolidayOverrideWork;
  })();

  if (isWorkingDay) {
    if (row.isLeave) return 'leave';
    if (row.halfDaySession === 'first' || row.halfDaySession === 'second') return 'half_day';
    if (isClaimableMin15) return 'claimed';
    if (isAttended) return 'attended_no_claim';
    return null;
  }

  // Non-working days (weekends / holidays)
  if (isClaimableMin15) return 'claimed';
  if (isAttended && !row.isLeave) return 'attended_no_claim';
  return null;
}

export const CalendarManager: React.FC = () => {
  const { currentUser, userProfile, isSuperAdmin } = useAuth();
  const isOpUser = userProfile?.claimType === 'OP';
  // Only Super Admins may create, update, or delete calendar entries
  const canEditCalendar = isSuperAdmin;

  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [categories, setCategories] = useState<HolidayCategory[]>([]);
  const [firstDayOfWeek, setFirstDayOfWeek] = useState<FirstDayOfWeek>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Separated Month & Year State
  const now = useMemo(() => new Date(), []);
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth()); // 0-indexed

  // Holiday Search Bar + Dropdown State (under Marquee)
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isSearchDropdownOpen, setIsSearchDropdownOpen] = useState<boolean>(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Selected Day Details Modal
  const [inspectedDateStr, setInspectedDateStr] = useState<string | null>(null);

  // Super Admin Add / Edit Holiday Modal (opened from inspecting a day or editing a holiday card)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingHoliday, setEditingHoliday] = useState<Holiday | null>(null);
  const [formDate, setFormDate] = useState<string>('');
  const [formName, setFormName] = useState<string>('');
  const [formType, setFormType] = useState<HolidayType>('poya');
  const [formDescription, setFormDescription] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Super Admin Delete Confirmation Modal
  const [holidayToDelete, setHolidayToDelete] = useState<Holiday | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // User Past Submissions (all users see their own claim history overlaid on the calendar)
  const [userClaims, setUserClaims] = useState<ClaimRecord[]>([]);

  // Subscribe to holidays, dynamic categories & calendar display settings
  useEffect(() => {
    setLoading(true);
    const unsubHolidays = subscribeToHolidays((list) => {
      setHolidays(list);
      setLoading(false);
    });
    const unsubCategories = subscribeToHolidayCategories((cats) => {
      setCategories(cats);
    });
    const unsubCalSettings = subscribeToCalendarSettings((cfg) => {
      setFirstDayOfWeek(cfg.firstDayOfWeek);
    });
    return () => {
      unsubHolidays();
      unsubCategories();
      unsubCalSettings();
    };
  }, []);

  useEffect(() => {
    return subscribeToUserClaims(
      currentUser?.uid,
      userProfile?.employeeNumber || userProfile?.pfNumber,
      setUserClaims
    );
  }, [currentUser?.uid, userProfile?.employeeNumber, userProfile?.pfNumber]);

  const submissionByDateMap = useMemo(() => {
    return buildAuthoritativeDateMap(userClaims);
  }, [userClaims]);

  // Close search dropdown cleanly on outside click or Escape
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setIsSearchDropdownOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSearchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  // Available Year Options (dynamic range anchored around current year & dataset years)
  const yearOptions = useMemo(() => {
    const currentYear = now.getFullYear();
    const yearsSet = new Set<number>();
    for (let y = currentYear - 4; y <= currentYear + 5; y++) {
      yearsSet.add(y);
    }
    holidays.forEach((h) => {
      const y = Number(h.date?.slice(0, 4));
      if (y >= 2000 && y <= 2100) yearsSet.add(y);
    });
    yearsSet.add(selectedYear);
    return Array.from(yearsSet).sort((a, b) => a - b);
  }, [holidays, selectedYear, now]);

  // Holiday Search Dropdown Matches (scoped to selectedYear, or cross-year fallback if user queries across years)
  const searchDropdownResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const inSelectedYear = holidays.filter((h) => h.date.startsWith(`${selectedYear}-`));

    const matchesQuery = (h: Holiday) => {
      if (!q) return true;
      const cat = resolveHolidayCategory(h, categories);
      return (
        h.name.toLowerCase().includes(q) ||
        h.date.includes(q) ||
        cat.name.toLowerCase().includes(q) ||
        (h.description || '').toLowerCase().includes(q)
      );
    };

    const yearMatches = inSelectedYear.filter(matchesQuery);
    const otherYearMatches = q
      ? holidays
          .filter((h) => !h.date.startsWith(`${selectedYear}-`) && matchesQuery(h))
          .slice(0, 8)
      : [];

    return { yearMatches, otherYearMatches };
  }, [holidays, categories, selectedYear, searchQuery]);

  // Month Holidays Overview
  const monthHolidays = useMemo(() => {
    const prefix = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}`;
    return holidays.filter((h) => h.date.startsWith(prefix));
  }, [holidays, selectedYear, selectedMonth]);

  // Dynamic Week Column Order based on First Day of Week setting
  const orderedWeekdays = useMemo(() => {
    return Array.from({ length: 7 }, (_, colIndex) => {
      const dayIndex = (firstDayOfWeek + colIndex) % 7;
      return {
        dayIndex,
        label: DAYS_SHORT[dayIndex],
        isSunday: dayIndex === 0,
        isSaturday: dayIndex === 6,
      };
    });
  }, [firstDayOfWeek]);

  // Days Grid Computation
  const calendarDays = useMemo(() => {
    const totalDays = new Date(selectedYear, selectedMonth + 1, 0).getDate();
    const firstDayActual = new Date(selectedYear, selectedMonth, 1).getDay(); // 0 = Sun
    const leadingBlankCount = (firstDayActual - firstDayOfWeek + 7) % 7;
    const totalGridCells = Math.ceil((leadingBlankCount + totalDays) / 7) * 7;
    const trailingBlankCount = totalGridCells - (leadingBlankCount + totalDays);

    const leadingBlanks = Array.from({ length: leadingBlankCount }, (_, i) => {
      const dayIndex = (firstDayOfWeek + i) % 7;
      return {
        dayIndex,
        isSunday: dayIndex === 0,
        isSaturday: dayIndex === 6,
      };
    });

    const trailingBlanks = Array.from({ length: trailingBlankCount }, (_, i) => {
      const dayIndex = (firstDayOfWeek + leadingBlankCount + totalDays + i) % 7;
      return {
        dayIndex,
        isSunday: dayIndex === 0,
        isSaturday: dayIndex === 6,
      };
    });

    const days: Array<{
      dayNum: number;
      dateStr: string;
      isSunday: boolean;
      isSaturday: boolean;
      holiday?: Holiday;
    }> = [];

    for (let d = 1; d <= totalDays; d++) {
      const dateStr = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dt = new Date(selectedYear, selectedMonth, d);
      const isSunday = dt.getDay() === 0;
      const isSaturday = dt.getDay() === 6;
      const holiday = holidays.find((h) => h.date === dateStr);

      days.push({
        dayNum: d,
        dateStr,
        isSunday,
        isSaturday,
        holiday,
      });
    }

    return {
      totalDays,
      leadingBlanks,
      trailingBlanks,
      days,
    };
  }, [selectedYear, selectedMonth, holidays, firstDayOfWeek]);

  // Inspected Day Details
  const inspectedDay = useMemo(() => {
    if (!inspectedDateStr) return null;
    const [y, m, d] = inspectedDateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const dayOfWeek = dt.getDay();
    const isSun = dayOfWeek === 0;
    const isSat = dayOfWeek === 6;
    const holiday = holidays.find((h) => h.date === inspectedDateStr);
    const category = holiday ? resolveHolidayCategory(holiday, categories) : null;
    const theme = category ? getHolidayColorTheme(category.color) : null;
    const isWorkingDay = !isSun && !isSat && !holiday;
    const submission = submissionByDateMap.get(inspectedDateStr) || null;

    const submissionKind = resolveCalendarSubmissionKind(submission, isWorkingDay);

    return {
      dateStr: inspectedDateStr,
      dayNum: d,
      monthName: MONTH_NAMES[m - 1],
      year: y,
      dayName: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayOfWeek],
      isSun,
      isSat,
      isWorkingDay,
      holiday,
      category,
      theme,
      submission: submission as { claim: ClaimRecord; row: OvertimeRow; isClaimedRow: boolean } | null,
      submissionKind,
    };
  }, [inspectedDateStr, holidays, categories, submissionByDateMap]);

  // Super Admin Modals
  const openAddModal = (initialDate?: string) => {
    if (!canEditCalendar) return;
    setEditingHoliday(null);
    setFormDate(initialDate || `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-01`);
    setFormName('');
    setFormType(categories[0]?.id || 'poya');
    setFormDescription('');
    setActionError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (h: Holiday) => {
    if (!canEditCalendar) return;
    const resolved = resolveHolidayCategory(h, categories);
    setEditingHoliday(h);
    setFormDate(h.date);
    setFormName(h.name);
    setFormType(resolved.id);
    setFormDescription(h.description || '');
    setActionError(null);
    setIsModalOpen(true);
  };

  const handleSaveHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !canEditCalendar) return;
    if (!formDate || !formName.trim()) {
      setActionError('Please provide both holiday date and name.');
      return;
    }

    const cleanName = formName.trim().toLowerCase();
    const isDuplicate = holidays.some(
      (h) => h.id !== editingHoliday?.id && h.date === formDate && h.name.trim().toLowerCase() === cleanName
    );
    if (isDuplicate) {
      setActionError(`A holiday named "${formName.trim()}" on ${formDate} already exists.`);
      return;
    }

    setIsSubmitting(true);
    setActionError(null);
    try {
      const saved = await saveHoliday({
        id: editingHoliday?.id,
        date: formDate,
        name: formName.trim(),
        type: formType,
        description: formDescription.trim(),
      });

      await recordAuditLog({
        action: editingHoliday ? 'HOLIDAY_UPDATE' : 'HOLIDAY_ADD',
        actionLabel: editingHoliday ? 'Updated Calendar Holiday / Event' : 'Added Custom Calendar Holiday',
        targetType: 'holiday',
        targetId: saved.id,
        targetDescription: `${saved.name} (${saved.date})`,
        beforeState: editingHoliday || undefined,
        afterState: saved,
        details: { type: saved.type, date: saved.date },
      });

      setIsModalOpen(false);
      setActionSuccess(`Holiday "${formName.trim()}" saved successfully.`);
      setTimeout(() => setActionSuccess(null), 3500);
    } catch (err: any) {
      setActionError(err.message || 'Failed to save holiday.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!canEditCalendar || !holidayToDelete || isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteHoliday(holidayToDelete.id);
      await recordAuditLog({
        action: 'HOLIDAY_DELETE',
        actionLabel: 'Deleted Calendar Holiday Entry',
        targetType: 'holiday',
        targetId: holidayToDelete.id,
        targetDescription: `${holidayToDelete.name} (${holidayToDelete.date})`,
        beforeState: holidayToDelete,
      });

      setIsDeleteModalOpen(false);
      setInspectedDateStr(null);
      setActionSuccess(`Holiday "${holidayToDelete.name}" deleted.`);
      setTimeout(() => setActionSuccess(null), 3000);
    } catch (err: any) {
      setActionError(err.message || 'Failed to delete holiday.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSelectSearchHoliday = (h: Holiday) => {
    const [yStr, mStr] = h.date.split('-');
    const y = Number(yStr);
    const m = Number(mStr) - 1;
    if (!Number.isNaN(y) && !Number.isNaN(m)) {
      setSelectedYear(y);
      setSelectedMonth(m);
    }
    setSearchQuery(h.name);
    setIsSearchDropdownOpen(false);
    setInspectedDateStr(h.date);
  };

  const handlePrevMonth = () => {
    if (selectedMonth === 0) {
      setSelectedMonth(11);
      setSelectedYear((y) => y - 1);
    } else {
      setSelectedMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 11) {
      setSelectedMonth(0);
      setSelectedYear((y) => y + 1);
    } else {
      setSelectedMonth((m) => m + 1);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 pb-8 w-full">
      {/* Top Panel: Integrated Calendar Heading + Infinite One-Line Marquee Keys + Holiday Search Bar with Dropdown & Year Changer */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-6 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black space-y-4">
        {/* Heading only — no buttons, month changer, today, import, or add holiday */}
        <div className="flex items-center gap-3 pb-3 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/25 hc-light:border-black">
          <div className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl bg-indigo-600 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-white shrink-0">
            <CalendarIcon className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black tracking-tight truncate">
              Integrated Calendar
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 hc-dark:text-white/80 hc-amber:text-amber-300/90 hc-light:text-black mt-0.5 truncate">
              Official Poya, Bank, Mercantile and statutory holidays overview.
            </p>
          </div>
        </div>

        {/* One-Line Key Details with Infinite Marquee Animation */}
        <div
          className="marquee-container relative w-full overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800 hc-dark:border-white/50 hc-amber:border-amber-400/50 hc-light:border-black bg-slate-50/70 dark:bg-slate-950/80 hc-dark:bg-black hc-amber:bg-black hc-light:bg-slate-100 py-2.5"
          aria-label="Holiday category color key"
        >
          {/* Subtle edge fade masks */}
          <div className="pointer-events-none absolute inset-y-0 left-0 w-6 sm:w-10 bg-gradient-to-r from-slate-50 dark:from-slate-950 hc-dark:from-black hc-amber:from-black hc-light:from-slate-100 to-transparent z-10" />
          <div className="pointer-events-none absolute inset-y-0 right-0 w-6 sm:w-10 bg-gradient-to-l from-slate-50 dark:from-slate-950 hc-dark:from-black hc-amber:from-black hc-light:from-slate-100 to-transparent z-10" />

          <div className="animate-marquee-infinite items-center motion-reduce:flex-wrap motion-reduce:w-full motion-reduce:justify-center motion-reduce:gap-y-2">
            {[0, 1].map((loopIndex) => (
              <div
                key={`marquee-track-${loopIndex}`}
                aria-hidden={loopIndex === 1}
                className="flex items-center gap-6 sm:gap-8 pr-6 sm:pr-8 shrink-0 whitespace-nowrap"
              >
                {categories.map((cat) => {
                  const theme = getHolidayColorTheme(cat.color);
                  return (
                    <span
                      key={`${loopIndex}-${cat.id}`}
                      className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black"
                    >
                      <span className={`w-3 h-3 rounded-full shrink-0 ${theme.swatchClass}`} />
                      <span className={theme.textClass}>{cat.name}</span>
                    </span>
                  );
                })}
                <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-300 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black">
                  <span className="w-3 h-3 rounded-xs border-2 border-slate-900 dark:border-indigo-300 hc-dark:border-white hc-amber:border-amber-300 hc-light:border-black bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black shrink-0" />
                  <span>Today</span>
                </span>
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black">
                  <span className="w-3 h-3 rounded-xs bg-emerald-100 dark:bg-emerald-500/[0.22] border border-emerald-400 dark:border-emerald-400/60 shrink-0" />
                  <span>Claimed (&ge;15m)</span>
                </span>
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-yellow-800 dark:text-yellow-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black">
                  <span className="w-3 h-3 rounded-xs bg-yellow-100 dark:bg-yellow-400/[0.2] border border-yellow-400 dark:border-yellow-400/60 shrink-0" />
                  <span>Attended (&lt;15m)</span>
                </span>
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-red-800 dark:text-red-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black">
                  <span className="w-3 h-3 rounded-xs bg-red-100 dark:bg-red-500/[0.22] border border-red-400 dark:border-red-400/60 shrink-0" />
                  <span>Leave</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-800 dark:text-red-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black">
                  <span className="w-4 h-4 rounded-xs bg-red-100 dark:bg-red-500/[0.22] border border-red-400 dark:border-red-400/60 inline-flex items-center justify-center text-red-700 dark:text-red-100 shrink-0">
                    <HalfDaySessionIcon session="first" className="w-2.5 h-2.5" />
                  </span>
                  <span>1st Half</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-800 dark:text-red-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black">
                  <span className="w-4 h-4 rounded-xs bg-red-100 dark:bg-red-500/[0.22] border border-red-400 dark:border-red-400/60 inline-flex items-center justify-center text-red-700 dark:text-red-100 shrink-0">
                    <HalfDaySessionIcon session="second" className="w-2.5 h-2.5" />
                  </span>
                  <span>2nd Half</span>
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Search Bar with Dropdown & Year Changer directly under Marquee */}
        <div ref={searchContainerRef} className="relative w-full">
          <div className="flex items-center gap-2 w-full">
            {/* Year Changer inside Search Row */}
            <div className="shrink-0 w-[96px] sm:w-[112px]">
              <ModernSelect
                id="calendar-search-year"
                ariaLabel="Year"
                modalTitle="Select Calendar Year"
                searchable={false}
                icon={<CalendarIcon className="w-3.5 h-3.5" />}
                value={String(selectedYear)}
                onChange={(val) => {
                  setSelectedYear(Number(val));
                  setIsSearchDropdownOpen(true);
                }}
                triggerClassName="bg-slate-50 dark:bg-slate-950 font-bold tabular-nums"
                options={yearOptions.map((y) => ({
                  value: String(y),
                  label: String(y),
                }))}
              />
            </div>

            {/* Search Input + Dropdown Trigger */}
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 hc-light:text-black absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setIsSearchDropdownOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setIsSearchDropdownOpen(true);
                }}
                placeholder={`Search ${selectedYear} holidays by name, category, or date...`}
                aria-label="Search holidays"
                aria-expanded={isSearchDropdownOpen}
                className="w-full h-10 pl-10 pr-16 rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black text-xs sm:text-sm text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black placeholder-slate-400 focus:outline-hidden focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
              />
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setIsSearchDropdownOpen(true);
                    }}
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white hc-light:text-black rounded-md cursor-pointer"
                    title="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsSearchDropdownOpen((prev) => !prev)}
                  className="p-1.5 text-slate-500 dark:text-slate-400 hc-light:text-black hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
                  title="Toggle holiday list dropdown"
                >
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-150 ${
                      isSearchDropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>

          {/* Search Results Dropdown */}
          {isSearchDropdownOpen && (
            <div
              role="listbox"
              className="absolute left-0 right-0 mt-1.5 z-30 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black shadow-xl max-h-[min(18rem,45dvh)] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 hc-dark:divide-white/15 hc-amber:divide-amber-400/20 hc-light:divide-black/20"
            >
              <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black hc-light:bg-slate-100 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 hc-light:text-black sticky top-0 z-10 border-b border-slate-100 dark:border-slate-800 hc-light:border-black">
                <span>
                  Holidays in {selectedYear} ({searchDropdownResults.yearMatches.length})
                </span>
                <span className="hidden min-[400px]:inline text-[10px] text-slate-400 dark:text-slate-500 hc-amber:text-amber-300/80 hc-light:text-slate-700">
                  Select a holiday to jump to date
                </span>
              </div>

              {searchDropdownResults.yearMatches.length === 0 &&
              searchDropdownResults.otherYearMatches.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 hc-light:text-black">
                  No holidays found matching &ldquo;{searchQuery}&rdquo; in {selectedYear}.
                </div>
              ) : (
                <>
                  {searchDropdownResults.yearMatches.map((h) => {
                    const cat = resolveHolidayCategory(h, categories);
                    const theme = getHolidayColorTheme(cat.color);
                    return (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => handleSelectSearchHoliday(h)}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/80 hc-dark:hover:bg-white/10 hc-amber:hover:bg-amber-400/15 transition flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className={`w-2.5 h-2.5 rounded-xs shrink-0 ${theme.swatchClass}`} />
                          <div className="min-w-0">
                            <span className="block text-xs sm:text-sm font-semibold text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black truncate">
                              {h.name}
                            </span>
                            <span className={`block text-[11px] font-medium ${theme.textClass}`}>
                              {cat.name}
                            </span>
                          </div>
                        </div>
                        <span className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black tabular-nums shrink-0">
                          {h.date}
                        </span>
                      </button>
                    );
                  })}

                  {searchDropdownResults.otherYearMatches.length > 0 && (
                    <>
                      <div className="px-3.5 py-1.5 bg-slate-50 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-400 hc-light:text-black">
                        Matches in other years
                      </div>
                      {searchDropdownResults.otherYearMatches.map((h) => {
                        const cat = resolveHolidayCategory(h, categories);
                        const theme = getHolidayColorTheme(cat.color);
                        return (
                          <button
                            key={`other-${h.id}`}
                            type="button"
                            onClick={() => handleSelectSearchHoliday(h)}
                            className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/80 hc-dark:hover:bg-white/10 hc-amber:hover:bg-amber-400/15 transition flex items-center justify-between gap-3 cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className={`w-2.5 h-2.5 rounded-xs shrink-0 ${theme.swatchClass}`} />
                              <div className="min-w-0">
                                <span className="block text-xs sm:text-sm font-semibold text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black truncate">
                                  {h.name}
                                </span>
                                <span className={`block text-[11px] font-medium ${theme.textClass}`}>
                                  {cat.name}
                                </span>
                              </div>
                            </div>
                            <span className="text-[11px] font-mono font-semibold text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black tabular-nums shrink-0">
                              {h.date}
                            </span>
                          </button>
                        );
                      })}
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Action Feedback Banners */}
        {actionSuccess && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white border border-emerald-200 dark:border-emerald-800 hc-dark:border-emerald-400 hc-amber:border-amber-400 hc-light:border-black text-xs text-emerald-800 dark:text-emerald-200 hc-amber:text-amber-200 hc-light:text-black flex items-center gap-2 animate-fade-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-medium">{actionSuccess}</span>
          </div>
        )}
        {actionError && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white border border-rose-200 dark:border-rose-800 hc-dark:border-rose-400 hc-amber:border-amber-400 hc-light:border-black text-xs text-rose-800 dark:text-rose-200 hc-amber:text-amber-200 hc-light:text-black flex items-center gap-2 animate-fade-in">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span className="font-medium">{actionError}</span>
          </div>
        )}
      </div>

      {/* Responsive Split Content Area: Square Calendar Grid + Monthly Holidays List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
        {/* Main Calendar Card: Separated Year Changer + Month Changer & Responsive Square Date Grid */}
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-3.5 sm:p-6 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black w-full">
          {loading ? (
            <CalendarGridSkeleton />
          ) : (
            <div className="w-full max-w-[min(100%,42rem)] lg:max-w-[min(100%,68dvh)] mx-auto space-y-3.5 sm:space-y-5">
              {/* Separated Year Changer & Month Changer Header (always on one line) */}
              <div className="flex flex-row items-center justify-between gap-1.5 sm:gap-3 pb-3.5 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/25 hc-light:border-black">
                {/* Separated Year Changer */}
                <div className="flex items-center justify-between gap-0.5 sm:gap-1 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-slate-50 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white p-0.5 sm:p-1 min-h-[38px] sm:min-h-[40px] flex-[0.88] sm:flex-none min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedYear((y) => y - 1)}
                    className="p-1 sm:p-2 rounded-lg hover:bg-white dark:hover:bg-slate-800 hover:shadow-2xs text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black transition cursor-pointer shrink-0"
                    title="Previous Year"
                    aria-label="Previous Year"
                  >
                    <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>
                  <ModernSelect
                    size="xs"
                    ariaLabel="Select Year"
                    modalTitle="Select Year"
                    searchable={false}
                    value={String(selectedYear)}
                    onChange={(val) => setSelectedYear(Number(val))}
                    className="flex-1 min-w-0 sm:min-w-[78px]"
                    triggerClassName="border-transparent bg-transparent hover:border-slate-200 dark:hover:border-slate-700 font-bold tabular-nums px-1 sm:px-2"
                    options={yearOptions.map((y) => ({
                      value: String(y),
                      label: String(y),
                    }))}
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedYear((y) => y + 1)}
                    className="p-1 sm:p-2 rounded-lg hover:bg-white dark:hover:bg-slate-800 hover:shadow-2xs text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black transition cursor-pointer shrink-0"
                    title="Next Year"
                    aria-label="Next Year"
                  >
                    <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>
                </div>

                {/* Separated Month Changer */}
                <div className="flex items-center justify-between gap-0.5 sm:gap-1 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-slate-50 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white p-0.5 sm:p-1 min-h-[38px] sm:min-h-[40px] flex-[1.12] sm:flex-none min-w-0">
                  <button
                    type="button"
                    onClick={handlePrevMonth}
                    className="p-1 sm:p-2 rounded-lg hover:bg-white dark:hover:bg-slate-800 hover:shadow-2xs text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black transition cursor-pointer shrink-0"
                    title="Previous Month"
                    aria-label="Previous Month"
                  >
                    <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>
                  <ModernSelect
                    size="xs"
                    ariaLabel="Select Month"
                    modalTitle="Select Month"
                    searchable={false}
                    value={String(selectedMonth)}
                    onChange={(val) => setSelectedMonth(Number(val))}
                    className="flex-1 min-w-0 sm:min-w-[116px]"
                    triggerClassName="border-transparent bg-transparent hover:border-slate-200 dark:hover:border-slate-700 font-bold px-1 sm:px-2"
                    options={MONTH_NAMES.map((mName, idx) => ({
                      value: String(idx),
                      label: mName,
                    }))}
                  />
                  <button
                    type="button"
                    onClick={handleNextMonth}
                    className="p-1 sm:p-2 rounded-lg hover:bg-white dark:hover:bg-slate-800 hover:shadow-2xs text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black transition cursor-pointer shrink-0"
                    title="Next Month"
                    aria-label="Next Month"
                  >
                    <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>
                </div>
              </div>

              {/* Day of Week Headers */}
              <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center">
                {orderedWeekdays.map((col) => (
                  <div
                    key={col.label}
                    className={`py-1.5 sm:py-2 rounded-lg text-[9px] min-[380px]:text-[10px] sm:text-xs font-bold uppercase tracking-wider truncate border ${
                      col.isSunday
                        ? 'text-rose-700 dark:text-rose-300 hc-dark:text-rose-300 hc-amber:text-amber-300 hc-light:text-black bg-rose-50 dark:bg-rose-950/50 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white border-rose-200/80 dark:border-rose-800 hc-dark:border-rose-400 hc-amber:border-amber-400 hc-light:border-black'
                        : col.isSaturday
                        ? 'text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black bg-slate-100 dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black hc-light:bg-slate-200 border-slate-200/90 dark:border-slate-700 hc-dark:border-white/70 hc-amber:border-amber-400/70 hc-light:border-black'
                        : 'text-slate-500 dark:text-slate-400 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black bg-slate-50 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white border-slate-100 dark:border-slate-800 hc-dark:border-white/50 hc-amber:border-amber-400/50 hc-light:border-black'
                    }`}
                  >
                    {col.label}
                  </div>
                ))}
              </div>

              {/* Square Calendar Date Cells — soft tint red for Sunday column, soft tint grey for Saturday column */}
              <div className="grid grid-cols-7 gap-1 sm:gap-2">
                {calendarDays.leadingBlanks.map((blank, i) => (
                  <div
                    key={`leading-blank-${i}`}
                    aria-hidden="true"
                    className={`aspect-square w-full rounded-lg sm:rounded-xl border border-dashed ${
                      blank.isSunday
                        ? 'border-rose-200/70 dark:border-rose-900/60 hc-dark:border-rose-400/50 hc-amber:border-amber-400/40 hc-light:border-black/40 bg-rose-50/45 dark:bg-rose-950/20 hc-dark:bg-black hc-amber:bg-black'
                        : blank.isSaturday
                        ? 'border-slate-200/85 dark:border-slate-800 hc-dark:border-white/40 hc-amber:border-amber-400/40 hc-light:border-black/40 bg-slate-100/60 dark:bg-slate-800/40 hc-dark:bg-black hc-amber:bg-black'
                        : 'border-slate-200/70 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/30 hc-light:border-black/30 bg-slate-50/40 dark:bg-slate-900/40 hc-dark:bg-black hc-amber:bg-black'
                    }`}
                  />
                ))}

                {calendarDays.days.map((item) => {
                  const isToday =
                    now.getFullYear() === selectedYear &&
                    now.getMonth() === selectedMonth &&
                    now.getDate() === item.dayNum;

                  const holiday = item.holiday;
                  const resolvedCat = holiday ? resolveHolidayCategory(holiday, categories) : null;
                  const holidayTheme = resolvedCat ? getHolidayColorTheme(resolvedCat.color) : null;

                  // Evaluate Past Submission Status Coloring:
                  // - Claimable (>= 15 min) -> pale green
                  // - Attended only (< 15 min, no claim) -> pale yellow
                  // - Full Leave -> pale red
                  // - Half Day (1st / 2nd session) -> pale red + small first/second half icon
                  const isWorkingDay = !item.isSunday && !item.isSaturday && !holiday;
                  const subEntry = submissionByDateMap.get(item.dateStr);
                  const submissionKind = resolveCalendarSubmissionKind(subEntry, isWorkingDay);
                  const halfDaySession =
                    submissionKind === 'half_day' &&
                    (subEntry?.row.halfDaySession === 'first' || subEntry?.row.halfDaySession === 'second')
                      ? subEntry.row.halfDaySession
                      : null;
                  const isRedStatus = submissionKind === 'leave' || submissionKind === 'half_day';

                  const cellSurfaceClass =
                    submissionKind === 'claimed'
                      ? 'bg-emerald-100/90 dark:bg-emerald-500/[0.18] hc-dark:bg-emerald-950 hc-amber:bg-emerald-950/70 hc-light:bg-emerald-100 hover:bg-emerald-200/80 dark:hover:bg-emerald-500/[0.28]'
                      : submissionKind === 'attended_no_claim'
                      ? 'bg-yellow-100/90 dark:bg-yellow-400/[0.17] hc-dark:bg-yellow-950 hc-amber:bg-yellow-950/70 hc-light:bg-yellow-100 hover:bg-yellow-200/80 dark:hover:bg-yellow-400/[0.26]'
                      : isRedStatus
                      ? 'bg-red-100/90 dark:bg-red-500/[0.19] hc-dark:bg-red-950 hc-amber:bg-red-950/70 hc-light:bg-red-100 hover:bg-red-200/80 dark:hover:bg-red-500/[0.29]'
                      : item.isSunday
                      ? 'bg-rose-50/80 dark:bg-rose-500/[0.08] hc-dark:bg-black hc-amber:bg-black hc-light:bg-white hover:bg-rose-100/75 dark:hover:bg-rose-500/[0.15]'
                      : item.isSaturday
                      ? 'bg-slate-100/85 dark:bg-slate-800/70 hc-dark:bg-black hc-amber:bg-black hc-light:bg-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                      : 'bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white hover:bg-slate-50/60 dark:hover:bg-slate-800/70';

                  const cellBorderClass = isToday
                    ? 'border-2 border-slate-900 dark:border-indigo-300 dark:ring-1 dark:ring-indigo-400/35 hc-dark:border-white hc-dark:ring-0 hc-amber:border-amber-300 hc-amber:ring-0 hc-light:border-black shadow-2xs'
                    : submissionKind === 'claimed'
                    ? 'border border-emerald-300 dark:border-emerald-400/45 hc-dark:border-emerald-400 hc-amber:border-emerald-400 hc-light:border-emerald-800 hover:border-emerald-400 dark:hover:border-emerald-300/70'
                    : submissionKind === 'attended_no_claim'
                    ? 'border border-yellow-300 dark:border-yellow-400/45 hc-dark:border-yellow-400 hc-amber:border-yellow-400 hc-light:border-yellow-800 hover:border-yellow-400 dark:hover:border-yellow-300/70'
                    : isRedStatus
                    ? 'border border-red-300 dark:border-red-400/45 hc-dark:border-red-400 hc-amber:border-red-400 hc-light:border-red-800 hover:border-red-400 dark:hover:border-red-300/70'
                    : item.isSunday
                    ? 'border border-rose-200/90 dark:border-rose-400/25 hc-dark:border-rose-400 hc-amber:border-amber-400/80 hc-light:border-black hover:border-rose-300 dark:hover:border-rose-400/45'
                    : item.isSaturday
                    ? 'border border-slate-200/95 dark:border-slate-700/80 hc-dark:border-white/70 hc-amber:border-amber-400/70 hc-light:border-black hover:border-slate-300 dark:hover:border-slate-600'
                    : 'border border-slate-200 dark:border-slate-700/55 hc-dark:border-white/50 hc-amber:border-amber-400/50 hc-light:border-black hover:border-slate-400 dark:hover:border-slate-600';

                  const numberTextColorClass =
                    submissionKind === 'claimed'
                      ? 'text-emerald-950 dark:text-emerald-100 hc-light:text-black font-bold'
                      : submissionKind === 'attended_no_claim'
                      ? 'text-yellow-950 dark:text-yellow-100 hc-light:text-black font-bold'
                      : isRedStatus
                      ? 'text-red-950 dark:text-red-100 hc-light:text-black font-bold'
                      : isToday
                      ? item.isSunday
                        ? 'text-rose-900 dark:text-rose-200 hc-amber:text-amber-200 hc-light:text-black font-extrabold'
                        : 'text-slate-900 dark:text-indigo-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black font-extrabold'
                      : item.isSunday
                      ? 'text-rose-700 dark:text-rose-300 hc-dark:text-rose-300 hc-amber:text-amber-300 hc-light:text-black font-bold'
                      : item.isSaturday
                      ? 'text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black font-semibold'
                      : 'text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black font-semibold';

                  const submissionTooltip =
                    submissionKind === 'claimed'
                      ? `Claimed (${subEntry?.claim.claimNumber || 'Submission'})`
                      : submissionKind === 'attended_no_claim'
                      ? `Attended (${isOpUser ? 'No OP' : 'No OT'} < 15m)`
                      : submissionKind === 'half_day' && halfDaySession
                      ? `${halfDaySession === 'first' ? 'First Half Day' : 'Second Half Day'} • -0.5 ${subEntry?.row.halfDayLeaveType || 'Leave'} • No ${subEntry?.claim.claimType === 'OP' ? 'OP' : 'OT'} Claim`
                      : submissionKind === 'leave'
                      ? `Leave (${subEntry?.row.leaveType || 'Leave'})`
                      : null;

                  const titleText = [
                    holiday && resolvedCat ? `${holiday.name} (${resolvedCat.name})` : item.dateStr,
                    submissionTooltip,
                  ]
                    .filter(Boolean)
                    .join(' • ');

                  return (
                    <button
                      key={item.dateStr}
                      type="button"
                      onClick={() => setInspectedDateStr(item.dateStr)}
                      title={titleText}
                      aria-label={titleText}
                      className={`aspect-square w-full rounded-lg sm:rounded-xl flex items-center justify-center transition cursor-pointer relative focus:outline-hidden focus:ring-2 focus:ring-indigo-500 ${cellSurfaceClass} ${cellBorderClass}`}
                    >
                      {halfDaySession && (
                        <span
                          aria-hidden="true"
                          className="absolute top-0.5 right-0.5 sm:top-1 sm:right-1 inline-flex items-center gap-0.5 text-red-700 dark:text-red-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black pointer-events-none select-none"
                        >
                          <HalfDaySessionIcon
                            session={halfDaySession}
                            className="w-2.5 h-2.5 sm:w-3 sm:h-3"
                          />
                          <span className="hidden sm:inline text-[8px] md:text-[9px] font-extrabold leading-none tabular-nums">
                            {halfDaySession === 'first' ? '1' : '2'}
                          </span>
                        </span>
                      )}

                      {holidayTheme ? (
                        <span
                          className={`w-[78%] h-[78%] max-w-10 max-h-10 min-w-[20px] min-h-[20px] rounded-full flex items-center justify-center ${holidayTheme.swatchClass} text-white text-[11px] sm:text-sm md:text-base font-extrabold tabular-nums leading-none shadow-2xs select-none`}
                        >
                          {item.dayNum}
                        </span>
                      ) : (
                        <span
                          className={`tabular-nums leading-none select-none text-[11px] sm:text-sm md:text-base ${numberTextColorClass}`}
                        >
                          {item.dayNum}
                        </span>
                      )}
                    </button>
                  );
                })}

                {calendarDays.trailingBlanks.map((blank, i) => (
                  <div
                    key={`trailing-blank-${i}`}
                    aria-hidden="true"
                    className={`aspect-square w-full rounded-lg sm:rounded-xl border border-dashed ${
                      blank.isSunday
                        ? 'border-rose-200/70 dark:border-rose-900/60 hc-dark:border-rose-400/50 hc-amber:border-amber-400/40 hc-light:border-black/40 bg-rose-50/45 dark:bg-rose-950/20 hc-dark:bg-black hc-amber:bg-black'
                        : blank.isSaturday
                        ? 'border-slate-200/85 dark:border-slate-800 hc-dark:border-white/40 hc-amber:border-amber-400/40 hc-light:border-black/40 bg-slate-100/60 dark:bg-slate-800/40 hc-dark:bg-black hc-amber:bg-black'
                        : 'border-slate-200/70 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/30 hc-light:border-black/30 bg-slate-50/40 dark:bg-slate-900/40 hc-dark:bg-black hc-amber:bg-black'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Monthly Holidays List Overview */}
        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-6 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black w-full lg:max-h-[78dvh] lg:overflow-y-auto">
          <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/25 hc-light:border-black">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black">
                Holidays in {MONTH_NAMES[selectedMonth]} {selectedYear}
              </h2>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 hc-light:text-black tabular-nums">
                &bull; {monthHolidays.length} {monthHolidays.length === 1 ? 'holiday' : 'holidays'}
              </span>
            </div>
          </div>

          {monthHolidays.length === 0 ? (
            <div className="py-8 text-center text-slate-400 dark:text-slate-500 hc-amber:text-amber-300/80 hc-light:text-black text-xs">
              <CalendarIcon className="w-7 h-7 mx-auto text-slate-300 dark:text-slate-600 hc-light:text-black mb-2" />
              <p className="font-semibold text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black">
                No holidays registered in {MONTH_NAMES[selectedMonth]} {selectedYear}
              </p>
              <p className="text-[11px] text-slate-400 dark:text-slate-400 hc-amber:text-amber-300/80 hc-light:text-black mt-0.5">
                {canEditCalendar
                  ? 'Click any date square to register a holiday on that date.'
                  : `Saturdays and Sundays follow standard non-working day ${isOpUser ? 'out of pocket (1.5×)' : 'overtime'} calculation policies.`}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
              {monthHolidays.map((h) => {
                const [y, m, d] = h.date.split('-').map(Number);
                const dt = new Date(y, m - 1, d);
                const dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dt.getDay()];
                const cat = resolveHolidayCategory(h, categories);
                const theme = getHolidayColorTheme(cat.color);

                return (
                  <div
                    key={h.id}
                    className="p-3.5 sm:p-4 rounded-xl border border-slate-200 dark:border-slate-800 hc-dark:border-white/70 hc-amber:border-amber-400/70 hc-light:border-black bg-slate-50/50 dark:bg-slate-950/70 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white hover:border-slate-300 dark:hover:border-slate-700 transition flex flex-col justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-300 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black tabular-nums">
                          {h.date} &bull; {dayName}
                        </span>
                        <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${theme.textClass}`}>
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${theme.swatchClass}`} />
                          <span>{cat.name}</span>
                        </span>
                      </div>

                      <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black leading-snug pt-0.5">
                        {h.name}
                      </h3>

                      {h.description && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 hc-dark:text-white/80 hc-amber:text-amber-300/80 hc-light:text-black leading-relaxed">
                          {h.description}
                        </p>
                      )}
                    </div>

                    {canEditCalendar && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/25 hc-light:border-black/25 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(h)}
                          className="p-1.5 text-slate-400 dark:text-slate-400 hc-light:text-black hover:text-indigo-600 dark:hover:text-indigo-400 rounded transition cursor-pointer"
                          title="Edit Holiday"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHolidayToDelete(h);
                            setIsDeleteModalOpen(true);
                          }}
                          className="p-1.5 text-slate-400 dark:text-slate-400 hc-light:text-black hover:text-rose-600 dark:hover:text-rose-400 rounded transition cursor-pointer"
                          title="Delete Holiday"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Inspected Day Details Modal */}
      {inspectedDay && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 dark:bg-black/80 p-3 sm:p-4 backdrop-blur-xs">
          <div className="w-full max-w-md modal-panel-safe max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black animate-scale-in">
            <div className="flex items-start justify-between pb-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/30 hc-light:border-black">
              <div>
                <span className="text-[11px] uppercase font-bold tracking-wider text-slate-400 dark:text-slate-400 hc-amber:text-amber-300 hc-light:text-black block">
                  {inspectedDay.dayName}
                </span>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black">
                  {inspectedDay.monthName} {inspectedDay.dayNum}, {inspectedDay.year}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setInspectedDateStr(null)}
                className="text-slate-400 dark:text-slate-400 hc-light:text-black hover:text-slate-700 dark:hover:text-white p-1 cursor-pointer"
                aria-label="Close day details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-4 space-y-3 text-xs">
              {inspectedDay.holiday && inspectedDay.category && inspectedDay.theme ? (
                <div
                  className={`p-3.5 rounded-xl border ${inspectedDay.theme.borderClass} ${inspectedDay.theme.softBgClass} space-y-1.5`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-xs shrink-0 ${inspectedDay.theme.swatchClass}`} />
                    <span className={`text-[11px] uppercase font-bold tracking-wide ${inspectedDay.theme.softTextClass}`}>
                      {inspectedDay.category.name}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black">
                    {inspectedDay.holiday.name}
                  </h3>
                  {inspectedDay.holiday.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 hc-dark:text-white/90 hc-amber:text-amber-200/90 hc-light:text-black">
                      {inspectedDay.holiday.description}
                    </p>
                  )}
                </div>
              ) : inspectedDay.isSun ? (
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-slate-50 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black">
                  <span className="text-xs font-bold text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black block">
                    Weekly Non-Working Day (Sunday)
                  </span>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 hc-dark:text-white/85 hc-amber:text-amber-300/90 hc-light:text-black mt-1">
                    {isOpUser
                      ? 'Sunday shifts qualify for 1.5× Out of Pocket calculation (no manager approval required).'
                      : 'Sunday shifts qualify for Non-Working Day Payment & overtime calculation.'}
                  </p>
                </div>
              ) : inspectedDay.isSat ? (
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-slate-50 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black">
                  <span className="text-xs font-bold text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black block">
                    Saturday Duty &amp; {isOpUser ? 'Out of Pocket' : 'Overtime'}
                  </span>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 hc-dark:text-white/85 hc-amber:text-amber-300/90 hc-light:text-black mt-1">
                    {isOpUser ? 'Out of pocket' : 'Overtime'} calculation starts from 8:00 AM and is calculated in 15-minute increments.
                  </p>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-slate-50 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black">
                  <span className="text-xs font-bold text-slate-800 dark:text-white hc-amber:text-amber-200 hc-light:text-black block">
                    Standard Working Day
                  </span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 hc-dark:text-white/85 hc-amber:text-amber-300/90 hc-light:text-black mt-1">
                    General shift schedule ({userProfile?.shiftStartTime || '08:00'} - {userProfile?.shiftEndTime || '16:45'}). Weekday {isOpUser ? 'out of pocket applies 1 hour after shift end.' : 'overtime applies after shift end.'}
                  </p>
                </div>
              )}

              {/* Past Submission Summary on Inspected Date */}
              {inspectedDay.submission && (
                <div
                  className={`p-3.5 rounded-xl border space-y-2.5 ${
                    inspectedDay.submissionKind === 'claimed'
                      ? 'bg-emerald-50/90 dark:bg-emerald-500/[0.13] border-emerald-300 dark:border-emerald-400/40'
                      : inspectedDay.submissionKind === 'attended_no_claim'
                      ? 'bg-yellow-50/95 dark:bg-yellow-400/[0.13] border-yellow-300 dark:border-yellow-400/40'
                      : inspectedDay.submissionKind === 'leave' || inspectedDay.submissionKind === 'half_day'
                      ? 'bg-red-50/95 dark:bg-red-500/[0.14] border-red-300 dark:border-red-400/40'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        My Submission
                      </span>
                      <span className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300">
                        ({inspectedDay.submission.claim.claimNumber})
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                        inspectedDay.submissionKind === 'claimed'
                          ? 'bg-emerald-600 text-white'
                          : inspectedDay.submissionKind === 'attended_no_claim'
                          ? 'bg-yellow-600 text-white'
                          : inspectedDay.submissionKind === 'leave' || inspectedDay.submissionKind === 'half_day'
                          ? 'bg-red-600 text-white'
                          : 'bg-slate-600 text-white'
                      }`}
                    >
                      {inspectedDay.submissionKind === 'half_day' &&
                        (inspectedDay.submission.row.halfDaySession === 'first' ||
                          inspectedDay.submission.row.halfDaySession === 'second') && (
                          <HalfDaySessionIcon
                            session={inspectedDay.submission.row.halfDaySession}
                            className="w-3 h-3"
                          />
                        )}
                      {inspectedDay.submissionKind === 'claimed'
                        ? `Claimed • ${inspectedDay.submission.claim.status}`
                        : inspectedDay.submissionKind === 'attended_no_claim'
                        ? `Attended (<15m) • ${inspectedDay.submission.claim.status}`
                        : inspectedDay.submissionKind === 'half_day'
                        ? inspectedDay.submission.row.halfDaySession === 'first'
                          ? '1st Half Day'
                          : '2nd Half Day'
                        : inspectedDay.submissionKind === 'leave'
                        ? `On Leave • ${inspectedDay.submission.row.leaveType || 'Leave'}`
                        : inspectedDay.submission.claim.status}
                    </span>
                  </div>

                  {inspectedDay.submission.row.isLeave ? (
                    <div className="text-xs text-rose-900 dark:text-rose-200 space-y-1">
                      <div>
                        <span className="font-semibold">Leave Status:</span>{' '}
                        {inspectedDay.holiday || inspectedDay.isSat || inspectedDay.isSun
                          ? 'Off-Day Leave (No deduction — Weekend / Holiday)'
                          : inspectedDay.submission.row.leaveType || 'Leave'}
                      </div>
                      {inspectedDay.submission.row.reason && (
                        <div>
                          <span className="font-semibold">Note:</span> {inspectedDay.submission.row.reason}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] tabular-nums">
                      <div className="p-2 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-black/5 dark:border-white/10">
                        <span className="text-slate-500 dark:text-slate-400 block">Time In / Out</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {inspectedDay.submission.row.startTime || '—'} &ndash; {inspectedDay.submission.row.endTime || '—'}
                        </span>
                      </div>
                      <div className="p-2 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-black/5 dark:border-white/10">
                        <span className="text-slate-500 dark:text-slate-400 block">
                          {inspectedDay.submission.claim.claimType === 'OP' ? 'Worked / Claimed OP' : 'Worked / Claimed OT'}
                        </span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {formatMinutesToTime(inspectedDay.submission.row.totalWorkMinutes || 0, 'hhmm')}
                          {inspectedDay.submission.row.halfDaySession
                            ? ` • No ${inspectedDay.submission.claim.claimType === 'OP' ? 'OP' : 'OT'} Claim (Half Day)`
                            : inspectedDay.submission.claim.claimType === 'OP'
                            ? (() => {
                                const opMins = inspectedDay.submission.row.totalMinutes || 0;
                                const opAmt =
                                  inspectedDay.submission.row.opAmount !== undefined
                                    ? inspectedDay.submission.row.opAmount
                                    : inspectedDay.submission.row.daysPaymentAmount || 0;
                                const parts: string[] = [];
                                if (opMins >= 15) {
                                  parts.push(`${formatMinutesToTime(opMins, 'hhmm')} OP`);
                                }
                                if (opAmt > 0) {
                                  parts.push(
                                    `Rs. ${Number(opAmt).toLocaleString('en-US', {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}`
                                  );
                                }
                                return parts.length > 0 ? ` • ${parts.join(' • ')}` : ' • No OP Claim';
                              })()
                            : (inspectedDay.submission.row.totalMinutes || 0) >= 15
                            ? ` • ${formatMinutesToTime(inspectedDay.submission.row.totalMinutes, 'hhmm')} OT`
                            : inspectedDay.submission.row.isDaysPayment && (inspectedDay.submission.row.totalWorkMinutes || 0) >= 360
                            ? " • Day's Pay"
                            : (inspectedDay.submission.row.totalMinutes || 0) > 0
                            ? ` • ${inspectedDay.submission.row.totalMinutes}m (<15m, No OT Claim)`
                            : ' • No OT Claim'}
                        </span>
                      </div>
                      {inspectedDay.submission.row.halfDaySession && (
                        <div className="sm:col-span-2 p-2 rounded-lg bg-red-100/75 dark:bg-red-950/55 border border-red-200 dark:border-red-800/70 text-red-900 dark:text-red-200 flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-bold">
                            {(inspectedDay.submission.row.halfDaySession === 'first' ||
                              inspectedDay.submission.row.halfDaySession === 'second') && (
                              <HalfDaySessionIcon
                                session={inspectedDay.submission.row.halfDaySession}
                                className="w-3.5 h-3.5"
                              />
                            )}
                            <span>
                              {inspectedDay.submission.row.halfDaySession === 'first'
                                ? 'Half Day (01ˢᵗ Session)'
                                : 'Half Day (02ⁿᵈ Session)'}
                            </span>
                          </span>
                          <span className="font-mono font-bold">
                            -0.5 {inspectedDay.submission.row.halfDayLeaveType || 'Leave'}
                          </span>
                        </div>
                      )}
                      {inspectedDay.submission.row.reason && (
                        <div className="sm:col-span-2 p-2 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-black/5 dark:border-white/10">
                          <span className="text-slate-500 dark:text-slate-400 block">Duties / Reason</span>
                          <span className="font-medium text-slate-800 dark:text-slate-100">
                            {inspectedDay.submission.row.reason}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Day Info End */}

              {/* Strictly Super Admin Only Edit / Delete Actions */}
              {canEditCalendar && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/25 hc-light:border-black flex flex-wrap items-center justify-end gap-2">
                  {inspectedDay.holiday ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const h = inspectedDay.holiday!;
                          setInspectedDateStr(null);
                          openEditModal(h);
                        }}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black font-bold hover:bg-slate-50 dark:hover:bg-slate-800 text-xs transition cursor-pointer"
                      >
                        Edit Holiday
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setHolidayToDelete(inspectedDay.holiday!);
                          setIsDeleteModalOpen(true);
                        }}
                        className="px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-800 hc-dark:border-rose-400 hc-light:border-black text-rose-700 dark:text-rose-300 hc-light:text-black font-bold hover:bg-rose-50 dark:hover:bg-rose-950/50 text-xs transition cursor-pointer"
                      >
                        Delete Holiday
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const dateToSet = inspectedDay.dateStr;
                        setInspectedDateStr(null);
                        openAddModal(dateToSet);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-indigo-600 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-white font-bold text-xs hover:bg-indigo-700 transition cursor-pointer"
                    >
                      Add Holiday on this Date
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Super Admin Only Add / Edit Holiday Modal */}
      {isModalOpen && canEditCalendar && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 dark:bg-black/80 p-3 sm:p-4 backdrop-blur-xs">
          <div className="w-full max-w-md modal-panel-safe max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black animate-scale-in">
            <h2 className="text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black mb-1">
              {editingHoliday ? 'Edit Calendar Holiday' : 'Add Calendar Holiday'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-300/80 hc-light:text-black mb-4">
              Registered holidays are colored by category on the calendar and applied to monthly timesheets.
            </p>

            <form onSubmit={handleSaveHoliday} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black mb-1">Holiday Date</label>
                <ModernDatePicker
                  size="sm"
                  required
                  value={formDate}
                  onChange={setFormDate}
                  modalTitle="Select Holiday Date"
                  ariaLabel="Holiday Date"
                  placeholder="Select holiday date"
                  firstDayOfWeek={firstDayOfWeek}
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black mb-1">Holiday Name</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Vesak Full Moon Poya Day"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black px-3 py-2 text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black bg-white dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black mb-1">Holiday Category</label>
                <ModernSelect
                  size="sm"
                  modalTitle="Select Holiday Category"
                  ariaLabel="Holiday Category"
                  icon={<CalendarIcon className="w-4 h-4" />}
                  searchable={false}
                  value={formType}
                  onChange={(val) => setFormType(val as HolidayType)}
                  options={categories.map((cat) => ({
                    value: cat.id,
                    label: cat.name,
                  }))}
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="e.g. Statutory Bank & Public holiday"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black px-3 py-2 text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black bg-white dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/25 hc-light:border-black">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-white font-semibold transition shadow-xs cursor-pointer disabled:opacity-60"
                >
                  {isSubmitting ? 'Saving...' : editingHoliday ? 'Update Holiday' : 'Add Holiday'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Super Admin Delete Confirmation Modal */}
      {canEditCalendar && (
        <ConfirmationModal
          isOpen={isDeleteModalOpen}
          onClose={() => setIsDeleteModalOpen(false)}
          onConfirm={handleConfirmDelete}
          title="Delete Holiday"
          message={`Are you sure you want to remove the holiday "${holidayToDelete?.name}" (${holidayToDelete?.date}) from the integrated calendar?`}
          confirmText="Delete Holiday"
          cancelText="Cancel"
          variant="danger"
          isLoading={isDeleting}
        />
      )}
    </div>
  );
};

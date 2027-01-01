import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Plus,
  Trash2,
  Copy,
  Calendar,
  Clock,
  Printer,
  Eye,
  Download,
  RotateCcw,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ShieldAlert,
  Info,
  FileText,
  Lock,
  Unlock,
  Banknote,
  AlertTriangle,
  Check,
  Save,
  Loader2,
  Tag,
  SlidersHorizontal,
  CalendarOff,
  Briefcase,
  Eraser,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Users,
  ArrowUpDown,
  Pencil,
} from 'lucide-react';
import { ModernSelect } from './ModernSelect';
import { ModernDatePicker } from './ModernDatePicker';
import {
  collection,
  doc,
  setDoc,
  getDocs,
  onSnapshot,
  query,
  where,
  deleteDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { handleFirestoreError, OperationType } from '../firebase/errors';
import { sanitizeFirestoreData } from '../utils/firestoreUtils';
import { setOtaUnsavedWork } from '../services/otaUpdateService';
import {
  generateSystemNotificationId,
  sendSystemNotification,
} from '../services/notificationService';
import { showIslandError, showIslandSuccess } from '../utils/dynamicIslandBus';
import {
  notifyAutoSaveToggled,
  notifyClaimSubmitted,
  notifyDraftSaved,
} from '../utils/appNotifications';
import {
  ClaimRecord,
  OvertimeRow,
  ClaimType,
  TemplateConfig,
  Holiday,
  LeaveCategory,
  RoleRate,
  AttendancePolicySettings,
} from '../types';
import {
  calculateShiftOvertime,
  formatMinutesToTime,
  getDayOfWeek,
  generateMonthDates,
  getDaysInMonth,
  isWeekendDay,
  isTimeInLateWindow,
  isTimeInEarlyDepartureWindow,
  detectHalfDaySession,
  timeStringToMinutes,
  LATE_WINDOW_END_MINUTES,
  MONTH_NAMES,
  GENERAL_SHIFT_START,
  GENERAL_SHIFT_END,
} from '../utils/timeCalculations';
import {
  OT_TEMPLATE_ID,
  OP_TEMPLATE_ID,
  resolveTemplateForClaimType,
  getClaimTypeFormMeta,
} from '../utils/defaultTemplate';
import {
  calculateOutOfPocketRow,
  summarizeOutOfPocketRows,
  getOpShiftCutoffTime,
  formatTimeShort12h,
  getOpRowAmount,
  isOpRowClaimable,
  OP_INCREMENT_STEP,
  OP_MANAGER_APPROVAL_THRESHOLD_MINUTES,
} from '../utils/outOfPocketCalculations';
import {
  getActiveTemplate,
  getSettings,
  saveSettings,
  saveClaim,
  saveDraftClaim,
  clearDraftClaim,
  deleteClaim,
  getClaims,
} from '../utils/storage';
import { recordAuditLog } from '../utils/auditLogger';
import { generateOvertimePdf, printPdfDocument } from '../utils/pdfGenerator';
import { PDFPreviewModal } from './PDFPreviewModal';
import { ConfirmationModal } from './ConfirmationModal';
import { useAuth } from '../context/AuthContext';
import { subscribeToTemplates } from '../services/templateService';
import { subscribeToHolidays, DEFAULT_ANNUAL_HOLIDAYS } from '../services/holidayService';
import {
  fetchRoleRatesFromFirestore,
  subscribeToRoleRates,
  getLocalRoleRates,
  DEFAULT_ROLE_RATES,
  matchUserRoleRate,
  formatUserDesignationDisplay,
} from '../utils/branchRoleManager';
import { sendClaimSubmittedEmailViaMake } from '../services/makeEmailService';
import { refreshEmailActivitySettingsFromFirestore } from '../services/emailActivityService';
import { getCallingName } from '../utils/userNameHelper';
import { ScrollableTimePicker, parse24To12, format12To24 } from './ScrollableTimePicker';
import {
  subscribeToLeaveCategories,
  subscribeToUserClaims,
  computeUserLeaveBalances,
  getLocalDateKey,
  isCarryOverRole,
} from '../services/leaveService';
import {
  computeMonthlyLateEarlyUsage,
  getCachedAttendancePolicySettings,
  subscribeToAttendancePolicySettings,
} from '../services/attendancePolicyService';

function toSafeStr(val: unknown, fallback = ''): string {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return fallback;
}

function toSafeRate(val: unknown): number | '' {
  if (val === '' || val === null || val === undefined) return '';
  const num = Number(val);
  return Number.isFinite(num) ? num : '';
}

function getPreviousCalendarMonth(refDate: Date = new Date()): { month: string; monthIndex: number; year: number } {
  const prev = new Date(refDate.getFullYear(), refDate.getMonth() - 1, 1);
  const idx = prev.getMonth();
  return {
    month: MONTH_NAMES[idx],
    monthIndex: idx,
    year: prev.getFullYear(),
  };
}

function parseClaimRowDateMs(dateStr?: string): number {
  const raw = toSafeStr(dateStr).trim();
  if (!raw) return Number.POSITIVE_INFINITY;
  const isoMatch = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]) - 1;
    const d = Number(isoMatch[3]);
    return Date.UTC(y, m, d);
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
}

function sortRowsByDateChronological(list: OvertimeRow[]): OvertimeRow[] {
  return list
    .map((row, idx) => ({ row, idx }))
    .sort((a, b) => {
      const dateDiff = parseClaimRowDateMs(a.row.date) - parseClaimRowDateMs(b.row.date);
      if (dateDiff !== 0) return dateDiff;
      const startA = toSafeStr(a.row.startTime).trim();
      const startB = toSafeStr(b.row.startTime).trim();
      if (startA !== startB) {
        if (!startA) return 1;
        if (!startB) return -1;
        return startA.localeCompare(startB);
      }
      return a.idx - b.idx;
    })
    .map(item => item.row);
}

interface ClaimEditorProps {
  initialClaim?: ClaimRecord | null;
  onClaimSaved?: (claim: ClaimRecord) => void;
  onNavigateToHistory?: () => void;
  onNavigateToDesigner?: () => void;
}

export const ClaimEditor: React.FC<ClaimEditorProps> = ({
  initialClaim,
  onClaimSaved,
  onNavigateToHistory,
  onNavigateToDesigner,
}) => {
  const { currentUser, userProfile, isAdmin, isSuperAdmin } = useAuth();
  const settings = useMemo(() => getSettings(), []);

  // Templates from Cloud Firestore
  const [availableTemplates, setAvailableTemplates] = useState<TemplateConfig[]>([getActiveTemplate()]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    initialClaim?.templateId || getSettings().activeTemplateId || 'standard-official-template-v1'
  );

  useEffect(() => {
    const unsub = subscribeToTemplates(templates => {
      if (templates.length > 0) {
        setAvailableTemplates(templates);
        if (!selectedTemplateId || !templates.some(t => t.id === selectedTemplateId)) {
          const def = templates.find(t => t.isDefault) || templates[0];
          if (def) setSelectedTemplateId(def.id);
        }
      }
    });
    return () => unsub();
  }, []);

  const [cardFilter, setCardFilter] = useState<'all' | 'claimed' | 'weekdays' | 'nonworking' | 'leaves' | 'issues'>('all');
  const [showRatesPanel, setShowRatesPanel] = useState<boolean>(true);
  // Only reveal visual issue banners/rings if user triggers Preview, Download, or Submit
  const [showValidationAttention, setShowValidationAttention] = useState(false);
  const [highlightedErrorRowId, setHighlightedErrorRowId] = useState<string | null>(null);

  // Horizontal carousel & smooth ease-out scroll state
  const horizontalScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollAnimFrameRef = useRef<number | null>(null);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const dragScrollRef = useRef<{ active: boolean; startX: number; startScrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    startScrollLeft: 0,
    moved: false,
  });
  const [canScrollLeft, setCanScrollLeft] = useState<boolean>(false);
  const [canScrollRight, setCanScrollRight] = useState<boolean>(false);
  const [activeCarouselIdx, setActiveCarouselIdx] = useState<number>(0);

  // Smart auto-advance tracking when a date card is completed (Time In + Time Out + Reason)
  const openTimePickerCountRef = useRef<number>(0);
  const pendingAutoAdvanceRowIdRef = useRef<string | null>(null);
  const pendingReasonBlurAdvanceRef = useRef<string | null>(null);
  const reasonIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevCompleteRowIdsRef = useRef<Set<string>>(new Set());
  const hasInitializedCompleteMapRef = useRef<boolean>(false);
  const lastEditedMetaRef = useRef<{ rowId: string; field: string } | null>(null);
  const hasRateOverrideRef = useRef<boolean>(false);

  // Refs for smooth auto-scrolling & focusing on validation errors
  const employeeHeaderRef = useRef<HTMLDivElement | null>(null);
  const timesheetSectionRef = useRef<HTMLDivElement | null>(null);
  const validationBannerRef = useRef<HTMLDivElement | null>(null);
  const rowElementRefs = useRef<Record<string, HTMLElement | null>>({});
  const reasonInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const dateInputRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Clean up any active animation frames / timers on unmount
  useEffect(() => {
    return () => {
      if (scrollAnimFrameRef.current !== null) {
        cancelAnimationFrame(scrollAnimFrameRef.current);
      }
      if (reasonIdleTimerRef.current) {
        clearTimeout(reasonIdleTimerRef.current);
      }
    };
  }, []);

  // For Admin: list of selectable users
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>(
    initialClaim?.userId || userProfile?.id || currentUser?.uid || ''
  );

  // Strict ownership check when an admin prepares a claim on behalf of another user
  const adminOwnIds = useMemo(
    () =>
      new Set(
        [currentUser?.uid, userProfile?.id].filter(
          (v): v is string => Boolean(v && String(v).trim())
        )
      ),
    [currentUser?.uid, userProfile?.id]
  );
  const selectedOtherUserProfile = useMemo(() => {
    if (!isAdmin || !selectedUserId) return null;
    const trimmed = selectedUserId.trim();
    if (!trimmed || adminOwnIds.has(trimmed)) return null;
    return allUsers.find(u => u.id === trimmed || u._docId === trimmed) || null;
  }, [isAdmin, selectedUserId, adminOwnIds, allUsers]);
  const isPreparingForOtherUser = Boolean(
    isAdmin && selectedUserId && selectedUserId.trim() && !adminOwnIds.has(selectedUserId.trim())
  );

  // Form State
  const [employeeName, setEmployeeName] = useState<string>('');
  const [employeeNumber, setEmployeeNumber] = useState<string>('');
  const [designation, setDesignation] = useState<string>('');
  const [branch, setBranch] = useState<string>('Head Office');
  const [department, setDepartment] = useState<string>('IT & Infrastructure Operations');
  const [claimType, setClaimType] = useState<ClaimType>(
    initialClaim?.claimType === 'OP' || userProfile?.claimType === 'OP' ? 'OP' : 'OT'
  );
  const [maxOtLimitHours, setMaxOtLimitHours] = useState<number>(2.0);
  const [userShiftStartTime, setUserShiftStartTime] = useState<string>(GENERAL_SHIFT_START);
  const [userShiftEndTime, setUserShiftEndTime] = useState<string>(GENERAL_SHIFT_END);

  // Strictly enforce Claim Type -> Official Template mapping (no cross-template mixing)
  const effectiveClaimType: ClaimType = claimType === 'OP' ? 'OP' : 'OT';
  const isOpClaim = effectiveClaimType === 'OP';
  const claimFormMeta = useMemo(
    () => getClaimTypeFormMeta(effectiveClaimType),
    [effectiveClaimType]
  );

  // Automatically resolve the exact template assigned to the Claim Type
  const activeTemplate = useMemo(
    () => resolveTemplateForClaimType(effectiveClaimType, availableTemplates),
    [effectiveClaimType, availableTemplates]
  );

  useEffect(() => {
    const resolvedId = activeTemplate?.id || (isOpClaim ? OP_TEMPLATE_ID : OT_TEMPLATE_ID);
    if (selectedTemplateId !== resolvedId) {
      setSelectedTemplateId(resolvedId);
    }
  }, [activeTemplate?.id, isOpClaim, selectedTemplateId]);

  const defaultPeriod = getPreviousCalendarMonth();
  const initialValidMonth = initialClaim?.month && MONTH_NAMES.includes(initialClaim.month)
    ? initialClaim.month
    : defaultPeriod.month;
  const initialValidYear =
    typeof initialClaim?.year === 'number' && Number.isFinite(initialClaim.year) && initialClaim.year >= 1900 && initialClaim.year <= 2100
      ? initialClaim.year
      : defaultPeriod.year;

  const [claimMonth, setClaimMonth] = useState<string>(initialValidMonth);
  const [claimYear, setClaimYear] = useState<number>(initialValidYear);
  const yearOptions = useMemo(() => {
    const nowYear = new Date().getFullYear();
    const minYear = Math.min(nowYear - 5, claimYear || nowYear);
    const maxYear = Math.max(nowYear + 2, claimYear || nowYear);
    const years: number[] = [];
    for (let y = maxYear; y >= minYear; y--) {
      years.push(y);
    }
    return years;
  }, [claimYear]);
  const resolveClaimDateKey = (claim?: Partial<ClaimRecord> | null): string => {
    if (claim?.updatedAt) {
      const d = new Date(claim.updatedAt);
      if (!isNaN(d.getTime())) return getLocalDateKey(d);
    }
    return toSafeStr(claim?.claimDate) || getLocalDateKey();
  };
  const [claimDate, setClaimDate] = useState<string>(resolveClaimDateKey(initialClaim));

  // Rates & Payment State
  const [totalRemuneration, setTotalRemuneration] = useState<number | ''>(
    toSafeRate(initialClaim?.totalRemuneration)
  );
  const [hourlyRate, setHourlyRate] = useState<number | ''>(
    toSafeRate(initialClaim?.hourlyRate)
  );
  const [daysPay, setDaysPay] = useState<number | ''>(
    toSafeRate(initialClaim?.daysPay)
  );
  const [hourlyRateNonWorkingDays, setHourlyRateNonWorkingDays] = useState<number | ''>(
    toSafeRate(initialClaim?.hourlyRateNonWorkingDays)
  );
  const [otPaymentDueB, setOtPaymentDueB] = useState<number | ''>(
    toSafeRate(initialClaim?.otPaymentDueB)
  );
  const [opRate, setOpRate] = useState<number | ''>(
    initialClaim?.opRate !== undefined ? toSafeRate(initialClaim.opRate) : ''
  );
  const [lastMonthRates, setLastMonthRates] = useState<{
    hourlyRate?: number;
    daysPay?: number;
    month: string;
    year: number;
    isExactPrevMonth: boolean;
  } | null>(null);
  const [loadingLastMonthRates, setLoadingLastMonthRates] = useState<boolean>(false);
  const [isSpecialAssignedOt, setIsSpecialAssignedOt] = useState<boolean>(
    Array.isArray(initialClaim?.rows) ? initialClaim.rows.some(r => Boolean(r?.isSpecialAssignment)) : false
  );
  const [isConfirmResetOpen, setIsConfirmResetOpen] = useState(false);
  const [isConfirmSaveClaimOpen, setIsConfirmSaveClaimOpen] = useState(false);
  const [isSavingClaim, setIsSavingClaim] = useState(false);

  // Submitted-Claim Lock State (locks claim when opened from History or right after submission; allows explicit unlock to fix errors)
  const [loadedClaimStatus, setLoadedClaimStatus] = useState<'new' | 'draft' | 'submitted'>(
    initialClaim ? (initialClaim.status === 'draft' ? 'draft' : 'submitted') : 'new'
  );
  const [isEditUnlocked, setIsEditUnlocked] = useState<boolean>(false);
  const [lastSubmittedSnapshot, setLastSubmittedSnapshot] = useState<ClaimRecord | null>(
    initialClaim && initialClaim.status !== 'draft' ? initialClaim : null
  );
  const [isConfirmUnlockOpen, setIsConfirmUnlockOpen] = useState<boolean>(false);
  const [replaceConfirmMode, setReplaceConfirmMode] = useState<'save' | 'download' | null>(null);
  const [claimToReplace, setClaimToReplace] = useState<ClaimRecord | null>(null);

  const isSubmittedClaim = loadedClaimStatus === 'submitted';
  const isSubmittedLocked = isSubmittedClaim && !isEditUnlocked;

  // Active Draft & Auto-Save State
  const [activeClaimId, setActiveClaimId] = useState<string>(toSafeStr(initialClaim?.id));
  const [activeClaimNumber, setActiveClaimNumber] = useState<string>(toSafeStr(initialClaim?.claimNumber));
  const [autoSaveDraftEnabled, setAutoSaveDraftEnabled] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('ot_autosave_draft_enabled');
      return stored !== null ? stored === 'true' : true;
    } catch {
      return true;
    }
  });
  const [isAutoSaving, setIsAutoSaving] = useState<boolean>(false);
  const [lastAutoSaveTime, setLastAutoSaveTime] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [draftToastMessage, setDraftToastMessage] = useState<string | null>(null);

  // Default Reasons State (Weekdays Mon-Fri, Saturdays, Other Holidays)
  const [defaultWeekdayReason, setDefaultWeekdayReason] = useState<string>(() => {
    return toSafeStr(userProfile?.defaultWeekdayReason ?? settings.defaultWeekdayReason, '');
  });
  const [defaultSaturdayReason, setDefaultSaturdayReason] = useState<string>(() => {
    return toSafeStr(userProfile?.defaultSaturdayReason ?? settings.defaultSaturdayReason, 'Saturday Duty');
  });
  const [defaultHolidayReason, setDefaultHolidayReason] = useState<string>(() => {
    return toSafeStr(userProfile?.defaultHolidayReason ?? settings.defaultHolidayReason, '');
  });
  const [isDefaultReasonsModalOpen, setIsDefaultReasonsModalOpen] = useState<boolean>(false);
  const [tempWeekdayReason, setTempWeekdayReason] = useState<string>('');
  const [tempSaturdayReason, setTempSaturdayReason] = useState<string>('');
  const [tempHolidayReason, setTempHolidayReason] = useState<string>('');
  const [reasonsSavedSuccess, setReasonsSavedSuccess] = useState<boolean>(false);

  // Leave Categories, Attendance Monthly Limits & Personal Balance State
  const [leaveCategories, setLeaveCategories] = useState<LeaveCategory[]>([]);
  const [userClaimsHistory, setUserClaimsHistory] = useState<ClaimRecord[]>([]);
  const [attendancePolicy, setAttendancePolicy] = useState<AttendancePolicySettings>(() =>
    getCachedAttendancePolicySettings()
  );

  useEffect(() => {
    return subscribeToLeaveCategories(setLeaveCategories);
  }, []);

  useEffect(() => {
    return subscribeToAttendancePolicySettings(setAttendancePolicy);
  }, []);

  useEffect(() => {
    const uidToTrack = isPreparingForOtherUser
      ? (selectedOtherUserProfile?.id || selectedUserId)
      : (selectedUserId || userProfile?.id || currentUser?.uid);
    const pfToTrack = isPreparingForOtherUser
      ? (employeeNumber || selectedOtherUserProfile?.employeeNumber || selectedOtherUserProfile?.pfNumber || '')
      : (employeeNumber || userProfile?.employeeNumber || userProfile?.pfNumber || '');
    return subscribeToUserClaims(uidToTrack, pfToTrack, setUserClaimsHistory);
  }, [
    isPreparingForOtherUser,
    selectedOtherUserProfile?.id,
    selectedOtherUserProfile?.employeeNumber,
    selectedOtherUserProfile?.pfNumber,
    selectedUserId,
    userProfile?.id,
    currentUser?.uid,
    employeeNumber,
    userProfile?.employeeNumber,
    userProfile?.pfNumber,
  ]);

  const handleOpenDefaultReasonsModal = () => {
    setTempWeekdayReason(toSafeStr(defaultWeekdayReason));
    setTempSaturdayReason(toSafeStr(defaultSaturdayReason));
    setTempHolidayReason(toSafeStr(defaultHolidayReason));
    setIsDefaultReasonsModalOpen(true);
  };

  const handleSaveAndApplyDefaultReasons = async (applyScope?: 'empty' | 'all') => {
    markUserModified();
    const finalWeekday = toSafeStr(tempWeekdayReason).trim();
    const finalSaturday = toSafeStr(tempSaturdayReason).trim();
    const finalHoliday = toSafeStr(tempHolidayReason).trim();

    setDefaultWeekdayReason(finalWeekday);
    setDefaultSaturdayReason(finalSaturday);
    setDefaultHolidayReason(finalHoliday);

    // 1. Save AppSettings to local storage only for the signed-in user's own profile
    if (!isPreparingForOtherUser) {
      const updatedSettings = {
        ...settings,
        defaultWeekdayReason: finalWeekday,
        defaultSaturdayReason: finalSaturday,
        defaultHolidayReason: finalHoliday,
      };
      saveSettings(updatedSettings);
    }

    // 2. Save to Firestore user profile if authenticated
    const targetUid = isPreparingForOtherUser
      ? (selectedOtherUserProfile?.id || selectedUserId)
      : (selectedUserId || userProfile?.id || currentUser?.uid);
    if (targetUid) {
      try {
        await updateDoc(doc(db, 'users', targetUid), {
          defaultWeekdayReason: finalWeekday,
          defaultSaturdayReason: finalSaturday,
          defaultHolidayReason: finalHoliday,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        console.warn('Failed to save default reasons in profile:', err);
      }
    }

    // 3. Apply to current sheet rows (never populate default reasons onto Leave rows)
    if (applyScope) {
      const prevWeek = toSafeStr(defaultWeekdayReason).trim();
      const prevSat = toSafeStr(defaultSaturdayReason).trim();
      const prevHol = toSafeStr(defaultHolidayReason).trim();
      setRows(prevRows =>
        prevRows.map(r => {
          if (r.isLeave) {
            const trimmed = toSafeStr(r.reason).trim();
            const isDefaultAutoText =
              trimmed !== '' &&
              (trimmed === toSafeStr(r.holidayName).trim() ||
                trimmed === 'Sunday' ||
                trimmed === 'Holiday' ||
                trimmed === 'Public Holiday' ||
                trimmed === 'Saturday Duty' ||
                trimmed === "Saturday Duty (Day's Pay)" ||
                (prevWeek && trimmed === prevWeek) ||
                (prevSat && trimmed === prevSat) ||
                (prevHol && trimmed === prevHol) ||
                (finalWeekday && trimmed === finalWeekday) ||
                (finalSaturday && trimmed === finalSaturday) ||
                (finalHoliday && trimmed === finalHoliday));
            return isDefaultAutoText ? { ...r, reason: '' } : r;
          }

          const isHol = r.isHoliday === false ? false : (!!r.isHoliday || holidayMap.has(r.date) || r.dayOfWeek === 'Sun');
          const isSat = r.dayOfWeek === 'Sat';

          const computedReason = isHol
            ? (finalHoliday ? finalHoliday : (r.holidayName || (r.dayOfWeek === 'Sun' ? 'Sunday' : 'Holiday')))
            : (isSat
                ? (finalSaturday ? finalSaturday : 'Saturday Duty')
                : finalWeekday);

          if (applyScope === 'all') {
            return { ...r, reason: computedReason };
          } else {
            if (!r.reason || r.reason.trim() === '') {
              return { ...r, reason: computedReason };
            }
            return r;
          }
        })
      );
    }

    setReasonsSavedSuccess(true);
    setTimeout(() => {
      setReasonsSavedSuccess(false);
      setIsDefaultReasonsModalOpen(false);
    }, 1100);
  };

  const isSubmittedRef = useRef<boolean>(false);
  const isInitialMountRef = useRef<boolean>(true);
  const lastSavedHashRef = useRef<string>('');
  const initializedClaimKeyRef = useRef<string | null>(null);

  // User Modification Tracking: Ensure NO draft is created simply by opening a new claim.
  // Draft is ONLY saved when the user actively changes ANY letter, time, field, or row.
  const [hasUserModified, setHasUserModified] = useState<boolean>(false);
  const hasUserModifiedRef = useRef<boolean>(false);

  const markUserModified = () => {
    if (!hasUserModifiedRef.current) {
      hasUserModifiedRef.current = true;
      setHasUserModified(true);
    }
    setHasUnsavedChanges(true);
  };

  // Prevent automatic OTA swap while user has unsaved edits in the timesheet
  useEffect(() => {
    setOtaUnsavedWork(hasUnsavedChanges);
    return () => {
      setOtaUnsavedWork(false);
    };
  }, [hasUnsavedChanges]);

  const handleToggleAutoSave = (enabled: boolean) => {
    setAutoSaveDraftEnabled(enabled);
    try {
      localStorage.setItem('ot_autosave_draft_enabled', String(enabled));
    } catch {}
    notifyAutoSaveToggled(enabled, effectiveClaimType);
  };

  // Rows State
  const [rows, setRows] = useState<OvertimeRow[]>([]);
  const [otDisplayFormat, setOtDisplayFormat] = useState<'hhmm' | 'decimal'>('hhmm');

  // PDF Preview State
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);
  const [previewPdfBlob, setPreviewPdfBlob] = useState<Blob | null>(null);
  const [previewFilename, setPreviewFilename] = useState<string>('');

  useEffect(() => {
    return () => {
      if (previewPdfUrl && previewPdfUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(previewPdfUrl);
        } catch {}
      }
    };
  }, [previewPdfUrl]);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [claimSavedSuccess, setClaimSavedSuccess] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Sunday / Holiday Review State
  const [isSundayReviewModalOpen, setIsSundayReviewModalOpen] = useState(false);
  const [sundayRowsToReview, setSundayRowsToReview] = useState<OvertimeRow[]>([]);
  const [hasReviewedSunday, setHasReviewedSunday] = useState(false);
  const [sundayReviewTrigger, setSundayReviewTrigger] = useState<'preview' | 'download' | 'save' | null>(null);

  // Download Confirmation & No-OT Days Removal State
  const [isConfirmDownloadOpen, setIsConfirmDownloadOpen] = useState(false);
  const [isNoOtModalOpen, setIsNoOtModalOpen] = useState(false);
  const [noOtRowsDetected, setNoOtRowsDetected] = useState<OvertimeRow[]>([]);

  // Holidays Calendar Sync State - seed immediately from default annual holidays, then replace cleanly when Firestore resolves
  const [calendarHolidays, setCalendarHolidays] = useState<Holiday[]>(() =>
    DEFAULT_ANNUAL_HOLIDAYS.map((h, i) => ({
      ...h,
      id: h.date || `hol_${i}`,
      createdAt: '2026-01-01T00:00:00.000Z',
    }))
  );
  const [holidaysLoaded, setHolidaysLoaded] = useState<boolean>(false);

  // Corporate Role Rates Subscription - initialized immediately from local cache
  const [roleRates, setRoleRates] = useState<RoleRate[]>(getLocalRoleRates());

  // Horizontal scroll indicator state is managed directly on the card carousel track

  useEffect(() => {
    fetchRoleRatesFromFirestore().then(list => {
      if (list && list.length > 0) setRoleRates(list);
    });
    const unsub = subscribeToRoleRates(list => {
      if (list && list.length > 0) setRoleRates(list);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = subscribeToHolidays((list) => {
      setCalendarHolidays(list);
      setHolidaysLoaded(true);
    });
    return () => unsub();
  }, []);

  const holidayMap = useMemo(() => {
    const map = new Map<string, Holiday>();
    for (const h of calendarHolidays) {
      const dateKey = toSafeStr(h?.date).trim();
      if (dateKey) {
        map.set(dateKey, { ...h, date: dateKey });
      }
    }
    return map;
  }, [calendarHolidays]);

  const holidayDateSet = useMemo(() => {
    return new Set<string>(Array.from(holidayMap.keys()));
  }, [holidayMap]);

  // Helper: Check whether a row's calendar date falls on a weekend (Sat/Sun) or public/bank holiday.
  // Leaves apply strictly to working days only and are never deducted on weekends or holidays.
  const isDateWeekendOrHolidayForLeave = (r: OvertimeRow): boolean => {
    const cleanDate = toSafeStr(r.date).trim();
    const dow = r.dayOfWeek || getDayOfWeek(cleanDate);
    if (dow === 'Sat' || dow === 'Sun' || (cleanDate && isWeekendDay(cleanDate))) return true;
    if (r.holidayUnmarkedByUser) return false;
    if (cleanDate && holidayMap.has(cleanDate)) return true;
    return false;
  };

  // Helper: Detect if a row is marked as Leave
  const isRowLeave = (r: OvertimeRow): boolean => Boolean(r.isLeave);

  // Helper: Detect if a row is a holiday (checks Leave, explicit user mark/unmark, Sunday, and synced Calendar holidayMap)
  const isRowHoliday = (r: OvertimeRow): boolean => {
    if (r.isLeave) return false;
    if (r.holidayUnmarkedByUser) return false;
    if (r.holidayMarkedByUser || r.isHoliday === true) return true;
    const cleanDate = toSafeStr(r.date).trim();
    const dow = r.dayOfWeek || getDayOfWeek(cleanDate);
    if (dow === 'Sun') return true;
    return Boolean(cleanDate && holidayMap.has(cleanDate));
  };

  // Helper: Detect other days (Saturdays, Sundays, and public/bank holidays)
  const isOtherDayRow = (r: OvertimeRow): boolean => {
    if (r.isLeave) return false;
    const dow = r.dayOfWeek || getDayOfWeek(r.date);
    return dow === 'Sat' || dow === 'Sun' || isRowHoliday(r);
  };

  // Helper: Detect regular weekday working days (Mon-Fri, non-holiday, non-leave)
  const isWeekdayWorkingDay = (r: OvertimeRow): boolean => {
    if (r.isLeave) return false;
    const dow = r.dayOfWeek || getDayOfWeek(r.date);
    return dow !== 'Sat' && dow !== 'Sun' && !isRowHoliday(r);
  };

  // Pre-calculate date occurrence counts across the entire claim to flag duplicates
  const dateOccurrences = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const dateStr = toSafeStr(r?.date).trim();
      if (dateStr) {
        counts.set(dateStr, (counts.get(dateStr) || 0) + 1);
      }
    }
    return counts;
  }, [rows]);

  // Combined Monthly Late Attendance & Early Departure Allocation (both summed together <= maxTotal, e.g. 03)
  const claimMonthIndex = useMemo(() => {
    const idx = MONTH_NAMES.indexOf(claimMonth);
    return idx >= 0 ? idx : 0;
  }, [claimMonth]);

  const monthlyLateEarlyData = useMemo(() => {
    return computeMonthlyLateEarlyUsage(
      userClaimsHistory,
      claimYear,
      claimMonthIndex,
      attendancePolicy,
      {
        liveRowsOverlay: rows,
        isOpClaim,
        shiftStartTime: userShiftStartTime || GENERAL_SHIFT_START,
        shiftEndTime: userShiftEndTime || GENERAL_SHIFT_END,
        holidayDates: holidayDateSet,
      }
    );
  }, [
    userClaimsHistory,
    claimYear,
    claimMonthIndex,
    attendancePolicy,
    rows,
    isOpClaim,
    userShiftStartTime,
    userShiftEndTime,
    holidayDateSet,
  ]);

  // Helper: Check if arrival is midday 12:00 PM - 12:30 PM (eligible for Half Day 01st Session + afternoon/evening Out)
  const isMiddayHalfDayInTime = (startStr?: string): boolean => {
    const trimmed = toSafeStr(startStr).trim();
    if (!trimmed) return false;
    const mins = timeStringToMinutes(trimmed);
    return mins >= 720 && mins <= 750;
  };

  // Detect Half Day:
  // - Time-based 01st Session: 08:31–12:30 In with Out >= shift end
  // - Time-based 02nd Session: 12:30–15:15 Out with In <= 08:30
  // - Quota-exceeded Half Day: Late Arrival (08:16–08:30) or Early Departure (15:16–16:44) exceeding monthly combined limit
  const getRowHalfDayInfo = (r: OvertimeRow) => {
    const emptyRes = {
      session: null as 'first' | 'second' | null,
      isFirstSessionTriggered: false,
      isSecondSessionTriggered: false,
      isConflictBothSessions: false,
      isOutBeforeShiftEndError: false,
      isInAfterCutoffError: false,
      label: null as string | null,
      isQuotaTriggered: false,
      isFirstByQuota: false,
      isSecondByQuota: false,
    };
    if (!r || r.isLeave || !isWeekdayWorkingDay(r)) {
      return emptyRes;
    }
    const safeStart = toSafeStr(r.startTime).trim();
    const safeEnd = toSafeStr(r.endTime).trim();
    const defaultStart = userShiftStartTime || GENERAL_SHIFT_START;
    const effectiveShiftEnd = userShiftEndTime || GENERAL_SHIFT_END;
    const hasRelevantActivity = Boolean(
      safeEnd ||
      (isOpClaim && (safeStart || (r.daysPaymentAmount || 0) > 0 || (r.opAmount || 0) > 0)) ||
      (!isOpClaim && safeStart && safeStart !== defaultStart)
    );
    if (!hasRelevantActivity) return emptyRes;

    const base = detectHalfDaySession(safeStart, safeEnd, effectiveShiftEnd);
    const rowLateEarlyStatus = monthlyLateEarlyData.rowStatusById.get(r.id);
    const isFirstByQuota = Boolean(rowLateEarlyStatus?.lateExceedsQuota);
    const isSecondByQuota = Boolean(rowLateEarlyStatus?.earlyDepExceedsQuota);

    const isFirstSessionTriggered = base.isFirstSessionTriggered || isFirstByQuota;
    const isSecondSessionTriggered = base.isSecondSessionTriggered || isSecondByQuota;
    const isConflictBothSessions = isFirstSessionTriggered && isSecondSessionTriggered;

    const hasStart = Boolean(safeStart);
    const hasEnd = Boolean(safeEnd);
    const startMin = hasStart ? timeStringToMinutes(safeStart) : -1;
    const endMin = hasEnd ? timeStringToMinutes(safeEnd) : -1;
    const shiftEndMin = timeStringToMinutes(effectiveShiftEnd);

    const isOutBeforeShiftEndError =
      isFirstSessionTriggered &&
      !isConflictBothSessions &&
      hasEnd &&
      endMin >= startMin &&
      endMin < shiftEndMin;

    const isInAfterCutoffError =
      isSecondSessionTriggered &&
      !isConflictBothSessions &&
      (!hasStart || startMin > LATE_WINDOW_END_MINUTES);

    let session: 'first' | 'second' | null = null;
    let label: string | null = null;
    if (isFirstSessionTriggered) {
      session = 'first';
      label = 'Half Day (01ˢᵗ Session)';
    } else if (isSecondSessionTriggered) {
      session = 'second';
      label = 'Half Day (02ⁿᵈ Session)';
    }

    const isQuotaTriggered =
      (isFirstByQuota && !base.isFirstSessionTriggered) ||
      (isSecondByQuota && !base.isSecondSessionTriggered);

    return {
      session,
      isFirstSessionTriggered,
      isSecondSessionTriggered,
      isConflictBothSessions,
      isOutBeforeShiftEndError,
      isInAfterCutoffError,
      label,
      isQuotaTriggered,
      isFirstByQuota,
      isSecondByQuota,
    };
  };

  // Detect Late Arrival (08:16–08:30 AM) & Early Departure (03:16–04:44 PM) on regular weekday working days
  const getRowAttendanceFlags = (r: OvertimeRow) => {
    if (!r || r.isLeave || !isWeekdayWorkingDay(r)) {
      return { isLate: false, isEarlyDep: false, needsManagerApproval: false };
    }
    const safeStart = toSafeStr(r.startTime).trim();
    const safeEnd = toSafeStr(r.endTime).trim();
    const defaultStart = userShiftStartTime || GENERAL_SHIFT_START;
    const baseHalfDay = detectHalfDaySession(safeStart, safeEnd, userShiftEndTime || GENERAL_SHIFT_END);
    const hasRelevantActivity = Boolean(
      safeEnd ||
      (isOpClaim && (safeStart || (r.opAmount || 0) > 0 || (r.daysPaymentAmount || 0) > 0)) ||
      (!isOpClaim && safeStart && safeStart !== defaultStart)
    );
    const isLate = hasRelevantActivity && isTimeInLateWindow(safeStart);
    // Time-based 01st Session Half Day (08:31–12:30) requires Out >= shift end time (not Early Dep. manager override)
    const isEarlyDep =
      !baseHalfDay.isFirstSessionTriggered &&
      Boolean(safeEnd) &&
      isTimeInEarlyDepartureWindow(safeEnd);
    return {
      isLate,
      isEarlyDep,
      needsManagerApproval: isLate || isEarlyDep,
    };
  };

  // Comprehensive per-row validation and conflict detection for Day Cards & Table
  const getRowValidation = (r: OvertimeRow) => {
    if (r.isLeave) {
      const isWorkingDayLeave = !isDateWeekendOrHolidayForLeave(r);
      const isMissingLeaveType = isWorkingDayLeave && !toSafeStr(r.leaveType).trim();
      const leaveIssues: string[] = [];
      let leaveFriendlyMsg: string | null = null;
      if (isMissingLeaveType) {
        leaveIssues.push('Leave Category Required');
        leaveFriendlyMsg = 'Select an available leave category with remaining balance for this working day.';
      }
      return {
        hasIssue: leaveIssues.length > 0,
        hasSameSession: false,
        isMissingTimeOut: false,
        isMissingTimeIn: false,
        isZeroDuration: false,
        isMissingReason: false,
        isDuplicateDate: false,
        isHolidayNotOverridden: false,
        isSatShortHours: false,
        isUnapprovedLate: false,
        isUnapprovedEarlyDep: false,
        isUnapprovedOpOverTwoHours: false,
        isLateEarlyLimitExceeded: false,
        isHalfDayConflict: false,
        isHalfDayOutError: false,
        isHalfDayInError: false,
        isMissingHalfDayLeaveType: false,
        isMissingLeaveType,
        issues: leaveIssues,
        primaryIssue: leaveIssues[0] || null,
        friendlyMessage: leaveFriendlyMsg,
        focusTarget: null as 'date' | 'reason' | 'startTime' | 'endTime' | 'holidayOverride' | null,
      };
    }

    const safeStartTime = toSafeStr(r.startTime);
    const safeEndTime = toSafeStr(r.endTime);
    const safeReason = toSafeStr(r.reason);
    const safeDate = toSafeStr(r.date);

    const isHol = isRowHoliday(r);
    const dow = r.dayOfWeek || getDayOfWeek(safeDate);
    const isSat = dow === 'Sat';
    const defaultStart = userShiftStartTime || GENERAL_SHIFT_START;
    const effectiveShiftEnd = userShiftEndTime || GENERAL_SHIFT_END;

    const hasStartTime = Boolean(safeStartTime.trim());
    const hasEndTime = Boolean(safeEndTime.trim());
    const hasTimes = hasStartTime || hasEndTime;

    const halfDayInfo = getRowHalfDayInfo(r);
    const isHalfDayConflict = halfDayInfo.isConflictBothSessions;
    const isHalfDayOutError = !isHalfDayConflict && halfDayInfo.isOutBeforeShiftEndError;
    const isHalfDayInError = !isHalfDayConflict && halfDayInfo.isInAfterCutoffError;
    const isMissingHalfDayLeaveType = Boolean(
      halfDayInfo.session &&
      !isHalfDayConflict &&
      !toSafeStr(r.halfDayLeaveType).trim()
    );

    const attendanceFlags = getRowAttendanceFlags(r);
    const rowLateEarlyStatus = monthlyLateEarlyData.rowStatusById.get(r.id);
    const isLateExceeds = Boolean(rowLateEarlyStatus?.lateExceedsQuota);
    const isEarlyExceeds = Boolean(rowLateEarlyStatus?.earlyDepExceedsQuota);
    // Exceeding the monthly Late/Early Dep. limit auto-applies a Half Day (-0.5 leave) instead of hard-blocking.
    const isLateEarlyLimitExceeded = false;
    const isApprovedByMgr = Boolean(r.approvedByManager);
    const isUnapprovedLate = attendanceFlags.isLate && !isLateExceeds && !isApprovedByMgr;
    const isUnapprovedEarlyDep = attendanceFlags.isEarlyDep && !isEarlyExceeds && !isApprovedByMgr;

    if (isOpClaim) {
      // Form 10610 (OP) isolated row validation — plus >2h OP Manager Approval, Late/Early & Half Day enforcement
      const isMissingTimeOut = hasStartTime && !hasEndTime;
      const isMissingTimeIn = !hasStartTime && hasEndTime;
      const isZeroDuration = Boolean(hasStartTime && hasEndTime && safeStartTime === safeEndTime);
      const isClaimableOpRow = isOpRowClaimable(r);
      const isMissingReason = Boolean(
        hasStartTime && hasEndTime && isClaimableOpRow && !safeReason.trim()
      );
      const isDuplicateDate = Boolean(safeDate && (dateOccurrences.get(safeDate) || 0) > 1);
      const isHolidayNotOverridden = Boolean(isHol && !r.isHolidayOverride && hasTimes);
      const isUnapprovedOpOverTwoHours = Boolean(
        isWeekdayWorkingDay(r) &&
        (r.totalMinutes || 0) > OP_MANAGER_APPROVAL_THRESHOLD_MINUTES &&
        !Boolean(r.opApprovedByManager)
      );

      const issues: string[] = [];
      let friendlyMessage: string | null = null;
      let focusTarget: 'date' | 'reason' | 'startTime' | 'endTime' | 'holidayOverride' | null = null;

      if (isMissingTimeOut) {
        issues.push('Missing Time Out');
        friendlyMessage = 'Time In is entered without a Time Out. Add Time Out, clear the entry, or mark Leave.';
        focusTarget = 'endTime';
      }
      if (isMissingTimeIn) {
        issues.push('Missing Time In');
        if (!friendlyMessage) {
          friendlyMessage = 'Time Out is entered without a Time In. Select Time In or clear the entry.';
          focusTarget = 'startTime';
        }
      }
      if (isZeroDuration) {
        issues.push('Zero Duration');
        if (!friendlyMessage) {
          friendlyMessage = `Time In and Time Out are identical (${r.startTime}). Update one time or clear the entry.`;
          focusTarget = 'endTime';
        }
      }
      if (isHalfDayConflict) {
        issues.push('Half Day Conflict');
        if (!friendlyMessage) {
          friendlyMessage = halfDayInfo.isQuotaTriggered
            ? 'Conflict: Exceeding the monthly Late/Early Dep. limit triggers both Half Day sessions on this date. Mark this day as Full Day Leave instead.'
            : 'Conflict: Time In (08:31–12:30) and Time Out (12:30–15:15) trigger both Half Day sessions. Mark this day as Full Day Leave instead.';
          focusTarget = 'endTime';
        }
      }
      if (isHalfDayOutError) {
        issues.push('Out < Shift End');
        if (!friendlyMessage) {
          friendlyMessage = `Half Day (01ˢᵗ Session): Time Out must be marked on or after shift end (${effectiveShiftEnd}).`;
          focusTarget = 'endTime';
        }
      }
      if (isHalfDayInError) {
        issues.push('In > 08:30 AM');
        if (!friendlyMessage) {
          friendlyMessage = 'Half Day (02ⁿᵈ Session): Time In must be marked on or before 08:30 AM.';
          focusTarget = 'startTime';
        }
      }
      if (isMissingHalfDayLeaveType) {
        issues.push('Half Day Leave Required');
        if (!friendlyMessage) {
          if (halfDayInfo.isQuotaTriggered) {
            const maxMonthly = attendancePolicy.monthlyLateEarlyMaxTotal;
            friendlyMessage = `Monthly Late/Early Dep. limit exceeded (${rowLateEarlyStatus?.cumulativeAfterRow ?? maxMonthly}/${String(maxMonthly).padStart(2, '0')}): ${halfDayInfo.label} applies — select a leave category to deduct 0.5 day.`;
          } else {
            friendlyMessage = `${halfDayInfo.label}: Select a leave category to deduct 0.5 day.`;
          }
          focusTarget = 'endTime';
        }
      }
      if (isUnapprovedLate) {
        issues.push('Late (Approval Required)');
        if (!friendlyMessage) {
          friendlyMessage = 'Late arrival (08:16–08:30 AM) requires Manager Approval before claiming OP. Tick "Approved by Manager" to continue.';
          focusTarget = 'startTime';
        }
      }
      if (isUnapprovedEarlyDep) {
        issues.push('Early Dep. (Approval Required)');
        if (!friendlyMessage) {
          friendlyMessage = 'Early departure (03:16–04:44 PM) requires Manager Approval before claiming OP. Tick "Approved by Manager" to continue.';
          focusTarget = 'endTime';
        }
      }
      if (isUnapprovedOpOverTwoHours) {
        issues.push('OP > 2h (Approval Required)');
        if (!friendlyMessage) {
          friendlyMessage = 'Weekday OP exceeding 02:00 hours requires Manager Approval. Tick "Approved by Manager" to continue.';
          focusTarget = 'endTime';
        }
      }
      if (isMissingReason) {
        issues.push('Duties Required');
        if (!friendlyMessage) {
          friendlyMessage = 'Please describe the duties / nature of work for this OP entry.';
          focusTarget = 'reason';
        }
      }
      if (isDuplicateDate) {
        issues.push('Duplicate Date');
        if (!friendlyMessage) {
          friendlyMessage = `Date ${r.date} appears more than once. Change the date or remove the duplicate.`;
          focusTarget = 'date';
        }
      }
      if (isHolidayNotOverridden) {
        const isPlainSun = dow === 'Sun' && !holidayMap.has(safeDate.trim());
        issues.push(isPlainSun ? 'Sunday Work Disabled' : 'Holiday Work Disabled');
        if (!friendlyMessage) {
          friendlyMessage = isPlainSun
            ? 'Tick "I worked on this Sunday" to claim OP on this Sunday, or clear the times.'
            : 'Tick "I worked on this holiday" to claim OP on this holiday, or clear the times.';
          focusTarget = 'holidayOverride';
        }
      }

      return {
        hasIssue: issues.length > 0,
        hasSameSession: false,
        isMissingTimeOut,
        isMissingTimeIn,
        isZeroDuration,
        isMissingReason,
        isDuplicateDate,
        isHolidayNotOverridden,
        isSatShortHours: false,
        isUnapprovedLate,
        isUnapprovedEarlyDep,
        isUnapprovedOpOverTwoHours,
        isLateEarlyLimitExceeded,
        isHalfDayConflict,
        isHalfDayOutError,
        isHalfDayInError,
        isMissingHalfDayLeaveType,
        isMissingLeaveType: false,
        issues,
        primaryIssue: issues[0] || null,
        friendlyMessage,
        focusTarget,
      };
    }

    const inPeriod = hasStartTime ? parse24To12(safeStartTime).period : null;
    const outPeriod = hasEndTime ? parse24To12(safeEndTime).period : null;
    const startMins = hasStartTime ? timeStringToMinutes(safeStartTime) : -1;
    const endMins = hasEndTime ? timeStringToMinutes(safeEndTime) : -1;
    const isAllowedMiddayPm =
      startMins >= 720 && startMins <= 750 && outPeriod === 'PM' && endMins > startMins;
    const hasSameSession = Boolean(
      hasStartTime && hasEndTime && inPeriod === outPeriod && !isAllowedMiddayPm
    );

    // Untouched weekday rows carry the default shift startTime ('08:00') with blank endTime.
    // Only flag Missing Time Out when the user actively entered a custom startTime, or on Saturday / Holiday OT.
    const hasEnteredStartForOt = hasStartTime && (isSat || (isHol && !!r.isHolidayOverride) || safeStartTime !== defaultStart);
    const isMissingTimeOut = hasEnteredStartForOt && !hasEndTime;
    const isMissingTimeIn = !hasStartTime && hasEndTime;
    const isZeroDuration = Boolean(hasStartTime && hasEndTime && safeStartTime === safeEndTime);

    const hasClaimableResult =
      (r.totalMinutes || 0) > 0 ||
      (!!r.isHolidayOverride && (r.totalWorkMinutes || 0) > 0) ||
      (isSat && (r.totalWorkMinutes || 0) >= 360);

    const isMissingReason = Boolean(
      hasStartTime && hasEndTime && hasClaimableResult && !safeReason.trim()
    );
    const isDuplicateDate = Boolean(safeDate && (dateOccurrences.get(safeDate) || 0) > 1);
    const isHolidayNotOverridden = Boolean(isHol && !r.isHolidayOverride && hasTimes);
    const isSatShortHours = Boolean(isSat && !hasStartTime && !hasEndTime && (r.totalWorkMinutes || 0) > 0 && (r.totalWorkMinutes || 0) < 360);

    const issues: string[] = [];
    let friendlyMessage: string | null = null;
    let focusTarget: 'date' | 'reason' | 'startTime' | 'endTime' | 'holidayOverride' | null = null;

    if (hasSameSession) {
      issues.push(`Same Session (${inPeriod})`);
      friendlyMessage = `Time In and Time Out are both set to ${inPeriod}. Switch Time Out to ${inPeriod === 'AM' ? 'PM' : 'AM'}.`;
      focusTarget = 'endTime';
    }
    if (isMissingTimeOut) {
      issues.push('Missing Time Out');
      if (!friendlyMessage) {
        friendlyMessage = 'Time In is entered without a Time Out. Add Time Out, clear the entry, or mark Leave.';
        focusTarget = 'endTime';
      }
    }
    if (isMissingTimeIn) {
      issues.push('Missing Time In');
      if (!friendlyMessage) {
        friendlyMessage = 'Time Out is entered without a Time In. Select Time In or clear the entry.';
        focusTarget = 'startTime';
      }
    }
    if (isZeroDuration) {
      issues.push('Zero Duration');
      if (!friendlyMessage) {
        friendlyMessage = `Time In and Time Out are identical (${r.startTime}). Update one time or clear the entry.`;
        focusTarget = 'endTime';
      }
    }
    if (isHalfDayConflict) {
      issues.push('Half Day Conflict');
      if (!friendlyMessage) {
        friendlyMessage = halfDayInfo.isQuotaTriggered
          ? 'Conflict: Exceeding the monthly Late/Early Dep. limit triggers both Half Day sessions on this date. Mark this day as Full Day Leave instead.'
          : 'Conflict: Time In (08:31–12:30) and Time Out (12:30–15:15) trigger both Half Day sessions. Mark this day as Full Day Leave instead.';
        focusTarget = 'endTime';
      }
    }
    if (isHalfDayOutError) {
      issues.push('Out < Shift End');
      if (!friendlyMessage) {
        friendlyMessage = `Half Day (01ˢᵗ Session): Time Out must be marked on or after shift end (${effectiveShiftEnd}).`;
        focusTarget = 'endTime';
      }
    }
    if (isHalfDayInError) {
      issues.push('In > 08:30 AM');
      if (!friendlyMessage) {
        friendlyMessage = 'Half Day (02ⁿᵈ Session): Time In must be marked on or before 08:30 AM.';
        focusTarget = 'startTime';
      }
    }
    if (isMissingHalfDayLeaveType) {
      issues.push('Half Day Leave Required');
      if (!friendlyMessage) {
        if (halfDayInfo.isQuotaTriggered) {
          const maxMonthly = attendancePolicy.monthlyLateEarlyMaxTotal;
          friendlyMessage = `Monthly Late/Early Dep. limit exceeded (${rowLateEarlyStatus?.cumulativeAfterRow ?? maxMonthly}/${String(maxMonthly).padStart(2, '0')}): ${halfDayInfo.label} applies — select a leave category to deduct 0.5 day.`;
        } else {
          friendlyMessage = `${halfDayInfo.label}: Select a leave category to deduct 0.5 day.`;
        }
        focusTarget = 'endTime';
      }
    }
    if (isUnapprovedLate) {
      issues.push('Late (Approval Required)');
      if (!friendlyMessage) {
        friendlyMessage = `Late arrival (08:16–08:30 AM) requires Manager Approval before claiming ${isOpClaim ? 'OP' : 'OT'}. Tick "Approved by Manager" to continue.`;
        focusTarget = 'startTime';
      }
    }
    if (isUnapprovedEarlyDep) {
      issues.push('Early Dep. (Approval Required)');
      if (!friendlyMessage) {
        friendlyMessage = `Early departure (03:16–04:44 PM) requires Manager Approval before claiming ${isOpClaim ? 'OP' : 'OT'}. Tick "Approved by Manager" to continue.`;
        focusTarget = 'endTime';
      }
    }
    if (isMissingReason) {
      issues.push('Duties Required');
      if (!friendlyMessage) {
        friendlyMessage = `Please describe the duties / nature of work for this ${isOpClaim ? 'OP' : 'OT'} claim.`;
        focusTarget = 'reason';
      }
    }
    if (isDuplicateDate) {
      issues.push('Duplicate Date');
      if (!friendlyMessage) {
        friendlyMessage = `Date ${r.date} appears more than once. Change the date or remove the duplicate.`;
        focusTarget = 'date';
      }
    }
    if (isHolidayNotOverridden) {
      issues.push(isOpClaim ? 'Holiday OP Disabled' : 'Holiday OT Disabled');
      if (!friendlyMessage) {
        friendlyMessage = `Enable "I worked on this holiday" to claim Holiday ${isOpClaim ? 'OP' : 'OT'}, or clear the times.`;
        focusTarget = 'holidayOverride';
      }
    }
    if (isSatShortHours) {
      issues.push("Saturday < 6h");
      if (!friendlyMessage) {
        friendlyMessage = "Saturday full Day's Pay requires at least 6 hours, or enter Time In & Time Out for hourly OT.";
        focusTarget = 'endTime';
      }
    }

    return {
      hasIssue: issues.length > 0,
      hasSameSession,
      isMissingTimeOut,
      isMissingTimeIn,
      isZeroDuration,
      isMissingReason,
      isDuplicateDate,
      isHolidayNotOverridden,
      isSatShortHours,
      isUnapprovedLate,
      isUnapprovedEarlyDep,
      isUnapprovedOpOverTwoHours: false,
      isLateEarlyLimitExceeded,
      isHalfDayConflict,
      isHalfDayOutError,
      isHalfDayInError,
      isMissingHalfDayLeaveType,
      isMissingLeaveType: false,
      issues,
      primaryIssue: issues[0] || null,
      friendlyMessage,
      focusTarget,
    };
  };

  const rowsWithIssues = useMemo(() => {
    return rows.filter(r => getRowValidation(r).hasIssue);
  }, [rows, holidayMap, dateOccurrences, userShiftStartTime, userShiftEndTime, isOpClaim, monthlyLateEarlyData, attendancePolicy]);

  const rowsWithIssuesCount = rowsWithIssues.length;

  // Clear highlight automatically once user fixes all issues
  useEffect(() => {
    if (highlightedErrorRowId) {
      const targetRow = rows.find(r => r.id === highlightedErrorRowId);
      if (!targetRow || !getRowValidation(targetRow).hasIssue) {
        setHighlightedErrorRowId(null);
        if (rowsWithIssuesCount === 0 && validationError) {
          setValidationError(null);
        }
      }
    }
  }, [rows, highlightedErrorRowId, rowsWithIssuesCount]);

  // Surface claim validation / PDF errors in Dynamic Island
  useEffect(() => {
    if (validationError) {
      showIslandError(validationError, 'Claim Notice');
    }
  }, [validationError]);

  // Live-subscribe to users if admin (Admins only see users in their same branch; Super Admin sees all)
  useEffect(() => {
    if (!isAdmin) return;
    const unsub = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const list: any[] = [];
        snap.forEach((d) => {
          const data = d.data();
          list.push({ ...data, id: data.id || d.id, _docId: d.id });
        });
        const filtered = isSuperAdmin
          ? list
          : list.filter((u) => {
              if (u.id === currentUser?.uid || u.id === userProfile?.id) return true;
              const adminBranch = (userProfile?.branch || '').toLowerCase().trim();
              const userBranch = (u.branch || '').toLowerCase().trim();
              return adminBranch && userBranch && adminBranch === userBranch;
            });
        setAllUsers(filtered);
      },
      (err) => {
        console.warn('Could not subscribe to users list', err);
      }
    );
    return () => unsub();
  }, [isAdmin, isSuperAdmin, userProfile?.branch, userProfile?.id, currentUser?.uid]);

  // Check if admin is attempting to view or prepare a claim from another branch
  const isBranchForbidden = useMemo(() => {
    if (!initialClaim) return false;
    if (isSuperAdmin) return false;
    if (!isAdmin) {
      return initialClaim.userId !== currentUser?.uid && initialClaim.userId !== userProfile?.id;
    }
    // For regular admins: can view/edit own claims OR claims of staff from same branch
    if (initialClaim.userId === currentUser?.uid || initialClaim.userId === userProfile?.id) return false;
    const adminBranch = (userProfile?.branch || '').toLowerCase().trim();
    const claimBranch = (initialClaim.branch || '').toLowerCase().trim();
    if (!adminBranch || !claimBranch) return false;
    return adminBranch !== claimBranch;
  }, [initialClaim, isSuperAdmin, isAdmin, currentUser?.uid, userProfile?.id, userProfile?.branch]);

  // Target profile being edited (never fall back to admin's own profile when another user is selected)
  const targetProfile = useMemo(() => {
    if (isPreparingForOtherUser) {
      return selectedOtherUserProfile || null;
    }
    return allUsers.find(u => u.id === selectedUserId || u._docId === selectedUserId) || userProfile;
  }, [isPreparingForOtherUser, selectedOtherUserProfile, allUsers, selectedUserId, userProfile]);

  // Find the corporate RoleRate definition matching the user's role/designation
  const userRelevantRole = useMemo(() => {
    return matchUserRoleRate(targetProfile, roleRates, designation);
  }, [targetProfile, designation, roleRates]);

  const isUserExplicitlyLocked = Boolean(targetProfile ? targetProfile.isRatesLocked : userProfile?.isRatesLocked);

  const normalizeRoleKey = (val?: string | null) => (val || '').toLowerCase().trim();
  const targetRoleId = targetProfile?.roleId;
  const targetRoleNameKey = normalizeRoleKey(targetProfile?.roleName);
  const targetDesignationKey = normalizeRoleKey(targetProfile?.designation);
  const formDesignationKey = normalizeRoleKey(designation);
  const relevantRoleNameKey = normalizeRoleKey(userRelevantRole?.name);

  const matchedRoleById = targetRoleId ? roleRates.find(r => r.id === targetRoleId) : undefined;
  const isRoleLocked = matchedRoleById
    ? Boolean(matchedRoleById.isRatesLocked)
    : Boolean(
        userRelevantRole?.isRatesLocked ||
        (relevantRoleNameKey && roleRates.some(r => normalizeRoleKey(r.name) === relevantRoleNameKey && r.isRatesLocked)) ||
        (targetRoleNameKey && roleRates.some(r => normalizeRoleKey(r.name) === targetRoleNameKey && r.isRatesLocked)) ||
        (targetDesignationKey && roleRates.some(r => normalizeRoleKey(r.name) === targetDesignationKey && r.isRatesLocked)) ||
        (formDesignationKey && roleRates.some(r => {
          const rn = normalizeRoleKey(r.name);
          return Boolean(
            r.isRatesLocked &&
            (rn === formDesignationKey ||
              (rn.length > 2 && formDesignationKey.includes(rn)) ||
              (formDesignationKey.length > 2 && rn.includes(formDesignationKey)))
          );
        }))
      );

  const isTargetUserRatesLocked = isUserExplicitlyLocked || isRoleLocked;

  // Locked-rate designations (and locked user profiles) can ONLY claim Day's Pay on non-working days
  // including Saturdays, Sundays, and Holidays — they CANNOT claim hourly OT on non-working days.
  const isDaysPayOnlyNonWorking = !isOpClaim && isTargetUserRatesLocked;

  // Fixed rates for locked roles / profiles (read-only in New Claim)
  const lockedFixedRates = useMemo(() => {
    if (isOpClaim || !isTargetUserRatesLocked) return null;
    const roleHr = userRelevantRole?.hourlyRateWorkingDays;
    const roleDp = userRelevantRole?.daysPaymentNonWorkingDays;
    const userHr = targetProfile?.hourlyRate;
    const userDp = targetProfile?.daysPay;

    const resolvedHr = isRoleLocked
      ? (roleHr !== undefined && Number(roleHr) > 0 ? Number(roleHr) : Number(userHr || 0))
      : (userHr !== undefined && Number(userHr) > 0 ? Number(userHr) : Number(roleHr || 0));

    const resolvedDp = isRoleLocked
      ? (roleDp !== undefined && Number(roleDp) > 0 ? Number(roleDp) : Number(userDp || 0))
      : (userDp !== undefined && Number(userDp) > 0 ? Number(userDp) : Number(roleDp || 0));

    return {
      hourlyRate: Number.isFinite(resolvedHr) ? resolvedHr : 0,
      daysPay: Number.isFinite(resolvedDp) ? resolvedDp : 0,
    };
  }, [isOpClaim, isTargetUserRatesLocked, isRoleLocked, userRelevantRole, targetProfile]);

  // Role OP hourly rate & assigned shift cutoff (+1 hour after shift end for working weekdays)
  const resolvedRoleOpRate = useMemo(() => {
    const val = Number(userRelevantRole?.opRate || 0);
    return Number.isFinite(val) && val >= 0 ? Math.round(val * 100) / 100 : 0;
  }, [userRelevantRole]);

  const effectiveOpRate = useMemo(() => {
    if (opRate !== '' && Number.isFinite(Number(opRate)) && Number(opRate) >= 0) {
      return Number(opRate);
    }
    return resolvedRoleOpRate;
  }, [opRate, resolvedRoleOpRate]);

  const opAssignedShiftStart = useMemo(() => {
    const raw = toSafeStr(targetProfile?.shiftStartTime).trim();
    return /^\d{1,2}:\d{2}$/.test(raw) ? raw : '';
  }, [targetProfile?.shiftStartTime]);

  const opAssignedShiftEnd = useMemo(() => {
    const raw = toSafeStr(targetProfile?.shiftEndTime).trim();
    return /^\d{1,2}:\d{2}$/.test(raw) ? raw : '';
  }, [targetProfile?.shiftEndTime]);

  const opShiftCutoffTime = useMemo(
    () => (opAssignedShiftEnd ? getOpShiftCutoffTime(opAssignedShiftEnd) : null),
    [opAssignedShiftEnd]
  );

  // Visible rows for user-friendly Card View filtering
  const visibleCardRows = useMemo(() => {
    return rows
      .map((row, originalIndex) => ({ row, originalIndex }))
      .filter(({ row }) => {
        if (cardFilter === 'issues') {
          return getRowValidation(row).hasIssue;
        }
        if (cardFilter === 'leaves') {
          return Boolean(row.isLeave);
        }
        if (cardFilter === 'claimed') {
          if (row.halfDaySession) return false;
          if (isOpClaim) {
            return !row.isLeave && !(isRowHoliday(row) && !row.isHolidayOverride) && isOpRowClaimable(row);
          }
          const isSatRow = row.dayOfWeek === 'Sat' || getDayOfWeek(row.date) === 'Sat';
          const isHolRow = isRowHoliday(row);
          const isOtherRow = isSatRow || isHolRow;
          const isQualifiedSatDayPay = isSatRow && (!!row.isDaysPayment || isDaysPayOnlyNonWorking) && (row.totalWorkMinutes || 0) >= 360;
          const isQualifiedHolDayPay = isHolRow && !!row.isHolidayOverride && (row.totalWorkMinutes || 0) > 0;
          const hasValidOtRow = !(isDaysPayOnlyNonWorking && isOtherRow) && (row.totalMinutes || 0) > 0;
          return !row.isLeave && !(isHolRow && !row.isHolidayOverride) && (hasValidOtRow || isQualifiedSatDayPay || isQualifiedHolDayPay);
        }
        if (cardFilter === 'weekdays') {
          return isWeekdayWorkingDay(row);
        }
        if (cardFilter === 'nonworking') {
          return isOtherDayRow(row);
        }
        return true;
      });
  }, [rows, cardFilter, holidayMap, dateOccurrences, userShiftStartTime, isOpClaim, isDaysPayOnlyNonWorking]);

  // =========================================================================
  // HORIZONTAL CAROUSEL SCROLL ENGINE (Ease-out smooth scroll + swipe + arrows)
  // =========================================================================
  const updateHorizontalScrollState = () => {
    const container = horizontalScrollRef.current;
    if (!container) return;
    const { scrollLeft, scrollWidth, clientWidth } = container;
    setCanScrollLeft(scrollLeft > 6);
    setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 6);

    if (visibleCardRows.length > 0) {
      const containerRect = container.getBoundingClientRect();
      const viewportCenter = containerRect.left + containerRect.width / 2;
      let closestIdx = 0;
      let minDelta = Infinity;
      visibleCardRows.forEach(({ row }, idx) => {
        const el = rowElementRefs.current[row.id];
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const cardCenter = rect.left + rect.width / 2;
        const delta = Math.abs(cardCenter - viewportCenter);
        if (delta < minDelta) {
          minDelta = delta;
          closestIdx = idx;
        }
      });
      setActiveCarouselIdx(closestIdx);
    } else {
      setActiveCarouselIdx(0);
    }
  };

  const cancelHorizontalAnimation = () => {
    if (scrollAnimFrameRef.current !== null) {
      cancelAnimationFrame(scrollAnimFrameRef.current);
      scrollAnimFrameRef.current = null;
    }
    isProgrammaticScrollRef.current = false;
    if (horizontalScrollRef.current) {
      horizontalScrollRef.current.style.scrollSnapType = '';
    }
  };

  const smoothScrollHorizontalTo = (targetLeft: number, durationMs: number = 540, onComplete?: () => void) => {
    const container = horizontalScrollRef.current;
    if (!container) return;

    cancelHorizontalAnimation();

    const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
    const clampedTarget = Math.max(0, Math.min(maxScroll, targetLeft));
    const startLeft = container.scrollLeft;
    const distance = clampedTarget - startLeft;

    if (Math.abs(distance) < 2) {
      container.scrollLeft = clampedTarget;
      updateHorizontalScrollState();
      onComplete?.();
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      container.scrollLeft = clampedTarget;
      updateHorizontalScrollState();
      onComplete?.();
      return;
    }

    isProgrammaticScrollRef.current = true;
    container.style.scrollSnapType = 'none';

    const startTime = performance.now();
    // Smooth ease-out cubic deceleration curve
    const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

    const step = (now: number) => {
      if (!isProgrammaticScrollRef.current || !container.isConnected) {
        isProgrammaticScrollRef.current = false;
        scrollAnimFrameRef.current = null;
        return;
      }
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = easeOutCubic(progress);
      container.scrollLeft = startLeft + distance * eased;

      if (progress < 1) {
        scrollAnimFrameRef.current = requestAnimationFrame(step);
      } else {
        container.scrollLeft = clampedTarget;
        isProgrammaticScrollRef.current = false;
        scrollAnimFrameRef.current = null;
        container.style.scrollSnapType = '';
        updateHorizontalScrollState();
        onComplete?.();
      }
    };

    scrollAnimFrameRef.current = requestAnimationFrame(step);
  };

  useEffect(() => {
    return () => {
      if (scrollAnimFrameRef.current !== null) {
        cancelAnimationFrame(scrollAnimFrameRef.current);
        scrollAnimFrameRef.current = null;
      }
      isProgrammaticScrollRef.current = false;
    };
  }, []);

  const scrollToCardByRowId = (rowId: string, durationMs: number = 540, onComplete?: () => void) => {
    const container = horizontalScrollRef.current;
    const cardEl = rowElementRefs.current[rowId];
    if (!container || !cardEl) {
      onComplete?.();
      return;
    }
    const containerRect = container.getBoundingClientRect();
    const cardRect = cardEl.getBoundingClientRect();
    const cardOffsetInTrack = cardRect.left - containerRect.left + container.scrollLeft;
    const centeredLeft = cardOffsetInTrack - (container.clientWidth - cardEl.offsetWidth) / 2;
    smoothScrollHorizontalTo(centeredLeft, durationMs, onComplete);
  };

  const scrollCarouselByStep = (direction: 'left' | 'right') => {
    const container = horizontalScrollRef.current;
    if (!container || visibleCardRows.length === 0) return;

    const isNarrow = container.clientWidth < 768;
    if (isNarrow) {
      const nextIdx = Math.max(
        0,
        Math.min(visibleCardRows.length - 1, activeCarouselIdx + (direction === 'right' ? 1 : -1))
      );
      const targetRow = visibleCardRows[nextIdx]?.row;
      if (targetRow) {
        scrollToCardByRowId(targetRow.id, 460);
        return;
      }
    }

    const firstEl = rowElementRefs.current[visibleCardRows[0].row.id];
    const cardStep = firstEl ? firstEl.offsetWidth + 16 : 360;
    const stepDistance = Math.max(cardStep, Math.floor(container.clientWidth * 0.72));
    const targetLeft = container.scrollLeft + (direction === 'right' ? stepDistance : -stepDistance);
    smoothScrollHorizontalTo(targetLeft, 480);
  };

  const autoScrollToNextCard = (completedRowId: string) => {
    const currentIdx = visibleCardRows.findIndex(({ row }) => row.id === completedRowId);
    if (currentIdx === -1 || currentIdx >= visibleCardRows.length - 1) return;
    const nextRow = visibleCardRows[currentIdx + 1]?.row;
    if (!nextRow) return;
    scrollToCardByRowId(nextRow.id, 580);
  };

  // Sync horizontal scroll arrows & active card indicator on resize/filter/row changes
  useEffect(() => {
    const timer = setTimeout(() => {
      updateHorizontalScrollState();
    }, 60);
    const handleResize = () => updateHorizontalScrollState();
    window.addEventListener('resize', handleResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
    };
  }, [visibleCardRows.length, cardFilter, rows]);

  // Desktop mouse drag-to-scroll handlers on empty areas of the horizontal track
  const handleCarouselMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, button, select, textarea, label, a, [role="button"]')) {
      return;
    }
    const container = horizontalScrollRef.current;
    if (!container) return;
    cancelHorizontalAnimation();
    dragScrollRef.current = {
      active: true,
      startX: e.clientX,
      startScrollLeft: container.scrollLeft,
      moved: false,
    };
  };

  useEffect(() => {
    const handleWindowMouseMove = (e: MouseEvent) => {
      if (!dragScrollRef.current.active) return;
      const container = horizontalScrollRef.current;
      if (!container) return;
      const deltaX = e.clientX - dragScrollRef.current.startX;
      if (Math.abs(deltaX) > 4) {
        dragScrollRef.current.moved = true;
      }
      container.scrollLeft = dragScrollRef.current.startScrollLeft - deltaX;
    };

    const handleWindowMouseUp = () => {
      if (!dragScrollRef.current.active) return;
      dragScrollRef.current.active = false;
      updateHorizontalScrollState();
    };

    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowMouseUp);
    };
  }, [visibleCardRows]);

  // Helper: Detect if a date card has complete data (Time In, Time Out, Reason, and zero errors)
  const isRowCompleteWithData = (r: OvertimeRow): boolean => {
    if (!r || r.isLeave) return false;
    const isHol = isRowHoliday(r);
    if (isHol && !r.isHolidayOverride) return false;
    const hasIn = Boolean(toSafeStr(r.startTime).trim());
    const hasOut = Boolean(toSafeStr(r.endTime).trim());
    const hasReason = Boolean(toSafeStr(r.reason).trim());
    if (!hasIn || !hasOut || !hasReason) return false;
    return !getRowValidation(r).hasIssue;
  };

  // Auto-scroll smoothly (ease-out) to next date card whenever a date transitions to complete (In + Out + Reason)
  useEffect(() => {
    const nextCompleteSet = new Set<string>();
    for (const r of rows) {
      if (isRowCompleteWithData(r)) {
        nextCompleteSet.add(r.id);
      }
    }

    if (!hasInitializedCompleteMapRef.current || !hasUserModifiedRef.current) {
      prevCompleteRowIdsRef.current = nextCompleteSet;
      hasInitializedCompleteMapRef.current = true;
      return;
    }

    const lastEdit = lastEditedMetaRef.current;
    if (lastEdit) {
      const { rowId, field } = lastEdit;
      const wasComplete = prevCompleteRowIdsRef.current.has(rowId);
      const isNowComplete = nextCompleteSet.has(rowId);

      if (!wasComplete && isNowComplete) {
        if (reasonIdleTimerRef.current) {
          clearTimeout(reasonIdleTimerRef.current);
          reasonIdleTimerRef.current = null;
        }

        if (openTimePickerCountRef.current > 0) {
          // Wait until user finishes & closes the Time Picker modal
          pendingAutoAdvanceRowIdRef.current = rowId;
        } else if (
          field === 'reason' &&
          typeof document !== 'undefined' &&
          document.activeElement === reasonInputRefs.current[rowId]
        ) {
          // Wait for Enter / blur or typing pause so we don't jump mid-word
          pendingReasonBlurAdvanceRef.current = rowId;
          reasonIdleTimerRef.current = setTimeout(() => {
            pendingReasonBlurAdvanceRef.current = null;
            reasonIdleTimerRef.current = null;
            const inputEl = reasonInputRefs.current[rowId];
            if (inputEl && document.activeElement === inputEl) {
              inputEl.blur();
            }
            autoScrollToNextCard(rowId);
          }, 1450);
        } else {
          setTimeout(() => {
            autoScrollToNextCard(rowId);
          }, 220);
        }
      } else if (!isNowComplete) {
        if (pendingAutoAdvanceRowIdRef.current === rowId) {
          pendingAutoAdvanceRowIdRef.current = null;
        }
        if (pendingReasonBlurAdvanceRef.current === rowId) {
          pendingReasonBlurAdvanceRef.current = null;
        }
      }
    }

    prevCompleteRowIdsRef.current = nextCompleteSet;
  }, [rows, visibleCardRows]);

  const handleTimePickerOpenChange = (rowId: string, isOpen: boolean) => {
    if (isOpen) {
      openTimePickerCountRef.current += 1;
    } else {
      openTimePickerCountRef.current = Math.max(0, openTimePickerCountRef.current - 1);
      if (openTimePickerCountRef.current === 0 && pendingAutoAdvanceRowIdRef.current === rowId) {
        const targetId = pendingAutoAdvanceRowIdRef.current;
        pendingAutoAdvanceRowIdRef.current = null;
        setTimeout(() => {
          const targetRow = rows.find(r => r.id === targetId);
          if (targetRow && isRowCompleteWithData(targetRow)) {
            autoScrollToNextCard(targetId);
          }
        }, 220);
      }
    }
  };

  // Smooth auto-scroll (vertical + horizontal ease-out) & focus helper for validation errors
  const scrollToErrorTarget = (target: {
    type: 'employeeName' | 'row' | 'timesheet';
    rowId?: string;
    focusField?: 'date' | 'reason' | 'startTime' | 'endTime' | 'holidayOverride' | null;
  }) => {
    if (target.type === 'row' && target.rowId) {
      const targetRowId = target.rowId;
      setHighlightedErrorRowId(targetRowId);
      setTimeout(() => {
        const sectionEl = timesheetSectionRef.current;
        if (sectionEl) {
          sectionEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        setTimeout(() => {
          scrollToCardByRowId(targetRowId, 560, () => {
            if (target.focusField === 'reason') {
              reasonInputRefs.current[targetRowId]?.focus({ preventScroll: true });
            } else if (target.focusField === 'date') {
              dateInputRefs.current[targetRowId]?.focus({ preventScroll: true });
            }
          });
        }, 140);
      }, 90);
      return;
    }
    if (target.type === 'employeeName') {
      setHighlightedErrorRowId(null);
      setTimeout(() => {
        employeeHeaderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
      return;
    }
    setHighlightedErrorRowId(null);
    setTimeout(() => {
      const scrollTarget = validationBannerRef.current || timesheetSectionRef.current;
      scrollTarget?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (visibleCardRows.length > 0) {
        const firstWorkRow = visibleCardRows.find(({ row }) => !row.isLeave && !isRowHoliday(row)) || visibleCardRows[0];
        if (firstWorkRow) {
          setTimeout(() => {
            scrollToCardByRowId(firstWorkRow.row.id, 520);
          }, 160);
        }
      }
    }, 80);
  };



  // Admins/Super Admins can always edit/override rates in New Claim; standard users can edit only when rates are unlocked (disabled while submitted & locked)
  const canEditRates = !isOpClaim && !isSubmittedLocked && (isAdmin || isSuperAdmin || !isTargetUserRatesLocked);

  // Sync profile details into form without wiping user-entered rows on async roleRates/allUsers updates
  useEffect(() => {
    const initialUid = toSafeStr(initialClaim?.userId).trim();
    const hasAdminSwitchedUser = Boolean(
      initialClaim &&
        isAdmin &&
        selectedUserId &&
        initialUid &&
        selectedUserId.trim() !== initialUid
    );
    const claimKey =
      initialClaim && !hasAdminSwitchedUser
        ? `edit:${initialClaim.id || 'unknown'}`
        : `new:${selectedUserId || userProfile?.id || ''}`;
    const isNewContext = initializedClaimKeyRef.current !== claimKey;

    if (initialClaim && !hasAdminSwitchedUser) {
      if (!isNewContext) return;
      initializedClaimKeyRef.current = claimKey;

      const isInitSubmitted = initialClaim.status !== 'draft';
      hasUserModifiedRef.current = false;
      hasRateOverrideRef.current = true;
      setHasUserModified(false);
      setHasUnsavedChanges(false);
      lastSavedHashRef.current = '';
      isSubmittedRef.current = isInitSubmitted;
      setLoadedClaimStatus(isInitSubmitted ? 'submitted' : 'draft');
      setIsEditUnlocked(false);
      setLastSubmittedSnapshot(isInitSubmitted ? initialClaim : null);
      setReplaceConfirmMode(null);
      setClaimToReplace(null);

      const safeMonth = initialClaim.month && MONTH_NAMES.includes(initialClaim.month)
        ? initialClaim.month
        : MONTH_NAMES[new Date().getMonth()];
      const safeYear =
        typeof initialClaim.year === 'number' && Number.isFinite(initialClaim.year) && initialClaim.year >= 1900 && initialClaim.year <= 2100
          ? initialClaim.year
          : new Date().getFullYear();

      const resolvedUid = toSafeStr(initialClaim.userId, currentUser?.uid || '');

      setSelectedUserId(resolvedUid);
      setEmployeeName(toSafeStr(initialClaim.employeeName));
      setEmployeeNumber(toSafeStr(initialClaim.employeeNumber));
      setDesignation(toSafeStr(initialClaim.designation));
      setBranch(toSafeStr(initialClaim.branch, 'Head Office'));
      setDepartment(toSafeStr(initialClaim.department, 'IT & Infrastructure Operations'));
      setClaimType(initialClaim.claimType || 'OT');
      setClaimMonth(safeMonth);
      setClaimYear(safeYear);
      setClaimDate(resolveClaimDateKey(initialClaim));
      setRows(
        isInitSubmitted
          ? mergeSavedClaimIntoMonthRows(initialClaim)
          : Array.isArray(initialClaim.rows)
          ? initialClaim.rows
          : []
      );
      setTotalRemuneration(toSafeRate(initialClaim.totalRemuneration));
      setHourlyRate(toSafeRate(initialClaim.hourlyRate));
      setDaysPay(toSafeRate(initialClaim.daysPay));
      setHourlyRateNonWorkingDays(toSafeRate(initialClaim.hourlyRateNonWorkingDays));
      setOtPaymentDueB(toSafeRate(initialClaim.otPaymentDueB));
      setOpRate(initialClaim.opRate !== undefined ? toSafeRate(initialClaim.opRate) : '');
      setActiveClaimId(toSafeStr(initialClaim.id));
      setActiveClaimNumber(toSafeStr(initialClaim.claimNumber));
      if (initialClaim.status === 'draft') {
        setLastAutoSaveTime(new Date(initialClaim.updatedAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      }
      return;
    }

    // If same new-claim user context and user has already started entering data, never overwrite rows or edited rates
    if (!isNewContext && (hasUserModifiedRef.current || loadedClaimStatus === 'submitted')) {
      return;
    }

    if (isNewContext) {
      initializedClaimKeyRef.current = claimKey;
      hasUserModifiedRef.current = false;
      hasRateOverrideRef.current = false;
      setHasUserModified(false);
      setHasUnsavedChanges(false);
      lastSavedHashRef.current = '';
      isSubmittedRef.current = false;
      setLoadedClaimStatus('new');
      setIsEditUnlocked(false);
      setLastSubmittedSnapshot(null);
      setReplaceConfirmMode(null);
      setClaimToReplace(null);
      setActiveClaimId('');
      setActiveClaimNumber('');
    }

    const nextClaimType: ClaimType = targetProfile?.claimType === 'OP' ? 'OP' : 'OT';

    if (targetProfile) {
      setEmployeeName(toSafeStr(targetProfile.name));
      setEmployeeNumber(
        toSafeStr(targetProfile.employeeNumber || targetProfile.pfNumber)
          .trim()
          .toUpperCase()
      );
      setDesignation(toSafeStr(targetProfile.designation));
      setBranch(toSafeStr(targetProfile.branch, 'Head Office'));
      setDepartment(toSafeStr(targetProfile.department, 'IT & Infrastructure Operations'));
      setClaimType(nextClaimType);

      if (nextClaimType === 'OP') {
        // Isolate OP (Form 10610) from Form 10756 OT limits, OT rates, and Day's Pay;
        // preserve assigned duty shift times when present so OP starts +1h after shift end.
        setIsSpecialAssignedOt(false);
        setTotalRemuneration('');
        setHourlyRate('');
        setDaysPay('');
        setHourlyRateNonWorkingDays('');
        setOtPaymentDueB('');
        setUserShiftStartTime(toSafeStr(targetProfile.shiftStartTime).trim() || GENERAL_SHIFT_START);
        setUserShiftEndTime(toSafeStr(targetProfile.shiftEndTime).trim() || GENERAL_SHIFT_END);
        if (isNewContext) {
          setOpRate(resolvedRoleOpRate > 0 ? resolvedRoleOpRate : '');
        }
      } else {
        setMaxOtLimitHours(
          typeof targetProfile.maxOtHoursPerDay === 'number' && Number.isFinite(targetProfile.maxOtHoursPerDay)
            ? targetProfile.maxOtHoursPerDay
            : 2.0
        );
        setUserShiftStartTime(toSafeStr(targetProfile.shiftStartTime).trim() || GENERAL_SHIFT_START);
        setUserShiftEndTime(toSafeStr(targetProfile.shiftEndTime).trim() || GENERAL_SHIFT_END);

        if (isNewContext) {
          if (isTargetUserRatesLocked && lockedFixedRates) {
            setHourlyRate(lockedFixedRates.hourlyRate);
            setDaysPay(lockedFixedRates.daysPay);
            setHourlyRateNonWorkingDays(0);
            setTotalRemuneration('');
          } else {
            setHourlyRate('');
            setDaysPay('');
            setHourlyRateNonWorkingDays('');
            setTotalRemuneration('');
          }
        }
      }
    }

    // Only reset period to Last Month and generate initial clean rows when entering a fresh new claim context
    if (isNewContext) {
      const lastPeriod = getPreviousCalendarMonth();
      setClaimMonth(lastPeriod.month);
      setClaimYear(lastPeriod.year);
      setClaimDate(getLocalDateKey());
      setRows(generateFullMonthRows(lastPeriod.month, lastPeriod.year, nextClaimType === 'OP' ? false : isSpecialAssignedOt, nextClaimType));
    }
  }, [initialClaim, userProfile, selectedUserId, allUsers, roleRates]);

  // Enforce fixed rates whenever target role or profile is locked (preserve admin overrides & submitted claim snapshots)
  useEffect(() => {
    if (isOpClaim || !isTargetUserRatesLocked || !lockedFixedRates) return;
    if ((initialClaim && initialClaim.status !== 'draft') || loadedClaimStatus === 'submitted') return;
    if ((isAdmin || isSuperAdmin) && hasRateOverrideRef.current) return;
    setHourlyRate(lockedFixedRates.hourlyRate);
    setDaysPay(lockedFixedRates.daysPay);
    setHourlyRateNonWorkingDays(0);
  }, [isOpClaim, isTargetUserRatesLocked, lockedFixedRates, initialClaim, loadedClaimStatus, isAdmin, isSuperAdmin]);

  // Keep OP hourly rate synced to the user's assigned role rate unless Super Admin manually overrode or viewing a submitted snapshot
  useEffect(() => {
    if (!isOpClaim) return;
    if ((initialClaim && initialClaim.status !== 'draft') || loadedClaimStatus === 'submitted') {
      const snapOpRate = lastSubmittedSnapshot?.opRate ?? initialClaim?.opRate;
      if (snapOpRate === undefined && resolvedRoleOpRate > 0 && opRate === '') {
        setOpRate(resolvedRoleOpRate);
      }
      return;
    }
    if (isSuperAdmin && hasRateOverrideRef.current) return;
    setOpRate(resolvedRoleOpRate);
  }, [isOpClaim, resolvedRoleOpRate, initialClaim, loadedClaimStatus, lastSubmittedSnapshot, isSuperAdmin]);

  // Fetch & display Last Month's submitted OT rates for reference in New Claim (only for rates-unlocked users)
  useEffect(() => {
    if (isOpClaim || isTargetUserRatesLocked) {
      setLastMonthRates(null);
      setLoadingLastMonthRates(false);
      return;
    }
    const effectiveUid = toSafeStr(selectedUserId || currentUser?.uid || userProfile?.id).trim();
    if (!effectiveUid) {
      setLastMonthRates(null);
      return;
    }

    const curMonthIdx = MONTH_NAMES.indexOf(claimMonth);
    const safeMonthIdx = curMonthIdx >= 0 ? curMonthIdx : new Date().getMonth();
    const safeYear = Number.isFinite(claimYear) ? claimYear : new Date().getFullYear();
    const prevMonthIdx = safeMonthIdx === 0 ? 11 : safeMonthIdx - 1;
    const prevYear = safeMonthIdx === 0 ? safeYear - 1 : safeYear;
    const prevMonthName = MONTH_NAMES[prevMonthIdx];

    let cancelled = false;
    setLoadingLastMonthRates(true);

    (async () => {
      try {
        const localList = getClaims(effectiveUid);
        let cloudList: ClaimRecord[] = [];
        try {
          const q = query(collection(db, 'claims'), where('userId', '==', effectiveUid));
          const snap = await getDocs(q);
          cloudList = snap.docs.map(d => ({ ...d.data(), id: d.id } as ClaimRecord));
        } catch (err) {
          console.warn('Last month rates query note:', err);
        }

        if (cancelled) return;

        const merged = new Map<string, ClaimRecord>();
        cloudList.forEach(c => merged.set(c.id, c));
        localList.forEach(c => {
          if (!merged.has(c.id)) merged.set(c.id, c);
        });

        const withRates = Array.from(merged.values()).filter(c => {
          if (!c || c.status === 'draft' || c.claimType === 'OP') return false;
          const hasHr = typeof c.hourlyRate === 'number' && Number.isFinite(c.hourlyRate);
          const hasDp = typeof c.daysPay === 'number' && Number.isFinite(c.daysPay);
          return hasHr || hasDp;
        });

        const sortNewestFirst = (a: ClaimRecord, b: ClaimRecord) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime();

        const exactMatches = withRates
          .filter(c => c.month === prevMonthName && Number(c.year) === prevYear)
          .sort(sortNewestFirst);

        if (exactMatches.length > 0) {
          const match = exactMatches[0];
          setLastMonthRates({
            hourlyRate: typeof match.hourlyRate === 'number' && Number.isFinite(match.hourlyRate) ? match.hourlyRate : undefined,
            daysPay: typeof match.daysPay === 'number' && Number.isFinite(match.daysPay) ? match.daysPay : undefined,
            month: match.month,
            year: Number(match.year) || prevYear,
            isExactPrevMonth: true,
          });
          return;
        }

        const currentPeriodScore = safeYear * 12 + safeMonthIdx;
        const priorMatches = withRates
          .map(c => {
            const mIdx = MONTH_NAMES.indexOf(c.month);
            const yNum = Number(c.year) || 0;
            const score = yNum * 12 + (mIdx >= 0 ? mIdx : 0);
            return { claim: c, score };
          })
          .filter(item => item.score < currentPeriodScore)
          .sort((a, b) => (b.score !== a.score ? b.score - a.score : sortNewestFirst(a.claim, b.claim)));

        if (priorMatches.length > 0) {
          const match = priorMatches[0].claim;
          setLastMonthRates({
            hourlyRate: typeof match.hourlyRate === 'number' && Number.isFinite(match.hourlyRate) ? match.hourlyRate : undefined,
            daysPay: typeof match.daysPay === 'number' && Number.isFinite(match.daysPay) ? match.daysPay : undefined,
            month: match.month,
            year: Number(match.year) || prevYear,
            isExactPrevMonth: false,
          });
          return;
        }

        setLastMonthRates(null);
      } finally {
        if (!cancelled) setLoadingLastMonthRates(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedUserId, currentUser?.uid, userProfile?.id, claimMonth, claimYear, isOpClaim, isTargetUserRatesLocked]);

  // Generate full month of dates and flag holidays & weekends
  function generateFullMonthRows(
    targetMonth: string,
    targetYear: number,
    specialOt: boolean = isSpecialAssignedOt,
    overrideClaimType?: ClaimType
  ): OvertimeRow[] {
    const forOp = (overrideClaimType || effectiveClaimType) === 'OP';
    const safeYear = Number.isFinite(targetYear) && targetYear >= 1900 && targetYear <= 2100
      ? targetYear
      : getPreviousCalendarMonth().year;
    const monthIndex = MONTH_NAMES.indexOf(targetMonth);
    const validMonth = monthIndex >= 0 ? monthIndex : getPreviousCalendarMonth().monthIndex;
    const daysInMonth = getDaysInMonth(safeYear, validMonth);
    const mStr = String(validMonth + 1).padStart(2, '0');
    const safeHolidayReason = toSafeStr(defaultHolidayReason).trim();
    const safeSaturdayReason = toSafeStr(defaultSaturdayReason).trim();
    const safeWeekdayReason = toSafeStr(defaultWeekdayReason).trim();

    const fullRows: OvertimeRow[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const dStr = String(day).padStart(2, '0');
      const dateStr = `${safeYear}-${mStr}-${dStr}`;
      const dow = getDayOfWeek(dateStr);
      const isSun = dow === 'Sun';
      const isSat = dow === 'Sat';
      const hol = holidayMap.get(dateStr);
      const isHol = !!hol || isSun;
      const holidayTitle = hol?.name || (isSun ? 'Sunday' : isSat ? 'Saturday' : undefined);

      fullRows.push({
        id: 'row_' + Math.random().toString(36).substring(2, 9),
        date: dateStr,
        dayOfWeek: dow,
        startTime: forOp ? '' : ((isHol || isSat) ? '' : (userShiftStartTime || GENERAL_SHIFT_START)),
        endTime: '',
        breakMinutes: 0,
        isOvernight: false,
        isWeekend: isSat || isSun,
        isHoliday: isHol,
        holidayName: holidayTitle,
        isHolidayOverride: false,
        isSpecialAssignment: forOp ? false : specialOt,
        totalWorkMinutes: 0,
        rawOtMinutes: 0,
        totalMinutes: 0,
        totalFormatted: isHol ? '' : '00:00',
        reason: isHol
          ? (safeHolidayReason || hol?.name || (isSun ? 'Sunday' : 'Holiday'))
          : (isSat
              ? (forOp
                  ? (safeSaturdayReason && safeSaturdayReason !== 'Saturday Duty' ? safeSaturdayReason : '')
                  : (safeSaturdayReason || 'Saturday Duty'))
              : safeWeekdayReason),
      });
    }
    return fullRows;
  }

  // Merge a saved claim's rows & timesheetSnapshotRows back into a full chronological month of date cards
  // so attended-but-no-OT/OP entries, leaves, holidays, and blank days are all faithfully displayed.
  function mergeSavedClaimIntoMonthRows(claim: ClaimRecord): OvertimeRow[] {
    const safeMonth =
      claim.month && MONTH_NAMES.includes(claim.month)
        ? claim.month
        : getPreviousCalendarMonth().month;
    const safeYear =
      typeof claim.year === 'number' && Number.isFinite(claim.year) && claim.year >= 1900 && claim.year <= 2100
        ? claim.year
        : getPreviousCalendarMonth().year;
    const cType: ClaimType = claim.claimType === 'OP' ? 'OP' : 'OT';
    const savedPrimaryRows = Array.isArray(claim.rows) ? claim.rows : [];
    const savedSnapshotRows = Array.isArray(claim.timesheetSnapshotRows) ? claim.timesheetSnapshotRows : [];
    const hasSpecial = cType !== 'OP' && savedPrimaryRows.some(r => Boolean(r?.isSpecialAssignment));

    const baseRows = generateFullMonthRows(safeMonth, safeYear, hasSpecial, cType);
    const byDate = new Map<string, OvertimeRow[]>();
    baseRows.forEach(r => {
      byDate.set(r.date, [r]);
    });

    const extraBlankDateRows: OvertimeRow[] = [];

    // First overlay snapshot rows (leaves, half-days, attended-but-no-OT/OP rows on older records)
    savedSnapshotRows.forEach(r => {
      if (!r) return;
      const d = toSafeStr(r.date).trim();
      if (!d) return;
      const normalized: OvertimeRow = {
        ...r,
        id: r.id || 'row_' + Math.random().toString(36).substring(2, 9),
        dayOfWeek: r.dayOfWeek || getDayOfWeek(d),
      };
      byDate.set(d, [normalized]);
    });

    // Then overlay primary claim rows (these win for the same date; preserve duplicate dates if present)
    const primaryGrouped = new Map<string, OvertimeRow[]>();
    savedPrimaryRows.forEach(r => {
      if (!r) return;
      const d = toSafeStr(r.date).trim();
      const normalized: OvertimeRow = {
        ...r,
        id: r.id || 'row_' + Math.random().toString(36).substring(2, 9),
        dayOfWeek: r.dayOfWeek || (d ? getDayOfWeek(d) : ''),
      };
      if (!d) {
        extraBlankDateRows.push(normalized);
        return;
      }
      const list = primaryGrouped.get(d) || [];
      list.push(normalized);
      primaryGrouped.set(d, list);
    });

    primaryGrouped.forEach((list, d) => {
      byDate.set(d, list);
    });

    const merged: OvertimeRow[] = [];
    byDate.forEach(list => merged.push(...list));
    merged.push(...extraBlankDateRows);
    return sortRowsByDateChronological(merged);
  }

  // Finds if an uncompleted draft exists for the given user, month, and year.
  // Reuses that draft document so that at most ONE draft per month ever exists!
  const findAndApplyMonthDraft = async (
    targetMonth: string,
    targetYear: number,
    customUid?: string,
    customPf?: string
  ): Promise<boolean> => {
    if (initialClaim) return false;
    const effectiveUid =
      customUid ||
      (isPreparingForOtherUser
        ? selectedOtherUserProfile?.id || selectedUserId
        : selectedUserId || userProfile?.id || currentUser?.uid) ||
      '';
    const effectivePf = toSafeStr(
      customPf ||
        (isPreparingForOtherUser
          ? employeeNumber || selectedOtherUserProfile?.employeeNumber || selectedOtherUserProfile?.pfNumber || ''
          : employeeNumber || userProfile?.employeeNumber || userProfile?.pfNumber || '')
    )
      .trim()
      .toUpperCase();
    const cleanUid = (effectiveUid || 'usr').replace(/[^a-zA-Z0-9_-]/g, '_');
    const deterministicDraftId = 'clm_draft_' + cleanUid + '_' + targetYear + '_' + targetMonth.toLowerCase();

    // 1. Check local storage first (only for the signed-in user's own sheets)
    const localClaims = isPreparingForOtherUser ? [] : getClaims(effectiveUid);
    const localDrafts = localClaims.filter(
      c =>
        c.status === 'draft' &&
        c.month === targetMonth &&
        c.year === targetYear &&
        (c.userId === effectiveUid ||
          (effectivePf && toSafeStr(c.employeeNumber).trim().toUpperCase() === effectivePf))
    );

    // 2. Check Firestore for latest drafts
    let cloudDrafts: ClaimRecord[] = [];
    try {
      if (effectiveUid) {
        const q = query(
          collection(db, 'claims'),
          where('status', '==', 'draft'),
          where('month', '==', targetMonth),
          where('year', '==', targetYear),
          where('userId', '==', effectiveUid)
        );
        const snap = await getDocs(q);
        cloudDrafts = snap.docs.map(d => ({ ...d.data(), id: d.id } as ClaimRecord));
      }
    } catch (err) {
      console.warn('Draft query notice:', err);
    }

    // Combine and deduplicate
    const combined = new Map<string, ClaimRecord>();
    cloudDrafts.forEach(d => combined.set(d.id, d));
    localDrafts.forEach(d => {
      if (!combined.has(d.id)) combined.set(d.id, d);
    });

    const matchingDrafts = Array.from(combined.values()).sort(
      (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
    );

    if (matchingDrafts.length > 0) {
      const primaryDraft = matchingDrafts[0];
      setActiveClaimId(primaryDraft.id);
      setActiveClaimNumber(primaryDraft.claimNumber);
      if (primaryDraft.rows && primaryDraft.rows.length > 0) {
        setRows(primaryDraft.rows);
      } else {
        setRows(generateFullMonthRows(targetMonth, targetYear, isSpecialAssignedOt));
      }
      if (primaryDraft.employeeName) setEmployeeName(primaryDraft.employeeName);
      if (primaryDraft.employeeNumber) setEmployeeNumber(primaryDraft.employeeNumber);
      if (primaryDraft.designation) setDesignation(primaryDraft.designation);
      if (primaryDraft.branch) setBranch(primaryDraft.branch);
      if (primaryDraft.department) setDepartment(primaryDraft.department);
      if (primaryDraft.claimType) setClaimType(primaryDraft.claimType);
      if (primaryDraft.otPaymentDueB !== undefined) setOtPaymentDueB(primaryDraft.otPaymentDueB);
      // Only restore draft's custom rates if user is an admin or if rates are unlocked
      if (canEditRates) {
        if (primaryDraft.hourlyRate !== undefined || primaryDraft.daysPay !== undefined) {
          hasRateOverrideRef.current = true;
        }
        if (primaryDraft.hourlyRate !== undefined) setHourlyRate(primaryDraft.hourlyRate);
        if (primaryDraft.daysPay !== undefined) setDaysPay(primaryDraft.daysPay);
        if (primaryDraft.hourlyRateNonWorkingDays !== undefined) setHourlyRateNonWorkingDays(primaryDraft.hourlyRateNonWorkingDays);
        if (primaryDraft.totalRemuneration !== undefined) setTotalRemuneration(primaryDraft.totalRemuneration);
      }

      const timeFormatted = new Date(primaryDraft.updatedAt || Date.now()).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
      setLastAutoSaveTime(timeFormatted);
      setDraftToastMessage('Loaded uncompleted draft for ' + targetMonth + ' ' + targetYear + ' (' + primaryDraft.claimNumber + '). Changes will update this draft.');
      setTimeout(() => setDraftToastMessage(null), 4000);

      // Clean up any extra duplicate drafts for this user & month so ONLY ONE draft exists!
      if (matchingDrafts.length > 1) {
        const extraDrafts = matchingDrafts.slice(1);
        for (const extra of extraDrafts) {
          deleteClaim(extra.id, effectiveUid);
          try {
            await deleteDoc(doc(db, 'claims', extra.id));
          } catch (_) {}
        }
      }
      return true;
    }

    // No existing draft for this month: set deterministic ID so future auto-saves target this single draft
    setActiveClaimId(deterministicDraftId);
    setActiveClaimNumber(
      'CLM-' + targetYear + '-' + String(MONTH_NAMES.indexOf(targetMonth) + 1).padStart(2, '0') + '-' + Math.floor(100 + Math.random() * 900)
    );
    return false;
  };

  // Check if a submitted claim already exists for the currently selected user + month + year.
  // Never locks a fresh New Claim sheet — instead prompts a replacement confirmation upon Submit / Download.
  const existingSameMonthSubmittedClaim = useMemo(() => {
    if (isSubmittedClaim) return null;
    const effectiveUid = toSafeStr(
      isPreparingForOtherUser
        ? selectedOtherUserProfile?.id || selectedUserId
        : selectedUserId || userProfile?.id || currentUser?.uid
    ).trim();
    const effectivePf = toSafeStr(
      isPreparingForOtherUser
        ? employeeNumber || selectedOtherUserProfile?.employeeNumber || selectedOtherUserProfile?.pfNumber || ''
        : employeeNumber || userProfile?.employeeNumber || userProfile?.pfNumber || ''
    )
      .trim()
      .toUpperCase();
    if (!effectiveUid && !effectivePf) return null;

    const combined = new Map<string, ClaimRecord>();
    userClaimsHistory.forEach(c => {
      if (c?.id) combined.set(c.id, c);
    });
    if (!isPreparingForOtherUser) {
      getClaims(effectiveUid).forEach(c => {
        if (c?.id && !combined.has(c.id)) combined.set(c.id, c);
      });
    }

    const matches = Array.from(combined.values())
      .filter(
        c =>
          c &&
          c.status !== 'draft' &&
          c.month === claimMonth &&
          Number(c.year) === Number(claimYear) &&
          c.id !== activeClaimId &&
          (c.userId === effectiveUid ||
            (effectivePf && toSafeStr(c.employeeNumber).trim().toUpperCase() === effectivePf))
      )
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
      );

    return matches[0] || null;
  }, [
    isSubmittedClaim,
    isPreparingForOtherUser,
    selectedOtherUserProfile?.id,
    selectedOtherUserProfile?.employeeNumber,
    selectedOtherUserProfile?.pfNumber,
    selectedUserId,
    currentUser?.uid,
    userProfile?.id,
    employeeNumber,
    userProfile?.employeeNumber,
    userProfile?.pfNumber,
    userClaimsHistory,
    claimMonth,
    claimYear,
    activeClaimId,
  ]);

  const handleMonthChange = (newMonth: string) => {
    if (isSubmittedClaim && isEditUnlocked) return;
    lastEditedMetaRef.current = null;
    hasUserModifiedRef.current = false;
    setHasUserModified(false);
    setHasUnsavedChanges(false);
    lastSavedHashRef.current = '';
    isSubmittedRef.current = false;
    setLoadedClaimStatus('new');
    setIsEditUnlocked(false);
    setLastSubmittedSnapshot(null);
    setReplaceConfirmMode(null);
    setClaimToReplace(null);
    setActiveClaimId('');
    setActiveClaimNumber('');
    setValidationError(null);
    setClaimMonth(newMonth);
    setRows(generateFullMonthRows(newMonth, claimYear, isSpecialAssignedOt));
  };

  const handleYearChange = (newYear: number) => {
    if (!Number.isFinite(newYear)) return;
    if (isSubmittedClaim && isEditUnlocked) return;
    lastEditedMetaRef.current = null;
    hasUserModifiedRef.current = false;
    setHasUserModified(false);
    setHasUnsavedChanges(false);
    lastSavedHashRef.current = '';
    isSubmittedRef.current = false;
    setLoadedClaimStatus('new');
    setIsEditUnlocked(false);
    setLastSubmittedSnapshot(null);
    setReplaceConfirmMode(null);
    setClaimToReplace(null);
    setActiveClaimId('');
    setActiveClaimNumber('');
    setValidationError(null);
    setClaimYear(newYear);
    if (newYear >= 1900 && newYear <= 2100) {
      setRows(generateFullMonthRows(claimMonth, newYear, isSpecialAssignedOt));
    }
  };

  const handleToggleSpecialAssignedOt = (newValue: boolean) => {
    if (isSubmittedLocked) return;
    lastEditedMetaRef.current = null;
    markUserModified();
    setIsSpecialAssignedOt(newValue);
    setRows(prevRows =>
      prevRows.map(r => {
        const isHoliday = isRowHoliday(r);
        const dow = r.dayOfWeek || getDayOfWeek(r.date);
        const isOther = !r.isLeave && (dow === 'Sat' || dow === 'Sun' || isHoliday);
        const effectiveSpecial = isDaysPayOnlyNonWorking && isOther ? false : newValue;
        const updated = { ...r, isSpecialAssignment: effectiveSpecial };
        if (updated.startTime && updated.endTime && !(isHoliday && !updated.isHolidayOverride)) {
          const calc = calculateShiftOvertime(
            updated.startTime,
            updated.endTime,
            0,
            maxOtLimitHours,
            isOther,
            userShiftEndTime || GENERAL_SHIFT_END,
            userShiftStartTime || GENERAL_SHIFT_START,
            effectiveSpecial,
            !!updated.isHolidayOverride,
            isDaysPayOnlyNonWorking
          );
          updated.totalWorkMinutes = calc.totalWorkMinutes;
          updated.rawOtMinutes = calc.rawOtMinutes;
          updated.totalMinutes = calc.totalMinutes;
          updated.totalFormatted =
            isOther && !updated.isHolidayOverride && !isDaysPayOnlyNonWorking
              ? ''
              : formatMinutesToTime(calc.totalMinutes, otDisplayFormat);
          updated.isCapped = calc.isCapped;
          updated.isDaysPayment = isOther && calc.totalWorkMinutes > 0;
        }
        return updated;
      })
    );
  };

  // Create clean blank row with assigned shift start time (OT only)
  function createBlankRow(defaultDate: string = ''): OvertimeRow {
    const isWk = isWeekendDay(defaultDate);
    const isHol = holidayMap.has(defaultDate);
    const isSun = getDayOfWeek(defaultDate) === 'Sun';
    const isOff = isWk || isHol || isSun;
    return {
      id: 'row_' + Math.random().toString(36).substring(2, 9),
      date: defaultDate,
      dayOfWeek: getDayOfWeek(defaultDate),
      startTime: isOpClaim || isOff ? '' : (userShiftStartTime || GENERAL_SHIFT_START),
      endTime: '',
      breakMinutes: 0,
      isOvernight: false,
      isWeekend: isWk || isSun,
      isHoliday: isHol || isSun,
      holidayName: holidayMap.get(defaultDate)?.name || (isSun ? 'Sunday' : undefined),
      isHolidayOverride: false,
      isSpecialAssignment: isOpClaim ? false : isSpecialAssignedOt,
      totalWorkMinutes: 0,
      rawOtMinutes: 0,
      totalMinutes: 0,
      totalFormatted: '00:00',
      reason: (isHol || isSun)
        ? (defaultHolidayReason.trim() ? defaultHolidayReason.trim() : (holidayMap.get(defaultDate)?.name || (isSun ? 'Sunday' : 'Holiday')))
        : (getDayOfWeek(defaultDate) === 'Sat'
            ? (isOpClaim
                ? (defaultSaturdayReason.trim() && defaultSaturdayReason.trim() !== 'Saturday Duty' ? defaultSaturdayReason.trim() : '')
                : (defaultSaturdayReason.trim() ? defaultSaturdayReason.trim() : 'Saturday Duty'))
            : (defaultWeekdayReason.trim() ? defaultWeekdayReason.trim() : '')),
    };
  }

  // User-friendly Day Status switcher: Workday / Leave / Holiday
  const setRowDayStatus = (index: number, status: 'workday' | 'leave' | 'holiday') => {
    if (isSubmittedLocked) return;
    const rowAtIdx = rows[index];
    if (rowAtIdx) {
      lastEditedMetaRef.current = { rowId: rowAtIdx.id, field: 'dayStatus' };
    }
    markUserModified();
    setRows(prevRows => {
      const updated = [...prevRows];
      const current = updated[index];
      if (!current) return prevRows;
      const target = { ...current };
      const dow = target.dayOfWeek || getDayOfWeek(target.date);
      const isSat = dow === 'Sat';
      const isSun = dow === 'Sun';
      const defaultStart = userShiftStartTime || GENERAL_SHIFT_START;

      if (status === 'leave') {
        const cleanDate = toSafeStr(target.date).trim();
        const isWkOrHol =
          isSat ||
          isSun ||
          (cleanDate && isWeekendDay(cleanDate)) ||
          (!target.holidayUnmarkedByUser && Boolean(cleanDate && holidayMap.has(cleanDate)));

        target.isLeave = true;
        if (isWkOrHol) {
          // Leaves only apply to working days; never assign/deduct leave category on weekends/holidays
          target.leaveType = undefined;
        } else if (current.isLeave && toSafeStr(current.leaveType).trim()) {
          target.leaveType = current.leaveType;
        } else {
          // Pick first leave category (sorted A-Z) that still has available balance
          const firstAvailableCat = leaveCategories.find((cat) => {
            const isHalfCat = cat.id === 'half_day' || cat.name.toLowerCase().includes('half');
            return getLeaveCategoryAvailability(cat.name, current, isHalfCat ? 0.5 : 1).canSelect;
          });
          target.leaveType = firstAvailableCat?.name || undefined;
        }
        target.isHoliday = false;
        target.holidayName = undefined;
        target.holidayMarkedByUser = false;
        target.holidayUnmarkedByUser = false;
        target.isHolidayOverride = false;
        target.startTime = '';
        target.endTime = '';
        target.breakMinutes = 0;
        target.totalWorkMinutes = 0;
        target.rawOtMinutes = 0;
        target.totalMinutes = 0;
        target.totalFormatted = '00:00';
        target.isOvernight = false;
        target.isCapped = false;
        target.uncappedMinutes = 0;
        target.lateDeductionMinutes = 0;
        target.isLateDisqualified = false;
        target.lateNote = '';
        target.isDaysPayment = false;
        target.daysPaymentAmount = 0;
        target.opAmount = 0;
        target.opMultiplier = undefined;
        target.opApprovedByManager = false;
        target.approvedByManager = false;
        target.halfDaySession = null;
        target.halfDayLeaveType = undefined;
        target.halfDayReason = undefined;
        if (!current.isLeave) {
          // Leave note starts blank — never carry over default workday/Saturday/holiday reasons
          target.reason = '';
        }
      } else if (status === 'holiday') {
        target.isLeave = false;
        target.leaveType = undefined;
        target.isHoliday = true;
        target.holidayMarkedByUser = true;
        target.holidayUnmarkedByUser = false;
        target.isHolidayOverride = false;
        const holName = holidayMap.get(toSafeStr(target.date).trim())?.name || (isSun ? 'Sunday' : 'Holiday');
        target.holidayName = holName;
        target.startTime = '';
        target.endTime = '';
        target.totalWorkMinutes = 0;
        target.rawOtMinutes = 0;
        target.totalMinutes = 0;
        target.totalFormatted = '';
        target.isDaysPayment = false;
        target.daysPaymentAmount = 0;
        target.opAmount = 0;
        target.opMultiplier = undefined;
        target.opApprovedByManager = false;
        target.isCapped = false;
        target.lateDeductionMinutes = 0;
        target.isLateDisqualified = false;
        target.lateNote = '';
        target.approvedByManager = false;
        target.halfDaySession = null;
        target.halfDayLeaveType = undefined;
        target.halfDayReason = undefined;
        target.reason = defaultHolidayReason.trim() ? defaultHolidayReason.trim() : holName;
      } else {
        // Regular workday (Mon-Fri or Saturday)
        target.isLeave = false;
        target.leaveType = undefined;
        target.isHoliday = false;
        target.holidayName = undefined;
        target.holidayMarkedByUser = false;
        target.holidayUnmarkedByUser = true;
        target.isHolidayOverride = false;
        if (!isOpClaim && !target.startTime && !isSat) {
          target.startTime = defaultStart;
        }
        if (
          (current.isLeave && !toSafeStr(target.reason).trim()) ||
          target.reason === current.holidayName ||
          target.reason === 'Sunday' ||
          target.reason === 'Holiday' ||
          target.reason === 'Public Holiday' ||
          target.reason === defaultHolidayReason.trim()
        ) {
          target.reason = isSat
            ? (isOpClaim
                ? (defaultSaturdayReason.trim() && defaultSaturdayReason.trim() !== 'Saturday Duty' ? defaultSaturdayReason.trim() : '')
                : (defaultSaturdayReason.trim() ? defaultSaturdayReason.trim() : 'Saturday Duty'))
            : (defaultWeekdayReason.trim() ? defaultWeekdayReason.trim() : '');
        }
        if (target.startTime && target.endTime) {
          const isWeekendDayRow = isSat || isSun;
          const hd = !isWeekendDayRow
            ? detectHalfDaySession(target.startTime, target.endTime, userShiftEndTime || GENERAL_SHIFT_END)
            : null;
          target.halfDaySession = hd?.session || null;
          target.halfDayReason = hd?.session ? 'time' : undefined;
          if (!target.halfDaySession) {
            target.halfDayLeaveType = undefined;
          }
          if (isOpClaim) {
            const opCalc = calculateOutOfPocketRow({
              startTime: target.startTime,
              endTime: target.endTime,
              isOtherDay: isWeekendDayRow,
              shiftStartTime: userShiftStartTime || GENERAL_SHIFT_START,
              shiftEndTime: opAssignedShiftEnd || undefined,
              halfDayShiftEndTime: userShiftEndTime || GENERAL_SHIFT_END,
              opRate: effectiveOpRate,
              displayFormat: otDisplayFormat,
            });
            target.totalWorkMinutes = opCalc.totalWorkMinutes;
            target.rawOtMinutes = opCalc.rawOpMinutes;
            target.totalMinutes = opCalc.opMinutes;
            target.totalFormatted = opCalc.opFormatted;
            target.isOvernight = opCalc.isOvernight;
            target.isCapped = false;
            target.uncappedMinutes = 0;
            target.lateDeductionMinutes = opCalc.lateDeductionMinutes;
            target.isLateDisqualified = opCalc.isLateDisqualified;
            target.lateNote = opCalc.lateNote;
            target.isDaysPayment = false;
            target.daysPaymentAmount = 0;
            target.opAmount = opCalc.opAmount;
            target.opMultiplier = opCalc.multiplier;
            if (!opCalc.requiresManagerApproval) {
              target.opApprovedByManager = false;
            }
          } else {
            const isSpecial = isSpecialAssignedOt || !!target.isSpecialAssignment;
            const calc = calculateShiftOvertime(
              target.startTime,
              target.endTime,
              0,
              maxOtLimitHours,
              isSat,
              userShiftEndTime || GENERAL_SHIFT_END,
              defaultStart,
              isSpecial,
              false,
              isDaysPayOnlyNonWorking
            );
            target.totalWorkMinutes = calc.totalWorkMinutes;
            target.rawOtMinutes = calc.rawOtMinutes;
            target.totalMinutes = calc.totalMinutes;
            target.totalFormatted = formatMinutesToTime(calc.totalMinutes, otDisplayFormat);
            target.isOvernight = calc.isOvernight;
            target.isCapped = calc.isCapped;
            target.uncappedMinutes = calc.uncappedMinutes;
            target.lateDeductionMinutes = calc.lateDeductionMinutes;
            target.isLateDisqualified = calc.isLateDisqualified;
            target.lateNote = calc.lateNote;
            target.isDaysPayment = isSat && calc.totalWorkMinutes > 0;
          }
        } else {
          target.halfDaySession = null;
          target.halfDayLeaveType = undefined;
          target.halfDayReason = undefined;
        }
      }

      updated[index] = target;
      return updated;
    });
  };

  const updateRowLeaveType = (index: number, leaveType: string) => {
    if (isSubmittedLocked) return;
    const currentRow = rows[index];
    if (!currentRow) return;
    if (isDateWeekendOrHolidayForLeave(currentRow)) return;
    if (leaveType) {
      const isHalfCat = leaveType.toLowerCase().includes('half');
      const avail = getLeaveCategoryAvailability(leaveType, currentRow, isHalfCat ? 0.5 : 1);
      const isSame = toSafeStr(currentRow.leaveType).trim().toLowerCase() === leaveType.trim().toLowerCase();
      if (!avail.canSelect && !isSame) return;
    }
    markUserModified();
    setRows(prevRows => {
      const updated = [...prevRows];
      if (!updated[index]) return prevRows;
      updated[index] = {
        ...updated[index],
        isLeave: true,
        leaveType: leaveType || undefined,
      };
      return updated;
    });
  };

  const updateRowHalfDayLeaveType = (index: number, halfDayLeaveType: string) => {
    if (isSubmittedLocked) return;
    const currentRow = rows[index];
    if (!currentRow) return;
    if (halfDayLeaveType) {
      const avail = getLeaveCategoryAvailability(halfDayLeaveType, currentRow, 0.5);
      const isSame = toSafeStr(currentRow.halfDayLeaveType).trim().toLowerCase() === halfDayLeaveType.trim().toLowerCase();
      if (!avail.canSelect && !isSame) return;
    }
    markUserModified();
    setRows(prevRows => {
      const updated = [...prevRows];
      if (!updated[index]) return prevRows;
      const rowHdInfo = getRowHalfDayInfo(updated[index]);
      updated[index] = {
        ...updated[index],
        halfDaySession: updated[index].halfDaySession || rowHdInfo.session || null,
        halfDayReason:
          updated[index].halfDayReason ||
          (rowHdInfo.session ? (rowHdInfo.isQuotaTriggered ? 'quota_exceeded' : 'time') : undefined),
        halfDayLeaveType: halfDayLeaveType || undefined,
      };
      return updated;
    });
  };

  // User-friendly 1-click fix: clear partial/conflicting times on a row
  const clearRowEntry = (index: number) => {
    if (isSubmittedLocked) return;
    markUserModified();
    setRows(prevRows => {
      const updated = [...prevRows];
      const current = updated[index];
      if (!current) return prevRows;
      const dow = current.dayOfWeek || getDayOfWeek(current.date);
      const isHol = isRowHoliday(current);
      const isSat = dow === 'Sat';
      updated[index] = {
        ...current,
        startTime: isOpClaim || isHol || isSat || current.isLeave ? '' : (userShiftStartTime || GENERAL_SHIFT_START),
        endTime: '',
        totalWorkMinutes: 0,
        rawOtMinutes: 0,
        totalMinutes: 0,
        totalFormatted: isHol && !current.isHolidayOverride ? '' : '00:00',
        isOvernight: false,
        isCapped: false,
        uncappedMinutes: 0,
        lateDeductionMinutes: 0,
        isLateDisqualified: false,
        lateNote: '',
        isDaysPayment: false,
        daysPaymentAmount: 0,
        opAmount: 0,
        opMultiplier: undefined,
        opApprovedByManager: false,
        approvedByManager: false,
        halfDaySession: null,
        halfDayLeaveType: undefined,
        halfDayReason: undefined,
      };
      return updated;
    });
  };

  // User-friendly 1-click fix: flip Time Out AM/PM to resolve same-session conflict
  const fixSameSessionRow = (index: number) => {
    if (isSubmittedLocked) return;
    const row = rows[index];
    if (!row || !row.startTime || !row.endTime) return;
    const inParsed = parse24To12(row.startTime);
    const outParsed = parse24To12(row.endTime);
    const oppositePeriod = inParsed.period === 'AM' ? 'PM' : 'AM';
    const fixedEndTime = format12To24(outParsed.hour, outParsed.minute, oppositePeriod);
    updateRowField(index, 'endTime', fixedEndTime);
  };

  // Toggle holiday override to enter In/Out times and claim overtime / OP work
  const toggleHolidayOverride = (index: number) => {
    if (isSubmittedLocked) return;
    const rowAtIdx = rows[index];
    if (rowAtIdx) {
      lastEditedMetaRef.current = { rowId: rowAtIdx.id, field: 'holidayOverride' };
    }
    markUserModified();
    setRows(prevRows => {
      const updated = [...prevRows];
      const target = { ...updated[index] };
      const nextOverride = !target.isHolidayOverride;
      target.isHolidayOverride = nextOverride;

      const dow = target.dayOfWeek || getDayOfWeek(target.date);
      const isSun = dow === 'Sun';
      const isHoliday = isRowHoliday(target);
      const isOther = dow === 'Sat' || dow === 'Sun' || isHoliday;

      if (nextOverride) {
        if (!isOpClaim && !target.startTime) target.startTime = userShiftStartTime || GENERAL_SHIFT_START;
      } else {
        target.startTime = '';
        target.endTime = '';
        target.totalWorkMinutes = 0;
        target.rawOtMinutes = 0;
        target.totalMinutes = 0;
        target.totalFormatted = '';
        target.isDaysPayment = false;
        target.daysPaymentAmount = 0;
        target.opAmount = 0;
        target.opMultiplier = undefined;
        target.opApprovedByManager = false;
        target.lateDeductionMinutes = 0;
        target.isLateDisqualified = false;
        target.lateNote = '';
        const holName = holidayMap.get(target.date)?.name || (isSun ? 'Sunday' : 'Holiday');
        target.reason = defaultHolidayReason.trim() ? defaultHolidayReason.trim() : holName;
      }

      if (target.startTime && target.endTime) {
        if (isOpClaim) {
          const opCalc = calculateOutOfPocketRow({
            startTime: target.startTime,
            endTime: target.endTime,
            isOtherDay: isOther,
            shiftStartTime: userShiftStartTime || GENERAL_SHIFT_START,
            shiftEndTime: opAssignedShiftEnd || undefined,
            halfDayShiftEndTime: userShiftEndTime || GENERAL_SHIFT_END,
            opRate: effectiveOpRate,
            displayFormat: otDisplayFormat,
          });
          target.totalWorkMinutes = opCalc.totalWorkMinutes;
          target.rawOtMinutes = opCalc.rawOpMinutes;
          target.totalMinutes = opCalc.opMinutes;
          target.totalFormatted = opCalc.opFormatted;
          target.isOvernight = opCalc.isOvernight;
          target.lateDeductionMinutes = opCalc.lateDeductionMinutes;
          target.isLateDisqualified = opCalc.isLateDisqualified;
          target.lateNote = opCalc.lateNote;
          target.isDaysPayment = false;
          target.daysPaymentAmount = 0;
          target.opAmount = opCalc.opAmount;
          target.opMultiplier = opCalc.multiplier;
          if (!opCalc.requiresManagerApproval) {
            target.opApprovedByManager = false;
          }
        } else {
          const isSpecial = isDaysPayOnlyNonWorking && isOther ? false : (isSpecialAssignedOt || !!target.isSpecialAssignment);
          if (isDaysPayOnlyNonWorking && isOther) {
            target.isSpecialAssignment = false;
          }
          const calc = calculateShiftOvertime(
            target.startTime,
            target.endTime,
            0,
            maxOtLimitHours,
            isOther,
            userShiftEndTime || GENERAL_SHIFT_END,
            userShiftStartTime || GENERAL_SHIFT_START,
            isSpecial,
            nextOverride,
            isDaysPayOnlyNonWorking
          );
          target.totalWorkMinutes = calc.totalWorkMinutes;
          target.rawOtMinutes = calc.rawOtMinutes;
          target.totalMinutes = calc.totalMinutes;
          target.totalFormatted = formatMinutesToTime(calc.totalMinutes, otDisplayFormat);
          target.isDaysPayment = isOther && calc.totalWorkMinutes > 0;
        }
      }

      updated[index] = target;
      return updated;
    });
  };

  // Row update with employee shift and 15-minute generation
  const updateRowField = (index: number, field: keyof OvertimeRow, value: any) => {
    if (isSubmittedLocked) return;
    const rowAtIdx = rows[index];
    if (rowAtIdx) {
      lastEditedMetaRef.current = { rowId: rowAtIdx.id, field: String(field) };
    }
    markUserModified();
    setRows(prevRows => {
      const updated = [...prevRows];
      const current = updated[index];
      if (!current) return prevRows;
      const currentIsHoliday = isRowHoliday(current);

      // Policy: Leave days or unclaimed Holidays cannot edit times without switching day status
      if (current.isLeave && (field === 'startTime' || field === 'endTime' || field === 'daysPaymentAmount')) {
        return prevRows;
      }
      if (currentIsHoliday && !current.isHolidayOverride && (field === 'startTime' || field === 'endTime' || field === 'reason' || field === 'daysPaymentAmount')) {
        return prevRows; // Strictly block editing times or reason on holidays without override
      }

      const target = { ...current, [field]: value };

      if (field === 'date') {
        const cleanDate = toSafeStr(value).trim();
        target.date = cleanDate;
        const newDow = getDayOfWeek(cleanDate);
        target.dayOfWeek = newDow;
        target.isWeekend = isWeekendDay(cleanDate);
        target.holidayMarkedByUser = false;
        target.holidayUnmarkedByUser = false;
        const holMatch = cleanDate ? holidayMap.get(cleanDate) : undefined;
        const checkHol = Boolean(holMatch) || newDow === 'Sun';

        if (target.isLeave) {
          const newIsWkOrHol = newDow === 'Sat' || newDow === 'Sun' || checkHol;
          if (newIsWkOrHol) {
            target.leaveType = undefined;
          } else if (!target.leaveType) {
            const firstAvailableCat = leaveCategories.find((cat) => {
              const isHalfCat = cat.id === 'half_day' || cat.name.toLowerCase().includes('half');
              return getLeaveCategoryAvailability(cat.name, current, isHalfCat ? 0.5 : 1).canSelect;
            });
            target.leaveType = firstAvailableCat?.name || undefined;
          }
        } else {
          if (checkHol) {
            target.isHoliday = true;
            const holName = holMatch?.name || (newDow === 'Sun' ? 'Sunday' : 'Holiday');
            target.holidayName = holName;
            if (!target.isHolidayOverride) {
              target.startTime = '';
              target.endTime = '';
              target.reason = defaultHolidayReason.trim() ? defaultHolidayReason.trim() : holName;
            }
          } else {
            // Changed to normal working day or Saturday (not holiday)
            target.isHoliday = false;
            target.holidayName = undefined;
            target.isHolidayOverride = false;
            if (newDow === 'Sat') {
              if (!target.endTime) target.startTime = '';
              target.reason = isOpClaim
                ? (defaultSaturdayReason.trim() && defaultSaturdayReason.trim() !== 'Saturday Duty' ? defaultSaturdayReason.trim() : '')
                : (defaultSaturdayReason.trim() ? defaultSaturdayReason.trim() : 'Saturday Duty');
            } else {
              // Monday through Friday
              if (!isOpClaim && !target.startTime) target.startTime = userShiftStartTime || GENERAL_SHIFT_START;
              target.reason = defaultWeekdayReason.trim() ? defaultWeekdayReason.trim() : '';
            }
          }
        }
      }

      if (field === 'isHoliday') {
        const isSettingHoliday = Boolean(value);
        if (isSettingHoliday) {
          target.isLeave = false;
          target.leaveType = undefined;
          target.isHoliday = true;
          target.holidayMarkedByUser = true;
          target.holidayUnmarkedByUser = false;
          const holName = holidayMap.get(toSafeStr(target.date).trim())?.name || (target.dayOfWeek === 'Sun' ? 'Sunday' : 'Holiday');
          target.holidayName = holName;
          if (!target.isHolidayOverride) {
            target.startTime = '';
            target.endTime = '';
            target.reason = defaultHolidayReason.trim() ? defaultHolidayReason.trim() : holName;
          }
        } else {
          // User explicitly unmarks holiday: revert to working day or Saturday
          target.isHoliday = false;
          target.holidayName = undefined;
          target.holidayMarkedByUser = false;
          target.holidayUnmarkedByUser = true;
          target.isHolidayOverride = false;
          const dow = target.dayOfWeek || getDayOfWeek(target.date);
          if (dow === 'Sat') {
            target.reason = isOpClaim
              ? (defaultSaturdayReason.trim() && defaultSaturdayReason.trim() !== 'Saturday Duty' ? defaultSaturdayReason.trim() : '')
              : (defaultSaturdayReason.trim() ? defaultSaturdayReason.trim() : 'Saturday Duty');
          } else {
            target.reason = defaultWeekdayReason.trim() ? defaultWeekdayReason.trim() : '';
          }
        }
      }

      if (field === 'daysPaymentAmount') {
        const parsedAmt = Number(value);
        target.daysPaymentAmount = isOpClaim ? 0 : (Number.isFinite(parsedAmt) && parsedAmt >= 0 ? parsedAmt : 0);
        updated[index] = target;
        return updated;
      }

      if (field === 'opApprovedByManager') {
        target.opApprovedByManager = Boolean(value);
        updated[index] = target;
        return updated;
      }

      // OT Policy (Form 10756 only): Users cannot add In/Out in the same AM/PM session,
      // except 12:00-12:30 PM arrival (Half Day 01st Session) paired with afternoon/evening PM departure.
      if (!isOpClaim && field === 'startTime') {
        target.startTime = value;
        if (value) {
          const inParsed = parse24To12(value);
          if (inParsed.period === 'AM') {
            if (target.endTime) {
              const outParsed = parse24To12(target.endTime);
              if (outParsed.period === 'AM') {
                target.endTime = format12To24(outParsed.hour, outParsed.minute, 'PM');
              }
            }
          } else if (inParsed.period === 'PM' && !isMiddayHalfDayInTime(value)) {
            if (target.endTime) {
              const outParsed = parse24To12(target.endTime);
              if (outParsed.period === 'PM') {
                target.endTime = format12To24(outParsed.hour, outParsed.minute, 'AM');
              }
            }
          }
        }
      }

      if (!isOpClaim && field === 'endTime') {
        target.endTime = value;
        if (value && target.startTime) {
          const inParsed = parse24To12(target.startTime);
          const outParsed = parse24To12(value);
          const allowMiddaySamePm =
            isMiddayHalfDayInTime(target.startTime) &&
            outParsed.period === 'PM' &&
            timeStringToMinutes(value) > timeStringToMinutes(target.startTime);
          // Users cannot add their in out times in same session!
          if (inParsed.period === outParsed.period && !allowMiddaySamePm) {
            const oppositePeriod = inParsed.period === 'AM' ? 'PM' : 'AM';
            target.endTime = format12To24(outParsed.hour, outParsed.minute, oppositePeriod);
          }
        }
      }

      const effectiveDow = target.dayOfWeek || getDayOfWeek(target.date);
      const effectiveIsHoliday = isRowHoliday(target);
      const isOther = !target.isLeave && (effectiveDow === 'Sat' || effectiveDow === 'Sun' || effectiveIsHoliday);
      const isSpecial = isSpecialAssignedOt || !!target.isSpecialAssignment;
      const isHolOverride = !!target.isHolidayOverride;

      // If leave or holiday is not overridden, ensure times are blank
      if (target.isLeave || (effectiveIsHoliday && !isHolOverride)) {
        target.startTime = '';
        target.endTime = '';
        target.totalWorkMinutes = 0;
        target.rawOtMinutes = 0;
        target.totalMinutes = 0;
        target.totalFormatted = target.isLeave ? '00:00' : '';
        target.isDaysPayment = false;
        target.halfDaySession = null;
        target.halfDayLeaveType = undefined;
        target.halfDayReason = undefined;
        updated[index] = target;
        return updated;
      }

      // Sync Half Day detection on regular weekday working days (including monthly Late/Early Dep. quota excess)
      const defaultStartRef = userShiftStartTime || GENERAL_SHIFT_START;
      const effectiveShiftEndRef = userShiftEndTime || GENERAL_SHIFT_END;
      const hasHalfDaySignal =
        !isOther &&
        (Boolean(toSafeStr(target.endTime).trim()) ||
          (isOpClaim && (Boolean(toSafeStr(target.startTime).trim()) || (target.daysPaymentAmount || 0) > 0 || (target.opAmount || 0) > 0)) ||
          (!isOpClaim && Boolean(toSafeStr(target.startTime).trim()) && toSafeStr(target.startTime).trim() !== defaultStartRef));
      const hdDetection = hasHalfDaySignal
        ? detectHalfDaySession(target.startTime, target.endTime, effectiveShiftEndRef)
        : null;
      const candidateOverlay = [...updated];
      candidateOverlay[index] = target;
      const targetQuotaStatus = !isOther
        ? computeMonthlyLateEarlyUsage(
            userClaimsHistory,
            claimYear,
            claimMonthIndex,
            attendancePolicy,
            {
              liveRowsOverlay: candidateOverlay,
              isOpClaim,
              shiftStartTime: defaultStartRef,
              shiftEndTime: effectiveShiftEndRef,
              holidayDates: holidayDateSet,
            }
          ).rowStatusById.get(target.id)
        : undefined;
      const isFirstQuotaHd = Boolean(targetQuotaStatus?.lateExceedsQuota);
      const isSecondQuotaHd = Boolean(targetQuotaStatus?.earlyDepExceedsQuota);
      const resolvedHdSession: 'first' | 'second' | null =
        hdDetection?.isFirstSessionTriggered || isFirstQuotaHd
          ? 'first'
          : hdDetection?.isSecondSessionTriggered || isSecondQuotaHd
          ? 'second'
          : null;
      target.halfDaySession = resolvedHdSession;
      target.halfDayReason = resolvedHdSession
        ? (resolvedHdSession === 'first' && hdDetection?.isFirstSessionTriggered) ||
          (resolvedHdSession === 'second' && hdDetection?.isSecondSessionTriggered)
          ? 'time'
          : 'quota_exceeded'
        : undefined;
      if (!target.halfDaySession) {
        target.halfDayLeaveType = undefined;
      }
      const forceQuotaFirstHalfDay = isFirstQuotaHd && !hdDetection?.isFirstSessionTriggered;
      const forceQuotaSecondHalfDay = isSecondQuotaHd && !hdDetection?.isSecondSessionTriggered;

      if (isOpClaim) {
        // OP (Form 10610) rules: +1h after assigned shift end on weekdays (1x), full hours on wknd/hol (1.5x), 15-min steps, no limit, no Day's Pay, strictly 0 OP on Half Days
        const opCalc = calculateOutOfPocketRow({
          startTime: target.startTime,
          endTime: target.endTime,
          isOtherDay: isOther,
          shiftStartTime: defaultStartRef,
          shiftEndTime: opAssignedShiftEnd || undefined,
          halfDayShiftEndTime: effectiveShiftEndRef,
          forceHalfDayFirstSession: forceQuotaFirstHalfDay,
          forceHalfDaySecondSession: forceQuotaSecondHalfDay,
          opRate: effectiveOpRate,
          displayFormat: otDisplayFormat,
        });
        const isLockedHoliday = effectiveIsHoliday && !isHolOverride;
        target.totalWorkMinutes = isLockedHoliday ? 0 : opCalc.totalWorkMinutes;
        target.rawOtMinutes = isLockedHoliday ? 0 : opCalc.rawOpMinutes;
        target.totalMinutes = isLockedHoliday ? 0 : opCalc.opMinutes;
        target.totalFormatted = isLockedHoliday ? '' : opCalc.opFormatted;
        target.isOvernight = isLockedHoliday ? false : opCalc.isOvernight;
        target.isCapped = false;
        target.uncappedMinutes = 0;
        target.lateDeductionMinutes = isLockedHoliday ? 0 : opCalc.lateDeductionMinutes;
        target.isLateDisqualified = isLockedHoliday ? false : opCalc.isLateDisqualified;
        target.lateNote = isLockedHoliday ? '' : opCalc.lateNote;
        target.isDaysPayment = false;
        target.daysPaymentAmount = 0;
        target.opAmount = isLockedHoliday ? 0 : opCalc.opAmount;
        target.opMultiplier = opCalc.multiplier;
        if (isLockedHoliday || !opCalc.requiresManagerApproval) {
          target.opApprovedByManager = false;
        }
        target.isSpecialAssignment = false;

        updated[index] = target;
        return updated;
      }

      const effectiveIsSpecial = isDaysPayOnlyNonWorking && isOther ? false : isSpecial;
      if (isDaysPayOnlyNonWorking && isOther) {
        target.isSpecialAssignment = false;
      }

      // Form 10756 OT rules (strictly OT only):
      const calc = calculateShiftOvertime(
        target.startTime,
        target.endTime,
        0,
        maxOtLimitHours,
        isOther,
        userShiftEndTime || GENERAL_SHIFT_END,
        userShiftStartTime || GENERAL_SHIFT_START,
        effectiveIsSpecial,
        isHolOverride,
        isDaysPayOnlyNonWorking,
        forceQuotaFirstHalfDay,
        forceQuotaSecondHalfDay
      );

      target.totalWorkMinutes = calc.totalWorkMinutes;
      target.rawOtMinutes = calc.rawOtMinutes;
      target.totalMinutes = calc.totalMinutes;
      target.totalFormatted = (effectiveIsHoliday && !isHolOverride) ? '' : formatMinutesToTime(calc.totalMinutes, otDisplayFormat);
      target.isOvernight = calc.isOvernight;
      target.isCapped = calc.isCapped;
      target.uncappedMinutes = calc.uncappedMinutes;
      target.lateDeductionMinutes = calc.lateDeductionMinutes;
      target.isLateDisqualified = calc.isLateDisqualified;
      target.lateNote = calc.lateNote;
      target.isDaysPayment = isOther && calc.totalWorkMinutes > 0;

      updated[index] = target;
      return updated;
    });
  };

  // Re-calculate all rows and synchronize Integrated Calendar holidays whenever calendar, shift, or limits update
  useEffect(() => {
    const safeHolReason = toSafeStr(defaultHolidayReason).trim();
    const safeSatReason = toSafeStr(defaultSaturdayReason).trim();
    const safeWeekReason = toSafeStr(defaultWeekdayReason).trim();
    const defaultStart = userShiftStartTime || GENERAL_SHIFT_START;

    setRows(prevRows =>
      prevRows.map(rawRow => {
        let row = rawRow;
        if (row.isLeave) {
          const trimmedReason = toSafeStr(row.reason).trim();
          const isAutoDefaultReason =
            trimmedReason !== '' &&
            (trimmedReason === toSafeStr(row.holidayName).trim() ||
              trimmedReason === 'Sunday' ||
              trimmedReason === 'Holiday' ||
              trimmedReason === 'Public Holiday' ||
              trimmedReason === 'Saturday Duty' ||
              trimmedReason === "Saturday Duty (Day's Pay)" ||
              (safeWeekReason && trimmedReason === safeWeekReason) ||
              (safeSatReason && trimmedReason === safeSatReason) ||
              (safeHolReason && trimmedReason === safeHolReason));
          return {
            ...row,
            startTime: '',
            endTime: '',
            totalWorkMinutes: 0,
            rawOtMinutes: 0,
            totalMinutes: 0,
            totalFormatted: '00:00',
            isDaysPayment: false,
            isCapped: false,
            halfDaySession: null,
            halfDayLeaveType: undefined,
            halfDayReason: undefined,
            ...(isAutoDefaultReason ? { reason: '' } : {}),
          };
        }

        const dateKey = toSafeStr(row.date).trim();
        const dow = row.dayOfWeek || getDayOfWeek(dateKey);
        const isSun = dow === 'Sun';
        const isSat = dow === 'Sat';
        const mappedHoliday = dateKey ? holidayMap.get(dateKey) : undefined;

        // 1. Apply Firestore Calendar holiday onto any non-leave row unless user explicitly marked it Workday
        if (mappedHoliday && !row.holidayUnmarkedByUser) {
          const prevHolidayName = toSafeStr(row.holidayName).trim();
          const currentReasonTrimmed = toSafeStr(row.reason).trim();
          const isPlaceholderReason =
            !currentReasonTrimmed ||
            currentReasonTrimmed === prevHolidayName ||
            currentReasonTrimmed === 'Sunday' ||
            currentReasonTrimmed === 'Holiday' ||
            currentReasonTrimmed === 'Public Holiday' ||
            currentReasonTrimmed === 'Saturday Duty' ||
            currentReasonTrimmed === "Saturday Duty (Day's Pay)" ||
            (safeSatReason && currentReasonTrimmed === safeSatReason) ||
            (safeWeekReason && currentReasonTrimmed === safeWeekReason);

          if (!row.endTime && !row.isHolidayOverride) {
            return {
              ...row,
              isHoliday: true,
              holidayName: mappedHoliday.name,
              startTime: '',
              endTime: '',
              totalWorkMinutes: 0,
              rawOtMinutes: 0,
              totalMinutes: 0,
              totalFormatted: '',
              isDaysPayment: false,
              halfDaySession: null,
              halfDayLeaveType: undefined,
              reason: isPlaceholderReason ? (safeHolReason || mappedHoliday.name) : row.reason,
            };
          }

          if (!row.isHoliday || prevHolidayName !== mappedHoliday.name) {
            row = {
              ...row,
              isHoliday: true,
              holidayName: mappedHoliday.name,
              reason: isPlaceholderReason ? (safeHolReason || mappedHoliday.name) : row.reason,
            };
          }
        } else if (
          holidaysLoaded &&
          !mappedHoliday &&
          !isSun &&
          row.isHoliday &&
          !row.holidayMarkedByUser &&
          !row.isHolidayOverride &&
          !row.endTime
        ) {
          // 2. Holiday was removed from Integrated Calendar after initial mount/draft load -> revert cleanly
          const prevHolidayName = toSafeStr(row.holidayName).trim();
          const currentReasonTrimmed = toSafeStr(row.reason).trim();
          const wasHolidayReason =
            !currentReasonTrimmed ||
            currentReasonTrimmed === prevHolidayName ||
            currentReasonTrimmed === 'Public Holiday' ||
            currentReasonTrimmed === 'Holiday' ||
            (safeHolReason && currentReasonTrimmed === safeHolReason);

          return {
            ...row,
            isHoliday: false,
            holidayName: undefined,
            startTime: isOpClaim || isSat ? '' : defaultStart,
            endTime: '',
            totalWorkMinutes: 0,
            rawOtMinutes: 0,
            totalMinutes: 0,
            totalFormatted: '00:00',
            isDaysPayment: false,
            halfDaySession: null,
            halfDayLeaveType: undefined,
            reason: wasHolidayReason
              ? (isSat
                  ? (isOpClaim
                      ? (safeSatReason && safeSatReason !== 'Saturday Duty' ? safeSatReason : '')
                      : (safeSatReason || 'Saturday Duty'))
                  : safeWeekReason)
              : row.reason,
          };
        }

        const isHoliday = isRowHoliday(row);
        const isOther = isSat || isSun || isHoliday;
        const isSpecial = isSpecialAssignedOt || !!row.isSpecialAssignment;
        const isHolOverride = !!row.isHolidayOverride;

        if (isHoliday && !isHolOverride) {
          if (
            row.startTime ||
            row.endTime ||
            row.totalMinutes > 0 ||
            row.isDaysPayment ||
            row.halfDaySession ||
            (row.opAmount || 0) > 0 ||
            row.opApprovedByManager
          ) {
            return {
              ...row,
              startTime: '',
              endTime: '',
              totalWorkMinutes: 0,
              rawOtMinutes: 0,
              totalMinutes: 0,
              totalFormatted: '',
              isDaysPayment: false,
              daysPaymentAmount: 0,
              opAmount: 0,
              opMultiplier: undefined,
              opApprovedByManager: false,
              halfDaySession: null,
              halfDayLeaveType: undefined,
            };
          }
          return row;
        }

        const hdSync =
          !isOther &&
          (Boolean(row.endTime) || (Boolean(row.startTime) && row.startTime !== defaultStart))
            ? detectHalfDaySession(row.startTime, row.endTime, userShiftEndTime || GENERAL_SHIFT_END)
            : null;
        const keepQuotaHd = !isOther && row.halfDayReason === 'quota_exceeded' && Boolean(row.halfDaySession);
        const syncedHalfDaySession = hdSync?.session || (keepQuotaHd ? row.halfDaySession : null);
        const syncedHalfDayReason: 'time' | 'quota_exceeded' | undefined = syncedHalfDaySession
          ? hdSync?.session
            ? 'time'
            : 'quota_exceeded'
          : undefined;
        const syncedHalfDayLeaveType = syncedHalfDaySession ? row.halfDayLeaveType : undefined;
        const forceQuotaFirst =
          syncedHalfDayReason === 'quota_exceeded' && syncedHalfDaySession === 'first';
        const forceQuotaSecond =
          syncedHalfDayReason === 'quota_exceeded' && syncedHalfDaySession === 'second';

        if (!row.startTime || !row.endTime) {
          if (
            row.halfDaySession !== syncedHalfDaySession ||
            row.halfDayLeaveType !== syncedHalfDayLeaveType ||
            row.halfDayReason !== syncedHalfDayReason
          ) {
            return {
              ...row,
              halfDaySession: syncedHalfDaySession,
              halfDayLeaveType: syncedHalfDayLeaveType,
              halfDayReason: syncedHalfDayReason,
            };
          }
          return row;
        }

        if (isOpClaim) {
          const opCalc = calculateOutOfPocketRow({
            startTime: row.startTime,
            endTime: row.endTime,
            isOtherDay: isOther,
            shiftStartTime: userShiftStartTime || GENERAL_SHIFT_START,
            shiftEndTime: opAssignedShiftEnd || undefined,
            halfDayShiftEndTime: userShiftEndTime || GENERAL_SHIFT_END,
            forceHalfDayFirstSession: forceQuotaFirst,
            forceHalfDaySecondSession: forceQuotaSecond,
            opRate: effectiveOpRate,
            displayFormat: otDisplayFormat,
          });
          return {
            ...row,
            halfDaySession: syncedHalfDaySession,
            halfDayLeaveType: syncedHalfDayLeaveType,
            halfDayReason: syncedHalfDayReason,
            totalWorkMinutes: opCalc.totalWorkMinutes,
            rawOtMinutes: opCalc.rawOpMinutes,
            totalMinutes: opCalc.opMinutes,
            totalFormatted: opCalc.opFormatted,
            isOvernight: opCalc.isOvernight,
            isCapped: false,
            uncappedMinutes: 0,
            lateDeductionMinutes: opCalc.lateDeductionMinutes,
            isLateDisqualified: opCalc.isLateDisqualified,
            lateNote: opCalc.lateNote,
            isDaysPayment: false,
            daysPaymentAmount: 0,
            opAmount: opCalc.opAmount,
            opMultiplier: opCalc.multiplier,
            opApprovedByManager: opCalc.requiresManagerApproval ? Boolean(row.opApprovedByManager) : false,
            isSpecialAssignment: false,
          };
        }

        const effectiveIsSpecial = isDaysPayOnlyNonWorking && isOther ? false : isSpecial;
        const calc = calculateShiftOvertime(
          row.startTime,
          row.endTime,
          0,
          maxOtLimitHours,
          isOther,
          userShiftEndTime || GENERAL_SHIFT_END,
          userShiftStartTime || GENERAL_SHIFT_START,
          effectiveIsSpecial,
          isHolOverride,
          isDaysPayOnlyNonWorking,
          forceQuotaFirst,
          forceQuotaSecond
        );
        return {
          ...row,
          halfDaySession: syncedHalfDaySession,
          halfDayLeaveType: syncedHalfDayLeaveType,
          halfDayReason: syncedHalfDayReason,
          isSpecialAssignment: isDaysPayOnlyNonWorking && isOther ? false : row.isSpecialAssignment,
          totalWorkMinutes: calc.totalWorkMinutes,
          rawOtMinutes: calc.rawOtMinutes,
          totalMinutes: calc.totalMinutes,
          totalFormatted: formatMinutesToTime(calc.totalMinutes, otDisplayFormat),
          isOvernight: calc.isOvernight,
          isCapped: calc.isCapped,
          uncappedMinutes: calc.uncappedMinutes,
          lateDeductionMinutes: calc.lateDeductionMinutes,
          isLateDisqualified: calc.isLateDisqualified,
          lateNote: calc.lateNote,
          isDaysPayment: isOther && calc.totalWorkMinutes > 0,
        };
      })
    );
  }, [maxOtLimitHours, otDisplayFormat, holidayMap, holidaysLoaded, userShiftEndTime, userShiftStartTime, isSpecialAssignedOt, isOpClaim, isDaysPayOnlyNonWorking, effectiveOpRate, opAssignedShiftEnd]);

  // Keep all rows' Half Day session & OT note in sync whenever monthly combined Late/Early Dep. quota status shifts across dates
  useEffect(() => {
    const defaultStart = userShiftStartTime || GENERAL_SHIFT_START;
    const effectiveShiftEnd = userShiftEndTime || GENERAL_SHIFT_END;

    setRows(prevRows => {
      let changed = false;
      const nextRows = prevRows.map(row => {
        if (!row || row.isLeave) return row;
        const dateKey = toSafeStr(row.date).trim();
        const dow = row.dayOfWeek || getDayOfWeek(dateKey);
        const isOther = dow === 'Sat' || dow === 'Sun' || isRowHoliday(row);
        if (isOther) {
          if (
            row.halfDaySession ||
            row.halfDayLeaveType ||
            row.halfDayReason ||
            (isOpClaim && row.opApprovedByManager)
          ) {
            changed = true;
            return {
              ...row,
              halfDaySession: null,
              halfDayLeaveType: undefined,
              halfDayReason: undefined,
              ...(isOpClaim ? { opApprovedByManager: false } : {}),
            };
          }
          return row;
        }

        const safeStart = toSafeStr(row.startTime).trim();
        const safeEnd = toSafeStr(row.endTime).trim();
        const hasSignal = Boolean(
          safeEnd ||
            (isOpClaim && (safeStart || (row.daysPaymentAmount || 0) > 0 || (row.opAmount || 0) > 0)) ||
            (!isOpClaim && safeStart && safeStart !== defaultStart)
        );
        const baseHd = hasSignal ? detectHalfDaySession(safeStart, safeEnd, effectiveShiftEnd) : null;
        const st = monthlyLateEarlyData.rowStatusById.get(row.id);
        const isFirstByQuota = Boolean(st?.lateExceedsQuota);
        const isSecondByQuota = Boolean(st?.earlyDepExceedsQuota);

        const expectedSession: 'first' | 'second' | null =
          baseHd?.isFirstSessionTriggered || isFirstByQuota
            ? 'first'
            : baseHd?.isSecondSessionTriggered || isSecondByQuota
            ? 'second'
            : null;
        const expectedReason: 'time' | 'quota_exceeded' | undefined = expectedSession
          ? (expectedSession === 'first' && baseHd?.isFirstSessionTriggered) ||
            (expectedSession === 'second' && baseHd?.isSecondSessionTriggered)
            ? 'time'
            : 'quota_exceeded'
          : undefined;
        const expectedLeaveType = expectedSession ? row.halfDayLeaveType : undefined;

        // Clear Manager Approval checkbox if all Late/Early occurrences on this row exceeded quota (converted to Half Day)
        const hasWithinQuotaOccurrence =
          (Boolean(st?.isLate) && !isFirstByQuota) || (Boolean(st?.isEarlyDep) && !isSecondByQuota);
        const expectedApprovedByMgr =
          st?.exceedsMonthlyQuota && !hasWithinQuotaOccurrence ? false : Boolean(row.approvedByManager);

        let otDiff = false;
        let nextCalc: ReturnType<typeof calculateShiftOvertime> | null = null;
        let nextOpCalc: ReturnType<typeof calculateOutOfPocketRow> | null = null;
        if (!isOpClaim && safeStart && safeEnd) {
          const isSpecial = isSpecialAssignedOt || !!row.isSpecialAssignment;
          const forceQuotaFirst = isFirstByQuota && !baseHd?.isFirstSessionTriggered;
          const forceQuotaSecond = isSecondByQuota && !baseHd?.isSecondSessionTriggered;
          const calc = calculateShiftOvertime(
            safeStart,
            safeEnd,
            0,
            maxOtLimitHours,
            false,
            effectiveShiftEnd,
            defaultStart,
            isSpecial,
            false,
            isDaysPayOnlyNonWorking,
            forceQuotaFirst,
            forceQuotaSecond
          );
          const expectedFormatted = formatMinutesToTime(calc.totalMinutes, otDisplayFormat);
          if (
            row.totalMinutes !== calc.totalMinutes ||
            row.rawOtMinutes !== calc.rawOtMinutes ||
            row.lateDeductionMinutes !== calc.lateDeductionMinutes ||
            row.lateNote !== calc.lateNote ||
            row.totalFormatted !== expectedFormatted ||
            row.isCapped !== calc.isCapped ||
            row.uncappedMinutes !== calc.uncappedMinutes
          ) {
            otDiff = true;
            nextCalc = calc;
          }
        } else if (isOpClaim && safeStart && safeEnd) {
          const forceQuotaFirst = isFirstByQuota && !baseHd?.isFirstSessionTriggered;
          const forceQuotaSecond = isSecondByQuota && !baseHd?.isSecondSessionTriggered;
          const opCalc = calculateOutOfPocketRow({
            startTime: safeStart,
            endTime: safeEnd,
            isOtherDay: false,
            shiftStartTime: defaultStart,
            shiftEndTime: opAssignedShiftEnd || undefined,
            halfDayShiftEndTime: effectiveShiftEnd,
            forceHalfDayFirstSession: forceQuotaFirst,
            forceHalfDaySecondSession: forceQuotaSecond,
            opRate: effectiveOpRate,
            displayFormat: otDisplayFormat,
          });
          const expectedOpApproved = opCalc.requiresManagerApproval
            ? Boolean(row.opApprovedByManager)
            : false;
          if (
            row.totalMinutes !== opCalc.opMinutes ||
            row.rawOtMinutes !== opCalc.rawOpMinutes ||
            row.lateDeductionMinutes !== opCalc.lateDeductionMinutes ||
            Boolean(row.isLateDisqualified) !== opCalc.isLateDisqualified ||
            (row.lateNote || '') !== opCalc.lateNote ||
            row.totalFormatted !== opCalc.opFormatted ||
            (row.opAmount || 0) !== opCalc.opAmount ||
            row.opMultiplier !== opCalc.multiplier ||
            Boolean(row.opApprovedByManager) !== expectedOpApproved
          ) {
            otDiff = true;
            nextOpCalc = opCalc;
          }
        }

        if (
          (row.halfDaySession ?? null) !== expectedSession ||
          row.halfDayReason !== expectedReason ||
          row.halfDayLeaveType !== expectedLeaveType ||
          Boolean(row.approvedByManager) !== expectedApprovedByMgr ||
          otDiff
        ) {
          changed = true;
          return {
            ...row,
            halfDaySession: expectedSession,
            halfDayReason: expectedReason,
            halfDayLeaveType: expectedLeaveType,
            approvedByManager: expectedApprovedByMgr,
            ...(nextCalc
              ? {
                  totalWorkMinutes: nextCalc.totalWorkMinutes,
                  rawOtMinutes: nextCalc.rawOtMinutes,
                  totalMinutes: nextCalc.totalMinutes,
                  totalFormatted: formatMinutesToTime(nextCalc.totalMinutes, otDisplayFormat),
                  isOvernight: nextCalc.isOvernight,
                  isCapped: nextCalc.isCapped,
                  uncappedMinutes: nextCalc.uncappedMinutes,
                  lateDeductionMinutes: nextCalc.lateDeductionMinutes,
                  isLateDisqualified: nextCalc.isLateDisqualified,
                  lateNote: nextCalc.lateNote,
                }
              : {}),
            ...(nextOpCalc
              ? {
                  totalWorkMinutes: nextOpCalc.totalWorkMinutes,
                  rawOtMinutes: nextOpCalc.rawOpMinutes,
                  totalMinutes: nextOpCalc.opMinutes,
                  totalFormatted: nextOpCalc.opFormatted,
                  isOvernight: nextOpCalc.isOvernight,
                  opAmount: nextOpCalc.opAmount,
                  opMultiplier: nextOpCalc.multiplier,
                  opApprovedByManager: nextOpCalc.requiresManagerApproval
                    ? Boolean(row.opApprovedByManager)
                    : false,
                  lateDeductionMinutes: nextOpCalc.lateDeductionMinutes,
                  isLateDisqualified: nextOpCalc.isLateDisqualified,
                  lateNote: nextOpCalc.lateNote,
                }
              : {}),
          };
        }
        return row;
      });
      return changed ? nextRows : prevRows;
    });
  }, [
    monthlyLateEarlyData,
    isOpClaim,
    maxOtLimitHours,
    otDisplayFormat,
    userShiftStartTime,
    userShiftEndTime,
    isSpecialAssignedOt,
    isDaysPayOnlyNonWorking,
    effectiveOpRate,
    opAssignedShiftEnd,
    holidayMap,
  ]);

  const handleAddRow = () => {
    if (isSubmittedLocked) return;
    markUserModified();
    const lastRow = rows[rows.length - 1];
    let nextDate = '';
    if (lastRow && typeof lastRow.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(lastRow.date)) {
      const [y, m, d] = lastRow.date.split('-').map(Number);
      const nextD = new Date(y, m - 1, d + 1);
      if (!isNaN(nextD.getTime())) {
        nextDate = `${nextD.getFullYear()}-${String(nextD.getMonth() + 1).padStart(2, '0')}-${String(nextD.getDate()).padStart(2, '0')}`;
      }
    }
    setRows([...rows, createBlankRow(nextDate)]);
  };

  const handleDuplicateRow = (index: number) => {
    if (isSubmittedLocked) return;
    markUserModified();
    const target = rows[index];
    const duplicated: OvertimeRow = {
      ...target,
      id: 'row_' + Math.random().toString(36).substring(2, 9),
    };
    const updated = [...rows];
    updated.splice(index + 1, 0, duplicated);
    setRows(updated);
  };

  const handleDeleteRow = (index: number) => {
    if (isSubmittedLocked) return;
    markUserModified();
    if (rows.length <= 1) {
      setRows([createBlankRow()]);
      return;
    }
    setRows(rows.filter((_, i) => i !== index));
  };

  // Detect if date cards are currently out of chronological order (mirrors PDF ordering)
  const isRowsOutOfDateOrder = useMemo(() => {
    if (rows.length <= 1) return false;
    const sorted = sortRowsByDateChronological(rows);
    return sorted.some((r, i) => r.id !== rows[i]?.id);
  }, [rows]);

  // Re-order date cards chronologically (date ascending, blank/invalid last, startTime secondary)
  const handleSortRowsByDate = () => {
    if (isSubmittedLocked) return;
    if (!isRowsOutOfDateOrder) {
      showIslandSuccess('Date cards are already in chronological order.', 'Sorted by Date');
      return;
    }
    const activeRowId = visibleCardRows[activeCarouselIdx]?.row?.id;
    markUserModified();
    setRows(prev => sortRowsByDateChronological(prev));
    showIslandSuccess('Date cards re-ordered chronologically.', 'Sorted by Date');
    if (activeRowId) {
      requestAnimationFrame(() => {
        setTimeout(() => {
          scrollToCardByRowId(activeRowId, 380);
        }, 40);
      });
    }
  };

  // Unlock a submitted claim to fix errors (does not convert stored claim to draft)
  const handleUnlockSubmittedClaim = () => {
    setIsConfirmUnlockOpen(false);
    setIsEditUnlocked(true);
    isSubmittedRef.current = false;
    hasUserModifiedRef.current = false;
    setHasUserModified(false);
    setHasUnsavedChanges(false);
    showIslandSuccess(
      'Claim unlocked for error correction. Click "Update & Lock" when finished.',
      'Edit Mode Enabled'
    );
  };

  // Discard uncommitted edits on a submitted claim and re-lock it to the last saved snapshot
  const handleCancelUnlockSubmittedClaim = () => {
    if (lastSubmittedSnapshot) {
      setRows(mergeSavedClaimIntoMonthRows(lastSubmittedSnapshot));
      setTotalRemuneration(toSafeRate(lastSubmittedSnapshot.totalRemuneration));
      setHourlyRate(toSafeRate(lastSubmittedSnapshot.hourlyRate));
      setDaysPay(toSafeRate(lastSubmittedSnapshot.daysPay));
      setHourlyRateNonWorkingDays(toSafeRate(lastSubmittedSnapshot.hourlyRateNonWorkingDays));
      setOtPaymentDueB(toSafeRate(lastSubmittedSnapshot.otPaymentDueB));
      if (lastSubmittedSnapshot.opRate !== undefined) {
        setOpRate(toSafeRate(lastSubmittedSnapshot.opRate));
      }
      if (lastSubmittedSnapshot.claimDate) {
        setClaimDate(toSafeStr(lastSubmittedSnapshot.claimDate));
      }
      setIsSpecialAssignedOt(
        lastSubmittedSnapshot.claimType !== 'OP' &&
          Array.isArray(lastSubmittedSnapshot.rows) &&
          lastSubmittedSnapshot.rows.some(r => Boolean(r?.isSpecialAssignment))
      );
    }
    setIsEditUnlocked(false);
    setLoadedClaimStatus('submitted');
    isSubmittedRef.current = true;
    hasUserModifiedRef.current = false;
    setHasUserModified(false);
    setHasUnsavedChanges(false);
    setValidationError(null);
    showIslandSuccess('Edits discarded and claim re-locked.', 'Claim Locked');
  };

  // Column A: Regular Overtime (Mon-Fri, plus Saturdays/non-working days ONLY for unlocked-rate designations; NOT Special OT, NOT Holiday Override, NOT Leave, NOT Half Day)
  const columnA_Rows = useMemo(() => {
    return rows.filter(
      r =>
        !r.isLeave &&
        !r.halfDaySession &&
        !(isRowHoliday(r) && !r.isHolidayOverride) &&
        !(isDaysPayOnlyNonWorking && isOtherDayRow(r)) &&
        !(r.isSpecialAssignment ?? isSpecialAssignedOt) &&
        !r.isHolidayOverride &&
        (r.totalMinutes || 0) > 0
    );
  }, [rows, isSpecialAssignedOt, holidayMap, isDaysPayOnlyNonWorking]);

  const colAMinutes = useMemo(() => {
    return columnA_Rows.reduce((acc, r) => acc + (r.totalMinutes || 0), 0);
  }, [columnA_Rows]);

  const colADecimalHours = useMemo(() => {
    return parseFloat((colAMinutes / 60).toFixed(2));
  }, [colAMinutes]);

  const otPaymentDueA = useMemo(() => {
    if (hourlyRate === '' || isNaN(Number(hourlyRate))) return 0;
    return Math.round(colADecimalHours * Number(hourlyRate) * 100) / 100;
  }, [colADecimalHours, hourlyRate]);

  // Column B: Special Assigned OT (no limit) OR Holiday Overridden Overtime (never non-working days for locked-rate designations, never Half Day)
  const columnB_Rows = useMemo(() => {
    return rows.filter(
      r =>
        !r.isLeave &&
        !r.halfDaySession &&
        !(isRowHoliday(r) && !r.isHolidayOverride) &&
        !(isDaysPayOnlyNonWorking && isOtherDayRow(r)) &&
        ((r.isSpecialAssignment ?? isSpecialAssignedOt) || r.isHolidayOverride) &&
        (r.totalMinutes || 0) > 0
    );
  }, [rows, isSpecialAssignedOt, holidayMap, isDaysPayOnlyNonWorking]);

  const colBMinutes = useMemo(() => {
    return columnB_Rows.reduce((acc, r) => acc + (r.totalMinutes || 0), 0);
  }, [columnB_Rows]);

  const colBDecimalHours = useMemo(() => {
    return parseFloat((colBMinutes / 60).toFixed(2));
  }, [colBMinutes]);

  // Special OT on weekdays
  const specialOtWeekdayMinutes = useMemo(() => {
    return rows
      .filter(r => !r.isLeave && !r.halfDaySession && isWeekdayWorkingDay(r) && (r.isSpecialAssignment ?? isSpecialAssignedOt) && !r.isHolidayOverride)
      .reduce((acc, r) => acc + (r.totalMinutes || 0), 0);
  }, [rows, holidayMap, isSpecialAssignedOt]);

  const specialOtWeekdayPayment = useMemo(() => {
    if (hourlyRate === '' || isNaN(Number(hourlyRate))) return 0;
    return Math.round((specialOtWeekdayMinutes / 60) * Number(hourlyRate) * 100) / 100;
  }, [specialOtWeekdayMinutes, hourlyRate]);

  // Overridden Holiday Overtime: for unlocked-rate designations, earns Day's Pay AND Non-Working Days Hourly Rate;
  // for locked-rate designations, earns Day's Pay ONLY (0 OT hours).
  const holidayOverriddenRows = useMemo(() => {
    if (isDaysPayOnlyNonWorking) return [];
    return rows.filter(r => !r.isLeave && !r.halfDaySession && r.isHolidayOverride && ((r.totalMinutes || 0) > 0 || (r.totalWorkMinutes || 0) > 0));
  }, [rows, isDaysPayOnlyNonWorking]);

  const holidayOtMinutes = useMemo(() => {
    if (isDaysPayOnlyNonWorking) return 0;
    return holidayOverriddenRows.reduce((acc, r) => acc + (r.totalMinutes || 0), 0);
  }, [holidayOverriddenRows, isDaysPayOnlyNonWorking]);

  const holidayDecimalHours = useMemo(() => {
    return parseFloat((holidayOtMinutes / 60).toFixed(2));
  }, [holidayOtMinutes]);

  const effectiveNonWorkingHourlyRate = useMemo(() => {
    if (isDaysPayOnlyNonWorking) return 0;
    if (hourlyRate !== '' && !isNaN(Number(hourlyRate))) {
      return Number(hourlyRate);
    }
    if (hourlyRateNonWorkingDays !== '' && !isNaN(Number(hourlyRateNonWorkingDays))) {
      return Number(hourlyRateNonWorkingDays);
    }
    return 0;
  }, [hourlyRateNonWorkingDays, hourlyRate, isDaysPayOnlyNonWorking]);

  const holidayHourlyPayment = useMemo(() => {
    if (isDaysPayOnlyNonWorking || effectiveNonWorkingHourlyRate <= 0) return 0;
    return Math.round(holidayDecimalHours * effectiveNonWorkingHourlyRate * 100) / 100;
  }, [holidayDecimalHours, effectiveNonWorkingHourlyRate, isDaysPayOnlyNonWorking]);

  // Other days (Saturdays, Sundays, non-working days, holidays)
  // Condition: Saturday requires minimum 6 hours (360 mins) to earn a Day's Payment; overridden holidays/Sundays earn Day's payment if worked.
  const otherDaysWorkedRows = useMemo(() => {
    return rows.filter(r => {
      if (r.isLeave) return false;
      if (!isOtherDayRow(r)) return false;
      if (isRowHoliday(r) && !r.isHolidayOverride) return false;
      const isSat = r.dayOfWeek === 'Sat' || getDayOfWeek(r.date) === 'Sat';
      if (isSat) {
        return (r.totalWorkMinutes || 0) >= 360;
      }
      return (r.totalWorkMinutes || 0) > 0;
    });
  }, [rows, holidayMap]);

  const daysPayCount = otherDaysWorkedRows.length;

  const daysPayTotal = useMemo(() => {
    if (daysPay === '' || isNaN(Number(daysPay))) return 0;
    return Math.round(daysPayCount * Number(daysPay) * 100) / 100;
  }, [daysPayCount, daysPay]);

  // Payment for Column B (Special Assignment & Holiday Override)
  const calculatedPaymentB = useMemo(() => {
    const manualB = otPaymentDueB !== '' ? Number(otPaymentDueB) : 0;
    return Math.round((specialOtWeekdayPayment + holidayHourlyPayment + (isNaN(manualB) ? 0 : manualB)) * 100) / 100;
  }, [specialOtWeekdayPayment, holidayHourlyPayment, otPaymentDueB]);

  const totalOtPayment = useMemo(() => {
    return Math.round((otPaymentDueA + calculatedPaymentB + daysPayTotal) * 100) / 100;
  }, [otPaymentDueA, calculatedPaymentB, daysPayTotal]);

  const opSummary = useMemo(
    () => summarizeOutOfPocketRows(rows, otDisplayFormat),
    [rows, otDisplayFormat]
  );

  // Days Worked & Working Days (Can be claimed) + Live User Leave Balances
  const daysWorkedCount = useMemo(() => {
    return rows.filter(
      r =>
        !r.isLeave &&
        !(isRowHoliday(r) && !r.isHolidayOverride) &&
        ((r.totalWorkMinutes || 0) > 0 ||
          (r.totalMinutes || 0) > 0 ||
          (isOpClaim && ((r.opAmount || 0) > 0 || (r.daysPaymentAmount || 0) > 0)))
    ).length;
  }, [rows, holidayMap, isOpClaim]);

  const canBeClaimedWorkingDaysCount = useMemo(() => {
    return rows.filter(r => {
      if (r.isLeave || !isWeekdayWorkingDay(r)) return false;
      if (isOpClaim) {
        return (r.totalMinutes || 0) >= OP_INCREMENT_STEP || isOpRowClaimable(r);
      }
      // Standard OT policy: working-day OT is calculated in 15-minute increments (minimum 15 mins required to claim)
      return (r.totalMinutes || 0) >= 15;
    }).length;
  }, [rows, holidayMap, isOpClaim]);

  const isTargetCarryOverLeaveRole = useMemo(
    () =>
      isCarryOverRole(
        userRelevantRole,
        targetProfile?.roleName || targetProfile?.designation || designation
      ),
    [userRelevantRole, targetProfile?.roleName, targetProfile?.designation, designation]
  );

  const targetLeaveResetOptions = useMemo(
    () => ({
      ...(targetProfile?.leaveBalanceResetDate
        ? {
            resetDate: targetProfile.leaveBalanceResetDate,
            resetAt: targetProfile.leaveBalanceResetAt,
          }
        : {}),
      carryOverAcrossYears: isTargetCarryOverLeaveRole,
    }),
    [targetProfile?.leaveBalanceResetDate, targetProfile?.leaveBalanceResetAt, isTargetCarryOverLeaveRole]
  );

  const userLeaveBalances = useMemo(() => {
    return computeUserLeaveBalances(
      userClaimsHistory,
      leaveCategories,
      claimYear,
      rows,
      userRelevantRole,
      holidayDateSet,
      targetLeaveResetOptions
    );
  }, [userClaimsHistory, leaveCategories, claimYear, rows, userRelevantRole, holidayDateSet, targetLeaveResetOptions]);

  const getLeaveCategoryAvailability = (
    catName: string,
    currentRow: OvertimeRow,
    requiredDeduction: number
  ): {
    canSelect: boolean;
    remainingAfterAllRows: number | null;
    isUnlimited: boolean;
    totalAllowed: number | null;
    used: number;
  } => {
    const cleanTarget = catName.trim().toLowerCase();
    const balItem = userLeaveBalances.find(
      b =>
        b.categoryName.toLowerCase() === cleanTarget ||
        b.categoryId.toLowerCase() === cleanTarget
    );
    if (!balItem || balItem.isUnlimited || balItem.totalAllowed === null) {
      return {
        canSelect: true,
        remainingAfterAllRows: null,
        isUnlimited: true,
        totalAllowed: null,
        used: balItem?.used ?? 0,
      };
    }

    const isWorkingLeaveRow = !isDateWeekendOrHolidayForLeave(currentRow);
    let currentRowContribution = 0;
    if (isWorkingLeaveRow) {
      if (
        currentRow.isLeave &&
        toSafeStr(currentRow.leaveType).trim().toLowerCase() === balItem.categoryName.toLowerCase()
      ) {
        const isHalfCat =
          balItem.categoryId === 'half_day' ||
          balItem.categoryName.toLowerCase().includes('half');
        currentRowContribution = isHalfCat ? 0.5 : 1;
      } else if (
        !currentRow.isLeave &&
        (currentRow.halfDaySession || getRowHalfDayInfo(currentRow).session) &&
        toSafeStr(currentRow.halfDayLeaveType).trim().toLowerCase() === balItem.categoryName.toLowerCase()
      ) {
        currentRowContribution = 0.5;
      }
    }

    const availableBeforeThisRow =
      Math.round((balItem.totalAllowed - balItem.used + currentRowContribution) * 100) / 100;
    const canSelect = availableBeforeThisRow > 0 && availableBeforeThisRow >= requiredDeduction;
    return {
      canSelect,
      remainingAfterAllRows: Math.max(0, balItem.balance ?? 0),
      isUnlimited: false,
      totalAllowed: balItem.totalAllowed,
      used: balItem.used,
    };
  };

  const summary = useMemo(() => {
    if (isOpClaim) {
      return {
        totalMinutes: opSummary.totalOpMinutes,
        totalHoursFormatted: opSummary.totalHoursFormatted,
        totalDecimalHours: opSummary.totalDecimalHours,
        colAMinutes: 0,
        colADecimalHours: 0,
        colAFormatted: '00:00',
        colBMinutes: 0,
        colBDecimalHours: 0,
        colBFormatted: '00:00',
        otDaysCount: opSummary.loggedDaysCount,
        cappedCount: 0,
        daysPayCount: 0,
        daysPayTotal: 0,
        holidayOtMinutes: 0,
        holidayDecimalHours: 0,
        holidayHourlyPayment: 0,
        specialOtWeekdayPayment: 0,
        calculatedPaymentB: 0,
      };
    }
    const totalMin = colAMinutes + colBMinutes;
    const otDays = columnA_Rows.length + columnB_Rows.length;
    const cappedCount = rows.filter(r => r.isCapped).length;
    const totalHoursFormatted = formatMinutesToTime(totalMin, 'hhmm');
    const totalDecimalHours = parseFloat((totalMin / 60).toFixed(2));

    return {
      totalMinutes: totalMin,
      totalHoursFormatted,
      totalDecimalHours,
      colAMinutes,
      colADecimalHours,
      colAFormatted: formatMinutesToTime(colAMinutes, 'hhmm'),
      colBMinutes,
      colBDecimalHours,
      colBFormatted: formatMinutesToTime(colBMinutes, 'hhmm'),
      otDaysCount: otDays,
      cappedCount,
      daysPayCount,
      daysPayTotal,
      holidayOtMinutes,
      holidayDecimalHours,
      holidayHourlyPayment,
      specialOtWeekdayPayment,
      calculatedPaymentB,
    };
  }, [
    isOpClaim,
    opSummary,
    colAMinutes,
    colBMinutes,
    columnA_Rows,
    columnB_Rows,
    rows,
    daysPayCount,
    daysPayTotal,
    holidayOtMinutes,
    holidayDecimalHours,
    holidayHourlyPayment,
    specialOtWeekdayPayment,
    calculatedPaymentB,
  ]);

  const validateForm = (): boolean => {
    setValidationError(null);
    setShowValidationAttention(true);

    if (!employeeName.trim()) {
      setValidationError('Please enter employee name.');
      scrollToErrorTarget({ type: 'employeeName' });
      return false;
    }

    // Check day cards completeness & shift conflicts and auto-scroll directly to the first error
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const val = getRowValidation(r);
      if (val.hasIssue) {
        const dayLabel = `Day #${i + 1}${r.date ? ` (${r.date})` : ''}`;
        if (val.isHalfDayConflict && val.friendlyMessage) {
          setValidationError(`${dayLabel}: ${val.friendlyMessage}`);
        } else if (val.isHalfDayOutError && val.friendlyMessage) {
          setValidationError(`${dayLabel}: ${val.friendlyMessage}`);
        } else if (val.isHalfDayInError && val.friendlyMessage) {
          setValidationError(`${dayLabel}: ${val.friendlyMessage}`);
        } else if (val.isMissingHalfDayLeaveType && val.friendlyMessage) {
          setValidationError(`${dayLabel}: ${val.friendlyMessage}`);
        } else if (val.isMissingTimeOut) {
          setValidationError(`${dayLabel}: Time Out is missing. Enter Time Out, clear the entry, or mark this day as Leave.`);
        } else if (val.isMissingTimeIn) {
          setValidationError(`${dayLabel}: Time In is missing when Time Out is provided.`);
        } else if (val.hasSameSession) {
          setValidationError(`${dayLabel}: Time In and Time Out cannot be in the same AM/PM session.`);
        } else if (val.isZeroDuration) {
          setValidationError(`${dayLabel}: Time In and Time Out cannot be the same (${r.startTime}).`);
        } else if (val.isMissingReason) {
          setValidationError(`${dayLabel}: Please enter duties / nature of work for this entry.`);
        } else if (val.isDuplicateDate) {
          setValidationError(`${dayLabel}: Date ${r.date} is duplicated on another row.`);
        } else if (val.isHolidayNotOverridden) {
          setValidationError(
            `${dayLabel}: ${val.friendlyMessage || 'Tick "I worked on this holiday" to log hours, or clear the times.'}`
          );
        } else if (val.isSatShortHours) {
          setValidationError(
            `${dayLabel}: Saturday Day's Pay requires at least 6 hours worked, or enter Time In & Time Out for hourly OT.`
          );
        } else if (val.friendlyMessage) {
          setValidationError(`${dayLabel}: ${val.friendlyMessage}`);
        }

        // Ensure the row card is visible even if a restrictive filter was active
        if (cardFilter !== 'all' && cardFilter !== 'issues') {
          setCardFilter('all');
        }
        scrollToErrorTarget({ type: 'row', rowId: r.id, focusField: val.focusTarget });
        return false;
      }
    }

    if (isOpClaim) {
      if (opSummary.totalOpMinutes <= 0 && opSummary.totalAmountRs <= 0) {
        setValidationError(
          opShiftCutoffTime
            ? `No claimable Out of Pocket hours recorded yet (on working weekdays, OP begins 1 hour after shift end at ${opShiftCutoffTime} in 15-minute steps).`
            : 'No claimable Out of Pocket hours recorded yet (minimum 15 minutes required).'
        );
        scrollToErrorTarget({ type: 'timesheet' });
        return false;
      }
    } else if (summary.totalMinutes <= 0 && daysPayCount <= 0) {
      setValidationError(
        'No claimable overtime recorded yet. Enter Time In and Time Out on at least one working day (worked-but-no-OT days and Leave days do not print).'
      );
      scrollToErrorTarget({ type: 'timesheet' });
      return false;
    }

    setHighlightedErrorRowId(null);
    return true;
  };

  const checkSundayOrHolidayReview = (trigger: 'preview' | 'download' | 'save'): boolean => {
    if (hasReviewedSunday) return true;
    const sundayOrHolidayRows = rows.filter(r => {
      if (r.isLeave) return false;
      const isSun = r.dayOfWeek === 'Sun' || getDayOfWeek(r.date) === 'Sun';
      const isHol = isRowHoliday(r);
      return (isSun || isHol) && !!r.isHolidayOverride && (r.startTime || r.endTime || r.totalWorkMinutes > 0);
    });
    if (sundayOrHolidayRows.length > 0) {
      setSundayRowsToReview(sundayOrHolidayRows);
      setSundayReviewTrigger(trigger);
      setIsSundayReviewModalOpen(true);
      return false;
    }
    return true;
  };

  const handleConfirmSundayReview = () => {
    setHasReviewedSunday(true);
    setIsSundayReviewModalOpen(false);
    if (sundayReviewTrigger === 'preview') {
      executePreviewPdf();
    } else if (sundayReviewTrigger === 'download') {
      openConfirmOrReplaceModal('download');
    } else if (sundayReviewTrigger === 'save') {
      openConfirmOrReplaceModal('save');
    }
  };

  // Strictly identify claimed rows for submission & PDF print, isolated by Claim Type
  const isClaimedRow = (r: OvertimeRow): boolean => {
    if (!r || r.isLeave || r.halfDaySession) return false;
    const isHol = isRowHoliday(r);
    if (isHol && !r.isHolidayOverride) return false;

    if (isOpClaim) {
      return isOpRowClaimable(r);
    }

    const safeDate = toSafeStr(r.date);
    const isSat = r.dayOfWeek === 'Sat' || getDayOfWeek(safeDate) === 'Sat';
    const isOther = isSat || isHol || !!r.isDaysPayment;
    const hasValidOt = !(isDaysPayOnlyNonWorking && isOther) && (r.totalMinutes || 0) > 0;
    const specialHoursStr = toSafeStr(r.specialAssignmentHours).trim();
    const hasSpecialHours =
      !(isDaysPayOnlyNonWorking && isOther) &&
      Boolean(
        specialHoursStr !== '' &&
        specialHoursStr !== '0' &&
        specialHoursStr !== '00:00'
      );
    const hasOpAmount = Boolean(
      (r.daysPaymentAmount || 0) > 0 &&
      (Boolean(toSafeStr(r.startTime).trim()) || Boolean(toSafeStr(r.endTime).trim()) || Boolean(toSafeStr(r.reason).trim()))
    );
    const isQualifiedSatDayPay = isSat && (!!r.isDaysPayment || isDaysPayOnlyNonWorking) && (r.totalWorkMinutes || 0) >= 360;
    const isQualifiedHolDayPay = isHol && !!r.isHolidayOverride && (r.totalWorkMinutes || 0) > 0;

    return hasValidOt || hasSpecialHours || hasOpAmount || isQualifiedSatDayPay || isQualifiedHolDayPay;
  };

  // Identify attended entries that did not generate claimable OT/OP so the system keeps them (PDF still excludes them)
  const isAttendedNoClaimRow = (r: OvertimeRow): boolean => {
    if (!r || r.isLeave) return false;
    if (isClaimedRow(r)) return false;
    const hasTimes =
      Boolean(toSafeStr(r.startTime).trim()) && Boolean(toSafeStr(r.endTime).trim());
    return (r.totalWorkMinutes || 0) > 0 || hasTimes;
  };

  const buildClaimRecord = (status: 'draft' | 'submitted' = 'submitted', customRows?: OvertimeRow[]): ClaimRecord => {
    const claimId = activeClaimId || initialClaim?.id || 'clm_' + Date.now();
    const sourceRows = customRows || rows;
    // Keep claimed dates AND attended-but-no-OT/OP rows in system records (PDF generator strictly filters to claimable rows only)
    const persistedSubmittedRows = sortRowsByDateChronological(
      sourceRows.filter(
        r => isClaimedRow(r) || isAttendedNoClaimRow(r) || Boolean(r.halfDaySession)
      )
    );
    const activeRows = status === 'draft' ? sourceRows : persistedSubmittedRows;

    const adminPfUpper = toSafeStr(userProfile?.employeeNumber || userProfile?.pfNumber)
      .trim()
      .toUpperCase();
    const targetOtherPfUpper = toSafeStr(
      selectedOtherUserProfile?.employeeNumber || selectedOtherUserProfile?.pfNumber
    )
      .trim()
      .toUpperCase();
    const resolvedUserId = isPreparingForOtherUser
      ? toSafeStr(selectedOtherUserProfile?.id || selectedUserId).trim()
      : toSafeStr(selectedUserId || userProfile?.id || currentUser?.uid, 'user_1').trim();
    const formEmpNoUpper = toSafeStr(employeeNumber).trim().toUpperCase();
    const resolvedEmployeeNumber = isPreparingForOtherUser
      ? targetOtherPfUpper || (formEmpNoUpper && formEmpNoUpper !== adminPfUpper ? formEmpNoUpper : '')
      : formEmpNoUpper || adminPfUpper;
    const resolvedEmployeeName = isPreparingForOtherUser
      ? toSafeStr(employeeName || selectedOtherUserProfile?.name).trim()
      : toSafeStr(employeeName).trim();
    const resolvedBranchCode = toSafeStr(
      isPreparingForOtherUser
        ? selectedOtherUserProfile?.branchCode
        : targetProfile?.branchCode || userProfile?.branchCode
    ).trim();

    const saveNow = new Date();
    const saveNowIso = saveNow.toISOString();
    const effectiveClaimDate = getLocalDateKey(saveNow);

    const commonBase = {
      id: claimId,
      userId: resolvedUserId,
      claimNumber:
        activeClaimNumber ||
        initialClaim?.claimNumber ||
        `CLM-${claimYear}-${String(MONTH_NAMES.indexOf(claimMonth) + 1).padStart(2, '0')}-${Math.floor(100 + Math.random() * 900)}`,
      employeeName: resolvedEmployeeName,
      employeeNumber: resolvedEmployeeNumber,
      designation,
      branch,
      ...(resolvedBranchCode ? { branchCode: resolvedBranchCode } : {}),
      department,
      claimType: effectiveClaimType,
      month: claimMonth,
      year: claimYear,
      claimDate: effectiveClaimDate,
      status,
      createdAt: lastSubmittedSnapshot?.createdAt || initialClaim?.createdAt || saveNowIso,
      updatedAt: saveNowIso,
    };

    // Preserve leaves, Half Day deductions, and attended-but-not-claimed entries for Integrated Calendar, Leave Balance & full-month reload
    const snapshotRows = sortRowsByDateChronological(
      sourceRows.filter(
        r =>
          isClaimedRow(r) ||
          Boolean(r.isLeave) ||
          Boolean(r.halfDaySession) ||
          (r.totalWorkMinutes || 0) > 0 ||
          (Boolean(toSafeStr(r.startTime).trim()) && Boolean(toSafeStr(r.endTime).trim()))
      )
    );

    if (isOpClaim) {
      // Strictly isolated Form 10610 Out of Pocket record — NO Day's Pay ever allocated
      // summarizeOutOfPocketRows skips non-claimable attended rows automatically via isOpRowClaimable
      const opRecordSummary = summarizeOutOfPocketRows(activeRows, otDisplayFormat);
      return {
        ...commonBase,
        claimType: 'OP',
        templateId: OP_TEMPLATE_ID,
        opRate: effectiveOpRate,
        opWeekdayMinutes: opRecordSummary.weekdayMinutes,
        opNonWorkingMinutes: opRecordSummary.nonWorkingMinutes,
        opWeekdayPayment: opRecordSummary.weekdayAmountRs,
        opNonWorkingPayment: opRecordSummary.nonWorkingAmountRs,
        daysPayCount: 0,
        daysPayTotal: 0,
        rows: activeRows.map(r => ({
          ...r,
          ...(r.halfDaySession
            ? {
                rawOtMinutes: 0,
                totalMinutes: 0,
                totalFormatted: formatMinutesToTime(0, otDisplayFormat),
                opAmount: 0,
                opApprovedByManager: false,
              }
            : {}),
          isSpecialAssignment: false,
          isDaysPayment: false,
          daysPaymentAmount: 0,
        })),
        timesheetSnapshotRows: snapshotRows,
        totalMinutes: opRecordSummary.totalOpMinutes,
        totalHoursFormatted: opRecordSummary.totalHoursFormatted,
        totalDecimalHours: opRecordSummary.totalDecimalHours,
        otDaysCount: opRecordSummary.loggedDaysCount,
        totalOtPayment: opRecordSummary.totalAmountRs,
      };
    }

    const normalizedActiveRows = activeRows.map(r => {
      if (r.halfDaySession) {
        return {
          ...r,
          isSpecialAssignment: false,
          rawOtMinutes: 0,
          totalMinutes: 0,
          totalFormatted: formatMinutesToTime(0, otDisplayFormat),
          isCapped: false,
          uncappedMinutes: 0,
          isDaysPayment: false,
          daysPaymentAmount: 0,
        };
      }
      if (isRowHoliday(r) && !r.isHolidayOverride) {
        return {
          ...r,
          isSpecialAssignment: false,
          rawOtMinutes: 0,
          totalMinutes: 0,
          totalFormatted: '',
          isCapped: false,
          uncappedMinutes: 0,
        };
      }
      if (isDaysPayOnlyNonWorking && isOtherDayRow(r)) {
        return {
          ...r,
          isSpecialAssignment: false,
          rawOtMinutes: 0,
          totalMinutes: 0,
          totalFormatted: '00:00',
          isCapped: false,
          uncappedMinutes: 0,
        };
      }
      return {
        ...r,
        isSpecialAssignment: r.isSpecialAssignment ?? isSpecialAssignedOt,
      };
    });

    const totalMinutes = normalizedActiveRows.reduce((acc, r) => acc + (r.totalMinutes || 0), 0);
    const otDaysCount = normalizedActiveRows.filter(r => !r.isLeave && !r.halfDaySession && (r.totalMinutes || 0) > 0).length;
    const totalDecimalHours = parseFloat((totalMinutes / 60).toFixed(2));
    const totalHoursFormatted = formatMinutesToTime(totalMinutes, otDisplayFormat);

    // Column A: Regular overtime (Working days; plus Saturdays/non-working days ONLY for unlocked-rate designations)
    const calculatedPaymentA =
      hourlyRate !== '' && !isNaN(Number(hourlyRate))
        ? Math.round(
            normalizedActiveRows
              .filter(
                r =>
                  !r.isLeave &&
                  !(isRowHoliday(r) && !r.isHolidayOverride) &&
                  !(isDaysPayOnlyNonWorking && isOtherDayRow(r)) &&
                  !(r.isSpecialAssignment ?? isSpecialAssignedOt) &&
                  !r.isHolidayOverride
              )
              .reduce((acc, r) => acc + (r.totalMinutes || 0), 0) /
              60 *
              Number(hourlyRate) *
              100
          ) / 100
        : 0;

    const currentDaysPayCount = normalizedActiveRows.filter(r => {
      if (r.isLeave) return false;
      if (!isOtherDayRow(r)) return false;
      if (isRowHoliday(r) && !r.isHolidayOverride) return false;
      const isSat = r.dayOfWeek === 'Sat' || getDayOfWeek(r.date) === 'Sat';
      return isSat ? (r.totalWorkMinutes || 0) >= 360 : (r.totalWorkMinutes || 0) > 0;
    }).length;
    const currentDaysPayTotal =
      daysPay !== '' && !isNaN(Number(daysPay))
        ? Math.round(currentDaysPayCount * Number(daysPay) * 100) / 100
        : 0;

    // Column B: Special Assigned OT AND Holiday Override OT (weekday Special OT only for locked-rate designations)
    const specialOtWeekdayMin = normalizedActiveRows
      .filter(r => isWeekdayWorkingDay(r) && (r.isSpecialAssignment ?? isSpecialAssignedOt) && !r.isHolidayOverride)
      .reduce((acc, r) => acc + (r.totalMinutes || 0), 0);
    const specialOtWeekdayPayment =
      hourlyRate !== '' && !isNaN(Number(hourlyRate))
        ? Math.round((specialOtWeekdayMin / 60) * Number(hourlyRate) * 100) / 100
        : 0;

    const currentHolidayOtMin = isDaysPayOnlyNonWorking
      ? 0
      : normalizedActiveRows
          .filter(r => r.isHolidayOverride)
          .reduce((acc, r) => acc + (r.totalMinutes || 0), 0);
    const currentHolidayPayment =
      !isDaysPayOnlyNonWorking && effectiveNonWorkingHourlyRate > 0
        ? Math.round((currentHolidayOtMin / 60) * effectiveNonWorkingHourlyRate * 100) / 100
        : 0;

    const manualB = otPaymentDueB !== '' ? Number(otPaymentDueB) : 0;
    const calculatedPaymentB = Math.round((specialOtWeekdayPayment + currentHolidayPayment + (isNaN(manualB) ? 0 : manualB)) * 100) / 100;
    const calculatedTotalPayment = Math.round((calculatedPaymentA + calculatedPaymentB + currentDaysPayTotal) * 100) / 100;

    return {
      ...commonBase,
      claimType: 'OT',
      rows: normalizedActiveRows,
      timesheetSnapshotRows: snapshotRows,
      totalMinutes,
      totalHoursFormatted,
      totalDecimalHours,
      otDaysCount,
      totalRemuneration: (totalRemuneration !== '' && !isNaN(Number(totalRemuneration))) ? Number(totalRemuneration) : undefined,
      hourlyRate: (hourlyRate !== '' && !isNaN(Number(hourlyRate))) ? Number(hourlyRate) : undefined,
      daysPay: (daysPay !== '' && !isNaN(Number(daysPay))) ? Number(daysPay) : undefined,
      hourlyRateNonWorkingDays: isDaysPayOnlyNonWorking
        ? undefined
        : ((hourlyRate !== '' && !isNaN(Number(hourlyRate))) ? Number(hourlyRate) : undefined),
      isRatesUnlocked: !isTargetUserRatesLocked,
      isRatesLocked: isTargetUserRatesLocked,
      daysPayCount: currentDaysPayCount,
      daysPayTotal: currentDaysPayTotal,
      otPaymentDueA: calculatedPaymentA,
      otPaymentDueB: calculatedPaymentB,
      totalOtPayment: calculatedTotalPayment,
      templateId: activeTemplate.id || OT_TEMPLATE_ID,
    };
  };

  // Check if there is any uncompleted data entered (ONLY true if user actively made changes!)
  const hasUncompletedData = useMemo(() => {
    if (!hasUserModified) return false;
    const hasEmployee = Boolean(employeeName.trim() || employeeNumber.trim());
    return hasEmployee || rows.length > 0;
  }, [hasUserModified, employeeName, employeeNumber, rows.length]);

  // Saves the in-progress timesheet as draft to Firestore and localStorage
  const performSaveDraft = async () => {
    if (isSubmittedRef.current) return;
    // Never overwrite an already submitted claim back to 'draft' during error-fix editing
    if (loadedClaimStatus === 'submitted') return;
    if (!autoSaveDraftEnabled) return;
    // CRITICAL: NEVER save draft unless user actually made a modification!
    if (!hasUserModifiedRef.current || !hasUncompletedData) return;

    try {
      setIsAutoSaving(true);

      const effectiveUid = toSafeStr(selectedUserId || currentUser?.uid || userProfile?.id, 'usr');
      const cleanUid = effectiveUid.replace(/[^a-zA-Z0-9_-]/g, '_');
      const deterministicDraftId = 'clm_draft_' + cleanUid + '_' + claimYear + '_' + toSafeStr(claimMonth).toLowerCase();

      // If user is editing an existing claim, keep its ID. Otherwise use activeClaimId or deterministic draft ID.
      const claimIdToUse = activeClaimId || initialClaim?.id || deterministicDraftId;
      if (!activeClaimId) setActiveClaimId(claimIdToUse);

      const claimNumberToUse =
        activeClaimNumber ||
        initialClaim?.claimNumber ||
        `CLM-${claimYear}-${String(MONTH_NAMES.indexOf(claimMonth) + 1).padStart(2, '0')}-${Math.floor(100 + Math.random() * 900)}`;
      if (!activeClaimNumber) setActiveClaimNumber(claimNumberToUse);

      // Auto-save always builds as draft status. If user was editing an existing submitted item,
      // this transitions it to 'draft' so if left uncompleted, it automatically appears in the Drafts list.
      const draftClaim = buildClaimRecord('draft');
      draftClaim.id = claimIdToUse;
      draftClaim.claimNumber = claimNumberToUse;

      // Hash comparison to avoid redundant Firestore writes
      const currentHash = JSON.stringify({
        id: claimIdToUse,
        m: draftClaim.month,
        y: draftClaim.year,
        rows: draftClaim.rows.map(r => ({
          d: r.date,
          s: r.startTime,
          e: r.endTime,
          r: r.reason,
          sp: r.isSpecialAssignment,
          ho: r.isHolidayOverride,
          lv: r.isLeave,
          lt: r.leaveType,
          hds: r.halfDaySession || null,
          hdlt: r.halfDayLeaveType || '',
          hdr: r.halfDayReason || '',
          abm: Boolean(r.approvedByManager),
          opabm: Boolean(r.opApprovedByManager),
          opa: r.opAmount || 0,
        })),
        snapHd: (draftClaim.timesheetSnapshotRows || [])
          .filter(r => r.isLeave || r.halfDaySession || r.halfDayLeaveType)
          .map(r => `${r.date}|${r.isLeave ? 'L' : ''}|${r.leaveType || ''}|${r.halfDaySession || ''}|${r.halfDayLeaveType || ''}|${r.halfDayReason || ''}`),
        tot: draftClaim.totalMinutes,
        hr: draftClaim.hourlyRate,
        dp: draftClaim.daysPay,
        opr: draftClaim.opRate,
        rem: draftClaim.totalRemuneration,
      });

      if (lastSavedHashRef.current === currentHash) {
        setIsAutoSaving(false);
        return;
      }
      lastSavedHashRef.current = currentHash;

      // Save to localStorage ONLY for the signed-in user's own sheets (never store another user's draft in admin browser cache)
      const isOtherUserDraft = Boolean(draftClaim.userId && !adminOwnIds.has(draftClaim.userId));
      if (!isOtherUserDraft) {
        saveClaim(draftClaim);
        saveDraftClaim(draftClaim, draftClaim.userId);
      }

      // Save to Cloud Firestore under the target user's userId
      await setDoc(doc(db, 'claims', draftClaim.id), sanitizeFirestoreData(draftClaim));

      const timeFormatted = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setLastAutoSaveTime(timeFormatted);
      setHasUnsavedChanges(false);
      notifyDraftSaved({
        month: draftClaim.month,
        year: draftClaim.year,
        claimType: draftClaim.claimType,
        timeFormatted,
        otherUserName: isOtherUserDraft ? draftClaim.employeeName : undefined,
      });
    } catch (err) {
      console.warn('Draft save notice:', err);
    } finally {
      setIsAutoSaving(false);
    }
  };

  // Debounced auto-save effect for uncompleted sheets
  useEffect(() => {
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      return;
    }
    if (!autoSaveDraftEnabled) return;
    if (isSubmittedRef.current) return;
    if (!hasUserModifiedRef.current || !hasUncompletedData) return;

    setHasUnsavedChanges(true);

    // Do not auto-save a submitted claim as a draft while user is fixing errors
    if (loadedClaimStatus === 'submitted') return;

    const timer = setTimeout(() => {
      performSaveDraft();
    }, 1800);

    return () => clearTimeout(timer);
  }, [
    hasUserModified,
    hasUncompletedData,
    autoSaveDraftEnabled,
    loadedClaimStatus,
    rows,
    employeeName,
    employeeNumber,
    designation,
    branch,
    department,
    claimMonth,
    claimYear,
    claimDate,
    hourlyRate,
    daysPay,
    totalRemuneration,
    otPaymentDueB,
    isSpecialAssignedOt,
    selectedTemplateId,
  ]);

  const latestDraftDataRef = useRef({
    buildClaimRecord,
    autoSaveDraftEnabled,
    isSubmittedClaim,
    isPreparingForOtherUser,
    selectedUserId,
    claimYear,
    claimMonth,
    activeClaimId,
    activeClaimNumber,
  });

  useEffect(() => {
    latestDraftDataRef.current = {
      buildClaimRecord,
      autoSaveDraftEnabled,
      isSubmittedClaim,
      isPreparingForOtherUser,
      selectedUserId,
      claimYear,
      claimMonth,
      activeClaimId,
      activeClaimNumber,
    };
  });

  // Window unload / unmount fallback save: ONLY runs on actual unmount or window close,
  // and ONLY if the user actively modified their own non-submitted claim
  useEffect(() => {
    const handleBeforeUnload = () => {
      const data = latestDraftDataRef.current;
      if (
        data.autoSaveDraftEnabled &&
        !data.isSubmittedClaim &&
        !data.isPreparingForOtherUser &&
        !isSubmittedRef.current &&
        hasUserModifiedRef.current
      ) {
        const effectiveUid = toSafeStr(data.selectedUserId || userProfile?.id || currentUser?.uid, 'usr');
        const cleanUid = effectiveUid.replace(/[^a-zA-Z0-9_-]/g, '_');
        const deterministicDraftId = 'clm_draft_' + cleanUid + '_' + data.claimYear + '_' + toSafeStr(data.claimMonth).toLowerCase();
        const draft = data.buildClaimRecord('draft');
        draft.id = data.activeClaimId || initialClaim?.id || deterministicDraftId;
        draft.claimNumber = data.activeClaimNumber || initialClaim?.claimNumber || draft.claimNumber;
        saveClaim(draft);
        saveDraftClaim(draft, draft.userId);
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      const data = latestDraftDataRef.current;
      if (
        data.autoSaveDraftEnabled &&
        !data.isSubmittedClaim &&
        !data.isPreparingForOtherUser &&
        !isSubmittedRef.current &&
        hasUserModifiedRef.current
      ) {
        const effectiveUid = toSafeStr(data.selectedUserId || userProfile?.id || currentUser?.uid, 'usr');
        const cleanUid = effectiveUid.replace(/[^a-zA-Z0-9_-]/g, '_');
        const deterministicDraftId = 'clm_draft_' + cleanUid + '_' + data.claimYear + '_' + toSafeStr(data.claimMonth).toLowerCase();
        const draft = data.buildClaimRecord('draft');
        draft.id = data.activeClaimId || initialClaim?.id || deterministicDraftId;
        draft.claimNumber = data.activeClaimNumber || initialClaim?.claimNumber || draft.claimNumber;
        saveClaim(draft);
        saveDraftClaim(draft, draft.userId);
      }
    };
  }, []);

  // Route Submit / Download through the Replace Existing Submission dialog when a submitted claim already exists for this month
  const openConfirmOrReplaceModal = (mode: 'save' | 'download') => {
    if (!isSubmittedClaim && existingSameMonthSubmittedClaim) {
      setClaimToReplace(existingSameMonthSubmittedClaim);
      setReplaceConfirmMode(mode);
      return;
    }
    if (mode === 'save') {
      setIsConfirmSaveClaimOpen(true);
    } else {
      setIsConfirmDownloadOpen(true);
    }
  };

  // Trigger confirmation dialog for Save / Submit Claim
  const handleSaveClaim = () => {
    if (isSubmittedLocked || isSavingClaim || isGeneratingPdf) return;
    if (!validateForm()) return;
    if (!checkSundayOrHolidayReview('save')) return;
    openConfirmOrReplaceModal('save');
  };

  // Triggered from inside PDF Preview modal: submit OT sheet just like direct Submit button
  const handleSaveClaimFromPreview = () => {
    if (isSubmittedLocked || isSavingClaim || isGeneratingPdf) return;
    if (!validateForm()) {
      setIsPreviewOpen(false);
      return;
    }
    openConfirmOrReplaceModal('save');
  };

  // User confirmed replacing the existing same-month submitted claim
  const handleConfirmReplaceSubmission = () => {
    const mode = replaceConfirmMode;
    const target = claimToReplace;
    if (!mode || !target) {
      setReplaceConfirmMode(null);
      setClaimToReplace(null);
      return;
    }
    if (mode === 'save') {
      void confirmCommitSaveClaim(target);
    } else {
      setReplaceConfirmMode(null);
      setClaimToReplace(null);
      void executeGenerateAndDownload(rows, target);
    }
  };

  // Commit Save Claim to Firestore after user confirmation
  const confirmCommitSaveClaim = async (replaceTarget?: ClaimRecord | null) => {
    if (isSavingClaim) return;
    setIsSavingClaim(true);
    isSubmittedRef.current = true;
    const claim = buildClaimRecord('submitted');

    // If finalizing an in-progress draft, remember its ID so we clean up the draft doc
    let draftIdToDelete: string | null = null;
    if (toSafeStr(claim.id).startsWith('clm_draft_')) {
      draftIdToDelete = claim.id;
      const finalClaimId = 'clm_' + Date.now() + '_' + Math.floor(100 + Math.random() * 900);
      claim.id = finalClaimId;
    }

    // If replacing an existing same-month submitted claim, verify same owner and overwrite cleanly in place
    const canOverwriteTarget =
      Boolean(replaceTarget?.id) &&
      (replaceTarget!.userId === claim.userId ||
        (Boolean(claim.employeeNumber) &&
          toSafeStr(replaceTarget!.employeeNumber).trim().toUpperCase() ===
            claim.employeeNumber.trim().toUpperCase()));
    if (canOverwriteTarget && replaceTarget) {
      claim.id = replaceTarget.id;
      if (replaceTarget.claimNumber) {
        claim.claimNumber = replaceTarget.claimNumber;
      }
      if (replaceTarget.createdAt) {
        claim.createdAt = replaceTarget.createdAt;
      }
    }

    const isOtherUserClaim = Boolean(claim.userId && !adminOwnIds.has(claim.userId));

    try {
      if (isOtherUserClaim) {
        // Ensure another user's claim is NEVER cached inside the admin's own localStorage history
        if (currentUser?.uid) deleteClaim(claim.id, currentUser.uid);
        if (userProfile?.id && userProfile.id !== currentUser?.uid) deleteClaim(claim.id, userProfile.id);
      } else {
        saveClaim(claim);
        clearDraftClaim(claim.userId);
      }
      if (draftIdToDelete && draftIdToDelete !== claim.id) {
        deleteClaim(draftIdToDelete, claim.userId);
        if (currentUser?.uid) deleteClaim(draftIdToDelete, currentUser.uid);
        if (userProfile?.id) deleteClaim(draftIdToDelete, userProfile.id);
        try {
          await deleteDoc(doc(db, 'claims', draftIdToDelete));
        } catch (_) {}
      }
      await setDoc(doc(db, 'claims', claim.id), sanitizeFirestoreData(claim));

      const previousSnapshot = (canOverwriteTarget ? replaceTarget : null) || lastSubmittedSnapshot || initialClaim;
      const isUpdateAction = Boolean(
        canOverwriteTarget || (initialClaim && initialClaim.status !== 'draft') || loadedClaimStatus === 'submitted'
      );
      const claimKindWord = claim.claimType === 'OP' ? 'Out of Pocket' : 'Overtime';

      // Record administrative audit log with comprehensive before vs after state comparison
      await recordAuditLog({
        action: isUpdateAction ? 'CLAIM_UPDATE' : 'CLAIM_CREATE',
        actionLabel: canOverwriteTarget
          ? `Replaced Existing Monthly ${claimKindWord} Claim Timesheet`
          : isUpdateAction
          ? `Updated ${claimKindWord} Claim Timesheet`
          : `Submitted ${claimKindWord} Claim Timesheet`,
        targetType: 'claim',
        targetId: claim.id,
        targetDescription: `${claim.claimNumber} (${claim.employeeName} - ${claim.month}/${claim.year})`,
        beforeState: previousSnapshot
          ? {
              employeeName: previousSnapshot.employeeName,
              designation: previousSnapshot.designation,
              branch: previousSnapshot.branch,
              department: previousSnapshot.department,
              month: previousSnapshot.month,
              year: previousSnapshot.year,
              totalHoursFormatted: previousSnapshot.totalHoursFormatted,
              totalMinutes: previousSnapshot.totalMinutes,
              totalOtPayment: previousSnapshot.totalOtPayment,
              hourlyRate: previousSnapshot.hourlyRate,
              daysPay: previousSnapshot.daysPay,
              otDaysCount: previousSnapshot.otDaysCount,
              claimType: previousSnapshot.claimType,
              status: previousSnapshot.status,
            }
          : undefined,
        afterState: {
          employeeName: claim.employeeName,
          designation: claim.designation,
          branch: claim.branch,
          department: claim.department,
          month: claim.month,
          year: claim.year,
          totalHoursFormatted: claim.totalHoursFormatted,
          totalMinutes: claim.totalMinutes,
          totalOtPayment: claim.totalOtPayment,
          hourlyRate: claim.hourlyRate,
          daysPay: claim.daysPay,
          otDaysCount: claim.otDaysCount,
          claimType: claim.claimType,
          status: claim.status,
        },
        details: {
          month: claim.month,
          year: claim.year,
          totalHours: claim.totalHoursFormatted,
          totalMinutes: claim.totalMinutes,
          totalOtPayment: claim.totalOtPayment,
          claimType: claim.claimType,
          branch: claim.branch,
          department: claim.department,
          hourlyRate: claim.hourlyRate,
          daysPay: claim.daysPay,
        },
      });

      // Dispatch automatic OT / OP claim submission confirmation email via Make (non-blocking)
      const claimantProfile =
        allUsers.find((u) => u.id === claim.userId) ||
        (claim.userId === userProfile?.id ? userProfile : null);
      const claimantEmail = (
        claimantProfile?.email ||
        (claim.userId === currentUser?.uid ? currentUser?.email : '') ||
        ''
      )
        .trim()
        .toLowerCase();

      const activeClaimRows = Array.isArray(claim.rows) ? claim.rows : [];
      const claimedDaysCount = activeClaimRows.filter(isClaimedRow).length;
      const daysPayCount = activeClaimRows.filter((r) => (r.daysPaymentAmount || 0) > 0).length;
      const totalAmountFormatted = `Rs. ${Number(claim.totalOtPayment || 0).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
      const submittedByRole: 'Self-Submitted' | 'Branch Admin' | 'Super Admin' =
        claim.userId === currentUser?.uid
          ? 'Self-Submitted'
          : isSuperAdmin
          ? 'Super Admin'
          : 'Branch Admin';
      const formMeta = getClaimTypeFormMeta(claim.claimType);
      const isClaimUpdate = isUpdateAction;

      // Always send in-app System notification to the claimant (even if no email is registered)
      let savedSubmitNotifId: string | undefined;
      if (claim.userId || claimantProfile?.id) {
        const isSelfClaim =
          claim.userId === currentUser?.uid ||
          claim.userId === userProfile?.id ||
          (claimantProfile?.id && claimantProfile.id === userProfile?.id);
        const notifId = generateSystemNotificationId();
        if (isSelfClaim) savedSubmitNotifId = notifId;
        void sendSystemNotification({
          id: notifId,
          userId: claimantProfile?.id || claim.userId,
          extraUserIds: isSelfClaim
            ? [claim.userId, currentUser?.uid, userProfile?.id]
            : [claim.userId],
          userName: getCallingName(claimantProfile, claim.employeeName || 'Team Member'),
          userBranch: claim.branch || claimantProfile?.branch || '',
          heading: `${claim.month} ${claim.year} Submitted Successfully`,
          body: `Claim #${claim.claimNumber} (${formMeta.formCode}) for ${claim.month} ${claim.year} has been ${
            isClaimUpdate ? 'updated' : 'submitted'
          }.\nClaimed Days: ${claimedDaysCount}\nTotal Hours: ${claim.totalHoursFormatted || '00:00'}\nTotal Amount: ${totalAmountFormatted}${
            claim.branch ? `\nBranch: ${claim.branch}` : ''
          }\nSubmitted By: ${submittedByRole}`,
          priority: 'medium',
          eventType: 'claim_submission',
          suppressIslandPopup: Boolean(isSelfClaim),
        });
      }

      if (claimantEmail && claimantEmail.includes('@')) {
        void (async () => {
          await refreshEmailActivitySettingsFromFirestore();
          await sendClaimSubmittedEmailViaMake({
            to: claimantEmail,
            recipientName: getCallingName(claimantProfile, claim.employeeName || 'Team Member'),
            pfNumber: claim.employeeNumber || claimantProfile?.employeeNumber || claimantProfile?.pfNumber || '',
            claimId: claim.id,
            claimNumber: claim.claimNumber,
            claimType: claim.claimType === 'OP' ? 'OP' : 'OT',
            formCode: formMeta.formCode,
            formName: formMeta.templateName,
            month: claim.month,
            year: claim.year,
            branch: claim.branch,
            department: claim.department,
            designation: claim.designation,
            isUpdate: isClaimUpdate,
            claimedDaysCount,
            totalHoursFormatted: claim.totalHoursFormatted,
            daysPayCount,
            totalAmountFormatted,
            submittedByRole,
          });
        })().catch(() => {});
      }

      notifyClaimSubmitted({
        month: claim.month,
        year: claim.year,
        claimNumber: claim.claimNumber,
        claimType: claim.claimType,
        totalHours: claim.totalHoursFormatted || '00:00',
        totalAmount: totalAmountFormatted,
        isUpdate: isClaimUpdate,
        otherUserName: isOtherUserClaim ? claim.employeeName : undefined,
        notificationId: savedSubmitNotifId,
      });

      // Lock the submitted claim in place and keep all month rows (including attended no-OT/OP & leaves) sorted chronologically
      setActiveClaimId(claim.id);
      setActiveClaimNumber(claim.claimNumber);
      setLoadedClaimStatus('submitted');
      setIsEditUnlocked(false);
      setLastSubmittedSnapshot(claim);
      if (claim.claimDate) setClaimDate(claim.claimDate);
      hasUserModifiedRef.current = false;
      setHasUserModified(false);
      setHasUnsavedChanges(false);
      lastSavedHashRef.current = '';
      isSubmittedRef.current = true;
      setRows(prev => sortRowsByDateChronological(prev));

      setClaimSavedSuccess(true);
      setIsConfirmSaveClaimOpen(false);
      setReplaceConfirmMode(null);
      setClaimToReplace(null);
      setIsPreviewOpen(false);
      if (onClaimSaved) onClaimSaved(claim);
      if (onNavigateToHistory) {
        onNavigateToHistory();
      } else {
        setTimeout(() => setClaimSavedSuccess(false), 4000);
      }
    } catch (err) {
      isSubmittedRef.current = false;
      handleFirestoreError(err, OperationType.WRITE, `claims/${claim.id}`);
      setIsConfirmSaveClaimOpen(false);
      setReplaceConfirmMode(null);
      setClaimToReplace(null);
    } finally {
      setIsSavingClaim(false);
    }
  };

  // Executes PDF generation and opens preview
  const executePreviewPdf = async () => {
    setIsGeneratingPdf(true);
    setValidationError(null);
    try {
      const claim = buildClaimRecord();
      const { blob, url, filename } = await generateOvertimePdf(
        claim,
        activeTemplate,
        settings.globalPrinterOffsetX,
        settings.globalPrinterOffsetY
      );

      // Clean up previous blob URL to prevent memory leaks and stale caches
      if (previewPdfUrl && previewPdfUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(previewPdfUrl);
        } catch (_) {}
      }

      setPreviewPdfUrl(url);
      setPreviewPdfBlob(blob);
      setPreviewFilename(filename);
      setIsPreviewOpen(true);
    } catch (err: any) {
      setValidationError('PDF generation error: ' + err.message);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Preview PDF handler
  const handlePreviewPdf = async () => {
    if (!validateForm()) return;
    if (!checkSundayOrHolidayReview('preview')) return;
    executePreviewPdf();
  };

  // Direct read-only PDF download when viewing an already submitted & locked claim
  const executeReadOnlyDownloadPdf = async () => {
    if (isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    setValidationError(null);
    try {
      const claimToPrint = lastSubmittedSnapshot || buildClaimRecord('submitted');
      const { url, filename } = await generateOvertimePdf(
        claimToPrint,
        activeTemplate,
        settings.globalPrinterOffsetX,
        settings.globalPrinterOffsetY
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      }, 10000);
      showIslandSuccess(`Downloaded ${filename}`, 'PDF Ready');
    } catch (err: any) {
      setValidationError('Failed to download PDF: ' + err.message);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Triggered by "Download PDF" button to start confirmation sequence
  const handleInitiateDownload = () => {
    if (isGeneratingPdf || isSavingClaim) return;
    if (isSubmittedLocked) {
      void executeReadOnlyDownloadPdf();
      return;
    }
    if (!validateForm()) return;
    if (!checkSundayOrHolidayReview('download')) return;
    openConfirmOrReplaceModal('download');
  };

  // Triggered from inside PDF Preview modal: download & post as submitted just like direct Download button
  const handleDownloadFromPreview = () => {
    if (isGeneratingPdf || isSavingClaim) return;
    if (isSubmittedLocked) {
      void executeReadOnlyDownloadPdf();
      return;
    }
    if (!validateForm()) {
      setIsPreviewOpen(false);
      return;
    }
    openConfirmOrReplaceModal('download');
  };

  // Step 1: User confirmed download intent; Leaves, worked-but-no-OT days, and unclaimed holidays
  // are automatically excluded from printed PDF while kept in system record, so generate & submit directly.
  const handleConfirmDownloadStep1 = () => {
    setIsConfirmDownloadOpen(false);
    void executeGenerateAndDownload(rows);
  };

  // Step 2: User confirmed keeping No-OT days in system and downloading PDF (kept for modal compatibility)
  const handleConfirmRemoveNoOtAndDownload = () => {
    setIsNoOtModalOpen(false);
    void executeGenerateAndDownload(rows);
  };

  // Generates PDF, downloads file, and posts OT/OP sheet as submitted
  const executeGenerateAndDownload = async (claimRows: OvertimeRow[], replaceTarget?: ClaimRecord | null) => {
    setIsGeneratingPdf(true);
    isSubmittedRef.current = true;
    try {
      const claim = buildClaimRecord('submitted', claimRows);

      // If finalizing an in-progress draft, remember its ID to delete the draft document
      let draftIdToDelete: string | null = null;
      if (toSafeStr(claim.id).startsWith('clm_draft_')) {
        draftIdToDelete = claim.id;
        const finalClaimId = 'clm_' + Date.now() + '_' + Math.floor(100 + Math.random() * 900);
        claim.id = finalClaimId;
      }

      // If replacing an existing same-month submitted claim, verify same owner & reuse its ID/claimNumber before PDF generation
      const canOverwriteTarget =
        Boolean(replaceTarget?.id) &&
        (replaceTarget!.userId === claim.userId ||
          (Boolean(claim.employeeNumber) &&
            toSafeStr(replaceTarget!.employeeNumber).trim().toUpperCase() ===
              claim.employeeNumber.trim().toUpperCase()));
      if (canOverwriteTarget && replaceTarget) {
        claim.id = replaceTarget.id;
        if (replaceTarget.claimNumber) {
          claim.claimNumber = replaceTarget.claimNumber;
        }
        if (replaceTarget.createdAt) {
          claim.createdAt = replaceTarget.createdAt;
        }
      }

      const { url, filename } = await generateOvertimePdf(
        claim,
        activeTemplate,
        settings.globalPrinterOffsetX,
        settings.globalPrinterOffsetY
      );

      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      }, 10000);

      const isOtherUserClaim = Boolean(claim.userId && !adminOwnIds.has(claim.userId));

      // Save finalized submitted claim (skip localStorage write when admin submits on behalf of another user)
      if (isOtherUserClaim) {
        if (currentUser?.uid) deleteClaim(claim.id, currentUser.uid);
        if (userProfile?.id && userProfile.id !== currentUser?.uid) deleteClaim(claim.id, userProfile.id);
      } else {
        saveClaim(claim);
        clearDraftClaim(claim.userId);
      }
      if (draftIdToDelete && draftIdToDelete !== claim.id) {
        deleteClaim(draftIdToDelete, claim.userId);
        if (currentUser?.uid) deleteClaim(draftIdToDelete, currentUser.uid);
        if (userProfile?.id) deleteClaim(draftIdToDelete, userProfile.id);
        try {
          await deleteDoc(doc(db, 'claims', draftIdToDelete));
        } catch (_) {}
      }

      // Save strictly to Firestore under the relevant user's account
      await setDoc(doc(db, 'claims', claim.id), sanitizeFirestoreData(claim));

      // Record administrative audit log for PDF generation/export
      await recordAuditLog({
        action: 'CLAIM_EXPORT_PDF',
        actionLabel: canOverwriteTarget
          ? `Exported & Replaced Existing Monthly ${claim.claimType === 'OP' ? 'Out of Pocket' : 'Overtime'} Claim PDF`
          : `Exported & Submitted Official ${claim.claimType === 'OP' ? 'Out of Pocket' : 'Overtime'} Claim Timesheet PDF`,
        targetType: 'claim',
        targetId: claim.id,
        targetDescription: `${claim.claimNumber} (${claim.employeeName} - ${claim.month}/${claim.year})`,
        afterState: {
          filename,
          totalHours: claim.totalHoursFormatted,
          totalOtPayment: claim.totalOtPayment,
          month: claim.month,
          year: claim.year,
          status: claim.status,
        },
      });

      const exportedAmountFormatted = `Rs. ${Number(claim.totalOtPayment || 0).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
      const exportFormMeta = getClaimTypeFormMeta(claim.claimType);
      const exportSubmittedByRole = !isOtherUserClaim
        ? 'Self'
        : isSuperAdmin
        ? 'Super Admin'
        : 'Branch Admin';
      let savedExportNotifId: string | undefined;
      if (claim.userId) {
        const exportNotifId = generateSystemNotificationId();
        if (!isOtherUserClaim) savedExportNotifId = exportNotifId;
        void sendSystemNotification({
          id: exportNotifId,
          userId: claim.userId,
          extraUserIds: isOtherUserClaim
            ? undefined
            : [currentUser?.uid, userProfile?.id],
          userName: claim.employeeName || 'Team Member',
          userBranch: claim.branch || '',
          heading: `${claim.month} ${claim.year} Submitted Successfully`,
          body: `Claim #${claim.claimNumber} (${exportFormMeta.formCode}) for ${claim.month} ${claim.year} has been ${
            canOverwriteTarget ? 'updated' : 'submitted'
          } and the official PDF (${filename}) was exported.\nTotal Hours: ${
            claim.totalHoursFormatted || '00:00'
          }\nTotal Amount: ${exportedAmountFormatted}${
            claim.branch ? `\nBranch: ${claim.branch}` : ''
          }\nSubmitted By: ${exportSubmittedByRole}`,
          priority: 'medium',
          eventType: 'claim_submission',
          suppressIslandPopup: !isOtherUserClaim,
        });
      }
      notifyClaimSubmitted({
        month: claim.month,
        year: claim.year,
        claimNumber: claim.claimNumber,
        claimType: claim.claimType,
        totalHours: claim.totalHoursFormatted || '00:00',
        totalAmount: exportedAmountFormatted,
        isUpdate: canOverwriteTarget,
        isPdfDownloaded: true,
        otherUserName: isOtherUserClaim ? claim.employeeName : undefined,
        notificationId: savedExportNotifId,
      });

      // Lock submitted claim in place & preserve full month rows sorted chronologically
      setActiveClaimId(claim.id);
      setActiveClaimNumber(claim.claimNumber);
      setLoadedClaimStatus('submitted');
      setIsEditUnlocked(false);
      setLastSubmittedSnapshot(claim);
      if (claim.claimDate) setClaimDate(claim.claimDate);
      hasUserModifiedRef.current = false;
      setHasUserModified(false);
      setHasUnsavedChanges(false);
      lastSavedHashRef.current = '';
      isSubmittedRef.current = true;
      setRows(prev => sortRowsByDateChronological(prev));

      setClaimSavedSuccess(true);
      setIsPreviewOpen(false);
      if (onClaimSaved) onClaimSaved(claim);
      if (onNavigateToHistory) {
        setTimeout(() => onNavigateToHistory(), 220);
      } else {
        setTimeout(() => setClaimSavedSuccess(false), 4000);
      }
    } catch (err: any) {
      isSubmittedRef.current = false;
      setValidationError('Failed to generate PDF download: ' + err.message);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  if (isBranchForbidden) {
    return (
      <div className="max-w-3xl mx-auto p-6 sm:p-8">
        <div className="bg-amber-50 dark:bg-amber-950/40 hc-dark:bg-black hc-amber:bg-black border-2 border-amber-300 dark:border-amber-800 hc-dark:border-white hc-amber:border-amber-400 rounded-3xl p-8 text-center space-y-4 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-900/50 border border-amber-200 dark:border-amber-700 flex items-center justify-center mx-auto text-amber-700 dark:text-amber-300">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-bold text-amber-950 dark:text-amber-200 hc-amber:text-amber-100">Branch Access Restricted</h2>
          <p className="text-sm text-amber-900/80 dark:text-amber-200/80 max-w-lg mx-auto leading-relaxed">
            Administrators can only prepare and view {initialClaim?.claimType === 'OP' || isOpClaim ? 'out of pocket' : 'overtime'} sheets for users belonging to their own branch (<span className="font-bold text-amber-950 dark:text-amber-100">{userProfile?.branch || 'Unassigned'}</span>). This claim belongs to the <span className="font-bold text-amber-950 dark:text-amber-100">{initialClaim?.branch || 'another'}</span> branch.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-5 pb-6">
      {/* Top Heading Island */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-5 border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-xs space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black tracking-tight">
                {isOpClaim ? 'Timesheet & Out of Pocket Entry' : 'Timesheet & Overtime Entry'}
              </h1>
              {isSubmittedLocked && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold text-[11px] bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/60 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400">
                  <Lock className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  <span>Submitted &bull; Locked</span>
                </span>
              )}
              {isSubmittedClaim && isEditUnlocked && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold text-[11px] bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700/70">
                  <Unlock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                  <span>Editing Submitted</span>
                </span>
              )}
              {loadedClaimStatus === 'draft' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold text-[11px] bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60">
                  <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                  <span>Draft</span>
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold text-[11px] border ${
                  isOpClaim
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                    : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/60'
                } hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400`}
              >
                <Lock className="w-2.5 h-2.5 opacity-75" />
                <span>{claimFormMeta.shortLabel}</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 mt-1">
              {isOpClaim
                ? 'Log daily worked times and out-of-pocket allowances under Monthly Out of Pocket (Form 10610).'
                : 'Enter daily Time In, Time Out, and Duties to calculate overtime claims and generate print-ready A4 sheets.'}
            </p>
          </div>

          {isSuperAdmin && onNavigateToDesigner && (
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              <button
                type="button"
                onClick={onNavigateToDesigner}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800/60 transition cursor-pointer whitespace-nowrap text-center hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400"
              >
                Customize Form Layout
              </button>
            </div>
          )}
        </div>

        {/* Compact Heading Bottom Line: Year + Month Dropdowns + Small Auto-save Draft Button */}
        <div
          ref={employeeHeaderRef}
          className="pt-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/40 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2"
        >
          <div
            className={`flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 ${
              isSubmittedClaim && isEditUnlocked ? 'opacity-60 pointer-events-none' : ''
            }`}
            title={
              isSubmittedClaim && isEditUnlocked
                ? 'Finish updating or cancel editing before switching month/year'
                : undefined
            }
          >
            <div className="shrink-0 w-[88px] sm:w-[96px]">
              <ModernSelect
                size="xs"
                ariaLabel="Claim Year"
                modalTitle="Select Claim Year"
                searchable={false}
                value={String(Number.isFinite(claimYear) ? claimYear : new Date().getFullYear())}
                onChange={val => handleYearChange(parseInt(val, 10) || new Date().getFullYear())}
                triggerClassName="bg-slate-50 dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700 font-mono tabular-nums font-bold"
                options={yearOptions.map(y => ({
                  value: String(y),
                  label: String(y),
                }))}
              />
            </div>

            <div className="min-w-0 flex-1 sm:flex-initial sm:w-[148px]">
              <ModernSelect
                size="xs"
                ariaLabel="Claim Month"
                modalTitle="Select Claim Month"
                searchable={false}
                icon={<Calendar className="w-3.5 h-3.5" />}
                value={claimMonth}
                onChange={val => handleMonthChange(val)}
                triggerClassName="bg-slate-50 dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700 font-bold"
                options={MONTH_NAMES.map(m => ({
                  value: m,
                  label: m,
                }))}
              />
            </div>
          </div>

          {!isSubmittedClaim ? (
            <button
              type="button"
              role="switch"
              aria-checked={autoSaveDraftEnabled}
              onClick={() => handleToggleAutoSave(!autoSaveDraftEnabled)}
              title={
                autoSaveDraftEnabled
                  ? lastAutoSaveTime
                    ? `Auto-save draft enabled (saved at ${lastAutoSaveTime})`
                    : 'Auto-save draft enabled'
                  : 'Auto-save draft paused'
              }
              className={`h-8 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-lg border text-[11px] font-semibold transition cursor-pointer select-none whitespace-nowrap shrink-0 ${
                autoSaveDraftEnabled
                  ? 'bg-indigo-50/80 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800/60 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/60 hc-dark:bg-black hc-dark:border-white hc-dark:text-white hc-amber:bg-black hc-amber:border-amber-400 hc-amber:text-amber-300'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <span
                className={`relative inline-flex h-3.5 w-6 shrink-0 items-center rounded-full transition-colors ${
                  autoSaveDraftEnabled ? 'bg-indigo-600 hc-dark:bg-white hc-amber:bg-amber-400' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-2.5 w-2.5 transform rounded-full bg-white hc-dark:bg-black hc-amber:bg-black transition-transform ${
                    autoSaveDraftEnabled ? 'translate-x-3' : 'translate-x-0.5'
                  }`}
                />
              </span>
              <span>Auto-save</span>
              {isAutoSaving ? (
                <Loader2 className="w-3 h-3 animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
              ) : autoSaveDraftEnabled && lastAutoSaveTime ? (
                <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : null}
            </button>
          ) : (
            <span className="h-8 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap shrink-0 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hc-dark:bg-black hc-dark:border-white hc-dark:text-white hc-amber:bg-black hc-amber:border-amber-400 hc-amber:text-amber-300">
              {isSubmittedLocked ? (
                <>
                  <Lock className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Read-only</span>
                </>
              ) : (
                <>
                  <Unlock className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>Edit Mode</span>
                </>
              )}
            </span>
          )}
        </div>

        {/* Submitted & Locked Banner */}
        {isSubmittedLocked && (
          <div className="p-3 sm:p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-emerald-200 dark:border-emerald-800/60 hc-dark:border-white hc-amber:border-amber-400 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-emerald-950 dark:text-emerald-100">
            <div className="flex items-start sm:items-center gap-2 min-w-0">
              <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
              <span className="leading-snug">
                <strong>Submitted &amp; Locked:</strong> Claim{' '}
                <strong className="font-mono">{activeClaimNumber || lastSubmittedSnapshot?.claimNumber || ''}</strong> ({claimMonth} {claimYear}) is locked to prevent accidental edits. Found an error? Unlock it to make corrections.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => setIsConfirmUnlockOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black font-bold text-[11px] transition cursor-pointer whitespace-nowrap"
              >
                <Pencil className="w-3.5 h-3.5 shrink-0" />
                <span>Edit / Fix Errors</span>
              </button>
              {onNavigateToHistory && (
                <button
                  type="button"
                  onClick={onNavigateToHistory}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-emerald-100/70 dark:hover:bg-slate-700 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400 font-semibold text-[11px] transition cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span>View History</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Unlocked Editing Submitted Claim Banner */}
        {isSubmittedClaim && isEditUnlocked && (
          <div className="p-3 sm:p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-amber-300 dark:border-amber-700/70 hc-dark:border-white hc-amber:border-amber-400 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-amber-950 dark:text-amber-100">
            <div className="flex items-start sm:items-center gap-2 min-w-0">
              <Unlock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <span className="leading-snug">
                <strong>Editing Submitted Claim:</strong> Correcting{' '}
                <strong className="font-mono">{activeClaimNumber || lastSubmittedSnapshot?.claimNumber || ''}</strong> ({claimMonth} {claimYear}). Click <strong>Update &amp; Lock</strong> below to save changes.
              </span>
            </div>
            <button
              type="button"
              onClick={handleCancelUnlockSubmittedClaim}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-slate-700 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 font-semibold text-[11px] transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Cancel &amp; Re-lock</span>
            </button>
          </div>
        )}

        {/* Status Alerts & Error Banner */}
        {!isSubmittedClaim && (loadedClaimStatus === 'draft' || (toSafeStr(activeClaimId).startsWith('clm_draft_') && hasUserModified) || draftToastMessage) && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2 min-w-0">
              <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                <strong>Draft in Progress:</strong> {activeClaimNumber || initialClaim?.claimNumber} ({claimMonth} {claimYear})
              </span>
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 shrink-0">
              1 Draft / Month
            </span>
          </div>
        )}

        {draftToastMessage && (
          <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/60 text-xs text-indigo-900 dark:text-indigo-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{draftToastMessage}</span>
          </div>
        )}

        {validationError && (
          <div
            ref={validationBannerRef}
            className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800/60 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900 dark:text-rose-200"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span className="font-medium">{validationError}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {rowsWithIssues.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const firstIssue = rowsWithIssues[0];
                    const firstVal = getRowValidation(firstIssue);
                    if (cardFilter !== 'all' && cardFilter !== 'issues') {
                      setCardFilter('all');
                    }
                    scrollToErrorTarget({ type: 'row', rowId: firstIssue.id, focusField: firstVal.focusTarget });
                  }}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold text-[11px] transition cursor-pointer inline-flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <span>Go to Error</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setValidationError(null)}
                className="font-semibold text-rose-700 dark:text-rose-300 hover:text-rose-900 dark:hover:text-rose-100 px-1.5 py-1 cursor-pointer text-center"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {claimSavedSuccess && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              {isOpClaim
                ? 'Out of pocket claim submitted and locked successfully!'
                : 'Overtime claim submitted and locked successfully!'}
            </span>
          </div>
        )}

        {/* Admin User Picker */}
        {isAdmin && allUsers.length > 0 && (
          <div className="bg-slate-50 dark:bg-slate-800/80 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 p-3 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 text-xs">
            <label className="block font-semibold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1.5">
              Admin: Prepare Claim for Employee
            </label>
            <ModernSelect
              size="sm"
              modalTitle="Prepare Claim for Employee"
              searchPlaceholder="Search employee name, PF number, or branch..."
              emptyText="No employees match your search."
              searchable
              icon={<Users className="w-4 h-4" />}
              value={selectedUserId}
              disabled={isSubmittedLocked}
              onChange={val => {
                if (isSubmittedLocked) return;
                hasUserModifiedRef.current = false;
                setHasUserModified(false);
                setHasUnsavedChanges(false);
                lastSavedHashRef.current = '';
                isSubmittedRef.current = false;
                setActiveClaimId('');
                setActiveClaimNumber('');
                setReplaceConfirmMode(null);
                setClaimToReplace(null);
                setSelectedUserId(val);
              }}
              options={allUsers.map(u => {
                const pf = u.employeeNumber || u.pfNumber || '';
                const displayDesignation = formatUserDesignationDisplay(u, roleRates, '');
                return {
                  value: u.id,
                  label: u.name,
                  code: pf || undefined,
                  sublabel:
                    u.claimType === 'OP'
                      ? `OP • Form 10610${displayDesignation ? ` • ${displayDesignation}` : ''}`
                      : `OT • Form 10756 • ${displayDesignation || 'Staff'} • Cap ${u.maxOtHoursPerDay || 2.0}h`,
                  searchText: `${u.name} ${pf} ${u.branch || ''} ${u.claimType || 'OT'} ${u.designation || ''} ${displayDesignation}`,
                };
              })}
            />
            {isPreparingForOtherUser && (
              <p className="mt-1.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300 hc-amber:text-amber-200">
                Submitting this sheet will save it only to{' '}
                <strong>{selectedOtherUserProfile?.name || employeeName || 'the selected user'}</strong>&apos;s login history — not your admin history.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Collapsible Rates / OP Allowance Bar */}
      {isOpClaim ? (
        <div className="rounded-2xl p-3.5 sm:p-4 border border-emerald-200 dark:border-emerald-800/60 hc-dark:border-white hc-amber:border-amber-400 bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black shadow-xs space-y-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 shrink-0">
              <Banknote className="w-3.5 h-3.5" />
            </div>
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black truncate">
              Out of Pocket Payment Rates
            </h3>
          </div>

          {/* One-line OP Rates Strip */}
          <div className="grid grid-cols-2 gap-2 sm:gap-3 text-xs">
            <div className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 bg-slate-50/70 dark:bg-slate-800/50 hc-dark:bg-black px-2.5 sm:px-3 py-2 space-y-1">
              <div className="flex items-center justify-between gap-1 min-w-0">
                <span className="font-semibold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] truncate">
                  Weekday OP (1&times;)
                </span>
                {isSuperAdmin && !isSubmittedLocked && Number(effectiveOpRate) !== Number(resolvedRoleOpRate) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isSubmittedLocked) return;
                      hasRateOverrideRef.current = false;
                      setOpRate(resolvedRoleOpRate);
                      markUserModified();
                    }}
                    className="text-[9px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 cursor-pointer text-center"
                  >
                    Reset
                  </button>
                )}
                {(!isSuperAdmin || isSubmittedLocked) && (
                  <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                )}
              </div>
              {isSuperAdmin ? (
                <div className="relative">
                  <span className="absolute left-2 sm:left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-mono text-[11px] sm:text-xs pointer-events-none">Rs.</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={isSubmittedLocked}
                    readOnly={isSubmittedLocked}
                    value={opRate === '' || !Number.isFinite(Number(opRate)) ? '' : opRate}
                    onChange={e => {
                      if (isSubmittedLocked) return;
                      hasRateOverrideRef.current = true;
                      setOpRate(toSafeRate(e.target.value));
                      markUserModified();
                    }}
                    placeholder="0.00"
                    className="w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 disabled:bg-slate-100 dark:disabled:bg-slate-800/70 disabled:cursor-not-allowed text-slate-900 dark:text-white py-1 pl-7 sm:pl-9 pr-2 font-mono tabular-nums font-bold text-xs focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              ) : (
                <div className="font-mono font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 tabular-nums py-1 text-xs sm:text-sm truncate">
                  Rs. {effectiveOpRate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / hr
                </div>
              )}
            </div>

            <div className="min-w-0 rounded-xl border border-amber-200/80 dark:border-amber-800/60 hc-dark:border-white hc-amber:border-amber-400 bg-amber-50/50 dark:bg-amber-950/25 hc-dark:bg-black px-2.5 sm:px-3 py-2 space-y-1">
              <span className="block font-semibold text-amber-900 dark:text-amber-200 text-[11px] truncate">
                Weekend &amp; Holiday (1.5&times;)
              </span>
              <div className="font-mono font-bold text-amber-950 dark:text-amber-100 tabular-nums py-1 text-xs sm:text-sm truncate">
                Rs. {(effectiveOpRate * 1.5).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / hr
              </div>
            </div>
          </div>

          {effectiveOpRate <= 0 && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px] text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                No OP hourly rate is configured for role <strong>{designation || 'this user'}</strong> yet.{' '}
                {isSuperAdmin ? 'Enter a rate above or set it in Role Admin.' : 'Ask a Super Admin to set the OP rate in Role Admin.'}
              </span>
            </div>
          )}
        </div>
      ) : (
        /* Compact Two-Entry Overtime Payment Rates Island with Last Month Rates Reference */
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black shadow-xs overflow-hidden">
          <button
            type="button"
            onClick={() => setShowRatesPanel(prev => !prev)}
            className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="p-1.5 rounded-lg shrink-0 border bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/60 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400">
                <Banknote className="w-3.5 h-3.5" />
              </div>
              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 truncate">
                Overtime Payment Rates
              </span>
              {isDaysPayOnlyNonWorking && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800/60 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400">
                  {isAdmin || isSuperAdmin ? (
                    <>
                      <Unlock className="w-2.5 h-2.5" />
                      <span>Rates Locked &bull; Admin Override</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-2.5 h-2.5" />
                      <span>Rates Locked &bull; Day&apos;s Pay Only (Non-Working)</span>
                    </>
                  )}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0 text-xs font-semibold text-slate-600 dark:text-slate-300">
              {!showRatesPanel && (
                <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Rs. {hourlyRate !== '' && Number.isFinite(Number(hourlyRate)) ? Number(hourlyRate).toFixed(2) : '—'} / Rs. {daysPay !== '' && Number.isFinite(Number(daysPay)) ? Number(daysPay).toFixed(2) : '—'}
                </span>
              )}
              <ChevronDown
                className={`w-4 h-4 text-slate-500 dark:text-slate-400 transition-transform duration-200 ${
                  showRatesPanel ? 'rotate-180' : ''
                }`}
              />
            </div>
          </button>

          {showRatesPanel && (
            <div className="px-4 pb-3 pt-2 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/40 bg-slate-50/40 dark:bg-slate-800/40 hc-dark:bg-neutral-950 hc-amber:bg-neutral-950 space-y-2.5">
              {/* Last Month Rates Reference Strip (only for rates-unlocked users) */}
              {!isTargetUserRatesLocked ? (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-indigo-200/80 dark:border-indigo-800/70 hc-dark:border-white/60 hc-amber:border-amber-400/60 text-[11px]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                    <span className="font-bold text-indigo-900 dark:text-indigo-200 hc-dark:text-white hc-amber:text-amber-200">
                      {lastMonthRates
                        ? lastMonthRates.isExactPrevMonth
                          ? `Last Month Rates (${lastMonthRates.month} ${lastMonthRates.year}):`
                          : `Last Claimed Rates (${lastMonthRates.month} ${lastMonthRates.year}):`
                        : 'Last Month Rates:'}
                    </span>
                    {loadingLastMonthRates ? (
                      <span className="text-slate-500 dark:text-slate-400 italic">Loading previous rates...</span>
                    ) : lastMonthRates ? (
                      <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums font-bold text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-100">
                        <span>
                          Hourly:{' '}
                          {lastMonthRates.hourlyRate !== undefined
                            ? `Rs. ${Number(lastMonthRates.hourlyRate).toFixed(2)}`
                            : '—'}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600">&bull;</span>
                        <span>
                          Days Pay:{' '}
                          {lastMonthRates.daysPay !== undefined
                            ? `Rs. ${Number(lastMonthRates.daysPay).toFixed(2)}`
                            : '—'}
                        </span>
                      </div>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300">
                        No previous month claim rates found
                      </span>
                    )}
                  </div>

                  {lastMonthRates &&
                    canEditRates &&
                    (lastMonthRates.hourlyRate !== undefined || lastMonthRates.daysPay !== undefined) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!canEditRates) return;
                          if (lastMonthRates.hourlyRate !== undefined) {
                            setHourlyRate(lastMonthRates.hourlyRate);
                            setHourlyRateNonWorkingDays(lastMonthRates.hourlyRate);
                          }
                          if (lastMonthRates.daysPay !== undefined) {
                            setDaysPay(lastMonthRates.daysPay);
                          }
                          markUserModified();
                        }}
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black font-bold text-[10px] transition cursor-pointer shrink-0 shadow-2xs"
                      >
                        <Check className="w-3 h-3" />
                        <span>Use Last Month Rates</span>
                      </button>
                    )}
                </div>
              ) : isAdmin || isSuperAdmin ? (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50/80 dark:bg-amber-950/40 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 hc-dark:border-white/60 hc-amber:border-amber-400/60 text-[11px] text-amber-900 dark:text-amber-200 hc-dark:text-white hc-amber:text-amber-200">
                  <div className="flex items-center gap-2 min-w-0">
                    <Unlock className="w-3.5 h-3.5 shrink-0 text-amber-700 dark:text-amber-300" />
                    <span className="font-semibold">
                      Admin Override Enabled: Fixed role/profile rates are loaded by default, and you can modify them below.
                    </span>
                  </div>
                  {lockedFixedRates &&
                    canEditRates &&
                    (Number(hourlyRate || 0) !== Number(lockedFixedRates.hourlyRate || 0) ||
                      Number(daysPay || 0) !== Number(lockedFixedRates.daysPay || 0)) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!canEditRates) return;
                          hasRateOverrideRef.current = false;
                          setHourlyRate(lockedFixedRates.hourlyRate);
                          setDaysPay(lockedFixedRates.daysPay);
                          setHourlyRateNonWorkingDays(0);
                          markUserModified();
                        }}
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black font-bold text-[10px] transition cursor-pointer shrink-0 shadow-2xs"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset to Fixed</span>
                      </button>
                    )}
                </div>
              ) : (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50/80 dark:bg-amber-950/40 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 hc-dark:border-white/60 hc-amber:border-amber-400/60 text-[11px] text-amber-900 dark:text-amber-200 hc-dark:text-white hc-amber:text-amber-200">
                  <Lock className="w-3.5 h-3.5 shrink-0 text-amber-700 dark:text-amber-300" />
                  <span className="font-semibold">
                    Fixed rates are locked by your role / profile policy and cannot be entered or modified manually.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 sm:gap-3 text-xs">
                <div className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black px-2.5 sm:px-3 py-2 space-y-1">
                  <div className="flex items-center justify-between gap-1 min-w-0">
                    <label className="font-semibold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] truncate">
                      Hourly Rate {!canEditRates ? '' : <span className="text-rose-500">*</span>}
                    </label>
                    {!canEditRates ? (
                      <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                    ) : isTargetUserRatesLocked ? (
                      <span className="hidden sm:inline text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                        Override
                      </span>
                    ) : null}
                  </div>
                  <div className="relative">
                    <span className="absolute left-2 sm:left-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 font-mono text-[11px] sm:text-xs pointer-events-none">Rs.</span>
                    <input
                      type="number"
                      step="0.01"
                      readOnly={!canEditRates}
                      disabled={!canEditRates}
                      value={hourlyRate === '' || !Number.isFinite(Number(hourlyRate)) ? '' : hourlyRate}
                      onChange={e => {
                        if (!canEditRates) return;
                        hasRateOverrideRef.current = true;
                        const nextHr = toSafeRate(e.target.value);
                        setHourlyRate(nextHr);
                        setHourlyRateNonWorkingDays(isDaysPayOnlyNonWorking ? 0 : nextHr);
                        markUserModified();
                      }}
                      placeholder="0.00"
                      className="w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-600 hc-dark:border-white hc-amber:border-amber-400 bg-white dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black disabled:bg-amber-50/70 dark:disabled:bg-slate-800/70 disabled:text-slate-700 dark:disabled:text-slate-200 disabled:cursor-not-allowed text-slate-900 dark:text-white hc-amber:text-amber-100 py-1.5 pl-7 sm:pl-9 pr-2 font-mono tabular-nums font-bold text-xs focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black px-2.5 sm:px-3 py-2 space-y-1">
                  <div className="flex items-center justify-between gap-1 min-w-0">
                    <label className="font-semibold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] truncate">
                      Days Pay {!canEditRates ? '' : <span className="text-rose-500">*</span>}
                    </label>
                    {!canEditRates ? (
                      <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                    ) : isTargetUserRatesLocked ? (
                      <span className="hidden sm:inline text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                        Override
                      </span>
                    ) : null}
                  </div>
                  <div className="relative">
                    <span className="absolute left-2 sm:left-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 font-mono text-[11px] sm:text-xs pointer-events-none">Rs.</span>
                    <input
                      type="number"
                      step="0.01"
                      readOnly={!canEditRates}
                      disabled={!canEditRates}
                      value={daysPay === '' || !Number.isFinite(Number(daysPay)) ? '' : daysPay}
                      onChange={e => {
                        if (!canEditRates) return;
                        hasRateOverrideRef.current = true;
                        setDaysPay(toSafeRate(e.target.value));
                        markUserModified();
                      }}
                      placeholder="0.00"
                      className="w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-600 hc-dark:border-white hc-amber:border-amber-400 bg-white dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black disabled:bg-amber-50/70 dark:disabled:bg-slate-800/70 disabled:text-slate-700 dark:disabled:text-slate-200 disabled:cursor-not-allowed text-slate-900 dark:text-white hc-amber:text-amber-100 py-1.5 pl-7 sm:pl-9 pr-2 font-mono tabular-nums font-bold text-xs focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Top Summary Islands: Hours, Days, Defaults */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {/* Island 1: Hours */}
        <div className="min-w-0 rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-xs flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-amber:text-amber-300">
              Hours
            </span>
            <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300" />
          </div>

          {isOpClaim ? (
            <div className="space-y-2 tabular-nums">
              <div className="grid grid-cols-1 min-[340px]:grid-cols-3 gap-2">
                <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 hc-dark:bg-neutral-900 border border-slate-200/70 dark:border-slate-700/80 min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 truncate">
                    Weekday 1&times;
                  </div>
                  <div className="mt-0.5 text-sm sm:text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                    {opSummary.weekdayFormatted}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
                    Rs. {opSummary.weekdayAmountRs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>

                <div className="p-2 rounded-xl bg-amber-50/60 dark:bg-amber-950/35 hc-dark:bg-neutral-900 border border-amber-200/70 dark:border-amber-800/60 min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300 truncate">
                    Wknd/Hol 1.5&times;
                  </div>
                  <div className="mt-0.5 text-sm sm:text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                    {opSummary.nonWorkingFormatted}
                  </div>
                  <div className="text-[10px] text-amber-700/90 dark:text-amber-300/80 font-mono truncate">
                    Rs. {opSummary.nonWorkingAmountRs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>

                <div className="p-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/50 hc-dark:bg-neutral-900 border border-emerald-200/80 dark:border-emerald-800/60 min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 truncate">
                    Total OP
                  </div>
                  <div className="mt-0.5 text-sm sm:text-base font-bold text-emerald-950 dark:text-white hc-amber:text-amber-200">
                    {opSummary.totalHoursFormatted}
                  </div>
                  <div className="text-[10px] text-emerald-700/90 dark:text-emerald-300/80 truncate">
                    {opSummary.totalDecimalHours}h
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2 tabular-nums">
              <div className="grid grid-cols-1 min-[340px]:grid-cols-3 gap-2">
                <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 hc-dark:bg-neutral-900 border border-slate-200/70 dark:border-slate-700/80">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    Col A
                  </div>
                  <div className="mt-0.5 text-sm sm:text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                    {summary.colAFormatted}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    {summary.colADecimalHours}h
                  </div>
                </div>

                <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 hc-dark:bg-neutral-900 border border-slate-200/70 dark:border-slate-700/80">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Col B
                  </div>
                  <div className="mt-0.5 text-sm sm:text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                    {summary.colBFormatted}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    {summary.colBDecimalHours}h
                  </div>
                </div>

                <div className="p-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/50 hc-dark:bg-neutral-900 border border-indigo-200/80 dark:border-indigo-800/60">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                    Total
                  </div>
                  <div className="mt-0.5 text-sm sm:text-base font-bold text-indigo-950 dark:text-white hc-amber:text-amber-200">
                    {summary.totalHoursFormatted}
                  </div>
                  <div className="text-[10px] text-indigo-700/80 dark:text-indigo-300/80">
                    {summary.totalDecimalHours}h
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Island 2: Days */}
        <div className="min-w-0 rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-xs flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-amber:text-amber-300">
              Days
            </span>
            <Calendar className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>

          <div className="grid grid-cols-1 min-[340px]:grid-cols-3 gap-2 tabular-nums">
            <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 hc-dark:bg-neutral-900 border border-slate-200/70 dark:border-slate-700/80">
              <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate" title="Days worked">
                Days worked
              </div>
              <div className="mt-0.5 text-lg font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                {daysWorkedCount}
              </div>
            </div>

            <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 hc-dark:bg-neutral-900 border border-slate-200/70 dark:border-slate-700/80">
              <div
                className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 truncate"
                title={isOpClaim ? 'Working-day entries with >= 15 mins claimable OP' : 'Working-day entries with >= 15 mins claimable OT'}
              >
                Can be claimed
              </div>
              <div className="mt-0.5 flex items-baseline gap-1">
                <span className="text-lg font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                  {canBeClaimedWorkingDaysCount}
                </span>
                <span className="text-[10px] text-slate-400 dark:text-slate-500 truncate">Working</span>
              </div>
            </div>

            {isOpClaim ? (
              <div className="p-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 hc-dark:bg-neutral-900 border border-emerald-200/80 dark:border-emerald-800/60">
                <div
                  className="text-[10px] font-semibold text-emerald-800 dark:text-emerald-300 truncate"
                  title="Weekend & Holiday OP days (1.5x rate — no Day's Pay for OP)"
                >
                  Wknd / Hol OP
                </div>
                <div className="mt-0.5 flex items-baseline gap-1">
                  <span className="text-lg font-bold text-emerald-900 dark:text-emerald-200">
                    {opSummary.nonWorkingDaysCount}
                  </span>
                  <span className="text-[10px] text-emerald-700/75 dark:text-emerald-300/75 truncate">1.5&times;</span>
                </div>
              </div>
            ) : (
              <div className="p-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/40 hc-dark:bg-neutral-900 border border-amber-200/80 dark:border-amber-800/60">
                <div
                  className="text-[10px] font-semibold text-amber-800 dark:text-amber-300 truncate"
                  title="Allocated Days Pay"
                >
                  Allocated Days Pay
                </div>
                <div className="mt-0.5 text-lg font-bold text-amber-900 dark:text-amber-200">
                  {summary.daysPayCount}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Island 3: Defaults */}
        <div className="min-w-0 md:col-span-2 xl:col-span-1 rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-xs flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 inline-flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Defaults</span>
            </span>
            <button
              type="button"
              disabled={isSubmittedLocked}
              onClick={handleOpenDefaultReasonsModal}
              className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 hover:text-indigo-800 dark:hover:text-indigo-300 transition cursor-pointer inline-flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Edit</span>
            </button>
          </div>

          <div className="space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Mon–Fri:</span>
              <span className="font-semibold text-slate-800 dark:text-white bg-slate-50 dark:bg-slate-800/80 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 truncate min-w-0 flex-1 text-right">
                {defaultWeekdayReason || '<Blank>'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Sat:</span>
              <span className="font-semibold text-slate-800 dark:text-white bg-slate-50 dark:bg-slate-800/80 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 truncate min-w-0 flex-1 text-right">
                {defaultSaturdayReason || 'Saturday Duty'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Holidays:</span>
              <span className="font-semibold text-slate-800 dark:text-white bg-slate-50 dark:bg-slate-800/80 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 truncate min-w-0 flex-1 text-right">
                {defaultHolidayReason || '<Holiday Name>'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Daily Timesheet Entries Workspace */}
      <div
        ref={timesheetSectionRef}
        className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-xs overflow-hidden"
      >
        {/* Centered Timesheet Header, Total Days Indicator & Controls */}
        <div className="px-4 sm:px-6 py-4 bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border-b border-slate-200 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/40 flex flex-col items-center text-center gap-2.5">
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
              Daily Timesheet Entries
            </h2>
            {isSubmittedLocked && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 text-[10px] font-bold uppercase tracking-wide">
                <Lock className="w-2.5 h-2.5" />
                <span>Locked</span>
              </span>
            )}
          </div>

          <div className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 hc-amber:text-amber-200 tabular-nums">
            {String(
              visibleCardRows.length > 0 ? Math.min(activeCarouselIdx + 1, visibleCardRows.length) : 0
            ).padStart(2, '0')}{' '}
            of {String(rows.length).padStart(2, '0')} Days
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 max-w-full pt-0.5">
            {!isOpClaim && (
              <label
                className={`inline-flex items-center justify-center gap-1.5 px-3 min-h-[38px] rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-900 dark:text-indigo-200 text-xs font-semibold transition select-none whitespace-nowrap shrink-0 ${
                  isSubmittedLocked
                    ? 'opacity-45 cursor-not-allowed'
                    : 'hover:bg-indigo-100/70 dark:hover:bg-indigo-900/60 cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={isSubmittedLocked}
                  checked={isSpecialAssignedOt}
                  onChange={e => handleToggleSpecialAssignedOt(e.target.checked)}
                  className="w-3.5 h-3.5 rounded text-indigo-600 focus:ring-indigo-500 border-indigo-300 dark:border-indigo-700 cursor-pointer disabled:cursor-not-allowed"
                />
                <span>Special OT</span>
              </label>
            )}

            <button
              type="button"
              disabled={isSubmittedLocked}
              onClick={handleSortRowsByDate}
              className={`inline-flex items-center justify-center gap-1.5 px-3 min-h-[38px] rounded-xl border text-xs font-semibold transition whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
                isRowsOutOfDateOrder && !isSubmittedLocked
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-900 dark:text-amber-200 cursor-pointer ring-1 ring-amber-300/60 dark:ring-amber-700/60'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer'
              } hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400`}
              title={
                isRowsOutOfDateOrder
                  ? 'Dates are out of order — click to sort chronologically'
                  : 'Re-order date cards chronologically'
              }
            >
              <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
              <span>Sort by Date</span>
            </button>

            <button
              type="button"
              disabled={isSubmittedLocked}
              onClick={handleAddRow}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[38px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Day</span>
            </button>

            <button
              type="button"
              disabled={isSubmittedLocked}
              onClick={() => {
                if (!isSubmittedLocked) setIsConfirmResetOpen(true);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400"
              title="Reset timesheet rows"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Horizontal Day Cards Carousel View */}
        <div className="p-3.5 sm:p-5 bg-slate-50/70 dark:bg-slate-950/60 hc-dark:bg-black hc-amber:bg-black border-b border-slate-200 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/40 space-y-3.5">
            {/* Filter Bar + Swipe Hint */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setCardFilter('all')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer select-none whitespace-nowrap ${
                    cardFilter === 'all'
                      ? 'bg-indigo-600 text-white font-bold hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  All ({rows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCardFilter('claimed')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer select-none inline-flex items-center gap-1.5 whitespace-nowrap ${
                    cardFilter === 'claimed'
                      ? 'bg-emerald-600 text-white font-bold'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span>{isOpClaim ? 'Logged' : 'Claimed OT'}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                      cardFilter === 'claimed' ? 'bg-white/25 text-white' : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                    }`}
                  >
                    {rows.filter(isClaimedRow).length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setCardFilter('weekdays')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer select-none whitespace-nowrap ${
                    cardFilter === 'weekdays'
                      ? 'bg-indigo-600 text-white font-bold hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Weekdays ({rows.filter(r => isWeekdayWorkingDay(r)).length})
                </button>
                <button
                  type="button"
                  onClick={() => setCardFilter('nonworking')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer select-none whitespace-nowrap ${
                    cardFilter === 'nonworking'
                      ? 'bg-amber-600 text-white font-bold'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Sat &amp; Holidays ({rows.filter(r => isOtherDayRow(r)).length})
                </button>
                <button
                  type="button"
                  onClick={() => setCardFilter('leaves')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer select-none inline-flex items-center gap-1.5 whitespace-nowrap ${
                    cardFilter === 'leaves'
                      ? 'bg-sky-600 text-white font-bold'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span>Leaves</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                      cardFilter === 'leaves' ? 'bg-white/25 text-white' : 'bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300'
                    }`}
                  >
                    {rows.filter(isRowLeave).length}
                  </span>
                </button>
                {showValidationAttention && rowsWithIssuesCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setCardFilter('issues')}
                    className={`px-3 py-1.5 rounded-xl transition cursor-pointer select-none inline-flex items-center gap-1.5 whitespace-nowrap ${
                      cardFilter === 'issues'
                        ? 'bg-rose-600 text-white font-bold'
                        : 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-800/60'
                    }`}
                  >
                    <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <span>Issues ({rowsWithIssuesCount})</span>
                  </button>
                )}
              </div>

              <div className="hidden md:flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                <span>Swipe, drag, or use arrows &bull; Auto-advances on complete date</span>
              </div>
            </div>

            {/* Issue Callout Banner */}
            {showValidationAttention && rowsWithIssuesCount > 0 && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 rounded-xl flex flex-wrap items-center justify-between gap-2.5 text-xs text-rose-900 dark:text-rose-200">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>
                    <strong>{rowsWithIssuesCount} {rowsWithIssuesCount === 1 ? 'date needs' : 'dates need'} attention</strong> before submitting or downloading.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const firstIssue = rowsWithIssues[0];
                      if (firstIssue) {
                        const firstVal = getRowValidation(firstIssue);
                        if (cardFilter !== 'all' && cardFilter !== 'issues') {
                          setCardFilter('all');
                        }
                        scrollToErrorTarget({ type: 'row', rowId: firstIssue.id, focusField: firstVal.focusTarget });
                      }
                    }}
                    className="text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 px-3 py-1 rounded-lg transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <span>Jump to Error</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                  {cardFilter !== 'issues' && (
                    <button
                      type="button"
                      onClick={() => setCardFilter('issues')}
                      className="text-xs font-semibold text-rose-900 dark:text-rose-100 bg-rose-200/80 dark:bg-rose-900/60 hover:bg-rose-300 dark:hover:bg-rose-800 px-2.5 py-1 rounded-lg transition cursor-pointer whitespace-nowrap"
                    >
                      Filter ({rowsWithIssuesCount})
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Empty State when filtered */}
            {visibleCardRows.length === 0 && (
              <div className="p-8 text-center bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-2xl border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400">
                {cardFilter === 'issues' ? (
                  <>
                    <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-emerald-600 dark:text-emerald-400" />
                    <p className="font-bold text-sm text-emerald-900 dark:text-emerald-200">All day cards are valid!</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">No missing fields or conflicting entries detected.</p>
                  </>
                ) : (
                  <>
                    <Calendar className="w-8 h-8 mx-auto mb-2 text-slate-400 dark:text-slate-500" />
                    <p className="font-bold text-sm text-slate-800 dark:text-white">No days match this filter</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Switch back to All Days to view your full monthly entries.</p>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setCardFilter('all')}
                  className="mt-3 px-3.5 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition cursor-pointer hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black"
                >
                  View All Days
                </button>
              </div>
            )}

            {/* Horizontal Scroll Carousel with Dedicated Outside Arrow Gutters (never overlaps card inputs) */}
            {visibleCardRows.length > 0 && (
              <div className="space-y-1.5">
                {/* Mobile (< sm) Compact Prev / Counter / Next Bar above cards so inputs are 100% unobstructed */}
                <div className="flex sm:hidden items-center justify-between gap-2 px-0.5">
                  <button
                    type="button"
                    onClick={() => scrollCarouselByStep('left')}
                    disabled={!canScrollLeft}
                    aria-label="Scroll left to previous dates"
                    className={`inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-xl border text-[11px] font-semibold transition ${
                      canScrollLeft
                        ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-white shadow-2xs active:scale-95 cursor-pointer hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400'
                        : 'bg-slate-100/80 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-800 text-slate-300 dark:text-slate-600 cursor-not-allowed'
                    }`}
                  >
                    <ChevronLeft className="w-4 h-4 shrink-0" />
                    <span>Prev</span>
                  </button>

                  <span className="text-[11px] font-mono font-bold tabular-nums text-slate-600 dark:text-slate-300 hc-amber:text-amber-200">
                    {String(Math.min(activeCarouselIdx + 1, visibleCardRows.length)).padStart(2, '0')} /{' '}
                    {String(visibleCardRows.length).padStart(2, '0')}
                  </span>

                  <button
                    type="button"
                    onClick={() => scrollCarouselByStep('right')}
                    disabled={!canScrollRight}
                    aria-label="Scroll right to next dates"
                    className={`inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-xl border text-[11px] font-semibold transition ${
                      canScrollRight
                        ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-white shadow-2xs active:scale-95 cursor-pointer hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400'
                        : 'bg-slate-100/80 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-800 text-slate-300 dark:text-slate-600 cursor-not-allowed'
                    }`}
                  >
                    <span>Next</span>
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  </button>
                </div>

                {/* Desktop / Tablet (sm+): Outside Flex Gutter Arrows flanking the scroll track */}
                <div className="flex items-center gap-2 md:gap-2.5">
                  <button
                    type="button"
                    onClick={() => scrollCarouselByStep('left')}
                    disabled={!canScrollLeft}
                    aria-label="Scroll left to previous dates"
                    title="Previous date"
                    className={`hidden sm:flex shrink-0 w-9 h-9 md:w-10 md:h-10 rounded-full items-center justify-center border transition-all duration-200 ${
                      canScrollLeft
                        ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-white shadow-sm hover:bg-indigo-600 hover:text-white hover:border-indigo-600 hover:scale-105 active:scale-95 cursor-pointer hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400'
                        : 'bg-white/60 dark:bg-slate-900/50 border-slate-200/60 dark:border-slate-800 text-slate-300 dark:text-slate-600 cursor-not-allowed opacity-45'
                    }`}
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>

                  {/* Horizontal Scroll Track (Swipe + Drag + Arrows) */}
                  <div
                    ref={horizontalScrollRef}
                    onScroll={updateHorizontalScrollState}
                    onMouseDown={handleCarouselMouseDown}
                    onTouchStart={cancelHorizontalAnimation}
                    onWheel={e => {
                      if (Math.abs(e.deltaX) > 2) {
                        cancelHorizontalAnimation();
                      }
                    }}
                    className="flex-1 min-w-0 flex items-stretch gap-3.5 sm:gap-4 overflow-x-auto overflow-y-hidden no-scrollbar snap-x snap-mandatory [touch-action:pan-x_pan-y] px-1 sm:px-1.5 py-2 select-none"
                  >
                  {visibleCardRows.map(({ row, originalIndex: index }, cardIdx) => {
                    const val = getRowValidation(row);
                    const attFlags = getRowAttendanceFlags(row);
                    const halfDayInfo = getRowHalfDayInfo(row);
                    const hasVisualIssue = showValidationAttention && val.hasIssue;
                    const isScrolledTarget = highlightedErrorRowId === row.id && val.hasIssue;
                    const isLeave = Boolean(row.isLeave);
                    const hasOt = !isLeave && (row.totalMinutes || 0) > 0;
                    const isSat = row.dayOfWeek === 'Sat' || getDayOfWeek(row.date) === 'Sat';
                    const isSun = row.dayOfWeek === 'Sun' || getDayOfWeek(row.date) === 'Sun';
                    const isHol = isRowHoliday(row);
                    const isOther = !isLeave && (isSat || isSun || isHol);
                    const isRowSpecial = row.isSpecialAssignment ?? isSpecialAssignedOt;
                    const holidayInfo = holidayMap.get(row.date);
                    const dayStatus: 'workday' | 'leave' | 'holiday' = isLeave ? 'leave' : isHol ? 'holiday' : 'workday';
                    const hasWorkedNoOt =
                      !isLeave &&
                      !(isHol && !row.isHolidayOverride) &&
                      !isOther &&
                      Boolean(row.startTime && row.endTime) &&
                      (row.totalMinutes || 0) === 0;
                    const isCompleteCard = isRowCompleteWithData(row);
                    const isActiveCard = cardIdx === activeCarouselIdx;

                    return (
                      <div
                        key={row.id}
                        ref={el => {
                          rowElementRefs.current[row.id] = el;
                        }}
                        aria-disabled={isSubmittedLocked || undefined}
                        className={`flex-none w-[min(88vw,355px)] min-w-0 sm:w-[345px] md:w-[365px] lg:w-[390px] xl:w-[400px] 2xl:w-[420px] snap-center sm:snap-start rounded-2xl border p-3.5 sm:p-4 bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black transition-all flex flex-col justify-between space-y-3 ${
                          isSubmittedLocked ? 'select-none' : 'select-text'
                        } ${
                          isScrolledTarget
                            ? 'border-rose-500 ring-4 ring-rose-400/40 bg-rose-50/20 dark:bg-rose-950/30 shadow-md'
                            : hasVisualIssue
                            ? 'border-rose-400 ring-2 ring-rose-300/60 bg-rose-50/10 dark:bg-rose-950/20'
                            : isLeave
                            ? 'border-sky-300 dark:border-sky-800 bg-sky-50/20 dark:bg-sky-950/20'
                            : hasOt
                            ? 'border-indigo-300 dark:border-indigo-700 shadow-xs'
                            : isSat
                            ? 'border-amber-200 dark:border-amber-800/60'
                            : isSun
                            ? 'border-purple-200 dark:border-purple-800/60'
                            : isHol
                            ? 'border-rose-200 dark:border-rose-800/60'
                            : isActiveCard
                            ? 'border-slate-300 dark:border-slate-700 shadow-xs'
                            : 'border-slate-200 dark:border-slate-800'
                        } hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black`}
                      >
                        <div
                          className={`flex flex-col justify-between flex-1 space-y-3 ${
                            isSubmittedLocked ? 'pointer-events-none opacity-90' : ''
                          }`}
                        >
                        {/* 1. Card Top Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/40">
                          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                            <span className="font-mono tabular-nums text-xs font-bold text-slate-500 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                              #{index + 1}
                            </span>

                            <ModernDatePicker
                              ref={el => {
                                dateInputRefs.current[row.id] = el;
                              }}
                              size="xs"
                              value={toSafeStr(row.date)}
                              onChange={nextDate => updateRowField(index, 'date', nextDate)}
                              lockToMonth={{ year: claimYear, monthIndex: claimMonthIndex }}
                              modalTitle={`Select Date — ${claimMonth} ${claimYear}`}
                              ariaLabel={`Row ${index + 1} Date`}
                              placeholder="YYYY-MM-DD"
                              error={Boolean(hasVisualIssue && val.isDuplicateDate)}
                              className="w-[128px] sm:w-[136px] shrink-0"
                              triggerClassName={
                                hasVisualIssue && val.isDuplicateDate
                                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200'
                                  : 'bg-white dark:bg-slate-800'
                              }
                            />

                            <span
                              className={`inline-block px-2 py-0.5 rounded-md text-xs font-bold ${
                                isLeave
                                  ? 'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300'
                                  : isHol
                                  ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300'
                                  : isSun
                                  ? 'bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-300'
                                  : isSat
                                  ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {row.dayOfWeek || '-'}
                            </span>

                            {attFlags.isLate && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-rose-600 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black shadow-2xs">
                                Late
                              </span>
                            )}

                            {attFlags.isEarlyDep && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-rose-600 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black shadow-2xs">
                                Early Dep.
                              </span>
                            )}

                            {halfDayInfo.session && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-600 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black shadow-2xs">
                                {halfDayInfo.label}
                              </span>
                            )}

                            {isCompleteCard && !hasVisualIssue && (
                              <span
                                className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400"
                                title="Date complete (Time In, Time Out, and Duties)"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              </span>
                            )}

                            {hasVisualIssue && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 border border-rose-300 dark:border-rose-800 inline-flex items-center gap-1">
                                <AlertCircle className="w-3 h-3 text-rose-600 dark:text-rose-400 shrink-0" />
                                <span>{val.primaryIssue}</span>
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleDuplicateRow(index)}
                              className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
                              title="Duplicate day entry"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRow(index)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition cursor-pointer"
                              title="Delete day"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* 1B. Separate Standalone Day Status Islands */}
                        <div className="grid grid-cols-3 gap-1.5 sm:gap-2 text-[11px] font-semibold">
                          <button
                            type="button"
                            onClick={() => setRowDayStatus(index, 'workday')}
                            className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 py-2 px-1.5 sm:px-2.5 min-w-0 rounded-xl border transition cursor-pointer ${
                              dayStatus === 'workday'
                                ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs font-bold hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-300 hover:text-indigo-700 dark:hover:text-indigo-300'
                            }`}
                          >
                            <Briefcase className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">Workday</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setRowDayStatus(index, 'leave')}
                            className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 py-2 px-1.5 sm:px-2.5 min-w-0 rounded-xl border transition cursor-pointer ${
                              dayStatus === 'leave'
                                ? 'bg-sky-600 border-sky-600 text-white shadow-xs font-bold'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-sky-300 hover:text-sky-700 dark:hover:text-sky-300'
                            }`}
                          >
                            <CalendarOff className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">Leave</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setRowDayStatus(index, 'holiday')}
                            className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 py-2 px-1.5 sm:px-2.5 min-w-0 rounded-xl border transition cursor-pointer ${
                              dayStatus === 'holiday'
                                ? 'bg-rose-600 border-rose-600 text-white shadow-xs font-bold'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-rose-300 hover:text-rose-700 dark:hover:text-rose-300'
                            }`}
                          >
                            <Calendar className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">Holiday</span>
                          </button>
                        </div>

                        {/* Leave Mode Panel */}
                        {isLeave && (() => {
                          const isLeaveNonWorkingDay = isDateWeekendOrHolidayForLeave(row);
                          const selectedLeaveType = isLeaveNonWorkingDay ? '' : toSafeStr(row.leaveType).trim();
                          const matchedBal = selectedLeaveType
                            ? userLeaveBalances.find(
                                (b) => b.categoryName.toLowerCase() === selectedLeaveType.toLowerCase()
                              )
                            : null;

                          return (
                            <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 space-y-2.5 text-xs flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-sky-900 dark:text-sky-200 inline-flex items-center gap-1.5">
                                  <CalendarOff className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                                  <span>On Leave</span>
                                </span>
                                <span className="text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                                  Excluded from PDF
                                </span>
                              </div>

                              {isLeaveNonWorkingDay ? (
                                <div className="px-2.5 py-2 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-sky-200/80 dark:border-sky-800/60 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                  Weekend / Public Holiday &mdash; Leave categories apply to working days only. This day is not deducted from your leave balance.
                                </div>
                              ) : (
                                <>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2 items-center">
                                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                      Leave Type:
                                    </label>
                                    <ModernSelect
                                      size="xs"
                                      modalTitle="Select Leave Type"
                                      ariaLabel="Leave Type"
                                      placeholder="Select leave..."
                                      icon={<CalendarOff className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />}
                                      value={selectedLeaveType}
                                      onChange={val => updateRowLeaveType(index, val)}
                                      error={Boolean(hasVisualIssue && val.isMissingLeaveType)}
                                      triggerClassName={
                                        hasVisualIssue && val.isMissingLeaveType
                                          ? 'border-rose-500'
                                          : 'border-sky-300 dark:border-sky-700'
                                      }
                                      options={[
                                        ...leaveCategories.map((cat) => {
                                          const isHalfCat =
                                            cat.id === 'half_day' ||
                                            cat.name.toLowerCase().includes('half');
                                          const avail = getLeaveCategoryAvailability(
                                            cat.name,
                                            row,
                                            isHalfCat ? 0.5 : 1
                                          );
                                          const isSelected =
                                            selectedLeaveType.toLowerCase() === cat.name.toLowerCase();
                                          const isDisabled = !avail.canSelect && !isSelected;
                                          return {
                                            value: cat.name,
                                            label: cat.name,
                                            disabled: isDisabled,
                                            disabledReason: isDisabled ? '0 balance' : undefined,
                                          };
                                        }),
                                        ...(selectedLeaveType &&
                                        !leaveCategories.some(
                                          (cat) => cat.name.toLowerCase() === selectedLeaveType.toLowerCase()
                                        )
                                          ? [{ value: selectedLeaveType, label: selectedLeaveType }]
                                          : []),
                                      ]}
                                    />
                                  </div>

                                  {matchedBal && (
                                    <div className="px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-sky-200/80 dark:border-sky-800/60 flex items-center justify-between text-[11px] tabular-nums">
                                      <span className="text-slate-600 dark:text-slate-300 font-medium">
                                        {matchedBal.categoryName} ({claimYear})
                                      </span>
                                      {matchedBal.isUnlimited ? (
                                        <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                                          Used {matchedBal.used} &bull; Unlimited
                                        </span>
                                      ) : (
                                        <span
                                          className={`font-semibold ${
                                            Math.max(0, matchedBal.balance ?? 0) <= 0
                                              ? 'text-slate-400 dark:text-slate-500'
                                              : 'text-emerald-700 dark:text-emerald-400'
                                          }`}
                                        >
                                          Used {matchedBal.used} / {matchedBal.totalAllowed} &bull; Bal {Math.max(0, matchedBal.balance ?? 0)}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </>
                              )}

                              <input
                                type="text"
                                value={toSafeStr(row.reason)}
                                onChange={e => updateRowField(index, 'reason', e.target.value)}
                                placeholder="Optional leave note (not printed)..."
                                className="w-full rounded-lg border border-sky-200 dark:border-sky-800/60 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-sky-500"
                              />
                            </div>
                          );
                        })()}

                        {/* Sunday / Holiday Banner */}
                        {!isLeave && isHol && (() => {
                          const isPlainSunday = isSun && !holidayInfo;
                          return (
                            <div
                              className={`p-2.5 rounded-xl border text-xs space-y-1.5 transition ${
                                row.isHolidayOverride
                                  ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200'
                                  : 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60 text-rose-900 dark:text-rose-200'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-[11px] font-bold truncate">
                                  {row.holidayName || holidayInfo?.name || (isSun ? 'Sunday' : 'Public Holiday')}
                                </p>
                                <p className="text-[10px] opacity-85">
                                  {row.isHolidayOverride
                                    ? isOpClaim
                                      ? isPlainSunday
                                        ? 'Worked on Sunday — enter duties & times below (1.5× OP, no manager approval needed)'
                                        : 'Worked on holiday — enter duties & times below (1.5× OP, no manager approval needed)'
                                      : isDaysPayOnlyNonWorking
                                      ? isPlainSunday
                                        ? "Worked on Sunday — Day's Pay (No OT hours)"
                                        : "Worked on holiday — Day's Pay (No OT hours)"
                                      : isPlainSunday
                                      ? 'Worked on Sunday — enter duties & times below'
                                      : 'Worked on holiday — enter duties & times below'
                                    : isPlainSunday
                                    ? "Sunday off-day (won't print on sheet)"
                                    : "Holiday off-day (won't print on sheet)"}
                                </p>
                              </div>
                              <label className="flex items-center gap-2 pt-1 border-t border-black/10 dark:border-white/10 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={!!row.isHolidayOverride}
                                  onChange={() => toggleHolidayOverride(index)}
                                  className="w-3.5 h-3.5 rounded text-amber-600 focus:ring-amber-500 border-amber-400 cursor-pointer"
                                />
                                <span className="text-[11px] font-bold">
                                  {row.isHolidayOverride
                                    ? isOpClaim
                                      ? isPlainSunday
                                        ? 'Claiming Sunday OP (Active)'
                                        : 'Claiming Holiday OP (Active)'
                                      : isDaysPayOnlyNonWorking
                                      ? "Claiming Day's Pay (Active)"
                                      : isPlainSunday
                                      ? 'Claiming Sunday OT (Active)'
                                      : 'Claiming Holiday OT (Active)'
                                    : isOpClaim
                                    ? isPlainSunday
                                      ? 'I worked on this Sunday — Claim OP'
                                      : 'I worked on this holiday — Claim OP'
                                    : isDaysPayOnlyNonWorking
                                    ? isPlainSunday
                                      ? "I worked on this Sunday — Claim Day's Pay"
                                      : "I worked on this holiday — Claim Day's Pay"
                                    : isPlainSunday
                                    ? 'I worked on this Sunday — Claim OT'
                                    : 'I worked on this holiday — Claim OT'}
                                </span>
                              </label>
                            </div>
                          );
                        })()}

                        {/* 2 & 3. Duties + Times */}
                        {!isLeave && (
                          <>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <label className="font-semibold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200">
                                  Duties / Nature of Work
                                </label>
                                {isSat && !row.reason && (
                                  <span className="text-[10px] text-amber-700 dark:text-amber-300 hc-amber:text-amber-200 font-medium">Saturday Duty</span>
                                )}
                              </div>
                              <input
                                ref={el => {
                                  reasonInputRefs.current[row.id] = el;
                                }}
                                type="text"
                                disabled={isHol && !row.isHolidayOverride}
                                value={toSafeStr(row.reason)}
                                onChange={e => updateRowField(index, 'reason', e.target.value)}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    if (reasonIdleTimerRef.current) {
                                      clearTimeout(reasonIdleTimerRef.current);
                                      reasonIdleTimerRef.current = null;
                                    }
                                    pendingReasonBlurAdvanceRef.current = null;
                                    e.currentTarget.blur();
                                    if (isRowCompleteWithData(row)) {
                                      autoScrollToNextCard(row.id);
                                    }
                                  }
                                }}
                                onBlur={() => {
                                  if (reasonIdleTimerRef.current) {
                                    clearTimeout(reasonIdleTimerRef.current);
                                    reasonIdleTimerRef.current = null;
                                  }
                                  if (
                                    pendingReasonBlurAdvanceRef.current === row.id &&
                                    openTimePickerCountRef.current === 0 &&
                                    isRowCompleteWithData(row)
                                  ) {
                                    pendingReasonBlurAdvanceRef.current = null;
                                    autoScrollToNextCard(row.id);
                                  }
                                }}
                                placeholder={
                                  isHol && !row.isHolidayOverride
                                    ? isSun && !holidayInfo
                                      ? 'Tick "I worked on this Sunday" above to edit'
                                      : 'Tick "I worked on this holiday" above to edit'
                                    : isSat && !isOpClaim
                                    ? 'Saturday Duty...'
                                    : 'Enter duties performed...'
                                }
                                className={`w-full rounded-xl border px-3 py-2 text-xs transition ${
                                  hasVisualIssue && val.isMissingReason
                                    ? 'border-rose-500 ring-2 ring-rose-300 bg-rose-50/40 dark:bg-rose-950/40 text-slate-900 dark:text-white focus:border-rose-600'
                                    : isHol && !row.isHolidayOverride
                                    ? 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 cursor-not-allowed select-none'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500'
                                }`}
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 flex items-center gap-1.5 mb-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />
                                  <span>Time In</span>
                                </label>
                                <ScrollableTimePicker
                                  isTimeIn={true}
                                  disabled={isHol && !row.isHolidayOverride}
                                  value={isHol && !row.isHolidayOverride ? '' : row.startTime}
                                  onChange={val => updateRowField(index, 'startTime', val)}
                                  onOpenChange={open => handleTimePickerOpenChange(row.id, open)}
                                  label="Time In (Start)"
                                  placeholder="Select In"
                                />
                              </div>

                              <div>
                                <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 flex items-center gap-1.5 mb-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 inline-block" />
                                  <span>Time Out</span>
                                </label>
                                  <ScrollableTimePicker
                                    isTimeIn={false}
                                    disabled={isHol && !row.isHolidayOverride}
                                    value={isHol && !row.isHolidayOverride ? '' : row.endTime}
                                    onChange={val => updateRowField(index, 'endTime', val)}
                                    onOpenChange={open => handleTimePickerOpenChange(row.id, open)}
                                    label="Time Out (End)"
                                    placeholder="Select Out"
                                    disableSession={
                                      isOpClaim || isMiddayHalfDayInTime(row.startTime)
                                        ? null
                                        : row.startTime
                                        ? parse24To12(row.startTime).period
                                        : null
                                    }
                                    autoSession={
                                      isOpClaim || isMiddayHalfDayInTime(row.startTime)
                                        ? 'PM'
                                        : row.startTime
                                        ? parse24To12(row.startTime).period === 'AM'
                                          ? 'PM'
                                          : 'AM'
                                        : 'PM'
                                    }
                                  />
                                </div>
                              </div>

                              {/* Half Day Leave Session Detection & 0.5 Deduction Across All Leave Categories (A-Z) */}
                              {halfDayInfo.session && !halfDayInfo.isConflictBothSessions && (() => {
                                const selectedVal = toSafeStr(row.halfDayLeaveType).trim();
                                const matchedHdBal = selectedVal
                                  ? userLeaveBalances.find(
                                      b => b.categoryName.toLowerCase() === selectedVal.toLowerCase()
                                    )
                                  : null;

                                return (
                                  <div className="p-2.5 rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50/90 dark:bg-amber-950/35 hc-dark:bg-neutral-900 hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400 text-[11px] space-y-2">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <div className="flex items-center gap-1.5 font-bold text-amber-950 dark:text-amber-200 hc-dark:text-white hc-amber:text-amber-200">
                                        <CalendarOff className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                                        <span>{halfDayInfo.label}</span>
                                        <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-amber-200/80 dark:bg-amber-900/70 text-amber-900 dark:text-amber-100">
                                          -0.5 Day
                                        </span>
                                      </div>
                                      <span className="text-[10px] text-amber-800/85 dark:text-amber-300/80">
                                        {halfDayInfo.isQuotaTriggered
                                          ? 'Monthly limit exceeded'
                                          : halfDayInfo.session === 'first'
                                          ? `Out ≥ ${userShiftEndTime || GENERAL_SHIFT_END}`
                                          : 'In ≤ 08:30 AM'}
                                        {' • '}No {isOpClaim ? 'OP' : 'OT'} allowed
                                      </span>
                                    </div>

                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2">
                                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                                        Deduct 0.5 from:
                                      </label>
                                      <ModernSelect
                                        size="xs"
                                        modalTitle="Deduct Half-Day (0.5) From"
                                        ariaLabel="Half-Day Leave Type"
                                        placeholder="Select leave..."
                                        icon={<CalendarOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />}
                                        value={selectedVal}
                                        onChange={val => updateRowHalfDayLeaveType(index, val)}
                                        error={Boolean(hasVisualIssue && val.isMissingHalfDayLeaveType)}
                                        className="w-full sm:w-auto sm:flex-1 sm:max-w-[200px]"
                                        triggerClassName={
                                          hasVisualIssue && val.isMissingHalfDayLeaveType
                                            ? 'border-rose-500'
                                            : 'border-amber-300 dark:border-amber-700'
                                        }
                                        options={[
                                          ...leaveCategories.map((cat) => {
                                            const avail = getLeaveCategoryAvailability(cat.name, row, 0.5);
                                            const isSelected =
                                              selectedVal.toLowerCase() === cat.name.toLowerCase();
                                            const isDisabled = !avail.canSelect && !isSelected;
                                            return {
                                              value: cat.name,
                                              label: cat.name,
                                              disabled: isDisabled,
                                              disabledReason: isDisabled ? '0 balance' : undefined,
                                            };
                                          }),
                                          ...(selectedVal &&
                                          !leaveCategories.some(
                                            cat => cat.name.toLowerCase() === selectedVal.toLowerCase()
                                          )
                                            ? [{ value: selectedVal, label: selectedVal }]
                                            : []),
                                        ]}
                                      />
                                    </div>

                                    {matchedHdBal && (
                                      <div className="px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-amber-200/80 dark:border-amber-800/60 flex items-center justify-between text-[10px] tabular-nums">
                                        <span className="text-slate-600 dark:text-slate-300 font-medium">
                                          {matchedHdBal.categoryName} ({claimYear})
                                        </span>
                                        {matchedHdBal.isUnlimited ? (
                                          <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                                            Used {matchedHdBal.used} &bull; Unlimited
                                          </span>
                                        ) : (
                                          <span
                                            className={`font-semibold ${
                                              Math.max(0, matchedHdBal.balance ?? 0) <= 0
                                                ? 'text-slate-400 dark:text-slate-500'
                                                : 'text-emerald-700 dark:text-emerald-400'
                                            }`}
                                          >
                                            Used {matchedHdBal.used} / {matchedHdBal.totalAllowed} &bull; Bal {Math.max(0, matchedHdBal.balance ?? 0)}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}

                              {/* Late Arrival / Early Departure Monthly Combined Quota & Manager Approval Gate */}
                              {attFlags.needsManagerApproval && (() => {
                                const rowLateEarlyStatus = monthlyLateEarlyData.rowStatusById.get(row.id);
                                const isLateExceeds = Boolean(rowLateEarlyStatus?.lateExceedsQuota);
                                const isEarlyExceeds = Boolean(rowLateEarlyStatus?.earlyDepExceedsQuota);
                                const isQuotaExceeded = isLateExceeds || isEarlyExceeds;
                                const hasWithinQuotaOccurrence =
                                  (attFlags.isLate && !isLateExceeds) ||
                                  (attFlags.isEarlyDep && !isEarlyExceeds);
                                const maxCapLabel = attendancePolicy.isUnlimited
                                  ? '∞'
                                  : String(attendancePolicy.monthlyLateEarlyMaxTotal).padStart(2, '0');
                                const rowCountDisplay = rowLateEarlyStatus?.cumulativeAfterRow ?? monthlyLateEarlyData.summary.combinedUsed;
                                const selectedHalfDayLeave = toSafeStr(row.halfDayLeaveType).trim();
                                const isHalfDayConflict = halfDayInfo.isConflictBothSessions;
                                const isQuotaResolved =
                                  isQuotaExceeded &&
                                  !isHalfDayConflict &&
                                  Boolean(selectedHalfDayLeave) &&
                                  (!hasWithinQuotaOccurrence || Boolean(row.approvedByManager));

                                return (
                                  <div
                                    className={`p-2.5 rounded-xl border text-[11px] space-y-1.5 transition ${
                                      isQuotaExceeded
                                        ? isHalfDayConflict
                                          ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-400 dark:border-rose-700 text-rose-950 dark:text-rose-100 hc-dark:bg-neutral-900 hc-dark:border-white hc-dark:text-white'
                                          : isQuotaResolved
                                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 hc-dark:bg-neutral-900 hc-dark:border-white hc-dark:text-white'
                                          : 'bg-amber-50 dark:bg-amber-950/45 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 hc-dark:bg-neutral-900 hc-dark:border-white hc-dark:text-white'
                                        : row.approvedByManager
                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 hc-dark:bg-neutral-900 hc-dark:border-white hc-dark:text-white hc-amber:bg-amber-950/30 hc-amber:border-amber-400 hc-amber:text-amber-200'
                                        : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200 hc-dark:bg-neutral-900 hc-dark:border-white hc-dark:text-white hc-amber:bg-amber-950/40 hc-amber:border-amber-400 hc-amber:text-amber-200'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                        {attFlags.isLate && (
                                          <span className={`px-1.5 py-0.5 rounded text-white font-bold text-[10px] ${isLateExceeds ? 'bg-amber-600' : 'bg-rose-600'}`}>
                                            Late
                                          </span>
                                        )}
                                        {attFlags.isEarlyDep && (
                                          <span className={`px-1.5 py-0.5 rounded text-white font-bold text-[10px] ${isEarlyExceeds ? 'bg-amber-600' : 'bg-rose-600'}`}>
                                            Early Dep.
                                          </span>
                                        )}
                                        <span className="font-semibold">
                                          {isQuotaExceeded
                                            ? isHalfDayConflict
                                              ? `Monthly limit exceeded (${rowCountDisplay}/${maxCapLabel}) — Both sessions exceeded`
                                              : selectedHalfDayLeave
                                              ? `Limit exceeded (${rowCountDisplay}/${maxCapLabel}) — Half Day applied (-0.5 ${selectedHalfDayLeave})`
                                              : `Limit exceeded (${rowCountDisplay}/${maxCapLabel}) — Half Day applied`
                                            : row.approvedByManager
                                            ? 'Manager approval granted'
                                            : `Manager approval required to claim ${isOpClaim ? 'OP' : 'OT'}`}
                                        </span>
                                      </div>

                                      {hasWithinQuotaOccurrence && (
                                        <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer select-none shrink-0">
                                          <input
                                            type="checkbox"
                                            checked={Boolean(row.approvedByManager)}
                                            onChange={e => updateRowField(index, 'approvedByManager', e.target.checked)}
                                            className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-rose-400 dark:border-rose-600 cursor-pointer"
                                          />
                                          <span>
                                            {isQuotaExceeded
                                              ? `Approve ${attFlags.isLate && !isLateExceeds ? 'Late' : 'Early Dep.'}`
                                              : 'Approved by Manager'}
                                          </span>
                                        </label>
                                      )}
                                    </div>

                                    <div className="text-[10px] opacity-85 tabular-nums flex items-center justify-between gap-2 flex-wrap">
                                      <span>
                                        Monthly Quota: {String(monthlyLateEarlyData.summary.combinedUsed).padStart(2, '0')} / {maxCapLabel} combined
                                        {' '}(Late {monthlyLateEarlyData.summary.lateCount} + Early Dep. {monthlyLateEarlyData.summary.earlyDepCount})
                                      </span>
                                      {isQuotaExceeded && (
                                        <span
                                          className={`font-bold ${
                                            isHalfDayConflict
                                              ? 'text-rose-700 dark:text-rose-300'
                                              : selectedHalfDayLeave
                                              ? 'text-emerald-700 dark:text-emerald-300'
                                              : 'text-amber-800 dark:text-amber-300'
                                          }`}
                                        >
                                          {isHalfDayConflict
                                            ? 'Mark Full Day Leave'
                                            : selectedHalfDayLeave
                                            ? `${halfDayInfo.label} (-0.5)`
                                            : 'Select leave category above'}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })()}

                              {/* Weekday OP > 2 Hours Manager Approval Gate (Weekends & Holidays excluded) */}
                              {isOpClaim &&
                                !isOther &&
                                (row.totalMinutes || 0) > OP_MANAGER_APPROVAL_THRESHOLD_MINUTES && (
                                  <div
                                    className={`p-2.5 rounded-xl border text-[11px] flex items-center justify-between gap-2 flex-wrap transition ${
                                      row.opApprovedByManager
                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 hc-dark:bg-neutral-900 hc-dark:border-white hc-dark:text-white hc-amber:bg-amber-950/30 hc-amber:border-amber-400 hc-amber:text-amber-200'
                                        : 'bg-amber-50 dark:bg-amber-950/45 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 hc-dark:bg-neutral-900 hc-dark:border-white hc-dark:text-white hc-amber:bg-amber-950/40 hc-amber:border-amber-400 hc-amber:text-amber-200'
                                    }`}
                                  >
                                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-white font-bold text-[10px] shrink-0 ${
                                          row.opApprovedByManager ? 'bg-emerald-600' : 'bg-amber-600'
                                        }`}
                                      >
                                        OP &gt; 2h
                                      </span>
                                      <span className="font-semibold">
                                        {row.opApprovedByManager
                                          ? `Manager approved (${formatMinutesToTime(row.totalMinutes || 0, otDisplayFormat)} weekday OP)`
                                          : 'Over 02:00h weekday OP — Manager approval required'}
                                      </span>
                                    </div>
                                    <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer select-none shrink-0">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(row.opApprovedByManager)}
                                        onChange={e => updateRowField(index, 'opApprovedByManager', e.target.checked)}
                                        className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-amber-400 dark:border-amber-600 cursor-pointer"
                                      />
                                      <span>Approved by Manager</span>
                                    </label>
                                  </div>
                                )}

                            {/* Friendly Inline Error Guidance */}
                            {hasVisualIssue && val.friendlyMessage && (
                              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800/60 text-rose-900 dark:text-rose-200 text-[11px] space-y-2">
                                <div className="flex items-start gap-1.5 font-semibold">
                                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                                  <span>{val.friendlyMessage}</span>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {val.hasSameSession && (
                                    <button
                                      type="button"
                                      onClick={() => fixSameSessionRow(index)}
                                      className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] cursor-pointer transition"
                                    >
                                      Switch Out to {row.startTime && parse24To12(row.startTime).period === 'AM' ? 'PM' : 'AM'}
                                    </button>
                                  )}
                                  {val.isMissingTimeIn && (
                                    <button
                                      type="button"
                                      onClick={() => updateRowField(index, 'startTime', userShiftStartTime || GENERAL_SHIFT_START)}
                                      className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] cursor-pointer transition"
                                    >
                                      Set Time In ({userShiftStartTime || GENERAL_SHIFT_START})
                                    </button>
                                  )}
                                  {val.isMissingReason && defaultWeekdayReason && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateRowField(index, 'reason', isSat ? defaultSaturdayReason || 'Saturday Duty' : defaultWeekdayReason)
                                      }
                                      className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] cursor-pointer transition"
                                    >
                                      Fill Default Duties
                                    </button>
                                  )}
                                  {val.isHolidayNotOverridden && (
                                    <button
                                      type="button"
                                      onClick={() => toggleHolidayOverride(index)}
                                      className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[10px] cursor-pointer transition"
                                    >
                                      Enable Holiday Claim
                                    </button>
                                  )}
                                  {val.isDuplicateDate && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteRow(index)}
                                      className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] cursor-pointer transition"
                                    >
                                      Remove Duplicate
                                    </button>
                                  )}
                                  {(val.isMissingTimeOut || val.isMissingTimeIn || val.isZeroDuration || val.isHolidayNotOverridden || val.isHalfDayConflict) && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => clearRowEntry(index)}
                                        className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 font-semibold text-[10px] cursor-pointer inline-flex items-center gap-1 transition"
                                      >
                                        <Eraser className="w-2.5 h-2.5" />
                                        <span>Clear Times</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setRowDayStatus(index, 'leave')}
                                        className="px-2 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-800 dark:text-sky-200 border border-sky-300 dark:border-sky-800/60 font-semibold text-[10px] cursor-pointer transition"
                                      >
                                        Mark Leave
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            )}

                            {!isOpClaim && hasWorkedNoOt && (
                              <div className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                                Normal shift / &lt;15m OT (0:00 OT) &mdash; saved in system &bull; will not print on PDF
                              </div>
                            )}

                            {isOpClaim &&
                              !isLeave &&
                              !(isHol && !row.isHolidayOverride) &&
                              Boolean(row.startTime && row.endTime) &&
                              (row.totalWorkMinutes || 0) > 0 &&
                              (row.totalMinutes || 0) < OP_INCREMENT_STEP && (
                                <div className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                                  {(row.isLateDisqualified || (row.lateDeductionMinutes || 0) > 0) && row.lateNote
                                    ? `${row.lateNote} — saved in system • will not print on PDF`
                                    : !isOther && opShiftCutoffTime
                                    ? `OP starts after ${opShiftCutoffTime} / <15m OP (00:00 OP) — saved in system • will not print on PDF`
                                    : '<15m OP (00:00 OP) — saved in system • will not print on PDF'}
                                </div>
                              )}

                            {/* 4. Card Bottom Strip */}
                            {isOpClaim ? (
                              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-2 flex-wrap text-xs">
                                <div className="flex items-center gap-1.5 flex-wrap tabular-nums">
                                  {row.totalWorkMinutes > 0 ? (
                                    <span className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700">
                                      {formatMinutesToTime(row.totalWorkMinutes, 'hhmm')} worked
                                    </span>
                                  ) : (
                                    <span className="text-[11px] text-slate-400 dark:text-slate-500">No hours logged</span>
                                  )}

                                  {!isOther && (row.lateDeductionMinutes || 0) > 0 && (
                                    <span
                                      title={row.lateNote || 'Morning late arrival deduction applied to OP'}
                                      className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800/70"
                                    >
                                      -{row.lateDeductionMinutes}m late
                                    </span>
                                  )}

                                  {!isOther && row.isLateDisqualified && (
                                    <span
                                      title={row.lateNote || 'Late arrival disqualified OP for this day'}
                                      className="text-[10px] font-bold px-2 py-0.5 rounded-md border text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800/70"
                                    >
                                      Late &bull; 0 OP
                                    </span>
                                  )}

                                  {(row.totalMinutes || 0) >= OP_INCREMENT_STEP && (
                                    <span
                                      className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md border ${
                                        (row.opMultiplier ?? (isOther ? 1.5 : 1)) === 1.5
                                          ? 'text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800/70'
                                          : 'text-indigo-800 dark:text-indigo-200 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800/70'
                                      }`}
                                    >
                                      {formatMinutesToTime(row.totalMinutes || 0, otDisplayFormat)} OP ({(row.opMultiplier ?? (isOther ? 1.5 : 1)) === 1.5 ? '1.5×' : '1×'})
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 font-mono tabular-nums font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 px-2.5 py-1 rounded-lg">
                                  <span className="text-[10px] uppercase opacity-80">Rs.</span>
                                  <span>
                                    {getOpRowAmount(row).toLocaleString('en-US', {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-2 flex-wrap text-xs">
                                <div className="flex items-center gap-1.5 flex-wrap tabular-nums">
                                  {row.totalWorkMinutes > 0 ? (
                                    <span className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700">
                                      {formatMinutesToTime(row.totalWorkMinutes, 'hhmm')} worked
                                    </span>
                                  ) : (
                                    <span className="text-[11px] text-slate-400 dark:text-slate-500">—</span>
                                  )}

                                  {isDaysPayOnlyNonWorking && isOther ? (
                                    row.totalWorkMinutes > 0 && !(isHol && !row.isHolidayOverride) ? (
                                      isSat && row.totalWorkMinutes < 360 ? (
                                        <span className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded border bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700">
                                          Worked &lt; 6h (Min 6h Day&apos;s Pay &bull; No OT)
                                        </span>
                                      ) : (
                                        <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded border bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-800/60">
                                          Day&apos;s Pay Only (No OT hrs)
                                        </span>
                                      )
                                    ) : null
                                  ) : row.isHolidayOverride && hasOt ? (
                                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                                      Col B: {row.totalFormatted}
                                    </span>
                                  ) : isRowSpecial && hasOt ? (
                                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                                      Col B: {row.totalFormatted} (Special)
                                    </span>
                                  ) : hasOt ? (
                                    <div className="flex items-center gap-1">
                                      {isOther ? (
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-800/60">
                                          Day&apos;s Pay + ({row.totalFormatted} OT)
                                        </span>
                                      ) : (
                                        <span className="font-mono text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/60 px-2 py-0.5 rounded">
                                          Col A: {row.totalFormatted}
                                        </span>
                                      )}
                                      {row.isLateDisqualified && (
                                        <span className="text-[9px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 px-1 rounded border border-rose-200 dark:border-rose-800/60">
                                          Late 0 OT
                                        </span>
                                      )}
                                    </div>
                                  ) : isOther && row.totalWorkMinutes > 0 && !(isHol && !row.isHolidayOverride) ? (
                                    <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded border bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800/60">
                                      Day&apos;s Pay
                                    </span>
                                  ) : null}
                                </div>

                                {isDaysPayOnlyNonWorking && isOther ? (
                                  <span
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold border bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800/60 select-none"
                                    title="Locked designation: Day's Pay only on non-working days including Saturdays"
                                  >
                                    <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                    <span>Day&apos;s Pay Only</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => updateRowField(index, 'isSpecialAssignment', !isRowSpecial)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer select-none ${
                                      isRowSpecial
                                        ? 'bg-emerald-600 text-white border-emerald-700'
                                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                    title="Special Assigned OT (Column B, no daily limit)"
                                  >
                                    <Check className={`w-3 h-3 ${isRowSpecial ? 'text-white' : 'text-slate-300 dark:text-slate-600'}`} />
                                    <span>Special OT</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </>
                        )}
                        </div>
                      </div>
                    );
                  })}
                  </div>

                  {/* Right Outside Gutter Arrow (sm+) */}
                  <button
                    type="button"
                    onClick={() => scrollCarouselByStep('right')}
                    disabled={!canScrollRight}
                    aria-label="Scroll right to next dates"
                    title="Next date"
                    className={`hidden sm:flex shrink-0 w-9 h-9 md:w-10 md:h-10 rounded-full items-center justify-center border transition-all duration-200 ${
                      canScrollRight
                        ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-white shadow-sm hover:bg-indigo-600 hover:text-white hover:border-indigo-600 hover:scale-105 active:scale-95 cursor-pointer hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400'
                        : 'bg-white/60 dark:bg-slate-900/50 border-slate-200/60 dark:border-slate-800 text-slate-300 dark:text-slate-600 cursor-not-allowed opacity-45'
                    }`}
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </div>
              </div>
            )}

            {/* Day Scrubber / Progress Strip */}
            {visibleCardRows.length > 1 && (
              <div className="pt-1 space-y-1.5">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 px-0.5">
                  {visibleCardRows.map(({ row }, idx) => {
                    const rowVal = getRowValidation(row);
                    const hasIssue = showValidationAttention && rowVal.hasIssue;
                    const isCurrent = idx === activeCarouselIdx;
                    const isDone = isRowCompleteWithData(row);
                    const dayNum = toSafeStr(row.date).split('-')[2] || String(idx + 1).padStart(2, '0');
                    const isHol = isRowHoliday(row);

                    let chipStyle =
                      'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800';
                    if (hasIssue) {
                      chipStyle = 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800 font-bold';
                    } else if (row.isLeave) {
                      chipStyle = 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800';
                    } else if (isDone || (row.totalMinutes || 0) > 0) {
                      chipStyle = 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800 font-semibold';
                    } else if (isHol) {
                      chipStyle = 'bg-rose-50/60 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/60';
                    }

                    return (
                      <button
                        key={row.id}
                        type="button"
                        onClick={() => scrollToCardByRowId(row.id, 500)}
                        title={`${row.date || `Day ${idx + 1}`} (${row.dayOfWeek || ''})`}
                        className={`flex-none h-7 min-w-[30px] px-1.5 rounded-lg border text-[11px] font-mono tabular-nums transition cursor-pointer ${chipStyle} ${
                          isCurrent ? 'ring-2 ring-indigo-600 dark:ring-indigo-400 ring-offset-1 dark:ring-offset-slate-900 font-bold text-indigo-900 dark:text-white bg-indigo-50 dark:bg-indigo-950 border-indigo-400' : ''
                        }`}
                      >
                        {dayNum}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 text-center md:hidden">
                  Swipe or tap arrows to switch dates &bull; Auto-advances once filled
                </p>
              </div>
            )}
        </div>

        {/* Timesheet Panel Footer Totals */}
        <div className="px-4 sm:px-5 py-3 bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs">
          {isSubmittedLocked ? (
            <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">
              <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Submitted &bull; Locked against edits</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center justify-center gap-1.5 text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black font-semibold cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Add Extra Day Row</span>
            </button>
          )}

          {isOpClaim ? (
            <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-slate-700 dark:text-slate-300 hc-amber:text-amber-100 hc-light:text-black tabular-nums">
              <span>
                OP Days: <strong className="text-emerald-700 dark:text-emerald-400 hc-dark:text-white hc-amber:text-amber-300">{opSummary.loggedDaysCount}</strong>
              </span>
              <div className="h-3.5 w-px bg-slate-200 dark:bg-slate-700 hc-dark:bg-white/40 hc-amber:bg-amber-400/40 hidden sm:block" />
              <span>
                Total OP:{' '}
                <strong className="text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black font-bold">{opSummary.totalHoursFormatted}</strong>{' '}
                ({opSummary.totalDecimalHours}h)
              </span>
              <div className="h-3.5 w-px bg-slate-200 dark:bg-slate-700 hc-dark:bg-white/40 hc-amber:bg-amber-400/40 hidden sm:block" />
              <span>
                Amount:{' '}
                <strong className="text-emerald-700 dark:text-emerald-400 hc-dark:text-white hc-amber:text-amber-300 font-bold font-mono">
                  Rs. {opSummary.totalAmountRs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </strong>
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-slate-700 dark:text-slate-300 hc-amber:text-amber-100 hc-light:text-black tabular-nums">
              <span>
                Col A: <strong className="text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300">{summary.colAFormatted}</strong>
              </span>
              <div className="h-3.5 w-px bg-slate-200 dark:bg-slate-700 hc-dark:bg-white/40 hc-amber:bg-amber-400/40 hidden sm:block" />
              <span>
                Col B: <strong className="text-emerald-700 dark:text-emerald-400 hc-dark:text-white hc-amber:text-amber-300">{summary.colBFormatted}</strong>
              </span>
              <div className="h-3.5 w-px bg-slate-200 dark:bg-slate-700 hc-dark:bg-white/40 hc-amber:bg-amber-400/40 hidden sm:block" />
              <span>
                Total OT:{' '}
                <strong className="text-slate-900 dark:text-white hc-amber:text-amber-200 hc-light:text-black font-bold">{summary.totalHoursFormatted}</strong>{' '}
                ({summary.totalDecimalHours}h)
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Submission & Export Action Bar */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-5 border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3.5">
        <div className="min-w-0">
          {isOpClaim ? (
            <div className="text-xs text-slate-600 dark:text-slate-300 hc-amber:text-amber-200 hc-light:text-black flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
              <span className="font-semibold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black">Out of Pocket Summary:</span>
              <strong className="text-emerald-700 dark:text-emerald-400 hc-dark:text-white hc-amber:text-amber-300 text-sm font-bold">{opSummary.totalHoursFormatted}</strong>
              <span className="text-slate-400 dark:text-slate-500">({opSummary.totalDecimalHours}h)</span>
              <span className="text-slate-300 dark:text-slate-600">&bull;</span>
              <span className="font-medium text-slate-700 dark:text-slate-300">{opSummary.loggedDaysCount} Days</span>
              <span className="text-slate-300 dark:text-slate-600">&bull;</span>
              <span className="font-bold text-emerald-700 dark:text-emerald-400 hc-dark:text-white hc-amber:text-amber-300 font-mono">
                Rs. {opSummary.totalAmountRs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          ) : (
            <div className="text-xs text-slate-600 dark:text-slate-300 hc-amber:text-amber-200 hc-light:text-black flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
              <span className="font-semibold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black">Claimable OT:</span>
              <strong className="text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 text-sm font-bold">{summary.totalHoursFormatted}</strong>
              <span className="text-slate-400 dark:text-slate-500">({summary.totalDecimalHours}h)</span>
              <span className="text-slate-300 dark:text-slate-600">&bull;</span>
              <span className="font-medium text-indigo-700 dark:text-indigo-300">Col A: {summary.colAFormatted}</span>
              <span className="text-slate-300 dark:text-slate-600">&bull;</span>
              <span className="font-medium text-emerald-700 dark:text-emerald-400">Col B: {summary.colBFormatted}</span>
              <span className="text-slate-300 dark:text-slate-600">&bull;</span>
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {summary.otDaysCount} OT {summary.otDaysCount === 1 ? 'Day' : 'Days'}
                {summary.daysPayCount > 0 ? ` + ${summary.daysPayCount} Day's Pay` : ''}
              </span>
              {isSpecialAssignedOt && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 text-[10px] font-bold border border-emerald-200 dark:border-emerald-700">
                  Special OT (No Limit)
                </span>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-3 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5 w-full md:w-auto shrink-0">
          <button
            type="button"
            onClick={handlePreviewPdf}
            disabled={isGeneratingPdf || isSavingClaim}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-indigo-50 dark:bg-indigo-950/50 hc-dark:bg-black hc-amber:bg-black hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black text-xs font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            title={isOpClaim ? 'Preview print-ready A4 Out of Pocket Sheet' : 'Preview print-ready A4 Overtime Sheet'}
          >
            <Eye className="w-4 h-4 shrink-0" />
            <span>{isGeneratingPdf ? 'Rendering...' : 'Preview'}</span>
          </button>

          {isSubmittedLocked ? (
            <button
              type="button"
              onClick={() => setIsConfirmUnlockOpen(true)}
              disabled={isGeneratingPdf || isSavingClaim}
              className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2.5 rounded-xl border border-amber-600 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-amber-600 hover:bg-amber-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-white text-xs font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              title="Unlock this submitted claim to fix errors"
            >
              <Pencil className="w-4 h-4 shrink-0" />
              <span>Edit</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSaveClaim}
              disabled={isGeneratingPdf || isSavingClaim}
              className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2.5 rounded-xl border border-emerald-600 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-emerald-600 hover:bg-emerald-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-white text-xs font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              title={isSubmittedClaim ? 'Save corrections and re-lock claim' : 'Finalize and submit claim'}
            >
              {isSavingClaim ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>
                {isSavingClaim
                  ? 'Saving...'
                  : isSubmittedClaim
                  ? 'Update & Lock'
                  : 'Submit'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={handleInitiateDownload}
            disabled={isGeneratingPdf || isSavingClaim}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-white text-xs font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            title={isSubmittedLocked ? 'Download official PDF sheet (read-only)' : 'Download official PDF sheet & save claim'}
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{isGeneratingPdf ? 'Generating...' : 'Download'}</span>
          </button>
        </div>
      </div>

      {/* PDF Preview Modal */}
      <PDFPreviewModal
        key={previewPdfUrl || 'preview_modal'}
        isOpen={isPreviewOpen}
        onClose={() => {
          setIsPreviewOpen(false);
          if (previewPdfUrl && previewPdfUrl.startsWith('blob:')) {
            try {
              URL.revokeObjectURL(previewPdfUrl);
            } catch {}
          }
          setPreviewPdfUrl(null);
        }}
        pdfUrl={previewPdfUrl}
        filename={previewFilename}
        pdfBlob={previewPdfBlob}
        onSaveClaim={isSubmittedLocked ? undefined : handleSaveClaimFromPreview}
        onDownload={handleDownloadFromPreview}
        isSaved={claimSavedSuccess || isSubmittedLocked}
        isSubmitting={isSavingClaim}
        isDownloading={isGeneratingPdf}
        submitLabel={isSubmittedClaim ? 'Update & Lock' : 'Submit Claim'}
        onRefresh={executePreviewPdf}
        isRefreshing={isGeneratingPdf}
        claimType={effectiveClaimType}
      />

      {/* Replace Existing Same-Month Submitted Claim Confirmation Modal */}
      <ConfirmationModal
        isOpen={Boolean(replaceConfirmMode && claimToReplace)}
        onClose={() => {
          if (isSavingClaim || isGeneratingPdf) return;
          setReplaceConfirmMode(null);
          setClaimToReplace(null);
        }}
        onConfirm={handleConfirmReplaceSubmission}
        title={
          replaceConfirmMode === 'download'
            ? `Replace Existing ${claimMonth} ${claimYear} Submission & Download?`
            : `Replace Existing ${claimMonth} ${claimYear} Submission?`
        }
        message={`A submitted claim (#${claimToReplace?.claimNumber || ''}) already exists for ${employeeName || 'this user'} for ${claimMonth} ${claimYear}. Do you want to replace the existing submission with this new ${isOpClaim ? 'out-of-pocket' : 'overtime'} claim?`}
        confirmText={replaceConfirmMode === 'download' ? 'Replace & Download' : 'Replace Submission'}
        cancelText="Cancel & Keep Existing"
        variant="warning"
        isLoading={isSavingClaim || isGeneratingPdf}
        details={
          claimToReplace
            ? [
                {
                  label: 'Existing Claim',
                  value: `#${claimToReplace.claimNumber} (${claimToReplace.claimDate || claimToReplace.month + ' ' + claimToReplace.year})`,
                  showCaution: true,
                },
                {
                  label: 'Existing Hours / Days',
                  value: `${claimToReplace.totalHoursFormatted || '00:00'} • ${claimToReplace.otDaysCount || 0} day(s)`,
                },
                {
                  label: 'Existing Amount',
                  value: `Rs. ${Number(claimToReplace.totalOtPayment || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                },
                {
                  label: 'New Hours / Days',
                  value: isOpClaim
                    ? `${opSummary.totalHoursFormatted} • ${opSummary.loggedDaysCount} day(s)`
                    : `${summary.totalHoursFormatted} • ${summary.otDaysCount} day(s)${summary.daysPayCount > 0 ? ` + ${summary.daysPayCount} Day's Pay` : ''}`,
                },
                {
                  label: 'New Amount',
                  value: isOpClaim
                    ? `Rs. ${opSummary.totalAmountRs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                    : `Rs. ${totalOtPayment.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                },
              ]
            : undefined
        }
      />

      {/* Unlock Submitted Claim Confirmation Modal */}
      <ConfirmationModal
        isOpen={isConfirmUnlockOpen}
        title="Unlock Submitted Claim to Fix Errors?"
        message={`Claim #${activeClaimNumber || lastSubmittedSnapshot?.claimNumber || ''} (${claimMonth} ${claimYear}) is currently locked to prevent accidental edits. Unlock it only if you need to correct an error. Unsaved changes will not overwrite your submitted claim until you click "Update & Lock".`}
        confirmText="Unlock to Edit"
        cancelText="Keep Locked"
        variant="warning"
        onConfirm={handleUnlockSubmittedClaim}
        onClose={() => setIsConfirmUnlockOpen(false)}
      />

      {/* Reset Confirmation Modal */}
      <ConfirmationModal
        isOpen={isConfirmResetOpen}
        title="Reset Timesheet Entries?"
        message={
          isOpClaim
            ? 'This will clear all daily out of pocket entries on this timesheet and start fresh with blank rows. Any unsaved hours will be discarded.'
            : 'This will clear all daily overtime entries on this timesheet and start fresh with blank rows. Any unsaved hours will be discarded.'
        }
        confirmText="Yes, Reset"
        cancelText="Keep My Entries"
        variant="warning"
        onConfirm={() => {
          if (isSubmittedLocked) {
            setIsConfirmResetOpen(false);
            return;
          }
          setRows([createBlankRow()]);
          setIsConfirmResetOpen(false);
        }}
        onClose={() => setIsConfirmResetOpen(false)}
      />

      {/* Save / Submit Claim Confirmation Modal */}
      <ConfirmationModal
        isOpen={isConfirmSaveClaimOpen}
        onClose={() => setIsConfirmSaveClaimOpen(false)}
        onConfirm={() => {
          void confirmCommitSaveClaim();
        }}
        title={
          isOpClaim
            ? (isSubmittedClaim ? 'Update & Lock Out of Pocket Claim' : 'Submit Out of Pocket Claim')
            : (isSubmittedClaim ? 'Update & Lock Overtime Claim' : 'Submit Overtime Claim')
        }
        message={
          isSubmittedClaim
            ? `Are you sure you want to save your corrections and re-lock claim #${activeClaimNumber || initialClaim?.claimNumber || ''}?`
            : `Are you sure you want to finalize, submit, and lock this ${isOpClaim ? 'out-of-pocket' : 'overtime'} claim for ${claimMonth} ${claimYear}?`
        }
        confirmText={isSubmittedClaim ? 'Update & Lock' : 'Submit & Lock'}
        cancelText="Review Timesheet"
        variant="info"
        isLoading={isSavingClaim}
        details={
          isOpClaim
            ? [
                { label: 'Claimant Name', value: employeeName },
                { label: 'Claim Type', value: 'OP — Monthly Out of Pocket (Form 10610)' },
                { label: 'Claim Period', value: `${claimMonth} ${claimYear}` },
                { label: 'Claimable OP Hours', value: `${opSummary.totalHoursFormatted} (${opSummary.totalDecimalHours}h)` },
                { label: 'OP Days', value: `${opSummary.loggedDaysCount} Days (${opSummary.weekdayDaysCount} wkdy · ${opSummary.nonWorkingDaysCount} wknd/hol)` },
                {
                  label: 'Total Allowance Amount',
                  value: `Rs. ${opSummary.totalAmountRs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                },
                ...rows
                  .filter(r => r.isHolidayOverride && (r.startTime || r.endTime || r.totalWorkMinutes > 0))
                  .map(r => ({
                    label: `${r.dayOfWeek === 'Sun' && !holidayMap.has(r.date) ? 'Sunday' : 'Holiday'} Worked (${r.date})`,
                    value: `${r.totalFormatted || '00:00'} OP (1.5×)`,
                    showCaution: true,
                  })),
              ]
            : [
                { label: 'Claimant Name', value: employeeName },
                { label: 'Claim Period', value: `${claimMonth} ${claimYear}` },
                { label: 'Total OT Hours', value: `${summary.totalHoursFormatted} (${summary.totalDecimalHours}h)` },
                { label: 'Claim Days', value: `${summary.otDaysCount} OT Days${summary.daysPayCount > 0 ? ` + ${summary.daysPayCount} Day's Pay` : ''}` },
                {
                  label: 'Total Payment Due',
                  value: `Rs. ${totalOtPayment.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                },
                ...rows
                  .filter(r => r.isHolidayOverride && (r.startTime || r.endTime || r.totalWorkMinutes > 0))
                  .map(r => ({
                    label: `Holiday Overridden (${r.date})`,
                    value: isDaysPayOnlyNonWorking || (r.totalMinutes || 0) === 0
                      ? "Day's Pay Only (No OT hrs)"
                      : `${r.totalFormatted || '00:00'} OT + Day's Pay`,
                    showCaution: true,
                  })),
              ]
        }
      />

      {/* Confirmation Modal: Step 1 Download Intent */}
      <ConfirmationModal
        isOpen={isConfirmDownloadOpen}
        onClose={() => setIsConfirmDownloadOpen(false)}
        onConfirm={handleConfirmDownloadStep1}
        title={isOpClaim ? 'Generate and Download Out of Pocket Sheet' : 'Generate and Download Overtime Sheet'}
        message={`Are you sure you want to generate and download the official A4 ${isOpClaim ? 'Out of Pocket Sheet (Form 10610)' : 'Overtime Sheet (Form 10756)'} for "${employeeName}" for ${claimMonth} ${claimYear}?`}
        confirmText="Confirm & Download"
        cancelText="Review Timesheet"
        variant="info"
        details={
          isOpClaim
            ? [
                { label: 'Claimant', value: employeeName },
                { label: 'Claim Period', value: `${claimMonth} ${claimYear}` },
                { label: 'Claimable OP Hours', value: `${opSummary.totalHoursFormatted} (${opSummary.totalDecimalHours} hrs)` },
                { label: 'OP Days', value: `${opSummary.loggedDaysCount} Days` },
                {
                  label: 'Total Allowance Amount',
                  value: `Rs. ${opSummary.totalAmountRs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                },
                ...rows
                  .filter(r => r.isHolidayOverride && (r.startTime || r.endTime || r.totalWorkMinutes > 0))
                  .map(r => ({
                    label: `${r.dayOfWeek === 'Sun' && !holidayMap.has(r.date) ? 'Sunday' : 'Holiday'} Worked (${r.date})`,
                    value: `${r.totalFormatted || '00:00'} OP (1.5×)`,
                    showCaution: true,
                  })),
              ]
            : [
                { label: 'Claimant', value: employeeName },
                { label: 'Claim Period', value: `${claimMonth} ${claimYear}` },
                { label: 'Total Claimable OT', value: `${summary.totalHoursFormatted} (${summary.totalDecimalHours} hrs)` },
                { label: 'Days with Overtime', value: `${summary.otDaysCount} OT Days${summary.daysPayCount > 0 ? ` + ${summary.daysPayCount} Day's Pay` : ''}` },
                ...rows
                  .filter(r => r.isHolidayOverride && (r.startTime || r.endTime || r.totalWorkMinutes > 0))
                  .map(r => ({
                    label: `Holiday Overridden (${r.date})`,
                    value: isDaysPayOnlyNonWorking || (r.totalMinutes || 0) === 0
                      ? "Day's Pay Only (No OT hrs)"
                      : `${r.totalFormatted || '00:00'} OT + Day's Pay`,
                    showCaution: true,
                  })),
              ]
        }
      />

      {/* Confirmation Modal: Step 2 No-OT Days Detected */}
      <ConfirmationModal
        isOpen={isNoOtModalOpen}
        onClose={() => setIsNoOtModalOpen(false)}
        onConfirm={handleConfirmRemoveNoOtAndDownload}
        title={isOpClaim ? 'No-OP Days Detected (< 15 Minutes)' : 'No-OT Days Detected (< 15 Minutes)'}
        message={`The system detected ${noOtRowsDetected.length} attended day(s) with no claimable ${isOpClaim ? 'out-of-pocket allowance' : 'overtime'}. These entries will stay saved in the system record and will simply be skipped from the printed PDF. Do you want to proceed?`}
        confirmText="Keep in System & Download PDF"
        cancelText="Cancel & Keep Editing"
        variant="warning"
        details={noOtRowsDetected.map((r, i) => ({
          label: `${r.date || `Day ${i + 1}`} (${r.dayOfWeek || '-'})`,
          value: `In: ${r.startTime || '-'} | Out: ${r.endTime || '-'} (${isOpClaim ? 'OP' : 'OT'}: ${r.totalFormatted || '00:00'}${r.lateNote ? ` • ${r.lateNote}` : ''})`,
        }))}
      />

      {/* Confirmation Modal: Sunday / Holiday Review */}
      <ConfirmationModal
        isOpen={isSundayReviewModalOpen}
        onClose={() => setIsSundayReviewModalOpen(false)}
        onConfirm={handleConfirmSundayReview}
        title={
          isOpClaim
            ? 'Review Sunday / Holiday Out of Pocket'
            : isDaysPayOnlyNonWorking
            ? "Review Sunday / Holiday Day's Pay"
            : 'Review Sunday / Holiday Overtime'
        }
        message={
          isOpClaim
            ? 'You ticked "I worked on this Sunday / holiday" for the date(s) below. Weekend and holiday OP calculates at 1.5× without requiring manager approval—please confirm these entries before continuing.'
            : isDaysPayOnlyNonWorking
            ? "You have entered work hours on Sunday or a Holiday date. Your locked designation claims Day's Pay only (no OT hours) for these dates—please confirm authorization before continuing."
            : 'You have entered work hours on Sunday or a Holiday date. Please review and confirm that Sunday/Holiday overtime was officially authorized before generating the claim.'
        }
        confirmText={isOpClaim ? 'Confirm & Continue' : 'Confirm Authorization & Continue'}
        cancelText="Review & Modify Entries"
        variant="warning"
        details={sundayRowsToReview.map(r => {
          const isPlainSun = (r.dayOfWeek || getDayOfWeek(r.date)) === 'Sun' && !holidayMap.has(r.date);
          return {
            label: `${r.date} (${isPlainSun ? 'Sunday' : r.holidayName || holidayMap.get(r.date)?.name || 'Holiday'})`,
            value: isOpClaim
              ? `Worked: ${r.startTime} – ${r.endTime} (OP: ${r.totalFormatted || '00:00'} • 1.5×${r.reason ? ` • ${r.reason}` : ''})`
              : isDaysPayOnlyNonWorking || (r.totalMinutes || 0) === 0
              ? `Worked: ${r.startTime} – ${r.endTime} (Day's Pay Only${r.reason ? ` • ${r.reason}` : ''})`
              : `Worked: ${r.startTime} – ${r.endTime} (OT: ${r.totalFormatted || '00:00'}${r.reason ? ` • ${r.reason}` : ''})`,
          };
        })}
      />

      {/* Default Reasons Configuration Modal */}
      {isDefaultReasonsModalOpen && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="relative w-full max-w-lg modal-panel-safe bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden flex flex-col max-h-[92dvh]">
            {/* Modal Header */}
            <div className="px-4 sm:px-6 py-4 sm:py-5 bg-gradient-to-r from-amber-500/10 via-slate-50 to-indigo-500/10 dark:via-slate-900 hc-dark:bg-none hc-dark:bg-black hc-amber:bg-none hc-amber:bg-black border-b border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 shrink-0">
                  <Tag className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black">
                    {isOpClaim ? 'Default Out of Pocket Reasons' : 'Default Overtime Reasons'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80">
                    Set default reasons for Weekdays (Mon - Fri), Saturdays, and Holidays.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDefaultReasonsModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 dark:text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-6 space-y-5 overflow-y-auto text-xs">
              {reasonsSavedSuccess && (
                <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 font-bold flex items-center gap-2 text-xs">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Default reasons saved successfully and applied!</span>
                </div>
              )}

              {/* 1. Weekday Reason */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-800 dark:text-slate-100 hc-amber:text-amber-100 hc-light:text-black">
                    1. Weekdays (Mon - Fri) Default Reason
                  </label>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-wider">
                    Regular Days
                  </span>
                </div>
                <input
                  type="text"
                  value={tempWeekdayReason}
                  onChange={e => setTempWeekdayReason(e.target.value)}
                  placeholder={isOpClaim ? 'e.g. Regular Out of Pocket Duty' : 'e.g. Regular Overtime'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black text-xs font-medium focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                />
                {/* Quick suggestions */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">Suggestions:</span>
                  {[
                    isOpClaim ? 'Regular Out of Pocket Duty' : 'Regular Overtime',
                    'System Maintenance',
                    'End of Day Processing',
                    'Project Support',
                    'Urgent Operational Support',
                  ].map(sug => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => setTempWeekdayReason(sug)}
                      className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 text-slate-600 dark:text-slate-300 text-[10px] font-semibold border border-slate-200 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/50 transition cursor-pointer"
                    >
                      {sug}
                    </button>
                  ))}
                  {tempWeekdayReason && (
                    <button
                      type="button"
                      onClick={() => setTempWeekdayReason('')}
                      className="px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-[10px] font-semibold border border-rose-200 dark:border-rose-700 transition cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* 2. Saturday Reason */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-800 dark:text-slate-100 hc-amber:text-amber-100 hc-light:text-black">
                    2. Saturdays Default Reason
                  </label>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-wider">
                    Saturday Duties
                  </span>
                </div>
                <input
                  type="text"
                  value={tempSaturdayReason}
                  onChange={e => setTempSaturdayReason(e.target.value)}
                  placeholder="e.g. Saturday Duty"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black text-xs font-medium focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                />
                {/* Quick suggestions */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">Suggestions:</span>
                  {[
                    'Saturday Duty',
                    "Saturday Duty (Day's Pay)",
                    'Weekend Duty',
                    'Special Assignment',
                  ].map(sug => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => setTempSaturdayReason(sug)}
                      className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/60 hover:text-amber-800 dark:hover:text-amber-200 text-slate-600 dark:text-slate-300 text-[10px] font-semibold border border-slate-200 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/50 transition cursor-pointer"
                    >
                      {sug}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Other Holidays & Sundays Reason */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-800 dark:text-slate-100 hc-amber:text-amber-100 hc-light:text-black">
                    3. Other Holidays &amp; Sundays Default Reason
                  </label>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-wider">
                    Sundays &amp; Holidays
                  </span>
                </div>
                <input
                  type="text"
                  value={tempHolidayReason}
                  onChange={e => setTempHolidayReason(e.target.value)}
                  placeholder="Leave blank to use official Holiday name (e.g., Deepavali, Sunday)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black text-xs font-medium focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                />
                <p className="text-[10px] text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80">
                  Tip: When blank, the official holiday name (e.g., "Full Moon Poya Day", "May Day") or "Sunday" will be automatically populated.
                </p>
                {/* Quick suggestions */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">Suggestions:</span>
                  <button
                    type="button"
                    onClick={() => setTempHolidayReason('')}
                    className="px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-[10px] font-bold border border-indigo-200 dark:border-indigo-700 transition cursor-pointer"
                  >
                    ★ Use Official Holiday Name
                  </button>
                  {[
                    'Holiday Duty',
                    'Public Holiday Duty',
                    'Mercantile Holiday Coverage',
                    'Emergency Roster',
                  ].map(sug => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => setTempHolidayReason(sug)}
                      className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 text-slate-600 dark:text-slate-300 text-[10px] font-semibold border border-slate-200 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/50 transition cursor-pointer"
                    >
                      {sug}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-50 dark:bg-slate-800/80 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border-t border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSaveAndApplyDefaultReasons('empty')}
                  className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black text-slate-700 dark:text-slate-200 hc-amber:text-amber-100 hc-light:text-black font-bold text-xs transition cursor-pointer shadow-3xs"
                  title="Apply default reasons only to rows that have no reason"
                >
                  Apply to Empty Rows
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveAndApplyDefaultReasons('all')}
                  className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-bold text-xs transition cursor-pointer shadow-3xs"
                  title="Overwrite reasons across all rows based on day type"
                >
                  Apply to All Rows
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsDefaultReasonsModalOpen(false)}
                  className="px-3 py-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-semibold text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveAndApplyDefaultReasons('empty')}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-white font-bold text-xs transition shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Defaults</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ModernSelect } from './ModernSelect';
import { ModernDatePicker } from './ModernDatePicker';
import {
  Settings as SettingsIcon,
  Save,
  Download,
  Upload,
  AlertTriangle,
  Printer,
  Shield,
  HardDrive,
  Mail,
  ShieldCheck,
  KeyRound,
  Tag,
  Calendar as CalendarIcon,
  Plus,
  Trash2,
  Palette,
  Sparkles,
  Check,
  CheckCircle2,
  SlidersHorizontal,
  FileText,
  Globe,
  CalendarDays,
  RefreshCw,
  Radio,
  Search,
  RotateCcw,
  Minus,
  ChevronDown,
  ChevronRight,
  Clock,
  Type,
  ArrowRight,
  ArrowLeft,
  Send,
  Crosshair,
  Building2,
  Snowflake,
  Flame,
  Sun,
  Play,
  Power,
  Monitor,
  Moon,
  Contrast,
  CalendarOff,
  Edit2,
  X,
  Lock,
} from 'lucide-react';
import { collection, getDocs, query, where, doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { PasswordResetModal } from './PasswordResetModal';
import {
  AppSettings,
  AttendancePolicySettings,
  ClaimRecord,
  FireworksStyle,
  FirstDayOfWeek,
  FontFamily,
  HighContrastVariant,
  Holiday,
  HolidayCategory,
  HolidayCategoryColorKey,
  LampStyle,
  LeaveCategory,
  OTDisplayFormat,
  RoleRate,
  ScreenAnimationSettings,
  SnowStyle,
  TemplateConfig,
  ThemeMode,
  TimeFormat,
} from '../types';
import {
  fetchRoleRatesFromFirestore,
  matchUserRoleRate,
  subscribeToRoleRates,
  formatUserDesignationDisplay,
} from '../utils/branchRoleManager';
import {
  subscribeToLeaveCategories,
  saveLeaveCategory,
  deleteLeaveCategory,
  subscribeToUserClaims,
  computeUserLeaveBalances,
  isCarryOverRole,
} from '../services/leaveService';
import {
  DEFAULT_ATTENDANCE_POLICY_SETTINGS,
  computeMonthlyLateEarlyUsage,
  getCachedAttendancePolicySettings,
  saveAttendancePolicySettings,
  subscribeToAttendancePolicySettings,
} from '../services/attendancePolicyService';
import {
  HOLIDAY_COLOR_PALETTE,
  subscribeToHolidayCategories,
  saveHolidayCategory,
  deleteHolidayCategory,
  getHolidayColorTheme,
} from '../services/holidayCategoryService';
import {
  subscribeToCalendarSettings,
  saveCalendarSettings,
  getFirstDayOfWeekLabel,
} from '../services/calendarSettingsService';
import { DEFAULT_ANNUAL_HOLIDAYS, HOLIDAYS_2026, HOLIDAYS_2027, saveHoliday, seedStandardHolidays, subscribeToHolidays } from '../services/holidayService';
import {
  getSettings,
  saveSettings,
  getEmployees,
  exportAllData,
  importAllData,
  resetAllApplicationData,
  getActiveTemplate,
} from '../utils/storage';
import { DAYS_FULL, DAYS_SHORT, MONTH_NAMES } from '../utils/timeCalculations';
import { subscribeToTemplates, setDefaultTemplateInFirestore } from '../services/templateService';
import { useAuth } from '../context/AuthContext';
import { recordAuditLog } from '../utils/auditLogger';
import { ConfirmationModal } from './ConfirmationModal';
import {
  hasGoogleWorkspaceToken,
  connectGoogleWorkspace,
  setCachedGoogleToken,
} from '../services/googleWorkspaceService';
import {
  APP_BUILD_INFO,
  checkForOtaUpdateNow,
  getOtaState,
  OtaState,
  publishOtaReleaseSignal,
  subscribeOtaState,
} from '../services/otaUpdateService';
import {
  getMakeWebhookDisplayInfo,
  MakeTestEmailTemplateMode,
  sendTestEmailViaMake,
} from '../services/makeEmailService';
import {
  DEFAULT_EMAIL_ACTIVITY_SETTINGS,
  EmailActivitySettingKey,
  EmailActivitySettings,
  saveEmailActivitySettings,
  subscribeToEmailActivitySettings,
} from '../services/emailActivityService';
import {
  ALL_ANIMATION_KEYS,
  broadcastAnimationPreview,
  DEFAULT_SCREEN_ANIMATION_SETTINGS,
  formatScheduleSummary,
  getCachedAnimationSettings,
  saveScreenAnimationSettings,
  subscribeToScreenAnimationSettings,
  triggerFireworksTestBurst,
  triggerLampShinePulse,
} from '../services/animationSettingsService';
import { AnimationDurationControl } from './AnimationDurationControl';
import {
  GlobalAnimationDurationBar,
  HeartsAnimationPanel,
  LanternsAnimationPanel,
  SweetsAnimationPanel,
  WatermarkAnimationPanel,
} from './NewAnimationsSettingsPanels';
import { getCallingName } from '../utils/userNameHelper';
import { HIGH_CONTRAST_ACCENTS, useTheme } from '../context/ThemeContext';

type AdminSettingsCategoryId =
  | 'defaults'
  | 'leaves'
  | 'formatting'
  | 'printer'
  | 'calendar'
  | 'ota'
  | 'animations'
  | 'email_automation'
  | 'workspace'
  | 'privacy'
  | 'appearance';

type UserSettingsCategoryId = 'leaves' | 'appearance' | 'protection' | 'security' | 'export';

type AnySettingsCategoryId = AdminSettingsCategoryId | UserSettingsCategoryId;

type NavGroupId = 'claim' | 'workspace' | 'security' | 'account';

interface SettingsSubmenuItem {
  id: string;
  title: string;
  description: string;
}

interface SettingsCategoryItem {
  id: AnySettingsCategoryId;
  group: NavGroupId;
  title: string;
  subtitle: string;
  description: string;
  icon: React.FC<{ className?: string }>;
  iconAccentClass: string;
  metaText?: string;
  submenus: SettingsSubmenuItem[];
}

const NAV_GROUP_LABELS: Record<NavGroupId, string> = {
  claim: 'Claim & Output',
  workspace: 'Workspace & Sync',
  security: 'Data & Security',
  account: 'Account & Privacy',
};

const FONT_OPTIONS: Array<{
  id: FontFamily;
  label: string;
  badge: string;
  desc: string;
  sampleClass: string;
}> = [
  {
    id: 'Helvetica',
    label: 'Helvetica',
    badge: 'Standard Corporate',
    desc: 'Crisp sans-serif alignment built for clean official forms.',
    sampleClass: 'font-sans',
  },
  {
    id: 'TimesRoman',
    label: 'Times Roman',
    badge: 'Formal Serif',
    desc: 'Traditional ledger styling suited for formal audit filings.',
    sampleClass: 'font-serif',
  },
  {
    id: 'Courier',
    label: 'Courier',
    badge: 'Fixed Monospace',
    desc: 'Equal-width columns for strict tabular numeral alignment.',
    sampleClass: 'font-mono',
  },
];

const EMAIL_TEMPLATE_OPTIONS: Array<{
  id: MakeTestEmailTemplateMode;
  label: string;
  desc: string;
}> = [
  {
    id: 'standard',
    label: 'Standard Integration Test',
    desc: 'Verifies webhook handshake, recipient routing, and HTML formatting.',
  },
  {
    id: 'password_reset',
    label: '6-Digit OTP Password Reset',
    desc: 'Security verification code card sent when staff request a reset.',
  },
  {
    id: 'activity_login',
    label: 'System Sign-In Alert',
    desc: 'Automatic notice dispatched on Google, PF Number, or Email login.',
  },
  {
    id: 'activity_password_changed',
    label: 'Password Changed Notice',
    desc: 'Confirmation sent after first-login setup, self-update, or OTP reset.',
  },
  {
    id: 'activity_claim_submitted',
    label: 'OT / OP Claim Receipt',
    desc: 'Submission confirmation listing claim hours, days, and payable total.',
  },
  {
    id: 'activity_role_changed',
    label: 'Admin Role & Policy Update',
    desc: 'Before/After diff email when role, OT cap, or rate lock changes.',
  },
];

export const SettingsPage: React.FC = () => {
  const { currentUser, userProfile, isAdmin, isSuperAdmin, refreshUserProfile } = useAuth();
  const isOpUser = userProfile?.claimType === 'OP';
  const {
    preferences: themePreferences,
    systemPrefersDark,
    resolvedTheme,
    updateThemePreferences,
    resetThemePreferences,
  } = useTheme();
  const [employees, setEmployees] = useState(getEmployees());
  const [settings, setSettings] = useState<AppSettings>(getSettings());
  const [savedSnapshot, setSavedSnapshot] = useState<AppSettings>(getSettings());
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [templates, setTemplates] = useState<TemplateConfig[]>([getActiveTemplate()]);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [isConfirmSaveSettingsOpen, setIsConfirmSaveSettingsOpen] = useState(false);
  const [isGoogleConnected, setIsGoogleConnected] = useState(hasGoogleWorkspaceToken());
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [googleWorkspaceMessage, setGoogleWorkspaceMessage] = useState<string | null>(null);

  // Vertical Main Menu + Submenu Navigation State
  const [activeCategory, setActiveCategory] = useState<AnySettingsCategoryId>(() =>
    isAdmin ? 'defaults' : 'appearance'
  );
  const [activeSubmenu, setActiveSubmenu] = useState<string>(() =>
    isAdmin ? 'defaults_staff' : 'appearance_mode'
  );
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({
    defaults: true,
    leaves: true,
    formatting: true,
    calendar: true,
    email_automation: true,
    ota: true,
    animations: true,
    privacy: true,
    appearance: true,
    protection: true,
  });
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [navQuery, setNavQuery] = useState('');

  // Super Admin Only: Calendar Display Settings & Holiday Categories
  const [firstDayOfWeek, setFirstDayOfWeek] = useState<FirstDayOfWeek>(
    (getSettings().firstDayOfWeek ?? 0) as FirstDayOfWeek
  );
  const [isSavingFirstDay, setIsSavingFirstDay] = useState(false);
  const [holidayCategories, setHolidayCategories] = useState<HolidayCategory[]>([]);
  const [categoryNameEdits, setCategoryNameEdits] = useState<Record<string, string>>({});
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryColor, setNewCategoryColor] = useState<HolidayCategoryColorKey>('emerald');
  const [isSavingCategory, setIsSavingCategory] = useState(false);
  const [categoryStatusMsg, setCategoryStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<HolidayCategory | null>(null);
  const [isDeletingCategory, setIsDeletingCategory] = useState(false);
  const [isSeedHolidaysModalOpen, setIsSeedHolidaysModalOpen] = useState(false);
  const [seedHolidaysYear, setSeedHolidaysYear] = useState<2026 | 2027>(2027);
  const [isSeedingHolidays, setIsSeedingHolidays] = useState(false);
  const [quickHolidayDate, setQuickHolidayDate] = useState('');
  const [quickHolidayName, setQuickHolidayName] = useState('');
  const [quickHolidayCategory, setQuickHolidayCategory] = useState('poya');
  const [isAddingQuickHoliday, setIsAddingQuickHoliday] = useState(false);

  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [personalBackupStatus, setPersonalBackupStatus] = useState<string | null>(null);

  // Super Admin Only: Live OTA Update Broadcast & Version Sync
  const [otaState, setOtaState] = useState<OtaState>(getOtaState());
  const [otaReleaseNotesInput, setOtaReleaseNotesInput] = useState('');
  const [isBroadcastingOta, setIsBroadcastingOta] = useState(false);
  const [isCheckingOta, setIsCheckingOta] = useState(false);
  const [otaFeedback, setOtaFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Automated Email (Make Webhook) Test & Activity Alert Settings State
  const makeWebhookInfo = getMakeWebhookDisplayInfo();
  const [activityEmailSettings, setActivityEmailSettings] = useState<EmailActivitySettings>(
    DEFAULT_EMAIL_ACTIVITY_SETTINGS
  );
  const [savingActivityKey, setSavingActivityKey] = useState<EmailActivitySettingKey | null>(null);
  const [testEmailRecipient, setTestEmailRecipient] = useState(
    userProfile?.email || currentUser?.email || ''
  );
  const [testEmailTemplateMode, setTestEmailTemplateMode] =
    useState<MakeTestEmailTemplateMode>('standard');
  const [isSendingTestEmail, setIsSendingTestEmail] = useState(false);
  const [makeEmailFeedback, setMakeEmailFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Super Admin Only: Screen Animations (Snow Raining, Fireworks Showing, Lamp Shining)
  const [animationSettings, setAnimationSettings] = useState<ScreenAnimationSettings>(() =>
    getCachedAnimationSettings()
  );
  const [savedAnimationSnapshot, setSavedAnimationSnapshot] = useState<ScreenAnimationSettings>(() =>
    getCachedAnimationSettings()
  );
  const [isSavingAnimations, setIsSavingAnimations] = useState(false);
  const [animationFeedback, setAnimationFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const isAnimationDirtyRef = useRef(false);

  const hasUnsavedAnimations = useMemo(() => {
    const pick = (cfg: ScreenAnimationSettings) => ({
      snow: cfg.snow,
      fireworks: cfg.fireworks,
      lamp: cfg.lamp,
      hearts: cfg.hearts,
      sweets: cfg.sweets,
      watermark: cfg.watermark,
      lanterns: cfg.lanterns,
    });
    return JSON.stringify(pick(animationSettings)) !== JSON.stringify(pick(savedAnimationSnapshot));
  }, [animationSettings, savedAnimationSnapshot]);

  useEffect(() => {
    isAnimationDirtyRef.current = hasUnsavedAnimations;
  }, [hasUnsavedAnimations]);

  const updateAnimationDraft = (
    updater: (prev: ScreenAnimationSettings) => ScreenAnimationSettings
  ) => {
    setAnimationFeedback(null);
    setAnimationSettings((prev) => {
      const next = updater(prev);
      broadcastAnimationPreview(next);
      return next;
    });
  };

  const handleSaveAnimations = async () => {
    if (!isSuperAdmin || isSavingAnimations) return;
    setIsSavingAnimations(true);
    setAnimationFeedback(null);
    try {
      const saved = await saveScreenAnimationSettings(
        animationSettings,
        userProfile?.name || currentUser?.email || 'Super Admin'
      );
      setAnimationSettings(saved);
      setSavedAnimationSnapshot(saved);
      isAnimationDirtyRef.current = false;
      setAnimationFeedback({
        type: 'success',
        text: 'Screen animations saved and published to all connected users.',
      });
      recordAuditLog({
        action: 'ANIMATION_SETTINGS_UPDATE',
        actionLabel: 'Updated Global Screen Animations Settings',
        targetType: 'settings',
        targetDescription: `Snow (${saved.snow.enabled ? 'On' : 'Off'}), Fireworks (${saved.fireworks.enabled ? 'On' : 'Off'}), Lamp (${saved.lamp.enabled ? 'On' : 'Off'}), Hearts (${saved.hearts.enabled ? 'On' : 'Off'}), Sweets (${saved.sweets.enabled ? 'On' : 'Off'}), Watermark (${saved.watermark.enabled ? 'On' : 'Off'}), Lanterns (${saved.lanterns.enabled ? 'On' : 'Off'})`,
        beforeState: {
          snow: savedAnimationSnapshot.snow,
          fireworks: savedAnimationSnapshot.fireworks,
          lamp: savedAnimationSnapshot.lamp,
          hearts: savedAnimationSnapshot.hearts,
          sweets: savedAnimationSnapshot.sweets,
          watermark: savedAnimationSnapshot.watermark,
          lanterns: savedAnimationSnapshot.lanterns,
        },
        afterState: {
          snow: saved.snow,
          fireworks: saved.fireworks,
          lamp: saved.lamp,
          hearts: saved.hearts,
          sweets: saved.sweets,
          watermark: saved.watermark,
          lanterns: saved.lanterns,
        },
      });
    } catch (err: any) {
      setAnimationFeedback({
        type: 'error',
        text: err?.message || 'Unable to save screen animation settings.',
      });
    } finally {
      setIsSavingAnimations(false);
    }
  };

  const handleDiscardAnimations = () => {
    setAnimationSettings(savedAnimationSnapshot);
    broadcastAnimationPreview(null);
    setAnimationFeedback(null);
  };

  const handleResetAnimationDefaults = () => {
    const resetCopy: ScreenAnimationSettings = {
      ...DEFAULT_SCREEN_ANIMATION_SETTINGS,
      snow: { ...DEFAULT_SCREEN_ANIMATION_SETTINGS.snow },
      fireworks: { ...DEFAULT_SCREEN_ANIMATION_SETTINGS.fireworks },
      lamp: { ...DEFAULT_SCREEN_ANIMATION_SETTINGS.lamp },
      hearts: { ...DEFAULT_SCREEN_ANIMATION_SETTINGS.hearts },
      sweets: { ...DEFAULT_SCREEN_ANIMATION_SETTINGS.sweets },
      watermark: { ...DEFAULT_SCREEN_ANIMATION_SETTINGS.watermark },
      lanterns: { ...DEFAULT_SCREEN_ANIMATION_SETTINGS.lanterns },
    };
    setAnimationSettings(resetCopy);
    broadcastAnimationPreview(resetCopy);
    setAnimationFeedback(null);
  };

  const commitAnimationToggle = async (
    updater: (prev: ScreenAnimationSettings) => ScreenAnimationSettings,
    statusLabel?: string
  ) => {
    const next = updater(animationSettings);
    setAnimationSettings(next);
    broadcastAnimationPreview(next);
    if (!isSuperAdmin) return;

    setIsSavingAnimations(true);
    setAnimationFeedback(null);
    try {
      const saved = await saveScreenAnimationSettings(
        next,
        userProfile?.name || currentUser?.email || 'Super Admin'
      );
      setAnimationSettings(saved);
      setSavedAnimationSnapshot(saved);
      isAnimationDirtyRef.current = false;
      if (statusLabel) {
        setAnimationFeedback({
          type: 'success',
          text: statusLabel,
        });
      }
    } catch (err: any) {
      setAnimationFeedback({
        type: 'error',
        text: err?.message || 'Unable to save screen animation settings.',
      });
    } finally {
      setIsSavingAnimations(false);
    }
  };

  const handleApplyGlobalAnimationSchedule = (schedule: { startAt?: string; endAt?: string }) => {
    const summary = formatScheduleSummary(schedule.startAt, schedule.endAt);
    void commitAnimationToggle((prev) => {
      const next: ScreenAnimationSettings = { ...prev };
      for (const key of ALL_ANIMATION_KEYS) {
        next[key] = {
          ...prev[key],
          startAt: schedule.startAt,
          endAt: schedule.endAt,
        } as any;
      }
      return next;
    }, `Applied schedule (${summary}) to all animations.`);
  };

  const handleTurnOffAllAnimations = () => {
    void commitAnimationToggle(
      (prev) => ({
        ...prev,
        snow: { ...prev.snow, enabled: false },
        fireworks: { ...prev.fireworks, enabled: false },
        lamp: { ...prev.lamp, enabled: false },
        hearts: { ...prev.hearts, enabled: false },
        sweets: { ...prev.sweets, enabled: false },
        watermark: { ...prev.watermark, enabled: false },
        lanterns: { ...prev.lanterns, enabled: false },
      }),
      'All screen animations turned off and published.'
    );
  };

  useEffect(() => {
    setIsGoogleConnected(hasGoogleWorkspaceToken());
  }, []);

  useEffect(() => {
    const fallbackEmail = userProfile?.email || currentUser?.email || '';
    if (!testEmailRecipient && fallbackEmail) {
      setTestEmailRecipient(fallbackEmail);
    }
  }, [userProfile?.email, currentUser?.email, testEmailRecipient]);

  useEffect(() => {
    return subscribeOtaState(setOtaState);
  }, []);

  useEffect(() => {
    return subscribeToEmailActivitySettings(setActivityEmailSettings);
  }, []);

  useEffect(() => {
    if (!isSuperAdmin) return;
    const unsubAnim = subscribeToScreenAnimationSettings(
      (cfg) => {
        setSavedAnimationSnapshot(cfg);
        if (!isAnimationDirtyRef.current) {
          setAnimationSettings(cfg);
        }
      },
      { includePreviews: false }
    );
    return () => {
      unsubAnim();
      broadcastAnimationPreview(null);
    };
  }, [isSuperAdmin]);

  // Subscribe to Calendar Settings & Holiday Categories for Super Admin
  useEffect(() => {
    if (!isSuperAdmin) return;
    const unsubCal = subscribeToCalendarSettings((cfg) => {
      setFirstDayOfWeek(cfg.firstDayOfWeek);
      setSettings((prev) => ({ ...prev, firstDayOfWeek: cfg.firstDayOfWeek }));
    });
    const unsubCats = subscribeToHolidayCategories((cats) => {
      setHolidayCategories(cats);
      setCategoryNameEdits((prev) => {
        const next: Record<string, string> = {};
        cats.forEach((c) => {
          next[c.id] = prev[c.id] !== undefined ? prev[c.id] : c.name;
        });
        return next;
      });
      if (cats.length > 0 && !cats.some((c) => c.id === quickHolidayCategory)) {
        setQuickHolidayCategory(cats[0].id);
      }
    });
    return () => {
      unsubCal();
      unsubCats();
    };
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    getDocs(collection(db, 'users'))
      .then((snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as any;
          return {
            id: data.id || d.id,
            name: data.name || 'Staff Member',
            employeeNumber: data.employeeNumber || data.pfNumber || '',
            designation: data.designation || '',
            branch: data.branch || '',
            department: data.department || '',
            createdAt: data.createdAt || '',
          };
        });
        if (list.length > 0) {
          list.sort((a, b) => a.name.localeCompare(b.name));
          setEmployees(list);
        }
      })
      .catch(() => {});
  }, [isAdmin]);

  useEffect(() => {
    const unsub = subscribeToTemplates((list) => {
      if (list.length > 0) setTemplates(list);
    });
    return () => unsub();
  }, []);

  // Leave Categories, Attendance Monthly Limits & User Leave Balance State
  const [leaveCategories, setLeaveCategories] = useState<LeaveCategory[]>([]);
  const [roleRates, setRoleRates] = useState<RoleRate[]>([]);
  const [userClaimsForLeave, setUserClaimsForLeave] = useState<ClaimRecord[]>([]);
  const [calendarHolidaysForLeave, setCalendarHolidaysForLeave] = useState<Holiday[]>(() =>
    DEFAULT_ANNUAL_HOLIDAYS.map((h, idx) => ({
      ...h,
      id: h.date || `hol_${idx}`,
      createdAt: '2026-01-01T00:00:00.000Z',
    }))
  );
  const [leaveBalanceYear, setLeaveBalanceYear] = useState<number>(() => new Date().getFullYear());
  const [lateEarlyMonthIdx, setLateEarlyMonthIdx] = useState<number>(() => new Date().getMonth());
  const [attendancePolicy, setAttendancePolicy] = useState<AttendancePolicySettings>(() =>
    getCachedAttendancePolicySettings()
  );
  const [policyMaxInput, setPolicyMaxInput] = useState<string>(() =>
    String(getCachedAttendancePolicySettings().monthlyLateEarlyMaxTotal)
  );
  const [policyUnlimitedInput, setPolicyUnlimitedInput] = useState<boolean>(() =>
    Boolean(getCachedAttendancePolicySettings().isUnlimited)
  );
  const [isSavingAttPolicy, setIsSavingAttPolicy] = useState(false);
  const [attPolicyFeedback, setAttPolicyFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [editingLeaveId, setEditingLeaveId] = useState<string | null>(null);
  const [leaveCatName, setLeaveCatName] = useState('');
  const [leaveCatShortName, setLeaveCatShortName] = useState('');
  const [leaveCatLimit, setLeaveCatLimit] = useState<string>('14');
  const [leaveCatUnlimited, setLeaveCatUnlimited] = useState<boolean>(false);
  const [leaveCatDescription, setLeaveCatDescription] = useState('');
  const [isSavingLeaveCat, setIsSavingLeaveCat] = useState(false);
  const [leaveCatFeedback, setLeaveCatFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [leaveCatToDelete, setLeaveCatToDelete] = useState<LeaveCategory | null>(null);
  const [isDeletingLeaveCat, setIsDeletingLeaveCat] = useState(false);

  useEffect(() => {
    return subscribeToLeaveCategories(setLeaveCategories);
  }, []);

  useEffect(() => {
    return subscribeToHolidays((list) => {
      if (list.length > 0) {
        setCalendarHolidaysForLeave(list);
      }
    });
  }, []);

  useEffect(() => {
    return subscribeToAttendancePolicySettings((cfg) => {
      setAttendancePolicy(cfg);
      setPolicyMaxInput(String(cfg.monthlyLateEarlyMaxTotal));
      setPolicyUnlimitedInput(Boolean(cfg.isUnlimited));
    });
  }, []);

  useEffect(() => {
    fetchRoleRatesFromFirestore().then(setRoleRates).catch(() => {});
    return subscribeToRoleRates(setRoleRates);
  }, []);

  useEffect(() => {
    return subscribeToUserClaims(
      currentUser?.uid,
      userProfile?.employeeNumber || userProfile?.pfNumber,
      setUserClaimsForLeave
    );
  }, [currentUser?.uid, userProfile?.employeeNumber, userProfile?.pfNumber]);

  const holidayDateSetForLeave = useMemo(() => {
    const s = new Set<string>();
    calendarHolidaysForLeave.forEach((h) => {
      const ds = (h?.date || '').trim();
      if (ds) s.add(ds);
    });
    return s;
  }, [calendarHolidaysForLeave]);

  const matchedUserRole = useMemo(
    () => matchUserRoleRate(userProfile, roleRates),
    [userProfile, roleRates]
  );

  const isCarryOverLeaveRole = useMemo(
    () => isCarryOverRole(matchedUserRole, userProfile?.roleName || userProfile?.designation),
    [matchedUserRole, userProfile?.roleName, userProfile?.designation]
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

  const isLeaveResetActiveForYear = Boolean(
    leaveResetOptions.resetDate &&
      (isCarryOverLeaveRole
        ? leaveBalanceYear >= Number(leaveResetOptions.resetDate.slice(0, 4))
        : Number(leaveResetOptions.resetDate.slice(0, 4)) === leaveBalanceYear)
  );

  const myLeaveBalances = useMemo(
    () =>
      computeUserLeaveBalances(
        userClaimsForLeave,
        leaveCategories,
        leaveBalanceYear,
        undefined,
        matchedUserRole,
        holidayDateSetForLeave,
        leaveResetOptions
      ),
    [userClaimsForLeave, leaveCategories, leaveBalanceYear, matchedUserRole, holidayDateSetForLeave, leaveResetOptions]
  );

  const myMonthlyLateEarly = useMemo(
    () =>
      computeMonthlyLateEarlyUsage(
        userClaimsForLeave,
        leaveBalanceYear,
        lateEarlyMonthIdx,
        attendancePolicy,
        {
          shiftStartTime: userProfile?.shiftStartTime,
          shiftEndTime: userProfile?.shiftEndTime,
          holidayDates: holidayDateSetForLeave,
        }
      ).summary,
    [
      userClaimsForLeave,
      leaveBalanceYear,
      lateEarlyMonthIdx,
      attendancePolicy,
      userProfile?.shiftStartTime,
      userProfile?.shiftEndTime,
      holidayDateSetForLeave,
    ]
  );

  const handleSaveAttendancePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || isSavingAttPolicy) return;
    const numericVal = Number(policyMaxInput);
    if (!policyUnlimitedInput && (!Number.isFinite(numericVal) || numericVal < 0 || numericVal > 31)) {
      setAttPolicyFeedback({
        type: 'error',
        text: 'Please enter a monthly combined limit between 0 and 31, or select Unlimited.',
      });
      return;
    }

    setIsSavingAttPolicy(true);
    setAttPolicyFeedback(null);
    const prev = attendancePolicy;
    try {
      const saved = await saveAttendancePolicySettings(
        {
          monthlyLateEarlyMaxTotal: policyUnlimitedInput
            ? prev.monthlyLateEarlyMaxTotal
            : Math.floor(numericVal),
          isUnlimited: policyUnlimitedInput,
        },
        userProfile?.name || currentUser?.email || 'Super Admin'
      );

      recordAuditLog({
        action: 'ATTENDANCE_POLICY_UPDATE',
        actionLabel: 'Updated Monthly Late & Early Departure Allocation',
        targetType: 'leave',
        targetId: 'attendancePolicy',
        targetDescription: saved.isUnlimited
          ? 'Monthly Late + Early Departure Limit: Unlimited'
          : `Monthly Late + Early Departure Combined Limit: ${String(saved.monthlyLateEarlyMaxTotal).padStart(2, '0')} / month`,
        beforeState: {
          monthlyLateEarlyMaxTotal: prev.monthlyLateEarlyMaxTotal,
          isUnlimited: prev.isUnlimited,
        },
        afterState: {
          monthlyLateEarlyMaxTotal: saved.monthlyLateEarlyMaxTotal,
          isUnlimited: saved.isUnlimited,
        },
      });

      setAttPolicyFeedback({
        type: 'success',
        text: saved.isUnlimited
          ? 'Monthly Late & Early Departure allocation updated to Unlimited.'
          : `Saved combined monthly limit: ${String(saved.monthlyLateEarlyMaxTotal).padStart(2, '0')} occurrences / month (Late + Early Dep. total).`,
      });
    } catch (err: any) {
      setAttPolicyFeedback({
        type: 'error',
        text: err?.message || 'Unable to save monthly Late & Early Departure allocation.',
      });
    } finally {
      setIsSavingAttPolicy(false);
    }
  };

  const resetLeaveForm = () => {
    setEditingLeaveId(null);
    setLeaveCatName('');
    setLeaveCatShortName('');
    setLeaveCatLimit('14');
    setLeaveCatUnlimited(false);
    setLeaveCatDescription('');
  };

  const handleStartEditLeaveCategory = (cat: LeaveCategory) => {
    setEditingLeaveId(cat.id);
    setLeaveCatName(cat.name);
    setLeaveCatShortName(cat.shortName || cat.name);
    setLeaveCatUnlimited(Boolean(cat.isUnlimited || cat.annualLimit === null));
    setLeaveCatLimit(
      cat.isUnlimited || cat.annualLimit === null ? '14' : String(cat.annualLimit)
    );
    setLeaveCatDescription(cat.description || '');
    setLeaveCatFeedback(null);
  };

  const handleSaveLeaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || isSavingLeaveCat) return;
    const cleanName = leaveCatName.trim();
    if (!cleanName) {
      setLeaveCatFeedback({ type: 'error', text: 'Please enter a leave category name.' });
      return;
    }
    const parsedAmount = leaveCatUnlimited
      ? null
      : Math.round(Math.max(0, Number(leaveCatLimit) || 0) * 100) / 100;
    if (!leaveCatUnlimited && (!Number.isFinite(Number(leaveCatLimit)) || Number(leaveCatLimit) < 0)) {
      setLeaveCatFeedback({ type: 'error', text: 'Please enter a valid non-negative leave allowance or choose Unlimited.' });
      return;
    }

    const existing = editingLeaveId
      ? leaveCategories.find((c) => c.id === editingLeaveId)
      : undefined;

    setIsSavingLeaveCat(true);
    setLeaveCatFeedback(null);
    try {
      const saved = await saveLeaveCategory({
        id: existing?.id,
        name: cleanName,
        shortName: leaveCatShortName.trim() || cleanName,
        annualLimit: parsedAmount,
        isUnlimited: leaveCatUnlimited,
        description: leaveCatDescription.trim(),
        order: existing?.order ?? leaveCategories.length + 1,
        isDefault: existing?.isDefault ?? false,
        createdAt: existing?.createdAt,
      });

      recordAuditLog({
        action: existing ? 'LEAVE_CATEGORY_UPDATE' : 'LEAVE_CATEGORY_CREATE',
        actionLabel: existing
          ? `Updated Leave Category "${saved.name}"`
          : `Created Leave Category "${saved.name}"`,
        targetType: 'leave',
        targetId: saved.id,
        targetDescription: `${saved.name} (${saved.isUnlimited ? 'Unlimited' : `${saved.annualLimit} days`})`,
        beforeState: existing
          ? {
              name: existing.name,
              annualLimit: existing.annualLimit,
              isUnlimited: existing.isUnlimited,
            }
          : undefined,
        afterState: {
          name: saved.name,
          annualLimit: saved.annualLimit,
          isUnlimited: saved.isUnlimited,
        },
      });

      setLeaveCatFeedback({
        type: 'success',
        text: existing
          ? `Updated "${saved.name}" leave category.`
          : `Added "${saved.name}" leave category.`,
      });
      resetLeaveForm();
    } catch (err: any) {
      setLeaveCatFeedback({
        type: 'error',
        text: err?.message || 'Unable to save leave category.',
      });
    } finally {
      setIsSavingLeaveCat(false);
    }
  };

  const handleConfirmDeleteLeaveCategory = async () => {
    if (!leaveCatToDelete || !isAdmin) return;
    setIsDeletingLeaveCat(true);
    setLeaveCatFeedback(null);
    try {
      const target = leaveCatToDelete;
      await deleteLeaveCategory(target.id);
      if (editingLeaveId === target.id) {
        resetLeaveForm();
      }
      recordAuditLog({
        action: 'LEAVE_CATEGORY_DELETE',
        actionLabel: `Deleted Leave Category "${target.name}"`,
        targetType: 'leave',
        targetId: target.id,
        targetDescription: target.name,
      });
      setLeaveCatFeedback({
        type: 'success',
        text: `Deleted "${target.name}" leave category.`,
      });
      setLeaveCatToDelete(null);
    } catch (err: any) {
      setLeaveCatFeedback({
        type: 'error',
        text: err?.message || 'Unable to delete leave category.',
      });
    } finally {
      setIsDeletingLeaveCat(false);
    }
  };

  const initialSettingsRef = useRef<AppSettings>(getSettings());
  const fileInputRef = useRef<HTMLInputElement>(null);

  const hasUnsavedSettings = useMemo(() => {
    return (
      (settings.defaultEmployeeId || '') !== (savedSnapshot.defaultEmployeeId || '') ||
      settings.defaultDepartment !== savedSnapshot.defaultDepartment ||
      settings.defaultBranch !== savedSnapshot.defaultBranch ||
      settings.defaultFont !== savedSnapshot.defaultFont ||
      (settings.activeTemplateId || '') !== (savedSnapshot.activeTemplateId || '') ||
      (settings.defaultWeekdayReason || '') !== (savedSnapshot.defaultWeekdayReason || '') ||
      (settings.defaultSaturdayReason ?? 'Saturday Duty') !==
        (savedSnapshot.defaultSaturdayReason ?? 'Saturday Duty') ||
      (settings.defaultHolidayReason || '') !== (savedSnapshot.defaultHolidayReason || '') ||
      settings.timeFormat !== savedSnapshot.timeFormat ||
      settings.otDisplayFormat !== savedSnapshot.otDisplayFormat ||
      settings.pdfFilenamePattern !== savedSnapshot.pdfFilenamePattern ||
      settings.globalPrinterOffsetX !== savedSnapshot.globalPrinterOffsetX ||
      settings.globalPrinterOffsetY !== savedSnapshot.globalPrinterOffsetY
    );
  }, [settings, savedSnapshot]);

  const handleSave = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsConfirmSaveSettingsOpen(true);
  };

  const handleDiscardSettings = () => {
    setSettings(savedSnapshot);
  };

  const confirmCommitSaveSettings = () => {
    const prev = initialSettingsRef.current;
    saveSettings(settings);

    const targetUid = userProfile?.id || currentUser?.uid;
    if (targetUid) {
      updateDoc(doc(db, 'users', targetUid), {
        defaultWeekdayReason: settings.defaultWeekdayReason || '',
        defaultSaturdayReason: settings.defaultSaturdayReason || 'Saturday Duty',
        defaultHolidayReason: settings.defaultHolidayReason || '',
        updatedAt: new Date().toISOString(),
      }).catch((err) => console.warn('Could not update user profile in Firestore:', err));
    }

    recordAuditLog({
      action: 'SETTINGS_UPDATE',
      actionLabel: 'Updated Application Settings & Time Rules',
      targetType: 'settings',
      targetDescription: 'Application Configuration & Printer Offsets',
      beforeState: {
        shiftStartTime: prev.shiftStartTime,
        shiftEndTime: prev.shiftEndTime,
        otStepMinutes: prev.otStepMinutes,
        timeFormat: prev.timeFormat,
        otDisplayFormat: prev.otDisplayFormat,
        defaultDepartment: prev.defaultDepartment,
        defaultBranch: prev.defaultBranch,
        globalPrinterOffsetX: prev.globalPrinterOffsetX,
        globalPrinterOffsetY: prev.globalPrinterOffsetY,
        activeTemplateId: prev.activeTemplateId,
      },
      afterState: {
        shiftStartTime: settings.shiftStartTime,
        shiftEndTime: settings.shiftEndTime,
        otStepMinutes: settings.otStepMinutes,
        timeFormat: settings.timeFormat,
        otDisplayFormat: settings.otDisplayFormat,
        defaultDepartment: settings.defaultDepartment,
        defaultBranch: settings.defaultBranch,
        globalPrinterOffsetX: settings.globalPrinterOffsetX,
        globalPrinterOffsetY: settings.globalPrinterOffsetY,
        activeTemplateId: settings.activeTemplateId,
      },
      details: {
        shiftStartTime: settings.shiftStartTime,
        shiftEndTime: settings.shiftEndTime,
        otStepMinutes: settings.otStepMinutes,
        timeFormat: settings.timeFormat,
        otDisplayFormat: settings.otDisplayFormat,
      },
    });

    initialSettingsRef.current = settings;
    setSavedSnapshot(settings);
    setSaveSuccess(true);
    setIsConfirmSaveSettingsOpen(false);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const handleExportBackup = () => {
    const jsonString = exportAllData();
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Overtime_Claim_Manager_Backup_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setBackupStatus('All records, claims, and templates exported into JSON backup.');

    recordAuditLog({
      action: 'DATA_BACKUP_EXPORT',
      actionLabel: 'Exported Full System JSON Backup',
      targetType: 'backup',
      targetDescription: 'Complete export of all employee profiles, claim timesheets, and templates',
      afterState: {
        employeesCount: employees.length,
        templatesCount: templates.length,
        exportedAt: new Date().toISOString(),
      },
    });
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      const res = importAllData(content);
      if (res.success) {
        const reloaded = getSettings();
        setSettings(reloaded);
        setSavedSnapshot(reloaded);
        setBackupStatus(res.message);

        recordAuditLog({
          action: 'DATA_BACKUP_RESTORE',
          actionLabel: 'Restored System Backup from JSON',
          targetType: 'backup',
          targetDescription: file.name,
          afterState: {
            fileName: file.name,
            fileSizeKb: Math.round(file.size / 1024),
            restoredAt: new Date().toISOString(),
          },
        });

        setTimeout(() => window.location.reload(), 1500);
      } else {
        setBackupStatus('Import Error: ' + res.message);
      }
    };
    reader.readAsText(file);
  };

  const confirmFactoryReset = () => {
    recordAuditLog({
      action: 'DATA_FACTORY_RESET',
      actionLabel: 'Executed System Factory Reset',
      targetType: 'backup',
      targetDescription: 'Complete wipe and reset to factory defaults',
      beforeState: {
        employeesCount: employees.length,
        templatesCount: templates.length,
      },
      afterState: {
        status: 'reset_to_factory_defaults',
      },
    });

    resetAllApplicationData();
    setIsResetConfirmOpen(false);
    window.location.reload();
  };

  const showCategoryFeedback = (type: 'success' | 'error', text: string) => {
    setCategoryStatusMsg({ type, text });
    setTimeout(() => setCategoryStatusMsg(null), 3500);
  };

  const handleChangeFirstDayOfWeek = async (dayIdx: FirstDayOfWeek) => {
    if (!isSuperAdmin || isSavingFirstDay || dayIdx === firstDayOfWeek) return;
    const prevDay = firstDayOfWeek;
    setIsSavingFirstDay(true);
    setFirstDayOfWeek(dayIdx);
    const updatedLocal = { ...settings, firstDayOfWeek: dayIdx };
    setSettings(updatedLocal);
    setSavedSnapshot((prev) => ({ ...prev, firstDayOfWeek: dayIdx }));
    saveSettings(updatedLocal);

    try {
      await saveCalendarSettings({ firstDayOfWeek: dayIdx });
      recordAuditLog({
        action: 'CALENDAR_SETTINGS_UPDATE',
        actionLabel: 'Updated Integrated Calendar First Day of Week',
        targetType: 'settings',
        targetId: 'calendar_global',
        targetDescription: `${getFirstDayOfWeekLabel(prevDay)} -> ${getFirstDayOfWeekLabel(dayIdx)}`,
        beforeState: { firstDayOfWeek: getFirstDayOfWeekLabel(prevDay) },
        afterState: { firstDayOfWeek: getFirstDayOfWeekLabel(dayIdx) },
      });
      showCategoryFeedback(
        'success',
        `Calendar week now starts on ${getFirstDayOfWeekLabel(dayIdx)}.`
      );
    } catch (err: any) {
      setFirstDayOfWeek(prevDay);
      showCategoryFeedback('error', err.message || 'Failed to update first day of week.');
    } finally {
      setIsSavingFirstDay(false);
    }
  };

  const handleUpdateCategoryColor = async (
    cat: HolidayCategory,
    colorKey: HolidayCategoryColorKey
  ) => {
    if (!isSuperAdmin || isSavingCategory) return;
    setIsSavingCategory(true);
    try {
      const updated = await saveHolidayCategory({
        ...cat,
        name: (categoryNameEdits[cat.id] ?? cat.name).trim() || cat.name,
        color: colorKey,
      });
      recordAuditLog({
        action: 'HOLIDAY_CATEGORY_UPDATE',
        actionLabel: 'Updated Holiday Category Color',
        targetType: 'holiday',
        targetId: updated.id,
        targetDescription: `${updated.name} -> ${colorKey}`,
        beforeState: { name: cat.name, color: cat.color },
        afterState: { name: updated.name, color: updated.color },
      });
      showCategoryFeedback('success', `Updated "${updated.name}" color.`);
    } catch (err: any) {
      showCategoryFeedback('error', err.message || 'Failed to update holiday category color.');
    } finally {
      setIsSavingCategory(false);
    }
  };

  const handleSaveCategoryName = async (cat: HolidayCategory) => {
    if (!isSuperAdmin || isSavingCategory) return;
    const trimmed = (categoryNameEdits[cat.id] ?? '').trim();
    if (!trimmed) {
      showCategoryFeedback('error', 'Category name cannot be empty.');
      return;
    }
    if (trimmed === cat.name) return;

    setIsSavingCategory(true);
    try {
      const updated = await saveHolidayCategory({
        ...cat,
        name: trimmed,
        shortName: trimmed,
      });
      recordAuditLog({
        action: 'HOLIDAY_CATEGORY_UPDATE',
        actionLabel: 'Renamed Holiday Category',
        targetType: 'holiday',
        targetId: updated.id,
        targetDescription: `${cat.name} -> ${updated.name}`,
        beforeState: { name: cat.name },
        afterState: { name: updated.name },
      });
      showCategoryFeedback('success', `Category renamed to "${updated.name}".`);
    } catch (err: any) {
      showCategoryFeedback('error', err.message || 'Failed to rename holiday category.');
    } finally {
      setIsSavingCategory(false);
    }
  };

  const handleAddHolidayCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || isSavingCategory) return;
    const cleanName = newCategoryName.trim();
    if (!cleanName) {
      showCategoryFeedback('error', 'Please enter a holiday category name.');
      return;
    }
    if (holidayCategories.some((c) => c.name.toLowerCase() === cleanName.toLowerCase())) {
      showCategoryFeedback('error', `Category "${cleanName}" already exists.`);
      return;
    }

    setIsSavingCategory(true);
    try {
      const maxOrder = holidayCategories.reduce((m, c) => Math.max(m, c.order || 0), 4);
      const created = await saveHolidayCategory({
        name: cleanName,
        shortName: cleanName,
        color: newCategoryColor,
        isDefault: false,
        order: maxOrder + 1,
      });
      recordAuditLog({
        action: 'HOLIDAY_CATEGORY_CREATE',
        actionLabel: 'Added Custom Holiday Category',
        targetType: 'holiday',
        targetId: created.id,
        targetDescription: `${created.name} (${created.color})`,
        afterState: created,
      });
      setNewCategoryName('');
      showCategoryFeedback('success', `Added new holiday category "${created.name}".`);
    } catch (err: any) {
      showCategoryFeedback('error', err.message || 'Failed to add holiday category.');
    } finally {
      setIsSavingCategory(false);
    }
  };

  const handleConfirmDeleteCategory = async () => {
    if (!isSuperAdmin || !categoryToDelete || isDeletingCategory) return;
    setIsDeletingCategory(true);
    try {
      await deleteHolidayCategory(categoryToDelete.id);
      recordAuditLog({
        action: 'HOLIDAY_CATEGORY_DELETE',
        actionLabel: 'Deleted Custom Holiday Category',
        targetType: 'holiday',
        targetId: categoryToDelete.id,
        targetDescription: categoryToDelete.name,
        beforeState: categoryToDelete,
      });
      setCategoryToDelete(null);
      showCategoryFeedback('success', `Deleted category "${categoryToDelete.name}".`);
    } catch (err: any) {
      showCategoryFeedback('error', err.message || 'Failed to delete holiday category.');
    } finally {
      setIsDeletingCategory(false);
    }
  };

  const handleConfirmSeedHolidays = async () => {
    if (!isSuperAdmin || isSeedingHolidays) return;
    setIsSeedingHolidays(true);
    try {
      const targetList = seedHolidaysYear === 2027 ? HOLIDAYS_2027 : HOLIDAYS_2026;
      const count = await seedStandardHolidays(targetList);
      recordAuditLog({
        action: 'HOLIDAY_IMPORT',
        actionLabel: `Imported Sri Lanka Standard ${seedHolidaysYear} Holidays`,
        targetType: 'holiday',
        targetDescription: `Imported ${count} ${seedHolidaysYear} public & bank holidays`,
        details: { year: seedHolidaysYear, count },
      });
      setIsSeedHolidaysModalOpen(false);
      showCategoryFeedback('success', `Imported ${count} standard ${seedHolidaysYear} holidays into Integrated Calendar.`);
    } catch (err: any) {
      showCategoryFeedback('error', err.message || 'Failed to import standard holidays.');
    } finally {
      setIsSeedingHolidays(false);
    }
  };

  const handleQuickAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || isAddingQuickHoliday) return;
    if (!quickHolidayDate || !quickHolidayName.trim()) {
      showCategoryFeedback('error', 'Please enter both holiday date and name.');
      return;
    }

    setIsAddingQuickHoliday(true);
    try {
      const saved = await saveHoliday({
        date: quickHolidayDate,
        name: quickHolidayName.trim(),
        type: quickHolidayCategory,
      });
      recordAuditLog({
        action: 'HOLIDAY_ADD',
        actionLabel: 'Added Calendar Holiday via Calendar Settings',
        targetType: 'holiday',
        targetId: saved.id,
        targetDescription: `${saved.name} (${saved.date})`,
        afterState: saved,
      });
      setQuickHolidayName('');
      setQuickHolidayDate('');
      showCategoryFeedback('success', `Added "${saved.name}" (${saved.date}) to Integrated Calendar.`);
    } catch (err: any) {
      showCategoryFeedback('error', err.message || 'Failed to add holiday.');
    } finally {
      setIsAddingQuickHoliday(false);
    }
  };

  const handleExportMyPersonalData = async () => {
    try {
      const myUid = currentUser?.uid;
      const myPf = (userProfile?.employeeNumber || userProfile?.pfNumber || '').toUpperCase().trim();

      const myClaims: any[] = [];
      if (myUid) {
        const snap = await getDocs(query(collection(db, 'claims'), where('userId', '==', myUid)));
        snap.forEach((d) => myClaims.push(d.data()));
      }
      if (myPf) {
        const snapPf = await getDocs(query(collection(db, 'claims'), where('employeeNumber', '==', myPf)));
        snapPf.forEach((d) => {
          const c = d.data();
          if (!myClaims.some((existing) => existing.id === c.id)) {
            myClaims.push(c);
          }
        });
      }

      const personalExport = {
        exportedAt: new Date().toISOString(),
        profile: {
          name: userProfile?.name,
          employeeNumber: userProfile?.employeeNumber || userProfile?.pfNumber,
          designation: userProfile?.designation,
          branch: userProfile?.branch,
          department: userProfile?.department,
          claimType: userProfile?.claimType,
        },
        claims: myClaims,
      };

      const jsonString = JSON.stringify(personalExport, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `My_Personal_Claims_${myPf || 'Personal'}_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setPersonalBackupStatus('Your personal claims and profile data were downloaded successfully.');
      setTimeout(() => setPersonalBackupStatus(null), 4000);

      recordAuditLog({
        action: 'DATA_PERSONAL_EXPORT',
        actionLabel: isOpUser
          ? 'Exported Personal Out of Pocket Claim Records'
          : 'Exported Personal Overtime Claim Records',
        targetType: 'claim',
        targetDescription: `${userProfile?.name} personal claims (${myClaims.length} records)`,
        afterState: {
          claimsCount: myClaims.length,
          exportedAt: new Date().toISOString(),
        },
      });
    } catch (err: any) {
      setPersonalBackupStatus('Export note: ' + err.message);
    }
  };

  const adminCategories: SettingsCategoryItem[] = useMemo(
    () => [
      {
        id: 'defaults',
        group: 'claim',
        title: 'Form Defaults',
        subtitle: isOpUser ? 'Employee, template & default OP reasons' : 'Employee, template & default OT reasons',
        description: isOpUser
          ? 'Configure default claimant profiles, branch, PDF typography, cloud template, and out of pocket reasons.'
          : 'Configure default claimant profiles, branch, PDF typography, cloud template, and overtime reasons.',
        icon: SlidersHorizontal,
        iconAccentClass: 'text-indigo-600',
        metaText: `${settings.defaultBranch || 'Headquarters'} · ${settings.defaultFont}`,
        submenus: [
          {
            id: 'defaults_staff',
            title: 'Staff & Organization',
            description: 'Default claimant employee, department, and branch assignment.',
          },
          {
            id: 'defaults_template',
            title: 'Typography & Template',
            description: 'PDF font specimen selection and organization cloud template.',
          },
          {
            id: 'defaults_reasons',
            title: isOpUser ? 'Default OP Reasons' : 'Default OT Reasons',
            description: 'Automatic reason text for weekdays, Saturdays, and public holidays.',
          },
        ],
      },
      {
        id: 'leaves',
        group: 'claim',
        title: 'Leave Management & Balance',
        subtitle: 'Leave categories, limits & your balance',
        description:
          'Assign, edit, or delete leave categories with fixed or unlimited allowances and track your annual leave usage.',
        icon: CalendarOff,
        iconAccentClass: 'text-rose-600 dark:text-rose-400',
        metaText: `${leaveCategories.length} Categories · ${leaveBalanceYear}`,
        submenus: [
          {
            id: 'leaves_categories',
            title: 'Assign & Edit Categories',
            description: 'Create, update, or remove leave categories and annual quotas.',
          },
          {
            id: 'leaves_balance',
            title: 'My Leave Balance',
            description: 'Inspect your personal total, used, and remaining leave balance.',
          },
        ],
      },
      {
        id: 'formatting',
        group: 'claim',
        title: 'Formatting & Output',
        subtitle: 'Time rules & PDF filename pattern',
        description: isOpUser
          ? 'Choose 24-hour vs 12-hour input style, out of pocket duration units, and PDF export naming.'
          : 'Choose 24-hour vs 12-hour input style, overtime duration units, and PDF export naming.',
        icon: FileText,
        iconAccentClass: 'text-sky-600',
        metaText: `${settings.timeFormat === '24h' ? '24-Hour' : '12-Hour'} · ${
          settings.otDisplayFormat === 'hhmm' ? 'HH:MM' : 'Decimal'
        }`,
        submenus: [
          {
            id: 'formatting_time',
            title: 'Time & Duration Rules',
            description: isOpUser
              ? 'Clock display notation and out of pocket duration unit format.'
              : 'Clock display notation and overtime duration unit format.',
          },
          {
            id: 'formatting_filename',
            title: 'PDF Filename Pattern',
            description: 'Dynamic naming tokens and live exported file preview.',
          },
        ],
      },
      {
        id: 'printer',
        group: 'claim',
        title: 'Printer Calibration',
        subtitle: 'Global A4 coordinate offsets',
        description:
          'Adjust physical millimeter X and Y alignment offsets applied globally across printed sheets.',
        icon: Printer,
        iconAccentClass: 'text-violet-600',
        metaText: `X ${settings.globalPrinterOffsetX} mm · Y ${settings.globalPrinterOffsetY} mm`,
        submenus: [
          {
            id: 'printer_calibration',
            title: 'Offsets & A4 Preview',
            description: 'Fine-tune horizontal and vertical millimeter alignment with live preview.',
          },
        ],
      },
      ...(isSuperAdmin
        ? [
            {
              id: 'calendar' as const,
              group: 'workspace' as const,
              title: 'Calendar Settings',
              subtitle: 'Week start, categories & holidays',
              description:
                'Set the first day of week, customize holiday category colors, and manage annual holidays.',
              icon: CalendarIcon,
              iconAccentClass: 'text-amber-600',
              metaText: `Super Admin · Starts ${getFirstDayOfWeekLabel(firstDayOfWeek)}`,
              submenus: [
                {
                  id: 'calendar_week',
                  title: 'First Day of Week',
                  description: 'Configure starting column day and inspect weekly grid order.',
                },
                {
                  id: 'calendar_categories',
                  title: 'Categories & Colors',
                  description: 'Customize holiday badges, colors, and custom category types.',
                },
                {
                  id: 'calendar_holidays',
                  title: 'Holidays & Annual Seed',
                  description: 'Add individual holidays or import the 2026 holiday schedule.',
                },
              ],
            },
          ]
        : []),
      {
        id: 'email_automation',
        group: 'workspace',
        title: 'Automated Email',
        subtitle: 'Make webhook triggers & previews',
        description:
          'Manage automatic email notifications and preview live HTML templates through Make.',
        icon: Mail,
        iconAccentClass: 'text-indigo-600',
        metaText: `Connected · ${makeWebhookInfo.host}`,
        submenus: [
          {
            id: 'email_triggers',
            title: 'Activity Email Triggers',
            description: 'Enable or pause automated login, password, claim, and role alerts.',
          },
          {
            id: 'email_preview',
            title: 'Test & Template Preview',
            description: 'Select any email template and dispatch a live sample to your inbox.',
          },
          {
            id: 'email_webhook',
            title: 'Make Webhook Mapping',
            description: 'Inspect active endpoint status and recommended HTML field mapping.',
          },
        ],
      },
      {
        id: 'workspace',
        group: 'workspace',
        title: 'Google Drive Preview',
        subtitle: 'Interactive PDF cloud viewer',
        description:
          'Connect Google Workspace Drive access for interactive in-site A4 claim PDF report previews.',
        icon: Globe,
        iconAccentClass: 'text-blue-600',
        metaText: isGoogleConnected ? 'Connected · Drive preview active' : 'Not Connected',
        submenus: [
          {
            id: 'workspace_drive',
            title: 'Drive Session & Scope',
            description: 'Authorize or disconnect Google Drive PDF preview access.',
          },
        ],
      },
      ...(isSuperAdmin
        ? [
            {
              id: 'ota' as const,
              group: 'workspace' as const,
              title: 'Live OTA Updates',
              subtitle: 'Vercel & Firebase instant sync',
              description:
                'Inspect deployed build version, check CDN readiness, and broadcast live updates.',
              icon: Radio,
              iconAccentClass: 'text-rose-600',
              metaText: `Build ${APP_BUILD_INFO.commitSha} · Real-time Push`,
              submenus: [
                {
                  id: 'ota_status',
                  title: 'Build & Version Sync',
                  description: 'Compare active browser build against latest Firestore release signal.',
                },
                {
                  id: 'ota_broadcast',
                  title: 'Broadcast Release',
                  description: 'Check CDN manifest and push instant updates to open tabs.',
                },
              ],
            },
            {
              id: 'animations' as const,
              group: 'workspace' as const,
              title: 'Screen Animations',
              subtitle: 'Festive effects, banners & schedules',
              description:
                'Configure global ambient animations, custom watermark banners, floating lanterns, and Super Admin start & end date/time schedules.',
              icon: Sparkles,
              iconAccentClass: 'text-amber-600',
              metaText: `${
                [
                  animationSettings.snow.enabled,
                  animationSettings.fireworks.enabled,
                  animationSettings.lamp.enabled,
                  animationSettings.hearts.enabled,
                  animationSettings.sweets.enabled,
                  animationSettings.watermark.enabled,
                  animationSettings.lanterns.enabled,
                ].filter(Boolean).length
              } of 7 effects active`,
              submenus: [
                {
                  id: 'animations_snow',
                  title: 'Snow Raining',
                  description:
                    'Control falling snow speed, flake size, crystal style, transparency, interval, and schedule.',
                },
                {
                  id: 'animations_fireworks',
                  title: 'Fireworks Showing',
                  description:
                    'Customize burst speed, scale, pattern style, color palette, transparency, interval, and schedule.',
                },
                {
                  id: 'animations_lamp',
                  title: 'Lamp Shining',
                  description:
                    'Tune lamp brightness, size, silhouette style, glow color, transparency, interval, and schedule.',
                },
                {
                  id: 'animations_hearts',
                  title: 'Hearts Falling',
                  description:
                    'Configure falling hearts style, colors, speed, size, transparency, interval, and schedule.',
                },
                {
                  id: 'animations_sweets',
                  title: 'Traditional Sweets',
                  description:
                    'Drop Konda Kevum, Kokis, and Aluwa sweets with custom speed, size, interval, and schedule.',
                },
                {
                  id: 'animations_watermark',
                  title: 'Watermark Banners',
                  description:
                    'Display custom greeting words in diagonal grid, marquee ribbons, center display, or corners.',
                },
                {
                  id: 'animations_lanterns',
                  title: 'Floating Lanterns',
                  description:
                    'Release glowing Sky, Vesak Kooduwa, and Lotus lanterns with count, speed, colors, and schedule.',
                },
              ],
            },
          ]
        : []),
      {
        id: 'privacy',
        group: 'security',
        title: 'Privacy & Data Security',
        subtitle: 'Backup, restore & factory reset',
        description:
          'Export system JSON backups, restore saved snapshots, or execute a full local storage reset.',
        icon: Shield,
        iconAccentClass: 'text-emerald-600 dark:text-emerald-400',
        metaText: 'Cloud Firestore · Encrypted Local Cache',
        submenus: [
          {
            id: 'privacy_backup',
            title: 'Backup & Restore',
            description: 'Export full workspace JSON archive or restore from snapshot.',
          },
          {
            id: 'privacy_reset',
            title: 'Factory Reset',
            description: 'Clear cached local storage and return preferences to defaults.',
          },
        ],
      },
      {
        id: 'appearance',
        group: 'account',
        title: 'Appearance & Theme',
        subtitle: 'Light, dark, system & high-contrast',
        description:
          'Toggle between system-defined light/dark modes and customize high-contrast accessibility palettes.',
        icon: Contrast,
        iconAccentClass: 'text-indigo-600 dark:text-indigo-400',
        metaText:
          themePreferences.mode === 'high-contrast'
            ? `High Contrast (${
                themePreferences.highContrastVariant === 'hc-light'
                  ? 'Chalk Light'
                  : themePreferences.highContrastVariant === 'hc-amber'
                  ? 'Night Amber'
                  : 'Obsidian Dark'
              })`
            : themePreferences.mode === 'system'
            ? `System (${systemPrefersDark ? 'Dark' : 'Light'})`
            : themePreferences.mode === 'dark'
            ? 'Dark Mode'
            : 'Light Mode',
        submenus: [
          {
            id: 'appearance_mode',
            title: 'Theme & Color Mode',
            description:
              'Choose System Auto, Light, Dark, or High-Contrast accessibility display mode.',
          },
          {
            id: 'appearance_accessibility',
            title: 'High-Contrast Customization',
            description:
              'Configure high-contrast color palettes, bold borders, focus outlines, and link cues.',
          },
        ],
      },
    ],
    [
      settings.defaultBranch,
      settings.defaultFont,
      settings.timeFormat,
      settings.otDisplayFormat,
      settings.globalPrinterOffsetX,
      settings.globalPrinterOffsetY,
      isSuperAdmin,
      firstDayOfWeek,
      makeWebhookInfo.host,
      isGoogleConnected,
      animationSettings.snow.enabled,
      animationSettings.fireworks.enabled,
      animationSettings.lamp.enabled,
      animationSettings.hearts.enabled,
      animationSettings.sweets.enabled,
      animationSettings.watermark.enabled,
      animationSettings.lanterns.enabled,
      themePreferences.mode,
      themePreferences.highContrastVariant,
      systemPrefersDark,
      leaveCategories.length,
      leaveBalanceYear,
      isOpUser,
    ]
  );

  const userCategories: SettingsCategoryItem[] = useMemo(
    () => [
      {
        id: 'leaves',
        group: 'account',
        title: 'My Leave Balance',
        subtitle: 'Total, used & remaining leaves',
        description:
          'View your annual leave entitlements, used leave days across submitted claims, and remaining balance per category.',
        icon: CalendarOff,
        iconAccentClass: 'text-rose-600 dark:text-rose-400',
        metaText: `${leaveCategories.length} Categories · ${leaveBalanceYear}`,
        submenus: [
          {
            id: 'leaves_balance',
            title: 'Leave Entitlements & Usage',
            description: 'Personal total, used, and remaining leave balance by category.',
          },
        ],
      },
      {
        id: 'appearance',
        group: 'account',
        title: 'Appearance & Theme',
        subtitle: 'Light, dark, system & high-contrast',
        description:
          'Toggle between system-defined light/dark modes and customize high-contrast accessibility palettes.',
        icon: Contrast,
        iconAccentClass: 'text-indigo-600 dark:text-indigo-400',
        metaText:
          themePreferences.mode === 'high-contrast'
            ? `High Contrast (${
                themePreferences.highContrastVariant === 'hc-light'
                  ? 'Chalk Light'
                  : themePreferences.highContrastVariant === 'hc-amber'
                  ? 'Night Amber'
                  : 'Obsidian Dark'
              })`
            : themePreferences.mode === 'system'
            ? `System (${systemPrefersDark ? 'Dark' : 'Light'})`
            : themePreferences.mode === 'dark'
            ? 'Dark Mode'
            : 'Light Mode',
        submenus: [
          {
            id: 'appearance_mode',
            title: 'Theme & Color Mode',
            description:
              'Choose System Auto, Light, Dark, or High-Contrast accessibility display mode.',
          },
          {
            id: 'appearance_accessibility',
            title: 'High-Contrast Customization',
            description:
              'Configure high-contrast color palettes, bold borders, focus outlines, and link cues.',
          },
        ],
      },
      {
        id: 'protection',
        group: 'account',
        title: 'Personal Data Protection',
        subtitle: 'Identity & access isolation',
        description:
          'Review your verified PF details, branch assignment, and strict personal claim isolation policies.',
        icon: ShieldCheck,
        iconAccentClass: 'text-emerald-600 dark:text-emerald-400',
        metaText: `${userProfile?.employeeNumber || userProfile?.pfNumber || 'Staff'} · ${
          userProfile?.branch || 'Head Office'
        }`,
        submenus: [
          {
            id: 'protection_policy',
            title: 'Access Isolation Policy',
            description: isOpUser
              ? 'How your out of pocket timesheets and claim history stay private.'
              : 'How your overtime timesheets and claim history stay private.',
          },
          {
            id: 'protection_profile',
            title: 'Verified Staff Particulars',
            description: 'Your PF number, department, designation, and branch details.',
          },
        ],
      },
      {
        id: 'security',
        group: 'account',
        title: 'Account Security & Password',
        subtitle: 'Login password management',
        description: isOpUser
          ? 'Keep your out of pocket claim account secure by updating your personal sign-in password.'
          : 'Keep your overtime claim account secure by updating your personal sign-in password.',
        icon: KeyRound,
        iconAccentClass: 'text-indigo-600 dark:text-indigo-400',
        metaText: 'Account Credentials',
        submenus: [
          {
            id: 'security_password',
            title: 'Password Management',
            description: 'Update your sign-in password to protect account access.',
          },
        ],
      },
      {
        id: 'export',
        group: 'account',
        title: 'My Personal Data Export',
        subtitle: 'Download personal records',
        description: isOpUser
          ? 'Export a private JSON archive containing exclusively your personal out of pocket claims and profile.'
          : 'Export a private JSON archive containing exclusively your personal overtime claims and profile.',
        icon: HardDrive,
        iconAccentClass: 'text-blue-600 dark:text-blue-400',
        metaText: 'JSON Personal Archive',
        submenus: [
          {
            id: 'export_archive',
            title: 'Personal Claims Archive',
            description: isOpUser
              ? 'Download a JSON copy of your own submitted out of pocket records.'
              : 'Download a JSON copy of your own submitted overtime records.',
          },
        ],
      },
    ],
    [
      userProfile,
      themePreferences.mode,
      themePreferences.highContrastVariant,
      systemPrefersDark,
      leaveCategories.length,
      leaveBalanceYear,
    ]
  );

  const availableCategories = isAdmin ? adminCategories : userCategories;

  // Keep activeCategory and activeSubmenu always valid across role changes
  useEffect(() => {
    const foundCat = availableCategories.find((c) => c.id === activeCategory);
    if (!foundCat) {
      const firstCat = availableCategories[0];
      setActiveCategory(firstCat.id);
      setActiveSubmenu(firstCat.submenus[0].id);
      setExpandedCategories((prev) => ({ ...prev, [firstCat.id]: true }));
      return;
    }
    if (!foundCat.submenus.some((s) => s.id === activeSubmenu)) {
      setActiveSubmenu(foundCat.submenus[0].id);
    }
  }, [availableCategories, activeCategory, activeSubmenu]);

  const filteredCategories = useMemo(() => {
    const q = navQuery.trim().toLowerCase();
    if (!q) return availableCategories;
    return availableCategories.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.submenus.some(
          (s) =>
            s.title.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)
        )
    );
  }, [availableCategories, navQuery]);

  const groupedNav = useMemo(() => {
    const order: NavGroupId[] = isAdmin
      ? ['claim', 'workspace', 'security', 'account']
      : ['account'];
    return order
      .map((group) => ({
        group,
        label: NAV_GROUP_LABELS[group],
        items: filteredCategories.filter((item) => item.group === group),
      }))
      .filter((section) => section.items.length > 0);
  }, [filteredCategories, isAdmin]);

  const activeCategoryMeta =
    availableCategories.find((c) => c.id === activeCategory) || availableCategories[0];

  const activeSubmenuMeta =
    activeCategoryMeta.submenus.find((s) => s.id === activeSubmenu) ||
    activeCategoryMeta.submenus[0];

  const activeSubIndex = activeCategoryMeta.submenus.findIndex(
    (s) => s.id === activeSubmenuMeta.id
  );
  const prevSubmenu = activeSubIndex > 0 ? activeCategoryMeta.submenus[activeSubIndex - 1] : null;
  const nextSubmenu =
    activeSubIndex < activeCategoryMeta.submenus.length - 1
      ? activeCategoryMeta.submenus[activeSubIndex + 1]
      : null;

  const isFormSettingsCategory =
    activeCategoryMeta.id === 'defaults' ||
    activeCategoryMeta.id === 'formatting' ||
    activeCategoryMeta.id === 'printer';

  const handleSelectMainCategory = (cat: SettingsCategoryItem) => {
    const isSame = cat.id === activeCategoryMeta.id;
    if (isSame && cat.submenus.length > 1) {
      setExpandedCategories((prev) => ({ ...prev, [cat.id]: !prev[cat.id] }));
      return;
    }
    setActiveCategory(cat.id);
    setActiveSubmenu(cat.submenus[0].id);
    setExpandedCategories((prev) => ({ ...prev, [cat.id]: true }));
    if (cat.submenus.length <= 1) {
      setIsMobileMenuOpen(false);
    }
  };

  const handleSelectSubmenu = (catId: AnySettingsCategoryId, subId: string) => {
    setActiveCategory(catId);
    setActiveSubmenu(subId);
    setExpandedCategories((prev) => ({ ...prev, [catId]: true }));
    setIsMobileMenuOpen(false);
  };

  const weekPreviewColumns = Array.from({ length: 7 }, (_, i) => {
    const idx = (firstDayOfWeek + i) % 7;
    return {
      idx,
      short: DAYS_SHORT[idx],
      isSunday: idx === 0,
      isSaturday: idx === 6,
    };
  });

  const sampleFilenamePreview = useMemo(() => {
    const pattern =
      settings.pdfFilenamePattern || 'Overtime_Claim_[EmployeeName]_[Month]_[Year].pdf';
    return pattern
      .replace(/\[EmployeeName\]/g, 'Nimal_Perera')
      .replace(/\[Month\]/g, 'November')
      .replace(/\[Year\]/g, String(new Date().getFullYear()));
  }, [settings.pdfFilenamePattern]);

  const appendFilenameToken = (token: string) => {
    const current = settings.pdfFilenamePattern || '';
    if (current.includes(token)) return;
    if (current.toLowerCase().endsWith('.pdf')) {
      const base = current.slice(0, -4);
      const separator = base.endsWith('_') || base.endsWith('-') || base === '' ? '' : '_';
      setSettings({ ...settings, pdfFilenamePattern: `${base}${separator}${token}.pdf` });
    } else {
      const separator = current.endsWith('_') || current.endsWith('-') || current === '' ? '' : '_';
      setSettings({ ...settings, pdfFilenamePattern: `${current}${separator}${token}` });
    }
  };

  const ActiveIcon = activeCategoryMeta.icon;

  // Shared Vertical Navigation Tree (used on Desktop Sidebar AND Mobile Expandable Drawer — 100% Vertical)
  const renderVerticalNavTree = () => (
    <div className="space-y-4">
      {availableCategories.length > 4 && (
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 hc-dark:text-zinc-300 hc-light:text-black absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={navQuery}
            onChange={(e) => setNavQuery(e.target.value)}
            placeholder="Filter settings & submenus..."
            aria-label="Filter settings sections"
            className="w-full pl-8 pr-3 h-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hc-dark:bg-black hc-light:bg-white text-xs text-slate-800 dark:text-slate-100 hc-dark:text-white hc-light:text-black placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
          />
        </div>
      )}

      <nav aria-label="Settings vertical navigation" className="space-y-5">
        {groupedNav.length === 0 ? (
          <div className="px-3 py-4 text-xs text-slate-500 dark:text-slate-400">
            No settings match &ldquo;{navQuery}&rdquo;.
          </div>
        ) : (
          groupedNav.map((section) => (
            <div key={section.group} className="space-y-1">
              <div className="px-2.5 pb-1 text-xs font-medium text-slate-400 dark:text-slate-500 hc-dark:text-zinc-300 hc-light:text-black">
                {section.label}
              </div>
              <div className="space-y-1">
                {section.items.map((cat) => {
                  const Icon = cat.icon;
                  const isActiveCat = cat.id === activeCategoryMeta.id;
                  const hasSubmenus = cat.submenus.length > 1;
                  const isExpanded =
                    navQuery.trim().length > 0 || (expandedCategories[cat.id] ?? isActiveCat);

                  return (
                    <div key={cat.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => handleSelectMainCategory(cat)}
                        className={`w-full flex items-center justify-between gap-2 px-3 min-h-[42px] rounded-xl text-left text-[13px] transition cursor-pointer ${
                          isActiveCat
                            ? 'bg-white dark:bg-slate-900 hc-dark:bg-zinc-900 hc-light:bg-black hc-light:text-white text-slate-900 dark:text-white hc-dark:text-white font-semibold border border-slate-200/90 dark:border-slate-700 hc-dark:border-white shadow-2xs'
                            : 'text-slate-600 dark:text-slate-300 hc-dark:text-zinc-200 hc-light:text-black font-medium border border-transparent hover:bg-slate-100/80 dark:hover:bg-slate-800/80 hc-dark:hover:bg-zinc-900 hc-light:hover:bg-slate-100 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isActiveCat
                                ? `${cat.iconAccentClass} hc-light:text-white`
                                : 'text-slate-400 dark:text-slate-500 hc-dark:text-zinc-300 hc-light:text-black'
                            }`}
                          />
                          <span className="truncate">{cat.title}</span>
                        </span>
                        {hasSubmenus && (
                          <span className="text-slate-400 dark:text-slate-500 hc-light:text-current shrink-0">
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </span>
                        )}
                      </button>

                      {/* Vertical Nested Submenu Items */}
                      {hasSubmenus && isExpanded && (
                        <div className="ml-5 pl-3 border-l border-slate-200 dark:border-slate-800 hc-dark:border-white/50 hc-light:border-black space-y-0.5 py-0.5">
                          {cat.submenus.map((sub) => {
                            const isSubActive =
                              isActiveCat && activeSubmenuMeta.id === sub.id;
                            return (
                              <button
                                key={sub.id}
                                type="button"
                                onClick={() => handleSelectSubmenu(cat.id, sub.id)}
                                className={`w-full flex items-center justify-between gap-2 px-2.5 min-h-[36px] rounded-lg text-left text-xs transition cursor-pointer ${
                                  isSubActive
                                    ? 'bg-indigo-50/90 dark:bg-indigo-950/70 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-300 hc-amber:text-black hc-light:bg-black hc-light:text-white text-indigo-700 dark:text-indigo-300 font-semibold'
                                    : 'text-slate-600 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black hover:bg-slate-100/80 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white font-medium'
                                }`}
                              >
                                <span className="truncate">{sub.title}</span>
                                {isSubActive && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 dark:bg-indigo-400 hc-dark:bg-black hc-light:bg-white shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </nav>
    </div>
  );

  // Subtle vertical clamped offset percentages for live A4 sheet preview
  const previewShiftX = Math.max(-24, Math.min(24, settings.globalPrinterOffsetX * 2.2));
  const previewShiftY = Math.max(-24, Math.min(24, settings.globalPrinterOffsetY * 2.2));

  return (
    <div className="w-full max-w-6xl mx-auto pb-10 space-y-5">
      {/* Clean SaaS Top Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200/90 dark:border-slate-800 hc-dark:border-white/70 hc-light:border-black">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 dark:bg-indigo-600 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-300 hc-amber:text-black hc-light:bg-black text-white shrink-0 mt-0.5">
            {isAdmin ? <SettingsIcon className="w-5 h-5" /> : <Shield className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-light:text-black flex-wrap">
              <span>Settings</span>
              <span aria-hidden="true">/</span>
              <span className="text-slate-700 dark:text-slate-200 hc-dark:text-white hc-light:text-black">{activeCategoryMeta.title}</span>
              {activeCategoryMeta.submenus.length > 1 && (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="text-indigo-700 dark:text-indigo-400 hc-dark:text-amber-300 hc-light:text-blue-800 font-semibold">{activeSubmenuMeta.title}</span>
                </>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white hc-light:text-black tracking-tight mt-0.5">
              {isAdmin ? 'Workspace Settings' : 'Account & Privacy Settings'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
              {isAdmin
                ? 'Manage claim defaults, formatting, calendar rules, screen appearance, and backups.'
                : 'Manage display theme, accessibility contrast, personal access protection, and exports.'}
            </p>
          </div>
        </div>

        {/* Contextual Save / Discard Controls */}
        {isAdmin && isFormSettingsCategory && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-start sm:self-end">
            {hasUnsavedSettings && (
              <>
                <span className="text-xs font-medium text-amber-700 dark:text-amber-400 hidden sm:inline">
                  Unsaved changes
                </span>
                <button
                  type="button"
                  onClick={handleDiscardSettings}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Discard</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => handleSave()}
              className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 hc-dark:bg-white hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Changes</span>
            </button>
          </div>
        )}

        {isSuperAdmin && activeCategoryMeta.id === 'animations' && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-start sm:self-end">
            {hasUnsavedAnimations && (
              <>
                <span className="text-xs font-medium text-amber-700 dark:text-amber-400 hidden sm:inline">
                  Live preview active
                </span>
                <button
                  type="button"
                  onClick={handleDiscardAnimations}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Discard</span>
                </button>
              </>
            )}
            <button
              type="button"
              disabled={isSavingAnimations}
              onClick={handleSaveAnimations}
              className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 hc-dark:bg-white hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingAnimations ? 'Publishing...' : 'Save & Publish'}</span>
            </button>
          </div>
        )}
      </header>

      {saveSuccess && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center gap-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 animate-fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Settings saved and synchronized across your workspace.</span>
        </div>
      )}

      {/* Mobile & Tablet Vertical Accordion Navigation (Zero Horizontal Tabs) */}
      <div className="lg:hidden rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 hc-dark:bg-black hc-light:bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setIsMobileMenuOpen((prev) => !prev)}
          aria-expanded={isMobileMenuOpen}
          className="w-full px-4 min-h-[48px] flex items-center justify-between gap-3 bg-white dark:bg-slate-900 hc-dark:bg-black hc-light:bg-white text-left cursor-pointer"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <ActiveIcon className={`w-4 h-4 shrink-0 ${activeCategoryMeta.iconAccentClass}`} />
            <span className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black truncate">
              {activeCategoryMeta.title}
              {activeCategoryMeta.submenus.length > 1 ? ` · ${activeSubmenuMeta.title}` : ''}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black shrink-0">
            <span>{isMobileMenuOpen ? 'Hide menu' : 'Browse menu'}</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform ${isMobileMenuOpen ? 'rotate-180' : ''}`}
            />
          </span>
        </button>

        {isMobileMenuOpen && (
          <div className="p-3 border-t border-slate-200/80 dark:border-slate-800 animate-fade-in">
            {renderVerticalNavTree()}
          </div>
        )}
      </div>

      {/* Desktop Two-Pane Vertical Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[264px_minmax(0,1fr)] gap-5 lg:gap-8 items-start">
        {/* Left Vertical Main Menu + Submenu Rail */}
        <aside className="hidden lg:block sticky top-20 space-y-5">
          {renderVerticalNavTree()}

          {activeCategoryMeta.metaText && (
            <div className="px-3 pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-1">
              <div className="text-xs font-medium text-slate-400 dark:text-slate-500 hc-dark:text-zinc-300 hc-light:text-black">Current preset</div>
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300 hc-dark:text-white hc-light:text-black tabular-nums leading-snug">
                {activeCategoryMeta.metaText}
              </div>
            </div>
          )}
        </aside>

        {/* Right-Hand Modern Submenu Configuration Canvas */}
        <main className="min-w-0">
          <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white border border-slate-200/90 dark:border-slate-800 hc-dark:border-white hc-light:border-black shadow-2xs overflow-hidden">
            {/* Active Submenu Header */}
            <div className="px-4 py-3.5 sm:px-6 sm:py-5 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/60 hc-light:border-black flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-50 dark:bg-slate-800 hc-dark:bg-zinc-900 hc-light:bg-slate-100 border border-slate-200/80 dark:border-slate-700 shrink-0 mt-0.5">
                  <ActiveIcon className={`w-4 h-4 ${activeCategoryMeta.iconAccentClass}`} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white hc-light:text-black tracking-tight">
                    {activeCategoryMeta.submenus.length > 1
                      ? activeSubmenuMeta.title
                      : activeCategoryMeta.title}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5 leading-relaxed">
                    {activeCategoryMeta.submenus.length > 1
                      ? activeSubmenuMeta.description
                      : activeCategoryMeta.description}
                  </p>
                </div>
              </div>

              {activeCategoryMeta.submenus.length > 1 && (
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black tabular-nums shrink-0">
                  Section {activeSubIndex + 1} of {activeCategoryMeta.submenus.length}
                </div>
              )}
            </div>

            {/* ================= APPEARANCE & THEME SUBMENUS (ALL USERS) ================= */}
            {activeSubmenuMeta.id === 'appearance_mode' && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="p-5 sm:p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
                        Interface Theme Mode
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                        Select automatic OS matching, daylight, dark mode, or high-contrast accessibility mode.
                      </p>
                    </div>
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300 hc-dark:text-amber-300 hc-light:text-black tabular-nums shrink-0">
                      Active:{' '}
                      {resolvedTheme === 'hc-dark'
                        ? 'High Contrast Obsidian'
                        : resolvedTheme === 'hc-light'
                        ? 'High Contrast Chalk'
                        : resolvedTheme === 'hc-amber'
                        ? 'High Contrast Amber'
                        : resolvedTheme === 'dark'
                        ? 'Dark'
                        : 'Light'}
                    </span>
                  </div>

                  <div
                    role="radiogroup"
                    aria-label="Color theme mode"
                    className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                  >
                    {(
                      [
                        {
                          id: 'light' as ThemeMode,
                          label: 'Light Mode',
                          subtitle: 'Default crisp daylight workspace',
                          desc: 'Neutral off-white canvas with high-clarity slate typography.',
                          icon: Sun,
                          preview: (
                            <div className="h-16 rounded-lg overflow-hidden border border-[#e2e8f0] bg-[#f8fafc] p-2.5 flex flex-col justify-between">
                              <div className="flex items-center justify-between">
                                <div className="h-1.5 w-12 rounded bg-[#94a3b8]" />
                                <div className="h-2 w-2 rounded-full bg-[#4f46e5]" />
                              </div>
                              <div className="h-7 rounded bg-white border border-[#e2e8f0] px-2 flex items-center justify-between">
                                <div className="h-1.5 w-16 rounded bg-[#cbd5e1]" />
                                <div className="h-3 w-8 rounded bg-[#0f172a]" />
                              </div>
                            </div>
                          ),
                        },
                        {
                          id: 'system' as ThemeMode,
                          label: 'System Defined',
                          subtitle: `Syncs with device (${systemPrefersDark ? 'Dark' : 'Light'} active)`,
                          desc: 'Automatically switches between Light and Dark to follow OS settings.',
                          icon: Monitor,
                          preview: (
                            <div className="h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 grid grid-cols-2">
                              <div className="bg-[#f8fafc] p-2 flex flex-col justify-between">
                                <div className="h-1.5 w-8 rounded bg-[#cbd5e1]" />
                                <div className="space-y-1">
                                  <div className="h-2 w-full rounded bg-white border border-[#e2e8f0]" />
                                  <div className="h-1.5 w-6 rounded bg-[#4f46e5]" />
                                </div>
                              </div>
                              <div className="bg-[#0b0f16] p-2 flex flex-col justify-between">
                                <div className="h-1.5 w-8 rounded bg-[#3d4b63]" />
                                <div className="space-y-1">
                                  <div className="h-2 w-full rounded bg-[#121822] border border-[#2a3548]" />
                                  <div className="h-1.5 w-6 rounded bg-[#8b9bfa]" />
                                </div>
                              </div>
                            </div>
                          ),
                        },
                        {
                          id: 'dark' as ThemeMode,
                          label: 'Dark Mode',
                          subtitle: 'Low-glare obsidian & indigo',
                          desc: 'Calibrated graphite surfaces with balanced contrast for effortless reading.',
                          icon: Moon,
                          preview: (
                            <div className="h-16 rounded-lg overflow-hidden border border-[#2a3548] bg-[#0b0f16] p-2.5 flex flex-col justify-between">
                              <div className="flex items-center justify-between">
                                <div className="h-1.5 w-12 rounded bg-[#7c8aa3]" />
                                <div className="h-2 w-2 rounded-full bg-[#8b9bfa]" />
                              </div>
                              <div className="h-7 rounded bg-[#121822] border border-[#2a3548] px-2 flex items-center justify-between">
                                <div className="h-1.5 w-16 rounded bg-[#9aa7be]" />
                                <div className="h-3 w-8 rounded bg-[#4f5fe2]" />
                              </div>
                            </div>
                          ),
                        },
                        {
                          id: 'high-contrast' as ThemeMode,
                          label: 'Custom High Contrast',
                          subtitle: 'WCAG AAA accessibility preset',
                          desc: 'Maximum legibility with crisp borders, bold focus rings & custom palettes.',
                          icon: Contrast,
                          preview: (
                            <div className="h-16 rounded-lg overflow-hidden border-2 border-white bg-black p-2.5 flex flex-col justify-between">
                              <div className="flex items-center justify-between">
                                <div className="h-1.5 w-14 rounded bg-white" />
                                <div className="h-2 w-2 rounded-full bg-amber-300" />
                              </div>
                              <div className="h-7 rounded bg-black border-2 border-amber-300 px-2 flex items-center justify-between">
                                <div className="h-1.5 w-16 rounded bg-white" />
                                <div className="h-3 w-8 rounded bg-amber-300" />
                              </div>
                            </div>
                          ),
                        },
                      ] as const
                    ).map((card) => {
                      const CardIcon = card.icon;
                      const isSelected = themePreferences.mode === card.id;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => updateThemePreferences({ mode: card.id })}
                          className={`text-left p-3.5 rounded-xl border transition cursor-pointer flex flex-col gap-3 ${
                            isSelected
                              ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/40 hc-dark:border-amber-300 hc-dark:bg-zinc-900 hc-light:border-black hc-light:bg-slate-100 ring-1 ring-indigo-600 hc-dark:ring-amber-300 hc-light:ring-black'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hc-dark:bg-black hc-light:bg-white hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          {card.preview}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white hc-light:text-black">
                                <CardIcon className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 hc-dark:text-amber-300 hc-light:text-black shrink-0" />
                                <span>{card.label}</span>
                              </span>
                              {isSelected && (
                                <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 hc-dark:text-amber-300 hc-light:text-black shrink-0" />
                              )}
                            </div>
                            <div className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300 hc-dark:text-amber-200 hc-light:text-blue-900">
                              {card.subtitle}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black leading-relaxed">
                              {card.desc}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Contrast Specimen Strip */}
                <div className="p-4 sm:p-6 space-y-3 bg-slate-50/60 dark:bg-slate-950/40 hc-dark:bg-zinc-950 hc-light:bg-slate-50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                        Live Accessibility Readability Specimen
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                        Preview how forms, action buttons, and tabular figures appear under your active selection.
                      </p>
                    </div>
                    {themePreferences.mode !== 'high-contrast' && (
                      <button
                        type="button"
                        onClick={() => handleSelectSubmenu(activeCategoryMeta.id, 'appearance_accessibility')}
                        className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
                      >
                        Customize High-Contrast &rarr;
                      </button>
                    )}
                  </div>

                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-light:bg-white border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-light:border-black flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-white hc-light:text-black">
                        {isOpUser ? 'Monthly Out of Pocket Claim Summary' : 'Monthly Overtime Claim Summary'}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 hc-dark:text-zinc-200 hc-light:text-black font-mono tabular-nums break-words">
                        Total Approved: 18.50 hrs &middot; Payable: Rs. 14,800.00
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateThemePreferences({ mode: 'high-contrast' })}
                        className="px-3 min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 hc-dark:text-white hc-light:text-black hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap"
                      >
                        {themePreferences.mode === 'high-contrast'
                          ? 'High-Contrast Active'
                          : 'Test High-Contrast'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectSubmenu(activeCategoryMeta.id, 'appearance_accessibility')
                        }
                        className="px-3.5 min-h-[38px] rounded-xl bg-slate-900 dark:bg-indigo-600 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                      >
                        Customize Options
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeSubmenuMeta.id === 'appearance_accessibility' && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                {themePreferences.mode !== 'high-contrast' && (
                  <div className="px-5 py-4 sm:px-6 bg-amber-50/70 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                      You are currently using{' '}
                      <span className="font-semibold capitalize">{themePreferences.mode}</span> mode.
                      Selecting a palette below or clicking Activate enables Custom High-Contrast mode immediately.
                    </div>
                    <button
                      type="button"
                      onClick={() => updateThemePreferences({ mode: 'high-contrast' })}
                      className="px-3.5 min-h-[38px] rounded-xl bg-slate-900 dark:bg-amber-400 dark:text-slate-950 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Activate High-Contrast
                    </button>
                  </div>
                )}

                {/* Custom High-Contrast Palette */}
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      High-Contrast Color Preset
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Choose the high-contrast foreground and background scheme tuned for your visual needs.
                    </p>
                  </div>
                  <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        {
                          id: 'hc-dark' as HighContrastVariant,
                          label: 'Obsidian Dark',
                          ratio: '21:1 AAA',
                          desc: 'Pure black & crisp white ink',
                          defaultAccent: '#FFD60A',
                          bgSwatch: '#000000',
                          fgSwatch: '#FFFFFF',
                        },
                        {
                          id: 'hc-light' as HighContrastVariant,
                          label: 'Chalk White',
                          ratio: '21:1 AAA',
                          desc: 'Pure white & jet black borders',
                          defaultAccent: '#0033CC',
                          bgSwatch: '#FFFFFF',
                          fgSwatch: '#000000',
                        },
                        {
                          id: 'hc-amber' as HighContrastVariant,
                          label: 'Night Amber',
                          ratio: '18:1 AAA',
                          desc: 'Black canvas & warm amber glare-free text',
                          defaultAccent: '#FFE066',
                          bgSwatch: '#000000',
                          fgSwatch: '#FFE066',
                        },
                      ] as const
                    ).map((variant) => {
                      const active =
                        themePreferences.mode === 'high-contrast' &&
                        themePreferences.highContrastVariant === variant.id;
                      return (
                        <button
                          key={variant.id}
                          type="button"
                          onClick={() =>
                            updateThemePreferences({
                              mode: 'high-contrast',
                              highContrastVariant: variant.id,
                              highContrastAccent: variant.defaultAccent,
                            })
                          }
                          className={`text-left p-3 rounded-xl border transition cursor-pointer space-y-2 ${
                            active
                              ? 'border-indigo-600 bg-indigo-50/50 dark:bg-zinc-900 hc-dark:border-amber-300 hc-light:border-black ring-1 ring-indigo-600 hc-dark:ring-amber-300 hc-light:ring-black'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hc-dark:bg-black hc-light:bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div
                              className="w-7 h-7 rounded-lg border border-slate-300 flex items-center justify-center text-[10px] font-bold"
                              style={{
                                backgroundColor: variant.bgSwatch,
                                color: variant.fgSwatch,
                              }}
                            >
                              Aa
                            </div>
                            {active && (
                              <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 hc-dark:text-amber-300 hc-light:text-black shrink-0" />
                            )}
                          </div>
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-white hc-light:text-black">
                              {variant.label}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 hc-dark:text-amber-200 hc-light:text-black">
                              {variant.ratio}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5 leading-snug">
                              {variant.desc}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Focus & Accent Color */}
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      Focus Ring &amp; Highlight Color
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Customize the keyboard focus outline and interactive highlight accent in high-contrast mode.
                    </p>
                  </div>
                  <div className="md:col-span-7 flex flex-wrap items-center gap-2">
                    {HIGH_CONTRAST_ACCENTS.map((swatch) => {
                      const isActive =
                        themePreferences.highContrastAccent.toUpperCase() === swatch.hex.toUpperCase();
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          title={swatch.label}
                          aria-label={`Select ${swatch.label} focus color`}
                          onClick={() =>
                            updateThemePreferences({
                              mode: 'high-contrast',
                              highContrastAccent: swatch.hex,
                            })
                          }
                          className={`w-9 h-9 rounded-xl border flex items-center justify-center transition cursor-pointer ${
                            isActive
                              ? 'border-slate-900 dark:border-white ring-2 ring-indigo-500 ring-offset-1'
                              : 'border-slate-300 dark:border-slate-700 hover:scale-105'
                          }`}
                          style={{ backgroundColor: swatch.hex }}
                        >
                          {isActive && (
                            <Check
                              className={`w-4 h-4 ${
                                swatch.hex === '#FFFFFF' ||
                                swatch.hex === '#FFD60A' ||
                                swatch.hex === '#FFE066' ||
                                swatch.hex === '#4ADE80'
                                  ? 'text-black'
                                  : 'text-white'
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}

                    <label className="inline-flex items-center gap-2 px-2.5 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200 cursor-pointer hover:border-slate-300">
                      <input
                        type="color"
                        aria-label="Custom high-contrast accent color"
                        value={themePreferences.highContrastAccent}
                        onChange={(e) =>
                          updateThemePreferences({
                            mode: 'high-contrast',
                            highContrastAccent: e.target.value,
                          })
                        }
                        className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                      />
                      <span className="font-mono text-xs tabular-nums">
                        {themePreferences.highContrastAccent.toUpperCase()}
                      </span>
                    </label>
                  </div>
                </div>

                {/* Border Emphasis */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      Container Border Emphasis
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Define clear 2px outlines around cards, inputs, and panels.
                    </p>
                  </div>
                  <div className="md:col-span-7 flex flex-wrap items-center gap-2">
                    {(
                      [
                        { id: 'standard', label: 'Standard (1px)' },
                        { id: 'strong', label: 'Bold Outlines (2px)' },
                      ] as const
                    ).map((opt) => {
                      const active = themePreferences.borderStrength === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updateThemePreferences({
                              mode: 'high-contrast',
                              borderStrength: opt.id,
                            })
                          }
                          className={`px-3.5 min-h-[40px] rounded-xl border text-xs font-semibold transition cursor-pointer ${
                            active
                              ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/60 hc-dark:bg-white hc-dark:text-black hc-light:bg-black hc-light:text-white text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Keyboard Focus Outline Thickness */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      Keyboard Focus Indicator
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Enhance visibility of the active focus ring while tabbing through forms.
                    </p>
                  </div>
                  <div className="md:col-span-7 flex flex-wrap items-center gap-2">
                    {(
                      [
                        { id: 'standard', label: 'Standard (2px)' },
                        { id: 'thick', label: 'Enhanced (3px)' },
                      ] as const
                    ).map((opt) => {
                      const active = themePreferences.focusRingStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updateThemePreferences({
                              mode: 'high-contrast',
                              focusRingStyle: opt.id,
                            })
                          }
                          className={`px-3.5 min-h-[40px] rounded-xl border text-xs font-semibold transition cursor-pointer ${
                            active
                              ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/60 hc-dark:bg-white hc-dark:text-black hc-light:bg-black hc-light:text-white text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Solid Surfaces (Reduce Transparency) */}
                <div className="px-4 sm:px-6 py-4 flex items-center justify-between gap-3 sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      Solid Surfaces (Reduce Transparency)
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Removes frosted glass and translucent blurs over modals and navigation drawers.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={themePreferences.reduceTransparency}
                    aria-label="Reduce surface transparency"
                    onClick={() =>
                      updateThemePreferences({
                        mode: 'high-contrast',
                        reduceTransparency: !themePreferences.reduceTransparency,
                      })
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-hidden ${
                      themePreferences.reduceTransparency
                        ? 'bg-indigo-600 hc-dark:bg-amber-300 hc-light:bg-black'
                        : 'bg-slate-200 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white hc-dark:bg-black shadow-2xs transition ${
                        themePreferences.reduceTransparency ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Underline Interactive Links */}
                <div className="px-4 sm:px-6 py-4 flex items-center justify-between gap-3 sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      Underline Interactive Navigation &amp; Links
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Adds persistent underlines to links and nav controls so interactive targets never rely on color alone.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={themePreferences.underlineLinks}
                    aria-label="Underline interactive navigation and links"
                    onClick={() =>
                      updateThemePreferences({
                        mode: 'high-contrast',
                        underlineLinks: !themePreferences.underlineLinks,
                      })
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-hidden ${
                      themePreferences.underlineLinks
                        ? 'bg-indigo-600 hc-dark:bg-amber-300 hc-light:bg-black'
                        : 'bg-slate-200 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white hc-dark:bg-black shadow-2xs transition ${
                        themePreferences.underlineLinks ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Reset Footer */}
                <div className="px-5 py-4 sm:px-6 bg-slate-50/60 dark:bg-slate-950/40 hc-dark:bg-zinc-950 hc-light:bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                    Theme preferences save automatically to your browser and account profile.
                  </span>
                  <button
                    type="button"
                    onClick={resetThemePreferences}
                    className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset to Default (Light)</span>
                  </button>
                </div>
              </div>
            )}

            {/* ================= STANDARD USER SUBMENUS ================= */}
            {!isAdmin && activeSubmenuMeta.id === 'protection_policy' && (
              <div className="p-5 sm:p-6 space-y-5 animate-fade-in">
                <div className="p-4 sm:p-5 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/30 hc-dark:bg-black hc-light:bg-white border border-emerald-200/80 dark:border-emerald-800/60 flex items-start gap-3.5">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
                      Strict Personal Access Isolation
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 hc-dark:text-zinc-200 hc-light:text-black leading-relaxed">
                      In compliance with corporate data protection standards, all timesheet
                      submissions and {isOpUser ? 'out of pocket' : 'overtime'} calculations are strictly private to your account.
                      Regular staff members cannot access, view, or search other employees&apos;
                      claims or records.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-800/60 hc-dark:bg-black hc-light:bg-white border border-slate-200/80 dark:border-slate-700 space-y-1">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 hc-light:text-black">Private Claim Scope</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black leading-relaxed">
                      Queries and exports are scoped directly to your verified account ID and PF
                      number.
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-800/60 hc-dark:bg-black hc-light:bg-white border border-slate-200/80 dark:border-slate-700 space-y-1">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 hc-light:text-black">Audit Logged Access</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black leading-relaxed">
                      Personal exports and credential updates are securely logged for account
                      protection.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {!isAdmin && activeSubmenuMeta.id === 'protection_profile' && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">Staff Name</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">Registered account display name</div>
                  </div>
                  <div className="md:col-span-7 text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
                    {getCallingName(userProfile, 'Staff Member')}
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      PF Number (Username)
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">Unique staff login identifier</div>
                  </div>
                  <div className="md:col-span-7 text-sm font-semibold text-indigo-700 dark:text-indigo-300 hc-dark:text-amber-300 hc-light:text-blue-900 font-mono tabular-nums">
                    {userProfile?.employeeNumber || userProfile?.pfNumber || 'PF Number'}
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      Designation &amp; Department
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">Assigned operational unit</div>
                  </div>
                  <div className="md:col-span-7 text-sm font-medium text-slate-700 dark:text-slate-200 hc-light:text-black">
                    {formatUserDesignationDisplay(userProfile, roleRates, 'Staff Member')} &middot;{' '}
                    {userProfile?.department || 'Operations'}
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">Branch / Office</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">Primary reporting branch</div>
                  </div>
                  <div className="md:col-span-7 text-sm font-medium text-slate-700 dark:text-slate-200 hc-light:text-black">
                    {userProfile?.branch || 'Head Office'}
                  </div>
                </div>
              </div>
            )}

            {!isAdmin && activeSubmenuMeta.id === 'security_password' && (
              <div className="p-5 sm:p-6 animate-fade-in">
                <div className="p-5 rounded-xl bg-slate-50/80 dark:bg-slate-800/60 hc-dark:bg-black hc-light:bg-white border border-slate-200/80 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 max-w-lg">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
                      Personal Password Management
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black leading-relaxed">
                      Update your personal sign-in password at any time to keep your {isOpUser ? 'out of pocket' : 'overtime'} claim
                      submissions protected.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsPasswordModalOpen(true)}
                    className="inline-flex items-center justify-center gap-2 px-4 min-h-[42px] rounded-xl bg-slate-900 dark:bg-indigo-600 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Change Password</span>
                  </button>
                </div>
              </div>
            )}

            {!isAdmin && activeSubmenuMeta.id === 'export_archive' && (
              <div className="p-5 sm:p-6 space-y-4 animate-fade-in">
                <div className="p-5 rounded-xl bg-slate-50/80 dark:bg-slate-800/60 hc-dark:bg-black hc-light:bg-white border border-slate-200/80 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 max-w-lg">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
                      Export My Personal Claims Archive
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black leading-relaxed">
                      Downloads a JSON archive containing exclusively your personal profile and
                      {isOpUser ? 'out of pocket' : 'overtime'} claims created by {getCallingName(userProfile, 'you')}. No other
                      staff records are included.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportMyPersonalData}
                    className="inline-flex items-center justify-center gap-2 px-4 min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export My Data</span>
                  </button>
                </div>

                {personalBackupStatus && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>{personalBackupStatus}</span>
                  </div>
                )}
              </div>
            )}

            {/* ================= LEAVE BALANCE (ALL USERS) ================= */}
            {activeSubmenuMeta.id === 'leaves_balance' && (
              <div className="p-5 sm:p-6 space-y-5 animate-fade-in">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
                      Annual Leave Entitlement &amp; Balance ({leaveBalanceYear})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Calculated live from your submitted and saved timesheet claims for {leaveBalanceYear}.
                      {isCarryOverLeaveRole && (
                        <>
                          {' '}
                          <span className="font-semibold text-indigo-700 dark:text-indigo-300 hc-dark:text-amber-300 hc-light:text-black">
                            No Jan 1 reset — balance carries over across years until role changes.
                          </span>
                        </>
                      )}
                      {isLeaveResetActiveForYear && leaveResetOptions.resetDate && (
                        <>
                          {' '}
                          Balance reset on{' '}
                          <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 hc-light:text-black">
                            {leaveResetOptions.resetDate}
                          </span>{' '}
                          due to role change (past leaves remain saved in history).
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="leaveBalanceYearSelect"
                      className="text-xs font-medium text-slate-600 dark:text-slate-300 hc-light:text-black shrink-0"
                    >
                      Year
                    </label>
                    <div className="w-[100px] shrink-0">
                      <ModernSelect
                        id="leaveBalanceYearSelect"
                        size="xs"
                        ariaLabel="Leave Balance Year"
                        modalTitle="Select Leave Balance Year"
                        icon={<CalendarIcon className="w-3.5 h-3.5" />}
                        searchable={false}
                        value={String(leaveBalanceYear)}
                        onChange={(val) => setLeaveBalanceYear(Number(val))}
                        triggerClassName="rounded-xl font-semibold tabular-nums"
                        options={Array.from({ length: 5 }, (_, idx) => new Date().getFullYear() - 2 + idx).map((yr) => ({
                          value: String(yr),
                          label: String(yr),
                        }))}
                      />
                    </div>
                  </div>
                </div>

                {/* Overall Quick KPIs */}
                {(() => {
                  const limitedItems = myLeaveBalances.filter((b) => !b.isUnlimited);
                  const totalQuota = Math.round(limitedItems.reduce((acc, b) => acc + (b.totalAllowed || 0), 0) * 100) / 100;
                  const totalUsedAll = Math.round(myLeaveBalances.reduce((acc, b) => acc + b.used, 0) * 100) / 100;
                  const totalBalance = Math.round(
                    limitedItems.reduce((acc, b) => acc + Math.max(0, b.balance ?? 0), 0) * 100
                  ) / 100;
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-4 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 hc-dark:bg-black hc-light:bg-white">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-light:text-black">
                          Total Quota (Capped)
                        </div>
                        <div className="mt-1 text-xl font-bold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                          {totalQuota} <span className="text-xs font-medium text-slate-500 dark:text-slate-400">days</span>
                        </div>
                      </div>
                      <div className="p-4 rounded-xl border border-rose-200/80 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/30 hc-dark:bg-black hc-light:bg-white">
                        <div className="text-[11px] font-medium text-rose-700 dark:text-rose-300 hc-dark:text-amber-300 hc-light:text-black">
                          Used Leaves ({leaveBalanceYear})
                        </div>
                        <div className="mt-1 text-xl font-bold text-rose-700 dark:text-rose-300 hc-dark:text-amber-300 hc-light:text-black tabular-nums">
                          {totalUsedAll} <span className="text-xs font-medium opacity-80">days</span>
                        </div>
                      </div>
                      <div className="p-4 rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/30 hc-dark:bg-black hc-light:bg-white">
                        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hc-dark:text-amber-300 hc-light:text-black">
                          Remaining Balance (Capped)
                        </div>
                        <div className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-300 hc-dark:text-amber-300 hc-light:text-black tabular-nums">
                          {totalBalance} <span className="text-xs font-medium opacity-80">days</span>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Monthly Late Attendance & Early Departure Combined Quota Card */}
                <div className="p-4 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 hc-dark:bg-black hc-light:bg-white space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white hc-light:text-black">
                        Monthly Late Attendance &amp; Early Departure Allocation
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Combined monthly cap across Late Arrival (08:16–08:30 AM) and Early Departure (03:16–04:44 PM)
                      </p>
                    </div>
                    <div className="w-full sm:w-[172px] shrink-0">
                      <ModernSelect
                        size="xs"
                        ariaLabel="Late & Early Departure Month"
                        modalTitle="Select Month"
                        icon={<CalendarDays className="w-3.5 h-3.5" />}
                        searchable={false}
                        value={String(lateEarlyMonthIdx)}
                        onChange={(val) => setLateEarlyMonthIdx(Number(val))}
                        options={MONTH_NAMES.map((mName, idx) => ({
                          value: String(idx),
                          label: `${mName} ${leaveBalanceYear}`,
                        }))}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 min-[340px]:grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 block">
                        Monthly Cap (Both Combined)
                      </span>
                      <span className="mt-0.5 font-bold text-sm text-slate-900 dark:text-white block">
                        {myMonthlyLateEarly.isUnlimited
                          ? 'Unlimited'
                          : `${String(myMonthlyLateEarly.maxAllowed ?? 3).padStart(2, '0')} Total`}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 block">
                        Late Arrivals Used
                      </span>
                      <span className="mt-0.5 font-bold text-sm text-rose-700 dark:text-rose-300 block">
                        {String(myMonthlyLateEarly.lateCount).padStart(2, '0')}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 block">
                        Early Departures Used
                      </span>
                      <span className="mt-0.5 font-bold text-sm text-rose-700 dark:text-rose-300 block">
                        {String(myMonthlyLateEarly.earlyDepCount).padStart(2, '0')}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 block">
                        Remaining ({MONTH_NAMES[lateEarlyMonthIdx]})
                      </span>
                      <span
                        className={`mt-0.5 font-bold text-sm block ${
                          myMonthlyLateEarly.isUnlimited
                            ? 'text-indigo-700 dark:text-indigo-300'
                            : (myMonthlyLateEarly.remaining ?? 0) === 0
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {myMonthlyLateEarly.isUnlimited
                          ? 'Unlimited'
                          : myMonthlyLateEarly.isExceeded
                          ? `00 Left (${myMonthlyLateEarly.combinedUsed} Used · ${myMonthlyLateEarly.excessCount} Half Day)`
                          : `${String(myMonthlyLateEarly.remaining ?? 0).padStart(2, '0')} Left (${myMonthlyLateEarly.combinedUsed} Used)`}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Per-Category Leave Breakdown */}
                {myLeaveBalances.length === 0 ? (
                  <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
                    No leave categories have been configured yet.
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900 hc-dark:bg-black hc-light:bg-white">
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[460px] text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60 hc-dark:bg-zinc-950 hc-light:bg-slate-100 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                            <th className="py-3 px-4">Leave Category (A&ndash;Z)</th>
                            <th className="py-3 px-4 text-right">Total Allowed</th>
                            <th className="py-3 px-4 text-right">Used</th>
                            <th className="py-3 px-4 text-right">Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                          {myLeaveBalances.map((item) => {
                            const catMeta = leaveCategories.find((c) => c.id === item.categoryId);
                            const safeBalance = item.balance === null ? null : Math.max(0, item.balance);
                            const isEmpty = !item.isUnlimited && safeBalance !== null && safeBalance <= 0;
                            const isLow =
                              !item.isUnlimited && safeBalance !== null && safeBalance > 0 && safeBalance <= 2;
                            const pct =
                              !item.isUnlimited && item.totalAllowed && item.totalAllowed > 0
                                ? Math.min(100, Math.round((item.used / item.totalAllowed) * 100))
                                : 0;
                            return (
                              <tr key={item.categoryId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                <td className="py-3.5 px-4">
                                  <div className="font-semibold text-slate-900 dark:text-white hc-light:text-black flex items-center gap-2 flex-wrap">
                                    <span>{item.categoryName}</span>
                                    {item.isRoleCustom && (
                                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70">
                                        Role Custom
                                      </span>
                                    )}
                                  </div>
                                  {catMeta?.description && (
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 mt-0.5">
                                      {catMeta.description}
                                    </div>
                                  )}
                                  {!item.isUnlimited && item.totalAllowed !== null && item.totalAllowed > 0 && (
                                    <div className="mt-1.5 w-full max-w-[180px] h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                      <div
                                        className={`h-full rounded-full transition-all ${
                                          isEmpty
                                            ? 'bg-slate-400'
                                            : isLow
                                            ? 'bg-amber-500'
                                            : 'bg-emerald-500'
                                        }`}
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  )}
                                </td>
                                <td className="py-3.5 px-4 text-right font-semibold text-slate-700 dark:text-slate-200 hc-light:text-black tabular-nums">
                                  {item.isUnlimited ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold">
                                      Unlimited
                                    </span>
                                  ) : (
                                    `${item.totalAllowed} Days`
                                  )}
                                </td>
                                <td className="py-3.5 px-4 text-right font-semibold text-rose-700 dark:text-rose-300 tabular-nums">
                                  {item.used} Days
                                </td>
                                <td className="py-3.5 px-4 text-right font-bold tabular-nums">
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
                                      {safeBalance} Days
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ================= ADMIN SUBMENU: LEAVE CATEGORIES CRUD ================= */}
            {isAdmin && activeSubmenuMeta.id === 'leaves_categories' && (
              <div className="p-5 sm:p-6 space-y-6 animate-fade-in">
                {leaveCatFeedback && (
                  <div
                    className={`p-3.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
                      leaveCatFeedback.type === 'success'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                        : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                    }`}
                  >
                    {leaveCatFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{leaveCatFeedback.text}</span>
                  </div>
                )}

                {/* Assign / Edit Form */}
                <form
                  onSubmit={handleSaveLeaveCategory}
                  className="p-4 sm:p-5 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 hc-dark:bg-black hc-light:bg-white space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
                        {editingLeaveId ? 'Edit Leave Category' : 'Assign New Leave Category'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 mt-0.5">
                        Configure annual leave allowances or mark a category as Unlimited for staff claims.
                      </p>
                    </div>
                    {editingLeaveId && (
                      <button
                        type="button"
                        onClick={resetLeaveForm}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Cancel Edit</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
                    <div className="md:col-span-4">
                      <label
                        htmlFor="leaveCatNameInput"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Category Name *
                      </label>
                      <input
                        id="leaveCatNameInput"
                        type="text"
                        required
                        maxLength={60}
                        placeholder="e.g. Annual Leave, Duty Leave"
                        value={leaveCatName}
                        onChange={(e) => setLeaveCatName(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="md:col-span-3">
                      <label
                        htmlFor="leaveCatShortInput"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Short Label
                      </label>
                      <input
                        id="leaveCatShortInput"
                        type="text"
                        maxLength={30}
                        placeholder="e.g. Annual"
                        value={leaveCatShortName}
                        onChange={(e) => setLeaveCatShortName(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="md:col-span-3">
                      <label
                        htmlFor="leaveCatLimitInput"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Amount of Leaves / Year
                      </label>
                      <input
                        id="leaveCatLimitInput"
                        type="number"
                        min={0}
                        max={366}
                        disabled={leaveCatUnlimited}
                        value={leaveCatUnlimited ? '' : leaveCatLimit}
                        placeholder={leaveCatUnlimited ? 'Unlimited' : '14'}
                        onChange={(e) => setLeaveCatLimit(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:bg-slate-100 dark:disabled:bg-slate-800/70 disabled:text-slate-400 text-xs font-semibold text-slate-900 dark:text-white tabular-nums outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="md:col-span-2 flex items-center h-[38px]">
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={leaveCatUnlimited}
                          onChange={(e) => setLeaveCatUnlimited(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          Unlimited
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                    <div className="flex-1">
                      <label
                        htmlFor="leaveCatDescInput"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Description (Optional)
                      </label>
                      <input
                        id="leaveCatDescInput"
                        type="text"
                        maxLength={160}
                        placeholder="Brief note explaining eligibility or approval criteria"
                        value={leaveCatDescription}
                        onChange={(e) => setLeaveCatDescription(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSavingLeaveCat}
                      className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-60"
                    >
                      {editingLeaveId ? (
                        <>
                          <Save className="w-3.5 h-3.5" />
                          <span>{isSavingLeaveCat ? 'Saving...' : 'Update Category'}</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          <span>{isSavingLeaveCat ? 'Adding...' : 'Assign Category'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>

                {/* Existing Categories List */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Configured Leave Categories ({leaveCategories.length})
                    </h4>
                  </div>

                  {leaveCategories.length === 0 ? (
                    <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
                      No leave categories configured. Use the form above to add one.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 hc-dark:bg-black hc-light:bg-white overflow-hidden">
                      {leaveCategories.map((cat) => {
                        const isUnlimited = cat.isUnlimited || cat.annualLimit === null;
                        const isBeingEdited = editingLeaveId === cat.id;
                        return (
                          <div
                            key={cat.id}
                            className={`px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                              isBeingEdited ? 'bg-indigo-50/50 dark:bg-indigo-950/30' : ''
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-bold text-slate-900 dark:text-white hc-light:text-black">
                                  {cat.name}
                                </span>
                                {cat.shortName && cat.shortName !== cat.name && (
                                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                    {cat.shortName}
                                  </span>
                                )}
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                                    isUnlimited
                                      ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                                      : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {isUnlimited ? 'Unlimited' : `${cat.annualLimit ?? 0} Days / Year`}
                                </span>
                              </div>
                              {cat.description && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                  {cat.description}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleStartEditLeaveCategory(cat)}
                                className="inline-flex items-center gap-1 px-3 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setLeaveCatToDelete(cat)}
                                className="inline-flex items-center gap-1 px-3 min-h-[34px] rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-xs font-semibold text-rose-700 dark:text-rose-300 transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Super Admin Monthly Allocation: Late Attendance & Early Departure */}
                <form
                  onSubmit={handleSaveAttendancePolicy}
                  className="p-4 sm:p-5 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 hc-dark:bg-black hc-light:bg-white space-y-4"
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
                          Late Attendance &amp; Early Departure &mdash; Monthly Allocation
                        </h3>
                        {!isSuperAdmin && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                            <Lock className="w-3 h-3" />
                            <span>Super Admin Only</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 mt-0.5">
                        Monthly combined maximum for Late Arrival (08:16&ndash;08:30 AM) + Early Departure (03:16&ndash;04:44 PM). Both summed together count toward this limit per calendar month (not per type). Occurrences above this limit automatically apply a Half Day (&minus;0.5 day leave deduction).
                      </p>
                    </div>
                  </div>

                  {attPolicyFeedback && (
                    <div
                      className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
                        attPolicyFeedback.type === 'success'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                          : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      {attPolicyFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{attPolicyFeedback.text}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-end">
                    <div className="sm:col-span-5">
                      <label
                        htmlFor="lateEarlyMaxInput"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Combined Monthly Limit (Late + Early Dep. Sum)
                      </label>
                      <input
                        id="lateEarlyMaxInput"
                        type="number"
                        min={0}
                        max={31}
                        disabled={!isSuperAdmin || policyUnlimitedInput}
                        value={policyUnlimitedInput ? '' : policyMaxInput}
                        placeholder={policyUnlimitedInput ? 'Unlimited' : '3'}
                        onChange={(e) => setPolicyMaxInput(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:bg-slate-100 dark:disabled:bg-slate-800/70 disabled:text-slate-400 text-xs font-bold text-slate-900 dark:text-white tabular-nums outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="sm:col-span-3 flex items-center h-[38px]">
                      <label
                        className={`inline-flex items-center gap-2 select-none ${
                          isSuperAdmin ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!isSuperAdmin}
                          checked={policyUnlimitedInput}
                          onChange={(e) => setPolicyUnlimitedInput(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer disabled:cursor-not-allowed"
                        />
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          Unlimited
                        </span>
                      </label>
                    </div>

                    <div className="sm:col-span-4 flex sm:justify-end">
                      {isSuperAdmin ? (
                        <button
                          type="submit"
                          disabled={isSavingAttPolicy}
                          className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-60 w-full sm:w-auto"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>{isSavingAttPolicy ? 'Saving...' : 'Save Monthly Limit'}</span>
                        </button>
                      ) : (
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Active limit:{' '}
                          <strong className="text-slate-800 dark:text-slate-200">
                            {attendancePolicy.isUnlimited
                              ? 'Unlimited'
                              : `${String(attendancePolicy.monthlyLateEarlyMaxTotal).padStart(2, '0')} / month`}
                          </strong>
                        </span>
                      )}
                    </div>
                  </div>
                </form>
              </div>
            )}

            {/* ================= ADMIN SUBMENU 1: FORM DEFAULTS ================= */}
            {isAdmin && activeSubmenuMeta.id === 'defaults_staff' && (
              <form onSubmit={handleSave} className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="defaultEmployeeId"
                      className="block text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black"
                    >
                      Default Claimant Employee
                    </label>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Pre-selected staff member when opening a new claim draft.
                    </p>
                  </div>
                  <div className="md:col-span-7">
                    <ModernSelect
                      id="defaultEmployeeId"
                      modalTitle="Default Claimant Employee"
                      ariaLabel="Default Claimant Employee"
                      placeholder="None (Choose per claim)"
                      searchable
                      searchPlaceholder="Search employee name or PF..."
                      value={settings.defaultEmployeeId || ''}
                      onChange={(val) =>
                        setSettings({ ...settings, defaultEmployeeId: val || undefined })
                      }
                      options={[
                        { value: '', label: 'None (Choose per claim)' },
                        ...employees.map((emp) => ({
                          value: emp.id,
                          label: emp.name,
                          code: emp.employeeNumber || undefined,
                          searchText: `${emp.name} ${emp.employeeNumber || ''}`,
                        })),
                      ]}
                    />
                  </div>
                </div>

                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Organization Unit &amp; Branch</span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Default department and branch header printed on generated {isOpUser ? 'out of pocket' : 'overtime'} forms.
                    </p>
                  </div>
                  <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 hc-light:text-black mb-1">
                        Department
                      </label>
                      <input
                        type="text"
                        value={settings.defaultDepartment}
                        onChange={(e) =>
                          setSettings({ ...settings, defaultDepartment: e.target.value })
                        }
                        className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-medium text-slate-800 dark:text-slate-100 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 hc-light:text-black mb-1">
                        Branch / Office
                      </label>
                      <input
                        type="text"
                        value={settings.defaultBranch}
                        onChange={(e) =>
                          setSettings({ ...settings, defaultBranch: e.target.value })
                        }
                        className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-medium text-slate-800 dark:text-slate-100 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                      />
                    </div>
                  </div>
                </div>

                <div className="px-4 sm:px-6 py-4 bg-slate-50/70 dark:bg-slate-950/40 hc-dark:bg-black hc-light:bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                    {hasUnsavedSettings ? 'Unsaved changes pending.' : 'All defaults saved.'}
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Defaults</span>
                  </button>
                </div>
              </form>
            )}

            {isAdmin && activeSubmenuMeta.id === 'defaults_template' && (
              <form onSubmit={handleSave} className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                {/* Interactive Font Specimen Cards */}
                <div className="px-5 py-5 sm:px-6 space-y-3">
                  <div className="flex items-center gap-2">
                    <Type className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                        Default PDF Font Family
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                        Choose how claim headers, duty reasons, and tables render inside PDFs.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {FONT_OPTIONS.map((font) => {
                      const selected = settings.defaultFont === font.id;
                      return (
                        <button
                          key={font.id}
                          type="button"
                          onClick={() => setSettings({ ...settings, defaultFont: font.id })}
                          className={`text-left p-4 rounded-xl border transition cursor-pointer flex flex-col justify-between gap-3 ${
                            selected
                              ? 'bg-indigo-50/60 dark:bg-indigo-950/40 hc-dark:bg-zinc-900 border-indigo-600 hc-dark:border-amber-300 hc-light:border-black ring-1 ring-indigo-600 hc-dark:ring-amber-300 hc-light:ring-black'
                              : 'bg-slate-50/50 dark:bg-slate-800/50 hc-dark:bg-black hc-light:bg-white border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={`text-lg font-bold text-slate-900 dark:text-white hc-light:text-black tabular-nums ${font.sampleClass}`}
                            >
                              Aa 02:30
                            </span>
                            {selected && (
                              <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 hc-dark:text-amber-300 hc-light:text-black shrink-0 mt-0.5" />
                            )}
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                              {font.label}{' '}
                              <span className="font-normal text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-light:text-black">&middot; {font.badge}</span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-1 leading-snug">
                              {font.desc}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Interactive Cloud Template Cards */}
                <div className="px-5 py-5 sm:px-6 space-y-3">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                      Default Form Template (Cloud)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Select the organization template loaded by default on new {isOpUser ? 'out of pocket' : 'overtime'} claims.
                    </p>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/90 dark:border-slate-700 rounded-xl overflow-hidden">
                    {templates.map((t) => {
                      const isSelected = settings.activeTemplateId === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setSettings({ ...settings, activeTemplateId: t.id });
                            if (t.id) setDefaultTemplateInFirestore(t.id).catch(console.error);
                          }}
                          className={`w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                            isSelected ? 'bg-indigo-50/50 dark:bg-indigo-950/40 hc-dark:bg-zinc-900' : 'bg-white dark:bg-slate-900 hc-dark:bg-black hover:bg-slate-50/80 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                                {t.name}
                              </span>
                              {t.isDefault && (
                                <span className="text-xs font-medium text-indigo-700 dark:text-indigo-300 hc-dark:text-amber-300 hc-light:text-blue-900">
                                  &middot; Organization Default
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                              Page calibration layout &middot; {t.fields?.length ?? 0} mapped fields
                            </div>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-indigo-600 border-indigo-600 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white'
                                : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="px-4 sm:px-6 py-4 bg-slate-50/70 dark:bg-slate-950/40 hc-dark:bg-black hc-light:bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                    {hasUnsavedSettings ? 'Unsaved changes pending.' : 'All defaults saved.'}
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Defaults</span>
                  </button>
                </div>
              </form>
            )}

            {isAdmin && activeSubmenuMeta.id === 'defaults_reasons' && (
              <form onSubmit={handleSave} className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      <Tag className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Weekdays (Mon - Fri)</span>
                    </label>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Pre-filled on standard working days when adding entries.
                    </p>
                  </div>
                  <div className="md:col-span-7">
                    <input
                      type="text"
                      value={settings.defaultWeekdayReason || ''}
                      onChange={(e) =>
                        setSettings({ ...settings, defaultWeekdayReason: e.target.value })
                      }
                      placeholder={isOpUser ? 'e.g. Regular Out of Pocket Duty' : 'e.g. Regular Overtime'}
                      className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-800 dark:text-slate-100 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                    />
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      Saturdays Reason
                    </label>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Applied automatically across all Saturday duty entries.
                    </p>
                  </div>
                  <div className="md:col-span-7">
                    <input
                      type="text"
                      value={settings.defaultSaturdayReason ?? 'Saturday Duty'}
                      onChange={(e) =>
                        setSettings({ ...settings, defaultSaturdayReason: e.target.value })
                      }
                      placeholder="e.g. Saturday Duty"
                      className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-800 dark:text-slate-100 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                    />
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      Holidays &amp; Sundays Reason
                    </label>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Leave blank to automatically insert the official Calendar holiday name.
                    </p>
                  </div>
                  <div className="md:col-span-7">
                    <input
                      type="text"
                      value={settings.defaultHolidayReason || ''}
                      onChange={(e) =>
                        setSettings({ ...settings, defaultHolidayReason: e.target.value })
                      }
                      placeholder="Leave blank to use official Holiday name"
                      className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-800 dark:text-slate-100 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                    />
                  </div>
                </div>

                <div className="px-4 sm:px-6 py-4 bg-slate-50/70 dark:bg-slate-950/40 hc-dark:bg-black hc-light:bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                    {hasUnsavedSettings ? 'Unsaved changes pending.' : 'All defaults saved.'}
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Defaults</span>
                  </button>
                </div>
              </form>
            )}

            {/* ================= ADMIN SUBMENU 2: FORMATTING & OUTPUT ================= */}
            {isAdmin && activeSubmenuMeta.id === 'formatting_time' && (
              <form onSubmit={handleSave} className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                {/* Interactive Time Format Cards */}
                <div className="px-5 py-5 sm:px-6 space-y-3">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">Time Input Format</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                        Select how In/Out timestamps appear on claim forms and generated PDFs.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(
                      [
                        {
                          id: '24h' as TimeFormat,
                          title: '24-Hour Military Format',
                          sample: '17:30 → 21:00',
                          desc: 'Compact 24-hour clock preferred for payroll and bank ledgers.',
                        },
                        {
                          id: '12h' as TimeFormat,
                          title: '12-Hour AM / PM Format',
                          sample: '5:30 PM → 9:00 PM',
                          desc: 'Traditional meridiem format with clear AM/PM indicators.',
                        },
                      ] as const
                    ).map((opt) => {
                      const selected = settings.timeFormat === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSettings({ ...settings, timeFormat: opt.id })}
                          className={`text-left p-4 rounded-xl border transition cursor-pointer space-y-2 ${
                            selected
                              ? 'bg-indigo-50/60 dark:bg-indigo-950/40 hc-dark:bg-zinc-900 border-indigo-600 hc-dark:border-amber-300 hc-light:border-black ring-1 ring-indigo-600 hc-dark:ring-amber-300 hc-light:ring-black'
                              : 'bg-slate-50/50 dark:bg-slate-800/50 hc-dark:bg-black hc-light:bg-white border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                              {opt.title}
                            </span>
                            {selected && <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 hc-dark:text-amber-300 hc-light:text-black shrink-0" />}
                          </div>
                          <div className="font-mono text-sm font-bold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                            {opt.sample}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black leading-snug">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Interactive Overtime Duration Display Cards */}
                <div className="px-5 py-5 sm:px-6 space-y-3">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                      {isOpUser ? 'Out of Pocket Duration Display' : 'Overtime Duration Display'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Choose how calculated {isOpUser ? 'out of pocket' : 'overtime'} hours are summarized across totals and PDFs.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(
                      [
                        {
                          id: 'hhmm' as OTDisplayFormat,
                          title: 'Hours & Minutes',
                          sample: '02:30 hrs',
                          desc: 'Displays exact clock minutes for clear daily auditing.',
                        },
                        {
                          id: 'decimal' as OTDisplayFormat,
                          title: 'Decimal Hours',
                          sample: '2.50 hrs',
                          desc: 'Converts minutes to base-100 fractions for quick multiplication.',
                        },
                      ] as const
                    ).map((opt) => {
                      const selected = settings.otDisplayFormat === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSettings({ ...settings, otDisplayFormat: opt.id })}
                          className={`text-left p-4 rounded-xl border transition cursor-pointer space-y-2 ${
                            selected
                              ? 'bg-indigo-50/60 dark:bg-indigo-950/40 hc-dark:bg-zinc-900 border-indigo-600 hc-dark:border-amber-300 hc-light:border-black ring-1 ring-indigo-600 hc-dark:ring-amber-300 hc-light:ring-black'
                              : 'bg-slate-50/50 dark:bg-slate-800/50 hc-dark:bg-black hc-light:bg-white border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                              {opt.title}
                            </span>
                            {selected && <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 hc-dark:text-amber-300 hc-light:text-black shrink-0" />}
                          </div>
                          <div className="font-mono text-sm font-bold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                            {opt.sample}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black leading-snug">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="px-4 sm:px-6 py-4 bg-slate-50/70 dark:bg-slate-950/40 hc-dark:bg-black hc-light:bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                    {hasUnsavedSettings ? 'Unsaved changes pending.' : 'All formatting saved.'}
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Formatting</span>
                  </button>
                </div>
              </form>
            )}

            {isAdmin && activeSubmenuMeta.id === 'formatting_filename' && (
              <form onSubmit={handleSave} className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="px-5 py-5 sm:px-6 space-y-4">
                  <div className="space-y-1">
                    <label
                      htmlFor="pdfFilenamePattern"
                      className="block text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black"
                    >
                      PDF Generated Filename Pattern
                    </label>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Customize automatic file naming when downloading or exporting {isOpUser ? 'out of pocket' : 'overtime'} claim
                      PDFs.
                    </p>
                  </div>

                  <input
                    id="pdfFilenamePattern"
                    type="text"
                    value={settings.pdfFilenamePattern}
                    onChange={(e) =>
                      setSettings({ ...settings, pdfFilenamePattern: e.target.value })
                    }
                    className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-xs text-slate-900 dark:text-white font-mono focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">Insert token:</span>
                    {['[EmployeeName]', '[Month]', '[Year]'].map((token) => (
                      <button
                        key={token}
                        type="button"
                        onClick={() => appendFilenameToken(token)}
                        className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:border-indigo-200 text-xs font-mono text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 transition cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>{token}</span>
                      </button>
                    ))}
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 hc-dark:bg-black hc-light:bg-white border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-medium text-slate-400 dark:text-slate-400 hc-dark:text-zinc-300 hc-light:text-black">
                        Live sample output
                      </div>
                      <div className="font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black truncate mt-0.5">
                        {sampleFilenamePreview}
                      </div>
                    </div>
                    <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                  </div>
                </div>

                <div className="px-4 sm:px-6 py-4 bg-slate-50/70 dark:bg-slate-950/40 hc-dark:bg-black hc-light:bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                    {hasUnsavedSettings ? 'Unsaved changes pending.' : 'All formatting saved.'}
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Formatting</span>
                  </button>
                </div>
              </form>
            )}

            {/* ================= ADMIN SUBMENU 3: PRINTER CALIBRATION ================= */}
            {isAdmin && activeSubmenuMeta.id === 'printer_calibration' && (
              <form onSubmit={handleSave} className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="p-5 sm:p-6 grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  {/* Steppers */}
                  <div className="xl:col-span-7 space-y-5">
                    <div className="space-y-2">
                      <label
                        htmlFor="globalPrinterOffsetX"
                        className="block text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black"
                      >
                        Horizontal Offset (X mm)
                      </label>
                      <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                        Shift printed output right (+) or left (-) across the A4 width.
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSettings({
                              ...settings,
                              globalPrinterOffsetX: Number(
                                (settings.globalPrinterOffsetX - 0.5).toFixed(1)
                              ),
                            })
                          }
                          aria-label="Decrease horizontal offset by 0.5 mm"
                          className="h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center transition cursor-pointer shrink-0"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          id="globalPrinterOffsetX"
                          type="number"
                          step="0.5"
                          value={settings.globalPrinterOffsetX}
                          onChange={(e) =>
                            setSettings({
                              ...settings,
                              globalPrinterOffsetX: parseFloat(e.target.value) || 0,
                            })
                          }
                          className="flex-1 h-10 rounded-xl border border-slate-200 dark:border-slate-700 px-3 font-mono tabular-nums text-center text-xs font-semibold text-slate-900 dark:text-white bg-white dark:bg-slate-900 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setSettings({
                              ...settings,
                              globalPrinterOffsetX: Number(
                                (settings.globalPrinterOffsetX + 0.5).toFixed(1)
                              ),
                            })
                          }
                          aria-label="Increase horizontal offset by 0.5 mm"
                          className="h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center transition cursor-pointer shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor="globalPrinterOffsetY"
                        className="block text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black"
                      >
                        Vertical Offset (Y mm)
                      </label>
                      <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                        Shift printed output down (+) or up (-) along the A4 height.
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSettings({
                              ...settings,
                              globalPrinterOffsetY: Number(
                                (settings.globalPrinterOffsetY - 0.5).toFixed(1)
                              ),
                            })
                          }
                          aria-label="Decrease vertical offset by 0.5 mm"
                          className="h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center transition cursor-pointer shrink-0"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          id="globalPrinterOffsetY"
                          type="number"
                          step="0.5"
                          value={settings.globalPrinterOffsetY}
                          onChange={(e) =>
                            setSettings({
                              ...settings,
                              globalPrinterOffsetY: parseFloat(e.target.value) || 0,
                            })
                          }
                          className="flex-1 h-10 rounded-xl border border-slate-200 dark:border-slate-700 px-3 font-mono tabular-nums text-center text-xs font-semibold text-slate-900 dark:text-white bg-white dark:bg-slate-900 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setSettings({
                              ...settings,
                              globalPrinterOffsetY: Number(
                                (settings.globalPrinterOffsetY + 0.5).toFixed(1)
                              ),
                            })
                          }
                          aria-label="Increase vertical offset by 0.5 mm"
                          className="h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center transition cursor-pointer shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {(settings.globalPrinterOffsetX !== 0 ||
                      settings.globalPrinterOffsetY !== 0) && (
                      <button
                        type="button"
                        onClick={() =>
                          setSettings({
                            ...settings,
                            globalPrinterOffsetX: 0,
                            globalPrinterOffsetY: 0,
                          })
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 transition cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset both offsets to 0.0 mm</span>
                      </button>
                    )}
                  </div>

                  {/* Live A4 Sheet Alignment Preview (keep A4 paper preview crisp white) */}
                  <div className="xl:col-span-5 p-4 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 hc-dark:bg-black hc-light:bg-white border border-slate-200/80 dark:border-slate-700 flex flex-col items-center gap-3">
                    <div className="w-full flex flex-wrap items-center justify-between gap-1.5 text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-100 hc-light:text-black flex items-center gap-1.5">
                        <Crosshair className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                        <span>Live A4 Sheet Preview</span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                        X {settings.globalPrinterOffsetX} · Y {settings.globalPrinterOffsetY}
                      </span>
                    </div>

                    <div className="relative w-36 h-48 rounded-lg bg-white border border-slate-300 overflow-hidden shadow-2xs flex items-center justify-center">
                      {/* Reference center dashed guides */}
                      <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-slate-200" />
                      <div className="absolute inset-y-0 left-1/2 border-l border-dashed border-slate-200" />

                      {/* Shifted printable form box */}
                      <div
                        className="w-24 h-36 rounded border border-indigo-500/80 bg-indigo-50/60 p-2 flex flex-col justify-between transition-transform duration-150"
                        style={{
                          transform: `translate(${previewShiftX}px, ${previewShiftY}px)`,
                        }}
                      >
                        <div className="space-y-1">
                          <div className="h-1.5 w-12 rounded-xs bg-indigo-500/70" />
                          <div className="h-1 w-16 rounded-xs bg-indigo-300" />
                        </div>
                        <div className="space-y-1">
                          <div className="h-1 w-full rounded-xs bg-indigo-200" />
                          <div className="h-1 w-full rounded-xs bg-indigo-200" />
                          <div className="h-1 w-14 rounded-xs bg-indigo-200" />
                        </div>
                        <div className="h-1.5 w-10 ml-auto rounded-xs bg-indigo-500/70" />
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black text-center">
                      210 &times; 297 mm A4 reference overlay
                    </p>
                  </div>
                </div>

                <div className="px-4 sm:px-6 py-4 bg-slate-50/70 dark:bg-slate-950/40 hc-dark:bg-black hc-light:bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                    {hasUnsavedSettings ? 'Unsaved changes pending.' : 'All offsets saved.'}
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Printer Offsets</span>
                  </button>
                </div>
              </form>
            )}

            {/* ================= CALENDAR VERTICAL SUBMENUS (SUPER ADMIN) ================= */}
            {isSuperAdmin && activeCategoryMeta.id === 'calendar' && categoryStatusMsg && (
              <div className="px-5 pt-4 sm:px-6">
                <div
                  className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                    categoryStatusMsg.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="font-medium">{categoryStatusMsg.text}</span>
                </div>
              </div>
            )}

            {isSuperAdmin && activeSubmenuMeta.id === 'calendar_week' && (
              <div className="p-5 sm:p-6 space-y-5 animate-fade-in">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CalendarDays className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                      Select Calendar Week Start Day
                    </span>
                  </div>
                  <span className="text-xs font-medium text-indigo-700 dark:text-indigo-300 hc-dark:text-amber-300 hc-light:text-blue-900">
                    Active: {getFirstDayOfWeekLabel(firstDayOfWeek)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {DAYS_FULL.map((dayName, idx) => {
                    const dayIndex = idx as FirstDayOfWeek;
                    const isSelected = firstDayOfWeek === dayIndex;
                    const isSunday = dayIndex === 0;
                    const isSaturday = dayIndex === 6;

                    return (
                      <button
                        key={dayName}
                        type="button"
                        disabled={isSavingFirstDay}
                        onClick={() => handleChangeFirstDayOfWeek(dayIndex)}
                        className={`px-3.5 min-h-[44px] rounded-xl border text-xs font-semibold transition cursor-pointer flex items-center justify-between gap-2 disabled:opacity-60 ${
                          isSelected
                            ? 'bg-slate-900 dark:bg-indigo-600 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black border-slate-900 dark:border-indigo-500 text-white'
                            : isSunday
                            ? 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100/70 dark:hover:bg-rose-950/70'
                            : isSaturday
                            ? 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span>{dayName}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-800/60 hc-dark:bg-black hc-light:bg-white border border-slate-200/80 dark:border-slate-700 space-y-2.5">
                  <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 hc-light:text-black">
                    Weekly Column Order Preview
                  </span>
                  <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center">
                    {weekPreviewColumns.map((col) => (
                      <div
                        key={col.short}
                        className={`py-1.5 sm:py-2 rounded-lg text-[10px] sm:text-xs font-semibold border ${
                          col.isSunday
                            ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                            : col.isSaturday
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {col.short}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {isSuperAdmin && activeSubmenuMeta.id === 'calendar_categories' && (
              <div className="p-5 sm:p-6 space-y-5 animate-fade-in">
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                  {holidayCategories.map((cat) => {
                    const theme = getHolidayColorTheme(cat.color);
                    const draftName = categoryNameEdits[cat.id] ?? cat.name;
                    const hasNameChanged =
                      draftName.trim() !== '' && draftName.trim() !== cat.name;

                    return (
                      <div key={cat.id} className="p-4 bg-white dark:bg-slate-900 hc-dark:bg-black space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 flex-1 min-w-0">
                            <span
                              className={`w-3.5 h-3.5 rounded-full shrink-0 ${theme.swatchClass}`}
                              title={theme.label}
                            />
                            <input
                              type="text"
                              value={draftName}
                              onChange={(e) =>
                                setCategoryNameEdits((prev) => ({
                                  ...prev,
                                  [cat.id]: e.target.value,
                                }))
                              }
                              aria-label={`Category name for ${cat.name}`}
                              className="flex-1 min-w-0 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-semibold text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-hidden"
                            />
                            {hasNameChanged && (
                              <button
                                type="button"
                                disabled={isSavingCategory}
                                onClick={() => handleSaveCategoryName(cat)}
                                className="px-3 h-9 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer shrink-0 disabled:opacity-60"
                              >
                                Save
                              </button>
                            )}
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-2.5">
                            <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                              <span>Preview:</span>
                              <span
                                className={`w-7 h-7 rounded-full inline-flex items-center justify-center text-white text-xs font-bold tabular-nums ${theme.swatchClass}`}
                              >
                                25
                              </span>
                            </div>
                            {!cat.isDefault && (
                              <button
                                type="button"
                                onClick={() => setCategoryToDelete(cat)}
                                className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                                title={`Delete ${cat.name}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">Color:</span>
                          {HOLIDAY_COLOR_PALETTE.map((option) => {
                            const isSelected = cat.color === option.key;
                            return (
                              <button
                                key={option.key}
                                type="button"
                                disabled={isSavingCategory}
                                onClick={() => handleUpdateCategoryColor(cat, option.key)}
                                title={option.label}
                                aria-label={`Set ${cat.name} color to ${option.label}`}
                                className={`w-7 h-7 sm:w-6 sm:h-6 rounded-full flex items-center justify-center transition cursor-pointer ${option.swatchClass} ${
                                  isSelected
                                    ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white scale-110'
                                    : 'opacity-80 hover:opacity-100'
                                }`}
                              >
                                {isSelected && (
                                  <Check className="w-3.5 h-3.5 text-white stroke-[3]" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Add Custom Category */}
                <form
                  onSubmit={handleAddHolidayCategory}
                  className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-800/60 hc-dark:bg-black hc-light:bg-white border border-slate-200/80 dark:border-slate-700 space-y-3"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black flex items-center gap-1.5">
                    <Palette className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <span>Add Custom Holiday Category</span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-5">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 hc-light:text-black mb-1">
                        Category Name
                      </label>
                      <input
                        type="text"
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        placeholder="e.g. Company Holiday, Regional"
                        className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-hidden"
                      />
                    </div>

                    <div className="md:col-span-5">
                      <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 hc-light:text-black mb-1.5">
                        Category Color
                      </span>
                      <div className="flex flex-wrap items-center gap-2 min-h-[32px]">
                        {HOLIDAY_COLOR_PALETTE.map((option) => {
                          const isSelected = newCategoryColor === option.key;
                          return (
                            <button
                              key={option.key}
                              type="button"
                              onClick={() => setNewCategoryColor(option.key)}
                              title={option.label}
                              className={`w-7 h-7 sm:w-6 sm:h-6 rounded-full flex items-center justify-center transition cursor-pointer ${option.swatchClass} ${
                                isSelected
                                  ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white scale-110'
                                  : 'opacity-75 hover:opacity-100'
                              }`}
                            >
                              {isSelected && (
                                <Check className="w-3 h-3 text-white stroke-[3]" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="md:col-span-2 flex justify-end">
                      <button
                        type="submit"
                        disabled={isSavingCategory}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-xl bg-slate-900 dark:bg-indigo-600 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            )}

            {isSuperAdmin && activeSubmenuMeta.id === 'calendar_holidays' && (
              <div className="p-5 sm:p-6 space-y-5 animate-fade-in">
                <form
                  onSubmit={handleQuickAddHoliday}
                  className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-800/60 hc-dark:bg-black hc-light:bg-white border border-slate-200/80 dark:border-slate-700 space-y-3"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">Quick Add Calendar Date</div>
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-3">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 hc-light:text-black mb-1">Date</label>
                      <ModernDatePicker
                        size="md"
                        value={quickHolidayDate}
                        onChange={setQuickHolidayDate}
                        modalTitle="Select Holiday Date"
                        ariaLabel="Holiday Date"
                        placeholder="Select date"
                      />
                    </div>
                    <div className="md:col-span-4">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 hc-light:text-black mb-1">
                        Holiday Name
                      </label>
                      <input
                        type="text"
                        value={quickHolidayName}
                        onChange={(e) => setQuickHolidayName(e.target.value)}
                        placeholder="e.g. Company Anniversary"
                        className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 hc-light:text-black mb-1">
                        Category
                      </label>
                      <ModernSelect
                        modalTitle="Holiday Category"
                        ariaLabel="Holiday Category"
                        icon={<Tag className="w-4 h-4" />}
                        searchable={false}
                        value={quickHolidayCategory}
                        onChange={setQuickHolidayCategory}
                        options={holidayCategories.map((c) => ({
                          value: c.id,
                          label: c.name,
                        }))}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <button
                        type="submit"
                        disabled={isAddingQuickHoliday}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 h-10 rounded-xl bg-slate-900 dark:bg-indigo-600 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{isAddingQuickHoliday ? 'Adding...' : 'Add Date'}</span>
                      </button>
                    </div>
                  </div>
                </form>

                <div className="p-4 rounded-xl border border-slate-200/90 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                      2026 Sri Lanka Standard Holiday Seed
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Automatically populate official Public, Poya, and Bank holidays into the
                      Integrated Calendar.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSeedHolidaysYear(2027);
                        setIsSeedHolidaysModalOpen(true);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[40px] rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700 text-xs font-semibold transition cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Import 2027 Holidays</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSeedHolidaysYear(2026);
                        setIsSeedHolidaysModalOpen(true);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[40px] rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold transition cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <span>Import 2026</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ================= AUTOMATED EMAIL VERTICAL SUBMENUS ================= */}
            {isAdmin && activeCategoryMeta.id === 'email_automation' && makeEmailFeedback && (
              <div className="px-5 pt-4 sm:px-6">
                <div
                  className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                    makeEmailFeedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  {makeEmailFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  )}
                  <span>{makeEmailFeedback.text}</span>
                </div>
              </div>
            )}

            {isAdmin && activeSubmenuMeta.id === 'email_triggers' && (
              <div className="p-5 sm:p-6 space-y-4 animate-fade-in">
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/90 dark:border-slate-700 rounded-xl overflow-hidden">
                  {(
                    [
                      {
                        key: 'loginAlerts' as EmailActivitySettingKey,
                        title: 'System Sign-In Alerts',
                        eventKey: 'activity_login',
                        desc: 'Email staff whenever a Google, PF Number, or Email sign-in succeeds.',
                      },
                      {
                        key: 'passwordChangeAlerts' as EmailActivitySettingKey,
                        title: 'Password Changed Notices',
                        eventKey: 'activity_password_changed',
                        desc: 'Send confirmation after first-login setup, self-updates, or OTP resets.',
                      },
                      {
                        key: 'claimSubmissionAlerts' as EmailActivitySettingKey,
                        title: 'OT / OP Claim Submissions',
                        eventKey: 'activity_claim_submitted',
                        desc: 'Send a submission receipt with hours, days, and payable total.',
                      },
                      {
                        key: 'roleChangeAlerts' as EmailActivitySettingKey,
                        title: 'Admin Role & Policy Updates',
                        eventKey: 'activity_role_changed',
                        desc: 'Email a Before/After summary when role, designation, OT cap, or rate lock changes.',
                      },
                    ] as const
                  ).map((item) => {
                    const enabled = activityEmailSettings[item.key];
                    const isSavingThis = savingActivityKey === item.key;
                    return (
                      <div
                        key={item.key}
                        className={`px-4 py-4 bg-white dark:bg-slate-900 hc-dark:bg-black flex items-center justify-between gap-3 sm:gap-4 ${
                          isSavingThis ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                              {item.title}
                            </span>
                            <span className="text-xs font-mono text-slate-400 dark:text-slate-400 hc-dark:text-zinc-300 hc-light:text-black">
                              &middot; {item.eventKey}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5 leading-snug">{item.desc}</p>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          aria-label={`Toggle ${item.title}`}
                          disabled={isSavingThis}
                          onClick={async () => {
                            if (savingActivityKey) return;
                            const nextVal = !enabled;
                            setSavingActivityKey(item.key);
                            setMakeEmailFeedback(null);
                            try {
                              const saved = await saveEmailActivitySettings(
                                { [item.key]: nextVal },
                                getCallingName(userProfile, currentUser?.email || 'Administrator')
                              );
                              setActivityEmailSettings(saved);
                              setMakeEmailFeedback({
                                type: 'success',
                                text: `${item.title} ${
                                  nextVal ? 'enabled' : 'paused'
                                } for automatic email delivery.`,
                              });
                              await recordAuditLog({
                                action: 'SETTINGS_UPDATE',
                                actionLabel: `${
                                  nextVal ? 'Enabled' : 'Disabled'
                                } ${item.title} Emails`,
                                targetType: 'settings',
                                targetId: 'emailActivitySettings',
                                targetDescription: item.title,
                                afterState: { [item.key]: nextVal },
                              }).catch(() => {});
                            } catch (err: any) {
                              setMakeEmailFeedback({
                                type: 'error',
                                text: err?.message || 'Failed to save activity email setting.',
                              });
                            } finally {
                              setSavingActivityKey(null);
                            }
                          }}
                          className={`shrink-0 inline-flex items-center w-10 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                            enabled ? 'bg-emerald-500 hc-dark:bg-amber-300 hc-light:bg-black' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`w-5 h-5 rounded-full bg-white hc-dark:bg-black shadow-xs transform transition-transform ${
                              enabled ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {isAdmin && activeSubmenuMeta.id === 'email_preview' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (isSendingTestEmail) return;
                  setIsSendingTestEmail(true);
                  setMakeEmailFeedback(null);
                  const previewLabels: Record<MakeTestEmailTemplateMode, string> = {
                    standard: 'Standard integration test payload',
                    password_reset: 'Modern 6-digit OTP reset preview',
                    activity_login: 'System sign-in alert preview',
                    activity_password_changed: 'Password changed confirmation preview',
                    activity_claim_submitted: 'OT / OP claim submission receipt preview',
                    activity_role_changed: 'Admin role & policy change preview',
                  };
                  try {
                    const res = await sendTestEmailViaMake({
                      to: testEmailRecipient,
                      recipientName: getCallingName(userProfile, 'Administrator'),
                      senderName: getCallingName(
                        userProfile,
                        currentUser?.email || 'Administrator'
                      ),
                      senderEmail: userProfile?.email || currentUser?.email || '',
                      templateMode: testEmailTemplateMode,
                    });
                    if (res.success) {
                      setMakeEmailFeedback({
                        type: 'success',
                        text: `${previewLabels[testEmailTemplateMode]} accepted by ${
                          res.webhookHost
                        } (${
                          res.responseText || 'Accepted'
                        }). Check your inbox or Make scenario execution log.`,
                      });
                      await recordAuditLog({
                        action: 'EMAIL_DISPATCH',
                        actionLabel: `Sent Make Email Preview (${testEmailTemplateMode})`,
                        targetType: 'settings',
                        targetDescription: `Test dispatch to ${testEmailRecipient}`,
                        details: {
                          recipientEmail: testEmailRecipient,
                          provider: 'make_webhook',
                          templateMode: testEmailTemplateMode,
                          messageId: res.messageId,
                        },
                      });
                    } else {
                      setMakeEmailFeedback({
                        type: 'error',
                        text: res.error || 'Make webhook test failed.',
                      });
                    }
                  } catch (err: any) {
                    setMakeEmailFeedback({
                      type: 'error',
                      text: err?.message || 'Unable to reach Make webhook.',
                    });
                  } finally {
                    setIsSendingTestEmail(false);
                  }
                }}
                className="p-5 sm:p-6 space-y-4 animate-fade-in"
              >
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                    Choose Email Template (Vertical List)
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                    Select any automated template below and send a live HTML preview.
                  </p>
                </div>

                {/* Vertical Template Selector List */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/90 dark:border-slate-700 rounded-xl overflow-hidden">
                  {EMAIL_TEMPLATE_OPTIONS.map((tpl) => {
                    const selected = testEmailTemplateMode === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setTestEmailTemplateMode(tpl.id)}
                        className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                          selected ? 'bg-indigo-50/50 dark:bg-indigo-950/40 hc-dark:bg-zinc-900' : 'bg-white dark:bg-slate-900 hc-dark:bg-black hover:bg-slate-50/80 dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">{tpl.label}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">{tpl.desc}</div>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            selected
                              ? 'bg-indigo-600 border-indigo-600 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white'
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                          }`}
                        >
                          {selected && <Check className="w-3 h-3 stroke-[3]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <input
                    type="email"
                    required
                    value={testEmailRecipient}
                    onChange={(e) => setTestEmailRecipient(e.target.value)}
                    placeholder="recipient@company.com"
                    className="flex-1 h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-800 dark:text-slate-100 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                  />
                  <button
                    type="submit"
                    disabled={isSendingTestEmail}
                    className="inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isSendingTestEmail ? 'Sending Preview...' : 'Send Test Email'}</span>
                  </button>
                </div>
              </form>
            )}

            {isAdmin && activeSubmenuMeta.id === 'email_webhook' && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">Active Endpoint</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">Make webhook integration URL</div>
                  </div>
                  <div className="md:col-span-7 space-y-1">
                    <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      Active &middot; {makeWebhookInfo.host} &middot; No Gmail Required
                    </div>
                    <div className="font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black break-all tabular-nums">
                      {makeWebhookInfo.maskedUrl}
                    </div>
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      Recommended Field Mapping
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Preserve responsive cards and diff tables in Make&apos;s email module.
                    </div>
                  </div>
                  <div className="md:col-span-7 text-xs text-slate-700 dark:text-slate-300 hc-light:text-black space-y-1.5">
                    <div>
                      <strong>To:</strong> <code className="font-mono text-slate-900 dark:text-white hc-light:text-black">to</code>{' '}
                      &middot; <strong>Subject:</strong>{' '}
                      <code className="font-mono text-slate-900 dark:text-white hc-light:text-black">subject</code>
                    </div>
                    <div>
                      <strong>Content Type:</strong>{' '}
                      <span className="font-semibold text-indigo-700 dark:text-indigo-300 hc-dark:text-amber-300 hc-light:text-blue-900">HTML</span> &middot;{' '}
                      <strong>Body:</strong> <code className="font-mono text-slate-900 dark:text-white hc-light:text-black">html</code>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ================= GOOGLE DRIVE PREVIEW ================= */}
            {isAdmin && activeSubmenuMeta.id === 'workspace_drive' && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="px-5 py-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3 max-w-xl">
                    <svg className="w-6 h-6 shrink-0 mt-0.5" viewBox="0 0 87.3 78" fill="currentColor">
                      <path
                        d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.45z"
                        fill="#0066da"
                      />
                      <path
                        d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44c-.8 1.35-1.2 2.9-1.2 4.45h27.5z"
                        fill="#00ac47"
                      />
                      <path
                        d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.35 1.2-2.9 1.2-4.5h-27.5l5.85 10.15z"
                        fill="#ea4335"
                      />
                      <path
                        d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z"
                        fill="#00832d"
                      />
                      <path
                        d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z"
                        fill="#2684fc"
                      />
                      <path
                        d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z"
                        fill="#ffba00"
                      />
                    </svg>
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
                        Google Drive PDF Viewer
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black leading-relaxed">
                        Uploads generated A4 PDF claim forms to Google Drive for interactive in-site
                        zoom, print, and export previews. Scope:{' '}
                        <code className="font-mono">drive.file</code>.
                      </p>
                    </div>
                  </div>
                  <div className="text-xs font-semibold shrink-0">
                    <span className={isGoogleConnected ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400 hc-light:text-black'}>
                      {isGoogleConnected ? 'Connected' : 'Not connected'}
                    </span>
                  </div>
                </div>

                {googleWorkspaceMessage && (
                  <div className="px-5 py-3.5 sm:px-6">
                    <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-800 dark:text-blue-200">
                      {googleWorkspaceMessage}
                    </div>
                  </div>
                )}

                <div className="px-5 py-4 sm:px-6 bg-slate-50/60 dark:bg-slate-950/40 hc-dark:bg-black hc-light:bg-slate-50 flex items-center justify-between flex-wrap gap-3">
                  {!isGoogleConnected ? (
                    <>
                      <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                        Authorize a Google account to enable Drive PDF previews.
                      </span>
                      <button
                        type="button"
                        disabled={isConnectingGoogle}
                        onClick={async () => {
                          setIsConnectingGoogle(true);
                          setGoogleWorkspaceMessage(null);
                          try {
                            await connectGoogleWorkspace();
                            setIsGoogleConnected(true);
                            setGoogleWorkspaceMessage(
                              'Google Drive preview successfully connected!'
                            );
                            setTimeout(() => setGoogleWorkspaceMessage(null), 4000);

                            recordAuditLog({
                              action: 'GOOGLE_WORKSPACE_CONNECT',
                              actionLabel: 'Connected Google Drive Preview Account',
                              targetType: 'settings',
                              targetDescription: 'Authorized Drive PDF Preview',
                              beforeState: { googleConnected: false },
                              afterState: { googleConnected: true, scopes: 'drive.file' },
                            });
                          } catch (err: any) {
                            setGoogleWorkspaceMessage('Connection note: ' + err.message);
                          } finally {
                            setIsConnectingGoogle(false);
                          }
                        }}
                        className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                      >
                        <span>
                          {isConnectingGoogle ? 'Connecting...' : 'Connect Google Drive Account'}
                        </span>
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Active session authorized for Google Drive preview</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setCachedGoogleToken(null);
                          setIsGoogleConnected(false);
                          setGoogleWorkspaceMessage('Disconnected Google Drive session.');
                          setTimeout(() => setGoogleWorkspaceMessage(null), 3000);

                          recordAuditLog({
                            action: 'GOOGLE_WORKSPACE_DISCONNECT',
                            actionLabel: 'Disconnected Google Drive Account',
                            targetType: 'settings',
                            targetDescription: 'Revoked active Google Drive session token',
                            beforeState: { googleConnected: true },
                            afterState: { googleConnected: false },
                          });
                        }}
                        className="px-3.5 min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                      >
                        Disconnect
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* ================= LIVE OTA VERTICAL SUBMENUS (SUPER ADMIN) ================= */}
            {isSuperAdmin && activeCategoryMeta.id === 'ota' && otaFeedback && (
              <div className="px-5 pt-4 sm:px-6">
                <div
                  className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                    otaFeedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{otaFeedback.text}</span>
                </div>
              </div>
            )}

            {isSuperAdmin && activeSubmenuMeta.id === 'ota_status' && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      Running In This Tab
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Verifies <code className="font-mono">/version.json</code> &amp; Service Worker
                      cache.
                    </div>
                  </div>
                  <div className="md:col-span-7 space-y-1">
                    <div className="font-mono text-sm font-bold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                      v{otaState.currentVersion}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black tabular-nums">
                      Commit{' '}
                      <span className="font-mono font-medium text-slate-700 dark:text-slate-200 hc-light:text-black">
                        {otaState.currentCommitSha}
                      </span>{' '}
                      &middot; Built {new Date(otaState.currentBuildTime).toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">
                      Latest Firestore Broadcast Signal
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Real-time release manifest listened to by open browser tabs.
                    </div>
                  </div>
                  <div className="md:col-span-7 space-y-1">
                    <div className="font-mono text-sm font-bold text-indigo-700 dark:text-indigo-300 hc-dark:text-amber-300 hc-light:text-blue-900 tabular-nums">
                      {otaState.remoteRelease?.version || 'Not published yet'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      {otaState.remoteRelease?.updatedAt
                        ? `Published ${new Date(
                            otaState.remoteRelease.updatedAt
                          ).toLocaleString()} by ${otaState.remoteRelease.updatedBy || 'System'}`
                        : 'Push via GitHub Actions or broadcast manually in Broadcast Release.'}
                    </div>
                  </div>
                </div>

                <div className="px-4 sm:px-6 py-4 bg-slate-50/60 dark:bg-slate-950/40 hc-dark:bg-black hc-light:bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                    Check live CDN version manifest on demand.
                  </span>
                  <button
                    type="button"
                    disabled={isCheckingOta || isBroadcastingOta}
                    onClick={async () => {
                      setIsCheckingOta(true);
                      setOtaFeedback(null);
                      try {
                        const res = await checkForOtaUpdateNow();
                        setOtaFeedback({
                          type: 'success',
                          text: res.updateFound
                            ? `New version ${res.version} found and queued for update.`
                            : `This tab is up to date (${res.version}).`,
                        });
                      } catch (err: any) {
                        setOtaFeedback({
                          type: 'error',
                          text: err?.message || 'Unable to check live version manifest.',
                        });
                      } finally {
                        setIsCheckingOta(false);
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isCheckingOta ? 'animate-spin' : ''}`} />
                    <span>{isCheckingOta ? 'Checking...' : 'Check Now'}</span>
                  </button>
                </div>
              </div>
            )}

            {isSuperAdmin && activeSubmenuMeta.id === 'ota_broadcast' && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="p-5 sm:p-6 space-y-3">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                      Broadcast Instant Update Signal
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Idle tabs update automatically without refreshing, while active claim drafts
                      remain safely preserved.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      value={otaReleaseNotesInput}
                      onChange={(e) => setOtaReleaseNotesInput(e.target.value)}
                      placeholder="Optional release note (e.g. Updated OT calculation rules)"
                      maxLength={200}
                      className="flex-1 h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-800 dark:text-slate-100 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                    />
                    <button
                      type="button"
                      disabled={isBroadcastingOta}
                      onClick={async () => {
                        setIsBroadcastingOta(true);
                        setOtaFeedback(null);
                        try {
                          const published = await publishOtaReleaseSignal({
                            releaseNotes:
                              otaReleaseNotesInput.trim() || 'New production update available',
                            updatedBy: userProfile?.name || currentUser?.email || 'Super Admin',
                            forceImmediate: true,
                          });
                          setOtaReleaseNotesInput('');
                          setOtaFeedback({
                            type: 'success',
                            text: `Broadcasted live release v${published.version} to all connected tabs.`,
                          });
                        } catch (err: any) {
                          setOtaFeedback({
                            type: 'error',
                            text: err?.message || 'Failed to publish OTA release signal.',
                          });
                        } finally {
                          setIsBroadcastingOta(false);
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-xl bg-slate-900 dark:bg-indigo-600 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-60"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>{isBroadcastingOta ? 'Broadcasting...' : 'Broadcast Update'}</span>
                    </button>
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 text-xs text-slate-600 dark:text-slate-300 hc-dark:text-zinc-200 hc-light:text-black space-y-1 bg-slate-50/50 dark:bg-slate-950/40 hc-dark:bg-black hc-light:bg-slate-50">
                  <div className="font-semibold text-slate-800 dark:text-slate-100 hc-light:text-black">
                    Automatic GitHub + Vercel Push Setup
                  </div>
                  <p className="leading-relaxed">
                    Add a repository secret named{' '}
                    <code className="font-mono text-slate-900 dark:text-white hc-light:text-black">FIREBASE_SERVICE_ACCOUNT_JSON</code>{' '}
                    to automatically notify Firestore as soon as Vercel production deploys finish.
                  </p>
                </div>
              </div>
            )}

            {/* ================= SCREEN ANIMATIONS SUBMENUS (SUPER ADMIN) ================= */}
            {isSuperAdmin && activeCategoryMeta.id === 'animations' && (
              <>
                <div className="px-5 py-3.5 sm:px-6 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 hc-dark:bg-black hc-light:bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-600 dark:text-slate-300 hc-dark:text-zinc-200 hc-light:text-black leading-relaxed">
                    Changes preview live on your screen right away. Click{' '}
                    <span className="font-semibold text-slate-900 dark:text-white hc-light:text-black">Save &amp; Publish</span> to apply
                    across all users.
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleTurnOffAllAnimations}
                      className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                    >
                      <Power className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                      <span>Turn Off All</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleResetAnimationDefaults}
                      className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                      <span>Reset Defaults</span>
                    </button>
                  </div>
                </div>
                <GlobalAnimationDurationBar onApplyToAll={handleApplyGlobalAnimationSchedule} />
              </>
            )}

            {isSuperAdmin && activeCategoryMeta.id === 'animations' && animationFeedback && (
              <div className="px-5 pt-4 sm:px-6">
                <div
                  role={animationFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    animationFeedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  {animationFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                    {animationFeedback.text}
                  </span>
                </div>
              </div>
            )}

            {/* 1. SNOW RAINING */}
            {isSuperAdmin && activeSubmenuMeta.id === 'animations_snow' && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="px-4 sm:px-6 py-4 flex items-center justify-between gap-3 sm:gap-4">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200/80 dark:border-sky-800 text-sky-600 dark:text-sky-400 shrink-0">
                      <Snowflake className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
                        Enable Snow Raining
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                        Display ambient snowfall gently across the application viewport.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={animationSettings.snow.enabled}
                    aria-label="Enable snow raining animation"
                    onClick={() => {
                      const nextEnabled = !animationSettings.snow.enabled;
                      void commitAnimationToggle(
                        (prev) => ({
                          ...prev,
                          snow: { ...prev.snow, enabled: nextEnabled },
                        }),
                        `Snow raining animation ${nextEnabled ? 'enabled' : 'turned off'} globally.`
                      );
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-hidden ${
                      animationSettings.snow.enabled ? 'bg-indigo-600 hc-dark:bg-amber-300 hc-light:bg-black' : 'bg-slate-200 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white hc-dark:bg-black shadow-2xs transition ${
                        animationSettings.snow.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Snow Style */}
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">Snow Style</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Choose the snowflake geometry rendered on the canvas.
                    </p>
                  </div>
                  <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          id: 'snowflake',
                          label: '6-Point Snowflake',
                          desc: 'Crisp ice-rimmed crystal arms',
                        },
                        {
                          id: 'soft',
                          label: 'Soft Snowfall',
                          desc: 'Gentle diffused glowing orbs',
                        },
                        {
                          id: 'crystal',
                          label: 'Star Crystal',
                          desc: 'Faceted 4-point winter glints',
                        },
                        {
                          id: 'mixed',
                          label: 'Mixed Variety',
                          desc: 'Blends crystals, stars & soft flakes',
                        },
                      ] as Array<{ id: SnowStyle; label: string; desc: string }>
                    ).map((opt) => {
                      const selected = animationSettings.snow.style === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updateAnimationDraft((prev) => ({
                              ...prev,
                              snow: { ...prev.snow, style: opt.id },
                            }))
                          }
                          className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                            selected
                              ? 'border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/40 hc-dark:bg-zinc-900 hc-dark:border-amber-300 hc-light:border-black ring-1 ring-indigo-600 hc-dark:ring-amber-300 hc-light:ring-black'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hc-dark:bg-black hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                              {opt.label}
                            </span>
                            {selected && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 hc-dark:text-amber-300 hc-light:text-black shrink-0" />}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Snow Raining Speed */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="snow-speed-range"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black block"
                    >
                      Raining Speed
                    </label>
                    <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Fall velocity &amp; gentle lateral wind drift.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-2.5 sm:gap-4 min-w-0">
                    <input
                      id="snow-speed-range"
                      type="range"
                      min={0.2}
                      max={3.0}
                      step={0.1}
                      value={animationSettings.snow.speed}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          snow: { ...prev.snow, speed: val },
                        }));
                      }}
                      className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-14 sm:w-16 shrink-0 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                      {animationSettings.snow.speed.toFixed(1)}x
                    </span>
                  </div>
                </div>

                {/* Snow Size */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="snow-size-range"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black block"
                    >
                      Snow Size
                    </label>
                    <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Base flake radius from fine flurry to large flakes.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-2.5 sm:gap-4 min-w-0">
                    <input
                      id="snow-size-range"
                      type="range"
                      min={4}
                      max={24}
                      step={1}
                      value={animationSettings.snow.size}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          snow: { ...prev.snow, size: val },
                        }));
                      }}
                      className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-14 sm:w-16 shrink-0 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                      {animationSettings.snow.size} px
                    </span>
                  </div>
                </div>

                {/* Snow Transparency */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="snow-alpha-range"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black block"
                    >
                      Animation Transparency
                    </label>
                    <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Opacity of falling snow over application forms.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-2.5 sm:gap-4 min-w-0">
                    <input
                      id="snow-alpha-range"
                      type="range"
                      min={0.1}
                      max={1.0}
                      step={0.05}
                      value={animationSettings.snow.transparency}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          snow: { ...prev.snow, transparency: val },
                        }));
                      }}
                      className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-14 sm:w-16 shrink-0 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                      {Math.round(animationSettings.snow.transparency * 100)}%
                    </span>
                  </div>
                </div>

                {/* Snow Interval */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="snow-interval-range"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black block"
                    >
                      Snow Interval
                    </label>
                    <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Set to 0s for continuous rain, or schedule periodic 12s snow flurries.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-2.5 sm:gap-4 min-w-0">
                    <input
                      id="snow-interval-range"
                      type="range"
                      min={0}
                      max={120}
                      step={5}
                      value={animationSettings.snow.intervalSeconds}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          snow: { ...prev.snow, intervalSeconds: val },
                        }));
                      }}
                      className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-20 sm:w-24 shrink-0 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                      {animationSettings.snow.intervalSeconds === 0
                        ? 'Continuous'
                        : `Every ${animationSettings.snow.intervalSeconds}s`}
                    </span>
                  </div>
                </div>
                <AnimationDurationControl
                  idPrefix="snow"
                  enabled={animationSettings.snow.enabled}
                  startAt={animationSettings.snow.startAt}
                  endAt={animationSettings.snow.endAt}
                  onChangeSchedule={({ startAt, endAt }) =>
                    updateAnimationDraft((prev) => ({
                      ...prev,
                      snow: { ...prev.snow, startAt, endAt },
                    }))
                  }
                />
              </div>
            )}

            {/* 2. FIREWORKS SHOWING */}
            {isSuperAdmin && activeSubmenuMeta.id === 'animations_fireworks' && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-800 text-rose-600 dark:text-rose-400 shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
                        Enable Fireworks Showing
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                        Launch celebratory particle fireworks smoothly above the workspace.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (!animationSettings.fireworks.enabled) {
                          updateAnimationDraft((prev) => ({
                            ...prev,
                            fireworks: { ...prev.fireworks, enabled: true },
                          }));
                        }
                        triggerFireworksTestBurst();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                      <span>Launch Test Burst</span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={animationSettings.fireworks.enabled}
                      aria-label="Enable fireworks showing animation"
                      onClick={() => {
                        const nextEnabled = !animationSettings.fireworks.enabled;
                        void commitAnimationToggle(
                          (prev) => ({
                            ...prev,
                            fireworks: { ...prev.fireworks, enabled: nextEnabled },
                          }),
                          `Fireworks showing animation ${nextEnabled ? 'enabled' : 'turned off'} globally.`
                        );
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-hidden ${
                        animationSettings.fireworks.enabled ? 'bg-indigo-600 hc-dark:bg-amber-300 hc-light:bg-black' : 'bg-slate-200 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white hc-dark:bg-black shadow-2xs transition ${
                          animationSettings.fireworks.enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Fireworks Style */}
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">Fireworks Style</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Select the aerial explosion geometry and trail behavior.
                    </p>
                  </div>
                  <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          id: 'chrysanthemum',
                          label: 'Chrysanthemum',
                          desc: 'Classic spherical bloom with trailing sparks',
                        },
                        {
                          id: 'willow',
                          label: 'Golden Willow',
                          desc: 'Long cascading arcs with gentle gravity',
                        },
                        {
                          id: 'ring',
                          label: 'Dual Halo Ring',
                          desc: 'Crisp concentric inner and outer rings',
                        },
                        {
                          id: 'starburst',
                          label: 'Starburst Multi',
                          desc: 'High-energy rays with twinkling glints',
                        },
                      ] as Array<{ id: FireworksStyle; label: string; desc: string }>
                    ).map((opt) => {
                      const selected = animationSettings.fireworks.style === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updateAnimationDraft((prev) => ({
                              ...prev,
                              fireworks: { ...prev.fireworks, style: opt.id },
                            }))
                          }
                          className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                            selected
                              ? 'border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/40 hc-dark:bg-zinc-900 hc-dark:border-amber-300 hc-light:border-black ring-1 ring-indigo-600 hc-dark:ring-amber-300 hc-light:ring-black'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hc-dark:bg-black hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                              {opt.label}
                            </span>
                            {selected && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 hc-dark:text-amber-300 hc-light:text-black shrink-0" />}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Fireworks Colour */}
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">Fireworks Colour</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Pick Multi-Color celebration palette or lock a custom single color.
                    </p>
                  </div>
                  <div className="md:col-span-7 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          fireworks: { ...prev.fireworks, color: 'multicolor' },
                        }))
                      }
                      className={`inline-flex items-center gap-2 px-3 min-h-[38px] rounded-xl border text-xs font-semibold transition cursor-pointer ${
                        animationSettings.fireworks.color === 'multicolor'
                          ? 'border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hc-dark:border-amber-300 hc-dark:text-amber-300 ring-1 ring-indigo-600'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0"
                        style={{
                          background:
                            'conic-gradient(#EF4444, #F59E0B, #10B981, #2563EB, #8B5CF6, #EC4899, #EF4444)',
                        }}
                      />
                      <span>Multi-Color</span>
                    </button>

                    {[
                      { hex: '#F59E0B', name: 'Royal Gold' },
                      { hex: '#EF4444', name: 'Ruby Red' },
                      { hex: '#2563EB', name: 'Sapphire' },
                      { hex: '#10B981', name: 'Emerald' },
                      { hex: '#8B5CF6', name: 'Violet' },
                      { hex: '#EC4899', name: 'Rose' },
                    ].map((swatch) => {
                      const active =
                        animationSettings.fireworks.color.toLowerCase() ===
                        swatch.hex.toLowerCase();
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          title={swatch.name}
                          aria-label={`Select ${swatch.name} firework color`}
                          onClick={() =>
                            updateAnimationDraft((prev) => ({
                              ...prev,
                              fireworks: { ...prev.fireworks, color: swatch.hex },
                            }))
                          }
                          className={`w-9 h-9 rounded-xl border flex items-center justify-center transition cursor-pointer ${
                            active
                              ? 'border-slate-900 dark:border-white ring-2 ring-indigo-500 ring-offset-1'
                              : 'border-slate-200 dark:border-slate-700 hover:scale-105'
                          }`}
                          style={{ backgroundColor: swatch.hex }}
                        >
                          {active && <Check className="w-4 h-4 text-white drop-shadow-xs" />}
                        </button>
                      );
                    })}

                    <label className="inline-flex items-center gap-2 px-2.5 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200 cursor-pointer hover:border-slate-300">
                      <input
                        type="color"
                        aria-label="Custom fireworks color"
                        value={
                          animationSettings.fireworks.color === 'multicolor'
                            ? '#F59E0B'
                            : animationSettings.fireworks.color
                        }
                        onChange={(e) => {
                          const hex = e.target.value;
                          updateAnimationDraft((prev) => ({
                            ...prev,
                            fireworks: { ...prev.fireworks, color: hex },
                          }));
                        }}
                        className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                      />
                      <span className="font-mono text-xs tabular-nums">
                        {animationSettings.fireworks.color === 'multicolor'
                          ? 'Custom'
                          : animationSettings.fireworks.color.toUpperCase()}
                      </span>
                    </label>
                  </div>
                </div>

                {/* Fireworks Speed */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="fw-speed-range"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black block"
                    >
                      Fireworks Speed
                    </label>
                    <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Rocket ascent velocity and particle expansion pace.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-2.5 sm:gap-4 min-w-0">
                    <input
                      id="fw-speed-range"
                      type="range"
                      min={0.3}
                      max={2.5}
                      step={0.1}
                      value={animationSettings.fireworks.speed}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          fireworks: { ...prev.fireworks, speed: val },
                        }));
                      }}
                      className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-14 sm:w-16 shrink-0 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                      {animationSettings.fireworks.speed.toFixed(1)}x
                    </span>
                  </div>
                </div>

                {/* Fireworks Size */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="fw-size-range"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black block"
                    >
                      Fireworks Size
                    </label>
                    <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Spread radius and spark thickness of each burst.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-2.5 sm:gap-4 min-w-0">
                    <input
                      id="fw-size-range"
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.1}
                      value={animationSettings.fireworks.size}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          fireworks: { ...prev.fireworks, size: val },
                        }));
                      }}
                      className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-14 sm:w-16 shrink-0 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                      {animationSettings.fireworks.size.toFixed(1)}x
                    </span>
                  </div>
                </div>

                {/* Fireworks Transparency */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="fw-alpha-range"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black block"
                    >
                      Animation Transparency
                    </label>
                    <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Master canvas alpha applied across fireworks trails.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-2.5 sm:gap-4 min-w-0">
                    <input
                      id="fw-alpha-range"
                      type="range"
                      min={0.1}
                      max={1.0}
                      step={0.05}
                      value={animationSettings.fireworks.transparency}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          fireworks: { ...prev.fireworks, transparency: val },
                        }));
                      }}
                      className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-14 sm:w-16 shrink-0 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                      {Math.round(animationSettings.fireworks.transparency * 100)}%
                    </span>
                  </div>
                </div>

                {/* Fireworks Showing Interval */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="fw-interval-range"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black block"
                    >
                      Fireworks Showing Interval
                    </label>
                    <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Delay in seconds between automatic celebratory rocket launches.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-2.5 sm:gap-4 min-w-0">
                    <input
                      id="fw-interval-range"
                      type="range"
                      min={1}
                      max={60}
                      step={1}
                      value={animationSettings.fireworks.intervalSeconds}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          fireworks: { ...prev.fireworks, intervalSeconds: val },
                        }));
                      }}
                      className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-20 shrink-0 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                      Every {animationSettings.fireworks.intervalSeconds}s
                    </span>
                  </div>
                </div>
                <AnimationDurationControl
                  idPrefix="fireworks"
                  enabled={animationSettings.fireworks.enabled}
                  startAt={animationSettings.fireworks.startAt}
                  endAt={animationSettings.fireworks.endAt}
                  onChangeSchedule={({ startAt, endAt }) =>
                    updateAnimationDraft((prev) => ({
                      ...prev,
                      fireworks: { ...prev.fireworks, startAt, endAt },
                    }))
                  }
                />
              </div>
            )}

            {/* 3. LAMP SHINING */}
            {isSuperAdmin && activeSubmenuMeta.id === 'animations_lamp' && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800 text-amber-600 dark:text-amber-400 shrink-0">
                      <Flame className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
                        Enable Lamp Shining
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                        Illuminate a corner ceremonial lamp with a warm flickering aura.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (!animationSettings.lamp.enabled) {
                          updateAnimationDraft((prev) => ({
                            ...prev,
                            lamp: { ...prev.lamp, enabled: true },
                          }));
                        }
                        triggerLampShinePulse();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                    >
                      <Sun className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>Shine Pulse Now</span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={animationSettings.lamp.enabled}
                      aria-label="Enable lamp shining animation"
                      onClick={() => {
                        const nextEnabled = !animationSettings.lamp.enabled;
                        void commitAnimationToggle(
                          (prev) => ({
                            ...prev,
                            lamp: { ...prev.lamp, enabled: nextEnabled },
                          }),
                          `Lamp shining animation ${nextEnabled ? 'enabled' : 'turned off'} globally.`
                        );
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-hidden ${
                        animationSettings.lamp.enabled ? 'bg-indigo-600 hc-dark:bg-amber-300 hc-light:bg-black' : 'bg-slate-200 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white hc-dark:bg-black shadow-2xs transition ${
                          animationSettings.lamp.enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Lamp Style */}
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">Lamp Style</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Pick the ceremonial lamp silhouette displayed on screen.
                    </p>
                  </div>
                  <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          id: 'pahana',
                          label: 'Traditional Pahana',
                          desc: 'Classic Sri Lankan brass oil lamp',
                        },
                        {
                          id: 'lantern',
                          label: 'Festive Lantern',
                          desc: 'Warm glowing architectural lantern',
                        },
                        {
                          id: 'diya',
                          label: 'Sacred Diya',
                          desc: 'Terracotta curved vessel flame',
                        },
                        {
                          id: 'beacon',
                          label: 'Radial Beacon',
                          desc: 'Minimalist radiant light orb',
                        },
                      ] as Array<{ id: LampStyle; label: string; desc: string }>
                    ).map((opt) => {
                      const selected = animationSettings.lamp.style === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updateAnimationDraft((prev) => ({
                              ...prev,
                              lamp: { ...prev.lamp, style: opt.id },
                            }))
                          }
                          className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                            selected
                              ? 'border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/40 hc-dark:bg-zinc-900 hc-dark:border-amber-300 hc-light:border-black ring-1 ring-indigo-600 hc-dark:ring-amber-300 hc-light:ring-black'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hc-dark:bg-black hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black">
                              {opt.label}
                            </span>
                            {selected && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 hc-dark:text-amber-300 hc-light:text-black shrink-0" />}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Lamp Colour */}
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black">Lamp Colour</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black mt-0.5">
                      Control flame tint and ambient light halo hue.
                    </p>
                  </div>
                  <div className="md:col-span-7 flex flex-wrap items-center gap-2">
                    {[
                      { hex: '#F59E0B', name: 'Amber Gold' },
                      { hex: '#FB923C', name: 'Warm Flame' },
                      { hex: '#F43F5E', name: 'Crimson Glow' },
                      { hex: '#10B981', name: 'Emerald Light' },
                      { hex: '#38BDF8', name: 'Sky Azure' },
                      { hex: '#A855F7', name: 'Royal Violet' },
                    ].map((swatch) => {
                      const active =
                        animationSettings.lamp.color.toLowerCase() === swatch.hex.toLowerCase();
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          title={swatch.name}
                          aria-label={`Select ${swatch.name} lamp glow color`}
                          onClick={() =>
                            updateAnimationDraft((prev) => ({
                              ...prev,
                              lamp: { ...prev.lamp, color: swatch.hex },
                            }))
                          }
                          className={`w-9 h-9 rounded-xl border flex items-center justify-center transition cursor-pointer ${
                            active
                              ? 'border-slate-900 dark:border-white ring-2 ring-indigo-500 ring-offset-1'
                              : 'border-slate-200 dark:border-slate-700 hover:scale-105'
                          }`}
                          style={{ backgroundColor: swatch.hex }}
                        >
                          {active && <Check className="w-4 h-4 text-white drop-shadow-xs" />}
                        </button>
                      );
                    })}

                    <label className="inline-flex items-center gap-2 px-2.5 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200 cursor-pointer hover:border-slate-300">
                      <input
                        type="color"
                        aria-label="Custom lamp glow color"
                        value={animationSettings.lamp.color}
                        onChange={(e) => {
                          const hex = e.target.value;
                          updateAnimationDraft((prev) => ({
                            ...prev,
                            lamp: { ...prev.lamp, color: hex },
                          }));
                        }}
                        className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                      />
                      <span className="font-mono text-xs tabular-nums">
                        {animationSettings.lamp.color.toUpperCase()}
                      </span>
                    </label>
                  </div>
                </div>

                {/* Lamp Brightness */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="lamp-brightness-range"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black block"
                    >
                      Lamp Brightness
                    </label>
                    <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Radiant halo reach and rotating light ray intensity.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-2.5 sm:gap-4 min-w-0">
                    <input
                      id="lamp-brightness-range"
                      type="range"
                      min={0.2}
                      max={2.0}
                      step={0.1}
                      value={animationSettings.lamp.brightness}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          lamp: { ...prev.lamp, brightness: val },
                        }));
                      }}
                      className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-14 sm:w-16 shrink-0 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                      {Math.round(animationSettings.lamp.brightness * 100)}%
                    </span>
                  </div>
                </div>

                {/* Lamp Size */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="lamp-size-range"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black block"
                    >
                      Lamp Size
                    </label>
                    <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Visual scale factor of the shining lamp overlay.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-2.5 sm:gap-4 min-w-0">
                    <input
                      id="lamp-size-range"
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.05}
                      value={animationSettings.lamp.size}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          lamp: { ...prev.lamp, size: val },
                        }));
                      }}
                      className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-14 sm:w-16 shrink-0 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                      {animationSettings.lamp.size.toFixed(2)}x
                    </span>
                  </div>
                </div>

                {/* Lamp Transparency */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="lamp-alpha-range"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black block"
                    >
                      Animation Transparency
                    </label>
                    <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Overall opacity of the lamp body and outer glow.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-2.5 sm:gap-4 min-w-0">
                    <input
                      id="lamp-alpha-range"
                      type="range"
                      min={0.1}
                      max={1.0}
                      step={0.05}
                      value={animationSettings.lamp.transparency}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          lamp: { ...prev.lamp, transparency: val },
                        }));
                      }}
                      className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-14 sm:w-16 shrink-0 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                      {Math.round(animationSettings.lamp.transparency * 100)}%
                    </span>
                  </div>
                </div>

                {/* Lamp Showing Interval */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="lamp-interval-range"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 hc-light:text-black block"
                    >
                      Lamp Showing Interval
                    </label>
                    <span className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black">
                      Set to 0s to keep glowing continuously, or cycle a 10s shine every N seconds.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-2.5 sm:gap-4 min-w-0">
                    <input
                      id="lamp-interval-range"
                      type="range"
                      min={0}
                      max={120}
                      step={5}
                      value={animationSettings.lamp.intervalSeconds}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          lamp: { ...prev.lamp, intervalSeconds: val },
                        }));
                      }}
                      className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-20 sm:w-24 shrink-0 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white hc-light:text-black tabular-nums">
                      {animationSettings.lamp.intervalSeconds === 0
                        ? 'Continuous'
                        : `Every ${animationSettings.lamp.intervalSeconds}s`}
                    </span>
                  </div>
                </div>
                <AnimationDurationControl
                  idPrefix="lamp"
                  enabled={animationSettings.lamp.enabled}
                  startAt={animationSettings.lamp.startAt}
                  endAt={animationSettings.lamp.endAt}
                  onChangeSchedule={({ startAt, endAt }) =>
                    updateAnimationDraft((prev) => ({
                      ...prev,
                      lamp: { ...prev.lamp, startAt, endAt },
                    }))
                  }
                />
              </div>
            )}

            {/* 4. HEARTS FALLING */}
            {isSuperAdmin && activeSubmenuMeta.id === 'animations_hearts' && (
              <HeartsAnimationPanel
                settings={animationSettings}
                updateDraft={updateAnimationDraft}
                commitToggle={commitAnimationToggle}
              />
            )}

            {/* 5. TRADITIONAL SWEETS FALLING */}
            {isSuperAdmin && activeSubmenuMeta.id === 'animations_sweets' && (
              <SweetsAnimationPanel
                settings={animationSettings}
                updateDraft={updateAnimationDraft}
                commitToggle={commitAnimationToggle}
              />
            )}

            {/* 6. WATERMARK BANNERS */}
            {isSuperAdmin && activeSubmenuMeta.id === 'animations_watermark' && (
              <WatermarkAnimationPanel
                settings={animationSettings}
                updateDraft={updateAnimationDraft}
                commitToggle={commitAnimationToggle}
              />
            )}

            {/* 7. FLOATING LANTERNS */}
            {isSuperAdmin && activeSubmenuMeta.id === 'animations_lanterns' && (
              <LanternsAnimationPanel
                settings={animationSettings}
                updateDraft={updateAnimationDraft}
                commitToggle={commitAnimationToggle}
              />
            )}

            {/* ================= PRIVACY VERTICAL SUBMENUS ================= */}
            {isAdmin && activeCategoryMeta.id === 'privacy' && backupStatus && (
              <div className="px-5 pt-4 sm:px-6">
                <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-800 dark:text-blue-200">
                  {backupStatus}
                </div>
              </div>
            )}

            {isAdmin && activeSubmenuMeta.id === 'privacy_backup' && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 animate-fade-in">
                <div className="px-5 py-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 max-w-lg">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">
                      Export System JSON Backup
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black leading-relaxed">
                      Downloads a full JSON archive containing employee profiles, claim history, and
                      template calibrations.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="inline-flex items-center justify-center gap-2 px-4 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-amber-300 hc-dark:text-black hc-light:bg-black text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export JSON Backup</span>
                  </button>
                </div>

                <div className="px-5 py-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 max-w-lg">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white hc-light:text-black">Restore Data Backup</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black leading-relaxed">
                      Restore claims, employee profiles, and calibrated templates from a saved JSON
                      snapshot.
                    </p>
                  </div>
                  <div className="shrink-0">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-2 px-4 min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Select Backup File</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json"
                      className="hidden"
                      onChange={handleImportBackup}
                    />
                  </div>
                </div>
              </div>
            )}

            {isAdmin && activeSubmenuMeta.id === 'privacy_reset' && (
              <div className="p-5 sm:p-6 animate-fade-in">
                <div className="p-5 rounded-xl bg-rose-50/50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 max-w-lg">
                    <h3 className="text-sm font-semibold text-rose-800 dark:text-rose-200 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                      <span>Factory Reset Local Workspace</span>
                    </h3>
                    <p className="text-xs text-rose-700/80 dark:text-rose-300/90 leading-relaxed">
                      Clears local storage and reverts local application preferences to first-run
                      defaults.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsResetConfirmOpen(true)}
                    className="px-4 min-h-[40px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    Reset Application Data
                  </button>
                </div>
              </div>
            )}

            {/* Sequential Submenu Stepper Footer when category has multiple vertical submenus */}
            {activeCategoryMeta.submenus.length > 1 && (prevSubmenu || nextSubmenu) && (
              <div className="px-4 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40 hc-dark:bg-black hc-light:bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                {prevSubmenu ? (
                  <button
                    type="button"
                    onClick={() => handleSelectSubmenu(activeCategoryMeta.id, prevSubmenu.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hc-dark:text-white hc-light:text-black hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{prevSubmenu.title}</span>
                  </button>
                ) : (
                  <span />
                )}

                {nextSubmenu && (
                  <button
                    type="button"
                    onClick={() => handleSelectSubmenu(activeCategoryMeta.id, nextSubmenu.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hc-dark:text-amber-300 hc-light:text-blue-900 hover:text-indigo-700 transition cursor-pointer"
                  >
                    <span>Next: {nextSubmenu.title}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Modals */}
      <PasswordResetModal
        isOpen={isPasswordModalOpen}
        onPasswordChanged={() => {
          setIsPasswordModalOpen(false);
          refreshUserProfile();
        }}
      />

      <ConfirmationModal
        isOpen={isResetConfirmOpen}
        onClose={() => setIsResetConfirmOpen(false)}
        onConfirm={confirmFactoryReset}
        title="Factory Reset Application"
        message={`WARNING: This will wipe all local ${isOpUser ? 'out of pocket' : 'overtime'} claims, employee profiles, and template customizations, returning the application to first-run state. Are you sure you want to proceed?`}
        confirmText="Confirm Reset"
        cancelText="Cancel"
        variant="danger"
      />

      <ConfirmationModal
        isOpen={isConfirmSaveSettingsOpen}
        onClose={() => setIsConfirmSaveSettingsOpen(false)}
        onConfirm={confirmCommitSaveSettings}
        title="Save Application Settings"
        message="Are you sure you want to save these updated system preferences and printer offsets?"
        confirmText="Save Settings"
        cancelText="Cancel"
        variant="info"
        details={[
          { label: 'Default Branch', value: settings.defaultBranch || 'Headquarters' },
          { label: 'Time Format', value: settings.timeFormat },
          { label: 'Printer X Offset', value: `${settings.globalPrinterOffsetX} mm` },
          { label: 'Printer Y Offset', value: `${settings.globalPrinterOffsetY} mm` },
        ]}
      />

      {isSuperAdmin && (
        <ConfirmationModal
          isOpen={!!categoryToDelete}
          onClose={() => setCategoryToDelete(null)}
          onConfirm={handleConfirmDeleteCategory}
          title="Delete Holiday Category"
          message={`Remove custom category "${categoryToDelete?.name}"? Existing holidays assigned to it will display under Other Holidays.`}
          confirmText="Delete Category"
          cancelText="Cancel"
          variant="danger"
          isLoading={isDeletingCategory}
        />
      )}

      {isSuperAdmin && (
        <ConfirmationModal
          isOpen={isSeedHolidaysModalOpen}
          onClose={() => setIsSeedHolidaysModalOpen(false)}
          onConfirm={handleConfirmSeedHolidays}
          title={`Import Standard ${seedHolidaysYear} Holidays`}
          message={`This will import the official ${seedHolidaysYear} Sri Lankan Public, Poya, and Bank holidays into the Integrated Calendar.`}
          confirmText={`Import ${seedHolidaysYear} Holidays`}
          cancelText="Cancel"
          variant="info"
          isLoading={isSeedingHolidays}
        />
      )}

      {isAdmin && (
        <ConfirmationModal
          isOpen={!!leaveCatToDelete}
          onClose={() => setLeaveCatToDelete(null)}
          onConfirm={handleConfirmDeleteLeaveCategory}
          title="Delete Leave Category"
          message={`Remove "${leaveCatToDelete?.name}" from configured leave categories? Past submitted claims referencing this label will preserve their text.`}
          confirmText="Delete Category"
          cancelText="Cancel"
          variant="danger"
          isLoading={isDeletingLeaveCat}
        />
      )}
    </div>
  );
};

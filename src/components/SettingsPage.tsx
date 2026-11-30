import React, { useState, useRef, useEffect, useMemo } from 'react';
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
} from 'lucide-react';
import { collection, getDocs, query, where, doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { PasswordResetModal } from './PasswordResetModal';
import {
  AppSettings,
  FireworksStyle,
  FirstDayOfWeek,
  FontFamily,
  HolidayCategory,
  HolidayCategoryColorKey,
  LampStyle,
  OTDisplayFormat,
  ScreenAnimationSettings,
  SnowStyle,
  TemplateConfig,
  TimeFormat,
} from '../types';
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
import { saveHoliday, seedStandardHolidays } from '../services/holidayService';
import {
  getSettings,
  saveSettings,
  getEmployees,
  exportAllData,
  importAllData,
  resetAllApplicationData,
  getActiveTemplate,
} from '../utils/storage';
import { DAYS_FULL, DAYS_SHORT } from '../utils/timeCalculations';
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
  broadcastAnimationPreview,
  DEFAULT_SCREEN_ANIMATION_SETTINGS,
  getCachedAnimationSettings,
  saveScreenAnimationSettings,
  subscribeToScreenAnimationSettings,
  triggerFireworksTestBurst,
  triggerLampShinePulse,
} from '../services/animationSettingsService';
import { getCallingName } from '../utils/userNameHelper';

type AdminSettingsCategoryId =
  | 'defaults'
  | 'formatting'
  | 'printer'
  | 'calendar'
  | 'ota'
  | 'animations'
  | 'email_automation'
  | 'workspace'
  | 'privacy';

type UserSettingsCategoryId = 'protection' | 'security' | 'export';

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
    isAdmin ? 'defaults' : 'protection'
  );
  const [activeSubmenu, setActiveSubmenu] = useState<string>(() =>
    isAdmin ? 'defaults_staff' : 'protection_policy'
  );
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({
    defaults: true,
    formatting: true,
    calendar: true,
    email_automation: true,
    ota: true,
    animations: true,
    privacy: true,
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
    return (
      JSON.stringify({
        snow: animationSettings.snow,
        fireworks: animationSettings.fireworks,
        lamp: animationSettings.lamp,
      }) !==
      JSON.stringify({
        snow: savedAnimationSnapshot.snow,
        fireworks: savedAnimationSnapshot.fireworks,
        lamp: savedAnimationSnapshot.lamp,
      })
    );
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
        targetDescription: `Snow (${saved.snow.enabled ? 'On' : 'Off'}), Fireworks (${saved.fireworks.enabled ? 'On' : 'Off'}), Lamp (${saved.lamp.enabled ? 'On' : 'Off'})`,
        beforeState: {
          snow: savedAnimationSnapshot.snow,
          fireworks: savedAnimationSnapshot.fireworks,
          lamp: savedAnimationSnapshot.lamp,
        },
        afterState: {
          snow: saved.snow,
          fireworks: saved.fireworks,
          lamp: saved.lamp,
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
    };
    setAnimationSettings(resetCopy);
    broadcastAnimationPreview(resetCopy);
    setAnimationFeedback(null);
  };

  const handleTurnOffAllAnimations = () => {
    updateAnimationDraft((prev) => ({
      ...prev,
      snow: { ...prev.snow, enabled: false },
      fireworks: { ...prev.fireworks, enabled: false },
      lamp: { ...prev.lamp, enabled: false },
    }));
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
    const unsubAnim = subscribeToScreenAnimationSettings((cfg) => {
      setSavedAnimationSnapshot(cfg);
      if (!isAnimationDirtyRef.current) {
        setAnimationSettings(cfg);
      }
    });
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
      const count = await seedStandardHolidays();
      recordAuditLog({
        action: 'HOLIDAY_IMPORT',
        actionLabel: 'Imported Sri Lanka Standard 2026 Holidays',
        targetType: 'holiday',
        targetDescription: `Imported ${count} public & bank holidays`,
        details: { count },
      });
      setIsSeedHolidaysModalOpen(false);
      showCategoryFeedback('success', `Imported ${count} standard holidays into Integrated Calendar.`);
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
        actionLabel: 'Exported Personal Overtime Claim Records',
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
        subtitle: 'Employee, template & default OT reasons',
        description:
          'Configure default claimant profiles, branch, PDF typography, cloud template, and overtime reasons.',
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
            title: 'Default OT Reasons',
            description: 'Automatic reason text for weekdays, Saturdays, and public holidays.',
          },
        ],
      },
      {
        id: 'formatting',
        group: 'claim',
        title: 'Formatting & Output',
        subtitle: 'Time rules & PDF filename pattern',
        description:
          'Choose 24-hour vs 12-hour input style, overtime duration units, and PDF export naming.',
        icon: FileText,
        iconAccentClass: 'text-sky-600',
        metaText: `${settings.timeFormat === '24h' ? '24-Hour' : '12-Hour'} · ${
          settings.otDisplayFormat === 'hhmm' ? 'HH:MM' : 'Decimal'
        }`,
        submenus: [
          {
            id: 'formatting_time',
            title: 'Time & Duration Rules',
            description: 'Clock display notation and overtime duration unit format.',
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
              subtitle: 'Snow, fireworks & shining lamp',
              description:
                'Configure global ambient snow rainfall, celebratory fireworks, and shining oil lamp effects.',
              icon: Sparkles,
              iconAccentClass: 'text-amber-600',
              metaText: `${
                [
                  animationSettings.snow.enabled,
                  animationSettings.fireworks.enabled,
                  animationSettings.lamp.enabled,
                ].filter(Boolean).length
              } of 3 effects active`,
              submenus: [
                {
                  id: 'animations_snow',
                  title: 'Snow Raining',
                  description:
                    'Control falling snow speed, flake size, crystal style, transparency, and interval.',
                },
                {
                  id: 'animations_fireworks',
                  title: 'Fireworks Showing',
                  description:
                    'Customize burst speed, scale, pattern style, color palette, transparency, and interval.',
                },
                {
                  id: 'animations_lamp',
                  title: 'Lamp Shining',
                  description:
                    'Tune lamp brightness, size, silhouette style, glow color, transparency, and interval.',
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
        iconAccentClass: 'text-emerald-600',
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
    ]
  );

  const userCategories: SettingsCategoryItem[] = useMemo(
    () => [
      {
        id: 'protection',
        group: 'account',
        title: 'Personal Data Protection',
        subtitle: 'Identity & access isolation',
        description:
          'Review your verified PF details, branch assignment, and strict personal claim isolation policies.',
        icon: ShieldCheck,
        iconAccentClass: 'text-emerald-600',
        metaText: `${userProfile?.employeeNumber || userProfile?.pfNumber || 'Staff'} · ${
          userProfile?.branch || 'Head Office'
        }`,
        submenus: [
          {
            id: 'protection_policy',
            title: 'Access Isolation Policy',
            description: 'How your overtime timesheets and claim history stay private.',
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
        description:
          'Keep your overtime claim account secure by updating your personal sign-in password.',
        icon: KeyRound,
        iconAccentClass: 'text-indigo-600',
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
        description:
          'Export a private JSON archive containing exclusively your personal overtime claims and profile.',
        icon: HardDrive,
        iconAccentClass: 'text-blue-600',
        metaText: 'JSON Personal Archive',
        submenus: [
          {
            id: 'export_archive',
            title: 'Personal Claims Archive',
            description: 'Download a JSON copy of your own submitted overtime records.',
          },
        ],
      },
    ],
    [userProfile]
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
    const order: NavGroupId[] = isAdmin ? ['claim', 'workspace', 'security'] : ['account'];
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
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={navQuery}
            onChange={(e) => setNavQuery(e.target.value)}
            placeholder="Filter settings & submenus..."
            aria-label="Filter settings sections"
            className="w-full pl-8 pr-3 h-10 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
          />
        </div>
      )}

      <nav aria-label="Settings vertical navigation" className="space-y-5">
        {groupedNav.length === 0 ? (
          <div className="px-3 py-4 text-xs text-slate-500">
            No settings match &ldquo;{navQuery}&rdquo;.
          </div>
        ) : (
          groupedNav.map((section) => (
            <div key={section.group} className="space-y-1">
              <div className="px-2.5 pb-1 text-xs font-medium text-slate-400">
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
                            ? 'bg-white text-slate-900 font-semibold border border-slate-200/90 shadow-2xs'
                            : 'text-slate-600 font-medium border border-transparent hover:bg-slate-100/80 hover:text-slate-900'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isActiveCat ? cat.iconAccentClass : 'text-slate-400'
                            }`}
                          />
                          <span className="truncate">{cat.title}</span>
                        </span>
                        {hasSubmenus && (
                          <span className="text-slate-400 shrink-0">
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
                        <div className="ml-5 pl-3 border-l border-slate-200 space-y-0.5 py-0.5">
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
                                    ? 'bg-indigo-50/90 text-indigo-700 font-semibold'
                                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 font-medium'
                                }`}
                              >
                                <span className="truncate">{sub.title}</span>
                                {isSubActive && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 shrink-0" />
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
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200/90">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shrink-0 mt-0.5">
            {isAdmin ? <SettingsIcon className="w-5 h-5" /> : <Shield className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 flex-wrap">
              <span>Settings</span>
              <span aria-hidden="true">/</span>
              <span className="text-slate-700">{activeCategoryMeta.title}</span>
              {activeCategoryMeta.submenus.length > 1 && (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="text-indigo-700 font-semibold">{activeSubmenuMeta.title}</span>
                </>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight mt-0.5">
              {isAdmin ? 'Workspace Settings' : 'Account & Privacy Settings'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {isAdmin
                ? 'Manage claim defaults, formatting, calendar rules, automated email triggers, and backups.'
                : 'Manage personal access protection, password security, and private record exports.'}
            </p>
          </div>
        </div>

        {/* Contextual Save / Discard Controls */}
        {isAdmin && isFormSettingsCategory && (
          <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-end">
            {hasUnsavedSettings && (
              <>
                <span className="text-xs font-medium text-amber-700 hidden sm:inline">
                  Unsaved changes
                </span>
                <button
                  type="button"
                  onClick={handleDiscardSettings}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Discard</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => handleSave()}
              className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Changes</span>
            </button>
          </div>
        )}

        {isSuperAdmin && activeCategoryMeta.id === 'animations' && (
          <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-end">
            {hasUnsavedAnimations && (
              <>
                <span className="text-xs font-medium text-amber-700 hidden sm:inline">
                  Live preview active
                </span>
                <button
                  type="button"
                  onClick={handleDiscardAnimations}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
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
              className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingAnimations ? 'Publishing...' : 'Save & Publish'}</span>
            </button>
          </div>
        )}
      </header>

      {saveSuccess && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-xs font-medium text-emerald-800 animate-fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Settings saved and synchronized across your workspace.</span>
        </div>
      )}

      {/* Mobile & Tablet Vertical Accordion Navigation (Zero Horizontal Tabs) */}
      <div className="lg:hidden rounded-2xl border border-slate-200/90 bg-slate-50/70 overflow-hidden">
        <button
          type="button"
          onClick={() => setIsMobileMenuOpen((prev) => !prev)}
          aria-expanded={isMobileMenuOpen}
          className="w-full px-4 min-h-[48px] flex items-center justify-between gap-3 bg-white text-left cursor-pointer"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <ActiveIcon className={`w-4 h-4 shrink-0 ${activeCategoryMeta.iconAccentClass}`} />
            <span className="text-xs font-semibold text-slate-900 truncate">
              {activeCategoryMeta.title}
              {activeCategoryMeta.submenus.length > 1 ? ` · ${activeSubmenuMeta.title}` : ''}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 shrink-0">
            <span>{isMobileMenuOpen ? 'Hide menu' : 'Browse menu'}</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform ${isMobileMenuOpen ? 'rotate-180' : ''}`}
            />
          </span>
        </button>

        {isMobileMenuOpen && (
          <div className="p-3 border-t border-slate-200/80 animate-fade-in">
            {renderVerticalNavTree()}
          </div>
        )}
      </div>

      {/* Desktop Two-Pane Vertical Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[264px_minmax(0,1fr)] gap-6 lg:gap-8 items-start">
        {/* Left Vertical Main Menu + Submenu Rail */}
        <aside className="hidden lg:block sticky top-20 space-y-5">
          {renderVerticalNavTree()}

          {activeCategoryMeta.metaText && (
            <div className="px-3 pt-4 border-t border-slate-200/80 space-y-1">
              <div className="text-xs font-medium text-slate-400">Current preset</div>
              <div className="text-xs font-medium text-slate-700 tabular-nums leading-snug">
                {activeCategoryMeta.metaText}
              </div>
            </div>
          )}
        </aside>

        {/* Right-Hand Modern Submenu Configuration Canvas */}
        <main className="min-w-0">
          <div className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden">
            {/* Active Submenu Header */}
            <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-50 border border-slate-200/80 shrink-0 mt-0.5">
                  <ActiveIcon className={`w-4 h-4 ${activeCategoryMeta.iconAccentClass}`} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 tracking-tight">
                    {activeCategoryMeta.submenus.length > 1
                      ? activeSubmenuMeta.title
                      : activeCategoryMeta.title}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    {activeCategoryMeta.submenus.length > 1
                      ? activeSubmenuMeta.description
                      : activeCategoryMeta.description}
                  </p>
                </div>
              </div>

              {activeCategoryMeta.submenus.length > 1 && (
                <div className="text-xs font-medium text-slate-500 tabular-nums shrink-0">
                  Section {activeSubIndex + 1} of {activeCategoryMeta.submenus.length}
                </div>
              )}
            </div>

            {/* ================= STANDARD USER SUBMENUS ================= */}
            {!isAdmin && activeSubmenuMeta.id === 'protection_policy' && (
              <div className="p-5 sm:p-6 space-y-5 animate-fade-in">
                <div className="p-4 sm:p-5 rounded-xl bg-emerald-50/50 border border-emerald-200/80 flex items-start gap-3.5">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Strict Personal Access Isolation
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      In compliance with corporate data protection standards, all timesheet
                      submissions and overtime calculations are strictly private to your account.
                      Regular staff members cannot access, view, or search other employees&apos;
                      claims or records.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-xs font-semibold text-slate-800">Private Claim Scope</div>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Queries and exports are scoped directly to your verified account ID and PF
                      number.
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-xs font-semibold text-slate-800">Audit Logged Access</div>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Personal exports and credential updates are securely logged for account
                      protection.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {!isAdmin && activeSubmenuMeta.id === 'protection_profile' && (
              <div className="divide-y divide-slate-100 animate-fade-in">
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800">Staff Name</div>
                    <div className="text-xs text-slate-500">Registered account display name</div>
                  </div>
                  <div className="md:col-span-7 text-sm font-semibold text-slate-900">
                    {getCallingName(userProfile, 'Staff Member')}
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800">
                      PF Number (Username)
                    </div>
                    <div className="text-xs text-slate-500">Unique staff login identifier</div>
                  </div>
                  <div className="md:col-span-7 text-sm font-semibold text-indigo-700 font-mono tabular-nums">
                    {userProfile?.employeeNumber || userProfile?.pfNumber || 'PF Number'}
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800">
                      Designation &amp; Department
                    </div>
                    <div className="text-xs text-slate-500">Assigned operational unit</div>
                  </div>
                  <div className="md:col-span-7 text-sm font-medium text-slate-700">
                    {userProfile?.designation || 'Staff Member'} &middot;{' '}
                    {userProfile?.department || 'Operations'}
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800">Branch / Office</div>
                    <div className="text-xs text-slate-500">Primary reporting branch</div>
                  </div>
                  <div className="md:col-span-7 text-sm font-medium text-slate-700">
                    {userProfile?.branch || 'Head Office'}
                  </div>
                </div>
              </div>
            )}

            {!isAdmin && activeSubmenuMeta.id === 'security_password' && (
              <div className="p-5 sm:p-6 animate-fade-in">
                <div className="p-5 rounded-xl bg-slate-50/80 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 max-w-lg">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Personal Password Management
                    </h3>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Update your personal sign-in password at any time to keep your overtime claim
                      submissions protected.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsPasswordModalOpen(true)}
                    className="inline-flex items-center justify-center gap-2 px-4 min-h-[42px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Change Password</span>
                  </button>
                </div>
              </div>
            )}

            {!isAdmin && activeSubmenuMeta.id === 'export_archive' && (
              <div className="p-5 sm:p-6 space-y-4 animate-fade-in">
                <div className="p-5 rounded-xl bg-slate-50/80 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 max-w-lg">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Export My Personal Claims Archive
                    </h3>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Downloads a JSON archive containing exclusively your personal profile and
                      overtime claims created by {getCallingName(userProfile, 'you')}. No other
                      staff records are included.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportMyPersonalData}
                    className="inline-flex items-center justify-center gap-2 px-4 min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export My Data</span>
                  </button>
                </div>

                {personalBackupStatus && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{personalBackupStatus}</span>
                  </div>
                )}
              </div>
            )}

            {/* ================= ADMIN SUBMENU 1: FORM DEFAULTS ================= */}
            {isAdmin && activeSubmenuMeta.id === 'defaults_staff' && (
              <form onSubmit={handleSave} className="divide-y divide-slate-100 animate-fade-in">
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="defaultEmployeeId"
                      className="block text-xs font-semibold text-slate-800"
                    >
                      Default Claimant Employee
                    </label>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Pre-selected staff member when opening a new claim draft.
                    </p>
                  </div>
                  <div className="md:col-span-7">
                    <select
                      id="defaultEmployeeId"
                      value={settings.defaultEmployeeId || ''}
                      onChange={(e) =>
                        setSettings({ ...settings, defaultEmployeeId: e.target.value || undefined })
                      }
                      className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                    >
                      <option value="">-- None (Choose per claim) --</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.name} ({emp.employeeNumber})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Organization Unit &amp; Branch</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Default department and branch header printed on generated overtime forms.
                    </p>
                  </div>
                  <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Department
                      </label>
                      <input
                        type="text"
                        value={settings.defaultDepartment}
                        onChange={(e) =>
                          setSettings({ ...settings, defaultDepartment: e.target.value })
                        }
                        className="w-full h-10 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Branch / Office
                      </label>
                      <input
                        type="text"
                        value={settings.defaultBranch}
                        onChange={(e) =>
                          setSettings({ ...settings, defaultBranch: e.target.value })
                        }
                        className="w-full h-10 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                      />
                    </div>
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 bg-slate-50/70 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500">
                    {hasUnsavedSettings ? 'Unsaved changes pending.' : 'All defaults saved.'}
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Defaults</span>
                  </button>
                </div>
              </form>
            )}

            {isAdmin && activeSubmenuMeta.id === 'defaults_template' && (
              <form onSubmit={handleSave} className="divide-y divide-slate-100 animate-fade-in">
                {/* Interactive Font Specimen Cards */}
                <div className="px-5 py-5 sm:px-6 space-y-3">
                  <div className="flex items-center gap-2">
                    <Type className="w-4 h-4 text-indigo-600" />
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900">
                        Default PDF Font Family
                      </h3>
                      <p className="text-xs text-slate-500">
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
                              ? 'bg-indigo-50/60 border-indigo-600 ring-1 ring-indigo-600'
                              : 'bg-slate-50/50 border-slate-200 hover:bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={`text-lg font-bold text-slate-900 tabular-nums ${font.sampleClass}`}
                            >
                              Aa 02:30
                            </span>
                            {selected && (
                              <Check className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                            )}
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-slate-900">
                              {font.label}{' '}
                              <span className="font-normal text-slate-500">&middot; {font.badge}</span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-1 leading-snug">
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
                    <h3 className="text-xs font-semibold text-slate-900">
                      Default Form Template (Cloud)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Select the organization template loaded by default on new overtime claims.
                    </p>
                  </div>

                  <div className="divide-y divide-slate-100 border border-slate-200/90 rounded-xl overflow-hidden">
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
                            isSelected ? 'bg-indigo-50/50' : 'bg-white hover:bg-slate-50/80'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-semibold text-slate-900">
                                {t.name}
                              </span>
                              {t.isDefault && (
                                <span className="text-xs font-medium text-indigo-700">
                                  &middot; Organization Default
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Page calibration layout &middot; {t.fields?.length ?? 0} mapped fields
                            </div>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-indigo-600 border-indigo-600 text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 bg-slate-50/70 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500">
                    {hasUnsavedSettings ? 'Unsaved changes pending.' : 'All defaults saved.'}
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Defaults</span>
                  </button>
                </div>
              </form>
            )}

            {isAdmin && activeSubmenuMeta.id === 'defaults_reasons' && (
              <form onSubmit={handleSave} className="divide-y divide-slate-100 animate-fade-in">
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <Tag className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Weekdays (Mon - Fri)</span>
                    </label>
                    <p className="text-xs text-slate-500 mt-0.5">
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
                      placeholder="e.g. Regular Overtime"
                      className="w-full h-10 rounded-xl border border-slate-200 px-3 text-xs text-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                    />
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label className="block text-xs font-semibold text-slate-800">
                      Saturdays Reason
                    </label>
                    <p className="text-xs text-slate-500 mt-0.5">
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
                      className="w-full h-10 rounded-xl border border-slate-200 px-3 text-xs text-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                    />
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label className="block text-xs font-semibold text-slate-800">
                      Holidays &amp; Sundays Reason
                    </label>
                    <p className="text-xs text-slate-500 mt-0.5">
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
                      className="w-full h-10 rounded-xl border border-slate-200 px-3 text-xs text-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                    />
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 bg-slate-50/70 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500">
                    {hasUnsavedSettings ? 'Unsaved changes pending.' : 'All defaults saved.'}
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Defaults</span>
                  </button>
                </div>
              </form>
            )}

            {/* ================= ADMIN SUBMENU 2: FORMATTING & OUTPUT ================= */}
            {isAdmin && activeSubmenuMeta.id === 'formatting_time' && (
              <form onSubmit={handleSave} className="divide-y divide-slate-100 animate-fade-in">
                {/* Interactive Time Format Cards */}
                <div className="px-5 py-5 sm:px-6 space-y-3">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-sky-600" />
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900">Time Input Format</h3>
                      <p className="text-xs text-slate-500">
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
                              ? 'bg-indigo-50/60 border-indigo-600 ring-1 ring-indigo-600'
                              : 'bg-slate-50/50 border-slate-200 hover:bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {opt.title}
                            </span>
                            {selected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                          </div>
                          <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                            {opt.sample}
                          </div>
                          <p className="text-[11px] text-slate-500 leading-snug">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Interactive Overtime Duration Display Cards */}
                <div className="px-5 py-5 sm:px-6 space-y-3">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900">
                      Overtime Duration Display
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Choose how calculated overtime hours are summarized across totals and PDFs.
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
                              ? 'bg-indigo-50/60 border-indigo-600 ring-1 ring-indigo-600'
                              : 'bg-slate-50/50 border-slate-200 hover:bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {opt.title}
                            </span>
                            {selected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                          </div>
                          <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                            {opt.sample}
                          </div>
                          <p className="text-[11px] text-slate-500 leading-snug">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 bg-slate-50/70 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500">
                    {hasUnsavedSettings ? 'Unsaved changes pending.' : 'All formatting saved.'}
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Formatting</span>
                  </button>
                </div>
              </form>
            )}

            {isAdmin && activeSubmenuMeta.id === 'formatting_filename' && (
              <form onSubmit={handleSave} className="divide-y divide-slate-100 animate-fade-in">
                <div className="px-5 py-5 sm:px-6 space-y-4">
                  <div className="space-y-1">
                    <label
                      htmlFor="pdfFilenamePattern"
                      className="block text-xs font-semibold text-slate-900"
                    >
                      PDF Generated Filename Pattern
                    </label>
                    <p className="text-xs text-slate-500">
                      Customize automatic file naming when downloading or exporting overtime claim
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
                    className="w-full h-11 rounded-xl border border-slate-200 px-3.5 text-xs text-slate-900 font-mono focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-slate-500">Insert token:</span>
                    {['[EmployeeName]', '[Month]', '[Year]'].map((token) => (
                      <button
                        key={token}
                        type="button"
                        onClick={() => appendFilenameToken(token)}
                        className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-lg border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-200 text-xs font-mono text-slate-700 hover:text-indigo-700 transition cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>{token}</span>
                      </button>
                    ))}
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/80 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-slate-400">
                        Live sample output
                      </div>
                      <div className="font-mono text-xs font-semibold text-slate-900 truncate mt-0.5">
                        {sampleFilenamePreview}
                      </div>
                    </div>
                    <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 bg-slate-50/70 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500">
                    {hasUnsavedSettings ? 'Unsaved changes pending.' : 'All formatting saved.'}
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Formatting</span>
                  </button>
                </div>
              </form>
            )}

            {/* ================= ADMIN SUBMENU 3: PRINTER CALIBRATION ================= */}
            {isAdmin && activeSubmenuMeta.id === 'printer_calibration' && (
              <form onSubmit={handleSave} className="divide-y divide-slate-100 animate-fade-in">
                <div className="p-5 sm:p-6 grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  {/* Steppers */}
                  <div className="xl:col-span-7 space-y-5">
                    <div className="space-y-2">
                      <label
                        htmlFor="globalPrinterOffsetX"
                        className="block text-xs font-semibold text-slate-900"
                      >
                        Horizontal Offset (X mm)
                      </label>
                      <p className="text-xs text-slate-500">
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
                          className="h-10 w-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center transition cursor-pointer shrink-0"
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
                          className="flex-1 h-10 rounded-xl border border-slate-200 px-3 font-mono tabular-nums text-center text-xs font-semibold text-slate-900 bg-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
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
                          className="h-10 w-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center transition cursor-pointer shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor="globalPrinterOffsetY"
                        className="block text-xs font-semibold text-slate-900"
                      >
                        Vertical Offset (Y mm)
                      </label>
                      <p className="text-xs text-slate-500">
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
                          className="h-10 w-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center transition cursor-pointer shrink-0"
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
                          className="flex-1 h-10 rounded-xl border border-slate-200 px-3 font-mono tabular-nums text-center text-xs font-semibold text-slate-900 bg-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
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
                          className="h-10 w-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center transition cursor-pointer shrink-0"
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
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700 transition cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset both offsets to 0.0 mm</span>
                      </button>
                    )}
                  </div>

                  {/* Live A4 Sheet Alignment Preview */}
                  <div className="xl:col-span-5 p-4 rounded-xl bg-slate-50/90 border border-slate-200/80 flex flex-col items-center gap-3">
                    <div className="w-full flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                        <Crosshair className="w-3.5 h-3.5 text-violet-600" />
                        <span>Live A4 Sheet Preview</span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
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

                    <p className="text-[11px] text-slate-500 text-center">
                      210 &times; 297 mm A4 reference overlay
                    </p>
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 bg-slate-50/70 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500">
                    {hasUnsavedSettings ? 'Unsaved changes pending.' : 'All offsets saved.'}
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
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
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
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
                    <CalendarDays className="w-4 h-4 text-amber-600" />
                    <span className="text-xs font-semibold text-slate-900">
                      Select Calendar Week Start Day
                    </span>
                  </div>
                  <span className="text-xs font-medium text-indigo-700">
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
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : isSunday
                            ? 'bg-rose-50/70 border-rose-200 text-rose-700 hover:bg-rose-100/70'
                            : isSaturday
                            ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200/70'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <span>{dayName}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-2.5">
                  <span className="block text-xs font-medium text-slate-600">
                    Weekly Column Order Preview
                  </span>
                  <div className="grid grid-cols-7 gap-1.5 text-center">
                    {weekPreviewColumns.map((col) => (
                      <div
                        key={col.short}
                        className={`py-2 rounded-lg text-xs font-semibold border ${
                          col.isSunday
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : col.isSaturday
                            ? 'bg-slate-100 text-slate-700 border-slate-200'
                            : 'bg-white text-slate-600 border-slate-200'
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
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {holidayCategories.map((cat) => {
                    const theme = getHolidayColorTheme(cat.color);
                    const draftName = categoryNameEdits[cat.id] ?? cat.name;
                    const hasNameChanged =
                      draftName.trim() !== '' && draftName.trim() !== cat.name;

                    return (
                      <div key={cat.id} className="p-4 bg-white space-y-3">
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
                              className="flex-1 min-w-0 h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-hidden"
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
                            <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-500">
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
                                className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                title={`Delete ${cat.name}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-slate-500 mr-1">Color:</span>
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
                                    ? 'ring-2 ring-offset-2 ring-slate-900 scale-110'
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
                  className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-3"
                >
                  <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <Palette className="w-4 h-4 text-indigo-600" />
                    <span>Add Custom Holiday Category</span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-5">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Category Name
                      </label>
                      <input
                        type="text"
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        placeholder="e.g. Company Holiday, Regional"
                        className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-hidden"
                      />
                    </div>

                    <div className="md:col-span-5">
                      <span className="block text-xs font-medium text-slate-600 mb-1.5">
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
                                  ? 'ring-2 ring-offset-1 ring-slate-900 scale-110'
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
                        className="w-full inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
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
                  className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-3"
                >
                  <div className="text-xs font-semibold text-slate-900">Quick Add Calendar Date</div>
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-3">
                      <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                      <input
                        type="date"
                        value={quickHolidayDate}
                        onChange={(e) => setQuickHolidayDate(e.target.value)}
                        className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 tabular-nums"
                      />
                    </div>
                    <div className="md:col-span-4">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Holiday Name
                      </label>
                      <input
                        type="text"
                        value={quickHolidayName}
                        onChange={(e) => setQuickHolidayName(e.target.value)}
                        placeholder="e.g. Company Anniversary"
                        className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Category
                      </label>
                      <select
                        value={quickHolidayCategory}
                        onChange={(e) => setQuickHolidayCategory(e.target.value)}
                        className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900"
                      >
                        {holidayCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <button
                        type="submit"
                        disabled={isAddingQuickHoliday}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{isAddingQuickHoliday ? 'Adding...' : 'Add Date'}</span>
                      </button>
                    </div>
                  </div>
                </form>

                <div className="p-4 rounded-xl border border-slate-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-slate-900">
                      2026 Sri Lanka Standard Holiday Seed
                    </div>
                    <p className="text-xs text-slate-500">
                      Automatically populate official Public, Poya, and Bank holidays into the
                      Integrated Calendar.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsSeedHolidaysModalOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[40px] rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold transition cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Import 2026 Holidays</span>
                  </button>
                </div>
              </div>
            )}

            {/* ================= AUTOMATED EMAIL VERTICAL SUBMENUS ================= */}
            {isAdmin && activeCategoryMeta.id === 'email_automation' && makeEmailFeedback && (
              <div className="px-5 pt-4 sm:px-6">
                <div
                  className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                    makeEmailFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {makeEmailFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <span>{makeEmailFeedback.text}</span>
                </div>
              </div>
            )}

            {isAdmin && activeSubmenuMeta.id === 'email_triggers' && (
              <div className="p-5 sm:p-6 space-y-4 animate-fade-in">
                <div className="divide-y divide-slate-100 border border-slate-200/90 rounded-xl overflow-hidden">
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
                        className={`px-4 py-4 bg-white flex items-center justify-between gap-4 ${
                          isSavingThis ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold text-slate-900">
                              {item.title}
                            </span>
                            <span className="text-xs font-mono text-slate-400">
                              &middot; {item.eventKey}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5 leading-snug">{item.desc}</p>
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
                            enabled ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`w-5 h-5 rounded-full bg-white shadow-xs transform transition-transform ${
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
                  <div className="text-xs font-semibold text-slate-900">
                    Choose Email Template (Vertical List)
                  </div>
                  <p className="text-xs text-slate-500">
                    Select any automated template below and send a live HTML preview.
                  </p>
                </div>

                {/* Vertical Template Selector List */}
                <div className="divide-y divide-slate-100 border border-slate-200/90 rounded-xl overflow-hidden">
                  {EMAIL_TEMPLATE_OPTIONS.map((tpl) => {
                    const selected = testEmailTemplateMode === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setTestEmailTemplateMode(tpl.id)}
                        className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                          selected ? 'bg-indigo-50/50' : 'bg-white hover:bg-slate-50/80'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900">{tpl.label}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">{tpl.desc}</div>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            selected
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'border-slate-300 bg-white'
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
                    className="flex-1 h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
                  />
                  <button
                    type="submit"
                    disabled={isSendingTestEmail}
                    className="inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isSendingTestEmail ? 'Sending Preview...' : 'Send Test Email'}</span>
                  </button>
                </div>
              </form>
            )}

            {isAdmin && activeSubmenuMeta.id === 'email_webhook' && (
              <div className="divide-y divide-slate-100 animate-fade-in">
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800">Active Endpoint</div>
                    <div className="text-xs text-slate-500">Make webhook integration URL</div>
                  </div>
                  <div className="md:col-span-7 space-y-1">
                    <div className="text-xs font-semibold text-emerald-700">
                      Active &middot; {makeWebhookInfo.host} &middot; No Gmail Required
                    </div>
                    <div className="font-mono text-xs font-semibold text-slate-900 break-all tabular-nums">
                      {makeWebhookInfo.maskedUrl}
                    </div>
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800">
                      Recommended Field Mapping
                    </div>
                    <div className="text-xs text-slate-500">
                      Preserve responsive cards and diff tables in Make&apos;s email module.
                    </div>
                  </div>
                  <div className="md:col-span-7 text-xs text-slate-700 space-y-1.5">
                    <div>
                      <strong>To:</strong> <code className="font-mono text-slate-900">to</code>{' '}
                      &middot; <strong>Subject:</strong>{' '}
                      <code className="font-mono text-slate-900">subject</code>
                    </div>
                    <div>
                      <strong>Content Type:</strong>{' '}
                      <span className="font-semibold text-indigo-700">HTML</span> &middot;{' '}
                      <strong>Body:</strong> <code className="font-mono text-slate-900">html</code>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ================= GOOGLE DRIVE PREVIEW ================= */}
            {isAdmin && activeSubmenuMeta.id === 'workspace_drive' && (
              <div className="divide-y divide-slate-100 animate-fade-in">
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
                      <div className="text-sm font-semibold text-slate-900">
                        Google Drive PDF Viewer
                      </div>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Uploads generated A4 PDF claim forms to Google Drive for interactive in-site
                        zoom, print, and export previews. Scope:{' '}
                        <code className="font-mono">drive.file</code>.
                      </p>
                    </div>
                  </div>
                  <div className="text-xs font-semibold shrink-0">
                    <span className={isGoogleConnected ? 'text-emerald-700' : 'text-slate-500'}>
                      {isGoogleConnected ? 'Connected' : 'Not connected'}
                    </span>
                  </div>
                </div>

                {googleWorkspaceMessage && (
                  <div className="px-5 py-3.5 sm:px-6">
                    <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800">
                      {googleWorkspaceMessage}
                    </div>
                  </div>
                )}

                <div className="px-5 py-4 sm:px-6 bg-slate-50/60 flex items-center justify-between flex-wrap gap-3">
                  {!isGoogleConnected ? (
                    <>
                      <span className="text-xs text-slate-500">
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
                      <span className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5">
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
                        className="px-3.5 min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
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
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{otaFeedback.text}</span>
                </div>
              </div>
            )}

            {isSuperAdmin && activeSubmenuMeta.id === 'ota_status' && (
              <div className="divide-y divide-slate-100 animate-fade-in">
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800">
                      Running In This Tab
                    </div>
                    <div className="text-xs text-slate-500">
                      Verifies <code className="font-mono">/version.json</code> &amp; Service Worker
                      cache.
                    </div>
                  </div>
                  <div className="md:col-span-7 space-y-1">
                    <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                      v{otaState.currentVersion}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      Commit{' '}
                      <span className="font-mono font-medium text-slate-700">
                        {otaState.currentCommitSha}
                      </span>{' '}
                      &middot; Built {new Date(otaState.currentBuildTime).toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800">
                      Latest Firestore Broadcast Signal
                    </div>
                    <div className="text-xs text-slate-500">
                      Real-time release manifest listened to by open browser tabs.
                    </div>
                  </div>
                  <div className="md:col-span-7 space-y-1">
                    <div className="font-mono text-sm font-bold text-indigo-700 tabular-nums">
                      {otaState.remoteRelease?.version || 'Not published yet'}
                    </div>
                    <div className="text-xs text-slate-500">
                      {otaState.remoteRelease?.updatedAt
                        ? `Published ${new Date(
                            otaState.remoteRelease.updatedAt
                          ).toLocaleString()} by ${otaState.remoteRelease.updatedBy || 'System'}`
                        : 'Push via GitHub Actions or broadcast manually in Broadcast Release.'}
                    </div>
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 bg-slate-50/60 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500">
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
                    className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[40px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isCheckingOta ? 'animate-spin' : ''}`} />
                    <span>{isCheckingOta ? 'Checking...' : 'Check Now'}</span>
                  </button>
                </div>
              </div>
            )}

            {isSuperAdmin && activeSubmenuMeta.id === 'ota_broadcast' && (
              <div className="divide-y divide-slate-100 animate-fade-in">
                <div className="p-5 sm:p-6 space-y-3">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900">
                      Broadcast Instant Update Signal
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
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
                      className="flex-1 h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden"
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
                      className="inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-60"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>{isBroadcastingOta ? 'Broadcasting...' : 'Broadcast Update'}</span>
                    </button>
                  </div>
                </div>

                <div className="px-5 py-4 sm:px-6 text-xs text-slate-600 space-y-1 bg-slate-50/50">
                  <div className="font-semibold text-slate-800">
                    Automatic GitHub + Vercel Push Setup
                  </div>
                  <p className="leading-relaxed">
                    Add a repository secret named{' '}
                    <code className="font-mono text-slate-900">FIREBASE_SERVICE_ACCOUNT_JSON</code>{' '}
                    to automatically notify Firestore as soon as Vercel production deploys finish.
                  </p>
                </div>
              </div>
            )}

            {/* ================= SCREEN ANIMATIONS SUBMENUS (SUPER ADMIN) ================= */}
            {isSuperAdmin && activeCategoryMeta.id === 'animations' && (
              <div className="px-5 py-3.5 sm:px-6 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-600 leading-relaxed">
                  Changes preview live on your screen right away. Click{' '}
                  <span className="font-semibold text-slate-900">Save &amp; Publish</span> to apply
                  across all users.
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleTurnOffAllAnimations}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <Power className="w-3.5 h-3.5 text-slate-500" />
                    <span>Turn Off All</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetAnimationDefaults}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                    <span>Reset Defaults</span>
                  </button>
                </div>
              </div>
            )}

            {isSuperAdmin && activeCategoryMeta.id === 'animations' && animationFeedback && (
              <div className="px-5 pt-4 sm:px-6">
                <div
                  className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                    animationFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{animationFeedback.text}</span>
                </div>
              </div>
            )}

            {/* 1. SNOW RAINING */}
            {isSuperAdmin && activeSubmenuMeta.id === 'animations_snow' && (
              <div className="divide-y divide-slate-100 animate-fade-in">
                <div className="px-5 py-4 sm:px-6 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 border border-sky-200/80 text-sky-600 shrink-0">
                      <Snowflake className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        Enable Snow Raining
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Display ambient snowfall gently across the application viewport.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={animationSettings.snow.enabled}
                    aria-label="Enable snow raining animation"
                    onClick={() =>
                      updateAnimationDraft((prev) => ({
                        ...prev,
                        snow: { ...prev.snow, enabled: !prev.snow.enabled },
                      }))
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-hidden ${
                      animationSettings.snow.enabled ? 'bg-indigo-600' : 'bg-slate-200'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-2xs transition ${
                        animationSettings.snow.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Snow Style */}
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800">Snow Style</div>
                    <p className="text-xs text-slate-500 mt-0.5">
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
                              ? 'border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {opt.label}
                            </span>
                            {selected && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">{opt.desc}</div>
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
                      className="text-xs font-semibold text-slate-800 block"
                    >
                      Raining Speed
                    </label>
                    <span className="text-xs text-slate-500">
                      Fall velocity &amp; gentle lateral wind drift.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-4">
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
                      className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {animationSettings.snow.speed.toFixed(1)}x
                    </span>
                  </div>
                </div>

                {/* Snow Size */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="snow-size-range"
                      className="text-xs font-semibold text-slate-800 block"
                    >
                      Snow Size
                    </label>
                    <span className="text-xs text-slate-500">
                      Base flake radius from fine flurry to large flakes.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-4">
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
                      className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {animationSettings.snow.size} px
                    </span>
                  </div>
                </div>

                {/* Snow Transparency */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="snow-alpha-range"
                      className="text-xs font-semibold text-slate-800 block"
                    >
                      Animation Transparency
                    </label>
                    <span className="text-xs text-slate-500">
                      Opacity of falling snow over application forms.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-4">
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
                      className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {Math.round(animationSettings.snow.transparency * 100)}%
                    </span>
                  </div>
                </div>

                {/* Snow Interval */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="snow-interval-range"
                      className="text-xs font-semibold text-slate-800 block"
                    >
                      Snow Interval
                    </label>
                    <span className="text-xs text-slate-500">
                      Set to 0s for continuous rain, or schedule periodic 12s snow flurries.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-4">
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
                      className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-24 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {animationSettings.snow.intervalSeconds === 0
                        ? 'Continuous'
                        : `Every ${animationSettings.snow.intervalSeconds}s`}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* 2. FIREWORKS SHOWING */}
            {isSuperAdmin && activeSubmenuMeta.id === 'animations_fireworks' && (
              <div className="divide-y divide-slate-100 animate-fade-in">
                <div className="px-5 py-4 sm:px-6 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 border border-rose-200/80 text-rose-600 shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        Enable Fireworks Showing
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Launch celebratory particle fireworks smoothly above the workspace.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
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
                      className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 text-rose-600" />
                      <span>Launch Test Burst</span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={animationSettings.fireworks.enabled}
                      aria-label="Enable fireworks showing animation"
                      onClick={() =>
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          fireworks: { ...prev.fireworks, enabled: !prev.fireworks.enabled },
                        }))
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-hidden ${
                        animationSettings.fireworks.enabled ? 'bg-indigo-600' : 'bg-slate-200'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-2xs transition ${
                          animationSettings.fireworks.enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Fireworks Style */}
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800">Fireworks Style</div>
                    <p className="text-xs text-slate-500 mt-0.5">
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
                              ? 'border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {opt.label}
                            </span>
                            {selected && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Fireworks Colour */}
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800">Fireworks Colour</div>
                    <p className="text-xs text-slate-500 mt-0.5">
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
                          ? 'border-indigo-600 bg-indigo-50/60 text-indigo-700 ring-1 ring-indigo-600'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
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
                              ? 'border-slate-900 ring-2 ring-indigo-500 ring-offset-1'
                              : 'border-slate-200 hover:scale-105'
                          }`}
                          style={{ backgroundColor: swatch.hex }}
                        >
                          {active && <Check className="w-4 h-4 text-white drop-shadow-xs" />}
                        </button>
                      );
                    })}

                    <label className="inline-flex items-center gap-2 px-2.5 h-9 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 cursor-pointer hover:border-slate-300">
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
                      className="text-xs font-semibold text-slate-800 block"
                    >
                      Fireworks Speed
                    </label>
                    <span className="text-xs text-slate-500">
                      Rocket ascent velocity and particle expansion pace.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-4">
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
                      className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {animationSettings.fireworks.speed.toFixed(1)}x
                    </span>
                  </div>
                </div>

                {/* Fireworks Size */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="fw-size-range"
                      className="text-xs font-semibold text-slate-800 block"
                    >
                      Fireworks Size
                    </label>
                    <span className="text-xs text-slate-500">
                      Spread radius and spark thickness of each burst.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-4">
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
                      className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {animationSettings.fireworks.size.toFixed(1)}x
                    </span>
                  </div>
                </div>

                {/* Fireworks Transparency */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="fw-alpha-range"
                      className="text-xs font-semibold text-slate-800 block"
                    >
                      Animation Transparency
                    </label>
                    <span className="text-xs text-slate-500">
                      Master canvas alpha applied across fireworks trails.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-4">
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
                      className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {Math.round(animationSettings.fireworks.transparency * 100)}%
                    </span>
                  </div>
                </div>

                {/* Fireworks Showing Interval */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="fw-interval-range"
                      className="text-xs font-semibold text-slate-800 block"
                    >
                      Fireworks Showing Interval
                    </label>
                    <span className="text-xs text-slate-500">
                      Delay in seconds between automatic celebratory rocket launches.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-4">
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
                      className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-20 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      Every {animationSettings.fireworks.intervalSeconds}s
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* 3. LAMP SHINING */}
            {isSuperAdmin && activeSubmenuMeta.id === 'animations_lamp' && (
              <div className="divide-y divide-slate-100 animate-fade-in">
                <div className="px-5 py-4 sm:px-6 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 border border-amber-200/80 text-amber-600 shrink-0">
                      <Flame className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        Enable Lamp Shining
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Illuminate a corner ceremonial lamp with a warm flickering aura.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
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
                      className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                    >
                      <Sun className="w-3.5 h-3.5 text-amber-600" />
                      <span>Shine Pulse Now</span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={animationSettings.lamp.enabled}
                      aria-label="Enable lamp shining animation"
                      onClick={() =>
                        updateAnimationDraft((prev) => ({
                          ...prev,
                          lamp: { ...prev.lamp, enabled: !prev.lamp.enabled },
                        }))
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-hidden ${
                        animationSettings.lamp.enabled ? 'bg-indigo-600' : 'bg-slate-200'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-2xs transition ${
                          animationSettings.lamp.enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Lamp Style */}
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800">Lamp Style</div>
                    <p className="text-xs text-slate-500 mt-0.5">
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
                              ? 'border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {opt.label}
                            </span>
                            {selected && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Lamp Colour */}
                <div className="px-5 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                  <div className="md:col-span-5">
                    <div className="text-xs font-semibold text-slate-800">Lamp Colour</div>
                    <p className="text-xs text-slate-500 mt-0.5">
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
                              ? 'border-slate-900 ring-2 ring-indigo-500 ring-offset-1'
                              : 'border-slate-200 hover:scale-105'
                          }`}
                          style={{ backgroundColor: swatch.hex }}
                        >
                          {active && <Check className="w-4 h-4 text-white drop-shadow-xs" />}
                        </button>
                      );
                    })}

                    <label className="inline-flex items-center gap-2 px-2.5 h-9 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 cursor-pointer hover:border-slate-300">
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
                      className="text-xs font-semibold text-slate-800 block"
                    >
                      Lamp Brightness
                    </label>
                    <span className="text-xs text-slate-500">
                      Radiant halo reach and rotating light ray intensity.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-4">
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
                      className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {Math.round(animationSettings.lamp.brightness * 100)}%
                    </span>
                  </div>
                </div>

                {/* Lamp Size */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="lamp-size-range"
                      className="text-xs font-semibold text-slate-800 block"
                    >
                      Lamp Size
                    </label>
                    <span className="text-xs text-slate-500">
                      Visual scale factor of the shining lamp overlay.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-4">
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
                      className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {animationSettings.lamp.size.toFixed(2)}x
                    </span>
                  </div>
                </div>

                {/* Lamp Transparency */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="lamp-alpha-range"
                      className="text-xs font-semibold text-slate-800 block"
                    >
                      Animation Transparency
                    </label>
                    <span className="text-xs text-slate-500">
                      Overall opacity of the lamp body and outer glow.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-4">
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
                      className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-16 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {Math.round(animationSettings.lamp.transparency * 100)}%
                    </span>
                  </div>
                </div>

                {/* Lamp Showing Interval */}
                <div className="px-5 py-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="lamp-interval-range"
                      className="text-xs font-semibold text-slate-800 block"
                    >
                      Lamp Showing Interval
                    </label>
                    <span className="text-xs text-slate-500">
                      Set to 0s to keep glowing continuously, or cycle a 10s shine every N seconds.
                    </span>
                  </div>
                  <div className="md:col-span-7 flex items-center gap-4">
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
                      className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <span className="w-24 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {animationSettings.lamp.intervalSeconds === 0
                        ? 'Continuous'
                        : `Every ${animationSettings.lamp.intervalSeconds}s`}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* ================= PRIVACY VERTICAL SUBMENUS ================= */}
            {isAdmin && activeCategoryMeta.id === 'privacy' && backupStatus && (
              <div className="px-5 pt-4 sm:px-6">
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800">
                  {backupStatus}
                </div>
              </div>
            )}

            {isAdmin && activeSubmenuMeta.id === 'privacy_backup' && (
              <div className="divide-y divide-slate-100 animate-fade-in">
                <div className="px-5 py-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 max-w-lg">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Export System JSON Backup
                    </h3>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Downloads a full JSON archive containing employee profiles, claim history, and
                      template calibrations.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="inline-flex items-center justify-center gap-2 px-4 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export JSON Backup</span>
                  </button>
                </div>

                <div className="px-5 py-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 max-w-lg">
                    <h3 className="text-sm font-semibold text-slate-900">Restore Data Backup</h3>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Restore claims, employee profiles, and calibrated templates from a saved JSON
                      snapshot.
                    </p>
                  </div>
                  <div className="shrink-0">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-2 px-4 min-h-[40px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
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
                <div className="p-5 rounded-xl bg-rose-50/50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 max-w-lg">
                    <h3 className="text-sm font-semibold text-rose-800 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                      <span>Factory Reset Local Workspace</span>
                    </h3>
                    <p className="text-xs text-rose-700/80 leading-relaxed">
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
              <div className="px-5 py-3.5 sm:px-6 border-t border-slate-100 bg-slate-50/40 flex items-center justify-between gap-3">
                {prevSubmenu ? (
                  <button
                    type="button"
                    onClick={() => handleSelectSubmenu(activeCategoryMeta.id, prevSubmenu.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition cursor-pointer"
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
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700 transition cursor-pointer"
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
        message="WARNING: This will wipe all local overtime claims, employee profiles, and template customizations, returning the application to first-run state. Are you sure you want to proceed?"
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
          title="Import Standard 2026 Holidays"
          message="This will import the standard 2026 Sri Lankan Public, Poya, and Bank holidays into the Integrated Calendar."
          confirmText="Import Holidays"
          cancelText="Cancel"
          variant="info"
          isLoading={isSeedingHolidays}
        />
      )}
    </div>
  );
};

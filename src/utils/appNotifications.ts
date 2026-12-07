import { showIslandNotification } from './dynamicIslandBus';
import {
  SystemNotificationEventType,
  generateSystemNotificationId,
  sendSystemNotification,
} from '../services/notificationService';
import { NotificationPriority } from '../types';

export type ClaimKind = 'OT' | 'OP';

export interface NotificationTargetUser {
  userId: string;
  extraUserIds?: (string | null | undefined)[];
  userName?: string;
  userBranch?: string;
}

const PENDING_UPDATE_INBOX_KEY = 'ot_pending_update_inbox_v1';
const SAVED_UPDATE_VERSION_PREFIX = 'ot_update_inbox_saved_';
const SAVED_HOLIDAY_INBOX_PREFIX = 'ot_holiday_inbox_saved_';

let activeNotificationUser: NotificationTargetUser | null = null;

function formatNowTimestamp(): string {
  try {
    return new Date().toLocaleString('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return new Date().toISOString();
  }
}

function getLocalTodayKey(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function readLocalSet(key: string): Set<string> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return new Set();
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function appendLocalSet(key: string, value: string, maxItems = 40): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const next = Array.from(new Set([...Array.from(readLocalSet(key)), value])).slice(-maxItems);
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function persistInboxNotification(params: {
  heading: string;
  body: string;
  priority: NotificationPriority;
  eventType: SystemNotificationEventType;
  target?: NotificationTargetUser | null;
  persist?: boolean;
  existingNotificationId?: string;
  suppressIslandPopup?: boolean;
}): string | undefined {
  if (params.existingNotificationId) {
    return params.existingNotificationId;
  }
  if (params.persist === false) {
    return undefined;
  }
  const recipient = params.target?.userId ? params.target : activeNotificationUser;
  if (!recipient || !recipient.userId) {
    return undefined;
  }

  const id = generateSystemNotificationId();
  void sendSystemNotification({
    id,
    userId: recipient.userId,
    extraUserIds: recipient.extraUserIds,
    userName: recipient.userName || 'Team Member',
    userBranch: recipient.userBranch || '',
    heading: params.heading,
    body: params.body,
    priority: params.priority,
    eventType: params.eventType,
    suppressIslandPopup: params.suppressIslandPopup !== false,
  });
  return id;
}

function persistUpdateForUser(
  recipient: NotificationTargetUser,
  payload: { version?: string | null; releaseNotes?: string | null; heading: string; body: string }
): string | undefined {
  const versionKey = (payload.version || '').trim();
  const storageKey = `${SAVED_UPDATE_VERSION_PREFIX}${recipient.userId}`;
  if (versionKey && versionKey !== 'dev-local' && versionKey !== 'latest') {
    if (readLocalSet(storageKey).has(versionKey)) {
      return undefined;
    }
    appendLocalSet(storageKey, versionKey, 20);
  }
  return persistInboxNotification({
    heading: payload.heading,
    body: payload.body,
    priority: 'low',
    eventType: 'app_update',
    target: recipient,
    persist: true,
    suppressIslandPopup: true,
  });
}

/**
 * Binds the currently authenticated user so global notification helpers
 * (network status, auto-save, holiday alerts, app update completion, etc.)
 * automatically persist their descriptions into the user's Notifications inbox.
 */
export function bindNotificationUserContext(user: NotificationTargetUser | null): void {
  activeNotificationUser = user && user.userId ? user : null;

  if (!activeNotificationUser) return;

  // Flush any completed OTA update notification that fired before authentication settled
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(PENDING_UPDATE_INBOX_KEY);
      if (raw) {
        window.sessionStorage.removeItem(PENDING_UPDATE_INBOX_KEY);
        const parsed = JSON.parse(raw) as {
          version?: string | null;
          releaseNotes?: string | null;
          heading?: string;
          body?: string;
        };
        if (parsed?.heading && parsed?.body) {
          persistUpdateForUser(activeNotificationUser, {
            version: parsed.version,
            releaseNotes: parsed.releaseNotes,
            heading: parsed.heading,
            body: parsed.body,
          });
        }
      }
    }
  } catch {
    // ignore storage errors
  }
}

function getClaimWords(claimType?: ClaimKind | string) {
  const isOp = claimType === 'OP';
  return {
    short: isOp ? 'OP' : 'OT',
    lower: isOp ? 'out of pocket' : 'overtime',
    title: isOp ? 'Out of Pocket' : 'Overtime',
  };
}

function formatPeriod(month?: string, year?: string | number): string {
  const cleanMonth = String(month || '').trim();
  const cleanYear = String(year || '').trim();
  return [cleanMonth, cleanYear].filter(Boolean).join(' ') || 'Claim Sheet';
}

/** 1. User logged in successfully */
export function notifyLoginSuccess(options?: {
  userName?: string;
  claimType?: ClaimKind | string;
  target?: NotificationTargetUser | null;
  persist?: boolean;
  notificationId?: string;
}) {
  const name = (options?.userName || '').trim();
  const words = getClaimWords(options?.claimType);
  const greeting = name ? `Welcome back, ${name}!` : 'Welcome back!';
  const heading = 'Access Granted 🛡️ Loading Data...';
  const body = `${greeting} Your ${words.lower} profile and latest records were synced on ${formatNowTimestamp()}.`;

  const notificationId = persistInboxNotification({
    heading,
    body,
    priority: 'low',
    eventType: 'login',
    target: options?.target,
    persist: options?.persist ?? false,
    existingNotificationId: options?.notificationId,
  });

  return showIslandNotification({
    id: 'auth_login_status',
    tone: 'success',
    title: heading,
    notificationId,
    durationMs: 4200,
  });
}

/** 2. Unsuccessful login */
export function notifyLoginFailed(
  reason?: string,
  options?: {
    target?: NotificationTargetUser | null;
    persist?: boolean;
    notificationId?: string;
  }
) {
  const cleanReason = (reason || '').trim();
  const heading = 'Login Failed❌';
  const body = `${
    cleanReason ||
    'Invalid credentials or unregistered account. Please verify your details and try again.'
  }\nTime: ${formatNowTimestamp()}`;

  const notificationId = persistInboxNotification({
    heading,
    body,
    priority: 'high',
    eventType: 'login_failed',
    target: options?.target,
    persist: options?.persist ?? false,
    existingNotificationId: options?.notificationId,
  });

  return showIslandNotification({
    id: 'auth_login_status',
    tone: 'error',
    title: heading,
    notificationId,
    durationMs: 6500,
  });
}

/** 3. Saved in draft */
export function notifyDraftSaved(options: {
  month: string;
  year: string | number;
  claimType?: ClaimKind | string;
  timeFormatted?: string;
  otherUserName?: string;
  target?: NotificationTargetUser | null;
  persist?: boolean;
  suppressTargetPopup?: boolean;
}) {
  const period = formatPeriod(options.month, options.year);
  const words = getClaimWords(options.claimType);
  const timePart = options.timeFormatted ? ` at ${options.timeFormatted}` : '';
  const heading = `${period} Saved in Draft✅`;
  const body = options.otherUserName
    ? `${words.title} claim draft for ${period} was saved${timePart} for ${options.otherUserName}. You can resume and edit it anytime from Claim History.`
    : `Your ${words.lower} claim draft for ${period} was saved${timePart}. You can resume and edit it anytime from Claim History.`;

  const isOtherUser = Boolean(options.otherUserName);
  const notificationId = persistInboxNotification({
    heading,
    body,
    priority: 'low',
    eventType: 'draft_saved',
    target: options.target,
    persist: options.persist ?? true,
    suppressIslandPopup: options.suppressTargetPopup ?? !isOtherUser,
  });

  return showIslandNotification({
    id: 'claim_draft_saved',
    tone: 'success',
    title: heading,
    notificationId: isOtherUser ? undefined : notificationId,
    durationMs: 3600,
  });
}

/** 4. Submitted */
export function notifyClaimSubmitted(options: {
  month: string;
  year: string | number;
  claimNumber?: string;
  claimType?: ClaimKind | string;
  totalHours?: string;
  totalAmount?: string;
  isUpdate?: boolean;
  isPdfDownloaded?: boolean;
  otherUserName?: string;
  target?: NotificationTargetUser | null;
  persist?: boolean;
  notificationId?: string;
}) {
  const period = formatPeriod(options.month, options.year);
  const words = getClaimWords(options.claimType);
  const refPart = options.claimNumber ? ` #${options.claimNumber}` : '';
  const detailsLines = [
    options.totalHours ? `Total Hours: ${options.totalHours}` : '',
    options.totalAmount ? `Total Amount: ${options.totalAmount}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  let lead: string;
  if (options.otherUserName) {
    lead = options.isPdfDownloaded
      ? `${words.title} PDF downloaded and claim${refPart} for ${period} saved to ${options.otherUserName}'s account.`
      : `${words.title} claim${refPart} for ${period} saved to ${options.otherUserName}'s account.`;
  } else if (options.isPdfDownloaded) {
    lead = `${words.title} claim${refPart} for ${period} has been submitted and the official PDF was downloaded.`;
  } else if (options.isUpdate) {
    lead = `${words.title} claim${refPart} for ${period} has been updated and locked against accidental edits.`;
  } else {
    lead = `${words.title} claim${refPart} for ${period} has been submitted and locked against accidental edits.`;
  }

  const heading = `${period} Submitted Successfully✅`;
  const body = detailsLines ? `${lead}\n${detailsLines}` : lead;
  const isOtherUser = Boolean(options.otherUserName);

  const notificationId = persistInboxNotification({
    heading,
    body,
    priority: 'medium',
    eventType: 'claim_submission',
    target: options.target,
    persist: options.persist ?? true,
    existingNotificationId: options.notificationId,
    suppressIslandPopup: !isOtherUser,
  });

  return showIslandNotification({
    tone: 'success',
    title: heading,
    notificationId: isOtherUser ? undefined : notificationId,
    durationMs: 5200,
  });
}

/** 5. OTP request */
export function notifyOtpSent(options?: {
  destination?: string;
  isResend?: boolean;
  expiresMinutes?: number;
  target?: NotificationTargetUser | null;
  persist?: boolean;
  notificationId?: string;
}) {
  const mins = options?.expiresMinutes ?? 15;
  const targetEmail = (options?.destination || '').trim();
  const lead = options?.isResend
    ? 'A fresh 6-digit verification code was sent'
    : 'A 6-digit verification code was sent';
  const heading = 'OTP Sent✅';
  const body = `${
    targetEmail
      ? `${lead} to ${targetEmail}. Valid for ${mins} minutes.`
      : `${lead} to your registered email. Valid for ${mins} minutes.`
  }\nRequested: ${formatNowTimestamp()}`;

  const notificationId = persistInboxNotification({
    heading,
    body,
    priority: 'medium',
    eventType: 'otp_sent',
    target: options?.target,
    persist: options?.persist ?? false,
    existingNotificationId: options?.notificationId,
  });

  return showIslandNotification({
    id: 'auth_otp_status',
    tone: 'success',
    title: heading,
    notificationId,
    durationMs: 4800,
  });
}

/** 6. OTP Validated */
export function notifyOtpValidated(
  accountLabel?: string,
  options?: {
    target?: NotificationTargetUser | null;
    persist?: boolean;
    notificationId?: string;
  }
) {
  const cleanLabel = (accountLabel || '').trim();
  const heading = 'Validation Successful✅';
  const body = `${
    cleanLabel
      ? `Your 6-digit OTP verification code was confirmed for ${cleanLabel}. You can proceed to create a new private password.`
      : 'Your 6-digit verification code was confirmed. You can proceed to set a new password.'
  }\nVerified: ${formatNowTimestamp()}`;

  const notificationId = persistInboxNotification({
    heading,
    body,
    priority: 'low',
    eventType: 'otp_validated',
    target: options?.target,
    persist: options?.persist ?? Boolean(options?.target?.userId),
    existingNotificationId: options?.notificationId,
  });

  return showIslandNotification({
    id: 'auth_otp_status',
    tone: 'success',
    title: heading,
    notificationId,
    durationMs: 4400,
  });
}

/** 7. Validation Failed */
export function notifyValidationFailed(
  reason?: string,
  options?: {
    target?: NotificationTargetUser | null;
    persist?: boolean;
    notificationId?: string;
  }
) {
  const cleanReason = (reason || '').trim();
  const heading = 'Validation Failed❌';
  const body = `${
    cleanReason ||
    'Invalid or expired verification code. Please check your inbox and try again.'
  }\nTime: ${formatNowTimestamp()}`;

  const notificationId = persistInboxNotification({
    heading,
    body,
    priority: 'high',
    eventType: 'otp_failed',
    target: options?.target,
    persist: options?.persist ?? false,
    existingNotificationId: options?.notificationId,
  });

  return showIslandNotification({
    id: 'auth_otp_status',
    tone: 'error',
    title: heading,
    notificationId,
    durationMs: 6200,
  });
}

/** 8. Password Reset */
export function notifyPasswordResetSuccess(options?: {
  accountLabel?: string;
  isAdminReset?: boolean;
  isSelfChange?: boolean;
  target?: NotificationTargetUser | null;
  persist?: boolean;
  notificationId?: string;
}) {
  const label = (options?.accountLabel || '').trim();
  let body: string;
  if (options?.isAdminReset && label) {
    body = `Password updated for ${label} on ${formatNowTimestamp()}. They must set a private password on next sign-in.`;
  } else if (options?.isSelfChange) {
    body = `Your account password was updated on ${formatNowTimestamp()}. Use your new private password next time you sign in.`;
  } else if (label) {
    body = `Password updated for ${label} on ${formatNowTimestamp()}. You can now sign in with your new private password.`;
  } else {
    body = `Your password was securely updated on ${formatNowTimestamp()}. You can now sign in with your new password.`;
  }

  const heading = 'Password Reset Successfully✅';
  const notificationId = persistInboxNotification({
    heading,
    body,
    priority: 'high',
    eventType: 'password_change',
    target: options?.target,
    persist: options?.persist ?? false,
    existingNotificationId: options?.notificationId,
  });

  return showIslandNotification({
    tone: 'success',
    title: heading,
    notificationId,
    durationMs: 5200,
  });
}

/** 9. No network */
export function notifyOffline(options?: {
  target?: NotificationTargetUser | null;
  persist?: boolean;
}) {
  const heading = "You're Offline❌";
  const body = `Internet connection was lost on ${formatNowTimestamp()}.\nYour work continues to be saved locally on this device and will automatically sync with the cloud once connection returns.`;

  const notificationId = persistInboxNotification({
    heading,
    body,
    priority: 'medium',
    eventType: 'network_offline',
    target: options?.target,
    persist: options?.persist ?? true,
  });

  return showIslandNotification({
    id: 'network_connection_status',
    tone: 'error',
    title: heading,
    notificationId,
    durationMs: 6500,
  });
}

/** 10. Reconnected */
export function notifyBackOnline(options?: {
  target?: NotificationTargetUser | null;
  persist?: boolean;
}) {
  const heading = 'Back Online✅';
  const body = `Internet connection was restored on ${formatNowTimestamp()}.\nSyncing your latest local records and pending updates with the cloud.`;

  const notificationId = persistInboxNotification({
    heading,
    body,
    priority: 'low',
    eventType: 'network_online',
    target: options?.target,
    persist: options?.persist ?? true,
  });

  return showIslandNotification({
    id: 'network_connection_status',
    tone: 'success',
    title: heading,
    notificationId,
    durationMs: 4200,
  });
}

/** 11. If today is a holiday */
export function notifyTodayHoliday(options: {
  holidayName: string;
  holidayId?: string;
  holidayDate?: string;
  description?: string;
  claimType?: ClaimKind | string;
  onOpenCalendar?: () => void;
  target?: NotificationTargetUser | null;
  persist?: boolean;
}) {
  const name = (options.holidayName || 'Holiday').trim();
  const isOp = options.claimType === 'OP';
  const descPrefix = (options.description || '').trim();
  const policyNote = isOp
    ? 'Duty today qualifies for 1.5× Out of Pocket rate with no manager approval required.'
    : "Duty today qualifies for non-working day & Day's Pay overtime rules.";
  const dateLine = options.holidayDate || getLocalTodayKey();
  const heading = `${name} is today`;
  const body = [
    descPrefix ? `${name} (${descPrefix}) falls on ${dateLine}.` : `${name} falls on ${dateLine}.`,
    policyNote,
  ].join('\n');

  const recipient = options.target?.userId ? options.target : activeNotificationUser;
  let notificationId: string | undefined;
  if (options.persist !== false && recipient?.userId) {
    const dayKey = `${dateLine}:${options.holidayId || name}`;
    const storageKey = `${SAVED_HOLIDAY_INBOX_PREFIX}${recipient.userId}`;
    if (!readLocalSet(storageKey).has(dayKey)) {
      appendLocalSet(storageKey, dayKey, 40);
      notificationId = persistInboxNotification({
        heading,
        body,
        priority: 'low',
        eventType: 'holiday_today',
        target: recipient,
        persist: true,
      });
    }
  }

  return showIslandNotification({
    id: `holiday_today_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    tone: 'info',
    title: heading,
    notificationId,
    durationMs: 6500,
    onClick: options.onOpenCalendar,
  });
}

/** 12. Auto save on / off */
export function notifyAutoSaveToggled(
  enabled: boolean,
  claimType?: ClaimKind | string,
  options?: {
    target?: NotificationTargetUser | null;
    persist?: boolean;
  }
) {
  const words = getClaimWords(claimType);
  const heading = enabled
    ? 'Auto Saving Mode is Enabled✅'
    : 'Auto Saving Mode is Disabled❌';
  const body = enabled
    ? `Automatic draft saving was enabled on ${formatNowTimestamp()}.\nYour ${words.lower} entries will automatically save as a draft after edits.`
    : `Automatic draft saving was disabled on ${formatNowTimestamp()}.\nChanges will no longer auto-save as a draft—remember to submit before leaving your sheet.`;

  const notificationId = persistInboxNotification({
    heading,
    body,
    priority: 'low',
    eventType: 'autosave_toggle',
    target: options?.target,
    persist: options?.persist ?? true,
  });

  return showIslandNotification({
    id: 'autosave_mode_status',
    tone: enabled ? 'success' : 'warning',
    title: heading,
    notificationId,
    durationMs: 3800,
  });
}

/** 13. App update is completed */
export function notifyAppUpdateCompleted(options?: {
  version?: string | null;
  releaseNotes?: string | null;
  target?: NotificationTargetUser | null;
  persist?: boolean;
}) {
  const version = (options?.version || '').trim();
  const notes = (options?.releaseNotes || '').trim();
  const versionLabel =
    version && version !== 'dev-local' && version !== 'latest'
      ? `v${version.replace(/^v/i, '')}`
      : 'the latest version';
  const heading = 'Update Successful✅';
  const body =
    notes && notes.toLowerCase() !== 'a new application version has been deployed.'
      ? `Application updated to ${versionLabel} on ${formatNowTimestamp()}.\nWhat's new: ${notes}`
      : `Application updated to ${versionLabel} on ${formatNowTimestamp()}.\nAll latest features, improvements, and fixes are now active.`;

  let notificationId: string | undefined;
  if (options?.persist !== false) {
    const recipient = options?.target?.userId ? options.target : activeNotificationUser;
    if (recipient?.userId) {
      notificationId = persistUpdateForUser(recipient, {
        version: version || null,
        releaseNotes: notes || null,
        heading,
        body,
      });
    } else {
      // User is not signed in yet; save once they bind so it appears in their Notifications inbox
      try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          window.sessionStorage.setItem(
            PENDING_UPDATE_INBOX_KEY,
            JSON.stringify({ version, releaseNotes: notes, heading, body })
          );
        }
      } catch {
        // ignore storage errors
      }
    }
  }

  return showIslandNotification({
    id: 'app_update_completed',
    tone: 'success',
    title: heading,
    notificationId,
    durationMs: 5600,
  });
}

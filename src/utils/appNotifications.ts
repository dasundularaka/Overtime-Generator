import { showIslandNotification } from './dynamicIslandBus';

export type ClaimKind = 'OT' | 'OP';

function formatPeriod(month?: string, year?: string | number): string {
  const cleanMonth = String(month || '').trim();
  const cleanYear = String(year || '').trim();
  return [cleanMonth, cleanYear].filter(Boolean).join(' ') || 'Claim Sheet';
}

/** 1. User logged in successfully (saved to Notifications inbox by AuthContext) */
export function notifyLoginSuccess(options?: {
  userName?: string;
  claimType?: ClaimKind | string;
  notificationId?: string;
}) {
  return showIslandNotification({
    id: 'auth_login_status',
    tone: 'success',
    title: 'Access Granted - Loading Data...',
    notificationId: options?.notificationId,
    durationMs: 4200,
  });
}

/** 2. Unsuccessful login (Dynamic Island only) */
export function notifyLoginFailed(_reason?: string) {
  return showIslandNotification({
    id: 'auth_login_status',
    tone: 'error',
    title: 'Login Failed',
    durationMs: 6500,
  });
}

/** 3. Saved in draft (Dynamic Island only) */
export function notifyDraftSaved(options: {
  month: string;
  year: string | number;
  claimType?: ClaimKind | string;
  timeFormatted?: string;
  otherUserName?: string;
}) {
  const period = formatPeriod(options.month, options.year);
  return showIslandNotification({
    id: 'claim_draft_saved',
    tone: 'success',
    title: `${period} Saved in Draft`,
    durationMs: 3600,
  });
}

/** 4. Submitted (saved to Notifications inbox by ClaimEditor) */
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
  notificationId?: string;
}) {
  const period = formatPeriod(options.month, options.year);
  const isOtherUser = Boolean(options.otherUserName);
  return showIslandNotification({
    tone: 'success',
    title: `${period} Submitted Successfully`,
    notificationId: isOtherUser ? undefined : options.notificationId,
    durationMs: 5200,
  });
}

/** 5. OTP request (Dynamic Island only) */
export function notifyOtpSent(_options?: {
  destination?: string;
  isResend?: boolean;
  expiresMinutes?: number;
}) {
  return showIslandNotification({
    id: 'auth_otp_status',
    tone: 'success',
    title: 'OTP Sent',
    durationMs: 4800,
  });
}

/** 6. OTP Validated (Dynamic Island only) */
export function notifyOtpValidated(_accountLabel?: string) {
  return showIslandNotification({
    id: 'auth_otp_status',
    tone: 'success',
    title: 'Validation Successful',
    durationMs: 4400,
  });
}

/** 7. Validation Failed (Dynamic Island only) */
export function notifyValidationFailed(_reason?: string) {
  return showIslandNotification({
    id: 'auth_otp_status',
    tone: 'error',
    title: 'Validation Failed',
    durationMs: 6200,
  });
}

/** 8. Password Reset (saved to Notifications inbox by AuthContext / UserManagement) */
export function notifyPasswordResetSuccess(options?: {
  accountLabel?: string;
  isAdminReset?: boolean;
  isSelfChange?: boolean;
  notificationId?: string;
}) {
  return showIslandNotification({
    tone: 'success',
    title: 'Password Reset Successfully',
    notificationId: options?.notificationId,
    durationMs: 5200,
  });
}

/** 9. No network (Dynamic Island only) */
export function notifyOffline() {
  return showIslandNotification({
    id: 'network_connection_status',
    tone: 'error',
    title: "You're Offline",
    durationMs: 6500,
  });
}

/** 10. Reconnected (Dynamic Island only) */
export function notifyBackOnline() {
  return showIslandNotification({
    id: 'network_connection_status',
    tone: 'success',
    title: 'Back Online',
    durationMs: 4200,
  });
}

/** 11. If today is a holiday (Dynamic Island only) */
export function notifyTodayHoliday(options: {
  holidayName: string;
  description?: string;
  claimType?: ClaimKind | string;
  onOpenCalendar?: () => void;
}) {
  const name = (options.holidayName || 'Holiday').trim();
  return showIslandNotification({
    id: `holiday_today_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    tone: 'info',
    title: `${name} is today`,
    durationMs: 6500,
    onClick: options.onOpenCalendar,
  });
}

/** 12. Auto save on / off (Dynamic Island only) */
export function notifyAutoSaveToggled(enabled: boolean, _claimType?: ClaimKind | string) {
  return showIslandNotification({
    id: 'autosave_mode_status',
    tone: enabled ? 'success' : 'warning',
    title: enabled
      ? 'Auto Saving Mode is Enabled'
      : 'Auto Saving Mode is Disabled',
    durationMs: 3800,
  });
}

/** 13. App update is completed (Dynamic Island only) */
export function notifyAppUpdateCompleted(_options?: {
  version?: string | null;
  releaseNotes?: string | null;
}) {
  return showIslandNotification({
    id: 'app_update_completed',
    tone: 'success',
    title: 'Update Successful',
    durationMs: 5600,
  });
}

import { showIslandNotification } from './dynamicIslandBus';

export type ClaimKind = 'OT' | 'OP';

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
}) {
  const name = (options?.userName || '').trim();
  const words = getClaimWords(options?.claimType);
  const greeting = name ? `Welcome back, ${name}!` : 'Welcome back!';
  return showIslandNotification({
    id: 'auth_login_status',
    tone: 'success',
    label: 'Access',
    title: 'Access Granted 🛡️ Loading Data...',
    subtitle: `${greeting} Syncing your ${words.lower} profile and latest records.`,
    durationMs: 4200,
  });
}

/** 2. Unsuccessful login */
export function notifyLoginFailed(reason?: string) {
  const cleanReason = (reason || '').trim();
  return showIslandNotification({
    id: 'auth_login_status',
    tone: 'error',
    label: 'Auth',
    title: 'Login Failed❌',
    subtitle:
      cleanReason ||
      'Invalid credentials or unregistered account. Please verify your details and try again.',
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
}) {
  const period = formatPeriod(options.month, options.year);
  const words = getClaimWords(options.claimType);
  const timePart = options.timeFormatted ? ` at ${options.timeFormatted}` : '';
  const subtitle = options.otherUserName
    ? `${options.otherUserName}'s ${words.short} draft was saved${timePart}. Resume anytime from History.`
    : `Your ${words.lower} draft was saved${timePart}. You can resume it anytime from History.`;

  return showIslandNotification({
    id: 'claim_draft_saved',
    tone: 'success',
    label: 'Draft',
    title: `${period} Saved in Draft✅`,
    subtitle,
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
}) {
  const period = formatPeriod(options.month, options.year);
  const words = getClaimWords(options.claimType);
  const refPart = options.claimNumber ? ` #${options.claimNumber}` : '';
  const metrics = [options.totalHours, options.totalAmount].filter(Boolean).join(' • ');
  const metricsPart = metrics ? ` (${metrics})` : '';

  let subtitle: string;
  if (options.otherUserName) {
    subtitle = options.isPdfDownloaded
      ? `${words.short} PDF downloaded & claim${refPart} saved to ${options.otherUserName}'s history.`
      : `${words.short} claim${refPart}${metricsPart} saved to ${options.otherUserName}'s login history.`;
  } else if (options.isPdfDownloaded) {
    subtitle = `${words.short} claim${refPart}${metricsPart} submitted & official PDF downloaded.`;
  } else if (options.isUpdate) {
    subtitle = `${words.short} claim${refPart}${metricsPart} has been updated and locked against edits.`;
  } else {
    subtitle = `${words.short} claim${refPart}${metricsPart} has been submitted and locked.`;
  }

  return showIslandNotification({
    tone: 'success',
    label: 'Submitted',
    title: `${period} Submitted Successfully✅`,
    subtitle,
    durationMs: 5200,
  });
}

/** 5. OTP request */
export function notifyOtpSent(options?: {
  destination?: string;
  isResend?: boolean;
  expiresMinutes?: number;
}) {
  const mins = options?.expiresMinutes ?? 15;
  const target = (options?.destination || '').trim();
  const lead = options?.isResend
    ? 'A fresh 6-digit verification code was sent'
    : 'A 6-digit verification code was sent';
  const subtitle = target
    ? `${lead} to ${target}. Valid for ${mins} minutes.`
    : `${lead} to your registered email. Valid for ${mins} minutes.`;

  return showIslandNotification({
    id: 'auth_otp_status',
    tone: 'success',
    label: 'OTP',
    title: 'OTP Sent✅',
    subtitle,
    durationMs: 4800,
  });
}

/** 6. OTP Validated */
export function notifyOtpValidated(accountLabel?: string) {
  const cleanLabel = (accountLabel || '').trim();
  return showIslandNotification({
    id: 'auth_otp_status',
    tone: 'success',
    label: 'Verified',
    title: 'Validation Successful✅',
    subtitle: cleanLabel
      ? `OTP verified for ${cleanLabel}. You can now create your new password.`
      : 'Your verification code is confirmed. You can now set a new password.',
    durationMs: 4400,
  });
}

/** 7. Validation Failed */
export function notifyValidationFailed(reason?: string) {
  const cleanReason = (reason || '').trim();
  return showIslandNotification({
    id: 'auth_otp_status',
    tone: 'error',
    label: 'OTP',
    title: 'Validation Failed❌',
    subtitle:
      cleanReason ||
      'Invalid or expired verification code. Please check your inbox and try again.',
    durationMs: 6200,
  });
}

/** 8. Password Reset */
export function notifyPasswordResetSuccess(options?: {
  accountLabel?: string;
  isAdminReset?: boolean;
  isSelfChange?: boolean;
}) {
  const label = (options?.accountLabel || '').trim();
  let subtitle: string;
  if (options?.isAdminReset && label) {
    subtitle = `Password updated for ${label}. They must set a private password on next sign-in.`;
  } else if (options?.isSelfChange) {
    subtitle = 'Your account password has been updated. Use your new private password next time you sign in.';
  } else if (label) {
    subtitle = `Password updated for ${label}. You can now sign in with your new private password.`;
  } else {
    subtitle = 'Your password has been securely updated. You can now sign in with your new password.';
  }

  return showIslandNotification({
    tone: 'success',
    label: 'Security',
    title: 'Password Reset Successfully✅',
    subtitle,
    durationMs: 5200,
  });
}

/** 9. No network */
export function notifyOffline() {
  return showIslandNotification({
    id: 'network_connection_status',
    tone: 'error',
    label: 'Network',
    title: "You're Offline❌",
    subtitle: 'No internet connection. Your work stays saved locally until connection returns.',
    durationMs: 6500,
  });
}

/** 10. Reconnected */
export function notifyBackOnline() {
  return showIslandNotification({
    id: 'network_connection_status',
    tone: 'success',
    label: 'Network',
    title: 'Back Online✅',
    subtitle: 'Internet connection restored. Syncing your latest records with the cloud.',
    durationMs: 4200,
  });
}

/** 11. If today is a holiday */
export function notifyTodayHoliday(options: {
  holidayName: string;
  description?: string;
  claimType?: ClaimKind | string;
  onOpenCalendar?: () => void;
}) {
  const name = (options.holidayName || 'Holiday').trim();
  const isOp = options.claimType === 'OP';
  const descPrefix = (options.description || '').trim();
  const policyNote = isOp
    ? 'Duty today qualifies for 1.5× Out of Pocket rate with no manager approval needed.'
    : "Duty today qualifies for non-working day & Day's Pay overtime rules.";
  const subtitle = descPrefix ? `${descPrefix} • ${policyNote}` : policyNote;

  return showIslandNotification({
    id: `holiday_today_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    tone: 'info',
    label: 'Holiday',
    title: `${name} is today`,
    subtitle,
    durationMs: 6500,
    onClick: options.onOpenCalendar,
  });
}

/** 12. Auto save on / off */
export function notifyAutoSaveToggled(enabled: boolean, claimType?: ClaimKind | string) {
  const words = getClaimWords(claimType);
  return showIslandNotification({
    id: 'autosave_mode_status',
    tone: enabled ? 'success' : 'warning',
    label: 'Auto Save',
    title: enabled
      ? 'Auto Saving Mode is Enabled✅'
      : 'Auto Saving Mode is Disabled❌',
    subtitle: enabled
      ? `Your ${words.short} entries will save automatically as a draft after edits.`
      : 'Automatic draft saving is paused. Remember to submit before leaving this sheet.',
    durationMs: 3800,
  });
}

/** 13. App update is completed */
export function notifyAppUpdateCompleted(options?: {
  version?: string | null;
  releaseNotes?: string | null;
}) {
  const version = (options?.version || '').trim();
  const notes = (options?.releaseNotes || '').trim();
  const versionLabel = version && version !== 'dev-local' && version !== 'latest'
    ? `v${version.replace(/^v/i, '')}`
    : 'the latest version';
  const subtitle =
    notes && notes.toLowerCase() !== 'a new application version has been deployed.'
      ? `Updated to ${versionLabel} — ${notes}`
      : `Application updated to ${versionLabel}. Enjoy the latest improvements and fixes.`;

  return showIslandNotification({
    id: 'app_update_completed',
    tone: 'success',
    label: 'Update',
    title: 'Update Successful✅',
    subtitle,
    durationMs: 5600,
  });
}

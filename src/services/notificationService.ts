import {
  FieldPath,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { OperationType, handleFirestoreError } from '../firebase/errors';
import {
  AppNotification,
  NotificationPriority,
  NotificationReadReceipt,
  NotificationTargetScope,
  UserProfile,
} from '../types';
import { sanitizeFirestoreData } from '../utils/firestoreUtils';
import { recordAuditLog } from '../utils/auditLogger';
import { getCallingName } from '../utils/userNameHelper';
import { sendNotificationEmailViaMake } from './makeEmailService';

const NOTIFICATIONS_COLLECTION = 'notifications';
const LOCAL_NOTIFICATIONS_CACHE_KEY = 'ot_notifications_cache_v1';
const PENDING_SYS_NOTIFS_KEY = 'ot_pending_sys_notifs_v1';
const PENDING_READS_KEY = 'ot_pending_read_notifs_v1';
const MAX_IMAGE_URL_LENGTH = 500000;
const OPTIMISTIC_CREATE_TTL_MS = 25000;
const OPTIMISTIC_READ_TTL_MS = 30000;
const OPTIMISTIC_DELETE_TTL_MS = 25000;

export interface PriorityMeta {
  key: NotificationPriority;
  label: string;
  badgeClasses: string;
  solidBadgeClasses: string;
  dotColorClass: string;
  accentBarClass: string;
  ringClass: string;
}

export function getPriorityMeta(priority: NotificationPriority): PriorityMeta {
  switch (priority) {
    case 'high':
      return {
        key: 'high',
        label: 'High',
        badgeClasses:
          'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/70 dark:text-red-200 dark:border-red-700/70 hc-dark:bg-black hc-dark:text-red-300 hc-dark:border-red-400 hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400 hc-light:bg-white hc-light:text-black hc-light:border-black',
        solidBadgeClasses: 'bg-red-600 dark:bg-red-500 text-white',
        dotColorClass: 'bg-red-600 dark:bg-red-400',
        accentBarClass: 'bg-red-600 dark:bg-red-500',
        ringClass: 'ring-red-200 dark:ring-red-800/60',
      };
    case 'medium':
      return {
        key: 'medium',
        label: 'Medium',
        badgeClasses:
          'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-700/70 hc-dark:bg-black hc-dark:text-amber-300 hc-dark:border-amber-400 hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400 hc-light:bg-white hc-light:text-black hc-light:border-black',
        solidBadgeClasses: 'bg-amber-500 dark:bg-amber-500 text-white dark:text-slate-950',
        dotColorClass: 'bg-amber-500 dark:bg-amber-400',
        accentBarClass: 'bg-amber-500 dark:bg-amber-400',
        ringClass: 'ring-amber-200 dark:ring-amber-800/60',
      };
    case 'low':
    default:
      return {
        key: 'low',
        label: 'Low',
        badgeClasses:
          'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-700/70 hc-dark:bg-black hc-dark:text-emerald-300 hc-dark:border-emerald-400 hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400 hc-light:bg-white hc-light:text-black hc-light:border-black',
        solidBadgeClasses: 'bg-emerald-600 dark:bg-emerald-500 text-white',
        dotColorClass: 'bg-emerald-600 dark:bg-emerald-400',
        accentBarClass: 'bg-emerald-600 dark:bg-emerald-500',
        ringClass: 'ring-emerald-200 dark:ring-emerald-800/60',
      };
  }
}

/**
 * Returns deduplicated non-empty candidate user IDs (e.g. Firestore profile doc ID and Firebase Auth UID).
 * Handles users whose pre-registered profile doc ID differs from their Auth UID.
 */
export function getUserCandidateIds(
  primaryOrIds?: string | (string | null | undefined)[] | null,
  ...extras: (string | null | undefined)[]
): string[] {
  const raw: (string | null | undefined)[] = Array.isArray(primaryOrIds)
    ? [...primaryOrIds, ...extras]
    : [primaryOrIds, ...extras];
  const seen = new Set<string>();
  const out: string[] = [];
  raw.forEach((val) => {
    const cleaned = typeof val === 'string' ? val.trim() : '';
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      out.push(cleaned);
    }
  });
  return out;
}

/**
 * Normalizes in-app visibility consistently across Navbar, Dynamic Island, and Notification Center.
 * Email-only notifications (`sendViaApp === false`) are excluded from in-app inbox & unread badges,
 * while legacy docs where `sendViaApp` is undefined default to visible.
 */
export function isAppVisibleNotification(
  notification?: Pick<AppNotification, 'sendViaApp'> | null
): boolean {
  if (!notification) return false;
  return notification.sendViaApp !== false;
}

export function isSystemNotification(
  notification?: Pick<AppNotification, 'senderId' | 'senderRole' | 'senderName'> | null
): boolean {
  if (!notification) return false;
  const senderId = (notification.senderId || '').trim().toLowerCase();
  const senderRole = String(notification.senderRole || '').trim().toLowerCase();
  const senderName = (notification.senderName || '').trim().toLowerCase();
  return senderId === 'system' || senderRole === 'system' || senderName === 'system';
}

export function getNotificationSenderRoleLabel(
  senderRole?: string,
  notification?: Pick<AppNotification, 'senderId' | 'senderRole' | 'senderName'> | null
): 'System' | 'Super Admin' | 'Branch Admin' {
  if (isSystemNotification(notification)) {
    return 'System';
  }
  const normalized = (senderRole || '').trim().toLowerCase();
  if (normalized === 'system') {
    return 'System';
  }
  if (
    normalized === 'super_admin' ||
    normalized === 'superadmin' ||
    normalized === 'super admin'
  ) {
    return 'Super Admin';
  }
  return 'Branch Admin';
}

function normalizeSenderRoleForRules(
  role?: string,
  isSuperAdmin = false
): 'super_admin' | 'admin' | 'user' {
  if (isSuperAdmin) return 'super_admin';
  const normalized = (role || '').trim().toLowerCase();
  if (normalized === 'super_admin' || normalized === 'superadmin') return 'super_admin';
  if (normalized === 'admin') return 'admin';
  return 'user';
}

export function readCachedNotifications(): AppNotification[] {
  try {
    const raw = localStorage.getItem(LOCAL_NOTIFICATIONS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCachedNotifications(list: AppNotification[]): void {
  try {
    localStorage.setItem(LOCAL_NOTIFICATIONS_CACHE_KEY, JSON.stringify(list.slice(0, 150)));
  } catch {
    // ignore storage quota errors
  }
}

function removeNotificationFromCache(notificationId: string): void {
  try {
    const cached = readCachedNotifications();
    if (cached.length > 0) {
      writeCachedNotifications(cached.filter((item) => item.id !== notificationId));
    }
  } catch {
    // ignore storage errors
  }
}

// Persistent offline retry queues so System notices & Read receipts survive reloads/offline blips
function readPendingSystemWrites(): AppNotification[] {
  try {
    const raw = localStorage.getItem(PENDING_SYS_NOTIFS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingSystemWrites(list: AppNotification[]): void {
  try {
    if (list.length === 0) {
      localStorage.removeItem(PENDING_SYS_NOTIFS_KEY);
    } else {
      localStorage.setItem(PENDING_SYS_NOTIFS_KEY, JSON.stringify(list.slice(0, 30)));
    }
  } catch {
    // ignore storage errors
  }
}

interface StoredPendingRead {
  notificationId: string;
  userIds: string[];
  primaryUserId: string;
  receipt: NotificationReadReceipt;
}

function readPendingReadWrites(): StoredPendingRead[] {
  try {
    const raw = localStorage.getItem(PENDING_READS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingReadWrites(list: StoredPendingRead[]): void {
  try {
    if (list.length === 0) {
      localStorage.removeItem(PENDING_READS_KEY);
    } else {
      localStorage.setItem(PENDING_READS_KEY, JSON.stringify(list.slice(0, 100)));
    }
  } catch {
    // ignore storage errors
  }
}

export function isNotificationSender(
  notification: AppNotification | null | undefined,
  user?: UserProfile | null,
  fallbackUid?: string | null
): boolean {
  if (!notification) return false;
  const candidateIds = getUserCandidateIds(user?.id, fallbackUid);
  if (candidateIds.includes(notification.senderId)) {
    return true;
  }
  const userEmail = (user?.email || '').trim().toLowerCase();
  const senderEmail = (notification.senderEmail || '').trim().toLowerCase();
  return Boolean(userEmail && senderEmail && userEmail === senderEmail);
}

export function canUserDeleteNotification(
  notification: AppNotification | null | undefined,
  user?: UserProfile | null,
  fallbackUid?: string | null,
  isSuperAdmin = false
): boolean {
  if (!notification) return false;
  if (isSuperAdmin || isNotificationSender(notification, user, fallbackUid)) {
    return true;
  }
  // Allow users to delete/dismiss their own personal automated System notifications
  if (isSystemNotification(notification)) {
    const candidateIds = getUserCandidateIds(user?.id, fallbackUid);
    if (
      candidateIds.length > 0 &&
      Array.isArray(notification.targetUserIds) &&
      candidateIds.some((id) => notification.targetUserIds.includes(id))
    ) {
      return true;
    }
  }
  return false;
}

export function isNotificationForUser(
  notification: AppNotification,
  user: UserProfile | null,
  fallbackUid?: string | null
): boolean {
  const candidateIds = getUserCandidateIds(user?.id, fallbackUid);
  if (candidateIds.length === 0 && !user) return false;

  if (notification.targetScope === 'all') {
    return true;
  }

  const targetIds = Array.isArray(notification.targetUserIds) ? notification.targetUserIds : [];
  const matchesById = candidateIds.some((id) => targetIds.includes(id));

  if (notification.targetScope === 'branch') {
    if (matchesById) return true;
    const targetBranch = (notification.targetBranch || '').trim().toLowerCase();
    const userBranch = (user?.branch || '').trim().toLowerCase();
    if (targetBranch && userBranch && targetBranch === userBranch) {
      return true;
    }
    const targetCode = (notification.targetBranchCode || '').trim().toLowerCase();
    const userCode = (user?.branchCode || '').trim().toLowerCase();
    if (targetCode && userCode && targetCode === userCode) {
      return true;
    }
    return false;
  }

  return matchesById;
}

export function hasUserReadNotification(
  notification: AppNotification,
  userId?: string | null,
  extraUserIds?: (string | null | undefined)[]
): boolean {
  const candidateIds = getUserCandidateIds(userId, ...(extraUserIds || []));
  if (candidateIds.length === 0) return false;
  const readBy = Array.isArray(notification.readBy) ? notification.readBy : [];
  const receipts = notification.readReceipts && typeof notification.readReceipts === 'object'
    ? notification.readReceipts
    : null;
  return candidateIds.some(
    (id) => readBy.includes(id) || Boolean(receipts && receipts[id])
  );
}

export function getUserReadTimestamp(
  notification: AppNotification,
  userId?: string | null,
  extraUserIds?: (string | null | undefined)[]
): string | null {
  const candidateIds = getUserCandidateIds(userId, ...(extraUserIds || []));
  if (candidateIds.length === 0 || !notification.readReceipts) return null;
  for (const id of candidateIds) {
    const ts = notification.readReceipts[id]?.readAt;
    if (ts) return ts;
  }
  return null;
}

export function isNotificationUnreadForUser(
  notification: AppNotification,
  userId?: string | null,
  extraUserIds?: (string | null | undefined)[]
): boolean {
  const candidateIds = getUserCandidateIds(userId, ...(extraUserIds || []));
  if (candidateIds.length === 0) return false;
  // Do not mark an admin's own branch/org-wide broadcast as unread for themselves
  if (candidateIds.includes(notification.senderId) && notification.targetScope !== 'users') {
    return false;
  }
  return !hasUserReadNotification(notification, userId, extraUserIds);
}

type NotificationSubscriber = (
  notifications: AppNotification[],
  newAdded: AppNotification[]
) => void;

const notificationSubscribers = new Set<NotificationSubscriber>();
let sharedNotificationsList: AppNotification[] = [];
let sharedFirestoreUnsub: (() => void) | null = null;
let sharedIsFirstSnapshot = true;
let sharedHasServerSnapshot = false;
let sharedUseUnorderedFallback = false;
let sharedRetryTimer: ReturnType<typeof setTimeout> | null = null;
let sharedRetryCount = 0;
let sharedGlobalListenersAttached = false;
let sharedFlushingOfflineQueue = false;
const MAX_SHARED_RETRIES = 6;

// Pending optimistic mutations so stale long-polling onSnapshot packets never wipe fresh creates/reads/deletes
const pendingCreates = new Map<string, { record: AppNotification; expiresAt: number }>();
const pendingReads = new Map<
  string,
  { userIds: string[]; primaryUserId: string; receipt: NotificationReadReceipt; expiresAt: number }
>();
const pendingDeletes = new Map<string, number>();

// Deduplicate automated system events (e.g. rapid duplicate auth callback)
const recentSystemEventMap = new Map<string, number>();
const SYSTEM_EVENT_DEDUPE_MS = 3500;

function normalizeNotificationDoc(data: AppNotification, docId: string): AppNotification {
  return {
    ...data,
    id: data.id || docId,
    heading: typeof data.heading === 'string' ? data.heading : 'Notification',
    body: typeof data.body === 'string' ? data.body : '',
    priority:
      data.priority === 'high' || data.priority === 'medium' || data.priority === 'low'
        ? data.priority
        : 'low',
    sendViaApp: data.sendViaApp !== false,
    sendViaEmail: Boolean(data.sendViaEmail),
    readBy: Array.isArray(data.readBy) ? data.readBy : [],
    readReceipts:
      data.readReceipts && typeof data.readReceipts === 'object' ? data.readReceipts : {},
    targetUserIds: Array.isArray(data.targetUserIds) ? data.targetUserIds : [],
    createdAt: typeof data.createdAt === 'string' && data.createdAt ? data.createdAt : new Date(0).toISOString(),
  };
}

function sortNotificationsDesc(list: AppNotification[]): AppNotification[] {
  return [...list].sort((a, b) => {
    const tsA = Date.parse(a.createdAt || '') || 0;
    const tsB = Date.parse(b.createdAt || '') || 0;
    if (tsB !== tsA) return tsB - tsA;
    return (b.id || '').localeCompare(a.id || '');
  });
}

function applyReadEntry(
  item: AppNotification,
  userIds: string[],
  primaryUserId: string,
  receipt: NotificationReadReceipt
): AppNotification {
  const existingReadBy = Array.isArray(item.readBy) ? item.readBy : [];
  const nextReadBy = Array.from(new Set([...existingReadBy, ...userIds]));
  const existingReceipts =
    item.readReceipts && typeof item.readReceipts === 'object' ? item.readReceipts : {};
  const nextReceipts: Record<string, NotificationReadReceipt> = {
    ...existingReceipts,
    ...(existingReceipts[primaryUserId] ? {} : { [primaryUserId]: receipt }),
  };
  return {
    ...item,
    readBy: nextReadBy,
    readReceipts: nextReceipts,
  };
}

function reconcileWithPending(serverList: AppNotification[], isAuthoritativeSnapshot: boolean): AppNotification[] {
  const now = Date.now();
  const serverIds = new Set(serverList.map((item) => item.id));

  // Clear expired or confirmed pending deletes
  for (const [id, expiresAt] of pendingDeletes.entries()) {
    if ((isAuthoritativeSnapshot && !serverIds.has(id)) || now > expiresAt) {
      pendingDeletes.delete(id);
    }
  }

  // Filter out pending deleted items
  const map = new Map<string, AppNotification>();
  serverList.forEach((raw) => {
    if (pendingDeletes.has(raw.id)) return;
    const normalized = normalizeNotificationDoc(raw, raw.id);
    map.set(normalized.id, normalized);
  });

  // Merge pending in-flight optimistic creates
  for (const [id, entry] of pendingCreates.entries()) {
    if (isAuthoritativeSnapshot && serverIds.has(id)) {
      pendingCreates.delete(id);
      continue;
    }
    if (now > entry.expiresAt) {
      pendingCreates.delete(id);
      continue;
    }
    if (!map.has(id) && !pendingDeletes.has(id)) {
      map.set(id, entry.record);
    }
  }

  // Merge offline-queued system notifications so they never disappear before syncing
  const storedPendingSys = readPendingSystemWrites();
  if (storedPendingSys.length > 0) {
    let remaining: AppNotification[] | null = null;
    storedPendingSys.forEach((rec) => {
      if (isAuthoritativeSnapshot && serverIds.has(rec.id)) {
        if (!remaining) remaining = storedPendingSys.filter((x) => !serverIds.has(x.id));
        return;
      }
      if (!map.has(rec.id) && !pendingDeletes.has(rec.id)) {
        map.set(rec.id, normalizeNotificationDoc(rec, rec.id));
      }
    });
    if (remaining) {
      writePendingSystemWrites(remaining);
    }
  }

  // Apply persistent offline pending reads
  const storedPendingReads = readPendingReadWrites();
  if (storedPendingReads.length > 0) {
    const stillPending: StoredPendingRead[] = [];
    storedPendingReads.forEach((entry) => {
      const target = map.get(entry.notificationId);
      if (!target) {
        if (!isAuthoritativeSnapshot) stillPending.push(entry);
        return;
      }
      const alreadySynced = entry.userIds.every(
        (id) => Array.isArray(target.readBy) && target.readBy.includes(id)
      );
      if (isAuthoritativeSnapshot && alreadySynced) {
        return;
      }
      map.set(
        entry.notificationId,
        applyReadEntry(target, entry.userIds, entry.primaryUserId, entry.receipt)
      );
      stillPending.push(entry);
    });
    if (stillPending.length !== storedPendingReads.length) {
      writePendingReadWrites(stillPending);
    }
  }

  // Apply in-memory pending optimistic reads
  for (const [notifId, entry] of pendingReads.entries()) {
    const target = map.get(notifId);
    if (!target || now > entry.expiresAt) {
      pendingReads.delete(notifId);
      continue;
    }
    const alreadySynced = entry.userIds.every(
      (id) => Array.isArray(target.readBy) && target.readBy.includes(id)
    );
    if (isAuthoritativeSnapshot && alreadySynced) {
      pendingReads.delete(notifId);
      continue;
    }
    map.set(notifId, applyReadEntry(target, entry.userIds, entry.primaryUserId, entry.receipt));
  }

  return sortNotificationsDesc(Array.from(map.values())).slice(0, 150);
}

function broadcastSharedNotifications(
  list: AppNotification[],
  newlyAdded: AppNotification[] = [],
  writeCache = true
): void {
  sharedNotificationsList = list;
  if (writeCache) {
    writeCachedNotifications(list);
  }
  notificationSubscribers.forEach((cb) => {
    try {
      cb(list, newlyAdded);
    } catch {
      // Ignore individual listener failure
    }
  });
}

function getFirestoreErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code || '').toLowerCase();
  }
  return '';
}

function isMissingIndexError(err: unknown): boolean {
  const code = getFirestoreErrorCode(err);
  if (code === 'failed-precondition') return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  return msg.includes('requires an index') || msg.includes('failed-precondition');
}

function isNonRetryableFirestoreError(err: unknown): boolean {
  const code = getFirestoreErrorCode(err);
  return (
    code === 'permission-denied' ||
    code === 'not-found' ||
    code === 'invalid-argument' ||
    code === 'unimplemented'
  );
}

interface PersistReadResult {
  ok: boolean;
  permanent?: boolean;
}

async function persistReadReceiptToFirestore(
  notificationId: string,
  allUserIds: string[],
  primaryUserId: string,
  receipt: NotificationReadReceipt,
  existingReceipts?: Record<string, NotificationReadReceipt> | null
): Promise<PersistReadResult> {
  const ref = doc(db, NOTIFICATIONS_COLLECTION, notificationId);
  const sanitizedReceipt = sanitizeFirestoreData(receipt);

  try {
    await updateDoc(
      ref,
      new FieldPath('readBy'),
      arrayUnion(...allUserIds),
      new FieldPath('readReceipts', primaryUserId),
      sanitizedReceipt
    );
    return { ok: true };
  } catch (primaryErr) {
    const primaryCode = getFirestoreErrorCode(primaryErr);

    // Only fall back to rewriting `readReceipts` if the field path update itself failed due to malformed/null legacy map.
    // Never rewrite the full map on network, permission, or not-found errors (avoids clobbering concurrent readers).
    if (primaryCode === 'invalid-argument') {
      try {
        const safeReceipts =
          existingReceipts && typeof existingReceipts === 'object' ? { ...existingReceipts } : {};
        safeReceipts[primaryUserId] = sanitizedReceipt;
        await updateDoc(ref, {
          readBy: arrayUnion(...allUserIds),
          readReceipts: sanitizeFirestoreData(safeReceipts),
        });
        return { ok: true };
      } catch (fallbackErr) {
        console.warn(
          'Could not mark notification read in Firestore:',
          `${NOTIFICATIONS_COLLECTION}/${notificationId}`,
          primaryErr,
          fallbackErr
        );
        return { ok: false, permanent: isNonRetryableFirestoreError(fallbackErr) };
      }
    }

    console.warn(
      'Could not mark notification read in Firestore:',
      `${NOTIFICATIONS_COLLECTION}/${notificationId}`,
      primaryErr
    );
    return { ok: false, permanent: isNonRetryableFirestoreError(primaryErr) };
  }
}

async function flushOfflineNotificationQueues(): Promise<void> {
  if (sharedFlushingOfflineQueue) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (!auth.currentUser) return;

  sharedFlushingOfflineQueue = true;
  try {
    const pendingSys = readPendingSystemWrites();
    if (pendingSys.length > 0) {
      const failed: AppNotification[] = [];
      for (const rec of pendingSys) {
        try {
          await setDoc(doc(db, NOTIFICATIONS_COLLECTION, rec.id), sanitizeFirestoreData(rec));
        } catch (err) {
          if (!isNonRetryableFirestoreError(err)) {
            failed.push(rec);
          } else {
            console.warn('Dropped non-retryable queued system notification:', rec.id, err);
          }
        }
      }
      writePendingSystemWrites(failed);
    }

    const pendingReadList = readPendingReadWrites();
    if (pendingReadList.length > 0) {
      const failedReads: StoredPendingRead[] = [];
      for (const entry of pendingReadList) {
        const existing = sharedNotificationsList.find((n) => n.id === entry.notificationId);
        const res = await persistReadReceiptToFirestore(
          entry.notificationId,
          entry.userIds,
          entry.primaryUserId,
          entry.receipt,
          existing?.readReceipts
        );
        if (!res.ok && !res.permanent) {
          failedReads.push(entry);
        }
      }
      writePendingReadWrites(failedReads);
    }
  } finally {
    sharedFlushingOfflineQueue = false;
  }
}

function stopSharedNotificationListener(): void {
  if (sharedRetryTimer) {
    clearTimeout(sharedRetryTimer);
    sharedRetryTimer = null;
  }
  if (sharedFirestoreUnsub) {
    try {
      sharedFirestoreUnsub();
    } catch {
      // ignore teardown errors
    }
    sharedFirestoreUnsub = null;
  }
  sharedIsFirstSnapshot = true;
}

/**
 * Clears all in-memory and cached notification state on logout so a subsequent user
 * in the same browser never inherits the previous user's notifications or pending queues.
 */
export function resetNotificationState(): void {
  stopSharedNotificationListener();
  sharedNotificationsList = [];
  sharedHasServerSnapshot = false;
  sharedUseUnorderedFallback = false;
  sharedRetryCount = 0;
  pendingCreates.clear();
  pendingReads.clear();
  pendingDeletes.clear();
  recentSystemEventMap.clear();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(LOCAL_NOTIFICATIONS_CACHE_KEY);
      window.localStorage.removeItem(PENDING_SYS_NOTIFS_KEY);
      window.localStorage.removeItem(PENDING_READS_KEY);
    }
  } catch {
    // ignore storage errors
  }
  notificationSubscribers.forEach((cb) => {
    try {
      cb([], []);
    } catch {
      // ignore individual listener failure
    }
  });
}

function handleWindowOnlineForNotifications(): void {
  void flushOfflineNotificationQueues();
  if (notificationSubscribers.size > 0 && !sharedFirestoreUnsub) {
    sharedRetryCount = 0;
    sharedUseUnorderedFallback = false;
    startSharedNotificationListener();
  }
}

function handleVisibilityChangeForNotifications(): void {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
    void flushOfflineNotificationQueues();
    if (notificationSubscribers.size > 0 && !sharedFirestoreUnsub) {
      sharedRetryCount = 0;
      startSharedNotificationListener();
    }
  }
}

function handleCrossTabStorageSync(event: StorageEvent): void {
  if (event.key !== LOCAL_NOTIFICATIONS_CACHE_KEY || !event.newValue) return;
  if (notificationSubscribers.size === 0) return;
  try {
    const parsed = JSON.parse(event.newValue);
    if (!Array.isArray(parsed)) return;
    const prevIds = new Set(sharedNotificationsList.map((n) => n.id));
    const reconciled = reconcileWithPending(parsed as AppNotification[], false);
    const newlyAdded = reconciled.filter((n) => !prevIds.has(n.id));
    broadcastSharedNotifications(reconciled, newlyAdded, false);
  } catch {
    // ignore malformed storage sync payload
  }
}

function ensureGlobalNotificationListeners(): void {
  if (typeof window === 'undefined' || sharedGlobalListenersAttached) return;
  window.addEventListener('online', handleWindowOnlineForNotifications);
  window.addEventListener('storage', handleCrossTabStorageSync);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChangeForNotifications);
  }
  sharedGlobalListenersAttached = true;
}

function startSharedNotificationListener(): void {
  if (sharedFirestoreUnsub || notificationSubscribers.size === 0) return;

  ensureGlobalNotificationListeners();
  void flushOfflineNotificationQueues();

  const colPath = NOTIFICATIONS_COLLECTION;
  sharedIsFirstSnapshot = true;

  try {
    const q = sharedUseUnorderedFallback
      ? query(collection(db, NOTIFICATIONS_COLLECTION), limit(150))
      : query(
          collection(db, NOTIFICATIONS_COLLECTION),
          orderBy('createdAt', 'desc'),
          limit(150)
        );

    sharedFirestoreUnsub = onSnapshot(
      q,
      (snapshot) => {
        sharedRetryCount = 0;
        sharedHasServerSnapshot = true;
        const rawList: AppNotification[] = snapshot.docs.map((d) =>
          normalizeNotificationDoc(d.data() as AppNotification, d.id)
        );

        const newlyAdded: AppNotification[] = [];
        if (!sharedIsFirstSnapshot) {
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'added' && !pendingDeletes.has(change.doc.id)) {
              newlyAdded.push(
                normalizeNotificationDoc(change.doc.data() as AppNotification, change.doc.id)
              );
            }
          });
        }
        sharedIsFirstSnapshot = false;

        const reconciled = reconcileWithPending(rawList, true);
        broadcastSharedNotifications(reconciled, newlyAdded);
      },
      (error) => {
        console.warn('Notifications snapshot listener error:', colPath, error);
        if (sharedFirestoreUnsub) {
          try {
            sharedFirestoreUnsub();
          } catch {
            // ignore
          }
          sharedFirestoreUnsub = null;
        }

        // Only switch to unordered fallback when Firestore specifically reports a missing index
        if (
          !sharedUseUnorderedFallback &&
          isMissingIndexError(error) &&
          notificationSubscribers.size > 0
        ) {
          sharedUseUnorderedFallback = true;
          startSharedNotificationListener();
          return;
        }

        const base =
          sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();
        const reconciled = reconcileWithPending(base, false);
        broadcastSharedNotifications(reconciled, [], false);

        if (notificationSubscribers.size > 0 && sharedRetryCount < MAX_SHARED_RETRIES) {
          sharedRetryCount += 1;
          const delayMs = Math.min(2000 * Math.pow(2, sharedRetryCount - 1), 30000);
          sharedRetryTimer = setTimeout(() => {
            sharedRetryTimer = null;
            startSharedNotificationListener();
          }, delayMs);
        }
      }
    );
  } catch (err) {
    console.warn('Could not subscribe to notifications:', err);
    const base =
      sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();
    const reconciled = reconcileWithPending(base, false);
    broadcastSharedNotifications(reconciled, [], false);
  }
}

/**
 * Forces a fresh one-shot Firestore fetch and reconnects the real-time listener if dormant.
 */
export async function refreshNotificationsFromFirestore(): Promise<AppNotification[]> {
  await flushOfflineNotificationQueues();

  sharedUseUnorderedFallback = false;
  let snap;
  try {
    snap = await getDocs(
      query(collection(db, NOTIFICATIONS_COLLECTION), orderBy('createdAt', 'desc'), limit(150))
    );
  } catch (err) {
    if (isMissingIndexError(err)) {
      snap = await getDocs(query(collection(db, NOTIFICATIONS_COLLECTION), limit(150)));
    } else {
      throw err;
    }
  }

  const rawList = snap.docs.map((d) =>
    normalizeNotificationDoc(d.data() as AppNotification, d.id)
  );
  sharedHasServerSnapshot = true;
  const reconciled = reconcileWithPending(rawList, true);
  broadcastSharedNotifications(reconciled, []);

  if (notificationSubscribers.size > 0 && !sharedFirestoreUnsub) {
    sharedRetryCount = 0;
    startSharedNotificationListener();
  }

  return reconciled;
}

export function subscribeToNotifications(onUpdate: NotificationSubscriber): () => void {
  notificationSubscribers.add(onUpdate);

  const cachedBase =
    sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();
  if (cachedBase.length > 0 || sharedHasServerSnapshot) {
    const reconciled = reconcileWithPending(cachedBase, false);
    sharedNotificationsList = reconciled;
    onUpdate(reconciled, []);
  }

  startSharedNotificationListener();

  return () => {
    notificationSubscribers.delete(onUpdate);
    if (notificationSubscribers.size === 0) {
      stopSharedNotificationListener();
    }
  };
}

export type SystemNotificationEventType = 'login' | 'password_change' | 'claim_submission';

export function generateSystemNotificationId(): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `sys_${Date.now()}_${rand}`;
}

export interface SendSystemNotificationInput {
  /** Optional pre-generated Firestore-safe ID (`^[a-zA-Z0-9_-]{1,64}$`) so Dynamic Island can deep-link to the record */
  id?: string;
  userId: string;
  extraUserIds?: (string | null | undefined)[];
  userName?: string;
  userBranch?: string;
  heading: string;
  body: string;
  priority?: NotificationPriority;
  eventType?: SystemNotificationEventType;
  /** Suppresses the live Dynamic Island popup in the current browser session when a rich local toast was already emitted */
  suppressIslandPopup?: boolean;
}

/**
 * Sends a Firestore-backed per-user System notification (labeled "System").
 * Strictly conforms to firestore.rules allowed keys and senderRole enum.
 * Optimistically broadcasts to the live hub and defends against stale snapshot overwrites.
 */
export async function sendSystemNotification(
  input: SendSystemNotificationInput
): Promise<AppNotification | null> {
  const targetUserIds = getUserCandidateIds(input.userId, ...(input.extraUserIds || []));
  const cleanHeading = (input.heading || '').trim();
  const cleanBody = (input.body || '').trim();
  if (targetUserIds.length === 0 || !cleanHeading || !cleanBody) return null;

  if (input.eventType) {
    const now = Date.now();
    const dedupeKey = `${targetUserIds[0]}::${input.eventType}::${cleanHeading.toLowerCase()}`;
    const lastTs = recentSystemEventMap.get(dedupeKey);
    if (lastTs && now - lastTs < SYSTEM_EVENT_DEDUPE_MS) {
      return null;
    }
    recentSystemEventMap.set(dedupeKey, now);
  }

  const rawProvidedId = (input.id || '').trim();
  const id =
    rawProvidedId && rawProvidedId.length <= 64 && /^[a-zA-Z0-9_-]+$/.test(rawProvidedId)
      ? rawProvidedId
      : generateSystemNotificationId();
  const nowIso = new Date().toISOString();
  const cleanUserName = (input.userName || 'Staff Member').trim();
  const cleanBranch = (input.userBranch || '').trim();
  const targetLabel = cleanBranch ? `${cleanUserName} (${cleanBranch})` : cleanUserName;

  const record: AppNotification = {
    id,
    heading: cleanHeading.slice(0, 160),
    body: cleanBody.slice(0, 4000),
    priority: input.priority || 'low',
    targetScope: 'users',
    targetLabel: targetLabel.slice(0, 200),
    targetUserIds,
    recipientCount: 1,
    sendViaApp: true,
    sendViaEmail: false,
    emailDispatchStatus: 'not_requested',
    emailDispatchedCount: 0,
    senderId: 'system',
    senderName: 'System',
    senderRole: 'super_admin',
    senderBranch: 'System',
    readBy: [],
    readReceipts: {},
    createdAt: nowIso,
  };

  // Pin in pendingCreates BEFORE broadcasting so in-flight snapshots cannot wipe it
  pendingCreates.set(id, {
    record,
    expiresAt: Date.now() + OPTIMISTIC_CREATE_TTL_MS,
  });

  // Optionally suppress duplicate Dynamic Island popup in THIS browser session
  // (the notification still appears immediately in the Notification Center inbox & unread counter)
  if (input.suppressIslandPopup) {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        targetUserIds.forEach((uid) => {
          const key = `ot_shown_island_${uid}`;
          const raw = window.sessionStorage.getItem(key);
          const existing = raw ? JSON.parse(raw) : [];
          const next = Array.from(new Set([...(Array.isArray(existing) ? existing : []), id])).slice(-200);
          window.sessionStorage.setItem(key, JSON.stringify(next));
        });
      }
    } catch {
      // ignore sessionStorage errors
    }
  }

  // Immediate optimistic update for instant Dynamic Island popup + unread counter sync
  const baseList =
    sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();
  const optimisticNext = reconcileWithPending(
    [record, ...baseList.filter((item) => item.id !== id)],
    false
  );
  broadcastSharedNotifications(optimisticNext, input.suppressIslandPopup ? [] : [record]);

  if (!auth.currentUser) {
    const existingPending = readPendingSystemWrites().filter((item) => item.id !== id);
    writePendingSystemWrites([record, ...existingPending]);
    return record;
  }

  try {
    await setDoc(doc(db, NOTIFICATIONS_COLLECTION, id), sanitizeFirestoreData(record));
  } catch (error) {
    // Non-fatal: queue for retry when online so login/password/claim alerts never vanish
    console.warn('Could not persist system notification to Firestore; queued locally:', error);
    const existingPending = readPendingSystemWrites().filter((item) => item.id !== id);
    writePendingSystemWrites([record, ...existingPending]);
  }

  return record;
}

export interface SendNotificationInput {
  heading: string;
  body: string;
  priority: NotificationPriority;
  imageUrl?: string;
  targetScope: NotificationTargetScope;
  targetBranch?: string;
  targetBranchCode?: string;
  selectedUserIds: string[];
  allUsers: UserProfile[];
  sendViaApp: boolean;
  sendViaEmail: boolean;
  sender: UserProfile;
  isSuperAdmin: boolean;
}

export interface SendNotificationResult {
  notification: AppNotification;
  emailSentCount: number;
  emailFailedCount: number;
  emailError?: string;
}

export async function sendNotification(
  input: SendNotificationInput
): Promise<SendNotificationResult> {
  const cleanHeading = input.heading.trim();
  const cleanBody = input.body.trim();
  const cleanImageUrl = (input.imageUrl || '').trim();

  if (!cleanHeading) throw new Error('Please enter a notification heading.');
  if (!cleanBody) throw new Error('Please enter a notification message body.');
  if (!input.sendViaApp && !input.sendViaEmail) {
    throw new Error('Select at least one delivery channel (App or Email).');
  }
  if (cleanImageUrl && cleanImageUrl.length > MAX_IMAGE_URL_LENGTH) {
    throw new Error('Attached image is too large. Please upload a smaller image or use a shorter image URL.');
  }

  const isAdminSender =
    input.isSuperAdmin || input.sender.role === 'admin' || input.sender.role === 'super_admin';
  if (!isAdminSender) {
    throw new Error('Only administrators can broadcast notifications.');
  }

  // Enforce strict role-based branch isolation:
  // Regular admins can ONLY notify users in their own assigned branch.
  const senderBranch = (input.sender.branch || '').trim();
  const effectiveTargetBranch = input.isSuperAdmin
    ? (input.targetBranch || 'ALL').trim()
    : senderBranch;
  const effectiveTargetBranchCode = (
    input.isSuperAdmin ? input.targetBranchCode || '' : input.sender.branchCode || ''
  ).trim();

  if (!input.isSuperAdmin && !senderBranch) {
    throw new Error('Your administrator profile does not have an assigned branch.');
  }

  // Resolve target user records (match by branch name OR branch code for resilience)
  const targetBranchLower = effectiveTargetBranch.toLowerCase();
  const targetCodeLower = effectiveTargetBranchCode.toLowerCase();
  const branchFilteredUsers =
    effectiveTargetBranch === 'ALL'
      ? input.allUsers
      : input.allUsers.filter((u) => {
          const uBranch = (u.branch || '').trim().toLowerCase();
          const uCode = (u.branchCode || '').trim().toLowerCase();
          return (
            (targetBranchLower && uBranch === targetBranchLower) ||
            (targetCodeLower && uCode === targetCodeLower)
          );
        });

  const isAllUsersSelected =
    input.selectedUserIds.length === 0 || input.selectedUserIds.includes('ALL');

  const rawRecipients = isAllUsersSelected
    ? branchFilteredUsers
    : branchFilteredUsers.filter((u) => input.selectedUserIds.includes(u.id));

  let effectiveScope: NotificationTargetScope = 'users';
  if (input.isSuperAdmin && effectiveTargetBranch === 'ALL' && isAllUsersSelected) {
    effectiveScope = 'all';
  } else if (effectiveTargetBranch !== 'ALL' && isAllUsersSelected) {
    effectiveScope = 'branch';
  } else {
    effectiveScope = 'users';
  }

  // Exclude sender from recipient read-receipt target count for org/branch broadcasts
  // unless they are the only user (solo test scenario) or explicitly targeted by user.
  const nonSenderRecipients = rawRecipients.filter((u) => u.id !== input.sender.id);
  const resolvedRecipients =
    effectiveScope !== 'users' && nonSenderRecipients.length > 0
      ? nonSenderRecipients
      : rawRecipients;

  const resolvedUserIds = Array.from(
    new Set(resolvedRecipients.map((u) => u.id).filter(Boolean))
  ).slice(0, 1000);

  if (effectiveScope === 'users' && resolvedUserIds.length === 0) {
    throw new Error('Please select at least one recipient user.');
  }

  const targetLabel =
    effectiveScope === 'all'
      ? 'All Branches · All Users'
      : effectiveScope === 'branch'
      ? `${effectiveTargetBranch}${effectiveTargetBranchCode ? ` (#${effectiveTargetBranchCode})` : ''} · All Branch Users`
      : resolvedRecipients.length === 1
      ? `${getCallingName(resolvedRecipients[0], 'Staff Member')} (${resolvedRecipients[0].branch || effectiveTargetBranch})`
      : `${resolvedRecipients.length} Selected Users (${effectiveTargetBranch === 'ALL' ? 'Multi-Branch' : effectiveTargetBranch})`;

  const id = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const nowIso = new Date().toISOString();
  const normalizedSenderId = (input.sender.id || 'admin').trim().slice(0, 128);

  const notificationRecord: AppNotification = {
    id,
    heading: cleanHeading.slice(0, 160),
    body: cleanBody.slice(0, 4000),
    priority: input.priority,
    ...(cleanImageUrl ? { imageUrl: cleanImageUrl } : {}),
    targetScope: effectiveScope,
    targetLabel: targetLabel.slice(0, 200),
    ...(effectiveTargetBranch !== 'ALL' ? { targetBranch: effectiveTargetBranch.slice(0, 120) } : {}),
    ...(effectiveTargetBranchCode ? { targetBranchCode: effectiveTargetBranchCode.slice(0, 40) } : {}),
    targetUserIds: resolvedUserIds,
    recipientCount: resolvedRecipients.length,
    sendViaApp: input.sendViaApp,
    sendViaEmail: input.sendViaEmail,
    emailDispatchStatus: input.sendViaEmail ? 'pending' : 'not_requested',
    emailDispatchedCount: 0,
    senderId: normalizedSenderId,
    senderName: getCallingName(input.sender, 'Administrator').slice(0, 120),
    ...(input.sender.email ? { senderEmail: input.sender.email.trim().slice(0, 160) } : {}),
    senderRole: normalizeSenderRoleForRules(input.sender.role, input.isSuperAdmin),
    senderBranch: (senderBranch || 'Head Office').slice(0, 120),
    readBy: [],
    readReceipts: {},
    createdAt: nowIso,
  };

  // Validate email recipients before writing if email-only notification
  const recipientsWithEmail = input.sendViaEmail
    ? resolvedRecipients.filter((u) => typeof u.email === 'string' && u.email.includes('@'))
    : [];
  if (input.sendViaEmail && !input.sendViaApp && recipientsWithEmail.length === 0) {
    throw new Error('No selected recipients have valid email addresses.');
  }

  // Persist to Firestore FIRST so in-app alerts deliver immediately and emails are never sent for a failed save
  pendingCreates.set(id, {
    record: notificationRecord,
    expiresAt: Date.now() + OPTIMISTIC_CREATE_TTL_MS,
  });

  const docPath = `${NOTIFICATIONS_COLLECTION}/${id}`;
  try {
    await setDoc(doc(db, NOTIFICATIONS_COLLECTION, id), sanitizeFirestoreData(notificationRecord));
  } catch (error) {
    pendingCreates.delete(id);
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }

  // Broadcast immediately to local shared subscribers so UI reflects the new notification without waiting for emails
  const baseList =
    sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();
  const initialNextList = reconcileWithPending(
    [notificationRecord, ...baseList.filter((item) => item.id !== notificationRecord.id)],
    false
  );
  broadcastSharedNotifications(initialNextList, input.sendViaApp ? [notificationRecord] : []);

  let emailSentCount = 0;
  let emailFailedCount = 0;
  let emailError: string | undefined;

  if (input.sendViaEmail) {
    if (recipientsWithEmail.length === 0) {
      notificationRecord.emailDispatchStatus = 'failed';
      notificationRecord.emailDispatchedCount = 0;
      emailError = 'No selected recipients have valid email addresses.';
    } else {
      const BATCH_SIZE = 5;
      for (let i = 0; i < recipientsWithEmail.length; i += BATCH_SIZE) {
        const batch = recipientsWithEmail.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
          batch.map((recipient) =>
            sendNotificationEmailViaMake({
              to: recipient.email,
              recipientName: getCallingName(recipient, 'Team Member'),
              notificationId: id,
              heading: notificationRecord.heading,
              body: notificationRecord.body,
              priority: notificationRecord.priority,
              imageUrl: notificationRecord.imageUrl,
              senderRole: notificationRecord.senderRole,
              senderRoleLabel: getNotificationSenderRoleLabel(notificationRecord.senderRole),
            })
          )
        );

        batchResults.forEach((res) => {
          if (res.success) {
            emailSentCount += 1;
          } else {
            emailFailedCount += 1;
            if (!emailError && res.error) emailError = res.error;
          }
        });
      }

      notificationRecord.emailDispatchedCount = emailSentCount;
      notificationRecord.emailDispatchStatus =
        emailSentCount > 0 && emailFailedCount === 0
          ? 'sent'
          : emailSentCount > 0
          ? 'partial'
          : 'failed';
    }

    // Persist final email dispatch outcome back to Firestore and update local state
    try {
      await updateDoc(doc(db, NOTIFICATIONS_COLLECTION, id), {
        emailDispatchStatus: notificationRecord.emailDispatchStatus,
        emailDispatchedCount: notificationRecord.emailDispatchedCount,
      });
    } catch (updateErr) {
      console.warn('Could not update notification email dispatch status:', docPath, updateErr);
    }

    if (pendingCreates.has(id)) {
      pendingCreates.set(id, {
        record: notificationRecord,
        expiresAt: Date.now() + OPTIMISTIC_CREATE_TTL_MS,
      });
    }
    const updatedList = sharedNotificationsList.map((item) =>
      item.id === id
        ? {
            ...item,
            emailDispatchStatus: notificationRecord.emailDispatchStatus,
            emailDispatchedCount: notificationRecord.emailDispatchedCount,
          }
        : item
    );
    broadcastSharedNotifications(updatedList, []);
  }

  await recordAuditLog({
    action: 'NOTIFICATION_SEND',
    actionLabel: `Sent ${getPriorityMeta(input.priority).label} Priority Notification`,
    targetType: 'notification',
    targetId: id,
    targetDescription: `${notificationRecord.heading} -> ${targetLabel}`,
    afterState: {
      heading: notificationRecord.heading,
      priority: notificationRecord.priority,
      targetScope: notificationRecord.targetScope,
      targetLabel,
      sendViaApp: notificationRecord.sendViaApp,
      sendViaEmail: notificationRecord.sendViaEmail,
      emailProvider: input.sendViaEmail ? 'make_webhook' : undefined,
      emailSentCount: input.sendViaEmail ? emailSentCount : 0,
      emailFailedCount: input.sendViaEmail ? emailFailedCount : 0,
      recipientCount: resolvedRecipients.length,
    },
  }).catch(() => {});

  return {
    notification: notificationRecord,
    emailSentCount,
    emailFailedCount,
    emailError,
  };
}

export type ReaderProfileSummary = Pick<
  UserProfile,
  'name' | 'callingName' | 'branch' | 'employeeNumber' | 'pfNumber'
>;

export async function markNotificationAsRead(
  notificationId: string,
  userId?: string | null,
  readerProfile?: ReaderProfileSummary | null,
  extraUserIds?: (string | null | undefined)[]
): Promise<void> {
  const allUserIds = getUserCandidateIds(userId, ...(extraUserIds || []));
  if (!notificationId || allUserIds.length === 0) return;

  const primaryUserId = allUserIds[0];
  const readAt = new Date().toISOString();
  const displayReaderName = getCallingName(readerProfile, '').slice(0, 120);
  const receipt: NotificationReadReceipt = {
    userId: primaryUserId,
    readAt,
    ...(displayReaderName ? { userName: displayReaderName } : {}),
    ...(readerProfile?.employeeNumber || readerProfile?.pfNumber
      ? {
          userPfNumber: String(
            readerProfile.employeeNumber || readerProfile.pfNumber
          ).slice(0, 40),
        }
      : {}),
    ...(readerProfile?.branch ? { userBranch: readerProfile.branch.slice(0, 120) } : {}),
  };

  // Pin in pendingReads so in-flight snapshots never revert the notification back to Unread
  pendingReads.set(notificationId, {
    userIds: allUserIds,
    primaryUserId,
    receipt,
    expiresAt: Date.now() + OPTIMISTIC_READ_TTL_MS,
  });

  // Update local cache & active subscribers optimistically for instant UI feedback
  let existingReceipts: Record<string, NotificationReadReceipt> | null = null;
  try {
    const cached =
      sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();
    if (cached.length > 0) {
      const target = cached.find((item) => item.id === notificationId);
      existingReceipts = target?.readReceipts || null;
      const nextCached = cached.map((item) =>
        item.id === notificationId
          ? applyReadEntry(item, allUserIds, primaryUserId, receipt)
          : item
      );
      broadcastSharedNotifications(nextCached, []);
    }
  } catch {
    // ignore local cache error
  }

  // If this notification is still only in the local pending system queue, mark it read there too
  const pendingSys = readPendingSystemWrites();
  if (pendingSys.some((item) => item.id === notificationId)) {
    const updatedPendingSys = pendingSys.map((item) =>
      item.id === notificationId
        ? applyReadEntry(item, allUserIds, primaryUserId, receipt)
        : item
    );
    writePendingSystemWrites(updatedPendingSys);
    return;
  }

  if (!auth.currentUser) {
    const existingPendingReads = readPendingReadWrites().filter(
      (r) => r.notificationId !== notificationId
    );
    writePendingReadWrites([
      ...existingPendingReads,
      { notificationId, userIds: allUserIds, primaryUserId, receipt },
    ]);
    return;
  }

  const persisted = await persistReadReceiptToFirestore(
    notificationId,
    allUserIds,
    primaryUserId,
    receipt,
    existingReceipts
  );

  if (!persisted.ok && !persisted.permanent) {
    const existingPendingReads = readPendingReadWrites().filter(
      (r) => r.notificationId !== notificationId
    );
    writePendingReadWrites([
      ...existingPendingReads,
      { notificationId, userIds: allUserIds, primaryUserId, receipt },
    ]);
  }
}

export async function markAllNotificationsAsRead(
  notifications: AppNotification[],
  userId?: string | null,
  readerProfile?: ReaderProfileSummary | null,
  extraUserIds?: (string | null | undefined)[]
): Promise<number> {
  const allUserIds = getUserCandidateIds(userId, ...(extraUserIds || []));
  if (allUserIds.length === 0) return 0;

  const unread = notifications.filter(
    (n) => isAppVisibleNotification(n) && isNotificationUnreadForUser(n, allUserIds[0], allUserIds.slice(1))
  );
  if (unread.length === 0) return 0;

  await Promise.all(
    unread.map((n) => markNotificationAsRead(n.id, allUserIds[0], readerProfile, allUserIds.slice(1)))
  );
  return unread.length;
}

export interface NotificationRecipientReceipt {
  userId: string;
  name: string;
  pfNumber?: string;
  branch?: string;
  hasRead: boolean;
  readAt?: string;
}

export interface NotificationReadSummary {
  totalRecipients: number;
  openedCount: number;
  unopenedCount: number;
  openRatePercent: number;
  recipients: NotificationRecipientReceipt[];
}

export function getNotificationReadSummary(
  notification: AppNotification,
  allUsers: UserProfile[] = []
): NotificationReadSummary {
  const userMap = new Map<string, UserProfile>();
  allUsers.forEach((u) => {
    if (u.id) userMap.set(u.id, u);
  });

  // Determine canonical target recipient IDs
  let targetIds = Array.isArray(notification.targetUserIds)
    ? Array.from(new Set(notification.targetUserIds.filter(Boolean)))
    : [];

  // Fallback for legacy org/branch broadcasts created before targetUserIds populated
  if (targetIds.length === 0 && allUsers.length > 0) {
    if (notification.targetScope === 'all') {
      targetIds = allUsers
        .map((u) => u.id)
        .filter((id) => id && id !== notification.senderId);
    } else if (notification.targetScope === 'branch' && notification.targetBranch) {
      const targetBranchLower = notification.targetBranch.trim().toLowerCase();
      targetIds = allUsers
        .filter((u) => (u.branch || '').trim().toLowerCase() === targetBranchLower)
        .map((u) => u.id)
        .filter((id) => id && id !== notification.senderId);
    }
  }

  const targetSet = new Set(targetIds);
  const receiptMap = notification.readReceipts || {};
  const rawReaders = new Set<string>([
    ...(Array.isArray(notification.readBy) ? notification.readBy : []),
    ...Object.keys(receiptMap),
  ]);

  const validReaderIds = Array.from(rawReaders).filter((readerId) => {
    if (!readerId) return false;
    if (
      readerId === notification.senderId &&
      notification.targetScope !== 'users' &&
      !receiptMap[readerId] &&
      targetIds.length > 1
    ) {
      return false;
    }
    return targetSet.size > 0 ? targetSet.has(readerId) : readerId !== notification.senderId;
  });

  const validReaderSet = new Set(validReaderIds);

  const combinedIds = Array.from(new Set([...targetIds, ...validReaderIds]));
  const recipients: NotificationRecipientReceipt[] = combinedIds.map((uid) => {
    const profile = userMap.get(uid);
    const receipt = receiptMap[uid];
    const hasRead = validReaderSet.has(uid);
    return {
      userId: uid,
      name: profile
        ? getCallingName(profile, receipt?.userName || 'Staff Member')
        : receipt?.userName || 'Staff Member',
      pfNumber: receipt?.userPfNumber || profile?.employeeNumber || profile?.pfNumber,
      branch: receipt?.userBranch || profile?.branch || notification.targetBranch,
      hasRead,
      readAt: receipt?.readAt,
    };
  });

  recipients.sort((a, b) => {
    if (a.hasRead !== b.hasRead) return a.hasRead ? -1 : 1;
    if (a.hasRead && b.hasRead && a.readAt && b.readAt) {
      return b.readAt.localeCompare(a.readAt);
    }
    return a.name.localeCompare(b.name);
  });

  const totalRecipients = Math.max(
    combinedIds.length,
    typeof notification.recipientCount === 'number' ? notification.recipientCount : 0
  );
  const openedCount = validReaderIds.length;
  const unopenedCount = Math.max(0, totalRecipients - openedCount);
  const openRatePercent =
    totalRecipients > 0 ? Math.min(100, Math.round((openedCount / totalRecipients) * 100)) : 0;

  return {
    totalRecipients,
    openedCount,
    unopenedCount,
    openRatePercent,
    recipients,
  };
}

export interface DeleteNotificationRequester {
  userProfile?: UserProfile | null;
  fallbackUid?: string | null;
  isSuperAdmin?: boolean;
}

export async function deleteNotificationById(
  notification: AppNotification,
  requester?: DeleteNotificationRequester
): Promise<void> {
  if (
    requester &&
    !canUserDeleteNotification(
      notification,
      requester.userProfile,
      requester.fallbackUid,
      Boolean(requester.isSuperAdmin)
    )
  ) {
    throw new Error('Only the notification sender or a Super Admin can delete this notification.');
  }

  const prevList =
    sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();

  // Optimistically hide and pin against in-flight snapshots
  pendingDeletes.set(notification.id, Date.now() + OPTIMISTIC_DELETE_TTL_MS);
  pendingCreates.delete(notification.id);
  pendingReads.delete(notification.id);
  writePendingSystemWrites(
    readPendingSystemWrites().filter((item) => item.id !== notification.id)
  );
  writePendingReadWrites(
    readPendingReadWrites().filter((item) => item.notificationId !== notification.id)
  );

  removeNotificationFromCache(notification.id);
  broadcastSharedNotifications(
    prevList.filter((item) => item.id !== notification.id),
    []
  );

  const docPath = `${NOTIFICATIONS_COLLECTION}/${notification.id}`;
  try {
    await deleteDoc(doc(db, NOTIFICATIONS_COLLECTION, notification.id));
  } catch (error) {
    // Roll back optimistic delete if Firestore rejected the operation
    pendingDeletes.delete(notification.id);
    broadcastSharedNotifications(prevList, []);
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }

  await recordAuditLog({
    action: 'NOTIFICATION_DELETE',
    actionLabel: 'Deleted Notification',
    targetType: 'notification',
    targetId: notification.id,
    targetDescription: notification.heading,
    beforeState: {
      heading: notification.heading,
      priority: notification.priority,
      targetLabel: notification.targetLabel,
      senderId: notification.senderId,
    },
  }).catch(() => {});
}

/**
 * Compresses an uploaded image file to stay well inside Firestore document size limits.
 */
export async function compressNotificationImage(
  file: File,
  maxWidth = 960,
  maxChars = 420000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file selected.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Browser canvas unavailable for image compression.'));
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);

        let quality = 0.82;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > maxChars && quality > 0.35) {
          quality -= 0.12;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        if (dataUrl.length > maxChars) {
          reject(
            new Error(
              'Image is too large even after compression. Please pick a smaller image or paste an image URL.'
            )
          );
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

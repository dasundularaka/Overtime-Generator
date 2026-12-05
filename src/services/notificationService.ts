import {
  FieldPath,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase/config';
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
        badgeClasses: 'bg-red-50 text-red-700 border-red-200',
        solidBadgeClasses: 'bg-red-600 text-white',
        dotColorClass: 'bg-red-600',
        accentBarClass: 'bg-red-600',
        ringClass: 'ring-red-200',
      };
    case 'medium':
      return {
        key: 'medium',
        label: 'Medium',
        badgeClasses: 'bg-amber-50 text-amber-800 border-amber-200',
        solidBadgeClasses: 'bg-amber-500 text-white',
        dotColorClass: 'bg-amber-500',
        accentBarClass: 'bg-amber-500',
        ringClass: 'ring-amber-200',
      };
    case 'low':
    default:
      return {
        key: 'low',
        label: 'Low',
        badgeClasses: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        solidBadgeClasses: 'bg-emerald-600 text-white',
        dotColorClass: 'bg-emerald-600',
        accentBarClass: 'bg-emerald-600',
        ringClass: 'ring-emerald-200',
      };
  }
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
    localStorage.setItem(LOCAL_NOTIFICATIONS_CACHE_KEY, JSON.stringify(list.slice(0, 120)));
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

export function isNotificationSender(
  notification: AppNotification | null | undefined,
  user?: UserProfile | null,
  fallbackUid?: string | null
): boolean {
  if (!notification) return false;
  const candidateIds = [user?.id, fallbackUid].filter(Boolean) as string[];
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
  return isSuperAdmin || isNotificationSender(notification, user, fallbackUid);
}

export function isNotificationForUser(
  notification: AppNotification,
  user: UserProfile | null,
  fallbackUid?: string
): boolean {
  const uid = user?.id || fallbackUid || '';
  if (!uid && !user) return false;

  if (notification.targetScope === 'all') {
    return true;
  }

  if (notification.targetScope === 'branch') {
    if (uid && Array.isArray(notification.targetUserIds) && notification.targetUserIds.includes(uid)) {
      return true;
    }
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

  return uid ? Array.isArray(notification.targetUserIds) && notification.targetUserIds.includes(uid) : false;
}

export function hasUserReadNotification(
  notification: AppNotification,
  userId?: string | null
): boolean {
  if (!userId) return false;
  return Boolean(
    (Array.isArray(notification.readBy) && notification.readBy.includes(userId)) ||
      (notification.readReceipts && Boolean(notification.readReceipts[userId]))
  );
}

export function getUserReadTimestamp(
  notification: AppNotification,
  userId?: string | null
): string | null {
  if (!userId || !notification.readReceipts) return null;
  return notification.readReceipts[userId]?.readAt || null;
}

export function isNotificationUnreadForUser(
  notification: AppNotification,
  userId?: string | null
): boolean {
  if (!userId) return false;
  // Do not mark an admin's own branch/org-wide broadcast as unread for themselves
  if (notification.senderId === userId && notification.targetScope !== 'users') {
    return false;
  }
  return !hasUserReadNotification(notification, userId);
}

type NotificationSubscriber = (
  notifications: AppNotification[],
  newAdded: AppNotification[]
) => void;

const notificationSubscribers = new Set<NotificationSubscriber>();
let sharedNotificationsList: AppNotification[] = [];
let sharedFirestoreUnsub: (() => void) | null = null;
let sharedIsFirstSnapshot = true;
let sharedRetryTimer: ReturnType<typeof setTimeout> | null = null;
let sharedRetryCount = 0;
let sharedOnlineListenerAttached = false;
const MAX_SHARED_RETRIES = 4;

// Deduplicate automated system events (e.g. rapid duplicate auth callback)
const recentSystemEventMap = new Map<string, number>();
const SYSTEM_EVENT_DEDUPE_MS = 3500;

function normalizeNotificationDoc(data: AppNotification, docId: string): AppNotification {
  return {
    ...data,
    id: data.id || docId,
    readBy: Array.isArray(data.readBy) ? data.readBy : [],
    readReceipts:
      data.readReceipts && typeof data.readReceipts === 'object' ? data.readReceipts : {},
    targetUserIds: Array.isArray(data.targetUserIds) ? data.targetUserIds : [],
  };
}

function broadcastSharedNotifications(
  list: AppNotification[],
  newlyAdded: AppNotification[] = []
): void {
  sharedNotificationsList = list;
  writeCachedNotifications(list);
  notificationSubscribers.forEach((cb) => {
    try {
      cb(list, newlyAdded);
    } catch {
      // Ignore individual listener failure
    }
  });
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

function handleWindowOnlineForNotifications(): void {
  if (notificationSubscribers.size > 0 && !sharedFirestoreUnsub) {
    sharedRetryCount = 0;
    startSharedNotificationListener();
  }
}

function startSharedNotificationListener(): void {
  if (sharedFirestoreUnsub || notificationSubscribers.size === 0) return;

  if (typeof window !== 'undefined' && !sharedOnlineListenerAttached) {
    window.addEventListener('online', handleWindowOnlineForNotifications);
    sharedOnlineListenerAttached = true;
  }

  const colPath = NOTIFICATIONS_COLLECTION;
  sharedIsFirstSnapshot = true;

  try {
    const q = query(
      collection(db, NOTIFICATIONS_COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(150)
    );

    sharedFirestoreUnsub = onSnapshot(
      q,
      (snapshot) => {
        sharedRetryCount = 0;
        const list: AppNotification[] = snapshot.docs.map((d) =>
          normalizeNotificationDoc(d.data() as AppNotification, d.id)
        );

        const newlyAdded: AppNotification[] = [];
        if (!sharedIsFirstSnapshot) {
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'added') {
              newlyAdded.push(
                normalizeNotificationDoc(change.doc.data() as AppNotification, change.doc.id)
              );
            }
          });
        }
        sharedIsFirstSnapshot = false;

        broadcastSharedNotifications(list, newlyAdded);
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
        const fallback =
          sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();
        notificationSubscribers.forEach((cb) => {
          try {
            cb(fallback, []);
          } catch {
            // ignore
          }
        });
        if (notificationSubscribers.size > 0 && sharedRetryCount < MAX_SHARED_RETRIES) {
          sharedRetryCount += 1;
          const delayMs = Math.min(2000 * Math.pow(2, sharedRetryCount - 1), 16000);
          sharedRetryTimer = setTimeout(() => {
            sharedRetryTimer = null;
            startSharedNotificationListener();
          }, delayMs);
        }
      }
    );
  } catch (err) {
    console.warn('Could not subscribe to notifications:', err);
    const fallback =
      sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();
    notificationSubscribers.forEach((cb) => {
      try {
        cb(fallback, []);
      } catch {
        // ignore
      }
    });
  }
}

export function subscribeToNotifications(onUpdate: NotificationSubscriber): () => void {
  notificationSubscribers.add(onUpdate);

  const initialList =
    sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();
  if (initialList.length > 0) {
    sharedNotificationsList = initialList;
    onUpdate(initialList, []);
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

export interface SendSystemNotificationInput {
  userId: string;
  userName?: string;
  userBranch?: string;
  heading: string;
  body: string;
  priority?: NotificationPriority;
  eventType?: SystemNotificationEventType;
}

/**
 * Sends a Firestore-backed per-user System notification (labeled "System").
 * Strictly conforms to firestore.rules allowed keys and senderRole enum.
 * Optimistically broadcasts to the live hub so Dynamic Island & unread counts update immediately.
 */
export async function sendSystemNotification(
  input: SendSystemNotificationInput
): Promise<AppNotification | null> {
  const targetUserId = (input.userId || '').trim();
  const cleanHeading = (input.heading || '').trim();
  const cleanBody = (input.body || '').trim();
  if (!targetUserId || !cleanHeading || !cleanBody) return null;

  if (input.eventType) {
    const now = Date.now();
    const dedupeKey = `${targetUserId}::${input.eventType}`;
    const lastTs = recentSystemEventMap.get(dedupeKey);
    if (lastTs && now - lastTs < SYSTEM_EVENT_DEDUPE_MS) {
      return null;
    }
    recentSystemEventMap.set(dedupeKey, now);
  }

  const rand = Math.random().toString(36).slice(2, 7);
  const id = `sys_${Date.now()}_${rand}`;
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
    targetUserIds: [targetUserId],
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

  // Immediate optimistic update for instant Dynamic Island popup + unread counter sync
  const baseList =
    sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();
  const optimisticNext = [record, ...baseList.filter((item) => item.id !== id)].slice(0, 150);
  broadcastSharedNotifications(optimisticNext, [record]);

  try {
    await setDoc(doc(db, NOTIFICATIONS_COLLECTION, id), sanitizeFirestoreData(record));
  } catch (error) {
    // Non-fatal: login, password change, and claim submission must never fail if notification write fails
    console.warn('Could not persist system notification to Firestore:', error);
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

  if (!cleanHeading) throw new Error('Please enter a notification heading.');
  if (!cleanBody) throw new Error('Please enter a notification message body.');
  if (!input.sendViaApp && !input.sendViaEmail) {
    throw new Error('Select at least one delivery channel (App or Email).');
  }

  const isAdminSender = input.isSuperAdmin || input.sender.role === 'admin' || input.sender.role === 'super_admin';
  if (!isAdminSender) {
    throw new Error('Only administrators can broadcast notifications.');
  }

  // Enforce strict role-based branch isolation:
  // Regular admins can ONLY notify users in their own assigned branch.
  const senderBranch = (input.sender.branch || '').trim();
  const effectiveTargetBranch = input.isSuperAdmin
    ? (input.targetBranch || 'ALL').trim()
    : senderBranch;

  if (!input.isSuperAdmin && !senderBranch) {
    throw new Error('Your administrator profile does not have an assigned branch.');
  }

  // Resolve target user records
  const branchFilteredUsers =
    effectiveTargetBranch === 'ALL'
      ? input.allUsers
      : input.allUsers.filter(
          (u) => (u.branch || '').trim().toLowerCase() === effectiveTargetBranch.toLowerCase()
        );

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
      ? `${effectiveTargetBranch}${input.targetBranchCode ? ` (#${input.targetBranchCode})` : ''} · All Branch Users`
      : resolvedRecipients.length === 1
      ? `${getCallingName(resolvedRecipients[0], 'Staff Member')} (${resolvedRecipients[0].branch || effectiveTargetBranch})`
      : `${resolvedRecipients.length} Selected Users (${effectiveTargetBranch === 'ALL' ? 'Multi-Branch' : effectiveTargetBranch})`;

  const id = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const nowIso = new Date().toISOString();

  const notificationRecord: AppNotification = {
    id,
    heading: cleanHeading.slice(0, 160),
    body: cleanBody.slice(0, 4000),
    priority: input.priority,
    ...(input.imageUrl?.trim() ? { imageUrl: input.imageUrl.trim() } : {}),
    targetScope: effectiveScope,
    targetLabel: targetLabel.slice(0, 200),
    ...(effectiveTargetBranch !== 'ALL' ? { targetBranch: effectiveTargetBranch.slice(0, 120) } : {}),
    ...(input.targetBranchCode?.trim() ? { targetBranchCode: input.targetBranchCode.trim().slice(0, 40) } : {}),
    targetUserIds: resolvedUserIds,
    recipientCount: resolvedRecipients.length,
    sendViaApp: input.sendViaApp,
    sendViaEmail: input.sendViaEmail,
    emailDispatchStatus: input.sendViaEmail ? 'sent' : 'not_requested',
    emailDispatchedCount: 0,
    senderId: input.sender.id,
    senderName: getCallingName(input.sender, 'Administrator').slice(0, 120),
    ...(input.sender.email ? { senderEmail: input.sender.email.slice(0, 160) } : {}),
    senderRole: input.isSuperAdmin ? 'super_admin' : input.sender.role || 'admin',
    senderBranch: (senderBranch || 'Head Office').slice(0, 120),
    readBy: [],
    readReceipts: {},
    createdAt: nowIso,
  };

  let emailSentCount = 0;
  let emailFailedCount = 0;
  let emailError: string | undefined;

  if (input.sendViaEmail) {
    const recipientsWithEmail = resolvedRecipients.filter(
      (u) => typeof u.email === 'string' && u.email.includes('@')
    );

    if (recipientsWithEmail.length === 0) {
      notificationRecord.emailDispatchStatus = 'failed';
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
  }

  const docPath = `${NOTIFICATIONS_COLLECTION}/${id}`;
  try {
    await setDoc(doc(db, NOTIFICATIONS_COLLECTION, id), sanitizeFirestoreData(notificationRecord));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }

  // Broadcast immediately to local shared subscribers so UI reflects the new notification without waiting
  const baseList =
    sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();
  const nextList = [
    notificationRecord,
    ...baseList.filter((item) => item.id !== notificationRecord.id),
  ].slice(0, 150);
  broadcastSharedNotifications(nextList, [notificationRecord]);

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
  });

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
  readerProfile?: ReaderProfileSummary | null
): Promise<void> {
  if (!notificationId || !userId) return;
  const docPath = `${NOTIFICATIONS_COLLECTION}/${notificationId}`;
  const readAt = new Date().toISOString();
  const displayReaderName = getCallingName(readerProfile, '').slice(0, 120);
  const receipt: NotificationReadReceipt = {
    userId,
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

  // Update local cache & active subscribers optimistically for instant UI feedback
  try {
    const cached =
      sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();
    if (cached.length > 0) {
      const nextCached = cached.map((item) => {
        if (item.id !== notificationId) return item;
        const nextReadBy = Array.from(new Set([...(item.readBy || []), userId]));
        const existingReceipt = item.readReceipts?.[userId];
        return {
          ...item,
          readBy: nextReadBy,
          readReceipts: {
            ...(item.readReceipts || {}),
            [userId]: existingReceipt || receipt,
          },
        };
      });
      broadcastSharedNotifications(nextCached, []);
    }
  } catch {
    // ignore local cache error
  }

  try {
    await updateDoc(
      doc(db, NOTIFICATIONS_COLLECTION, notificationId),
      new FieldPath('readBy'),
      arrayUnion(userId),
      new FieldPath('readReceipts', userId),
      sanitizeFirestoreData(receipt)
    );
  } catch (error) {
    console.warn('Could not mark notification read:', docPath, error);
  }
}

export async function markAllNotificationsAsRead(
  notifications: AppNotification[],
  userId?: string | null,
  readerProfile?: ReaderProfileSummary | null
): Promise<void> {
  if (!userId) return;
  const unread = notifications.filter((n) => isNotificationUnreadForUser(n, userId));
  await Promise.all(unread.map((n) => markNotificationAsRead(n.id, userId, readerProfile)));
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

  // For non-user-specific broadcasts created with legacy sender auto-read (no receipt entry),
  // avoid counting sender as a recipient open unless they are explicitly in targetSet & have a receipt or no other targets exist.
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

  // Include any targeted user + any unexpected reader
  const combinedIds = Array.from(new Set([...targetIds, ...validReaderIds]));
  const recipients: NotificationRecipientReceipt[] = combinedIds.map((uid) => {
    const profile = userMap.get(uid);
    const receipt = receiptMap[uid];
    const hasRead = validReaderSet.has(uid);
    return {
      userId: uid,
      name: profile ? getCallingName(profile, receipt?.userName || 'Staff Member') : (receipt?.userName || 'Staff Member'),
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

  const docPath = `${NOTIFICATIONS_COLLECTION}/${notification.id}`;
  try {
    await deleteDoc(doc(db, NOTIFICATIONS_COLLECTION, notification.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }

  removeNotificationFromCache(notification.id);
  const currentList =
    sharedNotificationsList.length > 0 ? sharedNotificationsList : readCachedNotifications();
  broadcastSharedNotifications(
    currentList.filter((item) => item.id !== notification.id),
    []
  );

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
          reject(new Error('Image is too large even after compression. Please pick a smaller image or paste an image URL.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

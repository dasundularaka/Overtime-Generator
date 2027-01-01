import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Clock,
  User,
  Trash2,
  CheckCircle2,
  CheckCheck,
  ImageOff,
  Eye,
  Search,
  ChevronDown,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase/config';
import { AppNotification, UserProfile } from '../types';
import {
  deleteNotificationById,
  getNotificationReadSummary,
  getNotificationSenderRoleLabel,
  getPriorityMeta,
  getUserReadTimestamp,
  hasUserReadNotification,
  isNotificationForUser,
  isSystemNotification,
  markNotificationAsRead,
  ReaderProfileSummary,
} from '../services/notificationService';
import { showIslandError } from '../utils/dynamicIslandBus';

interface NotificationDetailModalProps {
  notification: AppNotification | null;
  currentUserId?: string | null;
  extraUserIds?: string[];
  currentUserProfile?: (ReaderProfileSummary & Partial<UserProfile>) | null;
  isAdminView?: boolean;
  isSuperAdmin?: boolean;
  allUsers?: UserProfile[];
  canDelete?: boolean;
  onClose: () => void;
  onDeleted?: (id: string) => void;
}

export const NotificationDetailModal: React.FC<NotificationDetailModalProps> = ({
  notification,
  currentUserId,
  extraUserIds,
  currentUserProfile,
  isAdminView = false,
  isSuperAdmin = false,
  allUsers,
  canDelete = false,
  onClose,
  onDeleted,
}) => {
  const [imageError, setImageError] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isMarkingRead, setIsMarkingRead] = useState(false);
  const [optimisticReadAt, setOptimisticReadAt] = useState<string | null>(null);
  const [fallbackUsers, setFallbackUsers] = useState<UserProfile[]>([]);
  const [receiptFilter, setReceiptFilter] = useState<'all' | 'opened' | 'unopened'>('all');
  const [receiptSearch, setReceiptSearch] = useState('');
  const [showRecipientList, setShowRecipientList] = useState(true);

  useEffect(() => {
    setImageError(false);
    setConfirmingDelete(false);
    setDeleteError(null);
    setOptimisticReadAt(null);
    setReceiptFilter('all');
    setReceiptSearch('');
    setShowRecipientList(true);
  }, [notification?.id]);

  const isSystemNotif = isSystemNotification(notification);
  const showAdminReceipts = Boolean(isAdminView && notification && !isSystemNotif);

  // If opened outside NotificationCenter (e.g. from LiveNotificationToast) by an admin, load user directory for recipient breakdown
  useEffect(() => {
    if (!showAdminReceipts || (allUsers && allUsers.length > 0)) {
      return;
    }
    const unsub = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        setFallbackUsers(
          snap.docs.map((d) => {
            const data = d.data() as UserProfile;
            return { ...data, id: data.id || d.id };
          })
        );
      },
      (err) => {
        console.warn('NotificationDetailModal users listener error:', err);
      }
    );
    return () => unsub();
  }, [notification?.id, showAdminReceipts, allUsers]);

  const effectiveUsers = allUsers && allUsers.length > 0 ? allUsers : fallbackUsers;

  const readSummary = useMemo(() => {
    if (!notification || !showAdminReceipts) return null;
    return getNotificationReadSummary(notification, effectiveUsers);
  }, [notification, showAdminReceipts, effectiveUsers]);

  const filteredRecipients = useMemo(() => {
    if (!readSummary) return [];
    const q = receiptSearch.trim().toLowerCase();
    return readSummary.recipients.filter((r) => {
      if (receiptFilter === 'opened' && !r.hasRead) return false;
      if (receiptFilter === 'unopened' && r.hasRead) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.pfNumber || '').toLowerCase().includes(q) ||
        (r.branch || '').toLowerCase().includes(q)
      );
    });
  }, [readSummary, receiptFilter, receiptSearch]);

  if (!notification) return null;

  const priorityMeta = getPriorityMeta(notification.priority);
  const allCandidateIds = [currentUserId, ...(extraUserIds || [])].filter(Boolean) as string[];
  const hasReadInDb = hasUserReadNotification(notification, currentUserId, extraUserIds);
  const hasRead = hasReadInDb || Boolean(optimisticReadAt);
  const readAtIso =
    getUserReadTimestamp(notification, currentUserId, extraUserIds) || optimisticReadAt;
  const isSenderBroadcast =
    allCandidateIds.length > 0 &&
    allCandidateIds.includes(notification.senderId) &&
    notification.targetScope !== 'users';
  const isRecipientOfNotification =
    allCandidateIds.length > 0 &&
    !isSenderBroadcast &&
    (isNotificationForUser(
      notification,
      (currentUserProfile as UserProfile) || null,
      extraUserIds?.[0] || currentUserId || ''
    ) ||
      allCandidateIds.some((id) => (notification.targetUserIds || []).includes(id)));

  const handleMarkRead = async () => {
    if (!currentUserId || hasRead || isMarkingRead) return;
    setIsMarkingRead(true);
    try {
      const nowIso = new Date().toISOString();
      setOptimisticReadAt(nowIso);
      await markNotificationAsRead(
        notification.id,
        currentUserId,
        currentUserProfile,
        extraUserIds
      );
    } finally {
      setIsMarkingRead(false);
    }
  };

  const handleDelete = async () => {
    if (!canDelete || isDeleting) return;
    setDeleteError(null);
    setIsDeleting(true);
    try {
      await deleteNotificationById(notification, {
        userProfile: (currentUserProfile as UserProfile) || null,
        fallbackUid: currentUserId,
        isSuperAdmin,
      });
      setConfirmingDelete(false);
      onDeleted?.(notification.id);
      onClose();
    } catch (err: any) {
      console.error('Failed to delete notification:', err);
      const msg = err?.message || 'Could not delete this notification. Please try again.';
      setDeleteError(msg);
      showIslandError(msg, 'Delete Failed');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center p-3 sm:p-4 md:p-6 bg-slate-950/65 backdrop-blur-xs animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="notification-detail-heading"
    >
      <div
        className="relative w-full sm:w-[min(94vw,44rem)] modal-panel-safe max-h-[90dvh] rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-700 hc-light:border-2 hc-light:border-black hc-dark:border-white hc-amber:border-amber-400 shadow-2xl overflow-hidden animate-scale-in flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Accent Line matching Priority */}
        <div className={`h-1.5 w-full shrink-0 ${priorityMeta.accentBarClass}`} />

        {/* Pinned Header: Heading Top-Left & Priority Color + Close Top-Right */}
        <div className="px-4 pt-3.5 pb-3 sm:px-5 sm:pt-4 sm:pb-3 border-b border-slate-100 dark:border-slate-800 hc-light:border-black/30 flex flex-wrap sm:flex-nowrap items-start justify-between gap-2.5 sm:gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <h2
              id="notification-detail-heading"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-white hc-amber:text-amber-300 hc-light:text-black leading-snug break-words"
            >
              {notification.heading}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 hc-light:text-slate-800">
              {isSystemNotification(notification) ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white">
                  <ShieldCheck className="w-3 h-3" />
                  <span>System</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <User className="w-3.5 h-3.5 text-slate-400 dark:text-slate-400 hc-light:text-black" />
                  <span className="font-medium text-slate-700 dark:text-slate-200 hc-light:text-black hc-amber:text-amber-200">
                    {getNotificationSenderRoleLabel(notification.senderRole, notification)}
                  </span>
                </span>
              )}
              <span aria-hidden="true">&middot;</span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-400 hc-light:text-black" />
                <span>{new Date(notification.createdAt).toLocaleString()}</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${priorityMeta.badgeClasses}`}
            >
              <span className={`w-2 h-2 rounded-full ${priorityMeta.dotColorClass}`} />
              <span>{priorityMeta.label}</span>
            </span>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 dark:text-slate-300 hc-light:text-black hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              aria-label="Close notification details"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto overscroll-contain flex-1 min-h-0">
          {/* Supported Image (if attached) */}
          {notification.imageUrl && (
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 hc-light:border-black bg-slate-50 dark:bg-slate-950">
              {!imageError ? (
                <img
                  src={notification.imageUrl}
                  alt={notification.heading}
                  referrerPolicy="no-referrer"
                  onError={() => setImageError(true)}
                  className="w-full max-h-[34dvh] sm:max-h-72 object-contain bg-slate-100 dark:bg-slate-950"
                />
              ) : (
                <div className="h-36 flex flex-col items-center justify-center gap-1.5 text-slate-400 text-xs p-4">
                  <ImageOff className="w-6 h-6" />
                  <span>Attached image preview unavailable</span>
                </div>
              )}
            </div>
          )}

          {/* Full Message Body */}
          <div className="text-sm text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-100 hc-light:text-black leading-relaxed whitespace-pre-wrap break-words">
            {notification.body}
          </div>

          {/* Admin Read-Receipt Summary Section (hidden for personal automated System alerts) */}
          {showAdminReceipts && readSummary && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 hc-light:border-black/30 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Eye className="w-4 h-4 text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300 hc-light:text-black shrink-0" />
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white hc-amber:text-amber-300 hc-light:text-black">Recipient Read Receipts</h3>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-300 hc-light:text-black tabular-nums">
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">
                    {readSummary.openedCount} of {readSummary.totalRecipients} opened
                  </span>
                  <span aria-hidden="true">&middot;</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200 hc-light:text-black">
                    {readSummary.openRatePercent}% rate
                  </span>
                  <span aria-hidden="true">&middot;</span>
                  <span className="text-slate-500 dark:text-slate-400 hc-light:text-slate-800">{readSummary.unopenedCount} unopened</span>
                </div>
              </div>

              {/* Progress Bar */}
              <div
                className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 hc-light:bg-zinc-200 overflow-hidden"
                role="progressbar"
                aria-valuenow={readSummary.openRatePercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Notification open rate"
              >
                <div
                  className="h-full bg-emerald-600 dark:bg-emerald-500 rounded-full transition-all duration-300"
                  style={{ width: `${readSummary.openRatePercent}%` }}
                />
              </div>

              {/* Recipient Breakdown Controls */}
              {readSummary.recipients.length > 0 && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 hc-light:bg-zinc-200 text-[11px] max-w-full overflow-x-auto no-scrollbar">
                      <button
                        type="button"
                        onClick={() => setReceiptFilter('all')}
                        className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer tabular-nums whitespace-nowrap ${
                          receiptFilter === 'all'
                            ? 'bg-white dark:bg-slate-950 hc-light:bg-black hc-light:text-white text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hc-light:text-black hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        All ({readSummary.totalRecipients})
                      </button>
                      <button
                        type="button"
                        onClick={() => setReceiptFilter('opened')}
                        className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer tabular-nums whitespace-nowrap ${
                          receiptFilter === 'opened'
                            ? 'bg-white dark:bg-slate-950 hc-light:bg-black hc-light:text-white text-emerald-700 dark:text-emerald-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hc-light:text-black hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        Opened ({readSummary.openedCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setReceiptFilter('unopened')}
                        className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer tabular-nums whitespace-nowrap ${
                          receiptFilter === 'unopened'
                            ? 'bg-white dark:bg-slate-950 hc-light:bg-black hc-light:text-white text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hc-light:text-black hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        Unopened ({readSummary.unopenedCount})
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowRecipientList((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300 hc-light:text-black hover:underline cursor-pointer whitespace-nowrap"
                    >
                      <span>{showRecipientList ? 'Hide list' : 'Show list'}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          showRecipientList ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {showRecipientList && (
                    <div className="space-y-2">
                      {readSummary.recipients.length > 5 && (
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-400 hc-light:text-black absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={receiptSearch}
                            onChange={(e) => setReceiptSearch(e.target.value)}
                            placeholder="Filter recipients by name, PF number, or branch..."
                            className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 hc-light:border-black bg-slate-50 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black focus:bg-white dark:focus:bg-slate-950 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-slate-800 dark:text-slate-100 hc-light:text-black"
                          />
                          {receiptSearch && (
                            <button
                              type="button"
                              onClick={() => setReceiptSearch('')}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}

                      <div className="max-h-[30dvh] sm:max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 hc-light:divide-black/20 rounded-xl border border-slate-200 dark:border-slate-700 hc-light:border-black bg-slate-50/40 dark:bg-slate-950/60 hc-dark:bg-zinc-950">
                        {filteredRecipients.length === 0 ? (
                          <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400 hc-light:text-black">
                            No recipients match the current filter.
                          </div>
                        ) : (
                          filteredRecipients.map((recipient) => (
                            <div
                              key={recipient.userId}
                              className="px-3 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-xs bg-white/80 dark:bg-slate-900/90 hc-dark:bg-black hc-amber:bg-black"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="font-semibold text-slate-800 dark:text-slate-100 hc-light:text-black hc-amber:text-amber-200 truncate">
                                    {recipient.name}
                                  </span>
                                  {recipient.pfNumber && (
                                    <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 hc-light:text-slate-700 shrink-0">
                                      {recipient.pfNumber}
                                    </span>
                                  )}
                                </div>
                                {recipient.branch && (
                                  <div className="text-[11px] text-slate-400 dark:text-slate-400 hc-light:text-slate-700 truncate">
                                    {recipient.branch}
                                  </div>
                                )}
                              </div>

                              <div className="shrink-0 text-right tabular-nums">
                                {recipient.hasRead ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                    <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                                    <span>
                                      Opened
                                      {recipient.readAt
                                        ? ` · ${new Date(recipient.readAt).toLocaleString(undefined, {
                                            month: 'short',
                                            day: 'numeric',
                                            hour: '2-digit',
                                            minute: '2-digit',
                                          })}`
                                        : ''}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 hc-light:text-slate-700">
                                    Unopened
                                  </span>
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Pinned Footer */}
        <div className="px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:px-5 sm:py-3.5 border-t border-slate-100 dark:border-slate-800 hc-light:border-black/30 bg-slate-50/70 dark:bg-slate-800/70 hc-dark:bg-zinc-950 hc-amber:bg-amber-950/20 space-y-2 shrink-0">
          {deleteError && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-200 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span className="min-w-0 flex-1">{deleteError}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              {canDelete && (
                confirmingDelete ? (
                  <>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={handleDelete}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isDeleting ? 'Deleting...' : 'Confirm Delete'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => setConfirmingDelete(false)}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hc-light:border-black bg-white dark:bg-slate-900 hc-dark:bg-black hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 hc-light:text-black text-xs font-semibold transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => {
                      setDeleteError(null);
                      setConfirmingDelete(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-800 hc-light:border-rose-700 bg-white dark:bg-slate-900 hc-dark:bg-black hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-semibold transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )
              )}
            </div>

          <div className="flex items-center gap-2.5 ml-auto flex-wrap">
            {isRecipientOfNotification && currentUserId && (
              hasRead ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  <CheckCheck className="w-4 h-4 shrink-0" />
                  <span>
                    Read
                    {readAtIso
                      ? ` · ${new Date(readAtIso).toLocaleTimeString(undefined, {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : ''}
                  </span>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={isMarkingRead}
                  onClick={handleMarkRead}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-700 hc-light:border-black bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-200 hc-light:text-black text-xs font-semibold transition cursor-pointer disabled:opacity-60"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isMarkingRead ? 'Marking Read...' : 'Mark as Read'}</span>
                </button>
              )
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-indigo-600 hc-dark:bg-sky-400 hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer"
            >
              Close
            </button>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Info,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AppNotification } from '../types';
import { useAuth } from '../context/AuthContext';
import {
  canUserDeleteNotification,
  getPriorityMeta,
  getUserCandidateIds,
  isAppVisibleNotification,
  isNotificationForUser,
  isNotificationUnreadForUser,
  isSystemNotification,
  markNotificationAsRead,
  subscribeToNotifications,
} from '../services/notificationService';
import {
  DynamicIslandItem,
  DynamicIslandTone,
  showIslandError,
  subscribeIslandNotifications,
} from '../utils/dynamicIslandBus';
import { NotificationDetailModal } from './NotificationDetailModal';

const DISMISSED_TOASTS_KEY_PREFIX = 'ot_dismissed_push_toasts_';
const SESSION_SHOWN_ISLAND_PREFIX = 'ot_shown_island_';
const RECENT_PUSH_WINDOW_MS = 2 * 60 * 1000;

// Module-level session deduplication guard so StrictMode or snapshot updates
// never replay the Dynamic Island animation twice for the same notification ID.
const shownIslandIdsSession = new Set<string>();

function getSafeStorage(kind: 'local' | 'session'): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

function readIdSet(storage: Storage | null, key: string): Set<string> {
  try {
    if (!storage) return new Set();
    const raw = storage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

function appendStoredId(storage: Storage | null, key: string, id: string): void {
  try {
    if (!storage) return;
    const existing = Array.from(readIdSet(storage, key));
    const next = Array.from(new Set([...existing, id])).slice(-200);
    storage.setItem(key, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function hasShownIsland(userIds: string[], notifId: string): boolean {
  const sessionStorageRef = getSafeStorage('session');
  const localStorageRef = getSafeStorage('local');
  return userIds.some((uid) => {
    const compositeKey = `${uid}:${notifId}`;
    if (shownIslandIdsSession.has(compositeKey)) return true;
    const sessionIds = readIdSet(sessionStorageRef, `${SESSION_SHOWN_ISLAND_PREFIX}${uid}`);
    if (sessionIds.has(notifId)) {
      shownIslandIdsSession.add(compositeKey);
      return true;
    }
    const dismissedIds = readIdSet(localStorageRef, `${DISMISSED_TOASTS_KEY_PREFIX}${uid}`);
    return dismissedIds.has(notifId);
  });
}

function markIslandShown(userIds: string[], notifId: string): void {
  const sessionStorageRef = getSafeStorage('session');
  userIds.forEach((uid) => {
    shownIslandIdsSession.add(`${uid}:${notifId}`);
    appendStoredId(sessionStorageRef, `${SESSION_SHOWN_ISLAND_PREFIX}${uid}`, notifId);
  });
}

function markIslandDismissed(userIds: string[], notifId: string): void {
  const localStorageRef = getSafeStorage('local');
  userIds.forEach((uid) => {
    appendStoredId(localStorageRef, `${DISMISSED_TOASTS_KEY_PREFIX}${uid}`, notifId);
  });
}

function shouldIgnoreRuntimeError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    !lower ||
    lower.includes('resizeobserver loop') ||
    lower.includes('websocket') ||
    lower.includes('vite') ||
    lower.includes('hmr') ||
    lower.includes('script error.') ||
    lower.includes('aborterror') ||
    lower.includes('auth/popup-closed-by-user') ||
    lower.includes('auth/cancelled-popup-request')
  );
}

function extractReadableError(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err;
  if (err instanceof Error) {
    const raw = err.message || '';
    // Avoid re-popping structured Firestore errors that handleFirestoreError already showed
    if (raw.startsWith('{') && raw.includes('"operationType"')) {
      return '';
    }
    return raw;
  }
  if (
    typeof err === 'object' &&
    'message' in err &&
    typeof (err as { message?: unknown }).message === 'string'
  ) {
    return (err as { message: string }).message;
  }
  return '';
}

type IslandPhase = 'dot' | 'expanded' | 'closing';

type UnifiedQueueEntry =
  | { kind: 'bus'; id: string; item: DynamicIslandItem }
  | { kind: 'firestore'; id: string; notif: AppNotification };

interface LiveNotificationToastProps {
  activeTab?: string;
  hasHeader?: boolean;
  onOpenNotifications?: () => void;
}

function getToneVisuals(tone: DynamicIslandTone) {
  switch (tone) {
    case 'error':
      return {
        dotClass: 'bg-rose-500 animate-pulse',
        badgeClass:
          'bg-rose-500/20 text-rose-200 border-rose-400/40 hc-light:bg-black hc-light:text-white',
        borderClass: 'border-rose-500/60',
        ringClass: 'focus:ring-rose-400',
        Icon: AlertCircle,
        iconClass: 'text-rose-400 hc-amber:text-amber-300 hc-light:text-black',
      };
    case 'warning':
      return {
        dotClass: 'bg-amber-400',
        badgeClass:
          'bg-amber-500/20 text-amber-200 border-amber-400/40 hc-light:bg-black hc-light:text-white',
        borderClass: 'border-amber-500/50',
        ringClass: 'focus:ring-amber-400',
        Icon: AlertTriangle,
        iconClass: 'text-amber-300 hc-light:text-black',
      };
    case 'success':
      return {
        dotClass: 'bg-emerald-400',
        badgeClass:
          'bg-emerald-500/20 text-emerald-200 border-emerald-400/40 hc-light:bg-black hc-light:text-white',
        borderClass: 'border-emerald-500/50',
        ringClass: 'focus:ring-emerald-400',
        Icon: CheckCircle2,
        iconClass: 'text-emerald-400 hc-amber:text-amber-300 hc-light:text-black',
      };
    case 'system':
      return {
        dotClass: 'bg-sky-400',
        badgeClass:
          'bg-sky-500/20 text-sky-200 border-sky-400/40 hc-light:bg-black hc-light:text-white',
        borderClass: 'border-sky-500/50',
        ringClass: 'focus:ring-sky-400',
        Icon: ShieldCheck,
        iconClass: 'text-sky-300 hc-amber:text-amber-300 hc-light:text-black',
      };
    case 'info':
    default:
      return {
        dotClass: 'bg-indigo-400',
        badgeClass:
          'bg-indigo-500/20 text-indigo-200 border-indigo-400/40 hc-light:bg-black hc-light:text-white',
        borderClass: 'border-slate-700/80',
        ringClass: 'focus:ring-indigo-400',
        Icon: Info,
        iconClass: 'text-indigo-300 hc-amber:text-amber-300 hc-light:text-black',
      };
  }
}

export const LiveNotificationToast: React.FC<LiveNotificationToastProps> = ({
  activeTab,
  hasHeader = false,
  onOpenNotifications,
}) => {
  const { currentUser, userProfile, isSuperAdmin, isAdmin } = useAuth();
  const [allNotifications, setAllNotifications] = useState<AppNotification[]>([]);
  const [queue, setQueue] = useState<UnifiedQueueEntry[]>([]);
  const [islandPhase, setIslandPhase] = useState<IslandPhase>('dot');
  const [isPaused, setIsPaused] = useState(false);
  const [isTextExpanded, setIsTextExpanded] = useState(false);
  const [snoozedUnreadCount, setSnoozedUnreadCount] = useState<number | null>(null);
  const [selectedNotificationId, setSelectedNotificationId] = useState<string | null>(null);
  const [fallbackSelectedNotification, setFallbackSelectedNotification] =
    useState<AppNotification | null>(null);

  const userProfileRef = useRef(userProfile);
  userProfileRef.current = userProfile;

  const mountedAtRef = useRef<number>(Date.now());
  const prevUnreadCountRef = useRef<number>(0);

  const primaryUid = userProfile?.id || currentUser?.uid || '';
  const secondaryUid =
    currentUser?.uid && currentUser.uid !== primaryUid ? currentUser.uid : '';
  const candidateIds = useMemo(
    () => getUserCandidateIds(primaryUid, secondaryUid),
    [primaryUid, secondaryUid]
  );
  const extraUserIds = useMemo(
    () => (secondaryUid ? [secondaryUid] : []),
    [secondaryUid]
  );
  const candidateIdsRef = useRef<string[]>(candidateIds);
  candidateIdsRef.current = candidateIds;

  const profileBranchKey = `${userProfile?.branch || ''}|${userProfile?.branchCode || ''}`;

  const evaluateIncomingNotifications = useCallback(
    (notificationsList: AppNotification[], newlyAdded: AppNotification[]) => {
      const ids = candidateIdsRef.current;
      if (ids.length === 0) return;

      const primary = ids[0];
      const extras = ids.slice(1);
      const profileSnapshot = userProfileRef.current;
      const candidates: AppNotification[] = [];
      const seenCandidateIds = new Set<string>();

      const addCandidate = (n: AppNotification) => {
        if (!n?.id || seenCandidateIds.has(n.id)) return;
        seenCandidateIds.add(n.id);
        candidates.push(n);
      };

      // 1. Live additions arriving via Firestore onSnapshot or optimistic System notifications
      newlyAdded.forEach((n) => {
        if (!hasShownIsland(ids, n.id)) {
          addCandidate(n);
        }
      });

      // 2. Recent unread notifications created within the last 2 minutes on initial load/login
      notificationsList.forEach((n) => {
        if (hasShownIsland(ids, n.id)) return;
        const createdMs = Date.parse(n.createdAt || '');
        const isRecent =
          !Number.isNaN(createdMs) &&
          createdMs >= mountedAtRef.current - RECENT_PUSH_WINDOW_MS;

        if (isRecent && isNotificationUnreadForUser(n, primary, extras)) {
          addCandidate(n);
        } else if (!isRecent) {
          markIslandShown(ids, n.id);
        }
      });

      const validPushes: AppNotification[] = [];
      candidates.forEach((n) => {
        if (hasShownIsland(ids, n.id)) return;

        // Defer branch-scoped and unmatched user-scoped notices until profile hydrates
        // (avoids permanently suppressing popups when userProfile.id differs from Auth UID)
        if (!profileSnapshot) {
          if (n.targetScope === 'branch') {
            return;
          }
          if (
            n.targetScope === 'users' &&
            !(Array.isArray(n.targetUserIds) && ids.some((id) => n.targetUserIds.includes(id)))
          ) {
            return;
          }
        }

        if (!isAppVisibleNotification(n)) {
          markIslandShown(ids, n.id);
          return;
        }
        if (!isNotificationUnreadForUser(n, primary, extras)) {
          markIslandShown(ids, n.id);
          return;
        }
        if (!isNotificationForUser(n, profileSnapshot, secondaryUid || primary)) {
          markIslandShown(ids, n.id);
          return;
        }
        // Skip pushing back to sender unless explicitly targeted by user (or System notification)
        if (ids.includes(n.senderId) && n.targetScope !== 'users') {
          markIslandShown(ids, n.id);
          return;
        }

        markIslandShown(ids, n.id);
        validPushes.push(n);
      });

      if (validPushes.length > 0) {
        setQueue((prev) => {
          const existingIds = new Set(prev.map((item) => item.id));
          const uniqueIncoming: UnifiedQueueEntry[] = validPushes
            .filter((item) => !existingIds.has(item.id))
            .map((notif) => ({ kind: 'firestore', id: notif.id, notif }));
          if (uniqueIncoming.length === 0) return prev;
          return [...prev, ...uniqueIncoming].slice(0, 6);
        });
      }
    },
    [secondaryUid]
  );

  // Global Dynamic Island event bus (stays mounted across login / password reset / main app)
  useEffect(() => {
    return subscribeIslandNotifications((event) => {
      if (event.type === 'clear') {
        setQueue((prev) => prev.filter((entry) => entry.kind !== 'bus'));
        return;
      }
      if (event.type === 'dismiss') {
        setQueue((prev) => prev.filter((entry) => entry.id !== event.id));
        return;
      }
      if (event.type === 'push') {
        setQueue((prev) => {
          const withoutSame = prev.filter((entry) => entry.id !== event.item.id);
          const nextEntry: UnifiedQueueEntry = {
            kind: 'bus',
            id: event.item.id,
            item: event.item,
          };
          // Prioritize error notifications right at the front if current active isn't already an error
          if (
            event.item.tone === 'error' &&
            withoutSame.length > 0 &&
            !(withoutSame[0].kind === 'bus' && withoutSame[0].item.tone === 'error')
          ) {
            return [nextEntry, ...withoutSame].slice(0, 6);
          }
          return [...withoutSame, nextEntry].slice(0, 6);
        });
      }
    });
  }, []);

  // Debounced global runtime error fallback so unexpected failures also pop in Dynamic Island
  useEffect(() => {
    let lastErrorAt = 0;
    const handleUnhandledRejection = (e: PromiseRejectionEvent) => {
      const now = Date.now();
      if (now - lastErrorAt < 2500) return;
      const msg = extractReadableError(e.reason);
      if (!msg || shouldIgnoreRuntimeError(msg)) return;
      lastErrorAt = now;
      showIslandError(msg.slice(0, 180));
    };

    const handleWindowError = (e: ErrorEvent) => {
      const now = Date.now();
      if (now - lastErrorAt < 2500) return;
      const msg = extractReadableError(e.error) || e.message || '';
      if (!msg || shouldIgnoreRuntimeError(msg)) return;
      lastErrorAt = now;
      showIslandError(msg.slice(0, 180));
    };

    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    window.addEventListener('error', handleWindowError);
    return () => {
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      window.removeEventListener('error', handleWindowError);
    };
  }, []);

  // Subscribe once per authenticated identity (never tear down when branch profile metadata loads)
  useEffect(() => {
    if (!primaryUid) {
      setAllNotifications([]);
      setQueue((prev) => prev.filter((entry) => entry.kind !== 'firestore'));
      setSnoozedUnreadCount(null);
      prevUnreadCountRef.current = 0;
      return;
    }

    mountedAtRef.current = Date.now();

    const unsubscribe = subscribeToNotifications((notificationsList, newlyAdded) => {
      setAllNotifications(notificationsList);
      evaluateIncomingNotifications(notificationsList, newlyAdded);
    });

    return () => unsubscribe();
  }, [primaryUid, secondaryUid, evaluateIncomingNotifications]);

  // Re-evaluate any deferred branch-scoped recent notifications once profile branch hydrates
  useEffect(() => {
    if (!primaryUid || !userProfile || allNotifications.length === 0) return;
    evaluateIncomingNotifications(allNotifications, []);
  }, [profileBranchKey, primaryUid, userProfile, allNotifications, evaluateIncomingNotifications]);

  // Live unread count for the idle Dynamic Island capsule (matches Navbar & NotificationCenter)
  const unreadCount = useMemo(() => {
    if (!primaryUid) return 0;
    return allNotifications.filter(
      (n) =>
        isAppVisibleNotification(n) &&
        isNotificationForUser(n, userProfile, secondaryUid || primaryUid) &&
        isNotificationUnreadForUser(n, primaryUid, extraUserIds)
    ).length;
  }, [allNotifications, userProfile, primaryUid, secondaryUid, extraUserIds]);

  // Automatically re-show idle unread Dynamic Island whenever unread count rises or resets to 0
  useEffect(() => {
    if (unreadCount === 0) {
      setSnoozedUnreadCount(null);
    } else if (unreadCount > prevUnreadCountRef.current) {
      setSnoozedUnreadCount(null);
    }
    prevUnreadCountRef.current = unreadCount;
  }, [unreadCount]);

  const activeEntry = queue[0] || null;
  const activeEntryId = activeEntry?.id || '';
  const activeEntryKind = activeEntry?.kind || null;
  const isActiveSticky =
    activeEntry?.kind === 'bus' ? Boolean(activeEntry.item.sticky) : false;
  const activeDurationMs = !activeEntry
    ? 0
    : activeEntry.kind === 'bus'
    ? activeEntry.item.durationMs
    : activeEntry.notif.priority === 'high'
    ? 6800
    : 5800;

  // Drive Dynamic Island animation: top-center dot -> smooth horizontal expansion
  useEffect(() => {
    if (!activeEntryId) return;

    setIslandPhase('dot');
    setIsPaused(false);
    setIsTextExpanded(false);

    const expandTimer = setTimeout(() => {
      setIslandPhase('expanded');
    }, 140);

    return () => clearTimeout(expandTimer);
  }, [activeEntryId]);

  // Smooth auto-dismiss collapse (keyed strictly on primitive values to prevent timer resets)
  useEffect(() => {
    if (!activeEntryId || islandPhase !== 'expanded' || isPaused || isTextExpanded || isActiveSticky) {
      return;
    }

    const closeTimer = setTimeout(() => {
      setIslandPhase('closing');
    }, activeDurationMs);

    return () => clearTimeout(closeTimer);
  }, [activeEntryId, activeDurationMs, isActiveSticky, islandPhase, isPaused, isTextExpanded]);

  // Remove current item once collapse transition finishes
  useEffect(() => {
    if (!activeEntryId || islandPhase !== 'closing') return;

    const removeTimer = setTimeout(() => {
      if (activeEntryKind === 'firestore' && candidateIdsRef.current.length > 0) {
        markIslandDismissed(candidateIdsRef.current, activeEntryId);
      }
      setQueue((prev) => prev.filter((item) => item.id !== activeEntryId));
    }, 300);

    return () => clearTimeout(removeTimer);
  }, [activeEntryId, activeEntryKind, islandPhase]);

  const selectedNotification = useMemo(() => {
    if (!selectedNotificationId) return null;
    return (
      allNotifications.find((n) => n.id === selectedNotificationId) ||
      fallbackSelectedNotification
    );
  }, [selectedNotificationId, allNotifications, fallbackSelectedNotification]);

  const dismissCurrent = (entry: UnifiedQueueEntry) => {
    if (entry.kind === 'firestore' && candidateIdsRef.current.length > 0) {
      markIslandDismissed(candidateIdsRef.current, entry.id);
    }
    setIsTextExpanded(false);
    setIslandPhase('closing');
  };

  const openDetails = async (notif: AppNotification) => {
    if (candidateIdsRef.current.length > 0) {
      markIslandDismissed(candidateIdsRef.current, notif.id);
    }
    setQueue((prev) => prev.filter((item) => item.id !== notif.id));
    setFallbackSelectedNotification(notif);
    setSelectedNotificationId(notif.id);
    if (primaryUid && isNotificationUnreadForUser(notif, primaryUid, extraUserIds)) {
      await markNotificationAsRead(notif.id, primaryUid, userProfileRef.current, extraUserIds);
    }
  };

  const isDot = islandPhase === 'dot';
  const isExpanded = islandPhase === 'expanded';
  const isClosing = islandPhase === 'closing';

  const showIdleUnreadIsland =
    !activeEntry &&
    Boolean(primaryUid) &&
    Boolean(onOpenNotifications) &&
    unreadCount > 0 &&
    activeTab !== 'notifications' &&
    snoozedUnreadCount !== unreadCount;

  const renderActiveIsland = () => {
    if (!activeEntry) return null;

    if (activeEntry.kind === 'firestore') {
      const notif = activeEntry.notif;
      const priorityMeta = getPriorityMeta(notif.priority);
      const isSystem = isSystemNotification(notif);

      return (
        <div
          key={notif.id}
          role="button"
          tabIndex={0}
          onMouseEnter={() => setIsPaused(true)}
          onMouseLeave={() => setIsPaused(false)}
          onFocus={() => setIsPaused(true)}
          onBlur={() => setIsPaused(false)}
          onClick={() => openDetails(notif)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openDetails(notif);
            } else if (e.key === 'Escape') {
              dismissCurrent(activeEntry);
            }
          }}
          aria-label={`New ${isSystem ? 'System ' : ''}notification: ${notif.heading}. Click to view full details.`}
          className={`pointer-events-auto ${
            isDot ? 'animate-dynamic-island-dot' : ''
          } flex items-center justify-center overflow-hidden rounded-full bg-slate-950/95 dark:bg-[#171f2e]/95 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-white dark:text-slate-100 hc-amber:text-amber-300 hc-light:text-black border ${
            isSystem ? 'border-sky-500/60 dark:border-sky-400/50' : 'border-slate-700/80 dark:border-slate-600/80'
          } hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black shadow-[0_12px_30px_rgba(2,6,23,0.45)] dark:shadow-[0_14px_34px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-md cursor-pointer select-none focus:outline-hidden focus:ring-2 focus:ring-indigo-400 transition-[min-width,max-width,height,padding,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isExpanded
              ? 'h-8 sm:h-9 md:h-10 lg:h-11 w-fit min-w-[min(44vw,9.5rem)] sm:min-w-[11.5rem] md:min-w-[13rem] lg:min-w-[14.5rem] max-w-[calc(100vw-1rem)] sm:max-w-[min(86vw,28rem)] md:max-w-[min(78vw,32rem)] lg:max-w-[min(66vw,38rem)] xl:max-w-[min(56vw,44rem)] px-2.5 sm:px-3.5 md:px-4 lg:px-5 gap-1.5 sm:gap-2 lg:gap-2.5 opacity-100 scale-100 translate-y-0'
              : isClosing
              ? 'h-7 sm:h-8 md:h-9 w-fit min-w-[1.75rem] sm:min-w-[2rem] md:min-w-[2.25rem] max-w-[1.75rem] sm:max-w-[2rem] md:max-w-[2.25rem] px-0 gap-0 opacity-0 scale-75 -translate-y-2'
              : 'h-7 sm:h-8 md:h-9 w-fit min-w-[1.75rem] sm:min-w-[2rem] md:min-w-[2.25rem] max-w-[1.75rem] sm:max-w-[2rem] md:max-w-[2.25rem] px-0 gap-0 opacity-100 scale-100 translate-y-0'
          }`}
        >
          <span
            className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full shrink-0 transition-transform duration-300 ${
              isSystem && notif.priority === 'low' ? 'bg-sky-400' : priorityMeta.dotColorClass
            } ${isExpanded ? 'scale-100' : 'scale-125'}`}
          />

          {isExpanded && isSystem && (
            <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] md:text-[10px] font-bold uppercase tracking-wide bg-sky-500/20 text-sky-200 border border-sky-400/40 hc-light:bg-black hc-light:text-white shrink-0">
              <ShieldCheck className="w-2.5 h-2.5" />
              System
            </span>
          )}

          <span
            className={`text-[11px] sm:text-xs md:text-[13px] lg:text-sm font-semibold text-white hc-amber:text-amber-300 hc-light:text-black leading-tight truncate transition-opacity duration-200 ${
              isExpanded ? 'opacity-100 flex-1 min-w-0 delay-75' : 'opacity-0 w-0 overflow-hidden'
            }`}
          >
            {notif.heading}
          </span>

          {isExpanded && queue.length > 1 && (
            <span className="text-[9px] sm:text-[10px] font-bold text-slate-300 hc-light:text-black bg-white/10 hc-light:bg-zinc-200 rounded-full px-1 sm:px-1.5 py-0.5 shrink-0 tabular-nums">
              +{queue.length - 1}
            </span>
          )}

          {isExpanded && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                dismissCurrent(activeEntry);
              }}
              className="p-0.5 sm:p-1 -mr-0.5 sm:-mr-1 rounded-full text-slate-400 hc-light:text-black hc-amber:text-amber-300 hover:text-white hc-light:hover:text-black hover:bg-white/10 hc-light:hover:bg-zinc-200 transition cursor-pointer shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            </button>
          )}
        </div>
      );
    }

    const item = activeEntry.item;
    const visuals = getToneVisuals(item.tone);
    const ToneIcon = visuals.Icon;
    const linkedNotification = item.notificationId
      ? allNotifications.find((n) => n.id === item.notificationId) || null
      : null;
    const canOpenSavedDetails = Boolean(
      linkedNotification || (item.notificationId && onOpenNotifications)
    );
    const hasLongTitle = item.title.length > 22;
    const isInteractive = Boolean(canOpenSavedDetails || item.onClick || hasLongTitle);

    const handleBusClick = () => {
      if (linkedNotification) {
        setQueue((prev) => prev.filter((entry) => entry.id !== activeEntry.id));
        void openDetails(linkedNotification);
      } else if (item.notificationId && onOpenNotifications) {
        setQueue((prev) => prev.filter((entry) => entry.id !== activeEntry.id));
        onOpenNotifications();
      } else if (item.onClick) {
        item.onClick();
        dismissCurrent(activeEntry);
      } else if (hasLongTitle) {
        setIsTextExpanded((prev) => !prev);
      }
    };

    return (
      <div
        key={item.id}
        role={item.tone === 'error' ? 'alert' : 'status'}
        tabIndex={0}
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        onFocus={() => setIsPaused(true)}
        onBlur={() => setIsPaused(false)}
        onClick={handleBusClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleBusClick();
          } else if (e.key === 'Escape') {
            dismissCurrent(activeEntry);
          }
        }}
        aria-label={
          canOpenSavedDetails
            ? `${item.title}. Click to view full description in Notifications.`
            : item.title
        }
        className={`pointer-events-auto ${
          isDot ? 'animate-dynamic-island-dot' : ''
        } flex ${
          isTextExpanded ? 'items-start rounded-2xl py-2 sm:py-2.5' : 'items-center rounded-full'
        } justify-center overflow-hidden bg-slate-950/95 dark:bg-[#171f2e]/95 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-white dark:text-slate-100 hc-amber:text-amber-300 hc-light:text-black border ${
          visuals.borderClass
        } hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black shadow-[0_12px_30px_rgba(2,6,23,0.48)] dark:shadow-[0_14px_36px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-md ${
          isInteractive ? 'cursor-pointer' : ''
        } select-none focus:outline-hidden focus:ring-2 ${
          visuals.ringClass
        } transition-[min-width,max-width,height,padding,border-radius,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isExpanded
            ? `${
                isTextExpanded
                  ? 'min-h-[2.25rem] sm:min-h-[2.5rem] md:min-h-[2.75rem]'
                  : 'h-8 sm:h-9 md:h-10 lg:h-11'
              } w-fit min-w-[min(44vw,9.5rem)] sm:min-w-[11.5rem] md:min-w-[13rem] lg:min-w-[14.5rem] max-w-[calc(100vw-1rem)] sm:max-w-[min(86vw,28rem)] md:max-w-[min(78vw,32rem)] lg:max-w-[min(66vw,38rem)] xl:max-w-[min(56vw,44rem)] px-2.5 sm:px-3.5 md:px-4 lg:px-5 gap-1.5 sm:gap-2 lg:gap-2.5 opacity-100 scale-100 translate-y-0`
            : isClosing
            ? 'h-7 sm:h-8 md:h-9 w-fit min-w-[1.75rem] sm:min-w-[2rem] md:min-w-[2.25rem] max-w-[1.75rem] sm:max-w-[2rem] md:max-w-[2.25rem] px-0 gap-0 opacity-0 scale-75 -translate-y-2'
            : 'h-7 sm:h-8 md:h-9 w-fit min-w-[1.75rem] sm:min-w-[2rem] md:min-w-[2.25rem] max-w-[1.75rem] sm:max-w-[2rem] md:max-w-[2.25rem] px-0 gap-0 opacity-100 scale-100 translate-y-0'
        }`}
      >
        {isExpanded ? (
          <ToneIcon
            className={`w-3.5 h-3.5 sm:w-4 sm:h-4 lg:w-[1.125rem] lg:h-[1.125rem] shrink-0 ${visuals.iconClass} ${
              isTextExpanded ? 'mt-0.5' : ''
            }`}
          />
        ) : (
          <span
            className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full shrink-0 scale-125 ${visuals.dotClass}`}
          />
        )}

        <span
          className={`text-[11px] sm:text-xs md:text-[13px] lg:text-sm font-semibold text-white hc-amber:text-amber-300 hc-light:text-black leading-tight transition-opacity duration-200 ${
            isExpanded
              ? `opacity-100 flex-1 min-w-0 delay-75 ${
                  isTextExpanded ? 'whitespace-normal break-words' : 'truncate'
                }`
              : 'opacity-0 w-0 overflow-hidden'
          }`}
        >
          {item.title}
        </span>

        {isExpanded && item.actionLabel && item.onAction && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              item.onAction?.();
              dismissCurrent(activeEntry);
            }}
            className="px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-white/15 hover:bg-white/25 hc-light:bg-black hc-light:text-white text-[10px] sm:text-[11px] font-bold text-white shrink-0 transition cursor-pointer"
          >
            {item.actionLabel}
          </button>
        )}

        {isExpanded && queue.length > 1 && (
          <span className="text-[9px] sm:text-[10px] font-bold text-slate-300 hc-light:text-black bg-white/10 hc-light:bg-zinc-200 rounded-full px-1 sm:px-1.5 py-0.5 shrink-0 tabular-nums">
            +{queue.length - 1}
          </span>
        )}

        {isExpanded && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              dismissCurrent(activeEntry);
            }}
            className="p-0.5 sm:p-1 -mr-0.5 sm:-mr-1 rounded-full text-slate-400 hc-light:text-black hc-amber:text-amber-300 hover:text-white hc-light:hover:text-black hover:bg-white/10 hc-light:hover:bg-zinc-200 transition cursor-pointer shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
          </button>
        )}
      </div>
    );
  };

  const topOffsetClass = hasHeader
    ? 'top-[calc(4.45rem+env(safe-area-inset-top,0px))] sm:top-[calc(4.6rem+env(safe-area-inset-top,0px))] lg:top-[calc(4.75rem+env(safe-area-inset-top,0px))]'
    : 'top-[calc(0.65rem+env(safe-area-inset-top,0px))] sm:top-[calc(0.85rem+env(safe-area-inset-top,0px))] md:top-4';

  return (
    <>
      {/* Active Dynamic Island popup — positioned cleanly beneath the sticky top bar */}
      {activeEntry && (
        <div
          aria-live={
            activeEntry.kind === 'bus' && activeEntry.item.tone === 'error'
              ? 'assertive'
              : 'polite'
          }
          className={`fixed ${topOffsetClass} left-0 right-0 z-[140] pointer-events-none flex justify-center px-2 sm:px-4 md:px-6`}
        >
          {renderActiveIsland()}
        </div>
      )}

      {/* Persistent Idle Unread Capsule — docked beneath the sticky top bar */}
      {showIdleUnreadIsland && (
        <div
          aria-live="polite"
          className={`fixed ${topOffsetClass} left-0 right-0 z-[38] pointer-events-none flex justify-center px-2 sm:px-4 md:px-6`}
        >
          <div
            role="button"
            tabIndex={0}
            onClick={() => onOpenNotifications?.()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpenNotifications?.();
              }
            }}
            aria-label={`You have ${unreadCount} ${
              unreadCount === 1 ? 'Notification' : 'Notifications'
            }. Click to open Notifications.`}
            className="pointer-events-auto animate-fade-in inline-flex items-center gap-1.5 sm:gap-2 h-7 sm:h-8 md:h-9 w-fit max-w-[calc(100vw-1rem)] sm:max-w-[min(80vw,22rem)] md:max-w-[24rem] pl-2.5 sm:pl-3 pr-1.5 sm:pr-2 rounded-full bg-slate-950/92 hover:bg-slate-900 dark:bg-[#171f2e]/95 dark:hover:bg-[#1e283b] hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-white dark:text-slate-100 hc-amber:text-amber-300 hc-light:text-black border border-indigo-400/45 hover:border-indigo-400/80 hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black shadow-[0_10px_28px_rgba(2,6,23,0.38)] dark:shadow-[0_14px_34px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-md cursor-pointer select-none transition-all duration-300 active:scale-[0.98] focus:outline-hidden focus:ring-2 focus:ring-indigo-400"
          >
            <span className="relative flex h-1.5 w-1.5 sm:h-2 sm:w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 sm:h-2 sm:w-2 bg-indigo-400 hc-amber:bg-amber-300 hc-light:bg-black" />
            </span>
            <Bell className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-indigo-300 hc-amber:text-amber-300 hc-light:text-black shrink-0" />
            <span className="text-[10px] sm:text-[11px] md:text-xs font-semibold tracking-tight truncate tabular-nums">
              You have {unreadCount} {unreadCount === 1 ? 'Notification' : 'Notifications'}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSnoozedUnreadCount(unreadCount);
              }}
              className="p-0.5 sm:p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/15 hc-amber:text-amber-300 hc-light:text-black hc-light:hover:bg-zinc-200 transition cursor-pointer shrink-0"
              aria-label="Hide unread notifications pill"
            >
              <X className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            </button>
          </div>
        </div>
      )}

      <NotificationDetailModal
        notification={selectedNotification}
        currentUserId={primaryUid}
        extraUserIds={extraUserIds}
        currentUserProfile={userProfile}
        isAdminView={isAdmin}
        isSuperAdmin={isSuperAdmin}
        canDelete={canUserDeleteNotification(
          selectedNotification,
          userProfile,
          currentUser?.uid,
          isSuperAdmin
        )}
        onDeleted={(deletedId) => {
          setAllNotifications((prev) => prev.filter((item) => item.id !== deletedId));
          setQueue((prev) => prev.filter((item) => item.id !== deletedId));
        }}
        onClose={() => {
          setSelectedNotificationId(null);
          setFallbackSelectedNotification(null);
        }}
      />
    </>
  );
};

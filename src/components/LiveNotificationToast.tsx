import React, { useEffect, useMemo, useRef, useState } from 'react';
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

// Module-level session deduplication guard so re-mounts, StrictMode, or snapshot updates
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

function hasShownIsland(userId: string, notifId: string): boolean {
  const compositeKey = `${userId}:${notifId}`;
  if (shownIslandIdsSession.has(compositeKey)) return true;
  const sessionIds = readIdSet(getSafeStorage('session'), `${SESSION_SHOWN_ISLAND_PREFIX}${userId}`);
  if (sessionIds.has(notifId)) {
    shownIslandIdsSession.add(compositeKey);
    return true;
  }
  const dismissedIds = readIdSet(getSafeStorage('local'), `${DISMISSED_TOASTS_KEY_PREFIX}${userId}`);
  return dismissedIds.has(notifId);
}

function markIslandShown(userId: string, notifId: string): void {
  shownIslandIdsSession.add(`${userId}:${notifId}`);
  appendStoredId(getSafeStorage('session'), `${SESSION_SHOWN_ISLAND_PREFIX}${userId}`, notifId);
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
  if (typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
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
  onOpenNotifications?: () => void;
}

function getToneVisuals(tone: DynamicIslandTone) {
  switch (tone) {
    case 'error':
      return {
        dotClass: 'bg-rose-500 animate-pulse',
        badgeClass: 'bg-rose-500/20 text-rose-200 border-rose-400/40 hc-light:bg-black hc-light:text-white',
        borderClass: 'border-rose-500/60',
        ringClass: 'focus:ring-rose-400',
        Icon: AlertCircle,
        iconClass: 'text-rose-400 hc-amber:text-amber-300 hc-light:text-black',
      };
    case 'warning':
      return {
        dotClass: 'bg-amber-400',
        badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/40 hc-light:bg-black hc-light:text-white',
        borderClass: 'border-amber-500/50',
        ringClass: 'focus:ring-amber-400',
        Icon: AlertTriangle,
        iconClass: 'text-amber-300 hc-light:text-black',
      };
    case 'success':
      return {
        dotClass: 'bg-emerald-400',
        badgeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40 hc-light:bg-black hc-light:text-white',
        borderClass: 'border-emerald-500/50',
        ringClass: 'focus:ring-emerald-400',
        Icon: CheckCircle2,
        iconClass: 'text-emerald-400 hc-amber:text-amber-300 hc-light:text-black',
      };
    case 'system':
      return {
        dotClass: 'bg-sky-400',
        badgeClass: 'bg-sky-500/20 text-sky-200 border-sky-400/40 hc-light:bg-black hc-light:text-white',
        borderClass: 'border-sky-500/50',
        ringClass: 'focus:ring-sky-400',
        Icon: ShieldCheck,
        iconClass: 'text-sky-300 hc-amber:text-amber-300 hc-light:text-black',
      };
    case 'info':
    default:
      return {
        dotClass: 'bg-indigo-400',
        badgeClass: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/40 hc-light:bg-black hc-light:text-white',
        borderClass: 'border-slate-700/80',
        ringClass: 'focus:ring-indigo-400',
        Icon: Info,
        iconClass: 'text-indigo-300 hc-amber:text-amber-300 hc-light:text-black',
      };
  }
}

export const LiveNotificationToast: React.FC<LiveNotificationToastProps> = ({
  activeTab,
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
  const uid = userProfile?.id || currentUser?.uid || '';
  const profileBranchKey = `${userProfile?.branch || ''}|${userProfile?.branchCode || ''}`;

  // Global Dynamic Island event bus (works before AND after login)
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

  // Subscribe to shared live Firestore notifications when signed in
  useEffect(() => {
    if (!uid) {
      setAllNotifications([]);
      setQueue((prev) => prev.filter((entry) => entry.kind !== 'firestore'));
      setSnoozedUnreadCount(null);
      prevUnreadCountRef.current = 0;
      return;
    }

    mountedAtRef.current = Date.now();

    const unsubscribe = subscribeToNotifications((notificationsList, newlyAdded) => {
      setAllNotifications(notificationsList);
      const profileSnapshot = userProfileRef.current;
      const candidates: AppNotification[] = [];

      // 1. Live additions arriving via Firestore onSnapshot or optimistic System notifications
      newlyAdded.forEach((n) => {
        if (!hasShownIsland(uid, n.id)) {
          candidates.push(n);
        }
      });

      // 2. Very recent unread notifications sent within the last 2 minutes on initial load/login
      notificationsList.forEach((n) => {
        if (hasShownIsland(uid, n.id)) return;
        const createdMs = new Date(n.createdAt).getTime();
        const isRecent =
          !Number.isNaN(createdMs) &&
          createdMs >= mountedAtRef.current - RECENT_PUSH_WINDOW_MS;

        if (isRecent && isNotificationUnreadForUser(n, uid)) {
          candidates.push(n);
        } else if (!isRecent) {
          // Record older existing notifications so they never replay later
          markIslandShown(uid, n.id);
        }
      });

      const validPushes: AppNotification[] = [];
      candidates.forEach((n) => {
        if (hasShownIsland(uid, n.id)) return;

        // Wait until profile branch metadata is hydrated before deciding on branch-scoped notices
        if (n.targetScope === 'branch' && !profileSnapshot) {
          return;
        }

        if (!n.sendViaApp) {
          markIslandShown(uid, n.id);
          return;
        }
        if (!isNotificationUnreadForUser(n, uid)) {
          markIslandShown(uid, n.id);
          return;
        }
        if (!isNotificationForUser(n, profileSnapshot, uid)) {
          markIslandShown(uid, n.id);
          return;
        }
        // Skip pushing back to sender unless explicitly targeted by user (or System notification)
        if (n.senderId === uid && n.targetScope !== 'users') {
          markIslandShown(uid, n.id);
          return;
        }

        markIslandShown(uid, n.id);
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
    });

    return () => unsubscribe();
  }, [uid, profileBranchKey]);

  // Live unread count for the idle Dynamic Island capsule
  const unreadCount = useMemo(() => {
    if (!uid) return 0;
    return allNotifications.filter(
      (n) =>
        n.sendViaApp &&
        isNotificationForUser(n, userProfile, uid) &&
        isNotificationUnreadForUser(n, uid)
    ).length;
  }, [allNotifications, userProfile, uid]);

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

  // Drive Dynamic Island animation: top-center dot -> smooth horizontal expansion
  useEffect(() => {
    if (!activeEntry) return;

    setIslandPhase('dot');
    setIsPaused(false);
    setIsTextExpanded(false);

    const expandTimer = setTimeout(() => {
      setIslandPhase('expanded');
    }, 120);

    return () => clearTimeout(expandTimer);
  }, [activeEntry?.id]);

  // Smooth auto-dismiss collapse (unless hovered, focused, expanded for reading, or sticky)
  useEffect(() => {
    if (!activeEntry || islandPhase !== 'expanded' || isPaused || isTextExpanded) return;
    if (activeEntry.kind === 'bus' && activeEntry.item.sticky) return;

    const durationMs =
      activeEntry.kind === 'bus'
        ? activeEntry.item.durationMs
        : activeEntry.notif.priority === 'high'
        ? 6800
        : 5800;

    const closeTimer = setTimeout(() => {
      setIslandPhase('closing');
    }, durationMs);

    return () => clearTimeout(closeTimer);
  }, [activeEntry, islandPhase, isPaused, isTextExpanded]);

  // Remove current item once collapse transition finishes
  useEffect(() => {
    if (!activeEntry || islandPhase !== 'closing') return;

    const removeTimer = setTimeout(() => {
      if (activeEntry.kind === 'firestore' && uid) {
        appendStoredId(
          getSafeStorage('local'),
          `${DISMISSED_TOASTS_KEY_PREFIX}${uid}`,
          activeEntry.id
        );
      }
      setQueue((prev) => prev.filter((item) => item.id !== activeEntry.id));
    }, 280);

    return () => clearTimeout(removeTimer);
  }, [activeEntry, islandPhase, uid]);

  const selectedNotification = useMemo(() => {
    if (!selectedNotificationId) return null;
    return (
      allNotifications.find((n) => n.id === selectedNotificationId) || fallbackSelectedNotification
    );
  }, [selectedNotificationId, allNotifications, fallbackSelectedNotification]);

  const dismissCurrent = (entry: UnifiedQueueEntry) => {
    if (entry.kind === 'firestore' && uid) {
      appendStoredId(getSafeStorage('local'), `${DISMISSED_TOASTS_KEY_PREFIX}${uid}`, entry.id);
    }
    setIsTextExpanded(false);
    setIslandPhase('closing');
  };

  const openDetails = async (notif: AppNotification) => {
    if (uid) {
      appendStoredId(getSafeStorage('local'), `${DISMISSED_TOASTS_KEY_PREFIX}${uid}`, notif.id);
    }
    setQueue((prev) => prev.filter((item) => item.id !== notif.id));
    setFallbackSelectedNotification(notif);
    setSelectedNotificationId(notif.id);
    if (uid) {
      await markNotificationAsRead(notif.id, uid, userProfileRef.current);
    }
  };

  const isExpanded = islandPhase === 'expanded';
  const isClosing = islandPhase === 'closing';

  const showIdleUnreadIsland =
    !activeEntry &&
    Boolean(uid) &&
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
            }
          }}
          aria-label={`New ${isSystem ? 'System ' : ''}notification: ${notif.heading}. Click to view full details.`}
          className={`pointer-events-auto animate-dynamic-island-dot flex items-center justify-center overflow-hidden rounded-full bg-slate-950/95 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-white hc-amber:text-amber-300 hc-light:text-black border ${
            isSystem ? 'border-sky-500/60' : 'border-slate-700/80'
          } hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black shadow-[0_14px_34px_rgba(2,6,23,0.48)] backdrop-blur-md cursor-pointer select-none focus:outline-hidden focus:ring-2 focus:ring-indigo-400 transition-[min-width,max-width,height,padding,opacity,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isExpanded
              ? 'h-10 sm:h-11 w-fit min-w-[min(68vw,16rem)] max-w-[min(94vw,30rem)] px-3 sm:px-4 gap-2 opacity-100 scale-100'
              : isClosing
              ? 'h-9 w-fit min-w-[2.25rem] max-w-[2.25rem] px-0 gap-0 opacity-0 scale-75'
              : 'h-9 w-fit min-w-[2.25rem] max-w-[2.25rem] px-0 gap-0 opacity-100 scale-100'
          }`}
        >
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 transition-transform duration-300 ${
              isSystem && notif.priority === 'low' ? 'bg-sky-400' : priorityMeta.dotColorClass
            } ${isExpanded ? 'scale-100' : 'scale-125'}`}
          />

          {isExpanded && isSystem && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-sky-500/20 text-sky-200 border border-sky-400/40 hc-light:bg-black hc-light:text-white shrink-0">
              <ShieldCheck className="w-2.5 h-2.5" />
              System
            </span>
          )}

          <span
            className={`text-xs sm:text-sm font-semibold text-white hc-amber:text-amber-300 hc-light:text-black truncate transition-opacity duration-300 ${
              isExpanded ? 'opacity-100 flex-1 min-w-0 delay-75' : 'opacity-0 w-0 overflow-hidden'
            }`}
          >
            {notif.heading}
          </span>

          {isExpanded && queue.length > 1 && (
            <span className="text-[10px] font-bold text-slate-300 hc-light:text-black bg-white/10 hc-light:bg-zinc-200 rounded-full px-1.5 py-0.5 shrink-0">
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
              className="p-1 -mr-1 rounded-full text-slate-400 hc-light:text-black hc-amber:text-amber-300 hover:text-white hc-light:hover:text-black hover:bg-white/10 hc-light:hover:bg-zinc-200 transition cursor-pointer shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      );
    }

    const item = activeEntry.item;
    const visuals = getToneVisuals(item.tone);
    const ToneIcon = visuals.Icon;
    const hasLongText =
      item.title.length > 42 || Boolean(item.subtitle && item.subtitle.length > 0);

    return (
      <div
        key={item.id}
        role={item.tone === 'error' ? 'alert' : 'status'}
        tabIndex={0}
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        onFocus={() => setIsPaused(true)}
        onBlur={() => setIsPaused(false)}
        onClick={() => {
          if (item.onClick) {
            item.onClick();
            dismissCurrent(activeEntry);
          } else if (hasLongText) {
            setIsTextExpanded((prev) => !prev);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (item.onClick) {
              item.onClick();
              dismissCurrent(activeEntry);
            } else if (hasLongText) {
              setIsTextExpanded((prev) => !prev);
            }
          } else if (e.key === 'Escape') {
            dismissCurrent(activeEntry);
          }
        }}
        className={`pointer-events-auto animate-dynamic-island-dot flex ${
          isTextExpanded ? 'items-start rounded-2xl py-2.5' : 'items-center rounded-full'
        } justify-center overflow-hidden bg-slate-950/95 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-white hc-amber:text-amber-300 hc-light:text-black border ${
          visuals.borderClass
        } hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black shadow-[0_14px_34px_rgba(2,6,23,0.52)] backdrop-blur-md ${
          item.onClick || hasLongText ? 'cursor-pointer' : ''
        } select-none focus:outline-hidden focus:ring-2 ${
          visuals.ringClass
        } transition-[min-width,max-width,height,padding,border-radius,opacity,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isExpanded
            ? `${
                isTextExpanded ? 'min-h-[2.75rem]' : 'h-10 sm:h-11'
              } w-fit min-w-[min(68vw,15rem)] max-w-[min(94vw,32rem)] px-3 sm:px-4 gap-2 opacity-100 scale-100`
            : isClosing
            ? 'h-9 w-fit min-w-[2.25rem] max-w-[2.25rem] px-0 gap-0 opacity-0 scale-75'
            : 'h-9 w-fit min-w-[2.25rem] max-w-[2.25rem] px-0 gap-0 opacity-100 scale-100'
        }`}
      >
        {isExpanded ? (
          <ToneIcon
            className={`w-4 h-4 shrink-0 ${visuals.iconClass} ${
              isTextExpanded ? 'mt-0.5' : ''
            }`}
          />
        ) : (
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 scale-125 ${visuals.dotClass}`} />
        )}

        {isExpanded && item.label && (
          <span
            className={`hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border shrink-0 ${
              visuals.badgeClass
            } ${isTextExpanded ? 'mt-0.5' : ''}`}
          >
            {item.label}
          </span>
        )}

        <div
          className={`min-w-0 transition-opacity duration-300 ${
            isExpanded ? 'opacity-100 flex-1 delay-75' : 'opacity-0 w-0 overflow-hidden'
          }`}
        >
          <p
            className={`text-xs sm:text-[13px] font-semibold text-white hc-amber:text-amber-300 hc-light:text-black leading-snug ${
              isTextExpanded ? 'whitespace-normal break-words' : 'truncate'
            }`}
          >
            {item.title}
          </p>
          {item.subtitle && (
            <p
              className={`text-[11px] text-slate-300 hc-amber:text-amber-200 hc-light:text-black/80 leading-snug ${
                isTextExpanded ? 'whitespace-normal break-words mt-0.5' : 'truncate hidden'
              }`}
            >
              {item.subtitle}
            </p>
          )}
        </div>

        {isExpanded && item.actionLabel && item.onAction && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              item.onAction?.();
              dismissCurrent(activeEntry);
            }}
            className="px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 hc-light:bg-black hc-light:text-white text-[11px] font-bold text-white shrink-0 transition cursor-pointer"
          >
            {item.actionLabel}
          </button>
        )}

        {isExpanded && queue.length > 1 && (
          <span className="text-[10px] font-bold text-slate-300 hc-light:text-black bg-white/10 hc-light:bg-zinc-200 rounded-full px-1.5 py-0.5 shrink-0">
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
            className="p-1 -mr-1 rounded-full text-slate-400 hc-light:text-black hc-amber:text-amber-300 hover:text-white hc-light:hover:text-black hover:bg-white/10 hc-light:hover:bg-zinc-200 transition cursor-pointer shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      {(activeEntry || showIdleUnreadIsland) && (
        <div
          aria-live={activeEntry?.kind === 'bus' && activeEntry.item.tone === 'error' ? 'assertive' : 'polite'}
          className="fixed top-2 sm:top-3 left-1/2 -translate-x-1/2 z-[140] pointer-events-none flex justify-center w-full px-3"
        >
          {activeEntry ? (
            renderActiveIsland()
          ) : (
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
              className="pointer-events-auto animate-fade-in inline-flex items-center gap-2 h-8 sm:h-9 w-fit max-w-[min(92vw,24rem)] pl-3 pr-2 rounded-full bg-slate-950/92 hover:bg-slate-900 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-white hc-amber:text-amber-300 hc-light:text-black border border-indigo-400/45 hover:border-indigo-400/80 hc-dark:border-2 hc-dark:border-white hc-amber:border-2 hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black shadow-[0_10px_28px_rgba(2,6,23,0.42)] backdrop-blur-md cursor-pointer select-none transition-all duration-300 active:scale-[0.98] focus:outline-hidden focus:ring-2 focus:ring-indigo-400"
            >
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-400 hc-amber:bg-amber-300 hc-light:bg-black" />
              </span>
              <Bell className="w-3.5 h-3.5 text-indigo-300 hc-amber:text-amber-300 hc-light:text-black shrink-0" />
              <span className="text-[11px] sm:text-xs font-semibold tracking-tight truncate">
                You have {unreadCount} {unreadCount === 1 ? 'Notification' : 'Notifications'}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSnoozedUnreadCount(unreadCount);
                }}
                className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/15 hc-amber:text-amber-300 hc-light:text-black hc-light:hover:bg-zinc-200 transition cursor-pointer shrink-0"
                aria-label="Hide unread notifications pill"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      )}

      <NotificationDetailModal
        notification={selectedNotification}
        currentUserId={uid}
        currentUserProfile={userProfile}
        isAdminView={isAdmin}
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

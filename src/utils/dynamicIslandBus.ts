export type DynamicIslandTone = 'info' | 'success' | 'warning' | 'error' | 'system';

export interface DynamicIslandInput {
  id?: string;
  title: string;
  subtitle?: string;
  tone?: DynamicIslandTone;
  label?: string;
  durationMs?: number;
  sticky?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  onClick?: () => void;
}

export interface DynamicIslandItem {
  id: string;
  title: string;
  subtitle?: string;
  tone: DynamicIslandTone;
  label?: string;
  durationMs: number;
  sticky?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  onClick?: () => void;
  createdAt: number;
}

type IslandEvent =
  | { type: 'push'; item: DynamicIslandItem }
  | { type: 'dismiss'; id: string }
  | { type: 'clear' };

type IslandListener = (event: IslandEvent) => void;

const listeners = new Set<IslandListener>();
const recentDedupeMap = new Map<string, number>();
const DEDUPE_WINDOW_MS = 1200;

const DEFAULT_DURATION_BY_TONE: Record<DynamicIslandTone, number> = {
  info: 4600,
  success: 4200,
  warning: 5800,
  error: 6800,
  system: 5600,
};

const emit = (event: IslandEvent) => {
  listeners.forEach((listener) => {
    try {
      listener(event);
    } catch {
      // Ignore subscriber errors so one broken consumer cannot block notifications
    }
  });
};

const cleanText = (value?: string): string => {
  if (!value) return '';
  return String(value).replace(/\s+/g, ' ').trim();
};

const cleanupDedupe = (now: number) => {
  if (recentDedupeMap.size < 40) return;
  for (const [key, ts] of recentDedupeMap.entries()) {
    if (now - ts > DEDUPE_WINDOW_MS * 3) {
      recentDedupeMap.delete(key);
    }
  }
};

export const showIslandNotification = (input: DynamicIslandInput): string | null => {
  const title = cleanText(input.title);
  const subtitle = cleanText(input.subtitle);
  if (!title && !subtitle) return null;

  const tone: DynamicIslandTone = input.tone || 'info';
  const now = Date.now();
  const dedupeKey = `${tone}::${title.toLowerCase()}::${subtitle.toLowerCase()}`;
  const lastSeen = recentDedupeMap.get(dedupeKey);
  if (lastSeen && now - lastSeen < DEDUPE_WINDOW_MS) {
    return null;
  }
  recentDedupeMap.set(dedupeKey, now);
  cleanupDedupe(now);

  const id =
    input.id ||
    `di_${now}_${Math.random().toString(36).slice(2, 8)}`;

  const item: DynamicIslandItem = {
    id,
    title: title || subtitle,
    subtitle: title && subtitle ? subtitle : undefined,
    tone,
    label: cleanText(input.label) || undefined,
    durationMs:
      typeof input.durationMs === 'number' && input.durationMs > 0
        ? input.durationMs
        : DEFAULT_DURATION_BY_TONE[tone],
    sticky: Boolean(input.sticky),
    actionLabel: cleanText(input.actionLabel) || undefined,
    onAction: input.onAction,
    onClick: input.onClick,
    createdAt: now,
  };

  emit({ type: 'push', item });
  return id;
};

export const showIslandError = (message: string, title?: string, durationMs = 6800): string | null => {
  const cleanedMsg = cleanText(message);
  if (!cleanedMsg) return null;
  const cleanedTitle = cleanText(title);
  return showIslandNotification({
    tone: 'error',
    label: 'Error',
    title: cleanedTitle || cleanedMsg,
    subtitle: cleanedTitle ? cleanedMsg : undefined,
    durationMs,
  });
};

export const showIslandSuccess = (message: string, title?: string, durationMs = 4200): string | null => {
  const cleanedMsg = cleanText(message);
  if (!cleanedMsg) return null;
  const cleanedTitle = cleanText(title);
  return showIslandNotification({
    tone: 'success',
    label: 'Done',
    title: cleanedTitle || cleanedMsg,
    subtitle: cleanedTitle ? cleanedMsg : undefined,
    durationMs,
  });
};

export const showIslandWarning = (message: string, title?: string, durationMs = 5800): string | null => {
  const cleanedMsg = cleanText(message);
  if (!cleanedMsg) return null;
  const cleanedTitle = cleanText(title);
  return showIslandNotification({
    tone: 'warning',
    label: 'Notice',
    title: cleanedTitle || cleanedMsg,
    subtitle: cleanedTitle ? cleanedMsg : undefined,
    durationMs,
  });
};

export const showIslandInfo = (message: string, title?: string, durationMs = 4600): string | null => {
  const cleanedMsg = cleanText(message);
  if (!cleanedMsg) return null;
  const cleanedTitle = cleanText(title);
  return showIslandNotification({
    tone: 'info',
    label: 'Info',
    title: cleanedTitle || cleanedMsg,
    subtitle: cleanedTitle ? cleanedMsg : undefined,
    durationMs,
  });
};

export const dismissIslandNotification = (id: string) => {
  if (!id) return;
  emit({ type: 'dismiss', id });
};

export const clearIslandNotifications = () => {
  emit({ type: 'clear' });
};

export const subscribeIslandNotifications = (listener: IslandListener): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

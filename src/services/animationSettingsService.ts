import { doc, getDoc, getDocFromServer, onSnapshot, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import {
  FireworksAnimationConfig,
  FireworksStyle,
  HeartsAnimationConfig,
  HeartsStyle,
  LampAnimationConfig,
  LampStyle,
  LanternStyle,
  LanternsAnimationConfig,
  ScreenAnimationKey,
  ScreenAnimationSettings,
  SnowAnimationConfig,
  SnowStyle,
  SweetsAnimationConfig,
  SweetsStyle,
  WatermarkAnimationConfig,
  WatermarkStyle,
} from '../types';

const CONFIG_COLLECTION = 'systemConfig';
const CONFIG_DOC_ID = 'animationSettings';
const LOCAL_STORAGE_KEY = 'ot_screen_animation_settings_v1';
const PREVIEW_EVENT_NAME = 'ot-screen-animations-preview';
const PERSISTED_EVENT_NAME = 'ot-screen-animations-persisted';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export const ALL_ANIMATION_KEYS: ScreenAnimationKey[] = [
  'snow',
  'fireworks',
  'lamp',
  'hearts',
  'sweets',
  'watermark',
  'lanterns',
];

export const DEFAULT_SCREEN_ANIMATION_SETTINGS: ScreenAnimationSettings = {
  id: CONFIG_DOC_ID,
  snow: {
    enabled: false,
    speed: 1.0,
    size: 11,
    style: 'snowflake',
    transparency: 0.72,
    intervalSeconds: 0,
    durationSeconds: 0,
  },
  fireworks: {
    enabled: false,
    speed: 1.0,
    size: 1.0,
    style: 'chrysanthemum',
    transparency: 0.8,
    color: 'multicolor',
    intervalSeconds: 4,
    durationSeconds: 0,
  },
  lamp: {
    enabled: false,
    brightness: 1.1,
    size: 1.0,
    style: 'pahana',
    transparency: 0.92,
    color: '#F59E0B',
    intervalSeconds: 0,
    durationSeconds: 0,
  },
  hearts: {
    enabled: false,
    speed: 1.0,
    size: 18,
    style: 'mixed',
    color: 'multicolor',
    transparency: 0.82,
    intervalSeconds: 0,
    durationSeconds: 0,
  },
  sweets: {
    enabled: false,
    speed: 0.9,
    size: 24,
    style: 'mixed',
    transparency: 0.9,
    intervalSeconds: 0,
    durationSeconds: 0,
  },
  watermark: {
    enabled: false,
    text: 'Happy New Year!',
    style: 'diagonal',
    color: '#6366F1',
    size: 1.0,
    speed: 1.0,
    transparency: 0.16,
    durationSeconds: 0,
  },
  lanterns: {
    enabled: false,
    speed: 0.85,
    size: 1.0,
    style: 'mixed',
    color: 'multicolor',
    transparency: 0.9,
    count: 10,
    durationSeconds: 0,
  },
  updatedAt: '',
};

const VALID_SNOW_STYLES: SnowStyle[] = ['snowflake', 'soft', 'crystal', 'mixed'];
const VALID_FIREWORKS_STYLES: FireworksStyle[] = ['chrysanthemum', 'willow', 'ring', 'starburst'];
const VALID_LAMP_STYLES: LampStyle[] = ['pahana', 'lantern', 'diya', 'beacon'];
const VALID_HEARTS_STYLES: HeartsStyle[] = ['classic', 'double', 'outline', 'mixed'];
const VALID_SWEETS_STYLES: SweetsStyle[] = ['kevum', 'kokis', 'aluwa', 'mixed'];
const VALID_WATERMARK_STYLES: WatermarkStyle[] = ['diagonal', 'marquee', 'center', 'corners'];
const VALID_LANTERN_STYLES: LanternStyle[] = ['sky', 'vesak', 'lotus', 'mixed'];

function clamp(val: unknown, min: number, max: number, fallback: number, precision = 2): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(max, Math.max(min, num));
  const factor = Math.pow(10, precision);
  return Math.round(clamped * factor) / factor;
}

function sanitizeColor(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 32) return fallback;
  return trimmed;
}

function normalizeEnabledAt(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim().slice(0, 64);
  if (!trimmed) return undefined;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return undefined;
  return trimmed;
}

export function formatAnimationDuration(seconds?: number): string {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s === 0) return 'Always On';
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const parts: string[] = [];
  if (hrs > 0) parts.push(`${hrs}h`);
  if (mins > 0) parts.push(`${mins}m`);
  if (secs > 0 || parts.length === 0) parts.push(`${secs}s`);
  return parts.join(' ');
}

export function formatCountdownClock(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getAnimationRemainingSeconds(
  cfg: { enabled: boolean; durationSeconds?: number; enabledAt?: string },
  nowMs: number = Date.now()
): number | null {
  if (!cfg.enabled) return 0;
  const duration = Math.max(0, Number(cfg.durationSeconds) || 0);
  if (duration <= 0) return null; // continuous
  if (!cfg.enabledAt) return duration;
  const startMs = Date.parse(cfg.enabledAt);
  if (Number.isNaN(startMs)) return duration;
  const elapsedSec = Math.max(0, (nowMs - startMs) / 1000);
  return Math.max(0, duration - elapsedSec);
}

export function isAnimationActiveByDuration(
  cfg: { enabled: boolean; durationSeconds?: number; enabledAt?: string },
  nowMs: number = Date.now()
): boolean {
  if (!cfg.enabled) return false;
  const rem = getAnimationRemainingSeconds(cfg, nowMs);
  return rem === null || rem > 0;
}

export function normalizeScreenAnimationSettings(
  raw?: Partial<ScreenAnimationSettings> | null
): ScreenAnimationSettings {
  const rawSnow = (raw?.snow || {}) as Partial<SnowAnimationConfig>;
  const rawFireworks = (raw?.fireworks || {}) as Partial<FireworksAnimationConfig>;
  const rawLamp = (raw?.lamp || {}) as Partial<LampAnimationConfig>;
  const rawHearts = (raw?.hearts || {}) as Partial<HeartsAnimationConfig>;
  const rawSweets = (raw?.sweets || {}) as Partial<SweetsAnimationConfig>;
  const rawWatermark = (raw?.watermark || {}) as Partial<WatermarkAnimationConfig>;
  const rawLanterns = (raw?.lanterns || {}) as Partial<LanternsAnimationConfig>;

  const snowEnabledAt = normalizeEnabledAt(rawSnow.enabledAt);
  const fireworksEnabledAt = normalizeEnabledAt(rawFireworks.enabledAt);
  const lampEnabledAt = normalizeEnabledAt(rawLamp.enabledAt);
  const heartsEnabledAt = normalizeEnabledAt(rawHearts.enabledAt);
  const sweetsEnabledAt = normalizeEnabledAt(rawSweets.enabledAt);
  const watermarkEnabledAt = normalizeEnabledAt(rawWatermark.enabledAt);
  const lanternsEnabledAt = normalizeEnabledAt(rawLanterns.enabledAt);

  return {
    id: CONFIG_DOC_ID,
    snow: {
      enabled: rawSnow.enabled !== undefined ? Boolean(rawSnow.enabled) : DEFAULT_SCREEN_ANIMATION_SETTINGS.snow.enabled,
      speed: clamp(rawSnow.speed, 0.2, 3.0, DEFAULT_SCREEN_ANIMATION_SETTINGS.snow.speed),
      size: clamp(rawSnow.size, 4, 24, DEFAULT_SCREEN_ANIMATION_SETTINGS.snow.size, 1),
      style: VALID_SNOW_STYLES.includes(rawSnow.style as SnowStyle)
        ? (rawSnow.style as SnowStyle)
        : DEFAULT_SCREEN_ANIMATION_SETTINGS.snow.style,
      transparency: clamp(
        rawSnow.transparency,
        0.1,
        1.0,
        DEFAULT_SCREEN_ANIMATION_SETTINGS.snow.transparency
      ),
      intervalSeconds: clamp(
        rawSnow.intervalSeconds,
        0,
        120,
        DEFAULT_SCREEN_ANIMATION_SETTINGS.snow.intervalSeconds,
        0
      ),
      durationSeconds: clamp(rawSnow.durationSeconds, 0, 86400, 0, 0),
      ...(snowEnabledAt ? { enabledAt: snowEnabledAt } : {}),
    },
    fireworks: {
      enabled:
        rawFireworks.enabled !== undefined
          ? Boolean(rawFireworks.enabled)
          : DEFAULT_SCREEN_ANIMATION_SETTINGS.fireworks.enabled,
      speed: clamp(rawFireworks.speed, 0.3, 2.5, DEFAULT_SCREEN_ANIMATION_SETTINGS.fireworks.speed),
      size: clamp(rawFireworks.size, 0.5, 2.0, DEFAULT_SCREEN_ANIMATION_SETTINGS.fireworks.size),
      style: VALID_FIREWORKS_STYLES.includes(rawFireworks.style as FireworksStyle)
        ? (rawFireworks.style as FireworksStyle)
        : DEFAULT_SCREEN_ANIMATION_SETTINGS.fireworks.style,
      transparency: clamp(
        rawFireworks.transparency,
        0.1,
        1.0,
        DEFAULT_SCREEN_ANIMATION_SETTINGS.fireworks.transparency
      ),
      color: sanitizeColor(rawFireworks.color, DEFAULT_SCREEN_ANIMATION_SETTINGS.fireworks.color),
      intervalSeconds: clamp(
        rawFireworks.intervalSeconds,
        1,
        60,
        DEFAULT_SCREEN_ANIMATION_SETTINGS.fireworks.intervalSeconds,
        0
      ),
      durationSeconds: clamp(rawFireworks.durationSeconds, 0, 86400, 0, 0),
      ...(fireworksEnabledAt ? { enabledAt: fireworksEnabledAt } : {}),
    },
    lamp: {
      enabled:
        rawLamp.enabled !== undefined
          ? Boolean(rawLamp.enabled)
          : DEFAULT_SCREEN_ANIMATION_SETTINGS.lamp.enabled,
      brightness: clamp(rawLamp.brightness, 0.2, 2.0, DEFAULT_SCREEN_ANIMATION_SETTINGS.lamp.brightness),
      size: clamp(rawLamp.size, 0.5, 2.0, DEFAULT_SCREEN_ANIMATION_SETTINGS.lamp.size),
      style: VALID_LAMP_STYLES.includes(rawLamp.style as LampStyle)
        ? (rawLamp.style as LampStyle)
        : DEFAULT_SCREEN_ANIMATION_SETTINGS.lamp.style,
      transparency: clamp(
        rawLamp.transparency,
        0.1,
        1.0,
        DEFAULT_SCREEN_ANIMATION_SETTINGS.lamp.transparency
      ),
      color: sanitizeColor(rawLamp.color, DEFAULT_SCREEN_ANIMATION_SETTINGS.lamp.color),
      intervalSeconds: clamp(
        rawLamp.intervalSeconds,
        0,
        120,
        DEFAULT_SCREEN_ANIMATION_SETTINGS.lamp.intervalSeconds,
        0
      ),
      durationSeconds: clamp(rawLamp.durationSeconds, 0, 86400, 0, 0),
      ...(lampEnabledAt ? { enabledAt: lampEnabledAt } : {}),
    },
    hearts: {
      enabled:
        rawHearts.enabled !== undefined
          ? Boolean(rawHearts.enabled)
          : DEFAULT_SCREEN_ANIMATION_SETTINGS.hearts.enabled,
      speed: clamp(rawHearts.speed, 0.2, 3.0, DEFAULT_SCREEN_ANIMATION_SETTINGS.hearts.speed),
      size: clamp(rawHearts.size, 8, 36, DEFAULT_SCREEN_ANIMATION_SETTINGS.hearts.size, 0),
      style: VALID_HEARTS_STYLES.includes(rawHearts.style as HeartsStyle)
        ? (rawHearts.style as HeartsStyle)
        : DEFAULT_SCREEN_ANIMATION_SETTINGS.hearts.style,
      color: sanitizeColor(rawHearts.color, DEFAULT_SCREEN_ANIMATION_SETTINGS.hearts.color),
      transparency: clamp(
        rawHearts.transparency,
        0.1,
        1.0,
        DEFAULT_SCREEN_ANIMATION_SETTINGS.hearts.transparency
      ),
      intervalSeconds: clamp(
        rawHearts.intervalSeconds,
        0,
        120,
        DEFAULT_SCREEN_ANIMATION_SETTINGS.hearts.intervalSeconds,
        0
      ),
      durationSeconds: clamp(rawHearts.durationSeconds, 0, 86400, 0, 0),
      ...(heartsEnabledAt ? { enabledAt: heartsEnabledAt } : {}),
    },
    sweets: {
      enabled:
        rawSweets.enabled !== undefined
          ? Boolean(rawSweets.enabled)
          : DEFAULT_SCREEN_ANIMATION_SETTINGS.sweets.enabled,
      speed: clamp(rawSweets.speed, 0.2, 3.0, DEFAULT_SCREEN_ANIMATION_SETTINGS.sweets.speed),
      size: clamp(rawSweets.size, 12, 42, DEFAULT_SCREEN_ANIMATION_SETTINGS.sweets.size, 0),
      style: VALID_SWEETS_STYLES.includes(rawSweets.style as SweetsStyle)
        ? (rawSweets.style as SweetsStyle)
        : DEFAULT_SCREEN_ANIMATION_SETTINGS.sweets.style,
      transparency: clamp(
        rawSweets.transparency,
        0.1,
        1.0,
        DEFAULT_SCREEN_ANIMATION_SETTINGS.sweets.transparency
      ),
      intervalSeconds: clamp(
        rawSweets.intervalSeconds,
        0,
        120,
        DEFAULT_SCREEN_ANIMATION_SETTINGS.sweets.intervalSeconds,
        0
      ),
      durationSeconds: clamp(rawSweets.durationSeconds, 0, 86400, 0, 0),
      ...(sweetsEnabledAt ? { enabledAt: sweetsEnabledAt } : {}),
    },
    watermark: {
      enabled:
        rawWatermark.enabled !== undefined
          ? Boolean(rawWatermark.enabled)
          : DEFAULT_SCREEN_ANIMATION_SETTINGS.watermark.enabled,
      text:
        typeof rawWatermark.text === 'string'
          ? rawWatermark.text.slice(0, 80)
          : DEFAULT_SCREEN_ANIMATION_SETTINGS.watermark.text,
      style: VALID_WATERMARK_STYLES.includes(rawWatermark.style as WatermarkStyle)
        ? (rawWatermark.style as WatermarkStyle)
        : DEFAULT_SCREEN_ANIMATION_SETTINGS.watermark.style,
      color: sanitizeColor(rawWatermark.color, DEFAULT_SCREEN_ANIMATION_SETTINGS.watermark.color),
      size: clamp(rawWatermark.size, 0.6, 2.0, DEFAULT_SCREEN_ANIMATION_SETTINGS.watermark.size),
      speed: clamp(rawWatermark.speed, 0.2, 3.0, DEFAULT_SCREEN_ANIMATION_SETTINGS.watermark.speed),
      transparency: clamp(
        rawWatermark.transparency,
        0.05,
        0.85,
        DEFAULT_SCREEN_ANIMATION_SETTINGS.watermark.transparency
      ),
      durationSeconds: clamp(rawWatermark.durationSeconds, 0, 86400, 0, 0),
      ...(watermarkEnabledAt ? { enabledAt: watermarkEnabledAt } : {}),
    },
    lanterns: {
      enabled:
        rawLanterns.enabled !== undefined
          ? Boolean(rawLanterns.enabled)
          : DEFAULT_SCREEN_ANIMATION_SETTINGS.lanterns.enabled,
      speed: clamp(rawLanterns.speed, 0.2, 3.0, DEFAULT_SCREEN_ANIMATION_SETTINGS.lanterns.speed),
      size: clamp(rawLanterns.size, 0.6, 2.0, DEFAULT_SCREEN_ANIMATION_SETTINGS.lanterns.size),
      style: VALID_LANTERN_STYLES.includes(rawLanterns.style as LanternStyle)
        ? (rawLanterns.style as LanternStyle)
        : DEFAULT_SCREEN_ANIMATION_SETTINGS.lanterns.style,
      color: sanitizeColor(rawLanterns.color, DEFAULT_SCREEN_ANIMATION_SETTINGS.lanterns.color),
      transparency: clamp(
        rawLanterns.transparency,
        0.1,
        1.0,
        DEFAULT_SCREEN_ANIMATION_SETTINGS.lanterns.transparency
      ),
      count: clamp(rawLanterns.count, 3, 20, DEFAULT_SCREEN_ANIMATION_SETTINGS.lanterns.count, 0),
      durationSeconds: clamp(rawLanterns.durationSeconds, 0, 86400, 0, 0),
      ...(lanternsEnabledAt ? { enabledAt: lanternsEnabledAt } : {}),
    },
    updatedAt: typeof raw?.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : '',
    ...(typeof raw?.updatedBy === 'string' && raw.updatedBy.trim()
      ? { updatedBy: raw.updatedBy.trim().slice(0, 120) }
      : {}),
  };
}

let inMemoryAnimationSettings: ScreenAnimationSettings | null = null;

function writeCache(settings: ScreenAnimationSettings): void {
  inMemoryAnimationSettings = settings;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (settings.updatedAt) {
        window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(settings));
      } else {
        window.localStorage.removeItem(LOCAL_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage limits
  }
}

export function getCachedAnimationSettings(): ScreenAnimationSettings {
  if (inMemoryAnimationSettings) return inMemoryAnimationSettings;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ScreenAnimationSettings>;
        // Ignore unpersisted legacy default snapshots so disabled-by-default takes precedence
        if (typeof parsed?.updatedAt === 'string' && parsed.updatedAt.trim().length > 0) {
          const normalized = normalizeScreenAnimationSettings(parsed);
          inMemoryAnimationSettings = normalized;
          return normalized;
        }
        window.localStorage.removeItem(LOCAL_STORAGE_KEY);
      }
    }
  } catch {
    // ignore malformed storage
  }
  inMemoryAnimationSettings = DEFAULT_SCREEN_ANIMATION_SETTINGS;
  return DEFAULT_SCREEN_ANIMATION_SETTINGS;
}

export function broadcastAnimationPreview(settings: ScreenAnimationSettings | null): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<ScreenAnimationSettings | null>(PREVIEW_EVENT_NAME, {
      detail: settings ? normalizeScreenAnimationSettings(settings) : null,
    })
  );
}

export function triggerFireworksTestBurst(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('ot-fireworks-burst'));
}

export function triggerLampShinePulse(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('ot-lamp-pulse'));
}

let activeConnectionTestPromise: Promise<void> | null = null;

export async function testFirestoreAnimationConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }

  if (activeConnectionTestPromise) {
    return activeConnectionTestPromise;
  }

  activeConnectionTestPromise = (async () => {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
    } catch (error) {
      if (error instanceof Error && error.message.includes('the client is offline')) {
        console.error('Please check your Firebase configuration.');
      }
    } finally {
      activeConnectionTestPromise = null;
    }
  })();

  return activeConnectionTestPromise;
}

export async function refreshAnimationSettingsFromFirestore(): Promise<ScreenAnimationSettings> {
  const path = `${CONFIG_COLLECTION}/${CONFIG_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, CONFIG_COLLECTION, CONFIG_DOC_ID));
    if (snap.exists()) {
      const normalized = normalizeScreenAnimationSettings(
        snap.data() as Partial<ScreenAnimationSettings>
      );
      writeCache(normalized);
      return normalized;
    }
  } catch (error) {
    console.warn('Could not refresh animation settings:', path, error);
  }
  return getCachedAnimationSettings();
}

export function subscribeToScreenAnimationSettings(
  onChange: (settings: ScreenAnimationSettings) => void
): () => void {
  let latestPersisted = getCachedAnimationSettings();
  let previewOverride: ScreenAnimationSettings | null = null;
  onChange(latestPersisted);

  const emit = () => {
    onChange(previewOverride || latestPersisted);
  };

  const handlePreviewEvent = (event: Event) => {
    const custom = event as CustomEvent<ScreenAnimationSettings | null>;
    previewOverride = custom.detail ?? null;
    emit();
  };

  const handlePersistedEvent = (event: Event) => {
    const custom = event as CustomEvent<ScreenAnimationSettings>;
    if (custom.detail) {
      latestPersisted = custom.detail;
      emit();
    }
  };

  const handleStorageEvent = (event: StorageEvent) => {
    if (event.key !== LOCAL_STORAGE_KEY) return;
    inMemoryAnimationSettings = null;
    latestPersisted = getCachedAnimationSettings();
    emit();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(PREVIEW_EVENT_NAME, handlePreviewEvent);
    window.addEventListener(PERSISTED_EVENT_NAME, handlePersistedEvent);
    window.addEventListener('storage', handleStorageEvent);
  }

  const docPath = `${CONFIG_COLLECTION}/${CONFIG_DOC_ID}`;
  let unsubFirestore: () => void = () => {};
  try {
    unsubFirestore = onSnapshot(
      doc(db, CONFIG_COLLECTION, CONFIG_DOC_ID),
      (snap) => {
        if (snap.exists()) {
          latestPersisted = normalizeScreenAnimationSettings(
            snap.data() as Partial<ScreenAnimationSettings>
          );
          writeCache(latestPersisted);
        } else {
          latestPersisted = DEFAULT_SCREEN_ANIMATION_SETTINGS;
          writeCache(latestPersisted);
        }
        emit();
      },
      (error) => {
        console.warn('Animation settings subscription error:', docPath, error);
        emit();
      }
    );
  } catch (err) {
    console.warn('Could not subscribe to animation settings, using local cache:', err);
  }

  return () => {
    unsubFirestore();
    if (typeof window !== 'undefined') {
      window.removeEventListener(PREVIEW_EVENT_NAME, handlePreviewEvent);
      window.removeEventListener(PERSISTED_EVENT_NAME, handlePersistedEvent);
      window.removeEventListener('storage', handleStorageEvent);
    }
  };
}

export async function saveScreenAnimationSettings(
  next: ScreenAnimationSettings,
  updatedBy?: string
): Promise<ScreenAnimationSettings> {
  const docPath = `${CONFIG_COLLECTION}/${CONFIG_DOC_ID}`;
  const normalized = normalizeScreenAnimationSettings({
    ...next,
    updatedAt: new Date().toISOString(),
    updatedBy: updatedBy || next.updatedBy,
  });

  const payload: ScreenAnimationSettings = {
    id: CONFIG_DOC_ID,
    snow: { ...normalized.snow },
    fireworks: { ...normalized.fireworks },
    lamp: { ...normalized.lamp },
    hearts: { ...normalized.hearts },
    sweets: { ...normalized.sweets },
    watermark: { ...normalized.watermark },
    lanterns: { ...normalized.lanterns },
    updatedAt: normalized.updatedAt || new Date().toISOString(),
    ...(normalized.updatedBy ? { updatedBy: normalized.updatedBy } : {}),
  };

  writeCache(payload);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<ScreenAnimationSettings>(PERSISTED_EVENT_NAME, {
        detail: payload,
      })
    );
  }
  broadcastAnimationPreview(null);

  try {
    await setDoc(doc(db, CONFIG_COLLECTION, CONFIG_DOC_ID), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

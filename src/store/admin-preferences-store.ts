import { create } from 'zustand';
import {
  readLocalCacheItem,
  registerStoreReloadHandler,
  subscribeLocalCacheChange,
  writeLocalCacheItem,
} from '../lib/indexeddb-storage';

export const ADMIN_PREFERENCES_STORAGE_KEY = 'shansusdzar-admin-preferences-v1';
export const ADMIN_PREFERENCES_SCHEMA_VERSION = 1;

export interface AdminNotificationPreferences {
  proyekDanDokumen: boolean;
  keuanganDanJatuhTempo: boolean;
  katalogDanKonten: boolean;
}

export interface AdminCachePreferences {
  autoPruneStaleShellCache: boolean;
  prefetchMediaPopuler: boolean;
}

export interface AdminPreferencesData {
  notifications: AdminNotificationPreferences;
  cache: AdminCachePreferences;
}

export const DEFAULT_ADMIN_PREFERENCES: AdminPreferencesData = {
  notifications: {
    proyekDanDokumen: true,
    keuanganDanJatuhTempo: true,
    katalogDanKonten: false,
  },
  cache: {
    autoPruneStaleShellCache: true,
    prefetchMediaPopuler: true,
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sanitizeAdminPreferences(raw: unknown): AdminPreferencesData {
  if (!isRecord(raw)) return structuredClone(DEFAULT_ADMIN_PREFERENCES);
  const notifRaw = isRecord(raw.notifications) ? raw.notifications : {};
  const cacheRaw = isRecord(raw.cache) ? raw.cache : {};

  return {
    notifications: {
      proyekDanDokumen:
        typeof notifRaw.proyekDanDokumen === 'boolean'
          ? notifRaw.proyekDanDokumen
          : DEFAULT_ADMIN_PREFERENCES.notifications.proyekDanDokumen,
      keuanganDanJatuhTempo:
        typeof notifRaw.keuanganDanJatuhTempo === 'boolean'
          ? notifRaw.keuanganDanJatuhTempo
          : DEFAULT_ADMIN_PREFERENCES.notifications.keuanganDanJatuhTempo,
      katalogDanKonten:
        typeof notifRaw.katalogDanKonten === 'boolean'
          ? notifRaw.katalogDanKonten
          : DEFAULT_ADMIN_PREFERENCES.notifications.katalogDanKonten,
    },
    cache: {
      autoPruneStaleShellCache:
        typeof cacheRaw.autoPruneStaleShellCache === 'boolean'
          ? cacheRaw.autoPruneStaleShellCache
          : DEFAULT_ADMIN_PREFERENCES.cache.autoPruneStaleShellCache,
      prefetchMediaPopuler:
        typeof cacheRaw.prefetchMediaPopuler === 'boolean'
          ? cacheRaw.prefetchMediaPopuler
          : DEFAULT_ADMIN_PREFERENCES.cache.prefetchMediaPopuler,
    },
  };
}

function loadPersistedAdminPreferences(): AdminPreferencesData {
  if (typeof window === 'undefined') {
    return structuredClone(DEFAULT_ADMIN_PREFERENCES);
  }
  try {
    const raw = readLocalCacheItem(ADMIN_PREFERENCES_STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_ADMIN_PREFERENCES);
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.schemaVersion !== ADMIN_PREFERENCES_SCHEMA_VERSION) {
      return structuredClone(DEFAULT_ADMIN_PREFERENCES);
    }
    return sanitizeAdminPreferences(parsed.data);
  } catch {
    return structuredClone(DEFAULT_ADMIN_PREFERENCES);
  }
}

function savePersistedAdminPreferences(data: AdminPreferencesData): void {
  if (typeof window === 'undefined') return;
  try {
    writeLocalCacheItem(
      ADMIN_PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: ADMIN_PREFERENCES_SCHEMA_VERSION,
        data,
      })
    );
  } catch {
    // Ignore storage errors
  }
}

interface AdminPreferencesStoreState extends AdminPreferencesData {
  setNotificationPreference: <K extends keyof AdminNotificationPreferences>(
    key: K,
    value: AdminNotificationPreferences[K]
  ) => void;
  setCachePreference: <K extends keyof AdminCachePreferences>(
    key: K,
    value: AdminCachePreferences[K]
  ) => void;
  reloadFromStorage: () => void;
  resetAdminPreferences: () => void;
}

const initialAdminPreferences = loadPersistedAdminPreferences();

export const useAdminPreferencesStore = create<AdminPreferencesStoreState>((set) => ({
  ...initialAdminPreferences,
  setNotificationPreference: (key, value) =>
    set((state) => {
      const nextData: AdminPreferencesData = {
        notifications: {
          ...state.notifications,
          [key]: value,
        },
        cache: state.cache,
      };
      savePersistedAdminPreferences(nextData);
      return nextData;
    }),
  setCachePreference: (key, value) =>
    set((state) => {
      const nextData: AdminPreferencesData = {
        notifications: state.notifications,
        cache: {
          ...state.cache,
          [key]: value,
        },
      };
      savePersistedAdminPreferences(nextData);
      return nextData;
    }),
  reloadFromStorage: () => set(loadPersistedAdminPreferences()),
  resetAdminPreferences: () =>
    set(() => {
      const nextData = structuredClone(DEFAULT_ADMIN_PREFERENCES);
      savePersistedAdminPreferences(nextData);
      return nextData;
    }),
}));

registerStoreReloadHandler(() => {
  useAdminPreferencesStore.getState().reloadFromStorage();
});

if (typeof window !== 'undefined') {
  subscribeLocalCacheChange(ADMIN_PREFERENCES_STORAGE_KEY, () => {
    useAdminPreferencesStore.setState(loadPersistedAdminPreferences());
  });
}

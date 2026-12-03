import { create } from 'zustand';
import { isAdminAppPath } from '../lib/app-install';
import {
  fetchAdminAnalyticsSnapshot,
  isRemoteSessionActive,
  trackPublicAnalyticsEvent,
} from '../lib/data-repository';
import { registerStoreReloadHandler, removeLocalCacheItem } from '../lib/indexeddb-storage';
import { isAdminSubdomainHost, isLoginSubdomainHost } from '../lib/site-url';
import type {
  DailyTrafficMetric,
  MonthlyVisitArchive,
  PersistedAnalyticsPayload,
  RealtimeTrafficSnapshot,
  VisitRouteCategory,
} from '../types/analytics';

export const ANALYTICS_STORAGE_KEY = 'shansusdzar-analytics-v1';
export const VISITOR_SESSION_STORAGE_KEY = 'shansusdzar-visitor-session-v1';
export const ANALYTICS_SCHEMA_VERSION = 3;

export function getTodayIsoDate(): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(new Date());
    const lookup: Record<string, string> = {};
    for (const part of parts) {
      lookup[part.type] = part.value;
    }
    if (lookup.year && lookup.month && lookup.day) {
      return `${lookup.year}-${lookup.month}-${lookup.day}`;
    }
  } catch {
    // Fallback to UTC+7 math if Intl timeZone is unavailable
  }
  const shifted = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

export function resolveVisitRouteCategory(
  pathname: string,
  hostnameOverride?: string | null
): VisitRouteCategory | null {
  if (isAdminSubdomainHost(hostnameOverride) || isLoginSubdomainHost(hostnameOverride)) {
    return null;
  }
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (isAdminAppPath(clean)) return null;
  if (clean === '/') return 'beranda';
  if (clean === '/produk/custom' || clean === '/katalog/custom' || clean === '/custom-interior') {
    return 'custom';
  }
  if (clean.startsWith('/produk') || clean.startsWith('/katalog')) return 'katalog';
  if (clean.startsWith('/portofolio')) return 'portofolio';
  if (
    clean.startsWith('/berita') ||
    clean.startsWith('/tips-interior') ||
    clean.startsWith('/faq') ||
    clean.startsWith('/tentang') ||
    clean.startsWith('/informasi') ||
    clean.startsWith('/kebijakan-privasi') ||
    clean.startsWith('/syarat-ketentuan') ||
    clean.startsWith('/keamanan-kepatuhan') ||
    clean === '/privacy' ||
    clean === '/privacy-policy' ||
    clean === '/terms' ||
    clean === '/terms-of-service' ||
    clean === '/security' ||
    clean === '/kebijakan-cookie'
  ) {
    return 'informasi';
  }
  if (clean.startsWith('/pesanan') || clean.startsWith('/keranjang')) return 'pesanan';
  return 'beranda';
}

export const DEFAULT_MONTHLY_VISIT_ARCHIVE: MonthlyVisitArchive[] = [];

function createEmptyAnalyticsPayload(): PersistedAnalyticsPayload {
  return {
    schemaVersion: ANALYTICS_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    dailyTraffic: [],
    monthlyArchive: [],
    realtime: null,
    hasServerData: false,
  };
}

function purgeLegacyLocalAnalyticsCache(): void {
  if (typeof window === 'undefined') return;
  try {
    removeLocalCacheItem(ANALYTICS_STORAGE_KEY);
  } catch {
    // Ignore storage restriction failures
  }
}

purgeLegacyLocalAnalyticsCache();

let inMemoryAnonymousVisitorId = '';

function generateRandomVisitorId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const randA = Math.random().toString(36).slice(2, 10);
  const randB = Math.random().toString(36).slice(2, 10);
  return `vis_${Date.now().toString(36)}_${randA}${randB}`;
}

export function getOrCreateAnonymousVisitorId(): string {
  if (typeof window === 'undefined') {
    if (!inMemoryAnonymousVisitorId) {
      inMemoryAnonymousVisitorId = generateRandomVisitorId();
    }
    return inMemoryAnonymousVisitorId;
  }
  try {
    const existing = window.sessionStorage.getItem(VISITOR_SESSION_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const created = generateRandomVisitorId().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    window.sessionStorage.setItem(VISITOR_SESSION_STORAGE_KEY, created);
    return created;
  } catch {
    if (!inMemoryAnonymousVisitorId) {
      inMemoryAnonymousVisitorId = generateRandomVisitorId();
    }
    return inMemoryAnonymousVisitorId;
  }
}

let lastTrackedPageView: { path: string; at: number } | null = null;
const PAGE_VIEW_DEDUP_WINDOW_MS = 1500;

interface AnalyticsStoreState extends PersistedAnalyticsPayload {
  isRefreshingRemote: boolean;
  recordPageVisit: (pathname: string) => void;
  sendPresenceHeartbeat: (pathname: string) => void;
  recordCatalogAction: () => void;
  recordCustomConfiguration: () => void;
  recordOrderInquiry: () => void;
  refreshFromRemote: () => Promise<{ ok: boolean; error?: string }>;
  replaceAnalyticsFromRemote: (payload: {
    dailyTraffic?: DailyTrafficMetric[];
    monthlyArchive?: MonthlyVisitArchive[];
    realtime?: RealtimeTrafficSnapshot | null;
  }) => void;
  reloadFromStorage: () => void;
  resetAnalyticsDefaults: () => void;
}

export const useAnalyticsStore = create<AnalyticsStoreState>((set, get) => ({
  ...createEmptyAnalyticsPayload(),
  isRefreshingRemote: false,

  recordPageVisit: (pathname) => {
    const route = resolveVisitRouteCategory(pathname);
    if (!route) return;
    const cleanPath = pathname.replace(/\/+$/, '') || '/';
    const now = Date.now();
    if (
      lastTrackedPageView &&
      lastTrackedPageView.path === cleanPath &&
      now - lastTrackedPageView.at < PAGE_VIEW_DEDUP_WINDOW_MS
    ) {
      return;
    }
    lastTrackedPageView = { path: cleanPath, at: now };

    const visitorId = getOrCreateAnonymousVisitorId();
    void trackPublicAnalyticsEvent({
      eventType: 'page_view',
      route,
      visitorId,
      path: cleanPath,
    });
  },

  sendPresenceHeartbeat: (pathname) => {
    const route = resolveVisitRouteCategory(pathname);
    if (!route) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    const cleanPath = pathname.replace(/\/+$/, '') || '/';
    const visitorId = getOrCreateAnonymousVisitorId();
    void trackPublicAnalyticsEvent({
      eventType: 'heartbeat',
      route,
      visitorId,
      path: cleanPath,
    });
  },

  recordCatalogAction: () => {
    const currentPath =
      typeof window !== 'undefined' && typeof window.location?.pathname === 'string'
        ? window.location.pathname
        : '/produk';
    const route = resolveVisitRouteCategory(currentPath) ?? 'katalog';
    const visitorId = getOrCreateAnonymousVisitorId();
    void trackPublicAnalyticsEvent({
      eventType: 'catalog_action',
      route,
      visitorId,
      path: currentPath,
    });
  },

  recordCustomConfiguration: () => {
    const currentPath =
      typeof window !== 'undefined' && typeof window.location?.pathname === 'string'
        ? window.location.pathname
        : '/produk/custom';
    const route = resolveVisitRouteCategory(currentPath) ?? 'custom';
    const visitorId = getOrCreateAnonymousVisitorId();
    void trackPublicAnalyticsEvent({
      eventType: 'custom_config',
      route,
      visitorId,
      path: currentPath,
    });
  },

  recordOrderInquiry: () => {
    const currentPath =
      typeof window !== 'undefined' && typeof window.location?.pathname === 'string'
        ? window.location.pathname
        : '/pesanan';
    const route = resolveVisitRouteCategory(currentPath) ?? 'pesanan';
    const visitorId = getOrCreateAnonymousVisitorId();
    void trackPublicAnalyticsEvent({
      eventType: 'order_inquiry',
      route,
      visitorId,
      path: currentPath,
    });
  },

  refreshFromRemote: async () => {
    if (get().isRefreshingRemote) {
      return { ok: true };
    }
    set({ isRefreshingRemote: true });
    try {
      const result = await fetchAdminAnalyticsSnapshot();
      if (!result.ok) {
        return { ok: false, error: result.error };
      }
      set({
        schemaVersion: ANALYTICS_SCHEMA_VERSION,
        updatedAt: result.data.realtime?.updatedAt || new Date().toISOString(),
        dailyTraffic: result.data.dailyTraffic,
        monthlyArchive: result.data.monthlyArchive,
        realtime: result.data.realtime,
        hasServerData: true,
      });
      return { ok: true };
    } finally {
      set({ isRefreshingRemote: false });
    }
  },

  replaceAnalyticsFromRemote: (payload) => {
    const state = get();
    set({
      schemaVersion: ANALYTICS_SCHEMA_VERSION,
      updatedAt:
        payload.realtime?.updatedAt || new Date().toISOString(),
      dailyTraffic: Array.isArray(payload.dailyTraffic)
        ? payload.dailyTraffic
        : state.dailyTraffic,
      monthlyArchive: Array.isArray(payload.monthlyArchive)
        ? payload.monthlyArchive
        : state.monthlyArchive,
      realtime: 'realtime' in payload ? payload.realtime ?? null : state.realtime ?? null,
      hasServerData: true,
    });
  },

  reloadFromStorage: () => {
    purgeLegacyLocalAnalyticsCache();
    if (isRemoteSessionActive()) {
      void get().refreshFromRemote();
    }
  },

  resetAnalyticsDefaults: () => {
    purgeLegacyLocalAnalyticsCache();
    set({
      ...createEmptyAnalyticsPayload(),
      isRefreshingRemote: false,
    });
  },
}));

registerStoreReloadHandler(() => {
  useAnalyticsStore.getState().reloadFromStorage();
});

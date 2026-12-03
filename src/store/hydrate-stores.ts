import {
  fetchAdminBootstrapBundle,
  fetchPublicBootstrapBundle,
  fetchRemoteSyncState,
  getActiveSessionUserId,
  isRemoteSessionActive,
  readRemoteSyncMetadata,
  resolveDataApiConfig,
  saveRemoteSyncMetadata,
  subscribeRemoteSyncBroadcast,
  type AdminBootstrapPayload,
  type PublicBootstrapPayload,
} from '../lib/data-repository';
import { bootstrapLocalCache, reloadRegisteredStores } from '../lib/indexeddb-storage';
import { useAdminAuthStore } from './admin-auth-store';
import { useAdminPreferencesStore } from './admin-preferences-store';
import { useAnalyticsStore } from './analytics-store';
import { useCartStore } from './cart-store';
import { useDocumentsStore } from './documents-store';
import { useFinanceStore } from './finance-store';
import { useMarketingStore } from './marketing-store';
import { useProjectsStore } from './projects-store';
import { usePublicPreferencesStore } from './public-preferences-store';
import { useSiteContentStore } from './site-content-store';
import { useUserProfileStore } from './user-profile-store';

const MIN_REVALIDATE_COOLDOWN_MS = 20_000;
let syncListenersInitialized = false;
let lastRevalidateCheckAt = 0;

export function reloadAllStoresFromLocalCache(): void {
  // Core public stores are always registered and reloaded, alongside any lazy-loaded admin stores
  useSiteContentStore.getState().reloadFromStorage();
  useAnalyticsStore.getState().reloadFromStorage();
  useCartStore.getState().reloadFromStorage();
  useUserProfileStore.getState().reloadFromStorage();
  usePublicPreferencesStore.getState().reloadFromStorage();
  useAdminPreferencesStore.getState().reloadFromStorage();
  reloadRegisteredStores();
}

function hasCachedPublicBootstrapData(): boolean {
  const site = useSiteContentStore.getState();
  return Boolean(site.catalogOverride && site.catalogOverride.daftarProduk.length > 0);
}

export async function revalidateRemoteSyncIfNeeded(options?: {
  force?: boolean;
  includeAdmin?: boolean;
}): Promise<void> {
  if (resolveDataApiConfig().mode !== 'remote') return;
  const now = Date.now();
  if (!options?.force && now - lastRevalidateCheckAt < MIN_REVALIDATE_COOLDOWN_MS) {
    return;
  }
  lastRevalidateCheckAt = now;

  const meta = readRemoteSyncMetadata();
  const state = await fetchRemoteSyncState();
  if (!state) return;

  const hasPublicCache = hasCachedPublicBootstrapData();
  if (!hasPublicCache || meta.publicSyncVersion === null || state.publicVersion !== meta.publicSyncVersion) {
    await syncPublicBootstrapFromRemoteApi().catch(() => {});
  } else {
    saveRemoteSyncMetadata({
      publicLastCheckedAt: now,
      ...(Object.keys(state.resourceVersions || {}).length > 0
        ? { publicResourceVersions: state.resourceVersions }
        : {}),
    });
  }

  const shouldCheckAdmin =
    options?.includeAdmin !== false &&
    state.authenticated === true &&
    isRemoteSessionActive() &&
    typeof state.adminVersion === 'number';
  if (shouldCheckAdmin && (meta.adminSyncVersion === null || state.adminVersion !== meta.adminSyncVersion)) {
    const scopeFilter = useAdminAuthStore.getState().accountScopeFilter;
    await hydrateAdminStoresFromRemoteApi({
      mine: scopeFilter === 'mine',
      allowCookieSession: true,
    }).catch(() => {});
  }
}

export function initializeRemoteSyncListeners(): void {
  if (syncListenersInitialized || typeof window === 'undefined') return;
  if (resolveDataApiConfig().mode !== 'remote') return;
  syncListenersInitialized = true;

  subscribeRemoteSyncBroadcast(() => {
    void revalidateRemoteSyncIfNeeded({ force: true, includeAdmin: true });
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void revalidateRemoteSyncIfNeeded();
      }
    });
  }

  window.addEventListener('focus', () => {
    void revalidateRemoteSyncIfNeeded();
  });
}

export async function hydrateAllStoresFromIndexedDb(options?: {
  timeoutMs?: number;
  enableRemoteBootstrap?: boolean;
}): Promise<void> {
  let hydratedSettled = false;
  try {
    await bootstrapLocalCache({
      ...options,
      onHydrated: () => {
        hydratedSettled = true;
        reloadAllStoresFromLocalCache();
      },
    });
  } catch {
    // Fallback to initial in-memory / localStorage snapshot
  }
  if (!hydratedSettled) {
    reloadAllStoresFromLocalCache();
  }

  if (options?.enableRemoteBootstrap || resolveDataApiConfig().mode === 'remote') {
    initializeRemoteSyncListeners();
    await syncPublicBootstrapFromRemoteApi().catch(() => {});
    lastRevalidateCheckAt = Date.now();
  }
}

export async function syncPublicBootstrapFromRemoteApi(options?: {
  forceFull?: boolean;
}): Promise<{
  source: 'local' | 'remote' | 'fallback-local';
  notModified?: boolean;
  partial?: boolean;
  payload: PublicBootstrapPayload;
}> {
  const meta = readRemoteSyncMetadata();
  const canUseDelta = !options?.forceFull && hasCachedPublicBootstrapData() && meta.publicSyncVersion !== null;

  const result = await fetchPublicBootstrapBundle(
    canUseDelta
      ? {
          ifVersion: meta.publicSyncVersion,
          resourceVersions: meta.publicResourceVersions,
        }
      : options?.forceFull
        ? { forceFull: true }
        : undefined
  );

  if (result.source === 'remote') {
    const now = Date.now();
    if (result.notModified) {
      saveRemoteSyncMetadata({
        ...(result.syncVersion !== undefined ? { publicSyncVersion: result.syncVersion } : {}),
        ...(result.resourceVersions ? { publicResourceVersions: result.resourceVersions } : {}),
        publicLastCheckedAt: now,
      });
      return {
        source: 'remote',
        notModified: true,
        payload: result.data,
      };
    }

    const patch: Parameters<ReturnType<typeof useSiteContentStore.getState>['replaceFromRemote']>[0] = {};
    if (result.data.business !== undefined) patch.business = result.data.business;
    if (result.data.home !== undefined) patch.home = result.data.home;
    if (result.data.about !== undefined) patch.about = result.data.about;
    if (result.data.operational !== undefined) patch.operational = result.data.operational;
    if (result.data.products !== undefined) patch.products = result.data.products;
    if (result.data.portfolio !== undefined) patch.portfolio = result.data.portfolio;
    if (result.data.news !== undefined) patch.news = result.data.news;
    if (result.data.materials !== undefined) patch.materials = result.data.materials;
    if (result.data.faqs !== undefined) patch.faqs = result.data.faqs;
    if (result.data.paymentScheme !== undefined) patch.paymentScheme = result.data.paymentScheme;
    if (result.data.paymentSchemeConfig !== undefined) {
      patch.paymentSchemeConfig = result.data.paymentSchemeConfig;
    }
    if (result.data.colors !== undefined) patch.colors = result.data.colors;
    if (result.data.storageTransparency !== undefined) {
      patch.storageTransparency = result.data.storageTransparency;
    }
    if (result.data.seoSettings !== undefined) patch.seoSettings = result.data.seoSettings;
    if (result.data.customPricing !== undefined) patch.customPricing = result.data.customPricing;

    if (Object.keys(patch).length > 0) {
      useSiteContentStore.getState().replaceFromRemote(patch);
    }
    if (Array.isArray(result.data.monthlyArchive) && !useAnalyticsStore.getState().hasServerData) {
      useAnalyticsStore.getState().replaceAnalyticsFromRemote({
        monthlyArchive: result.data.monthlyArchive,
      });
    }

    saveRemoteSyncMetadata({
      ...(result.syncVersion !== undefined ? { publicSyncVersion: result.syncVersion } : {}),
      ...(result.resourceVersions ? { publicResourceVersions: result.resourceVersions } : {}),
      publicLastCheckedAt: now,
    });
  }

  return {
    source: result.source,
    notModified: result.notModified,
    partial: result.partial,
    payload: result.data,
  };
}

export function applyAdminBootstrapPayloadToStores(data: AdminBootstrapPayload): void {
  if (Array.isArray(data.projects)) {
    useProjectsStore.getState().replaceProjectsFromRemote(data.projects);
  }
  if (Array.isArray(data.transactions) || Array.isArray(data.invoices)) {
    useFinanceStore.getState().replaceFinanceFromRemote({
      transactions: data.transactions,
      invoices: data.invoices,
    });
  }
  if (
    Array.isArray(data.quotations) ||
    Array.isArray(data.workOrders) ||
    Array.isArray(data.deliveryOrders) ||
    Array.isArray(data.agreements) ||
    Array.isArray(data.handoverCertificates) ||
    Array.isArray(data.artisanContracts)
  ) {
    useDocumentsStore.getState().replaceDocumentsFromRemote({
      quotations: data.quotations,
      workOrders: data.workOrders,
      deliveryOrders: data.deliveryOrders,
      agreements: data.agreements,
      handoverCertificates: data.handoverCertificates,
      artisanAgreements: data.artisanContracts,
    });
  }
  if (
    Array.isArray(data.marketingContacts) ||
    Array.isArray(data.marketingCampaigns) ||
    Array.isArray(data.marketingLogs)
  ) {
    useMarketingStore.getState().replaceMarketingFromRemote({
      contacts: data.marketingContacts,
      campaignItems: data.marketingCampaigns,
      campaigns: data.marketingLogs,
    });
  }
  if (data.analytics) {
    useAnalyticsStore.getState().replaceAnalyticsFromRemote(data.analytics);
  }
  if (Array.isArray(data.socialPlans) || data.paymentSchemeConfig) {
    useSiteContentStore.getState().replaceFromRemote({
      ...(Array.isArray(data.socialPlans) ? { socialPlans: data.socialPlans } : {}),
      ...(data.paymentSchemeConfig ? { paymentSchemeConfig: data.paymentSchemeConfig } : {}),
    });
  }
  if (Array.isArray(data.adminUsers) || Array.isArray(data.activityLogs)) {
    useAdminAuthStore.getState().replaceAdminUsersAndLogsFromRemote({
      adminUsers: data.adminUsers,
      activityLogs: data.activityLogs,
    });
  }
}

export async function hydrateAdminStoresFromRemoteApi(options?: {
  mine?: boolean;
  createdBy?: string;
  allowCookieSession?: boolean;
  forceFull?: boolean;
}): Promise<{ ok: boolean; notModified?: boolean; partial?: boolean; error?: string }> {
  const userId = getActiveSessionUserId() || useAdminAuthStore.getState().sessionUserId || '';
  const filterPart = options?.mine ? 'mine' : options?.createdBy?.trim() || 'all';
  const filterKey = `${userId}:${filterPart}`;
  const meta = readRemoteSyncMetadata();
  const canUseDelta =
    !options?.forceFull &&
    Boolean(userId) &&
    meta.adminSyncVersion !== null &&
    meta.adminFilterKey === filterKey &&
    meta.adminLastCheckedAt > 0;

  const result = await fetchAdminBootstrapBundle({
    ...options,
    ...(canUseDelta
      ? {
          ifVersion: meta.adminSyncVersion,
          resourceVersions: meta.adminResourceVersions,
          scopeTag: meta.adminScopeTag,
        }
      : {}),
  });

  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  const now = Date.now();
  if (result.notModified) {
    saveRemoteSyncMetadata({
      ...(result.syncVersion !== undefined ? { adminSyncVersion: result.syncVersion } : {}),
      ...(result.resourceVersions ? { adminResourceVersions: result.resourceVersions } : {}),
      ...(result.scopeTag ? { adminScopeTag: result.scopeTag } : {}),
      adminFilterKey: filterKey,
      adminLastCheckedAt: now,
    });
    return { ok: true, notModified: true };
  }

  applyAdminBootstrapPayloadToStores(result.data);
  const resolvedUserId = result.data.user?.id || userId;
  saveRemoteSyncMetadata({
    ...(result.syncVersion !== undefined ? { adminSyncVersion: result.syncVersion } : {}),
    ...(result.resourceVersions ? { adminResourceVersions: result.resourceVersions } : {}),
    ...(result.scopeTag ? { adminScopeTag: result.scopeTag } : {}),
    adminFilterKey: `${resolvedUserId}:${filterPart}`,
    adminLastCheckedAt: now,
  });

  return { ok: true, partial: result.partial };
}

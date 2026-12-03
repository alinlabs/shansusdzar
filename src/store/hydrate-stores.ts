import {
  fetchAdminBootstrapBundle,
  fetchPublicBootstrapBundle,
  resolveDataApiConfig,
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
    await syncPublicBootstrapFromRemoteApi().catch(() => {});
  }
}

export async function syncPublicBootstrapFromRemoteApi(): Promise<{
  source: 'local' | 'remote' | 'fallback-local';
  payload: PublicBootstrapPayload;
}> {
  const result = await fetchPublicBootstrapBundle();
  if (result.source === 'remote') {
    useSiteContentStore.getState().replaceFromRemote({
      business: result.data.business,
      home: result.data.home,
      about: result.data.about,
      operational: result.data.operational,
      products: result.data.products,
      portfolio: result.data.portfolio,
      news: result.data.news,
      materials: result.data.materials,
      faqs: result.data.faqs,
      paymentScheme: result.data.paymentScheme,
      paymentSchemeConfig: result.data.paymentSchemeConfig,
      colors: result.data.colors,
      storageTransparency: result.data.storageTransparency,
      seoSettings: result.data.seoSettings,
      customPricing: result.data.customPricing,
    });
    if (Array.isArray(result.data.monthlyArchive)) {
      useAnalyticsStore.getState().replaceAnalyticsFromRemote({
        monthlyArchive: result.data.monthlyArchive,
      });
    }
  }
  return {
    source: result.source,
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
}): Promise<{ ok: boolean; error?: string }> {
  const result = await fetchAdminBootstrapBundle(options);
  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  applyAdminBootstrapPayloadToStores(result.data);
  return { ok: true };
}

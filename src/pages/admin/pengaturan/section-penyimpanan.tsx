import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Database,
  HardDrive,
  Image as ImageIcon,
  Layers,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AdminActionButton } from '../../../components/admin/admin-action-buttons';
import { AdminFormSectionCard } from '../../../components/admin/admin-form';
import { Button } from '../../../components/ui/button';
import {
  STATIC_MEDIA_IMAGES_ONLY_BYTES,
  STATIC_MEDIA_INVENTORY,
  STATIC_MEDIA_TOTAL_BYTES,
  STATIC_MEDIA_TOTAL_FILES,
  buildDatabaseModuleAudits,
  clearAdminMediaCaches,
  clearServiceWorkerShellCaches,
  clearTemporarySessionCaches,
  formatStorageCapacity,
  inspectBrowserStorageAudit,
  runSmartAllBrowserCacheCleanup,
  type BrowserStorageAuditSnapshot,
} from '../../../lib/admin-storage-audit';
import { warmBrandMediaCache } from '../../../lib/media-cache';
import { DEFAULT_THEME } from '../../../lib/theme-preference';
import { useSainAiStore } from '../../../sain-ai';
import { useAdminAuthStore } from '../../../store/admin-auth-store';
import { useAdminPreferencesStore } from '../../../store/admin-preferences-store';
import { useAnalyticsStore } from '../../../store/analytics-store';
import { useCartStore } from '../../../store/cart-store';
import { useDocumentsStore } from '../../../store/documents-store';
import { useFinanceStore } from '../../../store/finance-store';
import { useMarketingStore } from '../../../store/marketing-store';
import {
  clearPersistedOrderForm,
  loadPersistedOrderForm,
} from '../../../store/order-form-cache';
import { useProjectsStore } from '../../../store/projects-store';
import { usePublicPreferencesStore } from '../../../store/public-preferences-store';
import { useSiteContentStore } from '../../../store/site-content-store';
import { useUserProfileStore } from '../../../store/user-profile-store';
import { useTheme } from '../../../components/layout/theme-provider';
import { PreferenceSwitchRow } from '../../pengaturan/components';

interface AdminSettingsSectionPenyimpananProps {
  isOwner: boolean;
  onFeedback: (feedback: { type: 'ok' | 'err'; text: string }) => void;
}

function checkHasOrderDraft(): boolean {
  const { values, coordinates } = loadPersistedOrderForm();
  return Boolean(
    values.fullName.trim() ||
      values.phone.trim() ||
      values.address.trim() ||
      values.notes.trim() ||
      coordinates
  );
}

export function AdminSettingsSectionPenyimpanan({
  isOwner,
  onFeedback,
}: AdminSettingsSectionPenyimpananProps) {
  const { setTheme } = useTheme();

  const cachePrefs = useAdminPreferencesStore((state) => state.cache);
  const setCachePreference = useAdminPreferencesStore((state) => state.setCachePreference);
  const resetAdminPreferences = useAdminPreferencesStore(
    (state) => state.resetAdminPreferences
  );

  const cartItems = useCartStore((state) => state.items);
  const clearCart = useCartStore((state) => state.clearCart);
  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  // Store snapshots used for Owner comprehensive audit
  const projects = useProjectsStore((state) => state.projects);
  const quotations = useDocumentsStore((state) => state.quotations);
  const workOrders = useDocumentsStore((state) => state.workOrders);
  const deliveryOrders = useDocumentsStore((state) => state.deliveryOrders);
  const agreements = useDocumentsStore((state) => state.agreements);
  const handoverCertificates = useDocumentsStore((state) => state.handoverCertificates);
  const artisanAgreements = useDocumentsStore((state) => state.artisanAgreements);
  const transactions = useFinanceStore((state) => state.transactions);
  const invoices = useFinanceStore((state) => state.invoices);

  const businessConfig = useSiteContentStore((state) => state.businessConfig);
  const beranda = useSiteContentStore((state) => state.beranda);
  const tentang = useSiteContentStore((state) => state.tentang);
  const operationalInfo = useSiteContentStore((state) => state.operationalInfo);
  const paymentScheme = useSiteContentStore((state) => state.paymentScheme);
  const customPricing = useSiteContentStore((state) => state.customPricing);
  const portfolioProjects = useSiteContentStore((state) => state.portfolioProjects);
  const newsArticles = useSiteContentStore((state) => state.newsArticles);
  const materials = useSiteContentStore((state) => state.materials);
  const faqs = useSiteContentStore((state) => state.faqs);
  const seoSettings = useSiteContentStore((state) => state.seoSettings);
  const socialPlans = useSiteContentStore((state) => state.socialPlans);
  const catalogOverride = useSiteContentStore((state) => state.catalogOverride);
  const loadedBaseCatalog = useSiteContentStore((state) => state.loadedBaseCatalog);
  const ensureBaseCatalogLoaded = useSiteContentStore((state) => state.ensureBaseCatalogLoaded);

  const users = useAdminAuthStore((state) => state.users);
  const activityLogs = useAdminAuthStore((state) => state.activityLogs);
  const dailyTraffic = useAnalyticsStore((state) => state.dailyTraffic);
  const monthlyArchive = useAnalyticsStore((state) => state.monthlyArchive);
  const marketingContacts = useMarketingStore((state) => state.contacts);
  const marketingCampaignItems = useMarketingStore((state) => state.campaignItems);
  const marketingCampaigns = useMarketingStore((state) => state.campaigns);

  const publicNavigation = usePublicPreferencesStore((state) => state.navigation);
  const publicLanguage = usePublicPreferencesStore((state) => state.preferredLanguage);
  const publicNotifications = usePublicPreferencesStore((state) => state.notifications);
  const adminNotifications = useAdminPreferencesStore((state) => state.notifications);
  const userProfile = useUserProfileStore((state) => state.profile);
  const sainAiFloating = useSainAiStore((state) => state.isFloatingBubbleEnabled);

  const [browserAudit, setBrowserAudit] = useState<BrowserStorageAuditSnapshot | null>(null);
  const [hasOrderDraft, setHasOrderDraft] = useState<boolean>(() => checkHasOrderDraft());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState<
    'media' | 'shell' | 'temp' | 'all' | null
  >(null);

  const refreshAudit = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const next = await inspectBrowserStorageAudit();
      setBrowserAudit(next);
      setHasOrderDraft(checkHasOrderDraft());
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (isOwner) {
      void ensureBaseCatalogLoaded();
    }
    void refreshAudit();
  }, [isOwner, ensureBaseCatalogLoaded, refreshAudit]);

  const clearTempAndCart = useCallback(() => {
    clearCart();
    clearPersistedOrderForm();
  }, [clearCart]);

  const handleClearMediaCache = async () => {
    setBusyAction('media');
    try {
      await clearAdminMediaCaches();
      await refreshAudit();
      onFeedback({
        type: 'ok',
        text: 'Cache media, gambar, dan model 3D berhasil dibersihkan.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearShellCache = async () => {
    setBusyAction('shell');
    try {
      await clearServiceWorkerShellCaches();
      await refreshAudit();
      onFeedback({
        type: 'ok',
        text: 'Cache shell aplikasi berhasil dibersihkan.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearTemporaryData = async () => {
    setBusyAction('temp');
    try {
      clearTemporarySessionCaches(clearTempAndCart);
      await refreshAudit();
      onFeedback({
        type: 'ok',
        text: 'Keranjang, draf pesanan, dan cache sesi sementara dihapus.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSmartCleanupAll = async () => {
    setBusyAction('all');
    try {
      await runSmartAllBrowserCacheCleanup(clearTempAndCart);
      if (cachePrefs.prefetchMediaPopuler) {
        warmBrandMediaCache();
      }
      await refreshAudit();
      onFeedback({
        type: 'ok',
        text: 'Semua cache peramban berhasil dibersihkan secara aman tanpa menghapus database proyek atau mengeluarkan sesi admin.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetAdminPreferences = () => {
    resetAdminPreferences();
    setTheme(DEFAULT_THEME);
    onFeedback({
      type: 'ok',
      text: 'Preferensi notifikasi, tema, dan cache admin dikembalikan ke bawaan.',
    });
  };

  const ownerDatabaseAudit = useMemo(() => {
    if (!isOwner) return null;

    const activeCatalog = catalogOverride ?? loadedBaseCatalog;
    const rows = buildDatabaseModuleAudits({
      projects,
      documents: {
        quotations,
        deliveryOrders,
        handoverCertificates,
        agreements,
        workOrders,
        artisanAgreements,
      },
      finance: {
        transactions,
        invoices,
      },
      catalogProducts: activeCatalog?.daftarProduk ?? [],
      portfolioProjects,
      newsArticles,
      materials,
      faqs,
      businessAndProfile: {
        businessConfig,
        beranda,
        tentang,
        operationalInfo,
        paymentScheme,
        customPricing,
      },
      users,
      activityLogs,
      analytics: {
        dailyTraffic,
        monthlyArchive,
      },
      marketingAndSeo: {
        contacts: marketingContacts,
        campaignItems: marketingCampaignItems,
        campaigns: marketingCampaigns,
        socialPlans: socialPlans ?? [],
        seoSettings: seoSettings ?? null,
      },
      marketingRecordCount:
        marketingContacts.length +
        marketingCampaignItems.length +
        marketingCampaigns.length +
        (socialPlans?.length ?? 0),
      preferencesAndSession: {
        publicPrefs: {
          navigation: publicNavigation,
          preferredLanguage: publicLanguage,
          notifications: publicNotifications,
        },
        adminPrefs: {
          notifications: adminNotifications,
          cache: cachePrefs,
        },
        cartItems,
        userProfile,
        sainAi: { isFloatingBubbleEnabled: sainAiFloating },
      },
    });

    const totalDbBytes = rows.reduce((sum, r) => sum + r.totalBytes, 0);
    const totalDbRecords = rows.reduce((sum, r) => sum + r.recordCount, 0);
    const totalEmbeddedImagesCount = rows.reduce((sum, r) => sum + r.embeddedImageCount, 0);
    const totalEmbeddedImagesBytes = rows.reduce((sum, r) => sum + r.embeddedImageBytes, 0);
    const totalTextJsonBytes = rows.reduce((sum, r) => sum + r.textJsonBytes, 0);
    const persistedModuleCount = rows.filter((r) => r.persistedLocally).length;

    return {
      rows,
      totalDbBytes,
      totalDbRecords,
      totalEmbeddedImagesCount,
      totalEmbeddedImagesBytes,
      totalTextJsonBytes,
      persistedModuleCount,
    };
  }, [
    isOwner,
    catalogOverride,
    loadedBaseCatalog,
    projects,
    quotations,
    deliveryOrders,
    handoverCertificates,
    agreements,
    workOrders,
    artisanAgreements,
    transactions,
    invoices,
    portfolioProjects,
    newsArticles,
    materials,
    faqs,
    businessConfig,
    beranda,
    tentang,
    operationalInfo,
    paymentScheme,
    customPricing,
    users,
    activityLogs,
    dailyTraffic,
    monthlyArchive,
    marketingContacts,
    marketingCampaignItems,
    marketingCampaigns,
    socialPlans,
    seoSettings,
    publicNavigation,
    publicLanguage,
    publicNotifications,
    adminNotifications,
    cachePrefs,
    cartItems,
    userProfile,
    sainAiFloating,
  ]);

  const mediaSummaryText = browserAudit
    ? `${browserAudit.mediaCacheEntries} aset tersimpan · Ukuran: ${formatStorageCapacity(browserAudit.mediaCacheBytes)}`
    : 'Menghitung cache media...';

  const shellSummaryText = browserAudit
    ? `${browserAudit.shellCacheEntries} berkas shell · Ukuran: ${formatStorageCapacity(browserAudit.shellCacheBytes)}`
    : 'Menghitung cache shell...';

  const tempSummaryText = [
    `${cartCount} item di keranjang`,
    hasOrderDraft ? 'Ada draf formulir' : 'Tanpa draf',
    browserAudit
      ? `Sesi: ${formatStorageCapacity(browserAudit.sessionStorageBytes)}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const totalMediaCombinedBytes =
    (ownerDatabaseAudit?.totalEmbeddedImagesBytes ?? 0) +
    (browserAudit?.mediaCacheBytes ?? 0) +
    STATIC_MEDIA_IMAGES_ONLY_BYTES;

  const totalBrowserLocalBytes =
    (ownerDatabaseAudit?.totalDbBytes ?? 0) +
    (browserAudit?.totalCacheStorageBytes ?? 0) +
    (browserAudit?.localStorageBytes ?? 0);

  return (
    <div className="space-y-5">
      <AdminFormSectionCard
        title="Penyimpanan & Cache Cerdas"
        headerAction={
          <AdminActionButton
            variant="default"
            icon={<RefreshCw className={['size-3.5', isRefreshing ? 'animate-spin' : ''].join(' ')} />}
            label="Segarkan"
            disabled={isRefreshing}
            onClick={() => void refreshAudit()}
            data-testid="admin-storage-refresh"
          />
        }
      >
        <div className="space-y-4">
          {browserAudit?.quotaUsageBytes !== null && browserAudit?.quotaTotalBytes !== null && browserAudit && (
            <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg)]/60 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--text)]">
                  Pemakaian Penyimpanan Peramban
                </span>
                <span className="text-[var(--text-muted)] tabular-nums">
                  {formatStorageCapacity(browserAudit.quotaUsageBytes)} dari{' '}
                  {formatStorageCapacity(browserAudit.quotaTotalBytes)}
                  {browserAudit.quotaPercent !== null
                    ? ` (${browserAudit.quotaPercent.toFixed(2)}%)`
                    : ''}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                  style={{
                    width: `${Math.max(2, Math.min(100, browserAudit.quotaPercent ?? 0))}%`,
                  }}
                />
              </div>
            </div>
          )}

          <div className="divide-y divide-[var(--border)]">
            <PreferenceSwitchRow
              id="admin-cache-auto-prune"
              icon={Sparkles}
              title="Pembersihan otomatis cache usang"
              description="Menyingkirkan cache shell versi lama saat pembaruan aplikasi aktif."
              checked={cachePrefs.autoPruneStaleShellCache}
              onChange={(checked) =>
                setCachePreference('autoPruneStaleShellCache', checked)
              }
            />

            <PreferenceSwitchRow
              id="admin-cache-prefetch-brand"
              icon={ImageIcon}
              title="Simpan cepat logo & aset studio"
              description="Memuat logo dan aset inti lebih cepat untuk dokumen PDF dan header admin."
              checked={cachePrefs.prefetchMediaPopuler}
              onChange={(checked) => setCachePreference('prefetchMediaPopuler', checked)}
            />
          </div>

          <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
              <div className="flex items-start gap-3 min-w-0">
                <ImageIcon
                  className="size-4 text-[var(--text-muted)] shrink-0 mt-1"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text)] leading-snug">
                    Cache Media &amp; Model 3D
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)] leading-relaxed tabular-nums">
                    {mediaSummaryText}
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busyAction !== null}
                data-testid="admin-penyimpanan-clear-media"
                onClick={() => void handleClearMediaCache()}
                className="w-full sm:w-auto gap-1.5 shrink-0"
              >
                <Trash2 className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{busyAction === 'media' ? 'Membersihkan...' : 'Bersihkan'}</span>
              </Button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
              <div className="flex items-start gap-3 min-w-0">
                <Layers
                  className="size-4 text-[var(--text-muted)] shrink-0 mt-1"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text)] leading-snug">
                    Cache Shell Aplikasi
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)] leading-relaxed tabular-nums">
                    {shellSummaryText}
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busyAction !== null}
                data-testid="admin-penyimpanan-clear-shell"
                onClick={() => void handleClearShellCache()}
                className="w-full sm:w-auto gap-1.5 shrink-0"
              >
                <Trash2 className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{busyAction === 'shell' ? 'Membersihkan...' : 'Bersihkan'}</span>
              </Button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
              <div className="flex items-start gap-3 min-w-0">
                <ShoppingBag
                  className="size-4 text-[var(--text-muted)] shrink-0 mt-1"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text)] leading-snug">
                    Keranjang &amp; Data Sesi Sementara
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)] leading-relaxed tabular-nums">
                    {tempSummaryText}
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busyAction !== null}
                data-testid="admin-penyimpanan-clear-temp"
                onClick={() => void handleClearTemporaryData()}
                className="w-full sm:w-auto gap-1.5 shrink-0"
              >
                <Trash2 className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{busyAction === 'temp' ? 'Menghapus...' : 'Hapus Data'}</span>
              </Button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
              <div className="flex items-start gap-3 min-w-0">
                <HardDrive
                  className="size-4 text-[var(--text-muted)] shrink-0 mt-1"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text)] leading-snug">
                    Bersihkan Semua Cache Peramban
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)] leading-relaxed">
                    Menghapus seluruh cache media, shell, dan data sementara secara aman tanpa menghapus data proyek, keuangan, atau akun.
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={busyAction !== null}
                data-testid="admin-penyimpanan-smart-clean-all"
                onClick={() => void handleSmartCleanupAll()}
                className="w-full sm:w-auto gap-1.5 shrink-0"
              >
                <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {busyAction === 'all' ? 'Membersihkan...' : 'Bersihkan Semua Cache'}
                </span>
              </Button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-3.5">
              <div className="flex items-start gap-3 min-w-0">
                <RotateCcw
                  className="size-4 text-[var(--text-muted)] shrink-0 mt-1"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text)] leading-snug">
                    Reset Preferensi Admin
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)] leading-relaxed">
                    Kembalikan setelan notifikasi, cache cerdas, dan tema admin ke bawaan.
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="admin-penyimpanan-reset-prefs"
                onClick={handleResetAdminPreferences}
                className="w-full sm:w-auto gap-1.5 shrink-0"
              >
                <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Reset Bawaan</span>
              </Button>
            </div>
          </div>
        </div>
      </AdminFormSectionCard>

      {isOwner && ownerDatabaseAudit && (
        <div data-testid="owner-database-audit-section" className="space-y-5">
          <AdminFormSectionCard
            title="Database Menyeluruh & Kapasitas Storage"
            headerAction={
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-[var(--radius-sm)] bg-white/15 text-white dark:bg-[#21201E]/15 dark:text-[#21201E]">
                  Khusus Owner
                </span>
                <AdminActionButton
                  variant="default"
                  icon={
                    <RefreshCw
                      className={['size-3.5', isRefreshing ? 'animate-spin' : ''].join(' ')}
                    />
                  }
                  label="Hitung Ulang"
                  disabled={isRefreshing}
                  onClick={() => void refreshAudit()}
                  data-testid="owner-audit-recalculate"
                />
              </div>
            }
          >
            <div className="space-y-5">
              <div className="rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--bg)]/50 overflow-hidden">
                <div className="admin-stat-grid-2x4">
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <p className="text-[11px] text-[var(--text-muted)]">Total Bobot Database</p>
                    <p className="text-base sm:text-lg font-bold tracking-tight text-[var(--text)] tabular-nums">
                      {formatStorageCapacity(ownerDatabaseAudit.totalDbBytes)}
                    </p>
                    <p className="text-[11px] text-[var(--text-subtle)] tabular-nums">
                      {ownerDatabaseAudit.totalDbRecords.toLocaleString('id-ID')} entri di{' '}
                      {ownerDatabaseAudit.rows.length} modul
                    </p>
                  </div>

                  <div className="p-3.5 sm:p-4 space-y-1">
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Bobot Gambar &amp; Media
                    </p>
                    <p className="text-base sm:text-lg font-bold tracking-tight text-[var(--text)] tabular-nums">
                      {formatStorageCapacity(totalMediaCombinedBytes)}
                    </p>
                    <p className="text-[11px] text-[var(--text-subtle)] tabular-nums">
                      {ownerDatabaseAudit.totalEmbeddedImagesCount} upload DB ·{' '}
                      {browserAudit?.mediaCacheEntries ?? 0} cache · 125 aset studio
                    </p>
                  </div>

                  <div className="p-3.5 sm:p-4 space-y-1">
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Total Aset Statis Studio
                    </p>
                    <p className="text-base sm:text-lg font-bold tracking-tight text-[var(--text)] tabular-nums">
                      {formatStorageCapacity(STATIC_MEDIA_TOTAL_BYTES)}
                    </p>
                    <p className="text-[11px] text-[var(--text-subtle)] tabular-nums">
                      {STATIC_MEDIA_TOTAL_FILES} berkas (gambar, video, 3D)
                    </p>
                  </div>

                  <div className="p-3.5 sm:p-4 space-y-1">
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Total Penyimpanan Lokal
                    </p>
                    <p className="text-base sm:text-lg font-bold tracking-tight text-[var(--text)] tabular-nums">
                      {formatStorageCapacity(totalBrowserLocalBytes)}
                    </p>
                    <p className="text-[11px] text-[var(--text-subtle)] tabular-nums">
                      {browserAudit?.quotaTotalBytes
                        ? `Kuota: ${formatStorageCapacity(browserAudit.quotaTotalBytes)}`
                        : `${browserAudit?.localStorageKeyCount ?? 0} kunci lokal aktif`}
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Database className="size-4 text-[var(--text-muted)]" aria-hidden="true" />
                    <h3 className="text-xs sm:text-sm font-semibold text-[var(--text)]">
                      Rincian Kapasitas Database per Modul
                    </h3>
                  </div>
                  <span className="text-[11px] text-[var(--text-subtle)] tabular-nums">
                    Teks/JSON: {formatStorageCapacity(ownerDatabaseAudit.totalTextJsonBytes)} ·
                    Gambar Tertanam:{' '}
                    {formatStorageCapacity(ownerDatabaseAudit.totalEmbeddedImagesBytes)}
                  </span>
                </div>

                <div className="md:hidden space-y-2.5">
                  {ownerDatabaseAudit.rows.map((row) => {
                    const sharePct =
                      ownerDatabaseAudit.totalDbBytes > 0
                        ? (row.totalBytes / ownerDatabaseAudit.totalDbBytes) * 100
                        : 0;
                    return (
                      <div
                        key={row.id}
                        className="p-3 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg)]/40 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[var(--text)] truncate">
                              {row.label}
                            </p>
                            <p className="text-[11px] text-[var(--text-subtle)] truncate">
                              {row.storageKey}
                            </p>
                          </div>
                          <span className="text-xs font-semibold text-[var(--text)] tabular-nums shrink-0">
                            {formatStorageCapacity(row.totalBytes)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
                          <span>
                            {row.recordCount.toLocaleString('id-ID')} {row.recordUnit}
                          </span>
                          <span>
                            {row.embeddedImageCount > 0
                              ? `${row.embeddedImageCount} gambar (${formatStorageCapacity(row.embeddedImageBytes)})`
                              : 'Tanpa gambar upload'}
                          </span>
                          <span>{sharePct.toFixed(1)}%</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block border border-[var(--border)] rounded-[var(--radius-md)] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)]/60 text-[var(--text-muted)]">
                          <th className="py-2.5 px-3.5 font-medium">Modul Database</th>
                          <th className="py-2.5 px-3.5 font-medium text-right">Jumlah Data</th>
                          <th className="py-2.5 px-3.5 font-medium text-right">Data Teks/JSON</th>
                          <th className="py-2.5 px-3.5 font-medium text-right">
                            Gambar Tertanam
                          </th>
                          <th className="py-2.5 px-3.5 font-medium text-right">Total Bobot</th>
                          <th className="py-2.5 px-3.5 font-medium text-right">Sumber</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {ownerDatabaseAudit.rows.map((row) => {
                          const sharePct =
                            ownerDatabaseAudit.totalDbBytes > 0
                              ? (row.totalBytes / ownerDatabaseAudit.totalDbBytes) * 100
                              : 0;
                          return (
                            <tr key={row.id} className="hover:bg-[var(--surface-elevated)]/60">
                              <td className="py-2.5 px-3.5">
                                <p className="font-medium text-[var(--text)]">{row.label}</p>
                                <p className="text-[11px] text-[var(--text-subtle)]">
                                  {row.storageKey}
                                </p>
                              </td>
                              <td className="py-2.5 px-3.5 text-right tabular-nums text-[var(--text)]">
                                {row.recordCount.toLocaleString('id-ID')} {row.recordUnit}
                              </td>
                              <td className="py-2.5 px-3.5 text-right tabular-nums text-[var(--text-muted)]">
                                {formatStorageCapacity(row.textJsonBytes)}
                              </td>
                              <td className="py-2.5 px-3.5 text-right tabular-nums text-[var(--text-muted)]">
                                {row.embeddedImageCount > 0
                                  ? `${row.embeddedImageCount} img · ${formatStorageCapacity(row.embeddedImageBytes)}`
                                  : '0'}
                              </td>
                              <td className="py-2.5 px-3.5 text-right tabular-nums font-semibold text-[var(--text)]">
                                {formatStorageCapacity(row.totalBytes)}{' '}
                                <span className="font-normal text-[11px] text-[var(--text-subtle)]">
                                  ({sharePct.toFixed(1)}%)
                                </span>
                              </td>
                              <td className="py-2.5 px-3.5 text-right text-[11px] text-[var(--text-muted)]">
                                {row.persistedLocally ? 'IndexedDB Lokal' : 'Bawaan'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg)]/40 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs sm:text-sm font-semibold text-[var(--text)]">
                      Aset Media &amp; Gambar Bawaan Studio
                    </h3>
                    <span className="text-xs font-semibold text-[var(--text)] tabular-nums">
                      {formatStorageCapacity(STATIC_MEDIA_TOTAL_BYTES)}
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--border)]">
                    {STATIC_MEDIA_INVENTORY.map((item) => (
                      <div
                        key={item.id}
                        className="py-2 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[var(--text)] truncate">{item.label}</p>
                          <p className="text-[11px] text-[var(--text-subtle)] tabular-nums">
                            {item.fileCount} berkas ({item.extensions})
                          </p>
                        </div>
                        <span className="font-medium text-[var(--text)] tabular-nums shrink-0">
                          {formatStorageCapacity(item.bytes)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-4 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg)]/40 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs sm:text-sm font-semibold text-[var(--text)]">
                      Cache Storage Aktif di Peramban
                    </h3>
                    <span className="text-xs font-semibold text-[var(--text)] tabular-nums">
                      {formatStorageCapacity(browserAudit?.totalCacheStorageBytes ?? 0)}
                    </span>
                  </div>

                  {browserAudit && browserAudit.cacheBuckets.length > 0 ? (
                    <div className="divide-y divide-[var(--border)]">
                      {browserAudit.cacheBuckets.map((bucket) => (
                        <div
                          key={bucket.name}
                          className="py-2 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-[var(--text)] truncate">
                              {bucket.label}
                            </p>
                            <p className="text-[11px] text-[var(--text-subtle)] truncate tabular-nums">
                              {bucket.name} · {bucket.entryCount} entri
                            </p>
                          </div>
                          <span className="font-medium text-[var(--text)] tabular-nums shrink-0">
                            {formatStorageCapacity(bucket.bytes)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--text-muted)] py-3 leading-relaxed">
                      Belum ada aset media atau shell yang tersimpan di CacheStorage peramban saat ini.
                    </p>
                  )}

                  <div className="pt-2 border-t border-[var(--border)] flex items-start gap-2 text-[11px] text-[var(--text-muted)] leading-relaxed">
                    <ShieldAlert className="size-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Gambar yang diunggah langsung lewat form admin (Base64) dihitung sebagai bagian bobot database modul terkait agar pemantauan kapasitas tetap akurat.
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </AdminFormSectionCard>
        </div>
      )}
    </div>
  );
}

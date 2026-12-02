import worker from '../../cloudflare/worker.js';
import type { AdminBootstrapPayload, PublicBootstrapPayload } from '../../src/lib/data-repository';
import { DEFAULT_PAYMENT_SCHEME_TITLE } from '../../src/lib/payment-scheme';
import { createSqliteD1Database, type D1DatabaseAdapter } from '../../src/server/sqlite-d1';
import { applyAdminBootstrapPayloadToStores } from '../../src/store/hydrate-stores';
import { useSiteContentStore } from '../../src/store/site-content-store';
import type { BusinessConfig } from '../../src/types/business';
import type {
  AdminUserAccount,
  BerandaContent,
  FaqItem,
  MaterialSpecItem,
  NewsArticleItem,
  OperationalInfo,
  PaymentSchemeConfig,
  PortfolioCaseStudy,
  StorageTransparencyItem,
  TentangContent,
} from '../../src/types/cms';
import type {
  ArtisanAgreementDocument,
  CooperationAgreementDocument,
  DeliveryOrderDocument,
  HandoverCertificateDocument,
  QuotationDocument,
  WorkOrderDocument,
} from '../../src/types/documents';
import type { FinanceTransaction, ProjectInvoice, WorkshopProject } from '../../src/types/finance';
import type { ProductCatalogDocument, ProductColorOption, ProductItem } from '../../src/types/product';

export const TEST_AUTH_SECRET = 'test-sqlite-d1-auth-secret-32-chars-minimum!';
export const TEST_OWNER_EMAIL = 'shansusdzar@gmail.com';
export const TEST_OWNER_PASSWORD = 'TestPassword#2026';

export interface SqlSeedFixtures {
  publicBootstrap: PublicBootstrapPayload;
  adminBootstrap: AdminBootstrapPayload;
  businessConfig: BusinessConfig;
  beranda: BerandaContent;
  tentang: TentangContent;
  operationalInfo: OperationalInfo;
  catalog: ProductCatalogDocument;
  products: ProductItem[];
  portfolioProjects: PortfolioCaseStudy[];
  newsArticles: NewsArticleItem[];
  materials: MaterialSpecItem[];
  faqs: FaqItem[];
  paymentScheme: PaymentSchemeConfig;
  colorPalette: ProductColorOption[];
  storageTransparency: StorageTransparencyItem[];
  projects: WorkshopProject[];
  transactions: FinanceTransaction[];
  invoices: ProjectInvoice[];
  artisanContracts: ArtisanAgreementDocument[];
  artisanAgreements: ArtisanAgreementDocument[];
  quotations: QuotationDocument[];
  workOrders: WorkOrderDocument[];
  deliveryOrders: DeliveryOrderDocument[];
  agreements: CooperationAgreementDocument[];
  handoverCertificates: HandoverCertificateDocument[];
  adminUsers: AdminUserAccount[];
}

export interface SqlWorkerSession {
  db: D1DatabaseAdapter;
  token: string;
  fetchImpl: typeof fetch;
  close: () => void;
}

export async function createSqlWorkerSession(): Promise<SqlWorkerSession> {
  const db = createSqliteD1Database({ sqlitePath: ':memory:' });
  const env = {
    DB: db,
    AUTH_SECRET: TEST_AUTH_SECRET,
    NODE_ENV: 'test',
  };

  const fetchImpl: typeof fetch = async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const normalizedUrl = rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
      ? rawUrl
      : `http://127.0.0.1:3000${rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`}`;
    const req = input instanceof Request ? input : new Request(normalizedUrl, init);
    return await worker.fetch(req, env);
  };

  const setupRes = await fetchImpl('http://127.0.0.1:3000/api/auth/setup-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: TEST_OWNER_EMAIL,
      password: TEST_OWNER_PASSWORD,
    }),
  });
  const setupJson = (await setupRes.json()) as { ok?: boolean; token?: string; error?: string };
  if (!setupRes.ok || !setupJson.ok || !setupJson.token) {
    db.close();
    throw new Error(`Gagal mengaktifkan akun seed SQLite untuk pengujian: ${setupJson.error ?? setupRes.status}`);
  }

  return {
    db,
    token: setupJson.token,
    fetchImpl,
    close: () => db.close(),
  };
}

let cachedFixturesPromise: Promise<SqlSeedFixtures> | null = null;

async function buildSqlSeedFixtures(): Promise<SqlSeedFixtures> {
  const session = await createSqlWorkerSession();
  try {
    const [pubRes, admRes] = await Promise.all([
      session.fetchImpl('http://127.0.0.1:3000/api/data/bootstrap', { method: 'GET' }),
      session.fetchImpl('http://127.0.0.1:3000/api/data/admin-bootstrap', {
        method: 'GET',
        headers: { Authorization: `Bearer ${session.token}` },
      }),
    ]);

    const pubJson = (await pubRes.json()) as { ok?: boolean; data?: PublicBootstrapPayload; error?: string };
    const admJson = (await admRes.json()) as { ok?: boolean; data?: AdminBootstrapPayload; error?: string };

    if (!pubRes.ok || !pubJson.ok || !pubJson.data) {
      throw new Error(`Gagal memuat public bootstrap dari SQLite: ${pubJson.error ?? pubRes.status}`);
    }
    if (!admRes.ok || !admJson.ok || !admJson.data) {
      throw new Error(`Gagal memuat admin bootstrap dari SQLite: ${admJson.error ?? admRes.status}`);
    }

    const pub = pubJson.data;
    const adm = admJson.data;
    const paymentScheme: PaymentSchemeConfig = pub.paymentSchemeConfig ?? adm.paymentSchemeConfig ?? {
      judul: DEFAULT_PAYMENT_SCHEME_TITLE,
      catatan: '',
      tahapan: pub.paymentScheme.map((s, index) => ({
        id: s.id ?? `tahap-${index + 1}`,
        urutan: s.urutan ?? index + 1,
        nama: s.nama ?? s.tahap,
        persentase: s.persentase,
        keterangan: s.keterangan ?? s.ketentuan,
      })),
    };

    const adminUsers: AdminUserAccount[] = (adm.adminUsers ?? []).map((u) => ({
      ...u,
      kataSandi: '',
    }));

    return {
      publicBootstrap: pub,
      adminBootstrap: adm,
      businessConfig: pub.business as BusinessConfig,
      beranda: pub.home as BerandaContent,
      tentang: pub.about as TentangContent,
      operationalInfo: pub.operational as OperationalInfo,
      catalog: pub.products,
      products: pub.products.daftarProduk,
      portfolioProjects: pub.portfolio,
      newsArticles: pub.news,
      materials: pub.materials,
      faqs: pub.faqs,
      paymentScheme,
      colorPalette: pub.colors.daftarWarna,
      storageTransparency: pub.storageTransparency,
      projects: adm.projects ?? [],
      transactions: adm.transactions ?? [],
      invoices: adm.invoices ?? [],
      artisanContracts: adm.artisanContracts ?? [],
      artisanAgreements: adm.artisanContracts ?? [],
      quotations: adm.quotations ?? [],
      workOrders: adm.workOrders ?? [],
      deliveryOrders: adm.deliveryOrders ?? [],
      agreements: adm.agreements ?? [],
      handoverCertificates: adm.handoverCertificates ?? [],
      adminUsers,
    };
  } finally {
    session.close();
  }
}

export async function loadSqlSeedFixtures(): Promise<SqlSeedFixtures> {
  if (!cachedFixturesPromise) {
    cachedFixturesPromise = buildSqlSeedFixtures();
  }
  const snapshot = await cachedFixturesPromise;
  return structuredClone(snapshot);
}

export async function hydrateStoresFromSqlSeed(): Promise<SqlSeedFixtures> {
  const fixtures = await loadSqlSeedFixtures();
  const { publicBootstrap, adminBootstrap } = fixtures;

  useSiteContentStore.getState().replaceFromRemote({
    business: publicBootstrap.business,
    home: publicBootstrap.home,
    about: publicBootstrap.about,
    operational: publicBootstrap.operational,
    products: publicBootstrap.products,
    portfolio: publicBootstrap.portfolio,
    news: publicBootstrap.news,
    materials: publicBootstrap.materials,
    faqs: publicBootstrap.faqs,
    paymentScheme: publicBootstrap.paymentScheme,
    paymentSchemeConfig: publicBootstrap.paymentSchemeConfig,
    colors: publicBootstrap.colors,
    storageTransparency: publicBootstrap.storageTransparency,
    seoSettings: publicBootstrap.seoSettings,
    customPricing: publicBootstrap.customPricing,
  });

  applyAdminBootstrapPayloadToStores(adminBootstrap);
  return fixtures;
}

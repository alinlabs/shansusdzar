import type {
  DailyTrafficMetric,
  MonthlyVisitArchive,
  VisitRouteCategory,
} from '../types/analytics';
import type { BusinessConfig } from '../types/business';
import type {
  AdminActivityLogItem,
  AdminUserAccount,
  BerandaContent,
  CustomInteriorPricingConfig,
  FaqItem,
  MaterialSpecItem,
  NewsArticleItem,
  OperationalInfo,
  PaymentSchemeConfig,
  PortfolioCaseStudy,
  SeoSettingsConfig,
  SocialMediaPlanItem,
  StorageTransparencyItem,
  TentangContent,
} from '../types/cms';
import type {
  ArtisanAgreementDocument,
  CooperationAgreementDocument,
  DeliveryOrderDocument,
  HandoverCertificateDocument,
  QuotationDocument,
  WorkOrderDocument,
} from '../types/documents';
import type { FinanceTransaction, ProjectInvoice, WorkshopProject } from '../types/finance';
import type {
  MarketingCampaign,
  MarketingCampaignLog,
  MarketingContact,
} from '../types/marketing';
import type { ProductCatalogDocument, ProductColorOption } from '../types/product';
import {
  clearWorkerAuthTokenCookie,
  readWorkerAuthTokenCookie,
  saveWorkerAuthTokenCookie,
} from './admin-auth-cookie';
import {
  CLOUDFLARE_WORKER_ORIGIN,
  getDataRouteDescriptor,
  getResourceSqlTables,
  type CrudDataResourceKey,
} from './data-sources';
import { getRuntimeHostname } from './site-url';

export type DataApiMode = 'local' | 'remote';

export const DEFAULT_REMOTE_DATA_API_BASE = `${CLOUDFLARE_WORKER_ORIGIN}/api/data`;

export interface DataApiConfig {
  mode: DataApiMode;
  baseUrl: string;
}

export interface DataQueryOptions {
  mine?: boolean;
  createdBy?: string;
  status?: string;
  projectId?: string;
  kategori?: string;
  segmen?: string;
}

export interface DataFetchResult<T> {
  source: 'local' | 'remote' | 'fallback-local';
  data: T;
  error?: string;
}

export interface DataMutationResult<T = unknown> {
  ok: boolean;
  source: 'local' | 'remote';
  status: number;
  data?: T;
  deletedId?: string;
  error?: string;
}

export interface PublicColorPalettePayload {
  versiSkema: number;
  diperbaruiPada: string;
  catatan: string;
  daftarWarna: ProductColorOption[];
}

export interface PublicPaymentSchemeStageSummary {
  id?: string;
  urutan?: number;
  nama?: string;
  tahap: string;
  persentase: number;
  ketentuan: string;
  keterangan?: string;
}

export interface PublicBootstrapPayload {
  schemaVersion: number;
  generatedAt: string;
  business: Partial<BusinessConfig>;
  home: Partial<BerandaContent>;
  about: Partial<TentangContent>;
  operational: Partial<OperationalInfo>;
  products: ProductCatalogDocument;
  portfolio: PortfolioCaseStudy[];
  news: NewsArticleItem[];
  materials: MaterialSpecItem[];
  faqs: FaqItem[];
  paymentScheme: PublicPaymentSchemeStageSummary[];
  paymentSchemeConfig?: PaymentSchemeConfig;
  colors: PublicColorPalettePayload;
  storageTransparency: StorageTransparencyItem[];
  monthlyArchive?: MonthlyVisitArchive[];
  analyticsMeta?: {
    metaRute?: Record<VisitRouteCategory, { label: string; jalur: string; variabelWarna: string }>;
  };
  seoSettings?: SeoSettingsConfig;
  customPricing?: CustomInteriorPricingConfig;
}

export type RemoteAuthUserSummary = Omit<AdminUserAccount, 'kataSandi'> & {
  hasPasswordConfigured?: boolean;
};

export interface AdminBootstrapPayload {
  schemaVersion: number;
  generatedAt: string;
  user: RemoteAuthUserSummary;
  paymentSchemeConfig?: PaymentSchemeConfig;
  projects?: WorkshopProject[];
  transactions?: FinanceTransaction[];
  invoices?: ProjectInvoice[];
  quotations?: QuotationDocument[];
  workOrders?: WorkOrderDocument[];
  deliveryOrders?: DeliveryOrderDocument[];
  agreements?: CooperationAgreementDocument[];
  handoverCertificates?: HandoverCertificateDocument[];
  artisanContracts?: ArtisanAgreementDocument[];
  analytics?: {
    dailyTraffic: DailyTrafficMetric[];
    monthlyArchive: MonthlyVisitArchive[];
  };
  socialPlans?: SocialMediaPlanItem[];
  marketingContacts?: MarketingContact[];
  marketingCampaigns?: MarketingCampaign[];
  marketingLogs?: MarketingCampaignLog[];
  adminUsers?: RemoteAuthUserSummary[];
  activityLogs?: AdminActivityLogItem[];
}

export type RemoteAuthResult =
  | {
      ok: true;
      token: string;
      user: RemoteAuthUserSummary;
    }
  | {
      ok: false;
      status: number;
      error: string;
      requiresPasswordSetup?: boolean;
    };

// Strictly in-memory session state (never written to localStorage/sessionStorage).
let remoteAuthTokenMemory: string | null = null;
let remoteCookieSessionActive = false;
let activeSessionUserIdMemory: string | null = null;

export function setRemoteAuthToken(token: string | null): void {
  const clean = typeof token === 'string' ? token.trim() : '';
  remoteAuthTokenMemory = clean || null;
  if (clean) {
    saveWorkerAuthTokenCookie(clean);
  } else {
    clearWorkerAuthTokenCookie();
  }
}

export function getRemoteAuthToken(): string | null {
  if (remoteAuthTokenMemory) {
    return remoteAuthTokenMemory;
  }
  const fromCookie = readWorkerAuthTokenCookie();
  if (fromCookie) {
    remoteAuthTokenMemory = fromCookie;
    return fromCookie;
  }
  return null;
}

export function setRemoteCookieSessionActive(active: boolean): void {
  remoteCookieSessionActive = Boolean(active);
}

export function isRemoteSessionActive(): boolean {
  return Boolean(getRemoteAuthToken()) || remoteCookieSessionActive;
}

export function clearRemoteAuthToken(): void {
  remoteAuthTokenMemory = null;
  remoteCookieSessionActive = false;
  clearWorkerAuthTokenCookie();
}

export function setActiveSessionUserId(userId: string | null): void {
  const clean = typeof userId === 'string' ? userId.trim() : '';
  activeSessionUserIdMemory = clean || null;
}

export function getActiveSessionUserId(): string | null {
  return activeSessionUserIdMemory;
}

function readEnvValue(key: string): string {
  const importMetaEnv =
    typeof import.meta !== 'undefined' &&
    typeof (import.meta as { env?: Record<string, unknown> }).env === 'object'
      ? (import.meta as { env?: Record<string, unknown> }).env
      : undefined;
  const fromVite = importMetaEnv?.[key];
  if (typeof fromVite === 'string' && fromVite.trim().length > 0) {
    return fromVite.trim();
  }
  if (typeof process !== 'undefined' && process.env && typeof process.env[key] === 'string') {
    return process.env[key]!.trim();
  }
  return '';
}

export function isLocalDevelopmentHostname(hostnameOverride?: string | null): boolean {
  const host = getRuntimeHostname(hostnameOverride);
  if (!host) return true;
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.localhost') ||
    host.endsWith('.run.app')
  );
}

export function getDefaultDataApiBase(hostnameOverride?: string | null): string {
  return isLocalDevelopmentHostname(hostnameOverride)
    ? '/api/data'
    : DEFAULT_REMOTE_DATA_API_BASE;
}

export function normalizeDataApiBaseUrl(
  rawBase?: string | null,
  fallbackBase = getDefaultDataApiBase()
): string {
  const trimmed = (rawBase ?? '').trim();
  if (!trimmed) return fallbackBase;
  return trimmed.replace(/\/+$/, '') || fallbackBase;
}

export function resolveRemoteApiRootUrl(
  dataApiBaseUrl?: string,
  hostnameOverride?: string | null
): string {
  const fallback = getDefaultDataApiBase(hostnameOverride);
  const normalized = normalizeDataApiBaseUrl(dataApiBaseUrl, fallback);
  if (normalized.endsWith('/api/data')) {
    return normalized.slice(0, -'/data'.length);
  }
  if (normalized.endsWith('/data')) {
    return normalized.slice(0, -'/data'.length);
  }
  return normalized.endsWith('/api') ? normalized : `${normalized}/api`;
}

export function resolveDataApiConfig(
  override?: Partial<DataApiConfig>,
  hostnameOverride?: string | null
): DataApiConfig {
  const rawMode = (override?.mode ?? readEnvValue('VITE_DATA_API_MODE')).toLowerCase();
  const mode: DataApiMode = rawMode === 'local' ? 'local' : 'remote';
  const defaultBase = getDefaultDataApiBase(hostnameOverride);
  const baseUrl = normalizeDataApiBaseUrl(
    override?.baseUrl ?? readEnvValue('VITE_DATA_API_BASE'),
    defaultBase
  );
  return { mode, baseUrl };
}

export function logSqlTableLoadSuccess(tables: readonly string[]): void {
  const seen = new Set<string>();
  for (const rawTable of tables) {
    const tableName = rawTable.trim();
    if (!tableName || seen.has(tableName)) continue;
    seen.add(tableName);
    console.info(`Berhasil Load Data ${tableName}`);
  }
}

export function logSqlTableLoadFailure(tables: readonly string[], reason?: unknown): void {
  const seen = new Set<string>();
  for (const rawTable of tables) {
    const tableName = rawTable.trim();
    if (!tableName || seen.has(tableName)) continue;
    seen.add(tableName);
    if (reason !== undefined && reason !== null && String(reason).trim()) {
      console.error(`Gagal Mengambil Data ${tableName}`, reason);
    } else {
      console.error(`Gagal Mengambil Data ${tableName}`);
    }
  }
}

export function buildCloudflareWorkerFallbackUrl(requestUrl: string): string | null {
  const trimmed = requestUrl.trim();
  if (!trimmed) return null;
  if (trimmed === '/api' || trimmed.startsWith('/api/') || trimmed.startsWith('/api?')) {
    return `${CLOUDFLARE_WORKER_ORIGIN}${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    const workerOrigin = new URL(CLOUDFLARE_WORKER_ORIGIN).origin;
    if (
      parsed.origin !== workerOrigin &&
      (parsed.pathname === '/api' || parsed.pathname.startsWith('/api/'))
    ) {
      return `${workerOrigin}${parsed.pathname}${parsed.search}`;
    }
  } catch {
    // Ignore non-URL relative strings outside /api
  }
  return null;
}

function isHtmlContentType(response: Response): boolean {
  const contentType = (response.headers?.get('content-type') || '').toLowerCase();
  return contentType.includes('text/html');
}

async function executeFetchWithWorkerFallback(
  url: string,
  init: RequestInit,
  customFetchImpl?: typeof fetch
): Promise<Response> {
  const fetchFn = customFetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('Fetch API tidak tersedia pada lingkungan ini.');
  }

  const hasBrowserOrigin =
    typeof window !== 'undefined' &&
    typeof window.location?.origin === 'string' &&
    /^https?:\/\//i.test(window.location.origin);
  const canFallback = !customFetchImpl && hasBrowserOrigin;
  const workerFallbackUrl = canFallback ? buildCloudflareWorkerFallbackUrl(url) : null;

  try {
    const primaryResponse = await fetchFn(url, init);
    if (
      workerFallbackUrl &&
      (primaryResponse.status === 404 || isHtmlContentType(primaryResponse))
    ) {
      return await fetchFn(workerFallbackUrl, init);
    }
    return primaryResponse;
  } catch (err) {
    if (workerFallbackUrl && (!init.signal || !init.signal.aborted)) {
      return await fetchFn(workerFallbackUrl, init);
    }
    throw err;
  }
}

function appendQueryOptions(basePath: string, query?: DataQueryOptions): string {
  if (!query) return basePath;
  const params = new URLSearchParams();
  if (query.mine) params.set('mine', '1');
  if (query.createdBy?.trim()) params.set('createdBy', query.createdBy.trim());
  if (query.status?.trim()) params.set('status', query.status.trim());
  if (query.projectId?.trim()) params.set('projectId', query.projectId.trim());
  if (query.kategori?.trim()) params.set('kategori', query.kategori.trim());
  if (query.segmen?.trim()) params.set('segmen', query.segmen.trim());
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function buildDataResourceUrl(
  resource: CrudDataResourceKey | 'bootstrap' | 'admin-bootstrap',
  baseUrl?: string,
  itemId?: string,
  query?: DataQueryOptions
): string {
  const cleanBase = normalizeDataApiBaseUrl(baseUrl);
  const basePath = `${cleanBase}/${encodeURIComponent(resource)}`;
  const fullPath =
    !itemId || !itemId.trim() ? basePath : `${basePath}/${encodeURIComponent(itemId.trim())}`;
  return appendQueryOptions(fullPath, query);
}

export function createEmptyPublicBootstrapPayload(): PublicBootstrapPayload {
  return {
    schemaVersion: 6,
    generatedAt: '',
    business: {},
    home: {},
    about: {},
    operational: {},
    products: {
      versiSkema: 6,
      katalogContoh: false,
      catatan: '',
      diperbaruiPada: '',
      daftarProduk: [],
    },
    portfolio: [],
    news: [],
    materials: [],
    faqs: [],
    paymentScheme: [],
    colors: {
      versiSkema: 1,
      diperbaruiPada: '',
      catatan: '',
      daftarWarna: [],
    },
    storageTransparency: [],
  };
}

export const buildLocalPublicBootstrapPayload = createEmptyPublicBootstrapPayload;

async function fetchJsonWithTimeout(
  url: string,
  options: {
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    headers?: Record<string, string>;
  } = {}
): Promise<unknown> {
  const timeoutMs = options.timeoutMs ?? 6000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await executeFetchWithWorkerFallback(
      url,
      {
        method: 'GET',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          ...(options.headers ?? {}),
        },
        signal: controller.signal,
      },
      options.fetchImpl
    );
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    if (isHtmlContentType(response)) {
      throw new Error('Respons server berupa HTML, bukan JSON dari Worker SQL.');
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchDataResource<T>(params: {
  resource: CrudDataResourceKey;
  localFallback: () => T;
  itemId?: string;
  query?: DataQueryOptions;
  configOverride?: Partial<DataApiConfig>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  authorizationToken?: string;
}): Promise<DataFetchResult<T>> {
  const config = resolveDataApiConfig(params.configOverride);
  if (config.mode !== 'remote') {
    return {
      source: 'local',
      data: params.localFallback(),
    };
  }

  const sqlTables = getResourceSqlTables(params.resource);
  const token = params.authorizationToken ?? getRemoteAuthToken() ?? undefined;
  const descriptor = getDataRouteDescriptor(params.resource);
  if (descriptor?.containsSensitiveCredentials && !token && !isRemoteSessionActive()) {
    const errMessage = 'Endpoint kredensial admin memerlukan token sesi autentikasi.';
    logSqlTableLoadFailure(sqlTables, errMessage);
    return {
      source: 'fallback-local',
      data: params.localFallback(),
      error: errMessage,
    };
  }

  const url = buildDataResourceUrl(params.resource, config.baseUrl, params.itemId, params.query);
  try {
    const raw = await fetchJsonWithTimeout(url, {
      timeoutMs: params.timeoutMs,
      fetchImpl: params.fetchImpl,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });

    if (
      typeof raw === 'object' &&
      raw !== null &&
      !Array.isArray(raw) &&
      (raw as { ok?: boolean }).ok === true &&
      'data' in raw
    ) {
      logSqlTableLoadSuccess(sqlTables);
      return {
        source: 'remote',
        data: (raw as { data: T }).data,
      };
    }

    const invalidErr = 'Payload API data tidak memiliki properti data yang valid.';
    logSqlTableLoadFailure(sqlTables, invalidErr);
    return {
      source: 'fallback-local',
      data: params.localFallback(),
      error: invalidErr,
    };
  } catch (err) {
    const errMessage = err instanceof Error ? err.message : 'Gagal menghubungi API data.';
    logSqlTableLoadFailure(sqlTables, errMessage);
    return {
      source: 'fallback-local',
      data: params.localFallback(),
      error: errMessage,
    };
  }
}

export const fetchRuntimeDataResource = fetchDataResource;

export async function fetchPublicBootstrapBundle(options?: {
  configOverride?: Partial<DataApiConfig>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<DataFetchResult<PublicBootstrapPayload>> {
  const config = resolveDataApiConfig(options?.configOverride);
  if (config.mode !== 'remote') {
    return {
      source: 'local',
      data: createEmptyPublicBootstrapPayload(),
    };
  }

  const sqlTables = getResourceSqlTables('bootstrap');
  const url = buildDataResourceUrl('bootstrap', config.baseUrl);
  try {
    const raw = await fetchJsonWithTimeout(url, {
      timeoutMs: options?.timeoutMs,
      fetchImpl: options?.fetchImpl,
    });
    if (
      typeof raw === 'object' &&
      raw !== null &&
      !Array.isArray(raw) &&
      (raw as { ok?: boolean }).ok === true &&
      typeof (raw as { data?: unknown }).data === 'object' &&
      (raw as { data?: unknown }).data !== null
    ) {
      logSqlTableLoadSuccess(sqlTables);
      return {
        source: 'remote',
        data: (raw as { data: PublicBootstrapPayload }).data,
      };
    }

    const invalidErr = 'Struktur bootstrap API tidak valid.';
    logSqlTableLoadFailure(sqlTables, invalidErr);
    return {
      source: 'fallback-local',
      data: createEmptyPublicBootstrapPayload(),
      error: invalidErr,
    };
  } catch (err) {
    const errMessage = err instanceof Error ? err.message : 'Bootstrap API gagal diakses.';
    logSqlTableLoadFailure(sqlTables, errMessage);
    return {
      source: 'fallback-local',
      data: createEmptyPublicBootstrapPayload(),
      error: errMessage,
    };
  }
}

export async function fetchAdminBootstrapBundle(options?: {
  mine?: boolean;
  createdBy?: string;
  configOverride?: Partial<DataApiConfig>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  authorizationToken?: string;
  allowCookieSession?: boolean;
}): Promise<{ ok: true; data: AdminBootstrapPayload } | { ok: false; status: number; error: string }> {
  const config = resolveDataApiConfig(options?.configOverride);
  if (config.mode !== 'remote') {
    return { ok: false, status: 0, error: 'Mode API lokal aktif.' };
  }
  const sqlTables = getResourceSqlTables('admin-bootstrap');
  const token = options?.authorizationToken ?? getRemoteAuthToken() ?? '';
  const allowCookieSession = options?.allowCookieSession ?? remoteCookieSessionActive;
  if (!token && !allowCookieSession) {
    const errMessage = 'Token sesi admin belum tersedia.';
    logSqlTableLoadFailure(sqlTables, errMessage);
    return { ok: false, status: 401, error: errMessage };
  }

  const url = buildDataResourceUrl('admin-bootstrap', config.baseUrl, undefined, {
    mine: options?.mine,
    createdBy: options?.createdBy,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 6000);
  try {
    const response = await executeFetchWithWorkerFallback(
      url,
      {
        method: 'GET',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: controller.signal,
      },
      options?.fetchImpl
    );
    const raw = isHtmlContentType(response)
      ? null
      : ((await response.json().catch(() => null)) as Record<string, unknown> | null);
    if (!response.ok || raw?.ok !== true || !raw.data || typeof raw.data !== 'object') {
      if (response.status === 401 && !options?.authorizationToken) {
        clearRemoteAuthToken();
        setActiveSessionUserId(null);
      }
      const errMessage =
        typeof raw?.error === 'string' && raw.error.trim()
          ? raw.error.trim()
          : `HTTP ${response.status}`;
      logSqlTableLoadFailure(sqlTables, errMessage);
      return {
        ok: false,
        status: response.status,
        error: errMessage,
      };
    }
    logSqlTableLoadSuccess(sqlTables);
    return { ok: true, data: raw.data as AdminBootstrapPayload };
  } catch (err) {
    const errMessage =
      err instanceof Error ? err.message : 'Gagal mengambil data bootstrap admin.';
    logSqlTableLoadFailure(sqlTables, errMessage);
    return {
      ok: false,
      status: 0,
      error: errMessage,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function mutateDataResource<T>(params: {
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  resource: CrudDataResourceKey;
  itemId?: string;
  payload?: unknown;
  configOverride?: Partial<DataApiConfig>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  authorizationToken?: string;
}): Promise<DataMutationResult<T>> {
  const config = resolveDataApiConfig(params.configOverride);
  if (config.mode !== 'remote') {
    return {
      ok: true,
      source: 'local',
      status: 200,
      ...(params.payload !== undefined ? { data: params.payload as T } : {}),
      ...(params.itemId ? { deletedId: params.itemId } : {}),
    };
  }

  const token = params.authorizationToken ?? getRemoteAuthToken() ?? undefined;
  const url = buildDataResourceUrl(params.resource, config.baseUrl, params.itemId);

  const timeoutMs = params.timeoutMs ?? 6000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Requested-With': 'fetch',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    let body: string | undefined;
    if (params.payload !== undefined && params.method !== 'DELETE') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(params.payload);
    }

    const response = await executeFetchWithWorkerFallback(
      url,
      {
        method: params.method,
        credentials: 'include',
        headers,
        body,
        signal: controller.signal,
      },
      params.fetchImpl
    );

    const raw = isHtmlContentType(response)
      ? null
      : ((await response.json().catch(() => null)) as Record<string, unknown> | null);
    if (!response.ok || raw?.ok === false) {
      return {
        ok: false,
        source: 'remote',
        status: response.status,
        error:
          typeof raw?.error === 'string' && raw.error.trim()
            ? raw.error.trim()
            : `HTTP ${response.status}`,
      };
    }

    return {
      ok: true,
      source: 'remote',
      status: response.status,
      data: (raw?.item ?? raw?.data) as T | undefined,
      ...(typeof raw?.deletedId === 'string' ? { deletedId: raw.deletedId } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      source: 'remote',
      status: 0,
      error: err instanceof Error ? err.message : 'Gagal mengirim mutasi ke API Worker.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function createDataResource<T>(params: {
  resource: CrudDataResourceKey;
  payload: unknown;
  configOverride?: Partial<DataApiConfig>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  authorizationToken?: string;
}): Promise<DataMutationResult<T>> {
  return mutateDataResource<T>({ ...params, method: 'POST' });
}

export async function updateDataResource<T>(params: {
  resource: CrudDataResourceKey;
  itemId?: string;
  payload: unknown;
  configOverride?: Partial<DataApiConfig>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  authorizationToken?: string;
}): Promise<DataMutationResult<T>> {
  return mutateDataResource<T>({ ...params, method: 'PUT' });
}

export async function patchDataResource<T>(params: {
  resource: CrudDataResourceKey;
  itemId?: string;
  payload: unknown;
  configOverride?: Partial<DataApiConfig>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  authorizationToken?: string;
}): Promise<DataMutationResult<T>> {
  return mutateDataResource<T>({ ...params, method: 'PATCH' });
}

export async function deleteDataResource(params: {
  resource: CrudDataResourceKey;
  itemId: string;
  configOverride?: Partial<DataApiConfig>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  authorizationToken?: string;
}): Promise<DataMutationResult<void>> {
  return mutateDataResource<void>({ ...params, method: 'DELETE' });
}

export function queueRemoteSync(
  task: () => Promise<unknown>,
  options: { requireAuth?: boolean } = {}
): void {
  const config = resolveDataApiConfig();
  if (config.mode !== 'remote') return;
  if (options.requireAuth !== false && !isRemoteSessionActive()) return;
  void Promise.resolve()
    .then(task)
    .catch(() => {
      // Non-blocking background sync to Worker API; local IndexedDB cache remains responsive.
    });
}

async function postRemoteAuthJson(
  path: string,
  payload: Record<string, unknown>,
  options?: {
    configOverride?: Partial<DataApiConfig>;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    authorizationToken?: string;
  }
): Promise<{ status: number; raw: Record<string, unknown> | null }> {
  const config = resolveDataApiConfig(options?.configOverride);
  const rootUrl = resolveRemoteApiRootUrl(config.baseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 6000);
  try {
    const token = options?.authorizationToken ?? getRemoteAuthToken() ?? undefined;
    const response = await executeFetchWithWorkerFallback(
      `${rootUrl}${path}`,
      {
        method: 'POST',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      },
      options?.fetchImpl
    );
    const raw = isHtmlContentType(response)
      ? null
      : ((await response.json().catch(() => null)) as Record<string, unknown> | null);
    return { status: response.status, raw };
  } finally {
    clearTimeout(timer);
  }
}

export async function loginWithRemoteApi(
  email: string,
  password: string,
  options?: {
    configOverride?: Partial<DataApiConfig>;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  }
): Promise<RemoteAuthResult> {
  try {
    const { status, raw } = await postRemoteAuthJson('/auth/login', { email, password }, options);
    if (
      status >= 200 &&
      status < 300 &&
      raw?.ok === true &&
      typeof raw.token === 'string' &&
      raw.user &&
      typeof raw.user === 'object'
    ) {
      setRemoteAuthToken(raw.token);
      setRemoteCookieSessionActive(true);
      const user = raw.user as RemoteAuthUserSummary;
      setActiveSessionUserId(user.id);
      return { ok: true, token: raw.token, user };
    }
    return {
      ok: false,
      status,
      error:
        typeof raw?.error === 'string' && raw.error.trim()
          ? raw.error.trim()
          : `HTTP ${status}`,
      requiresPasswordSetup: raw?.requiresPasswordSetup === true,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Gagal menghubungi layanan autentikasi Worker.',
    };
  }
}

export async function setupRemotePassword(
  email: string,
  password: string,
  options?: {
    configOverride?: Partial<DataApiConfig>;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  }
): Promise<RemoteAuthResult> {
  try {
    const { status, raw } = await postRemoteAuthJson(
      '/auth/setup-password',
      { email, password },
      options
    );
    if (
      status >= 200 &&
      status < 300 &&
      raw?.ok === true &&
      typeof raw.token === 'string' &&
      raw.user &&
      typeof raw.user === 'object'
    ) {
      setRemoteAuthToken(raw.token);
      setRemoteCookieSessionActive(true);
      const user = raw.user as RemoteAuthUserSummary;
      setActiveSessionUserId(user.id);
      return { ok: true, token: raw.token, user };
    }
    return {
      ok: false,
      status,
      error:
        typeof raw?.error === 'string' && raw.error.trim()
          ? raw.error.trim()
          : `HTTP ${status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Gagal mengaktifkan kata sandi Worker.',
    };
  }
}

export async function changeRemotePassword(
  currentPassword: string,
  newPassword: string,
  options?: {
    configOverride?: Partial<DataApiConfig>;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    authorizationToken?: string;
  }
): Promise<{ ok: boolean; status: number; error?: string }> {
  try {
    const { status, raw } = await postRemoteAuthJson(
      '/auth/change-password',
      { currentPassword, newPassword },
      options
    );
    if (status >= 200 && status < 300 && raw?.ok === true) {
      return { ok: true, status };
    }
    return {
      ok: false,
      status,
      error:
        typeof raw?.error === 'string' && raw.error.trim()
          ? raw.error.trim()
          : `HTTP ${status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Gagal mengubah kata sandi Worker.',
    };
  }
}

export async function fetchRemoteCurrentUser(options?: {
  configOverride?: Partial<DataApiConfig>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  authorizationToken?: string;
  allowCookieSession?: boolean;
}): Promise<
  | { ok: true; status: number; user: RemoteAuthUserSummary }
  | { ok: false; status?: number; error: string }
> {
  const config = resolveDataApiConfig(options?.configOverride);
  const token = options?.authorizationToken ?? getRemoteAuthToken() ?? '';
  const allowCookieSession = options?.allowCookieSession ?? remoteCookieSessionActive;
  if (!token && !allowCookieSession) {
    return { ok: false, status: 401, error: 'Token sesi belum tersedia.' };
  }
  const rootUrl = resolveRemoteApiRootUrl(config.baseUrl);
  try {
    const raw = await fetchJsonWithTimeout(`${rootUrl}/auth/me`, {
      timeoutMs: options?.timeoutMs,
      fetchImpl: options?.fetchImpl,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (
      typeof raw === 'object' &&
      raw !== null &&
      (raw as { ok?: boolean }).ok === true &&
      typeof (raw as { user?: unknown }).user === 'object' &&
      (raw as { user?: unknown }).user !== null
    ) {
      const user = (raw as { user: RemoteAuthUserSummary }).user;
      if (!options?.authorizationToken) {
        setRemoteCookieSessionActive(true);
        setActiveSessionUserId(user.id);
      }
      return { ok: true, status: 200, user };
    }
    return { ok: false, status: 401, error: 'Respons /auth/me tidak valid.' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memverifikasi sesi Worker.';
    if (/HTTP 401/.test(msg) && !options?.authorizationToken) {
      clearRemoteAuthToken();
      setActiveSessionUserId(null);
    }
    return {
      ok: false,
      status: /HTTP 401/.test(msg) ? 401 : undefined,
      error: msg,
    };
  }
}

export async function logoutRemoteApi(options?: {
  configOverride?: Partial<DataApiConfig>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  clearRemoteAuthToken();
  setActiveSessionUserId(null);
  const config = resolveDataApiConfig(options?.configOverride);
  if (config.mode !== 'remote') return;
  try {
    await postRemoteAuthJson('/auth/logout', {}, options);
  } catch {
    // Ignore logout transport issues after local session state has been cleared.
  }
}

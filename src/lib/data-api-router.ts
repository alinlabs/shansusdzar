import {
  createEmptyPublicBootstrapPayload,
  type PublicBootstrapPayload,
} from './data-repository';
import {
  D1_SCHEMA_VERSION,
  DATA_ROUTE_MANIFEST,
  getDataRouteDescriptor,
  listPublicDataRoutes,
  type DataResourceKey,
} from './data-sources';
import { getProductSlug, slugifyProduct } from './product-catalog';

export interface PortableApiResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

const PRIVATE_CACHE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

const PUBLIC_CACHE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
};

export function redactAdminUserRecord<T extends Record<string, unknown>>(
  record: T
): Omit<T, 'kataSandi' | 'password_hash'> & { hasPasswordConfigured: boolean } {
  const { kataSandi, password_hash: passwordHash, ...rest } = record;
  return {
    ...rest,
    hasPasswordConfigured:
      Boolean(typeof kataSandi === 'string' && kataSandi.trim()) ||
      Boolean(typeof passwordHash === 'string' && passwordHash.trim()),
  };
}

function getPublicResourceData(
  resource: DataResourceKey,
  bootstrap: PublicBootstrapPayload
): unknown {
  switch (resource) {
    case 'products':
      return bootstrap.products;
    case 'portfolio':
      return bootstrap.portfolio;
    case 'news':
      return bootstrap.news;
    case 'materials':
      return bootstrap.materials;
    case 'faqs':
      return bootstrap.faqs;
    case 'payment-scheme':
      return bootstrap.paymentSchemeConfig ?? { tahapan: bootstrap.paymentScheme };
    case 'colors':
      return bootstrap.colors;
    case 'business':
      return {
        profilUsaha: bootstrap.business,
        beranda: bootstrap.home,
        tentang: bootstrap.about,
        operasional: bootstrap.operational,
      };
    case 'storage-transparency':
      return bootstrap.storageTransparency;
    default:
      return null;
  }
}

function safeDecodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function findPublicResourceItem(
  resource: DataResourceKey,
  rawLookupKey: string,
  bootstrap: PublicBootstrapPayload
): unknown | null {
  const target = safeDecodeSegment(rawLookupKey).trim().toLowerCase();
  if (!target) return null;

  switch (resource) {
    case 'products': {
      const products = bootstrap.products?.daftarProduk ?? [];
      return (
        products.find(
          (item) =>
            item.id.toLowerCase() === target || getProductSlug(item).toLowerCase() === target
        ) ?? null
      );
    }
    case 'portfolio':
      return (
        bootstrap.portfolio.find(
          (item) =>
            item.id.toLowerCase() === target || slugifyProduct(item.judul).toLowerCase() === target
        ) ?? null
      );
    case 'news':
      return (
        bootstrap.news.find(
          (item) =>
            item.id.toLowerCase() === target || slugifyProduct(item.judul).toLowerCase() === target
        ) ?? null
      );
    case 'materials':
      return bootstrap.materials.find((item) => item.id.toLowerCase() === target) ?? null;
    case 'faqs':
      return bootstrap.faqs.find((item) => item.id.toLowerCase() === target) ?? null;
    case 'payment-scheme': {
      const stages = bootstrap.paymentSchemeConfig?.tahapan ?? bootstrap.paymentScheme;
      return (
        stages.find(
          (item) =>
            ('id' in item && typeof item.id === 'string' && item.id.toLowerCase() === target) ||
            ('tahap' in item && typeof item.tahap === 'string' && item.tahap.toLowerCase() === target)
        ) ?? null
      );
    }
    case 'colors':
      return (
        bootstrap.colors?.daftarWarna.find((item) => item.id.toLowerCase() === target) ?? null
      );
    case 'storage-transparency':
      return (
        bootstrap.storageTransparency.find(
          (item) => item.namaKunci.toLowerCase() === target
        ) ?? null
      );
    default:
      return null;
  }
}

export function resolveDataApiRoute(params: {
  method: string;
  pathname: string;
  bootstrap?: PublicBootstrapPayload;
}): PortableApiResponse {
  const method = params.method.toUpperCase();
  const cleanPath = params.pathname.replace(/\/+$/, '') || '/';
  const bootstrap = params.bootstrap ?? createEmptyPublicBootstrapPayload();

  if (cleanPath === '/api/health') {
    if (method !== 'GET' && method !== 'HEAD') {
      return {
        status: 405,
        headers: PRIVATE_CACHE_HEADERS,
        body: { ok: false, error: 'Metode HTTP tidak diizinkan untuk /api/health.' },
      };
    }
    return {
      status: 200,
      headers: PRIVATE_CACHE_HEADERS,
      body: {
        ok: true,
        service: 'shansusdzar-api',
        dataMode: 'sqlite-d1',
        sqlTarget: 'cloudflare-d1',
        sqlSchemaVersion: D1_SCHEMA_VERSION,
        datasetCount: DATA_ROUTE_MANIFEST.length,
      },
    };
  }

  if (cleanPath !== '/api/data' && !cleanPath.startsWith('/api/data/')) {
    return {
      status: 404,
      headers: PRIVATE_CACHE_HEADERS,
      body: { ok: false, error: 'Endpoint API tidak ditemukan.' },
    };
  }

  if (method !== 'GET' && method !== 'HEAD') {
    return {
      status: 405,
      headers: PRIVATE_CACHE_HEADERS,
      body: {
        ok: false,
        error: 'Operasi tulis API data memerlukan koneksi SQL D1 / SQLite aktif.',
      },
    };
  }

  const subPath = cleanPath.slice('/api/data'.length).replace(/^\/+/, '');
  if (!subPath) {
    return {
      status: 200,
      headers: PUBLIC_CACHE_HEADERS,
      body: {
        ok: true,
        sqlSchemaVersion: D1_SCHEMA_VERSION,
        bootstrapEndpoint: '/api/data/bootstrap',
        resources: listPublicDataRoutes().map((entry) => ({
          resource: entry.resource,
          endpoint: entry.endpoint,
          sqlTables: entry.sqlTables,
          visibility: entry.visibility,
        })),
      },
    };
  }

  const segments = subPath.split('/').filter(Boolean);
  const resourceSegment = segments[0]?.toLowerCase() ?? '';

  if (resourceSegment === 'bootstrap' && segments.length === 1) {
    return {
      status: 200,
      headers: PUBLIC_CACHE_HEADERS,
      body: {
        ok: true,
        data: bootstrap,
      },
    };
  }

  const descriptor = getDataRouteDescriptor(resourceSegment);
  if (!descriptor) {
    return {
      status: 404,
      headers: PRIVATE_CACHE_HEADERS,
      body: { ok: false, error: 'Resource data tidak ditemukan.' },
    };
  }

  if (descriptor.visibility === 'private' || descriptor.containsSensitiveCredentials) {
    return {
      status: 403,
      headers: PRIVATE_CACHE_HEADERS,
      body: {
        ok: false,
        error: 'Akses endpoint internal memerlukan sesi admin terautentikasi.',
      },
    };
  }

  if (segments.length === 1) {
    const data = getPublicResourceData(descriptor.resource, bootstrap);
    return {
      status: 200,
      headers: PUBLIC_CACHE_HEADERS,
      body: {
        ok: true,
        resource: descriptor.resource,
        sqlTables: descriptor.sqlTables,
        data,
      },
    };
  }

  if (segments.length === 2) {
    const item = findPublicResourceItem(descriptor.resource, segments[1], bootstrap);
    if (!item) {
      return {
        status: 404,
        headers: PRIVATE_CACHE_HEADERS,
        body: { ok: false, error: 'Entri data tidak ditemukan.' },
      };
    }
    return {
      status: 200,
      headers: PUBLIC_CACHE_HEADERS,
      body: {
        ok: true,
        resource: descriptor.resource,
        item,
      },
    };
  }

  return {
    status: 404,
    headers: PRIVATE_CACHE_HEADERS,
    body: { ok: false, error: 'Rute resource data tidak valid.' },
  };
}

export async function handleCloudflareWorkerDataRequest(
  request: Request,
  bootstrap?: PublicBootstrapPayload
): Promise<Response> {
  const url = new URL(request.url);
  const result = resolveDataApiRoute({
    method: request.method,
    pathname: url.pathname,
    bootstrap,
  });

  if (request.method.toUpperCase() === 'HEAD') {
    return new Response(null, {
      status: result.status,
      headers: result.headers,
    });
  }

  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: result.headers,
  });
}

import type { AdminUserAccount } from '../types/cms';
import {
  isAdminSubdomainHost,
  isCustomProductionDomainHost,
  resolveAdminRoutePath,
  stripAdminRoutePrefix,
} from './site-url';

export interface ParsedAdminBypassParams {
  hasBypass: boolean;
  page: string;
  cleanedSearch: string;
}

export type AdminBypassAttemptResult =
  | { active: false }
  | { active: true; ok: true; user: AdminUserAccount; cleanTargetPath: string }
  | { active: true; ok: false; message: string; cleanTargetPath: string };

/**
 * Developer-only bypass toggle for local dev/preview hosts.
 * Custom production domains (admin.shansusdzar.com / shansusdzar.com) always fail closed.
 */
export const DEV_ADMIN_BYPASS_ENABLED = true;

const ADMIN_BYPASS_PAGE_ALIASES: Record<string, string> = {
  '': '/',
  admin: '/',
  dashboard: '/',
  beranda: '/',
  login: '/',
  proyek: '/proyek',
  project: '/proyek',
  projects: '/proyek',
  keuangan: '/keuangan',
  finance: '/keuangan',
  kas: '/keuangan',
  'buku-kas': '/keuangan',
  produk: '/produk',
  product: '/produk',
  products: '/produk',
  katalog: '/produk',
  portofolio: '/portofolio',
  portfolio: '/portofolio',
  informasi: '/informasi/berita',
  berita: '/informasi/berita',
  artikel: '/informasi/berita',
  news: '/informasi/berita',
  material: '/informasi/material',
  materials: '/informasi/material',
  faq: '/informasi/faq',
  tentang: '/tentang',
  profil: '/tentang',
  'profil-usaha': '/tentang',
  usaha: '/tentang',
  akses: '/akses',
  pengguna: '/akses',
  user: '/akses',
  users: '/akses',
  akun: '/akses',
  pengaturan: '/pengaturan',
  settings: '/pengaturan',
  penyimpanan: '/pengaturan',
  cache: '/pengaturan',
  notifikasi: '/pengaturan',
  marketing: '/marketing/database',
  database: '/marketing/database',
  campaign: '/marketing/campaign',
  'content-plan': '/marketing/content-plan',
  sosmed: '/marketing/content-plan',
  seo: '/seo',
};

function decodeQuerySegment(raw: string): string {
  if (!raw) return '';
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' '));
  } catch {
    return raw;
  }
}

function isTruthyBypassValue(rawValue: string | null): boolean {
  if (!DEV_ADMIN_BYPASS_ENABLED) return false;
  if (rawValue === null) return true;
  const normalized = rawValue.trim().toLowerCase();
  return (
    normalized === 'dev' ||
    normalized === 'true' ||
    normalized === '1' ||
    normalized === 'yes'
  );
}

export function resolveAdminBypassTargetPathname(
  rawPage: string,
  currentPathname = '/admin',
  hostnameOverride?: string | null
): string {
  const formatRoute = (subpath: string) => resolveAdminRoutePath(subpath, hostnameOverride);
  const isSubdomain = isAdminSubdomainHost(hostnameOverride);
  const strippedCurrent = stripAdminRoutePrefix(currentPathname).replace(/\/+$/, '') || '/';
  const rawCurrentTrimmed = currentPathname.replace(/\/+$/, '') || '/';
  const isNonAdminSingleHost =
    !isSubdomain && rawCurrentTrimmed !== '/admin' && !rawCurrentTrimmed.startsWith('/admin/');
  const defaultPathname =
    strippedCurrent === '/login' || strippedCurrent === '/auth' || isNonAdminSingleHost
      ? formatRoute('/')
      : formatRoute(strippedCurrent);

  const trimmedPage = rawPage.trim();
  if (!trimmedPage) {
    return defaultPathname;
  }

  if (
    trimmedPage.includes('\\') ||
    trimmedPage.includes('..') ||
    trimmedPage.includes('//') ||
    /^[a-z]+:/i.test(trimmedPage)
  ) {
    return formatRoute('/');
  }

  const pathPart = trimmedPage.split(/[?#]/)[0] ?? '';
  let stripped = pathPart.replace(/^\/+|\/+$/g, '');

  if (stripped.toLowerCase() === 'admin') {
    return formatRoute('/');
  }
  if (stripped.toLowerCase().startsWith('admin/')) {
    stripped = stripped.slice('admin/'.length).replace(/^\/+|\/+$/g, '');
  }

  if (!stripped) {
    return formatRoute('/');
  }

  const lower = stripped.toLowerCase();
  if (lower in ADMIN_BYPASS_PAGE_ALIASES) {
    return formatRoute(ADMIN_BYPASS_PAGE_ALIASES[lower]);
  }

  const [firstSegment, ...restSegments] = stripped.split('/').filter(Boolean);
  if (!firstSegment) {
    return formatRoute('/');
  }

  const firstLower = firstSegment.toLowerCase();
  if (firstLower === 'berita' || firstLower === 'artikel') {
    return formatRoute(`/informasi/berita/${restSegments.join('/')}`.replace(/\/+$/, ''));
  }
  if (firstLower === 'material') {
    return formatRoute(`/informasi/material/${restSegments.join('/')}`.replace(/\/+$/, ''));
  }
  if (firstLower === 'faq') {
    return formatRoute(`/informasi/faq/${restSegments.join('/')}`.replace(/\/+$/, ''));
  }
  if (firstLower === 'katalog') {
    return formatRoute(`/produk/${restSegments.join('/')}`.replace(/\/+$/, ''));
  }

  const candidate = `/${[firstSegment, ...restSegments].join('/')}`.replace(/\/+$/, '');
  if (candidate === '/login' || candidate === '/auth') {
    return formatRoute('/');
  }
  return formatRoute(candidate);
}

export function resolveBypassOwnerAccount(
  users: readonly AdminUserAccount[]
): AdminUserAccount | null {
  return users.find((u) => u.isOwner) ?? users[0] ?? null;
}

export function parseAdminBypassParams(search: string): ParsedAdminBypassParams {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  if (!raw) {
    return { hasBypass: false, page: '', cleanedSearch: '' };
  }

  const segments = raw.split('&').filter((segment) => segment.length > 0);
  const nonBypassSegments: string[] = [];
  const otherSegmentsWithoutPage: string[] = [];

  let hasBypass = false;
  let page = '';

  for (const segment of segments) {
    const eqIndex = segment.indexOf('=');
    const rawKey = eqIndex === -1 ? segment : segment.slice(0, eqIndex);
    const key = decodeQuerySegment(rawKey).trim().toLowerCase();

    if (key === 'bypass') {
      const rawValue = eqIndex === -1 ? null : decodeQuerySegment(segment.slice(eqIndex + 1));
      if (isTruthyBypassValue(rawValue)) {
        hasBypass = true;
      }
      continue;
    }

    if (key === 'page') {
      if (!page && eqIndex !== -1) {
        page = decodeQuerySegment(segment.slice(eqIndex + 1)).trim();
      }
      nonBypassSegments.push(segment);
      continue;
    }

    nonBypassSegments.push(segment);
    otherSegmentsWithoutPage.push(segment);
  }

  if (!hasBypass) {
    return {
      hasBypass: false,
      page: '',
      cleanedSearch: nonBypassSegments.length > 0 ? `?${nonBypassSegments.join('&')}` : '',
    };
  }

  return {
    hasBypass: true,
    page,
    cleanedSearch:
      otherSegmentsWithoutPage.length > 0 ? `?${otherSegmentsWithoutPage.join('&')}` : '',
  };
}

export function stripBypassParamsFromPath(
  fullPath: string,
  hostnameOverride?: string | null
): string {
  const hashIndex = fullPath.indexOf('#');
  const hash = hashIndex === -1 ? '' : fullPath.slice(hashIndex);
  const beforeHash = hashIndex === -1 ? fullPath : fullPath.slice(0, hashIndex);
  const queryIndex = beforeHash.indexOf('?');
  if (queryIndex === -1) return fullPath;

  const pathname = beforeHash.slice(0, queryIndex) || resolveAdminRoutePath('/', hostnameOverride);
  const search = beforeHash.slice(queryIndex);
  const parsed = parseAdminBypassParams(search);
  if (!parsed.hasBypass) return fullPath;

  const targetPathname = resolveAdminBypassTargetPathname(parsed.page, pathname, hostnameOverride);
  return `${targetPathname}${parsed.cleanedSearch}${hash}`;
}

export function evaluateAdminBypassAttempt(
  users: readonly AdminUserAccount[],
  location: { pathname: string; search?: string; hash?: string },
  hostnameOverride?: string | null
): AdminBypassAttemptResult {
  if (isCustomProductionDomainHost(hostnameOverride)) {
    return { active: false };
  }

  const search = location.search ?? '';
  const hash = location.hash ?? '';
  const parsed = parseAdminBypassParams(search);

  if (!parsed.hasBypass) {
    return { active: false };
  }

  const targetPathname = resolveAdminBypassTargetPathname(
    parsed.page,
    location.pathname,
    hostnameOverride
  );
  const cleanTargetPath = `${targetPathname}${parsed.cleanedSearch}${hash}`;
  const ownerUser = resolveBypassOwnerAccount(users);

  if (!ownerUser) {
    return {
      active: true,
      ok: false,
      message: 'Akun pengelola tidak tersedia untuk akses bypass.',
      cleanTargetPath,
    };
  }

  return {
    active: true,
    ok: true,
    user: ownerUser,
    cleanTargetPath,
  };
}

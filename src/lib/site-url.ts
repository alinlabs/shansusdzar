export const PUBLIC_SITE_ORIGIN = 'https://shansusdzar.com';
export const ADMIN_SITE_ORIGIN = 'https://admin.shansusdzar.com';
const FALLBACK_SITE_ORIGIN = PUBLIC_SITE_ORIGIN;

export function normalizeSiteOrigin(raw?: string | null): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    return FALLBACK_SITE_ORIGIN;
  }
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return FALLBACK_SITE_ORIGIN;
  }
}

export const DEFAULT_SITE_ORIGIN: string = FALLBACK_SITE_ORIGIN;

export function getRuntimeHostname(hostnameOverride?: string | null): string {
  if (typeof hostnameOverride === 'string') {
    return hostnameOverride.trim().toLowerCase();
  }
  if (typeof window !== 'undefined' && window.location?.hostname) {
    return window.location.hostname.trim().toLowerCase();
  }
  return '';
}

export function isAdminSubdomainHost(hostnameOverride?: string | null): boolean {
  const host = getRuntimeHostname(hostnameOverride);
  if (!host) return false;
  return host === 'admin.shansusdzar.com' || host.startsWith('admin.shansusdzar.');
}

export function isPublicCustomDomainHost(hostnameOverride?: string | null): boolean {
  const host = getRuntimeHostname(hostnameOverride);
  if (!host) return false;
  return host === 'shansusdzar.com' || host === 'www.shansusdzar.com';
}

export function isCustomProductionDomainHost(hostnameOverride?: string | null): boolean {
  return isAdminSubdomainHost(hostnameOverride) || isPublicCustomDomainHost(hostnameOverride);
}

export function isExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

export function resolveAdminPanelHref(
  adminPath = '/admin/login',
  hostnameOverride?: string | null
): string {
  const normalizedPath = adminPath.startsWith('/') ? adminPath : `/${adminPath}`;
  if (isPublicCustomDomainHost(hostnameOverride)) {
    if (normalizedPath === '/admin' || normalizedPath === '/admin/') {
      return `${ADMIN_SITE_ORIGIN}/`;
    }
    if (normalizedPath === '/admin/login') {
      return `${ADMIN_SITE_ORIGIN}/login`;
    }
    return `${ADMIN_SITE_ORIGIN}${normalizedPath}`;
  }
  return normalizedPath;
}

export function resolvePublicHomeHref(
  publicPath = '/',
  hostnameOverride?: string | null
): string {
  const normalizedPath = publicPath.startsWith('/') ? publicPath : `/${publicPath}`;
  if (isAdminSubdomainHost(hostnameOverride)) {
    return `${PUBLIC_SITE_ORIGIN}${normalizedPath}`;
  }
  return normalizedPath;
}

export function getRuntimeSiteOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return normalizeSiteOrigin(window.location.origin);
  }
  return DEFAULT_SITE_ORIGIN;
}

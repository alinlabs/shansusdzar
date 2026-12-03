export const PUBLIC_SITE_ORIGIN = 'https://shansusdzar.com';
export const ADMIN_SITE_ORIGIN = 'https://admin.shansusdzar.com';
export const LOGIN_SITE_ORIGIN = 'https://login.shansusdzar.com';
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

export function isLoginSubdomainHost(hostnameOverride?: string | null): boolean {
  const host = getRuntimeHostname(hostnameOverride);
  if (!host) return false;
  return host === 'login.shansusdzar.com' || host.startsWith('login.shansusdzar.');
}

export function isPublicCustomDomainHost(hostnameOverride?: string | null): boolean {
  const host = getRuntimeHostname(hostnameOverride);
  if (!host) return false;
  return host === 'shansusdzar.com' || host === 'www.shansusdzar.com';
}

export function isCustomProductionDomainHost(hostnameOverride?: string | null): boolean {
  return (
    isAdminSubdomainHost(hostnameOverride) ||
    isLoginSubdomainHost(hostnameOverride) ||
    isPublicCustomDomainHost(hostnameOverride)
  );
}

export function isExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

export function resolveAdminLoginHref(hostnameOverride?: string | null): string {
  if (isLoginSubdomainHost(hostnameOverride)) {
    return '/';
  }
  if (isPublicCustomDomainHost(hostnameOverride) || isAdminSubdomainHost(hostnameOverride)) {
    return `${LOGIN_SITE_ORIGIN}/`;
  }
  return '/admin/login';
}

export function resolveAdminPostLoginHref(
  targetPath = '/admin',
  hostnameOverride?: string | null
): string {
  const normalizedPath = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
  if (isLoginSubdomainHost(hostnameOverride)) {
    if (normalizedPath === '/admin' || normalizedPath === '/admin/') {
      return `${ADMIN_SITE_ORIGIN}/`;
    }
    return `${ADMIN_SITE_ORIGIN}${normalizedPath}`;
  }
  return normalizedPath;
}

export function resolveAdminPanelHref(
  adminPath = '/admin/login',
  hostnameOverride?: string | null
): string {
  const normalizedPath = adminPath.startsWith('/') ? adminPath : `/${adminPath}`;
  if (
    isPublicCustomDomainHost(hostnameOverride) ||
    isAdminSubdomainHost(hostnameOverride) ||
    isLoginSubdomainHost(hostnameOverride)
  ) {
    if (normalizedPath === '/admin/login' || normalizedPath === '/login') {
      return `${LOGIN_SITE_ORIGIN}/`;
    }
    if (normalizedPath === '/admin' || normalizedPath === '/admin/') {
      return `${ADMIN_SITE_ORIGIN}/`;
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
  if (isAdminSubdomainHost(hostnameOverride) || isLoginSubdomainHost(hostnameOverride)) {
    return `${PUBLIC_SITE_ORIGIN}${normalizedPath}`;
  }
  return normalizedPath;
}

export function resolveSubdomainRouteRedirect(
  pathname: string,
  search = '',
  hash = '',
  hostnameOverride?: string | null
): string | null {
  if (!isCustomProductionDomainHost(hostnameOverride)) {
    return null;
  }

  const rawPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const cleanPath = rawPath.replace(/\/+$/, '') || '/';
  const suffix = `${search || ''}${hash || ''}`;

  if (isLoginSubdomainHost(hostnameOverride)) {
    if (
      cleanPath.startsWith('/admin') &&
      cleanPath !== '/admin/login' &&
      cleanPath !== '/admin/auth'
    ) {
      return `${resolveAdminPostLoginHref(cleanPath, hostnameOverride)}${suffix}`;
    }
    return null;
  }

  if (isAdminSubdomainHost(hostnameOverride)) {
    if (cleanPath === '/auth' || cleanPath === '/admin/auth') {
      return `${LOGIN_SITE_ORIGIN}/auth${suffix}`;
    }
    if (cleanPath === '/login' || cleanPath === '/admin/login') {
      return `${LOGIN_SITE_ORIGIN}/${suffix}`;
    }
    return null;
  }

  if (isPublicCustomDomainHost(hostnameOverride)) {
    if (cleanPath === '/auth' || cleanPath === '/admin/auth') {
      return `${LOGIN_SITE_ORIGIN}/auth${suffix}`;
    }
    if (cleanPath === '/login' || cleanPath === '/admin/login') {
      return `${LOGIN_SITE_ORIGIN}/${suffix}`;
    }
    if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) {
      return `${resolveAdminPanelHref(cleanPath, hostnameOverride)}${suffix}`;
    }
  }

  return null;
}

export function getRuntimeSiteOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return normalizeSiteOrigin(window.location.origin);
  }
  return DEFAULT_SITE_ORIGIN;
}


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

export function stripAdminRoutePrefix(rawPath = '/'): string {
  const trimmed = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!trimmed) return '/';
  const match = trimmed.match(/^([^?#]*)(.*)$/);
  const pathRaw = match?.[1] ?? '/';
  const suffix = match?.[2] ?? '';
  const leading = pathRaw.startsWith('/') ? pathRaw : `/${pathRaw}`;
  const cleanPath = leading.replace(/\/+$/, '') || '/';
  let stripped = cleanPath;
  if (cleanPath === '/admin') {
    stripped = '/';
  } else if (cleanPath.startsWith('/admin/')) {
    stripped = cleanPath.slice('/admin'.length) || '/';
  }
  return `${stripped}${suffix}`;
}

function isUnsafeRelativeTarget(rawPath: string): boolean {
  const trimmed = rawPath.trim();
  return (
    !trimmed ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
  );
}

export function getAdminBasePath(hostnameOverride?: string | null): '' | '/admin' {
  return isAdminSubdomainHost(hostnameOverride) ? '' : '/admin';
}

export function resolveAdminRoutePath(
  adminPath = '/',
  hostnameOverride?: string | null
): string {
  const isSubdomain = isAdminSubdomainHost(hostnameOverride);
  if (typeof adminPath !== 'string' || isUnsafeRelativeTarget(adminPath)) {
    return isSubdomain ? '/' : '/admin';
  }
  const stripped = stripAdminRoutePrefix(adminPath);
  if (isSubdomain) {
    return stripped;
  }
  if (stripped === '/') {
    return '/admin';
  }
  if (stripped.startsWith('/?') || stripped.startsWith('/#')) {
    return `/admin${stripped.slice(1)}`;
  }
  return `/admin${stripped}`;
}

export function resolveAdminLoginHref(hostnameOverride?: string | null): string {
  if (isAdminSubdomainHost(hostnameOverride)) {
    return '/login';
  }
  if (isPublicCustomDomainHost(hostnameOverride) || isLoginSubdomainHost(hostnameOverride)) {
    return `${ADMIN_SITE_ORIGIN}/login`;
  }
  return '/admin/login';
}

export function resolveAdminPostLoginHref(
  targetPath = '/',
  hostnameOverride?: string | null
): string {
  const safeInput =
    typeof targetPath === 'string' && !isUnsafeRelativeTarget(targetPath)
      ? stripAdminRoutePrefix(targetPath)
      : '/';
  const cleanOnly = safeInput.split(/[?#]/)[0] ?? '/';
  const normalizedTarget =
    cleanOnly === '/login' || cleanOnly === '/auth' ? '/' : safeInput;

  if (isLoginSubdomainHost(hostnameOverride) || isPublicCustomDomainHost(hostnameOverride)) {
    return `${ADMIN_SITE_ORIGIN}${normalizedTarget}`;
  }
  if (isAdminSubdomainHost(hostnameOverride)) {
    return normalizedTarget;
  }
  return resolveAdminRoutePath(normalizedTarget, hostnameOverride);
}

export function resolveAdminPanelHref(
  adminPath = '/login',
  hostnameOverride?: string | null
): string {
  const safePath =
    typeof adminPath === 'string' && !isUnsafeRelativeTarget(adminPath)
      ? stripAdminRoutePrefix(adminPath)
      : '/login';
  if (
    isPublicCustomDomainHost(hostnameOverride) ||
    isAdminSubdomainHost(hostnameOverride) ||
    isLoginSubdomainHost(hostnameOverride)
  ) {
    return `${ADMIN_SITE_ORIGIN}${safePath}`;
  }
  return resolveAdminRoutePath(safePath, hostnameOverride);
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
    if (cleanPath === '/auth' || cleanPath === '/admin/auth') {
      return `${ADMIN_SITE_ORIGIN}/auth${suffix}`;
    }
    if (cleanPath === '/' || cleanPath === '/login' || cleanPath === '/admin/login') {
      return `${ADMIN_SITE_ORIGIN}/login${suffix}`;
    }
    return `${ADMIN_SITE_ORIGIN}${stripAdminRoutePrefix(cleanPath)}${suffix}`;
  }

  if (isAdminSubdomainHost(hostnameOverride)) {
    if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) {
      return `${stripAdminRoutePrefix(cleanPath)}${suffix}`;
    }
    return null;
  }

  if (isPublicCustomDomainHost(hostnameOverride)) {
    if (cleanPath === '/login' || cleanPath === '/admin/login') {
      return `${ADMIN_SITE_ORIGIN}/login${suffix}`;
    }
    if (cleanPath === '/auth' || cleanPath === '/admin/auth') {
      return `${ADMIN_SITE_ORIGIN}/auth${suffix}`;
    }
    if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) {
      return `${ADMIN_SITE_ORIGIN}${stripAdminRoutePrefix(cleanPath)}${suffix}`;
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

export function getCanonicalSiteOrigin(configuredOrigin?: string | null): string {
  const trimmed = typeof configuredOrigin === 'string' ? configuredOrigin.trim() : '';
  if (trimmed) {
    return normalizeSiteOrigin(trimmed);
  }
  return DEFAULT_SITE_ORIGIN;
}

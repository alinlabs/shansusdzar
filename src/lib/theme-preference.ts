export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'shansusdzar-theme-v2';
export const DEFAULT_THEME: ThemeMode = 'light';

export function resolveInitialTheme(storedValue?: string | null): ThemeMode {
  if (storedValue === 'dark') {
    return 'dark';
  }
  return DEFAULT_THEME;
}

export function parseThemeModeParam(rawValue?: string | null): ThemeMode | null {
  if (typeof rawValue !== 'string') return null;
  const normalized = rawValue.trim().toLowerCase();
  if (normalized === 'light' || normalized === 'dark') {
    return normalized;
  }
  return null;
}

export interface ThemeUrlDirective {
  mode: ThemeMode | null;
  redirectTo: string | null;
}

function normalizeRoutePathname(pathname: string): string {
  const trimmed = pathname.trim();
  if (!trimmed || trimmed === '/') return '/';
  return trimmed.replace(/\/+$/, '') || '/';
}

function sanitizeInternalRedirectTarget(rawTarget: string | null): string | null {
  if (!rawTarget) return null;
  const trimmed = rawTarget.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return null;
  }
  try {
    const parsed = new URL(trimmed, 'https://local.invalid');
    if (parsed.origin !== 'https://local.invalid') {
      return null;
    }
    const cleanPath = normalizeRoutePathname(parsed.pathname);
    if (cleanPath === '/set') {
      return null;
    }
    parsed.searchParams.delete('mode');
    const search = parsed.searchParams.toString();
    return `${cleanPath}${search ? `?${search}` : ''}${parsed.hash || ''}`;
  } catch {
    return null;
  }
}

export function resolveThemeUrlDirective(input: {
  pathname: string;
  search: string;
  hash?: string;
}): ThemeUrlDirective {
  const normalizedPath = normalizeRoutePathname(input.pathname);
  const params = new URLSearchParams(input.search);
  const mode = parseThemeModeParam(params.get('mode'));
  const hash = input.hash ?? '';

  if (normalizedPath === '/set') {
    const targetOverride =
      sanitizeInternalRedirectTarget(params.get('to')) ??
      sanitizeInternalRedirectTarget(params.get('redirect')) ??
      sanitizeInternalRedirectTarget(params.get('next'));
    return {
      mode,
      redirectTo: targetOverride ?? `/${hash}`,
    };
  }

  if (mode !== null) {
    params.delete('mode');
    const nextSearch = params.toString();
    return {
      mode,
      redirectTo: `${normalizedPath}${nextSearch ? `?${nextSearch}` : ''}${hash}`,
    };
  }

  return {
    mode: null,
    redirectTo: null,
  };
}

export interface ThemeMetaConfig {
  colorScheme: ThemeMode;
  themeColor: string;
  appleStatusBarStyle: 'default' | 'black';
}

export function resolveThemeMetaConfig(theme: ThemeMode): ThemeMetaConfig {
  if (theme === 'light') {
    return {
      colorScheme: 'light',
      themeColor: '#fafafa',
      appleStatusBarStyle: 'default',
    };
  }
  return {
    colorScheme: 'dark',
    themeColor: '#171716',
    appleStatusBarStyle: 'black',
  };
}

export function shouldTriggerDeployReload(options: {
  hadController: boolean;
  isReloading: boolean;
  lastReloadAt: number | null;
  now: number;
  cooldownMs?: number;
}): boolean {
  const {
    hadController,
    isReloading,
    lastReloadAt,
    now,
    cooldownMs = 10_000,
  } = options;

  if (!hadController || isReloading) {
    return false;
  }

  if (typeof lastReloadAt === 'number' && Number.isFinite(lastReloadAt)) {
    if (now - lastReloadAt < cooldownMs) {
      return false;
    }
  }

  return true;
}

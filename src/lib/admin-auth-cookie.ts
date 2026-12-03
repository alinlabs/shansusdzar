import { getRuntimeHostname } from './site-url';

export const ADMIN_CREDENTIAL_COOKIE_NAME = 'sdi_admin_credentials';
export const ADMIN_SESSION_COOKIE_NAME = 'sdi_admin_session';
export const WORKER_AUTH_TOKEN_COOKIE_NAME = 'sdi_worker_token';
export const ADMIN_OTP_RECORDS_COOKIE_NAME = 'sdi_admin_otp_records';
export const ADMIN_EMAIL_VERIFY_TOKEN_COOKIE_NAME = 'sdi_admin_verify_token';
export const ADMIN_OTP_THROTTLE_COOKIE_NAME = 'sdi_admin_otp_throttle';
export const ADMIN_OTP_THROTTLE_STORAGE_KEY = 'sdi-admin-otp-throttle-v1';
export const ADMIN_OTP_VALIDITY_DAYS = 30;
export const ADMIN_CREDENTIAL_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 90;
export const ADMIN_SESSION_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
export const WORKER_AUTH_TOKEN_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24;
export const ADMIN_EMAIL_VERIFY_TOKEN_MAX_AGE_SECONDS = 60 * 3;
export const ADMIN_OTP_THROTTLE_COOKIE_MAX_AGE_SECONDS = 60 * 30;
export const ADMIN_AUTH_TOKEN_PATTERN = /^[A-Za-z0-9]{12}$/;
export const ADMIN_OTP_PIN_PATTERN = /^\d{4}$/;

export interface SavedAdminCredentials {
  email: string;
  password: string;
  lastLoginAt?: string;
}

export interface PendingEmailVerificationTokenCookie {
  token: string;
  otpCode?: string;
  userId: string;
  email: string;
  purpose: 'login' | 'forgot-password';
  createdAt: number;
  expiresAt: number;
  targetPath?: string;
}

export interface AdminOtpThrottleEmailEntry {
  sendTimestamps: number[];
  failedVerifyAttempts: number;
  cooldownUntil: number;
  lockedUntil: number;
}

export interface AdminOtpThrottleState {
  globalSendTimestamps: number[];
  byEmail: Record<string, AdminOtpThrottleEmailEntry>;
}

export function resolveAdminCookieDomain(hostnameOverride?: string | null): string | undefined {
  const host = getRuntimeHostname(hostnameOverride);
  if (!host) return undefined;
  if (host === 'shansusdzar.com' || host.endsWith('.shansusdzar.com')) {
    return '.shansusdzar.com';
  }
  return undefined;
}

function readRawCookieSegment(cookieHeader: string, cookieName: string): string | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const segments = cookieHeader.split(';');
  const prefix = `${cookieName}=`;

  for (const segment of segments) {
    const trimmed = segment.trim();
    if (!trimmed.startsWith(prefix)) continue;
    const rawValue = trimmed.slice(prefix.length);
    return rawValue || null;
  }
  return null;
}

export function serializeAdminCredentialCookieValue(credentials: SavedAdminCredentials): string {
  const payload: SavedAdminCredentials = {
    email: credentials.email.trim().toLowerCase(),
    password: credentials.password,
  };
  if (typeof credentials.lastLoginAt === 'string' && credentials.lastLoginAt.trim()) {
    payload.lastLoginAt = credentials.lastLoginAt.trim();
  }
  return encodeURIComponent(JSON.stringify(payload));
}

export function parseAdminCredentialCookieHeader(
  cookieHeader: string,
  cookieName = ADMIN_CREDENTIAL_COOKIE_NAME
): SavedAdminCredentials | null {
  const rawValue = readRawCookieSegment(cookieHeader, cookieName);
  if (!rawValue) return null;

  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(rawValue));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const email = typeof record.email === 'string' ? record.email.trim().toLowerCase() : '';
    const password = typeof record.password === 'string' ? record.password : '';
    if (!email || !password) return null;
    const result: SavedAdminCredentials = { email, password };
    if (typeof record.lastLoginAt === 'string' && record.lastLoginAt.trim()) {
      result.lastLoginAt = record.lastLoginAt.trim();
    }
    return result;
  } catch {
    return null;
  }
}

export function buildAdminCredentialCookieString(
  credentials: SavedAdminCredentials,
  options?: { isSecure?: boolean; maxAgeSeconds?: number; domain?: string }
): string {
  const maxAge = options?.maxAgeSeconds ?? ADMIN_CREDENTIAL_COOKIE_MAX_AGE_SECONDS;
  const encoded = serializeAdminCredentialCookieValue(credentials);
  const parts = [
    `${ADMIN_CREDENTIAL_COOKIE_NAME}=${encoded}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'SameSite=Lax',
  ];
  if (options?.domain) {
    parts.push(`Domain=${options.domain}`);
  }
  if (options?.isSecure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function saveAdminCredentialsCookie(
  email: string,
  password: string,
  lastLoginAt = new Date().toISOString()
): void {
  if (typeof document === 'undefined') return;
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) return;

  const isSecure =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const domain = resolveAdminCookieDomain();
  document.cookie = buildAdminCredentialCookieString(
    { email: cleanEmail, password, lastLoginAt },
    { isSecure, domain }
  );
}

export function clearAdminCredentialsCookie(): void {
  if (typeof document === 'undefined') return;
  const isSecure =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const domain = resolveAdminCookieDomain();
  const buildExpired = (cookieDomain?: string) => {
    const parts = [
      `${ADMIN_CREDENTIAL_COOKIE_NAME}=`,
      'Path=/',
      'Max-Age=0',
      'SameSite=Lax',
    ];
    if (cookieDomain) {
      parts.push(`Domain=${cookieDomain}`);
    }
    if (isSecure) {
      parts.push('Secure');
    }
    return parts.join('; ');
  };
  document.cookie = buildExpired(domain);
  if (domain) {
    document.cookie = buildExpired(undefined);
  }
}

export function readAdminCredentialsCookie(): SavedAdminCredentials | null {
  if (typeof document === 'undefined') return null;
  const parsed = parseAdminCredentialCookieHeader(document.cookie);
  if (!parsed) return null;
  if (parsed.email === 'admin1@shansusdzar.com' && parsed.password === 'admin123') {
    return null;
  }
  return parsed;
}

export function buildAdminSessionCookieString(
  userId: string,
  options?: { isSecure?: boolean; maxAgeSeconds?: number; domain?: string }
): string {
  const maxAge = options?.maxAgeSeconds ?? ADMIN_SESSION_COOKIE_MAX_AGE_SECONDS;
  const parts = [
    `${ADMIN_SESSION_COOKIE_NAME}=${encodeURIComponent(userId.trim())}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'SameSite=Lax',
  ];
  if (options?.domain) {
    parts.push(`Domain=${options.domain}`);
  }
  if (options?.isSecure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function parseAdminSessionCookieHeader(
  cookieHeader: string,
  cookieName = ADMIN_SESSION_COOKIE_NAME
): string | null {
  const rawValue = readRawCookieSegment(cookieHeader, cookieName);
  if (!rawValue) return null;
  try {
    const decoded = decodeURIComponent(rawValue).trim();
    return decoded || null;
  } catch {
    return null;
  }
}

export function saveAdminSessionCookie(userId: string): void {
  if (typeof document === 'undefined') return;
  const clean = userId.trim();
  if (!clean) return;
  const isSecure =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const domain = resolveAdminCookieDomain();
  document.cookie = buildAdminSessionCookieString(clean, { isSecure, domain });
}

export function readAdminSessionCookie(): string | null {
  if (typeof document === 'undefined') return null;
  return parseAdminSessionCookieHeader(document.cookie);
}

export function clearAdminSessionCookie(): void {
  if (typeof document === 'undefined') return;
  const isSecure =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const domain = resolveAdminCookieDomain();
  document.cookie = buildAdminSessionCookieString('', {
    isSecure,
    maxAgeSeconds: 0,
    domain,
  });
  if (domain) {
    document.cookie = buildAdminSessionCookieString('', {
      isSecure,
      maxAgeSeconds: 0,
    });
  }
}

export function buildWorkerAuthTokenCookieString(
  token: string,
  options?: { isSecure?: boolean; maxAgeSeconds?: number; domain?: string }
): string {
  const maxAge = options?.maxAgeSeconds ?? WORKER_AUTH_TOKEN_COOKIE_MAX_AGE_SECONDS;
  const parts = [
    `${WORKER_AUTH_TOKEN_COOKIE_NAME}=${encodeURIComponent(token.trim())}`,
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAge))}`,
    'SameSite=Lax',
  ];
  if (options?.domain) {
    parts.push(`Domain=${options.domain}`);
  }
  if (options?.isSecure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function parseWorkerAuthTokenCookieHeader(
  cookieHeader: string,
  cookieName = WORKER_AUTH_TOKEN_COOKIE_NAME
): string | null {
  const rawValue = readRawCookieSegment(cookieHeader, cookieName);
  if (!rawValue) return null;
  try {
    const decoded = decodeURIComponent(rawValue).trim();
    return decoded || null;
  } catch {
    return null;
  }
}

export function saveWorkerAuthTokenCookie(token: string): void {
  if (typeof document === 'undefined') return;
  const clean = token.trim();
  if (!clean) return;
  const isSecure =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const domain = resolveAdminCookieDomain();
  document.cookie = buildWorkerAuthTokenCookieString(clean, { isSecure, domain });
}

export function readWorkerAuthTokenCookie(): string | null {
  if (typeof document === 'undefined') return null;
  return parseWorkerAuthTokenCookieHeader(document.cookie);
}

export function clearWorkerAuthTokenCookie(): void {
  if (typeof document === 'undefined') return;
  const isSecure =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const domain = resolveAdminCookieDomain();
  document.cookie = buildWorkerAuthTokenCookieString('', {
    isSecure,
    maxAgeSeconds: 0,
    domain,
  });
  if (domain) {
    document.cookie = buildWorkerAuthTokenCookieString('', {
      isSecure,
      maxAgeSeconds: 0,
    });
  }
}

export function sanitizeOtpRecordsMap(raw: unknown): Record<string, string> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const email = k.trim().toLowerCase();
    if (email && typeof v === 'string' && v.trim()) {
      clean[email] = v.trim();
    }
  }
  return clean;
}

export function buildAdminOtpRecordsCookieString(
  records: Record<string, string>,
  options?: { isSecure?: boolean; maxAgeSeconds?: number; domain?: string }
): string {
  const maxAge = options?.maxAgeSeconds ?? ADMIN_CREDENTIAL_COOKIE_MAX_AGE_SECONDS;
  const cleanRecords = sanitizeOtpRecordsMap(records);
  const encoded = encodeURIComponent(JSON.stringify(cleanRecords));
  const parts = [
    `${ADMIN_OTP_RECORDS_COOKIE_NAME}=${encoded}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'SameSite=Lax',
  ];
  if (options?.domain) {
    parts.push(`Domain=${options.domain}`);
  }
  if (options?.isSecure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function parseAdminOtpRecordsCookieHeader(
  cookieHeader: string,
  cookieName = ADMIN_OTP_RECORDS_COOKIE_NAME
): Record<string, string> {
  const rawValue = readRawCookieSegment(cookieHeader, cookieName);
  if (!rawValue) return {};
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(rawValue));
    return sanitizeOtpRecordsMap(parsed);
  } catch {
    return {};
  }
}

export function saveAdminOtpRecordsCookie(records: Record<string, string>): void {
  if (typeof document === 'undefined') return;
  const isSecure =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const domain = resolveAdminCookieDomain();
  document.cookie = buildAdminOtpRecordsCookieString(records, { isSecure, domain });
}

export function readAdminOtpRecordsCookie(): Record<string, string> {
  if (typeof document === 'undefined') return {};
  return parseAdminOtpRecordsCookieHeader(document.cookie);
}

function normalizeVerifyTargetPath(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
  ) {
    return undefined;
  }
  const cleanOnly = trimmed.split(/[?#]/)[0]?.replace(/\/+$/, '') || '/';
  if (
    cleanOnly === '/login' ||
    cleanOnly === '/auth' ||
    cleanOnly === '/admin/login' ||
    cleanOnly === '/admin/auth'
  ) {
    return undefined;
  }
  return trimmed;
}

function normalizeOtpPinCode(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return ADMIN_OTP_PIN_PATTERN.test(trimmed) ? trimmed : undefined;
}

export function serializeAdminVerifyTokenCookieValue(
  payload: PendingEmailVerificationTokenCookie
): string {
  const clean: PendingEmailVerificationTokenCookie = {
    token: payload.token.trim(),
    userId: payload.userId.trim(),
    email: payload.email.trim().toLowerCase(),
    purpose: payload.purpose === 'forgot-password' ? 'forgot-password' : 'login',
    createdAt: payload.createdAt,
    expiresAt: payload.expiresAt,
  };
  const safeOtpCode = normalizeOtpPinCode(payload.otpCode);
  if (safeOtpCode) {
    clean.otpCode = safeOtpCode;
  }
  const safeTarget = normalizeVerifyTargetPath(payload.targetPath);
  if (safeTarget) {
    clean.targetPath = safeTarget;
  }
  return encodeURIComponent(JSON.stringify(clean));
}

export function parseAdminVerifyTokenCookieHeader(
  cookieHeader: string,
  cookieName = ADMIN_EMAIL_VERIFY_TOKEN_COOKIE_NAME
): PendingEmailVerificationTokenCookie | null {
  const rawValue = readRawCookieSegment(cookieHeader, cookieName);
  if (!rawValue) return null;

  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(rawValue));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const token = typeof record.token === 'string' ? record.token.trim() : '';
    const userId = typeof record.userId === 'string' ? record.userId.trim() : '';
    const email = typeof record.email === 'string' ? record.email.trim().toLowerCase() : '';
    const purpose = record.purpose;
    const createdAt = typeof record.createdAt === 'number' ? record.createdAt : Number.NaN;
    const expiresAt = typeof record.expiresAt === 'number' ? record.expiresAt : Number.NaN;

    if (
      !ADMIN_AUTH_TOKEN_PATTERN.test(token) ||
      !userId ||
      !email ||
      (purpose !== 'login' && purpose !== 'forgot-password') ||
      !Number.isFinite(createdAt) ||
      !Number.isFinite(expiresAt) ||
      expiresAt <= createdAt
    ) {
      return null;
    }

    const result: PendingEmailVerificationTokenCookie = {
      token,
      userId,
      email,
      purpose,
      createdAt,
      expiresAt,
    };
    const safeOtpCode = normalizeOtpPinCode(record.otpCode);
    if (safeOtpCode) {
      result.otpCode = safeOtpCode;
    }
    const safeTarget = normalizeVerifyTargetPath(record.targetPath);
    if (safeTarget) {
      result.targetPath = safeTarget;
    }
    return result;
  } catch {
    return null;
  }
}

export function buildAdminVerifyTokenCookieString(
  payload: PendingEmailVerificationTokenCookie,
  options?: { isSecure?: boolean; maxAgeSeconds?: number; domain?: string }
): string {
  const maxAge = options?.maxAgeSeconds ?? ADMIN_EMAIL_VERIFY_TOKEN_MAX_AGE_SECONDS;
  const encoded = serializeAdminVerifyTokenCookieValue(payload);
  const parts = [
    `${ADMIN_EMAIL_VERIFY_TOKEN_COOKIE_NAME}=${encoded}`,
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAge))}`,
    'SameSite=Lax',
  ];
  if (options?.domain) {
    parts.push(`Domain=${options.domain}`);
  }
  if (options?.isSecure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function saveAdminVerifyTokenCookie(
  payload: PendingEmailVerificationTokenCookie
): void {
  if (typeof document === 'undefined') return;
  if (!ADMIN_AUTH_TOKEN_PATTERN.test(payload.token.trim()) || !payload.userId.trim() || !payload.email.trim()) {
    return;
  }
  const remainingSeconds = Math.max(
    1,
    Math.min(
      ADMIN_EMAIL_VERIFY_TOKEN_MAX_AGE_SECONDS,
      Math.ceil((payload.expiresAt - Date.now()) / 1000)
    )
  );
  const isSecure =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const domain = resolveAdminCookieDomain();
  document.cookie = buildAdminVerifyTokenCookieString(payload, {
    isSecure,
    maxAgeSeconds: remainingSeconds,
    domain,
  });
}

export function readAdminVerifyTokenCookie(): PendingEmailVerificationTokenCookie | null {
  if (typeof document === 'undefined') return null;
  return parseAdminVerifyTokenCookieHeader(document.cookie);
}

export function clearAdminVerifyTokenCookie(): void {
  if (typeof document === 'undefined') return;
  const isSecure =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const domain = resolveAdminCookieDomain();
  const buildExpired = (cookieDomain?: string) => {
    const parts = [
      `${ADMIN_EMAIL_VERIFY_TOKEN_COOKIE_NAME}=`,
      'Path=/',
      'Max-Age=0',
      'SameSite=Lax',
    ];
    if (cookieDomain) {
      parts.push(`Domain=${cookieDomain}`);
    }
    if (isSecure) {
      parts.push('Secure');
    }
    return parts.join('; ');
  };
  document.cookie = buildExpired(domain);
  if (domain) {
    document.cookie = buildExpired(undefined);
  }
}

function sanitizeTimestampArray(raw: unknown, maxLen = 12): number[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is number => typeof item === 'number' && Number.isFinite(item) && item > 0)
    .slice(-maxLen);
}

export function sanitizeAdminOtpThrottleState(raw: unknown): AdminOtpThrottleState {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { globalSendTimestamps: [], byEmail: {} };
  }
  const record = raw as Record<string, unknown>;
  const globalSendTimestamps = sanitizeTimestampArray(record.globalSendTimestamps, 20);
  const byEmail: Record<string, AdminOtpThrottleEmailEntry> = {};

  if (typeof record.byEmail === 'object' && record.byEmail !== null && !Array.isArray(record.byEmail)) {
    for (const [rawKey, rawEntry] of Object.entries(record.byEmail as Record<string, unknown>)) {
      const email = rawKey.trim().toLowerCase();
      if (!email || typeof rawEntry !== 'object' || rawEntry === null || Array.isArray(rawEntry)) {
        continue;
      }
      const entry = rawEntry as Record<string, unknown>;
      byEmail[email] = {
        sendTimestamps: sanitizeTimestampArray(entry.sendTimestamps, 10),
        failedVerifyAttempts:
          typeof entry.failedVerifyAttempts === 'number' && Number.isFinite(entry.failedVerifyAttempts)
            ? Math.max(0, Math.floor(entry.failedVerifyAttempts))
            : 0,
        cooldownUntil:
          typeof entry.cooldownUntil === 'number' && Number.isFinite(entry.cooldownUntil)
            ? Math.max(0, entry.cooldownUntil)
            : 0,
        lockedUntil:
          typeof entry.lockedUntil === 'number' && Number.isFinite(entry.lockedUntil)
            ? Math.max(0, entry.lockedUntil)
            : 0,
      };
    }
  }

  return { globalSendTimestamps, byEmail };
}

export function buildAdminOtpThrottleCookieString(
  state: AdminOtpThrottleState,
  options?: { isSecure?: boolean; maxAgeSeconds?: number; domain?: string }
): string {
  const maxAge = options?.maxAgeSeconds ?? ADMIN_OTP_THROTTLE_COOKIE_MAX_AGE_SECONDS;
  const clean = sanitizeAdminOtpThrottleState(state);
  const encoded = encodeURIComponent(JSON.stringify(clean));
  const parts = [
    `${ADMIN_OTP_THROTTLE_COOKIE_NAME}=${encoded}`,
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAge))}`,
    'SameSite=Lax',
  ];
  if (options?.domain) {
    parts.push(`Domain=${options.domain}`);
  }
  if (options?.isSecure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function parseAdminOtpThrottleCookieHeader(
  cookieHeader: string,
  cookieName = ADMIN_OTP_THROTTLE_COOKIE_NAME
): AdminOtpThrottleState | null {
  const rawValue = readRawCookieSegment(cookieHeader, cookieName);
  if (!rawValue) return null;
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(rawValue));
    return sanitizeAdminOtpThrottleState(parsed);
  } catch {
    return null;
  }
}

export function mergeAdminOtpThrottleStates(
  a: AdminOtpThrottleState | null | undefined,
  b: AdminOtpThrottleState | null | undefined
): AdminOtpThrottleState {
  const first = sanitizeAdminOtpThrottleState(a);
  const second = sanitizeAdminOtpThrottleState(b);
  const globalSet = Array.from(
    new Set([...first.globalSendTimestamps, ...second.globalSendTimestamps])
  )
    .sort((x, y) => x - y)
    .slice(-20);

  const byEmail: Record<string, AdminOtpThrottleEmailEntry> = {};
  const allEmails = new Set([...Object.keys(first.byEmail), ...Object.keys(second.byEmail)]);
  for (const email of allEmails) {
    const left = first.byEmail[email];
    const right = second.byEmail[email];
    const sendTimestamps = Array.from(
      new Set([...(left?.sendTimestamps ?? []), ...(right?.sendTimestamps ?? [])])
    )
      .sort((x, y) => x - y)
      .slice(-10);
    byEmail[email] = {
      sendTimestamps,
      failedVerifyAttempts: Math.max(
        left?.failedVerifyAttempts ?? 0,
        right?.failedVerifyAttempts ?? 0
      ),
      cooldownUntil: Math.max(left?.cooldownUntil ?? 0, right?.cooldownUntil ?? 0),
      lockedUntil: Math.max(left?.lockedUntil ?? 0, right?.lockedUntil ?? 0),
    };
  }

  return { globalSendTimestamps: globalSet, byEmail };
}

export function readAdminOtpThrottleState(): AdminOtpThrottleState {
  let cookieState: AdminOtpThrottleState | null = null;
  let storageState: AdminOtpThrottleState | null = null;

  if (typeof document !== 'undefined') {
    cookieState = parseAdminOtpThrottleCookieHeader(document.cookie);
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(ADMIN_OTP_THROTTLE_STORAGE_KEY);
      if (raw) {
        storageState = sanitizeAdminOtpThrottleState(JSON.parse(raw));
      }
    } catch {
      storageState = null;
    }
  }

  return mergeAdminOtpThrottleStates(cookieState, storageState);
}

export function saveAdminOtpThrottleState(state: AdminOtpThrottleState): void {
  const clean = sanitizeAdminOtpThrottleState(state);
  if (typeof document !== 'undefined') {
    const isSecure =
      typeof window !== 'undefined' && window.location?.protocol === 'https:';
    const domain = resolveAdminCookieDomain();
    document.cookie = buildAdminOtpThrottleCookieString(clean, { isSecure, domain });
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ADMIN_OTP_THROTTLE_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota errors
    }
  }
}

import emailjs from '@emailjs/browser';
import {
  ADMIN_AUTH_TOKEN_PATTERN,
  ADMIN_OTP_PIN_PATTERN,
  type AdminOtpThrottleEmailEntry,
  type AdminOtpThrottleState,
  type PendingEmailVerificationTokenCookie,
  type SavedAdminCredentials,
} from './admin-auth-cookie';
import { resolveDataApiConfig, resolveRemoteApiRootUrl } from './data-repository';
import { validateAdminLogin } from './rbac';
import { LOGIN_SITE_ORIGIN } from './site-url';
import type { AdminUserAccount } from '../types/cms';

export interface EmailJsEnvConfig {
  serviceId: string;
  templateId: string;
  publicKey: string;
  endpoint: string;
}

export interface SendAdminOtpEmailOptions {
  env?: Partial<EmailJsEnvConfig>;
  fetchImpl?: typeof fetch;
  emailJsSendImpl?: (
    serviceId: string,
    templateId: string,
    templateParams: Record<string, string>,
    options: { publicKey: string }
  ) => Promise<unknown>;
}

const DEFAULT_EMAILJS_ENDPOINT = '/api/email/send-otp';

function readViteEnvString(key: string): string {
  try {
    const metaEnv = (import.meta as { env?: Record<string, unknown> }).env;
    const raw = metaEnv?.[key];
    return typeof raw === 'string' ? raw.trim() : '';
  } catch {
    return '';
  }
}

function sanitizeEmailJsEndpoint(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    // Reject invalid protocols
  }
  return '';
}

export function resolveEmailJsConfig(
  overrides?: Partial<EmailJsEnvConfig>
): EmailJsEnvConfig {
  const dataApiConfig = resolveDataApiConfig();
  const defaultEndpoint =
    dataApiConfig.mode === 'remote'
      ? `${resolveRemoteApiRootUrl(dataApiConfig.baseUrl)}/email/send-otp`
      : DEFAULT_EMAILJS_ENDPOINT;

  const endpointRaw =
    overrides?.endpoint !== undefined
      ? overrides.endpoint
      : readViteEnvString('VITE_EMAILJS_ENDPOINT') || defaultEndpoint;

  return {
    serviceId: (overrides?.serviceId ?? readViteEnvString('VITE_EMAILJS_SERVICE_ID')).trim(),
    templateId: (overrides?.templateId ?? readViteEnvString('VITE_EMAILJS_TEMPLATE_ID')).trim(),
    publicKey: (overrides?.publicKey ?? readViteEnvString('VITE_EMAILJS_PUBLIC_KEY')).trim(),
    endpoint: sanitizeEmailJsEndpoint(endpointRaw),
  };
}

export function isEmailJsClientConfigured(config: EmailJsEnvConfig): boolean {
  return Boolean(config.serviceId && config.templateId && config.publicKey);
}

export const AUTH_TOKEN_LENGTH = 12;
export const OTP_PIN_LENGTH = 4;
export const OTP_CODE_LENGTH = OTP_PIN_LENGTH;
export const AUTH_TOKEN_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const OTP_DURATION_MINUTES = 3;
export const OTP_DURATION_MS = OTP_DURATION_MINUTES * 60 * 1000;
export const OTP_DURATION_LABEL = `${OTP_DURATION_MINUTES} menit`;
export const OTP_RESEND_COOLDOWN_SECONDS = 30;
export const OTP_PROGRESSIVE_COOLDOWNS_SECONDS = [30, 60, 120] as const;
export const OTP_RATE_WINDOW_MINUTES = 15;
export const OTP_RATE_WINDOW_MS = OTP_RATE_WINDOW_MINUTES * 60 * 1000;
export const OTP_MAX_SENDS_PER_EMAIL_WINDOW = 3;
export const OTP_MAX_GLOBAL_SENDS_WINDOW = 6;
export const OTP_MAX_WRONG_VERIFY_ATTEMPTS = 5;
export const OTP_WRONG_ATTEMPT_LOCKOUT_SECONDS = 300;
export const OTP_REVERIFY_MAX_AGE_DAYS = 30;
export const OTP_REVERIFY_MAX_AGE_MS = OTP_REVERIFY_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;

export type OtpChallengePurpose = 'login' | 'forgot-password';

export interface AdminOtpChallenge {
  email: string;
  userId: string;
  userName: string;
  purpose: OtpChallengePurpose;
  token: string;
  otpCode: string;
  verifyUrl: string;
  createdAt: number;
  expiresAt: number;
  targetPath?: string;
}

export function normalizeOtpAccountEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function parseValidIsoTimestampMs(iso: string | null | undefined): number | null {
  if (typeof iso !== 'string' || !iso.trim()) return null;
  const ms = Date.parse(iso.trim());
  return Number.isFinite(ms) ? ms : null;
}

export function isLastLoginBeyondMaxAge(
  lastLoginIso: string | null | undefined,
  now = Date.now(),
  maxAgeMs = OTP_REVERIFY_MAX_AGE_MS
): boolean {
  const parsedMs = parseValidIsoTimestampMs(lastLoginIso);
  if (parsedMs === null) return false;
  return now - parsedMs > maxAgeMs;
}

export function hasVerifiedOtpRecord(
  records: Readonly<Record<string, string>> | null | undefined,
  email: string
): boolean {
  if (!records) return false;
  const normalized = normalizeOtpAccountEmail(email);
  if (!normalized) return false;
  const value = records[normalized];
  return typeof value === 'string' && value.trim().length > 0;
}

export function recordVerifiedOtpEmail(
  records: Readonly<Record<string, string>> | null | undefined,
  email: string,
  verifiedAtIso = new Date().toISOString()
): Record<string, string> {
  const next: Record<string, string> = records ? { ...records } : {};
  const normalized = normalizeOtpAccountEmail(email);
  if (!normalized) return next;
  next[normalized] = verifiedAtIso;
  return next;
}

export function resolveAccountLastLoginIso(params: {
  email: string;
  userLoginTerakhir?: string | null;
  credentialCookie?: SavedAdminCredentials | null;
  otpRecords?: Readonly<Record<string, string>> | null;
}): string | null {
  const normalized = normalizeOtpAccountEmail(params.email);
  if (
    params.credentialCookie &&
    normalizeOtpAccountEmail(params.credentialCookie.email) === normalized &&
    parseValidIsoTimestampMs(params.credentialCookie.lastLoginAt) !== null
  ) {
    return params.credentialCookie.lastLoginAt!.trim();
  }
  if (params.otpRecords && parseValidIsoTimestampMs(params.otpRecords[normalized]) !== null) {
    return params.otpRecords[normalized].trim();
  }
  if (parseValidIsoTimestampMs(params.userLoginTerakhir) !== null) {
    return params.userLoginTerakhir!.trim();
  }
  return null;
}

export interface LoginOtpRequirementResult {
  required: boolean;
  reason: 'first-time' | 'expired-30d' | 'fresh';
  lastLoginAt: string | null;
}

export function shouldRequireLoginOtp(params: {
  user: AdminUserAccount;
  otpRecords?: Readonly<Record<string, string>> | null;
  credentialCookie?: SavedAdminCredentials | null;
  now?: number;
}): LoginOtpRequirementResult {
  const now = typeof params.now === 'number' ? params.now : Date.now();
  const normalized = normalizeOtpAccountEmail(params.user.email);
  const lastLoginAt = resolveAccountLastLoginIso({
    email: normalized,
    userLoginTerakhir: params.user.loginTerakhir,
    credentialCookie: params.credentialCookie,
    otpRecords: params.otpRecords,
  });

  const hasOtpRecord = hasVerifiedOtpRecord(params.otpRecords, normalized);
  const hasMatchingCredentialLastLogin = Boolean(
    params.credentialCookie &&
      normalizeOtpAccountEmail(params.credentialCookie.email) === normalized &&
      parseValidIsoTimestampMs(params.credentialCookie.lastLoginAt) !== null
  );

  if (!hasOtpRecord && !hasMatchingCredentialLastLogin) {
    return {
      required: true,
      reason: 'first-time',
      lastLoginAt,
    };
  }

  if (!lastLoginAt || isLastLoginBeyondMaxAge(lastLoginAt, now)) {
    return {
      required: true,
      reason: lastLoginAt ? 'expired-30d' : 'first-time',
      lastLoginAt,
    };
  }

  return {
    required: false,
    reason: 'fresh',
    lastLoginAt,
  };
}

export type CookieAutoLoginDecision =
  | {
      ok: true;
      user: AdminUserAccount;
      lastLoginAt: string;
    }
  | {
      ok: false;
      reason: 'missing-cookie' | 'invalid-credentials' | 'otp-required' | 'otp-expired-30d';
      shouldClearInvalidCookie: boolean;
      user?: AdminUserAccount;
    };

export function evaluateCookieAutoLogin(params: {
  users: readonly AdminUserAccount[];
  credentialCookie: SavedAdminCredentials | null | undefined;
  otpRecords?: Readonly<Record<string, string>> | null;
  now?: number;
}): CookieAutoLoginDecision {
  const creds = params.credentialCookie;
  if (!creds || !creds.email.trim() || !creds.password) {
    return {
      ok: false,
      reason: 'missing-cookie',
      shouldClearInvalidCookie: false,
    };
  }

  const loginRes = validateAdminLogin(params.users, creds.email, creds.password);
  if (!loginRes.ok) {
    return {
      ok: false,
      reason: 'invalid-credentials',
      shouldClearInvalidCookie: true,
    };
  }

  const now = typeof params.now === 'number' ? params.now : Date.now();
  const otpCheck = shouldRequireLoginOtp({
    user: loginRes.user,
    otpRecords: params.otpRecords,
    credentialCookie: creds,
    now,
  });

  if (otpCheck.required) {
    return {
      ok: false,
      reason: otpCheck.reason === 'expired-30d' ? 'otp-expired-30d' : 'otp-required',
      shouldClearInvalidCookie: false,
      user: loginRes.user,
    };
  }

  return {
    ok: true,
    user: loginRes.user,
    lastLoginAt: otpCheck.lastLoginAt ?? new Date(now).toISOString(),
  };
}

export function isValidAuthVerificationToken(token: string | null | undefined): boolean {
  if (typeof token !== 'string') return false;
  return ADMIN_AUTH_TOKEN_PATTERN.test(token.trim());
}

export function isValidOtpPinCode(code: string | null | undefined): boolean {
  if (typeof code !== 'string') return false;
  return ADMIN_OTP_PIN_PATTERN.test(code.trim());
}

export function constantTimeTokenEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function generateAuthVerificationToken(length = AUTH_TOKEN_LENGTH): string {
  const safeLength = Math.max(AUTH_TOKEN_LENGTH, Math.min(32, Math.floor(length)));
  if (
    typeof globalThis.crypto === 'undefined' ||
    typeof globalThis.crypto.getRandomValues !== 'function'
  ) {
    throw new Error('Cryptographic random generator is unavailable.');
  }

  const alphabetLen = AUTH_TOKEN_ALPHABET.length; // 62
  const maxValidByte = Math.floor(256 / alphabetLen) * alphabetLen; // 248
  let token = '';

  while (token.length < safeLength) {
    const batch = new Uint8Array(safeLength * 2);
    globalThis.crypto.getRandomValues(batch);
    for (let i = 0; i < batch.length && token.length < safeLength; i += 1) {
      const byte = batch[i];
      if (byte < maxValidByte) {
        token += AUTH_TOKEN_ALPHABET[byte % alphabetLen];
      }
    }
  }

  return token;
}

export function generateNumericOtpCode(length = OTP_PIN_LENGTH): string {
  const safeLength = Math.max(OTP_PIN_LENGTH, Math.min(8, Math.floor(length)));
  if (
    typeof globalThis.crypto === 'undefined' ||
    typeof globalThis.crypto.getRandomValues !== 'function'
  ) {
    throw new Error('Cryptographic random generator is unavailable.');
  }

  const maxValidByte = 250; // 256 - (256 % 10)
  let code = '';

  while (code.length < safeLength) {
    const batch = new Uint8Array(safeLength * 2);
    globalThis.crypto.getRandomValues(batch);
    for (let i = 0; i < batch.length && code.length < safeLength; i += 1) {
      const byte = batch[i];
      if (byte < maxValidByte) {
        code += String(byte % 10);
      }
    }
  }

  return code;
}

export function buildEmailVerificationUrl(
  token: string,
  loginOrigin = LOGIN_SITE_ORIGIN
): string {
  const baseOrigin = loginOrigin.replace(/\/+$/, '') || LOGIN_SITE_ORIGIN;
  return `${baseOrigin}/auth?token=${encodeURIComponent(token.trim())}`;
}

export function createOtpChallenge(params: {
  email: string;
  userId: string;
  userName: string;
  purpose: OtpChallengePurpose;
  now?: number;
  token?: string;
  otpCode?: string;
  targetPath?: string;
}): AdminOtpChallenge {
  const createdAt = typeof params.now === 'number' ? params.now : Date.now();
  const token =
    params.token && isValidAuthVerificationToken(params.token)
      ? params.token.trim()
      : generateAuthVerificationToken(AUTH_TOKEN_LENGTH);
  const otpCode =
    params.otpCode && isValidOtpPinCode(params.otpCode)
      ? params.otpCode.trim()
      : generateNumericOtpCode(OTP_PIN_LENGTH);

  return {
    email: normalizeOtpAccountEmail(params.email),
    userId: params.userId,
    userName: params.userName.trim() || 'Pengelola Studio',
    purpose: params.purpose,
    token,
    otpCode,
    verifyUrl: buildEmailVerificationUrl(token),
    createdAt,
    expiresAt: createdAt + OTP_DURATION_MS,
    targetPath: params.targetPath,
  };
}

export function toPendingEmailVerificationCookie(
  challenge: AdminOtpChallenge,
  targetPath?: string
): PendingEmailVerificationTokenCookie {
  return {
    token: challenge.token,
    otpCode: challenge.otpCode,
    userId: challenge.userId,
    email: challenge.email,
    purpose: challenge.purpose,
    createdAt: challenge.createdAt,
    expiresAt: challenge.expiresAt,
    targetPath: targetPath ?? challenge.targetPath,
  };
}

export function challengeFromPendingCookie(
  cookie: PendingEmailVerificationTokenCookie,
  userName = 'Pengelola Studio'
): AdminOtpChallenge | null {
  if (!isValidAuthVerificationToken(cookie.token)) return null;
  if (!isValidOtpPinCode(cookie.otpCode)) return null;
  return {
    email: normalizeOtpAccountEmail(cookie.email),
    userId: cookie.userId,
    userName: userName.trim() || 'Pengelola Studio',
    purpose: cookie.purpose,
    token: cookie.token.trim(),
    otpCode: cookie.otpCode!.trim(),
    verifyUrl: buildEmailVerificationUrl(cookie.token),
    createdAt: cookie.createdAt,
    expiresAt: cookie.expiresAt,
    targetPath: cookie.targetPath,
  };
}

export function getOtpRemainingSeconds(expiresAt: number, now = Date.now()): number {
  if (!Number.isFinite(expiresAt)) return 0;
  const diffMs = expiresAt - now;
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 1000);
}

export function formatOtpRemainingTime(remainingSeconds: number): string {
  const safe = Math.max(0, Math.floor(remainingSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatOtpExpiryClock(expiresAt: number): string {
  const d = new Date(expiresAt);
  if (Number.isNaN(d.getTime())) return OTP_DURATION_LABEL;
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function formatThrottleWaitLabel(waitSeconds: number): string {
  const safe = Math.max(1, Math.ceil(waitSeconds));
  if (safe < 60) {
    return `${safe} detik`;
  }
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (secs === 0) {
    return `${mins} menit`;
  }
  return `${mins} menit ${secs} detik`;
}

// ---------------------------------------------------------------------------
// Strict Anti-DDoS Rate Limiting State Machine (persisted across expiry/reload)
// ---------------------------------------------------------------------------

export function createEmptyOtpThrottleState(): AdminOtpThrottleState {
  return { globalSendTimestamps: [], byEmail: {} };
}

export function pruneOtpThrottleState(
  state: AdminOtpThrottleState | null | undefined,
  now = Date.now()
): AdminOtpThrottleState {
  const base = state ?? createEmptyOtpThrottleState();
  const windowCutoff = now - OTP_RATE_WINDOW_MS;

  const globalSendTimestamps = base.globalSendTimestamps.filter(
    (ts) => Number.isFinite(ts) && ts > windowCutoff && ts <= now + 60_000
  );

  const byEmail: Record<string, AdminOtpThrottleEmailEntry> = {};
  for (const [rawEmail, entry] of Object.entries(base.byEmail)) {
    const email = normalizeOtpAccountEmail(rawEmail);
    if (!email) continue;
    const sendTimestamps = entry.sendTimestamps.filter(
      (ts) => Number.isFinite(ts) && ts > windowCutoff && ts <= now + 60_000
    );
    const activeCooldown = entry.cooldownUntil > now ? entry.cooldownUntil : 0;
    const activeLock = entry.lockedUntil > now ? entry.lockedUntil : 0;
    const failedVerifyAttempts =
      entry.lockedUntil > 0 && entry.lockedUntil <= now
        ? 0
        : Math.max(0, Math.floor(entry.failedVerifyAttempts || 0));

    if (
      sendTimestamps.length > 0 ||
      activeCooldown > 0 ||
      activeLock > 0 ||
      failedVerifyAttempts > 0
    ) {
      byEmail[email] = {
        sendTimestamps,
        failedVerifyAttempts,
        cooldownUntil: activeCooldown,
        lockedUntil: activeLock,
      };
    }
  }

  return { globalSendTimestamps, byEmail };
}

export function getOtpSendWaitSeconds(
  state: AdminOtpThrottleState | null | undefined,
  email: string,
  now = Date.now()
): number {
  const clean = pruneOtpThrottleState(state, now);
  const normalized = normalizeOtpAccountEmail(email);
  const entry = normalized ? clean.byEmail[normalized] : undefined;

  let maxWaitMs = 0;
  if (entry) {
    if (entry.lockedUntil > now) {
      maxWaitMs = Math.max(maxWaitMs, entry.lockedUntil - now);
    }
    if (entry.cooldownUntil > now) {
      maxWaitMs = Math.max(maxWaitMs, entry.cooldownUntil - now);
    }
    if (entry.sendTimestamps.length >= OTP_MAX_SENDS_PER_EMAIL_WINDOW) {
      const oldest = Math.min(...entry.sendTimestamps);
      maxWaitMs = Math.max(maxWaitMs, oldest + OTP_RATE_WINDOW_MS - now);
    }
  }
  if (clean.globalSendTimestamps.length >= OTP_MAX_GLOBAL_SENDS_WINDOW) {
    const oldestGlobal = Math.min(...clean.globalSendTimestamps);
    maxWaitMs = Math.max(maxWaitMs, oldestGlobal + OTP_RATE_WINDOW_MS - now);
  }

  return maxWaitMs > 0 ? Math.ceil(maxWaitMs / 1000) : 0;
}

export type OtpSendGuardResult =
  | { allowed: true }
  | {
      allowed: false;
      reason: 'locked' | 'cooldown' | 'email-limit' | 'global-limit';
      retryAfterSeconds: number;
      message: string;
    };

export function evaluateOtpSendGuard(
  state: AdminOtpThrottleState | null | undefined,
  email: string,
  now = Date.now()
): OtpSendGuardResult {
  const clean = pruneOtpThrottleState(state, now);
  const normalized = normalizeOtpAccountEmail(email);
  const entry = normalized ? clean.byEmail[normalized] : undefined;

  if (entry && entry.lockedUntil > now) {
    const retryAfterSeconds = Math.ceil((entry.lockedUntil - now) / 1000);
    return {
      allowed: false,
      reason: 'locked',
      retryAfterSeconds,
      message: `Akses pengiriman OTP dikunci sementara karena batas percobaan terlampaui. Tunggu ${formatThrottleWaitLabel(retryAfterSeconds)}.`,
    };
  }

  if (clean.globalSendTimestamps.length >= OTP_MAX_GLOBAL_SENDS_WINDOW) {
    const oldestGlobal = Math.min(...clean.globalSendTimestamps);
    const retryAfterSeconds = Math.max(1, Math.ceil((oldestGlobal + OTP_RATE_WINDOW_MS - now) / 1000));
    return {
      allowed: false,
      reason: 'global-limit',
      retryAfterSeconds,
      message: `Batas keamanan pengiriman email sementara tercapai (${OTP_MAX_GLOBAL_SENDS_WINDOW}x per ${OTP_RATE_WINDOW_MINUTES} menit). Tunggu ${formatThrottleWaitLabel(retryAfterSeconds)}.`,
    };
  }

  if (entry && entry.sendTimestamps.length >= OTP_MAX_SENDS_PER_EMAIL_WINDOW) {
    const oldestEmail = Math.min(...entry.sendTimestamps);
    const retryAfterSeconds = Math.max(1, Math.ceil((oldestEmail + OTP_RATE_WINDOW_MS - now) / 1000));
    return {
      allowed: false,
      reason: 'email-limit',
      retryAfterSeconds,
      message: `Batas maksimal pengiriman OTP (${OTP_MAX_SENDS_PER_EMAIL_WINDOW}x dalam ${OTP_RATE_WINDOW_MINUTES} menit) telah tercapai. Tunggu ${formatThrottleWaitLabel(retryAfterSeconds)}.`,
    };
  }

  if (entry && entry.cooldownUntil > now) {
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.cooldownUntil - now) / 1000));
    return {
      allowed: false,
      reason: 'cooldown',
      retryAfterSeconds,
      message: `Tunggu ${formatThrottleWaitLabel(retryAfterSeconds)} sebelum mengirim ulang OTP.`,
    };
  }

  return { allowed: true };
}

export function recordOtpSendSuccess(
  state: AdminOtpThrottleState | null | undefined,
  email: string,
  now = Date.now()
): { state: AdminOtpThrottleState; cooldownSeconds: number } {
  const clean = pruneOtpThrottleState(state, now);
  const normalized = normalizeOtpAccountEmail(email);
  const prevEntry: AdminOtpThrottleEmailEntry = clean.byEmail[normalized] ?? {
    sendTimestamps: [],
    failedVerifyAttempts: 0,
    cooldownUntil: 0,
    lockedUntil: 0,
  };

  const nextSendTimestamps = [...prevEntry.sendTimestamps, now];
  const stepIdx = Math.min(
    nextSendTimestamps.length - 1,
    OTP_PROGRESSIVE_COOLDOWNS_SECONDS.length - 1
  );
  const cooldownSeconds = OTP_PROGRESSIVE_COOLDOWNS_SECONDS[Math.max(0, stepIdx)];

  return {
    cooldownSeconds,
    state: {
      globalSendTimestamps: [...clean.globalSendTimestamps, now].slice(-20),
      byEmail: {
        ...clean.byEmail,
        [normalized]: {
          ...prevEntry,
          sendTimestamps: nextSendTimestamps,
          cooldownUntil: now + cooldownSeconds * 1000,
        },
      },
    },
  };
}

export type OtpVerifyGuardResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number; message: string };

export function evaluateOtpVerifyGuard(
  state: AdminOtpThrottleState | null | undefined,
  email: string,
  now = Date.now()
): OtpVerifyGuardResult {
  const clean = pruneOtpThrottleState(state, now);
  const normalized = normalizeOtpAccountEmail(email);
  const entry = normalized ? clean.byEmail[normalized] : undefined;
  if (entry && entry.lockedUntil > now) {
    const retryAfterSeconds = Math.ceil((entry.lockedUntil - now) / 1000);
    return {
      allowed: false,
      retryAfterSeconds,
      message: `Verifikasi OTP dikunci sementara karena terlalu banyak percobaan salah. Coba lagi dalam ${formatThrottleWaitLabel(retryAfterSeconds)}.`,
    };
  }
  return { allowed: true };
}

export function recordOtpVerifyFailure(
  state: AdminOtpThrottleState | null | undefined,
  email: string,
  now = Date.now()
): {
  state: AdminOtpThrottleState;
  locked: boolean;
  invalidated: boolean;
  remainingAttempts: number;
  retryAfterSeconds: number;
  message: string;
} {
  const clean = pruneOtpThrottleState(state, now);
  const normalized = normalizeOtpAccountEmail(email);
  const prevEntry: AdminOtpThrottleEmailEntry = clean.byEmail[normalized] ?? {
    sendTimestamps: [],
    failedVerifyAttempts: 0,
    cooldownUntil: 0,
    lockedUntil: 0,
  };

  const nextAttempts = prevEntry.failedVerifyAttempts + 1;
  if (nextAttempts >= OTP_MAX_WRONG_VERIFY_ATTEMPTS) {
    const lockedUntil = now + OTP_WRONG_ATTEMPT_LOCKOUT_SECONDS * 1000;
    return {
      locked: true,
      invalidated: true,
      remainingAttempts: 0,
      retryAfterSeconds: OTP_WRONG_ATTEMPT_LOCKOUT_SECONDS,
      message: `Kode OTP salah ${OTP_MAX_WRONG_VERIFY_ATTEMPTS} kali. Sesi OTP dibatalkan dan akun dikunci sementara selama ${formatThrottleWaitLabel(OTP_WRONG_ATTEMPT_LOCKOUT_SECONDS)}.`,
      state: {
        ...clean,
        byEmail: {
          ...clean.byEmail,
          [normalized]: {
            ...prevEntry,
            failedVerifyAttempts: nextAttempts,
            lockedUntil,
          },
        },
      },
    };
  }

  const remainingAttempts = OTP_MAX_WRONG_VERIFY_ATTEMPTS - nextAttempts;
  return {
    locked: false,
    invalidated: false,
    remainingAttempts,
    retryAfterSeconds: 0,
    message: `Kode OTP tidak sesuai. Sisa ${remainingAttempts} percobaan lagi.`,
    state: {
      ...clean,
      byEmail: {
        ...clean.byEmail,
        [normalized]: {
          ...prevEntry,
          failedVerifyAttempts: nextAttempts,
        },
      },
    },
  };
}

export function recordOtpVerifySuccess(
  state: AdminOtpThrottleState | null | undefined,
  email: string,
  now = Date.now()
): AdminOtpThrottleState {
  const clean = pruneOtpThrottleState(state, now);
  const normalized = normalizeOtpAccountEmail(email);
  const prevEntry = clean.byEmail[normalized];
  if (!prevEntry) return clean;
  return {
    ...clean,
    byEmail: {
      ...clean.byEmail,
      [normalized]: {
        ...prevEntry,
        failedVerifyAttempts: 0,
        lockedUntil: 0,
      },
    },
  };
}

export type EmailTokenVerifyResult =
  | {
      ok: true;
      user: AdminUserAccount;
      cookiePayload: PendingEmailVerificationTokenCookie;
    }
  | {
      ok: false;
      reason:
        | 'missing-token'
        | 'invalid-token-format'
        | 'missing-cookie'
        | 'expired'
        | 'mismatch'
        | 'user-not-found';
      message: string;
    };

export function verifyEmailTokenWithCookie(params: {
  urlToken: string | null | undefined;
  cookiePayload: PendingEmailVerificationTokenCookie | null | undefined;
  users: readonly AdminUserAccount[];
  now?: number;
}): EmailTokenVerifyResult {
  const now = typeof params.now === 'number' ? params.now : Date.now();
  const rawToken = typeof params.urlToken === 'string' ? params.urlToken.trim() : '';

  if (!rawToken) {
    return {
      ok: false,
      reason: 'missing-token',
      message: 'Token verifikasi tidak ditemukan pada tautan. Silakan minta verifikasi baru.',
    };
  }

  if (!isValidAuthVerificationToken(rawToken)) {
    return {
      ok: false,
      reason: 'invalid-token-format',
      message: 'Format token verifikasi tidak valid. Silakan masuk ulang untuk mendapatkan verifikasi baru.',
    };
  }

  const cookie = params.cookiePayload;
  if (!cookie || !isValidAuthVerificationToken(cookie.token)) {
    return {
      ok: false,
      reason: 'missing-cookie',
      message: `Sesi verifikasi tidak ditemukan atau sudah kedaluwarsa (${OTP_DURATION_LABEL}). Pastikan Anda membuka tautan di browser yang sama lalu minta verifikasi baru.`,
    };
  }

  if (now > cookie.expiresAt || now < cookie.createdAt - 5_000) {
    return {
      ok: false,
      reason: 'expired',
      message: `Tautan verifikasi sudah kedaluwarsa (melebihi ${OTP_DURATION_LABEL}). Silakan masuk kembali untuk mengirim ulang verifikasi.`,
    };
  }

  if (!constantTimeTokenEqual(rawToken, cookie.token.trim())) {
    return {
      ok: false,
      reason: 'mismatch',
      message: 'Token verifikasi tidak cocok dengan sesi aktif. Silakan masuk kembali.',
    };
  }

  const normalizedEmail = normalizeOtpAccountEmail(cookie.email);
  const matchedUser =
    params.users.find(
      (u) => u.id === cookie.userId && normalizeOtpAccountEmail(u.email) === normalizedEmail
    ) ?? null;

  if (!matchedUser) {
    return {
      ok: false,
      reason: 'user-not-found',
      message: 'Akun pengelola untuk verifikasi ini tidak ditemukan.',
    };
  }

  return {
    ok: true,
    user: matchedUser,
    cookiePayload: cookie,
  };
}

export type EmailOtpVerifyResult =
  | {
      ok: true;
      user: AdminUserAccount;
      cookiePayload: PendingEmailVerificationTokenCookie;
    }
  | {
      ok: false;
      reason:
        | 'missing-otp'
        | 'invalid-otp-format'
        | 'missing-cookie'
        | 'expired'
        | 'mismatch'
        | 'user-not-found';
      message: string;
    };

export function verifyEmailOtpWithCookie(params: {
  otpCode: string | null | undefined;
  cookiePayload: PendingEmailVerificationTokenCookie | null | undefined;
  users: readonly AdminUserAccount[];
  now?: number;
}): EmailOtpVerifyResult {
  const now = typeof params.now === 'number' ? params.now : Date.now();
  const rawOtp = typeof params.otpCode === 'string' ? params.otpCode.trim() : '';

  if (!rawOtp) {
    return {
      ok: false,
      reason: 'missing-otp',
      message: 'Masukkan 4 digit kode OTP terlebih dahulu.',
    };
  }

  if (!isValidOtpPinCode(rawOtp)) {
    return {
      ok: false,
      reason: 'invalid-otp-format',
      message: 'Kode OTP harus terdiri dari 4 digit angka.',
    };
  }

  const cookie = params.cookiePayload;
  if (!cookie || !isValidOtpPinCode(cookie.otpCode)) {
    return {
      ok: false,
      reason: 'missing-cookie',
      message: `Sesi OTP tidak ditemukan atau sudah kedaluwarsa (${OTP_DURATION_LABEL}). Silakan masuk kembali.`,
    };
  }

  if (now > cookie.expiresAt || now < cookie.createdAt - 5_000) {
    return {
      ok: false,
      reason: 'expired',
      message: `Kode OTP sudah kedaluwarsa (melebihi ${OTP_DURATION_LABEL}). Silakan masuk kembali.`,
    };
  }

  if (!constantTimeTokenEqual(rawOtp, cookie.otpCode!.trim())) {
    return {
      ok: false,
      reason: 'mismatch',
      message: 'Kode OTP tidak sesuai.',
    };
  }

  const normalizedEmail = normalizeOtpAccountEmail(cookie.email);
  const matchedUser =
    params.users.find(
      (u) => u.id === cookie.userId && normalizeOtpAccountEmail(u.email) === normalizedEmail
    ) ?? null;

  if (!matchedUser) {
    return {
      ok: false,
      reason: 'user-not-found',
      message: 'Akun pengelola untuk OTP ini tidak ditemukan.',
    };
  }

  return {
    ok: true,
    user: matchedUser,
    cookiePayload: cookie,
  };
}

export function buildEmailJsOtpParams(
  challenge: AdminOtpChallenge,
  brandName = 'Shansus Dzar Indonesia'
): Record<string, string> {
  const safeBrand = brandName.trim() || 'Shansus Dzar Indonesia';
  const validUntil = formatOtpExpiryClock(challenge.expiresAt);
  const verifyUrl = challenge.verifyUrl || buildEmailVerificationUrl(challenge.token);
  const purposeLabel =
    challenge.purpose === 'forgot-password'
      ? 'Pemulihan Akses Panel Admin'
      : 'Verifikasi Masuk Panel Admin';

  return {
    to_email: challenge.email,
    email: challenge.email,
    user_email: challenge.email,
    to_name: challenge.userName,
    name: challenge.userName,
    user_name: challenge.userName,
    otp_code: challenge.otpCode,
    otp: challenge.otpCode,
    code: challenge.otpCode,
    auth_token: challenge.token,
    token: challenge.token,
    verify_url: verifyUrl,
    auth_url: verifyUrl,
    login_url: verifyUrl,
    expires_in: OTP_DURATION_LABEL,
    expiry_minutes: String(OTP_DURATION_MINUTES),
    valid_until: validUntil,
    time: validUntil,
    brand_name: safeBrand,
    company_name: safeBrand,
    from_name: safeBrand,
    reply_to: 'shansusdzar@gmail.com',
    support_email: 'shansusdzar@gmail.com',
    website_url: 'https://shansusdzar.com',
    purpose_label: purposeLabel,
    subject: `Kode OTP ${challenge.otpCode} & Verifikasi Akses Admin — ${safeBrand}`,
  };
}

async function trySendOtpViaServerEndpoint(
  endpoint: string,
  challenge: AdminOtpChallenge,
  brandName: string,
  fetchFn: typeof fetch
): Promise<
  | { handled: true; ok: true }
  | { handled: true; ok: false; message: string }
  | { handled: false }
> {
  if (!endpoint) return { handled: false };

  try {
    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        email: challenge.email,
        userName: challenge.userName,
        purpose: challenge.purpose,
        otpCode: challenge.otpCode,
        token: challenge.token,
        verifyUrl: challenge.verifyUrl,
        expiresAt: challenge.expiresAt,
        brandName,
      }),
    });

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    if (
      response.status === 404 ||
      response.status === 405 ||
      response.status === 501 ||
      contentType.includes('text/html')
    ) {
      return { handled: false };
    }

    const payload = contentType.includes('application/json')
      ? ((await response.json()) as Record<string, unknown>)
      : null;

    if (payload?.fallbackToClient === true && (response.status === 200 || response.status === 503)) {
      return { handled: false };
    }

    if (!response.ok) {
      const serverMsg =
        typeof payload?.error === 'string' && payload.error.trim()
          ? payload.error.trim()
          : `Status ${response.status}`;
      return {
        handled: true,
        ok: false,
        message: `Gagal mengirim email verifikasi ke ${challenge.email} (${serverMsg}).`,
      };
    }

    return { handled: true, ok: true };
  } catch {
    return { handled: false };
  }
}

export async function sendAdminOtpEmail(
  challenge: AdminOtpChallenge,
  brandName = 'Shansus Dzar Indonesia',
  options?: SendAdminOtpEmailOptions
): Promise<{ ok: true } | { ok: false; message: string }> {
  const config = resolveEmailJsConfig(options?.env);
  const fetchFn = options?.fetchImpl ?? fetch;

  const serverResult = await trySendOtpViaServerEndpoint(
    config.endpoint,
    challenge,
    brandName,
    fetchFn
  );
  if (serverResult.handled) {
    return serverResult.ok ? { ok: true } : { ok: false, message: serverResult.message };
  }

  if (!isEmailJsClientConfigured(config)) {
    return {
      ok: false,
      message:
        'Layanan email OTP belum dikonfigurasi pada environment (.env). Lengkapi variabel EmailJS terlebih dahulu.',
    };
  }

  try {
    const templateParams = buildEmailJsOtpParams(challenge, brandName);
    const sendFn =
      options?.emailJsSendImpl ??
      ((serviceId, templateId, params, opts) =>
        emailjs.send(serviceId, templateId, params, opts));
    await sendFn(config.serviceId, config.templateId, templateParams, {
      publicKey: config.publicKey,
    });
    return { ok: true };
  } catch (error) {
    const detail =
      error instanceof Error && error.message
        ? ` (${error.message})`
        : typeof error === 'object' && error !== null && 'text' in error
          ? ` (${String((error as { text?: unknown }).text)})`
          : '';
    return {
      ok: false,
      message: `Gagal mengirim email verifikasi ke ${challenge.email}. Periksa koneksi internet Anda lalu coba kirim ulang.${detail}`,
    };
  }
}

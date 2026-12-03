import { create } from 'zustand';
import {
  DEFAULT_ACTIVITY_LOGS,
  DEFAULT_ADMIN_USERS,
  OWNER_DEFAULT_ACCESS,
} from '../lib/cms-defaults';
import {
  clearAdminCredentialsCookie,
  clearAdminSessionCookie,
  clearAdminVerifyTokenCookie,
  readAdminCredentialsCookie,
  readAdminOtpRecordsCookie,
  readAdminSessionCookie,
  readAdminVerifyTokenCookie,
  readWorkerAuthTokenCookie,
  sanitizeOtpRecordsMap,
  saveAdminCredentialsCookie,
  saveAdminOtpRecordsCookie,
  saveAdminSessionCookie,
} from '../lib/admin-auth-cookie';
import {
  evaluateCookieAutoLogin,
  hasVerifiedOtpRecord,
  isLastLoginBeyondMaxAge,
  recordVerifiedOtpEmail,
  shouldRequireLoginOtp,
  verifyEmailOtpWithCookie,
  verifyEmailTokenWithCookie,
  type CookieAutoLoginDecision,
  type LoginOtpRequirementResult,
  type OtpChallengePurpose,
} from '../lib/admin-otp';
import { sanitizeAdminReturnRoute } from '../lib/pull-to-refresh-logic';
import {
  changeRemotePassword,
  clearRemoteAuthToken,
  createDataResource,
  deleteDataResource,
  getRemoteAuthToken,
  isRemoteSessionActive,
  logoutRemoteApi,
  queueRemoteSync,
  resolveDataApiConfig,
  setActiveSessionUserId,
  setRemoteAuthToken,
  setRemoteCookieSessionActive,
  updateDataResource,
  type RemoteAuthUserSummary,
} from '../lib/data-repository';
import {
  readLocalCacheItem,
  registerStoreReloadHandler,
  subscribeLocalCacheChange,
  writeLocalCacheItem,
} from '../lib/indexeddb-storage';
import {
  getPageAccess,
  getUserActorLabel,
  migrateLegacyPermissionsToAccess,
  sanitizePageAccessList,
  validateAdminLogin,
} from '../lib/rbac';
import type {
  AdminActivityLogItem,
  AdminPageAccessRule,
  AdminUserAccount,
} from '../types/cms';

export const ADMIN_AUTH_STORAGE_KEY = 'shansusdzar-admin-auth-v1';

interface PersistedAdminAuthPayload {
  schemaVersion: number;
  sessionUserId: string | null;
  users: AdminUserAccount[];
  activityLogs: AdminActivityLogItem[];
  otpVerifiedRecords: Record<string, string>;
}

const LEGACY_ROLE_PERMISSIONS: Record<string, string[]> = {
  'role-super-admin': [
    'dashboard.view',
    'katalog.view',
    'katalog.edit',
    'katalog.delete',
    'portofolio.view',
    'portofolio.edit',
    'portofolio.delete',
    'informasi.view',
    'informasi.edit',
    'tentang.view',
    'tentang.edit',
    'bisnis.edit',
    'keuangan.view',
    'keuangan.edit',
    'keuangan.delete',
    'marketing.view',
    'marketing.edit',
    'akses.view',
    'akses.manage',
  ],
  'role-catalog-editor': [
    'dashboard.view',
    'katalog.view',
    'katalog.edit',
    'katalog.delete',
    'portofolio.view',
  ],
  'role-content-manager': [
    'dashboard.view',
    'katalog.view',
    'portofolio.view',
    'portofolio.edit',
    'informasi.view',
    'informasi.edit',
    'tentang.view',
    'tentang.edit',
    'marketing.view',
    'marketing.edit',
  ],
  'role-viewer': [
    'dashboard.view',
    'katalog.view',
    'portofolio.view',
    'informasi.view',
    'tentang.view',
    'keuangan.view',
    'marketing.view',
    'akses.view',
  ],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeUserRecord(
  raw: Record<string, unknown>,
  legacyRoleMap?: Map<string, string[]>
): AdminUserAccount | null {
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : '';
  const nama = typeof raw.nama === 'string' ? raw.nama.trim() : '';
  const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
  const kataSandi = typeof raw.kataSandi === 'string' ? raw.kataSandi : '';
  if (!id || !nama || !email) return null;

  const legacyRoleId = typeof raw.idPeran === 'string' ? raw.idPeran : '';
  const isOwner =
    Boolean(raw.isOwner) ||
    id === 'usr-hilman' ||
    legacyRoleId === 'role-super-admin';

  let akses: AdminPageAccessRule[];
  if (isOwner) {
    akses = structuredClone(OWNER_DEFAULT_ACCESS);
  } else if (Array.isArray(raw.akses)) {
    akses = sanitizePageAccessList(raw.akses);
  } else {
    const rawPerms = Array.isArray(raw.daftarIzin)
      ? (raw.daftarIzin as string[])
      : legacyRoleMap?.get(legacyRoleId) ?? LEGACY_ROLE_PERMISSIONS[legacyRoleId] ?? [];
    akses = migrateLegacyPermissionsToAccess(rawPerms);
  }

  return {
    id,
    nama,
    email,
    kataSandi,
    isOwner,
    divisi:
      typeof raw.divisi === 'string' && raw.divisi.trim()
        ? raw.divisi.trim()
        : isOwner
          ? 'Pimpinan Studio'
          : 'Tim Studio',
    akses,
    loginTerakhir: typeof raw.loginTerakhir === 'string' ? raw.loginTerakhir : null,
  };
}

function ensureAtLeastOneOwner(users: AdminUserAccount[]): AdminUserAccount[] {
  if (users.length === 0) return [];
  const hasOwner = users.some((u) => u.isOwner);
  if (hasOwner) return users;
  const [first, ...rest] = users;
  return [
    {
      ...first,
      isOwner: true,
      akses: structuredClone(OWNER_DEFAULT_ACCESS),
    },
    ...rest,
  ];
}

const CURRENT_ADMIN_AUTH_SCHEMA_VERSION = 7;

function loadAdminAuthState(): PersistedAdminAuthPayload {
  const cookieOtpRecords =
    typeof window !== 'undefined' ? readAdminOtpRecordsCookie() : {};
  const cookieSessionUserId =
    typeof window !== 'undefined' ? readAdminSessionCookie() : null;

  const fallbackUsers = structuredClone(DEFAULT_ADMIN_USERS);
  const fallbackSessionId =
    cookieSessionUserId && fallbackUsers.some((u) => u.id === cookieSessionUserId)
      ? cookieSessionUserId
      : null;

  const fallback: PersistedAdminAuthPayload = {
    schemaVersion: CURRENT_ADMIN_AUTH_SCHEMA_VERSION,
    sessionUserId: fallbackSessionId,
    users: fallbackUsers,
    activityLogs: structuredClone(DEFAULT_ACTIVITY_LOGS),
    otpVerifiedRecords: cookieOtpRecords,
  };

  if (typeof window === 'undefined') return fallback;

  try {
    const raw = readLocalCacheItem(ADMIN_AUTH_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return fallback;
    if (
      parsed.schemaVersion !== 2 &&
      parsed.schemaVersion !== 3 &&
      parsed.schemaVersion !== 4 &&
      parsed.schemaVersion !== 5 &&
      parsed.schemaVersion !== 6 &&
      parsed.schemaVersion !== CURRENT_ADMIN_AUTH_SCHEMA_VERSION
    ) {
      return fallback;
    }

    const legacyRoleMap = new Map<string, string[]>();
    if (parsed.schemaVersion === 2 && Array.isArray(parsed.roles)) {
      for (const roleItem of parsed.roles) {
        if (isRecord(roleItem) && typeof roleItem.id === 'string') {
          const perms = Array.isArray(roleItem.daftarIzin)
            ? (roleItem.daftarIzin as string[])
            : [];
          legacyRoleMap.set(roleItem.id, perms);
        }
      }
    }

    const normalizedUsers: AdminUserAccount[] = Array.isArray(parsed.users)
      ? parsed.users
          .filter(isRecord)
          .map((item) => normalizeUserRecord(item, legacyRoleMap))
          .filter((item): item is AdminUserAccount => item !== null)
      : fallback.users;

    const users = ensureAtLeastOneOwner(
      normalizedUsers.length > 0 ? normalizedUsers : fallback.users
    );

    const activityLogs = Array.isArray(parsed.activityLogs)
      ? (parsed.activityLogs as AdminActivityLogItem[])
      : fallback.activityLogs;

    const storedOtpRecords =
      parsed.schemaVersion === CURRENT_ADMIN_AUTH_SCHEMA_VERSION
        ? sanitizeOtpRecordsMap(parsed.otpVerifiedRecords)
        : {};
    const otpVerifiedRecords: Record<string, string> = {
      ...cookieOtpRecords,
      ...storedOtpRecords,
    };

    const hasBrowserDocument = typeof document !== 'undefined';
    const hasAnyAuthCookie =
      !hasBrowserDocument ||
      Boolean(
        cookieSessionUserId ||
          readAdminCredentialsCookie() ||
          readWorkerAuthTokenCookie()
      );

    const storedSessionId =
      hasAnyAuthCookie &&
      typeof parsed.sessionUserId === 'string' &&
      users.some((u) => u.id === parsed.sessionUserId)
        ? parsed.sessionUserId
        : null;

    const sessionUserId =
      storedSessionId ??
      (cookieSessionUserId && users.some((u) => u.id === cookieSessionUserId)
        ? cookieSessionUserId
        : null);

    const result: PersistedAdminAuthPayload = {
      schemaVersion: CURRENT_ADMIN_AUTH_SCHEMA_VERSION,
      sessionUserId,
      users,
      activityLogs,
      otpVerifiedRecords,
    };

    if (parsed.schemaVersion !== CURRENT_ADMIN_AUTH_SCHEMA_VERSION) {
      saveAdminAuthState(result);
    }

    return result;
  } catch {
    return fallback;
  }
}

function saveAdminAuthState(payload: PersistedAdminAuthPayload): void {
  if (typeof window === 'undefined') return;
  try {
    writeLocalCacheItem(ADMIN_AUTH_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage serialization failures
  }
}

export interface CompleteAdminLoginOptions {
  markOtpVerified?: boolean;
  newPassword?: string;
  actionLabel?: string;
  preservedLastLoginAt?: string;
}

let suppressCookieAutoLoginUntilLoginScreen = false;

export function isCookieAutoLoginSuppressed(): boolean {
  return suppressCookieAutoLoginUntilLoginScreen;
}

export function clearLogoutAutoLoginSuppression(): void {
  suppressCookieAutoLoginUntilLoginScreen = false;
}

export type AdminAccountScopeFilter = 'all' | 'mine';

interface AdminAuthStoreState extends PersistedAdminAuthPayload {
  accountScopeFilter: AdminAccountScopeFilter;
  setAccountScopeFilter: (scope: AdminAccountScopeFilter) => void;
  login: (email: string, password: string) => { ok: boolean; message?: string };
  applyRemoteAuthenticatedSession: (
    user: RemoteAuthUserSummary,
    token: string,
    actionLabel?: string,
    options?: { skipActivityLog?: boolean; markCookieActive?: boolean }
  ) => { ok: boolean; message?: string };
  replaceAdminUsersAndLogsFromRemote: (payload: {
    adminUsers?: RemoteAuthUserSummary[];
    activityLogs?: AdminActivityLogItem[];
  }) => void;
  completeLoginSession: (
    userId: string,
    options?: CompleteAdminLoginOptions
  ) => { ok: boolean; message?: string };
  hasOtpHistoryForEmail: (email: string) => boolean;
  checkUserOtpRequirement: (user: AdminUserAccount, now?: number) => LoginOtpRequirementResult;
  verifyEmailTokenLogin: (
    urlToken: string,
    now?: number
  ) =>
    | {
        ok: true;
        user: AdminUserAccount;
        targetPath: string;
        purpose: OtpChallengePurpose;
      }
    | { ok: false; reason: string; message: string };
  verifyEmailOtpLogin: (
    otpCode: string,
    now?: number
  ) =>
    | {
        ok: true;
        user: AdminUserAccount;
        targetPath: string;
        purpose: OtpChallengePurpose;
      }
    | { ok: false; reason: string; message: string };
  inspectCookieAutoLogin: (now?: number) => CookieAutoLoginDecision;
  applyCookieAutoLogin: (now?: number) => CookieAutoLoginDecision;
  revokeExpiredSession: () => void;
  loginByBypass: () => { ok: boolean; message?: string };
  loginAsDemoUser: (userId: string) => { ok: boolean; message?: string };
  logout: () => void;

  getCurrentUser: () => AdminUserAccount | null;

  upsertUser: (user: AdminUserAccount) => void;
  updateOwnProfile: (input: {
    nama: string;
    email: string;
    divisi: string;
  }) => { ok: boolean; message?: string };
  changeOwnPassword: (input: {
    currentPassword: string;
    newPassword: string;
  }) => { ok: boolean; message?: string };
  changeOwnPasswordRemote: (input: {
    currentPassword: string;
    newPassword: string;
  }) => Promise<{ ok: boolean; message?: string }>;
  deleteUser: (userId: string) => void;

  recordActivity: (action: string, targetModule: string, targetLabel: string) => void;
  reloadFromStorage: () => void;
  resetAccessDefaults: () => void;
}

function persistFromState(state: AdminAuthStoreState): void {
  saveAdminAuthState({
    schemaVersion: CURRENT_ADMIN_AUTH_SCHEMA_VERSION,
    sessionUserId: state.sessionUserId,
    users: state.users,
    activityLogs: state.activityLogs,
    otpVerifiedRecords: state.otpVerifiedRecords,
  });
}

const initialAuth = loadAdminAuthState();
setActiveSessionUserId(initialAuth.sessionUserId);

export const useAdminAuthStore = create<AdminAuthStoreState>((set, get) => ({
  ...initialAuth,
  accountScopeFilter: 'all',

  setAccountScopeFilter: (scope) => {
    set({ accountScopeFilter: scope });
  },

  hasOtpHistoryForEmail: (email) => {
    const state = get();
    const cookieRecords =
      typeof window !== 'undefined' ? readAdminOtpRecordsCookie() : {};
    return (
      hasVerifiedOtpRecord(state.otpVerifiedRecords, email) ||
      hasVerifiedOtpRecord(cookieRecords, email)
    );
  },

  checkUserOtpRequirement: (user, now = Date.now()) => {
    const state = get();
    const cookieRecords =
      typeof window !== 'undefined' ? readAdminOtpRecordsCookie() : {};
    const credentialCookie =
      typeof window !== 'undefined' ? readAdminCredentialsCookie() : null;
    const mergedOtpRecords: Record<string, string> = {
      ...cookieRecords,
      ...state.otpVerifiedRecords,
    };
    return shouldRequireLoginOtp({
      user,
      otpRecords: mergedOtpRecords,
      credentialCookie,
      now,
    });
  },

  inspectCookieAutoLogin: (now = Date.now()) => {
    const state = get();
    const credentialCookie =
      typeof window !== 'undefined' ? readAdminCredentialsCookie() : null;
    const cookieRecords =
      typeof window !== 'undefined' ? readAdminOtpRecordsCookie() : {};
    const mergedOtpRecords: Record<string, string> = {
      ...cookieRecords,
      ...state.otpVerifiedRecords,
    };
    return evaluateCookieAutoLogin({
      users: state.users,
      credentialCookie,
      otpRecords: mergedOtpRecords,
      now,
    });
  },

  applyCookieAutoLogin: (now = Date.now()) => {
    const decision = get().inspectCookieAutoLogin(now);
    if (!decision.ok) {
      if (decision.shouldClearInvalidCookie) {
        clearAdminCredentialsCookie();
        clearAdminSessionCookie();
      } else if (decision.reason === 'otp-expired-30d') {
        clearAdminSessionCookie();
      }
      return decision;
    }

    get().completeLoginSession(decision.user.id, {
      markOtpVerified: true,
      actionLabel: 'Masuk otomatis melalui cookie terverifikasi',
    });
    return decision;
  },

  verifyEmailTokenLogin: (urlToken, now = Date.now()) => {
    const state = get();
    const cookiePayload =
      typeof window !== 'undefined' ? readAdminVerifyTokenCookie() : null;
    const verification = verifyEmailTokenWithCookie({
      urlToken,
      cookiePayload,
      users: state.users,
      now,
    });

    if (!verification.ok) {
      if (
        verification.reason === 'expired' ||
        verification.reason === 'mismatch' ||
        verification.reason === 'user-not-found'
      ) {
        clearAdminVerifyTokenCookie();
      }
      return {
        ok: false,
        reason: verification.reason,
        message: verification.message,
      };
    }

    clearAdminVerifyTokenCookie();
    const completion = get().completeLoginSession(verification.user.id, {
      markOtpVerified: true,
      actionLabel:
        verification.cookiePayload.purpose === 'forgot-password'
          ? 'Masuk ke panel admin (verifikasi tautan pemulihan)'
          : 'Masuk ke panel admin (verifikasi tautan email)',
    });

    if (!completion.ok) {
      return {
        ok: false,
        reason: 'completion-failed',
        message: completion.message ?? 'Gagal menyelesaikan autentikasi tautan verifikasi.',
      };
    }

    return {
      ok: true,
      user: verification.user,
      targetPath: sanitizeAdminReturnRoute(verification.cookiePayload.targetPath),
      purpose: verification.cookiePayload.purpose,
    };
  },

  verifyEmailOtpLogin: (otpCode, now = Date.now()) => {
    const state = get();
    const cookiePayload =
      typeof window !== 'undefined' ? readAdminVerifyTokenCookie() : null;
    const verification = verifyEmailOtpWithCookie({
      otpCode,
      cookiePayload,
      users: state.users,
      now,
    });

    if (!verification.ok) {
      if (
        verification.reason === 'expired' ||
        verification.reason === 'user-not-found'
      ) {
        clearAdminVerifyTokenCookie();
      }
      return {
        ok: false,
        reason: verification.reason,
        message: verification.message,
      };
    }

    clearAdminVerifyTokenCookie();
    const completion = get().completeLoginSession(verification.user.id, {
      markOtpVerified: true,
      actionLabel:
        verification.cookiePayload.purpose === 'forgot-password'
          ? 'Masuk ke panel admin (verifikasi OTP pemulihan)'
          : 'Masuk ke panel admin (verifikasi OTP email)',
    });

    if (!completion.ok) {
      return {
        ok: false,
        reason: 'completion-failed',
        message: completion.message ?? 'Gagal menyelesaikan autentikasi kode OTP.',
      };
    }

    return {
      ok: true,
      user: verification.user,
      targetPath: sanitizeAdminReturnRoute(verification.cookiePayload.targetPath),
      purpose: verification.cookiePayload.purpose,
    };
  },

  revokeExpiredSession: () => {
    clearRemoteAuthToken();
    setActiveSessionUserId(null);
    set({ sessionUserId: null });
    clearAdminSessionCookie();
    persistFromState(get());
  },

  applyRemoteAuthenticatedSession: (remoteUser, token, actionLabel, options) => {
    const state = get();
    if (token) {
      setRemoteAuthToken(token);
    }
    if (options?.markCookieActive || token) {
      setRemoteCookieSessionActive(true);
    }
    setActiveSessionUserId(remoteUser.id);
    suppressCookieAutoLoginUntilLoginScreen = false;
    const now = new Date().toISOString();
    const normalizedRemote = normalizeUserRecord({
      ...remoteUser,
      kataSandi: '',
      loginTerakhir: remoteUser.loginTerakhir ?? now,
    });
    if (!normalizedRemote) {
      return { ok: false, message: 'Data akun sesi tidak valid.' };
    }
    const existingIdx = state.users.findIndex((u) => u.id === normalizedRemote.id);
    const mergedUser: AdminUserAccount =
      existingIdx >= 0
        ? {
            ...normalizedRemote,
            kataSandi: state.users[existingIdx].kataSandi,
          }
        : normalizedRemote;
    const nextUsers =
      existingIdx >= 0
        ? state.users.map((u, idx) => (idx === existingIdx ? mergedUser : u))
        : [mergedUser, ...state.users];

    const logEntry: AdminActivityLogItem = {
      id: `log-${Date.now()}`,
      namaAktor: mergedUser.nama,
      peranAktor: getUserActorLabel(mergedUser),
      aksi: actionLabel ?? 'Masuk ke panel admin (Worker D1)',
      modulTarget: 'Autentikasi',
      labelTarget: mergedUser.email,
      waktu: now,
      createdByUserId: mergedUser.id,
    };

    const nextOtpRecords = recordVerifiedOtpEmail(state.otpVerifiedRecords, mergedUser.email, now);
    set({
      sessionUserId: mergedUser.id,
      users: nextUsers,
      activityLogs: options?.skipActivityLog
        ? state.activityLogs
        : [logEntry, ...state.activityLogs].slice(0, 40),
      otpVerifiedRecords: nextOtpRecords,
    });
    saveAdminSessionCookie(mergedUser.id);
    saveAdminOtpRecordsCookie(nextOtpRecords);
    persistFromState(get());
    return { ok: true };
  },

  replaceAdminUsersAndLogsFromRemote: (payload) => {
    const state = get();
    const existingById = new Map(state.users.map((u) => [u.id, u]));
    const nextUsers = Array.isArray(payload.adminUsers) && payload.adminUsers.length > 0
      ? ensureAtLeastOneOwner(
          payload.adminUsers
            .map((remoteUser) =>
              normalizeUserRecord({
                ...remoteUser,
                kataSandi: existingById.get(remoteUser.id)?.kataSandi ?? '',
              })
            )
            .filter((item): item is AdminUserAccount => item !== null)
        )
      : state.users;
    const nextLogs = Array.isArray(payload.activityLogs)
      ? payload.activityLogs
      : state.activityLogs;
    set({
      users: nextUsers,
      activityLogs: nextLogs,
    });
    persistFromState(get());
  },

  completeLoginSession: (userId, options) => {
    const state = get();
    const target = state.users.find((u) => u.id === userId);
    if (!target) {
      return { ok: false, message: 'Akun pengelola tidak ditemukan.' };
    }

    suppressCookieAutoLoginUntilLoginScreen = false;
    setActiveSessionUserId(target.id);
    const now = new Date().toISOString();
    const effectiveLastLoginAt = options?.preservedLastLoginAt ?? now;
    const nextPassword =
      typeof options?.newPassword === 'string' && options.newPassword.trim()
        ? options.newPassword.trim()
        : target.kataSandi;

    const nextUsers = state.users.map((u) =>
      u.id === target.id
        ? { ...u, kataSandi: nextPassword, loginTerakhir: effectiveLastLoginAt }
        : u
    );

    const nextOtpRecords = options?.markOtpVerified
      ? recordVerifiedOtpEmail(state.otpVerifiedRecords, target.email, effectiveLastLoginAt)
      : state.otpVerifiedRecords;

    const logEntry: AdminActivityLogItem = {
      id: `log-${Date.now()}`,
      namaAktor: target.nama,
      peranAktor: getUserActorLabel(target),
      aksi: options?.actionLabel ?? 'Masuk ke panel admin',
      modulTarget: 'Autentikasi',
      labelTarget: target.email,
      waktu: now,
      createdByUserId: target.id,
    };

    const nextLogs = [logEntry, ...state.activityLogs].slice(0, 40);
    set({
      sessionUserId: target.id,
      users: nextUsers,
      activityLogs: nextLogs,
      otpVerifiedRecords: nextOtpRecords,
    });

    saveAdminCredentialsCookie(target.email, nextPassword, effectiveLastLoginAt);
    saveAdminSessionCookie(target.id);
    if (options?.markOtpVerified) {
      saveAdminOtpRecordsCookie(nextOtpRecords);
    }
    persistFromState(get());
    return { ok: true };
  },

  login: (email, password) => {
    const state = get();
    const res = validateAdminLogin(state.users, email, password);
    if (!res.ok) {
      return { ok: false, message: res.message };
    }

    return get().completeLoginSession(res.user.id, {
      actionLabel: 'Masuk ke panel admin',
    });
  },

  loginByBypass: () => {
    const state = get();
    const target = state.users.find((u) => u.isOwner) ?? state.users[0];
    if (!target) {
      return { ok: false, message: 'Akun pengelola tidak ditemukan.' };
    }

    return get().completeLoginSession(target.id, {
      markOtpVerified: true,
      actionLabel: 'Masuk ke panel admin (bypass)',
    });
  },

  loginAsDemoUser: (userId) => {
    const state = get();
    const target = state.users.find((u) => u.id === userId);
    if (!target) {
      return { ok: false, message: 'Akun demo tidak ditemukan.' };
    }
    return get().login(target.email, target.kataSandi);
  },

  logout: () => {
    suppressCookieAutoLoginUntilLoginScreen = true;
    const user = get().getCurrentUser();
    const shouldNotifyRemote =
      typeof window !== 'undefined' &&
      resolveDataApiConfig().mode === 'remote' &&
      isRemoteSessionActive();
    clearRemoteAuthToken();
    setActiveSessionUserId(null);
    if (shouldNotifyRemote) {
      void logoutRemoteApi();
    }
    if (user) {
      const logEntry: AdminActivityLogItem = {
        id: `log-${Date.now()}`,
        namaAktor: user.nama,
        peranAktor: getUserActorLabel(user),
        aksi: 'Keluar dari sesi admin',
        modulTarget: 'Autentikasi',
        labelTarget: user.email,
        waktu: new Date().toISOString(),
        createdByUserId: user.id,
      };
      set({
        sessionUserId: null,
        accountScopeFilter: 'all',
        activityLogs: [logEntry, ...get().activityLogs].slice(0, 40),
      });
    } else {
      set({ sessionUserId: null, accountScopeFilter: 'all' });
    }
    clearAdminSessionCookie();
    clearAdminVerifyTokenCookie();
    persistFromState(get());
  },

  getCurrentUser: () => {
    const state = get();
    if (!state.sessionUserId) return null;
    const found = state.users.find((u) => u.id === state.sessionUserId) ?? null;
    if (!found) return null;
    if (found.loginTerakhir && isLastLoginBeyondMaxAge(found.loginTerakhir)) {
      return null;
    }
    return found;
  },

  upsertUser: (user) => {
    const state = get();
    const existing = state.users.find((u) => u.id === user.id);
    const actor = state.getCurrentUser();
    const preserveOwner = Boolean(existing?.isOwner);

    if (actor && !actor.isOwner && preserveOwner) {
      return;
    }

    if (
      actor &&
      !actor.isOwner &&
      existing &&
      getPageAccess(existing, 'pengguna') === 'editor'
    ) {
      return;
    }

    let normalizedAkses = preserveOwner
      ? structuredClone(OWNER_DEFAULT_ACCESS)
      : sanitizePageAccessList(user.akses);

    if (!preserveOwner && actor && !actor.isOwner) {
      normalizedAkses = normalizedAkses.map((rule) =>
        rule.halaman === 'pengguna' && rule.krendensial === 'editor'
          ? { ...rule, krendensial: 'view' }
          : rule
      );
    }

    const safeUser: AdminUserAccount = {
      id: user.id,
      nama: user.nama,
      email: user.email,
      kataSandi: user.kataSandi,
      isOwner: preserveOwner,
      divisi: user.divisi,
      akses: normalizedAkses,
      loginTerakhir: user.loginTerakhir ?? existing?.loginTerakhir ?? null,
    };

    const exists = Boolean(existing);
    const nextUsers = exists
      ? state.users.map((u) => (u.id === safeUser.id ? safeUser : u))
      : [...state.users, safeUser];
    set({ users: nextUsers });
    if (safeUser.id === state.sessionUserId) {
      saveAdminCredentialsCookie(safeUser.email, safeUser.kataSandi);
    }
    persistFromState(get());

    const remotePayload = {
      id: safeUser.id,
      nama: safeUser.nama,
      email: safeUser.email,
      divisi: safeUser.divisi,
      akses: safeUser.akses,
      ...(safeUser.kataSandi?.trim().length >= 6 ? { password: safeUser.kataSandi.trim() } : {}),
    };
    queueRemoteSync(() =>
      exists
        ? updateDataResource({ resource: 'admin-users', itemId: safeUser.id, payload: remotePayload })
        : createDataResource({ resource: 'admin-users', payload: remotePayload })
    );
  },

  updateOwnProfile: (input) => {
    const state = get();
    const current = state.getCurrentUser();
    if (!current) {
      return { ok: false, message: 'Sesi pengguna tidak aktif.' };
    }

    const nextNama = input.nama.trim();
    const nextEmail = input.email.trim().toLowerCase();
    const nextDivisi = input.divisi.trim() || current.divisi || 'Tim Studio';

    if (!nextNama) {
      return { ok: false, message: 'Nama lengkap wajib diisi.' };
    }
    if (!nextEmail) {
      return { ok: false, message: 'Email login wajib diisi.' };
    }
    if (
      state.users.some(
        (u) => u.id !== current.id && u.email.trim().toLowerCase() === nextEmail
      )
    ) {
      return { ok: false, message: 'Email ini sudah digunakan oleh pengguna lain.' };
    }

    const emailChanged = nextEmail !== current.email.trim().toLowerCase();
    const updatedUser: AdminUserAccount = {
      ...current,
      nama: nextNama,
      email: nextEmail,
      divisi: nextDivisi,
    };

    const nextUsers = state.users.map((u) => (u.id === current.id ? updatedUser : u));
    const nextOtpRecords =
      emailChanged && hasVerifiedOtpRecord(state.otpVerifiedRecords, current.email)
        ? recordVerifiedOtpEmail(
            state.otpVerifiedRecords,
            nextEmail,
            current.loginTerakhir ?? new Date().toISOString()
          )
        : state.otpVerifiedRecords;

    const logEntry: AdminActivityLogItem = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      namaAktor: updatedUser.nama,
      peranAktor: getUserActorLabel(updatedUser),
      aksi: 'Memperbarui profil akun sendiri',
      modulTarget: 'Pengaturan',
      labelTarget: updatedUser.email,
      waktu: new Date().toISOString(),
    };

    set({
      users: nextUsers,
      otpVerifiedRecords: nextOtpRecords,
      activityLogs: [logEntry, ...state.activityLogs].slice(0, 40),
    });

    if (!isRemoteSessionActive()) {
      saveAdminCredentialsCookie(
        updatedUser.email,
        updatedUser.kataSandi,
        updatedUser.loginTerakhir ?? undefined
      );
    }
    if (emailChanged) {
      saveAdminOtpRecordsCookie(nextOtpRecords);
    }
    persistFromState(get());

    queueRemoteSync(async () => {
      await updateDataResource({
        resource: 'admin-users',
        itemId: updatedUser.id,
        payload: {
          nama: updatedUser.nama,
          email: updatedUser.email,
          divisi: updatedUser.divisi,
        },
      });
    });
    return { ok: true };
  },

  changeOwnPassword: (input) => {
    const state = get();
    const current = state.getCurrentUser();
    if (!current) {
      return { ok: false, message: 'Sesi pengguna tidak aktif.' };
    }
    const isRemoteSession = isRemoteSessionActive();
    if (!isRemoteSession && input.currentPassword !== current.kataSandi) {
      return { ok: false, message: 'Kata sandi saat ini tidak sesuai.' };
    }
    const nextPassword = input.newPassword.trim();
    if (!nextPassword || nextPassword.length < (isRemoteSession ? 6 : 3)) {
      return {
        ok: false,
        message: isRemoteSession
          ? 'Kata sandi baru minimal 6 karakter.'
          : 'Kata sandi baru minimal 3 karakter.',
      };
    }
    if (nextPassword === (isRemoteSession ? input.currentPassword : current.kataSandi)) {
      return {
        ok: false,
        message: 'Kata sandi baru tidak boleh sama dengan kata sandi saat ini.',
      };
    }

    const updatedUser: AdminUserAccount = {
      ...current,
      kataSandi: nextPassword,
    };
    const nextUsers = state.users.map((u) => (u.id === current.id ? updatedUser : u));
    const logEntry: AdminActivityLogItem = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      namaAktor: updatedUser.nama,
      peranAktor: getUserActorLabel(updatedUser),
      aksi: 'Mengubah kata sandi akun sendiri',
      modulTarget: 'Pengaturan',
      labelTarget: updatedUser.email,
      waktu: new Date().toISOString(),
    };

    set({
      users: nextUsers,
      activityLogs: [logEntry, ...state.activityLogs].slice(0, 40),
    });
    saveAdminCredentialsCookie(
      updatedUser.email,
      updatedUser.kataSandi,
      updatedUser.loginTerakhir ?? undefined
    );
    persistFromState(get());

    queueRemoteSync(async () => {
      await changeRemotePassword(input.currentPassword, nextPassword);
    });
    return { ok: true };
  },

  changeOwnPasswordRemote: async (input) => {
    const state = get();
    const current = state.getCurrentUser();
    if (!current) {
      return { ok: false, message: 'Sesi pengguna tidak aktif.' };
    }
    if (!input.currentPassword) {
      return { ok: false, message: 'Kata sandi saat ini wajib diisi.' };
    }
    const nextPassword = input.newPassword.trim();
    if (!nextPassword || nextPassword.length < 6) {
      return { ok: false, message: 'Kata sandi baru minimal 6 karakter.' };
    }
    if (nextPassword === input.currentPassword) {
      return {
        ok: false,
        message: 'Kata sandi baru tidak boleh sama dengan kata sandi saat ini.',
      };
    }

    const remoteRes = await changeRemotePassword(input.currentPassword, nextPassword);
    if (!remoteRes.ok) {
      return {
        ok: false,
        message: remoteRes.error ?? 'Gagal mengganti kata sandi pada Worker.',
      };
    }

    const latestState = get();
    const latestCurrent = latestState.getCurrentUser() ?? current;
    const updatedUser: AdminUserAccount = {
      ...latestCurrent,
      kataSandi: '',
    };
    const nextUsers = latestState.users.map((u) =>
      u.id === updatedUser.id ? updatedUser : u
    );
    const logEntry: AdminActivityLogItem = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      namaAktor: updatedUser.nama,
      peranAktor: getUserActorLabel(updatedUser),
      aksi: 'Mengubah kata sandi akun sendiri',
      modulTarget: 'Pengaturan',
      labelTarget: updatedUser.email,
      waktu: new Date().toISOString(),
    };

    set({
      users: nextUsers,
      activityLogs: [logEntry, ...latestState.activityLogs].slice(0, 40),
    });
    persistFromState(get());
    return { ok: true };
  },

  deleteUser: (userId) => {
    const state = get();
    const target = state.users.find((u) => u.id === userId);
    if (!target || target.isOwner || target.id === state.sessionUserId) {
      return;
    }
    set({ users: state.users.filter((u) => u.id !== userId) });
    persistFromState(get());

    queueRemoteSync(() => deleteDataResource({ resource: 'admin-users', itemId: userId }));
  },

  recordActivity: (action, targetModule, targetLabel) => {
    const user = get().getCurrentUser();
    const entry: AdminActivityLogItem = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      namaAktor: user?.nama ?? 'Sistem',
      peranAktor: getUserActorLabel(user),
      aksi: action,
      modulTarget: targetModule,
      labelTarget: targetLabel,
      waktu: new Date().toISOString(),
      ...(user?.id ? { createdByUserId: user.id } : {}),
    };
    set({ activityLogs: [entry, ...get().activityLogs].slice(0, 40) });
    persistFromState(get());
  },

  reloadFromStorage: () => {
    const reloaded = loadAdminAuthState();
    setActiveSessionUserId(reloaded.sessionUserId);
    set(reloaded);
  },

  resetAccessDefaults: () => {
    const currentId = get().sessionUserId;
    const defaultUsers = structuredClone(DEFAULT_ADMIN_USERS);
    const keptSession =
      currentId && defaultUsers.some((u) => u.id === currentId)
        ? currentId
        : defaultUsers[0]?.id ?? null;
    setActiveSessionUserId(keptSession);
    set({
      sessionUserId: keptSession,
      users: defaultUsers,
      activityLogs: structuredClone(DEFAULT_ACTIVITY_LOGS),
      otpVerifiedRecords: {},
    });
    persistFromState(get());
  },
}));

registerStoreReloadHandler(() => {
  useAdminAuthStore.getState().reloadFromStorage();
});

if (typeof window !== 'undefined') {
  subscribeLocalCacheChange(ADMIN_AUTH_STORAGE_KEY, () => {
    useAdminAuthStore.setState(loadAdminAuthState());
  });
}

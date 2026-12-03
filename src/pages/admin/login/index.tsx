import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  Clock,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { Button } from '../../../components/ui/button';
import { FormField, Input } from '../../../components/ui/form-controls';
import { RouteLoadingFallback } from '../../../components/ui/route-loading-fallback';
import { useDocumentTitle } from '../../../hooks/use-document-title';
import {
  clearAdminVerifyTokenCookie,
  readAdminCredentialsCookie,
  readAdminOtpThrottleState,
  readAdminVerifyTokenCookie,
  saveAdminOtpThrottleState,
  saveAdminVerifyTokenCookie,
  type AdminOtpThrottleState,
} from '../../../lib/admin-auth-cookie';
import { evaluateAdminBypassAttempt } from '../../../lib/admin-bypass';
import {
  OTP_DURATION_LABEL,
  OTP_PIN_LENGTH,
  OTP_REVERIFY_MAX_AGE_DAYS,
  challengeFromPendingCookie,
  createOtpChallenge,
  evaluateOtpSendGuard,
  evaluateOtpVerifyGuard,
  formatOtpRemainingTime,
  formatThrottleWaitLabel,
  getOtpRemainingSeconds,
  getOtpSendWaitSeconds,
  isLastLoginBeyondMaxAge,
  recordOtpSendSuccess,
  recordOtpVerifyFailure,
  recordOtpVerifySuccess,
  sendAdminOtpEmail,
  toPendingEmailVerificationCookie,
  type AdminOtpChallenge,
} from '../../../lib/admin-otp';
import { useCachedMediaSrc } from '../../../lib/media-cache';
import {
  ADMIN_PENDING_ROUTE_STORAGE_KEY,
  sanitizeAdminReturnRoute,
} from '../../../lib/pull-to-refresh-logic';
import { validateAdminLogin } from '../../../lib/rbac';
import {
  isExternalHref,
  resolveAdminLoginHref,
  resolveAdminPostLoginHref,
  resolvePublicHomeHref,
} from '../../../lib/site-url';
import {
  clearLogoutAutoLoginSuppression,
  isCookieAutoLoginSuppressed,
  useAdminAuthStore,
} from '../../../store/admin-auth-store';
import {
  fetchRemoteCurrentUser,
  getRemoteAuthToken,
  isRemoteSessionActive,
  loginWithRemoteApi,
  resolveDataApiConfig,
  setupRemotePassword,
} from '../../../lib/data-repository';
import { hydrateAdminStoresFromRemoteApi } from '../../../store/hydrate-stores';
import { useSiteContentStore } from '../../../store/site-content-store';

type AuthMode = 'login' | 'setup-password' | 'login-verify' | 'forgot-email' | 'forgot-verify';
type AuthRouteStatus = 'idle' | 'verifying' | 'verified' | 'failed';

const EMPTY_OTP_DIGITS = ['', '', '', ''] as const;

function GoogleAuthIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-4 shrink-0"
    >
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export default function AdminLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const businessConfig = useSiteContentStore((state) => state.businessConfig);
  const {
    namaMerek: brandName,
    alamat: address,
  } = businessConfig;

  const sessionUserId = useAdminAuthStore((state) => state.sessionUserId);
  const users = useAdminAuthStore((state) => state.users);
  const completeLoginSession = useAdminAuthStore((state) => state.completeLoginSession);
  const applyRemoteAuthenticatedSession = useAdminAuthStore(
    (state) => state.applyRemoteAuthenticatedSession
  );
  const checkUserOtpRequirement = useAdminAuthStore((state) => state.checkUserOtpRequirement);
  const verifyEmailTokenLogin = useAdminAuthStore((state) => state.verifyEmailTokenLogin);
  const verifyEmailOtpLogin = useAdminAuthStore((state) => state.verifyEmailOtpLogin);
  const revokeExpiredSession = useAdminAuthStore((state) => state.revokeExpiredSession);
  const loginByBypass = useAdminAuthStore((state) => state.loginByBypass);
  const logout = useAdminAuthStore((state) => state.logout);

  const darkLogoSrc = useCachedMediaSrc('/logo-white.webp') ?? '/logo-white.webp';
  const showcaseImageSrc =
    useCachedMediaSrc('/images/atelier-studio-craft.webp') ?? '/images/atelier-studio-craft.webp';

  useDocumentTitle(`Masuk Panel Admin | ${brandName}`, undefined, {
    robots: 'noindex, nofollow',
  });

  const savedCredentials = useMemo(() => readAdminCredentialsCookie(), []);
  const bypassErrorFromState =
    (location.state as { bypassError?: string } | null)?.bypassError ?? null;
  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const otpQueryReason = searchParams.get('otp');
  const urlTokenParam = searchParams.get('token');
  const normalizedPathname = location.pathname.replace(/\/+$/, '') || '/';
  const isAuthVerifyRoute =
    normalizedPathname === '/auth' || normalizedPathname === '/admin/auth';

  const initialPendingState = useMemo(() => {
    if (isAuthVerifyRoute) {
      return {
        mode: 'login' as AuthMode,
        challenge: null as AdminOtpChallenge | null,
        expiredNotice: null as string | null,
      };
    }
    const cookie = readAdminVerifyTokenCookie();
    if (!cookie) {
      return {
        mode: 'login' as AuthMode,
        challenge: null as AdminOtpChallenge | null,
        expiredNotice: null as string | null,
      };
    }
    const now = Date.now();
    if (cookie.expiresAt <= now) {
      clearAdminVerifyTokenCookie();
      return {
        mode: (cookie.purpose === 'forgot-password' ? 'forgot-email' : 'login') as AuthMode,
        challenge: null as AdminOtpChallenge | null,
        expiredNotice: 'Kode OTP dan verifikasi telah kedaluwarsa. Silakan masuk kembali.',
      };
    }
    const matchedUser = users.find((u) => u.id === cookie.userId);
    const restored = challengeFromPendingCookie(cookie, matchedUser?.nama ?? 'Pengelola Studio');
    if (!restored) {
      clearAdminVerifyTokenCookie();
      return {
        mode: 'login' as AuthMode,
        challenge: null as AdminOtpChallenge | null,
        expiredNotice: null as string | null,
      };
    }
    return {
      mode: (cookie.purpose === 'forgot-password' ? 'forgot-verify' : 'login-verify') as AuthMode,
      challenge: restored,
      expiredNotice: null as string | null,
    };
  }, [isAuthVerifyRoute, users]);

  const [authMode, setAuthMode] = useState<AuthMode>(initialPendingState.mode);
  const [email, setEmail] = useState(
    () => initialPendingState.challenge?.email ?? savedCredentials?.email ?? ''
  );
  const [password, setPassword] = useState(() => savedCredentials?.password ?? '');
  const [showPassword, setShowPassword] = useState(false);
  const [otpDigits, setOtpDigits] = useState<string[]>(() => [...EMPTY_OTP_DIGITS]);
  const [activeChallenge, setActiveChallenge] = useState<AdminOtpChallenge | null>(
    initialPendingState.challenge
  );
  const [activeVerifyReason, setActiveVerifyReason] = useState<
    'first-time' | 'expired-30d' | 'fresh'
  >('first-time');
  const [verifyNowMs, setVerifyNowMs] = useState(() => Date.now());
  const [otpThrottleState, setOtpThrottleState] = useState<AdminOtpThrottleState>(() =>
    readAdminOtpThrottleState()
  );
  const [isSendingLink, setIsSendingLink] = useState(false);
  const [authRouteStatus, setAuthRouteStatus] = useState<AuthRouteStatus>(() =>
    isAuthVerifyRoute ? 'verifying' : 'idle'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(
    () => bypassErrorFromState ?? initialPendingState.expiredNotice
  );
  const [infoMessage, setInfoMessage] = useState<string | null>(() =>
    otpQueryReason === 'expired'
      ? `Terakhir login melebihi ${OTP_REVERIFY_MAX_AGE_DAYS} hari. Silakan masuk kembali untuk verifikasi.`
      : null
  );
  const processedAuthKeyRef = useRef<string | null>(null);
  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const loginHref = resolveAdminLoginHref();

  const isRemoteMode = resolveDataApiConfig().mode === 'remote';
  const accountScopeFilter = useAdminAuthStore((state) => state.accountScopeFilter);
  const rawSessionUser = users.find((u) => u.id === sessionUserId) ?? null;
  const isSessionExpired30d = Boolean(
    rawSessionUser?.loginTerakhir && isLastLoginBeyondMaxAge(rawSessionUser.loginTerakhir)
  );
  const activeUser =
    isSessionExpired30d || (isRemoteMode && !isRemoteSessionActive()) ? null : rawSessionUser;

  const suppressedCookieAutoLoginAtMountRef = useRef(isCookieAutoLoginSuppressed());

  useEffect(() => {
    clearLogoutAutoLoginSuppression();
  }, []);

  useLayoutEffect(() => {
    if (isSessionExpired30d) {
      revokeExpiredSession();
      setInfoMessage(
        `Terakhir login melebihi ${OTP_REVERIFY_MAX_AGE_DAYS} hari. Silakan masuk kembali untuk verifikasi.`
      );
    }
  }, [isSessionExpired30d, revokeExpiredSession]);

  const bypassAttempt = useMemo(
    () =>
      evaluateAdminBypassAttempt(users, {
        pathname: location.pathname,
        search: location.search,
        hash: location.hash,
      }),
    [users, location.pathname, location.search, location.hash]
  );

  useEffect(() => {
    if (bypassErrorFromState) {
      setErrorMessage(bypassErrorFromState);
    }
  }, [bypassErrorFromState]);

  const isVerifyPendingMode = authMode === 'login-verify' || authMode === 'forgot-verify';
  const activeVerifyEmail = (activeChallenge?.email ?? email).trim().toLowerCase();

  const resendWaitSeconds = useMemo(
    () => getOtpSendWaitSeconds(otpThrottleState, activeVerifyEmail, verifyNowMs),
    [otpThrottleState, activeVerifyEmail, verifyNowMs]
  );

  const verifyGuard = useMemo(
    () => evaluateOtpVerifyGuard(otpThrottleState, activeVerifyEmail, verifyNowMs),
    [otpThrottleState, activeVerifyEmail, verifyNowMs]
  );

  useEffect(() => {
    if (!isVerifyPendingMode && resendWaitSeconds <= 0 && verifyGuard.allowed) return;
    setVerifyNowMs(Date.now());
    const intervalId = window.setInterval(() => {
      setVerifyNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [isVerifyPendingMode, resendWaitSeconds, verifyGuard.allowed]);

  const remainingVerifySeconds = useMemo(
    () => (activeChallenge ? getOtpRemainingSeconds(activeChallenge.expiresAt, verifyNowMs) : 0),
    [activeChallenge, verifyNowMs]
  );
  const isVerifyExpired = Boolean(activeChallenge && remainingVerifySeconds <= 0);

  // Auto-return to initial Email & Password / Forgot form once OTP expires,
  // preserving persisted anti-DDoS counters & cooldowns intact.
  useEffect(() => {
    if (!isVerifyPendingMode || !activeChallenge || !isVerifyExpired) return;
    clearAdminVerifyTokenCookie();
    const returnMode: AuthMode =
      activeChallenge.purpose === 'forgot-password' ? 'forgot-email' : 'login';
    setActiveChallenge(null);
    setOtpDigits([...EMPTY_OTP_DIGITS]);
    setAuthMode(returnMode);
    setInfoMessage(null);
    setErrorMessage(
      'Kode OTP telah kedaluwarsa. Silakan masuk kembali untuk meminta verifikasi baru.'
    );
  }, [isVerifyPendingMode, activeChallenge, isVerifyExpired]);

  useEffect(() => {
    if (!isVerifyPendingMode) return;
    const timer = window.setTimeout(() => {
      otpInputRefs.current[0]?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isVerifyPendingMode, activeChallenge?.token]);

  const persistThrottle = useCallback((nextState: AdminOtpThrottleState) => {
    setOtpThrottleState(nextState);
    saveAdminOtpThrottleState(nextState);
  }, []);

  const navigateAfterAuth = (destinationPath: string) => {
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(ADMIN_PENDING_ROUTE_STORAGE_KEY);
      } catch {
        // Ignore storage restrictions
      }
    }

    const postLoginHref = resolveAdminPostLoginHref(destinationPath);
    if (isExternalHref(postLoginHref) && typeof window !== 'undefined') {
      window.location.replace(postLoginHref);
      return;
    }
    navigate(postLoginHref, { replace: true });
  };

  const queryNextRoute = useMemo(() => {
    const raw = searchParams.get('next');
    return raw ? raw : null;
  }, [searchParams]);

  const storedPendingRoute = (() => {
    if (typeof window === 'undefined') return null;
    try {
      return window.sessionStorage.getItem(ADMIN_PENDING_ROUTE_STORAGE_KEY);
    } catch {
      return null;
    }
  })();

  const targetPath = sanitizeAdminReturnRoute(
    queryNextRoute ?? (location.state as { from?: string } | null)?.from ?? storedPendingRoute
  );

  useLayoutEffect(() => {
    if (!bypassAttempt.active) return;

    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(ADMIN_PENDING_ROUTE_STORAGE_KEY);
      } catch {
        // Ignore storage restrictions
      }
    }

    if (bypassAttempt.ok) {
      if (activeUser?.id !== bypassAttempt.user.id) {
        loginByBypass();
      }
      navigateAfterAuth(sanitizeAdminReturnRoute(bypassAttempt.cleanTargetPath));
      return;
    }

    if (activeUser) {
      logout();
    }
    setErrorMessage(bypassAttempt.message);
    navigate(loginHref, {
      replace: true,
      state: { bypassError: bypassAttempt.message },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bypassAttempt, activeUser, loginByBypass, logout, navigate, loginHref]);

  useLayoutEffect(() => {
    if (bypassAttempt.active) return;
    if (!isAuthVerifyRoute) {
      setAuthRouteStatus('idle');
      return;
    }

    const pendingCookie = readAdminVerifyTokenCookie();
    if (activeUser && !pendingCookie) {
      setAuthRouteStatus('verified');
      navigateAfterAuth(targetPath);
      return;
    }

    const attemptKey = `${location.pathname}${location.search}`;
    if (processedAuthKeyRef.current === attemptKey) {
      return;
    }
    processedAuthKeyRef.current = attemptKey;

    if (!urlTokenParam || !urlTokenParam.trim()) {
      setAuthRouteStatus('failed');
      setErrorMessage(
        'Token verifikasi tidak ditemukan pada tautan. Silakan masuk ulang untuk mendapatkan verifikasi baru.'
      );
      setInfoMessage(null);
      return;
    }

    const res = verifyEmailTokenLogin(urlTokenParam);
    if (res.ok) {
      const nextThrottle = recordOtpVerifySuccess(
        readAdminOtpThrottleState(),
        res.user.email,
        Date.now()
      );
      persistThrottle(nextThrottle);
      setAuthRouteStatus('verified');
      setErrorMessage(null);
      navigateAfterAuth(res.targetPath || targetPath);
      return;
    }

    setAuthRouteStatus('failed');
    setInfoMessage(null);
    setErrorMessage(res.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    bypassAttempt.active,
    isAuthVerifyRoute,
    urlTokenParam,
    location.pathname,
    location.search,
    activeUser,
    verifyEmailTokenLogin,
  ]);

  useEffect(() => {
    if (
      !isRemoteMode ||
      isAuthVerifyRoute ||
      bypassAttempt.active ||
      activeUser ||
      suppressedCookieAutoLoginAtMountRef.current
    ) {
      return;
    }

    let cancelled = false;
    void (async () => {
      const meRes = await fetchRemoteCurrentUser({ allowCookieSession: true });
      if (cancelled || !meRes.ok) return;
      applyRemoteAuthenticatedSession(
        meRes.user,
        getRemoteAuthToken() ?? '',
        undefined,
        { skipActivityLog: true, markCookieActive: true }
      );
      await hydrateAdminStoresFromRemoteApi({
        mine: accountScopeFilter === 'mine',
        allowCookieSession: true,
        forceFull: true,
      }).catch(() => {});
      if (!cancelled) {
        navigateAfterAuth(targetPath);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isRemoteMode,
    isAuthVerifyRoute,
    bypassAttempt.active,
    activeUser,
    accountScopeFilter,
    targetPath,
  ]);

  const resolvedPostLoginHref = resolveAdminPostLoginHref(targetPath);

  useLayoutEffect(() => {
    if (!activeUser || bypassAttempt.active || isAuthVerifyRoute) return;
    if (!isExternalHref(resolvedPostLoginHref) || typeof window === 'undefined') return;
    try {
      window.sessionStorage.removeItem(ADMIN_PENDING_ROUTE_STORAGE_KEY);
    } catch {
      // Ignore storage restrictions
    }
    window.location.replace(resolvedPostLoginHref);
  }, [activeUser, bypassAttempt.active, isAuthVerifyRoute, resolvedPostLoginHref]);

  if (bypassAttempt.active) {
    return <RouteLoadingFallback fullViewport immediate />;
  }

  if (isAuthVerifyRoute && (authRouteStatus === 'verifying' || authRouteStatus === 'verified')) {
    return <RouteLoadingFallback fullViewport immediate />;
  }

  if (activeUser && !isAuthVerifyRoute) {
    if (isExternalHref(resolvedPostLoginHref)) {
      return <RouteLoadingFallback fullViewport immediate />;
    }
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(ADMIN_PENDING_ROUTE_STORAGE_KEY);
      } catch {
        // Ignore storage restrictions
      }
    }
    return <Navigate to={resolvedPostLoginHref} replace />;
  }

  const issueAndSendVerificationLink = async (params: {
    userId: string;
    userEmail: string;
    userName: string;
    purpose: 'login' | 'forgot-password';
    nextMode: 'login-verify' | 'forgot-verify';
    verifyReason?: 'first-time' | 'expired-30d' | 'fresh';
  }) => {
    const now = Date.now();
    const latestThrottle = readAdminOtpThrottleState();
    setOtpThrottleState(latestThrottle);

    const guard = evaluateOtpSendGuard(latestThrottle, params.userEmail, now);
    if (!guard.allowed) {
      setVerifyNowMs(now);
      setInfoMessage(null);
      setErrorMessage(guard.message);
      return;
    }

    const challenge = createOtpChallenge({
      email: params.userEmail,
      userId: params.userId,
      userName: params.userName,
      purpose: params.purpose,
      now,
      targetPath,
    });

    setIsSendingLink(true);
    setErrorMessage(null);
    setInfoMessage(null);

    const sendResult = await sendAdminOtpEmail(challenge, brandName);
    setIsSendingLink(false);

    if (!sendResult.ok) {
      setErrorMessage(sendResult.message);
      return;
    }

    const sentAt = Date.now();
    const nextThrottle = recordOtpSendSuccess(latestThrottle, challenge.email, sentAt);
    persistThrottle(nextThrottle.state);

    saveAdminVerifyTokenCookie(toPendingEmailVerificationCookie(challenge, targetPath));
    setActiveChallenge(challenge);
    setActiveVerifyReason(params.verifyReason ?? 'first-time');
    setOtpDigits([...EMPTY_OTP_DIGITS]);
    setVerifyNowMs(sentAt);
    setAuthMode(params.nextMode);
  };

  const handleOpenForgotPassword = () => {
    clearAdminVerifyTokenCookie();
    setErrorMessage(null);
    setInfoMessage(null);
    setActiveChallenge(null);
    setOtpDigits([...EMPTY_OTP_DIGITS]);
    setAuthMode('forgot-email');
  };

  const handleBackToLogin = () => {
    clearAdminVerifyTokenCookie();
    processedAuthKeyRef.current = null;
    setErrorMessage(null);
    setInfoMessage(null);
    setActiveChallenge(null);
    setOtpDigits([...EMPTY_OTP_DIGITS]);
    setAuthRouteStatus('idle');
    setAuthMode('login');
    if (isAuthVerifyRoute) {
      navigate(loginHref, { replace: true });
    }
  };

  const handleResendLink = async () => {
    if (isSendingLink || !activeChallenge) return;
    await issueAndSendVerificationLink({
      userId: activeChallenge.userId,
      userEmail: activeChallenge.email,
      userName: activeChallenge.userName,
      purpose: activeChallenge.purpose,
      nextMode: authMode === 'forgot-verify' ? 'forgot-verify' : 'login-verify',
    });
  };

  const handleOtpDigitChange = (index: number, rawValue: string) => {
    const cleanDigit = rawValue.replace(/\D/g, '').slice(-1);
    setOtpDigits((prev) => {
      const next = [...prev];
      next[index] = cleanDigit;
      return next;
    });
    setErrorMessage(null);
    if (cleanDigit && index < OTP_PIN_LENGTH - 1) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpDigitKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace') {
      if (otpDigits[index]) {
        setOtpDigits((prev) => {
          const next = [...prev];
          next[index] = '';
          return next;
        });
        setErrorMessage(null);
      } else if (index > 0) {
        event.preventDefault();
        setOtpDigits((prev) => {
          const next = [...prev];
          next[index - 1] = '';
          return next;
        });
        otpInputRefs.current[index - 1]?.focus();
      }
      return;
    }
    if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      otpInputRefs.current[index - 1]?.focus();
      return;
    }
    if (event.key === 'ArrowRight' && index < OTP_PIN_LENGTH - 1) {
      event.preventDefault();
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pastedDigits = event.clipboardData.getData('text').replace(/\D/g, '');
    if (!pastedDigits) return;
    event.preventDefault();
    const nextDigits = Array.from({ length: OTP_PIN_LENGTH }, (_, idx) => pastedDigits[idx] ?? '');
    setOtpDigits(nextDigits);
    setErrorMessage(null);
    const focusIdx = Math.min(pastedDigits.length, OTP_PIN_LENGTH) - 1;
    if (focusIdx >= 0) {
      otpInputRefs.current[focusIdx]?.focus();
    }
  };

  const handleVerifyOtp = () => {
    const now = Date.now();
    const targetEmail = activeVerifyEmail;
    const latestThrottle = readAdminOtpThrottleState();
    setOtpThrottleState(latestThrottle);

    const guard = evaluateOtpVerifyGuard(latestThrottle, targetEmail, now);
    if (!guard.allowed) {
      setVerifyNowMs(now);
      setErrorMessage(guard.message);
      return;
    }

    const combinedOtp = otpDigits.join('').trim();
    if (combinedOtp.length < OTP_PIN_LENGTH) {
      setErrorMessage('Masukkan 4 digit kode OTP terlebih dahulu.');
      const firstEmptyIdx = otpDigits.findIndex((d) => !d);
      otpInputRefs.current[firstEmptyIdx >= 0 ? firstEmptyIdx : 0]?.focus();
      return;
    }

    const res = verifyEmailOtpLogin(combinedOtp, now);
    if (res.ok) {
      const nextThrottle = recordOtpVerifySuccess(latestThrottle, res.user.email, now);
      persistThrottle(nextThrottle);
      setErrorMessage(null);
      navigateAfterAuth(res.targetPath || targetPath);
      return;
    }

    if (res.reason === 'expired' || res.reason === 'missing-cookie') {
      clearAdminVerifyTokenCookie();
      const returnMode: AuthMode =
        activeChallenge?.purpose === 'forgot-password' ? 'forgot-email' : 'login';
      setActiveChallenge(null);
      setOtpDigits([...EMPTY_OTP_DIGITS]);
      setAuthMode(returnMode);
      setErrorMessage(res.message);
      return;
    }

    if (res.reason === 'mismatch') {
      const failure = recordOtpVerifyFailure(latestThrottle, targetEmail, now);
      persistThrottle(failure.state);
      setVerifyNowMs(now);
      setOtpDigits([...EMPTY_OTP_DIGITS]);

      if (failure.invalidated) {
        clearAdminVerifyTokenCookie();
        const returnMode: AuthMode =
          activeChallenge?.purpose === 'forgot-password' ? 'forgot-email' : 'login';
        setActiveChallenge(null);
        setAuthMode(returnMode);
        setErrorMessage(failure.message);
        return;
      }

      setErrorMessage(failure.message);
      window.setTimeout(() => {
        otpInputRefs.current[0]?.focus();
      }, 20);
      return;
    }

    setErrorMessage(res.message);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSendingLink) return;

    if (isAuthVerifyRoute && authRouteStatus === 'failed') {
      handleBackToLogin();
      return;
    }

    setErrorMessage(null);
    setInfoMessage(null);

    if (authMode === 'login-verify' || authMode === 'forgot-verify') {
      handleVerifyOtp();
      return;
    }

    if (authMode === 'forgot-email') {
      if (isRemoteMode) {
        setInfoMessage(
          'Pemulihan kata sandi pada mode Worker D1 dilakukan oleh Owner melalui menu Pengaturan > Akses & Tim.'
        );
        return;
      }
      const normalizedEmail = email.trim().toLowerCase();
      if (!normalizedEmail) {
        setErrorMessage('Masukkan email pengelola terlebih dahulu.');
        return;
      }
      const matched = users.find((u) => u.email.trim().toLowerCase() === normalizedEmail);
      if (!matched) {
        setErrorMessage('Email pengelola tidak terdaftar dalam sistem.');
        return;
      }
      await issueAndSendVerificationLink({
        userId: matched.id,
        userEmail: matched.email,
        userName: matched.nama,
        purpose: 'forgot-password',
        nextMode: 'forgot-verify',
      });
      return;
    }

    if (isRemoteMode) {
      const normalizedEmail = email.trim().toLowerCase();
      if (!normalizedEmail || !password) {
        setErrorMessage('Email pengelola dan kata sandi wajib diisi.');
        return;
      }

      setIsSendingLink(true);
      if (authMode === 'setup-password') {
        if (password.trim().length < 6) {
          setIsSendingLink(false);
          setErrorMessage('Kata sandi aktivasi minimal 6 karakter.');
          return;
        }
        const setupRes = await setupRemotePassword(normalizedEmail, password.trim());
        if (!setupRes.ok) {
          setIsSendingLink(false);
          setErrorMessage(setupRes.error);
          return;
        }
        applyRemoteAuthenticatedSession(
          setupRes.user,
          setupRes.token,
          'Aktivasi akun & masuk ke panel admin'
        );
        await hydrateAdminStoresFromRemoteApi({
          mine: accountScopeFilter === 'mine',
          allowCookieSession: true,
          forceFull: true,
        }).catch(() => {});
        setIsSendingLink(false);
        navigateAfterAuth(targetPath);
        return;
      }

      const remoteRes = await loginWithRemoteApi(normalizedEmail, password);
      if (!remoteRes.ok) {
        setIsSendingLink(false);
        if (remoteRes.requiresPasswordSetup) {
          setAuthMode('setup-password');
          setPassword('');
          setInfoMessage(
            'Akun Anda belum memiliki kata sandi aktif pada Worker D1. Masukkan kata sandi baru (minimal 6 karakter) untuk mengaktifkan akses.'
          );
          return;
        }
        setErrorMessage(remoteRes.error);
        return;
      }

      applyRemoteAuthenticatedSession(remoteRes.user, remoteRes.token, 'Masuk ke panel admin');
      await hydrateAdminStoresFromRemoteApi({
        mine: accountScopeFilter === 'mine',
        allowCookieSession: true,
        forceFull: true,
      }).catch(() => {});
      setIsSendingLink(false);
      navigateAfterAuth(targetPath);
      return;
    }

    const res = validateAdminLogin(users, email, password);
    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }

    const otpRequirement = checkUserOtpRequirement(res.user);
    if (otpRequirement.required) {
      await issueAndSendVerificationLink({
        userId: res.user.id,
        userEmail: res.user.email,
        userName: res.user.nama,
        purpose: 'login',
        nextMode: 'login-verify',
        verifyReason: otpRequirement.reason,
      });
      return;
    }

    const loginRes = completeLoginSession(res.user.id, {
      markOtpVerified: true,
      actionLabel: 'Masuk ke panel admin',
    });
    if (!loginRes.ok) {
      setErrorMessage(loginRes.message ?? 'Gagal masuk ke panel admin.');
      return;
    }

    navigateAfterAuth(targetPath);
  };

  const isSubmitDisabled =
    isSendingLink || (isVerifyPendingMode && !verifyGuard.allowed);

  const submitButtonContent = isSendingLink ? (
    <>
      <Loader2 className="size-4 animate-spin shrink-0" aria-hidden="true" />
      <span>{authMode === 'setup-password' ? 'Mengaktifkan...' : authMode === 'login' ? 'Memverifikasi...' : 'Mengirim OTP...'}</span>
    </>
  ) : isAuthVerifyRoute && authRouteStatus === 'failed' ? (
    <span>Kembali ke Halaman Masuk</span>
  ) : authMode === 'setup-password' ? (
    <span>Aktifkan Kata Sandi & Masuk</span>
  ) : authMode === 'forgot-email' ? (
    <span>Kirim Kode OTP</span>
  ) : isVerifyPendingMode ? (
    <span>
      {!verifyGuard.allowed
        ? `Tunggu (${formatThrottleWaitLabel(verifyGuard.retryAfterSeconds)})`
        : 'Verifikasi'}
    </span>
  ) : (
    <>
      <GoogleAuthIcon />
      <span>Masuk</span>
    </>
  );

  const headingTitle =
    isAuthVerifyRoute && authRouteStatus === 'failed'
      ? 'Verifikasi Gagal'
      : authMode === 'setup-password'
        ? 'Aktivasi Kata Sandi Admin'
        : authMode === 'login-verify'
          ? activeVerifyReason === 'expired-30d'
            ? 'Verifikasi Ulang OTP'
            : 'Verifikasi OTP Masuk'
          : authMode === 'forgot-email' || authMode === 'forgot-verify'
            ? 'Pemulihan Akses Admin'
            : 'Masuk Panel Admin';

  return (
    <div className="h-screen supports-[height:100dvh]:h-dvh overflow-hidden w-full grid grid-cols-1 lg:grid-cols-12 bg-[var(--bg)] text-[var(--text)]">
      <aside
        aria-label={`Identitas ${brandName}`}
        className="hidden lg:flex lg:col-span-6 xl:col-span-7 relative overflow-hidden bg-[#191816] text-[#f2f0ec] flex-col justify-between p-10 xl:p-14"
      >
        <img
          src={showcaseImageSrc}
          alt="Suasana pengerjaan furniture dan interior custom Shansus Dzar Indonesia"
          referrerPolicy="no-referrer"
          onError={(event) => {
            event.currentTarget.style.display = 'none';
          }}
          className="pointer-events-none absolute inset-0 size-full object-cover opacity-55"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141311] via-[#141311]/75 to-[#141311]/50"
        />

        <div className="relative z-10 flex items-center justify-start gap-4">
          <span className="text-xs text-white/75 whitespace-nowrap">
            Workshop &amp; Interior Custom · {address.kabupaten}
          </span>
        </div>

        <div className="relative z-10 max-w-xl my-auto py-10">
          <div className="flex flex-col items-start gap-4">
            <div className="size-16 xl:size-20 rounded-[var(--radius-lg)] border border-white/15 bg-black/35 backdrop-blur-xs p-2.5 flex items-center justify-center shrink-0">
              <img
                src={darkLogoSrc}
                alt={`Logo ${brandName}`}
                className="size-full object-contain select-none"
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <p className="text-2xl xl:text-3xl font-semibold tracking-tight text-white leading-tight">
                {brandName}
              </p>
              <h2 className="text-base xl:text-lg font-medium text-white/85 leading-snug">
                Interior Design &amp; Building
              </h2>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-white/70">
          <p className="leading-relaxed">{address.alamatLengkap}</p>
        </div>
      </aside>

      <div className="lg:col-span-6 xl:col-span-5 flex flex-col h-full min-h-0 overflow-hidden bg-[var(--bg)]">
        <main className="app-scroll-region relative flex-1 min-h-0 flex flex-col overflow-y-auto overflow-x-hidden overscroll-y-contain">
          {/* Mobile 4:3 Hero Image Backdrop with Smooth Gradient */}
          <div
            aria-hidden="true"
            className="pointer-events-none lg:hidden absolute inset-x-0 top-0 w-full aspect-[4/3] overflow-hidden bg-[var(--bg)]"
          >
            <img
              src={showcaseImageSrc}
              alt=""
              referrerPolicy="no-referrer"
              onError={(event) => {
                event.currentTarget.style.display = 'none';
              }}
              className="size-full object-cover"
            />
            <div className="absolute -inset-x-px -bottom-px h-[75%] bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/90 to-transparent" />
          </div>

          <div className="relative z-10 w-full max-w-md mx-auto mt-auto mb-0 lg:my-auto pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pt-[max(8.5rem,env(safe-area-inset-top))] pb-14 lg:py-8 sm:px-8 lg:px-10 space-y-5 lg:space-y-6">
            <h1
              id="admin-login-heading"
              className="text-2xl lg:text-3xl font-semibold tracking-tight text-[var(--text)] leading-tight text-center"
            >
              {headingTitle}
            </h1>

            {errorMessage && (
              <div
                role="alert"
                data-testid="login-error-alert"
                className="p-3.5 rounded-[var(--radius-md)] border border-[var(--danger-border)] bg-[var(--danger-surface)] text-xs font-medium text-[var(--danger)]"
              >
                {errorMessage}
              </div>
            )}

            {infoMessage && (
              <div
                role="status"
                aria-live="polite"
                data-testid="login-info-status"
                className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-muted)] text-xs font-medium text-[var(--text)]"
              >
                {infoMessage}
              </div>
            )}

            <form
              id="admin-login-form"
              aria-label="Formulir masuk panel admin"
              onSubmit={handleSubmit}
              className="p-0 lg:p-7 lg:rounded-[var(--radius-lg)] lg:border lg:border-[var(--border)] lg:border-t-2 lg:border-t-[var(--form-card-line)] lg:bg-[var(--surface)] lg:shadow-[var(--shadow-sm)] space-y-4"
            >
              {isAuthVerifyRoute && authRouteStatus === 'failed' ? (
                <div
                  data-testid="auth-verify-failed-panel"
                  className="text-xs leading-relaxed text-[var(--text-muted)] text-center py-2"
                >
                  Tautan verifikasi tidak berlaku atau sudah kedaluwarsa ({OTP_DURATION_LABEL}).
                </div>
              ) : isVerifyPendingMode ? (
                <div
                  data-testid="email-verification-pending-section"
                  className="space-y-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      data-testid="back-to-login-button"
                      onClick={handleBackToLogin}
                      className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
                    >
                      Kembali
                    </button>
                    <span
                      data-testid="verify-countdown-timer"
                      className={[
                        'inline-flex items-center gap-1.5 text-xs font-medium tabular-nums',
                        isVerifyExpired ? 'text-[var(--danger)]' : 'text-[var(--text-muted)]',
                      ].join(' ')}
                    >
                      <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                      {formatOtpRemainingTime(remainingVerifySeconds)}
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    <label
                      htmlFor="otp-digit-0"
                      className="block text-sm font-medium text-[var(--text)] text-center"
                    >
                      Kode OTP
                    </label>
                    <div
                      role="group"
                      aria-label="Kolom input 4 digit kode OTP"
                      className="grid grid-cols-4 gap-2.5 sm:gap-3"
                    >
                      {otpDigits.map((digit, idx) => (
                        <input
                          key={`otp-box-${idx}`}
                          ref={(el) => {
                            otpInputRefs.current[idx] = el;
                          }}
                          id={`otp-digit-${idx}`}
                          data-testid={`otp-digit-${idx}`}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                          maxLength={1}
                          aria-label={`Digit ${idx + 1} kode OTP`}
                          value={digit}
                          disabled={isSendingLink || !verifyGuard.allowed}
                          onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                          onKeyDown={(e) => handleOtpDigitKeyDown(idx, e)}
                          onPaste={handleOtpPaste}
                          className="h-12 sm:h-13 w-full rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] text-center text-lg sm:text-xl font-semibold tabular-nums text-[var(--text)] transition-colors duration-150 focus:outline-none focus:border-[var(--border-strong)] disabled:opacity-55 disabled:cursor-not-allowed"
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-center pt-0.5">
                    <button
                      type="button"
                      data-testid="resend-verification-button"
                      disabled={isSendingLink || resendWaitSeconds > 0}
                      onClick={() => void handleResendLink()}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <RefreshCw
                        className={['size-3.5 shrink-0', isSendingLink ? 'animate-spin' : ''].join(' ')}
                        aria-hidden="true"
                      />
                      <span>
                        {resendWaitSeconds > 0
                          ? `Kirim ulang (${formatThrottleWaitLabel(resendWaitSeconds)})`
                          : 'Kirim ulang'}
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <FormField
                    id="admin-email"
                    label="Email Pengelola"
                    required
                    labelAction={
                      authMode !== 'login' ? (
                        <button
                          type="button"
                          data-testid="back-to-login-button"
                          onClick={handleBackToLogin}
                          className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
                        >
                          Kembali ke masuk
                        </button>
                      ) : undefined
                    }
                  >
                    <Input
                      id="admin-email"
                      type="email"
                      autoComplete="username"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </FormField>

                  {(authMode === 'login' || authMode === 'setup-password') && (
                    <div className="space-y-1.5">
                      <FormField
                        id="admin-password"
                        label={authMode === 'setup-password' ? 'Kata Sandi Baru (Min. 6 Karakter)' : 'Kata Sandi'}
                        required
                        labelAction={
                          authMode === 'login' ? (
                            <button
                              type="button"
                              data-testid="forgot-password-button"
                              onClick={handleOpenForgotPassword}
                              className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
                            >
                              Lupa kata sandi?
                            </button>
                          ) : undefined
                        }
                      >
                        <div className="relative">
                          <Input
                            id="admin-password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete={authMode === 'setup-password' ? 'new-password' : 'current-password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className="pr-11"
                          />
                          <button
                            type="button"
                            aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                            onClick={() => setShowPassword((prev) => !prev)}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center size-9 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                          >
                            {showPassword ? (
                              <EyeOff className="size-4" aria-hidden="true" />
                            ) : (
                              <Eye className="size-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </FormField>
                    </div>
                  )}
                </>
              )}

              <div className="hidden lg:block pt-2">
                <Button
                  type="submit"
                  variant="secondary"
                  size="lg"
                  fullWidth
                  disabled={isSubmitDisabled}
                  data-testid="desktop-login-submit"
                  className="border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-muted)] font-semibold shadow-[var(--shadow-sm)] gap-2.5"
                >
                  {submitButtonContent}
                </Button>
              </div>
            </form>

            <div className="hidden lg:flex justify-center">
              {(() => {
                const publicHomeHref = resolvePublicHomeHref('/');
                const linkClass =
                  'inline-flex items-center justify-center py-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] no-underline transition-colors';
                return isExternalHref(publicHomeHref) ? (
                  <a
                    href={publicHomeHref}
                    data-testid="desktop-back-to-home"
                    className={linkClass}
                  >
                    Kembali Ke Beranda
                  </a>
                ) : (
                  <Link
                    to={publicHomeHref}
                    data-testid="desktop-back-to-home"
                    className={linkClass}
                  >
                    Kembali Ke Beranda
                  </Link>
                );
              })()}
            </div>
          </div>
        </main>

        {/* Mobile Bottom Navigation dedicated to Login Action */}
        <nav
          aria-label="Aksi masuk seluler"
          className="lg:hidden shrink-0 bg-transparent pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-3"
        >
          <Button
            type="submit"
            form="admin-login-form"
            variant="secondary"
            size="lg"
            fullWidth
            disabled={isSubmitDisabled}
            data-testid="mobile-login-bottom-submit"
            className="!bg-white !text-[#18181b] hover:!bg-[#f4f4f5] !border !border-[#d4d4d8] dark:!border-transparent font-semibold shadow-[var(--shadow-sm)] gap-2.5"
          >
            {submitButtonContent}
          </Button>

          {(() => {
            const publicHomeHref = resolvePublicHomeHref('/');
            const linkClass =
              'inline-flex items-center justify-center py-0.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] no-underline transition-colors';
            return isExternalHref(publicHomeHref) ? (
              <a
                href={publicHomeHref}
                data-testid="mobile-back-to-home"
                className={linkClass}
              >
                Kembali Ke Beranda
              </a>
            ) : (
              <Link
                to={publicHomeHref}
                data-testid="mobile-back-to-home"
                className={linkClass}
              >
                Kembali Ke Beranda
              </Link>
            );
          })()}
        </nav>

        <footer className="hidden lg:block shrink-0 px-8 lg:px-10 pb-10 xl:pb-14 text-center">
          <p data-testid="desktop-login-copyright" className="text-xs text-[var(--text-muted)]">
            © {new Date().getFullYear()} {brandName}
          </p>
        </footer>
      </div>
    </div>
  );
}

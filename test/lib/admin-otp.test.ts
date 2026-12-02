import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createSqliteD1Database } from '../../src/server/sqlite-d1';
import {
  AUTH_TOKEN_LENGTH,
  OTP_DURATION_LABEL,
  OTP_DURATION_MINUTES,
  OTP_DURATION_MS,
  OTP_MAX_GLOBAL_SENDS_WINDOW,
  OTP_MAX_SENDS_PER_EMAIL_WINDOW,
  OTP_MAX_WRONG_VERIFY_ATTEMPTS,
  OTP_PIN_LENGTH,
  OTP_RATE_WINDOW_MS,
  OTP_REVERIFY_MAX_AGE_DAYS,
  OTP_REVERIFY_MAX_AGE_MS,
  buildEmailJsOtpParams,
  buildEmailVerificationUrl,
  challengeFromPendingCookie,
  createEmptyOtpThrottleState,
  createOtpChallenge,
  evaluateCookieAutoLogin,
  evaluateOtpSendGuard,
  evaluateOtpVerifyGuard,
  formatOtpRemainingTime,
  generateAuthVerificationToken,
  generateNumericOtpCode,
  getOtpRemainingSeconds,
  hasVerifiedOtpRecord,
  isEmailJsClientConfigured,
  isLastLoginBeyondMaxAge,
  isValidAuthVerificationToken,
  isValidOtpPinCode,
  recordOtpSendSuccess,
  recordOtpVerifyFailure,
  recordOtpVerifySuccess,
  recordVerifiedOtpEmail,
  resolveEmailJsConfig,
  sendAdminOtpEmail,
  shouldRequireLoginOtp,
  toPendingEmailVerificationCookie,
  verifyEmailOtpWithCookie,
  verifyEmailTokenWithCookie,
} from '../../src/lib/admin-otp';
import { loadSqlSeedFixtures } from '../helpers/sql-test-fixtures';

const ROOT_DIR = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

test('EmailJS credentials are not hardcoded in source or HTML template and are configured via environment variables', () => {
  const otpSrc = readProjectFile('src/lib/admin-otp.ts');
  const htmlTemplate = readProjectFile('public/email/otp-verification.html');
  const envExample = readProjectFile('.env.example');

  assert.doesNotMatch(otpSrc, /vxafEqI4kvqA34s1I/);
  assert.doesNotMatch(otpSrc, /'auto-mail'/);
  assert.doesNotMatch(otpSrc, /'otp-mail'/);
  assert.doesNotMatch(htmlTemplate, /vxafEqI4kvqA34s1I/);
  assert.doesNotMatch(htmlTemplate, /auto-mail/);
  assert.doesNotMatch(htmlTemplate, /otp-mail/);

  const workerSrc = readProjectFile('cloudflare/worker.js');
  const cloudflareReadme = readProjectFile('cloudflare/README.md');

  assert.doesNotMatch(envExample, /^VITE_EMAILJS_SERVICE_ID=/m);
  assert.doesNotMatch(envExample, /^VITE_EMAILJS_TEMPLATE_ID=/m);
  assert.doesNotMatch(envExample, /^VITE_EMAILJS_PUBLIC_KEY=/m);
  assert.doesNotMatch(envExample, /^EMAILJS_PRIVATE_KEY=/m);
  assert.doesNotMatch(envExample, /^EMAILJS_SERVICE_ID=/m);
  assert.doesNotMatch(envExample, /^EMAILJS_TEMPLATE_ID=/m);
  assert.doesNotMatch(envExample, /^EMAILJS_PUBLIC_KEY=/m);
  assert.doesNotMatch(envExample, /^VITE_EMAILJS_ENDPOINT=/m);
  assert.match(workerSrc, /EMAILJS_PRIVATE_KEY/);
  assert.match(cloudflareReadme, /EMAILJS_SERVICE_ID/);
  assert.match(cloudflareReadme, /EMAILJS_PRIVATE_KEY/);

  const emptyConfig = resolveEmailJsConfig({
    serviceId: '',
    templateId: '',
    publicKey: '',
    endpoint: '/api/email/send-otp',
  });
  assert.equal(isEmailJsClientConfigured(emptyConfig), false);

  const validConfig = resolveEmailJsConfig({
    serviceId: 'svc_test',
    templateId: 'tpl_test',
    publicKey: 'pk_test',
    endpoint: 'javascript:alert(1)',
  });
  assert.equal(isEmailJsClientConfigured(validConfig), true);
  assert.equal(validConfig.endpoint, '');

  const prevMode = process.env.VITE_DATA_API_MODE;
  const prevBase = process.env.VITE_DATA_API_BASE;
  process.env.VITE_DATA_API_MODE = 'remote';
  process.env.VITE_DATA_API_BASE = 'https://app.shansusdzar.workers.dev/api/data';
  try {
    const remoteDefault = resolveEmailJsConfig({});
    assert.equal(remoteDefault.endpoint, 'https://app.shansusdzar.workers.dev/api/email/send-otp');
  } finally {
    if (prevMode === undefined) delete process.env.VITE_DATA_API_MODE;
    else process.env.VITE_DATA_API_MODE = prevMode;
    if (prevBase === undefined) delete process.env.VITE_DATA_API_BASE;
    else process.env.VITE_DATA_API_BASE = prevBase;
  }

  assert.equal(AUTH_TOKEN_LENGTH, 12);
  assert.equal(OTP_DURATION_MINUTES, 3);
  assert.equal(OTP_DURATION_MS, 180_000);
  assert.equal(OTP_DURATION_LABEL, '3 menit');
});

test('sendAdminOtpEmail prefers secure server proxy, falls back cleanly to client env, and fails closed when unconfigured', async () => {
  const challenge = createOtpChallenge({
    email: 'shansusdzar@gmail.com',
    userId: 'usr-hilman',
    userName: 'Hilman Aziz Napis',
    purpose: 'login',
    now: 1_700_000_000_000,
    token: 'Xy7Kl9Mn2Pq4',
    otpCode: '7391',
  });

  // 1. Server proxy handles delivery when configured
  let serverCalled = false;
  const serverRes = await sendAdminOtpEmail(challenge, 'Shansus Dzar Indonesia', {
    env: { endpoint: '/api/email/send-otp', serviceId: '', templateId: '', publicKey: '' },
    fetchImpl: async (input) => {
      serverCalled = String(input) === '/api/email/send-otp';
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  assert.equal(serverCalled, true);
  assert.deepEqual(serverRes, { ok: true });

  // 2. Server returns 503 fallbackToClient -> uses VITE_EMAILJS_* client config
  let clientArgs: { serviceId: string; templateId: string; publicKey: string } | null = null;
  const clientRes = await sendAdminOtpEmail(challenge, 'Shansus Dzar Indonesia', {
    env: {
      endpoint: '/api/email/send-otp',
      serviceId: 'svc_env',
      templateId: 'tpl_env',
      publicKey: 'pk_env',
    },
    fetchImpl: async () =>
      new Response(JSON.stringify({ ok: false, fallbackToClient: true }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    emailJsSendImpl: async (serviceId, templateId, _params, opts) => {
      clientArgs = { serviceId, templateId, publicKey: opts.publicKey };
      return { status: 200, text: 'OK' };
    },
  });
  assert.deepEqual(clientRes, { ok: true });
  assert.deepEqual(clientArgs, {
    serviceId: 'svc_env',
    templateId: 'tpl_env',
    publicKey: 'pk_env',
  });

  // 3. Unconfigured server + unconfigured client fails closed
  const unconfiguredRes = await sendAdminOtpEmail(challenge, 'Shansus Dzar Indonesia', {
    env: { endpoint: '/api/email/send-otp', serviceId: '', templateId: '', publicKey: '' },
    fetchImpl: async () =>
      new Response(JSON.stringify({ ok: false, fallbackToClient: true }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  assert.equal(unconfiguredRes.ok, false);
  if (!unconfiguredRes.ok) {
    assert.match(unconfiguredRes.message, /belum dikonfigurasi/i);
  }
});

test('generateAuthVerificationToken produces CSPRNG 12-character alphanumeric tokens and rejects invalid formats', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 30; i += 1) {
    const token = generateAuthVerificationToken();
    assert.match(token, /^[A-Za-z0-9]{12}$/);
    assert.equal(isValidAuthVerificationToken(token), true);
    seen.add(token);
  }
  assert.ok(seen.size >= 29);

  assert.equal(isValidAuthVerificationToken('abc'), false);
  assert.equal(isValidAuthVerificationToken('ab3xK9pQ2mZ!'), false);
  assert.equal(isValidAuthVerificationToken('ab3xK9pQ2mZ78'), false);
  assert.equal(isValidAuthVerificationToken(null), false);
});

test('createOtpChallenge and verifyEmailTokenWithCookie enforce 3-minute expiration and synced cookie verification', async () => {
  const { adminUsers } = await loadSqlSeedFixtures();
  const startMs = 1_700_000_000_000;
  const challenge = createOtpChallenge({
    email: '  Shansusdzar@Gmail.COM ',
    userId: 'usr-hilman',
    userName: 'Hilman Aziz Napis',
    purpose: 'login',
    now: startMs,
    token: 'Ab3xK9pQ2mZ7',
    targetPath: '/admin/proyek',
  });

  assert.equal(challenge.email, 'shansusdzar@gmail.com');
  assert.equal(challenge.token, 'Ab3xK9pQ2mZ7');
  assert.equal(
    challenge.verifyUrl,
    'https://login.shansusdzar.com/auth?token=Ab3xK9pQ2mZ7'
  );
  assert.equal(challenge.expiresAt - challenge.createdAt, 180_000);

  assert.equal(getOtpRemainingSeconds(challenge.expiresAt, startMs), 180);
  assert.equal(formatOtpRemainingTime(180), '03:00');
  assert.equal(formatOtpRemainingTime(65), '01:05');
  assert.equal(formatOtpRemainingTime(0), '00:00');

  const cookiePayload = toPendingEmailVerificationCookie(challenge);

  const validEarly = verifyEmailTokenWithCookie({
    urlToken: 'Ab3xK9pQ2mZ7',
    cookiePayload,
    users: adminUsers,
    now: startMs + 60_000,
  });
  assert.equal(validEarly.ok, true);
  if (validEarly.ok) {
    assert.equal(validEarly.user.id, 'usr-hilman');
    assert.equal(validEarly.cookiePayload.targetPath, '/admin/proyek');
  }

  const validBoundary = verifyEmailTokenWithCookie({
    urlToken: 'Ab3xK9pQ2mZ7',
    cookiePayload,
    users: adminUsers,
    now: startMs + 180_000,
  });
  assert.equal(validBoundary.ok, true);

  const missingToken = verifyEmailTokenWithCookie({
    urlToken: '',
    cookiePayload,
    users: adminUsers,
    now: startMs + 5_000,
  });
  assert.equal(missingToken.ok, false);
  if (!missingToken.ok) assert.equal(missingToken.reason, 'missing-token');

  const invalidFormat = verifyEmailTokenWithCookie({
    urlToken: '1234',
    cookiePayload,
    users: adminUsers,
    now: startMs + 5_000,
  });
  assert.equal(invalidFormat.ok, false);
  if (!invalidFormat.ok) assert.equal(invalidFormat.reason, 'invalid-token-format');

  const missingCookie = verifyEmailTokenWithCookie({
    urlToken: 'Ab3xK9pQ2mZ7',
    cookiePayload: null,
    users: adminUsers,
    now: startMs + 5_000,
  });
  assert.equal(missingCookie.ok, false);
  if (!missingCookie.ok) assert.equal(missingCookie.reason, 'missing-cookie');

  const mismatch = verifyEmailTokenWithCookie({
    urlToken: 'Zz9yY8xX7wW6',
    cookiePayload,
    users: adminUsers,
    now: startMs + 5_000,
  });
  assert.equal(mismatch.ok, false);
  if (!mismatch.ok) assert.equal(mismatch.reason, 'mismatch');

  const expired = verifyEmailTokenWithCookie({
    urlToken: 'Ab3xK9pQ2mZ7',
    cookiePayload,
    users: adminUsers,
    now: startMs + 180_001,
  });
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.reason, 'expired');
});

test('OTP verified record helpers detect first-time unrecorded login and persist verified accounts', () => {
  const initialRecords: Record<string, string> = {};
  assert.equal(hasVerifiedOtpRecord(initialRecords, 'shansusdzar@gmail.com'), false);

  const updated = recordVerifiedOtpEmail(
    initialRecords,
    ' Shansusdzar@Gmail.COM ',
    '2026-12-01T20:00:00.000Z'
  );
  assert.equal(hasVerifiedOtpRecord(updated, 'shansusdzar@gmail.com'), true);
  assert.equal(hasVerifiedOtpRecord(updated, 'other@shansusdzar.com'), false);
});

test('generateNumericOtpCode produces 4-digit CSPRNG codes and verifyEmailOtpWithCookie verifies both OTP and instant verify link within 3 minutes', async () => {
  const { adminUsers } = await loadSqlSeedFixtures();
  assert.equal(OTP_PIN_LENGTH, 4);
  for (let i = 0; i < 30; i += 1) {
    const pin = generateNumericOtpCode();
    assert.match(pin, /^\d{4}$/);
    assert.equal(isValidOtpPinCode(pin), true);
  }
  assert.equal(isValidOtpPinCode('123'), false);
  assert.equal(isValidOtpPinCode('12a4'), false);
  assert.equal(isValidOtpPinCode(null), false);

  const startMs = 1_700_000_000_000;
  const challenge = createOtpChallenge({
    email: 'shansusdzar@gmail.com',
    userId: 'usr-hilman',
    userName: 'Hilman Aziz Napis',
    purpose: 'login',
    now: startMs,
    token: 'Ab3xK9pQ2mZ7',
    otpCode: '4829',
    targetPath: '/admin/proyek',
  });
  assert.equal(challenge.otpCode, '4829');

  const cookiePayload = toPendingEmailVerificationCookie(challenge);
  assert.equal(cookiePayload.otpCode, '4829');
  const restored = challengeFromPendingCookie(cookiePayload, 'Hilman Aziz Napis');
  assert.equal(restored?.otpCode, '4829');
  assert.equal(restored?.token, 'Ab3xK9pQ2mZ7');

  const validOtp = verifyEmailOtpWithCookie({
    otpCode: '4829',
    cookiePayload,
    users: adminUsers,
    now: startMs + 45_000,
  });
  assert.equal(validOtp.ok, true);

  const wrongOtp = verifyEmailOtpWithCookie({
    otpCode: '0000',
    cookiePayload,
    users: adminUsers,
    now: startMs + 45_000,
  });
  assert.equal(wrongOtp.ok, false);
  if (!wrongOtp.ok) assert.equal(wrongOtp.reason, 'mismatch');

  const invalidOtpFormat = verifyEmailOtpWithCookie({
    otpCode: '12',
    cookiePayload,
    users: adminUsers,
    now: startMs + 45_000,
  });
  assert.equal(invalidOtpFormat.ok, false);
  if (!invalidOtpFormat.ok) assert.equal(invalidOtpFormat.reason, 'invalid-otp-format');

  const expiredOtp = verifyEmailOtpWithCookie({
    otpCode: '4829',
    cookiePayload,
    users: adminUsers,
    now: startMs + 180_001,
  });
  assert.equal(expiredOtp.ok, false);
  if (!expiredOtp.ok) assert.equal(expiredOtp.reason, 'expired');
});

test('Anti-DDoS throttle enforces progressive cooldowns, per-email/global window caps, and 5-attempt lockout surviving expiry', () => {
  const email = 'shansusdzar@gmail.com';
  let t0 = 1_700_000_000_000;
  let state = createEmptyOtpThrottleState();

  assert.equal(OTP_MAX_SENDS_PER_EMAIL_WINDOW, 3);
  assert.equal(OTP_MAX_GLOBAL_SENDS_WINDOW, 6);
  assert.equal(OTP_MAX_WRONG_VERIFY_ATTEMPTS, 5);

  // Send #1 -> 30s cooldown
  assert.equal(evaluateOtpSendGuard(state, email, t0).allowed, true);
  const send1 = recordOtpSendSuccess(state, email, t0);
  state = send1.state;
  assert.equal(send1.cooldownSeconds, 30);

  const blockedDuringCooldown1 = evaluateOtpSendGuard(state, email, t0 + 10_000);
  assert.equal(blockedDuringCooldown1.allowed, false);
  if (!blockedDuringCooldown1.allowed) {
    assert.equal(blockedDuringCooldown1.reason, 'cooldown');
    assert.equal(blockedDuringCooldown1.retryAfterSeconds, 20);
  }

  // Even after OTP expires 3 minutes later (180s), send history stays preserved and next cooldown jumps to 60s
  const tAfterExpiry = t0 + 181_000;
  assert.equal(evaluateOtpSendGuard(state, email, tAfterExpiry).allowed, true);
  const send2 = recordOtpSendSuccess(state, email, tAfterExpiry);
  state = send2.state;
  assert.equal(send2.cooldownSeconds, 60);

  // Wait 60s -> Send #3 sets 120s cooldown and hits per-email 3x limit in 15-min window
  const t3 = tAfterExpiry + 61_000;
  assert.equal(evaluateOtpSendGuard(state, email, t3).allowed, true);
  const send3 = recordOtpSendSuccess(state, email, t3);
  state = send3.state;
  assert.equal(send3.cooldownSeconds, 120);

  // Even after 121s cooldown passes, still blocked by 3x per 15-min email cap
  const blockedByEmailCap = evaluateOtpSendGuard(state, email, t3 + 121_000);
  assert.equal(blockedByEmailCap.allowed, false);
  if (!blockedByEmailCap.allowed) {
    assert.equal(blockedByEmailCap.reason, 'email-limit');
  }

  // Sliding window unlocks after 15 minutes from oldest send
  const afterWindow = t0 + OTP_RATE_WINDOW_MS + 1_000;
  // Note send2 & send3 were within 15 mins (<3), so now allowed
  assert.equal(evaluateOtpSendGuard(state, email, afterWindow).allowed, true);

  // Global cross-account cap (6 sends) blocks other emails too
  let multiEmailState = createEmptyOtpThrottleState();
  for (let i = 0; i < OTP_MAX_GLOBAL_SENDS_WINDOW; i += 1) {
    multiEmailState = recordOtpSendSuccess(multiEmailState, `admin${i}@shansusdzar.com`, t0 + i * 1_000).state;
  }
  const globalBlocked = evaluateOtpSendGuard(multiEmailState, 'fresh@shansusdzar.com', t0 + 10_000);
  assert.equal(globalBlocked.allowed, false);
  if (!globalBlocked.allowed) {
    assert.equal(globalBlocked.reason, 'global-limit');
  }

  // Wrong OTP brute-force protection: 5 failures trigger lockout + session invalidation
  let verifyState = createEmptyOtpThrottleState();
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const res = recordOtpVerifyFailure(verifyState, email, t0 + attempt * 1_000);
    verifyState = res.state;
    assert.equal(res.locked, false);
    assert.equal(res.invalidated, false);
    assert.equal(res.remainingAttempts, 5 - attempt);
  }
  const fifth = recordOtpVerifyFailure(verifyState, email, t0 + 5_000);
  verifyState = fifth.state;
  assert.equal(fifth.locked, true);
  assert.equal(fifth.invalidated, true);
  assert.equal(evaluateOtpVerifyGuard(verifyState, email, t0 + 60_000).allowed, false);
  assert.equal(evaluateOtpSendGuard(verifyState, email, t0 + 60_000).allowed, false);

  const cleared = recordOtpVerifySuccess(verifyState, email, t0 + 400_000);
  assert.equal(evaluateOtpVerifyGuard(cleared, email, t0 + 400_000).allowed, true);
});

test('buildEmailJsOtpParams includes 4-digit OTP and instant verification URL, email template renders both, and login page has minimal right verification UI with zero placeholders', () => {
  const challenge = createOtpChallenge({
    email: 'shansusdzar@gmail.com',
    userId: 'usr-hilman',
    userName: 'Hilman Aziz Napis',
    purpose: 'login',
    now: 1_700_000_000_000,
    token: 'Xy7Kl9Mn2Pq4',
    otpCode: '7391',
  });

  const expectedUrl = buildEmailVerificationUrl('Xy7Kl9Mn2Pq4');
  assert.equal(expectedUrl, 'https://login.shansusdzar.com/auth?token=Xy7Kl9Mn2Pq4');

  const params = buildEmailJsOtpParams(challenge, 'Shansus Dzar Indonesia');
  assert.equal(params.to_email, 'shansusdzar@gmail.com');
  assert.equal(params.otp_code, '7391');
  assert.equal(params.otp, '7391');
  assert.equal(params.code, '7391');
  assert.equal(params.auth_token, 'Xy7Kl9Mn2Pq4');
  assert.equal(params.verify_url, expectedUrl);
  assert.equal(params.auth_url, expectedUrl);
  assert.equal(params.login_url, expectedUrl);
  assert.equal(params.reply_to, 'shansusdzar@gmail.com');
  assert.equal(params.from_name, 'Shansus Dzar Indonesia');
  assert.equal(params.expires_in, '3 menit');
  assert.match(params.subject, /7391/);

  const html = readProjectFile('public/email/otp-verification.html');
  assert.match(html, /\{\{otp_code\}\}/);
  assert.match(html, /\{\{to_name\}\}/);
  assert.match(html, /\{\{to_email\}\}/);
  assert.match(html, /\{\{expires_in\}\}/);
  assert.match(html, /\{\{valid_until\}\}/);
  assert.match(html, /\{\{verify_url\}\}/);
  assert.match(html, /logo-gelap\.webp/);
  assert.match(html, /bgcolor="#191816"/);
  assert.match(html, /mailto:shansusdzar@gmail\.com/);
  assert.match(html, /Verifikasi &amp; Masuk Admin/);
  assert.doesNotMatch(html, /Buka Halaman Login/);
  assert.doesNotMatch(html, /box-shadow/);

  const loginSrc = readProjectFile('src/pages/admin/login/index.tsx');
  assert.doesNotMatch(loginSrc, /\bplaceholder\s*=/);
  assert.doesNotMatch(loginSrc, /Cek kotak masuk atau folder spam/);
  assert.doesNotMatch(loginSrc, /Menunggu Verifikasi Email/);
  assert.match(loginSrc, /data-testid=\{`otp-digit-\$\{idx\}`\}/);
  assert.match(loginSrc, /data-testid="resend-verification-button"/);
  assert.match(loginSrc, /data-testid="verify-countdown-timer"/);
});

test('default admin seed uses shansusdzar@gmail.com as owner without plaintext password leak or loginTerakhir, and public header + sidebar omit all admin login links', async () => {
  const db = createSqliteD1Database({ sqlitePath: ':memory:' });
  try {
    const rawOwner = await db
      .prepare('SELECT email, password_hash, is_owner, login_terakhir FROM pengguna_admin WHERE is_owner = 1')
      .first<{ email: string; password_hash: string; is_owner: number; login_terakhir: string | null }>();
    assert.ok(rawOwner);
    assert.equal(rawOwner.email, 'shansusdzar@gmail.com');
    assert.equal(rawOwner.is_owner, 1);
    assert.equal(rawOwner.login_terakhir, null);
    assert.ok(!rawOwner.password_hash.includes('123'));
  } finally {
    db.close();
  }

  const { adminUsers } = await loadSqlSeedFixtures();
  const defaultOwner = adminUsers[0];
  assert.equal(defaultOwner.email, 'shansusdzar@gmail.com');
  assert.equal(defaultOwner.isOwner, true);
  assert.equal(defaultOwner.kataSandi, '');

  const sidebarSrc = readProjectFile('src/components/layout/mobile-nav-sidebar.tsx');
  assert.doesNotMatch(sidebarSrc, /Masuk Panel Admin/);
  assert.doesNotMatch(sidebarSrc, /Panel Pengelola/);
  assert.doesNotMatch(sidebarSrc, /resolveAdminPanelHref/);

  const headerSrc = readProjectFile('src/components/layout/navigasi-header.tsx');
  assert.doesNotMatch(headerSrc, /Masuk Panel Admin/);
  assert.doesNotMatch(headerSrc, /resolveAdminPanelHref/);
  assert.doesNotMatch(headerSrc, /\/admin\/login/);
  assert.doesNotMatch(headerSrc, /\bShield\b/);
});

test('cookie auto-login bypasses verification for matching fresh credentials and redirects on missing, wrong, or >30-day expired logins', async () => {
  const { adminUsers } = await loadSqlSeedFixtures();
  const fixtureUsers = adminUsers.map((u, idx) => ({
    ...u,
    kataSandi: idx === 0 ? '123' : 'admin123',
  }));
  assert.equal(OTP_REVERIFY_MAX_AGE_DAYS, 30);
  assert.equal(OTP_REVERIFY_MAX_AGE_MS, 30 * 24 * 60 * 60 * 1000);

  const nowMs = Date.parse('2026-12-01T12:00:00.000Z');
  const fiveDaysAgoIso = new Date(nowMs - 5 * 24 * 60 * 60 * 1000).toISOString();
  const exactlyThirtyDaysIso = new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString();
  const thirtyOneDaysAgoIso = new Date(nowMs - 31 * 24 * 60 * 60 * 1000).toISOString();

  assert.equal(isLastLoginBeyondMaxAge(fiveDaysAgoIso, nowMs), false);
  assert.equal(isLastLoginBeyondMaxAge(exactlyThirtyDaysIso, nowMs), false);
  assert.equal(isLastLoginBeyondMaxAge(thirtyOneDaysAgoIso, nowMs), true);

  const missing = evaluateCookieAutoLogin({
    users: fixtureUsers,
    credentialCookie: null,
    otpRecords: {},
    now: nowMs,
  });
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.reason, 'missing-cookie');
    assert.equal(missing.shouldClearInvalidCookie, false);
  }

  const wrongPassword = evaluateCookieAutoLogin({
    users: fixtureUsers,
    credentialCookie: {
      email: 'shansusdzar@gmail.com',
      password: 'salah',
      lastLoginAt: fiveDaysAgoIso,
    },
    otpRecords: { 'shansusdzar@gmail.com': fiveDaysAgoIso },
    now: nowMs,
  });
  assert.equal(wrongPassword.ok, false);
  if (!wrongPassword.ok) {
    assert.equal(wrongPassword.reason, 'invalid-credentials');
    assert.equal(wrongPassword.shouldClearInvalidCookie, true);
  }

  const wrongEmail = evaluateCookieAutoLogin({
    users: fixtureUsers,
    credentialCookie: {
      email: 'tidakada@shansusdzar.com',
      password: '123',
      lastLoginAt: fiveDaysAgoIso,
    },
    otpRecords: {},
    now: nowMs,
  });
  assert.equal(wrongEmail.ok, false);
  if (!wrongEmail.ok) {
    assert.equal(wrongEmail.reason, 'invalid-credentials');
    assert.equal(wrongEmail.shouldClearInvalidCookie, true);
  }

  const freshCookieLogin = evaluateCookieAutoLogin({
    users: fixtureUsers,
    credentialCookie: {
      email: 'shansusdzar@gmail.com',
      password: '123',
      lastLoginAt: fiveDaysAgoIso,
    },
    otpRecords: { 'shansusdzar@gmail.com': fiveDaysAgoIso },
    now: nowMs,
  });
  assert.equal(freshCookieLogin.ok, true);
  if (freshCookieLogin.ok) {
    assert.equal(freshCookieLogin.user.email, 'shansusdzar@gmail.com');
  }

  const expiredCookieLogin = evaluateCookieAutoLogin({
    users: fixtureUsers,
    credentialCookie: {
      email: 'shansusdzar@gmail.com',
      password: '123',
      lastLoginAt: thirtyOneDaysAgoIso,
    },
    otpRecords: { 'shansusdzar@gmail.com': thirtyOneDaysAgoIso },
    now: nowMs,
  });
  assert.equal(expiredCookieLogin.ok, false);
  if (!expiredCookieLogin.ok) {
    assert.equal(expiredCookieLogin.reason, 'otp-expired-30d');
    assert.equal(expiredCookieLogin.shouldClearInvalidCookie, false);
  }

  const firstTimeReq = shouldRequireLoginOtp({
    user: fixtureUsers[0],
    otpRecords: {},
    credentialCookie: null,
    now: nowMs,
  });
  assert.equal(firstTimeReq.required, true);
  assert.equal(firstTimeReq.reason, 'first-time');

  const freshReq = shouldRequireLoginOtp({
    user: { ...fixtureUsers[0], loginTerakhir: fiveDaysAgoIso },
    otpRecords: { 'shansusdzar@gmail.com': fiveDaysAgoIso },
    credentialCookie: { email: 'shansusdzar@gmail.com', password: '123', lastLoginAt: fiveDaysAgoIso },
    now: nowMs,
  });
  assert.equal(freshReq.required, false);
  assert.equal(freshReq.reason, 'fresh');

  const staleReq = shouldRequireLoginOtp({
    user: { ...fixtureUsers[0], loginTerakhir: thirtyOneDaysAgoIso },
    otpRecords: { 'shansusdzar@gmail.com': thirtyOneDaysAgoIso },
    credentialCookie: { email: 'shansusdzar@gmail.com', password: '123', lastLoginAt: thirtyOneDaysAgoIso },
    now: nowMs,
  });
  assert.equal(staleReq.required, true);
  assert.equal(staleReq.reason, 'expired-30d');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_CREDENTIAL_COOKIE_NAME,
  ADMIN_EMAIL_VERIFY_TOKEN_COOKIE_NAME,
  ADMIN_EMAIL_VERIFY_TOKEN_MAX_AGE_SECONDS,
  ADMIN_OTP_RECORDS_COOKIE_NAME,
  ADMIN_OTP_THROTTLE_COOKIE_NAME,
  ADMIN_SESSION_COOKIE_NAME,
  buildAdminCredentialCookieString,
  buildAdminOtpRecordsCookieString,
  buildAdminOtpThrottleCookieString,
  buildAdminSessionCookieString,
  buildAdminVerifyTokenCookieString,
  buildWorkerAuthTokenCookieString,
  mergeAdminOtpThrottleStates,
  parseAdminCredentialCookieHeader,
  parseAdminOtpRecordsCookieHeader,
  parseAdminOtpThrottleCookieHeader,
  parseAdminSessionCookieHeader,
  parseAdminVerifyTokenCookieHeader,
  parseWorkerAuthTokenCookieHeader,
  resolveAdminCookieDomain,
  serializeAdminCredentialCookieValue,
  WORKER_AUTH_TOKEN_COOKIE_NAME,
} from '../../src/lib/admin-auth-cookie';

test('parseAdminCredentialCookieHeader returns null when no credential cookie exists', () => {
  assert.equal(parseAdminCredentialCookieHeader(''), null);
  assert.equal(parseAdminCredentialCookieHeader('other_cookie=123; theme=dark'), null);
  assert.equal(
    parseAdminCredentialCookieHeader(`${ADMIN_CREDENTIAL_COOKIE_NAME}=invalid-json`),
    null
  );
});

test('buildAdminCredentialCookieString and parseAdminCredentialCookieHeader round-trip credentials', () => {
  const cookieStr = buildAdminCredentialCookieString(
    { email: '  Shansusdzar@Gmail.COM ', password: '123' },
    { isSecure: false, domain: '.shansusdzar.com' }
  );
  assert.ok(cookieStr.startsWith(`${ADMIN_CREDENTIAL_COOKIE_NAME}=`));
  assert.ok(cookieStr.includes('Path=/'));
  assert.ok(cookieStr.includes('SameSite=Lax'));
  assert.ok(cookieStr.includes('Domain=.shansusdzar.com'));

  const header = `foo=bar; ${cookieStr.split(';')[0]}; baz=1`;
  const parsed = parseAdminCredentialCookieHeader(header);
  assert.deepEqual(parsed, {
    email: 'shansusdzar@gmail.com',
    password: '123',
  });

  const withTimestampStr = buildAdminCredentialCookieString(
    {
      email: 'shansusdzar@gmail.com',
      password: '123',
      lastLoginAt: '2026-12-01T10:00:00.000Z',
    },
    { isSecure: true, domain: '.shansusdzar.com' }
  );
  const parsedWithTimestamp = parseAdminCredentialCookieHeader(withTimestampStr.split(';')[0]);
  assert.deepEqual(parsedWithTimestamp, {
    email: 'shansusdzar@gmail.com',
    password: '123',
    lastLoginAt: '2026-12-01T10:00:00.000Z',
  });
});

test('serializeAdminCredentialCookieValue normalizes email and rejects incomplete payloads', () => {
  const encoded = serializeAdminCredentialCookieValue({
    email: 'admin2@shansusdzar.com',
    password: '',
  });
  assert.equal(
    parseAdminCredentialCookieHeader(`${ADMIN_CREDENTIAL_COOKIE_NAME}=${encoded}`),
    null
  );
});

test('resolveAdminCookieDomain scopes cookies across shansusdzar.com subdomains only', () => {
  assert.equal(resolveAdminCookieDomain('login.shansusdzar.com'), '.shansusdzar.com');
  assert.equal(resolveAdminCookieDomain('admin.shansusdzar.com'), '.shansusdzar.com');
  assert.equal(resolveAdminCookieDomain('shansusdzar.com'), '.shansusdzar.com');
  assert.equal(resolveAdminCookieDomain('localhost'), undefined);
  assert.equal(resolveAdminCookieDomain('evilshansusdzar.com'), undefined);
});

test('session, OTP history, and 3-minute verification token cookies round-trip across subdomains cleanly', () => {
  const sessionCookie = buildAdminSessionCookieString('usr-hilman', {
    isSecure: true,
    domain: '.shansusdzar.com',
  });
  assert.ok(sessionCookie.includes(`${ADMIN_SESSION_COOKIE_NAME}=usr-hilman`));
  assert.ok(sessionCookie.includes('Domain=.shansusdzar.com'));
  assert.equal(parseAdminSessionCookieHeader(sessionCookie.split(';')[0]), 'usr-hilman');

  const otpCookie = buildAdminOtpRecordsCookieString(
    { '  Shansusdzar@Gmail.COM ': '2026-12-01T10:00:00.000Z' },
    { isSecure: true, domain: '.shansusdzar.com' }
  );
  assert.ok(otpCookie.includes(`${ADMIN_OTP_RECORDS_COOKIE_NAME}=`));
  assert.deepEqual(parseAdminOtpRecordsCookieHeader(otpCookie.split(';')[0]), {
    'shansusdzar@gmail.com': '2026-12-01T10:00:00.000Z',
  });

  assert.equal(ADMIN_EMAIL_VERIFY_TOKEN_MAX_AGE_SECONDS, 180);
  const verifyCookie = buildAdminVerifyTokenCookieString(
    {
      token: 'Ab3xK9pQ2mZ7',
      otpCode: '4829',
      userId: 'usr-hilman',
      email: 'Shansusdzar@Gmail.com',
      purpose: 'login',
      createdAt: 1_700_000_000_000,
      expiresAt: 1_700_000_180_000,
      targetPath: '/admin/proyek',
    },
    { isSecure: true, domain: '.shansusdzar.com' }
  );
  assert.ok(verifyCookie.includes(`${ADMIN_EMAIL_VERIFY_TOKEN_COOKIE_NAME}=`));
  assert.ok(verifyCookie.includes('Max-Age=180'));
  assert.ok(verifyCookie.includes('Domain=.shansusdzar.com'));

  const parsedVerify = parseAdminVerifyTokenCookieHeader(verifyCookie.split(';')[0]);
  assert.deepEqual(parsedVerify, {
    token: 'Ab3xK9pQ2mZ7',
    otpCode: '4829',
    userId: 'usr-hilman',
    email: 'shansusdzar@gmail.com',
    purpose: 'login',
    createdAt: 1_700_000_000_000,
    expiresAt: 1_700_000_180_000,
    targetPath: '/admin/proyek',
  });

  // Invalid otpCode is stripped cleanly without breaking cookie parsing
  const invalidOtpCookie = buildAdminVerifyTokenCookieString({
    token: 'Ab3xK9pQ2mZ7',
    otpCode: 'abcd',
    userId: 'usr-hilman',
    email: 'shansusdzar@gmail.com',
    purpose: 'login',
    createdAt: 1_700_000_000_000,
    expiresAt: 1_700_000_180_000,
  });
  const parsedStripped = parseAdminVerifyTokenCookieHeader(invalidOtpCookie.split(';')[0]);
  assert.equal(parsedStripped?.otpCode, undefined);
});

test('OTP anti-DDoS throttle state serializes, parses, and merges conservatively across cookie and storage', () => {
  const stateA = {
    globalSendTimestamps: [1_700_000_000_000, 1_700_000_035_000],
    byEmail: {
      'Shansusdzar@Gmail.COM': {
        sendTimestamps: [1_700_000_000_000],
        failedVerifyAttempts: 2,
        cooldownUntil: 1_700_000_060_000,
        lockedUntil: 0,
      },
    },
  };

  const cookieStr = buildAdminOtpThrottleCookieString(stateA, {
    isSecure: true,
    domain: '.shansusdzar.com',
  });
  assert.ok(cookieStr.includes(`${ADMIN_OTP_THROTTLE_COOKIE_NAME}=`));
  const parsed = parseAdminOtpThrottleCookieHeader(cookieStr.split(';')[0]);
  assert.ok(parsed);
  assert.equal(parsed?.byEmail['shansusdzar@gmail.com']?.failedVerifyAttempts, 2);

  const merged = mergeAdminOtpThrottleStates(parsed, {
    globalSendTimestamps: [1_700_000_080_000],
    byEmail: {
      'shansusdzar@gmail.com': {
        sendTimestamps: [1_700_000_080_000],
        failedVerifyAttempts: 4,
        cooldownUntil: 1_700_000_140_000,
        lockedUntil: 0,
      },
    },
  });
  assert.deepEqual(merged.globalSendTimestamps, [
    1_700_000_000_000,
    1_700_000_035_000,
    1_700_000_080_000,
  ]);
  assert.equal(merged.byEmail['shansusdzar@gmail.com']?.failedVerifyAttempts, 4);
  assert.equal(merged.byEmail['shansusdzar@gmail.com']?.cooldownUntil, 1_700_000_140_000);
});

test('worker auth JWT cookie scopes across shansusdzar.com custom domain and subdomains cleanly', () => {
  const jwt = 'header.payload.signature';
  const cookieStr = buildWorkerAuthTokenCookieString(jwt, {
    isSecure: true,
    domain: '.shansusdzar.com',
  });
  assert.ok(cookieStr.includes(`${WORKER_AUTH_TOKEN_COOKIE_NAME}=`));
  assert.ok(cookieStr.includes('Domain=.shansusdzar.com'));
  assert.ok(cookieStr.includes('SameSite=Lax'));
  assert.ok(cookieStr.includes('Secure'));
  assert.equal(parseWorkerAuthTokenCookieHeader(cookieStr.split(';')[0]), jwt);
  assert.equal(parseWorkerAuthTokenCookieHeader('other=1'), null);
});


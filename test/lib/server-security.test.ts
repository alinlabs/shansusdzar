import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  buildImageKitAuthPayload,
  buildServerEmailJsTemplateParams,
  createSlidingWindowRateLimiter,
  validateServerOtpEmailPayload,
} from '../../src/lib/server-security';

test('buildImageKitAuthPayload computes valid HMAC-SHA1 signature and rejects empty private key', () => {
  assert.throws(() => buildImageKitAuthPayload('   '), /IMAGEKIT_PRIVATE_KEY kosong/);

  const payload = buildImageKitAuthPayload('private_test_secret', {
    nowSeconds: 1_700_000_000,
    token: 'tok-fixed-123',
    ttlSeconds: 300,
  });

  assert.equal(payload.token, 'tok-fixed-123');
  assert.equal(payload.expire, 1_700_000_300);

  const expectedSignature = crypto
    .createHmac('sha1', 'private_test_secret')
    .update('tok-fixed-1231700000300')
    .digest('hex');
  assert.equal(payload.signature, expectedSignature);
});

test('validateServerOtpEmailPayload validates strict OTP fields and rejects unsafe inputs', () => {
  const valid = validateServerOtpEmailPayload({
    email: '  Admin@ShansusDzar.COM ',
    userName: 'Hilman\r\nAziz',
    purpose: 'login',
    otpCode: '4829',
    token: 'Ab3xK9pQ2mZ7',
    verifyUrl: 'https://login.shansusdzar.com/auth?token=Ab3xK9pQ2mZ7',
    expiresAt: 1_700_000_180_000,
    brandName: 'Shansus Dzar Indonesia',
  });

  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.data.email, 'admin@shansusdzar.com');
    assert.equal(valid.data.userName, 'Hilman Aziz');
    const params = buildServerEmailJsTemplateParams(valid.data);
    assert.equal(params.otp_code, '4829');
    assert.equal(params.to_email, 'admin@shansusdzar.com');
  }

  assert.equal(validateServerOtpEmailPayload(null).ok, false);
  assert.equal(
    validateServerOtpEmailPayload({
      email: 'bad-email',
      otpCode: '4829',
      token: 'Ab3xK9pQ2mZ7',
      verifyUrl: 'https://login.shansusdzar.com/auth?token=Ab3xK9pQ2mZ7',
      purpose: 'login',
      expiresAt: 1_700_000_180_000,
    }).ok,
    false
  );
  assert.equal(
    validateServerOtpEmailPayload({
      email: 'admin@shansusdzar.com',
      otpCode: '12ab',
      token: 'Ab3xK9pQ2mZ7',
      verifyUrl: 'https://login.shansusdzar.com/auth?token=Ab3xK9pQ2mZ7',
      purpose: 'login',
      expiresAt: 1_700_000_180_000,
    }).ok,
    false
  );
  assert.equal(
    validateServerOtpEmailPayload({
      email: 'admin@shansusdzar.com',
      otpCode: '4829',
      token: 'Ab3xK9pQ2mZ7',
      verifyUrl: 'javascript:alert(1)',
      purpose: 'login',
      expiresAt: 1_700_000_180_000,
    }).ok,
    false
  );
});

test('createSlidingWindowRateLimiter enforces maxRequests per window and resets after expiry', () => {
  const limiter = createSlidingWindowRateLimiter({ maxRequests: 2, windowMs: 60_000 });
  const t0 = 1_700_000_000_000;

  assert.equal(limiter.check('1.2.3.4', t0).allowed, true);
  assert.equal(limiter.check('1.2.3.4', t0 + 1_000).allowed, true);

  const blocked = limiter.check('1.2.3.4', t0 + 2_000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 58);

  // Different IP is unaffected
  assert.equal(limiter.check('5.6.7.8', t0 + 2_000).allowed, true);

  // After window expires, IP is allowed again
  assert.equal(limiter.check('1.2.3.4', t0 + 60_001).allowed, true);
});

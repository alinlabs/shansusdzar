import crypto from 'node:crypto';

export interface ImageKitAuthPayload {
  token: string;
  expire: number;
  signature: string;
}

export interface ValidatedOtpEmailRequest {
  email: string;
  userName: string;
  purpose: 'login' | 'forgot-password';
  otpCode: string;
  token: string;
  verifyUrl: string;
  expiresAt: number;
  brandName: string;
}

export interface RateLimiterOptions {
  maxRequests: number;
  windowMs: number;
}

const EMAIL_RE = /^[^\s@<>()[\]\\.,;:\s@"]+@[^\s@<>()[\]\\.,;:\s@"]+\.[^\s@<>()[\]\\.,;:\s@"]{2,}$/i;
const OTP_CODE_RE = /^\d{4}$/;
const AUTH_TOKEN_RE = /^[A-Za-z0-9]{12}$/;

export function buildImageKitAuthPayload(
  privateKey: string,
  options?: { nowSeconds?: number; token?: string; ttlSeconds?: number }
): ImageKitAuthPayload {
  const cleanKey = privateKey.trim();
  if (!cleanKey) {
    throw new Error('IMAGEKIT_PRIVATE_KEY kosong.');
  }

  const token = (options?.token ?? crypto.randomUUID()).trim();
  if (!token) {
    throw new Error('Token autentikasi ImageKit tidak valid.');
  }

  const nowSeconds =
    typeof options?.nowSeconds === 'number' && Number.isFinite(options.nowSeconds)
      ? Math.floor(options.nowSeconds)
      : Math.floor(Date.now() / 1000);
  const ttl = Math.max(30, Math.min(3500, Math.floor(options?.ttlSeconds ?? 240)));
  const expire = nowSeconds + ttl;

  const signature = crypto
    .createHmac('sha1', cleanKey)
    .update(`${token}${expire}`)
    .digest('hex');

  return { token, expire, signature };
}

function sanitizeSingleLineText(raw: unknown, fallback: string, maxLen = 120): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\r\n\0]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

export function validateServerOtpEmailPayload(
  rawBody: unknown
): { ok: true; data: ValidatedOtpEmailRequest } | { ok: false; error: string } {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return { ok: false, error: 'Body permintaan harus berupa objek JSON.' };
  }

  const body = rawBody as Record<string, unknown>;
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || email.length > 254 || /[\r\n\0]/.test(email) || !EMAIL_RE.test(email)) {
    return { ok: false, error: 'Alamat email tujuan tidak valid.' };
  }

  const otpCode = typeof body.otpCode === 'string' ? body.otpCode.trim() : '';
  if (!OTP_CODE_RE.test(otpCode)) {
    return { ok: false, error: 'Format kode OTP tidak valid.' };
  }

  const token = typeof body.token === 'string' ? body.token.trim() : '';
  if (!AUTH_TOKEN_RE.test(token)) {
    return { ok: false, error: 'Format token verifikasi tidak valid.' };
  }

  const rawVerifyUrl = typeof body.verifyUrl === 'string' ? body.verifyUrl.trim() : '';
  if (!rawVerifyUrl || /[\r\n\0]/.test(rawVerifyUrl)) {
    return { ok: false, error: 'Tautan verifikasi tidak valid.' };
  }
  let verifyUrl = '';
  try {
    const parsedUrl = new URL(rawVerifyUrl);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      return { ok: false, error: 'Skema tautan verifikasi tidak diizinkan.' };
    }
    verifyUrl = parsedUrl.href;
  } catch {
    return { ok: false, error: 'Format tautan verifikasi tidak valid.' };
  }

  const purpose = body.purpose;
  if (purpose !== 'login' && purpose !== 'forgot-password') {
    return { ok: false, error: 'Tujuan verifikasi tidak valid.' };
  }

  const expiresAt = typeof body.expiresAt === 'number' ? body.expiresAt : Number.NaN;
  if (!Number.isFinite(expiresAt) || expiresAt <= 0) {
    return { ok: false, error: 'Waktu kedaluwarsa OTP tidak valid.' };
  }

  return {
    ok: true,
    data: {
      email,
      userName: sanitizeSingleLineText(body.userName, 'Pengelola Studio', 120),
      purpose,
      otpCode,
      token,
      verifyUrl,
      expiresAt,
      brandName: sanitizeSingleLineText(body.brandName, 'Shansus Dzar Indonesia', 120),
    },
  };
}

export function buildServerEmailJsTemplateParams(
  data: ValidatedOtpEmailRequest
): Record<string, string> {
  const expiryDate = new Date(data.expiresAt);
  const validUntil = Number.isNaN(expiryDate.getTime())
    ? '3 menit'
    : `${String(expiryDate.getHours()).padStart(2, '0')}:${String(expiryDate.getMinutes()).padStart(2, '0')}`;
  const purposeLabel =
    data.purpose === 'forgot-password'
      ? 'Pemulihan Akses Panel Admin'
      : 'Verifikasi Masuk Panel Admin';

  return {
    to_email: data.email,
    email: data.email,
    user_email: data.email,
    to_name: data.userName,
    name: data.userName,
    user_name: data.userName,
    otp_code: data.otpCode,
    otp: data.otpCode,
    code: data.otpCode,
    auth_token: data.token,
    token: data.token,
    verify_url: data.verifyUrl,
    auth_url: data.verifyUrl,
    login_url: data.verifyUrl,
    expires_in: '3 menit',
    expiry_minutes: '3',
    valid_until: validUntil,
    time: validUntil,
    brand_name: data.brandName,
    company_name: data.brandName,
    from_name: data.brandName,
    reply_to: 'shansusdzar@gmail.com',
    support_email: 'shansusdzar@gmail.com',
    website_url: 'https://shansusdzar.com',
    purpose_label: purposeLabel,
    subject: `Kode OTP ${data.otpCode} & Verifikasi Akses Admin — ${data.brandName}`,
  };
}

export function createSlidingWindowRateLimiter(options: RateLimiterOptions) {
  const hitsByKey = new Map<string, number[]>();

  return {
    check(key: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
      const normalizedKey = key.trim() || 'unknown';
      const cutoff = now - options.windowMs;
      const existing = (hitsByKey.get(normalizedKey) ?? []).filter(
        (ts) => ts > cutoff && ts <= now + 60_000
      );

      if (existing.length >= options.maxRequests) {
        const oldest = existing[0];
        const retryAfterSeconds = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
        hitsByKey.set(normalizedKey, existing);
        return { allowed: false, retryAfterSeconds };
      }

      existing.push(now);
      hitsByKey.set(normalizedKey, existing);

      if (hitsByKey.size > 500) {
        for (const [entryKey, timestamps] of hitsByKey.entries()) {
          const active = timestamps.filter((ts) => ts > cutoff);
          if (active.length === 0) {
            hitsByKey.delete(entryKey);
          } else {
            hitsByKey.set(entryKey, active);
          }
        }
      }

      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}

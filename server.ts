import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import workerModule from './cloudflare/worker.js';
import {
  buildImageKitAuthPayload,
  buildServerEmailJsTemplateParams,
  createSlidingWindowRateLimiter,
  validateServerOtpEmailPayload,
} from './src/lib/server-security.ts';
import {
  createSqliteD1Database,
  resolveDevAuthSecret,
} from './src/server/sqlite-d1.ts';

function resolveClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

async function readRawRequestBody(req: Request): Promise<Buffer | undefined> {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    return undefined;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  if (chunks.length === 0) {
    return undefined;
  }
  return Buffer.concat(chunks);
}

export async function createApp(options?: {
  isProduction?: boolean;
  sqlitePath?: string;
  authSecret?: string;
}) {
  const sqliteDb = createSqliteD1Database({
    sqlitePath: options?.sqlitePath,
  });
  const authSecret = resolveDevAuthSecret(options?.authSecret);

  const workerEnv = {
    'data-shansusdzar': sqliteDb,
    AUTH_SECRET: authSecret,
    IMAGEKIT_PRIVATE_KEY: process.env.IMAGEKIT_PRIVATE_KEY ?? '',
    EMAILJS_SERVICE_ID: process.env.EMAILJS_SERVICE_ID ?? process.env.VITE_EMAILJS_SERVICE_ID ?? '',
    EMAILJS_TEMPLATE_ID: process.env.EMAILJS_TEMPLATE_ID ?? process.env.VITE_EMAILJS_TEMPLATE_ID ?? '',
    EMAILJS_PUBLIC_KEY: process.env.EMAILJS_PUBLIC_KEY ?? process.env.VITE_EMAILJS_PUBLIC_KEY ?? '',
    EMAILJS_PRIVATE_KEY: process.env.EMAILJS_PRIVATE_KEY ?? '',
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS ?? '',
  };

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use('/api/email', express.json({ limit: '16kb' }));

  const imagekitAuthLimiter = createSlidingWindowRateLimiter({
    maxRequests: 30,
    windowMs: 5 * 60 * 1000,
  });

  const emailOtpLimiter = createSlidingWindowRateLimiter({
    maxRequests: 10,
    windowMs: 15 * 60 * 1000,
  });

  app.get('/api/cdn/imagekit-auth', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const rate = imagekitAuthLimiter.check(resolveClientIp(req));
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        error: 'Terlalu banyak permintaan autentikasi ImageKit. Coba lagi nanti.',
      });
      return;
    }

    const privateKey = (process.env.IMAGEKIT_PRIVATE_KEY ?? '').trim();
    if (!privateKey) {
      res.status(503).json({
        error: 'IMAGEKIT_PRIVATE_KEY belum dikonfigurasi pada server.',
      });
      return;
    }

    try {
      const auth = buildImageKitAuthPayload(privateKey);
      const publicKey = (
        process.env.IMAGEKIT_PUBLIC_KEY ??
        process.env.VITE_IMAGEKIT_PUBLIC_KEY ??
        ''
      ).trim();
      const urlEndpoint = (
        process.env.IMAGEKIT_URL_ENDPOINT ??
        process.env.VITE_IMAGEKIT_URL_ENDPOINT ??
        ''
      )
        .trim()
        .replace(/\/+$/, '');
      const folder = (
        process.env.IMAGEKIT_FOLDER ??
        process.env.VITE_IMAGEKIT_FOLDER ??
        ''
      ).trim();

      res.status(200).json({
        ...auth,
        ...(publicKey ? { publicKey } : {}),
        ...(urlEndpoint ? { urlEndpoint } : {}),
        ...(folder ? { folder } : {}),
      });
    } catch {
      res.status(500).json({
        error: 'Gagal membuat tanda tangan autentikasi ImageKit.',
      });
    }
  });

  app.post('/api/email/send-otp', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const rate = emailOtpLimiter.check(resolveClientIp(req));
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        error: 'Terlalu banyak permintaan pengiriman OTP. Silakan tunggu beberapa menit.',
      });
      return;
    }

    const serviceId = (
      process.env.EMAILJS_SERVICE_ID ||
      process.env.VITE_EMAILJS_SERVICE_ID ||
      ''
    ).trim();
    const templateId = (
      process.env.EMAILJS_TEMPLATE_ID ||
      process.env.VITE_EMAILJS_TEMPLATE_ID ||
      ''
    ).trim();
    const publicKey = (
      process.env.EMAILJS_PUBLIC_KEY ||
      process.env.VITE_EMAILJS_PUBLIC_KEY ||
      ''
    ).trim();
    const privateKey = (process.env.EMAILJS_PRIVATE_KEY || '').trim();

    if (!serviceId || !templateId || !publicKey || !privateKey) {
      res.status(200).json({
        ok: false,
        configured: false,
        fallbackToClient: true,
        error: 'Konfigurasi server EmailJS belum lengkap.',
      });
      return;
    }

    const validation = validateServerOtpEmailPayload(req.body);
    if (!validation.ok) {
      res.status(400).json({
        ok: false,
        error: validation.error,
      });
      return;
    }

    try {
      const templateParams = buildServerEmailJsTemplateParams(validation.data);
      const upstream = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          service_id: serviceId,
          template_id: templateId,
          user_id: publicKey,
          accessToken: privateKey,
          template_params: templateParams,
        }),
      });

      if (!upstream.ok) {
        res.status(502).json({
          ok: false,
          error: `Layanan email mengembalikan status ${upstream.status}.`,
        });
        return;
      }

      res.status(200).json({ ok: true });
    } catch {
      res.status(502).json({
        ok: false,
        error: 'Gagal menghubungi layanan pengiriman email.',
      });
    }
  });

  const forwardToWorker = async (req: Request, res: Response) => {
    try {
      const protocol = req.protocol || 'http';
      const host = req.get('host') || '127.0.0.1:3000';
      const requestUrl = `${protocol}://${host}${req.originalUrl}`;
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const item of value) {
            headers.append(key, item);
          }
        } else {
          headers.set(key, value);
        }
      }

      const rawBody = await readRawRequestBody(req);
      const webRequest = new Request(requestUrl, {
        method: req.method,
        headers,
        body: rawBody ? new Uint8Array(rawBody) : undefined,
      });

      const workerResponse: globalThis.Response = await workerModule.fetch(webRequest, workerEnv);
      res.status(workerResponse.status);
      workerResponse.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'set-cookie') return;
        res.setHeader(key, value);
      });
      const setCookies =
        typeof (workerResponse.headers as { getSetCookie?: () => string[] }).getSetCookie === 'function'
          ? (workerResponse.headers as { getSetCookie: () => string[] }).getSetCookie()
          : [];
      if (setCookies.length > 0) {
        res.setHeader('set-cookie', setCookies);
      } else {
        const singleSetCookie = workerResponse.headers.get('set-cookie');
        if (singleSetCookie) {
          res.setHeader('set-cookie', singleSetCookie);
        }
      }

      if (req.method.toUpperCase() === 'HEAD') {
        res.end();
        return;
      }

      const responseBuffer = Buffer.from(await workerResponse.arrayBuffer());
      res.send(responseBuffer);
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(500).json({ ok: false, error: 'Gagal memproses permintaan SQLite Worker.' });
    }
  };

  app.all('/api/health', forwardToWorker);
  app.all('/api/auth/*', forwardToWorker);
  app.all('/api/data', forwardToWorker);
  app.all('/api/data/*', forwardToWorker);

  app.all('/api/*', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  const isProd = options?.isProduction ?? process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    const indexHtmlPath = path.resolve(distDir, 'index.html');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(indexHtmlPath)) {
        res.sendFile(indexHtmlPath);
        return;
      }
      res.status(404).send('Build output not found.');
    });
  }

  return app;
}

if (process.env.NODE_ENV !== 'test') {
  const port = Number(process.env.PORT) || 3000;
  createApp()
    .then((app) => {
      app.listen(port, '0.0.0.0', () => {
        console.log(`Server listening on http://0.0.0.0:${port}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}

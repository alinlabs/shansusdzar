import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildImageKitUrl,
  extractUploadedImageUrl,
  normalizeCdnProvider,
  resolveActiveCdnBackend,
  resolveCdnImageConfig,
  sanitizeCdnFolder,
  uploadImageToCdn,
  validateImageUploadFile,
} from '../../src/lib/cdn-image-upload';
import { sanitizeNewsImageUrl } from '../../src/lib/news-content';

const ROOT_DIR = process.cwd();

test('CDN configuration uses ImageKit via Cloudflare Worker without prompting in .env.example and with zero Cloudinary references', () => {
  const cdnSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/lib/cdn-image-upload.ts'), 'utf8');
  const envExampleSrc = fs.readFileSync(path.join(ROOT_DIR, '.env.example'), 'utf8');
  const workerSrc = fs.readFileSync(path.join(ROOT_DIR, 'cloudflare/worker.js'), 'utf8');
  const cloudflareReadme = fs.readFileSync(path.join(ROOT_DIR, 'cloudflare/README.md'), 'utf8');

  assert.doesNotMatch(cdnSrc, /cloudinary/i);
  assert.doesNotMatch(envExampleSrc, /cloudinary/i);
  assert.doesNotMatch(envExampleSrc, /^VITE_IMAGEKIT_FOLDER=/m);
  assert.doesNotMatch(envExampleSrc, /^VITE_IMAGEKIT_URL_ENDPOINT=/m);
  assert.doesNotMatch(envExampleSrc, /^VITE_IMAGEKIT_PUBLIC_KEY=/m);
  assert.doesNotMatch(envExampleSrc, /^IMAGEKIT_PRIVATE_KEY=/m);
  assert.doesNotMatch(envExampleSrc, /^VITE_CDN_IMAGE_PROVIDER=/m);
  assert.doesNotMatch(envExampleSrc, /^VITE_CDN_UPLOAD_ENDPOINT=/m);
  assert.doesNotMatch(envExampleSrc, /^VITE_IMAGEKIT_AUTH_ENDPOINT=/m);
  assert.match(workerSrc, /IMAGEKIT_PRIVATE_KEY/);
  assert.match(cloudflareReadme, /IMAGEKIT_PUBLIC_KEY/);
  assert.match(cloudflareReadme, /IMAGEKIT_PRIVATE_KEY/);
});

test('normalizeCdnProvider and resolveActiveCdnBackend route exclusively via ImageKit, server endpoint, or local fallback', () => {
  assert.equal(normalizeCdnProvider('IMAGEKIT'), 'imagekit');
  assert.equal(normalizeCdnProvider('auto'), 'auto');
  assert.equal(normalizeCdnProvider('cloudinary'), 'imagekit');
  assert.equal(normalizeCdnProvider('unknown'), 'imagekit');

  const imagekitDefaultAuth = resolveCdnImageConfig({
    imagekitFolder: 'shansusdzar',
    imagekitUrlEndpoint: 'https://ik.imagekit.io/shansus',
    imagekitPublicKey: 'pk_test',
  });
  assert.equal(imagekitDefaultAuth.imagekitAuthEndpoint, '/api/cdn/imagekit-auth');
  assert.equal(imagekitDefaultAuth.imagekitFolder, 'shansusdzar');
  assert.equal(resolveActiveCdnBackend(imagekitDefaultAuth), 'imagekit');

  const serverOnly = resolveCdnImageConfig({
    provider: 'imagekit',
    uploadEndpoint: '/api/cdn/upload',
    imagekitPublicKey: '',
    imagekitAuthEndpoint: '/api/cdn/imagekit-auth',
  });
  assert.equal(resolveActiveCdnBackend(serverOnly), 'server');

  const noBackend = resolveCdnImageConfig({
    provider: 'imagekit',
    uploadEndpoint: '',
    imagekitPublicKey: '',
    imagekitAuthEndpoint: '',
  });
  assert.equal(resolveActiveCdnBackend(noBackend), 'local-fallback');
});

test('validateImageUploadFile enforces valid raster image mime/ext, blocks SVG, and checks size limits', () => {
  assert.equal(validateImageUploadFile(null).valid, false);
  assert.equal(
    validateImageUploadFile({ name: 'doc.pdf', type: 'application/pdf', size: 1024 }).valid,
    false
  );
  assert.equal(
    validateImageUploadFile({ name: 'vector.svg', type: 'image/svg+xml', size: 1024 }).valid,
    false
  );
  assert.equal(
    validateImageUploadFile({ name: 'vector.svg', type: '', size: 1024 }).valid,
    false
  );
  assert.equal(
    validateImageUploadFile({ name: 'empty.webp', type: 'image/webp', size: 0 }).valid,
    false
  );
  assert.equal(
    validateImageUploadFile(
      { name: 'huge.jpg', type: 'image/jpeg', size: 20 * 1024 * 1024 },
      10 * 1024 * 1024
    ).valid,
    false
  );
  assert.equal(
    validateImageUploadFile({ name: 'kitchen.webp', type: 'image/webp', size: 120_000 }).valid,
    true
  );
  assert.equal(
    validateImageUploadFile({ name: 'photo.JPG', type: '', size: 42_000 }).valid,
    true
  );
});

test('sanitizeCdnFolder, buildImageKitUrl, and extractUploadedImageUrl format and validate URLs safely', () => {
  assert.equal(sanitizeCdnFolder('/katalog/produk/'), 'sdi/katalog/produk');
  assert.equal(sanitizeCdnFolder(''), 'sdi/uploads');
  assert.equal(sanitizeCdnFolder('produk', 'shansusdzar'), 'shansusdzar/produk');
  assert.equal(sanitizeCdnFolder('produk', '/shansusdzar/'), 'shansusdzar/produk');
  assert.equal(sanitizeCdnFolder('shansusdzar/produk', 'shansusdzar'), 'shansusdzar/produk');
  assert.equal(sanitizeCdnFolder('produk', '/'), 'produk');
  assert.equal(sanitizeCdnFolder('', ''), 'sdi/uploads');

  assert.equal(
    buildImageKitUrl('https://ik.imagekit.io/shansus/', '/sdi/produk/kitchen.webp', {
      width: 1000,
      quality: 80,
    }),
    'https://ik.imagekit.io/shansus/sdi/produk/kitchen.webp?tr=f-auto,q-80,w-1000'
  );
  assert.equal(buildImageKitUrl('javascript:alert(1)', 'a.webp'), '');

  assert.equal(
    extractUploadedImageUrl({ url: 'https://ik.imagekit.io/demo/a.webp' }),
    'https://ik.imagekit.io/demo/a.webp'
  );
  assert.equal(
    extractUploadedImageUrl({ data: { cdnUrl: 'https://ik.imagekit.io/demo/b.webp' } }),
    'https://ik.imagekit.io/demo/b.webp'
  );
  assert.equal(
    extractUploadedImageUrl({ filePath: '/shansusdzar/produk/a.webp' }, 'https://ik.imagekit.io/shansus/'),
    'https://ik.imagekit.io/shansus/shansusdzar/produk/a.webp'
  );
  assert.equal(extractUploadedImageUrl({ url: 'javascript:alert(1)' }), null);
  assert.equal(extractUploadedImageUrl({ message: 'missing url' }), null);
});

test('uploadImageToCdn routes to ImageKit direct upload, server endpoint, and local fallback cleanly', async () => {
  const sampleFile = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'kabinet.png', {
    type: 'image/png',
  });

  // 1. ImageKit direct upload (auth handshake + multipart upload with configured folder)
  const calls: string[] = [];
  let capturedPublicKey: FormDataEntryValue | null = null;
  let capturedFolder: FormDataEntryValue | null = null;
  const ikRes = await uploadImageToCdn(sampleFile, {
    folder: 'portofolio',
    env: {
      provider: 'imagekit',
      imagekitFolder: 'shansusdzar',
      imagekitUrlEndpoint: 'https://ik.imagekit.io/shansus',
      imagekitPublicKey: 'public_test_123',
      imagekitAuthEndpoint: '/api/cdn/imagekit-auth',
    },
    fetchImpl: async (input, init) => {
      calls.push(String(input));
      if (String(input) === '/api/cdn/imagekit-auth') {
        return new Response(
          JSON.stringify({ token: 'tok_abc', signature: 'sig_xyz', expire: 1999999999 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      const body = init?.body as FormData;
      capturedPublicKey = body.get('publicKey');
      capturedFolder = body.get('folder');
      return new Response(JSON.stringify({ url: 'https://ik.imagekit.io/shansus/kabinet.webp' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  assert.deepEqual(calls, ['/api/cdn/imagekit-auth', 'https://upload.imagekit.io/api/v1/files/upload']);
  assert.equal(capturedPublicKey, 'public_test_123');
  assert.equal(capturedFolder, '/shansusdzar/portofolio');
  assert.equal(ikRes.provider, 'imagekit');
  assert.equal(ikRes.isLocalFallback, false);
  assert.equal(ikRes.url, 'https://ik.imagekit.io/shansus/kabinet.webp');

  // 2. ImageKit rejects HTML fallback from unmounted auth endpoint instead of JSON parse crash
  await assert.rejects(
    () =>
      uploadImageToCdn(sampleFile, {
        folder: 'portofolio',
        env: {
          provider: 'imagekit',
          imagekitPublicKey: 'public_test_123',
          imagekitAuthEndpoint: '/api/cdn/imagekit-auth',
        },
        fetchImpl: async () =>
          new Response('<!doctype html><html></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          }),
      }),
    /Autentikasi ImageKit gagal/
  );

  // 3. Server proxy /api/cdn/upload success
  const serverRes = await uploadImageToCdn(sampleFile, {
    folder: 'berita',
    env: {
      provider: 'imagekit',
      uploadEndpoint: '/api/cdn/upload',
    },
    fetchImpl: async () =>
      new Response(JSON.stringify({ cdnUrl: 'https://ik.imagekit.io/shansus/berita/kabinet.webp' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  assert.equal(serverRes.provider, 'server');
  assert.equal(serverRes.url, 'https://ik.imagekit.io/shansus/berita/kabinet.webp');

  // 4. Server endpoint 404 falls back gracefully to local data URL when FileReader is present
  const originalFileReader = globalThis.FileReader;
  class MockFileReader {
    result: string | ArrayBuffer | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    readAsDataURL() {
      this.result = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4';
      this.onload?.();
    }
  }
  (globalThis as { FileReader: typeof FileReader }).FileReader = MockFileReader as unknown as typeof FileReader;
  try {
    const fallbackRes = await uploadImageToCdn(sampleFile, {
      folder: 'berita',
      env: {
        provider: 'imagekit',
        uploadEndpoint: '/api/cdn/upload',
      },
      fetchImpl: async () => new Response('Not Found', { status: 404 }),
    });
    assert.equal(fallbackRes.provider, 'local-fallback');
    assert.equal(fallbackRes.isLocalFallback, true);
    assert.match(fallbackRes.url, /^data:image\/webp;base64,/);
  } finally {
    (globalThis as { FileReader: typeof FileReader }).FileReader = originalFileReader;
  }
});

test('sanitizeNewsImageUrl permits safe raster base64 uploads and relative/https URLs while rejecting dangerous protocols and SVG data URIs', () => {
  assert.equal(
    sanitizeNewsImageUrl('data:image/webp;base64,UklGRh4AAABXRUJQVlA4'),
    'data:image/webp;base64,UklGRh4AAABXRUJQVlA4'
  );
  assert.equal(sanitizeNewsImageUrl('/images/atelier-studio-craft.webp'), '/images/atelier-studio-craft.webp');
  assert.equal(
    sanitizeNewsImageUrl('https://ik.imagekit.io/demo/sdi/a.webp'),
    'https://ik.imagekit.io/demo/sdi/a.webp'
  );

  assert.equal(sanitizeNewsImageUrl('data:image/svg+xml;base64,PHN2Zz4='), null);
  assert.equal(sanitizeNewsImageUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeNewsImageUrl('//evil.example/img.png'), null);
});

test('uploadImageToCdn uses remote Worker ImageKit publicKey/urlEndpoint/folder when frontend omits VITE_IMAGEKIT_* vars', async () => {
  const sampleFile = new File(['abc'], 'remote-cabinet.webp', { type: 'image/webp' });
  let capturedPublicKey = '';
  let capturedFolder = '';

  const res = await uploadImageToCdn(sampleFile, {
    folder: 'produk',
    env: {
      provider: 'imagekit',
      imagekitPublicKey: '',
      imagekitUrlEndpoint: '',
      imagekitFolder: '',
      imagekitAuthEndpoint: 'https://app.shansusdzar.workers.dev/api/cdn/imagekit-auth',
    },
    fetchImpl: async (url, init) => {
      const target = String(url);
      if (target === 'https://app.shansusdzar.workers.dev/api/cdn/imagekit-auth') {
        return new Response(
          JSON.stringify({
            token: 'ik-worker-tok',
            expire: 1_800_000_000,
            signature: 'ik-worker-sig',
            publicKey: 'pk_from_worker',
            urlEndpoint: 'https://ik.imagekit.io/shansusworker',
            folder: 'shansusdzar',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (target === 'https://upload.imagekit.io/api/v1/files/upload') {
        const fd = init?.body as FormData;
        capturedPublicKey = String(fd.get('publicKey') || '');
        capturedFolder = String(fd.get('folder') || '');
        return new Response(
          JSON.stringify({ filePath: '/shansusdzar/produk/remote-cabinet.webp' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected URL ${target}`);
    },
  });

  assert.equal(res.provider, 'imagekit');
  assert.equal(res.isLocalFallback, false);
  assert.equal(capturedPublicKey, 'pk_from_worker');
  assert.equal(capturedFolder, '/shansusdzar/produk');
  assert.equal(res.url, 'https://ik.imagekit.io/shansusworker/shansusdzar/produk/remote-cabinet.webp');

  const relRes = await uploadImageToCdn(sampleFile, {
    folder: 'produk',
    env: {
      provider: 'imagekit',
      imagekitPublicKey: '',
      imagekitUrlEndpoint: '',
      imagekitFolder: '',
      imagekitAuthEndpoint: '/api/cdn/imagekit-auth',
    },
    fetchImpl: async (url) => {
      const target = String(url);
      if (target === '/api/cdn/imagekit-auth') {
        return new Response(
          JSON.stringify({
            token: 'ik-rel-tok',
            expire: 1_800_000_000,
            signature: 'ik-rel-sig',
            publicKey: 'pk_from_rel_worker',
            urlEndpoint: 'https://ik.imagekit.io/shansusrel',
            folder: 'shansusdzar',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (target === 'https://upload.imagekit.io/api/v1/files/upload') {
        return new Response(
          JSON.stringify({ filePath: '/shansusdzar/produk/rel-cabinet.webp' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected URL ${target}`);
    },
  });
  assert.equal(relRes.provider, 'imagekit');
  assert.equal(relRes.url, 'https://ik.imagekit.io/shansusrel/shansusdzar/produk/rel-cabinet.webp');
});


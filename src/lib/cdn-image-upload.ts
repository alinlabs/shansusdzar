import { resolveDataApiConfig, resolveRemoteApiRootUrl } from './data-repository';

export type CdnImageProvider = 'imagekit' | 'auto';
export type ResolvedCdnBackend = 'imagekit' | 'server' | 'local-fallback';

export interface CdnUploadEnvConfig {
  provider: CdnImageProvider;
  uploadEndpoint: string;
  imagekitFolder: string;
  imagekitUrlEndpoint: string;
  imagekitPublicKey: string;
  imagekitAuthEndpoint: string;
}

export interface CdnImageUploadOptions {
  folder?: string;
  provider?: CdnImageProvider;
  maxDimension?: number;
  maxBytes?: number;
  signal?: AbortSignal;
  env?: Partial<CdnUploadEnvConfig>;
  fetchImpl?: typeof fetch;
}

export interface CdnImageUploadResult {
  url: string;
  provider: ResolvedCdnBackend;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  isLocalFallback: boolean;
}

export interface ImageFileValidationResult {
  valid: boolean;
  error?: string;
}

const DEFAULT_MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const ALLOWED_IMAGE_EXT_RE = /\.(webp|png|jpe?g|avif|gif|bmp)$/i;
const ALLOWED_RASTER_MIME_RE = /^image\/(webp|png|jpe?g|avif|gif|bmp)$/i;

function readViteEnvString(key: string): string {
  try {
    const metaEnv = (import.meta as { env?: Record<string, unknown> }).env;
    const raw = metaEnv?.[key];
    return typeof raw === 'string' ? raw.trim() : '';
  } catch {
    return '';
  }
}

function sanitizeEndpointOrHttpsUrl(raw?: string, allowRelative = true): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href.replace(/\/+$/, '');
    }
  } catch {
    // Reject invalid URLs or dangerous schemes
  }
  return '';
}

export function normalizeCdnProvider(raw?: string | null): CdnImageProvider {
  const val = (raw ?? '').trim().toLowerCase();
  if (val === 'auto') {
    return 'auto';
  }
  return 'imagekit';
}

export function resolveCdnImageConfig(
  overrides?: Partial<CdnUploadEnvConfig>
): CdnUploadEnvConfig {
  const dataApiConfig = resolveDataApiConfig();
  const defaultAuthEndpoint =
    dataApiConfig.mode === 'remote'
      ? `${resolveRemoteApiRootUrl(dataApiConfig.baseUrl)}/cdn/imagekit-auth`
      : '/api/cdn/imagekit-auth';

  const rawProvider =
    overrides?.provider ?? (readViteEnvString('VITE_CDN_IMAGE_PROVIDER') || 'imagekit');
  const rawUploadEndpoint =
    overrides?.uploadEndpoint ?? readViteEnvString('VITE_CDN_UPLOAD_ENDPOINT');
  const rawFolder =
    overrides?.imagekitFolder ?? readViteEnvString('VITE_IMAGEKIT_FOLDER');
  const rawUrlEndpoint =
    overrides?.imagekitUrlEndpoint ?? readViteEnvString('VITE_IMAGEKIT_URL_ENDPOINT');
  const rawAuthEndpoint =
    overrides?.imagekitAuthEndpoint !== undefined
      ? overrides.imagekitAuthEndpoint
      : readViteEnvString('VITE_IMAGEKIT_AUTH_ENDPOINT') || defaultAuthEndpoint;

  return {
    provider: normalizeCdnProvider(rawProvider),
    uploadEndpoint: sanitizeEndpointOrHttpsUrl(rawUploadEndpoint, true),
    imagekitFolder: sanitizeCdnFolderBase(rawFolder),
    imagekitUrlEndpoint: sanitizeEndpointOrHttpsUrl(rawUrlEndpoint, false),
    imagekitPublicKey: (
      overrides?.imagekitPublicKey ?? readViteEnvString('VITE_IMAGEKIT_PUBLIC_KEY')
    ).trim(),
    imagekitAuthEndpoint: sanitizeEndpointOrHttpsUrl(rawAuthEndpoint, true),
  };
}

export function resolveActiveCdnBackend(config: CdnUploadEnvConfig): ResolvedCdnBackend {
  const hasImageKitDirect = Boolean(
    config.imagekitPublicKey && config.imagekitAuthEndpoint
  );
  const hasServerEndpoint = Boolean(config.uploadEndpoint);

  if (hasImageKitDirect) return 'imagekit';
  if (hasServerEndpoint) return 'server';
  return 'local-fallback';
}

export function validateImageUploadFile(
  file: { type?: string; size?: number; name?: string } | null | undefined,
  maxBytes = DEFAULT_MAX_UPLOAD_BYTES
): ImageFileValidationResult {
  if (!file) {
    return { valid: false, error: 'Tidak ada berkas gambar yang dipilih.' };
  }

  const mime = (file.type ?? '').trim().toLowerCase();
  const name = (file.name ?? '').trim();

  if (mime === 'image/svg+xml' || /\.svg$/i.test(name)) {
    return {
      valid: false,
      error: 'Berkas SVG tidak diizinkan demi keamanan. Gunakan JPG, PNG, WEBP, GIF, atau AVIF.',
    };
  }

  const isValidMime = mime ? ALLOWED_RASTER_MIME_RE.test(mime) : false;
  const isValidExt = ALLOWED_IMAGE_EXT_RE.test(name);

  if (!isValidMime && !(mime === '' && isValidExt)) {
    return {
      valid: false,
      error: 'Berkas harus berupa gambar (JPG, PNG, WEBP, GIF, atau AVIF).',
    };
  }

  const size = typeof file.size === 'number' && Number.isFinite(file.size) ? file.size : 0;
  if (size <= 0) {
    return { valid: false, error: 'Berkas gambar kosong atau tidak valid.' };
  }
  if (size > maxBytes) {
    const maxMb = Math.max(1, Math.round(maxBytes / (1024 * 1024)));
    return { valid: false, error: `Ukuran gambar maksimal ${maxMb} MB.` };
  }

  return { valid: true };
}

export function sanitizeCdnFolderBase(rawBase?: string): string {
  const trimmed = (rawBase ?? '').trim();
  if (trimmed === '/') return '/';
  const cleaned = trimmed
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.\.+/g, '-')
    .replace(/[^a-zA-Z0-9/_-]/g, '-')
    .replace(/\/{2,}/g, '/');
  return cleaned;
}

export function sanitizeCdnFolder(folder?: string, baseFolder?: string): string {
  const normalizedBase =
    baseFolder === undefined ? 'sdi' : sanitizeCdnFolderBase(baseFolder);
  const base = normalizedBase === '/' ? '' : normalizedBase || 'sdi';

  const cleaned = (folder ?? '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.\.+/g, '-')
    .replace(/[^a-zA-Z0-9/_-]/g, '-')
    .replace(/\/{2,}/g, '/');

  if (!cleaned) {
    return base ? `${base}/uploads` : 'uploads';
  }
  if (!base) {
    return cleaned;
  }
  if (cleaned === base || cleaned.startsWith(`${base}/`)) {
    return cleaned;
  }
  return `${base}/${cleaned}`;
}

export function buildImageKitUrl(
  urlEndpoint: string,
  filePath: string,
  options?: { width?: number; quality?: number; format?: string }
): string {
  const cleanEndpoint = sanitizeEndpointOrHttpsUrl(urlEndpoint, false);
  const cleanPath = filePath.trim().replace(/^\/+/, '');
  if (!cleanEndpoint || !cleanPath) return '';

  const safeFormat = (options?.format ?? 'auto').replace(/[^a-zA-Z0-9]/g, '') || 'auto';
  const transforms: string[] = [`f-${safeFormat}`];
  if (options?.quality && Number.isFinite(options.quality)) {
    transforms.push(`q-${Math.max(1, Math.min(100, Math.round(options.quality)))}`);
  } else {
    transforms.push('q-85');
  }
  if (options?.width && Number.isFinite(options.width) && options.width > 0) {
    transforms.push(`w-${Math.round(options.width)}`);
  }
  return `${cleanEndpoint}/${cleanPath}?tr=${transforms.join(',')}`;
}

function isSafeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function extractUploadedImageUrl(
  payload: unknown,
  fallbackUrlEndpoint?: string
): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;

  const directCandidates = [obj.url, obj.cdnUrl, obj.link];
  for (const candidate of directCandidates) {
    if (typeof candidate === 'string') {
      const safe = isSafeHttpUrl(candidate);
      if (safe) return safe;
    }
  }

  if (obj.data && typeof obj.data === 'object') {
    const nested = obj.data as Record<string, unknown>;
    const nestedCandidates = [nested.url, nested.cdnUrl, nested.link];
    for (const candidate of nestedCandidates) {
      if (typeof candidate === 'string') {
        const safe = isSafeHttpUrl(candidate);
        if (safe) return safe;
      }
    }
  }

  const cleanEndpoint = sanitizeEndpointOrHttpsUrl(fallbackUrlEndpoint, false);
  const rawFilePath =
    typeof obj.filePath === 'string'
      ? obj.filePath
      : obj.data && typeof obj.data === 'object' && typeof (obj.data as Record<string, unknown>).filePath === 'string'
        ? String((obj.data as Record<string, unknown>).filePath)
        : '';
  const cleanFilePath = rawFilePath.trim().replace(/^\/+/, '');
  if (cleanEndpoint && cleanFilePath) {
    return isSafeHttpUrl(`${cleanEndpoint}/${cleanFilePath}`);
  }

  return null;
}

export async function readOptimizedImageDataUrl(
  file: File,
  maxDimension = 1280
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error('Berkas gambar kosong.'));
        return;
      }

      if (typeof document === 'undefined' || typeof Image === 'undefined') {
        resolve(result);
        return;
      }

      const img = new Image();
      img.onerror = () => resolve(result);
      img.onload = () => {
        const largestSide = Math.max(img.width, img.height, 1);
        const scale = Math.min(1, maxDimension / largestSide);
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(result);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        try {
          const webpUrl = canvas.toDataURL('image/webp', 0.86);
          resolve(webpUrl.startsWith('data:image/webp') ? webpUrl : result);
        } catch {
          resolve(result);
        }
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
}

async function uploadToImageKit(
  file: File,
  config: CdnUploadEnvConfig,
  folder: string,
  fetchFn: typeof fetch,
  signal?: AbortSignal,
  requestedFolder?: string
): Promise<string> {
  const authResponse = await fetchFn(config.imagekitAuthEndpoint, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  const authContentType = (authResponse.headers.get('content-type') ?? '').toLowerCase();
  if (!authResponse.ok || authContentType.includes('text/html')) {
    throw new Error(`Autentikasi ImageKit gagal (${authResponse.status}).`);
  }

  const authPayload = (await authResponse.json()) as Record<string, unknown>;
  const token = typeof authPayload.token === 'string' ? authPayload.token.trim() : '';
  const signature =
    typeof authPayload.signature === 'string' ? authPayload.signature.trim() : '';
  const expireNum =
    typeof authPayload.expire === 'number'
      ? authPayload.expire
      : typeof authPayload.expire === 'string'
        ? Number(authPayload.expire)
        : Number.NaN;

  const effectivePublicKey =
    config.imagekitPublicKey ||
    (typeof authPayload.publicKey === 'string' ? authPayload.publicKey.trim() : '');
  const effectiveUrlEndpoint =
    config.imagekitUrlEndpoint ||
    (typeof authPayload.urlEndpoint === 'string'
      ? sanitizeEndpointOrHttpsUrl(authPayload.urlEndpoint, false)
      : '');
  const workerBaseFolder =
    typeof authPayload.folder === 'string' ? sanitizeCdnFolderBase(authPayload.folder) : '';
  const effectiveFolder =
    !config.imagekitFolder && workerBaseFolder
      ? sanitizeCdnFolder(requestedFolder, workerBaseFolder)
      : folder;

  if (
    !token ||
    !signature ||
    !effectivePublicKey ||
    !Number.isFinite(expireNum) ||
    expireNum <= 0
  ) {
    throw new Error('Payload autentikasi ImageKit tidak lengkap.');
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('fileName', file.name || `upload-${Date.now()}.webp`);
  formData.append('publicKey', effectivePublicKey);
  formData.append('signature', signature);
  formData.append('expire', String(Math.floor(expireNum)));
  formData.append('token', token);
  formData.append('folder', `/${effectiveFolder}`);
  formData.append('useUniqueFileName', 'true');

  const uploadResponse = await fetchFn('https://upload.imagekit.io/api/v1/files/upload', {
    method: 'POST',
    body: formData,
    signal,
  });

  if (!uploadResponse.ok) {
    throw new Error(`Upload ImageKit gagal (${uploadResponse.status}).`);
  }

  const payload = (await uploadResponse.json()) as unknown;
  const uploadedUrl = extractUploadedImageUrl(payload, effectiveUrlEndpoint);
  if (!uploadedUrl) {
    throw new Error('Respons ImageKit tidak menyertakan tautan gambar yang valid.');
  }
  return uploadedUrl;
}

async function uploadViaServerEndpoint(
  file: File,
  config: CdnUploadEnvConfig,
  folder: string,
  fetchFn: typeof fetch,
  signal?: AbortSignal
): Promise<string | null> {
  if (!config.uploadEndpoint) return null;

  const formData = new FormData();
  formData.append('file', file);
  formData.append('folder', folder);
  formData.append('provider', 'imagekit');

  const response = await fetchFn(config.uploadEndpoint, {
    method: 'POST',
    body: formData,
    signal,
  });

  // 404/405/501 indicates backend CDN route is not mounted yet -> gracefully fall back to client preview
  if (response.status === 404 || response.status === 405 || response.status === 501) {
    return null;
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (!response.ok || contentType.includes('text/html')) {
    if (contentType.includes('text/html')) {
      return null;
    }
    throw new Error(`Upload server CDN gagal (${response.status}).`);
  }

  const payload = (await response.json()) as unknown;
  const uploadedUrl = extractUploadedImageUrl(payload);
  if (!uploadedUrl) {
    throw new Error('Server CDN tidak mengembalikan tautan gambar yang valid.');
  }
  return uploadedUrl;
}

/**
 * Mengunggah gambar pilihan pengguna melalui adapter ImageKit.io (atau endpoint server `/api/cdn/upload`)
 * dan mengembalikan URL gambar siap pakai ke kolom input.
 * Jika kredensial/server ImageKit belum aktif, gambar tetap diproses menjadi data URL WebP terkompresi agar UI berfungsi penuh.
 */
export async function uploadImageToCdn(
  file: File,
  options?: CdnImageUploadOptions
): Promise<CdnImageUploadResult> {
  const validation = validateImageUploadFile(file, options?.maxBytes);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Berkas gambar tidak valid.');
  }

  const config = resolveCdnImageConfig({
    ...options?.env,
    ...(options?.provider ? { provider: options.provider } : {}),
  });
  const backend = resolveActiveCdnBackend(config);
  const folder = sanitizeCdnFolder(options?.folder, config.imagekitFolder);
  const fetchFn = options?.fetchImpl ?? fetch;

  if (backend === 'imagekit') {
    const url = await uploadToImageKit(
      file,
      config,
      folder,
      fetchFn,
      options?.signal,
      options?.folder
    );
    return {
      url,
      provider: 'imagekit',
      fileName: file.name,
      mimeType: file.type || 'image/webp',
      sizeBytes: file.size,
      isLocalFallback: false,
    };
  }

  if (backend === 'local-fallback' && Boolean(config.imagekitAuthEndpoint)) {
    try {
      const url = await uploadToImageKit(
        file,
        config,
        folder,
        fetchFn,
        options?.signal,
        options?.folder
      );
      return {
        url,
        provider: 'imagekit',
        fileName: file.name,
        mimeType: file.type || 'image/webp',
        sizeBytes: file.size,
        isLocalFallback: false,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // If remote Worker has not configured ImageKit yet, fall back to compressed WebP
    }
  }

  if (backend === 'server') {
    try {
      const serverUrl = await uploadViaServerEndpoint(
        file,
        config,
        folder,
        fetchFn,
        options?.signal
      );
      if (serverUrl) {
        return {
          url: serverUrl,
          provider: 'server',
          fileName: file.name,
          mimeType: file.type || 'image/webp',
          sizeBytes: file.size,
          isLocalFallback: false,
        };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Fall through cleanly when local dev server lacks /api/cdn/upload
    }
  }

  const dataUrl = await readOptimizedImageDataUrl(file, options?.maxDimension ?? 1280);
  return {
    url: dataUrl,
    provider: 'local-fallback',
    fileName: file.name,
    mimeType: 'image/webp',
    sizeBytes: file.size,
    isLocalFallback: true,
  };
}

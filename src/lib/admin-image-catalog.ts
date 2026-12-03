import { isVideoMediaUrl, resolveProductMediaEntry } from './product-catalog';
import type { PortfolioCaseStudy } from '../types/cms';
import type { ProductItem } from '../types/product';

export interface AdminImageCatalogOption {
  url: string;
  label: string;
  category?: string;
  sources: string[];
  keywords: string[];
}

export interface BuildAdminImageCatalogInput {
  products?: readonly Pick<ProductItem, 'id' | 'nama' | 'kategori' | 'gambarSampul' | 'media'>[];
  portfolioProjects?: readonly Pick<
    PortfolioCaseStudy,
    'id' | 'judul' | 'kategori' | 'gambarUtama' | 'galeriGambar'
  >[];
}

export interface RankAdminImageOptionsParams {
  query?: string;
  currentValue?: string;
  contextHint?: string;
  isFiltering?: boolean;
}

const SUFFIX_LABELS: Record<string, string> = {
  real: 'Foto Terpasang',
  front: 'Tampak Depan',
  depan: 'Tampak Depan',
  side: 'Tampak Samping',
  samping: 'Tampak Samping',
  open: 'Pintu Terbuka',
  detail: 'Detail',
  cover: 'Sampul',
};

const STOP_TOKENS = new Set([
  'img',
  'image',
  'gambar',
  'foto',
  'sample',
  'produk',
  'product',
  'portofolio',
  'portfolio',
  'webp',
  'png',
  'jpg',
  'jpeg',
  'avif',
  'http',
  'https',
  'www',
  'com',
  'id',
  'set',
  'dan',
  'untuk',
  'yang',
  'di',
  'ke',
]);

export function normalizeAdminImageLink(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let trimmed = raw.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) return null;

  if (/^(javascript|vbscript|file|blob|data):/i.test(trimmed)) {
    return null;
  }

  if (isVideoMediaUrl(trimmed)) {
    return null;
  }

  if (trimmed.startsWith('//')) {
    return null;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return null;
      }
      return parsed.href;
    } catch {
      return null;
    }
  }

  if (!trimmed.startsWith('/')) {
    trimmed = `/${trimmed.replace(/^\.\/+/, '')}`;
  }
  trimmed = trimmed.replace(/\/{2,}/g, '/');
  return trimmed.length > 1 ? trimmed : null;
}

export function getImageCatalogDedupeKey(rawUrl: string): string {
  const normalized = normalizeAdminImageLink(rawUrl);
  if (!normalized) return rawUrl.trim().toLowerCase();

  if (/^https?:\/\//i.test(normalized)) {
    try {
      const parsed = new URL(normalized);
      const cleanPath = decodeURIComponent(parsed.pathname).replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
      return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${cleanPath.toLowerCase()}${parsed.search}`;
    } catch {
      return normalized.toLowerCase();
    }
  }

  const [pathOnly, queryPart] = normalized.split('#')[0].split('?');
  let decodedPath = pathOnly;
  try {
    decodedPath = decodeURIComponent(pathOnly);
  } catch {
    decodedPath = pathOnly;
  }
  const cleanPath = decodedPath.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
  return `${cleanPath.toLowerCase()}${queryPart ? `?${queryPart}` : ''}`;
}

function extractFilenameStem(url: string): string {
  const withoutQuery = url.split(/[?#]/)[0] ?? url;
  const segments = withoutQuery.split('/').filter(Boolean);
  const last = segments[segments.length - 1] ?? '';
  return last.replace(/\.[a-z0-9]+$/i, '');
}

function toTitleCaseWords(text: string): string {
  return text
    .split(/[-_\s]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function deriveImageOptionLabel(url: string, contextName?: string): string {
  const stem = extractFilenameStem(url);
  const stemParts = stem.split(/[-_]+/).filter(Boolean);
  const lastToken = (stemParts[stemParts.length - 1] ?? '').toLowerCase();
  const suffixLabel = SUFFIX_LABELS[lastToken];

  const cleanContext = contextName?.trim();
  if (cleanContext) {
    if (suffixLabel && !cleanContext.toLowerCase().includes(suffixLabel.toLowerCase())) {
      return `${cleanContext} — ${suffixLabel}`;
    }
    return cleanContext;
  }

  return toTitleCaseWords(stem) || url;
}

export function tokenizeImageSimilarityText(raw: string): string[] {
  const cleaned = raw
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}(?=\b|$)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_TOKENS.has(t));

  return Array.from(new Set(tokens));
}

export function buildAdminImageCatalogOptions({
  products = [],
  portfolioProjects = [],
}: BuildAdminImageCatalogInput): AdminImageCatalogOption[] {
  const entriesByKey = new Map<string, AdminImageCatalogOption>();

  const registerImage = (params: {
    rawUrl: unknown;
    contextName?: string;
    category?: string;
    sourceLabel?: string;
    extraKeywords?: string[];
  }) => {
    const normalizedUrl = normalizeAdminImageLink(params.rawUrl);
    if (!normalizedUrl) return;

    const dedupeKey = getImageCatalogDedupeKey(normalizedUrl);
    const stem = extractFilenameStem(normalizedUrl);
    const derivedLabel = deriveImageOptionLabel(normalizedUrl, params.contextName);

    const incomingKeywords = tokenizeImageSimilarityText(
      [
        normalizedUrl,
        stem,
        params.contextName ?? '',
        params.category ?? '',
        ...(params.extraKeywords ?? []),
      ].join(' ')
    );

    const existing = entriesByKey.get(dedupeKey);
    if (existing) {
      if (params.sourceLabel && !existing.sources.includes(params.sourceLabel)) {
        existing.sources.push(params.sourceLabel);
      }
      if (!existing.category && params.category?.trim()) {
        existing.category = params.category.trim();
      }
      const kwSet = new Set([...existing.keywords, ...incomingKeywords]);
      existing.keywords = Array.from(kwSet);
      return;
    }

    entriesByKey.set(dedupeKey, {
      url: normalizedUrl,
      label: derivedLabel,
      ...(params.category?.trim() ? { category: params.category.trim() } : {}),
      sources: params.sourceLabel ? [params.sourceLabel] : [],
      keywords: incomingKeywords,
    });
  };

  for (const product of products) {
    const prodName = product.nama?.trim();
    const prodCategory = product.kategori?.trim();
    const sourceLabel = prodName ? `Produk: ${prodName}` : 'Produk';

    if (product.gambarSampul) {
      registerImage({
        rawUrl: product.gambarSampul,
        contextName: prodName,
        category: prodCategory,
        sourceLabel,
      });
    }

    if (Array.isArray(product.media)) {
      for (const item of product.media) {
        const resolved = resolveProductMediaEntry(item);
        if (resolved && resolved.type === 'image') {
          registerImage({
            rawUrl: resolved.url,
            contextName: prodName,
            category: prodCategory,
            sourceLabel,
            extraKeywords: resolved.judul ? [resolved.judul] : undefined,
          });
        }
      }
    }
  }

  for (const project of portfolioProjects) {
    const projTitle = project.judul?.trim();
    const projCategory = project.kategori?.trim();
    const sourceLabel = projTitle ? `Portofolio: ${projTitle}` : 'Portofolio';

    if (project.gambarUtama) {
      registerImage({
        rawUrl: project.gambarUtama,
        contextName: projTitle,
        category: projCategory,
        sourceLabel,
      });
    }

    if (Array.isArray(project.galeriGambar)) {
      for (const url of project.galeriGambar) {
        registerImage({
          rawUrl: url,
          contextName: projTitle,
          category: projCategory,
          sourceLabel,
        });
      }
    }
  }

  return Array.from(entriesByKey.values());
}

function computeSimilarityScore(
  option: AdminImageCatalogOption,
  contextTokens: string[],
  currentValueKey: string | null
): number {
  let score = 0;

  if (currentValueKey && getImageCatalogDedupeKey(option.url) === currentValueKey) {
    score += 1000;
  }

  if (contextTokens.length === 0) return score;

  const optionText = `${option.label} ${option.category ?? ''} ${option.url} ${option.sources.join(' ')}`.toLowerCase();
  const optionTokenSet = new Set(option.keywords);

  for (const token of contextTokens) {
    if (optionTokenSet.has(token)) {
      score += 25;
    } else if (optionText.includes(token)) {
      score += 10;
    }
  }

  return score;
}

export function rankAndFilterAdminImageOptions(
  options: readonly AdminImageCatalogOption[],
  params: RankAdminImageOptionsParams = {}
): AdminImageCatalogOption[] {
  const {
    query = '',
    currentValue = '',
    contextHint = '',
    isFiltering = false,
  } = params;

  const trimmedQuery = query.trim().toLowerCase();
  const trimmedCurrent = currentValue.trim();
  const currentValueKey = trimmedCurrent ? getImageCatalogDedupeKey(trimmedCurrent) : null;

  const contextTokens = tokenizeImageSimilarityText(
    [contextHint, extractFilenameStem(trimmedCurrent)].filter(Boolean).join(' ')
  );

  const shouldFilter = isFiltering && trimmedQuery.length > 0;

  const filtered = shouldFilter
    ? options.filter((opt) => {
        const haystack = [
          opt.label,
          opt.url,
          opt.category ?? '',
          ...opt.sources,
          ...opt.keywords,
        ]
          .join(' ')
          .toLowerCase();

        if (haystack.includes(trimmedQuery)) return true;

        const queryTokens = trimmedQuery.split(/\s+/).filter(Boolean);
        return queryTokens.every((token) => haystack.includes(token));
      })
    : [...options];

  return filtered
    .map((opt, index) => ({
      opt,
      index,
      score: computeSimilarityScore(opt, contextTokens, currentValueKey),
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.index - b.index;
    })
    .map((entry) => entry.opt);
}

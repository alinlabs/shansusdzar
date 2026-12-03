import type { ProductItem } from '../types/product';
import { getProductCoverImage, resolveProductMediaEntry } from './product-catalog';
import type { VisualMediaSlide } from './visual-media';
import {
  composeWhatsAppMessage,
  sanitizeWhatsAppInline,
  waBulletField,
  waGreeting,
  waNumberedList,
  waSection,
} from './whatsapp-format';

export type MediaSourceKind =
  | 'product'
  | 'portfolio'
  | 'news'
  | 'material'
  | 'admin'
  | 'general';

export interface MediaViewerItem {
  id: string;
  kind: 'image' | 'video';
  src: string | null;
  poster?: string;
  title: string;
  alt?: string;
  fallbackLabel?: string;
}

export interface MediaConsultationMeta {
  sourceKind: MediaSourceKind;
  itemId?: string;
  title?: string;
  category?: string;
  subtitle?: string;
  pagePath?: string;
}

export interface MediaContextPayload {
  items: MediaViewerItem[];
  initialIndex: number;
  consultation: MediaConsultationMeta;
  allowConsultation?: boolean;
  hideViewFullOption?: boolean;
  onActiveIndexSync?: (index: number) => void;
}

export const MINI_GALLERY_INTRO_SHOW_DELAY_MS = 240;
export const MINI_GALLERY_INTRO_VISIBLE_MS = 3000;
export const MINI_GALLERY_INTRO_FADE_MS = 500;
export const MINI_GALLERY_PEEK_SCROLL_PX = 36;

export const LONG_PRESS_DURATION_MS = 480;
export const LONG_PRESS_MOVE_TOLERANCE_PX = 8;

const INVALID_TEXT_TOKENS = new Set(['undefined', 'null', 'nan']);

export function sanitizeContextText(value?: string | null, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed || INVALID_TEXT_TOKENS.has(trimmed.toLowerCase())) {
    return fallback;
  }
  return trimmed;
}

export function clampViewerIndex(index: number, total: number, wrap = true): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const normalized = Number.isFinite(index) ? Math.trunc(index) : 0;
  if (wrap) {
    return ((normalized % total) + total) % total;
  }
  return Math.max(0, Math.min(total - 1, normalized));
}

export function clampContextMenuPosition(params: {
  pointerX: number;
  pointerY: number;
  menuWidth: number;
  menuHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  margin?: number;
  offset?: number;
}): { left: number; top: number } {
  const margin = params.margin ?? 10;
  const offset = params.offset ?? 6;
  const vw = Math.max(margin * 2 + 1, params.viewportWidth);
  const vh = Math.max(margin * 2 + 1, params.viewportHeight);
  const w = Math.max(0, Math.min(params.menuWidth, vw - margin * 2));
  const h = Math.max(0, Math.min(params.menuHeight, vh - margin * 2));

  const maxLeft = Math.max(margin, vw - w - margin);
  const maxTop = Math.max(margin, vh - h - margin);

  let left = params.pointerX + offset;
  if (left > maxLeft) {
    const flippedLeft = params.pointerX - w - offset;
    left = flippedLeft >= margin ? flippedLeft : maxLeft;
  }
  left = Math.max(margin, Math.min(maxLeft, left));

  let top = params.pointerY + offset;
  if (top > maxTop) {
    const flippedTop = params.pointerY - h - offset;
    top = flippedTop >= margin ? flippedTop : maxTop;
  }
  top = Math.max(margin, Math.min(maxTop, top));

  return {
    left: Math.round(left),
    top: Math.round(top),
  };
}

export function supportsMediaConsultation(sourceKind: MediaSourceKind): boolean {
  return sourceKind !== 'admin';
}

export function slidesToMediaViewerItems(
  slides: readonly VisualMediaSlide[],
  fallbackTitle: string
): MediaViewerItem[] {
  const safeFallbackTitle = sanitizeContextText(fallbackTitle, 'Media');
  return slides.map((slide, idx) => {
    const slideTitle = sanitizeContextText(slide.title, `${safeFallbackTitle} ${idx + 1}`);
    if (slide.kind === 'video') {
      return {
        id: slide.id,
        kind: 'video',
        src: sanitizeContextText(slide.src, '') || null,
        poster: slide.poster,
        title: slideTitle,
        alt: slideTitle,
        fallbackLabel: safeFallbackTitle,
      };
    }

    return {
      id: slide.id,
      kind: 'image',
      src: slide.src,
      title: slideTitle,
      alt: slideTitle,
      fallbackLabel: sanitizeContextText(slide.fallbackLabel, safeFallbackTitle),
    };
  });
}

export function productToMediaViewerItems(
  product: Pick<ProductItem, 'id' | 'nama' | 'kategori' | 'gambarSampul' | 'media'>
): MediaViewerItem[] {
  const coverImage = getProductCoverImage(product);
  const items: MediaViewerItem[] = [];
  const seen = new Set<string>();

  const addImage = (url: string | null | undefined, id: string, title: string) => {
    const cleaned = url?.trim();
    if (!cleaned || seen.has(cleaned)) return;
    seen.add(cleaned);
    items.push({
      id,
      kind: 'image',
      src: cleaned,
      title,
      alt: title,
      fallbackLabel: product.kategori,
    });
  };

  addImage(coverImage, `${product.id}-cover`, product.nama);
  (product.media ?? []).forEach((entry, idx) => {
    const resolved = resolveProductMediaEntry(entry);
    if (!resolved) return;
    if (resolved.type === 'video') {
      if (!seen.has(resolved.url)) {
        seen.add(resolved.url);
        items.push({
          id: `${product.id}-video-${idx}`,
          kind: 'video',
          src: resolved.url,
          poster: resolved.poster || coverImage || undefined,
          title: resolved.judul || `${product.nama} · Video`,
        });
      }
    } else {
      addImage(resolved.url, `${product.id}-img-${idx}`, resolved.judul || product.nama);
    }
  });

  if (items.length === 0) {
    items.push({
      id: `${product.id}-fallback`,
      kind: 'image',
      src: null,
      title: product.nama,
      alt: product.nama,
      fallbackLabel: product.kategori,
    });
  }

  return items;
}

export function shouldStartMiniGalleryIntro(params: {
  slideCount: number;
  is3dModeOpen: boolean;
  seenItemKeys: ReadonlySet<string>;
  itemKey: string;
}): boolean {
  const key = sanitizeContextText(params.itemKey);
  if (!key) return false;
  if (params.slideCount <= 1) return false;
  if (params.is3dModeOpen) return false;
  return !params.seenItemKeys.has(key);
}

export function buildContextualMediaWhatsAppMessage(
  meta: MediaConsultationMeta,
  brandName = 'Shansus Dzar Indonesia',
  activeMediaTitle?: string | null
): string {
  const safeBrand = sanitizeWhatsAppInline(brandName, 'Shansus Dzar Indonesia');
  const title = sanitizeContextText(meta.title);
  const category = sanitizeContextText(meta.category);
  const subtitle = sanitizeContextText(meta.subtitle);
  const itemId = sanitizeContextText(meta.itemId);
  const mediaLabel = sanitizeContextText(activeMediaTitle);

  const visibleMediaNote =
    mediaLabel && mediaLabel.toLowerCase() !== title.toLowerCase() ? mediaLabel : '';

  switch (meta.sourceKind) {
    case 'product': {
      const productName = title || 'Produk Furniture & Interior Custom';
      return composeWhatsAppMessage({
        greeting: waGreeting(safeBrand),
        intro: 'Saya tertarik berkonsultasi mengenai produk berikut:',
        sections: [
          waSection('Detail Produk', [
            waBulletField('Nama Produk', productName),
            waBulletField('Kategori', category),
            waBulletField('Kode Produk', itemId),
            waBulletField('Bagian Visual', visibleMediaNote),
          ]),
          waSection(
            'Hal yang Ingin Ditanyakan',
            waNumberedList([
              'Estimasi ukuran sesuai kondisi ruangan saya',
              'Rekomendasi material dasar dan finishing terbaik',
              'Estimasi biaya serta jadwal pengerjaan',
            ])
          ),
        ],
        closing: 'Terima kasih.',
      });
    }

    case 'portfolio': {
      const projectName = title || 'Proyek Interior Studio';
      return composeWhatsAppMessage({
        greeting: waGreeting(safeBrand),
        intro: 'Saya melihat referensi hasil pengerjaan portofolio berikut dan ingin berkonsultasi:',
        sections: [
          waSection('Referensi Portofolio', [
            waBulletField('Nama Proyek', projectName),
            waBulletField('Kategori', category),
            waBulletField('Detail Proyek', subtitle),
            waBulletField('Bagian Visual', visibleMediaNote),
          ]),
          waSection(
            'Kebutuhan Konsultasi',
            waNumberedList([
              'Penyesuaian konsep penataan ruang & desain furniture serupa',
              'Pilihan material dan finishing sesuai anggaran',
              'Estimasi biaya serta jadwal survei pengukuran',
            ])
          ),
        ],
        closing: 'Terima kasih.',
      });
    }

    case 'news': {
      const articleTitle = title || 'Artikel & Liputan Workshop';
      return composeWhatsAppMessage({
        greeting: waGreeting(safeBrand),
        intro: 'Saya membaca artikel berikut dan ingin berkonsultasi lebih lanjut:',
        sections: [
          waSection('Referensi Artikel', [
            waBulletField('Judul Artikel', articleTitle),
            waBulletField('Kategori', category),
            waBulletField('Bagian Visual', visibleMediaNote),
          ]),
          waSection(
            'Topik Konsultasi',
            waNumberedList([
              'Penerapan konsep layanan interior dan furniture custom yang dibahas',
              'Rekomendasi material, spesifikasi teknis, serta estimasi biaya',
            ])
          ),
        ],
        closing: 'Terima kasih.',
      });
    }

    case 'material': {
      const materialName = title || 'Spesifikasi Material Interior';
      return composeWhatsAppMessage({
        greeting: waGreeting(safeBrand),
        intro: 'Saya sedang mempelajari panduan material berikut dan membutuhkan arahan tim:',
        sections: [
          waSection('Referensi Material', [
            waBulletField('Nama Material', materialName),
            waBulletField('Kategori', category),
            waBulletField('Bagian Visual', visibleMediaNote),
          ]),
          waSection(
            'Poin Pertanyaan',
            waNumberedList([
              'Kecocokan material ini untuk kebutuhan proyek furniture atau interior saya',
              'Rekomendasi finishing yang paling sesuai dan perawatannya',
              'Estimasi perhitungan biaya pengerjaan',
            ])
          ),
        ],
        closing: 'Terima kasih.',
      });
    }

    case 'general':
    default: {
      const refTitle = title || mediaLabel || 'Referensi Visual Studio';
      return composeWhatsAppMessage({
        greeting: waGreeting(safeBrand),
        intro: 'Saya melihat referensi visual berikut di situs resmi studio dan ingin berkonsultasi:',
        sections: [
          waSection('Referensi Visual', [
            waBulletField('Judul Referensi', refTitle),
            waBulletField('Kategori', category),
            waBulletField('Bagian Visual', visibleMediaNote),
          ]),
          waSection(
            'Poin Konsultasi',
            waNumberedList([
              'Diskusi kebutuhan furniture atau interior custom',
              'Estimasi ukuran, pemilihan material, serta jadwal pengerjaan',
            ])
          ),
        ],
        closing: 'Terima kasih.',
      });
    }
  }
}

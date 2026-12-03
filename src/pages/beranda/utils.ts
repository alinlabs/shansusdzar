import {
  DEFAULT_BERANDA_CONTENT,
  DEFAULT_PORTFOLIO_PROJECTS,
} from '../../lib/cms-defaults';
import { resolveCatalogStartingPrice } from '../../lib/catalog-pricing';
import { deriveReviewsFromPortfolio } from '../../lib/portfolio-filter';
import { getProductCoverImage } from '../../lib/product-catalog';
import type {
  ClientReviewData,
  CustomInteriorPricingConfig,
  PortfolioCaseStudy,
} from '../../types/cms';
import type { ProductItem } from '../../types/product';

export const HOME_TESTIMONIALS_LIMIT = 6;
export const HOME_SHOWCASE_MIN_COUNT = 6;

export interface ProcessStepItem {
  id: string;
  nomor: string;
  judul: string;
  deskripsi: string;
  detail?: string;
  gambar?: string;
  teksAltGambar?: string;
}

export interface PortfolioItem {
  id: string;
  judul: string;
  kategori: string;
  cakupan: string;
  catatanMaterial: string;
  deskripsi: string;
  gambarUtama: string;
  teksAlt: string;
}

export interface ClientReviewItem {
  id: string;
  namaKlien: string;
  inisial: string;
  konteksProyek: string;
  penilaian: number;
  komentar: string;
}

export const HERO_MEDIA = DEFAULT_BERANDA_CONTENT.mediaHero ?? {
  sumberVideo: '/hero.webm',
  sumberGambar: '/images/hero-interior-studio.webp',
};

export const BERANDA_DRAFT_COPY = {
  labelHero: DEFAULT_BERANDA_CONTENT.labelHero,
  judulHero: DEFAULT_BERANDA_CONTENT.judulHero,
  judulHeroBarisDua: DEFAULT_BERANDA_CONTENT.judulHeroBarisDua,
  deskripsiHero: DEFAULT_BERANDA_CONTENT.deskripsiHero,
  deskripsiHeroBarisDua: DEFAULT_BERANDA_CONTENT.deskripsiHeroBarisDua,
  labelPortofolio: DEFAULT_BERANDA_CONTENT.labelPortofolio,
  judulPortofolio: DEFAULT_BERANDA_CONTENT.judulPortofolio,
  labelUnggulan: DEFAULT_BERANDA_CONTENT.labelUnggulan,
  judulUnggulan: DEFAULT_BERANDA_CONTENT.judulUnggulan,
  labelProses: DEFAULT_BERANDA_CONTENT.labelProses,
  judulProses: DEFAULT_BERANDA_CONTENT.judulProses,
  deskripsiProses: DEFAULT_BERANDA_CONTENT.deskripsiProses,
  labelTestimoni: DEFAULT_BERANDA_CONTENT.labelTestimoni,
  judulTestimoni: DEFAULT_BERANDA_CONTENT.judulTestimoni,
} as const;

export const PORTFOLIO_ITEMS: PortfolioItem[] = DEFAULT_PORTFOLIO_PROJECTS
  .filter((item) => item.tampilDiBeranda)
  .map((item) => ({
    id: item.id,
    judul: item.judul,
    kategori: item.kategori,
    cakupan: item.cakupan,
    catatanMaterial: '',
    deskripsi: item.deskripsi,
    gambarUtama: item.gambarUtama,
    teksAlt: item.teksAlt,
  }));

export const PROCESS_STEPS_DRAFT: ProcessStepItem[] =
  DEFAULT_BERANDA_CONTENT.tahapanProses as ProcessStepItem[];

export const CLIENT_REVIEWS_DEMO: ClientReviewItem[] = deriveReviewsFromPortfolio(
  DEFAULT_PORTFOLIO_PROJECTS
);

export function selectHomeTestimonials(
  projects: readonly PortfolioCaseStudy[],
  limit: number = HOME_TESTIMONIALS_LIMIT,
  randomFn: () => number = Math.random
): ClientReviewData[] {
  if (limit <= 0) return [];
  return deriveReviewsFromPortfolio(projects, randomFn).slice(0, limit);
}

export function getNextSlideIndex(currentIndex: number, totalItems: number): number {
  if (totalItems <= 0) return 0;
  return (currentIndex + 1) % totalItems;
}

export function getPrevSlideIndex(currentIndex: number, totalItems: number): number {
  if (totalItems <= 0) return 0;
  return (currentIndex - 1 + totalItems) % totalItems;
}

export function getVisibleCarouselWindow<T>(
  items: readonly T[],
  startIndex: number,
  visibleCount: number
): T[] {
  if (items.length === 0 || visibleCount <= 0) return [];
  const count = Math.min(visibleCount, items.length);
  const result: T[] = [];
  for (let i = 0; i < count; i += 1) {
    const idx = (((startIndex + i) % items.length) + items.length) % items.length;
    result.push(items[idx]);
  }
  return result;
}

export function pickRandomProducts<T>(
  items: readonly T[],
  count: number,
  randomFn: () => number = Math.random
): T[] {
  if (items.length === 0 || count <= 0) return [];
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(randomFn() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(count, copy.length));
}

export function selectHomeShowcaseProducts(
  products: readonly ProductItem[],
  siteCustomPricing?: CustomInteriorPricingConfig | null,
  minCount: number = HOME_SHOWCASE_MIN_COUNT
): ProductItem[] {
  if (products.length === 0) return [];

  const ranked = products.map((product, index) => {
    const priceInfo = resolveCatalogStartingPrice(product, siteCustomPricing);
    return {
      product,
      index,
      hasCover: Boolean(getProductCoverImage(product)),
      promoActive: priceInfo.promoActive,
      discountPercent: priceInfo.discountPercent ?? 0,
      numericPrice: priceInfo.numericPrice,
    };
  });

  const promoItems = ranked
    .filter((entry) => entry.promoActive)
    .sort((a, b) => {
      if (b.discountPercent !== a.discountPercent) {
        return b.discountPercent - a.discountPercent;
      }
      if (b.numericPrice !== a.numericPrice) {
        return b.numericPrice - a.numericPrice;
      }
      if (a.hasCover !== b.hasCover) {
        return a.hasCover ? -1 : 1;
      }
      return a.index - b.index;
    });

  if (promoItems.length >= minCount) {
    return promoItems.map((entry) => entry.product);
  }

  const normalItems = ranked
    .filter((entry) => !entry.promoActive)
    .sort((a, b) => {
      if (a.hasCover !== b.hasCover) {
        return a.hasCover ? -1 : 1;
      }
      if (b.numericPrice !== a.numericPrice) {
        return b.numericPrice - a.numericPrice;
      }
      return a.index - b.index;
    });

  const neededNormal = Math.max(0, minCount - promoItems.length);
  return [...promoItems, ...normalItems.slice(0, neededNormal)].map((entry) => entry.product);
}

function getTrailingDesktopColSpans(remCount: number): Array<3 | 6 | 12> {
  if (remCount <= 0) return [];
  if (remCount === 1) return [12];
  if (remCount === 2) return [6, 6];
  if (remCount === 3) return [3, 3, 6];
  if (remCount === 4) return [3, 3, 3, 3];
  return [3, 3, 6, ...getTrailingDesktopColSpans(remCount - 3)];
}

export function getHomeShowcaseTileSpanClass(index: number, totalCount: number): string {
  if (totalCount <= 1) {
    return 'col-span-2 md:col-span-12 md:row-span-2 aspect-[16/9] md:aspect-auto';
  }
  if (totalCount === 2) {
    return 'col-span-2 md:col-span-6 md:row-span-2 aspect-[16/9] md:aspect-auto';
  }
  if (totalCount === 3) {
    if (index === 0) {
      return 'col-span-2 md:col-span-6 md:row-span-2 aspect-[16/9] md:aspect-auto';
    }
    return 'col-span-1 md:col-span-6 md:row-span-1 aspect-[4/5] md:aspect-auto';
  }

  const isOddTrailingMobile = (totalCount - 1) % 2 === 1 && index === totalCount - 1;
  const mobileClass =
    index === 0
      ? 'col-span-2 aspect-[16/9]'
      : isOddTrailingMobile
        ? 'col-span-2 aspect-[2/1]'
        : 'col-span-1 aspect-[4/5]';

  let desktopClass = 'md:col-span-6 md:row-span-1 md:aspect-auto';
  if (index === 0) {
    desktopClass = 'md:col-span-6 md:row-span-2 md:aspect-auto';
  } else if (index === 1) {
    desktopClass = 'md:col-span-6 md:row-span-1 md:aspect-auto';
  } else if (index === 2 || index === 3) {
    desktopClass = 'md:col-span-3 md:row-span-1 md:aspect-auto';
  } else {
    const trailingSpans = getTrailingDesktopColSpans(totalCount - 4);
    const colSpan = trailingSpans[index - 4] ?? 6;
    if (colSpan === 12) {
      desktopClass = 'md:col-span-12 md:row-span-1 md:aspect-auto';
    } else if (colSpan === 3) {
      desktopClass = 'md:col-span-3 md:row-span-1 md:aspect-auto';
    } else {
      desktopClass = 'md:col-span-6 md:row-span-1 md:aspect-auto';
    }
  }

  return `${mobileClass} ${desktopClass}`;
}


import {
  getAvailableFinishLabelsFromTariff,
  getAvailableMaterialLabelsFromTariff,
  resolveCatalogStartingPrice,
} from '../../../lib/catalog-pricing';
import { getProductCoverImage, parseReferenceSizeCm } from '../../../lib/product-catalog';
import type { CustomInteriorPricingConfig } from '../../../types/cms';
import type { ProductItem } from '../../../types/product';
import type { CatalogFilterState, CatalogSortOption } from './types';

export const ALL_CATEGORIES_VALUE = 'Semua';

export const SORT_OPTIONS: Array<{ nilai: CatalogSortOption; label: string }> = [
  { nilai: 'featured', label: 'Urutan Koleksi' },
  { nilai: 'name-asc', label: 'Nama: A - Z' },
  { nilai: 'name-desc', label: 'Nama: Z - A' },
  { nilai: 'price-asc', label: 'Harga: Terendah' },
];

export function selectTopCollageProducts(
  products: readonly ProductItem[],
  count = 3,
  siteCustomPricing?: CustomInteriorPricingConfig | null
): ProductItem[] {
  if (products.length === 0 || count <= 0) return [];

  const ranked = products.map((product, index) => ({
    product,
    index,
    hasCover: Boolean(getProductCoverImage(product)),
    price: getEffectivePrice(product, siteCustomPricing),
  }));

  ranked.sort((a, b) => {
    if (a.hasCover !== b.hasCover) {
      return a.hasCover ? -1 : 1;
    }
    if (b.price !== a.price) {
      return b.price - a.price;
    }
    return a.index - b.index;
  });

  return ranked.slice(0, Math.min(count, ranked.length)).map((entry) => entry.product);
}

export function extractAvailableCategories(products: ProductItem[]): string[] {
  const unique = new Set<string>();
  for (const product of products) {
    const trimmed = product.kategori.trim();
    if (trimmed) unique.add(trimmed);
  }
  return [ALL_CATEGORIES_VALUE, ...Array.from(unique)];
}

function getEffectivePrice(
  product: ProductItem,
  siteCustomPricing?: CustomInteriorPricingConfig | null
): number {
  return resolveCatalogStartingPrice(product, siteCustomPricing).numericPrice;
}

export function filterAndSortProducts(
  products: ProductItem[],
  filters: CatalogFilterState,
  siteCustomPricing?: CustomInteriorPricingConfig | null
): ProductItem[] {
  const normalizedQuery = filters.searchQuery.trim().toLowerCase();

  const filtered = products.filter((product) => {
    if (
      filters.category !== ALL_CATEGORIES_VALUE &&
      product.kategori.toLowerCase() !== filters.category.toLowerCase()
    ) {
      return false;
    }

    if (!normalizedQuery) return true;

    const haystack = [
      product.nama,
      product.kategori,
      product.deskripsiSingkat,
      ...product.referensiUkuran,
      ...extractBaseMaterialBadges(product),
      ...extractFinishingBadges(product),
      ...product.customisasi,
      ...product.include,
      ...(product.pilihanWarna ?? []).map((c) => c.nama),
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(normalizedQuery);
  });

  const ranked = filtered.map((product, index) => {
    const priceInfo = resolveCatalogStartingPrice(product, siteCustomPricing);
    return {
      product,
      index,
      promoActive: priceInfo.promoActive,
      discountPercent: priceInfo.discountPercent ?? 0,
      numericPrice: priceInfo.numericPrice,
    };
  });

  ranked.sort((a, b) => {
    if (filters.sortBy === 'name-asc') {
      return a.product.nama.localeCompare(b.product.nama, 'id') || a.index - b.index;
    }
    if (filters.sortBy === 'name-desc') {
      return b.product.nama.localeCompare(a.product.nama, 'id') || a.index - b.index;
    }
    if (filters.sortBy === 'price-asc') {
      return a.numericPrice - b.numericPrice || a.index - b.index;
    }

    // Default ('featured'): promo tertinggi (% desc) lebih dulu, lalu normal dari harga termahal (desc)
    if (a.promoActive !== b.promoActive) {
      return a.promoActive ? -1 : 1;
    }
    if (a.promoActive && b.promoActive) {
      if (b.discountPercent !== a.discountPercent) {
        return b.discountPercent - a.discountPercent;
      }
      if (b.numericPrice !== a.numericPrice) {
        return b.numericPrice - a.numericPrice;
      }
      return a.index - b.index;
    }
    if (b.numericPrice !== a.numericPrice) {
      return b.numericPrice - a.numericPrice;
    }
    return a.index - b.index;
  });

  return ranked.map((entry) => entry.product);
}

export function formatDimensionsSummary(referensiUkuran: string | readonly string[]): string {
  const list = Array.isArray(referensiUkuran) ? referensiUkuran : [referensiUkuran];
  const formatted = list
    .map((entry) => {
      const parsed = parseReferenceSizeCm(entry);
      if (parsed) return `P ${parsed.lengthCm} cm × L ${parsed.widthCm} cm`;
      const trimmed = String(entry ?? '').trim();
      return trimmed ? `${trimmed} cm` : null;
    })
    .filter((entry): entry is string => entry !== null);

  return formatted.length > 0
    ? formatted.join(' · ')
    : 'Dimensi dikonfirmasi sesuai kebutuhan ruangan.';
}

function deduplicateCaseInsensitive(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function extractDimensionBadges(referensiUkuran: string | readonly string[]): string[] {
  const badges: string[] = ['Custom'];
  const list = Array.isArray(referensiUkuran) ? referensiUkuran : [referensiUkuran];
  for (const entry of list) {
    const parsed = parseReferenceSizeCm(entry);
    if (parsed) {
      badges.push(`${parsed.lengthCm}×${parsed.widthCm} cm`);
    } else if (String(entry ?? '').trim()) {
      badges.push(`${String(entry).trim()} cm`);
    }
  }
  return deduplicateCaseInsensitive(badges);
}

export function extractBaseMaterialBadges(product: ProductItem): string[] {
  return deduplicateCaseInsensitive(getAvailableMaterialLabelsFromTariff(product));
}

export function extractFinishingBadges(product: ProductItem): string[] {
  return deduplicateCaseInsensitive(getAvailableFinishLabelsFromTariff(product));
}

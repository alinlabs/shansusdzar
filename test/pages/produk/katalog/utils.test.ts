import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProductItem } from '../../../../src/types/product';
import {
  ALL_CATEGORIES_VALUE,
  extractAvailableCategories,
  extractBaseMaterialBadges,
  extractDimensionBadges,
  extractFinishingBadges,
  filterAndSortProducts,
  formatDimensionsSummary,
  selectTopCollageProducts,
} from '../../../../src/pages/produk/katalog/utils';

const SAMPLE_PRODUCTS: ProductItem[] = [
  {
    id: 'p1',
    slug: 'sofa-minimalis',
    nama: 'Sofa Minimalis',
    kategori: 'Ruang Tamu',
    deskripsiSingkat: 'Sofa tiga dudukan dengan rangka Multipleks.',
    media: ['/img/sofa.webp'],
    pilihanWarna: [{ id: 'oat', nama: 'Gandum', hex: '#D8D1C7' }],
    referensiUkuran: ['210x85', '240x85'],
    harga: {
      hpl: { multipleks: 2500000 },
      duco: {},
    },
    customisasi: [],
    include: [],
  },
  {
    id: 'p2',
    slug: 'meja-makan',
    nama: 'Meja Makan Minimalis',
    kategori: 'Ruang Makan',
    deskripsiSingkat: 'Meja makan keluarga.',
    media: ['/img/meja.webp'],
    pilihanWarna: [],
    referensiUkuran: ['200x90'],
    harga: {
      hpl: { blockboard: 1800000 },
      duco: { blockboard: 4500000 },
    },
    customisasi: [],
    include: [],
  },
  {
    id: 'p3',
    slug: 'kabinet-pantry',
    nama: 'Kabinet Pantry',
    kategori: 'Ruang Tamu',
    deskripsiSingkat: 'Kabinet serbaguna.',
    media: ['/img/pantry.webp'],
    pilihanWarna: [],
    referensiUkuran: ['150x60'],
    harga: {
      hpl: { pvc: 2000000 },
      duco: {},
    },
    customisasi: [],
    include: [],
  },
];

test('extractAvailableCategories returns unique categories driven by catalog data', () => {
  const categories = extractAvailableCategories(SAMPLE_PRODUCTS);
  assert.deepEqual(categories, [ALL_CATEGORIES_VALUE, 'Ruang Tamu', 'Ruang Makan']);
});

test('filterAndSortProducts filters by category and derives searchable materials from harga', () => {
  const byCategory = filterAndSortProducts(SAMPLE_PRODUCTS, {
    searchQuery: '',
    category: 'Ruang Tamu',
    sortBy: 'featured',
  });
  assert.equal(byCategory.length, 2);

  const byMaterial = filterAndSortProducts(SAMPLE_PRODUCTS, {
    searchQuery: 'pvc',
    category: ALL_CATEGORIES_VALUE,
    sortBy: 'featured',
  });
  assert.equal(byMaterial.length, 1);
  assert.equal(byMaterial[0].id, 'p3');
});

test('filterAndSortProducts sorts by lowest computed per-meter starting price cleanly', () => {
  const sorted = filterAndSortProducts(SAMPLE_PRODUCTS, {
    searchQuery: '',
    category: ALL_CATEGORIES_VALUE,
    sortBy: 'price-asc',
  });
  // p2 = 1.8M/m, p3 = 2.0M/m, p1 = 2.5M/m
  assert.deepEqual(
    sorted.map((p) => p.id),
    ['p2', 'p3', 'p1']
  );
});

test('filterAndSortProducts default featured sort places highest promo percent first, then normal most expensive descending', () => {
  const mixed: ProductItem[] = [
    {
      ...SAMPLE_PRODUCTS[1], // blockboard 1.8M -> normal
      id: 'norm-mid',
      nama: 'Normal Sedang',
      harga: { hpl: { blockboard: 1800000 }, duco: {} },
    },
    {
      ...SAMPLE_PRODUCTS[0], // 10% promo
      id: 'promo-10',
      nama: 'Promo 10%',
      promo: '10%',
      harga: { hpl: { blockboard: 1800000 }, duco: {} },
    },
    {
      ...SAMPLE_PRODUCTS[2], // blockboard 3.2M -> normal most expensive
      id: 'norm-high',
      nama: 'Normal Termahal',
      harga: { hpl: { blockboard: 3200000 }, duco: {} },
    },
    {
      ...SAMPLE_PRODUCTS[0], // blockboard 1.0M (pre-tax ~900,901) + nominal 500k => 55% promo
      id: 'promo-55',
      nama: 'Promo 55%',
      promo: '500000',
      harga: { hpl: { blockboard: 1000000 }, duco: {} },
    },
    {
      ...SAMPLE_PRODUCTS[0], // 20% promo
      id: 'promo-20',
      nama: 'Promo 20%',
      promo: '20%',
      harga: { hpl: { blockboard: 2000000 }, duco: {} },
    },
    {
      ...SAMPLE_PRODUCTS[1], // blockboard 1.0M -> normal cheapest
      id: 'norm-low',
      nama: 'Normal Murah',
      harga: { hpl: { blockboard: 1000000 }, duco: {} },
    },
  ];

  const sorted = filterAndSortProducts(mixed, {
    searchQuery: '',
    category: ALL_CATEGORIES_VALUE,
    sortBy: 'featured',
  });

  assert.deepEqual(
    sorted.map((p) => p.id),
    ['promo-55', 'promo-20', 'promo-10', 'norm-high', 'norm-mid', 'norm-low']
  );
});

test('formatDimensionsSummary parses referensiUkuran strings or arrays in cm', () => {
  assert.equal(formatDimensionsSummary('210x85'), 'P 210 cm × L 85 cm');
  assert.equal(
    formatDimensionsSummary(['200x60', '250x60']),
    'P 200 cm × L 60 cm · P 250 cm × L 60 cm'
  );
  assert.equal(formatDimensionsSummary([]), 'Dimensi dikonfirmasi sesuai kebutuhan ruangan.');
});

test('badge extractors derive Custom dimensions and available materials/finishing from harga', () => {
  assert.deepEqual(extractDimensionBadges(''), ['Custom']);
  assert.deepEqual(extractDimensionBadges(['200x60', '250x60']), [
    'Custom',
    '200×60 cm',
    '250×60 cm',
  ]);

  const fullSpecProduct: ProductItem = {
    ...SAMPLE_PRODUCTS[0],
    harga: {
      hpl: { blockboard: 1800000, multipleks: 2500000, pvc: 3500000 },
      duco: { blockboard: 4500000, multipleks: 4500000, pvc: 4500000 },
    },
  };
  assert.deepEqual(extractBaseMaterialBadges(fullSpecProduct), [
    'Blockboard',
    'Multipleks',
    'PVC Board',
  ]);
  assert.deepEqual(extractFinishingBadges(fullSpecProduct), ['HPL', 'Cat Duco']);
  assert.deepEqual(extractBaseMaterialBadges(SAMPLE_PRODUCTS[0]), ['Multipleks']);
  assert.deepEqual(extractFinishingBadges(SAMPLE_PRODUCTS[0]), ['HPL']);
});

test('selectTopCollageProducts picks the 3 highest per-meter catalog products descending without hardcoded overrides', () => {
  const mixedPriceCatalog: ProductItem[] = [
    ...SAMPLE_PRODUCTS,
    {
      ...SAMPLE_PRODUCTS[0],
      id: 'expensive-partition',
      nama: 'Partisi Premium',
      kategori: 'Ruang Keluarga',
      referensiUkuran: ['250x240'],
      harga: { hpl: { blockboard: 3200000 }, duco: {} }, // 3.2M/m2
      gambarSampul: '/img/partisi.webp',
    },
    {
      ...SAMPLE_PRODUCTS[0],
      id: 'no-image-super-expensive',
      nama: 'Produk Tanpa Gambar',
      kategori: 'Lainnya',
      media: [],
      gambarSampul: '',
      referensiUkuran: ['500x300'],
      harga: { hpl: { blockboard: 5000000 }, duco: {} },
    },
  ];

  // Expected descending order among items with cover images:
  // expensive-partition (3.2M/m2), p1 (2.5M/m), p3 (2.0M/m), [p2 is 1.8M/m], [no-image excluded before cover items]
  const top3 = selectTopCollageProducts(mixedPriceCatalog, 3);
  assert.deepEqual(
    top3.map((p) => p.id),
    ['expensive-partition', 'p1', 'p3']
  );

  // Sample products alone: p1 (2.5M) > p3 (2.0M) > p2 (1.8M)
  assert.deepEqual(
    selectTopCollageProducts(SAMPLE_PRODUCTS, 3).map((p) => p.id),
    ['p1', 'p3', 'p2']
  );

  assert.deepEqual(selectTopCollageProducts([], 3), []);
});

test('KatalogPage places highlighted shimmer custom estimation card at top above featured collage with exact title', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');

  const katalogSource = readFileSync(
    resolve(process.cwd(), 'src/pages/produk/katalog/index.tsx'),
    'utf8'
  );
  const cssSource = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

  const ctaIndex = katalogSource.indexOf('data-testid="catalog-custom-entry-card"');
  const featuredHeadingIndex = katalogSource.indexOf('data-testid="produk-featured-heading"');
  const collageIndex = katalogSource.indexOf('<SectionTopCatalogCollage');

  assert.ok(ctaIndex > -1, 'catalog-custom-entry-card must exist');
  assert.ok(featuredHeadingIndex > -1, 'produk-featured-heading must exist');
  assert.ok(collageIndex > -1, 'SectionTopCatalogCollage must exist');
  assert.ok(
    ctaIndex < featuredHeadingIndex && featuredHeadingIndex < collageIndex,
    'Custom CTA must precede featured heading, which must precede SectionTopCatalogCollage'
  );
  assert.ok(
    katalogSource.includes('<span className="sm:hidden">Produk Unggulan</span>') &&
      katalogSource.includes('<span className="hidden sm:inline">Produk Unggulan Terbaik</span>'),
    'Featured heading must render Produk Unggulan on mobile and Produk Unggulan Terbaik on desktop'
  );
  assert.ok(
    !katalogSource.includes('Desain`}') &&
      !katalogSource.includes('${activeCatalog.daftarProduk.length}'),
    'Catalog section headings must not render x Desain counters'
  );
  assert.ok(
    katalogSource.includes('Ayo Hitung Estimasi Custom Sendiri'),
    'CTA title must match exact wording'
  );
  assert.ok(
    katalogSource.includes('bg-gradient-to-r') && katalogSource.includes('cta-shimmer-layer'),
    'CTA card must include gradient highlight and shimmer overlay'
  );
  assert.ok(
    katalogSource.includes('hidden sm:flex size-11'),
    'Left icon box must be hidden on mobile viewports'
  );
  assert.ok(
    cssSource.includes('@keyframes cta-periodic-shimmer') &&
      cssSource.includes('.cta-shimmer-layer') &&
      cssSource.includes('prefers-reduced-motion'),
    'index.css must define periodic shimmer animation with reduced-motion safeguard'
  );
});

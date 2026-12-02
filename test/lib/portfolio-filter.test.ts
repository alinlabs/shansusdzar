import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BUSINESS_CONFIG } from '../../src/lib/business-config';
import { loadSqlSeedFixtures } from '../helpers/sql-test-fixtures';
import {
  ALL_PORTFOLIO_CATEGORIES,
  ALL_PORTFOLIO_YEARS,
  buildPortfolioDesktopGridColumns,
  buildPortfolioVisualSlides,
  cleanPortfolioClientName,
  computeNextPortfolioGridStartCol,
  computePortfolioAreaSqm,
  computePortfolioReviewStats,
  deriveClientInitials,
  deriveReviewsFromPortfolio,
  extractPortfolioCategories,
  extractPortfolioClientSalutation,
  extractPortfolioYears,
  filterPortfolioProjects,
  findMatchingProductForPortfolio,
  formatPortfolioClientWithSalutation,
  formatPortfolioDimensionSummary,
  generateNextPortfolioId,
  getPortfolioSlug,
  hasVisiblePortfolioReview,
  isPortfolioSlugTaken,
  normalizePortfolioDimensions,
  normalizePortfolioSalutation,
  partitionMobilePortfolioProjects,
  resolvePortfolioReferencePrice,
  resolveProductRealImageUrl,
  shufflePortfolioProjects,
  slugifyPortfolioTitle,
  syncPortfolioProjectsWithProducts,
} from '../../src/lib/portfolio-filter';
import { getProductSlug } from '../../src/lib/product-catalog';
import { buildPortfolioProjectJsonLd } from '../../src/lib/seo-schema';

test('SQL portfolio seed strictly conforms to port-000 IDs, catalog product IDs, 3-axis dimensi arrays, and clean schema', async () => {
  const { products, portfolioProjects } = await loadSqlSeedFixtures();
  const productIds = new Set(products.map((p) => p.id));

  assert.equal(portfolioProjects.length, products.length);

  for (let i = 0; i < portfolioProjects.length; i += 1) {
    const project = portfolioProjects[i];
    assert.match(project.id, /^port-\d{3}$/, `Invalid portfolio id: ${project.id}`);
    assert.equal(project.id, `port-${String(i + 1).padStart(3, '0')}`);

    assert.ok(
      typeof project.produkId === 'string' && productIds.has(project.produkId),
      `Portfolio "${project.id}" must reference an exact product id in catalog, got "${String(project.produkId)}"`
    );

    assert.ok(Array.isArray(project.dimensi), `${project.id} dimensi must be an array`);
    assert.ok(project.dimensi.length >= 1);
    for (const dim of project.dimensi) {
      assert.equal(typeof dim.panjang, 'number');
      assert.equal(typeof dim.lebar, 'number');
      assert.equal(typeof dim.tinggi, 'number');
      assert.ok(dim.panjang > 0);
      assert.ok(dim.lebar > 0);
      assert.ok(dim.tinggi > 0);
    }

    const ulasan = project.ulasan;
    assert.ok(ulasan && typeof ulasan === 'object', `${project.id} must have ulasan object`);
    assert.equal(typeof ulasan.sapaan, 'string');
    assert.ok(
      ['', 'Ibu', 'Bpk.', 'Tn.', 'Ny.', 'Nn.'].includes(ulasan.sapaan ?? ''),
      `${project.id} ulasan.sapaan must be valid salutation, got "${String(ulasan.sapaan)}"`
    );
    assert.ok(typeof ulasan.klien === 'string' && ulasan.klien.trim().length > 0);
    assert.ok(typeof ulasan.komentar === 'string' && ulasan.komentar.trim().length > 0);
  }
});

test('SQL portfolioProjects strictly covers all catalog products with -real.webp images', async () => {
  const { products, portfolioProjects } = await loadSqlSeedFixtures();

  assert.equal(portfolioProjects.length, products.length);

  const portfolioProductIds = new Set<string>();
  for (const project of portfolioProjects) {
    const matched = findMatchingProductForPortfolio(project, products);
    assert.ok(matched, `Portfolio "${project.id}" must correspond to a product in catalog`);
    assert.equal(project.produkId, matched.id);
    portfolioProductIds.add(matched.id);

    const expectedRealUrl = resolveProductRealImageUrl(matched);
    assert.ok(expectedRealUrl, `Product "${matched.id}" must have a -real.webp image`);
    assert.match(expectedRealUrl, /-real\.webp$/i);
    assert.equal(project.gambarUtama, expectedRealUrl);
    assert.equal(project.galeriGambar[0], expectedRealUrl);
  }

  assert.equal(portfolioProductIds.size, products.length);
});

test('computePortfolioAreaSqm, formatPortfolioDimensionSummary, and normalizePortfolioDimensions work accurately', async () => {
  const { portfolioProjects } = await loadSqlSeedFixtures();
  const first = portfolioProjects[0];
  assert.equal(formatPortfolioDimensionSummary(first.dimensi), '250 x 60 x 220');
  assert.equal(computePortfolioAreaSqm(first.dimensi), 5.5);

  const multiUnit = [
    { panjang: 200, lebar: 60, tinggi: 220 },
    { panjang: 100, lebar: 60, tinggi: 80 },
  ];
  assert.equal(computePortfolioAreaSqm(multiUnit), 5.2);
  assert.equal(formatPortfolioDimensionSummary(multiUnit), '200 x 60 x 220, 100 x 60 x 80');

  assert.deepEqual(normalizePortfolioDimensions(undefined, '250 x 220'), [
    { panjang: 250, lebar: 60, tinggi: 220 },
  ]);
  assert.deepEqual(normalizePortfolioDimensions(undefined, '360 x 60 x 250'), [
    { panjang: 360, lebar: 60, tinggi: 250 },
  ]);
});

test('syncPortfolioProjectsWithProducts resolves -real.webp image from matching product', async () => {
  const { products, portfolioProjects } = await loadSqlSeedFixtures();

  const staleProjects = [
    {
      ...portfolioProjects[0],
      gambarUtama: '/produk/gambar/stale-image.webp',
      galeriGambar: ['/produk/gambar/stale-image.webp'],
    },
  ];

  const synced = syncPortfolioProjectsWithProducts(staleProjects, products);
  assert.equal(synced[0].gambarUtama, '/sample-produk/gambar/kitchen-set-real.webp');
  assert.deepEqual(synced[0].galeriGambar, ['/sample-produk/gambar/kitchen-set-real.webp']);
});

test('extractPortfolioCategories returns Semua plus unique product categories', async () => {
  const { portfolioProjects } = await loadSqlSeedFixtures();
  const categories = extractPortfolioCategories(portfolioProjects);
  assert.equal(categories[0], ALL_PORTFOLIO_CATEGORIES);
  assert.ok(categories.includes('Dapur & Bar'));
  assert.ok(categories.includes('Kamar Tidur'));
  assert.ok(categories.includes('Komersial & Gerai'));
});

test('filterPortfolioProjects supports random ordering, category/query filters, and area-desc sort from dimensi', async () => {
  const { portfolioProjects } = await loadSqlSeedFixtures();
  const byCategory = filterPortfolioProjects(portfolioProjects, {
    searchQuery: '',
    category: 'Dapur & Bar',
    year: ALL_PORTFOLIO_YEARS,
    sortBy: 'title-asc',
  });
  assert.equal(byCategory.length, 2);
  assert.deepEqual(
    byCategory.map((p) => p.id),
    ['port-002', 'port-001']
  );

  const byQuery = filterPortfolioProjects(portfolioProjects, {
    searchQuery: 'karawang',
    category: ALL_PORTFOLIO_CATEGORIES,
    year: ALL_PORTFOLIO_YEARS,
    sortBy: 'title-asc',
  });
  assert.ok(byQuery.length >= 1);
  assert.ok(byQuery.every((p) => p.lokasi === 'Karawang'));

  const sortedArea = filterPortfolioProjects(portfolioProjects, {
    searchQuery: '',
    category: ALL_PORTFOLIO_CATEGORIES,
    year: ALL_PORTFOLIO_YEARS,
    sortBy: 'area-desc',
  });
  assert.ok(
    computePortfolioAreaSqm(sortedArea[0].dimensi) >=
      computePortfolioAreaSqm(sortedArea[1].dimensi)
  );

  // Random mode reorders list deterministically with supplied randomFn without mutating source
  const fixedZero = filterPortfolioProjects(portfolioProjects, {
    searchQuery: '',
    category: ALL_PORTFOLIO_CATEGORIES,
    year: ALL_PORTFOLIO_YEARS,
    sortBy: 'random',
    randomFn: () => 0,
  });
  assert.equal(fixedZero.length, portfolioProjects.length);
  assert.notEqual(fixedZero[0].id, portfolioProjects[0].id);
});

test('extractPortfolioYears extracts sorted unique years with Semua first', async () => {
  const { portfolioProjects } = await loadSqlSeedFixtures();
  const years = extractPortfolioYears(portfolioProjects);
  assert.equal(years[0], ALL_PORTFOLIO_YEARS);
  assert.ok(years.includes('2026'));
});

test('getPortfolioSlug derives URL slugs from judul matching product slug mechanism and checks uniqueness', async () => {
  const { products, portfolioProjects } = await loadSqlSeedFixtures();

  assert.equal(
    slugifyPortfolioTitle('Kitchen Set Minimalis L-Shape & Island (Purwakarta)!'),
    'kitchen-set-minimalis-l-shape-island-purwakarta'
  );

  for (const project of portfolioProjects) {
    const matched = findMatchingProductForPortfolio(project, products);
    assert.ok(matched);
    assert.equal(getPortfolioSlug(project), getProductSlug(matched));
  }

  assert.equal(
    isPortfolioSlugTaken(portfolioProjects[0].judul, 'port-999', portfolioProjects),
    true
  );
  assert.equal(
    isPortfolioSlugTaken(
      portfolioProjects[0].judul,
      portfolioProjects[0].id,
      portfolioProjects
    ),
    false
  );
});

test('generateNextPortfolioId formats sequential port-000 IDs', async () => {
  const { portfolioProjects } = await loadSqlSeedFixtures();
  assert.equal(generateNextPortfolioId([]), 'port-001');
  assert.equal(generateNextPortfolioId(portfolioProjects), 'port-021');
});

test('buildPortfolioProjectJsonLd builds valid CreativeWork structured data using derived slug', async () => {
  const { portfolioProjects } = await loadSqlSeedFixtures();
  const project = portfolioProjects[0];
  const schema = buildPortfolioProjectJsonLd(
    project,
    BUSINESS_CONFIG,
    'https://shansusdzar.com'
  );
  assert.equal(schema['@type'], 'CreativeWork');
  assert.equal(schema.name, project.judul);
  assert.equal(
    (schema.mainEntityOfPage as { '@id': string })['@id'],
    `https://shansusdzar.com/portofolio/${getPortfolioSlug(project)}`
  );
});

test('deriveReviewsFromPortfolio shows reviews purely based on presence of ulasan (name only, without sapaan) and randomizes order', async () => {
  const { portfolioProjects } = await loadSqlSeedFixtures();
  const reviews = deriveReviewsFromPortfolio(portfolioProjects);
  assert.equal(reviews.length, portfolioProjects.length);
  for (const rev of reviews) {
    assert.ok(rev.projectId);
    assert.ok(rev.projectSlug);
    assert.ok(rev.projectTitle);
    assert.ok(rev.namaKlien.length > 0);
    assert.equal(/^(?:Ibu|Bpk\.|Tn\.|Ny\.|Nn\.)\s+/i.test(rev.namaKlien), false);
    assert.ok(rev.inisial.length >= 2);
    assert.ok(rev.komentar.length > 0);
    assert.ok(rev.penilaian >= 1 && rev.penilaian <= 5);
  }

  const withNullReview = [
    ...portfolioProjects,
    {
      ...portfolioProjects[0],
      id: 'port-099',
      judul: 'Proyek Tanpa Ulasan',
      ulasan: null,
    },
  ];

  const derived = deriveReviewsFromPortfolio(withNullReview);
  assert.equal(derived.length, portfolioProjects.length);
  assert.equal(derived.some((r) => r.projectId === 'port-099'), false);

  const shuffledFixed = shufflePortfolioProjects(['a', 'b', 'c', 'd'], () => 0);
  assert.deepEqual(shuffledFixed, ['b', 'c', 'd', 'a']);
});

test('deriveClientInitials, hasVisiblePortfolioReview, and computePortfolioReviewStats behave consistently', async () => {
  const { portfolioProjects } = await loadSqlSeedFixtures();
  assert.equal(deriveClientInitials('Raka Pratama'), 'RP');
  assert.equal(deriveClientInitials('Bpk. Raka Pratama'), 'RP');
  assert.equal(deriveClientInitials('Nadia'), 'NA');
  assert.equal(deriveClientInitials('   '), 'KL');

  for (const project of portfolioProjects) {
    assert.equal(
      hasVisiblePortfolioReview(project),
      true,
      `Project "${project.id}" must include a visible client review`
    );
  }

  const stats = computePortfolioReviewStats(portfolioProjects);
  assert.equal(stats.totalProjects, portfolioProjects.length);
  assert.equal(stats.totalReviews, portfolioProjects.length);
  assert.equal(stats.fiveStarCount, portfolioProjects.length);
  assert.equal(stats.averageRating, 5);
});

test('buildPortfolioVisualSlides emits exactly 1 -real.webp slide plus 4 placeholder slides and preserves valid video slides', async () => {
  const { products, portfolioProjects } = await loadSqlSeedFixtures();
  const firstProduct = products[0];
  const firstProject = portfolioProjects[0];

  const defaultSlides = buildPortfolioVisualSlides(firstProject, firstProduct);
  assert.equal(defaultSlides.length, 5);
  assert.equal(defaultSlides[0].kind, 'image');
  assert.match(defaultSlides[0].src ?? '', /-real\.webp$/i);
  assert.equal(
    defaultSlides.slice(1).every((slide) => slide.kind === 'image' && slide.src === null),
    true
  );

  const projectWithVideos = {
    ...firstProject,
    galeriGambar: [
      firstProject.gambarUtama,
      '/hero.webm',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'javascript:alert(1)',
    ],
  };
  const productWithVideo = {
    ...firstProduct,
    media: [...firstProduct.media, { url: '/hero.webm', judul: 'Video Workshop' }],
  };

  const videoSlides = buildPortfolioVisualSlides(projectWithVideos, productWithVideo);
  assert.equal(videoSlides.length, 7);
  assert.equal(videoSlides[0].kind, 'image');
  assert.match(videoSlides[0].src ?? '', /-real\.webp$/i);
  assert.equal(videoSlides[1].kind, 'video');
  assert.equal(videoSlides[1].src, '/hero.webm');
  assert.equal(videoSlides[2].kind, 'video');
  assert.equal(videoSlides[2].src, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(
    videoSlides.slice(3).every((slide) => slide.kind === 'image' && slide.src === null),
    true
  );
});

test('all SQL portfolio projects carry positive referensiHarga and resolvePortfolioReferencePrice computes fallback from dimensi', async () => {
  const { products, portfolioProjects } = await loadSqlSeedFixtures();

  assert.equal(portfolioProjects.length, products.length);
  for (const project of portfolioProjects) {
    assert.equal(
      typeof project.referensiHarga,
      'number',
      `Portfolio "${project.id}" missing numeric referensiHarga`
    );
    assert.ok(
      (project.referensiHarga ?? 0) > 0,
      `Portfolio "${project.id}" must have positive referensiHarga`
    );
  }

  for (const project of portfolioProjects) {
    const matched = findMatchingProductForPortfolio(project, products);
    const resolved = resolvePortfolioReferencePrice(project, matched);
    assert.ok(resolved !== null && resolved > 0, `Resolved price missing for "${project.id}"`);
    assert.equal(resolved, project.referensiHarga);

    const dynamicFallback = resolvePortfolioReferencePrice(
      { ...project, referensiHarga: null },
      matched
    );
    assert.ok(
      dynamicFallback !== null && dynamicFallback > 0,
      `Dynamic fallback price failed for "${project.id}"`
    );
  }
});

test('buildPortfolioDesktopGridColumns and computeNextPortfolioGridStartCol implement 1|2|5|7 / 3|4|6|8 sliding window', () => {
  const items8 = ['1', '2', '3', '4', '5', '6', '7', '8'];
  const cols8 = buildPortfolioDesktopGridColumns(items8);
  assert.equal(cols8.length, 4);
  assert.deepEqual(
    cols8.map((c) => [c.top.slide, c.bottom?.slide ?? null]),
    [
      ['1', '3'],
      ['2', '4'],
      ['5', '6'],
      ['7', '8'],
    ]
  );

  let startCol = 0;
  startCol = computeNextPortfolioGridStartCol(startCol, 3, 8);
  assert.equal(startCol, 0);

  startCol = computeNextPortfolioGridStartCol(startCol, 4, 8);
  assert.equal(startCol, 1);

  startCol = computeNextPortfolioGridStartCol(startCol, 3, 8);
  assert.equal(startCol, 1);

  startCol = computeNextPortfolioGridStartCol(startCol, 0, 8);
  assert.equal(startCol, 0);

  const cols5 = buildPortfolioDesktopGridColumns(['1', '2', '3', '4', '5']);
  assert.equal(cols5.length, 3);
  assert.deepEqual(
    cols5.map((c) => [c.top.slide, c.bottom?.slide ?? null]),
    [
      ['1', '3'],
      ['2', '4'],
      ['5', null],
    ]
  );
  assert.equal(computeNextPortfolioGridStartCol(0, 4, 5), 1);
  assert.equal(computeNextPortfolioGridStartCol(1, 1, 8), 1);
  assert.equal(computeNextPortfolioGridStartCol(2, 1, 8), 1);
});

test('isDesktopPortfolioCardWide alternates 1 wide | 1 small and 1 small | 1 wide cleanly', async () => {
  const { portfolioProjects } = await loadSqlSeedFixtures();
  const { isDesktopPortfolioCardWide, resolvePortfolioClientSummary } = await import(
    '../../src/lib/portfolio-filter'
  );
  const pattern8 = Array.from({ length: 8 }, (_, idx) => isDesktopPortfolioCardWide(idx, 8));
  assert.deepEqual(pattern8, [true, false, false, true, true, false, false, true]);

  assert.equal(isDesktopPortfolioCardWide(0, 1), false);
  assert.deepEqual(
    [0, 1, 2].map((idx) => isDesktopPortfolioCardWide(idx, 3)),
    [true, false, false]
  );

  const clientSummary = resolvePortfolioClientSummary(portfolioProjects[0]);
  assert.equal(clientSummary.nama, 'Bpk. Raka Pratama');
  assert.equal(clientSummary.inisial, 'RP');
  assert.equal(clientSummary.lokasiTahun, 'Purwakarta · 2026');
});

test('partitionMobilePortfolioProjects splits 1 lead, up to 4 horizontal cards, and remaining list', async () => {
  const { portfolioProjects } = await loadSqlSeedFixtures();
  const empty = partitionMobilePortfolioProjects([]);
  assert.equal(empty.leadProject, null);
  assert.equal(empty.horizontalProjects.length, 0);
  assert.equal(empty.remainingProjects.length, 0);

  const single = partitionMobilePortfolioProjects(portfolioProjects.slice(0, 1));
  assert.equal(single.leadProject?.id, portfolioProjects[0].id);
  assert.equal(single.horizontalProjects.length, 0);
  assert.equal(single.remainingProjects.length, 0);

  const five = partitionMobilePortfolioProjects(portfolioProjects.slice(0, 5));
  assert.equal(five.leadProject?.id, portfolioProjects[0].id);
  assert.equal(five.horizontalProjects.length, 4);
  assert.equal(five.remainingProjects.length, 0);

  const full = partitionMobilePortfolioProjects(portfolioProjects);
  assert.equal(full.leadProject?.id, portfolioProjects[0].id);
  assert.equal(full.horizontalProjects.length, 4);
  assert.deepEqual(
    full.horizontalProjects.map((p) => p.id),
    portfolioProjects.slice(1, 5).map((p) => p.id)
  );
  assert.equal(full.remainingProjects.length, portfolioProjects.length - 5);
  assert.equal(full.remainingProjects[0]?.id, portfolioProjects[5].id);
});

test('SQL portfolioProjects align judul with catalog product names and format salutation + klien cleanly', async () => {
  const { products, portfolioProjects } = await loadSqlSeedFixtures();

  const forbiddenPrefixRe =
    /^(?:kediaman keluarga|kediaman|hunian|residence|studio kerja|perpustakaan pribadi|lobby kantor)\b/i;

  for (const project of portfolioProjects) {
    const matched = findMatchingProductForPortfolio(project, products);
    assert.ok(matched, `Missing matched product for ${project.id}`);
    assert.equal(project.judul, matched.nama);
    assert.equal(/\([^)]*\)/.test(project.judul), false, `Unexpected parentheses in "${project.judul}"`);
    assert.ok(project.ulasan);
    assert.equal(
      forbiddenPrefixRe.test(project.ulasan.klien),
      false,
      `Unexpected residence prefix in "${project.ulasan.klien}"`
    );
  }

  assert.equal(cleanPortfolioClientName('Kediaman Keluarga Bpk. Raka Pratama'), 'Bpk. Raka Pratama');
  assert.equal(cleanPortfolioClientName('Hunian Ibu Nadia Kusuma'), 'Ibu Nadia Kusuma');
  assert.equal(cleanPortfolioClientName('Lobby Kantor PT Mandala Karya'), 'PT Mandala Karya');

  assert.deepEqual(extractPortfolioClientSalutation('Kediaman Keluarga Bpk. Raka Pratama'), {
    sapaan: 'Bpk.',
    klien: 'Raka Pratama',
  });
  assert.deepEqual(extractPortfolioClientSalutation('tn. Budi Santoso'), {
    sapaan: 'Tn.',
    klien: 'Budi Santoso',
  });
  assert.equal(normalizePortfolioSalutation('ny'), 'Ny.');
  assert.equal(normalizePortfolioSalutation('nn.'), 'Nn.');
  assert.equal(
    formatPortfolioClientWithSalutation({ sapaan: 'Ibu', klien: 'Nadia Kusuma' }),
    'Ibu Nadia Kusuma'
  );
  assert.equal(
    formatPortfolioClientWithSalutation({ sapaan: '', klien: 'PT Mandala Karya' }),
    'PT Mandala Karya'
  );

  const legacyProjects = [
    {
      ...portfolioProjects[0],
      judul: 'Kitchen Set (Kabinet Atas & Bawah)',
    },
    {
      ...portfolioProjects[3],
      judul: 'Backdrop TV Ruang Keluarga',
    },
  ];
  const migrated = syncPortfolioProjectsWithProducts(legacyProjects, products);
  assert.equal(migrated[0].judul, 'Kitchen Set');
  assert.equal(migrated[1].judul, 'Backdrop TV');
});

test('MobileLeadPortfolioShowcase wraps the lead mobile card inside a bordered rounded card container', () => {
  const showcaseSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/pages/portofolio/mobile-showcase.tsx'),
    'utf8'
  );
  const leadBlockMatch = showcaseSrc.match(
    /function MobileLeadPortfolioShowcase[\s\S]*?\n\}\n\nfunction MobilePortfolioListRow/
  );
  assert.ok(leadBlockMatch, 'MobileLeadPortfolioShowcase block should exist');
  const leadBlock = leadBlockMatch[0];

  assert.equal(/\bw-screen\b/.test(leadBlock), false, 'Lead card must not use w-screen breakout');
  assert.equal(
    /-translate-x-1\/2/.test(leadBlock),
    false,
    'Lead card must not break out with -translate-x-1/2'
  );
  assert.match(leadBlock, /data-testid="portfolio-mobile-lead"/);
  assert.match(leadBlock, /rounded-\[var\(--radius-lg\)\]/);
  assert.match(leadBlock, /border border-\[var\(--border\)\]/);
  assert.match(leadBlock, /bg-\[var\(--surface\)\]/);
  assert.match(leadBlock, /overflow-hidden/);
});

test('MobilePortfolioListRow wraps each item in a white/surface card and horizontal strip cards prevent height bloat', () => {
  const showcaseSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/pages/portofolio/mobile-showcase.tsx'),
    'utf8'
  );
  const cardSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/ui/portfolio-card.tsx'),
    'utf8'
  );

  const listRowMatch = showcaseSrc.match(
    /function MobilePortfolioListRow[\s\S]*?\n\}\n\nexport function MobilePortfolioShowcase/
  );
  assert.ok(listRowMatch, 'MobilePortfolioListRow block should exist');
  const listRowBlock = listRowMatch[0];

  assert.match(listRowBlock, /data-testid="portfolio-mobile-list-item"/);
  assert.match(listRowBlock, /rounded-\[var\(--radius-lg\)\]/);
  assert.match(listRowBlock, /border border-\[var\(--border\)\]/);
  assert.match(listRowBlock, /bg-\[var\(--surface\)\]/);
  assert.match(listRowBlock, /shadow-\[var\(--shadow-sm\)\]/);
  assert.match(showcaseSrc, /data-testid="portfolio-mobile-list"[\s\S]*?className="space-y-3"/);

  // Horizontal strip disables cv-auto-card intrinsic 340px bloat and passes compact padding
  assert.match(showcaseSrc, /disableContentVisibility/);
  assert.match(showcaseSrc, /\bcompact\b/);
  assert.match(cardSrc, /disableContentVisibility \? '' : 'cv-auto-card'/);
  assert.match(cardSrc, /mt-auto flex items-end justify-between gap-3/);
  assert.equal(cardSrc.includes('flex-1 flex items-stretch justify-between'), false);
});


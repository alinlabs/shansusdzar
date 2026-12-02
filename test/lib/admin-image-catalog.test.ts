import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAdminImageCatalogOptions,
  deriveImageOptionLabel,
  getImageCatalogDedupeKey,
  normalizeAdminImageLink,
  rankAndFilterAdminImageOptions,
} from '../../src/lib/admin-image-catalog';
import { loadSqlSeedFixtures } from '../helpers/sql-test-fixtures';

test('normalizeAdminImageLink accepts safe links, adds leading slash for bare relative paths, and rejects videos or dangerous schemes', () => {
  assert.equal(normalizeAdminImageLink('  /sample-produk/gambar/kitchen-set-real.webp  '), '/sample-produk/gambar/kitchen-set-real.webp');
  assert.equal(normalizeAdminImageLink('sample-produk/gambar/kitchen-set-real.webp'), '/sample-produk/gambar/kitchen-set-real.webp');
  assert.equal(normalizeAdminImageLink('https://ik.imagekit.io/sdi/produk/kitchen.webp'), 'https://ik.imagekit.io/sdi/produk/kitchen.webp');

  assert.equal(normalizeAdminImageLink(''), null);
  assert.equal(normalizeAdminImageLink('   '), null);
  assert.equal(normalizeAdminImageLink('/hero.webm'), null);
  assert.equal(normalizeAdminImageLink('https://youtu.be/dQw4w9WgXcQ'), null);
  assert.equal(normalizeAdminImageLink('javascript:alert(1)'), null);
  assert.equal(normalizeAdminImageLink('data:image/svg+xml,<svg></svg>'), null);
  assert.equal(normalizeAdminImageLink('//evil.example.com/a.webp'), null);
});

test('getImageCatalogDedupeKey normalizes identical paths across case, duplicate slashes, and trailing slashes', () => {
  assert.equal(
    getImageCatalogDedupeKey('/sample-produk/gambar/kitchen-set-real.webp'),
    getImageCatalogDedupeKey('sample-produk//gambar/kitchen-set-real.webp/')
  );
  assert.equal(
    getImageCatalogDedupeKey('HTTPS://CDN.EXAMPLE.COM/images/Kitchen.webp/'),
    getImageCatalogDedupeKey('https://cdn.example.com/images/kitchen.webp')
  );
});

test('deriveImageOptionLabel produces readable Indonesian labels from context name and filename suffix', () => {
  assert.equal(
    deriveImageOptionLabel('/sample-produk/gambar/kitchen-set-real.webp', 'Kitchen Set'),
    'Kitchen Set — Foto Terpasang'
  );
  assert.equal(
    deriveImageOptionLabel('/sample-produk/gambar/kitchen-set-depan.webp', 'Kitchen Set'),
    'Kitchen Set — Tampak Depan'
  );
  assert.equal(
    deriveImageOptionLabel('/sample-produk/gambar/kitchen-set-open.webp', 'Kitchen Set'),
    'Kitchen Set — Pintu Terbuka'
  );
  assert.equal(
    deriveImageOptionLabel('/produk/gambar/kabinet-dapur-modular.webp'),
    'Kabinet Dapur Modular'
  );
});

test('buildAdminImageCatalogOptions collects images from products and portfolio and auto-deduplicates identical links', async () => {
  const { products, portfolioProjects } = await loadSqlSeedFixtures();
  const options = buildAdminImageCatalogOptions({
    products,
    portfolioProjects,
  });

  assert.ok(options.length > 0, 'Expected non-empty image catalog from SQL seed databases');

  const keys = options.map((opt) => getImageCatalogDedupeKey(opt.url));
  assert.equal(new Set(keys).size, options.length, 'Catalog options must have zero duplicate image URLs');

  // Verify shared image between product cover, product media, and portfolio merges sources cleanly
  const kitchenReal = options.find(
    (opt) => opt.url === '/sample-produk/gambar/kitchen-set-real.webp'
  );
  assert.ok(kitchenReal, 'Expected kitchen-set-real.webp to be indexed');
  assert.ok(
    kitchenReal.sources.some((s) => s.startsWith('Produk:')),
    'Expected merged product source'
  );
  assert.ok(
    kitchenReal.sources.some((s) => s.startsWith('Portofolio:')),
    'Expected merged portfolio source'
  );

  // Verify custom duplicates with slightly different path casing/format also deduplicate
  const customOptions = buildAdminImageCatalogOptions({
    products: [
      {
        id: 'p1',
        nama: 'Produk Satu',
        kategori: 'Dapur',
        gambarSampul: '/images/test-item.webp',
        media: ['images/test-item.webp', '/hero.webm'],
      },
    ],
    portfolioProjects: [
      {
        id: 'port-1',
        judul: 'Proyek Satu',
        kategori: 'Dapur',
        gambarUtama: '/images/test-item.webp/',
        galeriGambar: ['/images/test-item.webp', '/images/proyek-extra.webp'],
      },
    ],
  });

  assert.equal(customOptions.length, 2);
  assert.equal(customOptions[0].url, '/images/test-item.webp');
  assert.deepEqual(customOptions[0].sources, ['Produk: Produk Satu', 'Portofolio: Proyek Satu']);
  assert.equal(customOptions[1].url, '/images/proyek-extra.webp');
});

test('rankAndFilterAdminImageOptions prioritizes similar images and supports manual filtering', async () => {
  const { products, portfolioProjects } = await loadSqlSeedFixtures();
  const options = buildAdminImageCatalogOptions({
    products,
    portfolioProjects,
  });

  // When browsing without typing filter, similar kitchen images rank above unrelated items while keeping full list
  const recommended = rankAndFilterAdminImageOptions(options, {
    currentValue: '/sample-produk/gambar/kitchen-set-real.webp',
    contextHint: 'Kitchen Set Dapur',
    isFiltering: false,
  });
  assert.equal(recommended.length, options.length);
  assert.equal(recommended[0].url, '/sample-produk/gambar/kitchen-set-real.webp');
  assert.ok(
    recommended.slice(0, 5).every((opt) => opt.url.includes('kitchen') || opt.label.toLowerCase().includes('kitchen')),
    'Expected similar kitchen images to float to the top'
  );

  // When typing a query, filters matching options
  const filteredWardrobe = rankAndFilterAdminImageOptions(options, {
    query: 'lemari pakaian',
    isFiltering: true,
  });
  assert.ok(filteredWardrobe.length > 0);
  assert.ok(
    filteredWardrobe.every(
      (opt) =>
        opt.url.includes('lemari') ||
        opt.label.toLowerCase().includes('wardrobe') ||
        opt.label.toLowerCase().includes('lemari')
    )
  );

  // When typing a custom URL that is not in the catalog, returns empty list cleanly without throwing
  const customManual = rankAndFilterAdminImageOptions(options, {
    query: 'https://cdn.example.com/custom-photo-999.webp',
    isFiltering: true,
  });
  assert.equal(customManual.length, 0);
});

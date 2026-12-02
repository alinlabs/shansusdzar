import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveReviewsFromPortfolio } from '../../../src/lib/portfolio-filter';
import {
  BERANDA_DRAFT_COPY,
  HOME_TESTIMONIALS_LIMIT,
  getNextSlideIndex,
  getPrevSlideIndex,
  getVisibleCarouselWindow,
  pickRandomProducts,
  selectHomeTestimonials,
} from '../../../src/pages/beranda/utils';
import { loadSqlSeedFixtures } from '../../helpers/sql-test-fixtures';

test('SQL beranda process steps and home portfolio showcase contain expected reference entries', async () => {
  const fixtures = await loadSqlSeedFixtures();
  const homePortfolio = fixtures.portfolioProjects.filter((item) => item.tampilDiBeranda);
  assert.equal(homePortfolio.length, 4);
  for (const item of homePortfolio) {
    assert.ok(item.judul.length > 0);
    assert.ok(item.gambarUtama.startsWith('/'));
  }
  assert.equal(fixtures.beranda.tahapanProses.length, 6);
  assert.deepEqual(
    fixtures.beranda.tahapanProses.map((s) => s.judul),
    ['Konsultasi', 'Survei', 'Design', 'DP (Uang Muka)', 'Produksi', 'Instalasi / Pemasangan']
  );
  assert.deepEqual(
    fixtures.beranda.tahapanProses.map((s) => s.gambar),
    [
      '/ilustrasi/konsultasi.webp',
      '/ilustrasi/survei.webp',
      '/ilustrasi/design.webp',
      '/ilustrasi/downpayment.webp',
      '/ilustrasi/produksi.webp',
      '/ilustrasi/instalasi.webp',
    ]
  );
  for (const step of fixtures.beranda.tahapanProses) {
    assert.ok(step.teksAltGambar && step.teksAltGambar.length > 10);
  }
});

test('BERANDA_DRAFT_COPY and SQL beranda expose updated two-line hero slogan and section proses heading', async () => {
  const { beranda } = await loadSqlSeedFixtures();
  assert.equal(BERANDA_DRAFT_COPY.deskripsiHero, 'Ciptakan Ruang Cerdas');
  assert.equal(BERANDA_DRAFT_COPY.deskripsiHeroBarisDua, 'Untuk Hidup Yang Berkualitas');
  assert.equal(BERANDA_DRAFT_COPY.judulProses, '6 Alur Layanan Kami');
  assert.equal(BERANDA_DRAFT_COPY.deskripsiProses, '');
  assert.equal(beranda.deskripsiHero, 'Ciptakan Ruang Cerdas');
  assert.equal(beranda.deskripsiHeroBarisDua, 'Untuk Hidup Yang Berkualitas');
  assert.equal(beranda.judulProses, '6 Alur Layanan Kami');
  assert.equal(beranda.deskripsiProses, '');
});

test('deriveReviewsFromPortfolio produces 20 rated review cards from SQL portfolio projects', async () => {
  const { portfolioProjects } = await loadSqlSeedFixtures();
  const reviews = deriveReviewsFromPortfolio(portfolioProjects);
  assert.equal(reviews.length, 20);
  for (const review of reviews) {
    assert.ok(review.namaKlien.length > 0);
    assert.ok(review.komentar.length > 0);
    assert.ok(review.penilaian >= 1 && review.penilaian <= 5);
    assert.ok((review as { projectSlug?: string }).projectSlug);
  }
});

test('selectHomeTestimonials caps home testimonials at 6 random items from SQL portfolio while skipping empty reviews', async () => {
  assert.equal(HOME_TESTIMONIALS_LIMIT, 6);
  const { portfolioProjects } = await loadSqlSeedFixtures();

  const selectedA = selectHomeTestimonials(
    portfolioProjects,
    HOME_TESTIMONIALS_LIMIT,
    () => 0.15
  );
  const selectedB = selectHomeTestimonials(
    portfolioProjects,
    HOME_TESTIMONIALS_LIMIT,
    () => 0.85
  );
  assert.equal(selectedA.length, 6);
  assert.equal(new Set(selectedA.map((item) => item.id)).size, 6);
  assert.equal(selectedB.length, 6);
  assert.equal(new Set(selectedB.map((item) => item.id)).size, 6);
  assert.notDeepEqual(
    selectedA.map((item) => item.id),
    selectedB.map((item) => item.id)
  );

  const selectedSmall = selectHomeTestimonials(portfolioProjects.slice(0, 3));
  assert.equal(selectedSmall.length, 3);

  const withNullReview = [
    ...portfolioProjects.slice(0, 2),
    { ...portfolioProjects[2], ulasan: null },
  ];
  assert.equal(selectHomeTestimonials(withNullReview).length, 2);
  assert.deepEqual(selectHomeTestimonials(portfolioProjects, 0), []);
});

test('getVisibleCarouselWindow slides 3 desktop cards sequentially and wraps cleanly', () => {
  const cards = ['card 1', 'card 2', 'card 3', 'card 4', 'card 5'];

  assert.deepEqual(getVisibleCarouselWindow(cards, 0, 3), ['card 1', 'card 2', 'card 3']);
  assert.deepEqual(getVisibleCarouselWindow(cards, 1, 3), ['card 2', 'card 3', 'card 4']);
  assert.deepEqual(getVisibleCarouselWindow(cards, 2, 3), ['card 3', 'card 4', 'card 5']);
  assert.deepEqual(getVisibleCarouselWindow(cards, 3, 3), ['card 4', 'card 5', 'card 1']);
  assert.deepEqual(getVisibleCarouselWindow(cards, 4, 3), ['card 5', 'card 1', 'card 2']);

  const wrappedNext = getNextSlideIndex(4, cards.length);
  assert.equal(wrappedNext, 0);
  assert.deepEqual(getVisibleCarouselWindow(cards, wrappedNext, 3), [
    'card 1',
    'card 2',
    'card 3',
  ]);
  assert.equal(getPrevSlideIndex(0, cards.length), 4);
});

test('pickRandomProducts selects unique random items up to requested count and refreshes order', () => {
  const source = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'p10'];

  const pickedA = pickRandomProducts(source, 7, () => 0.15);
  const pickedB = pickRandomProducts(source, 7, () => 0.85);

  assert.equal(pickedA.length, 7);
  assert.equal(new Set(pickedA).size, 7);
  assert.equal(pickedB.length, 7);
  assert.equal(new Set(pickedB).size, 7);
  assert.notDeepEqual(pickedA, pickedB);

  assert.deepEqual(pickRandomProducts([], 7), []);
  assert.equal(pickRandomProducts(['a', 'b'], 7).length, 2);
});

test('SectionTestimoni omits bottom project line and statement divider while matching 8px indicator gap', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');

  const testimoniSource = readFileSync(
    resolve(process.cwd(), 'src/pages/beranda/section-testimoni.tsx'),
    'utf8'
  );
  const mobileCarouselSource = readFileSync(
    resolve(process.cwd(), 'src/pages/beranda/mobile-card-carousel.tsx'),
    'utf8'
  );

  assert.ok(!testimoniSource.includes('Proyek: '), 'Bottom project row must be removed');
  assert.ok(!testimoniSource.includes('border-dashed'), 'Dashed project divider must be removed');

  const figcaptionMatch = testimoniSource.match(/<figcaption[^>]*>/);
  assert.ok(figcaptionMatch, 'ReviewCard figcaption must exist');
  assert.ok(
    !figcaptionMatch[0].includes('border-t'),
    'Divider border between statement and client name must be removed'
  );

  assert.ok(
    testimoniSource.includes('className="flex flex-col gap-2"'),
    'Testimonial carousel must use flex flex-col gap-2 so viewport bleed cancels cleanly to match space-y-2 (8px)'
  );
  assert.ok(
    mobileCarouselSource.includes('space-y-2 md:hidden'),
    'Process carousel reference gap must remain space-y-2 (8px)'
  );
});

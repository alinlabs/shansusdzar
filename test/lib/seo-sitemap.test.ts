import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { getNewsSlug } from '../../src/lib/informasi-filter';
import { getPortfolioSlug } from '../../src/lib/portfolio-filter';
import { getProductSlug } from '../../src/lib/product-catalog';
import {
  buildArticleJsonLd,
  buildBerandaJsonLd,
  buildCatalogListJsonLd,
  buildCustomServiceJsonLd,
  buildMaterialDetailJsonLd,
  buildPortfolioListJsonLd,
  buildPortfolioProjectJsonLd,
  buildProductJsonLd,
  buildTentangPageJsonLd,
} from '../../src/lib/seo-schema';
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapEntries,
  buildSitemapXml,
  CANONICAL_SITE_ORIGIN,
  escapeXml,
} from '../../src/lib/seo-sitemap';
import { loadSqlSeedFixtures } from '../helpers/sql-test-fixtures';

test('escapeXml properly escapes XML special characters', () => {
  assert.equal(
    escapeXml(`Dapur & Bar "L-Shape" <18mm> 'Premium'`),
    'Dapur &amp; Bar &quot;L-Shape&quot; &lt;18mm&gt; &apos;Premium&apos;'
  );
});

test('public/sitemap.xml strictly matches SQL seed routes with single canonical host and includes video & image tags', async () => {
  const fixtures = await loadSqlSeedFixtures();
  const dataset = {
    originUrl: CANONICAL_SITE_ORIGIN,
    businessConfig: fixtures.businessConfig,
    beranda: fixtures.beranda,
    tentang: fixtures.tentang,
    operationalInfo: fixtures.operationalInfo,
    catalog: fixtures.catalog,
    products: fixtures.products,
    portfolioProjects: fixtures.portfolioProjects,
    newsArticles: fixtures.newsArticles,
    materials: fixtures.materials,
    faqs: fixtures.faqs,
    paymentScheme: fixtures.paymentScheme,
  };

  const entries = buildSitemapEntries(dataset);
  // 11 core + 20 products + 20 portfolio + 9 news + 5 materials = 65 canonical URLs
  assert.equal(entries.length, 65);

  const locs = entries.map((e) => e.loc);
  assert.equal(new Set(locs).size, entries.length, 'All sitemap <loc> entries must be unique');

  // Verify zero foreign/preview domains and zero excluded utility/admin paths
  for (const loc of locs) {
    assert.equal(loc.startsWith(`${CANONICAL_SITE_ORIGIN}/`), true, `Unexpected domain: ${loc}`);
    assert.equal(loc.includes('.vercel.app'), false, `Forbidden preview domain in sitemap: ${loc}`);
    assert.equal(
      /\/(admin|login|auth|set|pesanan|pengaturan|pencarian)(\/|$)/.test(new URL(loc).pathname),
      false,
      `Disallowed private/utility route in sitemap: ${loc}`
    );
  }

  // Verify every product, portfolio, news article, and material slug is present
  for (const product of fixtures.products) {
    assert.ok(locs.includes(`${CANONICAL_SITE_ORIGIN}/produk/${getProductSlug(product)}`));
  }
  for (const project of fixtures.portfolioProjects) {
    assert.ok(locs.includes(`${CANONICAL_SITE_ORIGIN}/portofolio/${getPortfolioSlug(project)}`));
  }
  for (const article of fixtures.newsArticles) {
    assert.ok(locs.includes(`${CANONICAL_SITE_ORIGIN}/berita/${getNewsSlug(article)}`));
  }
  for (const mat of fixtures.materials) {
    assert.ok(locs.includes(`${CANONICAL_SITE_ORIGIN}/tips-interior/${mat.id}`));
  }

  // Verify hero.webm video sitemap entry on homepage
  const homeEntry = entries.find((e) => e.path === '/');
  assert.ok(homeEntry);
  assert.equal(homeEntry.videos?.length, 1);
  assert.equal(homeEntry.videos?.[0].contentLoc, `${CANONICAL_SITE_ORIGIN}/hero.webm`);

  // Verify checked-in public/sitemap.xml matches generator output byte-for-byte
  const expectedXml = buildSitemapXml(dataset);
  const actualXml = fs.readFileSync(path.resolve(process.cwd(), 'public/sitemap.xml'), 'utf8');
  assert.equal(actualXml, expectedXml);
  assert.equal(actualXml.includes('shansusdzar.vercel.app'), false);
  assert.match(actualXml, /<video:content_loc>https:\/\/shansusdzar\.com\/hero\.webm<\/video:content_loc>/);
});

test('public/robots.txt, public/llms.txt, and public/llms-full.txt match generated SEO & AI discovery artifacts', async () => {
  const fixtures = await loadSqlSeedFixtures();
  const dataset = {
    originUrl: CANONICAL_SITE_ORIGIN,
    businessConfig: fixtures.businessConfig,
    beranda: fixtures.beranda,
    tentang: fixtures.tentang,
    operationalInfo: fixtures.operationalInfo,
    catalog: fixtures.catalog,
    products: fixtures.products,
    portfolioProjects: fixtures.portfolioProjects,
    newsArticles: fixtures.newsArticles,
    materials: fixtures.materials,
    faqs: fixtures.faqs,
    paymentScheme: fixtures.paymentScheme,
  };

  const actualRobots = fs.readFileSync(path.resolve(process.cwd(), 'public/robots.txt'), 'utf8');
  assert.equal(actualRobots, buildRobotsTxt(CANONICAL_SITE_ORIGIN));
  assert.match(actualRobots, /User-agent: Googlebot/);
  assert.match(actualRobots, /User-agent: OAI-SearchBot/);
  assert.match(actualRobots, /User-agent: GPTBot/);
  assert.match(actualRobots, /User-agent: ClaudeBot/);
  assert.match(actualRobots, /User-agent: PerplexityBot/);
  assert.match(actualRobots, /Sitemap: https:\/\/shansusdzar\.com\/sitemap\.xml/);

  const actualLlms = fs.readFileSync(path.resolve(process.cwd(), 'public/llms.txt'), 'utf8');
  assert.equal(actualLlms, buildLlmsTxt(dataset));
  assert.match(actualLlms, /Shansus Dzar Indonesia/);
  assert.match(actualLlms, /\/berita\/ekspansi-area-produksi/);

  const actualLlmsFull = fs.readFileSync(
    path.resolve(process.cwd(), 'public/llms-full.txt'),
    'utf8'
  );
  assert.equal(actualLlmsFull, buildLlmsFullTxt(dataset));
  assert.match(actualLlmsFull, /## Tanya Kita \(FAQ\) Resmi/);
});

test('Enriched Schema.org builders expose full articleBody, breadcrumbs, reviews, VideoObject, and Service data', async () => {
  const fixtures = await loadSqlSeedFixtures();
  const origin = CANONICAL_SITE_ORIGIN;

  // 1. News Article schema
  const articleSchema = buildArticleJsonLd(
    fixtures.newsArticles[0],
    fixtures.businessConfig,
    origin
  );
  assert.equal(articleSchema['@type'], 'Article');
  assert.ok(typeof articleSchema.articleBody === 'string' && articleSchema.articleBody.length > 100);
  assert.ok(typeof articleSchema.wordCount === 'number' && articleSchema.wordCount > 20);
  assert.ok(Array.isArray(articleSchema.image) && articleSchema.image.length >= 2);
  assert.ok(articleSchema.speakable);
  assert.ok(articleSchema.breadcrumb);

  // 2. Beranda VideoObject & WebPage graph
  const berandaSchema = buildBerandaJsonLd({
    beranda: fixtures.beranda,
    businessConfig: fixtures.businessConfig,
    products: fixtures.products,
    originUrl: origin,
  });
  const berandaGraph = berandaSchema['@graph'] as Array<Record<string, unknown>>;
  assert.ok(berandaGraph.some((node) => node['@type'] === 'WebPage'));
  assert.ok(
    berandaGraph.some(
      (node) =>
        node['@type'] === 'VideoObject' &&
        node.contentUrl === `${origin}/hero.webm`
    )
  );

  // 3. Portfolio project with Review & Catalog/Service/Material/Tentang schemas
  const portfolioProjectSchema = buildPortfolioProjectJsonLd(
    fixtures.portfolioProjects[0],
    fixtures.businessConfig,
    origin
  );
  assert.equal(portfolioProjectSchema['@type'], 'CreativeWork');
  assert.ok(portfolioProjectSchema.review);
  assert.ok(portfolioProjectSchema.breadcrumb);

  const portfolioListSchema = buildPortfolioListJsonLd(
    fixtures.portfolioProjects,
    fixtures.businessConfig,
    origin
  );
  assert.equal(portfolioListSchema['@type'], 'CollectionPage');

  const catalogListSchema = buildCatalogListJsonLd(
    fixtures.products,
    fixtures.businessConfig,
    origin
  );
  assert.equal(catalogListSchema['@type'], 'CollectionPage');

  const productSchema = buildProductJsonLd(
    fixtures.products[0],
    fixtures.businessConfig,
    origin
  );
  assert.ok(Array.isArray(productSchema['@graph']));

  const customServiceSchema = buildCustomServiceJsonLd(fixtures.businessConfig, origin);
  assert.ok(Array.isArray(customServiceSchema['@graph']));

  const materialDetailSchema = buildMaterialDetailJsonLd(
    fixtures.materials[0],
    fixtures.businessConfig,
    origin
  );
  assert.equal(materialDetailSchema['@type'], 'TechArticle');
  assert.ok(typeof materialDetailSchema.articleBody === 'string' && materialDetailSchema.articleBody.length > 100);

  const tentangSchema = buildTentangPageJsonLd(
    fixtures.tentang,
    fixtures.businessConfig,
    origin
  );
  assert.equal(tentangSchema['@type'], 'AboutPage');
});

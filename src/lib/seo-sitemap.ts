import type { BusinessConfig } from '../types/business';
import type {
  BerandaContent,
  FaqItem,
  MaterialSpecItem,
  NewsArticleItem,
  OperationalInfo,
  PaymentSchemeConfig,
  PortfolioCaseStudy,
  TentangContent,
} from '../types/cms';
import type { ProductCatalogDocument, ProductItem } from '../types/product';
import { getNewsSlug, isTipsInteriorCategory } from './informasi-filter';
import { getNewsPlainBodyText, parseNewsContentBlocks } from './news-content';
import { formatPaymentSchemeSummary } from './payment-scheme';
import {
  computePortfolioAreaSqm,
  formatPortfolioDimensionSummary,
  getPortfolioSlug,
} from './portfolio-filter';
import { getProductImageUrls, getProductSlug, isVideoMediaUrl } from './product-catalog';
import { normalizeSiteOrigin, PUBLIC_SITE_ORIGIN } from './site-url';

export const CANONICAL_SITE_ORIGIN = PUBLIC_SITE_ORIGIN;

export type SitemapChangeFreq =
  | 'always'
  | 'hourly'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'never';

export interface SitemapImageEntry {
  loc: string;
}

export interface SitemapVideoEntry {
  thumbnailLoc: string;
  title: string;
  description: string;
  contentLoc: string;
  publicationDate?: string;
}

export interface SitemapUrlEntry {
  loc: string;
  path: string;
  lastmod?: string;
  changefreq: SitemapChangeFreq;
  priority: string;
  images?: SitemapImageEntry[];
  videos?: SitemapVideoEntry[];
}

export interface SeoDiscoveryDataset {
  originUrl?: string;
  businessConfig: BusinessConfig;
  beranda?: BerandaContent;
  tentang?: TentangContent;
  operationalInfo?: OperationalInfo;
  catalog?: ProductCatalogDocument;
  products: readonly ProductItem[];
  portfolioProjects: readonly PortfolioCaseStudy[];
  newsArticles: readonly NewsArticleItem[];
  materials: readonly MaterialSpecItem[];
  faqs: readonly FaqItem[];
  paymentScheme?: PaymentSchemeConfig;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveCanonicalOrigin(originUrl?: string): string {
  const normalized = normalizeSiteOrigin(originUrl || CANONICAL_SITE_ORIGIN);
  return normalized.replace(/\/+$/, '');
}

export function toAbsoluteCanonicalUrl(originUrl: string, pathOrUrl: string): string | null {
  const cleanOrigin = resolveCanonicalOrigin(originUrl);
  const trimmed = typeof pathOrUrl === 'string' ? pathOrUrl.trim() : '';
  if (!trimmed || /^data:/i.test(trimmed) || /^javascript:/i.test(trimmed)) {
    return null;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
      return parsed.href;
    } catch {
      return null;
    }
  }

  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${cleanOrigin}${normalizedPath}`;
}

function collectValidImageEntries(
  originUrl: string,
  candidates: readonly (string | null | undefined)[],
  limit = 12
): SitemapImageEntry[] {
  const seen = new Set<string>();
  const images: SitemapImageEntry[] = [];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (isVideoMediaUrl(candidate)) continue;
    const abs = toAbsoluteCanonicalUrl(originUrl, candidate);
    if (!abs || seen.has(abs)) continue;
    seen.add(abs);
    images.push({ loc: abs });
    if (images.length >= limit) break;
  }

  return images;
}

function normalizeIsoDate(raw?: string | null, fallback = '2026-11-28'): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return trimmed.slice(0, 10);
  return fallback;
}

function resolveLatestArticleDate(articles: readonly NewsArticleItem[], fallback = '2026-11-28'): string {
  let latest = fallback;
  for (const article of articles) {
    const candidate = normalizeIsoDate(article.tanggalTerbit, '');
    if (candidate && candidate > latest) {
      latest = candidate;
    }
  }
  return latest;
}

export function extractArticleImageCandidates(article: NewsArticleItem): string[] {
  const candidates: string[] = [];
  if (article.gambarSampul) {
    candidates.push(article.gambarSampul);
  }
  const blocks = parseNewsContentBlocks(article.isi);
  for (const block of blocks) {
    if (block.type === 'image-group') {
      for (const img of block.images) {
        if (img.url) candidates.push(img.url);
      }
    }
  }
  return candidates;
}

export function buildSitemapEntries(dataset: SeoDiscoveryDataset): SitemapUrlEntry[] {
  const originUrl = resolveCanonicalOrigin(dataset.originUrl);
  const latestNewsDate = resolveLatestArticleDate(dataset.newsArticles, '2026-11-28');
  const catalogDate = normalizeIsoDate(dataset.catalog?.diperbaruiPada, '2026-11-22');
  const latestSiteDate = latestNewsDate > catalogDate ? latestNewsDate : catalogDate;
  const heroVideoPath = dataset.beranda?.mediaHero?.sumberVideo || '/hero.webm';
  const heroPosterPath = dataset.beranda?.mediaHero?.sumberGambar || '/images/hero-interior-studio.webp';

  const entries: SitemapUrlEntry[] = [];
  const seenPaths = new Set<string>();

  const pushEntry = (entry: Omit<SitemapUrlEntry, 'loc'>) => {
    const cleanPath = entry.path === '/' ? '/' : `/${entry.path.replace(/^\/+|\/+$/g, '')}`;
    if (seenPaths.has(cleanPath)) return;
    seenPaths.add(cleanPath);
    const loc = cleanPath === '/' ? `${originUrl}/` : `${originUrl}${cleanPath}`;
    entries.push({
      ...entry,
      path: cleanPath,
      loc,
    });
  };

  // 1. Core Public Pages
  const heroVideoAbs = toAbsoluteCanonicalUrl(originUrl, heroVideoPath);
  const heroPosterAbs = toAbsoluteCanonicalUrl(originUrl, heroPosterPath);

  pushEntry({
    path: '/',
    lastmod: latestSiteDate,
    changefreq: 'weekly',
    priority: '1.0',
    images: collectValidImageEntries(originUrl, [
      heroPosterPath,
      '/images/promo-interior-banner.webp',
      '/images/atelier-studio-craft.webp',
      '/metatag.webp',
    ]),
    ...(heroVideoAbs && heroPosterAbs
      ? {
          videos: [
            {
              thumbnailLoc: heroPosterAbs,
              title: `Profil Workshop & Interior ${dataset.businessConfig.namaMerek}`,
              description:
                dataset.businessConfig.drafSlogan ||
                'Workshop furniture custom dan desain interior di Purwakarta, Indonesia.',
              contentLoc: heroVideoAbs,
              publicationDate: '2026-11-20',
            },
          ],
        }
      : {}),
  });

  pushEntry({
    path: '/produk',
    lastmod: catalogDate,
    changefreq: 'weekly',
    priority: '0.9',
    images: collectValidImageEntries(
      originUrl,
      [
        '/images/promo-interior-banner.webp',
        ...dataset.products.slice(0, 8).map((p) => getProductImageUrls(p)[0]),
      ],
      10
    ),
  });

  pushEntry({
    path: '/produk/custom',
    lastmod: catalogDate,
    changefreq: 'weekly',
    priority: '0.8',
    images: collectValidImageEntries(originUrl, [
      '/ilustrasi/design.webp',
      '/ilustrasi/konsultasi.webp',
      '/metatag.webp',
    ]),
  });

  pushEntry({
    path: '/portofolio',
    lastmod: latestSiteDate,
    changefreq: 'weekly',
    priority: '0.9',
    images: collectValidImageEntries(
      originUrl,
      dataset.portfolioProjects.slice(0, 10).map((p) => p.gambarUtama),
      10
    ),
  });

  pushEntry({
    path: '/berita',
    lastmod: latestNewsDate,
    changefreq: 'daily',
    priority: '0.9',
    images: collectValidImageEntries(
      originUrl,
      dataset.newsArticles
        .filter((a) => !isTipsInteriorCategory(a.kategori))
        .map((a) => a.gambarSampul),
      10
    ),
  });

  pushEntry({
    path: '/tips-interior',
    lastmod: latestSiteDate,
    changefreq: 'weekly',
    priority: '0.9',
    images: collectValidImageEntries(
      originUrl,
      dataset.materials.map((m) => m.gambarReferensi),
      8
    ),
  });

  pushEntry({
    path: '/faq',
    lastmod: '2026-11-20',
    changefreq: 'weekly',
    priority: '0.8',
  });

  pushEntry({
    path: '/tentang',
    lastmod: '2026-11-20',
    changefreq: 'monthly',
    priority: '0.7',
    images: collectValidImageEntries(originUrl, [
      dataset.tentang?.gambarWorkshop || '/images/atelier-studio-craft.webp',
      dataset.businessConfig.drafPemilik?.jalurFoto || '/owner.png',
    ]),
  });

  pushEntry({
    path: '/kebijakan-privasi',
    lastmod: '2026-11-20',
    changefreq: 'yearly',
    priority: '0.6',
  });

  pushEntry({
    path: '/syarat-ketentuan',
    lastmod: '2026-11-20',
    changefreq: 'yearly',
    priority: '0.6',
  });

  pushEntry({
    path: '/keamanan-kepatuhan',
    lastmod: '2026-11-20',
    changefreq: 'yearly',
    priority: '0.6',
  });

  // 2. Product Detail Pages
  for (const product of dataset.products) {
    const slug = getProductSlug(product);
    pushEntry({
      path: `/produk/${encodeURIComponent(slug)}`,
      lastmod: catalogDate,
      changefreq: 'weekly',
      priority: '0.8',
      images: collectValidImageEntries(originUrl, getProductImageUrls(product), 8),
    });
  }

  // 3. Portfolio Case Study Pages
  for (const project of dataset.portfolioProjects) {
    const slug = getPortfolioSlug(project);
    const projectYear = /^\d{4}$/.test(project.tahun.trim()) ? `${project.tahun.trim()}-11-20` : '2026-11-20';
    pushEntry({
      path: `/portofolio/${encodeURIComponent(slug)}`,
      lastmod: projectYear,
      changefreq: 'monthly',
      priority: '0.8',
      images: collectValidImageEntries(
        originUrl,
        [project.gambarUtama, ...(project.galeriGambar ?? [])],
        8
      ),
    });
  }

  // 4. News & Editorial Articles
  for (const article of dataset.newsArticles) {
    const slug = getNewsSlug(article);
    pushEntry({
      path: `/berita/${encodeURIComponent(slug)}`,
      lastmod: normalizeIsoDate(article.tanggalTerbit, latestNewsDate),
      changefreq: 'monthly',
      priority: article.unggulan ? '0.9' : '0.85',
      images: collectValidImageEntries(originUrl, extractArticleImageCandidates(article), 10),
    });
  }

  // 5. Material & Finishing Detail Pages
  for (const material of dataset.materials) {
    pushEntry({
      path: `/tips-interior/${encodeURIComponent(material.id)}`,
      lastmod: '2026-11-20',
      changefreq: 'monthly',
      priority: '0.8',
      images: collectValidImageEntries(originUrl, [material.gambarReferensi], 2),
    });
  }

  return entries;
}

export function buildSitemapXml(dataset: SeoDiscoveryDataset): string {
  const entries = buildSitemapEntries(dataset);
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    '        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"',
    '        xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">',
  ];

  for (const entry of entries) {
    lines.push('  <url>');
    lines.push(`    <loc>${escapeXml(entry.loc)}</loc>`);
    if (entry.lastmod) {
      lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
    }
    lines.push(`    <changefreq>${entry.changefreq}</changefreq>`);
    lines.push(`    <priority>${entry.priority}</priority>`);

    if (entry.images && entry.images.length > 0) {
      for (const img of entry.images) {
        lines.push('    <image:image>');
        lines.push(`      <image:loc>${escapeXml(img.loc)}</image:loc>`);
        lines.push('    </image:image>');
      }
    }

    if (entry.videos && entry.videos.length > 0) {
      for (const vid of entry.videos) {
        lines.push('    <video:video>');
        lines.push(`      <video:thumbnail_loc>${escapeXml(vid.thumbnailLoc)}</video:thumbnail_loc>`);
        lines.push(`      <video:title>${escapeXml(vid.title)}</video:title>`);
        lines.push(`      <video:description>${escapeXml(vid.description)}</video:description>`);
        lines.push(`      <video:content_loc>${escapeXml(vid.contentLoc)}</video:content_loc>`);
        if (vid.publicationDate) {
          lines.push(`      <video:publication_date>${escapeXml(vid.publicationDate)}</video:publication_date>`);
        }
        lines.push('      <video:family_friendly>yes</video:family_friendly>');
        lines.push('    </video:video>');
      }
    }

    lines.push('  </url>');
  }

  lines.push('</urlset>');
  return `${lines.join('\n')}\n`;
}

const PRIVATE_DISALLOW_PATHS = [
  '/admin',
  '/admin/',
  '/login',
  '/auth',
  '/set',
  '/pesanan',
  '/pengaturan',
  '/api/',
] as const;

const SEARCH_AND_AI_CRAWLERS = [
  'Googlebot',
  'Googlebot-Image',
  'Googlebot-Video',
  'Google-Extended',
  'OAI-SearchBot',
  'GPTBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-Web',
  'PerplexityBot',
  'Applebot',
  'Bingbot',
] as const;

export function buildRobotsTxt(originUrl?: string): string {
  const cleanOrigin = resolveCanonicalOrigin(originUrl);
  const blocks: string[] = [];

  blocks.push(
    [
      'User-agent: *',
      'Allow: /',
      ...PRIVATE_DISALLOW_PATHS.map((p) => `Disallow: ${p}`),
    ].join('\n')
  );

  for (const agent of SEARCH_AND_AI_CRAWLERS) {
    blocks.push(
      [
        `User-agent: ${agent}`,
        'Allow: /',
        ...PRIVATE_DISALLOW_PATHS.map((p) => `Disallow: ${p}`),
      ].join('\n')
    );
  }

  blocks.push(`Sitemap: ${cleanOrigin}/sitemap.xml`);
  return `${blocks.join('\n\n')}\n`;
}

export function buildLlmsTxt(dataset: SeoDiscoveryDataset): string {
  const originUrl = resolveCanonicalOrigin(dataset.originUrl);
  const { businessConfig, operationalInfo, products, portfolioProjects, newsArticles, materials, paymentScheme } =
    dataset;

  const publishedBerita = newsArticles.filter((a) => !isTipsInteriorCategory(a.kategori));
  const publishedTipsArticles = newsArticles.filter((a) => isTipsInteriorCategory(a.kategori));

  const lines: string[] = [
    `# ${businessConfig.namaMerek} — Interior Design & Building`,
    '',
    `> ${businessConfig.drafSlogan}`,
    '',
    `- Website Resmi: ${originUrl}/`,
    `- Workshop & Alamat: ${businessConfig.alamat.alamatLengkap}`,
    `- Jam Layanan: ${operationalInfo?.jamOperasional || 'Setiap Hari, 07.00 – 20.00 WIB'}`,
    `- Area Layanan Survei: Purwakarta, Karawang, Subang, Bandung, Bekasi, Jabodetabek`,
    `- Konsultasi WhatsApp: ${businessConfig.whatsapp.nomorTampil} (${businessConfig.whatsapp.urlDasar})`,
    `- Skema Layanan: Design & Build (pemesanan pembuatan otomatis Gratis Desain 3D), material utama seragam 18 mm (Blockboard, Multipleks, PVC Board) dengan finishing HPL atau Cat Duco.`,
    ...(paymentScheme
      ? [`- Skema Pembayaran: ${formatPaymentSchemeSummary(paymentScheme)}`]
      : []),
    '',
    '## Halaman Utama',
    `- [Beranda](${originUrl}/): Gambaran layanan workshop, showcase portofolio, produk unggulan, alur kerja 6 tahap, testimoni klien, dan lokasi workshop.`,
    `- [Katalog Produk](${originUrl}/produk): Daftar ${products.length} kategori produk furniture & kabinet custom siap hitung ukuran.`,
    `- [Kalkulator Custom Interior](${originUrl}/produk/custom): Simulasi perhitungan harga indikatif custom per cm/m² dan material 18 mm.`,
    `- [Portofolio Proyek](${originUrl}/portofolio): ${portfolioProjects.length} dokumentasi studi kasus terpasang dengan dimensi nyata dan ulasan klien.`,
    `- [Berita & Jurnal Studio](${originUrl}/berita): Liputan resmi workshop, serah terima proyek, dan artikel edukasi interior.`,
    `- [Tips Material & Finishing Interior](${originUrl}/tips-interior): Panduan teknis Blockboard, Multipleks, PVC Board 18 mm serta finishing HPL dan Cat Duco.`,
    `- [Tanya Kita (FAQ)](${originUrl}/faq): Jawaban resmi jadwal layanan, survei lapangan, produksi, garansi, dan termin pembayaran.`,
    `- [Tentang Kami, Visi Misi & Tim](${originUrl}/tentang): Profil pemilik (${businessConfig.drafPemilik.namaPemilik}), tim perencana dan pengrajin, serta lokasi studio.`,
    `- [Dokumentasi Lengkap untuk AI](${originUrl}/llms-full.txt): Ringkasan penuh seluruh produk, material, artikel berita, portofolio, dan FAQ.`,
    '',
    '## Berita & Publikasi Terbaru',
    ...publishedBerita.map(
      (article) =>
        `- [${article.judul}](${originUrl}/berita/${encodeURIComponent(getNewsSlug(article))}) (${article.kategori} · ${article.tanggalTerbit}): ${article.ringkasan}`
    ),
    '',
    '## Artikel Edukasi & Panduan Interior',
    ...publishedTipsArticles.map(
      (article) =>
        `- [${article.judul}](${originUrl}/berita/${encodeURIComponent(getNewsSlug(article))}) (${article.kategori} · ${article.tanggalTerbit}): ${article.ringkasan}`
    ),
    '',
    '## Panduan Material 18 mm & Finishing',
    ...materials.map(
      (mat) =>
        `- [${mat.nama}](${originUrl}/tips-interior/${encodeURIComponent(mat.id)}): ${mat.ringkasan}`
    ),
    '',
    '## Katalog Produk Custom',
    ...products.map(
      (product) =>
        `- [${product.nama}](${originUrl}/produk/${encodeURIComponent(getProductSlug(product))}) (${product.kategori}): ${product.deskripsiSingkat}`
    ),
    '',
    '## Portofolio Terpasang',
    ...portfolioProjects.map(
      (project) =>
        `- [${project.judul} — ${project.lokasi} (${project.tahun})](${originUrl}/portofolio/${encodeURIComponent(getPortfolioSlug(project))}): ${project.deskripsi}`
    ),
    '',
    '## Kebijakan & Kepatuhan',
    `- [Kebijakan Privasi](${originUrl}/kebijakan-privasi)`,
    `- [Syarat & Ketentuan](${originUrl}/syarat-ketentuan)`,
    `- [Keamanan & Kepatuhan](${originUrl}/keamanan-kepatuhan)`,
  ];

  return `${lines.join('\n')}\n`;
}

export function buildLlmsFullTxt(dataset: SeoDiscoveryDataset): string {
  const originUrl = resolveCanonicalOrigin(dataset.originUrl);
  const {
    businessConfig,
    tentang,
    operationalInfo,
    products,
    portfolioProjects,
    newsArticles,
    materials,
    faqs,
    paymentScheme,
  } = dataset;

  const lines: string[] = [
    `# ${businessConfig.namaMerek} — Dokumentasi Konteks Lengkap`,
    '',
    `Slogan: ${businessConfig.drafSlogan}`,
    `Situs Resmi: ${originUrl}/`,
    `Alamat Workshop: ${businessConfig.alamat.alamatLengkap}`,
    `Kontak WhatsApp: ${businessConfig.whatsapp.nomorTampil} (${businessConfig.whatsapp.urlDasar})`,
    `Jam Operasional: ${operationalInfo?.jamOperasional || 'Setiap Hari, 07.00 – 20.00 WIB'}`,
    `Estimasi Produksi: ${operationalInfo?.estimasiWaktuProduksi || '10 – 21 hari kerja'}`,
    `Garansi: ${operationalInfo?.ringkasanGaransi || 'Garansi penyetelan hardware & konstruksi pemasangan hingga 6 bulan.'}`,
    ...(paymentScheme
      ? [`Skema Pembayaran (${paymentScheme.judul}): ${formatPaymentSchemeSummary(paymentScheme)}`]
      : []),
    ...(tentang?.pernyataanVisi ? [`Visi Workshop: ${tentang.pernyataanVisi}`] : []),
    '',
    '---',
    '',
    '## Berita, Liputan Workshop & Artikel Edukasi',
    '',
  ];

  for (const article of newsArticles) {
    const slug = getNewsSlug(article);
    const bodyText = getNewsPlainBodyText(article.isi);
    lines.push(`### ${article.judul}`);
    lines.push(`- URL: ${originUrl}/berita/${encodeURIComponent(slug)}`);
    lines.push(`- Kategori: ${article.kategori}`);
    lines.push(`- Tanggal Terbit: ${article.tanggalTerbit}`);
    if (article.kataKunciSeo.length > 0) {
      lines.push(`- Topik: ${article.kataKunciSeo.join(', ')}`);
    }
    lines.push(`- Ringkasan: ${article.ringkasan}`);
    if (bodyText) {
      lines.push('');
      lines.push(bodyText);
    }
    lines.push('');
  }

  lines.push('---', '', '## Spesifikasi Material 18 mm & Finishing', '');
  for (const mat of materials) {
    lines.push(`### ${mat.nama} (${mat.kategori === 'papan' ? 'Material Utama' : 'Finishing/Laminasi'})`);
    lines.push(`- URL: ${originUrl}/tips-interior/${encodeURIComponent(mat.id)}`);
    lines.push(`- Ringkasan: ${mat.ringkasan}`);
    if (mat.terbuatDari) {
      lines.push(`- Komposisi Bahan: ${mat.terbuatDari}`);
    }
    lines.push(
      `- Skor Teknis (0–100): Ketahanan Lembap ${mat.ketahananLembap}, Kekuatan Struktur ${mat.peringkatKeawetan}, Keterjangkauan ${mat.keterjangkauan}`
    );
    if (mat.cocokUntuk.length > 0) {
      lines.push(`- Cocok Untuk: ${mat.cocokUntuk.join(', ')}`);
    }
    lines.push(`- Tips Perawatan: ${mat.tipsPerawatan}`);
    lines.push('');
  }

  lines.push('---', '', '## Katalog Produk Furniture & Kabinet Custom', '');
  for (const product of products) {
    const slug = getProductSlug(product);
    lines.push(`### ${product.nama}`);
    lines.push(`- URL: ${originUrl}/produk/${encodeURIComponent(slug)}`);
    lines.push(`- Kategori: ${product.kategori}`);
    lines.push(`- Deskripsi: ${product.deskripsiSingkat}`);
    lines.push(`- Referensi Ukuran (cm): ${product.referensiUkuran.join(', ')}`);
    if (product.include.length > 0) {
      lines.push(`- Termasuk (Include): ${product.include.join(', ')}`);
    }
    lines.push('');
  }

  lines.push('---', '', '## Portofolio Studi Kasus Proyek', '');
  for (const project of portfolioProjects) {
    const slug = getPortfolioSlug(project);
    const areaSqm = computePortfolioAreaSqm(project.dimensi);
    const dimSummary = formatPortfolioDimensionSummary(project.dimensi);
    lines.push(`### ${project.judul} — ${project.lokasi} (${project.tahun})`);
    lines.push(`- URL: ${originUrl}/portofolio/${encodeURIComponent(slug)}`);
    lines.push(`- Kategori: ${project.kategori} · Cakupan: ${project.cakupan}`);
    if (dimSummary) {
      lines.push(`- Dimensi (cm): ${dimSummary} (${areaSqm} m²)`);
    }
    lines.push(`- Material & Finishing: ${project.catatanMaterial} / ${project.catatanFinishing}`);
    lines.push(`- Deskripsi: ${project.deskripsi}`);
    if (project.ulasan?.klien && project.ulasan?.komentar) {
      lines.push(
        `- Ulasan Klien (${project.ulasan.klien}, ${project.ulasan.penilaian}/5): "${project.ulasan.komentar}"`
      );
    }
    lines.push('');
  }

  lines.push('---', '', '## Tanya Kita (FAQ) Resmi', '');
  for (const faq of faqs.filter((f) => f.terbit)) {
    lines.push(`### ${faq.pertanyaan}`);
    lines.push(`Kategori: ${faq.kategori}`);
    lines.push(faq.jawaban);
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

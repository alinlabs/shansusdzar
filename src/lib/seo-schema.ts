import type { BusinessConfig } from '../types/business';
import type {
  BerandaContent,
  FaqItem,
  MaterialSpecItem,
  NewsArticleItem,
  PaymentSchemeConfig,
  PortfolioCaseStudy,
  TentangContent,
} from '../types/cms';
import type { ProductItem } from '../types/product';
import { resolveCatalogStartingPrice } from './catalog-pricing';
import { getNewsSlug } from './informasi-filter';
import {
  getNewsPlainBodyText,
  parseNewsContentBlocks,
  stripNewsImageTags,
} from './news-content';
import { formatPaymentSchemeSummary } from './payment-scheme';
import {
  formatPortfolioClientWithSalutation,
  getPortfolioSlug,
  hasVisiblePortfolioReview,
} from './portfolio-filter';
import { getProductImageUrls, getProductSlug } from './product-catalog';

function resolveAbsoluteUrl(originUrl: string, pathOrUrl: string): string {
  const cleanOrigin = originUrl.replace(/\/+$/, '');
  if (!pathOrUrl) return cleanOrigin;
  if (/^(?:https?:\/\/|data:image\/)/i.test(pathOrUrl)) return pathOrUrl;
  const cleanPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${cleanOrigin}${cleanPath}`;
}

function buildBreadcrumbList(
  originUrl: string,
  items: ReadonlyArray<{ name: string; path: string }>
): Record<string, unknown> {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.path === '/' ? `${originUrl.replace(/\/+$/, '')}/` : resolveAbsoluteUrl(originUrl, item.path),
    })),
  };
}

export function buildArticleJsonLd(
  article: NewsArticleItem,
  businessConfig: BusinessConfig,
  originUrl: string
): Record<string, unknown> {
  const cleanOrigin = originUrl.replace(/\/+$/, '');
  const slug = getNewsSlug(article);
  const articlePath = `/berita/${encodeURIComponent(slug)}`;
  const articleUrl = resolveAbsoluteUrl(cleanOrigin, articlePath);
  const plainBody = getNewsPlainBodyText(article.isi) || stripNewsImageTags(article.ringkasan);
  const wordCount = plainBody.split(/\s+/).filter(Boolean).length;

  const imageObjects: Array<Record<string, unknown>> = [
    {
      '@type': 'ImageObject',
      url: resolveAbsoluteUrl(cleanOrigin, article.gambarSampul || '/metatag.webp'),
      caption: article.teksAltSampul || article.judul,
    },
  ];
  const seenImageUrls = new Set<string>([String(imageObjects[0].url)]);

  for (const block of parseNewsContentBlocks(article.isi)) {
    if (block.type !== 'image-group') continue;
    for (const img of block.images) {
      const absUrl = resolveAbsoluteUrl(cleanOrigin, img.url);
      if (!absUrl || seenImageUrls.has(absUrl)) continue;
      seenImageUrls.add(absUrl);
      imageObjects.push({
        '@type': 'ImageObject',
        url: absUrl,
        ...(img.caption || img.alt ? { caption: img.caption || img.alt } : {}),
      });
    }
  }

  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    '@id': `${articleUrl}#article`,
    url: articleUrl,
    headline: article.judulSeo.trim() || article.judul,
    alternativeHeadline: article.judul,
    description: stripNewsImageTags(article.deskripsiSeo.trim() || article.ringkasan),
    articleBody: plainBody,
    wordCount,
    image: imageObjects,
    datePublished: article.tanggalTerbit,
    dateModified: article.tanggalTerbit,
    articleSection: article.kategori,
    keywords: article.kataKunciSeo.join(', '),
    inLanguage: 'id-ID',
    isPartOf: {
      '@type': 'WebSite',
      '@id': `${cleanOrigin}/#website`,
      name: businessConfig.namaMerek,
      url: `${cleanOrigin}/`,
    },
    author: {
      '@type': 'Organization',
      '@id': `${cleanOrigin}/#organization`,
      name: businessConfig.namaMerek,
      url: cleanOrigin,
    },
    publisher: {
      '@type': 'Organization',
      '@id': `${cleanOrigin}/#organization`,
      name: businessConfig.namaMerek,
      url: cleanOrigin,
      logo: {
        '@type': 'ImageObject',
        url: resolveAbsoluteUrl(cleanOrigin, '/logo-white.webp'),
      },
    },
    speakable: {
      '@type': 'SpeakableSpecification',
      cssSelector: [
        '[data-testid="berita-detail-title"]',
        '[data-testid="berita-detail-summary"]',
      ],
    },
    breadcrumb: buildBreadcrumbList(cleanOrigin, [
      { name: 'Beranda', path: '/' },
      { name: 'Berita', path: '/berita' },
      { name: article.judul, path: articlePath },
    ]),
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': articleUrl,
    },
  };
}

export function buildBeritaListJsonLd(
  articles: readonly NewsArticleItem[],
  businessConfig: BusinessConfig,
  originUrl: string
): Record<string, unknown> {
  const cleanOrigin = originUrl.replace(/\/+$/, '');
  const pageUrl = resolveAbsoluteUrl(cleanOrigin, '/berita');

  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': pageUrl,
    url: pageUrl,
    name: `Berita & Publikasi Resmi | ${businessConfig.namaMerek}`,
    description:
      'Kumpulan berita terbaru workshop, jadwal survei interior custom, dan artikel publikasi resmi Shansus Dzar Indonesia.',
    inLanguage: 'id-ID',
    isPartOf: {
      '@id': `${cleanOrigin}/#website`,
    },
    breadcrumb: buildBreadcrumbList(cleanOrigin, [
      { name: 'Beranda', path: '/' },
      { name: 'Berita', path: '/berita' },
    ]),
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: articles.length,
      itemListElement: articles.map((article, index) => {
        const articleUrl = resolveAbsoluteUrl(
          cleanOrigin,
          `/berita/${encodeURIComponent(getNewsSlug(article))}`
        );
        return {
          '@type': 'ListItem',
          position: index + 1,
          url: articleUrl,
          name: article.judul,
          item: {
            '@type': 'Article',
            '@id': `${articleUrl}#article`,
            url: articleUrl,
            headline: article.judul,
            description: stripNewsImageTags(article.ringkasan),
            datePublished: article.tanggalTerbit,
            image: resolveAbsoluteUrl(cleanOrigin, article.gambarSampul || '/metatag.webp'),
          },
        };
      }),
    },
  };
}

export function buildTipsInteriorJsonLd(
  materialsOrLegacy: readonly (MaterialSpecItem | NewsArticleItem)[],
  businessConfig: BusinessConfig,
  originUrl: string
): Record<string, unknown> {
  const cleanOrigin = originUrl.replace(/\/+$/, '');
  const pageUrl = resolveAbsoluteUrl(cleanOrigin, '/tips-interior');
  const materialElements = materialsOrLegacy.map((entry, index) => {
    const label = 'nama' in entry ? entry.nama : entry.judul;
    const anchor = 'nama' in entry ? entry.id : getNewsSlug(entry);
    return {
      '@type': 'ListItem',
      position: index + 1,
      url: `${pageUrl}/${encodeURIComponent(anchor)}`,
      name: label,
    };
  });

  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': pageUrl,
    url: pageUrl,
    name: `Tips Material & Finishing Interior | ${businessConfig.namaMerek}`,
    description:
      'Informasi komposisi material utama berketebalan seragam 18 mm (Blockboard, Multipleks, PVC Board) dan finishing/laminasi (HPL, Cat Duco) untuk interior custom.',
    inLanguage: 'id-ID',
    isPartOf: {
      '@id': `${cleanOrigin}/#website`,
    },
    breadcrumb: buildBreadcrumbList(cleanOrigin, [
      { name: 'Beranda', path: '/' },
      { name: 'Tips Interior', path: '/tips-interior' },
    ]),
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: materialElements.length,
      itemListElement: materialElements,
    },
  };
}

export function buildMaterialDetailJsonLd(
  material: MaterialSpecItem,
  businessConfig: BusinessConfig,
  originUrl: string
): Record<string, unknown> {
  const cleanOrigin = originUrl.replace(/\/+$/, '');
  const materialPath = `/tips-interior/${encodeURIComponent(material.id)}`;
  const pageUrl = resolveAbsoluteUrl(cleanOrigin, materialPath);
  const bodyParts = [
    material.ringkasan,
    material.terbuatDari ? `Komposisi Bahan: ${material.terbuatDari}` : '',
    material.kelebihan?.length ? `Keunggulan: ${material.kelebihan.join('; ')}.` : '',
    material.cocokUntuk.length ? `Ideal untuk: ${material.cocokUntuk.join(', ')}.` : '',
    `Rekomendasi Perawatan: ${material.tipsPerawatan}`,
  ].filter(Boolean);
  const articleBody = bodyParts.join(' ');

  return {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    '@id': `${pageUrl}#tech-article`,
    url: pageUrl,
    headline: `${material.nama} — Spesifikasi Bahan & Perawatan | ${businessConfig.namaMerek}`,
    description: material.ringkasan,
    articleBody,
    wordCount: articleBody.split(/\s+/).filter(Boolean).length,
    image: resolveAbsoluteUrl(cleanOrigin, material.gambarReferensi || '/metatag.webp'),
    inLanguage: 'id-ID',
    author: {
      '@type': 'Organization',
      '@id': `${cleanOrigin}/#organization`,
      name: businessConfig.namaMerek,
    },
    publisher: {
      '@type': 'Organization',
      '@id': `${cleanOrigin}/#organization`,
      name: businessConfig.namaMerek,
    },
    isPartOf: {
      '@id': `${cleanOrigin}/#website`,
    },
    breadcrumb: buildBreadcrumbList(cleanOrigin, [
      { name: 'Beranda', path: '/' },
      { name: 'Tips Interior', path: '/tips-interior' },
      { name: material.nama, path: materialPath },
    ]),
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': pageUrl,
    },
  };
}

export function buildFaqPageJsonLd(
  faqs: readonly FaqItem[],
  originUrl: string,
  paymentScheme?: PaymentSchemeConfig
): Record<string, unknown> {
  const cleanOrigin = originUrl.replace(/\/+$/, '');
  const publishedFaqs = faqs.filter((f) => f.terbit);
  const pageUrl = resolveAbsoluteUrl(cleanOrigin, '/faq');
  const schemeSummary = paymentScheme ? formatPaymentSchemeSummary(paymentScheme) : '';

  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': pageUrl,
    url: pageUrl,
    inLanguage: 'id-ID',
    isPartOf: {
      '@id': `${cleanOrigin}/#website`,
    },
    breadcrumb: buildBreadcrumbList(cleanOrigin, [
      { name: 'Beranda', path: '/' },
      { name: 'Tanya Kita (FAQ)', path: '/faq' },
    ]),
    mainEntity: publishedFaqs.map((faq) => {
      const enrichedAnswer =
        faq.id === 'faq-pembayaran' && schemeSummary
          ? `${faq.jawaban} Skema termin aktif: ${schemeSummary}.`
          : faq.jawaban;
      return {
        '@type': 'Question',
        name: faq.pertanyaan,
        acceptedAnswer: {
          '@type': 'Answer',
          text: enrichedAnswer,
        },
      };
    }),
  };
}

export function buildInformasiHubJsonLd(
  articles: readonly NewsArticleItem[],
  faqs: readonly FaqItem[],
  businessConfig: BusinessConfig,
  originUrl: string
): Record<string, unknown> {
  const cleanOrigin = originUrl.replace(/\/+$/, '');
  const publishedFaqs = faqs.filter((f) => f.terbit);
  const hubUrl = resolveAbsoluteUrl(cleanOrigin, '/berita');

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': hubUrl,
        url: hubUrl,
        name: `Pusat Berita, Informasi & Panduan Material | ${businessConfig.namaMerek}`,
        description:
          'Berita terbaru, artikel edukasi interior & material furniture custom, serta panduan layanan resmi dari Shansus Dzar Indonesia.',
        inLanguage: 'id-ID',
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: articles.length,
          itemListElement: articles.map((article, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            url: resolveAbsoluteUrl(cleanOrigin, `/berita/${getNewsSlug(article)}`),
            name: article.judul,
          })),
        },
      },
      ...(publishedFaqs.length > 0
        ? [
            {
              '@type': 'FAQPage',
              mainEntity: publishedFaqs.map((faq) => ({
                '@type': 'Question',
                name: faq.pertanyaan,
                acceptedAnswer: {
                  '@type': 'Answer',
                  text: faq.jawaban,
                },
              })),
            },
          ]
        : []),
    ],
  };
}

export function buildPortfolioProjectJsonLd(
  project: PortfolioCaseStudy,
  businessConfig: BusinessConfig,
  originUrl: string
): Record<string, unknown> {
  const cleanOrigin = originUrl.replace(/\/+$/, '');
  const slug = getPortfolioSlug(project);
  const projectPath = `/portofolio/${encodeURIComponent(slug)}`;
  const projectUrl = resolveAbsoluteUrl(cleanOrigin, projectPath);
  const galleryUrls = (
    project.galeriGambar.length > 0 ? project.galeriGambar : [project.gambarUtama]
  ).map((img) => resolveAbsoluteUrl(cleanOrigin, img || '/metatag.webp'));

  const hasReview = hasVisiblePortfolioReview(project);
  const clientDisplayName = formatPortfolioClientWithSalutation(project.ulasan);

  return {
    '@context': 'https://schema.org',
    '@type': 'CreativeWork',
    '@id': `${projectUrl}#work`,
    url: projectUrl,
    name: project.judul,
    headline: project.judul,
    description: project.deskripsi,
    image: galleryUrls,
    genre: project.kategori,
    dateCreated: project.tahun,
    material: project.materialDigunakan.join(', '),
    locationCreated: {
      '@type': 'Place',
      name: project.lokasi,
    },
    keywords: [project.kategori, project.cakupan, project.lokasi, ...project.materialDigunakan]
      .filter(Boolean)
      .join(', '),
    inLanguage: 'id-ID',
    creator: {
      '@type': 'Organization',
      '@id': `${cleanOrigin}/#organization`,
      name: businessConfig.namaMerek,
      url: cleanOrigin,
    },
    isPartOf: {
      '@id': `${cleanOrigin}/#website`,
    },
    ...(hasReview && project.ulasan
      ? {
          review: {
            '@type': 'Review',
            author: {
              '@type': 'Person',
              name: clientDisplayName || project.ulasan.klien,
            },
            reviewBody: project.ulasan.komentar,
            reviewRating: {
              '@type': 'Rating',
              ratingValue: project.ulasan.penilaian,
              bestRating: 5,
              worstRating: 1,
            },
          },
        }
      : {}),
    breadcrumb: buildBreadcrumbList(cleanOrigin, [
      { name: 'Beranda', path: '/' },
      { name: 'Portofolio', path: '/portofolio' },
      { name: project.judul, path: projectPath },
    ]),
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': projectUrl,
    },
  };
}

export function buildPortfolioListJsonLd(
  projects: readonly PortfolioCaseStudy[],
  businessConfig: BusinessConfig,
  originUrl: string
): Record<string, unknown> {
  const cleanOrigin = originUrl.replace(/\/+$/, '');
  const pageUrl = resolveAbsoluteUrl(cleanOrigin, '/portofolio');

  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': pageUrl,
    url: pageUrl,
    name: `Portofolio Proyek | ${businessConfig.namaMerek}`,
    description:
      'Dokumentasi studi kasus penataan ruang dan pengerjaan furniture custom dari workshop Purwakarta.',
    inLanguage: 'id-ID',
    isPartOf: {
      '@id': `${cleanOrigin}/#website`,
    },
    breadcrumb: buildBreadcrumbList(cleanOrigin, [
      { name: 'Beranda', path: '/' },
      { name: 'Portofolio', path: '/portofolio' },
    ]),
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: projects.length,
      itemListElement: projects.map((project, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: resolveAbsoluteUrl(
          cleanOrigin,
          `/portofolio/${encodeURIComponent(getPortfolioSlug(project))}`
        ),
        name: `${project.judul} — ${project.lokasi} (${project.tahun})`,
      })),
    },
  };
}

export function buildCatalogListJsonLd(
  products: readonly ProductItem[],
  businessConfig: BusinessConfig,
  originUrl: string
): Record<string, unknown> {
  const cleanOrigin = originUrl.replace(/\/+$/, '');
  const pageUrl = resolveAbsoluteUrl(cleanOrigin, '/produk');

  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': pageUrl,
    url: pageUrl,
    name: `Produk Furniture | ${businessConfig.namaMerek}`,
    description:
      'Daftar produk furniture custom Design & Build (Gratis Desain 3D) dengan pilihan material utama 18 mm dan finishing HPL maupun Cat Duco.',
    inLanguage: 'id-ID',
    isPartOf: {
      '@id': `${cleanOrigin}/#website`,
    },
    breadcrumb: buildBreadcrumbList(cleanOrigin, [
      { name: 'Beranda', path: '/' },
      { name: 'Produk', path: '/produk' },
    ]),
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: products.length,
      itemListElement: products.map((product, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: resolveAbsoluteUrl(
          cleanOrigin,
          `/produk/${encodeURIComponent(getProductSlug(product))}`
        ),
        name: product.nama,
      })),
    },
  };
}

export function buildCustomServiceJsonLd(
  businessConfig: BusinessConfig,
  originUrl: string
): Record<string, unknown> {
  const cleanOrigin = originUrl.replace(/\/+$/, '');
  const pageUrl = resolveAbsoluteUrl(cleanOrigin, '/produk/custom');

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Service',
        '@id': `${pageUrl}#service`,
        name: `Design & Build Furniture Custom | ${businessConfig.namaMerek}`,
        serviceType: 'Design & Build Furniture dan Interior Custom 18 mm',
        description:
          'Kalkulator simulasi harga indikatif interior dan furniture custom berdasarkan ukuran cm, pilihan material 18 mm (Blockboard, Multipleks, PVC Board), dan finishing HPL atau Cat Duco.',
        url: pageUrl,
        provider: {
          '@id': `${cleanOrigin}/#organization`,
        },
        areaServed: ['Purwakarta', 'Karawang', 'Subang', 'Bandung', 'Bekasi', 'Jabodetabek'],
      },
      buildBreadcrumbList(cleanOrigin, [
        { name: 'Beranda', path: '/' },
        { name: 'Produk', path: '/produk' },
        { name: 'Custom Interior', path: '/produk/custom' },
      ]),
    ],
  };
}

export function buildTentangPageJsonLd(
  tentang: TentangContent,
  businessConfig: BusinessConfig,
  originUrl: string
): Record<string, unknown> {
  const cleanOrigin = originUrl.replace(/\/+$/, '');
  const pageUrl = resolveAbsoluteUrl(cleanOrigin, '/tentang');

  return {
    '@context': 'https://schema.org',
    '@type': 'AboutPage',
    '@id': pageUrl,
    url: pageUrl,
    name: `Tentang Kami, Visi Misi & Tim | ${businessConfig.namaMerek}`,
    description: tentang.pengantar || businessConfig.drafSlogan,
    inLanguage: 'id-ID',
    isPartOf: {
      '@id': `${cleanOrigin}/#website`,
    },
    about: {
      '@id': `${cleanOrigin}/#organization`,
    },
    mainEntity: {
      '@type': 'Person',
      name: businessConfig.drafPemilik.namaPemilik,
      jobTitle: businessConfig.drafPemilik.jabatanPemilik,
      image: resolveAbsoluteUrl(cleanOrigin, businessConfig.drafPemilik.jalurFoto || '/owner.png'),
      worksFor: {
        '@id': `${cleanOrigin}/#organization`,
      },
    },
    breadcrumb: buildBreadcrumbList(cleanOrigin, [
      { name: 'Beranda', path: '/' },
      { name: 'Tentang Kami', path: '/tentang' },
    ]),
  };
}

export function buildBerandaJsonLd(options: {
  beranda: BerandaContent;
  businessConfig: BusinessConfig;
  products: readonly ProductItem[];
  originUrl: string;
}): Record<string, unknown> {
  const cleanOrigin = options.originUrl.replace(/\/+$/, '');
  const homeUrl = `${cleanOrigin}/`;
  const videoUrl = resolveAbsoluteUrl(
    cleanOrigin,
    options.beranda.mediaHero?.sumberVideo || '/hero.webm'
  );
  const posterUrl = resolveAbsoluteUrl(
    cleanOrigin,
    options.beranda.mediaHero?.sumberGambar || '/images/hero-interior-studio.webp'
  );

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${homeUrl}#webpage`,
        url: homeUrl,
        name: `${options.businessConfig.namaMerek} — Interior Design & Building`,
        description: options.businessConfig.drafSlogan,
        inLanguage: 'id-ID',
        isPartOf: {
          '@id': `${cleanOrigin}/#website`,
        },
        about: {
          '@id': `${cleanOrigin}/#organization`,
        },
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: posterUrl,
        },
        speakable: {
          '@type': 'SpeakableSpecification',
          cssSelector: ['h1', 'h2'],
        },
      },
      {
        '@type': 'VideoObject',
        '@id': `${homeUrl}#hero-video`,
        name: `Profil Workshop & Interior ${options.businessConfig.namaMerek}`,
        description: options.businessConfig.drafSlogan,
        thumbnailUrl: [posterUrl],
        contentUrl: videoUrl,
        embedUrl: homeUrl,
        uploadDate: '2026-11-20T09:00:00+07:00',
        inLanguage: 'id-ID',
        publisher: {
          '@id': `${cleanOrigin}/#organization`,
        },
      },
      ...(options.products.length > 0
        ? [
            {
              '@type': 'ItemList',
              name: options.beranda.judulUnggulan || 'Pilihan Furniture & Kabinet',
              numberOfItems: Math.min(options.products.length, 6),
              itemListElement: options.products.slice(0, 6).map((product, index) => ({
                '@type': 'ListItem',
                position: index + 1,
                url: resolveAbsoluteUrl(
                  cleanOrigin,
                  `/produk/${encodeURIComponent(getProductSlug(product))}`
                ),
                name: product.nama,
              })),
            },
          ]
        : []),
    ],
  };
}

export function buildLegalPageJsonLd(options: {
  path: string;
  name: string;
  description: string;
  dateModified: string;
  businessConfig: BusinessConfig;
  originUrl: string;
}): Record<string, unknown> {
  const cleanOrigin = options.originUrl.replace(/\/+$/, '');
  const pageUrl = resolveAbsoluteUrl(cleanOrigin, options.path);
  const homeUrl = `${cleanOrigin}/`;

  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': pageUrl,
    url: pageUrl,
    name: options.name,
    description: options.description,
    inLanguage: 'id-ID',
    dateModified: options.dateModified,
    isPartOf: {
      '@type': 'WebSite',
      '@id': `${cleanOrigin}/#website`,
      name: options.businessConfig.namaMerek,
      url: homeUrl,
    },
    publisher: {
      '@type': 'Organization',
      '@id': `${cleanOrigin}/#organization`,
      name: options.businessConfig.namaMerek,
      url: homeUrl,
      telephone: options.businessConfig.whatsapp.nomorTampil,
    },
    breadcrumb: buildBreadcrumbList(cleanOrigin, [
      { name: 'Beranda', path: '/' },
      { name: options.name, path: options.path },
    ]),
  };
}

export function buildProductJsonLd(
  product: ProductItem,
  businessConfig: BusinessConfig,
  originUrl: string
): Record<string, unknown> {
  const cleanOrigin = originUrl.replace(/\/+$/, '');
  const slug = getProductSlug(product);
  const productPath = `/produk/${encodeURIComponent(slug)}`;
  const productUrl = resolveAbsoluteUrl(cleanOrigin, productPath);
  const rawImages = getProductImageUrls(product);
  const images = (rawImages.length > 0 ? rawImages : ['/metatag.webp']).map((img) =>
    resolveAbsoluteUrl(cleanOrigin, img)
  );
  const effectivePrice = resolveCatalogStartingPrice(product).numericPrice;

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Product',
        '@id': productUrl,
        url: productUrl,
        sku: product.id,
        name: product.nama,
        description: product.deskripsiSingkat,
        category: product.kategori,
        material: 'Blockboard / Multipleks / PVC Board 18 mm (Finishing HPL / Cat Duco)',
        image: images,
        brand: {
          '@type': 'Brand',
          name: businessConfig.namaMerek,
        },
        ...(effectivePrice !== null && effectivePrice > 0
          ? {
              offers: {
                '@type': 'Offer',
                url: productUrl,
                priceCurrency: 'IDR',
                price: effectivePrice,
                availability: 'https://schema.org/InStock',
                seller: {
                  '@type': 'Organization',
                  '@id': `${cleanOrigin}/#organization`,
                  name: businessConfig.namaMerek,
                },
              },
            }
          : {}),
      },
      buildBreadcrumbList(cleanOrigin, [
        { name: 'Beranda', path: '/' },
        { name: 'Produk', path: '/produk' },
        { name: product.nama, path: productPath },
      ]),
    ],
  };
}

import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { isAdminAppPath } from '../lib/app-install';
import { DEFAULT_SEO_SETTINGS } from '../lib/cms-defaults';
import { syncDocumentFavicon } from '../lib/document-title';
import {
  getCanonicalSiteOrigin,
  isAdminSubdomainHost,
  isLoginSubdomainHost,
} from '../lib/site-url';
import { useSiteContentStore } from '../store/site-content-store';

export interface DocumentArticleMeta {
  publishedTime?: string;
  modifiedTime?: string;
  section?: string;
  tags?: string[];
}

export interface DocumentSeoOptions {
  ogType?: 'website' | 'article';
  ogImage?: string;
  imageAlt?: string;
  keywords?: string[];
  robots?: string;
  articleMeta?: DocumentArticleMeta;
}

const DEFAULT_PUBLIC_ROBOTS =
  'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

function upsertMeta(attribute: 'name' | 'property' | 'itemprop', key: string, value: string): void {
  let meta = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute(attribute, key);
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', value);
}

function removeMetas(attribute: 'name' | 'property', key: string): void {
  document.head
    .querySelectorAll<HTMLMetaElement>(`meta[${attribute}="${key}"]`)
    .forEach((node) => node.remove());
}

function replaceMultiPropertyMetas(propertyName: string, values: readonly string[]): void {
  removeMetas('property', propertyName);
  const seen = new Set<string>();
  for (const rawValue of values) {
    const cleaned = rawValue.trim();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    const meta = document.createElement('meta');
    meta.setAttribute('property', propertyName);
    meta.setAttribute('content', cleaned);
    document.head.appendChild(meta);
  }
}

function upsertCanonicalLink(href: string): void {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function useDocumentTitle(
  title?: string,
  description?: string,
  options?: DocumentSeoOptions
) {
  const { pathname: routerPathname } = useLocation();
  const seoSettings = useSiteContentStore((state) => state.seoSettings) ?? DEFAULT_SEO_SETTINGS;
  const businessConfig = useSiteContentStore((state) => state.businessConfig);

  const ogType = options?.ogType ?? seoSettings.tipeOg ?? 'website';
  const ogImage = options?.ogImage ?? seoSettings.urlGambarOg;
  const imageAlt = options?.imageAlt?.trim() || '';
  const keywordsJoined = options?.keywords?.filter(Boolean).join(', ') ?? '';
  const explicitRobots = options?.robots;
  const publishedTime = options?.articleMeta?.publishedTime?.trim() || '';
  const modifiedTime = options?.articleMeta?.modifiedTime?.trim() || '';
  const section = options?.articleMeta?.section?.trim() || '';
  const tagsJoined = options?.articleMeta?.tags?.filter(Boolean).join('|') ?? '';

  useEffect(() => {
    const pathname =
      (routerPathname || (typeof window !== 'undefined' ? window.location.pathname : '/')).replace(
        /\/+$/,
        ''
      ) || '/';
    const isAdminRoute =
      isAdminSubdomainHost() || isLoginSubdomainHost() || isAdminAppPath(pathname);
    const override = !isAdminRoute
      ? seoSettings.penyesuaianHalaman.find((p) => (p.jalurRute.replace(/\/+$/, '') || '/') === pathname)
      : undefined;

    const resolvedSeoTitle = isAdminRoute
      ? 'Shansusdzar - Admin'
      : override?.judulMeta?.trim() || title?.trim() || seoSettings.judulBawaan || businessConfig.namaMerek;

    const resolvedDescription = isAdminRoute
      ? description?.trim() || seoSettings.deskripsiBawaan
      : override?.deskripsiMeta?.trim() || description?.trim() || seoSettings.deskripsiBawaan;

    const resolvedKeywords = keywordsJoined || override?.kataKunciFokus?.trim() || seoSettings.kataKunci;
    const configuredRobots = seoSettings.kebijakanRobots?.trim();
    const resolvedDefaultRobots =
      !configuredRobots || configuredRobots === 'index, follow'
        ? DEFAULT_PUBLIC_ROBOTS
        : configuredRobots;
    const robots = explicitRobots ?? (isAdminRoute ? 'noindex, nofollow' : resolvedDefaultRobots);
    const resolvedImageAlt = imageAlt || resolvedSeoTitle;

    syncDocumentFavicon();
    if (typeof document !== 'undefined' && document.title !== resolvedSeoTitle) {
      document.title = resolvedSeoTitle;
    }

    upsertMeta('name', 'description', resolvedDescription);
    upsertMeta('name', 'robots', robots);
    upsertMeta('itemprop', 'name', resolvedSeoTitle);
    upsertMeta('itemprop', 'description', resolvedDescription);

    upsertMeta('property', 'og:site_name', seoSettings.namaSitusOg || businessConfig.namaMerek);
    upsertMeta('property', 'og:locale', 'id_ID');
    upsertMeta('property', 'og:type', ogType);
    upsertMeta('property', 'og:title', resolvedSeoTitle);
    upsertMeta('property', 'og:description', resolvedDescription);
    upsertMeta('name', 'twitter:card', seoSettings.kartuTwitter || 'summary_large_image');
    upsertMeta('name', 'twitter:title', resolvedSeoTitle);
    upsertMeta('name', 'twitter:description', resolvedDescription);

    if (seoSettings.akunTwitter?.trim()) {
      upsertMeta('name', 'twitter:site', seoSettings.akunTwitter.trim());
    }

    if (resolvedKeywords) {
      upsertMeta('name', 'keywords', resolvedKeywords);
    }

    const googleSiteVerification = seoSettings.verifikasiGoogleSite?.trim();
    if (googleSiteVerification) {
      upsertMeta('name', 'google-site-verification', googleSiteVerification);
    }

    if (ogType === 'article' && !isAdminRoute) {
      if (publishedTime) {
        upsertMeta('property', 'article:published_time', publishedTime);
      } else {
        removeMetas('property', 'article:published_time');
      }
      if (modifiedTime || publishedTime) {
        upsertMeta('property', 'article:modified_time', modifiedTime || publishedTime);
      } else {
        removeMetas('property', 'article:modified_time');
      }
      if (section) {
        upsertMeta('property', 'article:section', section);
      } else {
        removeMetas('property', 'article:section');
      }
      const tagList = tagsJoined ? tagsJoined.split('|').filter(Boolean) : [];
      replaceMultiPropertyMetas('article:tag', tagList);
    } else {
      removeMetas('property', 'article:published_time');
      removeMetas('property', 'article:modified_time');
      removeMetas('property', 'article:section');
      removeMetas('property', 'article:tag');
    }

    if (typeof window !== 'undefined') {
      const originBase = getCanonicalSiteOrigin(seoSettings.urlKanonikalDasar);
      const currentPath = window.location.pathname || '/';
      const canonicalPath = currentPath === '/' ? '/' : currentPath.replace(/\/+$/, '') || '/';
      const currentUrl = `${originBase}${canonicalPath}`;
      upsertMeta('property', 'og:url', currentUrl);
      upsertMeta('name', 'twitter:url', currentUrl);
      upsertCanonicalLink(currentUrl);

      if (ogImage) {
        const resolvedImage = /^(?:https?:\/\/|data:image\/)/i.test(ogImage)
          ? ogImage
          : `${originBase}${ogImage.startsWith('/') ? ogImage : `/${ogImage}`}`;
        upsertMeta('itemprop', 'image', resolvedImage);
        upsertMeta('property', 'og:image', resolvedImage);
        upsertMeta('property', 'og:image:secure_url', resolvedImage);
        upsertMeta('property', 'og:image:alt', resolvedImageAlt);
        upsertMeta('name', 'twitter:image', resolvedImage);
        upsertMeta('name', 'twitter:image:alt', resolvedImageAlt);
      }

      if (!isAdminRoute) {
        let orgScript = document.head.querySelector<HTMLScriptElement>(
          'script[type="application/ld+json"][data-seo-id="global-organization"]'
        );
        if (!orgScript) {
          orgScript = document.createElement('script');
          orgScript.type = 'application/ld+json';
          orgScript.setAttribute('data-seo-id', 'global-organization');
          document.head.appendChild(orgScript);
        }
        const areas = seoSettings.areaLayanan
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const sameAsLinks = [
          businessConfig.mediaSosial?.urlFacebook,
          businessConfig.mediaSosial?.urlInstagram,
          businessConfig.mediaSosial?.urlTiktok,
        ].filter((link): link is string => typeof link === 'string' && /^https?:\/\//i.test(link));

        orgScript.textContent = JSON.stringify({
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': seoSettings.tipeSkema || 'FurnitureStore',
              '@id': `${originBase}/#organization`,
              name: businessConfig.namaMerek,
              alternateName: `${businessConfig.namaMerek} — Interior Design & Building`,
              url: originBase,
              logo: `${originBase}/logo-white.webp`,
              image: `${originBase}/metatag.webp`,
              description: seoSettings.deskripsiBawaan,
              telephone: `+${businessConfig.whatsapp.digitTerstandar || '6281315000234'}`,
              priceRange: seoSettings.kisaranHarga || '$$',
              areaServed: areas,
              ...(sameAsLinks.length > 0 ? { sameAs: sameAsLinks } : {}),
              contactPoint: {
                '@type': 'ContactPoint',
                telephone: `+${businessConfig.whatsapp.digitTerstandar || '6281315000234'}`,
                contactType: 'customer service',
                areaServed: 'ID',
                availableLanguage: ['id', 'en'],
              },
              openingHoursSpecification: [
                {
                  '@type': 'OpeningHoursSpecification',
                  dayOfWeek: [
                    'Monday',
                    'Tuesday',
                    'Wednesday',
                    'Thursday',
                    'Friday',
                    'Saturday',
                    'Sunday',
                  ],
                  opens: '07:00',
                  closes: '20:00',
                },
              ],
              address: {
                '@type': 'PostalAddress',
                streetAddress: `${businessConfig.alamat.jalan}, ${businessConfig.alamat.rtRw}, ${businessConfig.alamat.desa}`,
                addressLocality: businessConfig.alamat.kabupaten,
                addressRegion: 'Jawa Barat',
                postalCode: businessConfig.alamat.kodePos,
                addressCountry: 'ID',
              },
            },
            {
              '@type': 'WebSite',
              '@id': `${originBase}/#website`,
              name: businessConfig.namaMerek,
              url: `${originBase}/`,
              inLanguage: 'id-ID',
              publisher: {
                '@id': `${originBase}/#organization`,
              },
              potentialAction: {
                '@type': 'SearchAction',
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: `${originBase}/pencarian?q={search_term_string}`,
                },
                'query-input': 'required name=search_term_string',
              },
            },
          ],
        });
      }
    }
  }, [
    routerPathname,
    title,
    description,
    ogType,
    ogImage,
    imageAlt,
    keywordsJoined,
    explicitRobots,
    publishedTime,
    modifiedTime,
    section,
    tagsJoined,
    seoSettings,
    businessConfig,
  ]);
}

export function useJsonLdSchema(scriptId: string, schemaData: Record<string, unknown> | null) {
  const serialized = schemaData ? JSON.stringify(schemaData) : '';

  useEffect(() => {
    if (!serialized) return;
    let script = document.head.querySelector<HTMLScriptElement>(
      `script[type="application/ld+json"][data-seo-id="${scriptId}"]`
    );
    if (!script) {
      script = document.createElement('script');
      script.type = 'application/ld+json';
      script.setAttribute('data-seo-id', scriptId);
      document.head.appendChild(script);
    }
    script.textContent = serialized;

    return () => {
      script?.remove();
    };
  }, [scriptId, serialized]);
}

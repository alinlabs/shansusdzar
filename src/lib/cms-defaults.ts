import type {
  AdminAccessPageKey,
  AdminActivityLogItem,
  AdminPageAccessRule,
  AdminUserAccount,
  BerandaContent,
  CustomInteriorPricingConfig,
  FaqItem,
  MaterialSpecItem,
  NewsArticleItem,
  OperationalInfo,
  PortfolioCaseStudy,
  SeoSettingsConfig,
  SiteContentBundle,
  SocialMediaPlanItem,
  TentangContent,
} from '../types/cms';
import { BUSINESS_CONFIG } from './business-config';
import {
  INDICATIVE_ESTIMATE_CONFIG,
  INDICATIVE_WORKSHOP_ESTIMATE_RULES,
} from './custom-pricing';
import { DEFAULT_PAYMENT_SCHEME } from './payment-scheme';
import { ACCESS_PAGE_CATALOG } from './rbac';

export { DEFAULT_PAYMENT_SCHEME };

export const DEFAULT_BERANDA_CONTENT: BerandaContent = {
  labelHero: 'Interior No. #1',
  judulHero: 'Shansus Dzar',
  judulHeroBarisDua: 'Indonesia',
  deskripsiHero: 'Ciptakan Ruang Cerdas',
  deskripsiHeroBarisDua: 'Untuk Hidup Yang Berkualitas',
  mediaHero: {
    sumberVideo: '/hero.webm',
    sumberGambar: '/images/hero-interior-studio.webp',
  },
  labelPortofolio: 'Maha Karya Shansus Dzar',
  judulPortofolio: 'Portofolio Kami',
  labelUnggulan: 'Koleksi Pilihan',
  judulUnggulan: 'Pilihan Furniture & Kabinet',
  labelProses: 'Alur Konsultasi & Pengerjaan',
  judulProses: '6 Alur Layanan Kami',
  deskripsiProses: '',
  labelTestimoni: 'Apa Kata Mereka',
  judulTestimoni: 'Pengalaman Terbaik',
  tahapanProses: [],
};

export const DEFAULT_TENTANG_CONTENT: TentangContent = {
  pengantar:
    'Interior Design & Building dari Purwakarta dengan material utama pilihan serta ukuran yang menyesuaikan ruang Anda.',
  gambarWorkshop: '/images/atelier-studio-craft.webp',
  teksAltWorkshop: 'Workshop Shansus Dzar Indonesia',
  daftarParagraf: [],
  pernyataanVisi:
    'Menjadi workshop furniture dan interior custom terpercaya dengan kejujuran material dan presisi pengerjaan.',
  daftarMisi: [],
  anggotaTim: [],
  sorotanWorkshop: [],
};

export const DEFAULT_PORTFOLIO_PROJECTS: PortfolioCaseStudy[] = [];

export const DEFAULT_MATERIAL_SPECS: MaterialSpecItem[] = [];

export const DEFAULT_FAQS: FaqItem[] = [];

export const DEFAULT_OPERATIONAL_INFO: OperationalInfo = {
  jamOperasional: 'Setiap Hari, 07.00 – 20.00 WIB',
  catatanJadwalSurvei:
    'Survei lapangan selalu tersedia setiap hari, fleksibel menyesuaikan kebutuhan & jadwal Anda.',
  estimasiWaktuProduksi: '10 – 21 hari kerja (tergantung kompleksitas & antrean produksi)',
  ringkasanGaransi: 'Garansi penyetelan hardware & konstruksi pemasangan hingga 6 bulan.',
  areaJangkauanSurvei: [],
};

export const DEFAULT_NEWS_ARTICLES: NewsArticleItem[] = [];

export const ALL_ADMIN_ACCESS_PAGES: AdminAccessPageKey[] = ACCESS_PAGE_CATALOG.map(
  (item) => item.halaman
);

export const OWNER_DEFAULT_ACCESS: AdminPageAccessRule[] = ALL_ADMIN_ACCESS_PAGES.map(
  (halaman) => ({
    halaman,
    krendensial: 'editor',
  })
);

export const DEFAULT_ADMIN_USERS: AdminUserAccount[] = [];

export const DEFAULT_ACTIVITY_LOGS: AdminActivityLogItem[] = [];

export const DEFAULT_SEO_SETTINGS: SeoSettingsConfig = {
  judulBawaan: `${BUSINESS_CONFIG.namaMerek} — Interior Design & Building`,
  deskripsiBawaan: `Interior Design & Building di ${BUSINESS_CONFIG.alamat.kabupaten}. Jelajahi katalog, hitung estimasi awal, dan jadwalkan survei lapangan.`,
  kataKunci:
    'interior purwakarta, furniture custom purwakarta, kitchen set custom, lemari wardrobe custom, workshop interior shansus dzar indonesia',
  urlKanonikalDasar: 'https://shansusdzar.com',
  kebijakanRobots: 'index, follow',
  verifikasiGoogleSite: '',
  namaSitusOg: BUSINESS_CONFIG.namaMerek,
  tipeOg: 'website',
  urlGambarOg: '/metatag.webp',
  kartuTwitter: 'summary_large_image',
  akunTwitter: '@shansusdzar.indonesia',
  tipeSkema: 'FurnitureStore',
  areaLayanan: 'Purwakarta, Karawang, Subang, Bandung, Bekasi, Jabodetabek',
  kisaranHarga: '$$',
  penyesuaianHalaman: [],
};

export const DEFAULT_SOCIAL_PLANS: SocialMediaPlanItem[] = [];

export const DEFAULT_CUSTOM_PRICING_CONFIG: CustomInteriorPricingConfig = {
  hargaCustomTerkonfigurasi: INDICATIVE_ESTIMATE_CONFIG.hargaCustomTerkonfigurasi,
  persentaseDp: INDICATIVE_ESTIMATE_CONFIG.persentaseDp ?? 30,
  rules: structuredClone(INDICATIVE_WORKSHOP_ESTIMATE_RULES),
};

export function createDefaultSiteContentBundle(): SiteContentBundle {
  return {
    schemaVersion: 3,
    updatedAt: '2026-11-20T09:00:00.000Z',
    businessConfig: structuredClone(BUSINESS_CONFIG),
    beranda: structuredClone(DEFAULT_BERANDA_CONTENT),
    tentang: structuredClone(DEFAULT_TENTANG_CONTENT),
    portfolioProjects: [],
    newsArticles: [],
    materials: [],
    faqs: [],
    operationalInfo: structuredClone(DEFAULT_OPERATIONAL_INFO),
    catalogOverride: null,
    colorPalette: [],
    storageTransparency: [],
    seoSettings: structuredClone(DEFAULT_SEO_SETTINGS),
    socialPlans: [],
    customPricing: structuredClone(DEFAULT_CUSTOM_PRICING_CONFIG),
    paymentScheme: structuredClone(DEFAULT_PAYMENT_SCHEME),
  };
}

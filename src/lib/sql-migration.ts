import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { MonthlyVisitArchive } from '../types/analytics';
import type { BusinessBankAccount, BusinessConfig } from '../types/business';
import type {
  AdminUserAccount,
  BerandaContent,
  FaqItem,
  MaterialSpecItem,
  NewsArticleContentBlock,
  NewsArticleItem,
  OperationalInfo,
  PaymentSchemeConfig,
  PortfolioCaseStudy,
  PortfolioDimensionItem,
  PortfolioReviewData,
  ProcessStepData,
  StorageTransparencyItem,
  TeamMemberData,
  TentangContent,
  WorkshopHighlightData,
} from '../types/cms';
import type { ArtisanAgreementDocument } from '../types/documents';
import type {
  ClientEntityType,
  FinancePaymentMethod,
  FinanceTransaction,
  FinanceTransactionCategory,
  FinanceTransactionStatus,
  FinanceTransactionType,
  ProjectDocumentDates,
  ProjectProductAddonItem,
  ProjectProductItem,
  ProjectTechnicalDetails,
  WorkshopProject,
  WorkshopProjectStatus,
} from '../types/finance';
import type {
  ProductCatalogDocument,
  ProductColorOption,
  ProductItem,
  ProductMediaInput,
  ProductPriceMatrix,
} from '../types/product';
import type { ClientWilayahAddress } from './wilayah-indonesia';
import { extractProjectInvoicesFromProjects } from './finance-utils';
import {
  DEFAULT_PAYMENT_SCHEME_NOTE,
  DEFAULT_PAYMENT_SCHEME_TITLE,
  buildPaymentSchemeFromSeedList,
} from './payment-scheme';
import { getProductSlug, parseProductCatalog, slugifyProduct } from './product-catalog';
import { buildSeededAutoDocumentsForProjects } from './project-documents-auto';
import { ACCESS_PAGE_CATALOG } from './rbac';

export interface SeedPaymentStageInput {
  tahap: string;
  persentase: number;
  ketentuan: string;
}

export interface SeedAnalyticsMetaRoute {
  label: string;
  jalur: string;
  variabelWarna: string;
}

export interface SeedDatasetsBundle {
  akun: AdminUserAccount[];
  arsipAnalitik: {
    arsipBulanan: MonthlyVisitArchive[];
    metaRute: Record<string, SeedAnalyticsMetaRoute>;
  };
  artikelBerita: NewsArticleItem[];
  bisnis: {
    profilUsaha: BusinessConfig & { daftarRekeningBank: BusinessBankAccount[] };
    beranda: BerandaContent;
    tentang: TentangContent;
    operasional: OperationalInfo;
  };
  faq: FaqItem[];
  kontrakTukang: ArtisanAgreementDocument[];
  pilihanWarna: {
    versiSkema: number;
    diperbaruiPada: string;
    catatan: string;
    daftarWarna: ProductColorOption[];
  };
  portofolio: PortfolioCaseStudy[];
  produk: ProductCatalogDocument;
  proyek: WorkshopProject[];
  skemaPembayaran: SeedPaymentStageInput[];
  spesifikasiMaterial: MaterialSpecItem[];
  transaksi: FinanceTransaction[];
  transparansiPenyimpanan: StorageTransparencyItem[];
}

function parseJsonColumn<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function loadOfflineSeedDatasetsFromCloudflareSql(): SeedDatasetsBundle {
  const schemaPath = path.resolve(process.cwd(), 'cloudflare/schema.sql');
  const seedPath = path.resolve(process.cwd(), 'cloudflare/seed.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  const seedSql = fs.readFileSync(seedPath, 'utf8');

  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec(schemaSql);
    db.exec(seedSql);

    const akunRows = db
      .prepare('SELECT * FROM pengguna_admin ORDER BY is_owner DESC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const akun: AdminUserAccount[] = akunRows.map((row) => ({
      id: String(row.id),
      nama: String(row.nama),
      email: String(row.email),
      kataSandi:
        String(row.password_hash ?? '') === '__REQUIRE_SCRYPT_PASSWORD_HASH__'
          ? ''
          : String(row.password_hash ?? ''),
      isOwner: Boolean(row.is_owner),
      divisi: String(row.divisi),
      akses: parseJsonColumn(row.akses_json, []),
      loginTerakhir: typeof row.login_terakhir === 'string' ? row.login_terakhir : null,
    }));

    const profilRow = db
      .prepare("SELECT * FROM profil_usaha WHERE id = 'default' LIMIT 1")
      .get() as Record<string, unknown> | undefined;
    const bankRows = db
      .prepare('SELECT * FROM rekening_bank ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const berandaRow = db
      .prepare("SELECT * FROM konten_beranda WHERE id = 'default' LIMIT 1")
      .get() as Record<string, unknown> | undefined;
    const stepRows = db
      .prepare('SELECT * FROM tahapan_proses ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const tentangRow = db
      .prepare("SELECT * FROM konten_tentang WHERE id = 'default' LIMIT 1")
      .get() as Record<string, unknown> | undefined;
    const teamRows = db
      .prepare('SELECT * FROM anggota_tim ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const highlightRows = db
      .prepare('SELECT * FROM sorotan_workshop ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const operationalRow = db
      .prepare("SELECT * FROM info_operasional WHERE id = 'default' LIMIT 1")
      .get() as Record<string, unknown> | undefined;

    const daftarRekeningBank: BusinessBankAccount[] = bankRows.map((b) => ({
      id: String(b.id),
      namaBank: String(b.nama_bank),
      namaLengkapBank: String(b.nama_lengkap_bank),
      kodeBank: String(b.kode_bank ?? ''),
      nomorRekening: String(b.nomor_rekening),
      atasNama: String(b.atas_nama),
      cabang: String(b.cabang ?? ''),
      logoUrl: String(b.logo_url ?? ''),
      aktif: Boolean(b.aktif),
    }));

    const tahapanProses: ProcessStepData[] = stepRows.map((st) => ({
      id: String(st.id),
      nomor: String(st.nomor),
      judul: String(st.judul),
      deskripsi: String(st.deskripsi),
      detail: String(st.detail ?? ''),
      gambar: String(st.gambar ?? ''),
      teksAltGambar: String(st.teks_alt_gambar ?? ''),
    }));

    const anggotaTim: TeamMemberData[] = teamRows.map((tm) => ({
      id: String(tm.id),
      nama: String(tm.nama),
      inisial: String(tm.inisial),
      jabatan: String(tm.jabatan),
      fotoProfil: String(tm.foto_profil ?? ''),
      teksAltFoto: String(tm.teks_alt_foto ?? ''),
    }));

    const sorotanWorkshop: WorkshopHighlightData[] = highlightRows.map((hl) => ({
      id: String(hl.id),
      nilai: String(hl.nilai),
      label: String(hl.label),
      detail: String(hl.detail),
    }));

    const catalogMetaRow = db
      .prepare("SELECT * FROM meta_katalog WHERE id = 'default' LIMIT 1")
      .get() as Record<string, unknown> | undefined;
    const productRows = db
      .prepare('SELECT * FROM produk ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;

    const daftarProduk: ProductItem[] = productRows.map((row) => ({
      id: String(row.id),
      slug: String(row.slug),
      nama: String(row.nama),
      kategori: String(row.kategori),
      deskripsiSingkat: String(row.deskripsi_singkat),
      gambarSampul: String(row.gambar_sampul ?? ''),
      '3d': String(row.model_3d ?? ''),
      media: parseJsonColumn<ProductMediaInput[]>(row.media_json, []),
      pilihanWarna: parseJsonColumn<ProductColorOption[]>(row.pilihan_warna_json, []),
      referensiUkuran: parseJsonColumn<string[]>(row.referensi_ukuran_json, []),
      meterLari: Boolean(row.meter_lari),
      promo: String(row.promo ?? ''),
      customisasi: parseJsonColumn<string[]>(row.customisasi_json, []),
      include: parseJsonColumn<string[]>(row.include_json, []),
      harga: parseJsonColumn<ProductPriceMatrix | undefined>(
        typeof row.harga_json === 'string' ? row.harga_json : null,
        undefined
      ),
    }));

    const portfolioRows = db
      .prepare('SELECT * FROM portofolio_proyek ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const portofolio: PortfolioCaseStudy[] = portfolioRows.map((row) => ({
      id: String(row.id),
      produkId: typeof row.produk_id === 'string' && row.produk_id ? row.produk_id : undefined,
      judul: String(row.judul),
      kategori: String(row.kategori),
      cakupan: String(row.cakupan),
      lokasi: String(row.lokasi),
      tahun: String(row.tahun),
      durasi: String(row.durasi),
      dimensi: parseJsonColumn<PortfolioDimensionItem[]>(row.dimensi_json, []),
      referensiHarga:
        row.referensi_harga !== null && row.referensi_harga !== undefined
          ? Number(row.referensi_harga)
          : null,
      catatanMaterial: String(row.catatan_material),
      catatanFinishing: String(row.catatan_finishing),
      materialDigunakan: parseJsonColumn<string[]>(row.material_digunakan_json, []),
      deskripsi: String(row.deskripsi),
      tantangan: String(row.tantangan),
      solusi: String(row.solusi),
      gambarUtama: String(row.gambar_utama),
      galeriGambar: parseJsonColumn<string[]>(row.galeri_gambar_json, []),
      teksAlt: String(row.teks_alt),
      tampilDiBeranda: Boolean(row.tampil_di_beranda),
      ulasan: parseJsonColumn<PortfolioReviewData | null>(row.ulasan_json, null),
    }));

    const newsRows = db
      .prepare('SELECT * FROM artikel_berita ORDER BY tanggal_terbit DESC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const artikelBerita: NewsArticleItem[] = newsRows.map((row) => ({
      id: String(row.id),
      judul: String(row.judul),
      kategori: String(row.kategori),
      ringkasan: String(row.ringkasan),
      isi: parseJsonColumn<NewsArticleContentBlock[]>(row.isi_json, []),
      gambarSampul: String(row.gambar_sampul),
      teksAltSampul: String(row.teks_alt_sampul),
      tanggalTerbit: String(row.tanggal_terbit),
      judulSeo: String(row.judul_seo),
      deskripsiSeo: String(row.deskripsi_seo),
      kataKunciSeo: parseJsonColumn<string[]>(row.kata_kunci_seo_json, []),
      unggulan: Boolean(row.unggulan),
    }));

    const materialRows = db
      .prepare('SELECT * FROM spesifikasi_material ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const spesifikasiMaterial: MaterialSpecItem[] = materialRows.map((row) => ({
      id: String(row.id),
      nama: String(row.nama),
      kategori: row.kategori === 'finishing' ? 'finishing' : 'papan',
      ketahananLembap: Number(row.ketahanan_lembap),
      peringkatKeawetan: Number(row.peringkat_keawetan),
      keterjangkauan: Number(row.keterjangkauan),
      terbuatDari: String(row.terbuat_dari ?? ''),
      kelebihan: parseJsonColumn<string[]>(row.kelebihan_json, []),
      gambarReferensi: String(row.gambar_referensi ?? ''),
      cocokUntuk: parseJsonColumn<string[]>(row.cocok_untuk_json, []),
      ringkasan: String(row.ringkasan),
      tipsPerawatan: String(row.tips_perawatan),
    }));

    const faqRows = db
      .prepare('SELECT * FROM daftar_faq ORDER BY urutan ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const faq: FaqItem[] = faqRows.map((row) => ({
      id: String(row.id),
      kategori: String(row.kategori),
      pertanyaan: String(row.pertanyaan),
      jawaban: String(row.jawaban),
      urutan: Number(row.urutan),
      terbit: Boolean(row.terbit),
    }));

    const stageRows = db
      .prepare('SELECT * FROM tahap_skema_pembayaran ORDER BY urutan ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const skemaPembayaran: SeedPaymentStageInput[] = stageRows.map((row) => ({
      tahap: String(row.tahap),
      persentase: Number(row.persentase),
      ketentuan: String(row.ketentuan),
    }));

    const colorMetaRow = db
      .prepare("SELECT * FROM meta_palet_warna WHERE id = 'default' LIMIT 1")
      .get() as Record<string, unknown> | undefined;
    const colorRows = db
      .prepare('SELECT * FROM palet_warna ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;

    const storageRows = db
      .prepare('SELECT * FROM transparansi_penyimpanan ORDER BY sort_order ASC')
      .all() as Array<Record<string, unknown>>;
    const transparansiPenyimpanan: StorageTransparencyItem[] = storageRows.map((row) => ({
      namaKunci: String(row.nama_kunci),
      tujuan: String(row.tujuan),
      kategori: String(row.kategori),
      masaSimpan: String(row.masa_simpan),
    }));

    const projectRows = db
      .prepare('SELECT * FROM proyek ORDER BY dibuat_pada DESC')
      .all() as Array<Record<string, unknown>>;
    const projectProductRows = db
      .prepare('SELECT * FROM produk_proyek ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const productsByProject = new Map<string, ProjectProductItem[]>();
    for (const pRow of projectProductRows) {
      const pid = String(pRow.project_id);
      const list = productsByProject.get(pid) ?? [];
      list.push({
        id: String(pRow.product_id ?? pRow.id),
        ...(typeof pRow.nama_produk === 'string' && pRow.nama_produk
          ? { namaProduk: pRow.nama_produk }
          : {}),
        dimensi: String(pRow.dimensi),
        customisasi: String(pRow.customisasi ?? ''),
        material: String(pRow.material ?? ''),
        finishing: String(pRow.finishing ?? ''),
        kodeWarna: String(pRow.kode_warna ?? ''),
        tambahan: parseJsonColumn<ProjectProductAddonItem[]>(pRow.tambahan_json, []),
        spesifikasiMaterial: String(pRow.spesifikasi_material),
        jumlah: Number(pRow.jumlah),
        hargaSatuan: Number(pRow.harga_satuan),
        hargaManual: Boolean(pRow.harga_manual),
      });
      productsByProject.set(pid, list);
    }

    const proyek: WorkshopProject[] = projectRows.map((row) => ({
      id: String(row.id),
      namaProyek: String(row.nama_proyek),
      jenisKlien: (String(row.jenis_klien || 'pribadi') as ClientEntityType),
      namaKlien: String(row.nama_klien),
      penanggungJawabKlien: String(row.penanggung_jawab_klien ?? ''),
      jabatanKlien: String(row.jabatan_klien ?? ''),
      teleponKlien: String(row.telepon_klien),
      alamat: parseJsonColumn<ClientWilayahAddress | undefined>(row.alamat_json, undefined),
      nilaiKontrak: Number(row.nilai_kontrak),
      tanggalMulai: String(row.tanggal_mulai),
      tanggalTargetSelesai: String(row.tanggal_target_selesai),
      status: String(row.status) as WorkshopProjectStatus,
      dibuatPada: String(row.dibuat_pada),
      tanggalDokumen: parseJsonColumn<ProjectDocumentDates | undefined>(
        row.tanggal_dokumen_json,
        undefined
      ),
      detailTeknis: parseJsonColumn<ProjectTechnicalDetails | undefined>(
        row.detail_teknis_json,
        undefined
      ),
      daftarProduk: productsByProject.get(String(row.id)) ?? [],
    }));

    const txRows = db
      .prepare('SELECT * FROM transaksi_keuangan ORDER BY tanggal DESC, id DESC')
      .all() as Array<Record<string, unknown>>;
    const transaksi: FinanceTransaction[] = txRows.map((row) => ({
      id: String(row.id),
      projectId: typeof row.project_id === 'string' && row.project_id ? row.project_id : undefined,
      tanggal: String(row.tanggal),
      jenis: String(row.jenis) as FinanceTransactionType,
      kategori: String(row.kategori) as FinanceTransactionCategory,
      judul: String(row.judul),
      referensiProyek: String(row.referensi_proyek),
      pihakTerkait: String(row.pihak_terkait),
      metodePembayaran: String(row.metode_pembayaran) as FinancePaymentMethod,
      nominal: Number(row.nominal),
      status: String(row.status) as FinanceTransactionStatus,
      catatan: String(row.catatan ?? ''),
      dibuatPada: String(row.dibuat_pada),
    }));

    const contractRows = db
      .prepare('SELECT * FROM kontrak_tukang ORDER BY id DESC')
      .all() as Array<Record<string, unknown>>;
    const kontrakTukang: ArtisanAgreementDocument[] = contractRows.map((row) => ({
      id: String(row.id),
      projectId: typeof row.project_id === 'string' && row.project_id ? row.project_id : undefined,
      nomorKontrak: String(row.nomor_kontrak),
      tanggalKontrak: String(row.tanggal_kontrak ?? ''),
      kotaPenandatanganan: String(row.kota_penandatanganan ?? 'Purwakarta'),
      status: String(row.status) as ArtisanAgreementDocument['status'],
      namaProyek: String(row.nama_proyek),
      namaKlien: String(row.nama_klien ?? ''),
      lokasiProyek: String(row.lokasi_proyek),
      nilaiProyek: Number(row.nilai_proyek),
      persentaseKontrak: Number(row.persentase_kontrak),
      nilaiKontrakTukang: Number(row.nilai_kontrak_tukang),
      perusahaan: String(row.perusahaan),
      namaPemilik: String(row.nama_pemilik),
      jabatanPemilik: String(row.jabatan_pemilik),
      teleponPemilik: String(row.telepon_pemilik),
      alamatWorkshop: String(row.alamat_workshop),
      namaPerwakilanTukang: String(row.nama_perwakilan_tukang),
      jabatanPerwakilanTukang: String(row.jabatan_perwakilan_tukang),
      teleponPerwakilanTukang: String(row.telepon_perwakilan_tukang),
      nomorIdentitasTukang: String(row.nomor_identitas_tukang ?? ''),
      alamatPerwakilanTukang: String(row.alamat_perwakilan_tukang ?? ''),
      tanggalMulai: String(row.tanggal_mulai),
      tanggalTargetSelesai: String(row.tanggal_target_selesai),
      syaratKetentuan: String(row.syarat_ketentuan ?? ''),
      catatanTambahan: String(row.catatan_tambahan ?? ''),
    }));

    const archiveRows = db
      .prepare('SELECT * FROM arsip_bulanan_analitik ORDER BY kode_bulan ASC')
      .all() as Array<Record<string, unknown>>;
    const routeMetaRows = db
      .prepare('SELECT * FROM meta_rute_analitik ORDER BY route_key ASC')
      .all() as Array<Record<string, unknown>>;

    const metaRute: Record<string, SeedAnalyticsMetaRoute> = {};
    for (const r of routeMetaRows) {
      metaRute[String(r.route_key)] = {
        label: String(r.label),
        jalur: String(r.jalur),
        variabelWarna: String(r.variabel_warna),
      };
    }

    return {
      akun,
      arsipAnalitik: {
        arsipBulanan: archiveRows.map((m) => ({
          kodeBulan: String(m.kode_bulan),
          pengunjung: Number(m.pengunjung),
          tayanganHalaman: Number(m.tayangan_halaman),
          minatPesanan: Number(m.minat_pesanan),
        })),
        metaRute,
      },
      artikelBerita,
      bisnis: {
        profilUsaha: {
          namaMerek: String(profilRow?.nama_merek ?? ''),
          drafSlogan: String(profilRow?.draf_slogan ?? ''),
          alamat: parseJsonColumn(profilRow?.alamat_json, {
            jalan: '',
            rtRw: '',
            desa: '',
            kabupaten: '',
            kodePos: '',
            negara: 'Indonesia',
            alamatLengkap: '',
          }),
          whatsapp: parseJsonColumn(profilRow?.whatsapp_json, {
            nomorTampil: '',
            digitTerstandar: '',
            urlDasar: '',
          }),
          mediaSosial: parseJsonColumn(profilRow?.media_sosial_json, {
            urlFacebook: '',
            urlInstagram: '',
            urlTiktok: '',
          }),
          rekeningBank: parseJsonColumn(profilRow?.rekening_utama_json, daftarRekeningBank[0]),
          daftarRekeningBank,
          drafPemilik: parseJsonColumn(profilRow?.draf_pemilik_json, {
            terverifikasi: true,
            namaPemilik: '',
            jabatanPemilik: '',
            kutipanPemilik: '',
            jalurFoto: '',
            teksAltFoto: '',
          }),
        },
        beranda: {
          labelHero: String(berandaRow?.label_hero ?? ''),
          judulHero: String(berandaRow?.judul_hero ?? ''),
          judulHeroBarisDua: String(berandaRow?.judul_hero_baris_dua ?? ''),
          deskripsiHero: String(berandaRow?.deskripsi_hero ?? ''),
          deskripsiHeroBarisDua: String(berandaRow?.deskripsi_hero_baris_dua ?? ''),
          mediaHero: parseJsonColumn(berandaRow?.media_hero_json, {
            sumberVideo: '',
            sumberGambar: '',
          }),
          labelPortofolio: String(berandaRow?.label_portofolio ?? ''),
          judulPortofolio: String(berandaRow?.judul_portofolio ?? ''),
          labelUnggulan: String(berandaRow?.label_unggulan ?? ''),
          judulUnggulan: String(berandaRow?.judul_unggulan ?? ''),
          labelProses: String(berandaRow?.label_proses ?? ''),
          judulProses: String(berandaRow?.judul_proses ?? ''),
          deskripsiProses: String(berandaRow?.deskripsi_proses ?? ''),
          labelTestimoni: String(berandaRow?.label_testimoni ?? ''),
          judulTestimoni: String(berandaRow?.judul_testimoni ?? ''),
          tahapanProses,
        },
        tentang: {
          pengantar: String(tentangRow?.pengantar ?? ''),
          gambarWorkshop: String(tentangRow?.gambar_workshop ?? ''),
          teksAltWorkshop: String(tentangRow?.teks_alt_workshop ?? ''),
          daftarParagraf: parseJsonColumn<string[]>(tentangRow?.daftar_paragraf_json, []),
          pernyataanVisi: String(tentangRow?.pernyataan_visi ?? ''),
          daftarMisi: parseJsonColumn<string[]>(tentangRow?.daftar_misi_json, []),
          anggotaTim,
          sorotanWorkshop,
        },
        operasional: {
          jamOperasional: String(operationalRow?.jam_operasional ?? ''),
          catatanJadwalSurvei: String(operationalRow?.catatan_jadwal_survei ?? ''),
          estimasiWaktuProduksi: String(operationalRow?.estimasi_waktu_produksi ?? ''),
          ringkasanGaransi: String(operationalRow?.ringkasan_garansi ?? ''),
          areaJangkauanSurvei: parseJsonColumn<string[]>(
            operationalRow?.area_jangkauan_survei_json,
            []
          ),
        },
      },
      faq,
      kontrakTukang,
      pilihanWarna: {
        versiSkema: Number(colorMetaRow?.versi_skema ?? 1),
        diperbaruiPada: String(colorMetaRow?.diperbarui_pada ?? ''),
        catatan: String(colorMetaRow?.catatan ?? ''),
        daftarWarna: colorRows.map((c) => ({
          id: String(c.id),
          nama: String(c.nama),
          hex: String(c.hex),
          catatanNuansa: String(c.catatan_nuansa ?? ''),
        })),
      },
      portofolio,
      produk: {
        versiSkema: Number(catalogMetaRow?.versi_skema ?? 6),
        katalogContoh: Boolean(catalogMetaRow?.katalog_contoh),
        catatan: String(catalogMetaRow?.catatan ?? ''),
        diperbaruiPada: String(catalogMetaRow?.diperbarui_pada ?? ''),
        daftarProduk,
      },
      proyek,
      skemaPembayaran,
      spesifikasiMaterial,
      transaksi,
      transparansiPenyimpanan,
    };
  } finally {
    db.close();
  }
}

export const OFFLINE_SEED_DATASETS: SeedDatasetsBundle =
  loadOfflineSeedDatasetsFromCloudflareSql();

export const D1_SCHEMA_VERSION = 1;
export const REDACTED_PASSWORD_HASH_MARKER = '__REQUIRE_SCRYPT_PASSWORD_HASH__';

export type DataAuditSeverity = 'error' | 'warning';

export interface DataAuditIssue {
  severity: DataAuditSeverity;
  dataset: string;
  recordId?: string;
  field?: string;
  message: string;
}

export interface DataReadinessAuditReport {
  schemaVersion: number;
  auditedAt: string;
  readyForSqlMigration: boolean;
  errorCount: number;
  warningCount: number;
  datasetCounts: Record<string, number>;
  assetPathCount: number;
  issues: DataAuditIssue[];
}

export const CLOUDFLARE_D1_SCHEMA_SQL = `-- Cloudflare D1 (SQLite) Relational Schema v${D1_SCHEMA_VERSION}
-- Shansus Dzar Indonesia — Skema Database Bahasa Indonesia (Sinkron JSON & Halaman Admin)

CREATE TABLE IF NOT EXISTS migrasi_skema (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sinkronisasi_versi (
  scope TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profil_usaha (
  id TEXT PRIMARY KEY,
  nama_merek TEXT NOT NULL,
  draf_slogan TEXT NOT NULL,
  alamat_json TEXT NOT NULL,
  whatsapp_json TEXT NOT NULL,
  media_sosial_json TEXT NOT NULL,
  rekening_utama_json TEXT NOT NULL,
  draf_pemilik_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rekening_bank (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES profil_usaha(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nama_bank TEXT NOT NULL,
  nama_lengkap_bank TEXT NOT NULL,
  kode_bank TEXT NOT NULL DEFAULT '',
  nomor_rekening TEXT NOT NULL,
  atas_nama TEXT NOT NULL,
  cabang TEXT NOT NULL DEFAULT '',
  logo_url TEXT NOT NULL DEFAULT '',
  aktif INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS konten_beranda (
  id TEXT PRIMARY KEY,
  label_hero TEXT NOT NULL,
  judul_hero TEXT NOT NULL,
  judul_hero_baris_dua TEXT NOT NULL,
  deskripsi_hero TEXT NOT NULL,
  deskripsi_hero_baris_dua TEXT NOT NULL,
  media_hero_json TEXT NOT NULL,
  label_portofolio TEXT NOT NULL,
  judul_portofolio TEXT NOT NULL,
  label_unggulan TEXT NOT NULL,
  judul_unggulan TEXT NOT NULL,
  label_proses TEXT NOT NULL,
  judul_proses TEXT NOT NULL,
  deskripsi_proses TEXT NOT NULL DEFAULT '',
  label_testimoni TEXT NOT NULL,
  judul_testimoni TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tahapan_proses (
  id TEXT PRIMARY KEY,
  nomor TEXT NOT NULL,
  judul TEXT NOT NULL,
  deskripsi TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  gambar TEXT NOT NULL DEFAULT '',
  teks_alt_gambar TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS konten_tentang (
  id TEXT PRIMARY KEY,
  pengantar TEXT NOT NULL,
  gambar_workshop TEXT NOT NULL DEFAULT '',
  teks_alt_workshop TEXT NOT NULL DEFAULT '',
  daftar_paragraf_json TEXT NOT NULL,
  pernyataan_visi TEXT NOT NULL,
  daftar_misi_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS anggota_tim (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  inisial TEXT NOT NULL,
  jabatan TEXT NOT NULL,
  foto_profil TEXT NOT NULL DEFAULT '',
  teks_alt_foto TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sorotan_workshop (
  id TEXT PRIMARY KEY,
  nilai TEXT NOT NULL,
  label TEXT NOT NULL,
  detail TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS info_operasional (
  id TEXT PRIMARY KEY,
  jam_operasional TEXT NOT NULL,
  catatan_jadwal_survei TEXT NOT NULL,
  estimasi_waktu_produksi TEXT NOT NULL,
  ringkasan_garansi TEXT NOT NULL,
  area_jangkauan_survei_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta_katalog (
  id TEXT PRIMARY KEY,
  versi_skema INTEGER NOT NULL DEFAULT 6,
  katalog_contoh INTEGER NOT NULL DEFAULT 0 CHECK (katalog_contoh IN (0, 1)),
  catatan TEXT NOT NULL DEFAULT '',
  diperbarui_pada TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS produk (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  kategori TEXT NOT NULL,
  deskripsi_singkat TEXT NOT NULL,
  gambar_sampul TEXT NOT NULL DEFAULT '',
  model_3d TEXT NOT NULL DEFAULT '',
  media_json TEXT NOT NULL,
  pilihan_warna_json TEXT NOT NULL DEFAULT '[]',
  referensi_ukuran_json TEXT NOT NULL,
  meter_lari INTEGER NOT NULL DEFAULT 0 CHECK (meter_lari IN (0, 1)),
  promo TEXT NOT NULL DEFAULT '',
  customisasi_json TEXT NOT NULL,
  include_json TEXT NOT NULL,
  harga_json TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS portofolio_proyek (
  id TEXT PRIMARY KEY,
  produk_id TEXT REFERENCES produk(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  slug TEXT NOT NULL UNIQUE,
  judul TEXT NOT NULL,
  kategori TEXT NOT NULL,
  cakupan TEXT NOT NULL,
  lokasi TEXT NOT NULL,
  tahun TEXT NOT NULL,
  durasi TEXT NOT NULL,
  dimensi_json TEXT NOT NULL,
  referensi_harga INTEGER,
  catatan_material TEXT NOT NULL,
  catatan_finishing TEXT NOT NULL,
  material_digunakan_json TEXT NOT NULL,
  deskripsi TEXT NOT NULL,
  tantangan TEXT NOT NULL,
  solusi TEXT NOT NULL,
  gambar_utama TEXT NOT NULL,
  galeri_gambar_json TEXT NOT NULL,
  teks_alt TEXT NOT NULL,
  tampil_di_beranda INTEGER NOT NULL DEFAULT 0 CHECK (tampil_di_beranda IN (0, 1)),
  ulasan_json TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS artikel_berita (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  judul TEXT NOT NULL,
  kategori TEXT NOT NULL,
  ringkasan TEXT NOT NULL,
  isi_json TEXT NOT NULL,
  gambar_sampul TEXT NOT NULL,
  teks_alt_sampul TEXT NOT NULL,
  tanggal_terbit TEXT NOT NULL,
  judul_seo TEXT NOT NULL,
  deskripsi_seo TEXT NOT NULL,
  kata_kunci_seo_json TEXT NOT NULL,
  unggulan INTEGER NOT NULL DEFAULT 0 CHECK (unggulan IN (0, 1)),
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS spesifikasi_material (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  kategori TEXT NOT NULL CHECK (kategori IN ('papan', 'finishing')),
  ketahanan_lembap INTEGER NOT NULL CHECK (ketahanan_lembap BETWEEN 0 AND 100),
  peringkat_keawetan INTEGER NOT NULL CHECK (peringkat_keawetan BETWEEN 0 AND 100),
  keterjangkauan INTEGER NOT NULL CHECK (keterjangkauan BETWEEN 0 AND 100),
  terbuat_dari TEXT NOT NULL DEFAULT '',
  kelebihan_json TEXT NOT NULL DEFAULT '[]',
  gambar_referensi TEXT NOT NULL DEFAULT '',
  cocok_untuk_json TEXT NOT NULL,
  ringkasan TEXT NOT NULL,
  tips_perawatan TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS daftar_faq (
  id TEXT PRIMARY KEY,
  kategori TEXT NOT NULL,
  pertanyaan TEXT NOT NULL,
  jawaban TEXT NOT NULL,
  urutan INTEGER NOT NULL DEFAULT 1,
  terbit INTEGER NOT NULL DEFAULT 1 CHECK (terbit IN (0, 1)),
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS meta_skema_pembayaran (
  id TEXT PRIMARY KEY,
  judul TEXT NOT NULL,
  catatan TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tahap_skema_pembayaran (
  id TEXT PRIMARY KEY,
  urutan INTEGER NOT NULL,
  nama TEXT NOT NULL,
  tahap TEXT NOT NULL,
  persentase REAL NOT NULL CHECK (persentase >= 0 AND persentase <= 100),
  ketentuan TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta_palet_warna (
  id TEXT PRIMARY KEY,
  versi_skema INTEGER NOT NULL DEFAULT 1,
  diperbarui_pada TEXT NOT NULL,
  catatan TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS palet_warna (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  hex TEXT NOT NULL,
  catatan_nuansa TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS transparansi_penyimpanan (
  nama_kunci TEXT PRIMARY KEY,
  tujuan TEXT NOT NULL,
  kategori TEXT NOT NULL,
  masa_simpan TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS proyek (
  id TEXT PRIMARY KEY,
  nama_proyek TEXT NOT NULL,
  jenis_klien TEXT NOT NULL DEFAULT 'pribadi' CHECK (jenis_klien IN ('pribadi', 'perusahaan', 'instansi')),
  nama_klien TEXT NOT NULL,
  penanggung_jawab_klien TEXT NOT NULL DEFAULT '',
  jabatan_klien TEXT NOT NULL DEFAULT '',
  telepon_klien TEXT NOT NULL,
  alamat_json TEXT,
  nilai_kontrak INTEGER NOT NULL CHECK (nilai_kontrak >= 0),
  tanggal_mulai TEXT NOT NULL,
  tanggal_target_selesai TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Perencanaan', 'Produksi', 'Instalasi', 'Selesai')),
  dibuat_pada TEXT NOT NULL,
  tanggal_dokumen_json TEXT,
  detail_teknis_json TEXT,
  skema_pembayaran_json TEXT,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS produk_proyek (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  product_id TEXT REFERENCES produk(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  sort_order INTEGER NOT NULL DEFAULT 0,
  nama_produk TEXT NOT NULL DEFAULT '',
  dimensi TEXT NOT NULL,
  customisasi TEXT NOT NULL DEFAULT '',
  material TEXT NOT NULL DEFAULT '',
  finishing TEXT NOT NULL DEFAULT '',
  kode_warna TEXT NOT NULL DEFAULT '',
  tambahan_json TEXT NOT NULL DEFAULT '[]',
  spesifikasi_material TEXT NOT NULL,
  spesifikasi_manual INTEGER NOT NULL DEFAULT 0 CHECK (spesifikasi_manual IN (0, 1)),
  satuan TEXT NOT NULL DEFAULT '',
  jumlah INTEGER NOT NULL DEFAULT 1 CHECK (jumlah >= 1),
  harga_satuan INTEGER NOT NULL DEFAULT 0 CHECK (harga_satuan >= 0),
  harga_manual INTEGER NOT NULL DEFAULT 0 CHECK (harga_manual IN (0, 1))
);

CREATE TABLE IF NOT EXISTS transaksi_keuangan (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  tanggal TEXT NOT NULL,
  jenis TEXT NOT NULL CHECK (jenis IN ('pemasukan', 'pengeluaran')),
  kategori TEXT NOT NULL,
  judul TEXT NOT NULL,
  referensi_proyek TEXT NOT NULL,
  pihak_terkait TEXT NOT NULL,
  metode_pembayaran TEXT NOT NULL,
  nominal INTEGER NOT NULL CHECK (nominal >= 0),
  status TEXT NOT NULL CHECK (status IN ('Selesai', 'Tertunda')),
  catatan TEXT NOT NULL DEFAULT '',
  dibuat_pada TEXT NOT NULL,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS kontrak_tukang (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_kontrak TEXT NOT NULL UNIQUE,
  tanggal_kontrak TEXT NOT NULL DEFAULT '',
  kota_penandatanganan TEXT NOT NULL DEFAULT 'Purwakarta',
  status TEXT NOT NULL CHECK (status IN ('Draf', 'Ditandatangani', 'Aktif', 'Selesai')),
  nama_proyek TEXT NOT NULL,
  nama_klien TEXT NOT NULL DEFAULT '',
  lokasi_proyek TEXT NOT NULL,
  nilai_proyek INTEGER NOT NULL CHECK (nilai_proyek >= 0),
  persentase_kontrak REAL NOT NULL CHECK (persentase_kontrak >= 0 AND persentase_kontrak <= 100),
  nilai_kontrak_tukang INTEGER NOT NULL CHECK (nilai_kontrak_tukang >= 0),
  perusahaan TEXT NOT NULL,
  nama_pemilik TEXT NOT NULL,
  jabatan_pemilik TEXT NOT NULL,
  telepon_pemilik TEXT NOT NULL,
  alamat_workshop TEXT NOT NULL,
  nama_perwakilan_tukang TEXT NOT NULL,
  jabatan_perwakilan_tukang TEXT NOT NULL,
  telepon_perwakilan_tukang TEXT NOT NULL,
  nomor_identitas_tukang TEXT NOT NULL DEFAULT '',
  alamat_perwakilan_tukang TEXT NOT NULL DEFAULT '',
  tanggal_mulai TEXT NOT NULL,
  tanggal_target_selesai TEXT NOT NULL,
  syarat_ketentuan TEXT NOT NULL DEFAULT '',
  catatan_tambahan TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS trafik_harian_analitik (
  tanggal TEXT PRIMARY KEY,
  pengunjung INTEGER NOT NULL DEFAULT 0,
  tayangan_halaman INTEGER NOT NULL DEFAULT 0,
  aksi_katalog INTEGER NOT NULL DEFAULT 0,
  konfigurasi_custom INTEGER NOT NULL DEFAULT 0,
  minat_pesanan INTEGER NOT NULL DEFAULT 0,
  rute_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS arsip_bulanan_analitik (
  kode_bulan TEXT PRIMARY KEY,
  pengunjung INTEGER NOT NULL DEFAULT 0,
  tayangan_halaman INTEGER NOT NULL DEFAULT 0,
  minat_pesanan INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS meta_rute_analitik (
  route_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  jalur TEXT NOT NULL,
  variabel_warna TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sesi_aktif_analitik (
  session_hash TEXT PRIMARY KEY,
  tanggal_wib TEXT NOT NULL,
  rute_terakhir TEXT NOT NULL,
  pertama_terlihat_ms INTEGER NOT NULL,
  terlihat_terakhir_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pengguna_admin (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  is_owner INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0, 1)),
  divisi TEXT NOT NULL,
  akses_json TEXT NOT NULL,
  login_terakhir TEXT
);

-- Dokumen Operasional Proyek & Keuangan (dibuat/dikelola dari Admin Proyek & Keuangan)
CREATE TABLE IF NOT EXISTS invoice_proyek (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_invoice TEXT NOT NULL UNIQUE,
  nama_proyek TEXT NOT NULL,
  nama_klien TEXT NOT NULL,
  lokasi TEXT NOT NULL,
  nilai_total_kontrak INTEGER NOT NULL CHECK (nilai_total_kontrak >= 0),
  tanggal_jatuh_tempo TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Menunggu DP', 'Berjalan', 'Lunas')),
  catatan TEXT NOT NULL DEFAULT '',
  rincian_item_json TEXT,
  persen_pajak REAL,
  nominal_diskon INTEGER,
  catatan_rekening TEXT,
  skema_pembayaran_json TEXT,
  tanggal_termin_json TEXT,
  nomor_spk_referensi TEXT,
  nomor_bast_referensi TEXT,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS pembayaran_invoice (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES invoice_proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  tanggal TEXT NOT NULL,
  label TEXT NOT NULL,
  nominal INTEGER NOT NULL CHECK (nominal >= 0),
  metode_pembayaran TEXT NOT NULL,
  catatan TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS surat_penawaran (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_penawaran TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS surat_perintah_kerja (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_spk TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS surat_jalan (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_surat_jalan TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS surat_perjanjian_kerja (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_kontrak TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS berita_acara_serah_terima (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_bast TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_produk_kategori ON produk(kategori);
CREATE INDEX IF NOT EXISTS idx_produk_created_by ON produk(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_portofolio_produk_id ON portofolio_proyek(produk_id);
CREATE INDEX IF NOT EXISTS idx_portofolio_beranda ON portofolio_proyek(tampil_di_beranda);
CREATE INDEX IF NOT EXISTS idx_portofolio_created_by ON portofolio_proyek(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_berita_tanggal ON artikel_berita(tanggal_terbit DESC);
CREATE INDEX IF NOT EXISTS idx_berita_created_by ON artikel_berita(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_material_created_by ON spesifikasi_material(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_faq_created_by ON daftar_faq(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_proyek_status ON proyek(status);
CREATE INDEX IF NOT EXISTS idx_proyek_created_by ON proyek(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_produk_proyek_project ON produk_proyek(project_id);
CREATE INDEX IF NOT EXISTS idx_transaksi_project ON transaksi_keuangan(project_id);
CREATE INDEX IF NOT EXISTS idx_transaksi_tanggal ON transaksi_keuangan(tanggal DESC);
CREATE INDEX IF NOT EXISTS idx_transaksi_created_by ON transaksi_keuangan(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_kontrak_tukang_project ON kontrak_tukang(project_id);
CREATE INDEX IF NOT EXISTS idx_kontrak_tukang_created_by ON kontrak_tukang(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_invoice_proyek_project ON invoice_proyek(project_id);
CREATE INDEX IF NOT EXISTS idx_invoice_proyek_created_by ON invoice_proyek(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_pembayaran_invoice_id ON pembayaran_invoice(invoice_id);
CREATE INDEX IF NOT EXISTS idx_surat_penawaran_project ON surat_penawaran(project_id);
CREATE INDEX IF NOT EXISTS idx_surat_penawaran_created_by ON surat_penawaran(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_surat_spk_project ON surat_perintah_kerja(project_id);
CREATE INDEX IF NOT EXISTS idx_surat_spk_created_by ON surat_perintah_kerja(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_surat_jalan_project ON surat_jalan(project_id);
CREATE INDEX IF NOT EXISTS idx_surat_jalan_created_by ON surat_jalan(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_surat_pks_project ON surat_perjanjian_kerja(project_id);
CREATE INDEX IF NOT EXISTS idx_surat_pks_created_by ON surat_perjanjian_kerja(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_bast_project ON berita_acara_serah_terima(project_id);
CREATE INDEX IF NOT EXISTS idx_bast_created_by ON berita_acara_serah_terima(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_produk_lower_id ON produk(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_produk_lower_slug ON produk(LOWER(slug));
CREATE INDEX IF NOT EXISTS idx_portofolio_lower_id ON portofolio_proyek(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_portofolio_lower_slug ON portofolio_proyek(LOWER(slug));
CREATE INDEX IF NOT EXISTS idx_berita_lower_id ON artikel_berita(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_berita_lower_slug ON artikel_berita(LOWER(slug));
CREATE INDEX IF NOT EXISTS idx_material_lower_id ON spesifikasi_material(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_faq_lower_id ON daftar_faq(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_palet_lower_id ON palet_warna(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_tahap_skema_lower_id ON tahap_skema_pembayaran(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_pengguna_admin_lower_email ON pengguna_admin(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_sesi_analitik_tanggal ON sesi_aktif_analitik(tanggal_wib);
CREATE INDEX IF NOT EXISTS idx_sesi_analitik_last_seen ON sesi_aktif_analitik(terlihat_terakhir_ms);
`;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_ACCESS_PAGES = new Set<string>(ACCESS_PAGE_CATALOG.map((item) => item.halaman));
const VALID_ACCESS_LEVELS = new Set<string>(['editor', 'view', 'hide']);

function isValidIsoDate(val: unknown): boolean {
  if (typeof val !== 'string' || !ISO_DATE_RE.test(val)) return false;
  const parsed = new Date(`${val}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime());
}

function isValidAssetRef(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/')) return !trimmed.includes('..');
  return /^https?:\/\/.+/.test(trimmed);
}

function collectLocalAssetPathsFromValue(node: unknown, out: Set<string>): void {
  if (typeof node === 'string') {
    const trimmed = node.trim();
    if (
      trimmed.startsWith('/') &&
      !trimmed.includes('..') &&
      /\.(webp|png|jpe?g|svg|webm|mp4|glb|gltf)$/i.test(trimmed)
    ) {
      out.add(trimmed);
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const entry of node) collectLocalAssetPathsFromValue(entry, out);
    return;
  }
  if (typeof node === 'object' && node !== null) {
    for (const val of Object.values(node as Record<string, unknown>)) {
      collectLocalAssetPathsFromValue(val, out);
    }
  }
}

export function auditJsonDataReadiness(
  datasets: SeedDatasetsBundle = OFFLINE_SEED_DATASETS
): DataReadinessAuditReport {
  const issues: DataAuditIssue[] = [];
  const pushError = (dataset: string, message: string, recordId?: string, field?: string) => {
    issues.push({ severity: 'error', dataset, recordId, field, message });
  };
  const pushWarning = (dataset: string, message: string, recordId?: string, field?: string) => {
    issues.push({ severity: 'warning', dataset, recordId, field, message });
  };

  // 1. Produk
  const catalogRes = parseProductCatalog(datasets.produk);
  const productIds = new Set<string>();
  const productSlugs = new Set<string>();
  if (catalogRes.status !== 'success') {
    pushError('produk.json', catalogRes.message);
  } else {
    for (const p of catalogRes.catalog.daftarProduk) {
      if (productIds.has(p.id)) {
        pushError('produk.json', `Duplikat ID produk "${p.id}".`, p.id, 'id');
      }
      productIds.add(p.id);
      const slug = getProductSlug(p);
      if (productSlugs.has(slug)) {
        pushError('produk.json', `Duplikat slug produk "${slug}".`, p.id, 'nama');
      }
      productSlugs.add(slug);
      if (p.gambarSampul && !isValidAssetRef(p.gambarSampul)) {
        pushError('produk.json', 'Format gambarSampul tidak valid.', p.id, 'gambarSampul');
      }
      if (p['3d'] && !isValidAssetRef(p['3d'])) {
        pushError('produk.json', 'Format path model 3D tidak valid.', p.id, '3d');
      }
    }
  }

  // 2. Portofolio & FK -> produk
  const portfolioIds = new Set<string>();
  const portfolioSlugs = new Set<string>();
  for (const pf of datasets.portofolio) {
    if (!pf.id || portfolioIds.has(pf.id)) {
      pushError('portofolio.json', `ID portofolio hilang atau duplikat: "${pf.id}".`, pf.id, 'id');
    }
    portfolioIds.add(pf.id);
    const pfSlug = slugifyProduct(pf.judul) || pf.id;
    if (portfolioSlugs.has(pfSlug)) {
      pushError('portofolio.json', `Duplikat slug portofolio "${pfSlug}".`, pf.id, 'judul');
    }
    portfolioSlugs.add(pfSlug);
    if (pf.produkId && !productIds.has(pf.produkId)) {
      pushError(
        'portofolio.json',
        `Foreign key produkId "${pf.produkId}" tidak ditemukan pada produk.json.`,
        pf.id,
        'produkId'
      );
    }
    if (!isValidAssetRef(pf.gambarUtama) || !pf.gambarUtama.trim()) {
      pushError('portofolio.json', 'gambarUtama kosong atau tidak valid.', pf.id, 'gambarUtama');
    }
    if (pf.ulasan && (pf.ulasan.penilaian < 1 || pf.ulasan.penilaian > 5)) {
      pushError('portofolio.json', 'Rating ulasan di luar rentang 1..5.', pf.id, 'ulasan.penilaian');
    }
  }

  // 3. Berita & Artikel
  const newsIds = new Set<string>();
  const newsSlugs = new Set<string>();
  for (const item of datasets.artikelBerita) {
    if (!item.id || newsIds.has(item.id)) {
      pushError('artikel-berita.json', `ID artikel hilang atau duplikat: "${item.id}".`, item.id, 'id');
    }
    newsIds.add(item.id);
    const slug = slugifyProduct(item.judul) || item.id;
    if (newsSlugs.has(slug)) {
      pushError('artikel-berita.json', `Duplikat slug artikel "${slug}".`, item.id, 'judul');
    }
    newsSlugs.add(slug);
    if (!isValidIsoDate(item.tanggalTerbit)) {
      pushError(
        'artikel-berita.json',
        `tanggalTerbit bukan format YYYY-MM-DD valid: "${item.tanggalTerbit}".`,
        item.id,
        'tanggalTerbit'
      );
    }
    if (!Array.isArray(item.isi) || item.isi.length === 0) {
      pushError('artikel-berita.json', 'Blok konten isi artikel kosong.', item.id, 'isi');
    }
  }

  // 4. Material Specs
  const materialIds = new Set<string>();
  for (const mat of datasets.spesifikasiMaterial) {
    if (!mat.id || materialIds.has(mat.id)) {
      pushError('spesifikasi-material.json', `ID material duplikat: "${mat.id}".`, mat.id, 'id');
    }
    materialIds.add(mat.id);
    if (mat.kategori !== 'papan' && mat.kategori !== 'finishing') {
      pushError('spesifikasi-material.json', `Kategori tidak valid: "${mat.kategori}".`, mat.id, 'kategori');
    }
  }

  // 5. FAQ
  const faqIds = new Set<string>();
  for (const f of datasets.faq) {
    if (!f.id || faqIds.has(f.id)) {
      pushError('faq.json', `ID FAQ duplikat: "${f.id}".`, f.id, 'id');
    }
    faqIds.add(f.id);
  }

  // 6. Skema Pembayaran
  const stagePercentSum = datasets.skemaPembayaran.reduce((acc, s) => acc + Number(s.persentase || 0), 0);
  if (Math.abs(stagePercentSum - 100) > 0.01) {
    pushError(
      'skema-pembayaran.json',
      `Total persentase termin harus 100% (terukur ${stagePercentSum}%).`,
      undefined,
      'persentase'
    );
  }

  // 7. Warna
  const colorIds = new Set<string>();
  for (const c of datasets.pilihanWarna.daftarWarna) {
    if (!c.id || colorIds.has(c.id)) {
      pushError('pilihan-warna.json', `ID warna duplikat: "${c.id}".`, c.id, 'id');
    }
    colorIds.add(c.id);
    if (!/^#[0-9A-Fa-f]{6}$/.test(c.hex)) {
      pushError('pilihan-warna.json', `Kode hex warna tidak valid: "${c.hex}".`, c.id, 'hex');
    }
  }

  // 8. Bisnis
  const bankIds = new Set<string>();
  for (const b of datasets.bisnis.profilUsaha.daftarRekeningBank) {
    const bankId = typeof b.id === 'string' ? b.id : '';
    if (!bankId || bankIds.has(bankId)) {
      pushError('bisnis.json', `ID rekening bank hilang/duplikat: "${bankId}".`, bankId || undefined, 'daftarRekeningBank');
    } else {
      bankIds.add(bankId);
    }
  }
  const teamIds = new Set<string>();
  for (const m of datasets.bisnis.tentang.anggotaTim) {
    if (!m.id || teamIds.has(m.id)) {
      pushError('bisnis.json', `ID anggota tim duplikat: "${m.id}".`, m.id, 'anggotaTim');
    }
    teamIds.add(m.id);
  }
  const stepIds = new Set<string>();
  for (const st of datasets.bisnis.beranda.tahapanProses) {
    if (!st.id || stepIds.has(st.id)) {
      pushError('bisnis.json', `ID tahapan proses duplikat: "${st.id}".`, st.id, 'tahapanProses');
    }
    stepIds.add(st.id);
  }

  // 9. Proyek & FK -> produk
  const projectIds = new Set<string>();
  for (const pr of datasets.proyek) {
    if (!pr.id || projectIds.has(pr.id)) {
      pushError('proyek.json', `ID proyek hilang/duplikat: "${pr.id}".`, pr.id, 'id');
    }
    projectIds.add(pr.id);
    if (!isValidIsoDate(pr.tanggalMulai) || !isValidIsoDate(pr.tanggalTargetSelesai)) {
      pushError('proyek.json', 'Tanggal proyek harus berformat YYYY-MM-DD valid.', pr.id);
    }
    for (const item of pr.daftarProduk ?? []) {
      if (!productIds.has(item.id)) {
        pushError(
          'proyek.json',
          `Item daftarProduk "${item.id}" tidak ditemukan pada produk.json.`,
          pr.id,
          'daftarProduk'
        );
      }
    }
  }

  // 10. Transaksi & FK -> proyek
  const txIds = new Set<string>();
  for (const tx of datasets.transaksi) {
    if (!tx.id || txIds.has(tx.id)) {
      pushError('transaksi.json', `ID transaksi duplikat: "${tx.id}".`, tx.id, 'id');
    }
    txIds.add(tx.id);
    if (tx.projectId && !projectIds.has(tx.projectId)) {
      pushError(
        'transaksi.json',
        `Foreign key projectId "${tx.projectId}" tidak ditemukan pada proyek.json.`,
        tx.id,
        'projectId'
      );
    }
    if (!isValidIsoDate(tx.tanggal)) {
      pushError('transaksi.json', `Tanggal transaksi tidak valid: "${tx.tanggal}".`, tx.id, 'tanggal');
    }
    if (!Number.isFinite(tx.nominal) || tx.nominal < 0) {
      pushError('transaksi.json', 'Nominal transaksi tidak valid.', tx.id, 'nominal');
    }
  }

  // 11. Kontrak Tukang & FK -> proyek
  const contractIds = new Set<string>();
  const contractNumbers = new Set<string>();
  for (const kc of datasets.kontrakTukang) {
    if (!kc.id || contractIds.has(kc.id)) {
      pushError('kontrak-tukang.json', `ID kontrak tukang duplikat: "${kc.id}".`, kc.id, 'id');
    }
    contractIds.add(kc.id);
    if (!kc.nomorKontrak || contractNumbers.has(kc.nomorKontrak)) {
      pushError('kontrak-tukang.json', `Nomor kontrak duplikat: "${kc.nomorKontrak}".`, kc.id, 'nomorKontrak');
    }
    contractNumbers.add(kc.nomorKontrak);
    if (kc.projectId && !projectIds.has(kc.projectId)) {
      pushError(
        'kontrak-tukang.json',
        `Foreign key projectId "${kc.projectId}" tidak ditemukan pada proyek.json.`,
        kc.id,
        'projectId'
      );
    }
    const expectedFee = Math.round((kc.nilaiProyek * kc.persentaseKontrak) / 100);
    if (kc.nilaiKontrakTukang !== expectedFee) {
      pushError(
        'kontrak-tukang.json',
        `nilaiKontrakTukang (${kc.nilaiKontrakTukang}) tidak sesuai perhitungan ${kc.nilaiProyek} * ${kc.persentaseKontrak}% (${expectedFee}).`,
        kc.id,
        'nilaiKontrakTukang'
      );
    }
    if (kc.tanggalKontrak !== '' && !isValidIsoDate(kc.tanggalKontrak)) {
      pushError(
        'kontrak-tukang.json',
        `tanggalKontrak harus kosong atau YYYY-MM-DD valid: "${kc.tanggalKontrak}".`,
        kc.id,
        'tanggalKontrak'
      );
    }
    if (!isValidIsoDate(kc.tanggalMulai) || !isValidIsoDate(kc.tanggalTargetSelesai)) {
      pushError('kontrak-tukang.json', 'tanggalMulai / tanggalTargetSelesai tidak valid.', kc.id);
    }
  }

  // 12. Akun & keamanan kredensial
  const userIds = new Set<string>();
  const userEmails = new Set<string>();
  let plaintextPasswordCount = 0;
  for (const usr of datasets.akun) {
    if (!usr.id || userIds.has(usr.id)) {
      pushError('akun.json', `ID akun duplikat: "${usr.id}".`, usr.id, 'id');
    }
    userIds.add(usr.id);
    const normalizedEmail = (usr.email ?? '').trim().toLowerCase();
    if (!EMAIL_RE.test(normalizedEmail)) {
      pushError('akun.json', `Format email admin tidak valid: "${usr.email}".`, usr.id, 'email');
    }
    if (userEmails.has(normalizedEmail)) {
      pushError('akun.json', `Email admin duplikat: "${normalizedEmail}".`, usr.id, 'email');
    }
    userEmails.add(normalizedEmail);

    for (const rule of usr.akses ?? []) {
      if (!VALID_ACCESS_PAGES.has(rule.halaman)) {
        pushError('akun.json', `Halaman RBAC tidak dikenal: "${rule.halaman}".`, usr.id, 'akses');
      }
      if (!VALID_ACCESS_LEVELS.has(rule.krendensial)) {
        pushError('akun.json', `Level RBAC tidak dikenal: "${rule.krendensial}".`, usr.id, 'akses');
      }
    }

    if (usr.kataSandi && !usr.kataSandi.startsWith('$scrypt$') && !usr.kataSandi.startsWith('$2')) {
      plaintextPasswordCount += 1;
    }
  }
  if (plaintextPasswordCount > 0) {
    pushWarning(
      'akun.json',
      `${plaintextPasswordCount} akun seed masih memakai kata sandi contoh; generator SQL otomatis menggantinya dengan penanda hash aman dan API publik memblokir aksesnya.`,
      undefined,
      'kataSandi'
    );
  }

  // 13. Transparansi Penyimpanan & Analitik
  const storageKeys = new Set<string>();
  for (const s of datasets.transparansiPenyimpanan) {
    if (!s.namaKunci || storageKeys.has(s.namaKunci)) {
      pushError('transparansi-penyimpanan.json', `Duplikat namaKunci: "${s.namaKunci}".`, s.namaKunci);
    }
    storageKeys.add(s.namaKunci);
  }
  const monthCodes = new Set<string>();
  for (const m of datasets.arsipAnalitik.arsipBulanan) {
    if (!/^\d{4}-\d{2}$/.test(m.kodeBulan) || monthCodes.has(m.kodeBulan)) {
      pushError('arsip-analitik-kunjungan.json', `kodeBulan tidak valid/duplikat: "${m.kodeBulan}".`, m.kodeBulan);
    }
    monthCodes.add(m.kodeBulan);
  }

  const assetPaths = new Set<string>();
  collectLocalAssetPathsFromValue(datasets, assetPaths);

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  return {
    schemaVersion: D1_SCHEMA_VERSION,
    auditedAt: new Date().toISOString(),
    readyForSqlMigration: errorCount === 0,
    errorCount,
    warningCount,
    datasetCounts: {
      products: catalogRes.status === 'success' ? catalogRes.catalog.daftarProduk.length : 0,
      portfolio: datasets.portofolio.length,
      news: datasets.artikelBerita.length,
      materials: datasets.spesifikasiMaterial.length,
      faqs: datasets.faq.length,
      paymentStages: datasets.skemaPembayaran.length,
      colors: datasets.pilihanWarna.daftarWarna.length,
      bankAccounts: datasets.bisnis.profilUsaha.daftarRekeningBank.length,
      teamMembers: datasets.bisnis.tentang.anggotaTim.length,
      workshopHighlights: datasets.bisnis.tentang.sorotanWorkshop.length,
      processSteps: datasets.bisnis.beranda.tahapanProses.length,
      storageItems: datasets.transparansiPenyimpanan.length,
      projects: datasets.proyek.length,
      transactions: datasets.transaksi.length,
      artisanContracts: datasets.kontrakTukang.length,
      analyticsArchive: datasets.arsipAnalitik.arsipBulanan.length,
      adminUsers: datasets.akun.length,
    },
    assetPathCount: assetPaths.size,
    issues,
  };
}

function sqlVal(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'NULL';
    return String(value);
  }
  const str = typeof value === 'string' ? value : JSON.stringify(value);
  return `'${str.replace(/'/g, "''")}'`;
}

function sqlInsert(table: string, columns: readonly string[], values: readonly unknown[]): string {
  return `INSERT OR REPLACE INTO ${table} (${columns.join(', ')}) VALUES (${values.map(sqlVal).join(', ')});`;
}

const DEFAULT_SEED_TIMESTAMP = '2026-11-25T09:00:00.000Z';

function buildAkunInserts(
  datasets: SeedDatasetsBundle,
  hashPasswordFn?: (plain: string, userId: string) => string
): string[] {
  return datasets.akun.map((usr) => {
    const rawPass = usr.kataSandi ?? '';
    const isAlreadyHashed =
      rawPass.startsWith('$pbkdf2$') || rawPass.startsWith('$scrypt$') || rawPass.startsWith('$2');
    const hashed = isAlreadyHashed
      ? rawPass
      : hashPasswordFn
        ? hashPasswordFn(rawPass, usr.id)
        : REDACTED_PASSWORD_HASH_MARKER;
    return sqlInsert(
      'pengguna_admin',
      ['id', 'nama', 'email', 'password_hash', 'is_owner', 'divisi', 'akses_json', 'login_terakhir'],
      [
        usr.id,
        usr.nama,
        usr.email.trim().toLowerCase(),
        hashed,
        Boolean(usr.isOwner),
        usr.divisi,
        JSON.stringify(usr.akses),
        usr.loginTerakhir ?? null,
      ]
    );
  });
}

function buildBisnisInserts(datasets: SeedDatasetsBundle, timestampIso: string): string[] {
  const profil = datasets.bisnis.profilUsaha;
  const beranda = datasets.bisnis.beranda;
  const tentang = datasets.bisnis.tentang;
  const op = datasets.bisnis.operasional;
  return [
    sqlInsert(
      'profil_usaha',
      [
        'id',
        'nama_merek',
        'draf_slogan',
        'alamat_json',
        'whatsapp_json',
        'media_sosial_json',
        'rekening_utama_json',
        'draf_pemilik_json',
        'updated_at',
      ],
      [
        'default',
        profil.namaMerek,
        profil.drafSlogan,
        JSON.stringify(profil.alamat),
        JSON.stringify(profil.whatsapp),
        JSON.stringify(profil.mediaSosial),
        JSON.stringify(profil.rekeningBank),
        JSON.stringify(profil.drafPemilik),
        timestampIso,
      ]
    ),
    ...profil.daftarRekeningBank.map((bank, idx) =>
      sqlInsert(
        'rekening_bank',
        [
          'id',
          'business_id',
          'nama_bank',
          'nama_lengkap_bank',
          'kode_bank',
          'nomor_rekening',
          'atas_nama',
          'cabang',
          'logo_url',
          'aktif',
          'sort_order',
        ],
        [
          bank.id,
          'default',
          bank.namaBank,
          bank.namaLengkapBank,
          bank.kodeBank ?? '',
          bank.nomorRekening,
          bank.atasNama,
          bank.cabang ?? '',
          bank.logoUrl ?? '',
          bank.aktif !== false,
          idx + 1,
        ]
      )
    ),
    sqlInsert(
      'konten_beranda',
      [
        'id',
        'label_hero',
        'judul_hero',
        'judul_hero_baris_dua',
        'deskripsi_hero',
        'deskripsi_hero_baris_dua',
        'media_hero_json',
        'label_portofolio',
        'judul_portofolio',
        'label_unggulan',
        'judul_unggulan',
        'label_proses',
        'judul_proses',
        'deskripsi_proses',
        'label_testimoni',
        'judul_testimoni',
        'updated_at',
      ],
      [
        'default',
        beranda.labelHero,
        beranda.judulHero,
        beranda.judulHeroBarisDua,
        beranda.deskripsiHero,
        beranda.deskripsiHeroBarisDua,
        JSON.stringify(beranda.mediaHero),
        beranda.labelPortofolio,
        beranda.judulPortofolio,
        beranda.labelUnggulan,
        beranda.judulUnggulan,
        beranda.labelProses,
        beranda.judulProses,
        beranda.deskripsiProses ?? '',
        beranda.labelTestimoni,
        beranda.judulTestimoni,
        timestampIso,
      ]
    ),
    ...beranda.tahapanProses.map((step, idx) =>
      sqlInsert(
        'tahapan_proses',
        ['id', 'nomor', 'judul', 'deskripsi', 'detail', 'gambar', 'teks_alt_gambar', 'sort_order'],
        [
          step.id,
          step.nomor,
          step.judul,
          step.deskripsi,
          step.detail ?? '',
          step.gambar ?? '',
          step.teksAltGambar ?? '',
          idx + 1,
        ]
      )
    ),
    sqlInsert(
      'konten_tentang',
      [
        'id',
        'pengantar',
        'gambar_workshop',
        'teks_alt_workshop',
        'daftar_paragraf_json',
        'pernyataan_visi',
        'daftar_misi_json',
        'updated_at',
      ],
      [
        'default',
        tentang.pengantar,
        tentang.gambarWorkshop ?? '',
        tentang.teksAltWorkshop ?? '',
        JSON.stringify(tentang.daftarParagraf),
        tentang.pernyataanVisi,
        JSON.stringify(tentang.daftarMisi),
        timestampIso,
      ]
    ),
    ...tentang.anggotaTim.map((member, idx) =>
      sqlInsert(
        'anggota_tim',
        ['id', 'nama', 'inisial', 'jabatan', 'foto_profil', 'teks_alt_foto', 'sort_order'],
        [
          member.id,
          member.nama,
          member.inisial,
          member.jabatan,
          member.fotoProfil ?? '',
          member.teksAltFoto ?? '',
          idx + 1,
        ]
      )
    ),
    ...tentang.sorotanWorkshop.map((hl, idx) =>
      sqlInsert(
        'sorotan_workshop',
        ['id', 'nilai', 'label', 'detail', 'sort_order'],
        [hl.id, hl.nilai, hl.label, hl.detail, idx + 1]
      )
    ),
    sqlInsert(
      'info_operasional',
      [
        'id',
        'jam_operasional',
        'catatan_jadwal_survei',
        'estimasi_waktu_produksi',
        'ringkasan_garansi',
        'area_jangkauan_survei_json',
        'updated_at',
      ],
      [
        'default',
        op.jamOperasional,
        op.catatanJadwalSurvei,
        op.estimasiWaktuProduksi,
        op.ringkasanGaransi,
        JSON.stringify(op.areaJangkauanSurvei),
        timestampIso,
      ]
    ),
  ];
}

function buildProdukInserts(datasets: SeedDatasetsBundle): string[] {
  const parsedCatalog = parseProductCatalog(datasets.produk);
  const catalogDoc =
    parsedCatalog.status === 'success'
      ? parsedCatalog.catalog
      : {
          versiSkema: 6,
          katalogContoh: false,
          catatan: 'Katalog produk resmi Shansus Dzar Indonesia — Interior Design & Building.',
          diperbaruiPada: '2026-11-25',
          daftarProduk: [],
        };
  return [
    sqlInsert(
      'meta_katalog',
      ['id', 'versi_skema', 'katalog_contoh', 'catatan', 'diperbarui_pada'],
      ['default', catalogDoc.versiSkema, Boolean(catalogDoc.katalogContoh), catalogDoc.catatan, catalogDoc.diperbaruiPada]
    ),
    ...catalogDoc.daftarProduk.map((product, idx) =>
      sqlInsert(
        'produk',
        [
          'id',
          'slug',
          'nama',
          'kategori',
          'deskripsi_singkat',
          'gambar_sampul',
          'model_3d',
          'media_json',
          'pilihan_warna_json',
          'referensi_ukuran_json',
          'meter_lari',
          'promo',
          'customisasi_json',
          'include_json',
          'harga_json',
          'sort_order',
        ],
        [
          product.id,
          getProductSlug(product),
          product.nama,
          product.kategori,
          product.deskripsiSingkat,
          product.gambarSampul ?? '',
          product['3d'] ?? '',
          JSON.stringify(product.media),
          JSON.stringify(product.pilihanWarna ?? []),
          JSON.stringify(product.referensiUkuran),
          product.meterLari === true,
          product.promo ?? '',
          JSON.stringify(product.customisasi),
          JSON.stringify(product.include),
          product.harga ? JSON.stringify(product.harga) : null,
          idx + 1,
        ]
      )
    ),
  ];
}

function buildPortofolioInserts(datasets: SeedDatasetsBundle): string[] {
  return datasets.portofolio.map((pf, idx) =>
    sqlInsert(
      'portofolio_proyek',
      [
        'id',
        'produk_id',
        'slug',
        'judul',
        'kategori',
        'cakupan',
        'lokasi',
        'tahun',
        'durasi',
        'dimensi_json',
        'referensi_harga',
        'catatan_material',
        'catatan_finishing',
        'material_digunakan_json',
        'deskripsi',
        'tantangan',
        'solusi',
        'gambar_utama',
        'galeri_gambar_json',
        'teks_alt',
        'tampil_di_beranda',
        'ulasan_json',
        'sort_order',
      ],
      [
        pf.id,
        pf.produkId ?? null,
        slugifyProduct(pf.judul) || pf.id,
        pf.judul,
        pf.kategori,
        pf.cakupan,
        pf.lokasi,
        pf.tahun,
        pf.durasi,
        JSON.stringify(pf.dimensi),
        pf.referensiHarga ?? null,
        pf.catatanMaterial,
        pf.catatanFinishing,
        JSON.stringify(pf.materialDigunakan),
        pf.deskripsi,
        pf.tantangan,
        pf.solusi,
        pf.gambarUtama,
        JSON.stringify(pf.galeriGambar),
        pf.teksAlt,
        Boolean(pf.tampilDiBeranda),
        pf.ulasan ? JSON.stringify(pf.ulasan) : null,
        idx + 1,
      ]
    )
  );
}

function buildBeritaInserts(datasets: SeedDatasetsBundle): string[] {
  return datasets.artikelBerita.map((news) =>
    sqlInsert(
      'artikel_berita',
      [
        'id',
        'slug',
        'judul',
        'kategori',
        'ringkasan',
        'isi_json',
        'gambar_sampul',
        'teks_alt_sampul',
        'tanggal_terbit',
        'judul_seo',
        'deskripsi_seo',
        'kata_kunci_seo_json',
        'unggulan',
      ],
      [
        news.id,
        slugifyProduct(news.judul) || news.id,
        news.judul,
        news.kategori,
        news.ringkasan,
        JSON.stringify(news.isi),
        news.gambarSampul,
        news.teksAltSampul,
        news.tanggalTerbit,
        news.judulSeo,
        news.deskripsiSeo,
        JSON.stringify(news.kataKunciSeo),
        Boolean(news.unggulan),
      ]
    )
  );
}

function buildMaterialInserts(datasets: SeedDatasetsBundle): string[] {
  return datasets.spesifikasiMaterial.map((mat, idx) =>
    sqlInsert(
      'spesifikasi_material',
      [
        'id',
        'nama',
        'kategori',
        'ketahanan_lembap',
        'peringkat_keawetan',
        'keterjangkauan',
        'terbuat_dari',
        'kelebihan_json',
        'gambar_referensi',
        'cocok_untuk_json',
        'ringkasan',
        'tips_perawatan',
        'sort_order',
      ],
      [
        mat.id,
        mat.nama,
        mat.kategori,
        mat.ketahananLembap,
        mat.peringkatKeawetan,
        mat.keterjangkauan,
        mat.terbuatDari ?? '',
        JSON.stringify(mat.kelebihan ?? []),
        mat.gambarReferensi ?? '',
        JSON.stringify(mat.cocokUntuk),
        mat.ringkasan,
        mat.tipsPerawatan,
        idx + 1,
      ]
    )
  );
}

function buildFaqInserts(datasets: SeedDatasetsBundle): string[] {
  return datasets.faq.map((faq) =>
    sqlInsert(
      'daftar_faq',
      ['id', 'kategori', 'pertanyaan', 'jawaban', 'urutan', 'terbit'],
      [faq.id, faq.kategori, faq.pertanyaan, faq.jawaban, faq.urutan, Boolean(faq.terbit)]
    )
  );
}

function buildSkemaPembayaranInserts(datasets: SeedDatasetsBundle, timestampIso: string): string[] {
  const paymentScheme = buildPaymentSchemeFromSeedList(datasets.skemaPembayaran);
  return [
    sqlInsert(
      'meta_skema_pembayaran',
      ['id', 'judul', 'catatan', 'updated_at'],
      ['default', DEFAULT_PAYMENT_SCHEME_TITLE, DEFAULT_PAYMENT_SCHEME_NOTE, timestampIso]
    ),
    ...datasets.skemaPembayaran.map((stage, idx) => {
      const mapped = paymentScheme.tahapan[idx];
      return sqlInsert(
        'tahap_skema_pembayaran',
        ['id', 'urutan', 'nama', 'tahap', 'persentase', 'ketentuan'],
        [
          mapped?.id ?? `termin-${idx + 1}`,
          mapped?.urutan ?? idx + 1,
          mapped?.nama ?? `Termin ${idx + 1} : ${stage.tahap}`,
          stage.tahap,
          stage.persentase,
          stage.ketentuan,
        ]
      );
    }),
  ];
}

function buildPilihanWarnaInserts(datasets: SeedDatasetsBundle): string[] {
  return [
    sqlInsert(
      'meta_palet_warna',
      ['id', 'versi_skema', 'diperbarui_pada', 'catatan'],
      [
        'default',
        datasets.pilihanWarna.versiSkema,
        datasets.pilihanWarna.diperbaruiPada,
        datasets.pilihanWarna.catatan,
      ]
    ),
    ...datasets.pilihanWarna.daftarWarna.map((color, idx) =>
      sqlInsert(
        'palet_warna',
        ['id', 'nama', 'hex', 'catatan_nuansa', 'sort_order'],
        [color.id, color.nama, color.hex, color.catatanNuansa ?? '', idx + 1]
      )
    ),
  ];
}

function buildTransparansiInserts(datasets: SeedDatasetsBundle): string[] {
  return datasets.transparansiPenyimpanan.map((item, idx) =>
    sqlInsert(
      'transparansi_penyimpanan',
      ['nama_kunci', 'tujuan', 'kategori', 'masa_simpan', 'sort_order'],
      [item.namaKunci, item.tujuan, item.kategori, item.masaSimpan, idx + 1]
    )
  );
}

function buildProyekInserts(datasets: SeedDatasetsBundle): string[] {
  const rows: string[] = [];
  for (const project of datasets.proyek) {
    rows.push(
      sqlInsert(
        'proyek',
        [
          'id',
          'nama_proyek',
          'jenis_klien',
          'nama_klien',
          'penanggung_jawab_klien',
          'jabatan_klien',
          'telepon_klien',
          'alamat_json',
          'nilai_kontrak',
          'tanggal_mulai',
          'tanggal_target_selesai',
          'status',
          'dibuat_pada',
          'tanggal_dokumen_json',
          'detail_teknis_json',
          'skema_pembayaran_json',
        ],
        [
          project.id,
          project.namaProyek,
          project.jenisKlien ?? 'pribadi',
          project.namaKlien,
          (project as { penanggungJawabKlien?: string }).penanggungJawabKlien ?? '',
          (project as { jabatanKlien?: string }).jabatanKlien ?? '',
          project.teleponKlien,
          project.alamat ? JSON.stringify(project.alamat) : null,
          project.nilaiKontrak,
          project.tanggalMulai,
          project.tanggalTargetSelesai,
          project.status,
          project.dibuatPada,
          project.tanggalDokumen ? JSON.stringify(project.tanggalDokumen) : null,
          project.detailTeknis ? JSON.stringify(project.detailTeknis) : null,
          null,
        ]
      )
    );
    (project.daftarProduk ?? []).forEach((item, idx) => {
      rows.push(
        sqlInsert(
          'produk_proyek',
          [
            'id',
            'project_id',
            'product_id',
            'sort_order',
            'nama_produk',
            'dimensi',
            'customisasi',
            'material',
            'finishing',
            'kode_warna',
            'tambahan_json',
            'spesifikasi_material',
            'spesifikasi_manual',
            'satuan',
            'jumlah',
            'harga_satuan',
            'harga_manual',
          ],
          [
            `${project.id}__${idx + 1}__${item.id}`,
            project.id,
            item.id,
            idx + 1,
            '',
            item.dimensi,
            item.customisasi ?? '',
            item.material ?? '',
            item.finishing ?? '',
            item.kodeWarna ?? '',
            JSON.stringify(item.tambahan ?? []),
            item.spesifikasiMaterial,
            false,
            '',
            item.jumlah,
            item.hargaSatuan,
            Boolean((item as { hargaManual?: boolean }).hargaManual),
          ]
        )
      );
    });
  }
  return rows;
}

function buildTransaksiInserts(datasets: SeedDatasetsBundle): string[] {
  return datasets.transaksi.map((tx) =>
    sqlInsert(
      'transaksi_keuangan',
      [
        'id',
        'project_id',
        'tanggal',
        'jenis',
        'kategori',
        'judul',
        'referensi_proyek',
        'pihak_terkait',
        'metode_pembayaran',
        'nominal',
        'status',
        'catatan',
        'dibuat_pada',
      ],
      [
        tx.id,
        tx.projectId ?? null,
        tx.tanggal,
        tx.jenis,
        tx.kategori,
        tx.judul,
        tx.referensiProyek,
        tx.pihakTerkait,
        tx.metodePembayaran,
        tx.nominal,
        tx.status,
        tx.catatan ?? '',
        tx.dibuatPada,
      ]
    )
  );
}

function buildKontrakTukangInserts(datasets: SeedDatasetsBundle): string[] {
  return datasets.kontrakTukang.map((kc) =>
    sqlInsert(
      'kontrak_tukang',
      [
        'id',
        'project_id',
        'nomor_kontrak',
        'tanggal_kontrak',
        'kota_penandatanganan',
        'status',
        'nama_proyek',
        'nama_klien',
        'lokasi_proyek',
        'nilai_proyek',
        'persentase_kontrak',
        'nilai_kontrak_tukang',
        'perusahaan',
        'nama_pemilik',
        'jabatan_pemilik',
        'telepon_pemilik',
        'alamat_workshop',
        'nama_perwakilan_tukang',
        'jabatan_perwakilan_tukang',
        'telepon_perwakilan_tukang',
        'nomor_identitas_tukang',
        'alamat_perwakilan_tukang',
        'tanggal_mulai',
        'tanggal_target_selesai',
        'syarat_ketentuan',
        'catatan_tambahan',
      ],
      [
        kc.id,
        kc.projectId ?? null,
        kc.nomorKontrak,
        kc.tanggalKontrak ?? '',
        kc.kotaPenandatanganan ?? 'Purwakarta',
        kc.status,
        kc.namaProyek,
        kc.namaKlien ?? '',
        kc.lokasiProyek,
        kc.nilaiProyek,
        kc.persentaseKontrak,
        kc.nilaiKontrakTukang,
        kc.perusahaan,
        kc.namaPemilik,
        kc.jabatanPemilik,
        kc.teleponPemilik,
        kc.alamatWorkshop,
        kc.namaPerwakilanTukang,
        kc.jabatanPerwakilanTukang,
        kc.teleponPerwakilanTukang,
        kc.nomorIdentitasTukang ?? '',
        kc.alamatPerwakilanTukang ?? '',
        kc.tanggalMulai,
        kc.tanggalTargetSelesai,
        kc.syaratKetentuan ?? '',
        kc.catatanTambahan ?? '',
      ]
    )
  );
}

function buildAnalitikInserts(datasets: SeedDatasetsBundle): string[] {
  return [
    ...datasets.arsipAnalitik.arsipBulanan.map((month) =>
      sqlInsert(
        'arsip_bulanan_analitik',
        ['kode_bulan', 'pengunjung', 'tayangan_halaman', 'minat_pesanan'],
        [month.kodeBulan, month.pengunjung, month.tayanganHalaman, month.minatPesanan]
      )
    ),
    ...Object.entries(datasets.arsipAnalitik.metaRute).map(([routeKey, meta]) =>
      sqlInsert(
        'meta_rute_analitik',
        ['route_key', 'label', 'jalur', 'variabel_warna'],
        [routeKey, meta.label, meta.jalur, meta.variabelWarna]
      )
    ),
  ];
}

function buildDokumenOperasionalInserts(datasets: SeedDatasetsBundle): string[] {
  const businessConfig = datasets.bisnis.profilUsaha as unknown as BusinessConfig;
  const paymentScheme: PaymentSchemeConfig = buildPaymentSchemeFromSeedList(datasets.skemaPembayaran);
  const projects = datasets.proyek as unknown as WorkshopProject[];
  const transactions = datasets.transaksi as unknown as FinanceTransaction[];
  const invoices = extractProjectInvoicesFromProjects(projects, transactions, paymentScheme);
  const seededDocs = buildSeededAutoDocumentsForProjects(
    projects,
    invoices,
    businessConfig,
    paymentScheme
  );
  const docInserts: string[] = [];
  for (const inv of seededDocs.invoices) {
    docInserts.push(
      sqlInsert(
        'invoice_proyek',
        [
          'id',
          'project_id',
          'nomor_invoice',
          'nama_proyek',
          'nama_klien',
          'lokasi',
          'nilai_total_kontrak',
          'tanggal_jatuh_tempo',
          'status',
          'catatan',
          'rincian_item_json',
          'persen_pajak',
          'nominal_diskon',
          'catatan_rekening',
          'skema_pembayaran_json',
          'tanggal_termin_json',
          'nomor_spk_referensi',
          'nomor_bast_referensi',
        ],
        [
          inv.id,
          inv.projectId ?? null,
          inv.nomorInvoice,
          inv.namaProyek,
          inv.namaKlien,
          inv.lokasi,
          inv.nilaiTotalKontrak,
          inv.tanggalJatuhTempo,
          inv.status,
          inv.catatan ?? '',
          inv.rincianItem ? JSON.stringify(inv.rincianItem) : null,
          inv.persenPajak ?? null,
          inv.nominalDiskon ?? null,
          inv.catatanRekening ?? null,
          inv.skemaPembayaran ? JSON.stringify(inv.skemaPembayaran) : null,
          inv.tanggalTermin ? JSON.stringify(inv.tanggalTermin) : null,
          inv.nomorSpkReferensi ?? null,
          inv.nomorBastReferensi ?? null,
        ]
      )
    );
    for (const pay of inv.riwayatPembayaran ?? []) {
      docInserts.push(
        sqlInsert(
          'pembayaran_invoice',
          ['id', 'invoice_id', 'tanggal', 'label', 'nominal', 'metode_pembayaran', 'catatan'],
          [pay.id, inv.id, pay.tanggal, pay.label, pay.nominal, pay.metodePembayaran, pay.catatan ?? '']
        )
      );
    }
  }
  for (const q of seededDocs.quotations) {
    docInserts.push(
      sqlInsert(
        'surat_penawaran',
        ['id', 'project_id', 'nomor_penawaran', 'payload_json'],
        [q.id, q.projectId ?? null, q.nomorPenawaran, JSON.stringify(q)]
      )
    );
  }
  for (const spk of seededDocs.workOrders) {
    docInserts.push(
      sqlInsert(
        'surat_perintah_kerja',
        ['id', 'project_id', 'nomor_spk', 'payload_json'],
        [spk.id, spk.projectId ?? null, spk.nomorSpk, JSON.stringify(spk)]
      )
    );
  }
  for (const sj of seededDocs.deliveryOrders) {
    docInserts.push(
      sqlInsert(
        'surat_jalan',
        ['id', 'project_id', 'nomor_surat_jalan', 'payload_json'],
        [sj.id, sj.projectId ?? null, sj.nomorSuratJalan, JSON.stringify(sj)]
      )
    );
  }
  for (const pks of seededDocs.agreements) {
    docInserts.push(
      sqlInsert(
        'surat_perjanjian_kerja',
        ['id', 'project_id', 'nomor_kontrak', 'payload_json'],
        [pks.id, pks.projectId ?? null, pks.nomorKontrak, JSON.stringify(pks)]
      )
    );
  }
  for (const bast of seededDocs.handoverCertificates) {
    docInserts.push(
      sqlInsert(
        'berita_acara_serah_terima',
        ['id', 'project_id', 'nomor_bast', 'payload_json'],
        [bast.id, bast.projectId ?? null, bast.nomorBast, JSON.stringify(bast)]
      )
    );
  }
  return docInserts;
}

export function generateD1SeedSql(options?: {
  datasets?: SeedDatasetsBundle;
  wrapInTransaction?: boolean;
  hashPasswordFn?: (plain: string, userId: string) => string;
}): string {
  const datasets = options?.datasets ?? OFFLINE_SEED_DATASETS;
  const lines: string[] = [
    `-- Cloudflare D1 Seed Data v${D1_SCHEMA_VERSION}`,
    `-- Dihasilkan deterministik sesuai modul /cloudflare/sql/*.sql (tanpa modul SEO/Marketing yang belum rilis)`,
  ];

  if (options?.wrapInTransaction) {
    lines.push('BEGIN TRANSACTION;');
  } else {
    lines.push('PRAGMA defer_foreign_keys = ON;');
  }

  lines.push(
    sqlInsert(
      'migrasi_skema',
      ['version', 'name'],
      [D1_SCHEMA_VERSION, 'initial_json_to_d1_seed']
    ),
    ...buildAkunInserts(datasets, options?.hashPasswordFn),
    ...buildBisnisInserts(datasets, DEFAULT_SEED_TIMESTAMP),
    ...buildSkemaPembayaranInserts(datasets, DEFAULT_SEED_TIMESTAMP),
    ...buildPilihanWarnaInserts(datasets),
    ...buildTransparansiInserts(datasets),
    ...buildProdukInserts(datasets),
    ...buildPortofolioInserts(datasets),
    ...buildBeritaInserts(datasets),
    ...buildMaterialInserts(datasets),
    ...buildFaqInserts(datasets),
    ...buildProyekInserts(datasets),
    ...buildTransaksiInserts(datasets),
    ...buildKontrakTukangInserts(datasets),
    ...buildAnalitikInserts(datasets),
    ...buildDokumenOperasionalInserts(datasets)
  );

  if (options?.wrapInTransaction) {
    lines.push('COMMIT;');
  } else {
    lines.push('PRAGMA defer_foreign_keys = OFF;');
  }

  return `${lines.join('\n')}\n`;
}

// Urutan hapus menyeluruh: tabel lama berbahasa Inggris (termasuk SEO & Marketing) + tabel baru berbahasa Indonesia
const LEGACY_ENGLISH_TABLES_DROP_ORDER = [
  'marketing_campaign_logs',
  'marketing_campaigns',
  'marketing_contacts',
  'social_media_plans',
  'custom_pricing_config',
  'seo_settings',
  'site_settings',
  'admin_activity_logs',
  'handover_certificates',
  'agreements',
  'delivery_orders',
  'work_orders',
  'quotations',
  'invoice_payments',
  'invoices',
  'artisan_contracts',
  'finance_transactions',
  'project_products',
  'projects',
  'storage_transparency_items',
  'color_palette',
  'color_palette_meta',
  'payment_scheme_stages',
  'payment_scheme_meta',
  'faqs',
  'material_specs',
  'news_articles',
  'portfolio_projects',
  'products',
  'catalog_meta',
  'operational_info',
  'workshop_highlights',
  'team_members',
  'about_content',
  'process_steps',
  'home_content',
  'bank_accounts',
  'business_profile',
  'analytics_route_meta',
  'analytics_monthly_archive',
  'analytics_daily_traffic',
  'admin_users',
  'schema_migrations',
] as const;

const INDONESIAN_TABLES_DROP_ORDER = [
  'berita_acara_serah_terima',
  'surat_perjanjian_kerja',
  'surat_jalan',
  'surat_perintah_kerja',
  'surat_penawaran',
  'pembayaran_invoice',
  'invoice_proyek',
  'kontrak_tukang',
  'transaksi_keuangan',
  'produk_proyek',
  'proyek',
  'transparansi_penyimpanan',
  'palet_warna',
  'meta_palet_warna',
  'tahap_skema_pembayaran',
  'meta_skema_pembayaran',
  'daftar_faq',
  'spesifikasi_material',
  'artikel_berita',
  'portofolio_proyek',
  'produk',
  'meta_katalog',
  'info_operasional',
  'sorotan_workshop',
  'anggota_tim',
  'konten_tentang',
  'tahapan_proses',
  'konten_beranda',
  'rekening_bank',
  'profil_usaha',
  'meta_rute_analitik',
  'arsip_bulanan_analitik',
  'sesi_aktif_analitik',
  'trafik_harian_analitik',
  'pengguna_admin',
  'sinkronisasi_versi',
  'migrasi_skema',
] as const;

const ALL_TABLES_DROP_ORDER = [
  ...LEGACY_ENGLISH_TABLES_DROP_ORDER,
  ...INDONESIAN_TABLES_DROP_ORDER,
] as const;

function extractCreateStatementsForTables(tables: readonly string[]): {
  ddl: string[];
  indexes: string[];
} {
  const tableSet = new Set(tables);
  const ddl: string[] = [];
  const createBlockRegex = /CREATE TABLE IF NOT EXISTS ([a-z0-9_]+) \(([\s\S]*?)\n\);/g;
  for (const match of CLOUDFLARE_D1_SCHEMA_SQL.matchAll(createBlockRegex)) {
    const tableName = match[1];
    if (tableSet.has(tableName)) {
      ddl.push(`CREATE TABLE ${tableName} (${match[2]}\n);`);
    }
  }

  const indexes: string[] = [];
  const indexRegex = /CREATE INDEX IF NOT EXISTS [a-z0-9_]+ ON ([a-z0-9_]+)\([^;]+\);/g;
  for (const match of CLOUDFLARE_D1_SCHEMA_SQL.matchAll(indexRegex)) {
    const tableName = match[1];
    if (tableSet.has(tableName)) {
      indexes.push(match[0]);
    }
  }

  return { ddl, indexes };
}

function wrapOverwriteSafeSqlModule(params: {
  title: string;
  tables: readonly string[];
  legacyTables?: readonly string[];
  inserts: readonly string[];
}): string {
  const { ddl, indexes } = extractCreateStatementsForTables(params.tables);
  const dropList = [...(params.legacyTables ?? []), ...params.tables];
  const lines: string[] = [
    `-- Cloudflare D1 SQL Module: ${params.title}`,
    `-- Database: data-shansusdzar (aab8b61d-c080-45f4-bc57-ec1b984559b1)`,
    `-- Overwrite-safe: menghapus tabel lama (jika ada) & menindih ulang struktur serta isi secara bersih.`,
    '',
    'PRAGMA defer_foreign_keys = ON;',
    '',
    ...dropList.map((t) => `DROP TABLE IF EXISTS ${t};`),
    '',
    ...ddl,
    '',
    ...indexes,
    ...(indexes.length > 0 ? [''] : []),
    ...params.inserts,
    '',
    'PRAGMA defer_foreign_keys = OFF;',
  ];
  return `${lines.join('\n')}\n`;
}

export function generateOverwriteSafeSchemaSql(): string {
  const cleanDdl = CLOUDFLARE_D1_SCHEMA_SQL.replace(/CREATE TABLE IF NOT EXISTS /g, 'CREATE TABLE ');
  return [
    `-- Cloudflare D1 Full Overwrite-Safe Schema v${D1_SCHEMA_VERSION}`,
    `-- Database: data-shansusdzar (aab8b61d-c080-45f4-bc57-ec1b984559b1)`,
    `-- Jalankan file schema.sql ini pertama kali untuk menghapus tabel lama dan membuat ulang seluruh tabel berbahasa Indonesia.`,
    '',
    'PRAGMA defer_foreign_keys = ON;',
    '',
    ...ALL_TABLES_DROP_ORDER.map((table) => `DROP TABLE IF EXISTS ${table};`),
    '',
    cleanDdl.trim(),
    '',
    sqlInsert(
      'migrasi_skema',
      ['version', 'name'],
      [D1_SCHEMA_VERSION, 'cloudflare_d1_overwrite_safe_schema']
    ),
    '',
    'PRAGMA defer_foreign_keys = OFF;',
    '',
  ].join('\n');
}

export function generateModularD1SqlFiles(options?: {
  datasets?: SeedDatasetsBundle;
  hashPasswordFn?: (plain: string, userId: string) => string;
}): Record<string, string> {
  const datasets = options?.datasets ?? OFFLINE_SEED_DATASETS;

  // 1. schema.sql
  const files: Record<string, string> = {
    'schema.sql': generateOverwriteSafeSchemaSql(),
  };

  // 2. akun.sql
  files['akun.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Akun Admin & RBAC (akun.json)',
    tables: ['pengguna_admin'],
    legacyTables: ['admin_users'],
    inserts: buildAkunInserts(datasets, options?.hashPasswordFn),
  });

  // 3. bisnis.sql
  files['bisnis.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Profil Usaha, Beranda, Tentang, & Operasional (bisnis.json)',
    tables: [
      'rekening_bank',
      'profil_usaha',
      'konten_beranda',
      'tahapan_proses',
      'konten_tentang',
      'anggota_tim',
      'sorotan_workshop',
      'info_operasional',
    ],
    legacyTables: [
      'bank_accounts',
      'business_profile',
      'home_content',
      'process_steps',
      'about_content',
      'team_members',
      'workshop_highlights',
      'operational_info',
    ],
    inserts: buildBisnisInserts(datasets, DEFAULT_SEED_TIMESTAMP),
  });

  // 4. produk.sql
  files['produk.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Katalog Produk & Harga (produk.json)',
    tables: ['meta_katalog', 'produk'],
    legacyTables: ['catalog_meta', 'products'],
    inserts: buildProdukInserts(datasets),
  });

  // 5. portofolio.sql
  files['portofolio.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Portofolio Studi Kasus (portofolio.json)',
    tables: ['portofolio_proyek'],
    legacyTables: ['portfolio_projects'],
    inserts: buildPortofolioInserts(datasets),
  });

  // 6. artikel-berita.sql
  files['artikel-berita.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Artikel & Berita (artikel-berita.json)',
    tables: ['artikel_berita'],
    legacyTables: ['news_articles'],
    inserts: buildBeritaInserts(datasets),
  });

  // 7. spesifikasi-material.sql
  files['spesifikasi-material.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Spesifikasi Material & Finishing (spesifikasi-material.json)',
    tables: ['spesifikasi_material'],
    legacyTables: ['material_specs'],
    inserts: buildMaterialInserts(datasets),
  });

  // 8. faq.sql
  files['faq.sql'] = wrapOverwriteSafeSqlModule({
    title: 'FAQ Publik (faq.json)',
    tables: ['daftar_faq'],
    legacyTables: ['faqs'],
    inserts: buildFaqInserts(datasets),
  });

  // 9. skema-pembayaran.sql
  files['skema-pembayaran.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Skema Pembayaran Termin Proyek (skema-pembayaran.json)',
    tables: ['meta_skema_pembayaran', 'tahap_skema_pembayaran'],
    legacyTables: ['payment_scheme_meta', 'payment_scheme_stages'],
    inserts: buildSkemaPembayaranInserts(datasets, DEFAULT_SEED_TIMESTAMP),
  });

  // 10. pilihan-warna.sql
  files['pilihan-warna.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Palet Pilihan Warna (pilihan-warna.json)',
    tables: ['meta_palet_warna', 'palet_warna'],
    legacyTables: ['color_palette_meta', 'color_palette'],
    inserts: buildPilihanWarnaInserts(datasets),
  });

  // 11. transparansi-penyimpanan.sql
  files['transparansi-penyimpanan.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Transparansi Penyimpanan Browser (transparansi-penyimpanan.json)',
    tables: ['transparansi_penyimpanan'],
    legacyTables: ['storage_transparency_items'],
    inserts: buildTransparansiInserts(datasets),
  });

  // 12. proyek.sql
  files['proyek.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Data Proyek Workshop & Daftar Produk Proyek (proyek.json)',
    tables: ['produk_proyek', 'proyek'],
    legacyTables: ['project_products', 'projects'],
    inserts: buildProyekInserts(datasets),
  });

  // 13. transaksi.sql
  files['transaksi.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Buku Kas & Transaksi Keuangan (transaksi.json)',
    tables: ['transaksi_keuangan'],
    legacyTables: ['finance_transactions'],
    inserts: buildTransaksiInserts(datasets),
  });

  // 14. kontrak-tukang.sql
  files['kontrak-tukang.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Kontrak Borongan Tukang (kontrak-tukang.json)',
    tables: ['kontrak_tukang'],
    legacyTables: ['artisan_contracts'],
    inserts: buildKontrakTukangInserts(datasets),
  });

  // 15. arsip-analitik-kunjungan.sql
  files['arsip-analitik-kunjungan.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Analitik Kunjungan Harian, Arsip Bulanan, & Meta Rute (arsip-analitik-kunjungan.json)',
    tables: ['trafik_harian_analitik', 'arsip_bulanan_analitik', 'meta_rute_analitik', 'sesi_aktif_analitik'],
    legacyTables: ['analytics_daily_traffic', 'analytics_monthly_archive', 'analytics_route_meta'],
    inserts: buildAnalitikInserts(datasets),
  });

  // 16. dokumen-operasional.sql
  files['dokumen-operasional.sql'] = wrapOverwriteSafeSqlModule({
    title: 'Invoice, Penawaran, SPK, Surat Jalan, PKS, & BAST Operasional',
    tables: [
      'pembayaran_invoice',
      'invoice_proyek',
      'surat_penawaran',
      'surat_perintah_kerja',
      'surat_jalan',
      'surat_perjanjian_kerja',
      'berita_acara_serah_terima',
    ],
    legacyTables: [
      'invoice_payments',
      'invoices',
      'quotations',
      'work_orders',
      'delivery_orders',
      'agreements',
      'handover_certificates',
    ],
    inserts: buildDokumenOperasionalInserts(datasets),
  });

  return files;
}


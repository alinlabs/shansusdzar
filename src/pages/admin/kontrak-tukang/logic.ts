import {
  formatArtisanAgreementNumber,
  parseArtisanAgreementSequence,
} from '../../../lib/document-numbering';
import { formatFullWilayahAddress } from '../../../lib/wilayah-indonesia';
import type { BusinessConfig } from '../../../types/business';
import type {
  ArtisanAgreementDocument,
  ArtisanAgreementStatus,
} from '../../../types/documents';
import type { WorkshopProject } from '../../../types/finance';

export const DEFAULT_ARTISAN_CONTRACT_PERCENTAGE = 13;

export const ARTISAN_AGREEMENT_STATUSES: readonly ArtisanAgreementStatus[] = [
  'Draf',
  'Ditandatangani',
  'Aktif',
  'Selesai',
];

export interface ArtisanAgreementValidationResult {
  valid: boolean;
  formError: string | null;
  fieldErrors: Partial<Record<string, string>>;
}

export function computeArtisanContractValue(
  projectValue: number,
  percentage: number
): number {
  const safeProjectValue = Math.max(0, Number.isFinite(projectValue) ? projectValue : 0);
  const safePct = Math.max(0, Number.isFinite(percentage) ? percentage : 0);
  return Math.max(0, Math.round((safeProjectValue * safePct) / 100));
}

export function computeArtisanContractPercentage(
  projectValue: number,
  artisanValue: number
): number {
  const safeProjectValue = Math.max(0, Number.isFinite(projectValue) ? projectValue : 0);
  const safeArtisanValue = Math.max(0, Number.isFinite(artisanValue) ? artisanValue : 0);
  if (safeProjectValue <= 0) {
    return DEFAULT_ARTISAN_CONTRACT_PERCENTAGE;
  }
  return Math.round((safeArtisanValue / safeProjectValue) * 10000) / 100;
}

export function createEmptyArtisanAgreement(
  seq: number,
  businessConfig: BusinessConfig,
  options?: { clientCodeOrSeq?: string | number; date?: string | Date }
): ArtisanAgreementDocument {
  const today = new Date().toISOString().slice(0, 10);
  const target = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);
  const city =
    businessConfig.alamat.kabupaten.replace(/^Kabupaten\s+/i, '').trim() || 'Purwakarta';

  return {
    id: `pks-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    projectId: undefined,
    nomorKontrak: formatArtisanAgreementNumber({
      contractSeq: seq,
      clientCodeOrSeq: options?.clientCodeOrSeq ?? 1,
      date: options?.date ?? today,
    }),
    tanggalKontrak: today,
    kotaPenandatanganan: city,
    status: 'Draf',
    namaProyek: '',
    namaKlien: '',
    lokasiProyek: '',
    nilaiProyek: 0,
    persentaseKontrak: DEFAULT_ARTISAN_CONTRACT_PERCENTAGE,
    nilaiKontrakTukang: 0,
    perusahaan: businessConfig.namaMerek,
    namaPemilik: businessConfig.drafPemilik.namaPemilik,
    jabatanPemilik: businessConfig.drafPemilik.jabatanPemilik,
    teleponPemilik: businessConfig.whatsapp.nomorTampil,
    alamatWorkshop: businessConfig.alamat.alamatLengkap,
    namaPerwakilanTukang: '',
    jabatanPerwakilanTukang: 'Kepala Tukang / Koordinator Produksi',
    teleponPerwakilanTukang: '',
    nomorIdentitasTukang: '',
    alamatPerwakilanTukang: '',
    tanggalMulai: today,
    tanggalTargetSelesai: target,
    syaratKetentuan: '',
    catatanTambahan: '',
  };
}

export function applyProjectToArtisanAgreement(
  draft: ArtisanAgreementDocument,
  project: WorkshopProject,
  businessConfig: BusinessConfig,
  contractSeq?: number
): ArtisanAgreementDocument {
  const city =
    businessConfig.alamat.kabupaten.replace(/^Kabupaten\s+/i, '').trim() || 'Purwakarta';
  const pct =
    Number.isFinite(draft.persentaseKontrak) && draft.persentaseKontrak > 0
      ? draft.persentaseKontrak
      : DEFAULT_ARTISAN_CONTRACT_PERCENTAGE;
  const projectValue = Math.max(0, Math.round(project.nilaiKontrak || 0));
  const lokasiProyek = formatFullWilayahAddress(project.alamat, city);
  const effectiveSeq = contractSeq ?? parseArtisanAgreementSequence(draft.nomorKontrak) ?? 1;

  return {
    ...draft,
    projectId: project.id,
    nomorKontrak: formatArtisanAgreementNumber({
      contractSeq: effectiveSeq,
      clientCodeOrSeq: project.id,
      date: draft.tanggalKontrak || project.tanggalMulai,
    }),
    namaProyek: project.namaProyek,
    namaKlien: project.namaKlien,
    lokasiProyek,
    nilaiProyek: projectValue,
    persentaseKontrak: pct,
    nilaiKontrakTukang: computeArtisanContractValue(projectValue, pct),
    perusahaan: businessConfig.namaMerek,
    namaPemilik: businessConfig.drafPemilik.namaPemilik,
    jabatanPemilik: businessConfig.drafPemilik.jabatanPemilik,
    teleponPemilik: businessConfig.whatsapp.nomorTampil,
    alamatWorkshop: businessConfig.alamat.alamatLengkap,
    kotaPenandatanganan: draft.kotaPenandatanganan || city,
    tanggalMulai: project.tanggalMulai || draft.tanggalMulai,
    tanggalTargetSelesai: project.tanggalTargetSelesai || draft.tanggalTargetSelesai,
  };
}

export function syncArtisanPercentage(
  draft: ArtisanAgreementDocument,
  nextPercentage: number
): ArtisanAgreementDocument {
  const cleanPct = Math.max(
    0,
    Math.min(100, Math.round((Number.isFinite(nextPercentage) ? nextPercentage : 0) * 100) / 100)
  );
  return {
    ...draft,
    persentaseKontrak: cleanPct,
    nilaiKontrakTukang: computeArtisanContractValue(draft.nilaiProyek, cleanPct),
  };
}

export function syncArtisanAmount(
  draft: ArtisanAgreementDocument,
  nextAmount: number
): ArtisanAgreementDocument {
  const cleanAmount = Math.max(0, Math.round(Number.isFinite(nextAmount) ? nextAmount : 0));
  return {
    ...draft,
    nilaiKontrakTukang: cleanAmount,
    persentaseKontrak:
      draft.nilaiProyek > 0
        ? computeArtisanContractPercentage(draft.nilaiProyek, cleanAmount)
        : draft.persentaseKontrak,
  };
}

export function syncArtisanProjectValue(
  draft: ArtisanAgreementDocument,
  nextProjectValue: number
): ArtisanAgreementDocument {
  const cleanProjectValue = Math.max(
    0,
    Math.round(Number.isFinite(nextProjectValue) ? nextProjectValue : 0)
  );
  return {
    ...draft,
    nilaiProyek: cleanProjectValue,
    nilaiKontrakTukang: computeArtisanContractValue(cleanProjectValue, draft.persentaseKontrak),
  };
}

export function validateArtisanAgreementDraft(
  draft: ArtisanAgreementDocument
): ArtisanAgreementValidationResult {
  const fieldErrors: Partial<Record<string, string>> = {};
  if (!draft.nomorKontrak.trim()) {
    fieldErrors.nomorKontrak = 'Nomor Surat Perjanjian Kerja Sama wajib diisi.';
  }
  if (!draft.namaProyek.trim()) {
    fieldErrors.namaProyek = 'Proyek terkait atau nama pekerjaan wajib diisi.';
  }
  if (!draft.namaPerwakilanTukang.trim()) {
    fieldErrors.namaPerwakilanTukang =
      'Nama perwakilan penanggung jawab tukang / produksi wajib diisi.';
  }
  if (!Number.isFinite(draft.persentaseKontrak) || draft.persentaseKontrak <= 0) {
    fieldErrors.persentaseKontrak = 'Persentase kontrak tukang harus lebih dari 0%.';
  }
  if (!Number.isFinite(draft.nilaiKontrakTukang) || draft.nilaiKontrakTukang < 0) {
    fieldErrors.nilaiKontrakTukang = 'Nilai kontrak tukang tidak valid.';
  }

  const keys = Object.keys(fieldErrors);
  return {
    valid: keys.length === 0,
    formError: keys.length > 0 ? fieldErrors[keys[0]] ?? 'Lengkapi data kontrak tukang.' : null,
    fieldErrors,
  };
}

export function normalizeArtisanAgreementPayload(
  draft: ArtisanAgreementDocument,
  businessConfig: BusinessConfig
): ArtisanAgreementDocument {
  const cleanProjectVal = Math.max(0, Math.round(draft.nilaiProyek || 0));
  const cleanPct =
    Math.round(Math.max(0, Number.isFinite(draft.persentaseKontrak) ? draft.persentaseKontrak : DEFAULT_ARTISAN_CONTRACT_PERCENTAGE) * 100) /
    100;
  const cleanArtisanVal = Math.max(0, Math.round(draft.nilaiKontrakTukang || 0));

  return {
    ...draft,
    nomorKontrak: draft.nomorKontrak.trim(),
    tanggalKontrak: draft.tanggalKontrak.trim() || new Date().toISOString().slice(0, 10),
    kotaPenandatanganan:
      draft.kotaPenandatanganan?.trim() ||
      businessConfig.alamat.kabupaten.replace(/^Kabupaten\s+/i, '').trim() ||
      'Purwakarta',
    namaProyek: draft.namaProyek.trim(),
    namaKlien: draft.namaKlien?.trim() || '',
    lokasiProyek: draft.lokasiProyek.trim(),
    nilaiProyek: cleanProjectVal,
    persentaseKontrak: cleanPct,
    nilaiKontrakTukang: cleanArtisanVal,
    perusahaan: draft.perusahaan.trim() || businessConfig.namaMerek,
    namaPemilik: draft.namaPemilik.trim() || businessConfig.drafPemilik.namaPemilik,
    jabatanPemilik: draft.jabatanPemilik.trim() || businessConfig.drafPemilik.jabatanPemilik,
    teleponPemilik: draft.teleponPemilik.trim() || businessConfig.whatsapp.nomorTampil,
    alamatWorkshop: draft.alamatWorkshop.trim() || businessConfig.alamat.alamatLengkap,
    namaPerwakilanTukang: draft.namaPerwakilanTukang.trim(),
    jabatanPerwakilanTukang:
      draft.jabatanPerwakilanTukang.trim() || 'Kepala Tukang / Koordinator Produksi',
    teleponPerwakilanTukang: draft.teleponPerwakilanTukang.trim(),
    nomorIdentitasTukang: draft.nomorIdentitasTukang?.trim() || '',
    alamatPerwakilanTukang: draft.alamatPerwakilanTukang?.trim() || '',
    tanggalMulai: draft.tanggalMulai.trim() || draft.tanggalKontrak,
    tanggalTargetSelesai: draft.tanggalTargetSelesai.trim() || draft.tanggalKontrak,
    syaratKetentuan: draft.syaratKetentuan.trim(),
    catatanTambahan: draft.catatanTambahan?.trim() || '',
  };
}

export function filterArtisanAgreements(
  items: readonly ArtisanAgreementDocument[],
  searchQuery: string,
  statusFilter: 'all' | ArtisanAgreementStatus
): ArtisanAgreementDocument[] {
  const q = searchQuery.trim().toLowerCase();
  return items.filter((item) => {
    if (statusFilter !== 'all' && item.status !== statusFilter) return false;
    if (q) {
      const hay = `${item.nomorKontrak} ${item.namaProyek} ${item.namaKlien ?? ''} ${item.namaPerwakilanTukang} ${item.lokasiProyek} ${item.jabatanPerwakilanTukang}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

interface SeedArtisanPreset {
  projectId: string;
  id: string;
  status: ArtisanAgreementStatus;
  persentaseKontrak: number;
  namaPerwakilanTukang: string;
  jabatanPerwakilanTukang: string;
  teleponPerwakilanTukang: string;
  nomorIdentitasTukang: string;
  alamatPerwakilanTukang: string;
  catatanTambahan: string;
}

const SEED_ARTISAN_PRESETS: readonly SeedArtisanPreset[] = [
  {
    projectId: 'K-003',
    id: 'auto-pks-K-003',
    status: 'Selesai',
    persentaseKontrak: 13,
    namaPerwakilanTukang: 'Wahyu Prasetyo',
    jabatanPerwakilanTukang: 'Kepala Tukang Konstruksi & Perakitan',
    teleponPerwakilanTukang: '0813-2240-1890',
    nomorIdentitasTukang: '3214011805880002',
    alamatPerwakilanTukang: 'Kp. Cibogohilir RT. 012/RW. 005, Kec. Plered, Kab. Purwakarta',
    catatanTambahan:
      'Kontrak borongan standar 13% untuk perakitan kabinet dapur serta instalasi island table modular di Kota Bekasi.',
  },
  {
    projectId: 'K-005',
    id: 'auto-pks-K-005',
    status: 'Aktif',
    persentaseKontrak: 14.5,
    namaPerwakilanTukang: 'Dedi Suryadi',
    jabatanPerwakilanTukang: 'Koordinator Tim Finishing HPL & Instalasi',
    teleponPerwakilanTukang: '0812-8834-5521',
    nomorIdentitasTukang: '3214032409900004',
    alamatPerwakilanTukang: 'Desa Sindangsari, Kec. Plered, Kab. Purwakarta',
    catatanTambahan:
      'Persentase disesuaikan menjadi 14,5% untuk pengerjaan kisi-kisi wall panel vertikal dan pemasangan di area perkantoran Karawang.',
  },
  {
    projectId: 'K-002',
    id: 'auto-pks-K-002',
    status: 'Ditandatangani',
    persentaseKontrak: 13,
    namaPerwakilanTukang: 'Fajar Maulana',
    jabatanPerwakilanTukang: 'Kepala Tim Produksi & Material Workshop',
    teleponPerwakilanTukang: '0815-7102-4498',
    nomorIdentitasTukang: '3214011103870001',
    alamatPerwakilanTukang: 'Kp. Sukamaju, Kec. Purwakarta, Kab. Purwakarta',
    catatanTambahan:
      'Pengerjaan wardrobe pintu geser (sliding) dan credenza floating di Nagri Kidul, Purwakarta sesuai skema 13% nilai proyek.',
  },
];

export function buildSeededArtisanAgreements(
  projects: readonly WorkshopProject[],
  businessConfig: BusinessConfig
): ArtisanAgreementDocument[] {
  const result: ArtisanAgreementDocument[] = [];

  for (let i = 0; i < SEED_ARTISAN_PRESETS.length; i += 1) {
    const preset = SEED_ARTISAN_PRESETS[i];
    const matchedProject = projects.find((item) => item.id === preset.projectId);
    if (!matchedProject) continue;

    const base = createEmptyArtisanAgreement(i + 1, businessConfig, {
      clientCodeOrSeq: matchedProject.id,
      date: matchedProject.tanggalMulai,
    });
    const withDate = {
      ...base,
      id: preset.id,
      tanggalKontrak: matchedProject.tanggalMulai,
      status: preset.status,
      namaPerwakilanTukang: preset.namaPerwakilanTukang,
      jabatanPerwakilanTukang: preset.jabatanPerwakilanTukang,
      teleponPerwakilanTukang: preset.teleponPerwakilanTukang,
      nomorIdentitasTukang: preset.nomorIdentitasTukang,
      alamatPerwakilanTukang: preset.alamatPerwakilanTukang,
      catatanTambahan: preset.catatanTambahan,
    };
    const applied = applyProjectToArtisanAgreement(
      withDate,
      matchedProject,
      businessConfig,
      i + 1
    );
    result.push(syncArtisanPercentage(applied, preset.persentaseKontrak));
  }

  return result;
}


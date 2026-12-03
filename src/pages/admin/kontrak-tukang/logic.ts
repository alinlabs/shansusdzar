import {
  formatArtisanAgreementNumber,
  parseArtisanAgreementSequence,
} from '../../../lib/document-numbering';
import { formatRupiahSigned, formatShortDateId } from '../../../lib/finance-utils';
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

export function resolveProjectScheduleDates(project: WorkshopProject): {
  tanggalMulai: string;
  tanggalTargetSelesai: string;
} {
  const tanggalMulai =
    project.tanggalMulai?.trim() ||
    project.tanggalDokumen?.tanggalSpk?.trim() ||
    project.tanggalDokumen?.tanggalTermin1?.trim() ||
    '';
  const tanggalTargetSelesai =
    project.tanggalTargetSelesai?.trim() ||
    project.tanggalDokumen?.tanggalBast?.trim() ||
    project.tanggalDokumen?.tanggalTermin4?.trim() ||
    project.tanggalDokumen?.tanggalKirim?.trim() ||
    '';
  return {
    tanggalMulai,
    tanggalTargetSelesai,
  };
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

export interface AutoArtisanAgreementProvisions {
  clausesList: string[];
  clausesText: string;
  autoNoteText: string;
}

export function buildAutoArtisanAgreementProvisions(
  docData: Pick<
    ArtisanAgreementDocument,
    | 'namaProyek'
    | 'lokasiProyek'
    | 'nilaiProyek'
    | 'persentaseKontrak'
    | 'nilaiKontrakTukang'
    | 'tanggalMulai'
    | 'tanggalTargetSelesai'
    | 'perusahaan'
  >,
  businessConfig: BusinessConfig
): AutoArtisanAgreementProvisions {
  const company = docData.perusahaan?.trim() || businessConfig.namaMerek;
  const pct = Number.isFinite(docData.persentaseKontrak)
    ? Math.round(docData.persentaseKontrak * 100) / 100
    : DEFAULT_ARTISAN_CONTRACT_PERCENTAGE;
  const pctDisplay = `${pct}%`.replace('.', ',');
  const pctText = `${pct}%`;
  const isDefaultStandardPct = Math.abs(pct - DEFAULT_ARTISAN_CONTRACT_PERCENTAGE) < 0.001;
  const pctSchemeDesc = isDefaultStandardPct
    ? `porsi standar ${pctText} dari nilai proyek`
    : `porsi disesuaikan menjadi ${pctText} (dari acuan standar ${DEFAULT_ARTISAN_CONTRACT_PERCENTAGE}%) terhadap nilai proyek`;

  const startDateLabel = docData.tanggalMulai?.trim()
    ? formatShortDateId(docData.tanggalMulai)
    : '-';
  const targetDateLabel = docData.tanggalTargetSelesai?.trim()
    ? formatShortDateId(docData.tanggalTargetSelesai)
    : '-';

  const clausesList = [
    `1. Lingkup Pekerjaan: PIHAK KEDUA bertindak sebagai perwakilan penanggung jawab tim tukang/produksi untuk melaksanakan fabrikasi, perakitan, finishing, hingga instalasi proyek "${docData.namaProyek || '-'}" di ${docData.lokasiProyek || '-'} sesuai gambar kerja dan standar mutu ${company}.`,
    `2. Nilai Upah Borongan Kerja Sama (${pctText}): Kedua pihak menyepakati ${pctSchemeDesc} (${formatRupiahSigned(docData.nilaiProyek)}), sehingga total nilai kontrak tukang ditetapkan sebesar ${formatRupiahSigned(docData.nilaiKontrakTukang)}.`,
    `3. Pencairan & Progres Kerja: Pembayaran upah borongan sebesar ${formatRupiahSigned(docData.nilaiKontrakTukang)} (${pctDisplay}) dicairkan bertahap sesuai progres aktual produksi workshop, instalasi lapangan, dan pemeriksaan hasil kerja (QC) oleh PIHAK PERTAMA.`,
    `4. Tanggung Jawab Mutu & Perbaikan: PIHAK KEDUA bertanggung jawab penuh atas kerapihan pengerjaan, ketepatan dimensi, keselamatan kerja tim produksi, serta perbaikan apabila ditemukan ketidaksesuaian terhadap gambar kerja.`,
    `5. Jangka Waktu Pelaksanaan: Mengikuti jadwal dokumen proyek, pekerjaan dilaksanakan mulai ${startDateLabel} sampai target selesai ${targetDateLabel}.`,
  ];

  const autoNoteText = isDefaultStandardPct
    ? `Kontrak borongan menerapkan skema standar ${pctDisplay} dari nilai proyek (${formatRupiahSigned(docData.nilaiKontrakTukang)}) untuk pelaksanaan proyek "${docData.namaProyek || '-'}" periode ${startDateLabel} s.d. ${targetDateLabel}.`
    : `Persentase kontrak disesuaikan menjadi ${pctDisplay} dengan nilai kontrak tukang sebesar ${formatRupiahSigned(docData.nilaiKontrakTukang)} untuk pelaksanaan proyek "${docData.namaProyek || '-'}" periode ${startDateLabel} s.d. ${targetDateLabel}.`;

  return {
    clausesList,
    clausesText: clausesList.join('\n'),
    autoNoteText,
  };
}

export function createEmptyArtisanAgreement(
  seq: number,
  businessConfig: BusinessConfig,
  options?: { clientCodeOrSeq?: string | number; date?: string | Date }
): ArtisanAgreementDocument {
  const today = new Date().toISOString().slice(0, 10);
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
    tanggalKontrak: '',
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
    tanggalMulai: '',
    tanggalTargetSelesai: '',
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
  const schedule = resolveProjectScheduleDates(project);
  const numberRefDate =
    project.tanggalDokumen?.tanggalSpk?.trim() ||
    schedule.tanggalMulai ||
    new Date().toISOString().slice(0, 10);

  return {
    ...draft,
    projectId: project.id,
    nomorKontrak: formatArtisanAgreementNumber({
      contractSeq: effectiveSeq,
      clientCodeOrSeq: project.id,
      date: numberRefDate,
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
    tanggalMulai: schedule.tanggalMulai || draft.tanggalMulai,
    tanggalTargetSelesai: schedule.tanggalTargetSelesai || draft.tanggalTargetSelesai,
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
  if (!draft.projectId?.trim()) {
    fieldErrors.projectId = 'Pilih proyek terkait terlebih dahulu.';
  }
  if (!draft.nomorKontrak.trim()) {
    fieldErrors.nomorKontrak = 'Nomor Surat Perjanjian Kerja Sama wajib diisi.';
  }
  if (!draft.namaProyek.trim()) {
    fieldErrors.namaProyek = 'Pilih proyek terkait terlebih dahulu.';
  }
  if (!draft.namaPerwakilanTukang.trim()) {
    fieldErrors.namaPerwakilanTukang =
      'Nama perwakilan penanggung jawab tukang / produksi wajib diisi.';
  }
  if (!Number.isFinite(draft.persentaseKontrak) || draft.persentaseKontrak <= 0) {
    fieldErrors.persentaseKontrak = 'Persentase kontrak tukang harus lebih dari 0%.';
  } else if (draft.persentaseKontrak > 100) {
    fieldErrors.persentaseKontrak = 'Persentase kontrak tukang maksimal 100%.';
  }
  if (!Number.isFinite(draft.nilaiKontrakTukang) || draft.nilaiKontrakTukang < 0) {
    fieldErrors.nilaiKontrakTukang = 'Nilai kontrak tukang tidak valid.';
  }
  if (
    draft.tanggalMulai.trim() &&
    draft.tanggalTargetSelesai.trim() &&
    draft.tanggalTargetSelesai.trim() < draft.tanggalMulai.trim()
  ) {
    fieldErrors.tanggalTargetSelesai =
      'Target selesai tidak boleh lebih awal dari tanggal mulai.';
  }

  const keys = Object.keys(fieldErrors);
  return {
    valid: keys.length === 0,
    formError: keys.length > 0 ? fieldErrors[keys[0]] ?? 'Lengkapi data kontrak tukang.' : null,
    fieldErrors,
  };
}

export function syncArtisanAgreementsForProject(
  agreements: readonly ArtisanAgreementDocument[],
  project: WorkshopProject,
  businessConfig: BusinessConfig
): ArtisanAgreementDocument[] {
  const updated: ArtisanAgreementDocument[] = [];
  for (let i = 0; i < agreements.length; i += 1) {
    const existing = agreements[i];
    if (existing.projectId !== project.id) continue;
    const seq = parseArtisanAgreementSequence(existing.nomorKontrak) ?? i + 1;
    updated.push(applyProjectToArtisanAgreement(existing, project, businessConfig, seq));
  }
  return updated;
}

export function normalizeArtisanAgreementPayload(
  draft: ArtisanAgreementDocument,
  businessConfig: BusinessConfig
): ArtisanAgreementDocument {
  const cleanProjectVal = Math.max(0, Math.round(draft.nilaiProyek || 0));
  const cleanPct =
    Math.round(
      Math.max(
        0,
        Number.isFinite(draft.persentaseKontrak)
          ? draft.persentaseKontrak
          : DEFAULT_ARTISAN_CONTRACT_PERCENTAGE
      ) * 100
    ) / 100;
  const cleanArtisanVal = Math.max(0, Math.round(draft.nilaiKontrakTukang || 0));

  return {
    ...draft,
    nomorKontrak: draft.nomorKontrak.trim(),
    tanggalKontrak: '',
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
    tanggalMulai: draft.tanggalMulai.trim(),
    tanggalTargetSelesai: draft.tanggalTargetSelesai.trim(),
    syaratKetentuan: '',
    catatanTambahan: '',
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

export function normalizeSeededArtisanAgreements(
  seedItems: readonly ArtisanAgreementDocument[],
  businessConfig: BusinessConfig
): ArtisanAgreementDocument[] {
  return seedItems.map((item) => normalizeArtisanAgreementPayload(item, businessConfig));
}

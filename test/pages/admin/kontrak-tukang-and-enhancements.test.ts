import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  BANK_PROVIDER_PRESETS,
  BUSINESS_CONFIG,
  DEFAULT_WORKSHOP_BANK_ACCOUNT,
  DEFAULT_WORKSHOP_BSI_BANK_ACCOUNT,
  formatWorkshopBankAccountsText,
  resolveWorkshopBankAccounts,
} from '../../../src/lib/business-config';
import {
  DEFAULT_PAYMENT_SCHEME,
  evaluateDynamicTerminBillingSchedule,
  resolveProjectPaymentStages,
  syncTerminStageNominal,
  syncTerminStagePercent,
  syncTerminStagesOnContractChange,
} from '../../../src/lib/payment-scheme';
import {
  buildArtisanAgreementDocumentContent,
  buildProposalOfferContent,
  buildWorkOrderDocumentContent,
  downloadArtisanAgreementPdf,
  downloadProposalPdf,
  drawFormalGridTable,
  drawFormalLetterhead,
  drawPlainDocumentHeader,
} from '../../../src/lib/pdf/build-workshop-documents-pdf';
import { formatWorkshopDocumentNumber } from '../../../src/lib/document-numbering';
import {
  ADMIN_SITE_ORIGIN,
  PUBLIC_SITE_ORIGIN,
  resolveAdminPanelHref,
  resolvePublicHomeHref,
} from '../../../src/lib/site-url';
import {
  DEFAULT_ARTISAN_CONTRACT_PERCENTAGE,
  applyProjectToArtisanAgreement,
  buildAutoArtisanAgreementProvisions,
  computeArtisanContractValue,
  createEmptyArtisanAgreement,
  filterArtisanAgreements,
  normalizeArtisanAgreementPayload,
  syncArtisanAgreementsForProject,
  syncArtisanAmount,
  syncArtisanPercentage,
  validateArtisanAgreementDraft,
} from '../../../src/pages/admin/kontrak-tukang/logic';
import {
  applyBankProviderPreset,
  buildNormalizedBusinessConfig,
  createEmptyBusinessBankAccount,
} from '../../../src/pages/admin/tentang/logic';
import { loadSqlSeedFixtures } from '../../helpers/sql-test-fixtures';
import type { WorkshopProject } from '../../../src/types/finance';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

const SAMPLE_PROJECT: WorkshopProject = {
  id: 'K-088',
  namaProyek: 'Kitchen Set & Wardrobe Apartemen',
  jenisKlien: 'pribadi',
  namaKlien: 'Ibu Sinta Maharani',
  teleponKlien: '081299988877',
  alamat: {
    provinsi: { id: '32', name: 'Jawa Barat' },
    kabupaten: { id: '32.14', name: 'Kabupaten Purwakarta' },
    kecamatan: { id: '32.14.01', name: 'Purwakarta' },
    desa: { id: '32.14.01.1001', name: 'Nagri Kidul' },
    detail: 'Jl. Basuki Rahmat No. 18',
  },
  nilaiKontrak: 50000000,
  tanggalMulai: '2026-12-01',
  tanggalTargetSelesai: '2026-12-22',
  status: 'Produksi',
  dibuatPada: '2026-12-01T08:00:00.000Z',
};

test('Kontrak Tukang (PKS) defaults to 13% of linked project value, leaves signing date blank, and auto-generates clauses & notes dynamically from percentage', async () => {
  assert.equal(DEFAULT_ARTISAN_CONTRACT_PERCENTAGE, 13);
  assert.equal(computeArtisanContractValue(50000000, 13), 6500000);

  const empty = createEmptyArtisanAgreement(1, BUSINESS_CONFIG);
  assert.equal(empty.persentaseKontrak, 13);
  assert.equal(empty.tanggalKontrak, '');
  assert.equal(empty.syaratKetentuan, '');
  assert.equal(empty.catatanTambahan, '');
  assert.equal(empty.namaPemilik, BUSINESS_CONFIG.drafPemilik.namaPemilik);
  assert.equal(empty.perusahaan, BUSINESS_CONFIG.namaMerek);
  assert.match(empty.nomorKontrak, /^001\/PKS\/SDI-K\/001\/[IVX]+\/\d{4}$/);

  // Validation rejects unlinked contract without projectId
  const missingProject = validateArtisanAgreementDraft({
    ...empty,
    namaPerwakilanTukang: 'Mang Ujang',
  });
  assert.equal(missingProject.valid, false);
  assert.ok(missingProject.fieldErrors.projectId);

  const linked = applyProjectToArtisanAgreement(empty, SAMPLE_PROJECT, BUSINESS_CONFIG);
  assert.equal(linked.projectId, 'K-088');
  assert.equal(linked.namaKlien, 'Ibu Sinta Maharani');
  assert.equal(linked.nilaiProyek, 50000000);
  assert.equal(linked.persentaseKontrak, 13);
  assert.equal(linked.nilaiKontrakTukang, 6500000);
  assert.equal(linked.tanggalMulai, '2026-12-01');
  assert.equal(linked.tanggalTargetSelesai, '2026-12-22');
  assert.equal(linked.tanggalKontrak, '');
  assert.equal(linked.nomorKontrak, '001/PKS/SDI-K/088/XII/2026');

  // Contract #4 automatically keeps sequence prefix 004 based on existing contract count
  const fourthEmpty = createEmptyArtisanAgreement(4, BUSINESS_CONFIG);
  const fourthLinked = applyProjectToArtisanAgreement(fourthEmpty, SAMPLE_PROJECT, BUSINESS_CONFIG);
  assert.equal(fourthLinked.nomorKontrak, '004/PKS/SDI-K/088/XII/2026');

  // Editable higher (e.g. 16%) and lower (e.g. 10%) updates auto provisions dynamically
  const higher = syncArtisanPercentage(linked, 16);
  assert.equal(higher.persentaseKontrak, 16);
  assert.equal(higher.nilaiKontrakTukang, 8000000);
  const higherProv = buildAutoArtisanAgreementProvisions(higher, BUSINESS_CONFIG);
  assert.match(higherProv.clausesText, /16%/);
  assert.match(higherProv.clausesText, /8\.000\.000/);
  assert.match(higherProv.autoNoteText, /16%/);

  const lower = syncArtisanPercentage(linked, 10);
  assert.equal(lower.persentaseKontrak, 10);
  assert.equal(lower.nilaiKontrakTukang, 5000000);

  // Editing amount directly updates percentage accurately
  const byAmount = syncArtisanAmount(linked, 7500000);
  assert.equal(byAmount.nilaiKontrakTukang, 7500000);
  assert.equal(byAmount.persentaseKontrak, 15);

  // Validation requires 1 artisan representative name
  const missingRep = validateArtisanAgreementDraft(linked);
  assert.equal(missingRep.valid, false);
  assert.ok(missingRep.fieldErrors.namaPerwakilanTukang);

  const completed = normalizeArtisanAgreementPayload(
    {
      ...linked,
      namaPerwakilanTukang: 'Mang Ujang',
      teleponPerwakilanTukang: '081344556677',
      syaratKetentuan: 'manual text ignored',
      catatanTambahan: 'manual note ignored',
    },
    BUSINESS_CONFIG
  );
  assert.equal(completed.tanggalKontrak, '');
  assert.equal(completed.syaratKetentuan, '');
  assert.equal(completed.catatanTambahan, '');
  assert.equal(validateArtisanAgreementDraft(completed).valid, true);

  // Filtering (supports representative name and client name)
  assert.equal(filterArtisanAgreements([completed], 'Ujang', 'all').length, 1);
  assert.equal(filterArtisanAgreements([completed], 'Sinta', 'all').length, 1);
  assert.equal(filterArtisanAgreements([completed], 'Ujang', 'Selesai').length, 0);

  // Formal document content leaves signing date blank for manual entry and auto-generates clauses/note from percentage
  const docContent = buildArtisanAgreementDocumentContent(completed, BUSINESS_CONFIG);
  assert.equal(docContent.partyOneRows[0].value, BUSINESS_CONFIG.drafPemilik.namaPemilik);
  assert.equal(docContent.partyTwoRows[0].value, 'Mang Ujang');
  assert.match(docContent.openingText, /tanggal \.{8,}/);
  assert.match(docContent.signingDateLabel, /^\.{8,}$/);
  assert.match(docContent.clausesText, /13%/);
  assert.match(docContent.clausesText, /6\.500\.000/);
  assert.match(docContent.autoNoteText, /13%/);
  assert.match(docContent.closingText, /Surat Perjanjian Kerja Sama/i);
  const pdfSrc = readProjectFile('src/lib/pdf/build-workshop-documents-pdf.ts');
  const pksFnBlock = pdfSrc.slice(pdfSrc.indexOf('export function downloadArtisanAgreementPdf'));
  assert.ok(pksFnBlock.includes("'SURAT PERJANJIAN KERJA SAMA'"));
  await downloadArtisanAgreementPdf(completed, BUSINESS_CONFIG);
});

test('SQL seed artisan contracts create sequential xxx/PKS/SDI-K/xxx contracts with blank signing date & auto-generated provisions, and form omits manual project/date/ketentuan inputs', async () => {
  const { artisanAgreements, projects } = await loadSqlSeedFixtures();
  assert.ok(Array.isArray(artisanAgreements));
  assert.ok(artisanAgreements.length >= 3);

  const orderedContracts = [...artisanAgreements].sort((a, b) =>
    a.nomorKontrak.localeCompare(b.nomorKontrak)
  );
  const projectIds = new Set(projects.map((p) => p.id));
  const logicSrc = readProjectFile('src/pages/admin/kontrak-tukang/logic.ts');
  assert.equal(logicSrc.includes('SEED_ARTISAN_PRESETS'), false);

  orderedContracts.forEach((contract, idx) => {
    assert.equal(contract.tanggalKontrak, '');
    assert.equal(contract.syaratKetentuan, '');
    assert.equal(contract.catatanTambahan, '');
    assert.equal(validateArtisanAgreementDraft(contract).valid, true);
    assert.ok(contract.projectId);
    assert.ok(projectIds.has(contract.projectId));
    assert.ok((contract.namaKlien ?? '').trim().length > 0);
    assert.ok(contract.namaPerwakilanTukang.trim().length > 0);
    assert.equal(contract.namaPemilik, BUSINESS_CONFIG.drafPemilik.namaPemilik);
    assert.equal(
      contract.nilaiKontrakTukang,
      computeArtisanContractValue(contract.nilaiProyek, contract.persentaseKontrak)
    );
    const expectedSeq = String(idx + 1).padStart(3, '0');
    assert.ok(
      contract.nomorKontrak.startsWith(`${expectedSeq}/PKS/SDI-K/`),
      `Expected contract ${idx + 1} number "${contract.nomorKontrak}" to start with "${expectedSeq}/PKS/SDI-K/"`
    );
  });
  assert.ok(orderedContracts.some((item) => item.persentaseKontrak === 13));
  assert.ok(orderedContracts.some((item) => item.persentaseKontrak !== 13));
  await downloadArtisanAgreementPdf(orderedContracts[0], BUSINESS_CONFIG);

  // Verify form removes nomorKontrak, namaProyek, namaKlien, lokasiProyek, nilaiProyek input, dates, and ketentuan/catatan fields
  const formSrc = readProjectFile('src/pages/admin/kontrak-tukang/form.tsx');
  assert.match(formSrc, /data-testid="kontrak-tukang-project-card"/);
  assert.match(formSrc, /data-testid="kontrak-tukang-auto-provisions-preview"/);
  for (const forbiddenField of [
    "name: 'nomorKontrak'",
    "name: 'namaProyek'",
    "name: 'namaKlien'",
    "name: 'lokasiProyek'",
    "name: 'nilaiProyek'",
    "name: 'tanggalKontrak'",
    "name: 'tanggalMulai'",
    "name: 'tanggalTargetSelesai'",
    "name: 'syaratKetentuan'",
    "name: 'catatanTambahan'",
  ]) {
    assert.equal(
      formSrc.includes(forbiddenField),
      false,
      `Form must not define input field ${forbiddenField}`
    );
  }

  const listSrc = readProjectFile('src/pages/admin/kontrak-tukang/index.tsx');
  assert.match(listSrc, /to=\{resolveAdminRoutePath\(`\/kontrak-tukang\/\$\{doc\.id\}\/edit`\)\}/);
  assert.match(listSrc, /\{clientName && \([\s\S]*?\{clientName\}[\s\S]*?<\/p>\s*\)\}/);
  assert.match(
    listSrc,
    /<h2[\s\S]*?<\/h2>\s*<p[^>]*>\s*\{doc\.namaPerwakilanTukang\}\s*<\/p>/
  );
  assert.match(listSrc, /Tanggal Mulai[\s\S]*?Target Selesai/);
  assert.match(listSrc, /Nilai Proyek[\s\S]*?Persentase[\s\S]*?Nilai Kontrak/);
  assert.equal(listSrc.includes('doc.tanggalKontrak'), false);
  assert.equal(listSrc.includes('s.d.'), false);
  assert.equal(listSrc.includes('Porsi'), false);
  assert.equal(listSrc.includes('doc.nomorKontrak'), false);
  assert.equal(listSrc.includes('Pihak Pertama (Owner)'), false);
  assert.equal(listSrc.includes('namaPemilik'), false);
  assert.equal(listSrc.includes('doc.perusahaan'), false);
  assert.equal(listSrc.includes('Cetak PDF'), false);
  assert.equal(listSrc.includes('Trash2'), false);
  assert.equal(listSrc.includes('Pencil'), false);

  // Validation rejects > 100% percentage and target date before start date
  const overPct = validateArtisanAgreementDraft({
    ...orderedContracts[0],
    persentaseKontrak: 110,
  });
  assert.equal(overPct.valid, false);
  assert.ok(overPct.fieldErrors.persentaseKontrak);

  const invertedDates = validateArtisanAgreementDraft({
    ...orderedContracts[0],
    tanggalMulai: '2026-12-20',
    tanggalTargetSelesai: '2026-12-10',
  });
  assert.equal(invertedDates.valid, false);
  assert.ok(invertedDates.fieldErrors.tanggalTargetSelesai);

  // Syncing a project updates linked artisan contracts while preserving their %, status, and representative
  const updatedProject: WorkshopProject = {
    ...SAMPLE_PROJECT,
    id: orderedContracts[1].projectId!,
    namaProyek: 'Interior Kantor Karawang Revisi',
    nilaiKontrak: 80000000,
    tanggalMulai: '2026-12-05',
    tanggalTargetSelesai: '2026-12-30',
  };
  const syncedContracts = syncArtisanAgreementsForProject(
    orderedContracts,
    updatedProject,
    BUSINESS_CONFIG
  );
  assert.equal(syncedContracts.length, 1);
  assert.equal(syncedContracts[0].namaProyek, 'Interior Kantor Karawang Revisi');
  assert.equal(syncedContracts[0].tanggalMulai, '2026-12-05');
  assert.equal(syncedContracts[0].tanggalTargetSelesai, '2026-12-30');
  assert.equal(syncedContracts[0].persentaseKontrak, orderedContracts[1].persentaseKontrak);
  assert.equal(
    syncedContracts[0].nilaiKontrakTukang,
    computeArtisanContractValue(80000000, orderedContracts[1].persentaseKontrak)
  );
  assert.equal(
    syncedContracts[0].namaPerwakilanTukang,
    orderedContracts[1].namaPerwakilanTukang
  );
});

test('SectionProses places sequence number thinly in top-right corner of image and keeps title-only on left across mobile and desktop', () => {
  const prosesSrc = readProjectFile('src/pages/beranda/section-proses.tsx');
  const leftIdx = prosesSrc.indexOf('{step.judul}');
  const mediaIdx = prosesSrc.indexOf('data-testid="process-card-media"');
  const numberIdx = prosesSrc.indexOf('data-testid="process-card-number"');
  assert.ok(leftIdx > 0 && mediaIdx > leftIdx && numberIdx > mediaIdx);
  const beforeMedia = prosesSrc.slice(0, mediaIdx);
  assert.equal(beforeMedia.includes('{step.nomor}'), false);
  assert.match(prosesSrc, /data-testid="process-card-number"[\s\S]*top-2 right-2[\s\S]*font-normal[\s\S]*\{step\.nomor\}/);
});

test('Proposal Penawaran includes company story, vision/mission, highlights, stages, and benefits; SPK uses no kop and places Klien as Pihak I with concise provisions', async () => {
  const quotation = {
    id: 'quo-prop-1',
    projectId: SAMPLE_PROJECT.id,
    nomorPenawaran: formatWorkshopDocumentNumber('QUO', {
      clientCodeOrSeq: SAMPLE_PROJECT.id,
      date: SAMPLE_PROJECT.tanggalMulai,
    }),
    tanggalPenawaran: SAMPLE_PROJECT.tanggalMulai,
    berlakuHingga: '2026-12-10',
    status: 'Dikirim ke Klien' as const,
    namaProyek: SAMPLE_PROJECT.namaProyek,
    namaKlien: SAMPLE_PROJECT.namaKlien,
    teleponKlien: SAMPLE_PROJECT.teleponKlien,
    alamatLokasi: 'Kab. Purwakarta',
    estimasiDurasiHari: 21,
    daftarItem: [
      {
        id: 'item-1',
        namaItem: 'Kitchen Set Atas & Bawah',
        dimensi: '300 x 60 x 220',
        spesifikasiMaterial: 'Multipleks 18 MM, HPL Taco',
        satuan: 'Unit',
        jumlah: 1,
        hargaSatuan: 50000000,
      },
    ],
    syaratKetentuan: 'Garansi 6 bulan.',
    catatanTambahan: '',
    disusunOleh: BUSINESS_CONFIG.drafPemilik.namaPemilik,
  };

  const proposalContent = buildProposalOfferContent(
    quotation,
    BUSINESS_CONFIG,
    {
      tentang: {
        pengantar: 'Studio interior terpercaya.',
        daftarParagraf: ['Cerita workshop Shansus Dzar Indonesia.'],
        pernyataanVisi: 'Menjadi mitra interior terbaik.',
        daftarMisi: ['Kualitas presisi', 'Transparan biaya'],
      },
      beranda: {
        tahapanProses: [{ id: 'ps-1', nomor: '01', judul: 'Survei', deskripsi: 'Ukur lokasi.' }],
      },
      operationalInfo: {
        ringkasanGaransi: 'Garansi konstruksi 6 bulan penuh.',
      },
    },
    SAMPLE_PROJECT
  );

  assert.equal(proposalContent.proposalNumber, 'PRP/SDI-K/088/XII/2026');
  assert.equal(proposalContent.companyOverview, 'Studio interior terpercaya.');
  assert.deepEqual(proposalContent.companyStory, ['Cerita workshop Shansus Dzar Indonesia.']);
  assert.equal(proposalContent.missions.length, 2);
  assert.equal(proposalContent.processStages.length, 1);
  assert.equal(proposalContent.benefitsSummary.length, 5);
  assert.match(proposalContent.benefitsSummary[4], /Garansi konstruksi 6 bulan penuh/i);

  // Proposal PDF renders cleanly without browser globals
  await downloadProposalPdf(quotation, BUSINESS_CONFIG, DEFAULT_PAYMENT_SCHEME, SAMPLE_PROJECT);

  // Check SPK (Surat Perintah Kerja): Klien = PIHAK I, Owner = PIHAK II, vertical identity, no kop, no letter number (only date), no Pasal clauses
  const pdfSource = readProjectFile('src/lib/pdf/build-workshop-documents-pdf.ts');
  const spkFnBlock = pdfSource.slice(
    pdfSource.indexOf('export function downloadWorkOrderPdf'),
    pdfSource.indexOf('// ============================================================================\n// 2.')
  );
  assert.ok(spkFnBlock.includes('drawPlainDocumentHeader'));
  assert.equal(spkFnBlock.includes('drawFormalLetterhead'), false);
  assert.equal(spkFnBlock.includes('drawTwoColumnMetadata'), false);
  assert.equal(spkFnBlock.includes('spk.nomorSpk'), false);
  assert.equal(spkFnBlock.includes('spk.prioritas'), false);
  assert.ok(spkFnBlock.includes('PIHAK I (PEMBERI PERINTAH KERJA)'));
  assert.ok(spkFnBlock.includes('PIHAK II (PELAKSANA PEKERJAAN)'));

  const plainDraws: string[] = [];
  const plainMockDoc = {
    internal: { pageSize: { getWidth: () => 210, getHeight: () => 297 } },
    setFont: () => {},
    setFontSize: () => {},
    setTextColor: () => {},
    setDrawColor: () => {},
    setLineWidth: () => {},
    line: () => {},
    getTextWidth: (t: string) => t.length * 2,
    text: (val: string | string[]) => {
      plainDraws.push(Array.isArray(val) ? val.join(' ') : val);
    },
  };
  drawPlainDocumentHeader(
    plainMockDoc as never,
    'SURAT PERINTAH KERJA (SPK)',
    undefined,
    'Tanggal: 1 Des 2026'
  );
  assert.ok(plainDraws.includes('SURAT PERINTAH KERJA (SPK)'));
  assert.ok(plainDraws.includes('Tanggal: 1 Des 2026'));
  assert.equal(plainDraws.some((t) => /Nomor:/i.test(t)), false);

  const spkContent = buildWorkOrderDocumentContent(
    {
      id: 'spk-1',
      projectId: SAMPLE_PROJECT.id,
      nomorSpk: 'SPK/SDI-K/088/XII/2026',
      tanggalTerbit: '2026-12-01',
      tanggalMulai: '2026-12-01',
      tanggalTargetSelesai: '2026-12-22',
      prioritas: 'Normal',
      status: 'Menunggu Mulai',
      namaProyek: SAMPLE_PROJECT.namaProyek,
      perusahaanPelaksana: BUSINESS_CONFIG.namaMerek,
      namaKlien: SAMPLE_PROJECT.namaKlien,
      teleponKlien: SAMPLE_PROJECT.teleponKlien,
      alamatPemasangan: 'Purwakarta',
      namaPengawas: BUSINESS_CONFIG.drafPemilik.namaPemilik,
      referensiGambarKerja: 'Shop Drawing Final',
      daftarItem: [],
      catatanTeknis: '',
      ketentuanKeselamatan: '',
    },
    BUSINESS_CONFIG,
    SAMPLE_PROJECT
  );
  assert.deepEqual(spkContent.sectionHeadings, [
    'I. Identitas Para Pihak',
    'II. Ruang Lingkup & Rincian Unit Pekerjaan',
  ]);
  assert.equal(spkContent.firstPartyRows[0].label, 'Nama Lengkap');
  assert.equal(spkContent.firstPartyRows[0].value, SAMPLE_PROJECT.namaKlien);
  assert.equal(spkContent.secondPartyRows[0].label, 'Nama Perusahaan');
  assert.equal(spkContent.secondPartyRows[0].value, BUSINESS_CONFIG.namaMerek);
  assert.equal(spkContent.scopeRows[0].label, 'Nama Proyek');
  assert.match(spkContent.transitionText, /PIHAK I \(Pemberi Perintah Kerja\).*memberikan perintah kerja resmi kepada PIHAK II/i);
  assert.doesNotMatch(spkContent.termsText, /Pasal \d+/i);
  assert.equal(spkContent.signatureSlots[0].roleHeading, 'PIHAK I (PEMBERI PERINTAH KERJA),');
  assert.equal(spkContent.signatureSlots[1].roleHeading, 'PIHAK II (PELAKSANA PEKERJAAN),');
});

test('Kop surat draws SHANSUS DZAR INDONESIA strictly above bold 10pt non-italic INTERIOR DESIGN & BUILDING across PDF generators', async () => {
  const textDraws: Array<{
    text: string;
    y: number;
    fontName: string;
    fontStyle: string;
    fontSize: number;
  }> = [];
  let currentFontName = '';
  let currentFontStyle = '';
  let currentFontSize = 0;

  const mockDoc = {
    internal: { pageSize: { getWidth: () => 210, getHeight: () => 297 } },
    setFont: (name: string, style?: string) => {
      currentFontName = name;
      currentFontStyle = style ?? 'normal';
    },
    setFontSize: (size: number) => {
      currentFontSize = size;
    },
    setTextColor: () => {},
    setDrawColor: () => {},
    setLineWidth: () => {},
    line: () => {},
    getTextWidth: (t: string) => t.length * 2,
    splitTextToSize: (t: string) => [t],
    text: (val: string | string[], _x: number, y: number) => {
      const label = Array.isArray(val) ? val.join(' ') : val;
      textDraws.push({
        text: label,
        y,
        fontName: currentFontName,
        fontStyle: currentFontStyle,
        fontSize: currentFontSize,
      });
    },
  };

  drawFormalLetterhead(
    mockDoc as never,
    BUSINESS_CONFIG,
    'SURAT PENAWARAN',
    'QUO/SDI-K/088/XII/2026',
    undefined,
    null
  );

  const brandCall = textDraws.find((d) =>
    d.text.includes(BUSINESS_CONFIG.namaMerek.toUpperCase())
  );
  const taglineCall = textDraws.find((d) => d.text === 'INTERIOR DESIGN & BUILDING');
  assert.ok(brandCall && taglineCall);
  assert.ok(brandCall.y < taglineCall.y, `Expected brand Y (${brandCall.y}) < tagline Y (${taglineCall.y})`);
  assert.equal(taglineCall.fontStyle, 'bold');
  assert.equal(taglineCall.fontSize, 10);

  // Verify Order Summary PDF letterhead also uses bold 10pt non-italic INTERIOR DESIGN & BUILDING
  const orderPdfSrc = readProjectFile('src/lib/pdf/build-order-pdf.ts');
  assert.match(
    orderPdfSrc,
    /doc\.setFont\(FONT_FAMILY,\s*'bold'\);\s*doc\.setFontSize\(10\);\s*doc\.setTextColor\(\.\.\.INK_PRIMARY\);\s*doc\.text\(FORMAL_DOCUMENT_HEADER_META\.tagline\.toUpperCase\(\)/
  );
  const { buildOrderPdfDataModel } = await import('../../../src/lib/pdf/order-pdf-data');
  const { buildOrderSummaryPdf } = await import('../../../src/lib/pdf/build-order-pdf');
  const orderModel = buildOrderPdfDataModel({
    items: [
      {
        kind: 'custom',
        lineId: 'ord-kop-1',
        serviceMode: 'build-only',
        serviceModeLabel: 'Build Only',
        projectTypeId: 'dapur',
        projectTypeLabel: 'Dapur & Pantry',
        itemTypeId: 'kitchen-set',
        itemTypeLabel: 'Kabinet Dapur',
        dimensions: {
          length: 200,
          width: 60,
          height: 85,
          unit: 'cm',
          normalizedLengthCm: 200,
          normalizedWidthCm: 60,
          normalizedHeightCm: 85,
        },
        materialId: 'multipleks',
        materialLabel: 'Multipleks',
        finishId: 'hpl',
        finishLabel: 'HPL',
        colorId: 'walnut',
        colorName: 'Cokelat Walnut',
        colorHex: '#634E3F',
        additionalOptions: [],
        notes: '',
        quantity: 1,
        designAmount: 0,
        buildAmount: 12000000,
        estimatedUnitTotal: 12000000,
        estimatedDpAmount: 3600000,
        estimateStatus: 'configured',
      },
    ],
    customer: {
      fullName: 'Ibu Rina',
      rawPhone: '081234567890',
      normalizedPhone: '+6281234567890',
      address: 'Purwakarta',
      notes: '',
      coordinates: null,
    },
    referenceCode: 'REF-SZ-20261201-0900-1122',
    createdAt: new Date('2026-12-01T08:00:00.000Z'),
  });
  const builtOrderPdf = await buildOrderSummaryPdf(orderModel);
  const rawPdf = Buffer.from(builtOrderPdf.arrayBuffer).toString('latin1');
  assert.ok(rawPdf.includes('INTERIOR DESIGN & BUILDING'));
  assert.equal(rawPdf.includes('Interior Design & Building'), false);
});

test('Profil Usaha bank & provider management filters inactive banks cleanly from PDF helpers', () => {
  assert.ok(BANK_PROVIDER_PRESETS.some((p) => p.id === 'bca'));
  assert.ok(BANK_PROVIDER_PRESETS.some((p) => p.id === 'mandiri'));
  assert.ok(BANK_PROVIDER_PRESETS.some((p) => p.id === 'bri'));

  const newBca = applyBankProviderPreset(
    createEmptyBusinessBankAccount(BUSINESS_CONFIG.drafPemilik.namaPemilik),
    'bca'
  );
  assert.equal(newBca.namaBank, 'BCA');
  assert.equal(newBca.kodeBank, '014');
  assert.equal(newBca.logoUrl, undefined);

  const normalized = buildNormalizedBusinessConfig({
    ...BUSINESS_CONFIG,
    daftarRekeningBank: [
      { ...DEFAULT_WORKSHOP_BANK_ACCOUNT, aktif: true },
      { ...DEFAULT_WORKSHOP_BSI_BANK_ACCOUNT, aktif: false },
      { ...newBca, nomorRekening: '8880011223', aktif: true },
    ],
  });

  const activeOnly = resolveWorkshopBankAccounts(normalized);
  assert.equal(activeOnly.length, 2);
  assert.equal(activeOnly.some((b) => b.namaBank === 'BSI'), false);

  const allConfigured = resolveWorkshopBankAccounts(normalized, { includeInactive: true });
  assert.equal(allConfigured.length, 3);

  const textSummary = formatWorkshopBankAccountsText(normalized);
  assert.match(textSummary, /BNI 1905207398/);
  assert.match(textSummary, /BCA 8880011223/);
  assert.doesNotMatch(textSummary, /BSI 7370860534/);
});

test('Dynamic termin % and nominal sync bidirectionally and rollover unpaid, partial, or overpaid prior stages', () => {
  const totalContract = 10_000_000;
  const baseStages = resolveProjectPaymentStages({
    totalContract,
    fallbackScheme: DEFAULT_PAYMENT_SCHEME,
  });
  assert.equal(baseStages[0].nominal, 3_000_000);
  assert.equal(baseStages[1].nominal, 4_000_000);

  // Edit Termin 1 percentage -> recalculates nominal
  const pctEdited = syncTerminStagePercent(baseStages, 0, 25, totalContract);
  assert.equal(pctEdited[0].persentase, 25);
  assert.equal(pctEdited[0].nominal, 2_500_000);

  // Edit Termin 1 nominal -> recalculates percentage
  const nominalEdited = syncTerminStageNominal(baseStages, 0, 3_500_000, totalContract);
  assert.equal(nominalEdited[0].nominal, 3_500_000);
  assert.equal(nominalEdited[0].persentase, 35);

  // Change total contract -> keeps % and updates nominal cleanly
  const contractChanged = syncTerminStagesOnContractChange(baseStages, 20_000_000);
  assert.equal(contractChanged[0].nominal, 6_000_000);

  // Case A: Prior Termin 1 has NO recorded transaction when printing Termin 2
  const rolloverUnpaid = evaluateDynamicTerminBillingSchedule({
    totalContract,
    scheme: DEFAULT_PAYMENT_SCHEME,
    transactions: [],
    targetStageIndex: 1,
  });
  assert.equal(rolloverUnpaid.omittedPriorStages.length, 1);
  assert.equal(rolloverUnpaid.visibleStages.length, 3);
  assert.equal(rolloverUnpaid.activeStage?.rolledForwardAmount, 3_000_000);
  assert.equal(rolloverUnpaid.activeStage?.effectivePercent, 70);
  assert.equal(rolloverUnpaid.activeStage?.effectiveTargetAmount, 7_000_000);
  assert.equal(rolloverUnpaid.activeStage?.remainingAmount, 7_000_000);

  // Case B: Prior Termin 1 underpaid (2M paid out of 3M) -> 1M shortfall carries into Termin 2
  const underpaidRollover = evaluateDynamicTerminBillingSchedule({
    totalContract,
    scheme: DEFAULT_PAYMENT_SCHEME,
    transactions: [
      {
        jenis: 'pemasukan',
        status: 'Selesai',
        nominal: 2_000_000,
        judul: 'Pembayaran DP Termin 1',
      },
    ],
    targetStageIndex: 1,
  });
  assert.equal(underpaidRollover.omittedPriorStages.length, 0);
  assert.equal(underpaidRollover.visibleStages.length, 4);
  assert.equal(underpaidRollover.activeStage?.shortfallCarryInAmount, 1_000_000);
  assert.equal(underpaidRollover.activeStage?.effectiveTargetAmount, 5_000_000);

  // Case C: Prior Termin 1 overpaid (4.5M paid out of 3M) -> 1.5M excess reduces Termin 2
  const overpaidRollover = evaluateDynamicTerminBillingSchedule({
    totalContract,
    scheme: DEFAULT_PAYMENT_SCHEME,
    transactions: [
      {
        jenis: 'pemasukan',
        status: 'Selesai',
        nominal: 4_500_000,
        judul: 'Pembayaran DP Termin 1',
      },
    ],
    targetStageIndex: 1,
  });
  assert.equal(overpaidRollover.activeStage?.excessCarryInAmount, 1_500_000);
  assert.equal(overpaidRollover.activeStage?.effectiveTargetAmount, 2_500_000);
  assert.equal(overpaidRollover.activeStage?.remainingAmount, 2_500_000);
});

test('drawFormalGridTable draws thin horizontal borders separating every data row', () => {
  const lineCalls: Array<{ x1: number; y1: number; x2: number; y2: number; w: number }> = [];
  let lastLineW = 0.2;
  const mockDoc = {
    internal: { pageSize: { getWidth: () => 210, getHeight: () => 297 } },
    addPage: () => {},
    setFillColor: () => {},
    setDrawColor: () => {},
    setLineWidth: (w: number) => {
      lastLineW = w;
    },
    setFont: () => {},
    setFontSize: () => {},
    setTextColor: () => {},
    splitTextToSize: (val: string) => [val],
    rect: () => {},
    line: (x1: number, y1: number, x2: number, y2: number) => {
      lineCalls.push({ x1, y1, x2, y2, w: lastLineW });
    },
    text: () => {},
  };

  drawFormalGridTable(
    mockDoc as never,
    [
      { header: 'NO', width: 10, align: 'center' },
      { header: 'ITEM', width: 110 },
      { header: 'TOTAL', width: 54, align: 'right' },
    ],
    [
      [{ text: '1' }, { text: 'Kabinet Dapur' }, { text: 'Rp 15.000.000' }],
      [{ text: '2' }, { text: 'Meja Island' }, { text: 'Rp 8.000.000' }],
      [{ text: '3' }, { text: 'Wall Panel' }, { text: 'Rp 5.000.000' }],
    ],
    50,
    18,
    277
  );

  const horizontalSpanLines = lineCalls.filter(
    (l) => l.y1 === l.y2 && l.x1 === 18 && l.x2 === 192
  );
  // Top border + 3 bottom row separators across 3 rows
  assert.ok(horizontalSpanLines.length >= 4);
  assert.ok(horizontalSpanLines.every((l) => l.w > 0 && l.w <= 0.25));
});

test('Public shansusdzar.com and admin admin.shansusdzar.com maintain separate domain links and PWA manifests', () => {
  const pubManifest = JSON.parse(readProjectFile('public/manifest.webmanifest'));
  const adminPathManifest = JSON.parse(readProjectFile('public/manifest-admin.webmanifest'));
  const adminSubManifest = JSON.parse(readProjectFile('public/manifest-admin-subdomain.webmanifest'));

  assert.equal(pubManifest.name, 'SDI Furniture');
  assert.equal(pubManifest.start_url, '/');
  assert.equal(pubManifest.scope, '/');
  assert.notEqual(pubManifest.id, adminSubManifest.id);
  assert.equal(adminPathManifest.start_url, '/admin');
  assert.equal(adminPathManifest.scope, '/admin');
  assert.equal(adminSubManifest.name, 'SDI Admin');
  assert.equal(adminSubManifest.start_url, '/');
  assert.equal(adminSubManifest.scope, '/');

  assert.equal(PUBLIC_SITE_ORIGIN, 'https://shansusdzar.com');
  assert.equal(ADMIN_SITE_ORIGIN, 'https://admin.shansusdzar.com');
  assert.equal(resolveAdminPanelHref('/admin/kontrak-tukang', 'shansusdzar.com'), 'https://admin.shansusdzar.com/kontrak-tukang');
  assert.equal(resolvePublicHomeHref('/katalog', 'admin.shansusdzar.com'), 'https://shansusdzar.com/katalog');

  const html = readProjectFile('index.html');
  assert.match(html, /https:\/\/shansusdzar\.com\//);
  assert.match(html, /admin\.shansusdzar\.com/);
});

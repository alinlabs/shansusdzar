import test from 'node:test';
import assert from 'node:assert/strict';
import { BUSINESS_CONFIG } from '../../src/lib/business-config';
import { buildContextualMediaWhatsAppMessage } from '../../src/lib/media-viewer';
import { buildDocumentSendText } from '../../src/lib/project-documents-auto';
import {
  buildCustomDesignBuildWhatsAppMessage,
  buildFaqWhatsAppMessage,
  buildGeneralConsultationWhatsAppMessage,
  buildLegalPolicyWhatsAppMessage,
  buildPortfolioConsultationWhatsAppMessage,
  buildSainAiWhatsAppMessage,
  buildTentangVisitWhatsAppMessage,
  composeWhatsAppMessage,
  sanitizeWhatsAppInline,
  waBold,
  waBulletField,
  waNumberedField,
  waNumberedList,
  waSection,
} from '../../src/lib/whatsapp-format';
import { buildWhatsAppHandoffMessage } from '../../src/pages/pesanan/whatsapp-handoff';
import { buildProductDetailWhatsAppMessage } from '../../src/pages/produk/detail/detail-logic';
import { buildSurveyRequestWhatsAppMessage } from '../../src/store/user-profile-store';
import type { WorkshopProject } from '../../src/types/finance';

function assertCleanWhatsAppFormatting(message: string) {
  assert.ok(message.trim().length > 20, 'Message should not be empty');
  assert.doesNotMatch(message, /\*\*/, 'Must use single *bold* for WhatsApp, never **');
  assert.doesNotMatch(message, /\*\s*\*/, 'Must not emit empty * * bold tokens');
  assert.doesNotMatch(message, /\b(undefined|null|NaN)\b/, 'Must not leak undefined/null');
  assert.ok(
    /\*[^*\n]+\*/.test(message),
    'Message must contain valid single-line *bold* WhatsApp highlights'
  );
  assert.ok(
    /(^|\n)- \*[^*\n]+:\* |(^|\n)1\. /m.test(message),
    'Message must contain structured dash "-" points or numbered "1." items'
  );
}

test('whatsapp-format primitives strip nullish literals and sanitize stray asterisks', () => {
  assert.equal(sanitizeWhatsAppInline('undefined'), '');
  assert.equal(sanitizeWhatsAppInline('null', 'Default'), 'Default');
  assert.equal(sanitizeWhatsAppInline('Promo *Spesial* Hari Ini'), 'Promo Spesial Hari Ini');
  assert.equal(waBold('Kitchen *Set*'), '*Kitchen Set*');
  assert.equal(waBulletField('Produk', null), null);
  assert.equal(waBulletField('Produk', 'Lemari Pakaian'), '- *Produk:* Lemari Pakaian');
  assert.deepEqual(waNumberedList(['Satu', null, undefined, 'Dua']), ['1. Satu', '2. Dua']);
  assert.equal(waNumberedField('Material', 'Multipleks'), '*Material:* Multipleks');
  assert.equal(waSection('Kosong', [null, '']), null);
  assert.equal(
    composeWhatsAppMessage({
      greeting: 'Halo *Studio*,',
      intro: 'Permintaan:',
      sections: [null, waSection('Detail', ['- *Item:* Meja'])],
      closing: 'Terima kasih.',
    }),
    'Halo *Studio*,\n\nPermintaan:\n\n*Detail:*\n- *Item:* Meja\n\nTerima kasih.'
  );
});

test('all public WhatsApp message builders produce neat bold, dash, and numbered formatting', () => {
  const messages = [
    buildGeneralConsultationWhatsAppMessage(BUSINESS_CONFIG.namaMerek),
    buildPortfolioConsultationWhatsAppMessage({
      brandName: BUSINESS_CONFIG.namaMerek,
      title: 'Kitchen Set Apartemen',
      category: 'Dapur',
      location: 'Purwakarta',
      year: 2026,
      referencePriceLabel: 'Rp 18.500.000',
    }),
    buildCustomDesignBuildWhatsAppMessage({
      brandName: BUSINESS_CONFIG.namaMerek,
      productName: 'Kabinet Dapur Modular',
      category: 'Dapur & Bar',
      customization: 'Letter L',
      dimensionsSummary: '300 × 85 cm (3 m)',
      materialLabel: 'Multipleks',
      finishLabel: 'HPL',
      colorName: 'Putih Matte',
      includedItems: ['Engsel Soft Close', 'Rak Piring'],
      quantity: 1,
      estimateLabel: 'Rp 9.600.000',
    }),
    buildTentangVisitWhatsAppMessage({ brandName: BUSINESS_CONFIG.namaMerek, cityLabel: 'Purwakarta' }),
    buildFaqWhatsAppMessage({ brandName: BUSINESS_CONFIG.namaMerek, topic: 'general' }),
    buildFaqWhatsAppMessage({ brandName: BUSINESS_CONFIG.namaMerek, topic: 'empty-search' }),
    buildLegalPolicyWhatsAppMessage({ brandName: BUSINESS_CONFIG.namaMerek, topic: 'terms' }),
    buildLegalPolicyWhatsAppMessage({ brandName: BUSINESS_CONFIG.namaMerek, topic: 'security' }),
    buildSainAiWhatsAppMessage({
      brandName: BUSINESS_CONFIG.namaMerek,
      question: 'Berapa estimasi wardrobe 3 meter?',
    }),
    buildContextualMediaWhatsAppMessage(
      { sourceKind: 'product', itemId: 'P-1', title: 'Credenza TV', category: 'Ruang Tamu' },
      BUSINESS_CONFIG.namaMerek,
      'Foto Detail'
    ),
    buildContextualMediaWhatsAppMessage(
      { sourceKind: 'portfolio', title: 'Pantry Minimalis', category: 'Dapur', subtitle: 'Bandung' },
      BUSINESS_CONFIG.namaMerek
    ),
    buildContextualMediaWhatsAppMessage(
      { sourceKind: 'news', title: 'Tips HPL', category: 'Edukasi' },
      BUSINESS_CONFIG.namaMerek
    ),
    buildContextualMediaWhatsAppMessage(
      { sourceKind: 'material', title: 'PVC Board 18mm', category: 'Bahan Dasar' },
      BUSINESS_CONFIG.namaMerek
    ),
    buildContextualMediaWhatsAppMessage({ sourceKind: 'general', title: 'Studio Workshop' }),
    buildProductDetailWhatsAppMessage({
      brandName: BUSINESS_CONFIG.namaMerek,
      productName: 'Partisi Ruangan',
      category: 'Ruang Tamu',
      serviceModeLabel: 'Desain + Build',
      priceLabel: 'Rp 7.200.000',
      selectedColorName: 'Serat Jati',
      selectedOptions: { 'Material Utama': 'Blockboard', 'Finishing/Laminasi': 'HPL' },
      quantity: 1,
      selectedDimensionRef: '200×240 cm (4.8 m²)',
    }),
    buildWhatsAppHandoffMessage({
      customerName: 'Budi Santoso',
      referenceCode: 'DRAF-SZ-100',
      filename: 'ringkasan.pdf',
      totalLineCount: 2,
      totalQuantity: 3,
      mode: 'manual-attach',
    }),
    buildSurveyRequestWhatsAppMessage({
      brandName: BUSINESS_CONFIG.namaMerek,
      profile: {
        profileId: 'p1',
        fullName: 'Rina Kusuma',
        phone: '081234567890',
        normalizedPhone: '+6281234567890',
        address: 'Jl. Veteran No. 10, Purwakarta',
        coordinates: null,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      surveyDateIso: '2026-12-10',
      surveyNotes: 'Mohon bawa sampel HPL woodgrain',
    }),
  ];

  for (const msg of messages) {
    assertCleanWhatsAppFormatting(msg);
  }

  const customMsg = messages[2];
  assert.match(customMsg, /\*Konfigurasi Unit:\*/);
  assert.match(customMsg, /- \*Produk:\* Kabinet Dapur Modular/);
  assert.match(customMsg, /1\. \*Customisasi:\* Letter L/);
  assert.match(customMsg, /2\. \*Material Utama:\* Multipleks/);
});

test('admin buildDocumentSendText produces aligned bold, dash, and numbered steps without ASCII spacing', () => {
  const sampleProject: WorkshopProject = {
    id: 'K-001',
    namaProyek: 'Kitchen Set Minimalis',
    namaKlien: 'Ibu Nadia',
    teleponKlien: '081299887766',
    alamat: {
      provinsi: { id: '32', name: 'Jawa Barat' },
      kabupaten: { id: '32.14', name: 'Kabupaten Purwakarta' },
    },
    nilaiKontrak: 15000000,
    tanggalMulai: '2026-12-01',
    tanggalTargetSelesai: '2026-12-20',
    status: 'Perencanaan',
    dibuatPada: '2026-12-01T00:00:00.000Z',
  };

  const docMsg = buildDocumentSendText('penawaran', {
    project: sampleProject,
    businessConfig: BUSINESS_CONFIG,
    docNumber: 'QUO/SDI-K/001/XII/2026',
    detailLine: 'Total kontrak Rp 15.000.000',
  });

  assertCleanWhatsAppFormatting(docMsg);
  assert.match(docMsg, /\*Rincian Dokumen:\*/);
  assert.match(docMsg, /- \*Nomor Dokumen:\* QUO\/SDI-K\/001\/XII\/2026/);
  assert.match(docMsg, /1\. Dokumen PDF resmi/);
});

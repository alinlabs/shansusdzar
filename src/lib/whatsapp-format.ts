export function sanitizeWhatsAppInline(value?: string | null, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value
    .replace(/\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  const lower = cleaned.toLowerCase();
  if (lower === 'undefined' || lower === 'null' || lower === 'nan') {
    return fallback;
  }
  return cleaned;
}

export function waBold(value?: string | null): string {
  const cleaned = sanitizeWhatsAppInline(value);
  return cleaned ? `*${cleaned}*` : '';
}

export function waGreeting(brandName?: string | null, roleLabel = 'tim'): string {
  const cleanBrand = sanitizeWhatsAppInline(brandName, 'Shansus Dzar Indonesia');
  const cleanRole = sanitizeWhatsAppInline(roleLabel);
  if (!cleanRole) {
    return `Halo *${cleanBrand}*,`;
  }
  return `Halo ${cleanRole} *${cleanBrand}*,`;
}

export function waBulletField(label: string, value?: string | null): string | null {
  const cleanLabel = sanitizeWhatsAppInline(label);
  const cleanValue = sanitizeWhatsAppInline(value);
  if (!cleanLabel || !cleanValue) return null;
  return `- *${cleanLabel}:* ${cleanValue}`;
}

export function waBulletItem(text?: string | null): string | null {
  const cleanText = sanitizeWhatsAppInline(text);
  if (!cleanText) return null;
  return `- ${cleanText}`;
}

export function waNumberedList(items: readonly (string | null | undefined)[]): string[] {
  const cleaned = items
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => {
      if (!item) return false;
      const lower = item.toLowerCase();
      return lower !== 'undefined' && lower !== 'null';
    });

  return cleaned.map((item, index) => `${index + 1}. ${item}`);
}

export function waNumberedField(label: string, value?: string | null): string | null {
  const cleanLabel = sanitizeWhatsAppInline(label);
  const cleanValue = sanitizeWhatsAppInline(value);
  if (!cleanLabel || !cleanValue) return null;
  return `*${cleanLabel}:* ${cleanValue}`;
}

export function waSection(
  heading: string,
  lines: readonly (string | null | undefined)[]
): string | null {
  const cleanHeading = sanitizeWhatsAppInline(heading).replace(/:+$/, '');
  const validLines = lines
    .map((line) => (typeof line === 'string' ? line.trimEnd() : ''))
    .filter(Boolean);

  if (!cleanHeading || validLines.length === 0) {
    return null;
  }

  return [`*${cleanHeading}:*`, ...validLines].join('\n');
}

export function composeWhatsAppMessage(parts: {
  greeting?: string | null;
  intro?: string | null;
  sections?: readonly (string | null | undefined)[];
  closing?: string | null;
}): string {
  const blocks: string[] = [];

  const greeting = parts.greeting?.trim();
  const intro = parts.intro?.trim();

  if (greeting && intro) {
    blocks.push(`${greeting}\n\n${intro}`);
  } else if (greeting) {
    blocks.push(greeting);
  } else if (intro) {
    blocks.push(intro);
  }

  if (parts.sections) {
    for (const section of parts.sections) {
      const cleaned = section?.trim();
      if (cleaned) {
        blocks.push(cleaned);
      }
    }
  }

  const closing = parts.closing?.trim();
  if (closing) {
    blocks.push(closing);
  }

  return blocks.join('\n\n');
}

export function buildGeneralConsultationWhatsAppMessage(
  brandName?: string | null
): string {
  const cleanBrand = sanitizeWhatsAppInline(brandName, 'Shansus Dzar Indonesia');
  return composeWhatsAppMessage({
    greeting: waGreeting(cleanBrand),
    intro: 'Saya ingin berkonsultasi mengenai kebutuhan furniture & penataan interior custom.',
    sections: [
      waSection(
        'Topik yang Ingin Dibahas',
        waNumberedList([
          'Rekomendasi desain & pemilihan material sesuai ruangan',
          'Estimasi anggaran serta waktu pengerjaan',
          'Jadwal survei lokasi & pengukuran ruangan',
        ])
      ),
    ],
    closing: 'Mohon bantuannya untuk informasi lebih lanjut. Terima kasih.',
  });
}

export function buildPortfolioConsultationWhatsAppMessage(params: {
  brandName?: string | null;
  title?: string | null;
  category?: string | null;
  location?: string | null;
  year?: string | number | null;
  referencePriceLabel?: string | null;
}): string {
  const locationYear = [
    sanitizeWhatsAppInline(params.location),
    params.year !== null && params.year !== undefined ? sanitizeWhatsAppInline(String(params.year)) : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return composeWhatsAppMessage({
    greeting: waGreeting(params.brandName),
    intro: 'Saya tertarik berkonsultasi mengenai konsep proyek portofolio berikut:',
    sections: [
      waSection('Referensi Proyek', [
        waBulletField('Nama Proyek', params.title || 'Proyek Interior'),
        waBulletField('Kategori', params.category),
        waBulletField('Lokasi & Tahun', locationYear),
        waBulletField('Referensi Biaya', params.referencePriceLabel),
      ]),
      waSection(
        'Poin Konsultasi',
        waNumberedList([
          'Penyesuaian konsep desain mengikuti ukuran ruangan saya',
          'Pilihan material dasar dan finishing yang direkomendasikan',
          'Estimasi biaya dan jadwal survei pengukuran',
        ])
      ),
    ],
    closing: 'Terima kasih.',
  });
}

export function buildCustomDesignBuildWhatsAppMessage(params: {
  brandName?: string | null;
  productName?: string | null;
  category?: string | null;
  customization?: string | null;
  dimensionsSummary?: string | null;
  materialLabel?: string | null;
  finishLabel?: string | null;
  colorName?: string | null;
  includedItems?: readonly string[];
  quantity?: number | null;
  estimateLabel?: string | null;
}): string {
  const cleanProduct = sanitizeWhatsAppInline(params.productName);
  if (!cleanProduct) {
    return buildGeneralConsultationWhatsAppMessage(params.brandName);
  }

  const categoryText = sanitizeWhatsAppInline(params.category);
  const includedText =
    params.includedItems && params.includedItems.length > 0
      ? params.includedItems.map((item) => sanitizeWhatsAppInline(item)).filter(Boolean).join(', ')
      : '';

  const specLines = waNumberedList([
    waNumberedField('Customisasi', params.customization),
    waNumberedField('Material Utama', params.materialLabel),
    waNumberedField('Finishing/Laminasi', params.finishLabel),
    waNumberedField('Sudah Termasuk (Include)', includedText),
  ]);

  return composeWhatsAppMessage({
    greeting: waGreeting(params.brandName),
    intro: `Saya ingin berkonsultasi mengenai simulasi ${waBold('Design & Build')} berikut:`,
    sections: [
      waSection('Konfigurasi Unit', [
        waBulletField('Produk', cleanProduct),
        waBulletField('Kategori', categoryText),
        waBulletField('Ukuran (Panjang × Tinggi)', params.dimensionsSummary || 'Belum ditentukan (cm)'),
        waBulletField('Pilihan Warna', params.colorName),
        params.quantity && params.quantity > 0
          ? waBulletField('Jumlah', `${params.quantity} unit`)
          : null,
        waBulletField('Simulasi Estimasi Awal', params.estimateLabel),
      ]),
      waSection('Spesifikasi & Kelengkapan', specLines),
    ],
    closing: 'Mohon arahannya untuk penjadwalan survei dan penyesuaian akhir. Terima kasih.',
  });
}

export function buildTentangVisitWhatsAppMessage(params: {
  brandName?: string | null;
  cityLabel?: string | null;
}): string {
  const city = sanitizeWhatsAppInline(params.cityLabel, 'Purwakarta');
  return composeWhatsAppMessage({
    greeting: waGreeting(params.brandName),
    intro: `Saya ingin menanyakan informasi jadwal kunjungan dan konsultasi di workshop *${city}*.`,
    sections: [
      waSection(
        'Keperluan Kunjungan',
        waNumberedList([
          'Konfirmasi jadwal ketersediaan tim di workshop',
          'Konsultasi langsung terkait desain, sampel material, dan estimasi pengerjaan',
        ])
      ),
    ],
    closing: 'Terima kasih.',
  });
}

export function buildFaqWhatsAppMessage(params: {
  brandName?: string | null;
  topic?: 'general' | 'empty-search';
}): string {
  const intro =
    params.topic === 'empty-search'
      ? 'Saya memiliki pertanyaan mengenai pemesanan furniture custom yang belum tercantum pada daftar Tanya Kita (FAQ).'
      : 'Saya ingin bertanya lebih lanjut mengenai layanan survei dan pembuatan furniture custom.';

  return composeWhatsAppMessage({
    greeting: waGreeting(params.brandName),
    intro,
    sections: [
      waSection(
        'Hal yang Ingin Ditanyakan',
        waNumberedList([
          'Prosedur survei lokasi & pengukuran ruangan',
          'Pilihan material, finishing, dan estimasi biaya pengerjaan',
          'Tahapan produksi hingga instalasi selesai',
        ])
      ),
    ],
    closing: 'Terima kasih.',
  });
}

export function buildLegalPolicyWhatsAppMessage(params: {
  brandName?: string | null;
  topic: 'terms' | 'security';
}): string {
  if (params.topic === 'security') {
    return composeWhatsAppMessage({
      greeting: waGreeting(params.brandName, 'Tim Keamanan'),
      intro: 'Saya ingin menyampaikan laporan atau konfirmasi terkait keamanan maupun verifikasi situs.',
      sections: [
        waSection(
          'Hal yang Ingin Dikonfirmasi',
          waNumberedList([
            'Verifikasi keaslian informasi atau tautan resmi studio',
            'Kendala teknis atau temuan terkait keamanan sistem',
          ])
        ),
      ],
      closing: 'Mohon tinjauannya. Terima kasih.',
    });
  }

  return composeWhatsAppMessage({
    greeting: waGreeting(params.brandName),
    intro: 'Saya ingin berkonsultasi dan meminta klarifikasi mengenai ketentuan layanan studio.',
    sections: [
      waSection(
        'Topik Konfirmasi',
        waNumberedList([
          'Ketentuan layanan desain, survei proyek, dan alur pengerjaan',
          'Skema pembayaran serta kesepakatan resmi sebelum produksi',
        ])
      ),
    ],
    closing: 'Terima kasih.',
  });
}

export function buildSainAiWhatsAppMessage(params: {
  brandName?: string | null;
  question?: string | null;
}): string {
  const cleanQuestion = sanitizeWhatsAppInline(
    params.question,
    'Konsultasi kebutuhan furniture & interior custom'
  );
  return composeWhatsAppMessage({
    greeting: waGreeting(params.brandName),
    intro: 'Saya ingin melanjutkan konsultasi bersama admin workshop dari percakapan Sain AI:',
    sections: [
      waSection('Ringkasan Kebutuhan', [
        waBulletField('Topik / Pertanyaan', cleanQuestion),
      ]),
      waSection(
        'Harapan Tindak Lanjut',
        waNumberedList([
          'Penjelasan detail dan rekomendasi teknis dari tim studio',
          'Estimasi biaya serta penjadwalan survei apabila diperlukan',
        ])
      ),
    ],
    closing: 'Terima kasih.',
  });
}

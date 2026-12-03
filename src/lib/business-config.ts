import type { BusinessBankAccount, BusinessConfig } from '../types/business';

export const BUSINESS_CONFIG: BusinessConfig = {
  namaMerek: 'Shansus Dzar Indonesia',
  drafSlogan:
    'Interior Design & Building dari Purwakarta dengan pendekatan material alami dan ukuran yang menyesuaikan ruang Anda.',
  alamat: {
    jalan: 'Kp. Tegal Jati',
    rtRw: 'RT. 019/RW. 010',
    desa: 'Desa Cibogohilir, Kecamatan Plered',
    kabupaten: 'Kabupaten Purwakarta',
    kodePos: '41162',
    negara: 'Indonesia',
    alamatLengkap:
      'Kp. Tegal Jati, RT. 019/RW. 010, Desa Cibogohilir, Kecamatan Plered, Kabupaten Purwakarta, Jawa Barat - 41162',
  },
  whatsapp: {
    nomorTampil: '0813-15000-234',
    digitTerstandar: '6281315000234',
    urlDasar: 'https://wa.me/6281315000234',
  },
  mediaSosial: {
    urlFacebook: 'https://www.facebook.com/shansusdzar.indonesia',
    urlInstagram: 'https://www.instagram.com/shansusdzar.indonesia',
    urlTiktok: 'https://www.tiktok.com/@shansusdzar.indonesia',
  },
  rekeningBank: {
    id: 'bank-bni-utama',
    namaBank: 'BNI',
    namaLengkapBank: 'Bank Negara Indonesia (BNI)',
    kodeBank: '009',
    nomorRekening: '1905207398',
    atasNama: 'Hilman Aziz Napis',
    cabang: 'KC Purwakarta',
    logoUrl: '/bni.webp',
    aktif: true,
  },
  daftarRekeningBank: [
    {
      id: 'bank-bni-utama',
      namaBank: 'BNI',
      namaLengkapBank: 'Bank Negara Indonesia (BNI)',
      kodeBank: '009',
      nomorRekening: '1905207398',
      atasNama: 'Hilman Aziz Napis',
      cabang: 'KC Purwakarta',
      logoUrl: '/bni.webp',
      aktif: true,
    },
    {
      id: 'bank-bsi-kedua',
      namaBank: 'BSI',
      namaLengkapBank: 'Bank Syariah Indonesia (BSI)',
      kodeBank: '451',
      nomorRekening: '7370860534',
      atasNama: 'Hilman Aziz Napis',
      cabang: 'KC Purwakarta',
      logoUrl: '/bsi.webp',
      aktif: true,
    },
  ],
  drafPemilik: {
    terverifikasi: true,
    namaPemilik: 'Hilman Aziz Napis',
    jabatanPemilik: 'Owner SDI Furniture',
    kutipanPemilik:
      'Ketelitian pengerjaan dan kejujuran material untuk ruang yang nyaman serta bertahan lama.',
    jalurFoto: '/owner.png',
    teksAltFoto: 'Foto profil Hilman Aziz Napis, Pemilik Shansus Dzar Indonesia',
  },
};

export interface BankProviderPreset {
  id: string;
  namaBank: string;
  namaLengkapBank: string;
  kodeBank: string;
  logoUrl?: string;
  primaryRgb: readonly [number, number, number];
  secondaryRgb: readonly [number, number, number];
}

export const BANK_PROVIDER_PRESETS: readonly BankProviderPreset[] = [
  {
    id: 'bni',
    namaBank: 'BNI',
    namaLengkapBank: 'Bank Negara Indonesia (BNI)',
    kodeBank: '009',
    logoUrl: '/bni.webp',
    primaryRgb: [0, 94, 106],
    secondaryRgb: [228, 92, 42],
  },
  {
    id: 'bsi',
    namaBank: 'BSI',
    namaLengkapBank: 'Bank Syariah Indonesia (BSI)',
    kodeBank: '451',
    logoUrl: '/bsi.webp',
    primaryRgb: [0, 140, 134],
    secondaryRgb: [216, 146, 30],
  },
  {
    id: 'bca',
    namaBank: 'BCA',
    namaLengkapBank: 'Bank Central Asia (BCA)',
    kodeBank: '014',
    primaryRgb: [0, 68, 136],
    secondaryRgb: [19, 114, 198],
  },
  {
    id: 'mandiri',
    namaBank: 'Mandiri',
    namaLengkapBank: 'Bank Mandiri',
    kodeBank: '008',
    primaryRgb: [0, 61, 121],
    secondaryRgb: [232, 175, 24],
  },
  {
    id: 'bri',
    namaBank: 'BRI',
    namaLengkapBank: 'Bank Rakyat Indonesia (BRI)',
    kodeBank: '002',
    primaryRgb: [0, 82, 156],
    secondaryRgb: [243, 112, 33],
  },
  {
    id: 'cimb',
    namaBank: 'CIMB Niaga',
    namaLengkapBank: 'Bank CIMB Niaga',
    kodeBank: '022',
    primaryRgb: [122, 15, 29],
    secondaryRgb: [190, 28, 45],
  },
  {
    id: 'danamon',
    namaBank: 'Danamon',
    namaLengkapBank: 'Bank Danamon Indonesia',
    kodeBank: '011',
    primaryRgb: [196, 86, 16],
    secondaryRgb: [242, 145, 32],
  },
  {
    id: 'permata',
    namaBank: 'Permata',
    namaLengkapBank: 'Bank Permata',
    kodeBank: '013',
    primaryRgb: [0, 102, 74],
    secondaryRgb: [130, 186, 56],
  },
  {
    id: 'muamalat',
    namaBank: 'Muamalat',
    namaLengkapBank: 'Bank Muamalat Indonesia',
    kodeBank: '147',
    primaryRgb: [86, 40, 115],
    secondaryRgb: [0, 146, 140],
  },
  {
    id: 'lainnya',
    namaBank: 'Bank Lainnya',
    namaLengkapBank: 'Rekening Bank Lainnya',
    kodeBank: '',
    primaryRgb: [40, 39, 38],
    secondaryRgb: [96, 94, 90],
  },
];

export function resolveBankPreset(bank?: Partial<BusinessBankAccount> | null): BankProviderPreset {
  const code = `${bank?.namaBank ?? ''} ${bank?.namaLengkapBank ?? ''} ${bank?.kodeBank ?? ''}`
    .trim()
    .toUpperCase();
  const matched = BANK_PROVIDER_PRESETS.find((preset) => {
    if (preset.id === 'lainnya') return false;
    const upperName = preset.namaBank.toUpperCase();
    return (
      (preset.kodeBank && bank?.kodeBank?.trim() === preset.kodeBank) ||
      code.includes(upperName) ||
      (preset.id === 'bsi' && code.includes('SYARIAH INDONESIA')) ||
      (preset.id === 'bni' && code.includes('NEGARA INDONESIA'))
    );
  });
  return matched ?? BANK_PROVIDER_PRESETS[BANK_PROVIDER_PRESETS.length - 1];
}

export const DEFAULT_WORKSHOP_BANK_ACCOUNT: BusinessBankAccount = {
  id: 'bank-bni-utama',
  namaBank: 'BNI',
  namaLengkapBank: 'Bank Negara Indonesia (BNI)',
  kodeBank: '009',
  nomorRekening: '1905207398',
  atasNama: 'Hilman Aziz Napis',
  cabang: 'KC Purwakarta',
  logoUrl: '/bni.webp',
  aktif: true,
};

export const DEFAULT_WORKSHOP_BSI_BANK_ACCOUNT: BusinessBankAccount = {
  id: 'bank-bsi-kedua',
  namaBank: 'BSI',
  namaLengkapBank: 'Bank Syariah Indonesia (BSI)',
  kodeBank: '451',
  nomorRekening: '7370860534',
  atasNama: 'Hilman Aziz Napis',
  cabang: 'KC Purwakarta',
  logoUrl: '/bsi.webp',
  aktif: true,
};

export const DEFAULT_WORKSHOP_BANK_ACCOUNTS: BusinessBankAccount[] = [
  DEFAULT_WORKSHOP_BANK_ACCOUNT,
  DEFAULT_WORKSHOP_BSI_BANK_ACCOUNT,
];

export function resolveDefaultLogoForBank(bank?: Partial<BusinessBankAccount> | null): string | undefined {
  const rawUrl = bank?.logoUrl?.trim();
  const code = `${bank?.namaBank ?? ''} ${bank?.namaLengkapBank ?? ''}`.toUpperCase();
  if (code.includes('BSI') || code.includes('SYARIAH INDONESIA')) {
    return rawUrl && rawUrl !== '/bni.png' && rawUrl !== '/bni.webp' ? rawUrl : '/bsi.webp';
  }
  if (code.includes('BNI') || code.includes('NEGARA INDONESIA')) {
    return rawUrl && rawUrl !== '/bni.png' ? rawUrl : '/bni.webp';
  }
  if (rawUrl && rawUrl !== '/bni.png' && rawUrl !== '/bni.webp' && rawUrl !== '/bsi.webp') {
    return rawUrl;
  }
  return undefined;
}

function normalizeBankAccountEntry(
  raw: Partial<BusinessBankAccount> | null | undefined,
  fallback: BusinessBankAccount,
  index = 0
): BusinessBankAccount {
  const preset = resolveBankPreset(raw);
  const namaBank = raw?.namaBank?.trim() || fallback.namaBank;
  const namaLengkapBank =
    raw?.namaLengkapBank?.trim() ||
    (preset.id !== 'lainnya' ? preset.namaLengkapBank : namaBank);
  return {
    id: raw?.id?.trim() || fallback.id || `bank-${index + 1}`,
    namaBank,
    namaLengkapBank,
    kodeBank: raw?.kodeBank !== undefined ? raw.kodeBank.trim() : preset.kodeBank || fallback.kodeBank,
    nomorRekening: raw?.nomorRekening?.trim() || fallback.nomorRekening,
    atasNama: raw?.atasNama?.trim() || fallback.atasNama,
    cabang: raw?.cabang !== undefined ? raw.cabang.trim() : fallback.cabang,
    logoUrl: resolveDefaultLogoForBank({ ...raw, namaBank, namaLengkapBank }),
    aktif: raw?.aktif !== false,
  };
}

export function resolveWorkshopBankAccount(
  businessConfig?: Partial<BusinessConfig> | null
): BusinessBankAccount {
  const active = resolveWorkshopBankAccounts(businessConfig);
  if (active.length > 0) return active[0];
  const bank = businessConfig?.rekeningBank ?? businessConfig?.daftarRekeningBank?.[0];
  return normalizeBankAccountEntry(bank, DEFAULT_WORKSHOP_BANK_ACCOUNT, 0);
}

export function resolveWorkshopBankAccounts(
  businessConfig?: Partial<BusinessConfig> | null,
  options?: { includeInactive?: boolean }
): BusinessBankAccount[] {
  const includeInactive = options?.includeInactive === true;
  const hasExplicitList = Array.isArray(businessConfig?.daftarRekeningBank);
  const rawList = hasExplicitList
    ? businessConfig.daftarRekeningBank!.filter(
        (item): item is BusinessBankAccount =>
          Boolean(item && (item.nomorRekening?.trim() || item.namaBank?.trim()))
      )
    : [];

  if (rawList.length > 0) {
    const normalized = rawList.map((entry, idx) =>
      normalizeBankAccountEntry(
        entry,
        DEFAULT_WORKSHOP_BANK_ACCOUNTS[idx] ?? {
          ...DEFAULT_WORKSHOP_BANK_ACCOUNT,
          id: `bank-${idx + 1}`,
          namaBank: entry.namaBank || 'Bank',
          namaLengkapBank: entry.namaLengkapBank || entry.namaBank || 'Bank',
          kodeBank: entry.kodeBank || '',
          nomorRekening: entry.nomorRekening || '',
          cabang: entry.cabang || '',
          logoUrl: undefined,
        },
        idx
      )
    );
    return includeInactive ? normalized : normalized.filter((item) => item.aktif !== false);
  }

  const primary = normalizeBankAccountEntry(
    businessConfig?.rekeningBank,
    DEFAULT_WORKSHOP_BANK_ACCOUNT,
    0
  );
  const hasBsi = primary.namaBank.toUpperCase().includes('BSI');
  const fallbackList = hasBsi
    ? [primary]
    : [primary, { ...DEFAULT_WORKSHOP_BSI_BANK_ACCOUNT }];
  return includeInactive ? fallbackList : fallbackList.filter((item) => item.aktif !== false);
}

export function formatWorkshopBankAccountsText(
  businessConfig?: Partial<BusinessConfig> | null
): string {
  const accounts = resolveWorkshopBankAccounts(businessConfig);
  if (accounts.length === 0) {
    if (
      Array.isArray(businessConfig?.daftarRekeningBank) &&
      businessConfig.daftarRekeningBank.length > 0
    ) {
      return 'rekening resmi perusahaan sesuai instruksi penagihan';
    }
    return `${DEFAULT_WORKSHOP_BANK_ACCOUNT.namaBank} ${DEFAULT_WORKSHOP_BANK_ACCOUNT.nomorRekening} a.n. ${DEFAULT_WORKSHOP_BANK_ACCOUNT.atasNama}`;
  }
  const uniqueHolders = Array.from(new Set(accounts.map((acc) => acc.atasNama.trim())));
  if (uniqueHolders.length === 1) {
    const accountList = accounts
      .map((acc) => `${acc.namaBank} ${acc.nomorRekening}`)
      .join(' atau ');
    return `${accountList} a.n. ${uniqueHolders[0]}`;
  }
  return accounts
    .map((acc) => `${acc.namaBank} ${acc.nomorRekening} a.n. ${acc.atasNama}`)
    .join(' atau ');
}

export function buildWhatsAppUrl(message?: string): string {
  if (!message || !message.trim()) {
    return BUSINESS_CONFIG.whatsapp.urlDasar;
  }
  return `${BUSINESS_CONFIG.whatsapp.urlDasar}?text=${encodeURIComponent(message.trim())}`;
}

export function buildMapsSearchUrl(): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    BUSINESS_CONFIG.alamat.alamatLengkap
  )}`;
}

export const FORMAL_DOCUMENT_HEADER_META = {
  tagline: 'INTERIOR DESIGN & BUILDING',
  website: 'www.shansusdzar.com',
  email: 'shansusdzar@gmail.com',
} as const;

export function formatFormalDocumentAddress(address: string): string {
  const normalized = address
    .trim()
    .replace(/\bKecamatan\s+/gi, 'Kec. ')
    .replace(/\bKabupaten\s+/gi, 'Kab. ')
    .replace(/\s+/g, ' ');
  if (!normalized) return '-';
  return normalized.endsWith('.') ? normalized : `${normalized}.`;
}

export function formatFormalDocumentContacts(whatsappDisplay: string): string {
  const wa = whatsappDisplay.trim() || BUSINESS_CONFIG.whatsapp.nomorTampil;
  return `${FORMAL_DOCUMENT_HEADER_META.website} · ${FORMAL_DOCUMENT_HEADER_META.email} · ${wa}`;
}


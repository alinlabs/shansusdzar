import type { AdminAccessPageKey } from '../types/cms';
import { resolveAdminRoutePath, stripAdminRoutePrefix } from './site-url';

export interface AdminNavChildDef {
  to: string;
  label: string;
  end?: boolean;
  page?: AdminAccessPageKey;
}

export interface AdminNavItemDef {
  to: string;
  label: string;
  end: boolean;
  iconKey:
    | 'dashboard'
    | 'proyek'
    | 'kontrak-tukang'
    | 'keuangan'
    | 'produk'
    | 'portofolio'
    | 'berita'
    | 'material'
    | 'faq'
    | 'tentang'
    | 'akses'
    | 'settings'
    | 'marketing'
    | 'seo';
  page?: AdminAccessPageKey;
  isAddon?: boolean;
  children?: AdminNavChildDef[];
}

export const ADMIN_NAV_DEFINITIONS: AdminNavItemDef[] = [
  {
    to: '/admin',
    label: 'Dashboard',
    end: true,
    iconKey: 'dashboard',
  },
  {
    to: '/admin/proyek',
    label: 'Proyek',
    end: false,
    iconKey: 'proyek',
    page: 'proyek',
  },
  {
    to: '/admin/kontrak-tukang',
    label: 'Kontrak Tukang',
    end: false,
    iconKey: 'kontrak-tukang',
    page: 'proyek',
  },
  {
    to: '/admin/keuangan',
    label: 'Keuangan',
    end: false,
    iconKey: 'keuangan',
    page: 'keuangan',
  },
  {
    to: '/admin/produk',
    label: 'Daftar Produk',
    end: false,
    iconKey: 'produk',
    page: 'produk',
  },
  {
    to: '/admin/portofolio',
    label: 'Portofolio',
    end: false,
    iconKey: 'portofolio',
    page: 'portofolio',
  },
  {
    to: '/admin/informasi/berita',
    label: 'Berita & Artikel',
    end: false,
    iconKey: 'berita',
    page: 'berita',
  },
  {
    to: '/admin/informasi/material',
    label: 'Seputar Material',
    end: false,
    iconKey: 'material',
    page: 'material',
  },
  {
    to: '/admin/informasi/faq',
    label: 'Pertanyaan (FAQ)',
    end: false,
    iconKey: 'faq',
    page: 'faq',
  },
  {
    to: '/admin/tentang',
    label: 'Profil Usaha',
    end: false,
    iconKey: 'tentang',
    page: 'profil-usaha',
  },
  {
    to: '/admin/akses',
    label: 'Pengguna',
    end: false,
    iconKey: 'akses',
    page: 'pengguna',
  },
  {
    to: '/admin/pengaturan',
    label: 'Pengaturan',
    end: false,
    iconKey: 'settings',
  },
];

export function getAdminNavDefinitions(hostnameOverride?: string | null): AdminNavItemDef[] {
  return ADMIN_NAV_DEFINITIONS.map((item) => ({
    ...item,
    to: resolveAdminRoutePath(item.to, hostnameOverride),
    children: item.children?.map((child) => ({
      ...child,
      to: resolveAdminRoutePath(child.to, hostnameOverride),
    })),
  }));
}

export interface AdminBackMeta {
  backTo: string;
  backLabel: string;
}

export interface AdminAddonLockInfo {
  id: 'marketing' | 'seo';
  title: string;
  description: string;
}

export interface ProjectFormBackParams {
  isEditMode: boolean;
  projectId?: string | null;
  existingProjectId?: string | null;
  hostnameOverride?: string | null;
}

function normalizeAdminSubpath(rawPath: string): string {
  const withoutQueryOrHash = rawPath.split(/[?#]/)[0] ?? '';
  const stripped = stripAdminRoutePrefix(withoutQueryOrHash);
  const trimmed = stripped.replace(/\/+$/, '');
  return trimmed || '/';
}

export function resolveLockedAdminAddon(pathname: string): AdminAddonLockInfo | null {
  const clean = normalizeAdminSubpath(pathname);
  if (clean === '/marketing' || clean.startsWith('/marketing/')) {
    return {
      id: 'marketing',
      title: 'Modul Marketing Belum Aktif',
      description:
        'Fitur Database Kontak, Campaign, dan Content Plan merupakan modul tambahan berbayar terpisah dan saat ini belum diaktifkan.',
    };
  }
  if (clean === '/seo' || clean.startsWith('/seo/')) {
    return {
      id: 'seo',
      title: 'Modul SEO Belum Aktif',
      description:
        'Pengaturan SEO & visibilitas pencarian merupakan modul tambahan berbayar terpisah dan saat ini belum diaktifkan.',
    };
  }
  return null;
}

export function shouldShowMobileAdminHamburger(hasBackTo: boolean): boolean {
  return !hasBackTo;
}

export function resolveProjectFormBackPath({
  isEditMode,
  existingProjectId,
  hostnameOverride,
}: ProjectFormBackParams): AdminBackMeta {
  if (isEditMode && existingProjectId && existingProjectId.trim().length > 0) {
    return {
      backTo: resolveAdminRoutePath(`/proyek/${existingProjectId.trim()}`, hostnameOverride),
      backLabel: 'Kembali ke Detail Proyek',
    };
  }

  return {
    backTo: resolveAdminRoutePath('/proyek', hostnameOverride),
    backLabel: 'Kembali ke Daftar Proyek',
  };
}

export function resolveAdminHeaderBackMeta(
  pathname: string,
  hostnameOverride?: string | null
): AdminBackMeta | null {
  const clean = normalizeAdminSubpath(pathname);
  const route = (subpath: string) => resolveAdminRoutePath(subpath, hostnameOverride);

  // Produk (daftar: /produk, sub: /produk/baru, /produk/:id, /produk/:id/edit)
  if (clean === '/produk/baru' || /^\/produk\/[^/]+(?:\/edit)?$/.test(clean)) {
    if (clean === '/produk/custom' || clean === '/produk/skema-pembayaran') {
      return null;
    }
    return { backTo: route('/produk'), backLabel: 'Kembali ke Produk' };
  }

  // Proyek
  if (clean === '/proyek/baru') {
    return { backTo: route('/proyek'), backLabel: 'Kembali ke Daftar Proyek' };
  }

  const projectEditMatch = clean.match(/^\/proyek\/([^/]+)\/edit$/);
  if (projectEditMatch) {
    const projectId = projectEditMatch[1];
    return {
      backTo: route(`/proyek/${projectId}`),
      backLabel: 'Kembali ke Detail Proyek',
    };
  }

  const projectFinanceMatch = clean.match(/^\/proyek\/([^/]+)\/keuangan(?:\/.*)?$/);
  if (projectFinanceMatch) {
    const projectId = projectFinanceMatch[1];
    return {
      backTo: route(`/proyek/${projectId}?tab=keuangan`),
      backLabel: 'Kembali ke Proyek',
    };
  }

  const projectDocumentMatch = clean.match(/^\/proyek\/([^/]+)\/dokumen(?:\/.*)?$/);
  if (projectDocumentMatch) {
    const projectId = projectDocumentMatch[1];
    return {
      backTo: route(`/proyek/${projectId}?tab=dokumen`),
      backLabel: 'Kembali ke Proyek',
    };
  }

  const projectDetailMatch = clean.match(/^\/proyek\/([^/]+)$/);
  if (projectDetailMatch && projectDetailMatch[1] !== 'kas') {
    return {
      backTo: route('/proyek'),
      backLabel: 'Kembali ke Daftar Proyek',
    };
  }

  // Portofolio
  if (clean === '/portofolio/baru' || /^\/portofolio\/[^/]+\/edit$/.test(clean)) {
    return { backTo: route('/portofolio'), backLabel: 'Kembali ke Portofolio' };
  }

  // Marketing
  if (
    clean === '/marketing/database/baru' ||
    /^\/marketing\/database\/[^/]+\/edit$/.test(clean)
  ) {
    return { backTo: route('/marketing/database'), backLabel: 'Kembali ke Database' };
  }

  if (
    clean === '/marketing/campaign/baru' ||
    /^\/marketing\/campaign\/[^/]+\/(?:edit|kirim)$/.test(clean)
  ) {
    return { backTo: route('/marketing/campaign'), backLabel: 'Kembali ke Daftar Campaign' };
  }

  if (
    clean === '/marketing/content-plan/baru' ||
    /^\/marketing\/content-plan\/[^/]+\/edit$/.test(clean)
  ) {
    return { backTo: route('/marketing/content-plan'), backLabel: 'Kembali ke Content Plan' };
  }

  // Informasi
  if (
    clean === '/informasi/berita/baru' ||
    /^\/informasi\/berita\/[^/]+\/edit$/.test(clean)
  ) {
    return { backTo: route('/informasi/berita'), backLabel: 'Kembali ke Berita' };
  }

  if (
    clean === '/informasi/material/baru' ||
    /^\/informasi\/material\/[^/]+\/edit$/.test(clean)
  ) {
    return { backTo: route('/informasi/material'), backLabel: 'Kembali ke Material' };
  }

  if (
    clean === '/informasi/faq/baru' ||
    /^\/informasi\/faq\/[^/]+\/edit$/.test(clean)
  ) {
    return { backTo: route('/informasi/faq'), backLabel: 'Kembali ke FAQ' };
  }

  // Keuangan
  if (clean === '/keuangan/baru' || /^\/keuangan\/[^/]+\/edit$/.test(clean)) {
    return { backTo: route('/keuangan'), backLabel: 'Kembali ke Keuangan' };
  }

  // Hak Akses Pengguna
  if (
    clean === '/akses/pengguna/baru' ||
    /^\/akses\/pengguna\/[^/]+\/edit$/.test(clean)
  ) {
    return { backTo: route('/akses'), backLabel: 'Kembali ke Pengguna' };
  }

  // Kontrak Tukang
  if (
    clean === '/kontrak-tukang/baru' ||
    /^\/kontrak-tukang\/[^/]+\/edit$/.test(clean)
  ) {
    return { backTo: route('/kontrak-tukang'), backLabel: 'Kembali ke Kontrak Tukang' };
  }

  return null;
}

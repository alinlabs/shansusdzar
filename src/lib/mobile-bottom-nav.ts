export function normalizeMobileNavPathname(pathname: string): string {
  const withoutQueryOrHash = (pathname || '').split(/[?#]/)[0] ?? '';
  const trimmed = withoutQueryOrHash.replace(/\/+$/, '').toLowerCase();
  return trimmed || '/';
}

/**
 * Menentukan apakah bottom navigasi utama (Beranda, Portofolio, Produk, Informasi, Tentang)
 * harus disembunyikan pada rute saat ini di mode seluler.
 *
 * Halaman detail, custom produk, FAQ, serta seluruh halaman Berita dan Tips Interior
 * tidak menampilkan bottom navigasi utama—hanya menampilkan bottom navigasi halamannya
 * masing-masing bila tersedia.
 */
export function shouldHideMainMobileBottomNav(pathname: string): boolean {
  const normalizedPath = normalizeMobileNavPathname(pathname);

  if (
    normalizedPath === '/pengaturan' ||
    normalizedPath.startsWith('/pengaturan/') ||
    normalizedPath === '/settings' ||
    normalizedPath === '/pesanan' ||
    normalizedPath === '/keranjang'
  ) {
    return true;
  }

  // Halaman detail produk & halaman custom produk
  if (
    normalizedPath.startsWith('/produk/') ||
    normalizedPath.startsWith('/katalog/') ||
    normalizedPath === '/custom-interior'
  ) {
    return true;
  }

  // Halaman detail portofolio
  if (normalizedPath.startsWith('/portofolio/')) {
    return true;
  }

  // Halaman list & detail tips interior
  if (
    normalizedPath === '/tips-interior' ||
    normalizedPath.startsWith('/tips-interior/')
  ) {
    return true;
  }

  // Halaman list card & detail berita
  if (
    normalizedPath === '/berita' ||
    normalizedPath.startsWith('/berita/') ||
    normalizedPath === '/informasi' ||
    normalizedPath.startsWith('/informasi/')
  ) {
    return true;
  }

  // Halaman FAQ
  if (normalizedPath === '/faq' || normalizedPath.startsWith('/faq/')) {
    return true;
  }

  return false;
}

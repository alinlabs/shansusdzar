import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADMIN_NAV_DEFINITIONS,
  resolveAdminHeaderBackMeta,
  resolveLockedAdminAddon,
  resolveProjectFormBackPath,
  shouldShowMobileAdminHamburger,
} from '../../src/lib/admin-routing';

test('resolveProjectFormBackPath: Buat Proyek returns to /admin/proyek', () => {
  assert.deepEqual(
    resolveProjectFormBackPath({
      isEditMode: false,
      projectId: undefined,
      existingProjectId: null,
    }),
    {
      backTo: '/admin/proyek',
      backLabel: 'Kembali ke Daftar Proyek',
    }
  );
});

test('resolveProjectFormBackPath: Edit Proyek returns to /admin/proyek/:projectId', () => {
  assert.deepEqual(
    resolveProjectFormBackPath({
      isEditMode: true,
      projectId: 'prj-k005',
      existingProjectId: 'prj-k005',
    }),
    {
      backTo: '/admin/proyek/prj-k005',
      backLabel: 'Kembali ke Detail Proyek',
    }
  );
});

test('resolveProjectFormBackPath: Edit Proyek when project does not exist falls back to /admin/proyek', () => {
  assert.deepEqual(
    resolveProjectFormBackPath({
      isEditMode: true,
      projectId: 'missing-id',
      existingProjectId: null,
    }),
    {
      backTo: '/admin/proyek',
      backLabel: 'Kembali ke Daftar Proyek',
    }
  );
});

test('resolveAdminHeaderBackMeta resolves sub-pages cleanly and keeps top-level pages without backTo', () => {
  // Top-level pages -> null (show mobile hamburger)
  for (const topRoute of [
    '/admin',
    '/admin/',
    '/admin/produk',
    '/admin/portofolio',
    '/admin/marketing/database',
    '/admin/marketing/campaign',
    '/admin/marketing/content-plan',
    '/admin/informasi/berita',
    '/admin/informasi/material',
    '/admin/informasi/faq',
    '/admin/tentang',
    '/admin/seo',
    '/admin/proyek',
    '/admin/keuangan',
    '/admin/akses',
  ]) {
    const meta = resolveAdminHeaderBackMeta(topRoute);
    assert.equal(meta, null, `Expected ${topRoute} to have no backTo`);
    assert.equal(shouldShowMobileAdminHamburger(Boolean(meta)), true);
  }

  // Produk form/detail
  assert.equal(resolveAdminHeaderBackMeta('/admin/produk/baru')?.backTo, '/admin/produk');
  assert.equal(resolveAdminHeaderBackMeta('/admin/produk/kitchen-set')?.backTo, '/admin/produk');
  assert.equal(
    resolveAdminHeaderBackMeta('/admin/produk/kitchen-set/edit')?.backTo,
    '/admin/produk'
  );
  assert.equal(
    shouldShowMobileAdminHamburger(
      Boolean(resolveAdminHeaderBackMeta('/admin/produk/kitchen-set/edit')?.backTo)
    ),
    false
  );

  // Proyek detail, create form, edit form, and nested sub-routes
  assert.equal(resolveAdminHeaderBackMeta('/admin/proyek/baru')?.backTo, '/admin/proyek');
  assert.equal(resolveAdminHeaderBackMeta('/admin/proyek/prj-01')?.backTo, '/admin/proyek');
  assert.equal(
    resolveAdminHeaderBackMeta('/admin/proyek/prj-01/edit')?.backTo,
    '/admin/proyek/prj-01'
  );
  assert.equal(
    resolveAdminHeaderBackMeta('/admin/proyek/prj-01/keuangan/transaksi/baru')?.backTo,
    '/admin/proyek/prj-01?tab=keuangan'
  );
  assert.equal(
    resolveAdminHeaderBackMeta('/admin/proyek/prj-01/dokumen/penawaran/baru')?.backTo,
    '/admin/proyek/prj-01?tab=dokumen'
  );
  assert.equal(
    shouldShowMobileAdminHamburger(
      Boolean(resolveAdminHeaderBackMeta('/admin/proyek/prj-01/edit')?.backTo)
    ),
    false
  );

  // Campaign send & others
  assert.equal(
    resolveAdminHeaderBackMeta('/admin/marketing/campaign/cmp-1/kirim')?.backTo,
    '/admin/marketing/campaign'
  );
  assert.equal(resolveAdminHeaderBackMeta('/admin/keuangan/baru')?.backTo, '/admin/keuangan');
  assert.equal(resolveAdminHeaderBackMeta('/admin/akses/pengguna/baru')?.backTo, '/admin/akses');
});

test('resolveLockedAdminAddon marks Marketing & SEO as separate paid modules and leaves core routes unlocked', () => {
  assert.equal(resolveLockedAdminAddon('/admin/marketing')?.id, 'marketing');
  assert.equal(resolveLockedAdminAddon('/admin/marketing/database')?.id, 'marketing');
  assert.equal(resolveLockedAdminAddon('/admin/marketing/campaign/baru')?.id, 'marketing');
  assert.equal(resolveLockedAdminAddon('/admin/marketing/content-plan')?.id, 'marketing');
  assert.equal(resolveLockedAdminAddon('/admin/seo')?.id, 'seo');
  assert.equal(resolveLockedAdminAddon('/admin/seo/')?.id, 'seo');

  for (const unlockedRoute of [
    '/admin',
    '/admin/produk',
    '/admin/portofolio',
    '/admin/informasi/berita',
    '/admin/tentang',
    '/admin/proyek',
    '/admin/keuangan',
    '/admin/akses',
  ]) {
    assert.equal(resolveLockedAdminAddon(unlockedRoute), null);
  }
});

test('ADMIN_NAV_DEFINITIONS places Proyek, Kontrak Tukang, and Keuangan right below Dashboard with per-page access keys', () => {
  assert.equal(ADMIN_NAV_DEFINITIONS[0]?.to, '/admin');
  assert.equal(ADMIN_NAV_DEFINITIONS[0]?.label, 'Dashboard');
  assert.equal(ADMIN_NAV_DEFINITIONS[1]?.to, '/admin/proyek');
  assert.equal(ADMIN_NAV_DEFINITIONS[1]?.page, 'proyek');
  assert.equal(ADMIN_NAV_DEFINITIONS[2]?.to, '/admin/kontrak-tukang');
  assert.equal(ADMIN_NAV_DEFINITIONS[2]?.page, 'proyek');
  assert.equal(ADMIN_NAV_DEFINITIONS[3]?.to, '/admin/keuangan');
  assert.equal(ADMIN_NAV_DEFINITIONS[3]?.page, 'keuangan');

  assert.equal(
    ADMIN_NAV_DEFINITIONS.some((item) => item.to === '/admin/informasi' || Boolean(item.children?.length)),
    false
  );

  const beritaNav = ADMIN_NAV_DEFINITIONS.find((item) => item.to === '/admin/informasi/berita');
  const materialNav = ADMIN_NAV_DEFINITIONS.find((item) => item.to === '/admin/informasi/material');
  const faqNav = ADMIN_NAV_DEFINITIONS.find((item) => item.to === '/admin/informasi/faq');
  assert.equal(beritaNav?.label, 'Berita & Artikel');
  assert.equal(beritaNav?.page, 'berita');
  assert.equal(materialNav?.label, 'Seputar Material');
  assert.equal(materialNav?.page, 'material');
  assert.equal(faqNav?.label, 'Pertanyaan (FAQ)');
  assert.equal(faqNav?.page, 'faq');

  // Marketing dan SEO disembunyikan dari sidebar sementara
  assert.equal(
    ADMIN_NAV_DEFINITIONS.some(
      (item) => item.to.startsWith('/admin/marketing') || item.to === '/admin/seo'
    ),
    false
  );

  // Pengaturan berada tepat di bawah Pengguna
  const aksesIndex = ADMIN_NAV_DEFINITIONS.findIndex((item) => item.to === '/admin/akses');
  const pengaturanIndex = ADMIN_NAV_DEFINITIONS.findIndex((item) => item.to === '/admin/pengaturan');
  assert.ok(aksesIndex >= 0);
  assert.equal(pengaturanIndex, aksesIndex + 1);
  assert.equal(ADMIN_NAV_DEFINITIONS[pengaturanIndex]?.label, 'Pengaturan');
  assert.equal(resolveAdminHeaderBackMeta('/admin/pengaturan'), null);
  assert.equal(resolveLockedAdminAddon('/admin/pengaturan'), null);
});

test('admin-routing supports prefix-free routes on admin.shansusdzar.com', () => {
  assert.deepEqual(
    resolveProjectFormBackPath({
      isEditMode: false,
      projectId: undefined,
      existingProjectId: null,
      hostnameOverride: 'admin.shansusdzar.com',
    }),
    {
      backTo: '/proyek',
      backLabel: 'Kembali ke Daftar Proyek',
    }
  );
  assert.deepEqual(
    resolveProjectFormBackPath({
      isEditMode: true,
      projectId: 'prj-k005',
      existingProjectId: 'prj-k005',
      hostnameOverride: 'admin.shansusdzar.com',
    }),
    {
      backTo: '/proyek/prj-k005',
      backLabel: 'Kembali ke Detail Proyek',
    }
  );

  assert.equal(resolveAdminHeaderBackMeta('/', 'admin.shansusdzar.com'), null);
  assert.equal(resolveAdminHeaderBackMeta('/proyek', 'admin.shansusdzar.com'), null);
  assert.equal(
    resolveAdminHeaderBackMeta('/proyek/prj-01/edit', 'admin.shansusdzar.com')?.backTo,
    '/proyek/prj-01'
  );
  assert.equal(
    resolveAdminHeaderBackMeta('/proyek/prj-01/keuangan/transaksi/baru', 'admin.shansusdzar.com')?.backTo,
    '/proyek/prj-01?tab=keuangan'
  );
  assert.equal(resolveLockedAdminAddon('/seo')?.id, 'seo');
  assert.equal(resolveLockedAdminAddon('/proyek'), null);
});


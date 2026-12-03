import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSqlSeedFixtures } from '../helpers/sql-test-fixtures';
import {
  STATIC_MEDIA_IMAGES_ONLY_BYTES,
  STATIC_MEDIA_INVENTORY,
  STATIC_MEDIA_TOTAL_BYTES,
  STATIC_MEDIA_TOTAL_FILES,
  buildDatabaseModuleAudits,
  extractEmbeddedDataImagesStats,
  formatStorageCapacity,
  measureUtf8Bytes,
  validateOwnPasswordChange,
  validateOwnProfileInput,
} from '../../src/lib/admin-storage-audit';

test('validateOwnProfileInput validates name, email format, uniqueness, and normalizes fields', async () => {
  const { adminUsers } = await loadSqlSeedFixtures();
  const currentUser = adminUsers[0];
  const otherUser = adminUsers[1];
  assert.ok(currentUser);
  assert.ok(otherUser);

  const emptyName = validateOwnProfileInput(
    { nama: '   ', email: currentUser.email, divisi: 'Direksi' },
    currentUser.id,
    adminUsers
  );
  assert.equal(emptyName.valid, false);
  assert.ok(emptyName.fieldErrors.nama);

  const invalidEmail = validateOwnProfileInput(
    { nama: 'Budi', email: 'bukan-email', divisi: 'Direksi' },
    currentUser.id,
    adminUsers
  );
  assert.equal(invalidEmail.valid, false);
  assert.ok(invalidEmail.fieldErrors.email);

  const duplicateEmail = validateOwnProfileInput(
    { nama: 'Budi', email: otherUser.email.toUpperCase(), divisi: 'Direksi' },
    currentUser.id,
    adminUsers
  );
  assert.equal(duplicateEmail.valid, false);
  assert.ok(duplicateEmail.fieldErrors.email);

  const validSameEmail = validateOwnProfileInput(
    { nama: '  Nama Baru  ', email: ` ${currentUser.email.toUpperCase()} `, divisi: '' },
    currentUser.id,
    adminUsers
  );
  assert.equal(validSameEmail.valid, true);
  assert.deepEqual(validSameEmail.normalized, {
    nama: 'Nama Baru',
    email: currentUser.email.toLowerCase(),
    divisi: 'Tim Studio',
  });
});

test('validateOwnPasswordChange verifies current password, min length, uniqueness, and confirmation', () => {
  const wrongCurrent = validateOwnPasswordChange(
    { currentPassword: 'salah', newPassword: 'baru123', confirmPassword: 'baru123' },
    'rahasia'
  );
  assert.equal(wrongCurrent.valid, false);
  assert.ok(wrongCurrent.fieldErrors.currentPassword);

  const tooShort = validateOwnPasswordChange(
    { currentPassword: 'rahasia', newPassword: 'ab', confirmPassword: 'ab' },
    'rahasia'
  );
  assert.equal(tooShort.valid, false);
  assert.ok(tooShort.fieldErrors.newPassword);

  const sameAsOld = validateOwnPasswordChange(
    { currentPassword: 'rahasia', newPassword: 'rahasia', confirmPassword: 'rahasia' },
    'rahasia'
  );
  assert.equal(sameAsOld.valid, false);
  assert.ok(sameAsOld.fieldErrors.newPassword);

  const mismatch = validateOwnPasswordChange(
    { currentPassword: 'rahasia', newPassword: 'baru123', confirmPassword: 'beda' },
    'rahasia'
  );
  assert.equal(mismatch.valid, false);
  assert.ok(mismatch.fieldErrors.confirmPassword);

  const valid = validateOwnPasswordChange(
    { currentPassword: 'rahasia', newPassword: ' baru123 ', confirmPassword: 'baru123' },
    'rahasia'
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.formError, null);

  // Remote session mode: actualCurrentPassword is redacted (''), verifies min 6 chars on Worker
  const remoteTooShort = validateOwnPasswordChange(
    { currentPassword: 'OldPassword', newPassword: '12345', confirmPassword: '12345' },
    '',
    { isRemoteSession: true }
  );
  assert.equal(remoteTooShort.valid, false);
  assert.ok(remoteTooShort.fieldErrors.newPassword);

  const remoteValid = validateOwnPasswordChange(
    { currentPassword: 'OldPassword#1', newPassword: 'NewPassword#2', confirmPassword: 'NewPassword#2' },
    '',
    { isRemoteSession: true }
  );
  assert.equal(remoteValid.valid, true);
});

test('measureUtf8Bytes and formatStorageCapacity measure and format sizes accurately', () => {
  assert.equal(measureUtf8Bytes(''), 0);
  assert.equal(measureUtf8Bytes('abc'), 3);
  assert.equal(measureUtf8Bytes('€'), 3);

  assert.equal(formatStorageCapacity(null), '0 B');
  assert.equal(formatStorageCapacity(512), '512 B');
  assert.equal(formatStorageCapacity(2048), '2.0 KB');
  assert.equal(formatStorageCapacity(1024 * 1024 * 2.5), '2.50 MB');
  assert.equal(formatStorageCapacity(1024 * 1024 * 1024), '1.00 GB');
});

test('extractEmbeddedDataImagesStats detects nested data:image URIs and sums their UTF-8 weight', () => {
  const imgA = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4';
  const imgB = 'data:image/png;base64,iVBORw0KGgo=';
  const payload = {
    produk: [
      { id: 'p1', gambar: imgA, galeri: ['/produk/a.webp', imgB] },
      { id: 'p2', nested: { thumb: imgA } },
    ],
  };

  const stats = extractEmbeddedDataImagesStats(payload);
  assert.equal(stats.imageCount, 3);
  assert.equal(
    stats.imageBytes,
    measureUtf8Bytes(imgA) * 2 + measureUtf8Bytes(imgB)
  );
});

test('buildDatabaseModuleAudits reports all 12 modules including embedded image breakdown and static media inventory', async () => {
  const { adminUsers } = await loadSqlSeedFixtures();
  const sampleImg = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
  const rows = buildDatabaseModuleAudits({
    projects: [{ id: 'prj-1', cover: sampleImg }],
    documents: {
      quotations: [{ id: 'q-1' }],
      deliveryOrders: [],
      handoverCertificates: [],
      agreements: [],
      workOrders: [],
      artisanAgreements: [],
    },
    finance: {
      transactions: [{ id: 'tx-1' }],
      invoices: [{ id: 'inv-1' }],
    },
    catalogProducts: [{ id: 'prd-1', gambar: sampleImg }],
    portfolioProjects: [{ id: 'prt-1' }],
    newsArticles: [],
    materials: [{ id: 'mat-1' }],
    faqs: [{ id: 'faq-1' }],
    businessAndProfile: { namaMerek: 'Shansusdzar' },
    users: adminUsers,
    activityLogs: [],
    analytics: { dailyTraffic: [], monthlyArchive: [] },
    marketingAndSeo: { contacts: [] },
    marketingRecordCount: 0,
    preferencesAndSession: {
      publicPrefs: {},
      adminPrefs: {},
      cartItems: [],
      userProfile: {},
      sainAi: {},
    },
    persistedKeyLookup: (key) => key === 'shansusdzar-projects-v1',
  });

  assert.equal(rows.length, 12);
  const proyekRow = rows.find((r) => r.id === 'proyek');
  assert.ok(proyekRow);
  assert.equal(proyekRow.recordCount, 1);
  assert.equal(proyekRow.embeddedImageCount, 1);
  assert.equal(proyekRow.embeddedImageBytes, measureUtf8Bytes(sampleImg));
  assert.equal(proyekRow.totalBytes, proyekRow.textJsonBytes + proyekRow.embeddedImageBytes);
  assert.equal(proyekRow.persistedLocally, true);

  assert.ok(STATIC_MEDIA_INVENTORY.length >= 5);
  assert.ok(STATIC_MEDIA_TOTAL_BYTES > STATIC_MEDIA_IMAGES_ONLY_BYTES);
  assert.equal(STATIC_MEDIA_TOTAL_FILES, 136);
});

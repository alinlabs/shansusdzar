import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  collectProjectDeletionTargets,
  deleteProjectComprehensively,
} from '../../src/lib/project-cascade-delete';
import {
  flushIndexedDbWrites,
  resetLocalCacheMemoryForTest,
} from '../../src/lib/indexeddb-storage';
import { hydrateAllStoresFromIndexedDb } from '../../src/store/hydrate-stores';
import { useDocumentsStore } from '../../src/store/documents-store';
import { useFinanceStore } from '../../src/store/finance-store';
import { useProjectsStore } from '../../src/store/projects-store';
import { hydrateStoresFromSqlSeed } from '../helpers/sql-test-fixtures';
import type { FinanceTransaction } from '../../src/types/finance';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function setupTestWindow() {
  const g = globalThis as unknown as { window?: Record<string, unknown> };
  const prevWindow = g.window;
  const ls = createMemoryStorage();
  g.window = {
    localStorage: ls,
    sessionStorage: createMemoryStorage(),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  return {
    ls,
    restore() {
      resetLocalCacheMemoryForTest();
      if (prevWindow === undefined) {
        delete g.window;
      } else {
        g.window = prevWindow;
      }
    },
  };
}

test('collectProjectDeletionTargets identifies project products, documents, artisan contracts, invoices, and finance transactions', async () => {
  const env = setupTestWindow();
  try {
    resetLocalCacheMemoryForTest();
    await hydrateStoresFromSqlSeed();

    const projects = useProjectsStore.getState().projects;
    const docs = useDocumentsStore.getState();
    const finance = useFinanceStore.getState();

    const targetProject = projects.find((p) => p.id === 'K-003') ?? projects[0];
    assert.ok(targetProject);

    const targets = collectProjectDeletionTargets({
      project: targetProject,
      quotations: docs.quotations,
      agreements: docs.agreements,
      workOrders: docs.workOrders,
      deliveryOrders: docs.deliveryOrders,
      handoverCertificates: docs.handoverCertificates,
      artisanAgreements: docs.artisanAgreements,
      invoices: finance.invoices,
      transactions: finance.transactions,
    });

    assert.equal(targets.projectId, targetProject.id);
    assert.equal(targets.productCount, targetProject.daftarProduk?.length ?? 0);
    assert.ok(targets.quotationIds.length >= 1);
    assert.ok(targets.agreementIds.length >= 1);
    assert.ok(targets.workOrderIds.length >= 1);
    assert.ok(targets.deliveryOrderIds.length >= 1);
    assert.ok(targets.handoverCertificateIds.length >= 1);
    assert.ok(targets.invoiceIds.length >= 1);
    assert.ok(targets.transactionIds.length >= 1);
    assert.ok(
      targets.artisanAgreementIds.length >=
        docs.artisanAgreements.filter((a) => a.projectId === targetProject.id).length
    );
  } finally {
    env.restore();
  }
});

test('deleteProjectComprehensively removes target project, its documents, artisan contracts, invoices, and transactions while keeping other projects and general expenses intact', async () => {
  const env = setupTestWindow();
  try {
    resetLocalCacheMemoryForTest();
    await hydrateStoresFromSqlSeed();

    const targetId = 'K-003';
    const otherId = 'K-005';

    // Also add an unlinked general workshop transaction that must NOT be deleted
    const generalTx: FinanceTransaction = {
      id: 'fin-general-stay',
      tanggal: '2026-11-20',
      jenis: 'pengeluaran',
      kategori: 'Operasional Workshop',
      judul: 'Listrik Workshop Umum',
      referensiProyek: 'UMUM',
      pihakTerkait: 'PLN',
      metodePembayaran: 'Transfer Bank',
      nominal: 500000,
      status: 'Selesai',
      catatan: 'Biaya umum bukan per proyek',
      dibuatPada: '2026-11-20T10:00:00.000Z',
    };
    useFinanceStore.getState().upsertTransaction(generalTx);

    const beforeProjects = useProjectsStore.getState().projects.length;
    assert.ok(useProjectsStore.getState().projects.some((p) => p.id === targetId));
    assert.ok(useProjectsStore.getState().projects.some((p) => p.id === otherId));

    const result = deleteProjectComprehensively(targetId);
    assert.ok(result);
    assert.equal(result.projectId, targetId);

    const afterProjects = useProjectsStore.getState().projects;
    assert.equal(afterProjects.length, beforeProjects - 1);
    assert.equal(afterProjects.some((p) => p.id === targetId), false);
    assert.equal(afterProjects.some((p) => p.id === otherId), true);

    const afterDocs = useDocumentsStore.getState();
    assert.equal(afterDocs.quotations.some((d) => d.projectId === targetId), false);
    assert.equal(afterDocs.agreements.some((d) => d.projectId === targetId), false);
    assert.equal(afterDocs.workOrders.some((d) => d.projectId === targetId), false);
    assert.equal(afterDocs.deliveryOrders.some((d) => d.projectId === targetId), false);
    assert.equal(afterDocs.handoverCertificates.some((d) => d.projectId === targetId), false);
    assert.equal(afterDocs.artisanAgreements.some((d) => d.projectId === targetId), false);

    // Other project documents remain untouched
    assert.equal(afterDocs.quotations.some((d) => d.projectId === otherId), true);
    assert.equal(afterDocs.agreements.some((d) => d.projectId === otherId), true);

    const afterFinance = useFinanceStore.getState();
    assert.equal(afterFinance.invoices.some((i) => i.projectId === targetId), false);
    assert.equal(afterFinance.transactions.some((t) => t.projectId === targetId), false);

    // Other project finance & general expenses remain untouched
    assert.equal(afterFinance.invoices.some((i) => i.projectId === otherId), true);
    assert.equal(afterFinance.transactions.some((t) => t.id === generalTx.id), true);

    // Non-existent project returns null cleanly
    assert.equal(deleteProjectComprehensively('K-999'), null);

    // Verify persistence reload keeps deletion intact
    await flushIndexedDbWrites();
    resetLocalCacheMemoryForTest();
    await hydrateAllStoresFromIndexedDb({ timeoutMs: 0 });
    assert.equal(
      useProjectsStore.getState().projects.some((p) => p.id === targetId),
      false
    );
    assert.equal(
      useDocumentsStore.getState().quotations.some((d) => d.projectId === targetId),
      false
    );
    assert.equal(
      useFinanceStore.getState().invoices.some((i) => i.projectId === targetId),
      false
    );
  } finally {
    env.restore();
  }
});

test('proyek detail page places delete icon rightmost next to edit in header and moves Cetak Laporan Proyek card below mobile summary toggle', () => {
  const detailSrc = readProjectFile('src/pages/admin/proyek/detail.tsx');

  // Header actions order: desktop-only export -> edit link -> delete button (far right)
  const headerStart = detailSrc.indexOf('subtitle={headerClientSubtitle}');
  const headerEnd = detailSrc.indexOf('{/* Project Header Card */}');
  assert.ok(headerStart !== -1 && headerEnd > headerStart, 'Main AdminPageHeader block not found');
  const headerActions = detailSrc.slice(headerStart, headerEnd);

  const desktopExportIdx = headerActions.indexOf('hidden sm:inline-flex items-center');
  const editLinkIdx = headerActions.indexOf(
    'to={resolveAdminRoutePath(`/proyek/${project.id}/edit`)}'
  );
  const deleteBtnIdx = headerActions.indexOf('data-testid="delete-project-header-btn"');

  assert.ok(desktopExportIdx !== -1, 'Desktop-only wrapper for header export menu missing');
  assert.ok(editLinkIdx !== -1, 'Edit project link missing in header');
  assert.ok(deleteBtnIdx !== -1, 'Delete project button missing in header');
  assert.ok(
    desktopExportIdx < editLinkIdx && editLinkIdx < deleteBtnIdx,
    'Delete button must be rightmost in header actions (to the right of Edit link)'
  );
  assert.match(headerActions, /variant="danger"[\s\S]*?<Trash2[\s\S]*?label="Hapus Proyek"/);

  // Mobile report print card button placed below mobile-summary-toggle-btn and hidden on sm+
  const summaryToggleIdx = detailSrc.indexOf('data-testid="mobile-summary-toggle-btn"');
  const mobileExportCardIdx = detailSrc.indexOf('data-testid="mobile-summary-export-card"');
  const mobilePrintBtnIdx = detailSrc.indexOf('data-testid="mobile-print-report-btn"');

  assert.ok(summaryToggleIdx !== -1);
  assert.ok(mobileExportCardIdx !== -1);
  assert.ok(mobilePrintBtnIdx !== -1);
  assert.ok(
    summaryToggleIdx < mobileExportCardIdx && mobileExportCardIdx < mobilePrintBtnIdx,
    'Cetak Laporan Proyek card button must sit below Lihat/Tutup Ringkasan toggle'
  );
  assert.match(
    detailSrc.slice(Math.max(0, mobileExportCardIdx - 40), mobilePrintBtnIdx + 500),
    /sm:hidden[\s\S]*Cetak Laporan Proyek/
  );

  // Delete confirmation modal invokes deleteProjectComprehensively
  assert.match(detailSrc, /confirm-delete-project-btn/);
  assert.match(detailSrc, /deleteProjectComprehensively\(project\.id\)/);
});

test('proyek directory KPI summary card centers text on both mobile and desktop', () => {
  const indexSrc = readProjectFile('src/pages/admin/proyek/index.tsx');
  assert.match(
    indexSrc,
    /<dl className="admin-stat-grid-1x2x4 admin-stat-grid-1x2x4-lg[^"]*text-center[^"]*">\s*<div[^>]*>\s*<dt[^>]*>\s*Nilai Kontrak/
  );
});


import { create } from 'zustand';
import {
  createDataResource,
  deleteDataResource,
  getActiveSessionUserId,
  queueRemoteSync,
  updateDataResource,
} from '../lib/data-repository';
import { migrateLegacyProjectId } from '../lib/document-numbering';
import {
  DEFAULT_FINANCE_TRANSACTIONS,
  computeInvoiceProgress,
  syncInvoicesOnTransactionDelete,
  syncInvoicesOnTransactionUpsert,
} from '../lib/finance-utils';
import {
  applyInvoiceMasterStatusChange,
  applyInvoiceStageStatusChange,
  type TerminToggleTargetStatus,
} from '../lib/invoice-termin-sync';
import {
  readLocalCacheItem,
  registerStoreReloadHandler,
  subscribeLocalCacheChange,
  writeLocalCacheItem,
} from '../lib/indexeddb-storage';
import { DEFAULT_PAYMENT_SCHEME } from '../lib/payment-scheme';
import type { PaymentSchemeConfig } from '../types/cms';
import type {
  FinancePaymentMethod,
  FinanceTransaction,
  ProjectInvoice,
  ProjectInvoicePayment,
} from '../types/finance';

const SEEDED_AUTO_INVOICES: ProjectInvoice[] = [];

export const FINANCE_STORAGE_KEY = 'shansusdzar-finance-v1';

interface PersistedFinancePayload {
  schemaVersion: number;
  updatedAt: string;
  transactions: FinanceTransaction[];
  invoices: ProjectInvoice[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const CURRENT_FINANCE_SCHEMA_VERSION = 9;

function sanitizeLegacyTransactions(rawList: unknown[]): FinanceTransaction[] {
  const sanitized = rawList
    .filter((item): item is FinanceTransaction => isRecord(item) && typeof item.id === 'string')
    .filter((tx) => !(tx.id === 'fin-tx-005' && (tx.kategori as string) === 'Upah Produksi'))
    .map((tx) => {
      const migratedProjectId = migrateLegacyProjectId(tx.projectId);
      const nextKategori =
        (tx.kategori as string) === 'Upah Produksi' ? 'Operasional Workshop' : tx.kategori;
      if (migratedProjectId !== tx.projectId || nextKategori !== tx.kategori) {
        return { ...tx, projectId: migratedProjectId, kategori: nextKategori };
      }
      return tx;
    });

  const existingIds = new Set(sanitized.map((tx) => tx.id));
  const missingDefaults = DEFAULT_FINANCE_TRANSACTIONS.filter((tx) => !existingIds.has(tx.id));
  return missingDefaults.length > 0
    ? [...sanitized, ...structuredClone(missingDefaults)]
    : sanitized;
}

function sanitizeInvoiceLineAddons<T extends { tambahan?: unknown }>(item: T): T {
  const legacy = item as T & { kodeProduk?: unknown };
  const { kodeProduk: _kp, ...rest } = legacy;
  void _kp;
  if (!Array.isArray(item.tambahan)) {
    return rest as unknown as T;
  }
  return {
    ...(rest as unknown as T),
    tambahan: item.tambahan
      .filter((addon): addon is { jenis: string; biaya?: number } => isRecord(addon) && typeof addon.jenis === 'string')
      .map((addon) => ({
        jenis: addon.jenis.trim(),
        biaya: Math.max(0, Math.round(Number(addon.biaya) || 0)),
      })),
  };
}

function hydrateSeededInvoices(existing: ProjectInvoice[]): ProjectInvoice[] {
  const hydrated = existing.map((inv) => {
    const legacy = inv as ProjectInvoice & { kodeKlien?: string };
    const { kodeKlien: _kk, ...cleanInv } = legacy;
    void _kk;

    const seed = SEEDED_AUTO_INVOICES.find(
      (item) => item.id === cleanInv.id || (cleanInv.projectId && item.projectId === cleanInv.projectId)
    );

    const rincianSource =
      cleanInv.rincianItem && cleanInv.rincianItem.length > 0
        ? cleanInv.rincianItem
        : seed?.rincianItem;

    const mergedBase: ProjectInvoice = {
      ...cleanInv,
      ...(rincianSource ? { rincianItem: rincianSource.map(sanitizeInvoiceLineAddons) } : {}),
      tanggalTermin:
        cleanInv.tanggalTermin && cleanInv.tanggalTermin.length > 0
          ? cleanInv.tanggalTermin
          : seed?.tanggalTermin
            ? structuredClone(seed.tanggalTermin)
            : cleanInv.tanggalTermin,
      riwayatPembayaran:
        seed && seed.riwayatPembayaran.length > (cleanInv.riwayatPembayaran?.length ?? 0)
          ? structuredClone(seed.riwayatPembayaran)
          : cleanInv.riwayatPembayaran ?? [],
    };
    return {
      ...mergedBase,
      status: computeInvoiceProgress(mergedBase).computedStatus,
    };
  });
  const coveredProjectIds = new Set(
    hydrated.map((inv) => inv.projectId).filter((id): id is string => Boolean(id))
  );
  const missing = SEEDED_AUTO_INVOICES.filter(
    (seed) => seed.projectId && !coveredProjectIds.has(seed.projectId)
  );
  return missing.length > 0 ? [...hydrated, ...structuredClone(missing)] : hydrated;
}

function loadFinanceState(): PersistedFinancePayload {
  const fallback: PersistedFinancePayload = {
    schemaVersion: CURRENT_FINANCE_SCHEMA_VERSION,
    updatedAt: '2026-11-25T09:00:00.000Z',
    transactions: structuredClone(DEFAULT_FINANCE_TRANSACTIONS),
    invoices: structuredClone(SEEDED_AUTO_INVOICES),
  };

  if (typeof window === 'undefined') return fallback;

  try {
    const raw = readLocalCacheItem(FINANCE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (
      !isRecord(parsed) ||
      (parsed.schemaVersion !== 7 &&
        parsed.schemaVersion !== 8 &&
        parsed.schemaVersion !== CURRENT_FINANCE_SCHEMA_VERSION)
    ) {
      return fallback;
    }

    const rawTransactions = Array.isArray(parsed.transactions) ? parsed.transactions : null;
    const transactions = rawTransactions
      ? parsed.schemaVersion !== CURRENT_FINANCE_SCHEMA_VERSION
        ? sanitizeLegacyTransactions(rawTransactions)
        : (rawTransactions as FinanceTransaction[])
      : fallback.transactions;

    const baseInvoices = Array.isArray(parsed.invoices)
      ? (parsed.invoices as ProjectInvoice[]).map((inv) => ({
          ...inv,
          projectId: migrateLegacyProjectId(inv.projectId),
        }))
      : fallback.invoices;
    const invoices =
      parsed.schemaVersion !== CURRENT_FINANCE_SCHEMA_VERSION
        ? hydrateSeededInvoices(baseInvoices)
        : baseInvoices;
    const updatedAt =
      typeof parsed.updatedAt === 'string' ? parsed.updatedAt : fallback.updatedAt;

    const migrated: PersistedFinancePayload = {
      schemaVersion: CURRENT_FINANCE_SCHEMA_VERSION,
      updatedAt,
      transactions,
      invoices,
    };
    if (parsed.schemaVersion !== CURRENT_FINANCE_SCHEMA_VERSION) {
      saveFinanceState(migrated);
    }
    return migrated;
  } catch {
    return fallback;
  }
}

function saveFinanceState(payload: PersistedFinancePayload): void {
  if (typeof window === 'undefined') return;
  try {
    writeLocalCacheItem(FINANCE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage serialization errors
  }
}

export interface RecordInvoicePaymentInput {
  invoiceId: string;
  date: string;
  label: string;
  amount: number;
  paymentMethod: FinancePaymentMethod;
  notes: string;
  alsoRecordCashTransaction: boolean;
}

interface FinanceStoreState extends PersistedFinancePayload {
  upsertTransaction: (transaction: FinanceTransaction) => void;
  deleteTransaction: (transactionId: string) => void;
  upsertProjectInvoice: (invoice: ProjectInvoice) => void;
  recordInvoicePayment: (input: RecordInvoicePaymentInput) => void;
  setInvoiceTerminStageStatus: (
    invoiceId: string,
    stageIndex: number,
    targetStatus: TerminToggleTargetStatus,
    paymentScheme?: PaymentSchemeConfig
  ) => void;
  setInvoiceMasterPaymentStatus: (
    invoiceId: string,
    targetStatus: TerminToggleTargetStatus,
    paymentScheme?: PaymentSchemeConfig
  ) => void;
  deleteProjectInvoice: (invoiceId: string) => void;
  deleteFinanceRecordsByIds: (ids: {
    invoiceIds?: readonly string[];
    transactionIds?: readonly string[];
  }) => void;
  replaceFinanceFromRemote: (payload: {
    transactions?: FinanceTransaction[];
    invoices?: ProjectInvoice[];
  }) => void;
  reloadFromStorage: () => void;
  resetFinanceDefaults: () => void;
}

function persistFromState(state: FinanceStoreState): void {
  saveFinanceState({
    schemaVersion: CURRENT_FINANCE_SCHEMA_VERSION,
    updatedAt: state.updatedAt,
    transactions: state.transactions,
    invoices: state.invoices,
  });
}

const initialFinance = loadFinanceState();

export const useFinanceStore = create<FinanceStoreState>((set, get) => ({
  ...initialFinance,

  upsertTransaction: (transaction) => {
    const state = get();
    const existingTx = state.transactions.find((item) => item.id === transaction.id);
    const exists = Boolean(existingTx);
    const ownerId =
      transaction.createdByUserId ??
      existingTx?.createdByUserId ??
      getActiveSessionUserId() ??
      null;
    const stampedTx: FinanceTransaction = {
      ...transaction,
      ...(ownerId ? { createdByUserId: ownerId } : {}),
    };
    const nextTransactions = exists
      ? state.transactions.map((item) => (item.id === stampedTx.id ? stampedTx : item))
      : [stampedTx, ...state.transactions];
    const nextInvoices = syncInvoicesOnTransactionUpsert(
      state.invoices,
      state.transactions,
      stampedTx,
      DEFAULT_PAYMENT_SCHEME
    );

    set({
      updatedAt: new Date().toISOString(),
      transactions: nextTransactions,
      invoices: nextInvoices,
    });
    persistFromState(get());

    const changedInvoices = nextInvoices.filter((inv, idx) => inv !== state.invoices[idx]);
    queueRemoteSync(async () => {
      if (exists) {
        await updateDataResource({ resource: 'transactions', itemId: stampedTx.id, payload: stampedTx });
      } else {
        await createDataResource({ resource: 'transactions', payload: stampedTx });
      }
      for (const inv of changedInvoices) {
        await updateDataResource({ resource: 'invoices', itemId: inv.id, payload: inv });
      }
    });
  },

  deleteTransaction: (transactionId) => {
    const state = get();
    const deletedTx = state.transactions.find((item) => item.id === transactionId);
    const nextTransactions = state.transactions.filter((item) => item.id !== transactionId);
    const nextInvoices = syncInvoicesOnTransactionDelete(state.invoices, deletedTx);

    set({
      updatedAt: new Date().toISOString(),
      transactions: nextTransactions,
      invoices: nextInvoices,
    });
    persistFromState(get());

    const changedInvoices = nextInvoices.filter((inv, idx) => inv !== state.invoices[idx]);
    queueRemoteSync(async () => {
      await deleteDataResource({ resource: 'transactions', itemId: transactionId });
      for (const inv of changedInvoices) {
        await updateDataResource({ resource: 'invoices', itemId: inv.id, payload: inv });
      }
    });
  },

  upsertProjectInvoice: (invoice) => {
    const state = get();
    const existingInv = state.invoices.find((item) => item.id === invoice.id);
    const exists = Boolean(existingInv);
    const ownerId =
      invoice.createdByUserId ??
      existingInv?.createdByUserId ??
      getActiveSessionUserId() ??
      null;
    const progress = computeInvoiceProgress(invoice);
    const normalized: ProjectInvoice = {
      ...invoice,
      status: progress.computedStatus,
      ...(ownerId ? { createdByUserId: ownerId } : {}),
    };
    const nextInvoices = exists
      ? state.invoices.map((item) => (item.id === normalized.id ? normalized : item))
      : [normalized, ...state.invoices];

    set({
      updatedAt: new Date().toISOString(),
      invoices: nextInvoices,
    });
    persistFromState(get());

    queueRemoteSync(() =>
      exists
        ? updateDataResource({ resource: 'invoices', itemId: normalized.id, payload: normalized })
        : createDataResource({ resource: 'invoices', payload: normalized })
    );
  },

  recordInvoicePayment: (input) => {
    const state = get();
    const target = state.invoices.find((item) => item.id === input.invoiceId);
    if (!target || input.amount <= 0) return;

    const payment: ProjectInvoicePayment = {
      id: `pay-${Date.now()}`,
      tanggal: input.date,
      label: input.label.trim() || 'Pembayaran Termin',
      nominal: Math.round(input.amount),
      metodePembayaran: input.paymentMethod,
      catatan: input.notes.trim(),
    };

    const nextPayments = [...target.riwayatPembayaran, payment];
    const updatedInvoiceDraft: ProjectInvoice = {
      ...target,
      riwayatPembayaran: nextPayments,
    };
    const progress = computeInvoiceProgress(updatedInvoiceDraft);
    const updatedInvoice: ProjectInvoice = {
      ...updatedInvoiceDraft,
      status: progress.computedStatus,
    };

    const nextInvoices = state.invoices.map((inv) =>
      inv.id === updatedInvoice.id ? updatedInvoice : inv
    );

    const activeUserId = getActiveSessionUserId();
    let createdCashTx: FinanceTransaction | null = null;
    let nextTransactions = state.transactions;
    if (input.alsoRecordCashTransaction) {
      const labelLower = payment.label.toLowerCase();
      const category =
        progress.computedStatus === 'Lunas' ||
        labelLower.includes('serah terima') ||
        labelLower.includes('termin 4') ||
        labelLower.includes('bast') ||
        labelLower.includes('pelunasan')
          ? 'Pelunasan Proyek'
          : labelLower.includes('down payment') ||
              labelLower.includes('termin 1') ||
              labelLower.includes('dp') ||
              labelLower.includes('uang muka')
            ? 'DP Proyek'
            : 'Termin Proyek';

      createdCashTx = {
        id: `fin-tx-${Date.now()}`,
        projectId: target.projectId,
        tanggal: payment.tanggal,
        jenis: 'pemasukan',
        kategori: category,
        judul: `${payment.label} — ${target.namaProyek}`,
        referensiProyek: target.nomorInvoice,
        pihakTerkait: target.namaKlien,
        metodePembayaran: payment.metodePembayaran,
        nominal: payment.nominal,
        status: 'Selesai',
        catatan: payment.catatan || `Pembayaran otomatis dari modul tagihan ${target.nomorInvoice}.`,
        dibuatPada: new Date().toISOString(),
        ...(activeUserId ? { createdByUserId: activeUserId } : {}),
      };
      nextTransactions = [createdCashTx, ...state.transactions];
    }

    set({
      updatedAt: new Date().toISOString(),
      invoices: nextInvoices,
      transactions: nextTransactions,
    });
    persistFromState(get());

    queueRemoteSync(async () => {
      await updateDataResource({ resource: 'invoices', itemId: updatedInvoice.id, payload: updatedInvoice });
      if (createdCashTx) {
        await createDataResource({ resource: 'transactions', payload: createdCashTx });
      }
    });
  },

  setInvoiceTerminStageStatus: (invoiceId, stageIndex, targetStatus, paymentScheme) => {
    const state = get();
    const target = state.invoices.find((item) => item.id === invoiceId);
    if (!target) return;

    const result = applyInvoiceStageStatusChange({
      invoice: target,
      transactions: state.transactions,
      stageIndex,
      targetStatus,
      paymentScheme,
    });
    if (!result.changed) return;

    const prevIds = new Set(state.transactions.map((t) => t.id));
    const nextIds = new Set(result.transactions.map((t) => t.id));
    const addedTxs = result.transactions.filter((t) => !prevIds.has(t.id));
    const removedTxIds = state.transactions.filter((t) => !nextIds.has(t.id)).map((t) => t.id);

    set({
      updatedAt: new Date().toISOString(),
      invoices: state.invoices.map((inv) =>
        inv.id === result.invoice.id ? result.invoice : inv
      ),
      transactions: result.transactions,
    });
    persistFromState(get());

    queueRemoteSync(async () => {
      await updateDataResource({ resource: 'invoices', itemId: result.invoice.id, payload: result.invoice });
      for (const id of removedTxIds) {
        await deleteDataResource({ resource: 'transactions', itemId: id });
      }
      for (const tx of addedTxs) {
        await createDataResource({ resource: 'transactions', payload: tx });
      }
    });
  },

  setInvoiceMasterPaymentStatus: (invoiceId, targetStatus, paymentScheme) => {
    const state = get();
    const target = state.invoices.find((item) => item.id === invoiceId);
    if (!target) return;

    const result = applyInvoiceMasterStatusChange({
      invoice: target,
      transactions: state.transactions,
      targetStatus,
      paymentScheme,
    });
    if (!result.changed) return;

    const prevIds = new Set(state.transactions.map((t) => t.id));
    const nextIds = new Set(result.transactions.map((t) => t.id));
    const addedTxs = result.transactions.filter((t) => !prevIds.has(t.id));
    const removedTxIds = state.transactions.filter((t) => !nextIds.has(t.id)).map((t) => t.id);

    set({
      updatedAt: new Date().toISOString(),
      invoices: state.invoices.map((inv) =>
        inv.id === result.invoice.id ? result.invoice : inv
      ),
      transactions: result.transactions,
    });
    persistFromState(get());

    queueRemoteSync(async () => {
      await updateDataResource({ resource: 'invoices', itemId: result.invoice.id, payload: result.invoice });
      for (const id of removedTxIds) {
        await deleteDataResource({ resource: 'transactions', itemId: id });
      }
      for (const tx of addedTxs) {
        await createDataResource({ resource: 'transactions', payload: tx });
      }
    });
  },

  deleteProjectInvoice: (invoiceId) => {
    set({
      updatedAt: new Date().toISOString(),
      invoices: get().invoices.filter((inv) => inv.id !== invoiceId),
    });
    persistFromState(get());

    queueRemoteSync(() => deleteDataResource({ resource: 'invoices', itemId: invoiceId }));
  },

  deleteFinanceRecordsByIds: (ids) => {
    const invoiceSet = new Set(ids.invoiceIds ?? []);
    const txSet = new Set(ids.transactionIds ?? []);
    const state = get();
    const removedTxs = txSet.size > 0 ? state.transactions.filter((tx) => txSet.has(tx.id)) : [];
    const nextTransactions =
      txSet.size > 0
        ? state.transactions.filter((tx) => !txSet.has(tx.id))
        : state.transactions;

    let nextInvoices = state.invoices;
    for (const removedTx of removedTxs) {
      nextInvoices = syncInvoicesOnTransactionDelete(nextInvoices, removedTx);
    }
    if (invoiceSet.size > 0) {
      nextInvoices = nextInvoices.filter((inv) => !invoiceSet.has(inv.id));
    }

    set({
      updatedAt: new Date().toISOString(),
      transactions: nextTransactions,
      invoices: nextInvoices,
    });
    persistFromState(get());

    queueRemoteSync(async () => {
      for (const id of txSet) {
        await deleteDataResource({ resource: 'transactions', itemId: id });
      }
      for (const id of invoiceSet) {
        await deleteDataResource({ resource: 'invoices', itemId: id });
      }
    });
  },

  replaceFinanceFromRemote: (payload) => {
    const state = get();
    const next: PersistedFinancePayload = {
      schemaVersion: CURRENT_FINANCE_SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
      transactions: Array.isArray(payload.transactions) ? payload.transactions : state.transactions,
      invoices: Array.isArray(payload.invoices) ? payload.invoices : state.invoices,
    };
    saveFinanceState(next);
    set(next);
  },

  reloadFromStorage: () => {
    set(loadFinanceState());
  },

  resetFinanceDefaults: () => {
    set({
      updatedAt: new Date().toISOString(),
      transactions: structuredClone(DEFAULT_FINANCE_TRANSACTIONS),
      invoices: structuredClone(SEEDED_AUTO_INVOICES),
    });
    persistFromState(get());
  },
}));

registerStoreReloadHandler(() => {
  useFinanceStore.getState().reloadFromStorage();
});

if (typeof window !== 'undefined') {
  subscribeLocalCacheChange(FINANCE_STORAGE_KEY, () => {
    useFinanceStore.setState(loadFinanceState());
  });
}

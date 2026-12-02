import type { PaymentSchemeConfig, PaymentSchemeStage } from '../types/cms';

export const DEFAULT_PAYMENT_SCHEME_TITLE = 'Skema Pembayaran Shansus Dzar Indonesia';
export const DEFAULT_PAYMENT_SCHEME_NOTE =
  'Pembayaran dilakukan bertahap sesuai progres pengerjaan dan hanya sah melalui rekening resmi yang tercantum pada invoice workshop.';

const DEFAULT_STAGE_IDS = [
  'termin-dp',
  'termin-produksi',
  'termin-pra-instalasi',
  'termin-bast',
] as const;

interface RawPaymentSchemeJsonStage {
  tahap?: string;
  nama?: string;
  persentase?: number | string;
  ketentuan?: string;
  keterangan?: string;
  id?: string;
  urutan?: number;
}

const DEFAULT_PAYMENT_SCHEME_SEED: readonly {
  tahap: string;
  persentase: number;
  ketentuan: string;
}[] = [
  {
    tahap: 'Down Payment',
    persentase: 30,
    ketentuan: 'Saat kontrak ditandatangani dan disepakati.',
  },
  {
    tahap: 'Progress Produksi',
    persentase: 40,
    ketentuan: 'Saat produksi sudah berjalan 50% progress.',
  },
  {
    tahap: 'Pra-Instalasi',
    persentase: 20,
    ketentuan: 'Setelah produksi selesai dan siap diinstal atau sebelum diinstal.',
  },
  {
    tahap: 'Serah Terima',
    persentase: 10,
    ketentuan: 'Sebagai masa tunggu revisi atau perbaikan, dibayar saat penandatanganan BAST.',
  },
];

export function stripPaymentStageTerminPrefix(rawName: string): string {
  return rawName
    .trim()
    .replace(/^termin\s*\d*\s*[:\-–.]\s*/i, '')
    .replace(/^termin\s+\d+$/i, '')
    .trim();
}

export function formatPaymentStageTerminName(rawName: string, order: number): string {
  const cleanTitle = stripPaymentStageTerminPrefix(rawName);
  const safeOrder = Number.isFinite(order) && order >= 1 ? Math.floor(order) : 1;
  return cleanTitle ? `Termin ${safeOrder} : ${cleanTitle}` : `Termin ${safeOrder}`;
}

export function buildPaymentSchemeFromSeedList(rawStages: unknown): PaymentSchemeConfig {
  const list = Array.isArray(rawStages) ? (rawStages as RawPaymentSchemeJsonStage[]) : [];
  const tahapan: PaymentSchemeStage[] = [];

  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    const rawName = String(item.tahap ?? item.nama ?? '').trim();
    const rawPct = typeof item.persentase === 'number' ? item.persentase : Number(item.persentase);
    const rawDesc = String(item.ketentuan ?? item.keterangan ?? '').trim();
    if (!rawName || !Number.isFinite(rawPct) || rawPct < 0 || rawPct > 100) continue;
    const order =
      typeof item.urutan === 'number' && Number.isFinite(item.urutan) && item.urutan >= 1
        ? Math.floor(item.urutan)
        : tahapan.length + 1;
    tahapan.push({
      id:
        typeof item.id === 'string' && item.id.trim().length > 0
          ? item.id.trim()
          : DEFAULT_STAGE_IDS[tahapan.length] ?? `termin-${tahapan.length + 1}`,
      urutan: order,
      nama: formatPaymentStageTerminName(rawName, order),
      persentase: Math.round(rawPct * 100) / 100,
      keterangan: rawDesc,
    });
  }

  if (tahapan.length === 0) {
    return {
      judul: DEFAULT_PAYMENT_SCHEME_TITLE,
      catatan: DEFAULT_PAYMENT_SCHEME_NOTE,
      tahapan: DEFAULT_PAYMENT_SCHEME_SEED.map((item, idx) => ({
        id: DEFAULT_STAGE_IDS[idx] ?? `termin-${idx + 1}`,
        urutan: idx + 1,
        nama: formatPaymentStageTerminName(item.tahap, idx + 1),
        persentase: item.persentase,
        keterangan: item.ketentuan,
      })),
    };
  }

  return {
    judul: DEFAULT_PAYMENT_SCHEME_TITLE,
    catatan: DEFAULT_PAYMENT_SCHEME_NOTE,
    tahapan: [...tahapan]
      .sort((a, b) => a.urutan - b.urutan)
      .map((stage, idx) => ({
        ...stage,
        urutan: idx + 1,
        nama: formatPaymentStageTerminName(stage.nama, idx + 1),
      })),
  };
}

export const DEFAULT_PAYMENT_SCHEME: PaymentSchemeConfig =
  buildPaymentSchemeFromSeedList(DEFAULT_PAYMENT_SCHEME_SEED);

export interface PaymentSchemeBreakdownItem extends PaymentSchemeStage {
  amount: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sanitizePaymentScheme(
  raw: unknown,
  fallback: PaymentSchemeConfig = DEFAULT_PAYMENT_SCHEME
): PaymentSchemeConfig {
  const rawStages = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.tahapan)
      ? raw.tahapan
      : null;

  if (!rawStages) {
    return structuredClone(fallback);
  }

  const parsedStages: PaymentSchemeStage[] = [];

  for (let i = 0; i < rawStages.length; i += 1) {
    const item = rawStages[i];
    if (!isRecord(item)) continue;
    const rawName =
      typeof item.nama === 'string'
        ? item.nama
        : typeof item.tahap === 'string'
          ? item.tahap
          : '';
    const rawDesc =
      typeof item.keterangan === 'string'
        ? item.keterangan
        : typeof item.ketentuan === 'string'
          ? item.ketentuan
          : '';
    const cleanTitle = stripPaymentStageTerminPrefix(rawName);
    const keterangan = rawDesc.trim();
    const rawPct = typeof item.persentase === 'number' ? item.persentase : Number(item.persentase);
    if (!cleanTitle || !Number.isFinite(rawPct) || rawPct < 0 || rawPct > 100) continue;

    const rawNominal =
      typeof item.nominal === 'number'
        ? item.nominal
        : item.nominal !== undefined && item.nominal !== null && item.nominal !== ''
          ? Number(item.nominal)
          : NaN;
    const cleanNominal =
      Number.isFinite(rawNominal) && rawNominal >= 0 ? Math.round(rawNominal) : undefined;

    parsedStages.push({
      id:
        typeof item.id === 'string' && item.id.trim().length > 0
          ? item.id.trim()
          : DEFAULT_STAGE_IDS[i] ?? `termin-${i + 1}`,
      urutan:
        typeof item.urutan === 'number' && Number.isFinite(item.urutan)
          ? item.urutan
          : i + 1,
      nama: cleanTitle,
      persentase: Math.round(rawPct * 100) / 100,
      ...(cleanNominal !== undefined ? { nominal: cleanNominal } : {}),
      keterangan,
    });
  }

  if (parsedStages.length === 0) {
    return structuredClone(fallback);
  }

  const ordered = [...parsedStages]
    .sort((a, b) => a.urutan - b.urutan)
    .map((stage, idx) => ({
      ...stage,
      urutan: idx + 1,
      nama: formatPaymentStageTerminName(stage.nama, idx + 1),
    }));

  return {
    judul: DEFAULT_PAYMENT_SCHEME_TITLE,
    catatan: DEFAULT_PAYMENT_SCHEME_NOTE,
    tahapan: ordered,
  };
}

export function computePaymentSchemeTotalPercent(
  stages: readonly Pick<PaymentSchemeStage, 'persentase'>[]
): number {
  const sum = stages.reduce(
    (acc, stage) => acc + (Number.isFinite(stage.persentase) ? stage.persentase : 0),
    0
  );
  return Math.round(sum * 100) / 100;
}

export function resolvePaymentSchemeDpPercentage(
  scheme?: PaymentSchemeConfig | null,
  fallbackPercent = 30
): number {
  const firstStage = scheme?.tahapan?.[0];
  if (
    firstStage &&
    typeof firstStage.persentase === 'number' &&
    Number.isFinite(firstStage.persentase) &&
    firstStage.persentase > 0 &&
    firstStage.persentase <= 100
  ) {
    return firstStage.persentase;
  }
  return fallbackPercent;
}

export function calculatePaymentSchemeBreakdown(
  totalAmount: number | null | undefined,
  scheme: PaymentSchemeConfig = DEFAULT_PAYMENT_SCHEME
): PaymentSchemeBreakdownItem[] {
  const orderedStages = [...(scheme.tahapan ?? [])]
    .sort((a, b) => a.urutan - b.urutan);

  if (typeof totalAmount !== 'number' || !Number.isFinite(totalAmount) || totalAmount <= 0) {
    return orderedStages.map((stage) => ({
      ...stage,
      amount:
        typeof stage.nominal === 'number' && Number.isFinite(stage.nominal) && stage.nominal >= 0
          ? Math.round(stage.nominal)
          : null,
    }));
  }

  const roundedTotal = Math.round(totalAmount);
  const allHaveExplicitNominal =
    orderedStages.length > 0 &&
    orderedStages.every(
      (stage) =>
        typeof stage.nominal === 'number' && Number.isFinite(stage.nominal) && stage.nominal >= 0
    );

  if (allHaveExplicitNominal) {
    return orderedStages.map((stage) => ({
      ...stage,
      amount: Math.round(stage.nominal ?? 0),
    }));
  }

  const totalPct = computePaymentSchemeTotalPercent(orderedStages);
  const exactSumTarget = Math.abs(totalPct - 100) < 0.01;
  let allocatedSoFar = 0;

  return orderedStages.map((stage, idx) => {
    const isLast = idx === orderedStages.length - 1;
    const amount =
      typeof stage.nominal === 'number' && Number.isFinite(stage.nominal) && stage.nominal >= 0
        ? Math.round(stage.nominal)
        : exactSumTarget && isLast
          ? Math.max(0, roundedTotal - allocatedSoFar)
          : Math.round((roundedTotal * stage.persentase) / 100);
    allocatedSoFar += amount;
    return {
      ...stage,
      amount,
    };
  });
}

export function formatPaymentSchemeSummary(
  scheme: PaymentSchemeConfig = DEFAULT_PAYMENT_SCHEME
): string {
  const ordered = [...(scheme.tahapan ?? [])].sort((a, b) => a.urutan - b.urutan);
  if (ordered.length === 0) return '';
  return ordered
    .map((stage) => `${stage.nama} ${stage.persentase}% (${stage.keterangan.replace(/\.$/, '')})`)
    .join(' · ');
}

export function clonePaymentSchemeStages(
  scheme?: PaymentSchemeConfig | null
): PaymentSchemeStage[] {
  const resolved =
    scheme && Array.isArray(scheme.tahapan) && scheme.tahapan.length > 0
      ? scheme
      : DEFAULT_PAYMENT_SCHEME;
  return [...resolved.tahapan]
    .sort((a, b) => a.urutan - b.urutan)
    .map((stage, idx) => ({
      ...stage,
      urutan: idx + 1,
      nama: formatPaymentStageTerminName(stage.nama, idx + 1),
    }));
}

export function resolveEffectivePaymentScheme(
  stages?: readonly PaymentSchemeStage[] | null,
  fallbackScheme: PaymentSchemeConfig = DEFAULT_PAYMENT_SCHEME,
  customNote?: string
): PaymentSchemeConfig {
  if (Array.isArray(stages) && stages.length > 0) {
    return sanitizePaymentScheme(
      {
        judul: fallbackScheme.judul,
        catatan: customNote?.trim() || fallbackScheme.catatan,
        tahapan: stages,
      },
      fallbackScheme
    );
  }
  return sanitizePaymentScheme(fallbackScheme, DEFAULT_PAYMENT_SCHEME);
}

export function deriveLegacyThreeStagePercentages(
  stages: readonly PaymentSchemeStage[]
): {
  persenDp: number;
  persenProgres: number;
  persenPelunasan: number;
} {
  const ordered = [...stages].sort((a, b) => a.urutan - b.urutan);
  if (ordered.length === 0) {
    return { persenDp: 30, persenProgres: 60, persenPelunasan: 10 };
  }
  if (ordered.length === 1) {
    return { persenDp: Math.round(ordered[0].persentase), persenProgres: 0, persenPelunasan: 0 };
  }
  const persenDp = Math.round(ordered[0].persentase);
  const persenPelunasan = Math.round(ordered[ordered.length - 1].persentase);
  const middleSum = ordered
    .slice(1, -1)
    .reduce((sum, stage) => sum + stage.persentase, 0);
  return {
    persenDp,
    persenProgres: Math.round(middleSum),
    persenPelunasan,
  };
}

export function buildAgreementPaymentClauseText(
  stages: readonly PaymentSchemeStage[],
  note?: string
): string {
  const ordered = [...stages].sort((a, b) => a.urutan - b.urutan);
  if (ordered.length === 0) {
    return 'Pembayaran dilakukan bertahap sesuai kesepakatan kontrak dan rekening resmi workshop.';
  }
  const stageList = ordered
    .map(
      (stage) =>
        `${stage.nama} sebesar ${stage.persentase}% (${stage.keterangan.replace(/\.$/, '')})`
    )
    .join('; ');
  const suffix = note?.trim() ? ` ${note.trim()}` : '';
  return `Total nilai pekerjaan disepakati sebesar nilai kontrak tercantum dengan sistem pembayaran bertahap sesuai skema resmi workshop: ${stageList}.${suffix}`;
}

export type EvaluatedPaymentStageStatus = 'Lunas' | 'Sebagian' | 'Belum Dibayar';

export interface EvaluatedPaymentStage extends PaymentSchemeStage {
  targetAmount: number;
  paidAmount: number;
  remainingAmount: number;
  progressPercent: number;
  status: EvaluatedPaymentStageStatus;
}

export interface EvaluatedInvoicePaymentSchedule {
  scheme: PaymentSchemeConfig;
  totalContract: number;
  totalPaid: number;
  remainingTotal: number;
  stages: EvaluatedPaymentStage[];
  nextStage: EvaluatedPaymentStage | null;
  finalStage: EvaluatedPaymentStage | null;
}

export function matchPaymentStageIndex(
  payment: { label?: string; stageId?: string },
  stages: readonly Pick<PaymentSchemeStage, 'id' | 'urutan' | 'nama'>[]
): number {
  if (payment.stageId) {
    const byId = stages.findIndex((s) => s.id === payment.stageId);
    if (byId >= 0) return byId;
  }

  const label = payment.label?.trim();
  if (!label) return -1;

  const terminMatch = /\btermin\s*(\d+)\b/i.exec(label);
  if (terminMatch) {
    const num = Number(terminMatch[1]);
    if (Number.isInteger(num) && num >= 1 && num <= stages.length) {
      return num - 1;
    }
  }

  const lower = label.toLowerCase();
  const byTitle = stages.findIndex((s) => {
    const clean = stripPaymentStageTerminPrefix(s.nama).toLowerCase();
    return clean.length >= 4 && lower.includes(clean);
  });
  return byTitle;
}

export function evaluateInvoicePaymentSchedule(
  totalContract: number,
  payments: readonly { nominal: number; label?: string; stageId?: string }[],
  scheme: PaymentSchemeConfig = DEFAULT_PAYMENT_SCHEME
): EvaluatedInvoicePaymentSchedule {
  const cleanTotal = Math.max(0, Math.round(Number.isFinite(totalContract) ? totalContract : 0));
  const totalPaid = payments.reduce(
    (sum, item) => sum + Math.max(0, Math.round(Number.isFinite(item.nominal) ? item.nominal : 0)),
    0
  );
  const breakdown = calculatePaymentSchemeBreakdown(cleanTotal, scheme);

  const stagePaid = breakdown.map(() => 0);
  let unallocatedPool = 0;

  for (const payment of payments) {
    const amount = Math.max(
      0,
      Math.round(Number.isFinite(payment.nominal) ? payment.nominal : 0)
    );
    if (amount <= 0) continue;

    const matchedIdx = matchPaymentStageIndex(payment, breakdown);
    if (matchedIdx >= 0) {
      const target = Math.max(0, breakdown[matchedIdx].amount ?? 0);
      const room = Math.max(0, target - stagePaid[matchedIdx]);
      const assigned = Math.min(amount, room);
      stagePaid[matchedIdx] += assigned;
      unallocatedPool += amount - assigned;
    } else {
      unallocatedPool += amount;
    }
  }

  for (let i = 0; i < breakdown.length && unallocatedPool > 0; i += 1) {
    const target = Math.max(0, breakdown[i].amount ?? 0);
    const room = Math.max(0, target - stagePaid[i]);
    if (room <= 0) continue;
    const take = Math.min(unallocatedPool, room);
    stagePaid[i] += take;
    unallocatedPool -= take;
  }

  const stages: EvaluatedPaymentStage[] = breakdown.map((stage, idx) => {
    const targetAmount = Math.max(0, stage.amount ?? 0);
    const paidAmount = stagePaid[idx] ?? 0;
    const remainingAmount = Math.max(0, targetAmount - paidAmount);
    const progressPercent =
      targetAmount > 0 ? Math.min(100, Math.round((paidAmount / targetAmount) * 100)) : 0;

    let status: EvaluatedPaymentStageStatus = 'Belum Dibayar';
    if (targetAmount > 0 && remainingAmount === 0) {
      status = 'Lunas';
    } else if (paidAmount > 0) {
      status = 'Sebagian';
    }

    return {
      id: stage.id,
      urutan: stage.urutan,
      nama: stage.nama,
      persentase: stage.persentase,
      keterangan: stage.keterangan,
      targetAmount,
      paidAmount,
      remainingAmount,
      progressPercent,
      status,
    };
  });

  const nextStage = stages.find((s) => s.remainingAmount > 0) ?? null;
  const finalStage = stages.length > 0 ? stages[stages.length - 1] : null;

  return {
    scheme,
    totalContract: cleanTotal,
    totalPaid,
    remainingTotal: Math.max(0, cleanTotal - totalPaid),
    stages,
    nextStage,
    finalStage,
  };
}

export interface StageReceivableSummary {
  stageId: string;
  urutan: number;
  nama: string;
  persentase: number;
  keterangan: string;
  totalTarget: number;
  totalCollected: number;
  totalRemaining: number;
  pendingInvoiceCount: number;
}

export function computeFinanceScheduleSummary(
  invoices: readonly {
    nilaiTotalKontrak: number;
    riwayatPembayaran: readonly { nominal: number }[];
    skemaPembayaran?: PaymentSchemeStage[];
  }[],
  fallbackScheme: PaymentSchemeConfig = DEFAULT_PAYMENT_SCHEME
): StageReceivableSummary[] {
  const orderedFallback = clonePaymentSchemeStages(fallbackScheme);
  const stageBuckets = new Map<string, StageReceivableSummary>();

  for (const stage of orderedFallback) {
    stageBuckets.set(stage.id, {
      stageId: stage.id,
      urutan: stage.urutan,
      nama: stage.nama,
      persentase: stage.persentase,
      keterangan: stage.keterangan,
      totalTarget: 0,
      totalCollected: 0,
      totalRemaining: 0,
      pendingInvoiceCount: 0,
    });
  }

  for (const inv of invoices) {
    const effective = resolveEffectivePaymentScheme(inv.skemaPembayaran, fallbackScheme);
    const evaluated = evaluateInvoicePaymentSchedule(
      inv.nilaiTotalKontrak,
      inv.riwayatPembayaran,
      effective
    );

    for (const st of evaluated.stages) {
      const existing = stageBuckets.get(st.id);
      if (existing) {
        existing.totalTarget += st.targetAmount;
        existing.totalCollected += st.paidAmount;
        existing.totalRemaining += st.remainingAmount;
        if (st.remainingAmount > 0) {
          existing.pendingInvoiceCount += 1;
        }
      } else {
        stageBuckets.set(st.id, {
          stageId: st.id,
          urutan: st.urutan,
          nama: st.nama,
          persentase: st.persentase,
          keterangan: st.keterangan,
          totalTarget: st.targetAmount,
          totalCollected: st.paidAmount,
          totalRemaining: st.remainingAmount,
          pendingInvoiceCount: st.remainingAmount > 0 ? 1 : 0,
        });
      }
    }
  }

  return Array.from(stageBuckets.values()).sort((a, b) => a.urutan - b.urutan);
}

// ============================================================================
// PER-PROJECT TERMIN EDITING & DYNAMIC CUMULATIVE TERMIN BILLING
// ============================================================================

export function resolveProjectPaymentStages(params: {
  stages?: readonly PaymentSchemeStage[] | null;
  totalContract?: number | null;
  fallbackScheme?: PaymentSchemeConfig | null;
}): PaymentSchemeStage[] {
  const baseScheme = resolveEffectivePaymentScheme(
    params.stages,
    params.fallbackScheme ?? DEFAULT_PAYMENT_SCHEME
  );
  const cleanTotal =
    typeof params.totalContract === 'number' &&
    Number.isFinite(params.totalContract) &&
    params.totalContract > 0
      ? Math.round(params.totalContract)
      : 0;

  if (cleanTotal <= 0) {
    return baseScheme.tahapan.map((stage) => ({
      ...stage,
      nominal:
        typeof stage.nominal === 'number' && Number.isFinite(stage.nominal) && stage.nominal >= 0
          ? Math.round(stage.nominal)
          : 0,
    }));
  }

  const breakdown = calculatePaymentSchemeBreakdown(cleanTotal, baseScheme);
  return breakdown.map((stage) => {
    const amount = Math.max(0, Math.round(stage.amount ?? 0));
    const derivedPercent =
      typeof stage.nominal === 'number' && Number.isFinite(stage.nominal) && stage.nominal >= 0
        ? Math.min(100, Math.round((amount / cleanTotal) * 10000) / 100)
        : stage.persentase;
    return {
      id: stage.id,
      urutan: stage.urutan,
      nama: stage.nama,
      persentase: derivedPercent,
      nominal: amount,
      keterangan: stage.keterangan,
    };
  });
}

export function syncTerminStagesOnContractChange(
  stages: readonly PaymentSchemeStage[],
  nextTotalContract: number
): PaymentSchemeStage[] {
  const cleanTotal = Math.max(
    0,
    Math.round(Number.isFinite(nextTotalContract) ? nextTotalContract : 0)
  );
  const ordered = [...stages].sort((a, b) => a.urutan - b.urutan);
  const totalPct = computePaymentSchemeTotalPercent(ordered);
  const exactSum = cleanTotal > 0 && Math.abs(totalPct - 100) < 0.01;
  let allocated = 0;

  return ordered.map((stage, idx) => {
    const isLast = idx === ordered.length - 1;
    const nextNominal =
      cleanTotal <= 0
        ? 0
        : exactSum && isLast
          ? Math.max(0, cleanTotal - allocated)
          : Math.round((cleanTotal * stage.persentase) / 100);
    allocated += nextNominal;
    return {
      ...stage,
      urutan: idx + 1,
      nama: formatPaymentStageTerminName(stage.nama, idx + 1),
      nominal: nextNominal,
    };
  });
}

export function syncTerminStagePercent(
  stages: readonly PaymentSchemeStage[],
  stageIndex: number,
  nextPercent: number,
  totalContract: number
): PaymentSchemeStage[] {
  const cleanPct = Math.max(0, Math.min(100, Math.round((Number.isFinite(nextPercent) ? nextPercent : 0) * 100) / 100));
  const cleanTotal = Math.max(0, Math.round(Number.isFinite(totalContract) ? totalContract : 0));

  return stages.map((stage, idx) => {
    if (idx !== stageIndex) return stage;
    const nextNominal = cleanTotal > 0 ? Math.round((cleanTotal * cleanPct) / 100) : Math.max(0, Math.round(stage.nominal ?? 0));
    return {
      ...stage,
      persentase: cleanPct,
      nominal: nextNominal,
    };
  });
}

export function syncTerminStageNominal(
  stages: readonly PaymentSchemeStage[],
  stageIndex: number,
  nextNominal: number,
  totalContract: number
): PaymentSchemeStage[] {
  const cleanNominal = Math.max(0, Math.round(Number.isFinite(nextNominal) ? nextNominal : 0));
  const cleanTotal = Math.max(0, Math.round(Number.isFinite(totalContract) ? totalContract : 0));

  return stages.map((stage, idx) => {
    if (idx !== stageIndex) return stage;
    const nextPct =
      cleanTotal > 0
        ? Math.min(100, Math.round((cleanNominal / cleanTotal) * 10000) / 100)
        : stage.persentase;
    return {
      ...stage,
      persentase: nextPct,
      nominal: cleanNominal,
    };
  });
}

export interface DynamicTerminBillingTransactionInput {
  id?: string;
  jenis?: string;
  status?: string;
  nominal: number;
  judul?: string;
  kategori?: string;
  catatan?: string;
  tanggal?: string;
}

export interface DynamicTerminBillingStage extends EvaluatedPaymentStage {
  baseTargetAmount: number;
  effectivePercent: number;
  effectiveTargetAmount: number;
  rolledForwardAmount: number;
  rolledFromLabels: string[];
  shortfallCarryInAmount: number;
  excessCarryInAmount: number;
  hasRecordedTransaction: boolean;
}

export interface DynamicTerminBillingSchedule {
  scheme: PaymentSchemeConfig;
  totalContract: number;
  targetStageIndex: number;
  activeStage: DynamicTerminBillingStage | null;
  visibleStages: DynamicTerminBillingStage[];
  omittedPriorStages: DynamicTerminBillingStage[];
}

function matchIncomeTransactionStageIndex(
  tx: DynamicTerminBillingTransactionInput,
  stages: readonly Pick<PaymentSchemeStage, 'id' | 'urutan' | 'nama'>[]
): number {
  const combinedLabel = [tx.judul, tx.catatan, tx.kategori]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ');
  const direct = matchPaymentStageIndex({ label: combinedLabel }, stages);
  if (direct >= 0) return direct;
  if (/\bdp\b|down\s*payment|uang\s*muka/i.test(combinedLabel) && stages.length > 0) {
    return 0;
  }
  return -1;
}

export function evaluateDynamicTerminBillingSchedule(params: {
  totalContract: number;
  scheme?: PaymentSchemeConfig;
  payments?: readonly { nominal: number; label?: string; stageId?: string }[];
  transactions?: readonly DynamicTerminBillingTransactionInput[];
  targetStageIndex: number;
}): DynamicTerminBillingSchedule {
  const scheme = resolveEffectivePaymentScheme(params.scheme?.tahapan, params.scheme ?? DEFAULT_PAYMENT_SCHEME);
  const cleanTotal = Math.max(
    0,
    Math.round(Number.isFinite(params.totalContract) ? params.totalContract : 0)
  );
  const breakdown = calculatePaymentSchemeBreakdown(cleanTotal, scheme);
  const clampedTargetIdx =
    breakdown.length === 0
      ? 0
      : Math.max(0, Math.min(breakdown.length - 1, Math.floor(params.targetStageIndex)));

  const hasTransactionsList = params.transactions !== undefined;
  const stagePaidFromRecords = breakdown.map(() => 0);
  const stageHasTransaction = breakdown.map(() => false);

  if (hasTransactionsList) {
    const validIncomeTxs = (params.transactions ?? []).filter((tx) => {
      const jenisOk = !tx.jenis || tx.jenis === 'pemasukan';
      const statusOk = !tx.status || tx.status === 'Selesai';
      return jenisOk && statusOk && Number.isFinite(tx.nominal) && tx.nominal > 0;
    });

    const unallocatedTxs: number[] = [];
    for (const tx of validIncomeTxs) {
      const amt = Math.round(tx.nominal);
      const matchedIdx = matchIncomeTransactionStageIndex(tx, breakdown);
      if (matchedIdx >= 0) {
        stagePaidFromRecords[matchedIdx] += amt;
        stageHasTransaction[matchedIdx] = true;
      } else {
        unallocatedTxs.push(amt);
      }
    }

    for (const amt of unallocatedTxs) {
      let remainingPool = amt;
      for (let i = 0; i < breakdown.length && remainingPool > 0; i += 1) {
        const baseTarget = Math.max(0, Math.round(breakdown[i].amount ?? 0));
        const room = Math.max(0, baseTarget - stagePaidFromRecords[i]);
        if (room > 0 || i === breakdown.length - 1) {
          const alloc = i === breakdown.length - 1 ? remainingPool : Math.min(remainingPool, room);
          stagePaidFromRecords[i] += alloc;
          stageHasTransaction[i] = true;
          remainingPool -= alloc;
        }
      }
    }
  } else {
    const legacyPayments = params.payments ?? [];
    const unallocatedPayments: number[] = [];
    for (const payment of legacyPayments) {
      const amt = Math.max(
        0,
        Math.round(Number.isFinite(payment.nominal) ? payment.nominal : 0)
      );
      if (amt <= 0) continue;
      const matchedIdx = matchPaymentStageIndex(payment, breakdown);
      if (matchedIdx >= 0) {
        stagePaidFromRecords[matchedIdx] += amt;
        stageHasTransaction[matchedIdx] = true;
      } else {
        unallocatedPayments.push(amt);
      }
    }
    for (const amt of unallocatedPayments) {
      let remainingPool = amt;
      for (let i = 0; i < breakdown.length && remainingPool > 0; i += 1) {
        const baseTarget = Math.max(0, Math.round(breakdown[i].amount ?? 0));
        const room = Math.max(0, baseTarget - stagePaidFromRecords[i]);
        if (room > 0 || i === breakdown.length - 1) {
          const alloc = i === breakdown.length - 1 ? remainingPool : Math.min(remainingPool, room);
          stagePaidFromRecords[i] += alloc;
          stageHasTransaction[i] = true;
          remainingPool -= alloc;
        }
      }
    }
  }

  let carryForwardPool = 0;
  let carryShortfall = 0;
  let carryExcess = 0;
  let rolledLabels: string[] = [];

  const visibleStages: DynamicTerminBillingStage[] = [];
  const omittedPriorStages: DynamicTerminBillingStage[] = [];
  let activeStage: DynamicTerminBillingStage | null = null;

  for (let i = 0; i < breakdown.length; i += 1) {
    const st = breakdown[i];
    const baseTargetAmount = Math.max(0, Math.round(st.amount ?? 0));
    const recordedPaid = Math.max(0, Math.round(stagePaidFromRecords[i] ?? 0));
    const hasTx = Boolean(stageHasTransaction[i] && recordedPaid > 0);
    const isPriorToTarget = i < clampedTargetIdx;

    if (isPriorToTarget && !hasTx) {
      carryForwardPool += baseTargetAmount;
      rolledLabels.push(st.nama);
      omittedPriorStages.push({
        id: st.id,
        urutan: st.urutan,
        nama: st.nama,
        persentase: st.persentase,
        ...(st.nominal !== undefined ? { nominal: st.nominal } : {}),
        keterangan: st.keterangan,
        baseTargetAmount,
        effectivePercent: st.persentase,
        effectiveTargetAmount: baseTargetAmount,
        rolledForwardAmount: 0,
        rolledFromLabels: [],
        shortfallCarryInAmount: 0,
        excessCarryInAmount: 0,
        hasRecordedTransaction: false,
        targetAmount: baseTargetAmount,
        paidAmount: 0,
        remainingAmount: 0,
        progressPercent: 0,
        status: 'Belum Dibayar',
      });
      continue;
    }

    const rolledIn = i <= clampedTargetIdx ? carryForwardPool : 0;
    const rolledFrom = i <= clampedTargetIdx ? [...rolledLabels] : [];
    const shortfallIn = i <= clampedTargetIdx ? carryShortfall : 0;
    const excessIn = carryExcess;

    if (i <= clampedTargetIdx) {
      carryForwardPool = 0;
      carryShortfall = 0;
      rolledLabels = [];
    }

    const grossTarget = baseTargetAmount + rolledIn + shortfallIn;
    const appliedExcess = Math.min(grossTarget, excessIn);
    carryExcess = Math.max(0, excessIn - appliedExcess);

    const effectiveTargetAmount = Math.max(0, grossTarget - appliedExcess);
    const effectivePercent =
      cleanTotal > 0
        ? Math.min(100, Math.round(((baseTargetAmount + rolledIn) / cleanTotal) * 10000) / 100)
        : st.persentase;

    let remainingAmount = 0;
    let status: EvaluatedPaymentStageStatus = 'Belum Dibayar';
    let displayPaid = recordedPaid;

    if (isPriorToTarget) {
      if (recordedPaid < effectiveTargetAmount) {
        const shortfall = effectiveTargetAmount - recordedPaid;
        carryShortfall += shortfall;
        remainingAmount = shortfall;
        status = 'Sebagian';
      } else {
        const excess = recordedPaid - effectiveTargetAmount;
        carryExcess += excess;
        remainingAmount = 0;
        status = 'Lunas';
      }
    } else {
      remainingAmount = Math.max(0, effectiveTargetAmount - recordedPaid);
      if (effectiveTargetAmount === 0 && appliedExcess > 0) {
        status = 'Lunas';
        displayPaid = appliedExcess;
      } else if (effectiveTargetAmount > 0 && remainingAmount === 0) {
        status = 'Lunas';
        if (recordedPaid > effectiveTargetAmount) {
          carryExcess += recordedPaid - effectiveTargetAmount;
        }
      } else if (recordedPaid > 0 || appliedExcess > 0) {
        status = 'Sebagian';
      }
    }

    const progressDenom = Math.max(effectiveTargetAmount, 1);
    const progressPercent =
      effectiveTargetAmount === 0 && status === 'Lunas'
        ? 100
        : Math.min(100, Math.round((Math.min(displayPaid, effectiveTargetAmount) / progressDenom) * 100));

    const evaluatedStage: DynamicTerminBillingStage = {
      id: st.id,
      urutan: st.urutan,
      nama: st.nama,
      persentase: st.persentase,
      ...(st.nominal !== undefined ? { nominal: st.nominal } : {}),
      keterangan: st.keterangan,
      baseTargetAmount,
      effectivePercent,
      effectiveTargetAmount,
      rolledForwardAmount: rolledIn,
      rolledFromLabels: rolledFrom,
      shortfallCarryInAmount: shortfallIn,
      excessCarryInAmount: appliedExcess,
      hasRecordedTransaction: hasTx,
      targetAmount: effectiveTargetAmount,
      paidAmount: displayPaid,
      remainingAmount,
      progressPercent,
      status,
    };

    visibleStages.push(evaluatedStage);
    if (i === clampedTargetIdx) {
      activeStage = evaluatedStage;
    }
  }

  return {
    scheme,
    totalContract: cleanTotal,
    targetStageIndex: clampedTargetIdx,
    activeStage,
    visibleStages,
    omittedPriorStages,
  };
}



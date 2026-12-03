import {
  computeCategoryBreakdown,
  computeFinanceSummary,
  computeInvoiceProgress,
  computeMonthlyCashflow,
  formatFinanceMonthLabel,
} from './finance-utils';
import type {
  AnalyticsTimeframe,
  DailyTrafficMetric,
  MonthlyVisitArchive,
  VisitRouteCategory,
} from '../types/analytics';
import type { FinanceTransaction, ProjectInvoice } from '../types/finance';

export interface TrafficSummaryMetrics {
  timeframeDays: number;
  totalVisitors: number;
  totalPageViews: number;
  totalCatalogActions: number;
  totalCustomConfigs: number;
  totalOrderInquiries: number;
  conversionRatePct: number;
  avgPagesPerVisit: number;
  visitorsDeltaPct: number | null;
  pageViewsDeltaPct: number | null;
  inquiriesDeltaPct: number | null;
}

export interface LineChartPoint {
  key: string;
  label: string;
  subLabel?: string;
  values: Record<string, number>;
}

export interface DonutSliceItem {
  id: string;
  label: string;
  value: number;
  percentage: number;
  colorVar: string;
  detailLabel: string;
}

export interface PentagonAxisScore {
  id: string;
  label: string;
  shortLabel: string;
  score: number; // 0 - 100
  targetScore: number; // benchmark 0 - 100
  metricValueLabel: string;
  explanation: string;
}

export interface RouteTrafficRow {
  route: VisitRouteCategory;
  label: string;
  path: string;
  views: number;
  sharePct: number;
}

const ROUTE_META: Record<
  VisitRouteCategory,
  { label: string; jalur: string; variabelWarna: string }
> = {
  beranda: { label: 'Beranda Utama', jalur: '/', variabelWarna: 'var(--chart-1)' },
  katalog: { label: 'Produk Furniture', jalur: '/produk', variabelWarna: 'var(--chart-2)' },
  portofolio: { label: 'Portofolio Proyek', jalur: '/portofolio', variabelWarna: 'var(--chart-3)' },
  informasi: {
    label: 'Artikel, Material & FAQ',
    jalur: '/tips-interior',
    variabelWarna: 'var(--chart-4)',
  },
  custom: { label: 'Custom Interior', jalur: '/produk/custom', variabelWarna: 'var(--chart-5)' },
  pesanan: { label: 'Ringkasan Pesanan', jalur: '/pesanan', variabelWarna: 'var(--chart-6)' },
};

const SHORT_MONTHS: string[] = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export function formatShortDayLabel(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  return `${day} ${SHORT_MONTHS[monthIdx] ?? match[2]}`;
}

export function getWibTodayIsoDate(date: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    const lookup: Record<string, string> = {};
    for (const part of parts) {
      lookup[part.type] = part.value;
    }
    if (lookup.year && lookup.month && lookup.day) {
      return `${lookup.year}-${lookup.month}-${lookup.day}`;
    }
  } catch {
    // Fallback to UTC+7 offset math
  }
  const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

export function formatWibTimeLabel(iso?: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  try {
    const formatter = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(parsed);
    const hour = parts.find((p) => p.type === 'hour')?.value;
    const minute = parts.find((p) => p.type === 'minute')?.value;
    if (hour && minute) {
      return `${hour}:${minute} WIB`;
    }
  } catch {
    // Fallback to UTC+7 math
  }
  const shifted = new Date(parsed.getTime() + 7 * 60 * 60 * 1000);
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} WIB`;
}

export function shiftIsoDate(baseIsoDate: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseIsoDate.trim());
  if (!match) {
    return getWibTodayIsoDate();
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month, day + deltaDays));
  return utc.toISOString().slice(0, 10);
}

function createEmptyDailyMetric(date: string): DailyTrafficMetric {
  return {
    date,
    visitors: 0,
    pageViews: 0,
    catalogActions: 0,
    customConfigs: 0,
    orderInquiries: 0,
    routes: {
      beranda: 0,
      katalog: 0,
      custom: 0,
      portofolio: 0,
      informasi: 0,
      pesanan: 0,
    },
  };
}

export function buildContinuousDailyWindow(
  dailyTraffic: readonly DailyTrafficMetric[],
  timeframe: AnalyticsTimeframe,
  anchorDateWib: string = getWibTodayIsoDate()
): { current: DailyTrafficMetric[]; previous: DailyTrafficMetric[] } {
  const daysCount = timeframe === '7d' ? 7 : timeframe === '14d' ? 14 : 30;
  const byDate = new Map<string, DailyTrafficMetric>();

  for (const row of dailyTraffic) {
    if (!row?.date) continue;
    const key = row.date.trim();
    const existing = byDate.get(key) ?? createEmptyDailyMetric(key);
    byDate.set(key, {
      date: key,
      visitors: existing.visitors + (Number(row.visitors) || 0),
      pageViews: existing.pageViews + (Number(row.pageViews) || 0),
      catalogActions: existing.catalogActions + (Number(row.catalogActions) || 0),
      customConfigs: existing.customConfigs + (Number(row.customConfigs) || 0),
      orderInquiries: existing.orderInquiries + (Number(row.orderInquiries) || 0),
      routes: {
        beranda: existing.routes.beranda + (Number(row.routes?.beranda) || 0),
        katalog: existing.routes.katalog + (Number(row.routes?.katalog) || 0),
        custom: existing.routes.custom + (Number(row.routes?.custom) || 0),
        portofolio: existing.routes.portofolio + (Number(row.routes?.portofolio) || 0),
        informasi: existing.routes.informasi + (Number(row.routes?.informasi) || 0),
        pesanan: existing.routes.pesanan + (Number(row.routes?.pesanan) || 0),
      },
    });
  }

  const current: DailyTrafficMetric[] = [];
  for (let offset = daysCount - 1; offset >= 0; offset -= 1) {
    const iso = shiftIsoDate(anchorDateWib, -offset);
    current.push(byDate.get(iso) ?? createEmptyDailyMetric(iso));
  }

  const previous: DailyTrafficMetric[] = [];
  for (let offset = daysCount * 2 - 1; offset >= daysCount; offset -= 1) {
    const iso = shiftIsoDate(anchorDateWib, -offset);
    previous.push(byDate.get(iso) ?? createEmptyDailyMetric(iso));
  }

  return { current, previous };
}

export function sliceTrafficWindow(
  dailyTraffic: readonly DailyTrafficMetric[],
  timeframe: AnalyticsTimeframe,
  anchorDateWib: string = getWibTodayIsoDate()
): { current: DailyTrafficMetric[]; previous: DailyTrafficMetric[] } {
  return buildContinuousDailyWindow(dailyTraffic, timeframe, anchorDateWib);
}

function computePercentDelta(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

export function computeTrafficSummary(
  dailyTraffic: readonly DailyTrafficMetric[],
  timeframe: AnalyticsTimeframe,
  anchorDateWib: string = getWibTodayIsoDate()
): TrafficSummaryMetrics {
  const { current, previous } = sliceTrafficWindow(dailyTraffic, timeframe, anchorDateWib);
  const timeframeDays = timeframe === '7d' ? 7 : timeframe === '14d' ? 14 : 30;

  let totalVisitors = 0;
  let totalPageViews = 0;
  let totalCatalogActions = 0;
  let totalCustomConfigs = 0;
  let totalOrderInquiries = 0;

  for (const day of current) {
    totalVisitors += day.visitors;
    totalPageViews += day.pageViews;
    totalCatalogActions += day.catalogActions;
    totalCustomConfigs += day.customConfigs;
    totalOrderInquiries += day.orderInquiries;
  }

  let prevVisitors = 0;
  let prevPageViews = 0;
  let prevInquiries = 0;
  for (const day of previous) {
    prevVisitors += day.visitors;
    prevPageViews += day.pageViews;
    prevInquiries += day.orderInquiries;
  }

  const conversionRatePct =
    totalVisitors > 0 ? Number(((totalOrderInquiries / totalVisitors) * 100).toFixed(1)) : 0;
  const avgPagesPerVisit =
    totalVisitors > 0 ? Number((totalPageViews / totalVisitors).toFixed(1)) : 0;

  return {
    timeframeDays,
    totalVisitors,
    totalPageViews,
    totalCatalogActions,
    totalCustomConfigs,
    totalOrderInquiries,
    conversionRatePct,
    avgPagesPerVisit,
    visitorsDeltaPct: previous.length >= Math.min(3, timeframeDays) ? computePercentDelta(totalVisitors, prevVisitors) : null,
    pageViewsDeltaPct: previous.length >= Math.min(3, timeframeDays) ? computePercentDelta(totalPageViews, prevPageViews) : null,
    inquiriesDeltaPct: previous.length >= Math.min(3, timeframeDays) ? computePercentDelta(totalOrderInquiries, prevInquiries) : null,
  };
}

export function buildDailyTrafficLineSeries(
  dailyTraffic: readonly DailyTrafficMetric[],
  timeframe: AnalyticsTimeframe,
  anchorDateWib: string = getWibTodayIsoDate()
): LineChartPoint[] {
  const { current } = sliceTrafficWindow(dailyTraffic, timeframe, anchorDateWib);
  return current.map((day) => ({
    key: day.date,
    label: formatShortDayLabel(day.date),
    subLabel: day.date,
    values: {
      pageViews: day.pageViews,
      visitors: day.visitors,
      interactions: day.catalogActions + day.customConfigs + day.orderInquiries,
    },
  }));
}

export function buildMonthlyIntegratedSeries(
  monthlyArchive: readonly MonthlyVisitArchive[],
  transactions: readonly FinanceTransaction[]
): LineChartPoint[] {
  const cashflowBuckets = computeMonthlyCashflow(transactions);
  const cashflowMap = new Map(cashflowBuckets.map((b) => [b.monthKey, b]));
  const visitMap = new Map(monthlyArchive.map((v) => [v.kodeBulan, v]));

  const allMonths = Array.from(
    new Set([...cashflowBuckets.map((b) => b.monthKey), ...monthlyArchive.map((v) => v.kodeBulan)])
  ).sort((a, b) => a.localeCompare(b));

  return allMonths.map((monthKey) => {
    const cf = cashflowMap.get(monthKey);
    const vis = visitMap.get(monthKey);
    return {
      key: monthKey,
      label: formatFinanceMonthLabel(monthKey),
      subLabel: `${vis?.pengunjung ?? 0} pengunjung · ${vis?.minatPesanan ?? 0} pengajuan`,
      values: {
        income: cf?.income ?? 0,
        expense: cf?.expense ?? 0,
        visitors: vis?.pengunjung ?? 0,
        pageViews: vis?.tayanganHalaman ?? 0,
        inquiries: vis?.minatPesanan ?? 0,
      },
    };
  });
}

export function buildRouteDistribution(
  dailyTraffic: readonly DailyTrafficMetric[],
  timeframe: AnalyticsTimeframe,
  anchorDateWib: string = getWibTodayIsoDate()
): { slices: DonutSliceItem[]; rows: RouteTrafficRow[]; totalViews: number } {
  const { current } = sliceTrafficWindow(dailyTraffic, timeframe, anchorDateWib);
  const totals: Record<VisitRouteCategory, number> = {
    beranda: 0,
    katalog: 0,
    custom: 0,
    portofolio: 0,
    informasi: 0,
    pesanan: 0,
  };

  let totalViews = 0;
  for (const day of current) {
    (Object.keys(totals) as VisitRouteCategory[]).forEach((key) => {
      const count = day.routes?.[key] ?? 0;
      totals[key] += count;
      totalViews += count;
    });
  }

  const ordered = (Object.keys(totals) as VisitRouteCategory[])
    .map((route) => {
      const views = totals[route];
      const percentage = totalViews > 0 ? Math.round((views / totalViews) * 100) : 0;
      const meta = ROUTE_META[route];
      return {
        route,
        label: meta.label,
        path: meta.jalur,
        colorVar: meta.variabelWarna,
        views,
        percentage,
      };
    })
    .sort((a, b) => b.views - a.views);

  const slices: DonutSliceItem[] = ordered.map((item) => ({
    id: item.route,
    label: item.label,
    value: item.views,
    percentage: item.percentage,
    colorVar: item.colorVar,
    detailLabel: `${item.views.toLocaleString('id-ID')} tayangan`,
  }));

  const rows: RouteTrafficRow[] = ordered.map((item) => ({
    route: item.route,
    label: item.label,
    path: item.path,
    views: item.views,
    sharePct: item.percentage,
  }));

  return { slices, rows, totalViews };
}

const CHART_VARS: string[] = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
];

function formatCompactIdr(amount: number): string {
  const abs = Math.abs(amount);
  if (abs >= 1_000_000_000) return `Rp ${(amount / 1_000_000_000).toFixed(1)} M`;
  if (abs >= 1_000_000) return `Rp ${(amount / 1_000_000).toFixed(1)} jt`;
  if (abs >= 1_000) return `Rp ${Math.round(amount / 1_000)} rb`;
  return `Rp ${Math.round(amount)}`;
}

export function buildFinanceDonutDistribution(
  transactions: readonly FinanceTransaction[],
  type: 'pemasukan' | 'pengeluaran'
): { slices: DonutSliceItem[]; totalAmount: number } {
  const breakdown = computeCategoryBreakdown(transactions, type);
  const totalAmount = breakdown.reduce((sum, item) => sum + item.amount, 0);

  const slices: DonutSliceItem[] = breakdown.map((item, idx) => ({
    id: item.category,
    label: item.category,
    value: item.amount,
    percentage: item.percentage,
    colorVar: CHART_VARS[idx % CHART_VARS.length],
    detailLabel: `${formatCompactIdr(item.amount)} · ${item.count} transaksi`,
  }));

  return { slices, totalAmount };
}

export interface StudioPentagonInput {
  dailyTraffic: readonly DailyTrafficMetric[];
  timeframe: AnalyticsTimeframe;
  anchorDateWib?: string;
  transactions: readonly FinanceTransaction[];
  invoices: readonly ProjectInvoice[];
  productCount: number;
  publishedPortfolioCount: number;
  publishedNewsCount: number;
  materialCount: number;
  faqCount: number;
  canViewFinance: boolean;
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function buildStudioPentagonScores(input: StudioPentagonInput): {
  axes: PentagonAxisScore[];
  compositeIndex: number;
} {
  const traffic = computeTrafficSummary(input.dailyTraffic, input.timeframe, input.anchorDateWib);
  const financeSummary = computeFinanceSummary(input.transactions, input.invoices);

  // 1. Trafik & Jangkauan: normalized against daily target of 50 visitors/day
  const avgDailyVisitors = traffic.totalVisitors / Math.max(1, traffic.timeframeDays);
  const trafficScore = clampScore((avgDailyVisitors / 55) * 100);

  // 2. Konversi Pesanan & Custom: normalized against 10% inquiry-to-visitor benchmark
  const interactionEngagement =
    traffic.totalVisitors > 0
      ? ((traffic.totalOrderInquiries + traffic.totalCustomConfigs * 0.5) / traffic.totalVisitors) * 100
      : 0;
  const conversionScore = clampScore((interactionEngagement / 12) * 100);

  // 3. Kesehatan Arus Kas (or Kesiapan Katalog if finance hidden)
  const netMarginPct =
    financeSummary.totalIncome > 0
      ? ((financeSummary.totalIncome - financeSummary.totalExpense) / financeSummary.totalIncome) * 100
      : 0;
  const cashHealthScore = input.canViewFinance
    ? clampScore(45 + netMarginPct * 1.1)
    : clampScore((input.productCount / 8) * 100);

  // 4. Progres Penagihan Termin (average % paid across project invoices)
  const avgInvoiceCollectionPct =
    input.invoices.length > 0
      ? input.invoices.reduce((sum, inv) => sum + computeInvoiceProgress(inv).progressPercent, 0) /
        input.invoices.length
      : 0;
  const invoiceScore = input.canViewFinance
    ? clampScore(avgInvoiceCollectionPct)
    : clampScore((input.publishedPortfolioCount / 6) * 100);

  // 5. Kelengkapan Konten & SEO (products, portfolio, news, materials, FAQs)
  const contentCoverage =
    (Math.min(1, input.productCount / 6) * 0.25 +
      Math.min(1, input.publishedPortfolioCount / 4) * 0.25 +
      Math.min(1, input.publishedNewsCount / 3) * 0.2 +
      Math.min(1, input.materialCount / 5) * 0.15 +
      Math.min(1, input.faqCount / 5) * 0.15) *
    100;
  const contentScore = clampScore(contentCoverage);

  const axes: PentagonAxisScore[] = [
    {
      id: 'traffic',
      label: 'Trafik Kunjungan',
      shortLabel: 'Trafik',
      score: trafficScore,
      targetScore: 80,
      metricValueLabel: `${Math.round(avgDailyVisitors)} peng./hari`,
      explanation: `Rata-rata ${Math.round(avgDailyVisitors)} pengunjung unik per hari (${traffic.avgPagesPerVisit} hal/sesi).`,
    },
    {
      id: 'conversion',
      label: 'Konversi & Custom',
      shortLabel: 'Konversi',
      score: conversionScore,
      targetScore: 75,
      metricValueLabel: `${traffic.conversionRatePct}% pengajuan`,
      explanation: `${traffic.totalOrderInquiries} pengajuan pesanan & ${traffic.totalCustomConfigs} konfigurasi custom.`,
    },
    {
      id: 'cashflow',
      label: input.canViewFinance ? 'Margin Arus Kas' : 'Kesiapan Katalog',
      shortLabel: input.canViewFinance ? 'Arus Kas' : 'Katalog',
      score: cashHealthScore,
      targetScore: 78,
      metricValueLabel: input.canViewFinance
        ? `Margin ${Math.round(netMarginPct)}%`
        : `${input.productCount} unit aktif`,
      explanation: input.canViewFinance
        ? `Surplus ${formatCompactIdr(financeSummary.netCashflow)} dari total pemasukan ${formatCompactIdr(financeSummary.totalIncome)}.`
        : `Katalog memiliki ${input.productCount} unit referensi aktif.`,
    },
    {
      id: 'invoices',
      label: input.canViewFinance ? 'Kolektibilitas Termin' : 'Sorotan Portofolio',
      shortLabel: input.canViewFinance ? 'Termin' : 'Portofolio',
      score: invoiceScore,
      targetScore: 82,
      metricValueLabel: input.canViewFinance
        ? `${Math.round(avgInvoiceCollectionPct)}% tertagih`
        : `${input.publishedPortfolioCount} terbit`,
      explanation: input.canViewFinance
        ? `Rata-rata pelunasan proyek ${Math.round(avgInvoiceCollectionPct)}% dari ${input.invoices.length} invoice.`
        : `${input.publishedPortfolioCount} proyek portofolio aktif di situs.`,
    },
    {
      id: 'content',
      label: 'Kelengkapan Konten',
      shortLabel: 'Konten & SEO',
      score: contentScore,
      targetScore: 85,
      metricValueLabel: `${input.productCount + input.publishedPortfolioCount + input.publishedNewsCount} entri`,
      explanation: `${input.productCount} produk · ${input.publishedPortfolioCount} portofolio · ${input.publishedNewsCount} berita · ${input.materialCount} material.`,
    },
  ];

  const compositeIndex = Math.round(axes.reduce((sum, a) => sum + a.score, 0) / axes.length);
  return { axes, compositeIndex };
}

const LEGACY_PRODUCT_ALIASES: ReadonlyArray<{ pattern: RegExp; productName: string }> = [
  { pattern: /\bkabinet dapur\b/i, productName: 'Kitchen Set' },
  { pattern: /\bpanel dinding\b/i, productName: 'Wall Panel' },
  { pattern: /\blemari pakaian\b/i, productName: 'Wardrobe' },
  { pattern: /\bcredenza\b/i, productName: 'Bufet TV' },
  { pattern: /\bmeja tv\b/i, productName: 'Bufet TV' },
  { pattern: /\bdivan\b/i, productName: 'Modern Divan' },
  { pattern: /\bsofa sandar\b/i, productName: 'Modern Divan' },
  { pattern: /\bsideboard\b/i, productName: 'Backdrop TV' },
  { pattern: /\blobby\b|\bresepsionis\b/i, productName: 'Meja Resepsionis' },
];

export function resolveTerminProductLabel(
  projectName: string,
  catalogProductNames: readonly string[]
): string {
  const trimmed = projectName.trim();
  if (!trimmed) return '';
  if (catalogProductNames.length === 0) return trimmed;

  const lower = trimmed.toLowerCase();
  const matches: Array<{ index: number; name: string }> = [];

  for (const name of catalogProductNames) {
    const idx = lower.indexOf(name.toLowerCase());
    if (idx !== -1) {
      matches.push({ index: idx, name });
    }
  }

  for (const alias of LEGACY_PRODUCT_ALIASES) {
    const match = alias.pattern.exec(trimmed);
    if (!match) continue;
    const matchedProduct = catalogProductNames.find(
      (n) => n.toLowerCase() === alias.productName.toLowerCase()
    );
    if (matchedProduct && !matches.some((m) => m.name === matchedProduct)) {
      matches.push({ index: match.index, name: matchedProduct });
    }
  }

  if (matches.length === 0) return trimmed;

  matches.sort((a, b) => a.index - b.index);
  return matches.map((m) => m.name).join(' & ');
}


import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildContinuousDailyWindow,
  buildDailyTrafficLineSeries,
  buildFinanceDonutDistribution,
  buildMonthlyIntegratedSeries,
  buildRouteDistribution,
  buildStudioPentagonScores,
  computeTrafficSummary,
  formatWibTimeLabel,
  getWibTodayIsoDate,
  resolveTerminProductLabel,
} from '../../src/lib/dashboard-analytics';
import type { DailyTrafficMetric, MonthlyVisitArchive } from '../../src/types/analytics';
import { loadSqlSeedFixtures } from '../helpers/sql-test-fixtures';
import { resolveVisitRouteCategory } from '../../src/store/analytics-store';

function makeTrafficRow(
  date: string,
  overrides: Partial<DailyTrafficMetric> = {}
): DailyTrafficMetric {
  return {
    date,
    visitors: overrides.visitors ?? 10,
    pageViews: overrides.pageViews ?? 25,
    catalogActions: overrides.catalogActions ?? 3,
    customConfigs: overrides.customConfigs ?? 1,
    orderInquiries: overrides.orderInquiries ?? 2,
    routes: overrides.routes ?? {
      beranda: 10,
      katalog: 7,
      custom: 2,
      portofolio: 3,
      informasi: 2,
      pesanan: 1,
    },
  };
}

test('resolveVisitRouteCategory maps public routes and skips admin routes', () => {
  assert.equal(resolveVisitRouteCategory('/'), 'beranda');
  assert.equal(resolveVisitRouteCategory('/produk'), 'katalog');
  assert.equal(resolveVisitRouteCategory('/produk/custom'), 'custom');
  assert.equal(resolveVisitRouteCategory('/katalog'), 'katalog');
  assert.equal(resolveVisitRouteCategory('/katalog/custom'), 'custom');
  assert.equal(resolveVisitRouteCategory('/portofolio/kitchen-set'), 'portofolio');
  assert.equal(resolveVisitRouteCategory('/berita/panduan-hpl'), 'informasi');
  assert.equal(resolveVisitRouteCategory('/pesanan'), 'pesanan');
  assert.equal(resolveVisitRouteCategory('/admin'), null);
  assert.equal(resolveVisitRouteCategory('/admin/dokumen'), null);
  assert.equal(resolveVisitRouteCategory('/admin/keuangan'), null);
});

test('buildContinuousDailyWindow zero-fills sparse D1 rows into exact WIB windows', () => {
  const anchor = '2026-12-03';
  const sparse: DailyTrafficMetric[] = [
    makeTrafficRow('2026-11-24', { visitors: 4, pageViews: 9 }), // previous 7d window
    makeTrafficRow('2026-12-01', { visitors: 6, pageViews: 15 }),
    makeTrafficRow('2026-12-03', { visitors: 8, pageViews: 20 }),
  ];

  const win7 = buildContinuousDailyWindow(sparse, '7d', anchor);
  assert.equal(win7.current.length, 7);
  assert.equal(win7.previous.length, 7);
  assert.equal(win7.current[0].date, '2026-11-27');
  assert.equal(win7.current[0].visitors, 0);
  assert.equal(win7.current[4].date, '2026-12-01');
  assert.equal(win7.current[4].visitors, 6);
  assert.equal(win7.current[6].date, '2026-12-03');
  assert.equal(win7.current[6].visitors, 8);
  assert.equal(win7.previous[0].date, '2026-11-20');
  assert.equal(win7.previous[4].visitors, 4);

  const win14 = buildContinuousDailyWindow(sparse, '14d', anchor);
  assert.equal(win14.current.length, 14);
  assert.equal(win14.previous.length, 14);

  const win30 = buildContinuousDailyWindow(sparse, '30d', anchor);
  assert.equal(win30.current.length, 30);
  assert.equal(win30.current[0].date, '2026-11-04');
  assert.equal(win30.current[29].date, '2026-12-03');
});

test('computeTrafficSummary calculates timeframe totals, deltas, and clean zero-state', () => {
  const anchor = '2026-12-03';
  const emptySummary = computeTrafficSummary([], '30d', anchor);
  assert.equal(emptySummary.totalVisitors, 0);
  assert.equal(emptySummary.totalPageViews, 0);
  assert.equal(emptySummary.conversionRatePct, 0);
  assert.equal(emptySummary.avgPagesPerVisit, 0);
  assert.equal(emptySummary.visitorsDeltaPct, null);

  const data: DailyTrafficMetric[] = [
    makeTrafficRow('2026-11-22', { visitors: 10, pageViews: 20, orderInquiries: 1 }),
    makeTrafficRow('2026-12-02', { visitors: 15, pageViews: 40, orderInquiries: 3 }),
    makeTrafficRow('2026-12-03', { visitors: 5, pageViews: 10, orderInquiries: 1 }),
  ];

  const summary7d = computeTrafficSummary(data, '7d', anchor);
  const summary30d = computeTrafficSummary(data, '30d', anchor);

  assert.equal(summary7d.timeframeDays, 7);
  assert.equal(summary7d.totalVisitors, 20);
  assert.equal(summary7d.totalPageViews, 50);
  assert.equal(summary7d.totalOrderInquiries, 4);
  assert.equal(summary7d.conversionRatePct, 20);
  assert.equal(summary7d.avgPagesPerVisit, 2.5);
  assert.equal(summary7d.visitorsDeltaPct, 100);

  assert.equal(summary30d.timeframeDays, 30);
  assert.equal(summary30d.totalVisitors, 30);
  assert.equal(summary30d.visitorsDeltaPct, null);
});

test('buildDailyTrafficLineSeries and buildMonthlyIntegratedSeries return chart points', async () => {
  const { transactions } = await loadSqlSeedFixtures();
  const anchor = '2026-12-03';
  const dailyData: DailyTrafficMetric[] = [
    makeTrafficRow('2026-11-20', { visitors: 4, pageViews: 12 }),
    makeTrafficRow('2026-12-03', { visitors: 9, pageViews: 24 }),
  ];
  const dailySeries = buildDailyTrafficLineSeries(dailyData, '14d', anchor);
  assert.equal(dailySeries.length, 14);
  assert.equal(dailySeries[0].key, '2026-11-20');
  assert.equal(dailySeries[0].values.pageViews, 12);
  assert.equal(dailySeries[1].values.pageViews, 0);
  assert.equal(dailySeries[13].values.pageViews, 24);

  const monthlyArchive: MonthlyVisitArchive[] = [
    { kodeBulan: '2026-09', pengunjung: 40, tayanganHalaman: 120, minatPesanan: 4 },
    { kodeBulan: '2026-10', pengunjung: 55, tayanganHalaman: 165, minatPesanan: 6 },
    { kodeBulan: '2026-11', pengunjung: 70, tayanganHalaman: 210, minatPesanan: 9 },
  ];

  const monthlySeries = buildMonthlyIntegratedSeries(monthlyArchive, transactions);
  assert.equal(monthlySeries.length >= 3, true);
  assert.equal(monthlySeries[0].key, '2026-09');
  assert.equal(monthlySeries[monthlySeries.length - 1].values.income > 0, true);
  assert.equal(monthlySeries[monthlySeries.length - 1].values.visitors, 70);
});

test('buildRouteDistribution handles empty state and populated traffic slices', async () => {
  const { transactions } = await loadSqlSeedFixtures();
  const anchor = '2026-12-03';

  const emptyRoutes = buildRouteDistribution([], '30d', anchor);
  assert.equal(emptyRoutes.totalViews, 0);
  assert.equal(emptyRoutes.slices.every((s) => s.value === 0), true);

  const routeDist = buildRouteDistribution([makeTrafficRow('2026-12-03')], '30d', anchor);
  assert.equal(routeDist.slices.length, 6);
  assert.equal(routeDist.totalViews, 25);

  const incomeDist = buildFinanceDonutDistribution(transactions, 'pemasukan');
  assert.equal(incomeDist.slices.length > 0, true);
  assert.equal(incomeDist.totalAmount > 0, true);
});

test('buildStudioPentagonScores produces 5 bounded axes from 0 to 100 including empty traffic', async () => {
  const { transactions, invoices } = await loadSqlSeedFixtures();
  const anchor = '2026-12-03';
  const emptyResult = buildStudioPentagonScores({
    dailyTraffic: [],
    timeframe: '30d',
    anchorDateWib: anchor,
    transactions,
    invoices,
    productCount: 6,
    publishedPortfolioCount: 4,
    publishedNewsCount: 3,
    materialCount: 5,
    faqCount: 6,
    canViewFinance: true,
  });

  assert.equal(emptyResult.axes.length, 5);
  assert.equal(emptyResult.axes.find((a) => a.id === 'traffic')?.score, 0);
  assert.equal(emptyResult.axes.find((a) => a.id === 'conversion')?.score, 0);
  assert.equal(Number.isFinite(emptyResult.compositeIndex), true);

  const populatedResult = buildStudioPentagonScores({
    dailyTraffic: [makeTrafficRow('2026-12-03')],
    timeframe: '30d',
    anchorDateWib: anchor,
    transactions,
    invoices,
    productCount: 6,
    publishedPortfolioCount: 4,
    publishedNewsCount: 3,
    materialCount: 5,
    faqCount: 6,
    canViewFinance: true,
  });

  assert.equal(
    populatedResult.axes.every((axis) => axis.score >= 0 && axis.score <= 100),
    true
  );
  assert.equal(populatedResult.compositeIndex >= 0 && populatedResult.compositeIndex <= 100, true);
});

test('WIB date and timestamp formatters return valid Asia/Jakarta labels', () => {
  const sampleDate = new Date('2026-12-03T10:15:00.000Z');
  assert.equal(getWibTodayIsoDate(sampleDate), '2026-12-03');
  assert.equal(formatWibTimeLabel('2026-12-03T10:15:00.000Z'), '17:15 WIB');
  assert.equal(formatWibTimeLabel(null), '—');
});

test('resolveTerminProductLabel maps invoice project names to actual catalog product names', () => {
  const catalogNames = ['Kitchen Set', 'Meja Kerja', 'Wall Panel', 'Wardrobe', 'Bufet TV', 'Modern Divan', 'Backdrop TV'];
  assert.equal(
    resolveTerminProductLabel('Kitchen Set & Kabinet Dapur Modular', catalogNames),
    'Kitchen Set'
  );
  assert.equal(
    resolveTerminProductLabel('Meja Kerja & Panel Dinding Ruang Pimpinan', catalogNames),
    'Meja Kerja & Wall Panel'
  );
  assert.equal(
    resolveTerminProductLabel('Lemari Pakaian Panel Rata & Credenza TV', catalogNames),
    'Wardrobe & Bufet TV'
  );
  assert.equal(
    resolveTerminProductLabel('Wardrobe & Bufet TV', catalogNames),
    'Wardrobe & Bufet TV'
  );
  assert.equal(
    resolveTerminProductLabel('Proyek Khusus Kantor', catalogNames),
    'Proyek Khusus Kantor'
  );
});

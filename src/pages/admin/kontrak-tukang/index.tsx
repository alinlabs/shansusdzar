import { useMemo, useState } from 'react';
import { Check, FileSignature, Plus, RotateCcw } from 'lucide-react';
import { Link } from 'react-router';
import { AdminActionLink } from '../../../components/admin/admin-action-buttons';
import { Button } from '../../../components/ui/button';
import { useDocumentTitle } from '../../../hooks/use-document-title';
import { formatRupiahSigned, formatShortDateId } from '../../../lib/finance-utils';
import { canEditPage } from '../../../lib/rbac';
import { resolveAdminRoutePath } from '../../../lib/site-url';
import { useAdminAuthStore } from '../../../store/admin-auth-store';
import { useDocumentsStore } from '../../../store/documents-store';
import { useProjectsStore } from '../../../store/projects-store';
import { useSiteContentStore } from '../../../store/site-content-store';
import type { ArtisanAgreementStatus } from '../../../types/documents';
import { AdminPageHeader } from '../admin-shell';
import {
  ARTISAN_AGREEMENT_STATUSES,
  applyProjectToArtisanAgreement,
  filterArtisanAgreements,
} from './logic';

const STATUS_STYLE_MAP: Record<ArtisanAgreementStatus, string> = {
  Draf: 'border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)]',
  Ditandatangani: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  Aktif: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  Selesai: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
};

export default function AdminKontrakTukangPage() {
  const businessConfig = useSiteContentStore((state) => state.businessConfig);
  const rawArtisanAgreements = useDocumentsStore((state) => state.artisanAgreements);
  const projects = useProjectsStore((state) => state.projects);

  const users = useAdminAuthStore((state) => state.users);
  const sessionUserId = useAdminAuthStore((state) => state.sessionUserId);

  useDocumentTitle(`Kontrak Tukang | Admin ${businessConfig.namaMerek}`);

  const currentUser = users.find((u) => u.id === sessionUserId) ?? null;
  const canEdit = canEditPage(currentUser, 'proyek');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ArtisanAgreementStatus>('all');

  const projectMap = useMemo(() => {
    const map = new Map<string, (typeof projects)[number]>();
    for (const project of projects) {
      map.set(project.id, project);
    }
    return map;
  }, [projects]);

  const artisanAgreements = useMemo(
    () =>
      rawArtisanAgreements.map((doc) => {
        const linked = doc.projectId ? projectMap.get(doc.projectId) : undefined;
        return linked ? applyProjectToArtisanAgreement(doc, linked, businessConfig) : doc;
      }),
    [rawArtisanAgreements, projectMap, businessConfig]
  );

  const projectClientNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projects) {
      if (project.namaKlien?.trim()) {
        map.set(project.id, project.namaKlien.trim());
      }
    }
    return map;
  }, [projects]);

  const visibleAgreements = useMemo(
    () => filterArtisanAgreements(artisanAgreements, searchQuery, statusFilter),
    [artisanAgreements, searchQuery, statusFilter]
  );

  const summaryStats = useMemo(() => {
    const totalContracts = artisanAgreements.length;
    const totalValue = artisanAgreements.reduce(
      (sum, item) => sum + (Number(item.nilaiKontrakTukang) || 0),
      0
    );
    const avgPercent =
      totalContracts > 0
        ? Math.round(
            (artisanAgreements.reduce((sum, item) => sum + (Number(item.persentaseKontrak) || 0), 0) /
              totalContracts) *
              10
          ) / 10
        : 13;
    const activeCount = artisanAgreements.filter(
      (item) => item.status === 'Ditandatangani' || item.status === 'Aktif'
    ).length;

    return { totalContracts, totalValue, avgPercent, activeCount };
  }, [artisanAgreements]);

  const hasCustomFilter = statusFilter !== 'all';
  const hasAnyFilter = searchQuery.trim().length > 0 || hasCustomFilter;

  const handleResetFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <AdminPageHeader
        title="Kontrak Tukang"
        description="Buat dan kelola Surat Perjanjian Kerja Sama (PKS) dengan perwakilan tukang atau tim produksi."
        search={{
          value: searchQuery,
          onChange: setSearchQuery,
          placeholder: 'Cari proyek, nama klien, atau nama perwakilan tukang...',
          ariaLabel: 'Cari kontrak tukang',
          hasActiveFilter: hasCustomFilter,
          onResetAll: handleResetFilters,
          filterAriaLabel: 'Filter status kontrak tukang',
          filterTitle: 'Filter status kontrak',
          renderFilterContent: (closeFilter) => (
            <div className="space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Status Kontrak
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { value: 'all', label: 'Semua' },
                    ...ARTISAN_AGREEMENT_STATUSES.map((st) => ({ value: st, label: st })),
                  ] as const
                ).map((opt) => {
                  const active = statusFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setStatusFilter(opt.value);
                        closeFilter();
                      }}
                      className={[
                        'inline-flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-[var(--radius-md)] border text-xs transition-colors cursor-pointer',
                        active
                          ? 'border-[var(--border-strong)] bg-[var(--surface-muted)] font-semibold text-[var(--text)]'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]',
                      ].join(' ')}
                    >
                      <span className="truncate">{opt.label}</span>
                      {active && <Check className="size-3.5 shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
              {hasCustomFilter && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  fullWidth
                  onClick={() => {
                    handleResetFilters();
                    closeFilter();
                  }}
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  <span>Reset Filter</span>
                </Button>
              )}
            </div>
          ),
        }}
        actions={
          canEdit ? (
            <AdminActionLink
              to={resolveAdminRoutePath('/kontrak-tukang/baru')}
              variant="primary"
              icon={<Plus className="size-3.5" />}
              label="Buat Kontrak Tukang"
              iconOnly
            />
          ) : undefined
        }
      />

      {/* Ringkasan KPI */}
      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-center">
        <div className="p-3.5 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)]">
          <dt className="text-[11px] font-medium text-[var(--text-muted)]">Total Kontrak PKS</dt>
          <dd className="mt-1 text-base sm:text-lg font-bold text-[var(--text)] tabular-nums">
            {summaryStats.totalContracts}
          </dd>
        </div>
        <div className="p-3.5 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)]">
          <dt className="text-[11px] font-medium text-[var(--text-muted)]">Kontrak Aktif</dt>
          <dd className="mt-1 text-base sm:text-lg font-bold text-[var(--text)] tabular-nums">
            {summaryStats.activeCount}
          </dd>
        </div>
        <div className="p-3.5 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)]">
          <dt className="text-[11px] font-medium text-[var(--text-muted)]">Rata-rata Persentase</dt>
          <dd className="mt-1 text-base sm:text-lg font-bold text-[var(--text)] tabular-nums">
            {summaryStats.avgPercent}%
          </dd>
        </div>
        <div className="p-3.5 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)]">
          <dt className="text-[11px] font-medium text-[var(--text-muted)]">
            Total Nilai Kerja Sama
          </dt>
          <dd className="mt-1 text-base sm:text-lg font-bold text-[var(--text)] tabular-nums truncate">
            {formatRupiahSigned(summaryStats.totalValue)}
          </dd>
        </div>
      </dl>

      {visibleAgreements.length === 0 ? (
        <div className="p-8 border border-[var(--border)] bg-[var(--surface)] rounded-[var(--radius-lg)] text-center space-y-3">
          <div className="size-11 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] mx-auto flex items-center justify-center text-[var(--text-muted)]">
            <FileSignature className="size-5" aria-hidden="true" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <p className="text-sm font-semibold text-[var(--text)]">
              {hasAnyFilter
                ? 'Tidak ada kontrak tukang yang sesuai filter'
                : 'Belum ada Surat Perjanjian Kerja Sama'}
            </p>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              {hasAnyFilter
                ? 'Coba ubah kata kunci pencarian atau reset filter status.'
                : 'Buat kontrak tukang dengan mengaitkan proyek dan perwakilan tim produksi. Nilai kontrak otomatis dihitung 13% dari nilai proyek dan tetap dapat disesuaikan.'}
            </p>
          </div>
          {canEdit && !hasAnyFilter && (
            <div className="pt-1">
              <AdminActionLink
                to={resolveAdminRoutePath('/kontrak-tukang/baru')}
                variant="primary"
                icon={<Plus className="size-3.5" />}
                label="Buat Kontrak Tukang Pertama"
                hideLabelOnMobile={false}
              />
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {visibleAgreements.map((doc) => {
            const clientName =
              doc.namaKlien?.trim() ||
              (doc.projectId ? projectClientNameMap.get(doc.projectId) : '') ||
              '';

            return (
              <Link
                key={doc.id}
                to={resolveAdminRoutePath(`/kontrak-tukang/${doc.id}/edit`)}
                className="p-4 sm:p-5 border border-[var(--border)] bg-[var(--surface)] rounded-[var(--radius-lg)] flex flex-col justify-between gap-3.5 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    {clientName && (
                      <p className="text-[11px] font-medium text-[var(--text-muted)] truncate">
                        {clientName}
                      </p>
                    )}
                    <h2 className="text-sm sm:text-base font-bold text-[var(--text)] leading-snug">
                      {doc.namaProyek || 'Kontrak Kerja Sama Produksi'}
                    </h2>
                    <p className="text-xs sm:text-sm font-medium text-[var(--text-muted)] truncate">
                      {doc.namaPerwakilanTukang}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 whitespace-nowrap inline-flex items-center px-2.5 py-0.5 rounded-[var(--radius-sm)] border text-[11px] font-semibold ${STATUS_STYLE_MAP[doc.status]}`}
                  >
                    {doc.status}
                  </span>
                </div>

                <dl className="grid grid-cols-2 gap-2.5 tabular-nums text-center">
                  <div className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg)] min-w-0">
                    <dt className="text-[11px] text-[var(--text-muted)] truncate">
                      Tanggal Mulai
                    </dt>
                    <dd className="mt-0.5 text-xs font-semibold text-[var(--text)] truncate">
                      {formatShortDateId(doc.tanggalMulai)}
                    </dd>
                  </div>
                  <div className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg)] min-w-0">
                    <dt className="text-[11px] text-[var(--text-muted)] truncate">
                      Target Selesai
                    </dt>
                    <dd className="mt-0.5 text-xs font-semibold text-[var(--text)] truncate">
                      {formatShortDateId(doc.tanggalTargetSelesai)}
                    </dd>
                  </div>
                </dl>

                <dl className="grid grid-cols-3 gap-2 sm:gap-2.5 text-[11px] sm:text-xs tabular-nums text-center">
                  <div className="px-2 sm:px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg)] min-w-0">
                    <dt className="text-[11px] text-[var(--text-muted)] truncate">Nilai Proyek</dt>
                    <dd className="mt-0.5 font-semibold text-[var(--text)] truncate">
                      {formatRupiahSigned(doc.nilaiProyek)}
                    </dd>
                  </div>
                  <div className="px-2 sm:px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg)] min-w-0">
                    <dt className="text-[11px] text-[var(--text-muted)] truncate">Persentase</dt>
                    <dd className="mt-0.5 font-semibold text-[var(--text)] truncate">
                      {doc.persentaseKontrak}%
                    </dd>
                  </div>
                  <div className="px-2 sm:px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg)] min-w-0">
                    <dt className="text-[11px] text-[var(--text-muted)] truncate">Nilai Kontrak</dt>
                    <dd className="mt-0.5 font-semibold text-[var(--text)] truncate">
                      {formatRupiahSigned(doc.nilaiKontrakTukang)}
                    </dd>
                  </div>
                </dl>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Calendar, FolderKanban, MapPin, Printer, RotateCcw, Trash2 } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { AdminActionButton } from '../../../components/admin/admin-action-buttons';
import {
  AdminForm,
  type AdminFormSectionConfig,
} from '../../../components/admin/admin-form';
import { Button } from '../../../components/ui/button';
import {
  CurrencyInput,
  FormField,
  FormFieldStyleProvider,
  Input,
  Select,
} from '../../../components/ui/form-controls';
import { Modal } from '../../../components/ui/modal';
import { useDocumentTitle } from '../../../hooks/use-document-title';
import { formatRupiahSigned, formatShortDateId } from '../../../lib/finance-utils';
import { downloadArtisanAgreementPdf } from '../../../lib/pdf/build-workshop-documents-pdf';
import { canEditPage } from '../../../lib/rbac';
import { resolveAdminRoutePath } from '../../../lib/site-url';
import { useAdminAuthStore } from '../../../store/admin-auth-store';
import { useDocumentsStore } from '../../../store/documents-store';
import { useProjectsStore } from '../../../store/projects-store';
import { useSiteContentStore } from '../../../store/site-content-store';
import type { ArtisanAgreementDocument } from '../../../types/documents';
import {
  ARTISAN_AGREEMENT_STATUSES,
  DEFAULT_ARTISAN_CONTRACT_PERCENTAGE,
  applyProjectToArtisanAgreement,
  buildAutoArtisanAgreementProvisions,
  createEmptyArtisanAgreement,
  normalizeArtisanAgreementPayload,
  syncArtisanAmount,
  syncArtisanPercentage,
  validateArtisanAgreementDraft,
} from './logic';

export default function AdminKontrakTukangFormPage() {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();

  const businessConfig = useSiteContentStore((state) => state.businessConfig);
  const projects = useProjectsStore((state) => state.projects);
  const artisanAgreements = useDocumentsStore((state) => state.artisanAgreements);
  const upsertArtisanAgreement = useDocumentsStore((state) => state.upsertArtisanAgreement);
  const deleteArtisanAgreement = useDocumentsStore((state) => state.deleteArtisanAgreement);

  const users = useAdminAuthStore((state) => state.users);
  const sessionUserId = useAdminAuthStore((state) => state.sessionUserId);
  const recordActivity = useAdminAuthStore((state) => state.recordActivity);

  const currentUser = users.find((u) => u.id === sessionUserId) ?? null;
  const canEdit = canEditPage(currentUser, 'proyek');

  const isEditMode = Boolean(id);
  const existingDoc = useMemo(
    () => (id ? artisanAgreements.find((item) => item.id === id) ?? null : null),
    [id, artisanAgreements]
  );

  const targetFormKey = isEditMode
    ? existingDoc
      ? `edit:${existingDoc.id}`
      : `missing:${id}`
    : 'new';

  const buildInitialDraft = (): ArtisanAgreementDocument => {
    if (existingDoc) {
      const cloned = structuredClone(existingDoc);
      const matchedProject = cloned.projectId
        ? projects.find((prj) => prj.id === cloned.projectId)
        : undefined;
      return matchedProject
        ? applyProjectToArtisanAgreement(cloned, matchedProject, businessConfig)
        : cloned;
    }
    return createEmptyArtisanAgreement(artisanAgreements.length + 1, businessConfig);
  };

  const [values, setValues] = useState<ArtisanAgreementDocument>(() => buildInitialDraft());
  const [percentageInput, setPercentageInput] = useState<string>(() =>
    String(
      existingDoc ? existingDoc.persentaseKontrak : DEFAULT_ARTISAN_CONTRACT_PERCENTAGE
    )
  );
  const [initializedKey, setInitializedKey] = useState<string>(targetFormKey);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  useEffect(() => {
    if (initializedKey === targetFormKey) return;
    const nextInitial = buildInitialDraft();
    setValues(nextInitial);
    setPercentageInput(String(nextInitial.persentaseKontrak));
    setFormError(null);
    setFieldErrors({});
    setInitializedKey(targetFormKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initializedKey, targetFormKey, existingDoc, artisanAgreements.length, businessConfig, projects]);

  useDocumentTitle(
    `${isEditMode && existingDoc ? `Edit ${existingDoc.nomorKontrak}` : 'Buat Kontrak Tukang'} | Admin ${businessConfig.namaMerek}`
  );

  const handleSelectProject = (nextProjectId: string) => {
    setFieldErrors((prev) => {
      if (!prev.projectId) return prev;
      const next = { ...prev };
      delete next.projectId;
      return next;
    });

    if (!nextProjectId) {
      setValues((prev) => ({
        ...prev,
        projectId: undefined,
        namaProyek: '',
        namaKlien: '',
        lokasiProyek: '',
        nilaiProyek: 0,
        nilaiKontrakTukang: 0,
        tanggalMulai: '',
        tanggalTargetSelesai: '',
      }));
      return;
    }

    const matched = projects.find((item) => item.id === nextProjectId);
    if (!matched) return;
    setValues((prev) => {
      const next = applyProjectToArtisanAgreement(
        prev,
        matched,
        businessConfig,
        isEditMode ? undefined : artisanAgreements.length + 1
      );
      setPercentageInput(String(next.persentaseKontrak));
      return next;
    });
  };

  const handleResetPercentageDefault = () => {
    setValues((prev) => syncArtisanPercentage(prev, DEFAULT_ARTISAN_CONTRACT_PERCENTAGE));
    setPercentageInput(String(DEFAULT_ARTISAN_CONTRACT_PERCENTAGE));
  };

  const linkedProject = useMemo(
    () => (values.projectId ? projects.find((prj) => prj.id === values.projectId) ?? null : null),
    [values.projectId, projects]
  );

  const autoProvisions = useMemo(
    () => buildAutoArtisanAgreementProvisions(values, businessConfig),
    [values, businessConfig]
  );

  const handlePrintPreview = () => {
    const normalized = normalizeArtisanAgreementPayload(values, businessConfig);
    void downloadArtisanAgreementPdf(normalized, businessConfig);
    recordActivity(
      'Mencetak PDF Surat Perjanjian Kerja Sama Tukang',
      'Kontrak Tukang',
      `${normalized.nomorKontrak} · ${normalized.namaPerwakilanTukang}`
    );
  };

  const handleConfirmDelete = () => {
    if (!canEdit || !existingDoc) return;
    deleteArtisanAgreement(existingDoc.id);
    recordActivity(
      'Menghapus Surat Perjanjian Kerja Sama Tukang',
      'Kontrak Tukang',
      `${existingDoc.nomorKontrak} · ${existingDoc.namaProyek}`
    );
    setIsDeleteModalOpen(false);
    navigate(resolveAdminRoutePath('/kontrak-tukang'));
  };

  const sections = useMemo<AdminFormSectionConfig<ArtisanAgreementDocument>[]>(
    () => [
      {
        id: 'proyek-nilai-kontrak',
        title: 'Proyek Terkait & Nilai Kontrak Kerja Sama (Default 13%)',
        mobileTabLabel: 'Proyek & Nilai',
        headerVariant: 'accent',
        columns: 2,
        fields: [
          {
            name: 'projectId',
            label: 'Pilih Proyek Terkait',
            type: 'custom',
            colSpan: 'full',
            render: ({ id: fieldId, readOnly, error }) => (
              <div className="space-y-3">
                <FormField id={fieldId} label="Pilih Proyek Terkait" required error={error}>
                  <Select
                    id={fieldId}
                    disabled={readOnly}
                    value={values.projectId ?? ''}
                    aria-invalid={Boolean(error)}
                    onChange={(e) => handleSelectProject(e.target.value)}
                  >
                    <option value="">-- Pilih proyek dari daftar proyek --</option>
                    {projects.map((prj) => (
                      <option key={prj.id} value={prj.id}>
                        {prj.id} · {prj.namaProyek} ({prj.namaKlien}) —{' '}
                        {formatRupiahSigned(prj.nilaiKontrak)}
                      </option>
                    ))}
                  </Select>
                </FormField>

                {values.projectId && (values.namaProyek || linkedProject) ? (
                  <div
                    data-testid="kontrak-tukang-project-card"
                    className="p-3.5 sm:p-4 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg)] space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        {values.namaKlien && (
                          <p className="text-[11px] font-medium text-[var(--text-muted)]">
                            {values.namaKlien}
                          </p>
                        )}
                        <h3 className="text-sm font-bold text-[var(--text)] leading-snug">
                          {values.namaProyek}
                        </h3>
                        {values.lokasiProyek && (
                          <p className="flex items-start gap-1.5 text-xs text-[var(--text-muted)] pt-0.5">
                            <MapPin className="size-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>{values.lokasiProyek}</span>
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] text-[11px] font-semibold text-[var(--text-muted)]">
                        <FolderKanban className="size-3 shrink-0" aria-hidden="true" />
                        <span>{values.projectId}</span>
                      </span>
                    </div>

                    <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2.5 border-t border-[var(--border)] tabular-nums">
                      <div className="px-3 py-2 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)]">
                        <dt className="text-[11px] text-[var(--text-muted)]">
                          Nilai Proyek (Otomatis)
                        </dt>
                        <dd className="mt-0.5 text-xs sm:text-sm font-bold text-[var(--text)]">
                          {formatRupiahSigned(values.nilaiProyek)}
                        </dd>
                      </div>
                      <div className="px-3 py-2 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)]">
                        <dt className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                          <Calendar className="size-3 shrink-0" aria-hidden="true" />
                          <span>Mulai Proyek</span>
                        </dt>
                        <dd className="mt-0.5 text-xs sm:text-sm font-semibold text-[var(--text)]">
                          {values.tanggalMulai ? formatShortDateId(values.tanggalMulai) : '-'}
                        </dd>
                      </div>
                      <div className="px-3 py-2 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)]">
                        <dt className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                          <Calendar className="size-3 shrink-0" aria-hidden="true" />
                          <span>Target Selesai</span>
                        </dt>
                        <dd className="mt-0.5 text-xs sm:text-sm font-semibold text-[var(--text)]">
                          {values.tanggalTargetSelesai
                            ? formatShortDateId(values.tanggalTargetSelesai)
                            : '-'}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ) : (
                  <p className="px-3.5 py-3 rounded-[var(--radius-md)] border border-dashed border-[var(--border)] bg-[var(--bg)]/60 text-xs text-[var(--text-muted)]">
                    Pilih proyek terlebih dahulu untuk mengisi nama proyek, klien, nilai proyek, dan jadwal pelaksanaan secara otomatis.
                  </p>
                )}
              </div>
            ),
          },
          {
            name: 'persentaseKontrak',
            label: 'Persentase Kontrak Tukang (%)',
            type: 'custom',
            render: ({ id: fieldId, readOnly, error }) => (
              <FormField
                id={fieldId}
                label="Persentase Kontrak Tukang (%)"
                required
                error={error}
                labelAction={
                  !readOnly && values.persentaseKontrak !== DEFAULT_ARTISAN_CONTRACT_PERCENTAGE ? (
                    <button
                      type="button"
                      onClick={handleResetPercentageDefault}
                      title="Kembalikan ke standar 13%"
                      aria-label="Reset persentase ke 13%"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                    >
                      <RotateCcw className="size-3" aria-hidden="true" />
                      <span>13%</span>
                    </button>
                  ) : undefined
                }
              >
                <Input
                  id={fieldId}
                  type="number"
                  step="0.5"
                  min={0.1}
                  max={100}
                  disabled={readOnly}
                  value={percentageInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setPercentageInput(raw);
                    if (!raw.trim()) {
                      setValues((prev) => ({
                        ...prev,
                        persentaseKontrak: 0,
                        nilaiKontrakTukang: 0,
                      }));
                      return;
                    }
                    const nextPct = Number(raw);
                    if (Number.isFinite(nextPct)) {
                      setValues((prev) => syncArtisanPercentage(prev, nextPct));
                    }
                  }}
                />
              </FormField>
            ),
          },
          {
            name: 'nilaiKontrakTukang',
            label: 'Nilai Kontrak Tukang (IDR)',
            type: 'custom',
            render: ({ id: fieldId, readOnly, error }) => (
              <FormField id={fieldId} label="Nilai Kontrak Tukang / Produksi (IDR)" error={error}>
                <CurrencyInput
                  id={fieldId}
                  disabled={readOnly}
                  value={values.nilaiKontrakTukang}
                  onValueChange={(nextAmt) => {
                    setValues((prev) => {
                      const next = syncArtisanAmount(prev, nextAmt ?? 0);
                      setPercentageInput(String(next.persentaseKontrak));
                      return next;
                    });
                  }}
                />
              </FormField>
            ),
          },
          {
            name: 'status',
            label: 'Status Kontrak',
            type: 'select',
            colSpan: 'full',
            options: ARTISAN_AGREEMENT_STATUSES.map((st) => ({ value: st, label: st })),
          },
        ],
        renderContent: () =>
          values.projectId ? (
            <div
              data-testid="kontrak-tukang-auto-provisions-preview"
              className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg)] space-y-1 text-xs"
            >
              <p className="font-semibold text-[var(--text)]">
                Ringkasan Ketentuan Otomatis ({values.persentaseKontrak}%)
              </p>
              <p className="text-[var(--text-muted)] leading-relaxed">
                {autoProvisions.autoNoteText}
              </p>
              <p className="text-[11px] text-[var(--text-subtle)]">
                Nomor surat dan seluruh pasal ketentuan otomatis disesuaikan pada PDF PKS, dengan tanggal penandatanganan dikosongkan untuk pengisian manual.
              </p>
            </div>
          ) : null,
      },
      {
        id: 'pihak-perjanjian',
        title: 'Perwakilan Tukang / Produksi (1 Penanggung Jawab) & Owner',
        mobileTabLabel: 'Para Pihak',
        headerVariant: 'accent',
        columns: 2,
        fields: [
          {
            name: 'namaPerwakilanTukang',
            label: 'Nama Perwakilan Penanggung Jawab Tukang',
            type: 'text',
            required: true,
            placeholder: 'Contoh: Bapak Dedi Kurniawan',
          },
          {
            name: 'jabatanPerwakilanTukang',
            label: 'Peran / Keahlian',
            type: 'text',
            placeholder: 'Contoh: Kepala Tukang / Koordinator Produksi',
          },
          {
            name: 'teleponPerwakilanTukang',
            label: 'Telepon / WhatsApp Perwakilan Tukang',
            type: 'tel',
            placeholder: '0812-xxxx-xxxx',
          },
          {
            name: 'nomorIdentitasTukang',
            label: 'No. KTP / Identitas (Opsional)',
            type: 'text',
            placeholder: 'NIK 16 digit (opsional)',
          },
          {
            name: 'alamatPerwakilanTukang',
            label: 'Alamat Perwakilan Tukang (Opsional)',
            type: 'text',
            colSpan: 'full',
            placeholder: 'Alamat tempat tinggal penanggung jawab tukang',
          },
        ],
        renderContent: () => (
          <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg)] space-y-1.5 text-xs">
            <p className="font-semibold text-[var(--text)]">
              Pihak Pertama (Owner — Terisi Otomatis)
            </p>
            <p className="text-[var(--text-muted)]">
              <strong className="text-[var(--text)]">{values.namaPemilik}</strong> ·{' '}
              {values.jabatanPemilik} ({values.perusahaan}) · {values.teleponPemilik}
            </p>
            <p className="text-[var(--text-muted)]">{values.alamatWorkshop}</p>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      isEditMode,
      artisanAgreements.length,
      projects,
      linkedProject,
      values.projectId,
      values.namaProyek,
      values.namaKlien,
      values.lokasiProyek,
      values.nilaiProyek,
      values.tanggalMulai,
      values.tanggalTargetSelesai,
      values.persentaseKontrak,
      percentageInput,
      values.nilaiKontrakTukang,
      values.namaPemilik,
      values.jabatanPemilik,
      values.perusahaan,
      values.teleponPemilik,
      values.alamatWorkshop,
      autoProvisions.autoNoteText,
    ]
  );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit) return;

    const syncedValues = linkedProject
      ? applyProjectToArtisanAgreement(
          values,
          linkedProject,
          businessConfig,
          isEditMode ? undefined : artisanAgreements.length + 1
        )
      : values;

    const validation = validateArtisanAgreementDraft(syncedValues);
    if (!validation.valid) {
      setFormError(validation.formError);
      setFieldErrors(validation.fieldErrors);
      return;
    }

    const payload = normalizeArtisanAgreementPayload(syncedValues, businessConfig);
    upsertArtisanAgreement(payload);
    recordActivity(
      isEditMode
        ? 'Memperbarui Surat Perjanjian Kerja Sama Tukang'
        : 'Membuat Surat Perjanjian Kerja Sama Tukang',
      'Kontrak Tukang',
      `${payload.nomorKontrak} · ${payload.namaPerwakilanTukang} (${payload.persentaseKontrak}%)`
    );
    navigate(resolveAdminRoutePath('/kontrak-tukang'));
  };

  return (
    <FormFieldStyleProvider labelTone="thin" hideHints>
      <div className="[&_input]:font-medium [&_textarea]:font-medium">
        <AdminForm
          title={
            isEditMode
              ? 'Edit Surat Perjanjian Kerja Sama'
              : 'Buat Surat Perjanjian Kerja Sama (Kontrak Tukang)'
          }
          backTo={resolveAdminRoutePath('/kontrak-tukang')}
          backLabel="Kembali ke Kontrak Tukang"
          submitLabel={isEditMode ? 'Simpan Perubahan' : 'Simpan Kontrak Tukang'}
          actionMode="header-icon-mobile-bottom"
          values={values}
          onChange={setValues}
          sections={sections}
          onSubmit={handleSubmit}
          formError={formError}
          fieldErrors={fieldErrors}
          readOnly={!canEdit}
          extraHeaderActions={
            isEditMode && existingDoc ? (
              <>
                <AdminActionButton
                  icon={<Printer className="size-3.5" />}
                  label="Cetak PDF PKS"
                  onClick={handlePrintPreview}
                />
                {canEdit && (
                  <AdminActionButton
                    variant="danger"
                    icon={<Trash2 className="size-3.5" />}
                    label={`Hapus kontrak ${existingDoc.nomorKontrak}`}
                    iconOnly
                    onClick={() => setIsDeleteModalOpen(true)}
                  />
                )}
              </>
            ) : undefined
          }
          notFoundState={
            isEditMode && !existingDoc
              ? {
                  title: 'Kontrak Tukang Tidak Ditemukan',
                  message:
                    'Dokumen kontrak tukang yang Anda cari tidak tersedia atau telah dihapus.',
                }
              : undefined
          }
        />

        <Modal
          isOpen={isDeleteModalOpen}
          onClose={() => setIsDeleteModalOpen(false)}
          title="Hapus Kontrak Tukang"
          size="sm"
          footer={
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setIsDeleteModalOpen(false)}
              >
                Batal
              </Button>
              <Button type="button" variant="danger" size="sm" onClick={handleConfirmDelete}>
                Hapus Kontrak
              </Button>
            </div>
          }
        >
          <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
            Hapus kontrak <strong className="text-[var(--text)]">{existingDoc?.namaProyek}</strong>{' '}
            ({existingDoc?.nomorKontrak})? Tindakan ini tidak dapat dibatalkan.
          </p>
        </Modal>
      </div>
    </FormFieldStyleProvider>
  );
}

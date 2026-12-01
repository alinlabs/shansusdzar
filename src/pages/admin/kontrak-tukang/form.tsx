import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Printer, RotateCcw, Trash2 } from 'lucide-react';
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
import { formatRupiahSigned } from '../../../lib/finance-utils';
import { downloadArtisanAgreementPdf } from '../../../lib/pdf/build-workshop-documents-pdf';
import { canEditPage } from '../../../lib/rbac';
import { useAdminAuthStore } from '../../../store/admin-auth-store';
import { useDocumentsStore } from '../../../store/documents-store';
import { useProjectsStore } from '../../../store/projects-store';
import { useSiteContentStore } from '../../../store/site-content-store';
import type { ArtisanAgreementDocument } from '../../../types/documents';
import {
  ARTISAN_AGREEMENT_STATUSES,
  DEFAULT_ARTISAN_CONTRACT_PERCENTAGE,
  applyProjectToArtisanAgreement,
  createEmptyArtisanAgreement,
  normalizeArtisanAgreementPayload,
  syncArtisanAmount,
  syncArtisanPercentage,
  syncArtisanProjectValue,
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

  const [values, setValues] = useState<ArtisanAgreementDocument>(() => {
    if (existingDoc) return structuredClone(existingDoc);
    return createEmptyArtisanAgreement(artisanAgreements.length + 1, businessConfig);
  });
  const [initializedKey, setInitializedKey] = useState<string>(targetFormKey);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  useEffect(() => {
    if (initializedKey === targetFormKey) return;
    setValues(
      existingDoc
        ? structuredClone(existingDoc)
        : createEmptyArtisanAgreement(artisanAgreements.length + 1, businessConfig)
    );
    setFormError(null);
    setFieldErrors({});
    setInitializedKey(targetFormKey);
  }, [initializedKey, targetFormKey, existingDoc, artisanAgreements.length, businessConfig]);

  useDocumentTitle(
    `${isEditMode && existingDoc ? `Edit ${existingDoc.nomorKontrak}` : 'Buat Kontrak Tukang'} | Admin ${businessConfig.namaMerek}`
  );

  const handleSelectProject = (nextProjectId: string) => {
    if (!nextProjectId) {
      setValues((prev) => ({
        ...prev,
        projectId: undefined,
      }));
      return;
    }
    const matched = projects.find((item) => item.id === nextProjectId);
    if (!matched) return;
    setValues((prev) =>
      applyProjectToArtisanAgreement(
        prev,
        matched,
        businessConfig,
        isEditMode ? undefined : artisanAgreements.length + 1
      )
    );
  };

  const handleResetPercentageDefault = () => {
    setValues((prev) => syncArtisanPercentage(prev, DEFAULT_ARTISAN_CONTRACT_PERCENTAGE));
  };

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
    navigate('/admin/kontrak-tukang');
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
            render: ({ id: fieldId, readOnly }) => (
              <FormField id={fieldId} label="Pilih Proyek Terkait">
                <Select
                  id={fieldId}
                  disabled={readOnly}
                  value={values.projectId ?? ''}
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
            ),
          },
          {
            name: 'nomorKontrak',
            label: 'Nomor Surat Perjanjian Kerja Sama (PKS)',
            type: 'text',
            required: true,
            placeholder: 'Contoh: 001/PKS/SDI-K/003/XI/2026',
          },
          {
            name: 'status',
            label: 'Status Kontrak',
            type: 'select',
            options: ARTISAN_AGREEMENT_STATUSES.map((st) => ({ value: st, label: st })),
          },
          {
            name: 'namaProyek',
            label: 'Nama Proyek Pengerjaan',
            type: 'text',
            required: true,
            placeholder: 'Otomatis terisi saat memilih proyek atau isi manual',
          },
          {
            name: 'namaKlien',
            label: 'Nama Klien',
            type: 'text',
            placeholder: 'Otomatis terisi saat memilih proyek atau isi manual',
          },
          {
            name: 'lokasiProyek',
            label: 'Lokasi Pengerjaan Proyek',
            type: 'text',
            colSpan: 'full',
            placeholder: 'Alamat atau kota lokasi pekerjaan',
          },
          {
            name: 'nilaiProyek',
            label: 'Nilai Proyek (Acuan Kontrak)',
            type: 'custom',
            render: ({ id: fieldId, readOnly }) => (
              <FormField id={fieldId} label="Nilai Proyek (IDR)">
                <CurrencyInput
                  id={fieldId}
                  disabled={readOnly}
                  value={values.nilaiProyek}
                  onValueChange={(nextVal) =>
                    setValues((prev) => syncArtisanProjectValue(prev, nextVal ?? 0))
                  }
                />
              </FormField>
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
                  value={values.persentaseKontrak}
                  onChange={(e) => {
                    const nextPct = Number(e.target.value);
                    setValues((prev) =>
                      syncArtisanPercentage(prev, Number.isFinite(nextPct) ? nextPct : 0)
                    );
                  }}
                />
              </FormField>
            ),
          },
          {
            name: 'nilaiKontrakTukang',
            label: 'Nilai Kontrak Tukang (IDR)',
            type: 'custom',
            colSpan: 'full',
            render: ({ id: fieldId, readOnly, error }) => (
              <FormField id={fieldId} label="Nilai Kontrak Tukang / Produksi (IDR)" error={error}>
                <CurrencyInput
                  id={fieldId}
                  disabled={readOnly}
                  value={values.nilaiKontrakTukang}
                  onValueChange={(nextAmt) =>
                    setValues((prev) => syncArtisanAmount(prev, nextAmt ?? 0))
                  }
                />
              </FormField>
            ),
          },
          {
            name: 'tanggalKontrak',
            label: 'Tanggal Penandatanganan',
            type: 'date',
          },
          {
            name: 'tanggalMulai',
            label: 'Tanggal Mulai Kerja',
            type: 'date',
          },
          {
            name: 'tanggalTargetSelesai',
            label: 'Target Selesai Kerja',
            type: 'date',
          },
        ],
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
      {
        id: 'ketentuan-kerja-sama',
        title: 'Ketentuan Kerja Sama & Catatan Tambahan',
        mobileTabLabel: 'Ketentuan',
        fields: [
          {
            name: 'syaratKetentuan',
            label: 'Ketentuan Kerja Sama Khusus (Opsional — kosongkan untuk teks standar otomatis)',
            type: 'textarea',
            rows: 5,
            placeholder:
              'Kosongkan jika ingin menggunakan 5 poin ketentuan standar Surat Perjanjian Kerja Sama (lingkup kerja, nilai 13% atau hasil edit, pencairan bertahap, mutu, & jadwal).',
          },
          {
            name: 'catatanTambahan',
            label: 'Catatan Tambahan (Opsional)',
            type: 'textarea',
            rows: 2,
            placeholder: 'Catatan khusus workshop, jadwal tukang, atau peralatan kerja.',
          },
        ],
      },
    ],
    [
      isEditMode,
      artisanAgreements.length,
      projects,
      values.projectId,
      values.nilaiProyek,
      values.persentaseKontrak,
      values.nilaiKontrakTukang,
      values.namaPemilik,
      values.jabatanPemilik,
      values.perusahaan,
      values.teleponPemilik,
      values.alamatWorkshop,
    ]
  );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit) return;

    const validation = validateArtisanAgreementDraft(values);
    if (!validation.valid) {
      setFormError(validation.formError);
      setFieldErrors(validation.fieldErrors);
      return;
    }

    const payload = normalizeArtisanAgreementPayload(values, businessConfig);
    upsertArtisanAgreement(payload);
    recordActivity(
      isEditMode
        ? 'Memperbarui Surat Perjanjian Kerja Sama Tukang'
        : 'Membuat Surat Perjanjian Kerja Sama Tukang',
      'Kontrak Tukang',
      `${payload.nomorKontrak} · ${payload.namaPerwakilanTukang} (${payload.persentaseKontrak}%)`
    );
    navigate('/admin/kontrak-tukang');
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
          backTo="/admin/kontrak-tukang"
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

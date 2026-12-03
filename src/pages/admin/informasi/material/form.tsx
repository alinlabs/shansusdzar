import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  AdminForm,
  AdminFormSectionCard,
  type AdminFormSectionConfig,
} from '../../../../components/admin/admin-form';
import { ImageFallback } from '../../../../components/ui/image-fallback';
import { ProtectedMediaButton } from '../../../../components/ui/protected-media-button';
import { useDocumentTitle } from '../../../../hooks/use-document-title';
import { canEditPage } from '../../../../lib/rbac';
import { resolveAdminRoutePath } from '../../../../lib/site-url';
import { useAdminAuthStore } from '../../../../store/admin-auth-store';
import { useSiteContentStore } from '../../../../store/site-content-store';
import {
  createEmptyMaterialDraft,
  normalizeMaterialFromDraft,
  toMaterialFormDraft,
  validateMaterialDraft,
  type MaterialFormDraft,
} from './logic';

export default function AdminMaterialFormPage() {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const backPath = resolveAdminRoutePath('/informasi/material');

  const shortBrandName = useSiteContentStore((state) => state.businessConfig.namaMerek);
  const materials = useSiteContentStore((state) => state.materials);
  const upsertMaterial = useSiteContentStore((state) => state.upsertMaterial);

  const users = useAdminAuthStore((state) => state.users);
  const sessionUserId = useAdminAuthStore((state) => state.sessionUserId);
  const recordActivity = useAdminAuthStore((state) => state.recordActivity);

  const currentUser = users.find((u) => u.id === sessionUserId) ?? null;
  const canEdit = canEditPage(currentUser, 'material');

  const isEditMode = Boolean(id);
  const existingMaterial = useMemo(
    () => (id ? materials.find((m) => m.id === id) ?? null : null),
    [id, materials]
  );

  const [values, setValues] = useState<MaterialFormDraft>(() =>
    existingMaterial ? toMaterialFormDraft(existingMaterial) : createEmptyMaterialDraft()
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});

  useDocumentTitle(
    `${isEditMode ? 'Edit Material' : 'Tambah Material'} | Admin ${shortBrandName}`
  );

  const sections = useMemo<AdminFormSectionConfig<MaterialFormDraft>[]>(
    () => [
      {
        id: 'spesifikasi-material',
        title: 'Spesifikasi Material',
        mobileTabLabel: 'Spesifikasi',
        columns: 2,
        fields: [
          {
            name: 'nama',
            label: 'Nama Material',
            type: 'text',
            required: true,
          },
          {
            name: 'kategori',
            label: 'Kategori',
            type: 'select',
            options: [
              { value: 'papan', label: 'Material Utama' },
              { value: 'finishing', label: 'Finishing/Laminasi' },
            ],
          },
          {
            name: 'bestForText',
            label: 'Rekomendasi Ruang (pisahkan koma)',
            type: 'text',
          },
          {
            name: 'gambarReferensi',
            label: 'Path / URL Gambar Referensi',
            type: 'image',
            imagePreviewPosition: 'side',
            imageAspectRatio: '4/3',
            imageCdnFolder: 'material',
            imageSimilarityContext: (v) => [v.nama, v.bestForText].filter(Boolean).join(' '),
            placeholder: '/sample-produk/gambar/...',
          },
          {
            name: 'ketahananLembap',
            label: 'Tahan Lembap (0–100)',
            type: 'number',
            min: 0,
            max: 100,
          },
          {
            name: 'peringkatKeawetan',
            label: 'Kekuatan Struktur (0–100)',
            type: 'number',
            min: 0,
            max: 100,
          },
          {
            name: 'keterjangkauan',
            label: 'Keterjangkauan (0–100)',
            type: 'number',
            min: 0,
            max: 100,
          },
          {
            name: 'ringkasan',
            label: 'Ringkasan',
            type: 'textarea',
            colSpan: 'full',
          },
          {
            name: 'terbuatDari',
            label: 'Komposisi / Terbuat Dari',
            type: 'textarea',
            colSpan: 'full',
          },
          {
            name: 'kelebihanText',
            label: 'Kelebihan Utama (1 per baris)',
            type: 'textarea',
            colSpan: 'full',
          },
          {
            name: 'tipsPerawatan',
            label: 'Tips Perawatan',
            type: 'textarea',
            colSpan: 'full',
          },
        ],
      },
    ],
    []
  );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit) return;

    const validation = validateMaterialDraft(values);
    if (!validation.valid) {
      setFormError(validation.formError);
      setFieldErrors(validation.fieldErrors);
      return;
    }

    const payload = normalizeMaterialFromDraft(values);
    upsertMaterial(payload);
    recordActivity('Menyimpan spesifikasi material', 'Material', payload.nama);

    navigate(backPath, {
      state: {
        feedback: {
          type: 'ok',
          text: `Material "${payload.nama}" berhasil disimpan.`,
        },
      },
    });
  };

  return (
    <AdminForm
      title={isEditMode ? 'Edit Material' : 'Tambah Material'}
      backTo={backPath}
      backLabel="Kembali"
      submitLabel="Simpan"
      values={values}
      onChange={setValues}
      sections={sections}
      onSubmit={handleSubmit}
      formError={formError}
      fieldErrors={fieldErrors}
      readOnly={!canEdit}
      asideTabLabel="Pratinjau"
      notFoundState={
        isEditMode && !existingMaterial
          ? {
              title: 'Material Tidak Ditemukan',
              message: 'Data material tidak tersedia atau sudah dihapus.',
            }
          : undefined
      }
      aside={(() => {
        const trimmedPreviewSrc = values.gambarReferensi?.trim() ?? '';
        return (
          <AdminFormSectionCard title="Pratinjau Gambar">
            <ProtectedMediaButton
              testId="admin-material-preview-trigger"
              stopPropagation
              label={`Lihat pratinjau ${values.nama || 'material'}`}
              payload={
                trimmedPreviewSrc
                  ? {
                      items: [
                        {
                          id: values.id || 'material-preview',
                          kind: 'image',
                          src: trimmedPreviewSrc,
                          title: values.nama.trim() || 'Pratinjau Material',
                          alt: values.nama.trim() || 'Pratinjau Material',
                          fallbackLabel: values.nama.trim() || 'Material',
                        },
                      ],
                      initialIndex: 0,
                      consultation: {
                        sourceKind: 'admin',
                        itemId: values.id,
                        title: values.nama.trim() || 'Material',
                      },
                      allowConsultation: false,
                    }
                  : null
              }
              className="w-full rounded-[var(--radius-md)] overflow-hidden border border-[var(--border)] bg-[var(--surface-muted)]"
            >
              <ImageFallback
                src={trimmedPreviewSrc || undefined}
                alt={values.nama || 'Pratinjau Material'}
                aspectRatio="4/3"
                fallbackLabel={values.nama || 'Material'}
                className="rounded-none border-0"
              />
            </ProtectedMediaButton>
          </AdminFormSectionCard>
        );
      })()}
    />
  );
}

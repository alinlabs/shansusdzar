import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { AdminActionButton } from '../../../../components/admin/admin-action-buttons';
import {
  AdminForm,
  AdminFormSectionCard,
  type AdminFormSectionConfig,
} from '../../../../components/admin/admin-form';
import { FormField, ImageUrlInput, Input } from '../../../../components/ui/form-controls';
import { ImageFallback } from '../../../../components/ui/image-fallback';
import { ProtectedMediaButton } from '../../../../components/ui/protected-media-button';
import { resolveCatalogStartingPrice } from '../../../../lib/catalog-pricing';
import { productToMediaViewerItems } from '../../../../lib/media-viewer';
import { getProductCoverImage, isVideoMediaUrl } from '../../../../lib/product-catalog';
import { useDocumentTitle } from '../../../../hooks/use-document-title';
import { canEditPage } from '../../../../lib/rbac';
import { resolveAdminRoutePath } from '../../../../lib/site-url';
import { useAdminAuthStore } from '../../../../store/admin-auth-store';
import { useSiteContentStore } from '../../../../store/site-content-store';
import {
  ALLOWED_PRODUCT_CATEGORIES,
  createEmptyProductDraft,
  normalizeProductFromDraft,
  toProductFormDraft,
  validateProductDraft,
  type ProductFormDraft,
} from './logic';

function resolveDraftTariffUnitLabel(draft: ProductFormDraft): 'm²' | 'm' {
  return draft.meterLari ? 'm' : 'm²';
}

export default function AdminKatalogFormPage() {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const backPath = resolveAdminRoutePath('/produk');

  const shortBrandName = useSiteContentStore((state) => state.businessConfig.namaMerek);
  const customPricing = useSiteContentStore((state) => state.customPricing);
  const catalogOverride = useSiteContentStore((state) => state.catalogOverride);
  const loadedBaseCatalog = useSiteContentStore((state) => state.loadedBaseCatalog);
  const ensureBaseCatalogLoaded = useSiteContentStore((state) => state.ensureBaseCatalogLoaded);
  const upsertCatalogProduct = useSiteContentStore((state) => state.upsertCatalogProduct);

  const users = useAdminAuthStore((state) => state.users);
  const sessionUserId = useAdminAuthStore((state) => state.sessionUserId);
  const recordActivity = useAdminAuthStore((state) => state.recordActivity);

  useEffect(() => {
    void ensureBaseCatalogLoaded();
  }, [ensureBaseCatalogLoaded]);

  const currentUser = users.find((u) => u.id === sessionUserId) ?? null;
  const canEdit = canEditPage(currentUser, 'produk');

  const activeCatalog = catalogOverride ?? loadedBaseCatalog;
  const products = activeCatalog?.daftarProduk ?? [];
  const isEditMode = Boolean(id);

  const existingProduct = useMemo(
    () => (id ? products.find((p) => p.id === id) ?? null : null),
    [id, products]
  );

  const [values, setValues] = useState<ProductFormDraft>(() =>
    existingProduct ? toProductFormDraft(existingProduct) : createEmptyProductDraft(products.length + 1)
  );
  const [initializedId, setInitializedId] = useState<string | null>(() =>
    existingProduct ? existingProduct.id : isEditMode ? null : '__new__'
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});

  useEffect(() => {
    if (isEditMode && existingProduct && initializedId !== existingProduct.id) {
      setValues(toProductFormDraft(existingProduct));
      setFormError(null);
      setFieldErrors({});
      setInitializedId(existingProduct.id);
    } else if (!isEditMode && initializedId !== '__new__') {
      setValues(createEmptyProductDraft(products.length + 1));
      setFormError(null);
      setFieldErrors({});
      setInitializedId('__new__');
    }
  }, [isEditMode, existingProduct, initializedId, products.length]);

  useDocumentTitle(
    `${isEditMode ? 'Edit Produk Katalog' : 'Buat Produk Katalog Baru'} | Admin ${shortBrandName}`
  );

  const tariffUnitLabel = resolveDraftTariffUnitLabel(values);

  const sections = useMemo<AdminFormSectionConfig<ProductFormDraft>[]>(
    () => [
      {
        id: 'identitas-produk',
        title: 'Identitas',
        mobileTabLabel: 'Identitas',
        columns: 2,
        fields: [
          {
            name: 'name',
            label: 'Nama Produk',
            type: 'text',
            required: true,
            colSpan: 'full',
            placeholder: 'Kitchen set (kabinet atas & bawah)',
          },
          {
            name: 'category',
            label: 'Kategori Ruangan',
            type: 'select',
            required: true,
            options: ALLOWED_PRODUCT_CATEGORIES.map((cat) => ({
              value: cat,
              label: cat,
            })),
          },
          {
            name: 'referensiUkuranText',
            label: 'Referensi Ukuran (cm)',
            type: 'text',
            required: true,
            placeholder: '200x220, 250x220, 300x240',
          },
          {
            name: 'shortDescription',
            label: 'Deskripsi Singkat',
            type: 'textarea',
            required: true,
            colSpan: 'full',
            placeholder: 'Karakter desain dan fungsi utama...',
          },
        ],
      },
      {
        id: 'harga-status',
        title: 'Matriks Harga',
        mobileTabLabel: 'Harga',
        columns: 3,
        fields: [
          {
            name: 'meterLari',
            label: 'Hitung per Meter Lari (/m)',
            type: 'checkbox',
            colSpan: 'full',
          },
          {
            name: 'rateHplBlockboard',
            label: 'HPL · Blockboard 18 mm',
            type: 'currency',
            zeroAsEmpty: true,
            placeholder: `Rp / ${tariffUnitLabel} (0 = nonaktif)`,
          },
          {
            name: 'rateHplMultipleks',
            label: 'HPL · Multipleks 18 mm',
            type: 'currency',
            zeroAsEmpty: true,
            placeholder: `Rp / ${tariffUnitLabel} (0 = nonaktif)`,
          },
          {
            name: 'rateHplPvc',
            label: 'HPL · PVC Board 18 mm',
            type: 'currency',
            zeroAsEmpty: true,
            placeholder: `Rp / ${tariffUnitLabel} (0 = nonaktif)`,
          },
          {
            name: 'rateDucoBlockboard',
            label: 'Cat Duco · Blockboard 18 mm',
            type: 'currency',
            zeroAsEmpty: true,
            placeholder: `Mulai Rp / ${tariffUnitLabel}`,
          },
          {
            name: 'rateDucoMultipleks',
            label: 'Cat Duco · Multipleks 18 mm',
            type: 'currency',
            zeroAsEmpty: true,
            placeholder: `Mulai Rp / ${tariffUnitLabel}`,
          },
          {
            name: 'rateDucoPvc',
            label: 'Cat Duco · PVC Board 18 mm',
            type: 'currency',
            zeroAsEmpty: true,
            placeholder: `Mulai Rp / ${tariffUnitLabel}`,
          },
          {
            name: 'promo',
            label: 'Promo Coret (Opsional)',
            type: 'text',
            colSpan: 'full',
            placeholder: '10% atau 250000',
          },
        ],
      },
      {
        id: 'media-produk',
        title: 'Media & Model 3D',
        mobileTabLabel: 'Media & 3D',
        errorFields: ['gambarSampul', 'model3d', 'mediaText'],
        renderContent: (ctx) => {
          const mediaLines = ctx.values.mediaText.split('\n');
          const updateMediaLines = (nextLines: string[]) => {
            ctx.setFieldValue('mediaText', nextLines.join('\n'));
          };

          return (
            <div className="space-y-5">
              <FormField
                id="prod-cover-image"
                label="Gambar Sampul"
              >
                <ImageUrlInput
                  id="prod-cover-image"
                  disabled={ctx.readOnly}
                  previewPosition="top"
                  previewAspectRatio="4/3"
                  previewClassName="max-w-xs"
                  previewAlt={ctx.values.name || 'Pratinjau gambar sampul produk'}
                  previewFallbackLabel="Gambar Sampul"
                  cdnFolder="produk"
                  similarityContext={[ctx.values.name, ctx.values.category].filter(Boolean).join(' ')}
                  value={ctx.values.gambarSampul}
                  onValueChange={(nextUrl) => ctx.setFieldValue('gambarSampul', nextUrl)}
                  placeholder="/produk/gambar/kabinet-dapur-modular.webp"
                />
              </FormField>

              <FormField
                id="prod-model-3d"
                label="Model 3D (.glb)"
              >
                <Input
                  id="prod-model-3d"
                  disabled={ctx.readOnly}
                  value={ctx.values.model3d}
                  onChange={(e) => ctx.setFieldValue('model3d', e.target.value)}
                  placeholder="https://cdn.example.com/models/produk.glb"
                />
              </FormField>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-light tracking-[0.01em] text-[var(--text-muted)]">
                    Daftar Media Produk ({mediaLines.filter((line) => line.trim().length > 0).length})
                  </span>
                  {!ctx.readOnly && (
                    <AdminActionButton
                      icon={<Plus className="size-3.5" />}
                      label="Tambah Media"
                      onClick={() => updateMediaLines([...mediaLines, ''])}
                    />
                  )}
                </div>

                <div className="space-y-2.5">
                  {mediaLines.map((line, mediaIdx) => {
                    const isVideo = isVideoMediaUrl(line);
                    return (
                      <div
                        key={`prod-media-${mediaIdx}`}
                        className="grid grid-cols-[1fr_auto] gap-2.5 items-center"
                      >
                        {isVideo ? (
                          <div className="flex items-center gap-2.5">
                            <ProtectedMediaButton
                              stopPropagation
                              label={`Pratinjau video ${mediaIdx + 1}`}
                              payload={
                                line.trim()
                                  ? {
                                      items: [
                                        {
                                          id: `prod-video-draft-${mediaIdx}`,
                                          kind: 'video',
                                          src: line.trim(),
                                          poster: ctx.values.gambarSampul.trim() || undefined,
                                          title: `${ctx.values.name.trim() || 'Produk'} · Video ${mediaIdx + 1}`,
                                        },
                                      ],
                                      initialIndex: 0,
                                      consultation: {
                                        sourceKind: 'admin',
                                        title: ctx.values.name.trim() || 'Produk',
                                        category: ctx.values.category,
                                      },
                                      allowConsultation: false,
                                    }
                                  : null
                              }
                              className="inline-flex items-center justify-center w-16 h-11 shrink-0 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-muted)] text-[11px] font-medium text-[var(--text-muted)]"
                            >
                              Video
                            </ProtectedMediaButton>
                            <Input
                              id={`prod-media-item-${mediaIdx}`}
                              aria-label={`URL media video ${mediaIdx + 1}`}
                              disabled={ctx.readOnly}
                              value={line}
                              onChange={(e) =>
                                updateMediaLines(
                                  mediaLines.map((curr, idx) =>
                                    idx === mediaIdx ? e.target.value : curr
                                  )
                                )
                              }
                              placeholder="/hero.webm atau https://youtu.be/..."
                            />
                          </div>
                        ) : (
                          <ImageUrlInput
                            id={`prod-media-item-${mediaIdx}`}
                            aria-label={`URL media gambar ${mediaIdx + 1}`}
                            disabled={ctx.readOnly}
                            previewPosition="side"
                            previewAspectRatio="4/3"
                            previewAlt={`Media ${mediaIdx + 1} ${ctx.values.name || 'produk'}`}
                            previewFallbackLabel={`Media ${mediaIdx + 1}`}
                            cdnFolder="produk"
                            similarityContext={[ctx.values.name, ctx.values.category].filter(Boolean).join(' ')}
                            value={line}
                            onValueChange={(nextUrl) =>
                              updateMediaLines(
                                mediaLines.map((curr, idx) =>
                                  idx === mediaIdx ? nextUrl : curr
                                )
                              )
                            }
                            placeholder="/produk/gambar/kabinet-dapur-modular.webp"
                          />
                        )}
                        {!ctx.readOnly && (mediaLines.length > 1 || line.trim().length > 0) && (
                          <AdminActionButton
                            variant="danger"
                            icon={<Trash2 className="size-3.5" />}
                            label={`Hapus media ${mediaIdx + 1}`}
                            iconOnly
                            onClick={() => {
                              if (mediaLines.length <= 1) {
                                ctx.setFieldValue('mediaText', '');
                              } else {
                                updateMediaLines(mediaLines.filter((_, idx) => idx !== mediaIdx));
                              }
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        },
      },
      {
        id: 'customisasi-produk',
        title: `Customisasi (${values.customisasiItems.length})`,
        mobileTabLabel: 'Customisasi',
        headerAction: (ctx) =>
          !ctx.readOnly ? (
            <AdminActionButton
              icon={<Plus className="size-3.5" />}
              label="Tambah Customisasi"
              onClick={() =>
                ctx.setFieldValue('customisasiItems', [
                  ...ctx.values.customisasiItems,
                  'Customisasi Baru',
                ])
              }
            />
          ) : null,
        renderContent: (ctx) => (
          <div className="space-y-2.5">
            {ctx.values.customisasiItems.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Belum ada opsi customisasi bentuk atau model untuk produk ini.
              </p>
            ) : (
              ctx.values.customisasiItems.map((item, idx) => (
                <div
                  key={`customisasi-${idx}`}
                  className="grid grid-cols-[1fr_auto] gap-2.5 items-center"
                >
                  <Input
                    disabled={ctx.readOnly}
                    value={item}
                    onChange={(e) =>
                      ctx.setFieldValue(
                        'customisasiItems',
                        ctx.values.customisasiItems.map((curr, i) =>
                          i === idx ? e.target.value : curr
                        )
                      )
                    }
                    placeholder="Contoh: Lurus (Straight)"
                  />
                  {!ctx.readOnly && (
                    <AdminActionButton
                      variant="danger"
                      icon={<Trash2 className="size-3.5" />}
                      label={`Hapus customisasi ${item || idx + 1}`}
                      iconOnly
                      onClick={() =>
                        ctx.setFieldValue(
                          'customisasiItems',
                          ctx.values.customisasiItems.filter((_, i) => i !== idx)
                        )
                      }
                    />
                  )}
                </div>
              ))
            )}
          </div>
        ),
      },
      {
        id: 'include-produk',
        title: `Kelengkapan Include (${values.includeItems.length})`,
        mobileTabLabel: 'Include',
        headerAction: (ctx) =>
          !ctx.readOnly ? (
            <AdminActionButton
              icon={<Plus className="size-3.5" />}
              label="Tambah Include"
              onClick={() =>
                ctx.setFieldValue('includeItems', [
                  ...ctx.values.includeItems,
                  'Kelengkapan Gratis Baru',
                ])
              }
            />
          ) : null,
        renderContent: (ctx) => (
          <div className="space-y-2.5">
            {ctx.values.includeItems.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Belum ada daftar kelengkapan include untuk produk ini.
              </p>
            ) : (
              ctx.values.includeItems.map((item, idx) => (
                <div
                  key={`include-${idx}`}
                  className="grid grid-cols-[1fr_auto] gap-2.5 items-center"
                >
                  <Input
                    disabled={ctx.readOnly}
                    value={item}
                    onChange={(e) =>
                      ctx.setFieldValue(
                        'includeItems',
                        ctx.values.includeItems.map((curr, i) =>
                          i === idx ? e.target.value : curr
                        )
                      )
                    }
                    placeholder="Contoh: Engsel & rel laci soft-close"
                  />
                  {!ctx.readOnly && (
                    <AdminActionButton
                      variant="danger"
                      icon={<Trash2 className="size-3.5" />}
                      label={`Hapus include ${item || idx + 1}`}
                      iconOnly
                      onClick={() =>
                        ctx.setFieldValue(
                          'includeItems',
                          ctx.values.includeItems.filter((_, i) => i !== idx)
                        )
                      }
                    />
                  )}
                </div>
              ))
            )}
          </div>
        ),
      },
    ],
    [tariffUnitLabel, values.customisasiItems.length, values.includeItems.length]
  );

  const previewProductDraft = normalizeProductFromDraft(values);
  const previewImage = getProductCoverImage(previewProductDraft);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit) return;

    const validation = validateProductDraft(values, products);
    if (!validation.valid) {
      setFormError(validation.formError);
      setFieldErrors(validation.fieldErrors);
      return;
    }

    const finalProduct = normalizeProductFromDraft(values);
    const isUpdate = products.some((p) => p.id === finalProduct.id);
    await upsertCatalogProduct(finalProduct);
    recordActivity(
      isUpdate ? 'Memperbarui produk katalog' : 'Membuat produk katalog baru',
      'Katalog',
      finalProduct.nama
    );

    navigate(backPath, {
      state: {
        feedback: {
          type: 'ok',
          text: `Perubahan pada "${finalProduct.nama}" telah disimpan dan aktif di situs.`,
        },
      },
    });
  };

  const waitingForCatalog = isEditMode && !activeCatalog;

  return (
    <AdminForm
      title={isEditMode ? `Edit Produk` : 'Tambah Produk'}
      backTo={backPath}
      backLabel="Kembali ke Produk"
      submitLabel="Simpan Produk"
      values={values}
      onChange={setValues}
      sections={sections}
      onSubmit={handleSubmit}
      formError={formError}
      fieldErrors={fieldErrors}
      readOnly={!canEdit}
      asideTabLabel="Pratinjau"
      notFoundState={
        isEditMode && !waitingForCatalog && !existingProduct
          ? {
              title: 'Produk Tidak Ditemukan',
              message: 'Data produk tidak tersedia atau telah dihapus.',
            }
          : undefined
      }
      aside={(() => {
        const previewPrice = resolveCatalogStartingPrice(
          normalizeProductFromDraft(values),
          customPricing
        );
        return (
          <AdminFormSectionCard title="Pratinjau Kartu">
            <div className="space-y-3">
              <div className="relative rounded-[var(--radius-md)] overflow-hidden border border-[var(--border)] bg-[var(--surface-muted)]">
                <ProtectedMediaButton
                  testId="admin-product-form-preview-trigger"
                  stopPropagation
                  label={`Lihat pratinjau ${values.name || 'produk'}`}
                  payload={{
                    items: productToMediaViewerItems(previewProductDraft),
                    initialIndex: 0,
                    consultation: {
                      sourceKind: 'admin',
                      itemId: previewProductDraft.id,
                      title: previewProductDraft.nama,
                      category: previewProductDraft.kategori,
                    },
                    allowConsultation: false,
                  }}
                  className="w-full"
                >
                  <ImageFallback
                    src={previewImage}
                    alt={values.name || 'Pratinjau produk'}
                    aspectRatio="4/3"
                    fallbackLabel="Gambar"
                    className="rounded-none border-0"
                  />
                </ProtectedMediaButton>
                {previewPrice.promoActive && previewPrice.discountPercentLabel && (
                  <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center px-2 py-0.5 rounded-[var(--radius-sm)] border border-[var(--danger-border)] bg-[var(--danger)] text-white text-[10px] font-semibold leading-tight tabular-nums">
                    Hemat {previewPrice.discountPercentLabel}
                  </span>
                )}
              </div>
              <div className="space-y-1">
                <p className="text-xs text-[var(--text-muted)]">
                  {values.category || 'Kategori'} · {values.referensiUkuranText || '200x220'} cm
                </p>
                <p className="text-sm font-semibold text-[var(--text)]">
                  {values.name.trim() || 'Nama Produk'}
                </p>
                <div className="flex flex-wrap items-baseline gap-2 tabular-nums">
                  <p className="text-xs font-medium text-[var(--accent)]">
                    {previewPrice.label}
                    <span className="font-normal text-[var(--text-muted)]">
                      /{previewPrice.pricingUnitLabel}
                    </span>
                  </p>
                  {previewPrice.promoActive && previewPrice.compareAtFormattedAmount && (
                    <p className="text-[11px] text-[var(--text-subtle)] line-through">
                      {previewPrice.compareAtFormattedAmount}
                    </p>
                  )}
                </div>
                <p className="text-xs text-[var(--text-muted)] line-clamp-3">
                  {values.shortDescription.trim() || 'Deskripsi singkat produk akan tampil di sini.'}
                </p>
              </div>
            </div>
          </AdminFormSectionCard>
        );
      })()}
    />
  );
}

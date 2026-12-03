import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, Upload } from 'lucide-react';
import {
  buildAdminImageCatalogOptions,
  getImageCatalogDedupeKey,
  rankAndFilterAdminImageOptions,
  type AdminImageCatalogOption,
} from '../../lib/admin-image-catalog';
import {
  uploadImageToCdn,
  type CdnImageProvider,
  type CdnImageUploadResult,
} from '../../lib/cdn-image-upload';
import { useMediaSurfaceInteractions } from '../../lib/media-interaction-handlers';
import { useMediaInteractionStore } from '../../store/media-interaction-store';
import { useSiteContentStore } from '../../store/site-content-store';
import { ImageFallback, type AspectRatioPreset } from './image-fallback';
import { usePopoverPosition } from './popover-position';

export interface ImageUrlInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'defaultValue' | 'onChange'
  > {
  value?: string;
  hasError?: boolean;
  onValueChange?: (nextUrl: string) => void;
  /** Posisi pratinjau gambar terhadap kolom input: di atas ('top') atau di samping ('side'). */
  previewPosition?: 'top' | 'side';
  /** Rasio pratinjau gambar (menggunakan ImageFallback). */
  previewAspectRatio?: AspectRatioPreset;
  /** Alt text pratinjau gambar. */
  previewAlt?: string;
  /** Label fallback saat link gambar kosong atau gagal dimuat. */
  previewFallbackLabel?: string;
  /** Kelas CSS opsional untuk pembungkus pratinjau. */
  previewClassName?: string;
  /** Kelas CSS opsional untuk elemen img di dalam pratinjau. */
  previewImgClassName?: string;
  /** Muat pratinjau segera tanpa menunggu IntersectionObserver. */
  previewEager?: boolean;
  /** Nama folder tujuan unggahan CDN (ImageKit.io). */
  cdnFolder?: string;
  /** Override provider CDN secara opsional. */
  cdnProvider?: CdnImageProvider;
  /** Resolusi sisi terpanjang maksimal saat fallback kompresi klien. */
  maxDimension?: number;
  /** Label aksesibilitas tombol buka daftar gambar combobox. */
  pickerLabel?: string;
  /** Label aksesibilitas tombol upload di ujung kanan kolom input. */
  uploadLabel?: string;
  /** Kata kunci konteks (mis. nama & kategori produk) untuk memprioritaskan gambar serupa. */
  similarityContext?: string;
  /** Override opsional daftar opsi gambar combobox. */
  imageOptions?: readonly AdminImageCatalogOption[];
  onUploadComplete?: (result: CdnImageUploadResult) => void;
  onUploadError?: (message: string) => void;
}

export const ImageUrlInput = forwardRef<HTMLInputElement, ImageUrlInputProps>(
  function ImageUrlInput(
    {
      value = '',
      hasError = false,
      disabled = false,
      className = '',
      placeholder = '/images/... atau https://...',
      previewPosition = 'side',
      previewAspectRatio = '4/3',
      previewAlt = 'Pratinjau gambar',
      previewFallbackLabel = 'Pratinjau',
      previewClassName = '',
      previewImgClassName = '',
      previewEager = true,
      cdnFolder,
      cdnProvider,
      maxDimension,
      pickerLabel = 'Pilih gambar dari katalog',
      uploadLabel = 'Unggah gambar ke CDN',
      similarityContext,
      imageOptions,
      onValueChange,
      onUploadComplete,
      onUploadError,
      onFocus,
      onKeyDown,
      id,
      ...props
    },
    ref
  ) {
    const generatedId = useId();
    const controlId = id ?? generatedId;
    const listboxId = `${controlId}-listbox`;

    const catalogOverride = useSiteContentStore((state) => state.catalogOverride);
    const loadedBaseCatalog = useSiteContentStore((state) => state.loadedBaseCatalog);
    const ensureBaseCatalogLoaded = useSiteContentStore((state) => state.ensureBaseCatalogLoaded);
    const portfolioProjects = useSiteContentStore((state) => state.portfolioProjects);

    useEffect(() => {
      if (!imageOptions && !loadedBaseCatalog) {
        void ensureBaseCatalogLoaded();
      }
    }, [imageOptions, loadedBaseCatalog, ensureBaseCatalogLoaded]);

    const catalogOptions = useMemo<readonly AdminImageCatalogOption[]>(() => {
      if (imageOptions) return imageOptions;
      const products = (catalogOverride ?? loadedBaseCatalog)?.daftarProduk ?? [];
      return buildAdminImageCatalogOptions({
        products,
        portfolioProjects,
      });
    }, [imageOptions, catalogOverride, loadedBaseCatalog, portfolioProjects]);

    const barRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const panelRef = useRef<HTMLDivElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

    const [isOpen, setIsOpen] = useState(false);
    const [isFiltering, setIsFiltering] = useState(false);
    const [highlightedIndex, setHighlightedIndex] = useState(-1);
    const [isUploading, setIsUploading] = useState(false);
    const [localError, setLocalError] = useState<string | null>(null);

    const setMergedRef = useCallback(
      (node: HTMLInputElement | null) => {
        inputRef.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      },
      [ref]
    );

    const rankedOptions = useMemo(
      () =>
        rankAndFilterAdminImageOptions(catalogOptions, {
          query: value,
          currentValue: value,
          contextHint: [similarityContext, cdnFolder].filter(Boolean).join(' '),
          isFiltering,
        }),
      [catalogOptions, value, similarityContext, cdnFolder, isFiltering]
    );

    const currentValueKey = value.trim() ? getImageCatalogDedupeKey(value) : null;

    const { style, placement, maxHeight } = usePopoverPosition({
      isOpen,
      triggerRef: barRef,
      panelRef,
      preferredMaxHeight: 320,
      minWidth: 240,
      matchTriggerWidth: true,
      align: 'start',
      offset: 6,
    });

    const closeDropdown = useCallback(() => {
      setIsOpen(false);
      setIsFiltering(false);
      setHighlightedIndex(-1);
    }, []);

    useEffect(() => {
      if (!isOpen) return;

      if (!isFiltering && currentValueKey) {
        const currentIdx = rankedOptions.findIndex(
          (opt) => getImageCatalogDedupeKey(opt.url) === currentValueKey
        );
        setHighlightedIndex(currentIdx >= 0 ? currentIdx : rankedOptions.length > 0 ? 0 : -1);
      } else {
        setHighlightedIndex(rankedOptions.length > 0 ? 0 : -1);
      }

      const handlePointerDown = (event: MouseEvent | TouchEvent) => {
        const target = event.target as Node | null;
        if (!target) return;
        if (barRef.current?.contains(target) || panelRef.current?.contains(target)) {
          return;
        }
        closeDropdown();
      };

      const handleCaptureKeyDown = (event: globalThis.KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          closeDropdown();
        }
      };

      document.addEventListener('mousedown', handlePointerDown);
      document.addEventListener('touchstart', handlePointerDown);
      document.addEventListener('keydown', handleCaptureKeyDown, true);

      return () => {
        document.removeEventListener('mousedown', handlePointerDown);
        document.removeEventListener('touchstart', handlePointerDown);
        document.removeEventListener('keydown', handleCaptureKeyDown, true);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    useEffect(() => {
      if (!isOpen || highlightedIndex < 0) return;
      optionRefs.current[highlightedIndex]?.scrollIntoView({ block: 'nearest' });
    }, [isOpen, highlightedIndex]);

    const commitOptionSelection = (nextUrl: string) => {
      if (localError) setLocalError(null);
      onValueChange?.(nextUrl);
      closeDropdown();
      inputRef.current?.focus({ preventScroll: true });
    };

    const handleFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file || disabled || isUploading) return;

      setLocalError(null);
      setIsUploading(true);
      try {
        const result = await uploadImageToCdn(file, {
          folder: cdnFolder,
          provider: cdnProvider,
          maxDimension,
        });
        onValueChange?.(result.url);
        onUploadComplete?.(result);
        closeDropdown();
      } catch (err) {
        const message =
          err instanceof Error && err.message ? err.message : 'Gagal mengunggah gambar.';
        setLocalError(message);
        onUploadError?.(message);
      } finally {
        setIsUploading(false);
      }
    };

    const handleInputFocus = (event: FocusEvent<HTMLInputElement>) => {
      onFocus?.(event);
      if (!disabled && !value.trim() && catalogOptions.length > 0) {
        setIsFiltering(false);
        setIsOpen(true);
      }
    };

    const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
      if (localError) setLocalError(null);
      const nextVal = event.target.value;
      onValueChange?.(nextVal);
      if (!disabled && catalogOptions.length > 0) {
        setIsFiltering(nextVal.trim().length > 0);
        setIsOpen(true);
        setHighlightedIndex(0);
      }
    };

    const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
      onKeyDown?.(event);
      if (event.defaultPrevented || disabled) return;

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (!isOpen) {
          setIsFiltering(false);
          setIsOpen(true);
        } else if (rankedOptions.length > 0) {
          setHighlightedIndex((prev) =>
            prev < 0 ? 0 : (prev + 1) % rankedOptions.length
          );
        }
        return;
      }

      if (event.key === 'ArrowUp') {
        if (!isOpen) return;
        event.preventDefault();
        if (rankedOptions.length > 0) {
          setHighlightedIndex((prev) =>
            prev <= 0 ? rankedOptions.length - 1 : prev - 1
          );
        }
        return;
      }

      if (event.key === 'Enter' && isOpen) {
        const chosen = highlightedIndex >= 0 ? rankedOptions[highlightedIndex] : undefined;
        if (chosen) {
          event.preventDefault();
          commitOptionSelection(chosen.url);
        } else {
          closeDropdown();
        }
        return;
      }

      if (event.key === 'Tab' && isOpen) {
        closeDropdown();
      }
    };

    const trimmedSrc = value.trim() ? value.trim() : null;
    const isTopPreview = previewPosition === 'top';
    const isSideCompact = !isTopPreview;
    const openViewer = useMediaInteractionStore((state) => state.openViewer);

    const previewPayload = useMemo(
      () => ({
        items: [
          {
            id: `${controlId}-preview`,
            kind: 'image' as const,
            src: trimmedSrc,
            title: previewAlt || 'Pratinjau Gambar Admin',
            alt: previewAlt,
            fallbackLabel: previewFallbackLabel,
          },
        ],
        initialIndex: 0,
        consultation: {
          sourceKind: 'admin' as const,
          title: previewAlt,
          category: 'Pratinjau Media Admin',
        },
        allowConsultation: false,
      }),
      [controlId, trimmedSrc, previewAlt, previewFallbackLabel]
    );

    const { handlers: previewHandlers, wasRecentlyLongPressed } =
      useMediaSurfaceInteractions({
        enabled: Boolean(trimmedSrc),
        getPayload: () => previewPayload,
      });

    const borderClass =
      hasError || Boolean(localError)
        ? 'border-[var(--danger)] focus-within:border-[var(--danger)]'
        : isOpen
          ? 'border-[var(--border-strong)]'
          : 'border-[var(--border)] hover:border-[var(--border-strong)] focus-within:border-[var(--border-strong)]';

    const widthClass = /\bw-/.test(className) ? '' : 'w-full';
    const heightClass = /\b(?:[a-z]+:)?(?:min-)?h-\S+/.test(className) ? '' : 'h-11';

    const activeDescendantId =
      isOpen && highlightedIndex >= 0 && rankedOptions[highlightedIndex]
        ? `${controlId}-option-${highlightedIndex}`
        : undefined;

    const inputWithComboboxAndUploadBar = (
      <div
        ref={barRef}
        className={`${widthClass} ${heightClass} inline-flex items-stretch rounded-[var(--radius-md)] border bg-[var(--surface)] transition-colors duration-150 ${
          disabled ? 'opacity-55 cursor-not-allowed' : ''
        } ${borderClass} ${className}`}
      >
        <input
          ref={setMergedRef}
          id={controlId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-activedescendant={activeDescendantId}
          autoComplete="off"
          disabled={disabled}
          aria-invalid={hasError || Boolean(localError) || undefined}
          value={value}
          placeholder={placeholder}
          onFocus={handleInputFocus}
          onChange={handleInputChange}
          onKeyDown={handleInputKeyDown}
          className="flex-1 min-w-0 w-full h-full bg-transparent px-3.5 py-0 text-[13px] md:text-sm text-[var(--text)] placeholder:font-normal placeholder:text-[var(--text-subtle)] outline-none focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed"
          {...props}
        />

        {catalogOptions.length > 0 && (
          <button
            type="button"
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (disabled) return;
              setIsFiltering(false);
              setIsOpen((prev) => !prev);
              inputRef.current?.focus({ preventScroll: true });
            }}
            aria-label={pickerLabel}
            aria-expanded={isOpen}
            title={pickerLabel}
            data-testid={id ? `${id}-picker-btn` : 'image-url-picker-btn'}
            className="inline-flex items-center justify-center px-2.5 border-l border-[var(--border)] bg-transparent hover:bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors duration-150 select-none shrink-0 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
          >
            <ChevronDown
              className={[
                'size-4 transition-transform duration-150 ease-[var(--ease-studio)]',
                isOpen ? 'rotate-180 text-[var(--text)]' : '',
              ].join(' ')}
              aria-hidden="true"
            />
          </button>
        )}

        <button
          type="button"
          disabled={disabled || isUploading}
          onClick={() => fileInputRef.current?.click()}
          aria-label={uploadLabel}
          title={uploadLabel}
          data-testid={id ? `${id}-upload-btn` : 'image-url-upload-btn'}
          className="inline-flex items-center justify-center px-3 border-l border-[var(--border)] bg-[var(--surface-muted)]/55 hover:bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors duration-150 select-none shrink-0 rounded-r-[calc(var(--radius-md)-1px)] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
        >
          {isUploading ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Upload className="size-4" aria-hidden="true" />
          )}
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          tabIndex={-1}
          aria-hidden="true"
          disabled={disabled || isUploading}
          onChange={handleFileSelected}
          className="sr-only"
        />
      </div>
    );

    const previewFrame = trimmedSrc ? (
      <button
        type="button"
        data-testid={id ? `${id}-preview` : 'image-url-preview'}
        aria-label={`Lihat pratinjau penuh: ${previewAlt}`}
        onClick={(event) => {
          event.stopPropagation();
          if (wasRecentlyLongPressed()) return;
          openViewer(previewPayload);
        }}
        {...previewHandlers}
        className={[
          'protected-media block overflow-hidden border border-[var(--border)] bg-[var(--surface-muted)] shrink-0 cursor-zoom-in text-left focus-visible:outline-2 focus-visible:outline-[var(--focus)]',
          isTopPreview
            ? 'w-full rounded-[var(--radius-md)]'
            : 'w-16 rounded-[var(--radius-md)]',
          previewClassName,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <ImageFallback
          src={trimmedSrc}
          alt={previewAlt}
          aspectRatio={previewAspectRatio}
          fallbackLabel={previewFallbackLabel}
          compact={isSideCompact}
          eager={previewEager}
          className="rounded-none border-0"
          imgClassName={previewImgClassName}
        />
      </button>
    ) : (
      <div
        data-testid={id ? `${id}-preview` : 'image-url-preview'}
        className={[
          'overflow-hidden border border-[var(--border)] bg-[var(--surface-muted)] shrink-0',
          isTopPreview
            ? 'w-full rounded-[var(--radius-md)]'
            : 'w-16 rounded-[var(--radius-md)]',
          previewClassName,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <ImageFallback
          src={trimmedSrc}
          alt={previewAlt}
          aspectRatio={previewAspectRatio}
          fallbackLabel={previewFallbackLabel}
          compact={isSideCompact}
          eager={previewEager}
          className="rounded-none border-0"
          imgClassName={previewImgClassName}
        />
      </div>
    );

    return (
      <div className="space-y-1.5">
        {isTopPreview ? (
          <div className="space-y-2.5">
            {previewFrame}
            {inputWithComboboxAndUploadBar}
          </div>
        ) : (
          <div className="flex items-center gap-2.5">
            {previewFrame}
            <div className="flex-1 min-w-0">{inputWithComboboxAndUploadBar}</div>
          </div>
        )}
        {localError && (
          <p role="alert" className="text-xs text-[var(--danger)] font-medium">
            {localError}
          </p>
        )}

        {isOpen &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={panelRef}
              data-placement={placement}
              style={style}
              className="z-[70] flex flex-col rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-md)] overflow-hidden"
            >
              <div
                id={listboxId}
                role="listbox"
                aria-label={props['aria-label'] ?? pickerLabel}
                style={{ maxHeight: Math.max(160, maxHeight) }}
                className="app-scroll-region overflow-y-auto overflow-x-hidden p-1.5 space-y-0.5"
              >
                {rankedOptions.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                    Tidak ada gambar serupa di katalog.
                  </p>
                ) : (
                  rankedOptions.map((opt, idx) => {
                    const isSelected =
                      currentValueKey !== null &&
                      getImageCatalogDedupeKey(opt.url) === currentValueKey;
                    const isHighlighted = idx === highlightedIndex;

                    return (
                      <button
                        key={opt.url}
                        ref={(el) => {
                          optionRefs.current[idx] = el;
                        }}
                        id={`${controlId}-option-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        onClick={() => commitOptionSelection(opt.url)}
                        className={[
                          'w-full flex items-center gap-2.5 px-2 py-1.5 rounded-[var(--radius-md)] text-left transition-colors outline-none cursor-pointer',
                          isSelected
                            ? 'bg-[var(--surface-muted)] text-[var(--text)] font-medium'
                            : isHighlighted
                              ? 'bg-[var(--surface-muted)]/70 text-[var(--text)]'
                              : 'text-[var(--text)] hover:bg-[var(--surface-muted)]/60',
                        ].join(' ')}
                      >
                        <div className="w-11 shrink-0 rounded-[var(--radius-sm)] overflow-hidden border border-[var(--border)] bg-[var(--surface-muted)]">
                          <ImageFallback
                            src={opt.url}
                            alt=""
                            aspectRatio="4/3"
                            compact
                            fallbackLabel="Foto"
                            className="rounded-none border-0"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="block text-[13px] leading-snug text-[var(--text)] truncate">
                            {opt.label}
                          </span>
                          <span className="block text-[11px] font-mono text-[var(--text-subtle)] truncate">
                            {opt.url}
                          </span>
                        </div>
                        {isSelected && (
                          <Check
                            className="size-4 text-[var(--accent)] shrink-0"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>,
            document.body
          )}
      </div>
    );
  }
);

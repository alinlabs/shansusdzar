import { useMemo } from 'react';
import { Link } from 'react-router';
import type { ProductItem } from '../../types/product';
import { ImageFallback } from './image-fallback';
import { resolveCatalogStartingPrice } from '../../lib/catalog-pricing';
import { useMediaSurfaceInteractions } from '../../lib/media-interaction-handlers';
import type { MediaViewerItem } from '../../lib/media-viewer';
import {
  getProductCoverImage,
  getProductSlug,
  resolveProductMediaEntry,
} from '../../lib/product-catalog';
import { useSiteContentStore } from '../../store/site-content-store';

export interface ProductCardProps {
  product: ProductItem;
  to?: string;
  onSelect?: (product: ProductItem) => void;
  eagerImage?: boolean;
}

export function ProductCard({
  product,
  to,
  onSelect,
  eagerImage = false,
}: ProductCardProps) {
  const customPricing = useSiteContentStore((state) => state.customPricing);
  const priceDisplay = resolveCatalogStartingPrice(product, customPricing);

  const primaryImage = getProductCoverImage(product);
  const imageAlt = `Ilustrasi referensi ${product.nama} untuk ${product.kategori}`;
  const targetUrl = to ?? `/produk/${encodeURIComponent(getProductSlug(product))}`;

  const viewerItems = useMemo<MediaViewerItem[]>(() => {
    const items: MediaViewerItem[] = [];
    const seen = new Set<string>();
    const addImage = (url: string | null | undefined, id: string, title: string) => {
      const cleaned = url?.trim();
      if (!cleaned || seen.has(cleaned)) return;
      seen.add(cleaned);
      items.push({
        id,
        kind: 'image',
        src: cleaned,
        title,
        alt: title,
        fallbackLabel: product.kategori,
      });
    };

    addImage(primaryImage, `${product.id}-cover`, product.nama);
    (product.media ?? []).forEach((entry, idx) => {
      const resolved = resolveProductMediaEntry(entry);
      if (!resolved) return;
      if (resolved.type === 'video') {
        if (!seen.has(resolved.url)) {
          seen.add(resolved.url);
          items.push({
            id: `${product.id}-video-${idx}`,
            kind: 'video',
            src: resolved.url,
            poster: resolved.poster || primaryImage || undefined,
            title: resolved.judul || `${product.nama} · Video`,
          });
        }
      } else {
        addImage(resolved.url, `${product.id}-img-${idx}`, resolved.judul || product.nama);
      }
    });

    if (items.length === 0) {
      items.push({
        id: `${product.id}-fallback`,
        kind: 'image',
        src: null,
        title: product.nama,
        alt: imageAlt,
        fallbackLabel: product.kategori,
      });
    }
    return items;
  }, [product, primaryImage, imageAlt]);

  const { handlers } = useMediaSurfaceInteractions({
    getPayload: () => ({
      items: viewerItems,
      initialIndex: 0,
      consultation: {
        sourceKind: 'product',
        itemId: product.id,
        title: product.nama,
        category: product.kategori,
      },
      allowConsultation: true,
    }),
  });

  const cardContent = (
    <div className="relative flex h-full flex-col overflow-hidden image-clip-frame rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] card-hover-surface">
      <div
        onContextMenu={handlers.onContextMenu}
        onPointerDown={handlers.onPointerDown}
        onPointerMove={handlers.onPointerMove}
        onPointerUp={handlers.onPointerUp}
        onPointerCancel={handlers.onPointerCancel}
        onDragStart={handlers.onDragStart}
        className="protected-media relative overflow-hidden bg-[var(--surface-muted)]"
      >
        <ImageFallback
          src={primaryImage}
          alt={imageAlt}
          aspectRatio="4/5"
          eager={eagerImage}
          fallbackLabel="Gambar"
          className="rounded-none border-0"
          imgClassName="image-hover-zoom"
        />

        {priceDisplay.promoActive && priceDisplay.discountPercentLabel && (
          <span className="pointer-events-none absolute top-2.5 left-2.5 z-10 inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-sm)] border border-red-500 bg-red-600 text-white text-[10px] sm:text-[11px] font-semibold leading-tight tabular-nums shadow-sm">
            <span className="hidden md:inline">Hemat</span>
            <span>{priceDisplay.discountPercentLabel}</span>
          </span>
        )}

        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-px -bottom-px h-[calc(50%+2px)] transform-gpu bg-gradient-to-t from-black/80 via-black/35 to-transparent"
        />

        <div className="pointer-events-none absolute inset-x-0 bottom-0 p-3 sm:p-4 space-y-0.5">
          <p className="text-[10px] sm:text-xs font-medium text-white/80 leading-tight truncate">
            {product.kategori}
          </p>
          <h3 className="text-xs sm:text-sm font-semibold text-white leading-snug line-clamp-2">
            {product.nama}
          </h3>
        </div>
      </div>

      <div className="relative z-10 flex flex-1 items-center justify-between gap-2 min-h-[54px] sm:min-h-[60px] border-t border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 sm:px-4 sm:py-3 tabular-nums">
        {priceDisplay.isStartingFrom ? (
          <span className="text-[11px] sm:text-xs font-medium text-[var(--text-muted)] leading-tight shrink-0">
            Est.
          </span>
        ) : (
          <span aria-hidden="true" />
        )}

        <div className="flex flex-col items-end text-right leading-tight min-w-0">
          {priceDisplay.promoActive && priceDisplay.compareAtFormattedAmount && (
            <span className="text-[10px] sm:text-[11px] font-medium text-[var(--text-subtle)] line-through truncate max-w-full">
              {priceDisplay.compareAtFormattedAmount}
            </span>
          )}
          <span className="text-xs sm:text-sm font-bold text-[var(--text)] truncate max-w-full">
            {priceDisplay.formattedAmount}
            <span className="text-[10px] sm:text-xs font-medium text-[var(--text-muted)]">
              /{priceDisplay.pricingUnitLabel}
            </span>
          </span>
        </div>
      </div>
    </div>
  );

  if (onSelect) {
    return (
      <article className="group h-full cv-auto-card">
        <button
          type="button"
          onClickCapture={handlers.onClickCapture}
          onClick={() => onSelect(product)}
          className="block h-full w-full text-left cursor-pointer rounded-[var(--radius-md)] focus-visible:outline-2 focus-visible:outline-[var(--focus)] focus-visible:outline-offset-2"
        >
          {cardContent}
        </button>
      </article>
    );
  }

  return (
    <article className="group h-full cv-auto-card">
      <Link
        to={targetUrl}
        onClickCapture={handlers.onClickCapture}
        className="block h-full rounded-[var(--radius-md)] focus-visible:outline-2 focus-visible:outline-[var(--focus)] focus-visible:outline-offset-2"
      >
        {cardContent}
      </Link>
    </article>
  );
}

import { memo, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { useCachedMediaSrc } from '../../lib/media-cache';
import { preventNativeMediaDrag } from '../../lib/media-interaction-handlers';
import { sanitizeContextText, type MediaViewerItem } from '../../lib/media-viewer';
import { isZoomedScale, NORMAL_VIEWER_TRANSFORM, type ViewerTransform } from '../../lib/media-viewer-zoom';
import { resolveVideoSource } from '../../lib/visual-media';
import { BrandRingLoader } from './brand-ring-loader';

const loadedViewerImageUrls = new Set<string>();

export interface MediaViewerSlideProps {
  item: MediaViewerItem;
  isActiveSlot: boolean;
  isActiveMediaItem: boolean;
  shouldRenderContent: boolean;
  fallbackTitle: string;
  transform: ViewerTransform;
  isZoomTransitioning: boolean;
  isDraggingTrack: boolean;
  onRegisterActiveImg?: (el: HTMLImageElement | null) => void;
  onActiveImageMeta?: (meta: { src: string | null; hasError: boolean }) => void;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
}

export const MediaViewerSlide = memo(function MediaViewerSlide({
  item,
  isActiveSlot,
  isActiveMediaItem,
  shouldRenderContent,
  fallbackTitle,
  transform,
  isZoomTransitioning,
  isDraggingTrack,
  onRegisterActiveImg,
  onActiveImageMeta,
  onContextMenu,
}: MediaViewerSlideProps) {
  const slideTitle = sanitizeContextText(item.title) || fallbackTitle;
  const normalizedImageSrc =
    item.kind === 'image' && item.src && item.src.trim().length > 0 ? item.src.trim() : null;

  const cachedImageSrc = useCachedMediaSrc(normalizedImageSrc, {
    enabled: Boolean(normalizedImageSrc) && shouldRenderContent,
  });
  const displayImageSrc = normalizedImageSrc ? (cachedImageSrc ?? normalizedImageSrc) : null;

  const [loadedSrc, setLoadedSrc] = useState<string | null>(() =>
    displayImageSrc && loadedViewerImageUrls.has(displayImageSrc) ? displayImageSrc : null
  );
  const [errorSrc, setErrorSrc] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const isImageLoaded = Boolean(
    displayImageSrc && (loadedSrc === displayImageSrc || loadedViewerImageUrls.has(displayImageSrc))
  );
  const hasImageError = Boolean(displayImageSrc && errorSrc === displayImageSrc);

  useEffect(() => {
    if (!isActiveSlot || !onActiveImageMeta) return;
    onActiveImageMeta({
      src: displayImageSrc,
      hasError: hasImageError,
    });
  }, [isActiveSlot, displayImageSrc, hasImageError, onActiveImageMeta]);

  useEffect(() => {
    if (item.kind !== 'video') return;
    const videoEl = videoRef.current;
    if (!videoEl) return;
    if (!isActiveMediaItem && !videoEl.paused) {
      videoEl.pause();
    }
  }, [item.kind, isActiveMediaItem]);

  useEffect(() => {
    return () => {
      if (isActiveSlot && onRegisterActiveImg) {
        onRegisterActiveImg(null);
      }
    };
  }, [isActiveSlot, onRegisterActiveImg]);

  if (!shouldRenderContent) {
    return <div className="relative size-full shrink-0" aria-hidden="true" />;
  }

  if (item.kind === 'video') {
    const resolved = resolveVideoSource(item.src ?? '');

    if (resolved.kind === 'embed') {
      return (
        <div className="relative flex items-center justify-center size-full shrink-0 select-none">
          <div
            data-testid={isActiveSlot ? 'media-viewer-video-frame' : undefined}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={onContextMenu}
            className="w-full sm:w-[min(92vw,1040px)] aspect-video sm:rounded-[var(--radius-md)] overflow-hidden bg-black shadow-2xl border-y sm:border border-[var(--border)]"
          >
            <iframe
              src={resolved.src}
              title={slideTitle}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="size-full border-0"
            />
          </div>
        </div>
      );
    }

    if (resolved.kind === 'native') {
      return (
        <div className="relative flex items-center justify-center size-full shrink-0 select-none">
          <div
            data-testid={isActiveSlot ? 'media-viewer-video-frame' : undefined}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={onContextMenu}
            className="relative flex items-center justify-center w-full sm:w-auto sm:max-w-[92vw] max-h-full"
          >
            <video
              ref={videoRef}
              key={resolved.src}
              src={resolved.src}
              poster={item.poster}
              controls
              autoPlay={isActiveSlot}
              playsInline
              preload={isActiveSlot ? 'auto' : 'metadata'}
              controlsList="nodownload"
              disablePictureInPicture
              onContextMenu={onContextMenu}
              aria-label={slideTitle}
              className="protected-media max-h-full w-full sm:w-[min(92vw,1040px)] sm:rounded-[var(--radius-md)] bg-black shadow-2xl border-y sm:border border-[var(--border)]"
            />
          </div>
        </div>
      );
    }

    return (
      <div className="relative flex items-center justify-center size-full shrink-0 select-none">
        <div
          onClick={(e) => e.stopPropagation()}
          onContextMenu={onContextMenu}
          className="mx-4 px-6 py-10 rounded-[var(--radius-md)] bg-[var(--surface)] border border-[var(--border)] text-center text-sm text-[var(--text-muted)] shadow-[var(--shadow-md)]"
        >
          Video tidak tersedia untuk diputar.
        </div>
      </div>
    );
  }

  if (!displayImageSrc || hasImageError) {
    return (
      <div className="relative flex items-center justify-center size-full shrink-0 select-none">
        <div
          onClick={(e) => e.stopPropagation()}
          onContextMenu={onContextMenu}
          className="mx-4 flex flex-col items-center justify-center gap-2.5 px-8 py-12 rounded-[var(--radius-md)] bg-[var(--surface)] border border-[var(--border)] text-center text-[var(--text-muted)] shadow-[var(--shadow-md)]"
        >
          <ImageIcon className="size-8 text-[var(--text-subtle)]" aria-hidden="true" />
          <p className="text-xs sm:text-sm font-medium text-[var(--text)]">
            {item.fallbackLabel || slideTitle}
          </p>
        </div>
      </div>
    );
  }

  const activeTransform = isActiveSlot ? transform : NORMAL_VIEWER_TRANSFORM;
  const isZoomed = isActiveSlot && isZoomedScale(activeTransform.scale);

  return (
    <div className="relative flex items-center justify-center size-full shrink-0 select-none overflow-hidden">
      <div
        data-testid={isActiveSlot ? 'media-viewer-image-frame' : undefined}
        data-zoom-scale={isActiveSlot ? activeTransform.scale.toFixed(2) : undefined}
        onContextMenu={onContextMenu}
        style={{
          transform: `translate3d(${activeTransform.x}px, ${activeTransform.y}px, 0) scale(${activeTransform.scale})`,
          transformOrigin: 'center center',
        }}
        className={[
          'relative flex items-center justify-center size-full select-none will-change-transform',
          isActiveSlot && isZoomTransitioning
            ? 'transition-transform duration-200 ease-[var(--ease-studio)]'
            : '',
          isZoomed
            ? 'cursor-grab active:cursor-grabbing'
            : isDraggingTrack
              ? 'cursor-grabbing'
              : 'cursor-default',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {!isImageLoaded && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <BrandRingLoader size="md" delayMs={120} surfaceTone="theme" />
          </div>
        )}
        <img
          ref={(el) => {
            imgRef.current = el;
            if (isActiveSlot && onRegisterActiveImg) {
              onRegisterActiveImg(el);
            }
            if (
              el &&
              el.complete &&
              el.naturalWidth > 0 &&
              displayImageSrc &&
              !loadedViewerImageUrls.has(displayImageSrc)
            ) {
              loadedViewerImageUrls.add(displayImageSrc);
              setLoadedSrc(displayImageSrc);
            }
          }}
          src={displayImageSrc}
          alt={item.alt || slideTitle}
          draggable={false}
          decoding="async"
          referrerPolicy="no-referrer"
          onDragStart={preventNativeMediaDrag}
          onContextMenu={onContextMenu}
          onLoad={() => {
            if (displayImageSrc) {
              loadedViewerImageUrls.add(displayImageSrc);
              setLoadedSrc(displayImageSrc);
              setErrorSrc(null);
            }
          }}
          onError={() => {
            if (displayImageSrc) {
              setErrorSrc(displayImageSrc);
            }
          }}
          className={[
            'protected-media block size-full object-contain rounded-none transition-opacity duration-150',
            isImageLoaded ? 'opacity-100' : 'opacity-0',
          ].join(' ')}
        />
      </div>
    </div>
  );
});

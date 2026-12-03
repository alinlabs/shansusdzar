import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router';
import { Maximize2, MessageCircle } from 'lucide-react';
import {
  buildContextualMediaWhatsAppMessage,
  clampContextMenuPosition,
  sanitizeContextText,
  supportsMediaConsultation,
} from '../../lib/media-viewer';
import { useMediaInteractionStore } from '../../store/media-interaction-store';
import { buildDynamicWhatsAppUrl, useSiteContentStore } from '../../store/site-content-store';

export function MediaContextMenu() {
  const location = useLocation();
  const businessConfig = useSiteContentStore((state) => state.businessConfig);

  const contextMenu = useMediaInteractionStore((state) => state.contextMenu);
  const closeContextMenu = useMediaInteractionStore((state) => state.closeContextMenu);
  const openViewer = useMediaInteractionStore((state) => state.openViewer);

  const menuRef = useRef<HTMLDivElement>(null);
  const routeKeyRef = useRef(`${location.pathname}${location.search}`);

  const [position, setPosition] = useState<{ left: number; top: number }>({
    left: contextMenu.x,
    top: contextMenu.y,
  });

  // Close context menu cleanly whenever route changes
  useEffect(() => {
    const nextRouteKey = `${location.pathname}${location.search}`;
    if (routeKeyRef.current !== nextRouteKey) {
      routeKeyRef.current = nextRouteKey;
      closeContextMenu();
    }
  }, [location.pathname, location.search, closeContextMenu]);

  // Measure and clamp position smoothly within viewport boundaries
  useLayoutEffect(() => {
    if (!contextMenu.isOpen || typeof window === 'undefined') return;
    const rect = menuRef.current?.getBoundingClientRect();
    const menuWidth = rect?.width || 224;
    const menuHeight = rect?.height || 100;

    setPosition(
      clampContextMenuPosition({
        pointerX: contextMenu.x,
        pointerY: contextMenu.y,
        menuWidth,
        menuHeight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        margin: 10,
        offset: 6,
      })
    );
  }, [contextMenu.isOpen, contextMenu.x, contextMenu.y, contextMenu.payload]);

  // Dismiss on outside click, Escape, scroll, or viewport resize
  useEffect(() => {
    if (!contextMenu.isOpen) return;

    const handlePointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) {
        return;
      }
      closeContextMenu();
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeContextMenu();
      }
    };

    const handleScroll = (event: Event) => {
      if (useMediaInteractionStore.getState().viewer.isOpen) {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (!target || !target.closest('[data-testid="media-viewer-mini-gallery"]')) {
          return;
        }
      }
      closeContextMenu();
    };

    const handleResize = () => {
      closeContextMenu();
    };

    window.addEventListener('pointerdown', handlePointerDown, { capture: true });
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    window.addEventListener('resize', handleResize, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      window.removeEventListener('scroll', handleScroll, { capture: true });
      window.removeEventListener('resize', handleResize);
    };
  }, [contextMenu.isOpen, closeContextMenu]);

  if (!contextMenu.isOpen || !contextMenu.payload || typeof document === 'undefined') {
    return null;
  }

  const { payload } = contextMenu;
  const activeItem = payload.items[payload.initialIndex] ?? payload.items[0];
  const hideViewFull = Boolean(payload.hideViewFullOption);
  const canConsult =
    (payload.allowConsultation ?? supportsMediaConsultation(payload.consultation.sourceKind)) &&
    supportsMediaConsultation(payload.consultation.sourceKind);

  const whatsappMessage = canConsult
    ? buildContextualMediaWhatsAppMessage(
        payload.consultation,
        businessConfig.namaMerek,
        activeItem?.title
      )
    : '';
  const whatsappUrl = canConsult ? buildDynamicWhatsAppUrl(businessConfig, whatsappMessage) : '';

  if (hideViewFull && (!canConsult || !whatsappUrl)) {
    return null;
  }

  const cardTitle =
    sanitizeContextText(activeItem?.title) || sanitizeContextText(payload.consultation.title);
  const cardCategory = sanitizeContextText(payload.consultation.category);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Menu interaksi media"
      data-testid="media-context-menu"
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: `${position.left}px`,
        top: `${position.top}px`,
      }}
      className="fixed z-[90] min-w-[216px] max-w-[min(276px,calc(100vw-20px))] rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--text)] shadow-[var(--shadow-md)] p-1.5 space-y-0.5 select-none animate-[hero-enter_140ms_var(--ease-studio)_both]"
    >
      {hideViewFull && cardTitle && (
        <div className="px-2.5 py-2 border-b border-[var(--border)] mb-1">
          <p className="text-xs font-semibold text-[var(--text)] truncate leading-snug">
            {cardTitle}
          </p>
          {cardCategory && (
            <p className="text-[11px] text-[var(--text-muted)] truncate leading-tight mt-0.5">
              {cardCategory}
            </p>
          )}
        </div>
      )}

      {!hideViewFull && (
        <button
          type="button"
          role="menuitem"
          data-testid="media-context-view-full"
          onClick={() => {
            closeContextMenu();
            openViewer(payload);
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[var(--radius-sm)] text-xs sm:text-[13px] font-medium text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
        >
          <Maximize2 className="size-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
          <span>Lihat Gambar Penuh</span>
        </button>
      )}

      {canConsult && whatsappUrl && (
        <a
          role="menuitem"
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="media-context-consult"
          onClick={() => closeContextMenu()}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[var(--radius-sm)] text-xs sm:text-[13px] font-medium text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
        >
          <MessageCircle className="size-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
          <span>Konsultasikan</span>
        </a>
      )}
    </div>,
    document.body
  );
}

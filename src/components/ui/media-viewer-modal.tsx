import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type TransitionEvent as ReactTransitionEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import { createPortal, flushSync } from 'react-dom';
import { ChevronLeft, ChevronRight, Image as ImageIcon, Play, X } from 'lucide-react';
import { prefetchMediaUrls, useCachedMediaSrc } from '../../lib/media-cache';
import { preventNativeMediaDrag } from '../../lib/media-interaction-handlers';
import {
  LONG_PRESS_DURATION_MS,
  LONG_PRESS_MOVE_TOLERANCE_PX,
  sanitizeContextText,
  supportsMediaConsultation,
} from '../../lib/media-viewer';
import {
  VIEWER_SLIDE_DURATION_MS,
  VIEWER_SLIDE_GAP_PX,
  buildCarouselTrackSlots,
  clampCarouselDragOffset,
  computeCarouselJumpTarget,
  computeCarouselStepTarget,
  resolveCarouselDragRelease,
  shouldRenderCarouselSlotMedia,
} from '../../lib/media-viewer-carousel';
import {
  NORMAL_VIEWER_TRANSFORM,
  VIEWER_DOUBLE_TAP_DISTANCE_PX,
  VIEWER_DOUBLE_TAP_WINDOW_MS,
  VIEWER_MAX_SCALE,
  VIEWER_MIN_SCALE,
  VIEWER_RUBBER_MIN_SCALE,
  clampZoomPan,
  computeContainedMediaSize,
  computeDoubleTapZoomTransform,
  computeZoomAroundPoint,
  finalizeReleasedZoomTransform,
  isPointInsideRenderedMedia,
  isZoomedScale,
  type ViewerBounds,
  type ViewerTransform,
} from '../../lib/media-viewer-zoom';
import { useMediaInteractionStore } from '../../store/media-interaction-store';
import { useSiteContentStore } from '../../store/site-content-store';
import { MediaViewerSlide } from './media-viewer-slide';
import { useModalMotionState } from './modal';

const CONTROLS_IDLE_HIDE_MS = 2200;

export function MediaViewerModal() {
  const viewer = useMediaInteractionStore((state) => state.viewer);
  const closeViewer = useMediaInteractionStore((state) => state.closeViewer);
  const setViewerIndex = useMediaInteractionStore((state) => state.setViewerIndex);
  const openContextMenu = useMediaInteractionStore((state) => state.openContextMenu);
  const closeContextMenu = useMediaInteractionStore((state) => state.closeContextMenu);
  const brandName = useSiteContentStore((state) => state.businessConfig.namaMerek) || 'Shansus Dzar';

  const lightLogoSrc = useCachedMediaSrc('/logo-gelap.webp') ?? '/logo-gelap.webp';
  const darkLogoSrc = useCachedMediaSrc('/logo-white.webp') ?? '/logo-white.webp';

  const { isOpen, items, activeIndex, consultation, allowConsultation } = viewer;
  const { isMounted, motionState } = useModalMotionState(isOpen, 220);

  const titleId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const thumbStripRef = useRef<HTMLDivElement>(null);
  const activeImgRef = useRef<HTMLImageElement | null>(null);
  const activeImageMetaRef = useRef<{ src: string | null; hasError: boolean }>({
    src: null,
    hasError: false,
  });

  // Controls visibility (idle hidden; revealed on hover or user interaction)
  const [isControlsVisible, setIsControlsVisible] = useState(false);
  const controlsIdleTimerRef = useRef<number | null>(null);
  const isHoveringControlsRef = useRef(false);

  // Connected carousel track state
  const hasMultiple = items.length > 1;
  const trackSlots = useMemo(() => buildCarouselTrackSlots(items), [items]);
  const activeRealSlot = hasMultiple ? activeIndex + 1 : 0;

  const [trackSlot, setTrackSlot] = useState<number>(activeRealSlot);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isTrackAnimating, setIsTrackAnimating] = useState(false);
  const [isDraggingTrack, setIsDraggingTrack] = useState(false);

  const trackSlotRef = useRef(trackSlot);
  const dragOffsetXRef = useRef(0);
  const activeIndexRef = useRef(activeIndex);
  const lastHandledIndexRef = useRef(activeIndex);
  const pendingWrapResetSlotRef = useRef<number | null>(null);
  const wrapFallbackTimerRef = useRef<number | null>(null);
  const prevMountedRef = useRef(false);
  const prevItemsRef = useRef(items);

  trackSlotRef.current = trackSlot;
  dragOffsetXRef.current = dragOffsetX;
  activeIndexRef.current = activeIndex;

  // Zoom & pan state (applied exclusively to active slide)
  const [transform, setTransform] = useState<ViewerTransform>(NORMAL_VIEWER_TRANSFORM);
  const transformRef = useRef<ViewerTransform>(NORMAL_VIEWER_TRANSFORM);
  const [isZoomTransitioning, setIsZoomTransitioning] = useState(false);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{
    distance: number;
    startTransform: ViewerTransform;
  } | null>(null);
  const panStartRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  } | null>(null);
  const swipeDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    velocityX: number;
    lockedAxis: 'x' | 'y' | null;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const lastDoubleTapHandledAtRef = useRef<number>(0);
  const pointerDownOriginRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);

  // Long press for mobile context menu & drag-to-scroll for mini gallery
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredAtRef = useRef<number>(0);
  const miniStripDragRef = useRef<{ startX: number; scrollLeft: number; moved: boolean } | null>(
    null
  );
  const suppressMiniClickRef = useRef(false);
  const suppressMiniClickTimerRef = useRef<number | null>(null);

  const activeItem = items[activeIndex] ?? items[0] ?? null;

  const clearControlsIdleTimer = useCallback(() => {
    if (controlsIdleTimerRef.current !== null) {
      window.clearTimeout(controlsIdleTimerRef.current);
      controlsIdleTimerRef.current = null;
    }
  }, []);

  const hideControls = useCallback(() => {
    clearControlsIdleTimer();
    setIsControlsVisible(false);
  }, [clearControlsIdleTimer]);

  const scheduleControlsHide = useCallback(() => {
    clearControlsIdleTimer();
    controlsIdleTimerRef.current = window.setTimeout(() => {
      controlsIdleTimerRef.current = null;
      if (isHoveringControlsRef.current) return;
      if (useMediaInteractionStore.getState().contextMenu.isOpen) return;
      setIsControlsVisible(false);
    }, CONTROLS_IDLE_HIDE_MS);
  }, [clearControlsIdleTimer]);

  const revealControls = useCallback(() => {
    setIsControlsVisible(true);
    scheduleControlsHide();
  }, [scheduleControlsHide]);

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  }, []);

  const clearWrapFallbackTimer = useCallback(() => {
    if (wrapFallbackTimerRef.current !== null) {
      window.clearTimeout(wrapFallbackTimerRef.current);
      wrapFallbackTimerRef.current = null;
    }
  }, []);

  const finalizePendingWrap = useCallback(() => {
    clearWrapFallbackTimer();
    const resetSlot = pendingWrapResetSlotRef.current;
    if (resetSlot === null) return;
    pendingWrapResetSlotRef.current = null;
    trackSlotRef.current = resetSlot;
    setIsTrackAnimating(false);
    setTrackSlot(resetSlot);
    setDragOffsetX(0);
  }, [clearWrapFallbackTimer]);

  const flushPendingWrapBeforeMove = useCallback(() => {
    clearWrapFallbackTimer();
    const resetSlot = pendingWrapResetSlotRef.current;
    if (resetSlot === null) return;
    pendingWrapResetSlotRef.current = null;
    trackSlotRef.current = resetSlot;
    flushSync(() => {
      setIsTrackAnimating(false);
      setTrackSlot(resetSlot);
      setDragOffsetX(0);
    });
    void trackRef.current?.offsetWidth;
  }, [clearWrapFallbackTimer]);

  const resetZoomState = useCallback((animate = false) => {
    setIsZoomTransitioning(animate);
    transformRef.current = NORMAL_VIEWER_TRANSFORM;
    setTransform(NORMAL_VIEWER_TRANSFORM);
    pinchStartRef.current = null;
    panStartRef.current = null;
  }, []);

  const commitStep = useCallback(
    (delta: -1 | 1) => {
      if (items.length <= 1) return;
      flushPendingWrapBeforeMove();
      resetZoomState(true);

      const plan = computeCarouselStepTarget({
        currentIndex: activeIndexRef.current,
        delta,
        total: items.length,
      });

      lastHandledIndexRef.current = plan.nextIndex;
      pendingWrapResetSlotRef.current = plan.wrapResetSlot;
      trackSlotRef.current = plan.targetSlot;
      setIsDraggingTrack(false);
      setIsTrackAnimating(true);
      setDragOffsetX(0);
      setTrackSlot(plan.targetSlot);

      if (plan.wrapResetSlot !== null) {
        wrapFallbackTimerRef.current = window.setTimeout(() => {
          finalizePendingWrap();
        }, VIEWER_SLIDE_DURATION_MS + 60);
      }

      setViewerIndex(plan.nextIndex);
    },
    [
      items.length,
      flushPendingWrapBeforeMove,
      resetZoomState,
      finalizePendingWrap,
      setViewerIndex,
    ]
  );

  const commitJump = useCallback(
    (nextIndex: number) => {
      if (items.length <= 1) return;
      if (nextIndex === activeIndexRef.current) return;
      flushPendingWrapBeforeMove();
      resetZoomState(true);

      const plan = computeCarouselJumpTarget({
        nextIndex,
        total: items.length,
      });

      lastHandledIndexRef.current = plan.nextIndex;
      pendingWrapResetSlotRef.current = null;
      trackSlotRef.current = plan.targetSlot;
      setIsDraggingTrack(false);
      setIsTrackAnimating(true);
      setDragOffsetX(0);
      setTrackSlot(plan.targetSlot);
      setViewerIndex(plan.nextIndex);
    },
    [items.length, flushPendingWrapBeforeMove, resetZoomState, setViewerIndex]
  );

  // Sync track position cleanly on modal open, items change, or external store updates
  useEffect(() => {
    const justMounted = !prevMountedRef.current && isMounted;
    const itemsChanged = prevItemsRef.current !== items;
    prevMountedRef.current = isMounted;
    prevItemsRef.current = items;

    if (!isMounted) {
      clearWrapFallbackTimer();
      pendingWrapResetSlotRef.current = null;
      swipeDragRef.current = null;
      setIsDraggingTrack(false);
      setIsTrackAnimating(false);
      setDragOffsetX(0);
      resetZoomState(false);
      activePointersRef.current.clear();
      clearLongPress();
      return;
    }

    if (justMounted || itemsChanged) {
      clearWrapFallbackTimer();
      pendingWrapResetSlotRef.current = null;
      const initialSlot = items.length > 1 ? activeIndex + 1 : 0;
      lastHandledIndexRef.current = activeIndex;
      trackSlotRef.current = initialSlot;
      setIsTrackAnimating(false);
      setIsDraggingTrack(false);
      setDragOffsetX(0);
      setTrackSlot(initialSlot);
      resetZoomState(false);
      activePointersRef.current.clear();
      clearLongPress();
      return;
    }

    if (activeIndex !== lastHandledIndexRef.current) {
      flushPendingWrapBeforeMove();
      resetZoomState(false);
      activePointersRef.current.clear();
      clearLongPress();
      const target = computeCarouselJumpTarget({
        nextIndex: activeIndex,
        total: items.length,
      });
      lastHandledIndexRef.current = target.nextIndex;
      trackSlotRef.current = target.targetSlot;
      setIsTrackAnimating(true);
      setDragOffsetX(0);
      setTrackSlot(target.targetSlot);
    }
  }, [
    isMounted,
    items,
    activeIndex,
    clearWrapFallbackTimer,
    flushPendingWrapBeforeMove,
    resetZoomState,
    clearLongPress,
  ]);

  // Prefetch neighboring images so sliding reveals already-decoded visuals immediately
  useEffect(() => {
    if (!isMounted || items.length <= 1) return;
    const total = items.length;
    const offsets = [-2, -1, 0, 1, 2];
    const urls: string[] = [];
    for (const offset of offsets) {
      const idx = ((activeIndex + offset) % total + total) % total;
      const candidate = items[idx];
      if (candidate?.kind === 'image' && candidate.src) {
        urls.push(candidate.src);
      }
    }
    if (urls.length > 0) {
      prefetchMediaUrls(urls);
    }
  }, [isMounted, items, activeIndex]);

  // Reset idle controls on initial open so controls only appear on hover/interaction
  useEffect(() => {
    if (!isMounted) {
      hideControls();
      isHoveringControlsRef.current = false;
      closeContextMenu();
    } else {
      setIsControlsVisible(false);
      clearControlsIdleTimer();
    }
  }, [isMounted, hideControls, clearControlsIdleTimer, closeContextMenu]);

  useEffect(() => {
    return () => {
      clearControlsIdleTimer();
      clearLongPress();
      clearWrapFallbackTimer();
      if (suppressMiniClickTimerRef.current !== null) {
        window.clearTimeout(suppressMiniClickTimerRef.current);
      }
    };
  }, [clearControlsIdleTimer, clearLongPress, clearWrapFallbackTimer]);

  // Center active thumbnail inside viewer strip when index changes
  useEffect(() => {
    if (!isMounted || !hasMultiple) return;
    const strip = thumbStripRef.current;
    const activeThumb = strip
      ?.querySelectorAll<HTMLButtonElement>('button[data-viewer-thumb-index]')
      .item(activeIndex);
    if (strip && activeThumb) {
      const targetLeft = activeThumb.offsetLeft - strip.clientWidth / 2 + activeThumb.offsetWidth / 2;
      strip.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    }
  }, [isMounted, hasMultiple, activeIndex]);

  // Lock body & active scroll regions while viewer is mounted, restore cleanly on unmount
  useEffect(() => {
    if (!isMounted) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const scrollStyleSnapshots = new Map<HTMLElement, { overflowY: string; touchAction: string }>();
    const lockScrollElement = (el: HTMLElement | null) => {
      if (!el) return;
      if (rootRef.current?.contains(el)) return;
      if (scrollStyleSnapshots.has(el)) return;
      scrollStyleSnapshots.set(el, {
        overflowY: el.style.overflowY,
        touchAction: el.style.touchAction,
      });
      el.style.overflowY = 'hidden';
    };

    lockScrollElement(document.getElementById('app-scroll-container'));
    document.querySelectorAll<HTMLElement>('.app-scroll-region').forEach((el) => {
      lockScrollElement(el);
    });

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus({ preventScroll: true });
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (useMediaInteractionStore.getState().contextMenu.isOpen) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        closeViewer();
        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();
        revealControls();
        commitStep(-1);
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopPropagation();
        revealControls();
        commitStep(1);
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      document.body.style.overflow = prevBodyOverflow;
      scrollStyleSnapshots.forEach((prev, el) => {
        el.style.overflowY = prev.overflowY;
        el.style.touchAction = prev.touchAction;
      });
      if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus({ preventScroll: true });
      }
    };
  }, [isMounted, closeViewer, commitStep, revealControls]);

  const headerTitle =
    sanitizeContextText(activeItem?.title) ||
    sanitizeContextText(consultation?.title) ||
    'Pratinjau Media';
  const rawCategory = sanitizeContextText(consultation?.category);
  const fallbackCategory = sanitizeContextText(activeItem?.fallbackLabel);
  const contextCategory =
    rawCategory ||
    (fallbackCategory && fallbackCategory.toLowerCase() !== headerTitle.toLowerCase()
      ? fallbackCategory
      : '');

  const getStageMetrics = useCallback((): {
    stageRect: DOMRect;
    stageCenterX: number;
    stageCenterY: number;
    naturalWidth: number;
    naturalHeight: number;
    bounds: ViewerBounds;
  } | null => {
    const stageEl = stageRef.current;
    if (!stageEl) return null;
    const stageRect = stageEl.getBoundingClientRect();
    const imgEl = activeImgRef.current;
    const naturalWidth = imgEl?.naturalWidth ?? 0;
    const naturalHeight = imgEl?.naturalHeight ?? 0;
    const contained = computeContainedMediaSize({
      stageWidth: stageRect.width,
      stageHeight: stageRect.height,
      naturalWidth,
      naturalHeight,
    });
    return {
      stageRect,
      stageCenterX: stageRect.left + stageRect.width / 2,
      stageCenterY: stageRect.top + stageRect.height / 2,
      naturalWidth,
      naturalHeight,
      bounds: {
        stageWidth: stageRect.width,
        stageHeight: stageRect.height,
        mediaWidth: contained.width,
        mediaHeight: contained.height,
      },
    };
  }, []);

  // Non-passive wheel zoom on image stage (supports trackpad pinch & mouse wheel zoom)
  useEffect(() => {
    const stageEl = stageRef.current;
    if (!isMounted || !stageEl || activeItem?.kind !== 'image') return;

    const handleStageWheel = (event: globalThis.WheelEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && target.closest('[data-testid="media-viewer-mini-gallery"]')) {
        return;
      }

      if (!event.ctrlKey && !isZoomedScale(transformRef.current.scale)) {
        return;
      }

      event.preventDefault();
      revealControls();

      const metrics = getStageMetrics();
      if (!metrics) return;

      const delta = -event.deltaY;
      const factor = event.ctrlKey ? Math.exp(delta * 0.01) : Math.exp(delta * 0.0025);
      const nextScale = transformRef.current.scale * factor;

      const next = computeZoomAroundPoint({
        current: transformRef.current,
        nextScale,
        focalClientX: event.clientX,
        focalClientY: event.clientY,
        stageCenterX: metrics.stageCenterX,
        stageCenterY: metrics.stageCenterY,
        bounds: metrics.bounds,
        minScale: VIEWER_MIN_SCALE,
        maxScale: VIEWER_MAX_SCALE,
      });

      setIsZoomTransitioning(false);
      transformRef.current = next;
      setTransform(next);
    };

    stageEl.addEventListener('wheel', handleStageWheel, { passive: false });
    return () => {
      stageEl.removeEventListener('wheel', handleStageWheel);
    };
  }, [isMounted, activeItem?.kind, getStageMetrics, revealControls]);

  const openFullViewContextMenu = useCallback(
    (clientX: number, clientY: number) => {
      if (items.length === 0) return;
      const resolvedConsultation = consultation ?? {
        sourceKind: 'general' as const,
        title: headerTitle,
        category: contextCategory || undefined,
      };
      const canConsult =
        (allowConsultation ?? supportsMediaConsultation(resolvedConsultation.sourceKind)) &&
        supportsMediaConsultation(resolvedConsultation.sourceKind);
      if (!canConsult) return;

      openContextMenu(clientX, clientY, {
        items,
        initialIndex: activeIndex,
        consultation: resolvedConsultation,
        allowConsultation: true,
        hideViewFullOption: true,
      });
    },
    [
      items,
      consultation,
      headerTitle,
      contextCategory,
      allowConsultation,
      openContextMenu,
      activeIndex,
    ]
  );

  const handleStageContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      clearLongPress();
      openFullViewContextMenu(event.clientX, event.clientY);
    },
    [clearLongPress, openFullViewContextMenu]
  );

  const handleRegisterActiveImg = useCallback((el: HTMLImageElement | null) => {
    activeImgRef.current = el;
  }, []);

  const handleActiveImageMeta = useCallback((meta: { src: string | null; hasError: boolean }) => {
    activeImageMetaRef.current = meta;
  }, []);

  if (!isMounted || !activeItem || typeof document === 'undefined') {
    return null;
  }

  const applyDoubleTapAt = (clientX: number, clientY: number) => {
    const metrics = getStageMetrics();
    if (!metrics) return;
    const next = computeDoubleTapZoomTransform({
      currentScale: transformRef.current.scale,
      focalClientX: clientX,
      focalClientY: clientY,
      stageCenterX: metrics.stageCenterX,
      stageCenterY: metrics.stageCenterY,
      bounds: metrics.bounds,
    });
    lastDoubleTapHandledAtRef.current = Date.now();
    setIsZoomTransitioning(true);
    transformRef.current = next;
    setTransform(next);
    revealControls();
  };

  const handleStageDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const activeMeta = activeImageMetaRef.current;
    if (activeItem.kind !== 'image' || !activeMeta.src || activeMeta.hasError) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, [data-testid="media-viewer-mini-gallery"]')) return;
    if (Date.now() - lastDoubleTapHandledAtRef.current < 200) return;
    applyDoubleTapAt(event.clientX, event.clientY);
  };

  const handleStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, video, iframe, [data-testid="media-viewer-mini-gallery"]')) {
      return;
    }

    revealControls();

    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    activePointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic pointer capture errors
    }

    const activeMeta = activeImageMetaRef.current;

    // Two-finger pinch-to-zoom start
    if (
      activeItem.kind === 'image' &&
      activePointersRef.current.size === 2 &&
      activeMeta.src &&
      !activeMeta.hasError
    ) {
      clearLongPress();
      panStartRef.current = null;
      swipeDragRef.current = null;
      setIsDraggingTrack(false);
      setIsTrackAnimating(true);
      setDragOffsetX(0);
      setIsZoomTransitioning(false);

      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartRef.current = {
        distance: Math.max(1, dist),
        startTransform: transformRef.current,
      };
      return;
    }

    if (activePointersRef.current.size === 1) {
      pointerDownOriginRef.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
      };
      // Stationary touch long-press opens consultation custom card
      if (event.pointerType === 'touch' || event.pointerType === 'pen') {
        clearLongPress();
        const startX = event.clientX;
        const startY = event.clientY;
        longPressStartRef.current = { x: startX, y: startY };
        longPressTimerRef.current = window.setTimeout(() => {
          longPressTimerRef.current = null;
          longPressTriggeredAtRef.current = Date.now();
          openFullViewContextMenu(startX, startY);
        }, LONG_PRESS_DURATION_MS);
      }

      if (activeItem.kind === 'image' && isZoomedScale(transformRef.current.scale)) {
        setIsZoomTransitioning(false);
        panStartRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          startPanX: transformRef.current.x,
          startPanY: transformRef.current.y,
          moved: false,
        };
      } else if (hasMultiple) {
        flushPendingWrapBeforeMove();
        setIsTrackAnimating(false);
        const now = performance.now();
        swipeDragRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          lastX: event.clientX,
          lastTime: now,
          velocityX: 0,
          lockedAxis: null,
        };
      }
    }
  };

  const handleStagePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(event.pointerId)) {
      if (event.pointerType === 'mouse') {
        revealControls();
      }
      return;
    }

    activePointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    if (longPressStartRef.current) {
      const movedDist = Math.hypot(
        event.clientX - longPressStartRef.current.x,
        event.clientY - longPressStartRef.current.y
      );
      if (movedDist > LONG_PRESS_MOVE_TOLERANCE_PX) {
        clearLongPress();
      }
    }

    if (
      activeItem.kind === 'image' &&
      activePointersRef.current.size >= 2 &&
      pinchStartRef.current
    ) {
      const metrics = getStageMetrics();
      if (!metrics) return;
      const pts = Array.from(activePointersRef.current.values());
      const currentDistance = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midpointX = (pts[0].x + pts[1].x) / 2;
      const midpointY = (pts[0].y + pts[1].y) / 2;

      const rawScale =
        pinchStartRef.current.startTransform.scale *
        (Math.max(1, currentDistance) / pinchStartRef.current.distance);

      const next = computeZoomAroundPoint({
        current: pinchStartRef.current.startTransform,
        nextScale: rawScale,
        focalClientX: midpointX,
        focalClientY: midpointY,
        stageCenterX: metrics.stageCenterX,
        stageCenterY: metrics.stageCenterY,
        bounds: metrics.bounds,
        minScale: VIEWER_RUBBER_MIN_SCALE,
        maxScale: VIEWER_MAX_SCALE,
      });

      setIsZoomTransitioning(false);
      transformRef.current = next;
      setTransform(next);
      return;
    }

    if (panStartRef.current && panStartRef.current.pointerId === event.pointerId) {
      const metrics = getStageMetrics();
      if (!metrics) return;
      const dx = event.clientX - panStartRef.current.startX;
      const dy = event.clientY - panStartRef.current.startY;
      if (Math.hypot(dx, dy) > 4) {
        panStartRef.current.moved = true;
      }
      const clampedPan = clampZoomPan(
        panStartRef.current.startPanX + dx,
        panStartRef.current.startPanY + dy,
        transformRef.current.scale,
        metrics.bounds
      );
      const next: ViewerTransform = {
        scale: transformRef.current.scale,
        x: clampedPan.x,
        y: clampedPan.y,
      };
      transformRef.current = next;
      setTransform(next);
      return;
    }

    if (swipeDragRef.current && swipeDragRef.current.pointerId === event.pointerId) {
      const now = performance.now();
      const dt = now - swipeDragRef.current.lastTime;
      if (dt > 0 && dt < 120) {
        const instantVelocity = (event.clientX - swipeDragRef.current.lastX) / dt;
        swipeDragRef.current.velocityX =
          swipeDragRef.current.velocityX * 0.4 + instantVelocity * 0.6;
      } else if (dt >= 120) {
        swipeDragRef.current.velocityX = 0;
      }
      swipeDragRef.current.lastX = event.clientX;
      swipeDragRef.current.lastTime = now;

      const dx = event.clientX - swipeDragRef.current.startX;
      const dy = event.clientY - swipeDragRef.current.startY;
      if (!swipeDragRef.current.lockedAxis && Math.hypot(dx, dy) > 6) {
        swipeDragRef.current.lockedAxis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      }
      if (swipeDragRef.current.lockedAxis === 'x') {
        const stageWidth = stageRef.current?.clientWidth || window.innerWidth || 360;
        setIsTrackAnimating(false);
        setIsDraggingTrack(true);
        setDragOffsetX(clampCarouselDragOffset(dx, stageWidth));
      }
    }
  };

  const handleStagePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const wasTracked = activePointersRef.current.has(event.pointerId);
    activePointersRef.current.delete(event.pointerId);
    clearLongPress();

    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore synthetic release errors
    }

    if (!wasTracked) return;

    const recentlyLongPressed = Date.now() - longPressTriggeredAtRef.current < 450;

    // Release pinch
    if (pinchStartRef.current && activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
      const metrics = getStageMetrics();
      if (metrics) {
        const finalized = finalizeReleasedZoomTransform(transformRef.current, metrics.bounds);
        setIsZoomTransitioning(true);
        transformRef.current = finalized;
        setTransform(finalized);
      }

      // Continue single-finger panning cleanly if 1 finger stayed on screen while zoomed
      if (activePointersRef.current.size === 1 && isZoomedScale(transformRef.current.scale)) {
        const [remainingId, remainingPt] = Array.from(activePointersRef.current.entries())[0];
        panStartRef.current = {
          pointerId: remainingId,
          startX: remainingPt.x,
          startY: remainingPt.y,
          startPanX: transformRef.current.x,
          startPanY: transformRef.current.y,
          moved: true,
        };
      }
      return;
    }

    // Release pan
    if (panStartRef.current && panStartRef.current.pointerId === event.pointerId) {
      const wasMoved = panStartRef.current.moved;
      panStartRef.current = null;
      if (!wasMoved && !recentlyLongPressed) {
        const now = Date.now();
        const prevTap = lastTapRef.current;
        if (
          prevTap &&
          now - prevTap.time <= VIEWER_DOUBLE_TAP_WINDOW_MS &&
          Math.hypot(event.clientX - prevTap.x, event.clientY - prevTap.y) <=
            VIEWER_DOUBLE_TAP_DISTANCE_PX
        ) {
          lastTapRef.current = null;
          applyDoubleTapAt(event.clientX, event.clientY);
        } else {
          lastTapRef.current = { time: now, x: event.clientX, y: event.clientY };
          revealControls();
        }
      }
      return;
    }

    // Release swipe or tap
    const swipe = swipeDragRef.current;
    swipeDragRef.current = null;
    const origin =
      pointerDownOriginRef.current?.pointerId === event.pointerId
        ? pointerDownOriginRef.current
        : null;
    if (origin) {
      pointerDownOriginRef.current = null;
    }

    const dx = swipe ? event.clientX - swipe.startX : origin ? event.clientX - origin.x : 0;
    const dy = swipe ? event.clientY - swipe.startY : origin ? event.clientY - origin.y : 0;
    setIsDraggingTrack(false);

    if (swipe && hasMultiple) {
      const stageWidth = stageRef.current?.clientWidth || window.innerWidth || 360;
      const staleVelocity = performance.now() - swipe.lastTime > 100 ? 0 : swipe.velocityX;
      const direction = resolveCarouselDragRelease({
        deltaX: dx,
        deltaY: dy,
        velocityX: staleVelocity,
        stageWidth,
      });
      if (direction !== 0) {
        commitStep(direction);
        revealControls();
        return;
      }

      if (swipe.lockedAxis === 'x' || Math.abs(dragOffsetXRef.current) > 0) {
        setIsTrackAnimating(true);
        setDragOffsetX(0);
        return;
      }
    }

    if (Math.hypot(dx, dy) > 10 || recentlyLongPressed) {
      return;
    }

    // Handle single/double tap on stage
    if (useMediaInteractionStore.getState().contextMenu.isOpen) {
      return;
    }

    const activeMeta = activeImageMetaRef.current;
    if (activeItem.kind === 'image' && activeMeta.src && !activeMeta.hasError) {
      const metrics = getStageMetrics();
      const clickedOnMedia = metrics
        ? isPointInsideRenderedMedia({
            clientX: event.clientX,
            clientY: event.clientY,
            stageRect: metrics.stageRect,
            naturalWidth: metrics.naturalWidth,
            naturalHeight: metrics.naturalHeight,
            transform: transformRef.current,
          })
        : true;

      if (!clickedOnMedia && !isZoomedScale(transformRef.current.scale)) {
        closeViewer();
        return;
      }

      const now = Date.now();
      const prevTap = lastTapRef.current;
      if (
        prevTap &&
        now - prevTap.time <= VIEWER_DOUBLE_TAP_WINDOW_MS &&
        Math.hypot(event.clientX - prevTap.x, event.clientY - prevTap.y) <=
          VIEWER_DOUBLE_TAP_DISTANCE_PX
      ) {
        lastTapRef.current = null;
        applyDoubleTapAt(event.clientX, event.clientY);
        return;
      }

      lastTapRef.current = { time: now, x: event.clientX, y: event.clientY };
      revealControls();
    }
  };

  const handleStagePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(event.pointerId);
    clearLongPress();
    if (activePointersRef.current.size === 0) {
      pinchStartRef.current = null;
      panStartRef.current = null;
      swipeDragRef.current = null;
      setIsDraggingTrack(false);
      setIsTrackAnimating(true);
      setDragOffsetX(0);
    }
  };

  const handleTrackTransitionEnd = (event: ReactTransitionEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.propertyName !== 'transform') return;
    setIsTrackAnimating(false);
    finalizePendingWrap();
  };

  const handleMiniStripWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    const strip = thumbStripRef.current;
    if (!strip || strip.scrollWidth <= strip.clientWidth) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      strip.scrollLeft += event.deltaY;
    }
  };

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="media-viewer-modal"
      data-state={motionState}
      onContextMenu={handleStageContextMenu}
      className="fixed inset-0 z-[85] flex flex-col bg-[var(--bg)]/[0.97] backdrop-blur-md text-[var(--text)] media-viewer-backdrop select-none"
    >
      {/* Top Bar: Web Logo (theme-adaptive) + Title & Category + Close */}
      <header className="shrink-0 relative z-30 flex items-center justify-between gap-3 px-4 sm:px-6 py-2.5 sm:py-3 pt-[max(0.625rem,env(safe-area-inset-top))] border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md">
        <div className="min-w-0 flex-1 flex items-center gap-2.5 sm:gap-3">
          <div
            data-testid="media-viewer-logo"
            className="shrink-0 inline-flex items-center justify-center"
          >
            <img
              src={lightLogoSrc}
              alt={brandName}
              draggable={false}
              onDragStart={preventNativeMediaDrag}
              className="size-7 sm:size-8 object-contain dark:hidden"
            />
            <img
              src={darkLogoSrc}
              alt={brandName}
              draggable={false}
              onDragStart={preventNativeMediaDrag}
              className="hidden size-7 sm:size-8 object-contain dark:block"
            />
          </div>

          <div className="min-w-0 flex-1">
            <h2
              id={titleId}
              data-testid="media-viewer-title"
              className="text-xs sm:text-sm font-semibold text-[var(--text)] truncate leading-snug"
            >
              {headerTitle}
            </h2>
            {contextCategory && (
              <p
                data-testid="media-viewer-category"
                className="text-[11px] text-[var(--text-muted)] truncate leading-tight"
              >
                {contextCategory}
              </p>
            )}
          </div>
        </div>

        <button
          ref={closeBtnRef}
          type="button"
          data-testid="media-viewer-close"
          aria-label="Tutup penampil media"
          onClick={closeViewer}
          className="inline-flex items-center justify-center size-9 sm:size-10 rounded-full border border-[var(--border)] bg-[var(--surface-muted)]/75 hover:bg-[var(--surface-muted)] text-[var(--text)] transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
        >
          <X className="size-4.5 sm:size-5" aria-hidden="true" />
        </button>
      </header>

      {/* Main Media Stage: continuous horizontal carousel track */}
      <div
        ref={stageRef}
        data-testid="media-viewer-backdrop-stage"
        onClick={(e) => {
          if (e.target === e.currentTarget && activeItem.kind !== 'image') {
            closeViewer();
          }
        }}
        onDoubleClick={handleStageDoubleClick}
        onMouseMove={() => revealControls()}
        onMouseLeave={() => {
          if (!isHoveringControlsRef.current && activePointersRef.current.size === 0) {
            hideControls();
          }
        }}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerCancel}
        onContextMenu={handleStageContextMenu}
        className={[
          'relative flex-1 min-h-0 w-full flex items-center justify-start px-0 py-0 overflow-hidden',
          activeItem.kind === 'image' ? 'touch-none' : 'touch-pan-y',
        ].join(' ')}
      >
        <div
          ref={trackRef}
          data-testid="media-viewer-carousel-track"
          data-active-slot={trackSlot}
          data-drag-offset-x={Math.round(dragOffsetX)}
          onTransitionEnd={handleTrackTransitionEnd}
          style={{
            gap: hasMultiple ? `${VIEWER_SLIDE_GAP_PX}px` : undefined,
            transform: hasMultiple
              ? `translate3d(calc(${-trackSlot} * (100% + ${VIEWER_SLIDE_GAP_PX}px) + ${dragOffsetX}px), 0, 0)`
              : undefined,
            transition:
              hasMultiple && isTrackAnimating
                ? `transform ${VIEWER_SLIDE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
                : 'none',
          }}
          className="flex size-full will-change-transform"
        >
          {trackSlots.map((slot) => {
            const isActiveSlot = slot.slotIndex === activeRealSlot;
            const shouldRenderContent = shouldRenderCarouselSlotMedia({
              slotIndex: slot.slotIndex,
              activeSlot: trackSlot,
              totalItems: items.length,
            });
            return (
              <MediaViewerSlide
                key={slot.key}
                item={slot.item}
                isActiveSlot={isActiveSlot}
                isActiveMediaItem={isActiveSlot && !isDraggingTrack}
                shouldRenderContent={shouldRenderContent}
                fallbackTitle={headerTitle}
                transform={transform}
                isZoomTransitioning={isZoomTransitioning}
                isDraggingTrack={isDraggingTrack}
                onRegisterActiveImg={isActiveSlot ? handleRegisterActiveImg : undefined}
                onActiveImageMeta={isActiveSlot ? handleActiveImageMeta : undefined}
                onContextMenu={handleStageContextMenu}
              />
            );
          })}
        </div>

        {/* Subtle Left / Right Navigation Arrows (shown on hover / interaction) */}
        {hasMultiple && (
          <>
            <button
              type="button"
              data-testid="media-viewer-prev"
              data-controls-visible={isControlsVisible ? 'true' : 'false'}
              aria-label="Media sebelumnya"
              onMouseEnter={() => {
                isHoveringControlsRef.current = true;
                revealControls();
              }}
              onMouseLeave={() => {
                isHoveringControlsRef.current = false;
                scheduleControlsHide();
              }}
              onFocus={() => revealControls()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                revealControls();
                commitStep(-1);
              }}
              className={[
                'inline-flex items-center justify-center size-9 sm:size-10 rounded-full border border-[var(--border)]/70 bg-[var(--surface)]/55 hover:bg-[var(--surface)]/85 text-[var(--text)]/70 hover:text-[var(--text)] backdrop-blur-sm shadow-sm transition-[opacity,background-color,color] duration-200 cursor-pointer absolute left-2.5 sm:left-4 top-1/2 -translate-y-1/2 z-20 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-[var(--focus)]',
                isControlsVisible
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none',
              ].join(' ')}
            >
              <ChevronLeft className="size-4.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="media-viewer-next"
              data-controls-visible={isControlsVisible ? 'true' : 'false'}
              aria-label="Media berikutnya"
              onMouseEnter={() => {
                isHoveringControlsRef.current = true;
                revealControls();
              }}
              onMouseLeave={() => {
                isHoveringControlsRef.current = false;
                scheduleControlsHide();
              }}
              onFocus={() => revealControls()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                revealControls();
                commitStep(1);
              }}
              className={[
                'inline-flex items-center justify-center size-9 sm:size-10 rounded-full border border-[var(--border)]/70 bg-[var(--surface)]/55 hover:bg-[var(--surface)]/85 text-[var(--text)]/70 hover:text-[var(--text)] backdrop-blur-sm shadow-sm transition-[opacity,background-color,color] duration-200 cursor-pointer absolute right-2.5 sm:right-4 top-1/2 -translate-y-1/2 z-20 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-[var(--focus)]',
                isControlsVisible
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none',
              ].join(' ')}
            >
              <ChevronRight className="size-4.5" aria-hidden="true" />
            </button>
          </>
        )}

        {/* Bottom Floating Mini Gallery Overlay (scrollable, gradient fade from bottom to top, shown on hover/interaction) */}
        {hasMultiple && (
          <div
            data-testid="media-viewer-mini-gallery"
            data-controls-visible={isControlsVisible ? 'true' : 'false'}
            onMouseEnter={() => {
              isHoveringControlsRef.current = true;
              revealControls();
            }}
            onMouseLeave={() => {
              isHoveringControlsRef.current = false;
              scheduleControlsHide();
            }}
            onFocus={() => revealControls()}
            onPointerDown={(e) => {
              e.stopPropagation();
              revealControls();
            }}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{
              background:
                'linear-gradient(to top, color-mix(in srgb, var(--bg) 88%, transparent) 0%, color-mix(in srgb, var(--bg) 48%, transparent) 58%, transparent 100%)',
            }}
            className={[
              'absolute inset-x-0 bottom-0 z-20 pt-10 px-3 sm:px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-[opacity,transform] duration-200 ease-[var(--ease-studio)]',
              isControlsVisible
                ? 'opacity-100 translate-y-0 pointer-events-auto'
                : 'opacity-0 translate-y-2 pointer-events-none',
            ].join(' ')}
          >
            <div
              ref={thumbStripRef}
              onScroll={() => revealControls()}
              onWheel={handleMiniStripWheel}
              onPointerDown={(e) => {
                revealControls();
                const strip = thumbStripRef.current;
                if (!strip) return;
                miniStripDragRef.current = {
                  startX: e.clientX,
                  scrollLeft: strip.scrollLeft,
                  moved: false,
                };
              }}
              onPointerMove={(e) => {
                const drag = miniStripDragRef.current;
                const strip = thumbStripRef.current;
                if (!drag || !strip) return;
                const dx = e.clientX - drag.startX;
                if (Math.abs(dx) > 6) {
                  drag.moved = true;
                  strip.scrollLeft = drag.scrollLeft - dx;
                }
              }}
              onPointerUp={() => {
                if (miniStripDragRef.current?.moved) {
                  suppressMiniClickRef.current = true;
                  if (suppressMiniClickTimerRef.current !== null) {
                    window.clearTimeout(suppressMiniClickTimerRef.current);
                  }
                  suppressMiniClickTimerRef.current = window.setTimeout(() => {
                    suppressMiniClickTimerRef.current = null;
                    suppressMiniClickRef.current = false;
                  }, 80);
                }
                miniStripDragRef.current = null;
              }}
              onPointerCancel={() => {
                miniStripDragRef.current = null;
              }}
              className="overflow-x-auto scroll-smooth [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden touch-pan-x"
            >
              <div className="mx-auto flex w-max items-center gap-1.5 sm:gap-2 px-2 py-1">
                {items.map((item, idx) => {
                  const isSelected = idx === activeIndex;
                  return (
                    <button
                      key={`${item.id}-${idx}`}
                      type="button"
                      data-viewer-thumb-index={idx}
                      aria-label={item.title || `Media ${idx + 1}`}
                      aria-pressed={isSelected}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (suppressMiniClickRef.current) return;
                        revealControls();
                        commitJump(idx);
                      }}
                      className={[
                        'relative w-12 sm:w-14 aspect-[4/3] shrink-0 overflow-hidden rounded-[var(--radius-sm)] transition-all cursor-pointer bg-[var(--surface)]/85 focus-visible:outline-2 focus-visible:outline-[var(--focus)]',
                        isSelected
                          ? 'ring-2 ring-[var(--text)] opacity-100 scale-[1.04] shadow-sm'
                          : 'border border-[var(--border-strong)]/80 opacity-70 hover:opacity-100',
                      ].join(' ')}
                    >
                      {item.kind === 'video' ? (
                        <div className="relative size-full flex items-center justify-center bg-black">
                          {item.poster && (
                            <img
                              src={item.poster}
                              alt=""
                              draggable={false}
                              className="protected-media absolute inset-0 size-full object-cover opacity-75"
                            />
                          )}
                          <span className="relative z-10 inline-flex items-center justify-center size-5 rounded-full bg-white text-black">
                            <Play className="size-2.5 fill-current ml-0.5" aria-hidden="true" />
                          </span>
                        </div>
                      ) : item.src ? (
                        <img
                          src={item.src}
                          alt=""
                          loading="lazy"
                          draggable={false}
                          className="protected-media size-full object-cover object-center"
                        />
                      ) : (
                        <div className="size-full flex items-center justify-center text-[var(--text-subtle)]">
                          <ImageIcon className="size-3.5" aria-hidden="true" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

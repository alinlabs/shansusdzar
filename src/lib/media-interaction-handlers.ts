import { useCallback, useEffect, useRef } from 'react';
import type { DragEvent, MouseEvent, PointerEvent } from 'react';
import {
  LONG_PRESS_DURATION_MS,
  LONG_PRESS_MOVE_TOLERANCE_PX,
  type MediaContextPayload,
} from './media-viewer';
import { useMediaInteractionStore } from '../store/media-interaction-store';

export const PROTECTED_MEDIA_DRAG_PROPS = {
  draggable: false,
  onDragStart: (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
  },
} as const;

export function preventNativeMediaDrag(event: DragEvent<HTMLElement>) {
  event.preventDefault();
}

export interface UseMediaSurfaceInteractionsOptions {
  getPayload: () => MediaContextPayload | null;
  enabled?: boolean;
  openViewerOnClick?: boolean;
}

/**
 * Provides desktop right-click context menu, touch long-press context menu
 * (canceled on scroll/swipe movement), optional safe click-to-open-viewer,
 * and click suppression right after a long press so parent <Link> elements do not navigate.
 */
export function useMediaSurfaceInteractions({
  getPayload,
  enabled = true,
  openViewerOnClick = false,
}: UseMediaSurfaceInteractionsOptions) {
  const openContextMenu = useMediaInteractionStore((state) => state.openContextMenu);
  const openViewer = useMediaInteractionStore((state) => state.openViewer);

  const getPayloadRef = useRef(getPayload);
  getPayloadRef.current = getPayload;

  const timerRef = useRef<number | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredAtRef = useRef<number>(0);

  const clearLongPressTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPointRef.current = null;
  }, []);

  useEffect(() => clearLongPressTimer, [clearLongPressTimer]);

  const wasRecentlyLongPressed = useCallback(() => {
    return Date.now() - longPressTriggeredAtRef.current < 450;
  }, []);

  const onContextMenu = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (!enabled) return;
      event.preventDefault();
      event.stopPropagation();

      const payload = getPayloadRef.current();
      if (!payload) return;

      // Mobile Safari/Chrome sometimes synthesizes contextmenu on long touch with 0,0
      const fallbackPoint = startPointRef.current;
      const clientX =
        event.clientX === 0 && event.clientY === 0 && fallbackPoint
          ? fallbackPoint.x
          : event.clientX;
      const clientY =
        event.clientX === 0 && event.clientY === 0 && fallbackPoint
          ? fallbackPoint.y
          : event.clientY;

      clearLongPressTimer();
      openContextMenu(clientX, clientY, payload);
    },
    [enabled, clearLongPressTimer, openContextMenu]
  );

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (!enabled) return;
      clearLongPressTimer();

      if (event.pointerType === 'mouse' && event.button !== 0) {
        return;
      }

      const startX = event.clientX;
      const startY = event.clientY;
      startPointRef.current = { x: startX, y: startY };

      if (event.pointerType !== 'touch' && event.pointerType !== 'pen') {
        return;
      }

      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const payload = getPayloadRef.current();
        if (!payload) return;
        longPressTriggeredAtRef.current = Date.now();
        openContextMenu(startX, startY, payload);
      }, LONG_PRESS_DURATION_MS);
    },
    [enabled, clearLongPressTimer, openContextMenu]
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (!startPointRef.current) return;
      const dx = event.clientX - startPointRef.current.x;
      const dy = event.clientY - startPointRef.current.y;
      if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_TOLERANCE_PX) {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
      }
    },
    []
  );

  const onPointerUp = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const start = startPointRef.current;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      startPointRef.current = null;

      if (!enabled || !openViewerOnClick) return;
      if (wasRecentlyLongPressed()) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;

      if (start) {
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_TOLERANCE_PX) {
          return;
        }
      }

      const payload = getPayloadRef.current();
      if (payload) {
        openViewer(payload);
      }
    },
    [enabled, openViewerOnClick, wasRecentlyLongPressed, openViewer]
  );

  const onPointerCancel = useCallback(() => {
    clearLongPressTimer();
  }, [clearLongPressTimer]);

  const onClickCapture = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (wasRecentlyLongPressed()) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    [wasRecentlyLongPressed]
  );

  const onDragStart = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
  }, []);

  return {
    wasRecentlyLongPressed,
    handlers: {
      onContextMenu,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onClickCapture,
      onDragStart,
    },
  };
}

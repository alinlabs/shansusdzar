import { clampViewerIndex } from './media-viewer';
import { VIEWER_SWIPE_THRESHOLD_PX } from './media-viewer-zoom';

export const VIEWER_SLIDE_GAP_PX = 16;
export const VIEWER_SLIDE_DURATION_MS = 280;
export const VIEWER_FLICK_VELOCITY_PX_PER_MS = 0.35;
export const VIEWER_FLICK_MIN_DISTANCE_PX = 20;
export const VIEWER_MAX_EAGER_CAROUSEL_ITEMS = 24;

export interface CarouselTrackSlot<T> {
  slotIndex: number;
  itemIndex: number;
  item: T;
  isClone: boolean;
  key: string;
}

export interface CarouselTransitionTarget {
  nextIndex: number;
  targetSlot: number;
  wrapResetSlot: number | null;
}

export function buildCarouselTrackSlots<T>(items: readonly T[]): CarouselTrackSlot<T>[] {
  const total = items.length;
  if (total === 0) return [];

  if (total === 1) {
    return [
      {
        slotIndex: 0,
        itemIndex: 0,
        item: items[0],
        isClone: false,
        key: 'slide-0',
      },
    ];
  }

  const slots: CarouselTrackSlot<T>[] = [
    {
      slotIndex: 0,
      itemIndex: total - 1,
      item: items[total - 1],
      isClone: true,
      key: 'clone-head',
    },
  ];

  for (let i = 0; i < total; i += 1) {
    slots.push({
      slotIndex: i + 1,
      itemIndex: i,
      item: items[i],
      isClone: false,
      key: `slide-${i}`,
    });
  }

  slots.push({
    slotIndex: total + 1,
    itemIndex: 0,
    item: items[0],
    isClone: true,
    key: 'clone-tail',
  });

  return slots;
}

export function clampCarouselDragOffset(deltaX: number, stageWidth: number): number {
  if (!Number.isFinite(deltaX)) return 0;
  const safeStageWidth = Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : 360;
  const maxOffset = safeStageWidth + VIEWER_SLIDE_GAP_PX;
  return Math.max(-maxOffset, Math.min(maxOffset, deltaX));
}

export function resolveCarouselDragRelease(params: {
  deltaX: number;
  deltaY: number;
  velocityX?: number;
  stageWidth: number;
}): -1 | 0 | 1 {
  const { deltaX, deltaY, stageWidth } = params;
  const velocityX = params.velocityX ?? 0;

  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return 0;

  const isHorizontal = Math.abs(deltaX) > Math.abs(deltaY) * 1.1;
  if (!isHorizontal) return 0;

  const safeStageWidth = Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : 360;
  const distanceThreshold = Math.min(
    VIEWER_SWIPE_THRESHOLD_PX,
    Math.max(28, safeStageWidth * 0.18)
  );

  if (Math.abs(deltaX) >= distanceThreshold) {
    return deltaX < 0 ? 1 : -1;
  }

  if (
    Number.isFinite(velocityX) &&
    Math.abs(velocityX) >= VIEWER_FLICK_VELOCITY_PX_PER_MS &&
    Math.abs(deltaX) >= VIEWER_FLICK_MIN_DISTANCE_PX &&
    deltaX * velocityX > 0
  ) {
    return deltaX < 0 ? 1 : -1;
  }

  return 0;
}

export function computeCarouselStepTarget(params: {
  currentIndex: number;
  delta: -1 | 1;
  total: number;
}): CarouselTransitionTarget {
  const { total, delta } = params;
  if (total <= 1) {
    return { nextIndex: 0, targetSlot: 0, wrapResetSlot: null };
  }

  const currentIndex = clampViewerIndex(params.currentIndex, total, false);

  if (currentIndex === 0 && delta === -1) {
    return {
      nextIndex: total - 1,
      targetSlot: 0,
      wrapResetSlot: total,
    };
  }

  if (currentIndex === total - 1 && delta === 1) {
    return {
      nextIndex: 0,
      targetSlot: total + 1,
      wrapResetSlot: 1,
    };
  }

  const nextIndex = clampViewerIndex(currentIndex + delta, total, true);
  return {
    nextIndex,
    targetSlot: nextIndex + 1,
    wrapResetSlot: null,
  };
}

export function computeCarouselJumpTarget(params: {
  nextIndex: number;
  total: number;
}): CarouselTransitionTarget {
  const { total } = params;
  if (total <= 1) {
    return { nextIndex: 0, targetSlot: 0, wrapResetSlot: null };
  }
  const nextIndex = clampViewerIndex(params.nextIndex, total, true);
  return {
    nextIndex,
    targetSlot: nextIndex + 1,
    wrapResetSlot: null,
  };
}

export function shouldRenderCarouselSlotMedia(params: {
  slotIndex: number;
  activeSlot: number;
  totalItems: number;
}): boolean {
  const { slotIndex, activeSlot, totalItems } = params;
  if (totalItems <= VIEWER_MAX_EAGER_CAROUSEL_ITEMS) {
    return true;
  }
  return Math.abs(slotIndex - activeSlot) <= 3;
}

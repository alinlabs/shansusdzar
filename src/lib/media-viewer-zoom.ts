export const VIEWER_MIN_SCALE = 1;
export const VIEWER_MAX_SCALE = 4;
export const VIEWER_RUBBER_MIN_SCALE = 0.85;
export const VIEWER_DOUBLE_TAP_SCALE = 2.25;
export const VIEWER_SWIPE_THRESHOLD_PX = 48;
export const VIEWER_DOUBLE_TAP_WINDOW_MS = 300;
export const VIEWER_DOUBLE_TAP_DISTANCE_PX = 32;

export interface ViewerTransform {
  scale: number;
  x: number;
  y: number;
}

export interface ViewerBounds {
  stageWidth: number;
  stageHeight: number;
  mediaWidth: number;
  mediaHeight: number;
}

export const NORMAL_VIEWER_TRANSFORM: ViewerTransform = {
  scale: 1,
  x: 0,
  y: 0,
};

export function clampZoomScale(
  scale: number,
  minScale = VIEWER_MIN_SCALE,
  maxScale = VIEWER_MAX_SCALE
): number {
  if (!Number.isFinite(scale)) return minScale;
  return Math.max(minScale, Math.min(maxScale, scale));
}

export function isZoomedScale(scale: number): boolean {
  return Number.isFinite(scale) && scale > 1.02;
}

export function computeContainedMediaSize(params: {
  stageWidth: number;
  stageHeight: number;
  naturalWidth: number;
  naturalHeight: number;
}): { width: number; height: number } {
  const { stageWidth, stageHeight, naturalWidth, naturalHeight } = params;
  if (stageWidth <= 0 || stageHeight <= 0) {
    return { width: 0, height: 0 };
  }
  if (naturalWidth <= 0 || naturalHeight <= 0) {
    return { width: stageWidth, height: stageHeight };
  }

  const stageAspect = stageWidth / stageHeight;
  const mediaAspect = naturalWidth / naturalHeight;

  if (mediaAspect >= stageAspect) {
    const width = stageWidth;
    const height = width / mediaAspect;
    return { width, height };
  }

  const height = stageHeight;
  const width = height * mediaAspect;
  return { width, height };
}

export function clampZoomPan(
  panX: number,
  panY: number,
  scale: number,
  bounds: ViewerBounds
): { x: number; y: number } {
  if (!Number.isFinite(scale) || scale <= 1.001) {
    return { x: 0, y: 0 };
  }

  const baseWidth = bounds.mediaWidth > 0 ? bounds.mediaWidth : bounds.stageWidth;
  const baseHeight = bounds.mediaHeight > 0 ? bounds.mediaHeight : bounds.stageHeight;

  const maxOffsetX = Math.max(0, (baseWidth * scale - bounds.stageWidth) / 2);
  const maxOffsetY = Math.max(0, (baseHeight * scale - bounds.stageHeight) / 2);

  const safeX = Number.isFinite(panX) ? panX : 0;
  const safeY = Number.isFinite(panY) ? panY : 0;

  return {
    x: Math.max(-maxOffsetX, Math.min(maxOffsetX, safeX)),
    y: Math.max(-maxOffsetY, Math.min(maxOffsetY, safeY)),
  };
}

export function computeZoomAroundPoint(params: {
  current: ViewerTransform;
  nextScale: number;
  focalClientX: number;
  focalClientY: number;
  stageCenterX: number;
  stageCenterY: number;
  bounds: ViewerBounds;
  minScale?: number;
  maxScale?: number;
}): ViewerTransform {
  const minScale = params.minScale ?? VIEWER_MIN_SCALE;
  const maxScale = params.maxScale ?? VIEWER_MAX_SCALE;
  const clampedScale = clampZoomScale(params.nextScale, minScale, maxScale);

  if (clampedScale <= 1.001 && minScale >= 1) {
    return { scale: 1, x: 0, y: 0 };
  }

  const prevScale = Math.max(0.1, params.current.scale);
  const ratio = clampedScale / prevScale;

  // Focal point relative to stage center
  const relX = params.focalClientX - params.stageCenterX;
  const relY = params.focalClientY - params.stageCenterY;

  const rawX = relX - (relX - params.current.x) * ratio;
  const rawY = relY - (relY - params.current.y) * ratio;

  if (clampedScale <= 1) {
    return { scale: clampedScale, x: 0, y: 0 };
  }

  const clampedPan = clampZoomPan(rawX, rawY, clampedScale, params.bounds);
  return {
    scale: clampedScale,
    x: clampedPan.x,
    y: clampedPan.y,
  };
}

export function computeDoubleTapZoomTransform(params: {
  currentScale: number;
  focalClientX: number;
  focalClientY: number;
  stageCenterX: number;
  stageCenterY: number;
  bounds: ViewerBounds;
  targetScale?: number;
}): ViewerTransform {
  // Always return cleanly to normal 1x when currently zoomed in
  if (isZoomedScale(params.currentScale)) {
    return { ...NORMAL_VIEWER_TRANSFORM };
  }

  return computeZoomAroundPoint({
    current: NORMAL_VIEWER_TRANSFORM,
    nextScale: params.targetScale ?? VIEWER_DOUBLE_TAP_SCALE,
    focalClientX: params.focalClientX,
    focalClientY: params.focalClientY,
    stageCenterX: params.stageCenterX,
    stageCenterY: params.stageCenterY,
    bounds: params.bounds,
  });
}

export function finalizeReleasedZoomTransform(
  transform: ViewerTransform,
  bounds: ViewerBounds
): ViewerTransform {
  if (!Number.isFinite(transform.scale) || transform.scale <= 1.02) {
    return { ...NORMAL_VIEWER_TRANSFORM };
  }
  const clampedScale = clampZoomScale(transform.scale, VIEWER_MIN_SCALE, VIEWER_MAX_SCALE);
  const clampedPan = clampZoomPan(transform.x, transform.y, clampedScale, bounds);
  return {
    scale: clampedScale,
    x: clampedPan.x,
    y: clampedPan.y,
  };
}

export function resolveSwipeDirection(params: {
  deltaX: number;
  deltaY: number;
  thresholdPx?: number;
}): -1 | 0 | 1 {
  const threshold = params.thresholdPx ?? VIEWER_SWIPE_THRESHOLD_PX;
  if (
    Math.abs(params.deltaX) >= threshold &&
    Math.abs(params.deltaX) > Math.abs(params.deltaY) * 1.1
  ) {
    return params.deltaX < 0 ? 1 : -1;
  }
  return 0;
}

export function isPointInsideRenderedMedia(params: {
  clientX: number;
  clientY: number;
  stageRect: { left: number; top: number; width: number; height: number };
  naturalWidth: number;
  naturalHeight: number;
  transform: ViewerTransform;
}): boolean {
  const { clientX, clientY, stageRect, naturalWidth, naturalHeight, transform } = params;
  const contained = computeContainedMediaSize({
    stageWidth: stageRect.width,
    stageHeight: stageRect.height,
    naturalWidth,
    naturalHeight,
  });
  if (contained.width <= 0 || contained.height <= 0) return false;

  const centerX = stageRect.left + stageRect.width / 2 + transform.x;
  const centerY = stageRect.top + stageRect.height / 2 + transform.y;
  const halfW = (contained.width * transform.scale) / 2;
  const halfH = (contained.height * transform.scale) / 2;

  return (
    clientX >= centerX - halfW &&
    clientX <= centerX + halfW &&
    clientY >= centerY - halfH &&
    clientY <= centerY + halfH
  );
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NORMAL_VIEWER_TRANSFORM,
  VIEWER_MAX_SCALE,
  VIEWER_MIN_SCALE,
  clampZoomPan,
  clampZoomScale,
  computeContainedMediaSize,
  computeDoubleTapZoomTransform,
  computeZoomAroundPoint,
  finalizeReleasedZoomTransform,
  isPointInsideRenderedMedia,
  isZoomedScale,
  resolveSwipeDirection,
} from '../../src/lib/media-viewer-zoom';

test('clampZoomScale keeps scale within configured bounds', () => {
  assert.equal(clampZoomScale(0.5), VIEWER_MIN_SCALE);
  assert.equal(clampZoomScale(2.5), 2.5);
  assert.equal(clampZoomScale(10), VIEWER_MAX_SCALE);
  assert.equal(clampZoomScale(Number.NaN), VIEWER_MIN_SCALE);
});

test('computeContainedMediaSize scales image to touch mobile width or desktop height', () => {
  // Mobile portrait (390x780) with 4:3 landscape image (800x600) -> spans full 390px width
  const mobile = computeContainedMediaSize({
    stageWidth: 390,
    stageHeight: 780,
    naturalWidth: 800,
    naturalHeight: 600,
  });
  assert.equal(mobile.width, 390);
  assert.equal(Math.round(mobile.height), 293);

  // Desktop wide (1440x840) with 4:3 image (800x600) -> spans full 840px height
  const desktop = computeContainedMediaSize({
    stageWidth: 1440,
    stageHeight: 840,
    naturalWidth: 800,
    naturalHeight: 600,
  });
  assert.equal(desktop.height, 840);
  assert.equal(desktop.width, 1120);
});

test('clampZoomPan prevents panning past zoomed media edges', () => {
  const bounds = {
    stageWidth: 1000,
    stageHeight: 800,
    mediaWidth: 800,
    mediaHeight: 600,
  };

  // At 1x, pan always resets to 0
  assert.deepEqual(clampZoomPan(200, -150, 1, bounds), { x: 0, y: 0 });

  // At 2x: scaled width = 1600 -> maxOffsetX = (1600 - 1000)/2 = 300
  // scaled height = 1200 -> maxOffsetY = (1200 - 800)/2 = 200
  assert.deepEqual(clampZoomPan(500, -400, 2, bounds), { x: 300, y: -200 });
  assert.deepEqual(clampZoomPan(120, 80, 2, bounds), { x: 120, y: 80 });
});

test('computeDoubleTapZoomTransform zooms in from normal and resets to normal when zoomed', () => {
  const bounds = {
    stageWidth: 1200,
    stageHeight: 800,
    mediaWidth: 1066,
    mediaHeight: 800,
  };

  const zoomedIn = computeDoubleTapZoomTransform({
    currentScale: 1,
    focalClientX: 600,
    focalClientY: 400,
    stageCenterX: 600,
    stageCenterY: 400,
    bounds,
  });
  assert.equal(isZoomedScale(zoomedIn.scale), true);
  assert.equal(zoomedIn.x, 0);
  assert.equal(zoomedIn.y, 0);

  const reset = computeDoubleTapZoomTransform({
    currentScale: zoomedIn.scale,
    focalClientX: 700,
    focalClientY: 500,
    stageCenterX: 600,
    stageCenterY: 400,
    bounds,
  });
  assert.deepEqual(reset, NORMAL_VIEWER_TRANSFORM);
});

test('computeZoomAroundPoint keeps pinch focal point anchored and clamps cleanly', () => {
  const bounds = {
    stageWidth: 1000,
    stageHeight: 800,
    mediaWidth: 1000,
    mediaHeight: 750,
  };

  const zoomed = computeZoomAroundPoint({
    current: NORMAL_VIEWER_TRANSFORM,
    nextScale: 2,
    focalClientX: 700,
    focalClientY: 400,
    stageCenterX: 500,
    stageCenterY: 400,
    bounds,
  });
  assert.equal(zoomed.scale, 2);
  assert.equal(zoomed.x, -200);
  assert.equal(zoomed.y, 0);
});

test('finalizeReleasedZoomTransform snaps pinched-under scale back to normal 1x', () => {
  const bounds = {
    stageWidth: 390,
    stageHeight: 780,
    mediaWidth: 390,
    mediaHeight: 292,
  };
  assert.deepEqual(
    finalizeReleasedZoomTransform({ scale: 0.9, x: 12, y: -8 }, bounds),
    NORMAL_VIEWER_TRANSFORM
  );
  assert.deepEqual(
    finalizeReleasedZoomTransform({ scale: 1.01, x: 5, y: 5 }, bounds),
    NORMAL_VIEWER_TRANSFORM
  );
});

test('resolveSwipeDirection distinguishes horizontal slide from vertical scroll/tap', () => {
  assert.equal(resolveSwipeDirection({ deltaX: -80, deltaY: 10 }), 1);
  assert.equal(resolveSwipeDirection({ deltaX: 80, deltaY: -15 }), -1);
  assert.equal(resolveSwipeDirection({ deltaX: 20, deltaY: 5 }), 0);
  assert.equal(resolveSwipeDirection({ deltaX: 60, deltaY: 80 }), 0);
});

test('isPointInsideRenderedMedia detects clicks on visible image vs empty letterbox margin', () => {
  const stageRect = { left: 0, top: 64, width: 1440, height: 836 };
  // 4:3 image at height 836 has width ~1114.67, centered horizontally (x from ~162.6 to ~1277.3)
  assert.equal(
    isPointInsideRenderedMedia({
      clientX: 720,
      clientY: 450,
      stageRect,
      naturalWidth: 1200,
      naturalHeight: 900,
      transform: NORMAL_VIEWER_TRANSFORM,
    }),
    true
  );

  // Far left letterbox margin
  assert.equal(
    isPointInsideRenderedMedia({
      clientX: 40,
      clientY: 450,
      stageRect,
      naturalWidth: 1200,
      naturalHeight: 900,
      transform: NORMAL_VIEWER_TRANSFORM,
    }),
    false
  );
});

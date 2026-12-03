import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VIEWER_MAX_EAGER_CAROUSEL_ITEMS,
  VIEWER_SLIDE_GAP_PX,
  buildCarouselTrackSlots,
  clampCarouselDragOffset,
  computeCarouselJumpTarget,
  computeCarouselStepTarget,
  resolveCarouselDragRelease,
  shouldRenderCarouselSlotMedia,
} from '../../src/lib/media-viewer-carousel';

test('buildCarouselTrackSlots adds head and tail clones only when multiple items exist', () => {
  assert.deepEqual(buildCarouselTrackSlots([]), []);

  const single = buildCarouselTrackSlots(['a']);
  assert.equal(single.length, 1);
  assert.equal(single[0]?.isClone, false);
  assert.equal(single[0]?.slotIndex, 0);

  const pair = buildCarouselTrackSlots(['a', 'b']);
  assert.equal(pair.length, 4);
  assert.deepEqual(
    pair.map((s) => ({ slotIndex: s.slotIndex, itemIndex: s.itemIndex, item: s.item, isClone: s.isClone })),
    [
      { slotIndex: 0, itemIndex: 1, item: 'b', isClone: true },
      { slotIndex: 1, itemIndex: 0, item: 'a', isClone: false },
      { slotIndex: 2, itemIndex: 1, item: 'b', isClone: false },
      { slotIndex: 3, itemIndex: 0, item: 'a', isClone: true },
    ]
  );
});

test('clampCarouselDragOffset bounds drag within one adjacent slide stride', () => {
  const max = 400 + VIEWER_SLIDE_GAP_PX;
  assert.equal(clampCarouselDragOffset(-150, 400), -150);
  assert.equal(clampCarouselDragOffset(-900, 400), -max);
  assert.equal(clampCarouselDragOffset(900, 400), max);
  assert.equal(clampCarouselDragOffset(Number.NaN, 400), 0);
});

test('resolveCarouselDragRelease handles distance threshold, fast flicks, and vertical rejection', () => {
  // Distance exceeds threshold
  assert.equal(resolveCarouselDragRelease({ deltaX: -80, deltaY: 10, stageWidth: 1000 }), 1);
  assert.equal(resolveCarouselDragRelease({ deltaX: 80, deltaY: -10, stageWidth: 1000 }), -1);

  // Short flick with sufficient horizontal velocity commits slide
  assert.equal(
    resolveCarouselDragRelease({ deltaX: -26, deltaY: 4, velocityX: -0.55, stageWidth: 390 }),
    1
  );
  assert.equal(
    resolveCarouselDragRelease({ deltaX: 26, deltaY: 4, velocityX: 0.55, stageWidth: 390 }),
    -1
  );

  // Slow tiny nudge snaps back
  assert.equal(
    resolveCarouselDragRelease({ deltaX: -22, deltaY: 2, velocityX: -0.1, stageWidth: 390 }),
    0
  );

  // Predominantly vertical movement does not trigger horizontal slide
  assert.equal(
    resolveCarouselDragRelease({ deltaX: -60, deltaY: 80, velocityX: -0.8, stageWidth: 390 }),
    0
  );
});

test('computeCarouselStepTarget smoothly animates across edges via clones and returns wrap reset', () => {
  // Middle step
  assert.deepEqual(computeCarouselStepTarget({ currentIndex: 1, delta: 1, total: 4 }), {
    nextIndex: 2,
    targetSlot: 3,
    wrapResetSlot: null,
  });

  // Wrap forward from last to first via clone-tail
  assert.deepEqual(computeCarouselStepTarget({ currentIndex: 3, delta: 1, total: 4 }), {
    nextIndex: 0,
    targetSlot: 5,
    wrapResetSlot: 1,
  });

  // Wrap backward from first to last via clone-head
  assert.deepEqual(computeCarouselStepTarget({ currentIndex: 0, delta: -1, total: 4 }), {
    nextIndex: 3,
    targetSlot: 0,
    wrapResetSlot: 4,
  });

  // Two-item gallery keeps directional wrap continuity
  assert.deepEqual(computeCarouselStepTarget({ currentIndex: 1, delta: 1, total: 2 }), {
    nextIndex: 0,
    targetSlot: 3,
    wrapResetSlot: 1,
  });
});

test('computeCarouselJumpTarget maps direct thumbnail index to real track slot', () => {
  assert.deepEqual(computeCarouselJumpTarget({ nextIndex: 3, total: 5 }), {
    nextIndex: 3,
    targetSlot: 4,
    wrapResetSlot: null,
  });
});

test('shouldRenderCarouselSlotMedia keeps normal galleries eager and windows large ones', () => {
  assert.equal(
    shouldRenderCarouselSlotMedia({
      slotIndex: 10,
      activeSlot: 1,
      totalItems: VIEWER_MAX_EAGER_CAROUSEL_ITEMS,
    }),
    true
  );

  assert.equal(
    shouldRenderCarouselSlotMedia({
      slotIndex: 4,
      activeSlot: 1,
      totalItems: VIEWER_MAX_EAGER_CAROUSEL_ITEMS + 10,
    }),
    true
  );

  assert.equal(
    shouldRenderCarouselSlotMedia({
      slotIndex: 12,
      activeSlot: 1,
      totalItems: VIEWER_MAX_EAGER_CAROUSEL_ITEMS + 10,
    }),
    false
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildContextualMediaWhatsAppMessage,
  clampContextMenuPosition,
  clampViewerIndex,
  sanitizeContextText,
  shouldStartMiniGalleryIntro,
  slidesToMediaViewerItems,
  supportsMediaConsultation,
} from '../../src/lib/media-viewer';

test('clampViewerIndex wraps cleanly in gallery bounds and handles empty totals', () => {
  assert.equal(clampViewerIndex(0, 0), 0);
  assert.equal(clampViewerIndex(2, 5), 2);
  assert.equal(clampViewerIndex(5, 5), 0);
  assert.equal(clampViewerIndex(-1, 5), 4);
  assert.equal(clampViewerIndex(-1, 5, false), 0);
  assert.equal(clampViewerIndex(10, 5, false), 4);
});

test('clampContextMenuPosition keeps menu inside viewport edges on corners and mobile', () => {
  const normal = clampContextMenuPosition({
    pointerX: 200,
    pointerY: 200,
    menuWidth: 210,
    menuHeight: 100,
    viewportWidth: 1440,
    viewportHeight: 900,
  });
  assert.deepEqual(normal, { left: 206, top: 206 });

  const bottomRightEdge = clampContextMenuPosition({
    pointerX: 1430,
    pointerY: 890,
    menuWidth: 220,
    menuHeight: 110,
    viewportWidth: 1440,
    viewportHeight: 900,
    margin: 10,
    offset: 6,
  });
  assert.ok(bottomRightEdge.left + 220 <= 1430);
  assert.ok(bottomRightEdge.top + 110 <= 890);

  const narrowMobile = clampContextMenuPosition({
    pointerX: 380,
    pointerY: 835,
    menuWidth: 220,
    menuHeight: 110,
    viewportWidth: 390,
    viewportHeight: 844,
    margin: 10,
    offset: 6,
  });
  assert.ok(narrowMobile.left >= 10 && narrowMobile.left + 220 <= 380);
  assert.ok(narrowMobile.top >= 10 && narrowMobile.top + 110 <= 834);
});

test('sanitizeContextText strips nullish string literals cleanly', () => {
  assert.equal(sanitizeContextText('undefined'), '');
  assert.equal(sanitizeContextText('null', 'Fallback'), 'Fallback');
  assert.equal(sanitizeContextText('  Kabinet   Dapur  '), 'Kabinet Dapur');
  assert.equal(sanitizeContextText(undefined, 'Aman'), 'Aman');
});

test('buildContextualMediaWhatsAppMessage generates contextual messages without undefined/null', () => {
  const productMsg = buildContextualMediaWhatsAppMessage(
    {
      sourceKind: 'product',
      itemId: 'PRD-01',
      title: 'Kabinet Dapur Modular',
      category: 'Dapur',
    },
    'Shansus Dzar',
    'Foto terbuka'
  );
  assert.match(productMsg, /Kabinet Dapur Modular/);
  assert.match(productMsg, /Dapur/);
  assert.match(productMsg, /PRD-01/);
  assert.match(productMsg, /Foto terbuka/);
  assert.doesNotMatch(productMsg, /undefined|null/);

  const portfolioMsg = buildContextualMediaWhatsAppMessage({
    sourceKind: 'portfolio',
    title: 'Renovasi Pantry Minimalis',
    category: 'Dapur',
    subtitle: 'Purwakarta · 2025',
  });
  assert.match(portfolioMsg, /Renovasi Pantry Minimalis/);
  assert.match(portfolioMsg, /Purwakarta · 2025/);
  assert.doesNotMatch(portfolioMsg, /undefined|null/);

  const newsMsg = buildContextualMediaWhatsAppMessage({
    sourceKind: 'news',
    title: 'Tips Merawat Kabinet HPL',
    category: 'Edukasi',
  });
  assert.match(newsMsg, /Tips Merawat Kabinet HPL/);
  assert.match(newsMsg, /Edukasi/);
  assert.doesNotMatch(newsMsg, /undefined|null/);

  const materialMsg = buildContextualMediaWhatsAppMessage({
    sourceKind: 'material',
    title: 'Multipleks Meranti 18 mm',
    category: 'Material Utama',
  });
  assert.match(materialMsg, /Multipleks Meranti 18 mm/);
  assert.match(materialMsg, /Material Utama/);
  assert.doesNotMatch(materialMsg, /undefined|null/);

  const sparseMsg = buildContextualMediaWhatsAppMessage({
    sourceKind: 'product',
    title: undefined,
    category: 'null',
  });
  assert.doesNotMatch(sparseMsg, /undefined|null/);
  assert.ok(sparseMsg.length > 20);
});

test('supportsMediaConsultation disables consultation in admin context', () => {
  assert.equal(supportsMediaConsultation('product'), true);
  assert.equal(supportsMediaConsultation('portfolio'), true);
  assert.equal(supportsMediaConsultation('news'), true);
  assert.equal(supportsMediaConsultation('material'), true);
  assert.equal(supportsMediaConsultation('general'), true);
  assert.equal(supportsMediaConsultation('admin'), false);
});

test('shouldStartMiniGalleryIntro triggers once per item when slides > 1 and not 3D', () => {
  const seen = new Set<string>();
  assert.equal(
    shouldStartMiniGalleryIntro({
      slideCount: 1,
      is3dModeOpen: false,
      seenItemKeys: seen,
      itemKey: 'item-1',
    }),
    false
  );
  assert.equal(
    shouldStartMiniGalleryIntro({
      slideCount: 4,
      is3dModeOpen: true,
      seenItemKeys: seen,
      itemKey: 'item-1',
    }),
    false
  );
  assert.equal(
    shouldStartMiniGalleryIntro({
      slideCount: 4,
      is3dModeOpen: false,
      seenItemKeys: seen,
      itemKey: 'item-1',
    }),
    true
  );

  seen.add('item-1');
  assert.equal(
    shouldStartMiniGalleryIntro({
      slideCount: 4,
      is3dModeOpen: false,
      seenItemKeys: seen,
      itemKey: 'item-1',
    }),
    false
  );
  assert.equal(
    shouldStartMiniGalleryIntro({
      slideCount: 3,
      is3dModeOpen: false,
      seenItemKeys: seen,
      itemKey: 'item-2',
    }),
    true
  );
});

test('slidesToMediaViewerItems maps images and videos preserving exact indices', () => {
  const mapped = slidesToMediaViewerItems(
    [
      { id: 'v1', kind: 'video', src: '/hero.webm', poster: '/cover.webp', title: 'Video Demo' },
      { id: 'i1', kind: 'image', src: '/foto-1.webp', title: 'Tampak Depan' },
    ],
    'Kabinet'
  );
  assert.equal(mapped.length, 2);
  assert.equal(mapped[0]?.kind, 'video');
  assert.equal(mapped[0]?.poster, '/cover.webp');
  assert.equal(mapped[1]?.kind, 'image');
  assert.equal(mapped[1]?.src, '/foto-1.webp');
});

test('VisualMediaStage omits expand icon and intro slide text while clicking image enters full view on product & portfolio detail pages', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');

  const stageSource = readFileSync(
    resolve(process.cwd(), 'src/components/ui/visual-media-stage.tsx'),
    'utf8'
  );
  const productStageSource = readFileSync(
    resolve(process.cwd(), 'src/pages/produk/detail/section-visual-stage.tsx'),
    'utf8'
  );
  const portfolioDetailSource = readFileSync(
    resolve(process.cwd(), 'src/pages/portofolio/detail.tsx'),
    'utf8'
  );

  assert.ok(!stageSource.includes('detail-fullscreen-button'), 'Expand fullscreen button must be removed');
  assert.ok(!stageSource.includes('Maximize2'), 'Expand icon import must be removed');
  assert.ok(!stageSource.includes('detail-mini-gallery-hint'), 'Intro hint text above mini gallery must be removed');
  assert.ok(!stageSource.includes('Geser atau pilih galeri'), 'Intro helper text must not be rendered above mini gallery');
  assert.ok(stageSource.includes('detail-mini-gallery-overlay'), 'Mini gallery overlay must remain');
  assert.ok(stageSource.includes('openStageFullView(idx)'), 'Clicking stage image slide must open full view directly');
  assert.ok(productStageSource.includes('<VisualMediaStage'), 'Product detail page must use VisualMediaStage');
  assert.ok(portfolioDetailSource.includes('<VisualMediaStage'), 'Portfolio detail page must use VisualMediaStage');
});


import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  computeTextareaAdaptiveHeight,
  DEFAULT_TEXTAREA_MAX_ROWS,
  DEFAULT_TEXTAREA_MIN_ROWS,
} from '../../../src/lib/textarea-auto-grow.ts';

const ROOT_DIR = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

function collectFiles(dirRel: string, ext: string): string[] {
  const results: string[] = [];
  const absDir = path.join(ROOT_DIR, dirRel);
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const nextRel = path.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(nextRel, ext));
    } else if (entry.isFile() && entry.name.endsWith(ext)) {
      results.push(nextRel);
    }
  }
  return results.sort();
}

test('computeTextareaAdaptiveHeight locks empty textarea to 1 normal line even with wrapping placeholder and grows up to 3 lines max', () => {
  assert.equal(DEFAULT_TEXTAREA_MIN_ROWS, 1);
  assert.equal(DEFAULT_TEXTAREA_MAX_ROWS, 3);

  // Empty textarea with tall scrollHeight caused by wrapped placeholder stays locked to 1 line (44px)
  const emptyWithWrappedPlaceholder = computeTextareaAdaptiveHeight({
    valueLength: 0,
    scrollHeight: 88,
    lineHeight: 22,
    paddingY: 20,
    borderY: 2,
  });
  assert.equal(emptyWithWrappedPlaceholder.minHeight, 44);
  assert.equal(emptyWithWrappedPlaceholder.maxHeight, 88);
  assert.equal(emptyWithWrappedPlaceholder.height, 44);
  assert.equal(emptyWithWrappedPlaceholder.overflowY, 'hidden');

  // Single-line text stays 1 line (44px)
  const oneLine = computeTextareaAdaptiveHeight({
    valueLength: 18,
    scrollHeight: 44,
    lineHeight: 22,
    paddingY: 20,
    borderY: 2,
  });
  assert.equal(oneLine.height, 44);
  assert.equal(oneLine.overflowY, 'hidden');

  // Two-line text expands adaptively (66px)
  const twoLines = computeTextareaAdaptiveHeight({
    valueLength: 42,
    scrollHeight: 66,
    lineHeight: 22,
    paddingY: 20,
    borderY: 2,
  });
  assert.equal(twoLines.height, 66);
  assert.equal(twoLines.overflowY, 'hidden');

  // Three-line text reaches max adaptive height without scroll (88px)
  const threeLines = computeTextareaAdaptiveHeight({
    valueLength: 96,
    scrollHeight: 88,
    lineHeight: 22,
    paddingY: 20,
    borderY: 2,
  });
  assert.equal(threeLines.height, 88);
  assert.equal(threeLines.overflowY, 'hidden');

  // Four or more lines clamp to 3 lines (88px) and activate internal scroll
  const fourPlusLines = computeTextareaAdaptiveHeight({
    valueLength: 180,
    scrollHeight: 132,
    lineHeight: 22,
    paddingY: 20,
    borderY: 2,
  });
  assert.equal(fourPlusLines.height, 88);
  assert.equal(fourPlusLines.overflowY, 'auto');
});

test('all inputs, options, and comboboxes omit hint and secondary description text', () => {
  const formControlsSrc = readProjectFile('src/components/ui/form-controls.tsx');
  assert.doesNotMatch(formControlsSrc, /id=\{`\$\{id\}-hint`\}/);
  assert.doesNotMatch(formControlsSrc, /\{description &&/);

  const selectSrc = readProjectFile('src/components/ui/select.tsx');
  assert.doesNotMatch(selectSrc, /opt\.description/);

  const colorPickerSrc = readProjectFile('src/components/ui/color-option-picker.tsx');
  assert.doesNotMatch(colorPickerSrc, /catatanNuansa/);

  const productPickerSrc = readProjectFile('src/pages/produk/custom/components/product-option-picker.tsx');
  assert.doesNotMatch(productPickerSrc, /product\.kategori/);
  assert.doesNotMatch(productPickerSrc, /selectedProduct\?\.kategori/);

  const dimensionSrc = readProjectFile('src/components/ui/dimension-input.tsx');
  assert.doesNotMatch(dimensionSrc, /Catatan tersimpan:/);
  assert.doesNotMatch(dimensionSrc, /hasNonNumericNote/);

  const wilayahSrc = readProjectFile('src/components/admin/wilayah-address-fields.tsx');
  assert.doesNotMatch(wilayahSrc, /\bhint=/);
  assert.doesNotMatch(wilayahSrc, /Kode Pos \$\{postal\}/);

  const projectFormSrc = readProjectFile('src/pages/admin/proyek/form.tsx');
  assert.doesNotMatch(projectFormSrc, /Per Meter Lari \(m\)/);
});

test('all form inputs use comfortable smaller mobile font size (no text-base on inputs)', () => {
  const inputControlFiles = [
    'src/components/ui/form-controls.tsx',
    'src/components/ui/currency-input.tsx',
    'src/components/ui/dimension-input.tsx',
    'src/components/ui/phone-input.tsx',
    'src/components/ui/image-url-input.tsx',
    'src/components/ui/select.tsx',
    'src/components/ui/date-picker.tsx',
    'src/pages/produk/custom/section-custom-configurator.tsx',
    'src/components/layout/navigasi-header.tsx',
    'src/pages/pencarian/index.tsx',
  ];

  for (const relPath of inputControlFiles) {
    const src = readProjectFile(relPath);
    assert.doesNotMatch(src, /text-base(?:\s+md:text-(?:sm|xs))?/, `${relPath} still uses text-base on input`);
  }

  const adminShellSrc = readProjectFile('src/pages/admin/admin-shell.tsx');
  assert.match(adminShellSrc, /data-testid="admin-header-search-input"[\s\S]*text-\[13px\] md:text-sm/);

  const projectFormSrc = readProjectFile('src/pages/admin/proyek/form.tsx');
  assert.match(projectFormSrc, /POPUP_TRIGGER_CLASS\s*=\s*['"][^'"]*text-\[13px\] md:text-sm/);
  assert.doesNotMatch(projectFormSrc, /text-base md:text-sm/);
});

test('long-text Textarea inputs keep scroll indicator flush inside right edge, omit corner resizer icon, and clamp to 1..3 rows', () => {
  const scrollIndicatorSrc = readProjectFile('src/components/ui/textarea-scroll-indicator.tsx');
  assert.match(scrollIndicatorSrc, /rightInsetClass = 'right-\[1px\]'/);
  assert.match(scrollIndicatorSrc, /flex justify-end/);

  const formControlsSrc = readProjectFile('src/components/ui/form-controls.tsx');
  assert.match(formControlsSrc, /rightInsetClass="right-\[1px\]"/);
  assert.match(formControlsSrc, /resize-none/);
  assert.doesNotMatch(formControlsSrc, /resize-y/);

  const indexCssSrc = readProjectFile('src/index.css');
  assert.match(indexCssSrc, /textarea\s*\{\s*resize:\s*none;\s*\}/);
  assert.match(indexCssSrc, /textarea::-webkit-scrollbar-resizer\s*\{\s*display:\s*none;/);
  assert.doesNotMatch(indexCssSrc, /linear-gradient\([\s\S]*?-45deg/);

  const allTsxFiles = collectFiles('src', '.tsx');
  for (const relPath of allTsxFiles) {
    if (relPath === 'src/components/ui/form-controls.tsx') continue;
    const src = readProjectFile(relPath);
    assert.doesNotMatch(src, /\brows=\{[2-9]|\brows:\s*[2-9]/, `${relPath} specifies rows >= 2`);
    assert.doesNotMatch(src, /\bautoGrowMaxRows=\{([4-9]|\d{2,})/, `${relPath} sets autoGrowMaxRows > 3`);
    assert.doesNotMatch(src, /<Textarea[\s\S]*?min-h-\[/, `${relPath} forces tall min-h on Textarea`);
  }
});

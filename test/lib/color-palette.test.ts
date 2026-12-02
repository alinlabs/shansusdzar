import assert from 'node:assert/strict';
import test from 'node:test';
import { filterColorOptions } from '../../src/lib/color-palette.ts';
import { loadSqlSeedFixtures } from '../helpers/sql-test-fixtures';

test('filterColorOptions mengembalikan semua warna saat query kosong atau spasi', async () => {
  const { colorPalette } = await loadSqlSeedFixtures();
  assert.ok(colorPalette.length > 0);
  assert.equal(filterColorOptions(colorPalette, '').length, colorPalette.length);
  assert.equal(filterColorOptions(colorPalette, '   ').length, colorPalette.length);
});

test('filterColorOptions mencocokkan nama warna tanpa memperhatikan kapitalisasi', async () => {
  const { colorPalette } = await loadSqlSeedFixtures();
  const result = filterColorOptions(colorPalette, 'walnut');
  assert.equal(result.length, 1);
  assert.equal(result[0]?.id, 'walnut-tua');
});

test('filterColorOptions mencocokkan catatan nuansa dan beberapa kata kunci sekaligus', async () => {
  const { colorPalette } = await loadSqlSeedFixtures();
  const result = filterColorOptions(colorPalette, 'kayu hangat');
  assert.equal(result.length, 1);
  assert.equal(result[0]?.id, 'kayu-muda');
});

test('filterColorOptions mengembalikan array kosong jika tidak ada warna yang cocok', async () => {
  const { colorPalette } = await loadSqlSeedFixtures();
  const result = filterColorOptions(colorPalette, 'merah neon');
  assert.deepEqual(result, []);
});

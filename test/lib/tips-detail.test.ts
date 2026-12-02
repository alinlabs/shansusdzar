import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTipsDetailEntry } from '../../src/lib/tips-detail';
import { loadSqlSeedFixtures } from '../helpers/sql-test-fixtures';

test('resolveTipsDetailEntry resolves material and finishing IDs cleanly and returns relatedMaterials', async () => {
  const { materials } = await loadSqlSeedFixtures();
  const matDetail = resolveTipsDetailEntry('mat-pvc', materials);
  assert.ok(matDetail);
  assert.equal(matDetail.item.nama, 'PVC Board');
  assert.equal(matDetail.relatedMaterials.some((m) => m.id === 'mat-pvc'), false);
  assert.equal(matDetail.relatedMaterials.length, materials.length - 1);

  const finishDetail = resolveTipsDetailEntry('fin-hpl', materials);
  assert.ok(finishDetail);
  assert.equal(finishDetail.item.kategori, 'finishing');

  assert.equal(resolveTipsDetailEntry('tip-kitchen-area-basah', materials), null);
  assert.equal(resolveTipsDetailEntry('tidak-ada', materials), null);
  assert.equal(resolveTipsDetailEntry(undefined, materials), null);
});

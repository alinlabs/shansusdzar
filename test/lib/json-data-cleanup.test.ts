import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT_DIR = process.cwd();
const DATA_DIR = path.join(ROOT_DIR, 'src/data');
const SRC_DIR = path.join(ROOT_DIR, 'src');

const TS_FILE_REGEX = /\.(ts|tsx)$/;

function collectTsFiles(dirPath: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const abs = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(abs));
    } else if (entry.isFile() && TS_FILE_REGEX.test(entry.name)) {
      results.push(abs);
    }
  }
  return results;
}

test('hidden SEO and Marketing JSON seed files have been removed, sql-migration indexes remaining seeds, and runtime app code has zero static JSON imports or fetches', () => {
  const removedFiles = [
    'pengaturan-seo.json',
    'kontak-marketing.json',
    'daftar-kampanye-marketing.json',
    'riwayat-kampanye-marketing.json',
    'referensi-marketing.json',
    'rencana-konten-sosmed.json',
    'referensi-konten-sosmed.json',
  ];

  for (const fileName of removedFiles) {
    assert.equal(
      fs.existsSync(path.join(DATA_DIR, fileName)),
      false,
      `${fileName} should remain removed from src/data`
    );
  }

  const remainingJsonFiles = fs
    .readdirSync(DATA_DIR)
    .filter((name) => name.endsWith('.json'))
    .sort();
  assert.ok(remainingJsonFiles.length > 0);

  const migrationPath = path.resolve(SRC_DIR, 'lib/sql-migration.ts');
  const migrationContent = fs.readFileSync(migrationPath, 'utf8');

  for (const fileName of remainingJsonFiles) {
    assert.ok(
      migrationContent.includes(`data/${fileName}`),
      `src/data/${fileName} should be referenced in src/lib/sql-migration.ts for offline SQL generation`
    );
  }

  for (const filePath of collectTsFiles(SRC_DIR)) {
    const resolved = path.resolve(filePath);
    if (resolved === migrationPath) continue;
    const content = fs.readFileSync(resolved, 'utf8');
    const rel = path.relative(ROOT_DIR, resolved);
    assert.equal(
      /from\s+['"][^'"]*data\/[^'"]+\.json['"]/.test(content),
      false,
      `${rel} must not statically import src/data/*.json at runtime`
    );
    assert.equal(
      /fetch\s*\([^)]*\/data\/[^)]+\.json/.test(content),
      false,
      `${rel} must not fetch static *.json at runtime`
    );
    assert.equal(
      content.includes('sql-migration'),
      false,
      `${rel} must not bundle offline sql-migration into runtime code`
    );
  }
});

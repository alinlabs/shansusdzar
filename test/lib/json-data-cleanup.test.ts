import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT_DIR = process.cwd();
const DATA_DIR = path.join(ROOT_DIR, 'src/data');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const SQL_DIR = path.join(ROOT_DIR, 'cloudflare/sql');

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

test('all static JSON seed files have been migrated to cloudflare/schema.sql + seed.sql, and runtime app code has zero JSON seed imports or fetches', () => {
  const remainingJsonFiles = fs.existsSync(DATA_DIR)
    ? fs.readdirSync(DATA_DIR).filter((name) => name.endsWith('.json'))
    : [];
  assert.deepEqual(
    remainingJsonFiles,
    [],
    'src/data/*.json seed files must remain removed after full SQL D1 migration'
  );

  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'cloudflare/schema.sql')), true);
  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'cloudflare/seed.sql')), true);
  const sqlModules = fs.readdirSync(SQL_DIR).filter((name) => name.endsWith('.sql'));
  assert.equal(sqlModules.length, 16);

  const migrationPath = path.resolve(SRC_DIR, 'lib/sql-migration.ts');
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

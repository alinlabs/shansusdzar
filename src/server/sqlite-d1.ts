import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

export interface D1RunMeta {
  changes: number;
  last_row_id: number;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: D1RunMeta;
}

export interface D1PreparedStatement {
  bind: (...params: unknown[]) => D1PreparedStatement;
  first: <T = Record<string, unknown>>(columnName?: string) => Promise<T | null>;
  all: <T = Record<string, unknown>>() => Promise<D1Result<T>>;
  run: () => Promise<D1Result<never>>;
  __executeRaw: () => { isSelect: boolean; result: D1Result<Record<string, unknown>> };
}

export interface D1DatabaseAdapter {
  prepare: (sql: string) => D1PreparedStatement;
  batch: (statements: ReadonlyArray<D1PreparedStatement>) => Promise<D1Result<Record<string, unknown>>[]>;
  exec: (sql: string) => Promise<{ count: number; duration: number }>;
  close: () => void;
}

function normalizeSqlParam(value: unknown): SQLInputValue {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' || typeof value === 'bigint' || value instanceof Uint8Array) {
    return value;
  }
  return JSON.stringify(value);
}

function isRowReturningSql(sql: string): boolean {
  const clean = sql
    .replace(/^\s*(?:--[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*/g, '')
    .trimStart()
    .toUpperCase();
  return (
    clean.startsWith('SELECT') ||
    clean.startsWith('PRAGMA') ||
    clean.startsWith('WITH') ||
    /\bRETURNING\b/i.test(clean)
  );
}

function makePreparedStatement(
  db: DatabaseSync,
  sql: string,
  boundParams: SQLInputValue[] = []
): D1PreparedStatement {
  const executeRaw = (): { isSelect: boolean; result: D1Result<Record<string, unknown>> } => {
    const stmt = db.prepare(sql);
    if (isRowReturningSql(sql)) {
      const rows = stmt.all(...boundParams) as Record<string, unknown>[];
      return {
        isSelect: true,
        result: {
          results: rows,
          success: true,
          meta: { changes: 0, last_row_id: 0 },
        },
      };
    }

    const info = stmt.run(...boundParams);
    return {
      isSelect: false,
      result: {
        results: [],
        success: true,
        meta: {
          changes: Number(info.changes ?? 0),
          last_row_id: Number(info.lastInsertRowid ?? 0),
        },
      },
    };
  };

  return {
    bind(...params: unknown[]) {
      return makePreparedStatement(
        db,
        sql,
        params.map((item) => normalizeSqlParam(item))
      );
    },
    async first<T = Record<string, unknown>>(columnName?: string): Promise<T | null> {
      const stmt = db.prepare(sql);
      const row = (stmt.get(...boundParams) as Record<string, unknown> | undefined) ?? null;
      if (!row) return null;
      if (columnName) {
        return ((row[columnName] ?? null) as T | null);
      }
      return row as T;
    },
    async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
      return executeRaw().result as D1Result<T>;
    },
    async run(): Promise<D1Result<never>> {
      return executeRaw().result as D1Result<never>;
    },
    __executeRaw: executeRaw,
  };
}

export function resolveDevAuthSecret(secretOverride?: string): string {
  const explicit = String(secretOverride ?? process.env.AUTH_SECRET ?? '').trim();
  if (explicit.length >= 16) {
    return explicit;
  }

  const secretPath = path.resolve(process.cwd(), '.data/.auth-secret');
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) {
        return existing;
      }
    }
  } catch {
    // Regenerate runtime secret below when file cannot be read.
  }

  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.mkdirSync(path.dirname(secretPath), { recursive: true });
    fs.writeFileSync(secretPath, `${generated}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Keep generated ephemeral secret in memory if filesystem is read-only.
  }
  return generated;
}

export function createSqliteD1Database(options?: {
  sqlitePath?: string;
  schemaPath?: string;
  seedPath?: string;
}): D1DatabaseAdapter {
  const targetPath =
    options?.sqlitePath ?? path.resolve(process.cwd(), '.data/shansusdzar.sqlite');
  const isMemory = targetPath === ':memory:' || targetPath.startsWith('file::memory:');

  if (!isMemory) {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  if (!isMemory) {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
  }
  db.exec('PRAGMA foreign_keys = ON;');

  const existingProfileTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'profil_usaha' LIMIT 1")
    .get() as { name?: string } | undefined;

  if (!existingProfileTable?.name) {
    const schemaPath = options?.schemaPath ?? path.resolve(process.cwd(), 'cloudflare/schema.sql');
    const seedPath = options?.seedPath ?? path.resolve(process.cwd(), 'cloudflare/seed.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    const seedSql = fs.readFileSync(seedPath, 'utf8');

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(schemaSql);
      db.exec(seedSql);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  return {
    prepare(sql: string) {
      return makePreparedStatement(db, sql);
    },
    async batch(statements: ReadonlyArray<D1PreparedStatement>) {
      const results: D1Result<Record<string, unknown>>[] = [];
      db.exec('BEGIN IMMEDIATE;');
      try {
        for (const stmt of statements) {
          results.push(stmt.__executeRaw().result);
        }
        db.exec('COMMIT;');
        return results;
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    },
    async exec(sql: string) {
      const startedAt = Date.now();
      db.exec(sql);
      return {
        count: 1,
        duration: Date.now() - startedAt,
      };
    },
    close() {
      db.close();
    },
  };
}

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SqlDatabase, SqlRow, SqlValue } from '../store/sql-store';

/** Node'un yerleşik SQLite'ı: derlenecek yerel bağımlılık yok. */
export function openDatabase(path: string): SqlDatabase & { close(): void } {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
  const cache = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  const prepare = (sql: string) => {
    let statement = cache.get(sql);
    if (!statement) {
      statement = db.prepare(sql);
      cache.set(sql, statement);
    }
    return statement;
  };
  let depth = 0;
  return {
    all: (sql: string, ...params: SqlValue[]) => prepare(sql).all(...params) as SqlRow[],
    run: (sql: string, ...params: SqlValue[]) => {
      prepare(sql).run(...params);
    },
    transaction<T>(fn: () => T): T {
      // İç içe çağrılar en dıştaki işleme katılır.
      if (depth > 0) return fn();
      depth++;
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      } finally {
        depth--;
      }
    },
    close: () => db.close(),
  };
}

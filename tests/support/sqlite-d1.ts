/**
 * Test harness re-export.
 *
 * The adapter itself lives in packages/sqlite/src/sqlite-db.ts because it is
 * production code (it also backs `next dev`). Tests import it from here so the
 * historical name keeps working, and so migration directories can be resolved
 * relative to this known location.
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SqliteDb as BaseSqliteDb } from '../../packages/sqlite/src/sqlite-db.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export class SqliteD1 extends BaseSqliteDb {
  /** A fresh in-memory database with every real migration applied. */
  static migrated(directory = join(root, 'migrations')): SqliteD1 {
    const instance = new SqliteD1();
    BaseSqliteDb.migratedInto(instance, directory);
    return instance;
  }
}

export { BaseSqliteDb as SqliteDb };

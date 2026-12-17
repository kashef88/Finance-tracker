/**
 * Stand-in for expo-sqlite in tests: the same async API the app uses, backed by
 * Node's built-in SQLite, so service code runs real SQL against an in-memory DB.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite');

type Params = unknown[] | Record<string, unknown> | undefined;

function bind(args: unknown[]): unknown[] {
  if (args.length === 1 && Array.isArray(args[0])) return args[0].map(clean);
  return args.map(clean);
}
// node:sqlite rejects booleans and undefined; expo-sqlite stores them as 1/0 and NULL.
function clean(v: unknown): unknown {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === undefined) return null;
  return v;
}
function plain<T>(row: T): T {
  return row == null ? row : ({ ...(row as object) } as T);
}

export class TestDatabase {
  private db: any;
  constructor(public databasePath: string) {
    this.db = new DatabaseSync(':memory:');
  }
  async execAsync(sql: string): Promise<void> {
    this.db.exec(sql);
  }
  async runAsync(sql: string, ...args: unknown[]): Promise<{ lastInsertRowId: number; changes: number }> {
    const r = this.db.prepare(sql).run(...bind(args));
    return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }
  async getFirstAsync<T>(sql: string, ...args: unknown[]): Promise<T | null> {
    return plain((this.db.prepare(sql).get(...bind(args)) as T) ?? null);
  }
  async getAllAsync<T>(sql: string, ...args: unknown[]): Promise<T[]> {
    return (this.db.prepare(sql).all(...bind(args)) as T[]).map(plain);
  }
  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    this.db.exec('BEGIN');
    try {
      await task();
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  async closeAsync(): Promise<void> {
    this.db.close();
  }
}

export async function openDatabaseAsync(name: string): Promise<TestDatabase> {
  return new TestDatabase(name);
}

export async function deleteDatabaseAsync(_name: string): Promise<void> {}

export type SQLiteDatabase = TestDatabase;
export type { Params };

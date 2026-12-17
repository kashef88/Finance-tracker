/* eslint-disable @typescript-eslint/no-require-imports */
import { restoreClock, setToday } from '@/test-utils/clock';

// Small in-memory stand-in for expo-file-system's File / Directory / Paths.
jest.mock('expo-file-system', () => {
  const files = new Map<string, string>();
  const dirs = new Set<string>();
  const join = (...parts: (string | { uri: string })[]) =>
    parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/').replace(/\/+/g, '/');
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(...parts);
    }
    get exists() {
      return dirs.has(this.uri);
    }
    get name() {
      return this.uri.split('/').pop()!;
    }
    create() {
      dirs.add(this.uri);
    }
    list() {
      return [...files.keys()]
        .filter((k) => k.slice(0, k.lastIndexOf('/')) === this.uri)
        .map((k) => new File(k));
    }
    createFile(name: string) {
      const f = new File(this, name);
      f.create();
      return f;
    }
  }
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(...parts);
    }
    get name() {
      return this.uri.split('/').pop()!;
    }
    get size() {
      return (files.get(this.uri) ?? '').length;
    }
    create() {
      files.set(this.uri, '');
    }
    async write(text: string) {
      files.set(this.uri, text);
    }
    async text() {
      return files.get(this.uri) ?? '';
    }
    delete() {
      files.delete(this.uri);
    }
  }
  return { Directory, File, Paths: { document: new Directory('doc'), cache: new Directory('cache') }, __files: files };
});

describe('backup schedule helpers', () => {
  const { isBackupDue, backupsToDelete, backupFileName, backupDateFromName } =
    require('@/src/services/autoBackup') as typeof import('@/src/services/autoBackup');

  test('daily: due on a new calendar day, not again the same day', () => {
    const now = new Date(2026, 11, 17, 9, 0);
    expect(isBackupDue(null, 'daily', now)).toBe(true);
    expect(isBackupDue(new Date(2026, 11, 17, 0, 5).toISOString(), 'daily', now)).toBe(false);
    expect(isBackupDue(new Date(2026, 11, 16, 23, 55).toISOString(), 'daily', now)).toBe(true);
  });

  test('weekly: due after about 7 days', () => {
    const now = new Date(2026, 11, 17, 9, 0);
    expect(isBackupDue(new Date(2026, 11, 12, 9, 0).toISOString(), 'weekly', now)).toBe(false);
    expect(isBackupDue(new Date(2026, 11, 10, 9, 30).toISOString(), 'weekly', now)).toBe(true);
  });

  test('a broken or future last date makes a backup due', () => {
    const now = new Date(2026, 11, 17, 9, 0);
    expect(isBackupDue('nonsense', 'daily', now)).toBe(true);
    expect(isBackupDue(new Date(2027, 0, 1).toISOString(), 'weekly', now)).toBe(true);
  });

  test('file names carry the time and sort oldest first', () => {
    const name = backupFileName(new Date(2026, 11, 17, 9, 5, 7));
    expect(name).toBe('finance_2026-12-17_090507.vault.json');
    expect(new Date(backupDateFromName(name)!).getHours()).toBe(9);
    expect(backupDateFromName('notes.txt')).toBeNull();
  });

  test('keeps the newest N and never touches other files', () => {
    const names = ['b.txt', ...Array.from({ length: 12 }, (_, i) => `finance_2026-12-${String(i + 1).padStart(2, '0')}_080000.vault.json`)];
    const doomed = backupsToDelete(names, 10);
    expect(doomed).toEqual(['finance_2026-12-01_080000.vault.json', 'finance_2026-12-02_080000.vault.json']);
    expect(backupsToDelete(names.slice(0, 5), 10)).toEqual([]);
  });
});

describe('automatic backup run', () => {
  let ab: typeof import('@/src/services/autoBackup');
  let finance: typeof import('@/src/services/financeService');

  beforeEach(async () => {
    setToday('2026-12-17T09:00:00');
    jest.resetModules();
    ab = require('@/src/services/autoBackup');
    finance = require('@/src/services/financeService');
    await require('@/src/db/database').getDatabase();
  });
  afterEach(restoreClock);

  test('off by default, and cannot be turned on without a password', async () => {
    expect(await ab.runAutoBackup()).toBe('off');
    await expect(ab.setAutoBackupEnabled(true)).rejects.toThrow(/password/);
    await expect(ab.setAutoBackupPassword('123')).rejects.toThrow(/6 characters/);
  });

  test('backs up once a day, locked, and restores what was saved', async () => {
    const bank = await finance.createDebitAccount({
      name: 'Main', bank_name: 'NBE', account_type: 'checking', currency_code: 'EGP', initial_balance: 1000,
    });
    await ab.setAutoBackupPassword('correct horse');
    await ab.setAutoBackupEnabled(true);

    expect(await ab.runAutoBackup()).toBe('done');
    expect(await ab.runAutoBackup()).toBe('not_due'); // same day
    const [saved] = await ab.listAutoBackups();
    expect(saved.name).toBe('finance_2026-12-17_090000.vault.json');
    const raw = await new (require('expo-file-system').File)(saved.uri).text();
    expect(raw).toContain('"vault_encrypted": true');
    expect(raw).not.toContain('Main');

    // Data changes after the backup, then the backup is restored.
    await finance.recordTransaction({
      title: 'Oops', type: 'expense', amount: 400, currency_code: 'EGP', category: 'Other',
      from_account_type: 'debit', from_account_id: bank,
    });
    await ab.restoreAutoBackup(saved.uri);
    expect((await finance.getDebitAccounts())[0].current_balance).toBe(1000);
    expect(await finance.getAllTransactions()).toHaveLength(0);

    const cfg = await ab.getAutoBackupConfig();
    expect(cfg.lastError).toBeNull();
  });

  test('next day makes a new one; only the newest 10 are kept', async () => {
    await ab.setAutoBackupPassword('correct horse');
    await ab.setAutoBackupEnabled(true);
    for (let day = 1; day <= 12; day++) {
      setToday(`2027-01-${String(day).padStart(2, '0')}T08:00:00`);
      expect(await ab.runAutoBackup()).toBe('done');
    }
    const list = await ab.listAutoBackups();
    expect(list).toHaveLength(10);
    expect(list[0].name).toBe('finance_2027-01-12_080000.vault.json'); // newest first
    expect(list[9].name).toBe('finance_2027-01-03_080000.vault.json');
  });

  test('"Back up now" works even when not due', async () => {
    await ab.setAutoBackupPassword('correct horse');
    await ab.setAutoBackupEnabled(true);
    await ab.runAutoBackup();
    setToday('2026-12-17T09:00:01');
    expect(await ab.runAutoBackup({ force: true })).toBe('done');
    expect(await ab.listAutoBackups()).toHaveLength(2);
  });
});

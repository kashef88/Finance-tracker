/**
 * Automatic backups: a password-locked copy of the active space, saved inside
 * the app on a schedule, with the oldest copies removed. The app's own storage
 * is included in iCloud and Google phone backups. On Android a copy can also
 * go to a folder the person picks, which survives uninstalling the app.
 */
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Directory, File, Paths } from 'expo-file-system';
import { getActiveVaultProfile, getDatabase } from '@/src/db/database';
import { encryptBackup } from '@/src/services/backupCrypto';
import { saveAndShareText } from '@/src/services/csvExport';
import { createFullBackupJSON, restoreFromBackupJSON } from '@/src/services/systemService';
import { nowISO } from '@/src/utils/format';
import { t } from '@/src/i18n';

export type BackupFrequency = 'daily' | 'weekly';

export type AutoBackupConfig = {
  enabled: boolean;
  frequency: BackupFrequency;
  /** Android only: extra copy goes here (a folder the person chose). */
  folderUri: string | null;
  lastAt: string | null;
  lastError: string | null;
};

export type AutoBackupFile = { name: string; uri: string; createdAt: string; size: number };

export type AutoBackupResult = 'done' | 'not_due' | 'off' | 'unsupported' | 'failed';

/** How many automatic copies are kept per space. */
export const KEEP_BACKUPS = 10;
const PASSWORD_KEY = 'auto_backup_password_v1';
const NAME_RE = /^finance_(\d{4}-\d{2}-\d{2})_(\d{2})(\d{2})(\d{2})\.vault\.json$/;

export const autoBackupSupported = Platform.OS !== 'web';

/* ----------------------------- pure helpers ----------------------------- */

function localYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Daily: once per calendar day. Weekly: once 7 days have passed. */
export function isBackupDue(lastAt: string | null, frequency: BackupFrequency, now: Date = new Date()): boolean {
  if (!lastAt) return true;
  const last = new Date(lastAt);
  if (Number.isNaN(last.getTime()) || last > now) return true;
  if (frequency === 'daily') return localYMD(last) !== localYMD(now);
  return now.getTime() - last.getTime() >= 7 * 24 * 60 * 60 * 1000 - 60 * 60 * 1000; // an hour of slack
}

/** "finance_2026-12-17_101500.vault.json" for that local time. */
export function backupFileName(now: Date = new Date()): string {
  const hms = [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, '0')).join('');
  return `finance_${localYMD(now)}_${hms}.vault.json`;
}

/** When a backup file was made, from its name; null for files that aren't ours. */
export function backupDateFromName(name: string): string | null {
  const m = NAME_RE.exec(name);
  if (!m) return null;
  const [y, mo, d] = m[1].split('-').map(Number);
  return new Date(y, mo - 1, d, Number(m[2]), Number(m[3]), Number(m[4])).toISOString();
}

/** Our backup files beyond the newest `keep`, oldest first. Other files are never touched. */
export function backupsToDelete(names: string[], keep = KEEP_BACKUPS): string[] {
  const ours = names.filter((n) => NAME_RE.test(n)).sort(); // names sort by time
  return ours.slice(0, Math.max(0, ours.length - keep));
}

/* ------------------------------- settings ------------------------------- */

async function readSetting(key: string): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?;', [key]);
  return row?.value ?? null;
}

async function writeSetting(key: string, value: string | null): Promise<void> {
  const db = await getDatabase();
  if (value === null) {
    await db.runAsync('DELETE FROM app_settings WHERE key = ?;', [key]);
  } else {
    await db.runAsync(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [key, value, nowISO()]
    );
  }
}

export async function getAutoBackupConfig(): Promise<AutoBackupConfig> {
  const [enabled, frequency, folderUri, lastAt, lastError] = await Promise.all([
    readSetting('auto_backup_enabled'),
    readSetting('auto_backup_frequency'),
    readSetting('auto_backup_folder_uri'),
    readSetting('auto_backup_last_at'),
    readSetting('auto_backup_last_error'),
  ]);
  return {
    enabled: enabled === 'true',
    frequency: frequency === 'weekly' ? 'weekly' : 'daily',
    folderUri: folderUri || null,
    lastAt: lastAt || null,
    lastError: lastError || null,
  };
}

export async function setAutoBackupEnabled(enabled: boolean): Promise<void> {
  if (enabled && !(await hasAutoBackupPassword())) throw new Error(t('Set a backup password first.'));
  await writeSetting('auto_backup_enabled', enabled ? 'true' : 'false');
}

export async function setAutoBackupFrequency(frequency: BackupFrequency): Promise<void> {
  await writeSetting('auto_backup_frequency', frequency);
}

/* ------------------------------- password ------------------------------- */

// Kept in the phone's keychain / keystore so backups can run without asking.
export async function hasAutoBackupPassword(): Promise<boolean> {
  if (!autoBackupSupported) return false;
  return Boolean(await SecureStore.getItemAsync(PASSWORD_KEY));
}

export async function setAutoBackupPassword(password: string): Promise<void> {
  const pw = password.trim();
  if (pw.length < 6) throw new Error(t('Use at least 6 characters.'));
  await SecureStore.setItemAsync(PASSWORD_KEY, pw);
}

async function getPassword(): Promise<string | null> {
  return SecureStore.getItemAsync(PASSWORD_KEY);
}

/* -------------------------------- files --------------------------------- */

async function backupDir(): Promise<Directory> {
  const vault = await getActiveVaultProfile();
  const dir = new Directory(Paths.document, 'backups', vault.id);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export async function listAutoBackups(): Promise<AutoBackupFile[]> {
  if (!autoBackupSupported) return [];
  const dir = await backupDir();
  return dir
    .list()
    .filter((f): f is File => f instanceof File && NAME_RE.test(f.name))
    .map((f) => ({ name: f.name, uri: f.uri, createdAt: backupDateFromName(f.name)!, size: f.size ?? 0 }))
    .sort((a, b) => (a.name < b.name ? 1 : -1));
}

function prune(dir: Directory) {
  const files = dir.list().filter((f): f is File => f instanceof File);
  const doomed = new Set(backupsToDelete(files.map((f) => f.name)));
  for (const f of files) if (doomed.has(f.name)) f.delete();
}

/** Android: lets the person choose a folder for an extra copy of each backup. */
export async function pickAutoBackupFolder(): Promise<string | null> {
  if (Platform.OS !== 'android') return null;
  const dir = await Directory.pickDirectoryAsync();
  await writeSetting('auto_backup_folder_uri', dir.uri);
  return dir.uri;
}

export async function clearAutoBackupFolder(): Promise<void> {
  await writeSetting('auto_backup_folder_uri', null);
}

/* --------------------------------- run ---------------------------------- */

let running: Promise<AutoBackupResult> | null = null;

/**
 * Makes a backup if automatic backups are on and one is due (or `force`).
 * Never throws: problems are saved and shown in Settings.
 */
export function runAutoBackup(opts: { force?: boolean } = {}): Promise<AutoBackupResult> {
  if (!running) running = doRun(opts).finally(() => (running = null));
  return running;
}

async function doRun({ force }: { force?: boolean }): Promise<AutoBackupResult> {
  if (!autoBackupSupported) return 'unsupported';
  try {
    const config = await getAutoBackupConfig();
    if (!config.enabled && !force) return 'off';
    if (!force && !isBackupDue(config.lastAt, config.frequency)) return 'not_due';
    const password = await getPassword();
    if (!password) throw new Error(t('Set a backup password first.'));

    const locked = await encryptBackup(await createFullBackupJSON(), password);
    const name = backupFileName();
    const dir = await backupDir();
    const file = new File(dir, name);
    file.create({ overwrite: true });
    await file.write(locked);
    prune(dir);

    let warning: string | null = null;
    if (config.folderUri) {
      try {
        const folder = new Directory(config.folderUri);
        const copy = folder.createFile(name, 'application/json');
        await copy.write(locked);
        prune(folder);
      } catch {
        warning = t('Saved in the app, but the copy to your chosen folder failed. Pick the folder again.');
      }
    }

    await writeSetting('auto_backup_last_at', nowISO());
    await writeSetting('auto_backup_last_error', warning);
    return 'done';
  } catch (e: any) {
    await writeSetting('auto_backup_last_error', e?.message || t('Could not save the backup.')).catch(() => {});
    return 'failed';
  }
}

/** Replaces this space's data with an automatic backup. */
export async function restoreAutoBackup(uri: string): Promise<void> {
  const password = await getPassword();
  if (!password) throw new Error(t('Set a backup password first.'));
  await restoreFromBackupJSON(await new File(uri).text(), password);
}

/** Opens the share sheet so a copy can be saved somewhere else (iCloud Drive, Drive, email). */
export async function shareAutoBackup(item: AutoBackupFile): Promise<void> {
  await saveAndShareText(item.name, await new File(item.uri).text(), 'application/json', t('Save Finance Tracker backup'));
}

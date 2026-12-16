/**
 * Password protection for backup files.
 *
 * Format v2 (current): AES-256-GCM with a key derived from the backup password
 * by scrypt. GCM authenticates the data, so a wrong password or a tampered file
 * is rejected instead of producing garbage.
 *
 * Format v1 (legacy, read-only): the app's original XOR scheme. It is kept only
 * so backups made before v2 can still be restored; nothing is written in it.
 */
import { gcm } from '@noble/ciphers/aes.js';
import { bytesToHex, bytesToUtf8, hexToBytes, utf8ToBytes } from '@noble/ciphers/utils.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { getRandomBytes } from 'expo-crypto';
import { t } from '@/src/i18n';

const KDF = { N: 2 ** 15, r: 8, p: 1, dkLen: 32 };
// Refuse files asking for absurd work, which could freeze the app.
const MAX_N = 2 ** 20;
const SALT_BYTES = 16;
const NONCE_BYTES = 12;

export class WrongPassphraseError extends Error {
  constructor() {
    super(t('That backup password is not right, or the file was changed.'));
    this.name = 'WrongPassphraseError';
  }
}

type EnvelopeV2 = {
  vault_encrypted: true;
  format_version: 2;
  cipher_alg: 'AES-256-GCM';
  kdf: 'scrypt';
  kdf_params: { N: number; r: number; p: number };
  salt: string;
  nonce: string;
  ciphertext: string;
  exported_at: string;
};

async function deriveKey(passphrase: string, salt: Uint8Array, params: { N: number; r: number; p: number }) {
  return scryptAsync(utf8ToBytes(passphrase), salt, { ...params, dkLen: 32 });
}

export function isEncryptedBackup(raw: string): boolean {
  try {
    return Boolean(JSON.parse(raw)?.vault_encrypted);
  } catch {
    return false;
  }
}

/** Encrypts backup JSON with the password. Returns the file contents. */
export async function encryptBackup(plainJson: string, passphrase: string): Promise<string> {
  if (!passphrase) throw new Error(t('Enter a backup password.'));
  const salt = getRandomBytes(SALT_BYTES);
  const nonce = getRandomBytes(NONCE_BYTES);
  const key = await deriveKey(passphrase, salt, KDF);
  const ciphertext = gcm(key, nonce).encrypt(utf8ToBytes(plainJson));

  const envelope: EnvelopeV2 = {
    vault_encrypted: true,
    format_version: 2,
    cipher_alg: 'AES-256-GCM',
    kdf: 'scrypt',
    kdf_params: { N: KDF.N, r: KDF.r, p: KDF.p },
    salt: bytesToHex(salt),
    nonce: bytesToHex(nonce),
    ciphertext: bytesToHex(ciphertext),
    exported_at: new Date().toISOString(),
  };
  return JSON.stringify(envelope, null, 2);
}

/** Decrypts a password-protected backup (v2 or legacy v1) back to backup JSON. */
export async function decryptBackup(raw: string, passphrase: string): Promise<string> {
  const env = JSON.parse(raw);
  if (!env?.vault_encrypted) return raw;
  if (!passphrase) throw new Error(t('This backup is locked. Enter its backup password.'));

  if (env.format_version === 2) {
    const { N, r, p } = env.kdf_params ?? {};
    if (
      env.cipher_alg !== 'AES-256-GCM' ||
      env.kdf !== 'scrypt' ||
      ![N, r, p].every(Number.isInteger) ||
      N < 2 ||
      N > MAX_N ||
      (N & (N - 1)) !== 0 ||
      r < 1 ||
      r > 32 ||
      p < 1 ||
      p > 16
    ) {
      throw new Error(t('This backup file is damaged or from a newer version of the app.'));
    }
    const key = await deriveKey(passphrase, hexToBytes(env.salt), { N, r, p });
    try {
      return bytesToUtf8(gcm(key, hexToBytes(env.nonce)).decrypt(hexToBytes(env.ciphertext)));
    } catch {
      throw new WrongPassphraseError();
    }
  }

  if (typeof env.ciphertext === 'string') return decryptLegacyV1(env.ciphertext, passphrase);
  throw new Error(t('This backup file is damaged or from a newer version of the app.'));
}

/** Original scheme, for restoring old backups only. Do not use for new files. */
function decryptLegacyV1(hex: string, passphrase: string): string {
  const key = passphrase.trim();
  let rolling = 0x5a;
  for (let i = 0; i < key.length; i++) {
    rolling = (rolling ^ (key.charCodeAt(i) * (i + 17))) & 0xff;
  }
  const chars: string[] = [];
  for (let i = 0; i < hex.length; i += 2) {
    const byteIndex = i / 2;
    const encByte = parseInt(hex.slice(i, i + 2), 16);
    const kChar = key.charCodeAt(byteIndex % key.length);
    const kChar2 = key.charCodeAt((byteIndex * 7 + 3) % key.length);
    const mask = (kChar ^ kChar2 ^ ((byteIndex * 31 + rolling) & 0xff)) & 0xff;
    chars.push(String.fromCharCode(encByte ^ mask));
  }
  const result = chars.join('');
  const signature = 'FINANCE_VAULT_VERIFIED::';
  if (!result.startsWith(signature)) throw new WrongPassphraseError();
  return result.slice(signature.length);
}

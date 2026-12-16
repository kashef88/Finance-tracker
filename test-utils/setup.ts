// Runs before each test file: swaps native storage for in-memory versions.

jest.mock('expo-sqlite', () => require('./sqliteMock'));

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    getItemAsync: async (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    setItemAsync: async (k: string, v: string) => void store.set(k, v),
    deleteItemAsync: async (k: string) => void store.delete(k),
  };
});

jest.mock('expo-crypto', () => {
  const { randomBytes, randomUUID } = require('node:crypto');
  return {
    getRandomBytes: (n: number) => new Uint8Array(randomBytes(n)),
    randomUUID: () => randomUUID(),
  };
});

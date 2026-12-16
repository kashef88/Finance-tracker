/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Gives each test a fresh, empty database. Service modules cache the open
 * database, so the module registry is reset and they are loaded again.
 */
export async function freshServices() {
  jest.resetModules();
  const finance = require('@/src/services/financeService') as typeof import('@/src/services/financeService');
  const goals = require('@/src/services/goalsService') as typeof import('@/src/services/goalsService');
  const database = require('@/src/db/database') as typeof import('@/src/db/database');
  const db = await database.getDatabase();
  return { finance, goals, database, db };
}

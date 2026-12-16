import { getDatabase } from '@/src/db/database';
import { GoalContribution, SavingsGoal, SavingsGoalComputed } from '@/src/types/finance';
import { currentMonthKey, generateUUID, nowISO, todayYMD } from '@/src/utils/format';

/**
 * Savings goals track money the person sets aside (an emergency fund, a car,
 * a wedding). Adding money to a goal does not move it between accounts: the
 * money stays wherever it is, the goal only counts it.
 */

/** Whole months from this month to the target month, counting both (Dec→Mar = 4). */
export function monthsUntil(targetYMD: string, todayStr = todayYMD()): number {
  const [ty, tm] = todayStr.split('-').map(Number);
  const [gy, gm] = targetYMD.split('-').map(Number);
  return (gy - ty) * 12 + (gm - tm) + 1;
}

export function computeGoal(goal: SavingsGoal, contributions: GoalContribution[]): SavingsGoalComputed {
  const saved = Math.max(
    0,
    contributions.reduce((sum, c) => sum + c.amount, 0)
  );
  const month = currentMonthKey();
  // The amount already saved when the goal was made isn't this month's saving.
  const savedThisMonth = contributions
    .filter((c) => c.date.startsWith(month) && c.note !== 'starting')
    .reduce((sum, c) => sum + c.amount, 0);
  const remaining = Math.max(0, goal.target_amount - saved);
  const reached = goal.target_amount > 0 && remaining <= 0;
  let monthsLeft: number | null = null;
  let monthlyNeeded: number | null = null;
  if (goal.target_date && !reached) {
    monthsLeft = Math.max(1, monthsUntil(goal.target_date));
    // What is still missing, spread over the months left. Money already put in
    // this month counts toward this month's share.
    monthlyNeeded = Math.max(0, (remaining + Math.max(0, savedThisMonth)) / monthsLeft - Math.max(0, savedThisMonth));
    monthlyNeeded = Math.ceil(monthlyNeeded);
  }
  return {
    ...goal,
    saved,
    remaining,
    progress: goal.target_amount > 0 ? Math.min(1, saved / goal.target_amount) : 0,
    reached,
    months_left: monthsLeft,
    monthly_needed: monthlyNeeded,
    saved_this_month: savedThisMonth,
  };
}

export async function getSavingsGoals(): Promise<SavingsGoalComputed[]> {
  const db = await getDatabase();
  const [goals, contributions] = await Promise.all([
    db.getAllAsync<SavingsGoal>('SELECT * FROM savings_goals WHERE deleted_at IS NULL ORDER BY created_at ASC;'),
    db.getAllAsync<GoalContribution>('SELECT * FROM goal_contributions WHERE deleted_at IS NULL;'),
  ]);
  const byGoal = new Map<string, GoalContribution[]>();
  for (const c of contributions) {
    const list = byGoal.get(c.goal_id) ?? [];
    list.push(c);
    byGoal.set(c.goal_id, list);
  }
  return goals
    .map((g) => computeGoal(g, byGoal.get(g.id) ?? []))
    .sort((a, b) => Number(a.reached) - Number(b.reached)); // reached goals last
}

export async function getGoalContributions(goalId: string): Promise<GoalContribution[]> {
  const db = await getDatabase();
  return db.getAllAsync<GoalContribution>(
    'SELECT * FROM goal_contributions WHERE goal_id = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC;',
    [goalId]
  );
}

export async function createSavingsGoal(input: {
  name: string;
  target_amount: number;
  currency_code: string;
  target_date: string | null;
  icon: string;
  already_saved?: number;
}): Promise<string> {
  const db = await getDatabase();
  const id = generateUUID();
  const ts = nowISO();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO savings_goals (id, name, target_amount, currency_code, target_date, icon, created_at, updated_at, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending');`,
      [id, input.name.trim(), input.target_amount, input.currency_code, input.target_date, input.icon, ts, ts]
    );
    if (input.already_saved && input.already_saved > 0) {
      await db.runAsync(
        `INSERT INTO goal_contributions (id, goal_id, amount, date, note, created_at, updated_at, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending');`,
        [generateUUID(), id, input.already_saved, todayYMD(), 'starting', ts, ts]
      );
    }
  });
  return id;
}

export async function updateSavingsGoal(
  id: string,
  input: { name: string; target_amount: number; target_date: string | null; icon: string }
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE savings_goals SET name = ?, target_amount = ?, target_date = ?, icon = ?, updated_at = ?, sync_status = 'pending'
     WHERE id = ?;`,
    [input.name.trim(), input.target_amount, input.target_date, input.icon, nowISO(), id]
  );
}

export async function deleteSavingsGoal(id: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`UPDATE savings_goals SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`, [
      ts,
      ts,
      id,
    ]);
    // Only lines still showing; ones removed earlier must stay removed if the goal is restored.
    await db.runAsync(
      `UPDATE goal_contributions SET deleted_at = ?, updated_at = ?, sync_status = 'pending'
       WHERE goal_id = ? AND deleted_at IS NULL;`,
      [ts, ts, id]
    );
  });
}

/** Positive amount adds money to the goal, negative takes it out (never below zero saved). */
export async function addGoalContribution(goalId: string, amount: number, note = ''): Promise<string> {
  if (!Number.isFinite(amount) || amount === 0) throw new Error('Enter an amount above zero.');
  const db = await getDatabase();
  if (amount < 0) {
    const row = await db.getFirstAsync<{ saved: number | null }>(
      'SELECT SUM(amount) AS saved FROM goal_contributions WHERE goal_id = ? AND deleted_at IS NULL;',
      [goalId]
    );
    const saved = row?.saved ?? 0;
    if (-amount > saved + 0.005) throw new Error('more_than_saved');
  }
  const ts = nowISO();
  const id = generateUUID();
  await db.runAsync(
    `INSERT INTO goal_contributions (id, goal_id, amount, date, note, created_at, updated_at, sync_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending');`,
    [id, goalId, amount, todayYMD(), note.trim(), ts, ts]
  );
  return id;
}

/** Undo for removing a contribution. */
export async function restoreGoalContribution(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE goal_contributions SET deleted_at = NULL, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [nowISO(), id]
  );
}

/** Undo for deleting a goal: brings back the goal and the history deleted with it. */
export async function restoreSavingsGoal(id: string): Promise<void> {
  const db = await getDatabase();
  const goal = await db.getFirstAsync<SavingsGoal>('SELECT * FROM savings_goals WHERE id = ?;', [id]);
  if (!goal?.deleted_at) return;
  const ts = nowISO();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE goal_contributions SET deleted_at = NULL, updated_at = ?, sync_status = 'pending'
       WHERE goal_id = ? AND deleted_at = ?;`,
      [ts, id, goal.deleted_at]
    );
    await db.runAsync(
      `UPDATE savings_goals SET deleted_at = NULL, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
      [ts, id]
    );
  });
}

export async function deleteGoalContribution(id: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowISO();
  await db.runAsync(
    `UPDATE goal_contributions SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?;`,
    [ts, ts, id]
  );
}

import * as db from '../../core/db.js';
const E = 'fixedExpenses.expenses', P = 'fixedExpenses.payments';
export const stores = [{ name: E, keyPath: 'id' }, { name: P, keyPath: 'key' }];
export const listExpenses = () => db.getAll(E);
export const listPayments = () => db.getAll(P);
export const saveExpense = e => db.put(E, e);
export async function removeExpense(id) {
  await db.del(E, id);
  for (const p of (await listPayments()).filter(p => p.expenseId === id)) await db.del(P, p.key);
}
export const setPaid = (expenseId, month, paid) => paid
  ? db.put(P, { key: `${expenseId}|${month}`, expenseId, month, paidAt: new Date().toISOString() })
  : db.del(P, `${expenseId}|${month}`);
export const exportData = async () => ({ expenses: await listExpenses(), payments: await listPayments() });
export async function importData(d) {
  await db.clear(E); await db.clear(P);
  await db.bulkPut(E, d.expenses || []); await db.bulkPut(P, d.payments || []);
}

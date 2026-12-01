import * as db from '../../core/db.js';
const E = 'fixedExpenses.expenses', P = 'fixedExpenses.payments', I = 'fixedExpenses.income', B = 'fixedExpenses.buckets';
export const stores = [{ name: E, keyPath: 'id' }, { name: P, keyPath: 'key' }, { name: I, keyPath: 'id' }, { name: B, keyPath: 'id' }];
export const listExpenses = () => db.getAll(E);
export const listPayments = () => db.getAll(P);
export const listIncome = () => db.getAll(I);
export const listBuckets = () => db.getAll(B);
export const saveExpense = e => db.put(E, e);
export async function removeExpense(id) {
  await db.del(E, id);
  for (const p of (await listPayments()).filter(p => p.expenseId === id)) await db.del(P, p.key);
}
export const setPaid = (expenseId, month, paid) => paid
  ? db.put(P, { key: `${expenseId}|${month}`, expenseId, month, paidAt: new Date().toISOString() })
  : db.del(P, `${expenseId}|${month}`);
async function apply(store, { put = [], del = [] }) {
  for (const v of put) await db.put(store, v);
  for (const id of del) await db.del(store, id);
}
export const applyIncome = ops => apply(I, ops);
export const applyBuckets = ops => apply(B, ops);
export const exportData = async () => ({ expenses: await listExpenses(), payments: await listPayments(), income: await listIncome(), buckets: await listBuckets() });
export async function importData(d) {
  for (const s of [E, P, I, B]) await db.clear(s);
  await db.bulkPut(E, d.expenses || []); await db.bulkPut(P, d.payments || []);
  await db.bulkPut(I, d.income || []); await db.bulkPut(B, d.buckets || []);
}

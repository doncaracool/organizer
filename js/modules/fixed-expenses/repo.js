import * as db from '../../core/db.js';
// Archivi del modulo. Aggiungerne uno fa salire la versione del database e lo crea all'avvio (migrazione automatica).
const E = 'fixedExpenses.expenses', P = 'fixedExpenses.payments', I = 'fixedExpenses.income', B = 'fixedExpenses.buckets', X = 'fixedExpenses.extras', D = 'fixedExpenses.deposits';
// v36: spese reali delle voci a budget (es. Benzina): { id, expenseId, month, date, amount, note }. Archivio nuovo,
// creato da solo all'avvio; gli altri restano identici.
const S = 'fixedExpenses.spends';
export const stores = [{ name: E, keyPath: 'id' }, { name: P, keyPath: 'key' }, { name: I, keyPath: 'id' }, { name: B, keyPath: 'id' }, { name: X, keyPath: 'id' }, { name: D, keyPath: 'key' }, { name: S, keyPath: 'id' }];
export const listExpenses = () => db.getAll(E);
export const listPayments = () => db.getAll(P);
export const listIncome = () => db.getAll(I);
export const listBuckets = () => db.getAll(B);
export const listExtras = () => db.getAll(X);
export const listDeposits = () => db.getAll(D);
export const listSpends = () => db.getAll(S);
export const saveSpend = x => db.put(S, x);
export const removeSpend = id => db.del(S, id);
// Nell'archivio pagamenti (stessa chiave spesa|mese, il campo `kind` distingue; senza campo = pagata come prima):
// quota messa da parte (importo salvato alla spunta) e chiusura del budget del mese di una voce a scalare.
export const saveAside = (expenseId, month, amount) => db.put(P, { key: `${expenseId}|${month}`, expenseId, month, kind: 'aside', amount, paidAt: new Date().toISOString() });
export const closeBudget = (expenseId, month, closed) => closed
  ? db.put(P, { key: `${expenseId}|${month}`, expenseId, month, kind: 'closed', paidAt: new Date().toISOString() })
  : db.del(P, `${expenseId}|${month}`);
export const removePayment = (expenseId, month) => db.del(P, `${expenseId}|${month}`);
// Versamento reale di una voce in un mese: l'importo è salvato al momento della spunta e non segue i ricalcoli.
// In blocco (una sola transazione): segna versate più quote dello stesso mese. items = [{ taskId, amount }]
export const saveDeposits = (month, items) => { const at = new Date().toISOString(); return db.bulkPut(D, items.map(i => ({ key: `${i.taskId}|${month}`, taskId: i.taskId, month, amount: i.amount, paidAt: at }))); };
export const saveDeposit = (taskId, month, amount) => db.put(D, { key: `${taskId}|${month}`, taskId, month, amount, paidAt: new Date().toISOString() });
export const removeDeposit = (taskId, month) => db.del(D, `${taskId}|${month}`);
export const saveExpense = e => db.put(E, e);
export async function removeExpense(id) {
  await db.del(E, id);
  for (const p of (await listPayments()).filter(p => p.expenseId === id)) await db.del(P, p.key);
  const sp = (await listSpends()).filter(x => x.expenseId === id).map(x => x.id);
  if (sp.length) await db.bulkDel(S, sp);
}
// In blocco (una sola transazione): segna pagate più spese dello stesso mese.
export const setPaidMany = (ids, month) => { const at = new Date().toISOString(); return db.bulkPut(P, ids.map(id => ({ key: `${id}|${month}`, expenseId: id, month, paidAt: at }))); };
export const setPaid = (expenseId, month, paid) => paid
  ? db.put(P, { key: `${expenseId}|${month}`, expenseId, month, paidAt: new Date().toISOString() })
  : db.del(P, `${expenseId}|${month}`);
async function apply(store, { put = [], del = [] }) {
  for (const v of put) await db.put(store, v);
  for (const id of del) await db.del(store, id);
}
export const applyIncome = ops => apply(I, ops);
export const applyBuckets = ops => apply(B, ops);
export const applyExtras = ops => apply(X, ops);
export const exportData = async () => ({
  expenses: await listExpenses(), payments: await listPayments(), income: await listIncome(), buckets: await listBuckets(), extras: await listExtras(), deposits: await listDeposits(), spends: await listSpends()
});
// Import: sostituisce tutto il modulo. I backup precedenti senza "extras" (o senza stipendio/voci) restano validi.
export async function importData(d) {
  for (const s of [E, P, I, B, X, D, S]) await db.clear(s);
  await db.bulkPut(E, d.expenses || []); await db.bulkPut(P, d.payments || []);
  await db.bulkPut(I, d.income || []); await db.bulkPut(B, d.buckets || []); await db.bulkPut(X, d.extras || []); await db.bulkPut(D, d.deposits || []);
  await db.bulkPut(S, (d.spends || []).filter(x => x && x.id)); // facoltativo: i backup precedenti non l'hanno
}

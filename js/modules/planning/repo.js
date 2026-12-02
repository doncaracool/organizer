import * as db from '../../core/db.js';
const C = 'planning.checks', V = 'planning.vacations';
export const stores = [{ name: C, keyPath: 'key' }, { name: V, keyPath: 'id' }];
export const listKeys = async () => new Set((await db.getAll(C)).map(c => c.key));
export const setDone = (rec, on) => on
  ? db.put(C, { ...rec, doneAt: new Date().toISOString() })
  : db.del(C, rec.key);
// In blocco (una sola transazione): segna completate più voci. recs = [{ key, date, kind, itemId }]
export const setDoneMany = recs => { const at = new Date().toISOString(); return db.bulkPut(C, recs.map(r => ({ ...r, doneAt: at }))); };
export const listPeriods = () => db.getAll(V);
export async function applyPeriods({ put = [], del = [] }) {
  for (const p of put) await db.put(V, p);
  for (const id of del) await db.del(V, id);
}
export const exportData = async () => ({ checks: await db.getAll(C), vacations: await db.getAll(V) });
export async function importData(d) {
  await db.clear(C); await db.clear(V);
  await db.bulkPut(C, d.checks || []); await db.bulkPut(V, d.vacations || []);
}

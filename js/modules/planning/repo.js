import * as db from '../../core/db.js';
const S = 'planning.checks';
export const stores = [{ name: S, keyPath: 'key' }];
export const listKeys = async () => new Set((await db.getAll(S)).map(c => c.key));
export const setDone = (rec, on) => on
  ? db.put(S, { ...rec, doneAt: new Date().toISOString() })
  : db.del(S, rec.key);
export const exportData = async () => ({ checks: await db.getAll(S) });
export async function importData(d) { await db.clear(S); await db.bulkPut(S, d.checks || []); }

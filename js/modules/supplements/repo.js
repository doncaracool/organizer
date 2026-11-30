import * as db from '../../core/db.js';
const S = 'supplements.items';
export const stores = [{ name: S, keyPath: 'id' }];
export const list = () => db.getAll(S);
export async function apply({ put = [], del = [] }) {
  for (const v of put) await db.put(S, v);
  for (const id of del) await db.del(S, id);
}
export const exportData = async () => ({ items: await list() });
export async function importData(d) { await db.clear(S); await db.bulkPut(S, d.items || []); }

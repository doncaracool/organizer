import * as db from '../../core/db.js';
const S = 'todo.items';
export const stores = [{ name: S, keyPath: 'id' }];
export const list = () => db.getAll(S);
export const save = i => db.put(S, i);
export const remove = id => db.del(S, id);
export async function removeMany(ids) { for (const id of ids) await db.del(S, id); }
export const exportData = async () => ({ items: await list() });
export async function importData(d) { await db.clear(S); await db.bulkPut(S, d.items || []); }

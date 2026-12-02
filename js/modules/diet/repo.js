// Unico punto di accesso a IndexedDB per la dieta. Tre archivi nuovi (la versione del database sale da sola).
// Gli errori arrivano a chi chiama: la vista li mostra con delegate / sheetAction senza bloccare l'app.
import * as db from '../../core/db.js';
const P = 'diet.protocols', T = 'diet.dayTypes', W = 'diet.weeks';
export const stores = [{ name: P, keyPath: 'id' }, { name: T, keyPath: 'date' }, { name: W, keyPath: 'key' }];

export const listProtocols = () => db.getAll(P);
export const saveProtocol = p => db.put(P, p);
// La dieta corrente è l'ultima creata.
export const currentProtocol = list => [...list].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0] || null;

export const listDayTypes = () => db.getAll(T);
// Assegnazione esplicita della tipologia a un giorno; code null = torna automatica.
export const setDayType = (date, code) => code ? db.put(T, { date, code }) : db.del(T, date);
// Toglie le scelte a mano da una data in poi (usato quando si toglie la dieta).
export async function clearDayTypesFrom(date) { for (const x of (await listDayTypes()).filter(x => x.date >= date)) await db.del(T, x.date); }

export const listSnapshots = () => db.getAll(W);
// Storico immutabile: salva solo le fotografie che non esistono ancora, mai sovrascrive.
export async function addSnapshots(list) {
  if (!list.length) return;
  const have = new Set((await listSnapshots()).map(s => s.key));
  const fresh = list.filter(s => !have.has(s.key));
  if (fresh.length) await db.bulkPut(W, fresh);
}

export const exportData = async () => ({ protocols: await listProtocols(), dayTypes: await listDayTypes(), weeks: await listSnapshots() });
// Import tollerante: un backup senza dieta (o con campi mancanti) lascia gli archivi vuoti, senza errori.
export async function importData(d = {}) {
  for (const s of [P, T, W]) await db.clear(s);
  await db.bulkPut(P, d.protocols || []); await db.bulkPut(T, d.dayTypes || []); await db.bulkPut(W, d.weeks || []);
}

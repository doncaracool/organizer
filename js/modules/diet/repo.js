// Unico punto di accesso a IndexedDB per la dieta. Tre archivi nuovi (la versione del database sale da sola).
// Gli errori arrivano a chi chiama: la vista li mostra con delegate / sheetAction senza bloccare l'app.
import * as db from '../../core/db.js';
const P = 'diet.protocols', T = 'diet.dayTypes', W = 'diet.weeks';
export const stores = [{ name: P, keyPath: 'id' }, { name: T, keyPath: 'date' }, { name: W, keyPath: 'key' }];

export const listProtocols = () => db.getAll(P);
export const saveProtocol = p => db.put(P, p);
// La dieta corrente è l'ultima creata tra quelle non archiviate. `archived` si mette alle diete rimaste quando
// si elimina quella corrente: così una dieta vecchia non torna attiva da sola. Campo assente = non archiviata.
export const currentProtocol = list => [...list].filter(p => !p.archived)
  .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0] || null;

export const listDayTypes = () => db.getAll(T);
// Assegnazione esplicita della tipologia a un giorno; code null = torna automatica.
export const setDayType = (date, code) => code ? db.put(T, { date, code }) : db.del(T, date);
// Toglie le scelte a mano da una data in poi (usato quando si toglie la dieta).
// Codici rinominati (vecchio → nuovo): aggiorna le scelte a mano dei giorni. Le fotografie dello Storico non si toccano
// (i giorni fotografati leggono la fotografia, non queste scelte).
export async function renameDayTypeCodes(map) {
  if (!map?.size) return;
  const hit = (await listDayTypes()).filter(x => map.has(x.code)).map(x => ({ ...x, code: map.get(x.code) }));
  if (hit.length) await db.bulkPut(T, hit);
}
export async function clearDayTypesFrom(date) { for (const x of (await listDayTypes()).filter(x => x.date >= date)) await db.del(T, x.date); }

export const listSnapshots = () => db.getAll(W);
// Storico immutabile: salva solo le fotografie che non esistono ancora, mai sovrascrive.
export async function addSnapshots(list) {
  if (!list.length) return;
  const have = new Set((await listSnapshots()).map(s => s.key));
  const fresh = list.filter(s => !have.has(s.key));
  if (fresh.length) await db.bulkPut(W, fresh);
}

// Elimina una settimana fotografata: la sostituisce con la sua "lapide" (vedi logic.weekTombstone).
export const deleteWeek = tomb => db.put(W, tomb);
// Elimina un'intera dieta: la configurazione e SOLO le sue settimane. Le altre diete restano intatte.
// Se era la corrente: si tolgono anche le tipologie scelte a mano e le altre diete vengono archiviate.
// Ordine pensato per le interruzioni: archiviare prima e cancellare la dieta per ultima lascia sempre uno stato valido.
export async function deleteDiet(id) {
  const all = await listProtocols(), wasCurrent = currentProtocol(all)?.id === id;
  if (wasCurrent) {
    const others = all.filter(p => p.id !== id && !p.archived).map(p => ({ ...p, archived: true }));
    if (others.length) await db.bulkPut(P, others);
  }
  const keys = (await listSnapshots()).filter(s => s.protocolId === id).map(s => s.key);
  if (keys.length) await db.bulkDel(W, keys);
  await db.del(P, id);
  if (wasCurrent) await db.clear(T);
  return wasCurrent;
}

export const exportData = async () => ({ protocols: await listProtocols(), dayTypes: await listDayTypes(), weeks: await listSnapshots() });
// Import tollerante: un backup senza dieta (o con campi mancanti) lascia gli archivi vuoti, senza errori.
export async function importData(d = {}) {
  for (const s of [P, T, W]) await db.clear(s);
  await db.bulkPut(P, d.protocols || []); await db.bulkPut(T, d.dayTypes || []); await db.bulkPut(W, d.weeks || []);
}

// ---- Integratori (archivio `supplements.items`, posseduto dal modulo dati supplements per backup e database) ----
export { list as listSupplements, apply as applySupplements } from '../supplements/repo.js';

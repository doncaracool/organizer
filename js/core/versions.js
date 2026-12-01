// Versioni con validità temporale, condivise dai moduli (attività fisse, integratori, ...).
// Modificare = chiudere la versione attuale a ieri e aprirne una nuova da oggi: lo storico non cambia.
import { addDays } from './dates.js';
export const currentVersions = vs => vs.filter(v => !v.validTo);
export const isValidOn = (v, key) => v.validFrom <= key && (!v.validTo || key <= v.validTo);
export function editVersion(current, next, today) {
  if (!current) return { put: [next] };
  if (current.validFrom === today) return { put: [{ ...next, id: current.id, validFrom: today }] };
  return { put: [{ ...current, validTo: addDays(today, -1) }, next] };
}
export const endVersion = (current, today) => current.validFrom === today
  ? { del: [current.id] } : { put: [{ ...current, validTo: addDays(today, -1) }] };

// Riparazione dati: se una voce ha più versioni "aperte" (validTo vuoto), ad esempio per un doppio tocco
// su Salva in una versione precedente dell'app, tiene la più recente e chiude o elimina le altre.
export function repairVersions(vs) {
  const groups = new Map();
  for (const v of vs) if (!v.validTo) {
    const k = v.taskId ?? v.id;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(v);
  }
  const put = [], del = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => b.validFrom.localeCompare(a.validFrom) || String(b.id).localeCompare(String(a.id)));
    const keep = list[0];
    for (const v of list.slice(1)) {
      if (v.validFrom < keep.validFrom) put.push({ ...v, validTo: addDays(keep.validFrom, -1) });
      else del.push(v.id);
    }
  }
  return { put, del };
}

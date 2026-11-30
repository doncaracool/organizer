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

// Ogni attività è una catena di "versioni" con validità temporale: modificarla chiude la versione
// attuale a ieri e ne apre una nuova da oggi, così lo storico dei giorni passati non cambia.
import { WEEKDAYS, addDays } from '../../core/dates.js';
const T = /^([01]\d|2[0-3]):[0-5]\d$/;
export function validate(v) {
  const er = [];
  if (!v.title) er.push('Inserisci un titolo.');
  if (v.time && !T.test(v.time)) er.push('L\'orario non è valido.');
  if (v.plan === 'week' && !v.days.length) er.push('Scegli almeno un giorno.');
  return er;
}
export const currentVersions = vs => vs.filter(v => !v.validTo);
export const byTime = (a, b) => (a.time || '99:99').localeCompare(b.time || '99:99') || a.order - b.order;
export const planFor = (vs, plan, key, weekday) => vs
  .filter(v => v.plan === plan && v.active && v.validFrom <= key && (!v.validTo || key <= v.validTo)
    && (plan === 'vacation' || v.days.includes(weekday)))
  .sort(byTime);
export const daysLabel = d => d.length === 7 ? 'Ogni giorno' : d.map(i => WEEKDAYS[i]).join(', ');
export function editPlan(current, next, today) {
  if (!current) return { put: [next] };
  if (current.validFrom === today) return { put: [{ ...next, id: current.id, validFrom: today }] };
  return { put: [{ ...current, validTo: addDays(today, -1) }, next] };
}
export const endPlan = (current, today) => current.validFrom === today
  ? { del: [current.id] } : { put: [{ ...current, validTo: addDays(today, -1) }] };

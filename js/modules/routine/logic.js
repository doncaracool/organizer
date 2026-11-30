// Ogni attività è una catena di "versioni" con validità temporale: modificarla chiude la versione
// attuale a ieri e ne apre una nuova da oggi, così lo storico dei giorni passati non cambia.
import { WEEKDAYS } from '../../core/dates.js';
import { currentVersions, editVersion as editPlan, endVersion as endPlan } from '../../core/versions.js';
export { currentVersions, editPlan, endPlan };
const T = /^([01]\d|2[0-3]):[0-5]\d$/;
export function validate(v) {
  const er = [];
  if (!v.title) er.push('Inserisci un titolo.');
  if (v.time && !T.test(v.time)) er.push('L\'orario non è valido.');
  if (v.plan === 'week' && !v.days.length) er.push('Scegli almeno un giorno.');
  return er;
}
export const byTime = (a, b) => (a.time || '99:99').localeCompare(b.time || '99:99') || a.order - b.order;
export const planFor = (vs, plan, key, weekday) => vs
  .filter(v => v.plan === plan && v.active && v.validFrom <= key && (!v.validTo || key <= v.validTo)
    && (plan === 'vacation' || v.days.includes(weekday)))
  .sort(byTime);
export const daysLabel = d => d.length === 7 ? 'Ogni giorno' : d.map(i => WEEKDAYS[i]).join(', ');

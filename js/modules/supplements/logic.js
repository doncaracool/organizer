import { isValidOn } from '../../core/versions.js';
export const MOMENTS = [['colazione', 'Colazione'], ['merenda', 'Merenda'], ['pranzo', 'Pranzo'], ['spuntino', 'Spuntino'], ['cena', 'Cena']];
const mi = m => MOMENTS.findIndex(x => x[0] === m);
export function validate(v) {
  const er = [];
  if (!v.name) er.push('Inserisci il nome dell\'integratore.');
  if (mi(v.moment) < 0) er.push('Scegli il momento della giornata.');
  return er;
}
export const bySlot = (a, b) => mi(a.moment) - mi(b.moment) || a.order - b.order;
// Integratori previsti in un certo giorno (tutti i giorni, anche in modalità vacanza).
export const suppsFor = (vs, key) => vs.filter(v => v.active && isValidOn(v, key)).sort(bySlot);
export const groupByMoment = items => MOMENTS
  .map(([moment, label]) => ({ moment, label, items: items.filter(i => i.moment === moment) }))
  .filter(g => g.items.length);

// Integratori (parte del modulo Dieta): logica pura, nessun accesso a IndexedDB.
// Record (archivio `supplements.items`, versionato per data come prima):
//   { id, taskId, order, name, qty, unit, days, moment, note, active, validFrom, validTo }
//   qty  = quantità base (numero, max 2 decimali); unit = codice di UNITS
//   days = 7 valori da lunedì a domenica: null = non si prende, true = quantità base, numero = quantità di quel giorno
// Record delle versioni precedenti (senza qty/unit/days, con `dose` testo libero): letti con normalize(), mai riscritti
// finché non li modifichi. Mancano i giorni → tutti i giorni; "1 capsula" → 1 + capsule; altro testo → nota.
import { isValidOn } from '../../core/versions.js';
import { weekdayIndex } from '../../core/dates.js';

// Pasti (stessi codici delle versioni precedenti: le vecchie scelte restano valide).
export const MEALS = [['colazione', 'Colazione'], ['merenda', 'Merenda'], ['pranzo', 'Pranzo'], ['spuntino', 'Spuntino'], ['cena', 'Cena']];
// Unità: [codice, singolare, plurale].
export const UNITS = [['capsule', 'capsula', 'capsule'], ['compresse', 'compressa', 'compresse'], ['bustine', 'bustina', 'bustine'],
  ['misurini', 'misurino', 'misurini'], ['gocce', 'goccia', 'gocce'], ['cucchiaini', 'cucchiaino', 'cucchiaini'],
  ['g', 'g', 'g'], ['mg', 'mg', 'mg'], ['ml', 'ml', 'ml']];
export const NAME_MAX = 60, QTY_MAX = 9999;
const mi = m => MEALS.findIndex(x => x[0] === m);
export const mealLabel = m => MEALS[mi(m)]?.[1] ?? m;

// Quantità da testo: "1", "0,5", "2.5" (max 2 decimali, > 0). null se vuoto, NaN se non valida.
export function parseQty(s) {
  const t = String(s ?? '').trim().replace(',', '.');
  if (!t) return null;
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(t)) return NaN;
  const n = Math.round(Number(t) * 100) / 100;
  return n > 0 && n <= QTY_MAX ? n : NaN;
}
export const fmtQty = n => n == null ? '' : String(n).replace('.', ',');
// "1 capsula", "2 capsule", "0,5 compresse", "5 g". Senza quantità: ''.
export function doseText(qty, unit) {
  if (qty == null) return '';
  const u = UNITS.find(x => x[0] === unit);
  return u ? `${fmtQty(qty)} ${qty === 1 ? u[1] : u[2]}` : fmtQty(qty);
}

// Riconosce la dose testuale delle versioni precedenti ("1 capsula", "2 compresse", "5g", "10 gocce").
export function parseDose(dose) {
  const m = /^\s*(\d{1,4}(?:[.,]\d{1,2})?)\s*([a-zàèéìòù]+)\.?\s*$/i.exec(dose || '');
  if (!m) return null;
  const qty = parseQty(m[1]), w = m[2].toLowerCase(), u = UNITS.find(x => x.includes(w));
  return u && qty > 0 ? { qty, unit: u[0] } : null;
}

// Vista uniforme di un record, vecchio o nuovo. Non modifica il record salvato.
export function normalize(v) {
  const legacy = v.qty === undefined && v.unit === undefined;
  const parsed = legacy ? parseDose(v.dose) : null;
  const qty = legacy ? parsed?.qty ?? null : (typeof v.qty === 'number' ? v.qty : null);
  const unit = legacy ? parsed?.unit ?? null : v.unit ?? null;
  const note = legacy ? (parsed ? '' : (v.dose || '').trim()) : (v.note || '');
  const days = Array.isArray(v.days) && v.days.length === 7 ? v.days.map(d => d === true || (typeof d === 'number' && d > 0) ? d : null) : Array(7).fill(true);
  return { ...v, qty, unit, note, days, moment: mi(v.moment) < 0 ? MEALS[0][0] : v.moment };
}

// Quantità prevista in un giorno della settimana (0 = lunedì): undefined = non si prende quel giorno.
export function qtyOnWeekday(v, wd) {
  const d = normalize(v).days[wd];
  return d == null ? undefined : d === true ? normalize(v).qty : d;
}
export const isCustomDays = v => { const n = normalize(v); return n.days.some(d => typeof d === 'number' && d !== n.qty); };

// Riepilogo dei giorni: "Tutti i giorni", "Lun, Mer, Ven", con "(quantità variabile)" se cambia per giorno.
const SHORT = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
export function daysText(v) {
  const n = normalize(v), on = n.days.map((d, i) => d != null ? i : -1).filter(i => i >= 0);
  const base = on.length === 7 ? 'Tutti i giorni' : on.map(i => SHORT[i]).join(', ');
  return isCustomDays(v) ? `${base} (quantità variabile)` : base;
}

export function validate(v) {
  const er = [];
  if (!v.name?.trim()) er.push('Inserisci il nome dell\'integratore.');
  else if (v.name.trim().length > NAME_MAX) er.push(`Nome troppo lungo (massimo ${NAME_MAX} caratteri).`);
  if (!(typeof v.qty === 'number' && v.qty > 0 && v.qty <= QTY_MAX)) er.push('Inserisci una quantità valida (es. 1 oppure 0,5).');
  if (!UNITS.some(u => u[0] === v.unit)) er.push('Scegli l\'unità di misura.');
  if (mi(v.moment) < 0) er.push('Scegli il pasto.');
  if (!Array.isArray(v.days) || v.days.length !== 7) er.push('Giorni non validi.');
  else {
    if (!v.days.some(d => d != null)) er.push('Scegli almeno un giorno.');
    if (v.days.some(d => d != null && d !== true && !(typeof d === 'number' && d > 0 && d <= QTY_MAX))) er.push('Controlla le quantità dei singoli giorni.');
  }
  return er;
}

export const bySlot = (a, b) => mi(a.moment) - mi(b.moment) || (a.order ?? 0) - (b.order ?? 0) || (a.name || '').localeCompare(b.name || '');

// Integratori previsti in una data (data locale "AAAA-MM-GG"): versione valida quel giorno, attivo, giorno della
// settimana previsto. Uguali anche in vacanza. Raggruppati per pasto, nell'ordine della giornata.
export function supplementsOn(list, date) {
  const wd = weekdayIndex(date);
  const items = (list || []).filter(v => v.active && isValidOn(v, date)).map(normalize)
    .map(v => ({ v, q: qtyOnWeekday(v, wd) })).filter(x => x.q !== undefined)
    .sort((a, b) => bySlot(a.v, b.v));
  return MEALS.map(([moment, label]) => ({ moment, label,
    items: items.filter(x => x.v.moment === moment).map(({ v, q }) => ({ id: v.taskId, name: v.name, dose: doseText(q, v.unit), note: v.note })) }))
    .filter(g => g.items.length);
}

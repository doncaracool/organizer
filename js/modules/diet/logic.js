// Dieta incrementale: SOLO funzioni pure (niente DOM, niente IndexedDB). Kcal sempre intere.
// Date: chiavi locali 'YYYY-MM-DD' (core/dates.js), confrontate come stringhe; mai UTC.
//
// Regole (piano approvato):
// - Settimana dietetica: la settimana 0 va dall'inizio al giorno prima del primo "giorno di avvio";
//   dalla settimana 1 ogni settimana inizia nel giorno di avvio scelto (anche dopo un blocco).
// - Livello di una settimana = numero di settimane precedenti senza pause (blocco o sospensione),
//   fermato dall'eventuale tetto. kcal = kcal iniziali della tipologia ± variazione × livello.
// - Pause a settimane intere: una settimana toccata da una pausa non fa avanzare il livello e sposta
//   la fine prevista di 7 giorni. Durante un blocco valgono le kcal raggiunte; in sospensione nessun obiettivo.
// - Terminata: dopo la fine effettiva (fine prevista + spostamenti) o dalla data di termine manuale;
//   le kcal restano all'ultimo livello.
// - Vacanza (dal Planning): tipologia VACANZA con le kcal della Dieta Vacanza; la progressione continua.
// - Tipologia del giorno, in ordine: vacanza > assegnazione esplicita > attività del Planning collegata
//   (vince la tipologia più in alto nell'elenco) > schema settimanale > tipologia predefinita.
// - Storico: le settimane concluse si fotografano una volta; da lì il giorno si legge dalla fotografia.
import { addDays, parseKey, weekdayIndex } from '../../core/dates.js';
import { tasksFor } from '../routine/logic.js';
import { isVacation } from '../planning/logic.js';

export const DIET_TYPES = [['surplus', 'Surplus'], ['deficit', 'Deficit'], ['maintenance', 'Mantenimento']];
export const STATUS_LABELS = { inactive: 'Non iniziata', active: 'Attiva', suspended: 'Sospesa', blocked: 'Bloccata', terminated: 'Terminata' };
export const SOURCE_LABELS = { vacation: 'vacanza', explicit: 'scelta a mano', activity: 'da attività', pattern: 'schema settimanale', default: 'predefinita' };
export const VACATION = 'VACANZA';
export const defaultDayTypes = () => [
  { code: 'PESI', kcal: 2600, taskIds: [] }, { code: 'COMBAT', kcal: 2500, taskIds: [] }, { code: 'REST', kcal: 2200, taskIds: [] }
];
const D = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const CODE = /^[A-Z0-9][A-Z0-9 _-]{0,15}$/;

export const daysBetween = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 864e5);
// Kcal da testo: intero; il punto è ammesso solo come separatore delle migliaia ("2.650"), decimali no.
export function parseKcal(s) {
  const t = String(s ?? '').trim();
  return /^(\d{1,5}|\d{1,2}\.\d{3})$/.test(t) ? Number(t.replace('.', '')) : NaN;
}
const intOk = (n, min) => Number.isInteger(n) && n >= min;

export function validateProtocol(p) {
  const er = [];
  if (!p.name) er.push('Dai un nome alla dieta.');
  if (!DIET_TYPES.some(t => t[0] === p.type)) er.push('Scegli il tipo di dieta.');
  if (!D.test(p.start || '') || !D.test(p.plannedEnd || '')) er.push('Scegli la data di inizio e la fine prevista.');
  else if (p.plannedEnd < p.start) er.push('La fine prevista non può precedere l\'inizio.');
  if (!intOk(p.weekStartDay, 0) || p.weekStartDay > 6) er.push('Scegli il giorno di avvio della settimana.');
  if (p.type !== 'maintenance' && !intOk(p.delta, 1)) er.push('Inserisci la variazione settimanale in kcal (intero maggiore di zero).');
  if (p.maxChangeWeeks != null && !intOk(p.maxChangeWeeks, 1)) er.push('Il tetto della variazione è un numero intero di settimane.');
  const codes = (p.dayTypes || []).map(t => t.code);
  if (!codes.length) er.push('Serve almeno una tipologia di giorno.');
  if (codes.some(c => !CODE.test(c || '') || c === VACATION)) er.push('Codici tipologia: lettere maiuscole o numeri (es. PESI), VACANZA è riservato.');
  if (new Set(codes).size !== codes.length) er.push('Ogni tipologia deve avere un codice diverso.');
  if ((p.dayTypes || []).some(t => !intOk(t.kcal, 1))) er.push('Le kcal di ogni tipologia sono un intero maggiore di zero.');
  if (!codes.includes(p.defaultType)) er.push('Scegli la tipologia predefinita.');
  if ((p.pattern || []).some(c => c && !codes.includes(c))) er.push('Lo schema settimanale usa una tipologia che non esiste.');
  if (p.vacationKcal != null && !intOk(p.vacationKcal, 1)) er.push('Le kcal della Dieta Vacanza sono un intero maggiore di zero.');
  return er;
}
export const signedDelta = p => p.type === 'surplus' ? p.delta : p.type === 'deficit' ? -p.delta : 0;

// ---- Settimane dietetiche ----
export function firstBoundary(p) {
  const off = (p.weekStartDay - weekdayIndex(p.start) + 7) % 7;
  return addDays(p.start, off === 0 ? 7 : off);
}
export function weekIndex(p, date) {
  if (date < p.start) return -1;
  const fb = firstBoundary(p);
  return date < fb ? 0 : 1 + Math.floor(daysBetween(fb, date) / 7);
}
export function weekRange(p, w) {
  if (w === 0) return { from: p.start, to: addDays(firstBoundary(p), -1) };
  const from = addDays(firstBoundary(p), 7 * (w - 1));
  return { from, to: addDays(from, 6) };
}

// ---- Pause (blocco / sospensione) ----
// Una pausa aperta (end null) vale fino alla riattivazione: copre ogni giorno dal suo inizio.
export const pauseOn = (p, date) => (p.pauses || []).find(z => z.start <= date && (!z.end || date <= z.end)) || null;
// Settimane toccate da pause; per quelle aperte si conta fino a `upto` (di solito oggi).
export function pausedWeeks(p, upto) {
  const set = new Set();
  for (const z of p.pauses || []) {
    const end = z.end || upto;
    if (end < z.start) continue;
    for (let w = Math.max(0, weekIndex(p, z.start)); w <= weekIndex(p, end); w++) set.add(w);
  }
  return set;
}
// Fine effettiva: fine prevista + 7 giorni per ogni settimana toccata da pause (fino a quella fine).
export function effectiveEnd(p, today) {
  const paused = pausedWeeks(p, today);
  let shift = 0;
  for (let i = 0; i < 520; i++) {
    const endW = weekIndex(p, addDays(p.plannedEnd, 7 * shift));
    const n = [...paused].filter(w => w <= endW).length;
    if (n === shift) break;
    shift = n;
  }
  return { date: addDays(p.plannedEnd, 7 * shift), shiftWeeks: shift };
}
// Ultima settimana con progressione: fine effettiva o giorno prima del termine manuale.
function lastWeek(p, today) {
  const ends = [weekIndex(p, effectiveEnd(p, today).date)];
  if (p.terminatedAt) ends.push(weekIndex(p, addDays(p.terminatedAt, -1)));
  return Math.max(0, Math.min(...ends));
}
// Livello della settimana w: settimane precedenti senza pause, fino all'ultima settimana e al tetto.
export function levelFor(p, w, today) {
  const paused = pausedWeeks(p, today), upTo = Math.min(w, lastWeek(p, today));
  let steps = 0;
  for (let k = 0; k < upTo; k++) if (!paused.has(k)) steps++;
  return p.maxChangeWeeks != null ? Math.min(steps, p.maxChangeWeeks) : steps;
}
export const kcalFor = (p, code, level) => {
  const t = (p.dayTypes || []).find(x => x.code === code);
  return t ? Math.max(0, t.kcal + signedDelta(p) * level) : null;
};

export function statusOn(p, date, today) {
  if (date < p.start) return 'inactive';
  if (p.terminatedAt && date >= p.terminatedAt) return 'terminated';
  if (date > effectiveEnd(p, today).date) return 'terminated';
  const z = pauseOn(p, date);
  return z ? (z.kind === 'suspend' ? 'suspended' : 'blocked') : 'active';
}

// ---- Tipologia del giorno ----
// explicit: Map data → codice; scheduled: attività del Planning in programma quel giorno.
export function resolveType(p, date, weekday, vac, explicit, scheduled) {
  const codes = p.dayTypes.map(t => t.code);
  if (vac && p.vacationKcal != null) return { type: VACATION, source: 'vacation', tasks: [] };
  const ex = explicit?.get(date);
  if (ex && codes.includes(ex)) return { type: ex, source: 'explicit', tasks: [] };
  for (const t of p.dayTypes) {
    const hit = scheduled.filter(a => (t.taskIds || []).includes(a.taskId));
    if (hit.length) return { type: t.code, source: 'activity', tasks: hit };
  }
  const pat = p.pattern?.[weekday];
  if (pat && codes.includes(pat)) return { type: pat, source: 'pattern', tasks: [] };
  return { type: p.defaultType, source: 'default', tasks: [] };
}

// ---- Interfaccia per il Planning (e per la vista Dieta) ----
// s = { protocol, explicit: Map, tasks, periods, snapshots: Map 'protocolId|settimana' → fotografia, today }
// Restituisce tipologia, fonte, kcal, settimana dietetica e stato del giorno; null senza dieta.
export function dietDay(s, date) {
  const p = s.protocol;
  if (!p) return null;
  const w = weekIndex(p, date);
  const snap = w >= 0 ? s.snapshots?.get(`${p.id}|${w}`) : null;
  const frozen = snap?.days.find(d => d.date === date);
  if (frozen) return { ...frozen, week: w, weekNumber: w + 1, frozen: true };
  const status = statusOn(p, date, s.today), wd = weekdayIndex(date), vac = isVacation(s.periods || [], date);
  const { type, source, tasks } = resolveType(p, date, wd, vac, s.explicit, tasksFor(s.tasks || [], date, wd, vac));
  let kcal = null, level = null;
  if (status !== 'inactive' && status !== 'suspended') {
    if (type === VACATION) kcal = p.vacationKcal;
    else {
      // Bloccata: kcal ferme al livello della settimana in cui è iniziato il blocco.
      const z = status === 'blocked' ? pauseOn(p, date) : null;
      level = levelFor(p, z ? weekIndex(p, z.start) : w, s.today);
      kcal = kcalFor(p, type, level);
    }
  }
  return { date, week: w, weekNumber: w + 1, status, type, source, kcal, level, tasks: tasks.map(t => t.title), frozen: false };
}
// Riepilogo per la vista: settimana N di M, fine effettiva, kcal correnti per tipologia.
export function dietSummary(s) {
  const p = s.protocol, today = s.today;
  if (!p) return null;
  const end = effectiveEnd(p, today), w = weekIndex(p, today), status = statusOn(p, today, today);
  const z = status === 'blocked' ? pauseOn(p, today) : null;
  const level = levelFor(p, Math.max(0, z ? weekIndex(p, z.start) : w), today);
  return {
    status, week: w, weekNumber: w + 1, totalWeeks: weekIndex(p, end.date) + 1, end: end.date, shiftWeeks: end.shiftWeeks,
    level, capped: p.maxChangeWeeks != null && level >= p.maxChangeWeeks, delta: signedDelta(p),
    kcalByType: Object.fromEntries(p.dayTypes.map(t => [t.code, kcalFor(p, t.code, level)])), pause: pauseOn(p, today)
  };
}

// ---- Storico immutabile ----
// Fotografie delle settimane concluse (fine < oggi) non ancora salvate. Mai ricalcolate dopo.
export function weeksToFreeze(s) {
  const p = s.protocol, out = [];
  if (!p || s.today <= p.start) return out;
  const stop = weekIndex(p, addDays(s.today, -1));
  const endW = weekIndex(p, effectiveEnd(p, s.today).date);
  for (let w = 0; w <= Math.min(stop, endW); w++) {
    const key = `${p.id}|${w}`, r = weekRange(p, w);
    if (s.snapshots?.has(key) || r.to >= s.today) continue;
    const days = [];
    for (let d = r.from; d <= r.to; d = addDays(d, 1)) {
      const x = dietDay({ ...s, snapshots: null }, d);
      days.push({ date: d, status: x.status, type: x.type, source: x.source, kcal: x.kcal, tasks: x.tasks });
    }
    const level = levelFor(p, w, s.today);
    out.push({ key, protocolId: p.id, week: w, from: r.from, to: r.to, frozenAt: s.today,
      paused: pausedWeeks(p, s.today).has(w), level, delta: signedDelta(p),
      kcalByType: Object.fromEntries(p.dayTypes.map(t => [t.code, kcalFor(p, t.code, level)])), days });
  }
  return out;
}

// ---- Azioni sullo stato (restituiscono una nuova configurazione) ----
export const pauseFrom = (p, kind, today) => pauseOn(p, today) ? p : { ...p, pauses: [...(p.pauses || []), { kind, start: today, end: null }] };
// Riattiva da oggi: la pausa aperta si chiude a ieri (o sparisce se era iniziata oggi).
export function resumeFrom(p, today) {
  const pauses = (p.pauses || []).flatMap(z => z.end ? [z] : z.start >= today ? [] : [{ ...z, end: addDays(today, -1) }]);
  return { ...p, pauses };
}
export const terminateFrom = (p, today) => ({ ...p, terminatedAt: today, pauses: resumeFrom(p, today).pauses });

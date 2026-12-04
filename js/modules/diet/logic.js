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
// - Dieta tolta (`removedAt`): da quel giorno in poi nessun dato (dietDay → null); i giorni precedenti della
//   settimana in corso vengono fotografati come settimana parziale, lo storico resta intatto.
import { addDays, parseKey, weekdayIndex } from '../../core/dates.js';
import { tasksFor } from '../routine/logic.js';
import { isVacation } from '../planning/logic.js';

export const DIET_TYPES = [['surplus', 'Surplus'], ['deficit', 'Deficit'], ['maintenance', 'Mantenimento']];
export const STATUS_LABELS = { inactive: 'Non iniziata', active: 'Attiva', suspended: 'Sospesa', blocked: 'Bloccata', terminated: 'Terminata', removed: 'Tolta' };
export const DEFAULT_REMINDER_DAYS = 7;
export const SOURCE_LABELS = { vacation: 'vacanza', explicit: 'scelta a mano', activity: 'da attività', pattern: 'schema settimanale', default: 'predefinita' };
export const VACATION = 'VACANZA';
export const defaultDayTypes = () => [
  { code: 'PESI', kcal: 2600, taskIds: [] }, { code: 'COMBAT', kcal: 2500, taskIds: [] }, { code: 'REST', kcal: 2200, taskIds: [] }
];
const D = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const CODE = /^[A-Z0-9][A-Z0-9 _-]{0,15}$/;
// Codice tipologia come lo scrive l'utente → forma salvata: maiuscole, senza accenti ("più" → "PIU"), spazi compattati.
export const normalizeCode = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim().replace(/\s+/g, ' ');
// Codici rinominati in modifica (stessa posizione nell'elenco, codice diverso): vecchio → nuovo.
// Serve a riportare sul nuovo codice le scelte "a mano" dei giorni non ancora fotografati.
export function codeRenames(before = [], after = []) {
  const m = new Map();
  before.forEach((t, i) => { const n = after[i]?.code; if (t?.code && n && n !== t.code && !after.some(x => x.code === t.code)) m.set(t.code, n); });
  return m;
}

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
  if (codes.some(c => !c)) er.push('Scrivi il codice di ogni tipologia (es. PESI).');
  else if (codes.some(c => !CODE.test(c) || c === VACATION)) er.push('Codici tipologia: lettere maiuscole o numeri (es. PESI), VACANZA è riservato.');
  if (new Set(codes).size !== codes.length) er.push('Ogni tipologia deve avere un codice diverso.');
  if ((p.dayTypes || []).some(t => !intOk(t.kcal, 1))) er.push('Le kcal di ogni tipologia sono un intero maggiore di zero.');
  if (!codes.includes(p.defaultType)) er.push('Scegli la tipologia predefinita.');
  if ((p.pattern || []).some(c => c && !codes.includes(c))) er.push('Lo schema settimanale usa una tipologia che non esiste.');
  if (p.vacationKcal != null && !intOk(p.vacationKcal, 1)) er.push('Le kcal della Dieta Vacanza sono un intero maggiore di zero.');
  if (p.reminderDays != null && (!intOk(p.reminderDays, 0) || p.reminderDays > 60)) er.push('Il preavviso di fine dieta va da 0 a 60 giorni.');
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
  if (p.removedAt && date >= p.removedAt) return 'removed';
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
// Dati di un giorno per Dieta e Planning. null quando quel giorno la dieta non dà dati attivi:
// nessuna dieta, settimana eliminata dallo storico, dieta tolta o terminata/conclusa (dopo la fine nessun obiettivo).
// Le fotografie restano intatte: un giorno fotografato come "terminata" semplicemente non si mostra come attivo.
export function dietDay(s, date) {
  const p = s.protocol;
  if (!p) return null;
  const w = weekIndex(p, date);
  const snap = w >= 0 ? s.snapshots?.get(`${p.id}|${w}`) : null;
  if (snap?.deleted) return null;
  const frozen = Array.isArray(snap?.days) ? snap.days.find(d => d.date === date) : null;
  if (frozen) return frozen.status === 'terminated' || frozen.status === 'removed' ? null : { ...frozen, week: w, weekNumber: w + 1, frozen: true };
  const d = liveDay(s, date);
  return d && d.status !== 'terminated' ? d : null;
}
// Calcolo "dal vivo" (senza fotografie): serve anche a fotografare l'ultima settimana, giorni dopo la fine compresi.
function liveDay(s, date) {
  const p = s.protocol, w = weekIndex(p, date);
  const status = statusOn(p, date, s.today);
  if (status === 'removed') return null; // dieta tolta: da quel giorno nessun dato
  const wd = weekdayIndex(date), vac = isVacation(s.periods || [], date);
  const { type, source, tasks } = resolveType(p, date, wd, vac, s.explicit, tasksFor(s.tasks || [], date, wd, vac));
  let kcal = null, level = null;
  if (status === 'active' || status === 'blocked') { // non iniziata, sospesa o terminata: nessun obiettivo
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
  if (p.removedAt && today >= p.removedAt) return { status: 'removed', removedAt: p.removedAt };
  const end = effectiveEnd(p, today), w = weekIndex(p, today), status = statusOn(p, today, today);
  const z = status === 'blocked' ? pauseOn(p, today) : null;
  const level = levelFor(p, Math.max(0, z ? weekIndex(p, z.start) : w), today);
  return {
    status, week: w, weekNumber: w + 1, totalWeeks: weekIndex(p, end.date) + 1, end: end.date, shiftWeeks: end.shiftWeeks,
    level, capped: p.maxChangeWeeks != null && level >= p.maxChangeWeeks, delta: signedDelta(p),
    kcalByType: Object.fromEntries(p.dayTypes.map(t => [t.code, kcalFor(p, t.code, level)])), pause: pauseOn(p, today)
  };
}

// ---- Fase della dieta (per Oggi e per l'etichetta "Corrente" dello Storico) ----
// 'current' solo se la dieta è davvero in corso oggi: non tolta, non terminata, non archiviata e non oltre la fine
// effettiva (che già conta blocchi e sospensioni). Ordine: lo stato "più definitivo" vince.
export const PHASE_LABELS = { current: 'Corrente', upcoming: 'Programmata', terminated: 'Terminata', expired: 'Conclusa', removed: 'Tolta', archived: 'Non più in uso' };
export function dietPhase(p, today) {
  if (!p) return null;
  if (p.removedAt && p.removedAt <= today) return 'removed';
  if (p.terminatedAt && p.terminatedAt <= today) return 'terminated';
  if (today > effectiveEnd(p, today).date) return 'expired';
  if (p.archived) return 'archived';
  return today < p.start ? 'upcoming' : 'current';
}
// La dieta "in uso" (Oggi e Planning la seguono): corrente o programmata.
export const isLive = (p, today) => ['current', 'upcoming'].includes(dietPhase(p, today));

// ---- Storico immutabile ----
// Fotografie delle settimane concluse (fine < oggi) non ancora salvate. Mai ricalcolate dopo.
export function weeksToFreeze(s) {
  const p = s.protocol, out = [];
  // `cap` = primo giorno che non si può ancora fotografare: oggi, o il giorno in cui la dieta è stata tolta.
  const removed = p?.removedAt && p.removedAt <= s.today;
  const cap = removed ? p.removedAt : s.today;
  if (!p || cap <= p.start) return out;
  const stop = weekIndex(p, addDays(cap, -1));
  const endW = weekIndex(p, effectiveEnd(p, s.today).date);
  for (let w = 0; w <= Math.min(stop, endW); w++) {
    const key = `${p.id}|${w}`, r = weekRange(p, w);
    if (s.snapshots?.has(key)) continue;
    // Settimana interrotta dalla rimozione: si conservano i giorni già passati (settimana parziale).
    const partial = r.to >= cap;
    if (partial && !removed) continue;
    const to = partial ? addDays(cap, -1) : r.to;
    const days = [];
    for (let d = r.from; d <= to; d = addDays(d, 1)) {
      const x = liveDay(s, d);
      days.push({ date: d, status: x.status, type: x.type, source: x.source, kcal: x.kcal, tasks: x.tasks });
    }
    const level = levelFor(p, w, s.today);
    out.push({ key, protocolId: p.id, protocolName: p.name, week: w, from: r.from, to, frozenAt: s.today, partial,
      paused: pausedWeeks(p, s.today).has(w), level, delta: signedDelta(p), vacationKcal: p.vacationKcal ?? null,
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
// Togli la dieta da oggi: nessun dato da oggi in poi; pause aperte chiuse a ieri; storico intatto.
export const removeFrom = (p, today) => ({ ...p, removedAt: today, pauses: resumeFrom(p, today).pauses });
export const markSeen = (p, key) => (p.seenReminders || []).includes(key) ? p : { ...p, seenReminders: [...(p.seenReminders || []), key] };

// ---- Storico: righe pronte da mostrare, ricavate SOLO dalle fotografie (immutabili) ----
// Variazione di una settimana = differenza di livello rispetto alla settimana fotografata precedente × variazione salvata.
// Le settimane eliminate (e i record senza giorni, es. da un backup corrotto) non compaiono.
// La variazione si calcola solo rispetto alla settimana immediatamente precedente: dopo un buco resta null.
export function historyRows(snaps) {
  const sorted = [...snaps].filter(h => !h.deleted && Array.isArray(h.days)).sort((a, b) => a.week - b.week);
  return sorted.map((h, i) => {
    const prev = sorted[i - 1]?.week === h.week - 1 ? sorted[i - 1] : null;
    const count = st => h.days.filter(d => d.status === st).length;
    const vacDays = h.days.filter(d => d.type === VACATION);
    return { key: h.key, week: h.week, weekNumber: h.week + 1, from: h.from, to: h.to, partial: !!h.partial, paused: !!h.paused,
      level: h.level, delta: h.delta, change: prev ? (h.level - prev.level) * h.delta : h.week === 0 ? 0 : null, first: h.week === 0,
      kcalByType: h.kcalByType, vacationKcal: h.vacationKcal ?? vacDays[0]?.kcal ?? null, vacationDays: vacDays.length,
      blockedDays: count('blocked'), suspendedDays: count('suspended'), terminatedDays: count('terminated'), days: h.days };
  });
}

// ---- Pulizia dello storico ----
// Settimana eliminata = "lapide": stessa chiave, niente giorni. Resta salvata (anche nel backup) così la
// settimana non viene più fotografata di nuovo e i suoi giorni non vengono ricalcolati.
export const weekTombstone = (snap, today) => ({ key: snap.key, protocolId: snap.protocolId, protocolName: snap.protocolName,
  week: snap.week, from: snap.from, to: snap.to, deleted: true, deletedAt: today });
export const deletedWeeks = snaps => snaps.filter(h => h.deleted).length;

// ---- Promemoria in-app (nessuna notifica push): calcolati per oggi, chiusi uno per uno dall'utente ----
// Ogni avviso ha una chiave stabile: chiuso una volta non ricompare (salvata in `seenReminders`).
// Data con l'articolo corretto in italiano: "il 3 dicembre", "l'8 dicembre", "l'11 marzo", "il 1° maggio".
export function onDate(k, year = false) {
  const d = parseKey(k), n = d.getDate();
  const rest = d.toLocaleDateString('it-IT', year ? { month: 'long', year: 'numeric' } : { month: 'long' });
  return `${n === 8 || n === 11 ? "l'" : 'il '}${n === 1 ? '1°' : n} ${rest}`;
}
// "Dal 3 dicembre", "Dall'8 dicembre", "Dal 1° maggio".
export const fromDate = (k, year = false) => { const t = onDate(k, year); return t.startsWith("l'") ? `Dall'${t.slice(2)}` : `Dal ${t.slice(3)}`; };
export function reminders(p, today) {
  if (!p || (p.removedAt && today >= p.removedAt) || today < p.start) return [];
  const sum = dietSummary({ protocol: p, today }), out = [];
  const lead = p.reminderDays ?? DEFAULT_REMINDER_DAYS, left = daysBetween(today, sum.end);
  if (sum.status === 'terminated') {
    if (p.terminatedAt && p.terminatedAt <= today) out.push({ key: `term|${p.terminatedAt}`, tone: 'end', title: 'Dieta terminata',
      text: `Terminata ${onDate(p.terminatedAt)}: nessuna altra variazione automatica; dati e storico restano conservati.` });
    else out.push({ key: `end|${sum.end}`, tone: 'end', title: 'Dieta conclusa',
      text: `Fine raggiunta ${onDate(sum.end)}${sum.shiftWeeks ? ` (spostata di ${sum.shiftWeeks} sett.)` : ''}: le kcal restano all'ultimo livello, nessuna altra variazione.` });
  } else {
    if (left === 0) out.push({ key: `endtoday|${sum.end}`, tone: 'end', title: 'Ultimo giorno della dieta', text: `Oggi è la fine prevista${sum.shiftWeeks ? ' (già spostata dai blocchi)' : ''}.` });
    else if (left > 0 && left <= lead) out.push({ key: `endsoon|${sum.end}`, tone: 'soon', title: `Fine dieta tra ${left} ${left === 1 ? 'giorno' : 'giorni'}`,
      text: `Fine prevista ${onDate(sum.end)}${sum.shiftWeeks ? `, spostata di ${sum.shiftWeeks} sett. dai blocchi` : ''}.` });
    if (sum.pause) out.push({ key: `pause|${sum.pause.start}`, tone: 'pause', title: sum.pause.kind === 'suspend' ? 'Dieta sospesa' : 'Dieta bloccata',
      text: `${fromDate(sum.pause.start)}: ${sum.pause.kind === 'suspend' ? 'nessun obiettivo di kcal' : 'kcal ferme all\'ultimo valore'}, progressione ferma; fine ora prevista ${onDate(sum.end)}.` });
    else {
      // Ripresa della progressione nell'ultima settimana.
      const last = (p.pauses || []).filter(z => z.end && z.end < today).sort((a, b) => b.end.localeCompare(a.end))[0];
      if (last && daysBetween(last.end, today) <= 7) out.push({ key: `resume|${last.end}`, tone: 'ok', title: 'Progressione ripresa',
        text: `${fromDate(addDays(last.end, 1))} la dieta è di nuovo attiva; fine prevista ${onDate(sum.end)}.` });
      // Nuova settimana dietetica (dalla seconda in poi).
      if (sum.week > 0) {
        const prevLevel = levelFor(p, sum.week - 1, today), change = (sum.level - prevLevel) * signedDelta(p);
        const why = p.type === 'maintenance' ? 'mantenimento' : change ? `${change > 0 ? '+' : '−'}${Math.abs(change)} kcal` : sum.capped ? 'nessuna variazione: tetto raggiunto' : 'nessuna variazione dopo la pausa';
        out.push({ key: `week|${sum.week}`, tone: 'week', title: `Settimana ${sum.weekNumber} iniziata`,
          text: `${why}. ${p.dayTypes.map(t => `${t.code} ${sum.kcalByType[t.code]}`).join(', ')} kcal.` });
      }
    }
  }
  const seen = new Set(p.seenReminders || []);
  return out.filter(r => !seen.has(r.key));
}

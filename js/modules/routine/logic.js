// Attività del Planning (archivio "routine.tasks", invariato dalla v2). Tre tipologie, campo `plan`:
// - 'week'     Fissa: giorni della settimana; catena di versioni con decorrenza (modificare non altera lo storico).
// - 'temp'     Temporanea: dal giorno `start` al giorno `end` inclusi, giorni facoltativi (vuoto = tutti);
//              si modifica sul posto; compare anche nei giorni di vacanza.
// - 'vacation' Vacanza: ogni giorno di vacanza; versioni con decorrenza come le fisse.
// Orari: `time` = ora di inizio, obbligatoria solo per le Fisse (facoltativa per Temporanee e Vacanza);
// `endTime` sempre facoltativa: se c'è anche l'inizio deve venire dopo, da sola vale come "fino alle".
// I record precedenti senza orario o senza `endTime` restano validi: compaiono in fondo, "senza orario".
// Le date sono chiavi locali 'YYYY-MM-DD' (core/dates.js): si confrontano come stringhe, mai via UTC.
import { WEEKDAYS, addDays, weekdayIndex } from '../../core/dates.js';
import { currentVersions, editVersion as editPlan, endVersion as endPlan, isValidOn } from '../../core/versions.js';
export { currentVersions, editPlan, endPlan };

export const TYPES = [['week', 'Fissa'], ['temp', 'Temporanea'], ['vacation', 'Vacanza']];
const T = /^([01]\d|2[0-3]):[0-5]\d$/;
const D = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function validate(v) {
  const er = [];
  if (!v.title) er.push('Inserisci un titolo.');
  if (!v.time) { if (v.plan === 'week') er.push('Inserisci l\'ora di inizio.'); }
  else if (!T.test(v.time)) er.push('L\'ora di inizio non è valida (HH:MM).');
  if (v.endTime && !T.test(v.endTime)) er.push('L\'ora di fine non è valida (HH:MM).');
  else if (v.endTime && T.test(v.time || '') && v.endTime <= v.time) er.push('L\'ora di fine deve essere dopo l\'ora di inizio.');
  if (v.plan === 'week' && !v.days.length) er.push('Scegli almeno un giorno.');
  if (v.plan === 'temp') {
    if (!D.test(v.start || '') || !D.test(v.end || '')) er.push('Scegli la data di inizio e di fine.');
    else if (v.end < v.start) er.push('La data di fine non può precedere quella di inizio.');
  }
  if (!TYPES.some(t => t[0] === v.plan)) er.push('Scegli la tipologia.');
  return er;
}

// Ordine nella giornata: per ora di inizio, poi di fine; senza ora di inizio in fondo
// (prima quelle con un'ora di fine, "fino alle", poi quelle senza alcun orario).
export const byTime = (a, b) => (a.time || '99:99').localeCompare(b.time || '99:99')
  || (a.endTime || '99:99').localeCompare(b.endTime || '99:99') || a.order - b.order;

// È in programma il giorno `key` (giorno della settimana `weekday`, 0 = lunedì)? `vac` = giorno di vacanza.
export function activeOn(v, key, weekday, vac) {
  if (!v.active) return false;
  if (v.plan === 'temp') return v.start <= key && key <= v.end && (!v.days?.length || v.days.includes(weekday));
  if (!isValidOn(v, key)) return false;
  return v.plan === 'vacation' ? vac : !vac && v.days.includes(weekday);
}
export const tasksFor = (vs, key, weekday, vac = false) => vs.filter(v => activeOn(v, key, weekday, vac)).sort(byTime);
// Compatibilità: solo fisse ('week') o solo vacanza ('vacation').
export const planFor = (vs, plan, key, weekday) => vs.filter(v => v.plan === plan && activeOn(v, key, weekday, plan === 'vacation')).sort(byTime);

export const daysLabel = d => d.length === 7 ? 'Ogni giorno' : d.map(i => WEEKDAYS[i]).join(', ');
export const timeLabel = v => v.time ? `${v.time}${v.endTime ? `–${v.endTime}` : ''}` : v.endTime ? `fino alle ${v.endTime}` : 'senza orario';
// L'ora di inizio è obbligatoria solo per le attività fisse.
export const startRequired = plan => plan === 'week';
export const tempState = (v, today) => v.end < today ? 'conclusa' : v.start > today ? 'programmata' : 'in corso';

// Eliminare una temporanea: se è già iniziata si chiude a ieri (i giorni passati restano nello storico),
// se non è ancora iniziata o è già conclusa si elimina del tutto.
export function endTemp(cur, today) {
  if (cur.start >= today || cur.end < today) return { del: [cur.id] };
  return { put: [{ ...cur, end: addDays(today, -1) }] };
}

// ---- Duplica e "Trasforma in fissa" ----
// Valori precompilati per una NUOVA attività (nessun id): la scheda li mostra e si salvano come sempre.
export const duplicatePreset = v => ({
  plan: v.plan, title: `${v.title} (copia)`, time: v.time || '', endTime: v.endTime || '',
  days: [...(v.days || [])], start: v.start, end: v.end
});
// Da Temporanea o Vacanza a Fissa: stessi orari; giorni della temporanea, altrimenti tutti.
// L'ora di inizio, se manca, la chiede la scheda (per le Fisse è obbligatoria).
export const fixedPreset = v => ({
  plan: 'week', title: v.title, time: v.time || '', endTime: v.endTime || '',
  days: v.plan === 'temp' && v.days?.length ? [...v.days] : [0, 1, 2, 3, 4, 5, 6]
});

// ---- Sovrapposizioni orarie (avviso informativo, non blocca il salvataggio) ----
const ALL = [0, 1, 2, 3, 4, 5, 6];
const toMin = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
// Due fasce si sovrappongono se si intersecano; senza ora di fine un'attività è un istante:
// conta se coincide con l'altro inizio o cade dentro l'altra fascia.
export function timesOverlap(a, b) {
  if (!a.time || !b.time) return false;
  const as = toMin(a.time), bs = toMin(b.time);
  const ae = a.endTime ? toMin(a.endTime) : null, be = b.endTime ? toMin(b.endTime) : null;
  if (ae === null && be === null) return as === bs;
  if (ae === null) return as >= bs && as < be;
  if (be === null) return bs >= as && bs < ae;
  return as < be && bs < ae;
}
// Giorni della settimana in cui una temporanea cade davvero (intervalli brevi non coprono tutta la settimana).
function tempWeekdays(v) {
  const out = new Set();
  for (let k = v.start, i = 0; k <= v.end && i < 7; k = addDays(k, 1), i++) out.add(weekdayIndex(k));
  return [...out].filter(d => !v.days?.length || v.days.includes(d));
}
const weekdaysOf = v => v.plan === 'temp' ? tempWeekdays(v) : v.plan === 'week' ? v.days : ALL;
// Possono trovarsi nello stesso giorno? Vacanza solo con vacanza; temporanee con fisse e temporanee
// (fuori vacanza), purché abbiano un giorno in comune e, tra temporanee, date che si intersecano.
function canMeet(a, b, today) {
  if ((a.plan === 'vacation') !== (b.plan === 'vacation')) return false;
  if (a.plan === 'vacation') return true;
  if (!weekdaysOf(a).some(d => weekdaysOf(b).includes(d))) return false;
  if (a.plan === 'temp' && b.plan === 'temp') return a.start <= b.end && b.start <= a.end;
  const t = a.plan === 'temp' ? a : b.plan === 'temp' ? b : null;
  return !t || t.end >= today;
}
// Attività attive (versioni correnti) che si sovrappongono a `rec`, esclusa `rec` stessa.
export function findOverlaps(rec, all, today) {
  if (!rec.time) return [];
  return currentVersions(all).filter(o => o.active && o.taskId !== rec.taskId && (o.plan !== 'temp' || o.end >= today)
    && canMeet(rec, o, today) && timesOverlap(rec, o)).sort(byTime);
}

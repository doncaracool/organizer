// Attività del Planning (archivio "routine.tasks", invariato dalla v2). Tre tipologie, campo `plan`:
// - 'week'     Fissa: giorni della settimana; catena di versioni con decorrenza (modificare non altera lo storico).
// - 'temp'     Temporanea: dal giorno `start` al giorno `end` inclusi, giorni facoltativi (vuoto = tutti);
//              si modifica sul posto; compare anche nei giorni di vacanza.
// - 'vacation' Vacanza: ogni giorno di vacanza; versioni con decorrenza come le fisse.
// Orari: `time` = ora di inizio, obbligatoria solo per le Fisse (facoltativa per Temporanee e Vacanza);
// `endTime` sempre facoltativa: se c'è anche l'inizio deve venire dopo, da sola vale come "fino alle".
// I record precedenti senza orario o senza `endTime` restano validi: compaiono in fondo, "senza orario".
// Le date sono chiavi locali 'YYYY-MM-DD' (core/dates.js): si confrontano come stringhe, mai via UTC.
import { WEEKDAYS, addDays } from '../../core/dates.js';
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

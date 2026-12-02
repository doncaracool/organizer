// Note: logica pura (nessun accesso a IndexedDB).
// Voce (archivio `todo.items`):
//   { id, title, note, kind, due, repeat, every, createdOn, done, doneAt, doneOn, order }
//   kind   'todo' = spuntabile (anche senza campo: tutte le voci delle versioni precedenti) | 'note' = solo lettura
//   repeat quando compare nel Planning prima della scadenza: 'due' (solo il giorno, anche se il campo manca),
//          'daily', '2d', 'weekly', 'custom' (ogni `every` giorni, intero 1–365)
//   createdOn / doneOn = date locali (AAAA-MM-GG); doneAt resta l'istante come prima.
import { parseKey, dateKey, dayDiff } from '../../core/dates.js';

export const KINDS = [['todo', 'Spuntabile'], ['note', 'Solo lettura']];
export const FILTERS = [['all', 'Tutte'], ['todo', 'Spuntabili'], ['note', 'Solo lettura']];
export const REPEATS = [['due', 'Solo il giorno della scadenza'], ['daily', 'Ogni giorno'], ['2d', 'Ogni 2 giorni'], ['weekly', 'Ogni settimana'], ['custom', 'Ogni … giorni']];
export const EVERY_MAX = 365;
const STEP = { daily: 1, '2d': 2, weekly: 7 };

export const kindOf = i => i.kind === 'note' ? 'note' : 'todo';
export const isNote = i => kindOf(i) === 'note';
const repeatOf = i => REPEATS.some(r => r[0] === i.repeat) ? i.repeat : 'due';
// Passo in giorni (0 = solo il giorno della scadenza). "Ogni X" con X non valido (backup ritoccato) → solo scadenza.
export function stepOf(i) {
  const r = repeatOf(i);
  if (r === 'custom') return Number.isInteger(i.every) && i.every >= 1 && i.every <= EVERY_MAX ? i.every : 0;
  return STEP[r] || 0;
}
export function repeatLabel(i) {
  const n = stepOf(i);
  return !i.due || isNote(i) || !n ? '' : n === 1 ? 'ogni giorno' : n === 7 && repeatOf(i) === 'weekly' ? 'ogni settimana' : `ogni ${n} giorni`;
}
// Giorno (locale) in cui la voce è stata completata: doneOn, oppure ricavato dall'istante doneAt delle versioni precedenti.
export const doneDay = i => !i.done ? null : i.doneOn || (i.doneAt ? dateKey(new Date(i.doneAt)) : null);
// Giorno di creazione: createdOn, oppure da `order` (istante di creazione delle versioni precedenti); se manca nessun limite.
export function createdDay(i) {
  if (i.createdOn) return i.createdOn;
  return Number.isFinite(i.order) && i.order > 1e12 ? dateKey(new Date(i.order)) : null;
}

export function validate(i) {
  const er = [];
  if (!i.title) er.push(isNote(i) ? 'Scrivi il titolo della nota.' : 'Scrivi cosa devi fare o ricordare.');
  if (!KINDS.some(k => k[0] === kindOf(i))) er.push('Tipo non valido.');
  if (i.due && !/^\d{4}-\d{2}-\d{2}$/.test(i.due)) er.push('La data non è valida.');
  if (i.repeat === 'custom' && !(Number.isInteger(i.every) && i.every >= 1 && i.every <= EVERY_MAX)) er.push(`Scrivi ogni quanti giorni (numero intero da 1 a ${EVERY_MAX}).`);
  if (i.repeat && !REPEATS.some(r => r[0] === i.repeat)) er.push('Frequenza non valida.');
  return er;
}

// Filtro rapido della vista.
export const filterItems = (items, f) => f === 'todo' ? items.filter(i => !isNote(i)) : f === 'note' ? items.filter(isNote) : items;
export const counts = items => ({ all: items.length, todo: items.filter(i => !isNote(i)).length, note: items.filter(isNote).length });

const byOrder = (a, b) => a.order - b.order;
const byDue = (a, b) => a.due.localeCompare(b.due) || a.order - b.order;
// Sezioni delle voci spuntabili (le note in sola lettura sono a parte: readOnly).
export function sections(items, today) {
  const todos = items.filter(i => !isNote(i)), open = todos.filter(i => !i.done);
  return {
    overdue: open.filter(i => i.due && i.due < today).sort(byDue),
    today: open.filter(i => i.due === today).sort(byOrder),
    upcoming: open.filter(i => i.due > today).sort(byDue),
    nodate: open.filter(i => !i.due).sort(byOrder),
    done: todos.filter(i => i.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || '')),
    readOnly: items.filter(isNote).sort((a, b) => b.order - a.order)
  };
}
// Da evidenziare: spuntabili scadute + per oggi (non completate).
export const dueCount = (items, today) => items.filter(i => !isNote(i) && !i.done && i.due && i.due <= today).length;
export function dueLabel(due, today) {
  if (!due) return '';
  const diff = dayDiff(today, due);
  if (diff === 0) return 'Oggi';
  if (diff === 1) return 'Domani';
  if (diff === -1) return 'Scaduta ieri';
  if (diff < 0) return `Scaduta da ${-diff} giorni`;
  return parseKey(due).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
}

// ---- Planning ----
// Una voce compare nel Planning il giorno `date` (locale) se è spuntabile, ha una scadenza e:
//  - non è completata: date tra il giorno di creazione e la scadenza (inclusi), a passi contati all'indietro dalla
//    scadenza (così il giorno della scadenza c'è sempre); "solo scadenza" = solo quel giorno. Dopo la scadenza no.
//  - è completata: solo nel giorno in cui è stata completata (si vede spuntata), poi sparisce.
export function showsOn(i, date) {
  if (isNote(i) || !i.due) return false;
  if (i.done) return doneDay(i) === date;
  const left = dayDiff(date, i.due), from = createdDay(i), n = stepOf(i);
  if (left < 0 || (from && date < from)) return false;
  return n ? left % n === 0 : left === 0;
}
// Scade proprio in quel giorno (data locale): voce prioritaria, non un semplice promemoria.
export const dueOn = (i, date) => !isNote(i) && i.due === date;
// Ordine nel Planning: 0 = scade quel giorno e da fare (in cima), 1 = promemoria da fare, 2 = già spuntata (in fondo).
const rank = (i, date) => i.done ? 2 : dueOn(i, date) ? 0 : 1;
// Scadenze aperte proprio in quel giorno (non promemoria): servono a evidenziare il giorno nella Settimana del Planning.
// Spuntata o eliminata → non conta più; vale anche per un giorno passato con la voce ancora aperta (scaduta).
export const dueCountOn = (items, date) => (items || []).filter(i => dueOn(i, date) && !i.done).length;
// Voci del giorno per il Planning, già pronte da mostrare. Prima quelle che scadono quel giorno (urgent: "Scade oggi"),
// poi i promemoria di avvicinamento (ricorrenza), per scadenza più vicina.
// `today` (data locale di oggi) serve solo all'etichetta: "Scade oggi" se il giorno mostrato è oggi, altrimenti
// "Scade questo giorno" (giorni passati o futuri della Settimana).
export function notesOn(items, date, today = date) {
  const longDate = k => parseKey(k).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'short' });
  return (items || []).filter(i => showsOn(i, date))
    .sort((a, b) => rank(a, date) - rank(b, date) || a.due.localeCompare(b.due) || a.order - b.order)
    .map(i => {
      const urgent = dueOn(i, date);
      const tag = urgent ? (date === today ? 'Scade oggi' : 'Scade questo giorno') : '';
      return { kind: 'note', id: i.id, title: i.title, done: !!i.done, urgent, tag,
        sub: [urgent ? tag : `Promemoria · scade ${longDate(i.due)}`, repeatLabel(i), i.note].filter(Boolean).join(' · ') };
    });
}
// Spunta (da Note o dal Planning): `date` = giorno in cui risulta fatta. Togliere la spunta riapre la voce.
export const setDone = (i, done, date, now = new Date()) =>
  ({ ...i, done, doneAt: done ? now.toISOString() : null, doneOn: done ? date : null }); // doneAt è un istante (come prima), non una data

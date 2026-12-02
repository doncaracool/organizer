// Interfaccia del modulo Note per gli altri moduli (Planning). Nessuna logica di calendario fuori da qui e logic.js.
import * as repo from './repo.js';
import { notesOn as on, setDone, dueCountOn } from './logic.js';

export const loadNotes = () => repo.list();
// Voci spuntabili con scadenza da mostrare in una data locale: [{ kind: 'note', id, title, sub, done }].
export const notesOn = (items, date, today) => on(items, date, today);
// Quante voci aperte scadono esattamente in quella data locale (evidenziazione del giorno nella Settimana).
export const dueCount = (items, date) => dueCountOn(items, date);
// Spunta dal Planning: completa (o riapre) la voce anche in Note. `date` = giorno selezionato nel Planning.
export async function setNoteDone(id, done, date) {
  const it = (await repo.list()).find(i => i.id === id);
  if (!it) throw new Error('voce non trovata: ricarica la pagina');
  await repo.save(setDone(it, done, date));
  window.dispatchEvent(new Event('badges'));
}

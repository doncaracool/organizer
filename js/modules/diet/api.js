// Interfaccia del modulo Dieta verso gli altri moduli (oggi il Planning).
// Nessuna formula qui: kcal, settimane dietetiche, priorità e stati vengono SOLO da logic.js (dietDay).
// Chi la usa passa il proprio contesto { tasks, periods, today } e riceve i dati del giorno pronti da mostrare.
import * as repo from './repo.js';
import { dietDay, weeksToFreeze, STATUS_LABELS, SOURCE_LABELS, VACATION } from './logic.js';
import { parseKey } from '../../core/dates.js';
import { supplementsOn as suppsOn } from './supplements.js';
import { openSheet, closeSheet, sheetAction, esc } from '../../core/ui.js';

// Legge la dieta corrente, le tipologie scelte a mano e lo storico; fotografa le settimane concluse mancanti
// (così ogni vista vede gli stessi giorni "congelati"). Restituisce { protocol, explicit, snapshots }.
export async function loadDiet(ctx) {
  const [ps, dt, ws] = await Promise.all([repo.listProtocols(), repo.listDayTypes(), repo.listSnapshots()]);
  const parts = { protocol: repo.currentProtocol(ps), explicit: new Map(dt.map(x => [x.date, x.code])), snapshots: new Map(ws.map(x => [x.key, x])) };
  const fresh = weeksToFreeze({ ...parts, ...ctx });
  if (fresh.length) { await repo.addSnapshots(fresh); fresh.forEach(x => parts.snapshots.set(x.key, x)); }
  return parts;
}

// Dati di un giorno per la vista (funzione pura): quelli di dietDay più etichette e "si può modificare?".
// null se non c'è nessuna dieta.
export function dayInfo(parts, ctx, date) {
  const d = parts?.protocol ? dietDay({ ...parts, ...ctx }, date) : null;
  if (!d) return null;
  return { ...d, typeLabel: d.type === VACATION ? 'Vacanza' : d.type, statusLabel: STATUS_LABELS[d.status], sourceLabel: SOURCE_LABELS[d.source] || '',
    start: parts.protocol.start, editable: !d.frozen && date >= parts.protocol.start };
}

// Scheda "tipologia del giorno" (la stessa nella vista Dieta e nel Planning).
// getState() = { protocol, explicit, snapshots, tasks, periods, today }; done = ricarica chi l'ha aperta.
export function dietDayForm(getState, date, done) {
  const s = getState(), p = s.protocol, d = p ? dietDay(s, date) : null;
  if (!d) throw new Error(p ? 'nessuna dieta attiva in questo giorno' : 'nessuna dieta impostata');
  if (d.frozen) throw new Error('questo giorno è in una settimana già conclusa e fotografata: non si modifica');
  const cur = s.explicit.get(date) || '';
  const title = parseKey(date).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  const sh = openSheet(`<h2>${title}</h2>
    <p class="hint">Ora: ${d.type === VACATION ? 'Vacanza' : esc(d.type)} (${SOURCE_LABELS[d.source]}). La scelta a mano vince su attività e schema; la vacanza resta prioritaria.</p>
    <div class="chips wrapchips">${[['', 'Automatica'], ...p.dayTypes.map(x => [x.code, x.code])].map(([c, n]) => `<label class="chip"><input type="radio" name="code" value="${esc(c)}"${c === cur ? ' checked' : ''}><span>${esc(n)}</span></label>`).join('')}</div>
    <p class="err" role="alert"></p><div class="btns"><button class="btn pri" id="save">Salva</button></div>`);
  sh.querySelector('#save').onclick = sheetAction(sh, async () => {
    await repo.setDayType(date, sh.querySelector('[name=code]:checked')?.value || null);
    closeSheet(); await done();
  });
}

// ---- Integratori per gli altri moduli (Planning) ----
// Elenco grezzo delle versioni (serve a chi poi chiede i singoli giorni con supplementsOn).
export const loadSupplements = () => repo.listSupplements();
// Integratori previsti in una data locale, raggruppati per pasto: [{ moment, label, items: [{ id, name, dose, note }] }].
// `id` = identità stabile (taskId): le spunte del Planning restano valide anche se l'integratore viene modificato.
export const supplementsOn = (list, date) => suppsOn(list || [], date);

// Etichetta "Corrente" e allineamento Oggi / Planning / Storico (v29).
// "Corrente" solo per una dieta davvero in corso oggi: non tolta, non terminata, non archiviata e non oltre la fine effettiva.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeIDB } from './fake-idb.js';
import { dietPhase, isLive, terminateFrom, removeFrom, pauseFrom, weeksToFreeze, PHASE_LABELS } from '../js/modules/diet/logic.js';
import { loadDiet, dayInfo } from '../js/modules/diet/api.js';
import { dietLine } from '../js/modules/planning/diet.js';
import { dateKey, addDays, weekStart } from '../js/core/dates.js';

const P = (o = {}) => ({ id: 'd1', name: 'Massa', type: 'surplus', start: '2026-11-23', plannedEnd: '2027-01-03', weekStartDay: 0,
  delta: 100, maxChangeWeeks: null, defaultType: 'REST', pattern: ['PESI', 'COMBAT', 'PESI', 'COMBAT', 'PESI', 'REST', 'REST'],
  dayTypes: [{ code: 'PESI', kcal: 2600, taskIds: [] }, { code: 'COMBAT', kcal: 2500, taskIds: [] }, { code: 'REST', kcal: 2200, taskIds: [] }],
  vacationKcal: null, pauses: [], terminatedAt: null, removedAt: null, seenReminders: [], createdAt: '2026-11-20T00:00:00Z', ...o });
const T = '2026-12-02';
const ctx = (today = T) => ({ tasks: [], periods: [], today });

test('fase: in corso → Corrente; terminata, tolta, scaduta, archiviata → mai Corrente', () => {
  assert.equal(dietPhase(P(), T), 'current');
  assert.equal(dietPhase(terminateFrom(P(), T), T), 'terminated');        // terminata oggi: già non più corrente
  assert.equal(dietPhase(removeFrom(P(), T), T), 'removed');
  assert.equal(dietPhase(P({ start: '2026-09-07', plannedEnd: '2026-11-29' }), T), 'expired'); // inserita già scaduta
  assert.equal(dietPhase(P({ archived: true }), T), 'archived');
  assert.equal(dietPhase(P({ start: '2026-12-14' }), T), 'upcoming');
  assert.equal(dietPhase(P(), '2027-01-03'), 'current');                   // ultimo giorno ancora in corso
  assert.equal(dietPhase(P(), '2027-01-04'), 'expired');
  // blocco: la fine si sposta di una settimana e la dieta resta corrente (bloccata) oltre la fine prevista
  const b = pauseFrom(P(), 'block', '2026-11-30');
  assert.equal(dietPhase(b, '2027-01-08'), 'current');
  // stato più definitivo vince: tolta e scaduta insieme → Tolta
  assert.equal(dietPhase(removeFrom(P({ archived: true }), '2026-12-01'), '2027-02-01'), 'removed');
  assert.deepEqual([isLive(P(), T), isLive(P({ start: '2026-12-14' }), T), isLive(terminateFrom(P(), T), T)], [true, true, false]);
  assert.equal(PHASE_LABELS.current, 'Corrente'); assert.equal(PHASE_LABELS.removed, 'Tolta'); assert.equal(PHASE_LABELS.terminated, 'Terminata');
});

test('Planning: nessun dato attivo da quando è terminata, tolta o scaduta; i giorni passati restano', () => {
  const parts = p => ({ protocol: p, explicit: new Map(), snapshots: new Map() });
  const term = terminateFrom(P(), T);
  assert.equal(dayInfo(parts(term), ctx(), T), null); assert.equal(dayInfo(parts(term), ctx(), '2026-12-10'), null);
  assert.equal(dayInfo(parts(term), ctx(), '2026-12-01').status, 'active');
  const rem = removeFrom(P(), T);
  assert.equal(dayInfo(parts(rem), ctx(), '2026-12-05'), null);
  const old = P({ start: '2026-09-07', plannedEnd: '2026-11-29' });
  assert.equal(dayInfo(parts(old), ctx(), T), null); assert.equal(dietLine(dayInfo(parts(old), ctx(), T)), '');
  assert.ok(dayInfo(parts(old), ctx(), '2026-11-29').kcal > 0);        // ultimo giorno del periodo: storico
  // fotografie intatte: la settimana del termine conserva tutti i suoi giorni, quelli dopo la fine senza kcal
  const snaps = weeksToFreeze({ ...parts(terminateFrom(P(), '2026-11-26')), ...ctx() });
  const w0 = snaps.find(x => x.week === 0);
  assert.equal(w0.days.length, 7);
  assert.deepEqual(w0.days.map(d => d.status === 'terminated'), [false, false, false, true, true, true, true]);
  assert.ok(w0.days.filter(d => d.status === 'terminated').every(d => d.kcal == null));
  const map = new Map(snaps.map(x => [x.key, x]));
  assert.equal(dayInfo({ ...parts(terminateFrom(P(), '2026-11-26')), snapshots: map }, ctx(), '2026-11-27'), null);
  assert.equal(dayInfo({ ...parts(terminateFrom(P(), '2026-11-26')), snapshots: map }, ctx(), '2026-11-24').frozen, true);
});

// ---- Vista reale (senza browser): Oggi e Storico disegnati su un contenitore finto ----
let repo;
async function view(protocols, weeks = [], supps = []) {
  globalThis.indexedDB = fakeIDB();
  globalThis.window = { dispatchEvent() {}, scrollTo() {} };
  const db = await import('../js/core/db.js');
  repo = await import('../js/modules/diet/repo.js');
  const r = await import('../js/modules/routine/repo.js'), pl = await import('../js/modules/planning/repo.js'), su = await import('../js/modules/supplements/repo.js');
  await db.initDb([{ name: 'meta', keyPath: 'k' }, ...r.stores, ...pl.stores, ...su.stores, ...repo.stores]);
  await repo.importData({ protocols, weeks }); await su.importData({ items: supps });
  const root = { innerHTML: '', contains: () => true };
  await (await import('../js/modules/diet/view.js')).mount(root);
  const tap = async sel => { const m = /data-(\w+)="([^"]*)"/.exec(sel); await root.onclick({ target: { closest: () => ({ dataset: { [m[1]]: m[2] } }) } }); };
  return { root, history: async () => { await tap('data-mode="history"'); return root.innerHTML; },
    supps: async () => { await tap('data-mode="supps"'); return root.innerHTML; } };
}
// Date relative a oggi (la vista usa la data locale reale).
const today = dateKey(new Date()), mon = weekStart(today);
const live = (o = {}) => P({ start: addDays(mon, -14), plannedEnd: addDays(mon, 27), ...o });
const phases = html => [...html.matchAll(/data-phase="(\w+)"/g)].map(m => m[1]);

test('vista: dieta in corso → Oggi la mostra e lo Storico dice "Corrente"', async () => {
  const v = await view([live()]);
  assert.match(v.root.innerHTML, /class="dcard/); assert.doesNotMatch(v.root.innerHTML, /Nessuna dieta attiva/);
  const h = await v.history();
  assert.deepEqual(phases(h), ['current']); assert.match(h, />Corrente</); assert.match(h, /Elimina la dieta corrente/);
});

test('vista: in corso → terminata: Oggi "Nessuna dieta attiva", Storico "Terminata", mai "Corrente"', async () => {
  const v = await view([terminateFrom(live(), today)]);
  assert.match(v.root.innerHTML, /Nessuna dieta attiva/); assert.match(v.root.innerHTML, /è stata terminata/);
  assert.doesNotMatch(v.root.innerHTML, /class="dcard/);
  const h = await v.history();
  assert.deepEqual(phases(h), ['terminated']); assert.doesNotMatch(h, /Corrente|dieta corrente/);
  assert.match(h, /terminata (il|l')/);
});

test('vista: in corso → tolta: Oggi "Nessuna dieta attiva", Storico "Tolta"', async () => {
  const v = await view([removeFrom(live(), today)]);
  assert.match(v.root.innerHTML, /Nessuna dieta attiva/); assert.match(v.root.innerHTML, /è stata tolta/);
  const h = await v.history();
  assert.deepEqual(phases(h), ['removed']); assert.doesNotMatch(h, /Corrente/);
});

test('vista: tolta la dieta e inserita una già scaduta → "Conclusa", nessuna dieta attiva', async () => {
  const expired = P({ id: 'd2', name: 'Vecchia', start: addDays(mon, -84), plannedEnd: addDays(mon, -8), createdAt: '2026-12-01T00:00:00Z' });
  const v = await view([removeFrom(live({ createdAt: '2026-11-01T00:00:00Z' }), today), expired]);
  assert.match(v.root.innerHTML, /Nessuna dieta attiva/); assert.match(v.root.innerHTML, /si è conclusa/);
  assert.match(v.root.innerHTML, /Modifica le date di questa dieta/);
  // le settimane della dieta scaduta si fotografano come storico, senza ricalcoli successivi
  const snaps = (await repo.listSnapshots()).filter(x => x.protocolId === 'd2');
  assert.equal(snaps.length, 11);
  const h = await v.history();
  assert.deepEqual(phases(h), ['expired', 'removed']); assert.doesNotMatch(h, /Corrente/);
});

test('vista: dieta sostituita da una più recente → "Non più in uso"; la nuova è "Corrente"', async () => {
  const v = await view([live({ createdAt: '2026-11-01T00:00:00Z' }), live({ id: 'd2', name: 'Nuova', createdAt: '2026-11-30T00:00:00Z' })]);
  assert.deepEqual(phases(await v.history()), ['current', 'archived']);
});

test('vista: Integratori dentro Dieta (sezione dedicata e riepilogo di oggi), anche senza nessuna dieta', async () => {
  const wd = (new Date().getDay() + 6) % 7, days = Array(7).fill(null); days[wd] = 2;
  const sup = { id: 's1', taskId: 't1', order: 1, name: 'Magnesio', qty: 1, unit: 'compresse', moment: 'cena', days,
    note: '', active: true, validFrom: addDays(today, -3), validTo: null };
  const off = { ...sup, id: 's2', taskId: 't2', name: 'Ferro', days: Array(7).fill(true), active: false };
  const v = await view([], [], [sup, off]);
  assert.match(v.root.innerHTML, /Nessuna dieta impostata/);
  assert.match(v.root.innerHTML, /Integratori di oggi/); assert.match(v.root.innerHTML, /Magnesio \(2 compresse\)/);
  assert.match(v.root.innerHTML, /data-mode="supps"/);
  const h = await v.supps();
  assert.match(h, /<h3>Cena<\/h3>/); assert.match(h, /data-supp="s1"/); assert.match(h, /quantità variabile/);
  assert.match(h, /Sospesi \(1\)/); assert.match(h, /data-addsupp/);
});

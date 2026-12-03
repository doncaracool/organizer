// v34: nel Planning le "Note in scadenza" stanno in cima al giorno, prima di Attività e Integratori.
// Test sulla vista vera (senza browser): Planning montato su un contenitore finto, con dati reali nei vari archivi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeIDB } from './fake-idb.js';
import { dateKey, addDays, weekdayIndex } from '../js/core/dates.js';

const today = dateKey(new Date()), tomorrow = addDays(today, 1);
let root, tap;
async function mountPlanning(notes, { tasks = true } = {}) {
  globalThis.indexedDB = fakeIDB();
  globalThis.window = { dispatchEvent() {}, addEventListener() {}, scrollTo() {} };
  globalThis.document = { hidden: false };
  const db = await import('../js/core/db.js');
  const mods = await Promise.all(['routine', 'planning', 'supplements', 'todo'].map(m => import(`../js/modules/${m}/repo.js`)));
  const diet = await import('../js/modules/diet/repo.js');
  await db.initDb([{ name: 'meta', keyPath: 'k' }, ...mods.flatMap(m => m.stores), ...diet.stores]);
  const [routine, planning, supps, todo] = mods;
  await diet.importData({});
  await planning.importData({});
  await routine.importData({ tasks: !tasks ? [] : [{ id: 'r1', taskId: 'T1', title: 'Palestra', plan: 'week', days: [0, 1, 2, 3, 4, 5, 6], time: '07:00', endTime: '',
    active: true, order: 1, validFrom: addDays(today, -30), validTo: null }] });
  await supps.importData({ items: [{ id: 's1', taskId: 'S1', order: 1, name: 'Magnesio', qty: 1, unit: 'compresse', moment: 'colazione',
    days: Array(7).fill(true), note: '', active: true, validFrom: addDays(today, -30), validTo: null }] });
  await todo.importData({ items: notes });
  root = { innerHTML: '', isConnected: true, contains: () => true };
  const si = globalThis.setInterval; globalThis.setInterval = () => 0; // niente timer al minuto nel test
  try { await (await import('../js/modules/planning/view.js')).mount(root); } finally { globalThis.setInterval = si; }
  tap = async (data) => root.onclick({ target: { closest: () => ({ dataset: data, id: '' }) } });
}
const heads = () => [...root.innerHTML.matchAll(/<h3>([^<]+)<\/h3>/g)].map(m => m[1]);
const note = (o) => ({ id: 'n', title: 'Nota', note: '', done: false, doneAt: null, order: 1, createdOn: addDays(today, -10), ...o });

test('Planning: "Note in scadenza" in cima al giorno, prima di Attività e Integratori', async () => {
  await mountPlanning([note({ id: 'u', title: 'Pagare bollo', due: today }), note({ id: 'p', title: 'Passaporto', due: tomorrow, repeat: 'daily', order: 0 })]);
  const h = heads();
  assert.ok(h.includes('Attività') && h.includes('Integratori: colazione'), 'il giorno ha anche attività e integratori');
  assert.equal(h[0], 'Note in scadenza');
  // dentro la sezione: prima "Scade oggi" (con risalto), poi il promemoria
  const sec = root.innerHTML.slice(root.innerHTML.indexOf('<h3>Note in scadenza</h3>'), root.innerHTML.indexOf('<h3>Attività</h3>'));
  assert.ok(sec.indexOf('Pagare bollo') < sec.indexOf('Passaporto'));
  assert.match(sec, /class="row fulltext urgent" data-k="note" data-id="u"/);
  assert.match(sec, /<span class="pill urg">Scade oggi<\/span>/);
  assert.match(sec, /Promemoria · scade/);
  // giorno evidenziato nella Settimana
  assert.match(root.innerHTML, new RegExp(`class="day today[^"]* due" data-day="${today}"`));
});

test('Planning: spunta dal Planning → risalto ed evidenza del giorno tolti subito', async () => {
  await mountPlanning([note({ id: 'u', title: 'Pagare bollo', due: today })]);
  await tap({ k: 'note', id: 'u' });
  assert.doesNotMatch(root.innerHTML, /class="row urgent"/);
  assert.match(root.innerHTML, /class="row fulltext done" data-k="note" data-id="u"/);
  assert.doesNotMatch(root.innerHTML, new RegExp(`due" data-day="${today}"`));
  assert.equal(heads()[0], 'Note in scadenza');                   // resta in cima, spuntata
});

test('Planning: anche senza Attività (solo Integratori) le note stanno in cima', async () => {
  // il caso dello screenshot: giorno con soli integratori + una nota che scade oggi e un promemoria
  await mountPlanning([note({ id: 'u', title: 'Lol', due: today }), note({ id: 'p', title: 'Prenotare visita analisi', due: addDays(today, 9), repeat: 'daily' })], { tasks: false });
  const h = heads();
  assert.equal(h[0], 'Note in scadenza'); assert.ok(!h.includes('Attività')); assert.ok(h.includes('Integratori: colazione'));
  assert.ok(root.innerHTML.indexOf('Lol') < root.innerHTML.indexOf('Prenotare visita analisi'));
});

test('Planning e Note: voci spuntabili con testo intero (classe fulltext, nessuna ellissi)', async () => {
  const { readFileSync } = await import('node:fs');
  const long = 'Prenotare la visita per le analisi del sangue complete presso il centro prelievi di via Garibaldi';
  await mountPlanning([note({ id: 'u', title: long, due: today, note: 'portare impegnativa del medico e tessera sanitaria' })]);
  assert.match(root.innerHTML, new RegExp(`<li class="row fulltext[^"]*" data-k="note" data-id="u">`));
  assert.ok(root.innerHTML.includes(long));                                   // nessun taglio in JS
  assert.match(root.innerHTML, /<li class="row fulltext[^"]*" data-k="task"/); // anche attività e integratori
  assert.match(root.innerHTML, /<li class="row fulltext[^"]*" data-k="supp"/);
  const todo = readFileSync(new URL('../js/modules/todo/view.js', import.meta.url), 'utf8');
  assert.match(todo, /<li class="row fulltext\$\{i\.done/);
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  const rule = /\.fulltext \.grow b,\.fulltext \.grow small\{([^}]*)\}/.exec(css)[1];
  for (const d of ['white-space:normal', 'overflow:visible', 'text-overflow:clip', 'overflow-wrap:anywhere']) assert.ok(rule.includes(d), d);
  assert.ok(css.indexOf('.fulltext .grow b') > css.indexOf('.grow b,.grow small{'), 'la regola vince sull\'ellissi generica');
});

test('service worker: i file di ogni versione si scaricano con ?v=<versione> (niente file vecchi dalla CDN)', async () => {
  const { readFileSync } = await import('node:fs');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /new Request\(`\$\{f\}\?v=\$\{CACHE\}`, \{ cache: 'reload' \}\)/);
  assert.match(sw, /c\.match\(req, \{ ignoreSearch: true \}\)/);
});

test('Planning: giorno senza note → nessuna sezione, Attività resta la prima', async () => {
  await mountPlanning([note({ id: 'x', due: addDays(today, 5) })]); // solo scadenza, nessun promemoria oggi
  assert.equal(heads()[0], 'Attività');
  assert.ok(!heads().includes('Note in scadenza'));
  assert.equal(weekdayIndex(today) >= 0, true);
});

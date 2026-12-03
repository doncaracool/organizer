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
// Titoli dei blocchi del giorno, nell'ordine in cui compaiono.
const heads = () => [...root.innerHTML.matchAll(/<span class="bt">([^<]+)<\/span>/g)].map(m => m[1]);
const note = (o) => ({ id: 'n', title: 'Nota', note: '', done: false, doneAt: null, order: 1, createdOn: addDays(today, -10), ...o });

test('Planning: "Note in scadenza" in cima al giorno, prima di Attività e Integratori', async () => {
  await mountPlanning([note({ id: 'u', title: 'Pagare bollo', due: today }), note({ id: 'p', title: 'Passaporto', due: tomorrow, repeat: 'daily', order: 0 })]);
  const h = heads();
  assert.ok(h.includes('Attività') && h.includes('Integratori'), 'il giorno ha anche attività e integratori');
  assert.equal(h[0], 'Note in scadenza');
  // dentro la sezione: prima "Scade oggi" (con risalto), poi il promemoria
  const sec = root.innerHTML.slice(root.innerHTML.indexOf('data-blk="notes"'), root.innerHTML.indexOf('data-blk="tasks"'));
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
  assert.equal(h[0], 'Note in scadenza'); assert.ok(!h.includes('Attività')); assert.ok(h.includes('Integratori'));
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

// ---- v36: Settimana più ordinata ----
test('Settimana: intestazione compatta (data, avanzamento, dieta) e blocchi con conteggio', async () => {
  await mountPlanning([note({ id: 'u', title: 'Pagare bollo', due: today })]);
  const h = root.innerHTML;
  assert.match(h, /<section class="dayhd">[\s\S]*<h2 class="dayhead">[\s\S]*class="dpct">0%<\/b>[\s\S]*role="progressbar"[\s\S]*<\/section>/);
  assert.deepEqual(heads(), ['Note in scadenza', 'Attività', 'Integratori']);
  assert.deepEqual([...h.matchAll(/<span class="bc[^"]*">([^<]+)<\/span>/g)].map(m => m[1]), ['0/1', '0/1', '0/1']);
  // integratori in un solo blocco con sottotitolo per pasto
  assert.equal((h.match(/data-blk="supps"/g) || []).length, 1);
  assert.match(h, /<h4 class="meal">Colazione<\/h4>/);
  // Note in scadenza: mai comprimibile
  assert.match(h, /<section class="blk" data-blk="notes">/);
});

test('Settimana: blocco completato compresso in una riga, gli altri restano aperti', async () => {
  await mountPlanning([]);
  assert.match(root.innerHTML, /<details class="blk" data-blk="tasks" open>/);
  await tap({ k: 'task', id: 'T1' });                                    // unica attività del giorno → completa
  const h = root.innerHTML;
  assert.match(h, /<details class="blk complete" data-blk="tasks">/);   // chiuso (niente "open")
  assert.match(h, /<span class="bc ok">✓ 1\/1<\/span>/);
  assert.match(h, /<details class="blk" data-blk="supps" open>/);       // integratori ancora da fare: aperto
  assert.match(h, /class="dpct">50%<\/b>/);
  await tap({ k: 'supp', id: 'S1' });
  assert.match(root.innerHTML, /<details class="blk complete" data-blk="supps">/);
  assert.match(root.innerHTML, /class="dpct ok">100%<\/b>/);
  await tap({ k: 'task', id: 'T1' });                                    // tolta la spunta → si riapre
  assert.match(root.innerHTML, /<details class="blk" data-blk="tasks" open>/);
});

test('Settimana: giorno futuro senza percentuale e con spunte bloccate; aree tocco da 44 px', async () => {
  await mountPlanning([note({ id: 'f', title: 'Futura', due: addDays(today, 1) })]);
  await tap({ day: addDays(today, 1) });
  const h = root.innerHTML;
  assert.doesNotMatch(h, /class="dpct/);
  assert.match(h, /Giorno non ancora arrivato/);
  assert.ok((h.match(/<button class="chk"[^>]*disabled/g) || []).length >= 3);
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.blk \.bh\{[^}]*min-height:44px/);
  assert.match(css, /\.chk::after\{content:'';position:absolute;inset:-7px/); // 34 + 2×(7−2 bordo) ≥ 44 px
});

test('Settimana: "Segna tutti assunti" sugli integratori (oggi, ≥ 2 da assumere), mai nei giorni futuri', async () => {
  const supps = await import('../js/modules/supplements/repo.js');
  await mountPlanning([]);
  // aggiungo altri due integratori (pranzo e cena) e ridisegno
  const base = { qty: 1, unit: 'compresse', days: Array(7).fill(true), note: '', active: true, validFrom: addDays(today, -30), validTo: null };
  await supps.importData({ items: [{ ...base, id: 's1', taskId: 'S1', order: 1, name: 'Magnesio', moment: 'colazione' },
    { ...base, id: 's2', taskId: 'S2', order: 2, name: 'Omega 3', moment: 'pranzo' }, { ...base, id: 's3', taskId: 'S3', order: 3, name: 'Zinco', moment: 'cena' }] });
  globalThis.document = { hidden: false };
  const si = globalThis.setInterval; globalThis.setInterval = () => 0;
  try { await (await import('../js/modules/planning/view.js')).mount(root); } finally { globalThis.setInterval = si; }
  assert.match(root.innerHTML, /<button class="bulk" data-doneall="supps">Segna tutti assunti <span>3 integratori<\/span><\/button>/);
  // il pulsante sta dentro il blocco Integratori
  const blk = root.innerHTML.slice(root.innerHTML.indexOf('data-blk="supps"'));
  assert.ok(blk.includes('data-doneall="supps"'));
  await tap({ k: 'supp', id: 'S2' });
  assert.match(root.innerHTML, /Segna tutti assunti <span>2 integratori/);
  globalThis.confirm = () => true;
  await tap({ doneall: 'supps' });
  const h = root.innerHTML;
  assert.doesNotMatch(h, /data-doneall="supps"/);
  assert.match(h, /<details class="blk complete" data-blk="supps">/);   // blocco completo → compresso
  assert.match(h, /<span class="bc ok">✓ 3\/3<\/span>/);
  assert.match(h, /class="dpct">75%<\/b>/);                            // 3 su 4 (l'attività resta da fare)
  assert.match(h, /data-doneall="tasks"|Attività/);
  // giorno futuro: nessun pulsante
  await tap({ day: addDays(today, 1) });
  assert.doesNotMatch(root.innerHTML, /data-doneall/);
  // annullato dalla conferma: nulla cambia
  await tap({ day: today }); await tap({ k: 'supp', id: 'S1' }); await tap({ k: 'supp', id: 'S3' });
  globalThis.confirm = () => false;
  await tap({ doneall: 'supps' });
  assert.match(root.innerHTML, /Segna tutti assunti <span>2 integratori/);
});

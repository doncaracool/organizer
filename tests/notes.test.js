// Note (v31, prima "Da fare"): rinomina, voci spuntabili e note in sola lettura, filtri, frequenze nel Planning, backup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeIDB } from './fake-idb.js';
import { validate, sections, dueCount, kindOf, stepOf, repeatLabel, filterItems, counts, showsOn, notesOn, setDone, doneDay, createdDay, dueOn, dueCountOn } from '../js/modules/todo/logic.js';
import { dayDiff, addDays } from '../js/core/dates.js';

const i = (o = {}) => ({ id: 'a', title: 'Rinnovare l\'assicurazione', note: '', due: '', done: false, doneAt: null, order: 1, ...o });
const T = '2026-12-10';
const days = (it, from, to) => { const out = []; for (let k = from; k <= to; k = addDays(k, 1)) if (showsOn(it, k)) out.push(k); return out; };

test('rinomina: scheda "Note", stesso id/archivio, #/todo e #/notes funzionano', async () => {
  const m = (await import('../js/modules/todo/index.js')).default;
  assert.deepEqual([m.id, m.tabLabel, m.title], ['todo', 'Note', 'Note']);
  assert.ok(m.aliases.includes('notes'));
  assert.deepEqual(m.stores, [{ name: 'todo.items', keyPath: 'id' }]);
  assert.match(readFileSync(new URL('../js/modules/todo/view.js', import.meta.url), 'utf8'), /<h1 class="ttl">Note<\/h1>/);
  assert.match(readFileSync(new URL('../js/core/router.js', import.meta.url), 'utf8'), /x\.aliases\?\.includes\(id\)/);
});

test('voci delle versioni precedenti: restano spuntabili, solo il giorno della scadenza', () => {
  const old = i({ due: T });
  assert.equal(kindOf(old), 'todo'); assert.equal(stepOf(old), 0); assert.equal(repeatLabel(old), '');
  assert.deepEqual(validate(old), []);
  assert.equal(dueCount([old], T), 1);
  assert.equal(doneDay(i({ done: true, doneAt: new Date(2026, 11, 9, 23, 30).toISOString() })), '2026-12-09'); // giorno locale
  assert.equal(createdDay(i({ order: new Date(2026, 11, 1, 9).getTime() })), '2026-12-01');
  assert.equal(createdDay(i({ order: 3 })), null);
});

test('validazione: titolo, tipo, data, frequenza e "ogni X giorni" intero 1–365', () => {
  assert.match(validate(i({ title: '', kind: 'note' }))[0], /titolo della nota/);
  assert.match(validate(i({ title: '' }))[0], /fare o ricordare/);
  assert.equal(validate(i({ due: '10/12/2026' })).length, 1);
  assert.deepEqual(validate(i({ due: T, repeat: 'custom', every: 3 })), []);
  for (const every of [0, -1, 1.5, NaN, null, 366]) assert.match(validate(i({ due: T, repeat: 'custom', every }))[0], /ogni quanti giorni/, String(every));
  assert.match(validate(i({ due: T, repeat: 'mensile' }))[0], /Frequenza/);
});

test('note in sola lettura: fuori da sezioni spuntabili, badge e scadenze', () => {
  const list = [i({ id: 'n', kind: 'note', note: 'Codice cancello 1234', order: 5 }), i({ id: 'm', kind: 'note', order: 9 }), i({ id: 't', due: T })];
  const s = sections(list, T);
  assert.deepEqual(s.readOnly.map(x => x.id), ['m', 'n']);
  assert.deepEqual(s.today.map(x => x.id), ['t']); assert.equal(s.nodate.length, 0);
  assert.equal(dueCount([...list, i({ id: 'x', kind: 'note', due: T })], T), 1);
  assert.deepEqual(notesOn([i({ kind: 'note', due: T, repeat: 'daily' })], T), []);
});

test('filtri rapidi: Tutte, Spuntabili, Solo lettura', () => {
  const list = [i({ id: 'a' }), i({ id: 'b', kind: 'note' }), i({ id: 'c', due: T }), i({ id: 'd', kind: 'note' })];
  assert.deepEqual(filterItems(list, 'all').map(x => x.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(filterItems(list, 'todo').map(x => x.id), ['a', 'c']);
  assert.deepEqual(filterItems(list, 'note').map(x => x.id), ['b', 'd']);
  assert.deepEqual(counts(list), { all: 4, todo: 2, note: 2 });
});

test('frequenze nel Planning: solo scadenza, ogni giorno, ogni 2 giorni, ogni settimana, ogni X', () => {
  const base = { due: '2026-12-20', createdOn: '2026-12-01' };
  assert.deepEqual(days(i(base), '2026-11-25', '2026-12-31'), ['2026-12-20']);
  assert.equal(days(i({ ...base, repeat: 'daily' }), '2026-11-25', '2026-12-31').length, 20); // 1–20 dicembre
  assert.deepEqual(days(i({ ...base, repeat: '2d' }), '2026-12-12', '2026-12-31'), ['2026-12-12', '2026-12-14', '2026-12-16', '2026-12-18', '2026-12-20']);
  assert.deepEqual(days(i({ ...base, repeat: 'weekly' }), '2026-11-25', '2026-12-31'), ['2026-12-06', '2026-12-13', '2026-12-20']);
  assert.deepEqual(days(i({ ...base, repeat: 'custom', every: 5 }), '2026-11-25', '2026-12-31'), ['2026-12-05', '2026-12-10', '2026-12-15', '2026-12-20']);
  assert.deepEqual(days(i({ ...base, repeat: 'custom', every: 1 }), '2026-12-18', '2026-12-31'), ['2026-12-18', '2026-12-19', '2026-12-20']);
  assert.deepEqual(days(i({ ...base, repeat: 'custom', every: 100 }), '2026-11-01', '2026-12-31'), ['2026-12-20']);
  assert.deepEqual([repeatLabel(i({ ...base, repeat: 'weekly' })), repeatLabel(i({ ...base, repeat: 'custom', every: 7 })), repeatLabel(i({ ...base, repeat: '2d' }))],
    ['ogni settimana', 'ogni 7 giorni', 'ogni 2 giorni']);
  // "ogni X" rovinato (backup ritoccato): solo il giorno della scadenza, nessun errore
  assert.deepEqual(days(i({ ...base, repeat: 'custom', every: 'tre' }), '2026-12-01', '2026-12-31'), ['2026-12-20']);
});

test('frequenze: fine mese, anno bisestile, cambio anno, ora legale', () => {
  assert.deepEqual(days(i({ due: '2028-03-01', repeat: 'custom', every: 2, createdOn: '2028-02-25' }), '2028-02-20', '2028-03-05'),
    ['2028-02-26', '2028-02-28', '2028-03-01']); // il 29 febbraio 2028 esiste: 1 marzo − 2 = 28 febbraio
  assert.deepEqual(days(i({ due: '2027-01-02', repeat: 'weekly', createdOn: '2026-12-01' }), '2026-12-01', '2027-01-10'),
    ['2026-12-05', '2026-12-12', '2026-12-19', '2026-12-26', '2027-01-02']);
  assert.deepEqual(days(i({ due: '2027-04-02', repeat: 'custom', every: 3, createdOn: '2027-03-26' }), '2027-03-20', '2027-04-05'),
    ['2027-03-27', '2027-03-30', '2027-04-02']); // a cavallo del passaggio all'ora legale (28 marzo)
  assert.equal(dayDiff('2027-03-27', '2027-03-29'), 2); assert.equal(dayDiff('2026-12-31', '2027-01-01'), 1);
});

test('finestra: dalla creazione alla scadenza inclusa; completata → solo il giorno in cui è stata fatta', () => {
  const it = i({ due: '2026-12-20', repeat: 'daily', createdOn: '2026-12-15' });
  assert.equal(showsOn(it, '2026-12-14'), false); assert.equal(showsOn(it, '2026-12-15'), true);
  assert.equal(showsOn(it, '2026-12-21'), false);                                    // dopo la scadenza non ricompare
  assert.equal(showsOn(i({ due: '2026-12-20' }), '2026-12-20'), true);              // senza createdOn: nessun limite iniziale
  const done = setDone(it, true, '2026-12-17');
  assert.deepEqual([done.done, done.doneOn], [true, '2026-12-17']);
  assert.deepEqual(days(done, '2026-12-10', '2026-12-31'), ['2026-12-17']);          // spuntata quel giorno, poi sparisce
  assert.deepEqual(notesOn([done], '2026-12-17').map(x => x.done), [true]);
  const reopened = setDone(done, false, '2026-12-17');
  assert.deepEqual([reopened.done, reopened.doneAt, reopened.doneOn], [false, null, null]);
  assert.equal(days(reopened, '2026-12-10', '2026-12-31').length, 6);
});

test('Planning: solo voci spuntabili con scadenza, pronte da mostrare', () => {
  const list = [i({ id: 'a', due: '2026-12-12', repeat: 'daily', order: 2, note: 'chiamare' }), i({ id: 'b', due: T, order: 1 }),
    i({ id: 'c' }), i({ id: 'd', kind: 'note', due: T }), i({ id: 'e', due: '2026-12-09' })];
  const out = notesOn(list, T);
  assert.deepEqual(out.map(x => x.id), ['b', 'a']);
  assert.deepEqual(out[0], { kind: 'note', id: 'b', title: list[1].title, done: false, urgent: true, tag: 'Scade oggi', sub: 'Scade oggi' });
  assert.match(out[1].sub, /^Promemoria · scade sabato 12 dic · ogni giorno · chiamare$/);
  assert.equal(out[1].urgent, false);
  assert.deepEqual(notesOn(undefined, T), []);
});

test('Planning: usa solo todo/api.js, spunta che completa in Note, futuro bloccato, fuori dal conteggio', () => {
  const view = readFileSync(new URL('../js/modules/planning/view.js', import.meta.url), 'utf8');
  const logic = readFileSync(new URL('../js/modules/planning/logic.js', import.meta.url), 'utf8');
  assert.match(view, /from '\.\.\/todo\/api\.js'/);
  assert.doesNotMatch(view + logic, /todo\/(logic|repo)\.js|showsOn|stepOf/);
  assert.doesNotMatch(logic, /notes/);                                               // avanzamento: solo attività e integratori
  const guard = view.indexOf("if (sel > today()) return;"), handler = view.indexOf("if (d.k === 'note')");
  assert.ok(guard > 0 && handler > guard, 'il blocco dei giorni futuri viene prima della spunta delle Note');
  assert.match(view, /setNoteDone\(d\.id, !it\?\.done, sel\)/);
  assert.match(view, /it\.kind === 'note' \? it\.done/);
  assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /'js\/modules\/todo\/api\.js'/);
});

test('repository e backup: vecchio backup importato senza perdite, nuovi campi nel giro completo, spunta dal Planning', async () => {
  globalThis.indexedDB = fakeIDB();
  globalThis.window = { dispatchEvent() {} };
  const db = await import('../js/core/db.js'), mod = (await import('../js/modules/todo/index.js')).default;
  const api = await import('../js/modules/todo/api.js'), { exportAll, importAll } = await import('../js/core/backup.js');
  await db.initDb([{ name: 'meta', keyPath: 'k' }, ...mod.stores]);
  const oldBackup = { schemaVersion: 1, modules: { todo: { items: [i({ id: 'o1', due: T }), i({ id: 'o2', done: true, doneAt: '2026-12-01T10:00:00.000Z' })] } } };
  await importAll(JSON.stringify(oldBackup), [mod]);
  let list = await api.loadNotes();
  assert.equal(list.length, 2); assert.ok(list.every(x => kindOf(x) === 'todo'));
  assert.deepEqual(api.notesOn(list, T).map(x => x.id), ['o1']);
  // nuove voci con i nuovi campi
  await importAll(JSON.stringify({ schemaVersion: 1, modules: { todo: { items: [...list,
    i({ id: 'n1', kind: 'note', note: 'Wi-Fi ospiti: ...' }), i({ id: 'r1', due: '2026-12-20', repeat: 'custom', every: 5, createdOn: '2026-12-01' })] } } }), [mod]);
  // spunta dal Planning: la voce risulta completata anche in Note
  await api.setNoteDone('r1', true, '2026-12-15');
  const json = JSON.stringify(await exportAll([mod]));
  await importAll(JSON.stringify({ schemaVersion: 1, modules: { todo: {} } }), [mod]); // import tollerante (nessuna voce)
  assert.equal((await api.loadNotes()).length, 0);
  await importAll(json, [mod]);
  list = await api.loadNotes();
  const r1 = list.find(x => x.id === 'r1');
  assert.deepEqual([r1.done, r1.doneOn, r1.repeat, r1.every], [true, '2026-12-15', 'custom', 5]);
  assert.equal(kindOf(list.find(x => x.id === 'n1')), 'note');
  assert.equal(sections(list, T).done.some(x => x.id === 'r1'), true);
  await assert.rejects(api.setNoteDone('manca', true, T), /non trovata/);
});

test('priorità: "Scade oggi" prima dei promemoria, anche con ordine e scadenze diverse', () => {
  const list = [i({ id: 'p1', due: '2026-12-11', repeat: 'daily', order: 1 }), i({ id: 'p2', due: '2026-12-14', repeat: '2d', order: 2 }),
    i({ id: 'u1', due: T, repeat: 'weekly', order: 9 }), i({ id: 'u2', due: T, order: 5 })];
  const out = notesOn(list, T);
  assert.deepEqual(out.map(x => [x.id, x.urgent]), [['u2', true], ['u1', true], ['p1', false], ['p2', false]]);
  assert.deepEqual(out.map(x => x.sub.split(' · ')[0]), ['Scade oggi', 'Scade oggi', 'Promemoria', 'Promemoria']);
  assert.match(out[1].sub, /^Scade oggi · ogni settimana$/);
  // lo stesso promemoria, il giorno della scadenza, diventa prioritario
  assert.equal(notesOn([list[0]], '2026-12-11')[0].urgent, true);
  assert.equal(notesOn([list[0]], '2026-12-10')[0].urgent, false);
  // completata oggi: resta visibile spuntata, l'evidenza la toglie la vista (it.urgent && !on)
  assert.equal(notesOn([setDone(list[3], true, T)], T)[0].done, true);
  assert.equal(dueOn(i({ kind: 'note', due: T }), T), false);
});

test('viste: risalto "Scade oggi" in Note e Planning, promemoria senza risalto', () => {
  const note = readFileSync(new URL('../js/modules/todo/view.js', import.meta.url), 'utf8');
  const plan = readFileSync(new URL('../js/modules/planning/view.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  assert.match(note, /const urgent = !i\.done && dueOn\(i, t\)/);
  assert.match(note, /urgent \? '<span class="pill urg">Scade oggi<\/span>'/);
  assert.match(plan, /it\.urgent && !on \? ' urgent'/);
  assert.match(plan, /it\.urgent && !on \? `<span class="pill urg">\$\{it\.tag\}<\/span>`/);
  assert.match(css, /\.row\.urgent\{[^}]*var\(--late\)/); assert.match(css, /\.pill\.urg\{/);
  assert.doesNotMatch(note + plan, /toISOString\(\)/);
});

test('Da leggere: testo intero, a capo conservati, nessun troncamento', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  const view = readFileSync(new URL('../js/modules/todo/view.js', import.meta.url), 'utf8');
  // la scheda mette titolo e testo interi (nessun taglio in JS)
  const card = view.split('\n').find(l => l.includes('const card = i =>'));
  assert.match(card, /<li class="row ronote"/); assert.match(card, /<b>\$\{esc\(i\.title\)\}<\/b>/); assert.match(card, /<p>\$\{esc\(i\.note\)\}<\/p>/);
  assert.doesNotMatch(view, /\.slice\(0, *\d+\)\s*\+|substring\(|…`/);
  // CSS: testo con a capo dell'utente e a capo automatico; titolo senza ellissi; nessun limite di righe o altezza
  const rules = [...css.matchAll(/([^{}]*\.ronote[^{}]*)\{([^}]*)\}/g)].map(m => [m[1].trim(), m[2]]);
  const p = rules.find(r => r[0] === '.ronote p')[1], b = rules.find(r => r[0] === '.ronote .grow b')[1];
  assert.match(p, /white-space:pre-wrap/); assert.match(p, /overflow-wrap:anywhere/);
  assert.match(b, /white-space:normal/); assert.match(b, /overflow:visible/); assert.match(b, /text-overflow:clip/);
  for (const [, body] of rules) assert.doesNotMatch(body, /line-clamp|max-height|(^|;)height:|ellipsis|nowrap/);
  // .ronote b vince sulla regola generica (.grow b), che viene prima nel file
  assert.ok(css.indexOf('.ronote .grow b') > css.indexOf('.grow b,.grow small'));
});

test('Planning: ordine nella sezione "Note in scadenza" — scade oggi in cima, poi promemoria, spuntate in fondo', () => {
  // ordine di inserimento e scadenze volutamente "contrari": il promemoria più vicino e con order più basso
  const list = [i({ id: 'p1', due: '2026-12-11', repeat: 'daily', order: 0 }), i({ id: 'p2', due: '2026-12-12', repeat: 'daily', order: 1 }),
    i({ id: 'u1', due: T, order: 8 }), i({ id: 'u2', due: T, repeat: 'weekly', order: 7 }),
    setDone(i({ id: 'd1', due: T, order: 2 }), true, T), setDone(i({ id: 'd2', due: '2026-12-15', repeat: 'daily', order: 3 }), true, T)];
  const out = notesOn(list, T);
  assert.deepEqual(out.map(x => x.id), ['u2', 'u1', 'p1', 'p2', 'd1', 'd2']);
  assert.deepEqual(out.map(x => x.urgent && !x.done), [true, true, false, false, false, false]);
  // spuntata la prima: scende in fondo, l'altra "Scade oggi" resta in cima
  const after = notesOn(list.map(x => x.id === 'u2' ? setDone(x, true, T) : x), T).map(x => x.id);
  assert.deepEqual(after.slice(0, 3), ['u1', 'p1', 'p2']); assert.ok(after.indexOf('u2') > 3);
});

test('Settimana: giorno evidenziato solo con una scadenza aperta proprio quel giorno', () => {
  const r = i({ id: 'r', due: '2026-12-12', repeat: 'daily', createdOn: '2026-12-01' });
  assert.equal(dueCountOn([r], '2026-12-10'), 0);                 // promemoria dei giorni prima: nessuna evidenza
  assert.equal(dueCountOn([r], '2026-12-12'), 1);                 // giorno della scadenza
  assert.equal(dueCountOn([r, i({ id: 's', due: '2026-12-12' })], '2026-12-12'), 2);
  assert.equal(dueCountOn([setDone(r, true, '2026-12-11')], '2026-12-12'), 0);  // spuntata → evidenza tolta
  assert.equal(dueCountOn([{ ...r, due: '2026-12-14' }], '2026-12-12'), 0);     // scadenza spostata
  assert.equal(dueCountOn([{ ...r, due: '2026-12-14' }], '2026-12-14'), 1);
  assert.equal(dueCountOn([], '2026-12-12'), 0);                  // eliminata
  assert.equal(dueCountOn([i({ kind: 'note', due: '2026-12-12' }), i({ id: 'x' })], '2026-12-12'), 0); // sola lettura / senza data
  assert.equal(dueCountOn([i({ due: '2026-12-01' })], '2026-12-01'), 1);        // giorno passato con voce ancora aperta
  assert.equal(dueCountOn(undefined, T), 0);
});

test('Settimana: la vista usa todo/api.js e marca i giorni; stile coerente nei due temi', () => {
  const plan = readFileSync(new URL('../js/modules/planning/view.js', import.meta.url), 'utf8');
  const api = readFileSync(new URL('../js/modules/todo/api.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  assert.match(plan, /import \{ loadNotes, notesOn, setNoteDone, dueCount \} from '\.\.\/todo\/api\.js'/);
  assert.match(plan, /due: dueCount\(notes, k\)/);
  assert.match(plan, /\$\{d\.due \? ' due' : ''\}/);
  assert.match(plan, /note in scadenza/);                          // anche per chi usa VoiceOver
  // dopo una spunta dal Planning la vista ricarica le note e ridisegna (evidenza aggiornata)
  assert.match(plan, /await setNoteDone\(d\.id, !it\?\.done, sel\); notes = await loadNotes\(\); return render\(\);/);
  // al rientro nel Planning (dopo modifiche in Note) le note si rileggono
  assert.match(plan, /loadNotes\(\)\]\);/);
  assert.match(api, /export const dueCount = \(items, date\) => dueCountOn\(items, date\);/);
  assert.match(css, /\.day\.due\{outline:2px solid var\(--late\)/);  // --late è definito per tema chiaro e scuro
  assert.match(css, /\.day\.due::after\{[^}]*background:var\(--late\)/);
});

test('etichetta: "Scade oggi" solo se il giorno mostrato è oggi, altrimenti "Scade questo giorno"', () => {
  const it = i({ due: '2026-12-12' });
  assert.equal(notesOn([it], '2026-12-12', T)[0].tag, 'Scade questo giorno');
  assert.match(notesOn([it], '2026-12-12', T)[0].sub, /^Scade questo giorno$/);
  assert.equal(notesOn([it], '2026-12-12', '2026-12-12')[0].tag, 'Scade oggi');
  assert.equal(notesOn([i({ due: '2026-12-15', repeat: 'daily' })], '2026-12-12', T)[0].tag, '');
  const plan = readFileSync(new URL('../js/modules/planning/view.js', import.meta.url), 'utf8');
  assert.match(plan, /notesOn\(notes, sel, t\)/);
});

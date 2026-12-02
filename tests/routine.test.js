import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, weekStart, weekdayIndex, parseKey } from '../js/core/dates.js';
import { planFor, editPlan, endPlan, validate, daysLabel } from '../js/modules/routine/logic.js';

const v = (o = {}) => ({ id: 'v1', taskId: 't1', order: 1, plan: 'week', title: 'Palestra', time: '', days: [0, 2], active: true, validFrom: '2026-11-01', validTo: null, ...o });

test('date: settimana da lunedì e passaggio di mese', () => {
  assert.equal(weekdayIndex('2026-11-26'), 3);
  assert.equal(weekStart('2026-11-26'), '2026-11-23');
  assert.equal(weekStart('2026-11-29'), '2026-11-23');
  assert.equal(addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(parseKey('2026-11-26').getDate(), 26);
});
test('planFor rispetta giorni e validità', () => {
  const a = v({ validTo: '2026-11-09' }), b = v({ id: 'v2', days: [0], validFrom: '2026-11-10' });
  assert.deepEqual(planFor([a, b], 'week', '2026-11-09', 0).map(x => x.id), ['v1']);
  assert.equal(planFor([a, b], 'week', '2026-11-11', 2).length, 0);
  assert.deepEqual(planFor([a, b], 'week', '2026-11-16', 0).map(x => x.id), ['v2']);
  assert.equal(planFor([v({ active: false })], 'week', '2026-11-16', 0).length, 0);
});
test('ordine: prima con orario, poi per inserimento', () => {
  const list = [v({ id: 'x', order: 1 }), v({ id: 'y', order: 2, time: '07:00' }), v({ id: 'z', order: 3, time: '06:30' })];
  assert.deepEqual(planFor(list, 'week', '2026-11-16', 0).map(i => i.id), ['z', 'y', 'x']);
});
test('piano vacanza: uguale ogni giorno', () => {
  const x = v({ plan: 'vacation', days: [] });
  assert.equal(planFor([x], 'vacation', '2026-12-03', 3).length, 1);
  assert.equal(planFor([x], 'week', '2026-12-03', 3).length, 0);
});
test('editPlan: nuova versione da oggi, o modifica sul posto se creata oggi', () => {
  const r = editPlan(v(), v({ id: 'n', days: [1] }), '2026-11-10');
  assert.equal(r.put.length, 2); assert.equal(r.put[0].validTo, '2026-11-09'); assert.equal(r.put[1].id, 'n');
  const s = editPlan(v({ validFrom: '2026-11-10' }), v({ id: 'n', title: 'Corsa' }), '2026-11-10');
  assert.equal(s.put.length, 1); assert.equal(s.put[0].id, 'v1'); assert.equal(s.put[0].title, 'Corsa');
});
test('endPlan: chiude a ieri o elimina se creata oggi', () => {
  assert.equal(endPlan(v(), '2026-11-10').put[0].validTo, '2026-11-09');
  assert.deepEqual(endPlan(v({ validFrom: '2026-11-10' }), '2026-11-10'), { del: ['v1'] });
});
test('validazione ed etichetta giorni', () => {
  assert.deepEqual(validate(v({ time: '07:00' })), []);
  assert.equal(validate(v({ time: '07:00', title: '', days: [] })).length, 2);
  assert.equal(validate(v({ time: '25:00' })).length, 1);
  assert.equal(validate(v({ time: '07:00', plan: 'vacation', days: [] })).length, 0);
  assert.equal(daysLabel([0, 2]), 'Lun, Mer');
  assert.equal(daysLabel([0, 1, 2, 3, 4, 5, 6]), 'Ogni giorno');
});

import { repairVersions } from '../js/core/versions.js';
test('riparazione: versioni aperte duplicate', () => {
  const a = v({ id: 'a', validFrom: '2026-11-01' }), b = v({ id: 'b', validFrom: '2026-11-10' }), c = v({ id: 'c', validFrom: '2026-11-10' });
  const r = repairVersions([a, b, c, v({ id: 'z', taskId: 'altro' })]);
  assert.deepEqual(r.put.map(x => [x.id, x.validTo]), [['a', '2026-11-09']]);
  assert.deepEqual(r.del, ['b']);
  assert.deepEqual(repairVersions([a, v({ id: 'old', validTo: '2026-10-31' })]), { put: [], del: [] });
});
test('versione app allineata alla cache del service worker', async () => {
  const { APP_VERSION } = await import('../js/core/version.js');
  const { readFileSync } = await import('node:fs');
  assert.ok(readFileSync(new URL('../sw.js', import.meta.url), 'utf8').includes(`'organizer-v${APP_VERSION}'`));
});
test('service worker: ogni modulo dell\'app è in cache offline', async () => {
  const { readFileSync, readdirSync, statSync } = await import('node:fs');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const walk = d => readdirSync(new URL(d, import.meta.url)).flatMap(f => statSync(new URL(d + f, import.meta.url)).isDirectory() ? walk(d + f + '/') : [d + f]);
  for (const f of walk('../js/')) assert.ok(sw.includes(`'${f.slice(3)}'`), f);
});

// ---- Planning unificato: tre tipologie, orari, intervalli ----
import { tasksFor, activeOn, byTime, timeLabel, tempState, endTemp, TYPES } from '../js/modules/routine/logic.js';
const tmp = (o = {}) => v({ id: 'p1', taskId: 'p1', plan: 'temp', title: 'Corso', time: '18:00', endTime: '', days: [], start: '2026-12-28', end: '2027-01-03', validFrom: '2026-12-28', ...o });

test('tipologie: fissa, temporanea e vacanza nello stesso giorno', () => {
  const fixed = v({ time: '07:00', days: [0, 1, 2, 3, 4, 5, 6] }), vac = v({ id: 'v9', taskId: 't9', plan: 'vacation', days: [], time: '10:00' });
  const all = [fixed, vac, tmp()];
  assert.deepEqual(tasksFor(all, '2026-12-29', 1, false).map(x => x.plan), ['week', 'temp']);
  // in vacanza: piano vacanza al posto delle fisse, le temporanee restano
  assert.deepEqual(tasksFor(all, '2026-12-29', 1, true).map(x => x.plan), ['vacation', 'temp']);
  assert.deepEqual(TYPES.map(t => t[0]), ['week', 'temp', 'vacation']);
});
test('temporanea: estremi inclusi, a cavallo di mese e anno', () => {
  const t = tmp();
  assert.ok(activeOn(t, '2026-12-28', 0, false)); assert.ok(activeOn(t, '2027-01-03', 6, false));
  assert.ok(activeOn(t, '2026-12-31', 3, false)); assert.ok(activeOn(t, '2027-01-01', 4, false));
  assert.ok(!activeOn(t, '2026-12-27', 6, false)); assert.ok(!activeOn(t, '2027-01-04', 0, false));
  assert.ok(!activeOn(tmp({ active: false }), '2026-12-29', 1, false));
});
test('temporanea: giorni facoltativi (vuoto = tutti)', () => {
  const t = tmp({ days: [0, 2] }); // lun e mer
  assert.ok(activeOn(t, '2026-12-28', 0, false)); assert.ok(!activeOn(t, '2026-12-29', 1, false)); assert.ok(activeOn(t, '2026-12-30', 2, false));
});
test('orari delle Fisse: inizio obbligatoria, fine facoltativa e dopo l\'inizio', () => {
  assert.match(validate(v({ time: '' }))[0], /ora di inizio/);
  assert.match(validate(v({ time: '7:5' }))[0], /non è valida/);
  assert.deepEqual(validate(v({ time: '07:00', endTime: '' })), []);
  assert.deepEqual(validate(v({ time: '07:00', endTime: '08:30' })), []);
  assert.match(validate(v({ time: '07:00', endTime: '07:00' }))[0], /dopo l'ora di inizio/);
  assert.match(validate(v({ time: '07:00', endTime: '06:00' }))[0], /dopo l'ora di inizio/);
  assert.match(validate(v({ time: '07:00', endTime: '25:00' }))[0], /fine non è valida/);
});
test('temporanea: date obbligatorie e coerenti', () => {
  assert.deepEqual(validate(tmp()), []);
  assert.match(validate(tmp({ end: '' }))[0], /data di inizio e di fine/);
  assert.match(validate(tmp({ end: '2026-12-01' }))[0], /non può precedere/);
});
test('ordine per ora di inizio, senza orario in fondo', () => {
  const list = [v({ id: 'a', time: '' }), v({ id: 'b', time: '18:00' }), v({ id: 'c', time: '07:30', endTime: '09:00' }), v({ id: 'd', time: '07:30', endTime: '08:00' })];
  assert.deepEqual([...list].sort(byTime).map(x => x.id), ['d', 'c', 'b', 'a']);
  assert.equal(timeLabel(list[2]), '07:30–09:00'); assert.equal(timeLabel(list[1]), '18:00'); assert.equal(timeLabel(list[0]), 'senza orario');
});
test('eliminare una temporanea: lo storico resta', () => {
  assert.deepEqual(endTemp(tmp(), '2026-12-30').put[0].end, '2026-12-29'); // iniziata: chiusa a ieri
  assert.deepEqual(endTemp(tmp(), '2026-12-20'), { del: ['p1'] });          // non ancora iniziata
  assert.deepEqual(endTemp(tmp(), '2027-02-01'), { del: ['p1'] });          // già conclusa
  assert.equal(tempState(tmp(), '2026-12-30'), 'in corso'); assert.equal(tempState(tmp(), '2027-01-04'), 'conclusa');
});
test('compatibilità: attività della v20 senza orario né campi nuovi restano valide', () => {
  const old = { id: 'o', taskId: 'o', order: 1, plan: 'week', title: 'Vecchia', time: '', days: [0], active: true, validFrom: '2026-11-01', validTo: null };
  assert.equal(tasksFor([old], '2026-12-28', 0).length, 1);
  assert.equal(timeLabel(old), 'senza orario');
  const oldVac = { ...old, id: 'q', taskId: 'q', plan: 'vacation', days: [], time: '09:00' };
  assert.equal(planFor([oldVac], 'vacation', '2026-12-28', 0).length, 1);
});

import { startRequired } from '../js/modules/routine/logic.js';
test('orari di Temporanee e Vacanza: inizio facoltativa, nessun errore senza orario', () => {
  const vac = v({ plan: 'vacation', days: [], time: '', endTime: '' });
  assert.deepEqual(validate(vac), []);
  assert.deepEqual(validate(tmp({ time: '', endTime: '' })), []);
  assert.ok(startRequired('week')); assert.ok(!startRequired('temp')); assert.ok(!startRequired('vacation'));
  // con l'ora di inizio, la fine deve restare successiva
  assert.match(validate(tmp({ time: '18:00', endTime: '17:00' }))[0], /dopo l'ora di inizio/);
  assert.match(validate({ ...vac, time: '10:00', endTime: '09:59' })[0], /dopo l'ora di inizio/);
  assert.match(validate(tmp({ time: '9:00' }))[0], /inizio non è valida/);
  // solo ora di fine: valida, mostrata come "fino alle"
  assert.deepEqual(validate(tmp({ time: '', endTime: '19:00' })), []);
  assert.equal(timeLabel(tmp({ time: '', endTime: '19:00' })), 'fino alle 19:00');
  assert.match(validate(tmp({ time: '', endTime: '25:00' }))[0], /fine non è valida/);
});
test('senza orario: in fondo alla giornata, funziona come le altre', () => {
  const list = [tmp({ id: 'x', time: '' }), tmp({ id: 'y', time: '08:00' }), tmp({ id: 'z', time: '', endTime: '10:00' })];
  assert.deepEqual(tasksFor(list, '2026-12-29', 1).map(t => t.id), ['y', 'z', 'x']);
});

// ---- Duplica, Trasforma in fissa, sovrapposizioni ----
import { duplicatePreset, fixedPreset, timesOverlap, findOverlaps } from '../js/modules/routine/logic.js';
test('duplica: copia precompilata senza identità', () => {
  const d = duplicatePreset(tmp({ days: [1], time: '18:00', endTime: '19:00' }));
  assert.equal(d.title, 'Corso (copia)'); assert.equal(d.plan, 'temp'); assert.equal(d.id, undefined); assert.equal(d.taskId, undefined);
  assert.deepEqual([d.start, d.end, d.time, d.endTime, d.days], ['2026-12-28', '2027-01-03', '18:00', '19:00', [1]]);
});
test('trasforma in fissa: stessi orari, giorni giusti, inizio richiesta se manca', () => {
  assert.deepEqual(fixedPreset(tmp({ days: [0, 2], time: '18:00' })).days, [0, 2]);
  assert.deepEqual(fixedPreset(tmp({ days: [] })).days, [0, 1, 2, 3, 4, 5, 6]);
  const f = fixedPreset(v({ plan: 'vacation', days: [], time: '', title: 'Lettura' }));
  assert.equal(f.plan, 'week'); assert.deepEqual(f.days, [0, 1, 2, 3, 4, 5, 6]);
  assert.match(validate({ ...f, active: true })[0], /ora di inizio/); // la scheda chiede l'inizio prima di salvare
  assert.deepEqual(validate({ ...f, time: '21:00', active: true }), []);
});
test('fasce orarie: intersezione, istanti, nessun orario', () => {
  const o = (time, endTime = '') => ({ time, endTime });
  assert.ok(timesOverlap(o('07:00', '08:00'), o('07:30', '09:00')));
  assert.ok(!timesOverlap(o('07:00', '08:00'), o('08:00', '09:00')));  // si toccano soltanto
  assert.ok(timesOverlap(o('07:00'), o('07:00')));                     // stesso inizio, senza fine
  assert.ok(!timesOverlap(o('07:00'), o('07:01')));
  assert.ok(timesOverlap(o('07:30'), o('07:00', '08:00')));            // istante dentro una fascia
  assert.ok(!timesOverlap(o(''), o('07:00')));
});
test('sovrapposizioni: stessi giorni e periodi, avviso non legato al tipo sbagliato', () => {
  const T = '2026-12-28';
  const gym = v({ id: 'g', taskId: 'g', title: 'Palestra', time: '18:00', endTime: '19:00', days: [0, 2] });
  const run = v({ id: 'r', taskId: 'r', title: 'Corsa', time: '18:30', days: [1] });
  const vac = v({ id: 'x', taskId: 'x', plan: 'vacation', days: [], title: 'Spiaggia', time: '18:00' });
  const all = [gym, run, vac];
  // fissa del lunedì alle 18:15: sovrapposta alla Palestra (lun), non alla Corsa (mar) né alla vacanza
  assert.deepEqual(findOverlaps(v({ id: 'n', taskId: 'n', time: '18:15', days: [0] }), all, T).map(o => o.title), ['Palestra']);
  // temporanea solo martedì: incontra la Corsa
  assert.deepEqual(findOverlaps(tmp({ id: 'n', taskId: 'n', time: '18:30', start: '2026-12-29', end: '2026-12-29' }), all, T).map(o => o.title), ['Corsa']);
  // vacanza: solo con le vacanze
  assert.deepEqual(findOverlaps(v({ id: 'n', taskId: 'n', plan: 'vacation', days: [], time: '18:00' }), all, T).map(o => o.title), ['Spiaggia']);
  // senza ora di inizio: nessun avviso; la modifica di se stessa non conta
  assert.deepEqual(findOverlaps(tmp({ time: '' }), all, T), []);
  assert.deepEqual(findOverlaps({ ...gym, id: 'g2' }, all, T), []);
  // temporanee con date che non si toccano: nessun avviso
  const a = tmp({ id: 'a', taskId: 'a', title: 'A', start: '2026-12-01', end: '2026-12-05', time: '10:00' });
  assert.deepEqual(findOverlaps(tmp({ id: 'b', taskId: 'b', start: '2026-12-10', end: '2026-12-12', time: '10:00' }), [a], '2026-11-30'), []);
});

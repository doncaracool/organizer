import test from 'node:test';
import assert from 'node:assert/strict';
import { dayPlan, dayProgress, checkKey, allItems, isVacation, periodState, validatePeriod, stopToday, rangeProgress, monthWeeks, motivation } from '../js/modules/planning/logic.js';

const t = (o = {}) => ({ id: 'v1', taskId: 't1', order: 1, plan: 'week', title: 'Palestra', time: '17:00', days: [0, 2], active: true, validFrom: '2026-11-01', validTo: null, ...o });
const s = (o = {}) => ({ id: 's1', taskId: 's1', order: 1, name: 'Integratore A', dose: '1 capsula', moment: 'colazione', active: true, validFrom: '2026-11-01', validTo: null, ...o });

test('giorno: attività previste + integratori raggruppati per momento', () => {
  const p = dayPlan([t()], [s(), s({ id: 's2', taskId: 's2', moment: 'cena' })], '2026-11-09', 0);
  assert.equal(p.tasks.length, 1);
  assert.deepEqual(p.supps.map(g => g.moment), ['Colazione', 'Cena']);
  assert.equal(allItems(p).length, 3);
});
test('giorno senza attività: restano gli integratori', () => {
  const p = dayPlan([t()], [s()], '2026-11-10', 1);
  assert.equal(p.tasks.length, 0); assert.equal(p.supps.length, 1);
});
test('modalità vacanza: piano vacanza + stessi integratori', () => {
  const v = t({ id: 'v9', taskId: 't9', plan: 'vacation', days: [], title: 'Passeggiata' });
  const p = dayPlan([t(), v], [s()], '2026-11-10', 1, 'vacation');
  assert.deepEqual(p.tasks.map(x => x.title), ['Passeggiata']); assert.equal(p.supps.length, 1);
});
test('progresso: conta solo le spunte di quel giorno', () => {
  const p = dayPlan([t()], [s()], '2026-11-09', 0);
  const c = new Set([checkKey('2026-11-09', 'task', 't1'), checkKey('2026-11-02', 'supp', 's1')]);
  assert.deepEqual(dayProgress(p, c, '2026-11-09'), { done: 1, total: 2 });
});
test('storico: la spunta segue l\'attività anche se viene modificata', () => {
  const old = t({ title: 'Corsa', validTo: '2026-11-15' }), nw = t({ id: 'v2', title: 'Corsa lunga', validFrom: '2026-11-16' });
  assert.equal(dayPlan([old, nw], [], '2026-11-09', 0).tasks[0].title, 'Corsa');
  assert.equal(dayPlan([old, nw], [], '2026-11-16', 0).tasks[0].title, 'Corsa lunga');
  const c = new Set([checkKey('2026-11-09', 'task', 't1')]);
  assert.equal(dayProgress(dayPlan([old, nw], [], '2026-11-09', 0), c, '2026-11-09').done, 1);
});

test('vacanza: giorni dentro e fuori dai periodi', () => {
  const ps = [{ id: 'a', start: '2026-12-20', end: '2027-01-03' }, { id: 'b', start: '2027-02-01', end: null }];
  assert.ok(isVacation(ps, '2026-12-20')); assert.ok(isVacation(ps, '2027-01-03'));
  assert.ok(!isVacation(ps, '2026-12-19')); assert.ok(!isVacation(ps, '2027-01-04'));
  assert.ok(isVacation(ps, '2027-03-01'));
});
test('stato del periodo', () => {
  const p = { start: '2026-12-20', end: '2027-01-03' };
  assert.equal(periodState(p, '2026-12-01'), 'programmato');
  assert.equal(periodState(p, '2026-12-25'), 'in corso');
  assert.equal(periodState(p, '2027-01-04'), 'concluso');
  assert.equal(periodState({ start: '2026-12-20', end: null }, '2027-05-01'), 'in corso');
});
test('validazione periodo', () => {
  assert.equal(validatePeriod({ start: '', end: null }).length, 1);
  assert.equal(validatePeriod({ start: '2026-12-20', end: '2026-12-19' }).length, 1);
  assert.equal(validatePeriod({ start: '2026-12-20', end: null }).length, 0);
});
test('termina da oggi: chiude a ieri, elimina se parte oggi, ignora i futuri', () => {
  const ps = [{ id: 'a', start: '2026-12-20', end: null }, { id: 'b', start: '2026-12-27', end: '2026-12-30' }, { id: 'c', start: '2026-12-25', end: '2027-01-02' }];
  const r = stopToday(ps, '2026-12-25');
  assert.equal(r.put.length, 1); assert.equal(r.put[0].end, '2026-12-24');
  assert.deepEqual(r.del, ['c']);
});

const ctx = (checks = [], periods = []) => ({ tasks: [t({ days: [0, 1, 2, 3, 4, 5, 6] }), t({ id: 'v9', taskId: 't9', plan: 'vacation', days: [], title: 'Passeggiata' })], supps: [s()], checks: new Set(checks), periods });
test('avanzamento settimanale: 100% solo se completo tutto', () => {
  const week = ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15'];
  const all = week.flatMap(d => [checkKey(d, 'task', 't1'), checkKey(d, 'supp', 's1')]);
  assert.equal(rangeProgress(ctx(all), '2026-11-09', '2026-11-15').pct, 100);
  const r = rangeProgress(ctx(all.slice(1)), '2026-11-09', '2026-11-15');
  assert.equal(r.total, 14); assert.equal(r.done, 13); assert.equal(r.pct, 92); assert.equal(r.perfect, 6);
  assert.equal(rangeProgress(ctx(), '2026-11-09', '2026-11-15').pct, 0);
});
test('percentuale arrotondata per difetto (mai 100% se manca qualcosa)', () => {
  const week = ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15'];
  const all = week.flatMap(d => [checkKey(d, 'task', 't1'), checkKey(d, 'supp', 's1')]);
  assert.equal(rangeProgress(ctx(all.slice(1)), '2026-11-09', '2026-11-15').pct, 92);
  const month = rangeProgress(ctx(all.slice(1)), '2026-11-09', '2026-11-15');
  assert.ok(month.pct < 100);
});
test('avanzamento: nei giorni di vacanza contano le attività del piano vacanza', () => {
  const periods = [{ id: 'p', start: '2026-11-14', end: '2026-11-15' }];
  const r = rangeProgress(ctx([checkKey('2026-11-14', 'task', 't1'), checkKey('2026-11-14', 'task', 't9')], periods), '2026-11-14', '2026-11-15');
  assert.equal(r.total, 4); assert.equal(r.done, 1);
});
test('settimane del mese ritagliate sul mese e su oggi', () => {
  const w = monthWeeks(ctx(), '2026-11', '2026-11-18').map(x => [x.from, x.to]);
  assert.deepEqual(w, [['2026-11-01', '2026-11-01'], ['2026-11-02', '2026-11-08'], ['2026-11-09', '2026-11-15'], ['2026-11-16', '2026-11-18']]);
  assert.equal(monthWeeks(ctx(), '2026-12', '2026-11-18').length, 0);
});
test('messaggi motivazionali a soglie', () => {
  const m = p => motivation(p, 10);
  assert.equal(new Set([m(100), m(95), m(80), m(60), m(30)]).size, 5);
  assert.equal(m(90), m(99)); assert.equal(m(75), m(89)); assert.equal(m(50), m(74)); assert.equal(m(0), m(49));
  assert.notEqual(motivation(100, 10, true), motivation(100, 10, false));
  assert.equal(motivation(0, 0), 'Ancora nessun dato per questo mese.');
});

test('giorno con temporanea: compare con orario, anche in vacanza, e conta nell\'avanzamento', () => {
  const temp = t({ id: 'p', taskId: 'p', plan: 'temp', title: 'Corso', time: '18:00', endTime: '19:30', days: [], start: '2026-11-09', end: '2026-11-10' });
  const p = dayPlan([t(), temp], [], '2026-11-09', 0);
  assert.deepEqual(p.tasks.map(x => x.sub), ['17:00', '18:00–19:30, temporanea']);
  assert.equal(dayPlan([t(), temp], [], '2026-11-09', 0, 'vacation').tasks.map(x => x.id).join(), 'p');
  const c = new Set([checkKey('2026-11-09', 'task', 'p')]);
  assert.deepEqual(dayProgress(p, c, '2026-11-09'), { done: 1, total: 2 });
});

import { nowMarks, pendingTasks } from '../js/modules/planning/logic.js';
test('oggi: "In corso" sulla fascia attuale, "Prossima" sulla prima che inizia dopo', () => {
  const it = (id, time, endTime = '') => ({ kind: 'task', id, time, endTime });
  const items = [it('a', '07:00', '08:00'), it('b', '07:30', '09:00'), it('c', '09:30'), it('d', '10:00', '11:00'), it('e', ''), { kind: 'supp', id: 's' }];
  const none = () => false;
  assert.deepEqual(nowMarks(items, none, '07:45'), { current: ['a', 'b'], next: 'c' });
  assert.deepEqual(nowMarks(items, none, '08:00'), { current: ['b'], next: 'c' });   // le 08:00 chiudono la prima fascia
  assert.deepEqual(nowMarks(items, i => i.id === 'b' || i.id === 'c', '08:30'), { current: [], next: 'd' }); // le completate non contano
  assert.deepEqual(nowMarks(items, none, '23:00'), { current: [], next: null });
});
test('segna tutte completate: solo le attività ancora aperte del giorno', () => {
  const p = dayPlan([t({ days: [0] }), t({ id: 'v2', taskId: 't2', days: [0], time: '19:00' })], [s()], '2026-11-09', 0);
  const c = new Set([checkKey('2026-11-09', 'task', 't1')]);
  assert.deepEqual(pendingTasks(p, c, '2026-11-09').map(i => i.id), ['t2']);
  assert.equal(pendingTasks(p, new Set(), '2026-11-09').length, 2);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { dayPlan, dayProgress, checkKey, allItems, isVacation, periodState, validatePeriod, stopToday } from '../js/modules/planning/logic.js';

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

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
  assert.deepEqual(validate(v()), []);
  assert.equal(validate(v({ title: '', days: [] })).length, 2);
  assert.equal(validate(v({ time: '25:00' })).length, 1);
  assert.equal(validate(v({ plan: 'vacation', days: [] })).length, 0);
  assert.equal(daysLabel([0, 2]), 'Lun, Mer');
  assert.equal(daysLabel([0, 1, 2, 3, 4, 5, 6]), 'Ogni giorno');
});

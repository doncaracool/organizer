import test from 'node:test';
import assert from 'node:assert/strict';
import { validate, sections, dueCount, dueLabel } from '../js/modules/todo/logic.js';

const i = (o = {}) => ({ id: 'a', title: 'Chiamare il dentista', note: '', due: '', done: false, doneAt: null, order: 1, ...o });
const T = '2026-12-10';

test('validazione', () => {
  assert.deepEqual(validate(i()), []);
  assert.equal(validate(i({ title: '' })).length, 1);
  assert.equal(validate(i({ due: '10/12/2026' })).length, 1);
});
test('sezioni: scadute, oggi, prossime, senza data, completate', () => {
  const list = [i({ id: 'a', due: '2026-12-08' }), i({ id: 'b', due: T }), i({ id: 'c', due: '2026-12-20', order: 3 }),
    i({ id: 'd', due: '2026-12-15', order: 4 }), i({ id: 'e' }), i({ id: 'f', done: true, doneAt: '2026-12-09T10:00:00Z', due: T }),
    i({ id: 'g', done: true, doneAt: '2026-12-09T12:00:00Z' })];
  const s = sections(list, T);
  assert.deepEqual(s.overdue.map(x => x.id), ['a']);
  assert.deepEqual(s.today.map(x => x.id), ['b']);
  assert.deepEqual(s.upcoming.map(x => x.id), ['d', 'c']);
  assert.deepEqual(s.nodate.map(x => x.id), ['e']);
  assert.deepEqual(s.done.map(x => x.id), ['g', 'f']);
});
test('badge: scadute e per oggi, non completate', () => {
  const list = [i({ due: '2026-12-01' }), i({ id: 'b', due: T }), i({ id: 'c', due: '2026-12-11' }), i({ id: 'd', due: T, done: true }), i({ id: 'e' })];
  assert.equal(dueCount(list, T), 2);
});
test('etichette di scadenza', () => {
  assert.equal(dueLabel('', T), '');
  assert.equal(dueLabel(T, T), 'Oggi');
  assert.equal(dueLabel('2026-12-11', T), 'Domani');
  assert.equal(dueLabel('2026-12-09', T), 'Scaduta ieri');
  assert.equal(dueLabel('2026-12-07', T), 'Scaduta da 3 giorni');
  assert.ok(dueLabel('2026-12-18', T).length > 3);
});
test('etichette corrette anche attraverso il cambio d\'ora', () => {
  assert.equal(dueLabel('2026-03-30', '2026-03-29'), 'Domani');
  assert.equal(dueLabel('2026-10-26', '2026-10-25'), 'Domani');
});

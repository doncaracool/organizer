import test from 'node:test';
import assert from 'node:assert/strict';
import { incomeFor, bucketsFor, balance, allocate, parsePercent, formatPercent, validateIncome, validateBucket } from '../js/modules/fixed-expenses/budget.js';
import { editVersion, endVersion } from '../js/core/versions.js';

const inc = (o = {}) => ({ id: 'i1', taskId: 'salary', amount: 200000, active: true, validFrom: '2026-01-01', validTo: null, ...o });
const bk = (o = {}) => ({ id: 'b1', taskId: 'b1', order: 1, name: 'Fondo', mode: 'amount', value: 20000, active: true, validFrom: '2026-01-01', validTo: null, ...o });

test('stipendio con storico: i mesi passati non cambiano', () => {
  const r = editVersion(inc(), inc({ id: 'i2', amount: 220000, validFrom: '2026-12-01' }), '2026-12-01');
  assert.equal(r.put[0].validTo, '2026-11-30');
  assert.equal(incomeFor(r.put, '2026-11').amount, 200000);
  assert.equal(incomeFor(r.put, '2026-12').amount, 220000);
  assert.equal(incomeFor(r.put, '2025-12'), null);
});
test('stipendio rimosso da un mese', () => {
  const r = endVersion(inc(), '2027-01-01');
  assert.ok(incomeFor(r.put, '2026-12')); assert.equal(incomeFor(r.put, '2027-01'), null);
  assert.deepEqual(endVersion(inc({ validFrom: '2027-01-01' }), '2027-01-01'), { del: ['i1'] });
});
test('percentuali: lettura e formato', () => {
  assert.equal(parsePercent('12,5'), 1250); assert.equal(parsePercent('20 %'), 2000);
  assert.ok(Number.isNaN(parsePercent('0'))); assert.ok(Number.isNaN(parsePercent('101'))); assert.ok(Number.isNaN(parsePercent('')));
  assert.ok(formatPercent(1250).startsWith('12,5'));
});
test('ripartizione con importo, percentuale e resto', () => {
  const a = allocate(120000, [bk(), bk({ id: 'b2', order: 2, mode: 'percent', value: 2000 }), bk({ id: 'b3', order: 3, mode: 'rest', value: 0 })]);
  assert.deepEqual(a.rows.map(r => r.amount), [20000, 24000, 76000]);
  assert.equal(a.assigned, 120000); assert.equal(a.unassigned, 0); assert.equal(a.over, 0);
});
test('senza voce "resto" resta del non assegnato', () => {
  const a = allocate(120000, [bk(), bk({ id: 'b2', order: 2, mode: 'percent', value: 2000 })]);
  assert.equal(a.assigned, 44000); assert.equal(a.unassigned, 76000);
});
test('assegnato in eccesso e percentuali oltre il 100%', () => {
  const a = allocate(30000, [bk({ value: 40000 })]);
  assert.equal(a.over, 10000); assert.equal(a.unassigned, 0);
  assert.ok(allocate(100000, [bk({ mode: 'percent', value: 6000 }), bk({ id: 'b2', mode: 'percent', value: 5000 })]).percentOver);
});
test('"il resto" non va sotto zero quando gli importi superano il residuo', () => {
  const a = allocate(30000, [bk({ value: 40000 }), bk({ id: 'b2', order: 2, mode: 'rest', value: 0 })]);
  assert.equal(a.rows[1].amount, 0); assert.equal(a.over, 10000);
});
test('spese superiori allo stipendio: deficit e percentuali a zero', () => {
  const b = balance(inc({ amount: 50000 }), 80000, [bk({ mode: 'percent', value: 2000 })]);
  assert.equal(b.residual, -30000); assert.equal(b.deficit, 30000);
  assert.equal(b.rows[0].amount, 0); assert.equal(b.over, 0);
  assert.equal(balance(null, 1000, []).hasIncome, false);
});
test('arrotondamento delle percentuali in centesimi', () => assert.equal(allocate(10000, [bk({ mode: 'percent', value: 3333 })]).rows[0].amount, 3333));
test('voci valide per mese', () => {
  const list = [bk({ validTo: '2026-06-30' }), bk({ id: 'b2', order: 2, validFrom: '2026-07-01' }), bk({ id: 'b3', active: false })];
  assert.deepEqual(bucketsFor(list, '2026-05').map(b => b.id), ['b1']);
  assert.deepEqual(bucketsFor(list, '2026-07').map(b => b.id), ['b2']);
});
test('validazione stipendio e voci', () => {
  assert.deepEqual(validateIncome(inc(), inc()), []);
  assert.equal(validateIncome(inc({ amount: 0 }), null).length, 1);
  assert.equal(validateIncome(inc({ validFrom: '2025-12-01' }), inc()).length, 1);
  assert.deepEqual(validateBucket(bk(), null, []), []);
  assert.ok(validateBucket(bk({ name: '' }), null, []).length >= 1);
  assert.ok(validateBucket(bk({ mode: 'percent', value: 20000 }), null, []).length >= 1);
  assert.ok(validateBucket(bk({ mode: 'rest', value: 0 }), null, [bk({ id: 'x', mode: 'rest', value: 0 })]).length >= 1);
  assert.deepEqual(validateBucket(bk({ mode: 'rest', value: 0 }), null, [bk({ id: 'x', mode: 'rest', value: 0, active: false })]), []);
});

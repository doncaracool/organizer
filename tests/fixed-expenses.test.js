import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEuro, isDue, dueDay, monthView, validate, addMonths, monthlyEquivalent } from '../js/modules/fixed-expenses/logic.js';

const ex = (o = {}) => ({ id: 'a', name: 'Affitto', amount: 50000, category: 'Casa', dueDay: 5, cadence: 1, startMonth: '2026-01', endMonth: null, active: true, ...o });

test('parseEuro: formato italiano', () => {
  assert.equal(parseEuro('1.234,56 €'), 123456);
  assert.equal(parseEuro('12,5'), 1250);
  assert.equal(parseEuro('12.50'), 1250);
  assert.ok(Number.isNaN(parseEuro('abc')));
});
test('addMonths attraversa l\'anno', () => assert.equal(addMonths('2026-12', 1), '2027-01'));
test('cadenza bimestrale e annuale', () => {
  const b = ex({ cadence: 2 });
  assert.ok(isDue(b, '2026-03')); assert.ok(!isDue(b, '2026-04'));
  const a = ex({ cadence: 12, startMonth: '2026-06' });
  assert.ok(isDue(a, '2027-06')); assert.ok(!isDue(a, '2027-05'));
  assert.equal(monthlyEquivalent(ex({ cadence: 12, amount: 12000 })), 1000);
});
test('giorno 31 nei mesi corti', () => {
  assert.equal(dueDay(ex({ dueDay: 31 }), '2026-02'), 28);
  assert.equal(dueDay(ex({ dueDay: 31 }), '2028-02'), 29);
});
test('fine rata e sospensione', () => {
  const r = ex({ endMonth: '2026-03' });
  assert.ok(isDue(r, '2026-03')); assert.ok(!isDue(r, '2026-04'));
  assert.ok(!isDue(ex({ active: false }), '2026-05'));
});
test('riepilogo del mese', () => {
  const list = [ex(), ex({ id: 'b', name: 'Auto', amount: 8000, category: 'Rate/Finanziamenti', dueDay: 20, endMonth: '2026-12' })];
  const pays = [{ key: 'a|2026-11', expenseId: 'a', month: '2026-11' }];
  const v = monthView(list, pays, '2026-11', new Date(2026, 10, 10));
  assert.equal(v.total, 58000); assert.equal(v.paidTotal, 50000); assert.equal(v.toPay, 8000);
  assert.equal(v.items.find(i => i.id === 'b').remaining, 2);
  assert.equal(v.items[0].id, 'b');
  assert.equal(v.byCategory[0].category, 'Casa');
});
test('spese scadute', () => {
  const d = new Date(2026, 10, 10);
  assert.ok(monthView([ex({ dueDay: 5 })], [], '2026-11', d).items[0].overdue);
  assert.ok(!monthView([ex({ dueDay: 15 })], [], '2026-11', d).items[0].overdue);
  assert.ok(monthView([ex()], [], '2026-10', d).items[0].overdue);
});
test('validazione', () => {
  assert.deepEqual(validate(ex()), []);
  assert.ok(validate(ex({ name: '', amount: 0 })).length >= 2);
  assert.equal(validate(ex({ endMonth: '2025-12' })).length, 1);
});

import { isFutureMonth, canTogglePaid } from '../js/modules/fixed-expenses/logic.js';
test('spunta pagata: mese corrente e passati sì, futuri no (salvo annullare)', () => {
  assert.ok(canTogglePaid('2026-12', false, '2026-12'));
  assert.ok(canTogglePaid('2026-03', true, '2026-12'));
  assert.ok(!canTogglePaid('2027-01', false, '2026-12'));
  assert.ok(canTogglePaid('2027-01', true, '2026-12'));
  assert.ok(isFutureMonth('2027-01', '2026-12')); assert.ok(!isFutureMonth('2026-12', '2026-12'));
});
import { dueSoonLabel, daysUntil } from '../js/modules/fixed-expenses/logic.js';
test('promemoria: oggi, domani, tra 2 e 3 giorni (date locali)', () => {
  const now = new Date(2026, 11, 2, 1, 36); // 2 dicembre 2026, 01:36 ora locale
  assert.equal(daysUntil('2026-12', 2, now), 0); assert.equal(daysUntil('2026-12', 3, now), 1);
  assert.equal(daysUntil('2026-12', 4, now), 2); assert.equal(daysUntil('2026-12', 5, now), 3);
  assert.equal(daysUntil('2026-12', 1, now), -1);
  assert.deepEqual([0, 1, 2, 3, 4, -1].map(d => dueSoonLabel(d)), ['Scade oggi', 'Scade domani', 'Tra 2 giorni', 'Tra 3 giorni', '', '']);
});
test('promemoria: 23:59 e cambio dell\'ora legale non sfasano il giorno', () => {
  assert.equal(daysUntil('2026-12', 3, new Date(2026, 11, 2, 23, 59)), 1);
  assert.equal(daysUntil('2026-03', 30, new Date(2026, 2, 28, 12)), 2); // ora legale il 29 marzo
  assert.equal(daysUntil('2026-10', 26, new Date(2026, 9, 24, 12)), 2); // ora solare il 25 ottobre
});
test('promemoria: giorno 31 in un mese di 30 giorni vale il 30', () => {
  assert.equal(daysUntil('2026-11', 31, new Date(2026, 10, 29)), 1);
  assert.equal(daysUntil('2026-02', 31, new Date(2026, 1, 28)), 0);
});
test('promemoria in monthView: domani compare, pagata sparisce, altri mesi mai', () => {
  const now = new Date(2026, 11, 2, 1, 36);
  const list = [0, 1, 2, 3, 4].map(n => ex({ id: `d${n}`, name: `+${n}`, dueDay: 2 + n }));
  const v = monthView(list, [], '2026-12', now), by = Object.fromEntries(v.items.map(i => [i.id, i.soon]));
  assert.deepEqual(by, { d0: 'Scade oggi', d1: 'Scade domani', d2: 'Tra 2 giorni', d3: 'Tra 3 giorni', d4: '' });
  const paid = monthView(list, [{ month: '2026-12', expenseId: 'd1' }], '2026-12', now);
  assert.equal(paid.items.find(i => i.id === 'd1').soon, '');
  assert.ok(monthView(list, [], '2027-01', now).items.every(i => !i.soon));
  assert.ok(monthView(list, [], '2026-11', now).items.every(i => !i.soon));
  const v31 = monthView([ex({ id: 'z', dueDay: 31 })], [], '2026-11', new Date(2026, 10, 29));
  assert.equal(v31.items[0].soon, 'Scade domani');
});
import { timeKey } from '../js/core/dates.js';
test('ora locale HH:MM', () => {
  assert.equal(timeKey(new Date(2026, 11, 2, 7, 5)), '07:05'); assert.equal(timeKey(new Date(2026, 11, 2, 23, 59)), '23:59');
});

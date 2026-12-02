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

// ---- Entrate extra, accumulo, obiettivi ----
import { extrasFor, validateExtra, computeMonth, monthSeries, accumulate, goalEta, startOf, latestOf } from '../js/modules/fixed-expenses/budget.js';
import { percentShares, endingSoon } from '../js/modules/fixed-expenses/logic.js';

const xt = (o = {}) => ({ id: 'x1', taskId: 'x1', order: 1, name: 'Tredicesima', amount: 200000, kind: 'yearly', firstMonth: '2026-12', endMonth: null, bucketId: null, validFrom: '2026-12-01', validTo: null, ...o });
const exp = (o = {}) => ({ id: 'e1', name: 'Affitto', amount: 80000, category: 'Casa', dueDay: 5, cadence: 1, startMonth: '2026-01', endMonth: null, active: true, ...o });
const st = (o = {}) => ({ expenses: [exp()], income: [inc()], buckets: [bk(), bk({ id: 'b2', taskId: 'b2', order: 2, name: 'Spendibili', mode: 'rest', value: 0 })], extras: [], ...o });

test('entrate extra: una tantum, ogni anno, ogni mese, con fine', () => {
  const once = xt({ kind: 'once', firstMonth: '2026-07', validFrom: '2026-07-01' });
  assert.equal(extrasFor([once], '2026-07').length, 1); assert.equal(extrasFor([once], '2027-07').length, 0);
  assert.equal(extrasFor([xt()], '2027-12').length, 1); assert.equal(extrasFor([xt()], '2027-11').length, 0);
  assert.equal(extrasFor([xt()], '2025-12').length, 0);
  const m = xt({ kind: 'monthly', firstMonth: '2026-03', endMonth: '2026-05', validFrom: '2026-03-01' });
  assert.deepEqual(['2026-02', '2026-03', '2026-05', '2026-06'].map(k => extrasFor([m], k).length), [0, 1, 1, 0]);
});
test('entrate extra: cambio importo da un mese non altera gli anni passati', () => {
  const r = editVersion(xt(), xt({ id: 'x2', amount: 250000, validFrom: '2027-12-01' }), '2027-12-01');
  assert.equal(extrasFor(r.put, '2026-12')[0].amount, 200000);
  assert.equal(extrasFor(r.put, '2027-12')[0].amount, 250000);
});
test('validazione entrate extra', () => {
  assert.deepEqual(validateExtra(xt(), null), []);
  assert.ok(validateExtra(xt({ name: '', amount: 0 }), null).length >= 2);
  assert.equal(validateExtra(xt({ kind: 'once', endMonth: '2027-01' }), null).length, 1);
  assert.equal(validateExtra(xt({ endMonth: '2026-11' }), null).length, 1);
  assert.equal(validateExtra(xt({ validFrom: '2026-11-01' }), xt()).length, 1);
});
test('extra nel residuo: aumenta percentuali e "il resto", lo stipendio non cambia', () => {
  const s = st({ extras: [xt()] }), m = computeMonth(s, '2026-12');
  assert.equal(m.salary, 200000); assert.equal(m.totalIncome, 400000); assert.equal(m.residual, 320000);
  assert.deepEqual(m.rows.map(r => r.amount), [20000, 300000]);
  assert.equal(computeMonth(s, '2027-01').totalIncome, 200000);
});
test('extra destinata a una voce: va tutta lì e non entra nelle percentuali', () => {
  const s = st({ buckets: [bk({ mode: 'percent', value: 1000 }), bk({ id: 'b2', taskId: 'b2', order: 2, name: 'Vacanze', value: 5000 })], extras: [xt({ bucketId: 'b2' })] });
  const m = computeMonth(s, '2026-12');
  assert.equal(m.distributable, 120000); assert.equal(m.directedTotal, 200000);
  assert.equal(m.rows[0].amount, 12000);
  assert.equal(m.rows[1].quota, 5000); assert.equal(m.rows[1].direct, 200000); assert.equal(m.rows[1].amount, 205000);
  assert.equal(m.assigned, 217000); assert.equal(m.unassigned, 103000);
});
test('extra destinata a una voce non attiva: torna nel residuo', () => {
  const m = computeMonth(st({ extras: [xt({ bucketId: 'sparita' })] }), '2026-12');
  assert.equal(m.extras[0].directed, false); assert.equal(m.distributable, 320000);
});
test('bilancio con sole entrate extra, senza stipendio', () => {
  const m = computeMonth(st({ income: [], extras: [xt()] }), '2026-12');
  assert.equal(m.hasIncome, true); assert.equal(m.hasSalary, false); assert.equal(m.residual, 120000);
  assert.equal(computeMonth(st({ income: [] }), '2026-11').hasIncome, false);
});
test('accumulo: segue i cambi di stipendio e di quota mese per mese', () => {
  const income = editVersion(inc(), inc({ id: 'i2', amount: 300000, validFrom: '2026-04-01' }), '2026-04-01').put;
  const buckets = [bk({ mode: 'percent', value: 1000, validTo: '2026-02-28' }), bk({ id: 'b1v2', mode: 'percent', value: 2000, validFrom: '2026-03-01' })];
  const series = monthSeries(st({ income, buckets }), '2026-01', '2026-04');
  // residui: 120.000 ×3 poi 220.000; quote: 10%, 10%, 20%, 20%
  assert.equal(accumulate(series, '2026-01', '2026-04').byBucket.b1, 12000 + 12000 + 24000 + 44000);
  assert.equal(accumulate(series, '2026-03', '2026-04').byBucket.b1, 68000);
  assert.equal(accumulate(series, '2026-05', '2026-04').total, 0);
});
test('accumulo: i mesi senza entrate non danno quote e vengono contati', () => {
  const series = monthSeries(st({ income: [inc({ validFrom: '2026-03-01' })] }), '2026-01', '2026-04');
  const a = accumulate(series, '2026-01', '2026-04');
  assert.equal(a.skipped, 2); assert.equal(a.byBucket.b1, 40000);
});
test('obiettivo: raggiunto, previsto o non raggiungibile', () => {
  const series = monthSeries(st(), '2026-01', '2027-12');
  assert.deepEqual(goalEta(series, 'b1', 60000, '2026-01', '2026-06'), { state: 'reached', month: '2026-03' });
  assert.deepEqual(goalEta(series, 'b1', 200000, '2026-01', '2026-06'), { state: 'future', month: '2026-10' });
  assert.equal(goalEta(series, 'b1', 99999999, '2026-01', '2026-06').state, 'never');
});
test('decorrenza e ultima versione di una voce', () => {
  const vs = [bk({ validTo: '2026-05-31' }), bk({ id: 'v2', name: 'Fondo nuovo', validFrom: '2026-06-01' })];
  assert.equal(startOf(vs, 'b1'), '2026-01'); assert.equal(latestOf(vs, 'b1').name, 'Fondo nuovo');
});
test('obiettivo non valido rifiutato', () => {
  assert.equal(validateBucket(bk({ goal: 0 }), null, []).length, 1);
  assert.equal(validateBucket(bk({ goal: NaN }), null, []).length, 1);
  assert.deepEqual(validateBucket(bk({ goal: 300000 }), null, []), []);
});
test('percentuali per categoria: sommano sempre 100', () => {
  assert.deepEqual(percentShares([1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(percentShares([52000, 14000, 6000, 8000]), [65, 18, 7, 10]);
  assert.deepEqual(percentShares([]), []); assert.deepEqual(percentShares([0, 0]), [0, 0]);
  const p = percentShares([30698, 2367, 1999, 4500]); assert.equal(p.reduce((s, v) => s + v, 0), 100);
});
test('rate in chiusura nei prossimi 12 mesi', () => {
  const list = [exp({ id: 'a', name: 'Auto', amount: 30000, endMonth: '2027-03' }), exp({ id: 'b', name: 'Occhiali', amount: 2367, endMonth: '2026-12' }),
    exp({ id: 'c', endMonth: '2028-01' }), exp({ id: 'd', endMonth: '2026-10' }), exp({ id: 'e', endMonth: '2027-01', active: false }),
    exp({ id: 'f', name: 'Assicurazione', amount: 60000, cadence: 12, endMonth: '2027-06' })];
  const r = endingSoon(list, '2026-12');
  assert.deepEqual(r.items.map(i => i.id), ['b', 'a', 'f']);
  assert.equal(r.items[2].monthly, 5000); assert.equal(r.total, 2367 + 30000 + 5000);
});

// ---- Versato, spendibile, obiettivo raggiunto, gruppi per categoria ----
import { depositsSum, spendableOf, goalStatus } from '../js/modules/fixed-expenses/budget.js';
import { groupByCategory } from '../js/modules/fixed-expenses/logic.js';
const dep = (taskId, month, amount) => ({ key: `${taskId}|${month}`, taskId, month, amount });

test('versato: somma per voce nell\'intervallo', () => {
  const d = [dep('b1', '2026-01', 20000), dep('b1', '2026-02', 15000), dep('b2', '2026-02', 5000), dep('b1', '2027-01', 20000)];
  const r = depositsSum(d, '2026-01', '2026-12');
  assert.deepEqual(r.byBucket, { b1: 35000, b2: 5000 }); assert.equal(r.total, 40000);
});
test('spendibile: non assegnato, oppure la voce "Il resto"', () => {
  const m1 = computeMonth(st({ buckets: [bk()] }), '2026-06');
  assert.equal(spendableOf(m1).amount, 100000); assert.equal(spendableOf(m1).rest, null);
  const m2 = computeMonth(st(), '2026-06'), s2 = spendableOf(m2);
  assert.equal(s2.amount, 100000); assert.equal(s2.rest.taskId, 'b2'); assert.deepEqual(s2.saves.map(r => r.taskId), ['b1']);
  const m3 = computeMonth(st({ buckets: [bk({ value: 150000 })] }), '2026-06');
  assert.equal(spendableOf(m3).amount, 0); assert.equal(m3.over, 30000);
});
test('obiettivo sul versato: raggiunto resta raggiunto, l\'accumulo continua', () => {
  const series = monthSeries(st(), '2026-01', '2027-12');
  const d = ['01', '02', '03', '04'].map(m => dep('b1', `2026-${m}`, 20000));
  const r = goalStatus(series, d, 'b1', 60000, '2026-01', '2026-06');
  assert.equal(r.state, 'reached'); assert.equal(r.month, '2026-03'); assert.equal(r.done, 80000);
});
test('obiettivo sul versato: i mesi non versati non contano, la previsione parte dopo il mese', () => {
  const series = monthSeries(st(), '2026-01', '2027-12');
  const r = goalStatus(series, [dep('b1', '2026-01', 20000)], 'b1', 100000, '2026-01', '2026-06');
  assert.equal(r.state, 'future'); assert.equal(r.done, 20000); assert.equal(r.month, '2026-10');
  assert.equal(goalStatus(series, [], 'b1', 99999999, '2026-01', '2026-06').state, 'never');
});
test('nuovo obiettivo dopo il traguardo conta tutto l\'accumulo', () => {
  const series = monthSeries(st(), '2026-01', '2027-12');
  const d = ['01', '02', '03', '04'].map(m => dep('b1', `2026-${m}`, 20000));
  const r = goalStatus(series, d, 'b1', 120000, '2026-01', '2026-04');
  assert.equal(r.state, 'future'); assert.equal(r.done, 80000); assert.equal(r.month, '2026-06');
});
test('spese raggruppate per categoria nell\'ordine fisso', () => {
  const g = groupByCategory([exp({ id: 'a', category: 'Rate/Finanziamenti', amount: 100 }), exp({ id: 'b', category: 'Casa', amount: 200 }),
    exp({ id: 'c', category: 'Abbonamenti', amount: 50 }), exp({ id: 'd', category: 'Casa', amount: 300 }), exp({ id: 'e', category: 'Hobby', amount: 10 })]);
  assert.deepEqual(g.map(x => x.category), ['Casa', 'Abbonamenti', 'Rate/Finanziamenti', 'Hobby']);
  assert.equal(g[0].total, 500); assert.deepEqual(g[0].items.map(i => i.id), ['b', 'd']);
});

// ---- Consuntivo: contano solo le spunte ----
import { actualMonth, yearActual } from '../js/modules/fixed-expenses/budget.js';
const pay = (id, month) => ({ key: `${id}|${month}`, expenseId: id, month });
test('consuntivo del mese: senza spunte la disponibilità è tutta lì', () => {
  const a = actualMonth(st(), '2026-06');
  assert.equal(a.income, 200000); assert.equal(a.paid, 0); assert.equal(a.toPay, 80000); assert.equal(a.deposited, 0);
  assert.equal(a.rimane, 200000); assert.equal(a.spendable, 200000);
  assert.equal(a.plannedRimane, 120000); assert.equal(a.plannedSpendable, 100000); assert.equal(a.toDeposit, 20000);
});
test('consuntivo del mese: scalano solo spese pagate e versamenti spuntati', () => {
  const a = actualMonth(st({ payments: [pay('e1', '2026-06')], deposits: [dep('b1', '2026-06', 15000)] }), '2026-06');
  assert.equal(a.paid, 80000); assert.equal(a.rimane, 120000); assert.equal(a.deposited, 15000); assert.equal(a.spendable, 105000);
  assert.equal(a.toDeposit, 0);
  // pagando e versando tutto il previsto, l'effettivo coincide con lo spendibile del piano
  const b = actualMonth(st({ payments: [pay('e1', '2026-06')], deposits: [dep('b1', '2026-06', 20000)] }), '2026-06');
  assert.equal(b.spendable, b.plannedSpendable); assert.equal(b.spendable, spendableOf(computeMonth(st(), '2026-06')).amount);
});
test('consuntivo del mese: una spesa saltata resta disponibile', () => {
  const a = actualMonth(st({ expenses: [exp(), exp({ id: 'e2', amount: 5000 })], payments: [pay('e1', '2026-06')] }), '2026-06');
  assert.equal(a.paid, 80000); assert.equal(a.toPay, 5000); assert.equal(a.spendable, 120000);
});
test('consuntivo dell\'anno: solo mesi fino a oggi, versato per voce mese per mese', () => {
  const s = st({ payments: [pay('e1', '2026-01'), pay('e1', '2026-02')], deposits: [dep('b1', '2026-01', 20000), dep('b1', '2026-03', 10000), dep('b1', '2026-12', 20000)] });
  const y = yearActual(s, 2026, '2026-03');
  assert.equal(y.rows.length, 12); assert.equal(y.rows.filter(r => r.future).length, 9);
  assert.equal(y.tot.months, 3); assert.equal(y.tot.income, 600000); assert.equal(y.tot.paid, 160000); assert.equal(y.tot.deposited, 30000);
  assert.equal(y.tot.spendable, 600000 - 160000 - 30000);
  assert.deepEqual(y.byBucket.b1, { total: 30000, months: { '2026-01': 20000, '2026-03': 10000 } });
  assert.equal(y.rows[11].income, 200000); // il futuro mostra solo le entrate previste
});
test('consuntivo dell\'anno: mesi senza entrate né spunte non contano', () => {
  const y = yearActual(st({ income: [inc({ validFrom: '2026-03-01' })] }), 2026, '2026-04');
  assert.equal(y.tot.months, 2); assert.equal(y.rows[0].active, false);
});
import { pendingDeposits } from '../js/modules/fixed-expenses/budget.js';
test('quote da versare: esclude quelle già spuntate, "Il resto" e importi a zero', () => {
  const s = st({ buckets: [bk(), bk({ id: 'b2', taskId: 'b2', order: 2, value: 5000 }), bk({ id: 'b3', taskId: 'b3', order: 3, mode: 'rest', value: 0 })] });
  assert.deepEqual(pendingDeposits(s, '2026-06').map(r => r.taskId), ['b1', 'b2']);
  assert.deepEqual(pendingDeposits({ ...s, deposits: [dep('b1', '2026-06', 20000)] }, '2026-06').map(r => r.taskId), ['b2']);
  assert.deepEqual(pendingDeposits(st({ income: [] }), '2026-06'), []);
});

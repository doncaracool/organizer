// v36: spese fisse a budget (a scalare, chiusura manuale, sforamento) e accantonamento per spese non mensili.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeIDB } from './fake-idb.js';
import { CADENCES, validate, monthView, asidePlan, asideFor, nextDue } from '../js/modules/fixed-expenses/logic.js';
import { actualMonth, computeMonth } from '../js/modules/fixed-expenses/budget.js';
import { validateSpend, defaultSpendDate } from '../js/modules/fixed-expenses/dynamic-view.js';

const NOW = new Date(2026, 11, 3, 10); // 3 dicembre 2026, ora locale
const E = (o = {}) => ({ id: 'e', name: 'Spesa', amount: 10000, category: 'Altro', dueDay: 10, cadence: 1, startMonth: '2026-01', endMonth: null, note: '', active: true, ...o });
const benz = E({ id: 'b', name: 'Benzina', amount: 20000, category: 'Trasporti', dynamic: true });
const sp = (amount, date = '2026-12-02', id = String(Math.random())) => ({ id, expenseId: 'b', month: date.slice(0, 7), date, amount, note: '' });
const income = [{ id: 'i', taskId: 'inc', amount: 200000, validFrom: '2026-01-01', validTo: null }];
const state = o => ({ expenses: [], payments: [], income, buckets: [], extras: [], deposits: [], spends: [], ...o });

test('cadenze: c\'è la Semestrale; regole di validazione delle nuove opzioni', () => {
  assert.equal(CADENCES[6], 'Semestrale');
  assert.deepEqual(validate(benz), []);
  assert.match(validate(E({ dynamic: true, cadence: 2 }))[0], /solo per le spese mensili/);
  assert.match(validate(E({ setAside: true }))[0], /solo per le spese non mensili/);
  assert.ok(validate(E({ cadence: 6, setAside: true, dynamic: true })).some(e => /non entrambi/.test(e)));
  assert.match(validate(E({ cadence: 6, setAside: true, setAsideFrom: '2026-13' }))[0], /inizio accantonamento/);
  assert.deepEqual(validate(E({ cadence: 6, setAside: true, setAsideFrom: '2026-01' })), []);
});

test('a scalare: speso, residuo, avanzamento; il budget resta impegnato finché il mese è aperto', () => {
  const v = monthView([benz], [], '2026-12', NOW, { spends: [sp(6000), sp(13000, '2026-12-03'), sp(5000, '2026-11-20')] });
  const i = v.items[0];
  assert.deepEqual([i.budget, i.spent, i.left, i.over, i.closed], [20000, 19000, 1000, 0, false]);
  assert.deepEqual([i.amount, i.paidAmount, v.total, v.paidTotal, v.toPay], [20000, 19000, 20000, 19000, 1000]);
  assert.equal(i.overdue, false); assert.equal(i.soon, '');
  // Bilancio: lo spendibile reale conta lo speso; il previsto tiene impegnato il budget
  const a = actualMonth(state({ expenses: [benz], spends: [sp(6000), sp(13000)] }), '2026-12');
  assert.deepEqual([a.spendable, a.plannedSpendable], [200000 - 19000, 200000 - 20000]);
  // il piano del Bilancio (quote) usa sempre il budget pieno
  assert.equal(computeMonth(state({ expenses: [benz], spends: [sp(19000)] }), '2026-12').expenses, 20000);
});

test('a scalare: "Chiudi il budget del mese" porta subito il residuo nello spendibile previsto (centesimi esatti)', () => {
  const closed = [{ key: 'b|2026-12', expenseId: 'b', month: '2026-12', kind: 'closed', paidAt: 'x' }];
  const spends = [sp(6033), sp(12966)];                                  // 189,99 € → residuo 10,01 €
  const v = monthView([benz], closed, '2026-12', NOW, { spends });
  assert.deepEqual([v.items[0].closed, v.items[0].paid, v.items[0].amount, v.items[0].left, v.toPay], [true, true, 18999, 1001, 0]);
  const open = actualMonth(state({ expenses: [benz], spends }), '2026-12');
  const shut = actualMonth(state({ expenses: [benz], spends, payments: closed }), '2026-12');
  assert.equal(shut.plannedSpendable - open.plannedSpendable, 1001);     // +10,01 € nello spendibile previsto
  assert.equal(shut.spendable, open.spendable);                          // lo spendibile reale non cambia
  // riaperto (record tolto) → torna come prima
  assert.equal(actualMonth(state({ expenses: [benz], spends }), '2026-12').plannedSpendable, open.plannedSpendable);
});

test('a scalare: budget superato → segnalato; il Bilancio segue le uscite reali senza blocchi', () => {
  const spends = [sp(15000), sp(7550)];                                  // 225,50 €
  const i = monthView([benz], [], '2026-12', NOW, { spends }).items[0];
  assert.deepEqual([i.over, i.left, i.amount, i.paidAmount], [2550, -2550, 22550, 22550]);
  const a = actualMonth(state({ expenses: [benz], spends }), '2026-12');
  assert.deepEqual([a.spendable, a.plannedSpendable, a.toPay], [200000 - 22550, 200000 - 22550, 0]);
  const closed = [{ key: 'b|2026-12', expenseId: 'b', month: '2026-12', kind: 'closed' }];
  assert.equal(actualMonth(state({ expenses: [benz], spends, payments: closed }), '2026-12').plannedSpendable, 200000 - 22550);
});

test('spese reali: validazione e giorno proposto (date locali)', () => {
  assert.deepEqual(validateSpend({ amount: 4550, date: '2026-12-03', month: '2026-12' }), []);
  assert.match(validateSpend({ amount: 0, date: '2026-12-03', month: '2026-12' })[0], /quanto hai speso/);
  assert.match(validateSpend({ amount: NaN, date: '2026-12-03', month: '2026-12' })[0], /quanto hai speso/);
  assert.match(validateSpend({ amount: 100, date: '2026-11-30', month: '2026-12' })[0], /dicembre 2026/);
  assert.equal(defaultSpendDate('2026-12', '2026-12-03'), '2026-12-03');
  assert.equal(defaultSpendDate('2026-11', '2026-12-03'), '2026-11-01');
});

test('accantonamento, ciclo completo: semestrale 200 € a giugno → 33,33 € da gennaio a maggio, giugno paga il resto', () => {
  const ass = E({ id: 'a', amount: 20000, cadence: 6, startMonth: '2026-06', setAside: true, setAsideFrom: '2026-01' });
  assert.equal(nextDue(ass, '2026-01'), '2026-06'); assert.equal(nextDue(ass, '2026-07'), '2026-12');
  const p = asidePlan(ass, '2026-06');
  assert.deepEqual(p.months, ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05']);
  assert.deepEqual(p.quotas, [3333, 3333, 3333, 3333, 3333]); assert.equal(p.full, true);
  assert.equal(asideFor(ass, '2026-06'), null);                          // il mese di pagamento non è una quota
  // giugno: tutte spuntate → 200 − 5 × 33,33 = 33,35 €
  const pays = p.months.map(m => ({ key: `a|${m}`, expenseId: 'a', month: m, kind: 'aside', amount: 3333 }));
  let d = monthView([ass], pays, '2026-06', NOW).items[0];
  assert.deepEqual([d.amount, d.setAside.saved, d.setAside.full], [3335, 16665, 20000]);
  // solo due quote spuntate → resta da pagare 200 − 66,66
  d = monthView([ass], pays.slice(0, 2), '2026-06', NOW).items[0];
  assert.equal(d.amount, 13334);
  // nessuna spunta → l'intera cifra
  assert.equal(monthView([ass], [], '2026-06', NOW).items[0].amount, 20000);
  // bimestrale 200 € → 100 € nel mese prima, 100 € nel mese di pagamento
  const bim = E({ id: 't', amount: 20000, cadence: 2, startMonth: '2026-02', setAside: true, setAsideFrom: '2026-01' });
  assert.deepEqual(asidePlan(bim, '2026-12').quotas, [10000]);
});

test('accantonamento a metà ciclo: importo diviso sui mesi rimasti prima del pagamento, centesimi esatti', () => {
  const ass = E({ id: 'a', amount: 20000, cadence: 6, startMonth: '2026-06', setAside: true, setAsideFrom: '2026-09' });
  const p = asidePlan(ass, '2026-12');
  assert.deepEqual(p.months, ['2026-09', '2026-10', '2026-11']);
  assert.deepEqual(p.quotas, [6667, 6667, 6666]); assert.equal(p.quotas.reduce((s, q) => s + q, 0), 20000);
  assert.equal(p.full, false);
  assert.equal(asideFor(ass, '2026-08'), null);                          // prima dell'attivazione nessuna quota
  const pays = p.months.map((m, i) => ({ key: `a|${m}`, expenseId: 'a', month: m, kind: 'aside', amount: p.quotas[i] }));
  assert.equal(monthView([ass], pays, '2026-12', NOW).items[0].amount, 0);       // già tutto da parte
  // cambio anno: semestrale di febbraio attivata a dicembre → dicembre e gennaio
  const feb = E({ id: 'f', amount: 10001, cadence: 6, startMonth: '2027-02', setAside: true, setAsideFrom: '2026-12' });
  assert.deepEqual(asidePlan(feb, '2027-02'), { due: '2027-02', months: ['2026-12', '2027-01'], quotas: [5001, 5000], full: false });
  // attivata nel mese stesso del pagamento: nessuna quota per questo ciclo, dal successivo ciclo completo
  const late = E({ id: 'l', amount: 12000, cadence: 3, startMonth: '2026-03', setAside: true, setAsideFrom: '2026-12' });
  assert.deepEqual(asidePlan(late, '2026-12').months, []);
  assert.deepEqual(asidePlan(late, '2027-03').quotas, [4000, 4000]);
});

test('accantonamento nel mese: quota spuntabile, barra di completamento, niente doppi conteggi nello spendibile', () => {
  const ass = E({ id: 'a', amount: 20000, cadence: 6, startMonth: '2026-06', setAside: true, setAsideFrom: '2026-07' });
  const prev = ['2026-07', '2026-08', '2026-09', '2026-10'].map(m => ({ key: `a|${m}`, expenseId: 'a', month: m, kind: 'aside', amount: 3333 }));
  // novembre, non ancora spuntata
  let v = monthView([ass], prev, '2026-11', NOW), q = v.items[0];
  assert.deepEqual([q.amount, q.paid, q.aside.due, q.aside.index, q.aside.of, q.aside.saved, q.aside.full], [3333, false, '2026-12', 4, 5, 13332, 20000]);
  assert.deepEqual([v.total, v.paidTotal], [3333, 0]);
  // spuntata: importo salvato alla spunta (anche se la quota cambiasse dopo)
  const nov = { key: 'a|2026-11', expenseId: 'a', month: '2026-11', kind: 'aside', amount: 3333 };
  v = monthView([ass], [...prev, nov], '2026-11', NOW); q = v.items[0];
  assert.deepEqual([q.paid, q.aside.saved, v.paidTotal], [true, 16665, 3333]);
  // spendibile: novembre −33,33; dicembre −(200 − 166,65) = −33,35 → in tutto 200 €, mai 366,65
  const s = state({ expenses: [ass], payments: [...prev, nov, { key: 'a|2026-12', expenseId: 'a', month: '2026-12', paidAt: 'x' }] });
  assert.equal(200000 - actualMonth(s, '2026-11').spendable, 3333);
  assert.equal(200000 - actualMonth(s, '2026-12').spendable, 3335);
  // previsto (Bilancio): quote previste nei mesi prima, differenza nel mese di pagamento
  assert.equal(computeMonth(s, '2026-11').expenses, 3333);
  assert.equal(computeMonth(s, '2026-12').expenses, 20000 - 5 * 3333);
  // spese normali e non mensili senza opzione: identiche a prima
  const plain = E({ id: 'p', amount: 30000, cadence: 6, startMonth: '2026-06' });
  assert.equal(monthView([plain], [], '2026-11', NOW).items.length, 0);
  assert.equal(monthView([plain], [], '2026-12', NOW).items[0].amount, 30000);
  // vecchi pagamenti senza "kind" restano "pagata"
  assert.equal(monthView([plain], [{ key: 'p|2026-12', expenseId: 'p', month: '2026-12', paidAt: 'x' }], '2026-12', NOW).items[0].paid, true);
});

test('repository e backup: archivio spends nuovo, backup vecchi importati, eliminazione della spesa pulisce tutto', async () => {
  globalThis.indexedDB = fakeIDB();
  const db = await import('../js/core/db.js'), repo = await import('../js/modules/fixed-expenses/repo.js');
  const { exportAll, importAll } = await import('../js/core/backup.js'), mod = (await import('../js/modules/fixed-expenses/index.js')).default;
  assert.deepEqual(repo.stores.map(s => s.name).slice(0, 6), ['fixedExpenses.expenses', 'fixedExpenses.payments', 'fixedExpenses.income', 'fixedExpenses.buckets', 'fixedExpenses.extras', 'fixedExpenses.deposits']);
  assert.deepEqual(repo.stores[6], { name: 'fixedExpenses.spends', keyPath: 'id' });
  await db.initDb([{ name: 'meta', keyPath: 'k' }, ...mod.stores]);
  // backup vecchio (senza spends né campi nuovi)
  await importAll(JSON.stringify({ schemaVersion: 1, modules: { 'fixed-expenses': { expenses: [E({ id: 'old' })], payments: [{ key: 'old|2026-12', expenseId: 'old', month: '2026-12', paidAt: 'x' }] } } }), [mod]);
  assert.equal((await repo.listSpends()).length, 0);
  await repo.saveExpense(benz); await repo.saveSpend(sp(4000, '2026-12-01', 's1')); await repo.saveSpend(sp(3000, '2026-12-02', 's2'));
  await repo.closeBudget('b', '2026-12', true);
  await repo.saveAside('old', '2026-11', 1234);
  const json = JSON.stringify(await exportAll([mod]));
  await importAll(JSON.stringify({ schemaVersion: 1, modules: { 'fixed-expenses': { spends: [null, { amount: 5 }] } } }), [mod]); // import tollerante
  assert.equal((await repo.listSpends()).length, 0);
  await importAll(json, [mod]);
  const pays = await repo.listPayments();
  assert.equal((await repo.listSpends()).length, 2);
  assert.equal(pays.find(p => p.key === 'b|2026-12').kind, 'closed');
  assert.deepEqual([pays.find(p => p.key === 'old|2026-11').kind, pays.find(p => p.key === 'old|2026-11').amount], ['aside', 1234]);
  await repo.closeBudget('b', '2026-12', false);
  assert.equal((await repo.listPayments()).some(p => p.key === 'b|2026-12'), false);
  await repo.removeExpense('b');
  assert.equal((await repo.listSpends()).length, 0);
});

test('vista Spese: tocchi con delegate, schede con sheetAction, niente "Segna tutte pagate" su budget e quote', () => {
  const v = readFileSync(new URL('../js/modules/fixed-expenses/view.js', import.meta.url), 'utf8');
  const d = readFileSync(new URL('../js/modules/fixed-expenses/dynamic-view.js', import.meta.url), 'utf8');
  assert.match(v, /\[data-aside\],\[data-dyn\]/);
  assert.match(v, /filter\(i => !i\.paid && !i\.dynamic && !i\.aside\)/);
  assert.match(v, /if \(!it \|\| !canTogglePaid\(month, it\.paid\)\) return;/);
  for (const id of ['#addsp', '#closebud', '#reopen']) assert.match(d, new RegExp(`q\\('${id}'\\)\\?\\.addEventListener\\('click', sheetAction\\(sh`));
  assert.match(d, /\[data-delsp\][^\n]*sheetAction\(sh/);
  assert.doesNotMatch(d + v, /toISOString\(\)\.slice/);
  assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /'js\/modules\/fixed-expenses\/dynamic-view\.js'/);
});

// ---- v37 ----
test('v37: niente "benzina" nell\'interfaccia; icona neutra col colore della categoria', () => {
  const v = readFileSync(new URL('../js/modules/fixed-expenses/view.js', import.meta.url), 'utf8');
  const d = readFileSync(new URL('../js/modules/fixed-expenses/dynamic-view.js', import.meta.url), 'utf8');
  assert.doesNotMatch(v + d, /⛽|es\. benzina|\(es\. benzina\)|pieno autostrada/i);
  assert.match(v, /Budget a scalare: l'importo è il tetto del mese/);
  assert.match(v, /<span class="dynic" style="--c:\$\{hue\(i\.category\)\}" aria-hidden="true">€<\/span>/);
});

test('v37: scheda a budget con importo da scalare e giorno di riferimento; campi nascosti a budget chiuso', () => {
  const d = readFileSync(new URL('../js/modules/fixed-expenses/dynamic-view.js', import.meta.url), 'utf8');
  assert.match(d, /<small>Budget da scalare<\/small><b>\$\{formatEuro\(i\.budget\)\}<\/b>/);
  assert.match(d, /<small>Giorno di riferimento<\/small><b>\$\{dayTxt\}<\/b>/);
  assert.match(d, /new Date\(\+y, \+m - 1, i\.day\)/);                  // data locale, mai toISOString
  assert.match(d, /!edit \? '' :/);                                       // importo, giorno, nota e "Aggiungi" spariscono
  assert.match(d, /\$\{edit \? `<button class="lnk dan" data-delsp/);    // anche "Elimina" sulle spese
  // controlli anche al salvataggio (non solo nell'interfaccia)
  assert.match(d, /if \(!canEditSpends\(month, getState\(\)\.item\?\.closed\)\) throw new Error\('budget chiuso/);
  assert.match(d, /if \(!canReopenBudget\(month\)\) throw new Error\('il mese è passato/);
});

test('v37: budget chiuso non riapribile dal mese successivo; inserimento solo a budget aperto', async () => {
  const { canReopenBudget, canEditSpends } = await import('../js/modules/fixed-expenses/dynamic-view.js');
  assert.equal(canReopenBudget('2026-12', '2026-12'), true);             // stesso mese: si riapre
  assert.equal(canReopenBudget('2026-12', '2027-01'), false);            // dal mese successivo: bloccato
  assert.equal(canReopenBudget('2026-11', '2026-12'), false);
  assert.equal(canReopenBudget('2027-01', '2026-12'), true);
  assert.equal(canReopenBudget('2026-12', '2026-12'), true);
  assert.deepEqual([canEditSpends('2026-12', false, '2026-12'), canEditSpends('2026-12', true, '2026-12'),
    canEditSpends('2027-01', false, '2026-12'), canEditSpends('2026-11', false, '2026-12')], [true, false, false, true]);
  // con l'ora locale reale: il mese corrente è riapribile
  const { monthKey } = await import('../js/modules/fixed-expenses/logic.js');
  assert.equal(canReopenBudget(monthKey()), true);
});

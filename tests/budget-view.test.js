import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceHtml } from '../js/modules/fixed-expenses/budget-view.js';
import { monthKey } from '../js/modules/fixed-expenses/logic.js';

// Stato di prova: stipendio 2.000 €, affitto 800 €, Fondo con obiettivo, voce "Il resto".
const mk = monthKey();
const s = (o = {}) => ({
  month: mk, payments: [], extras: [], accMode: 'start',
  expenses: [{ id: 'e', name: 'Affitto', amount: 80000, category: 'Casa', dueDay: 5, cadence: 1, startMonth: '2026-01', endMonth: null, active: true }],
  income: [{ id: 'i', taskId: 'salary', amount: 200000, active: true, validFrom: '2026-01-01', validTo: null }],
  buckets: [{ id: 'b1', taskId: 'b1', order: 1, name: 'Fondo', mode: 'amount', value: 20000, goal: 40000, active: true, validFrom: '2026-01-01', validTo: null },
    { id: 'b2', taskId: 'b2', order: 2, name: 'Spendibili', mode: 'rest', value: 0, active: true, validFrom: '2026-01-01', validTo: null }],
  deposits: [], ...o });

test('bilancio: lo spendibile viene prima del residuo dopo le spese fisse', () => {
  const h = balanceHtml(s());
  assert.ok(h.indexOf('Spendibile liberamente') < h.indexOf('Rimane dopo le spese'));
});
test('bilancio: la scheda spendibile è in sola lettura', () => {
  const card = balanceHtml(s()).match(/<div class="spend[^>]*>/)[0];
  assert.ok(!/data-bucket|data-mode|data-income/.test(card));
});
test('accumulo: obiettivo raggiunto mostra solo l\'etichetta e il versato', () => {
  const deps = ['2026-01', '2026-02', '2026-03'].map(m => ({ key: `b1|${m}`, taskId: 'b1', month: m, amount: 20000 }));
  const acc = balanceHtml(s({ deposits: deps })).split('<h3>Accumulo</h3>')[1];
  const row = acc.match(/<li class="row" data-bucket="b1"[^>]*>[\s\S]*?<\/li>/)[0];
  assert.ok(/raggiunto a/.test(row)); assert.ok(!/previsto|a fine/.test(row)); assert.ok(/600,00/.test(row));
});
test('accumulo: obiettivo non raggiunto mantiene previsto e avanzamento', () => {
  const acc = balanceHtml(s()).split('<h3>Accumulo</h3>')[1];
  const row = acc.match(/<li class="row" data-bucket="b1"[^>]*>[\s\S]*?<\/li>/)[0];
  assert.ok(/previsto/.test(row)); assert.ok(/progressbar/.test(row));
});

test('accumulo: tutte le voci, anche "Il resto", si modificano da qui', () => {
  const acc = balanceHtml(s()).split('<h3>Accumulo</h3>')[1];
  assert.ok(/data-bucket="b1"/.test(acc)); assert.ok(/data-bucket="b2"/.test(acc));
});
test('mese futuro: niente spunta sulle righe della ripartizione', () => {
  const [y, m] = mk.split('-').map(Number), next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const rip = balanceHtml(s({ month: next })).split('<h3>Ripartizione del residuo</h3>')[1].split('<h3>Accumulo</h3>')[0];
  assert.ok(!/data-dep=|data-depamt=/.test(rip));
});

test('ripartizione: le voci si possono solo spuntare, non modificare', () => {
  const h = balanceHtml(s()), rip = h.split('Ripartizione del residuo')[1].split('<h3>Accumulo</h3>')[0];
  assert.ok(/data-dep="b1"/.test(rip));
  assert.ok(!/data-bucket|data-depamt/.test(rip));
});
test('accumulo: tutte le voci modificabili, compresa "Il resto" e le sospese', () => {
  const sosp = { id: 'b3', taskId: 'b3', order: 3, name: 'Auto', mode: 'amount', value: 5000, active: false, validFrom: '2026-01-01', validTo: null };
  const h = balanceHtml(s({ buckets: [...s().buckets, sosp] })), acc = h.split('<h3>Accumulo</h3>')[1];
  for (const id of ['b1', 'b2', 'b3']) assert.ok(acc.includes(`data-bucket="${id}"`), id);
});
test('bilancio: spendibile e rimane sono effettivi (solo spunte)', () => {
  const pays = [{ key: `e|${mk}`, expenseId: 'e', month: mk }];
  const h0 = balanceHtml(s()), h1 = balanceHtml(s({ payments: pays, deposits: [{ key: `b1|${mk}`, taskId: 'b1', month: mk, amount: 20000 }] }));
  const card = h => h.match(/<div class="spend[\s\S]*?<\/div>/)[0];
  assert.ok(card(h0).includes('2000,00')); // nulla spuntato: tutto disponibile
  assert.ok(card(h1).includes('1000,00')); // 2000 − 800 pagati − 200 versati
  assert.ok(/Rimane dopo le spese pagate/.test(h1));
});

// Integratori dentro la Dieta (v30): quantità e unità, giorni e quantità per giorno, pasto, versioni,
// Planning tramite diet/api.js, backup vecchi e nuovi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeIDB } from './fake-idb.js';
import { MEALS, UNITS, parseQty, fmtQty, doseText, parseDose, normalize, qtyOnWeekday, isCustomDays, daysText, validate, supplementsOn } from '../js/modules/diet/supplements.js';
import { editVersion, endVersion, currentVersions } from '../js/core/versions.js';
import { dayPlan, rangeProgress, checkKey } from '../js/modules/planning/logic.js';

// Record nuovo (v30) e record delle versioni precedenti (dose testuale, nessun giorno).
const s = (o = {}) => ({ id: 's1', taskId: 't1', order: 1, name: 'Magnesio', qty: 2, unit: 'compresse', moment: 'colazione',
  days: Array(7).fill(true), note: '', active: true, validFrom: '2026-11-01', validTo: null, ...o });
const old = (o = {}) => ({ id: 'o1', taskId: 'to', order: 1, name: 'Omega 3', dose: '1 capsula', moment: 'cena', active: true, validFrom: '2026-10-01', validTo: null, ...o });
// 2026-12-07 = lunedì
const MON = '2026-12-07', TUE = '2026-12-08', SAT = '2026-12-12';

test('pasti e unità', () => {
  assert.deepEqual(MEALS.map(m => m[0]), ['colazione', 'merenda', 'pranzo', 'spuntino', 'cena']);
  for (const u of ['capsule', 'compresse', 'g', 'ml', 'misurini', 'gocce']) assert.ok(UNITS.some(x => x[0] === u), u);
});

test('quantità: decimali con virgola o punto, testo non valido rifiutato', () => {
  assert.deepEqual(['1', '0,5', '2.5', ' 10 ', '', '0', 'abc', '1,234', '-1', '10000'].map(parseQty), [1, 0.5, 2.5, 10, null, NaN, NaN, NaN, NaN, NaN]);
  assert.equal(fmtQty(0.5), '0,5');
  assert.deepEqual([doseText(1, 'capsule'), doseText(2, 'capsule'), doseText(0.5, 'compresse'), doseText(5, 'g'), doseText(null, 'g')],
    ['1 capsula', '2 capsule', '0,5 compresse', '5 g', '']);
});

test('record delle versioni precedenti: letti senza perdite (tutti i giorni, dose riconosciuta o tenuta come nota)', () => {
  const n = normalize(old());
  assert.deepEqual([n.qty, n.unit, n.note, n.days.every(d => d === true)], [1, 'capsule', '', true]);
  assert.deepEqual(parseDose('2 compresse'), { qty: 2, unit: 'compresse' });
  assert.deepEqual(parseDose('5g'), { qty: 5, unit: 'g' });
  assert.deepEqual(parseDose('10 gocce'), { qty: 10, unit: 'gocce' });
  const free = normalize(old({ dose: 'dopo allenamento' }));
  assert.deepEqual([free.qty, free.unit, free.note], [null, null, 'dopo allenamento']);
  assert.equal(normalize(old({ dose: '' })).note, '');
  assert.equal(normalize(old({ moment: 'notte' })).moment, 'colazione'); // pasto sconosciuto (backup ritoccato): nessun errore
  assert.equal(normalize(old({ days: [1, 2] })).days.length, 7);         // giorni rovinati → tutti i giorni
  assert.ok(!('qty' in old()));                                           // il record salvato non viene toccato
});

test('validazione: nome, quantità, unità, pasto, giorni', () => {
  assert.deepEqual(validate(s()), []);
  assert.match(validate(s({ name: '  ' }))[0], /nome/);
  assert.match(validate(s({ name: 'x'.repeat(61) }))[0], /lungo/);
  assert.match(validate(s({ qty: null }))[0], /quantità/);
  assert.match(validate(s({ unit: 'litri' }))[0], /unità/);
  assert.match(validate(s({ moment: 'notte' }))[0], /pasto/);
  assert.match(validate(s({ days: Array(7).fill(null) }))[0], /almeno un giorno/);
  assert.match(validate(s({ days: [true, -1, null, null, null, null, null] }))[0], /singoli giorni/);
  assert.deepEqual(validate(s({ days: [true, 3, null, null, null, 0.5, null] })), []);
});

test('giorni della settimana e quantità per singolo giorno', () => {
  const v = s({ days: [true, null, true, null, true, 1, null] }); // lun, mer, ven 2 compresse; sab 1; mar e dom no
  assert.deepEqual([0, 1, 4, 5, 6].map(i => qtyOnWeekday(v, i)), [2, undefined, 2, 1, undefined]);
  assert.equal(isCustomDays(v), true); assert.equal(isCustomDays(s()), false);
  assert.equal(daysText(s()), 'Tutti i giorni');
  assert.equal(daysText(v), 'Lun, Mer, Ven, Sab (quantità variabile)');
  assert.equal(supplementsOn([v], TUE).length, 0);
  assert.equal(supplementsOn([v], MON)[0].items[0].dose, '2 compresse');
  assert.equal(supplementsOn([v], SAT)[0].items[0].dose, '1 compressa');
});

test('giorno: per pasto nell\'ordine della giornata, solo attivi e validi in quella data', () => {
  const list = [s({ id: 'a', taskId: 'A', moment: 'cena', name: 'Zinco' }), s({ id: 'b', taskId: 'B', order: 2, name: 'Vit. D' }),
    s({ id: 'c', taskId: 'C', order: 1, name: 'Ferro' }), s({ id: 'd', taskId: 'D', active: false }),
    s({ id: 'e', taskId: 'E', validFrom: '2026-12-10' }), old()];
  const g = supplementsOn(list, MON);
  assert.deepEqual(g.map(x => x.label), ['Colazione', 'Cena']);
  assert.deepEqual(g[0].items.map(i => i.id), ['C', 'B']);
  assert.deepEqual(g[1].items.map(i => [i.id, i.dose]), [['to', '1 capsula'], ['A', '2 compresse']]); // stesso ordine: per nome
  assert.deepEqual(supplementsOn(undefined, MON), []);
});

test('modifica dei giorni da oggi: i giorni passati restano com\'erano', () => {
  const r = editVersion(s(), s({ id: 'n', days: [true, null, null, null, null, null, null], moment: 'pranzo', validFrom: '2026-12-08' }), '2026-12-08');
  assert.equal(r.put[0].validTo, '2026-12-07');
  assert.deepEqual(supplementsOn(r.put, MON).map(g => g.moment), ['colazione']); // lunedì passato: versione vecchia
  assert.deepEqual(supplementsOn(r.put, '2026-12-14').map(g => g.moment), ['pranzo']);
  assert.equal(supplementsOn(r.put, '2026-12-15').length, 0);                     // martedì non più previsto
  assert.equal(currentVersions(r.put).length, 1);
  assert.deepEqual(endVersion(s({ validFrom: '2026-12-08' }), '2026-12-08'), { del: ['s1'] });
});

test('Planning: integratori del giorno con quantità e pasto, spunte con la stessa chiave di prima', () => {
  const v = s({ days: [true, null, true, null, true, null, null], note: 'a stomaco pieno' });
  const p = dayPlan([], [v, old()], MON, 0);
  assert.deepEqual(p.supps.map(g => g.moment), ['Colazione', 'Cena']);
  assert.deepEqual(p.supps[0].items[0], { kind: 'supp', id: 't1', title: 'Magnesio', sub: '2 compresse · a stomaco pieno' });
  assert.equal(dayPlan([], [v], TUE, 1).supps.length, 0);
  // la spunta di un integratore delle versioni precedenti resta valida (stessa chiave data|supp|taskId)
  const checks = new Set([checkKey(MON, 'supp', 'to')]);
  const r = rangeProgress({ tasks: [], supps: [v, old()], checks, periods: [] }, MON, '2026-12-13');
  assert.deepEqual([r.done, r.total], [1, 3 + 7]);
});

test('Planning: nessuna logica degli integratori duplicata, passa da diet/api.js; spunte future bloccate', () => {
  const logic = readFileSync(new URL('../js/modules/planning/logic.js', import.meta.url), 'utf8');
  const view = readFileSync(new URL('../js/modules/planning/view.js', import.meta.url), 'utf8');
  assert.match(logic, /supplementsOn \} from '\.\.\/diet\/api\.js'/);
  assert.doesNotMatch(logic + view, /supplements\/|qtyOnWeekday|normalize\(/);
  assert.match(view, /loadSupplements\(\)/);
  assert.match(view, /if \(sel > today\(\)\) return; \/\/ niente spunte nei giorni futuri/);
});

test('backup: un backup vecchio si importa e funziona; il nuovo formato fa il giro completo', async () => {
  globalThis.indexedDB = fakeIDB();
  const db = await import('../js/core/db.js'), sup = (await import('../js/modules/supplements/index.js')).default;
  const api = await import('../js/modules/diet/api.js'), dietRepo = await import('../js/modules/diet/repo.js');
  const { exportAll, importAll } = await import('../js/core/backup.js');
  await db.initDb([{ name: 'meta', keyPath: 'k' }, ...sup.stores]);
  // backup delle versioni precedenti (stessa chiave "supplements", record senza quantità né giorni)
  await importAll(JSON.stringify({ schemaVersion: 1, modules: { supplements: { items: [old(), old({ id: 'o2', taskId: 't2', dose: 'mezza', moment: 'pranzo' })] } } }), [sup]);
  let list = await api.loadSupplements();
  assert.deepEqual(supplementsOn(list, MON).map(g => g.items.map(i => [i.name, i.dose, i.note])), [[['Omega 3', '', 'mezza']], [['Omega 3', '1 capsula', '']]]);
  // modifica salvata nel nuovo formato, poi export/import
  const cur = list.find(x => x.id === 'o1');
  await dietRepo.applySupplements(editVersion(cur, { ...normalize(cur), id: 'n1', days: [true, null, null, null, null, 3, null], validFrom: '2026-12-02', validTo: null }, '2026-12-02'));
  const json = JSON.stringify(await exportAll([sup]));
  assert.equal(JSON.parse(json).schemaVersion, 1);
  await importAll(JSON.stringify({ schemaVersion: 1, modules: { supplements: {} } }), [sup]); // modulo vuoto: import tollerante
  assert.equal((await api.loadSupplements()).length, 0);
  await importAll(json, [sup]);
  list = await api.loadSupplements();
  assert.equal(list.length, 3);
  assert.equal(supplementsOn(list, SAT).find(g => g.moment === 'cena').items[0].dose, '3 capsule');
  assert.equal(supplementsOn(list, '2026-11-28').find(g => g.moment === 'cena').items[0].dose, '1 capsula'); // storico intatto
  // backup senza il modulo: gli integratori non vengono toccati
  await importAll(JSON.stringify({ schemaVersion: 1, modules: {} }), [sup]);
  assert.equal((await api.loadSupplements()).length, 3);
});

test('schede: Integratori solo dentro Dieta, vecchio collegamento reindirizzato, archivio invariato', async () => {
  const sup = (await import('../js/modules/supplements/index.js')).default, diet = (await import('../js/modules/diet/index.js')).default;
  assert.equal(sup.hidden, true); assert.equal(sup.mount, undefined);
  assert.deepEqual(sup.stores, [{ name: 'supplements.items', keyPath: 'id' }]);
  assert.ok(diet.aliases.includes('supplements'));
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  assert.match(main, /const modules = \[fixedExpenses, planning, diet, todo, supplements, routine\]/);
  const view = readFileSync(new URL('../js/modules/diet/view.js', import.meta.url), 'utf8');
  assert.match(view, /\['supps', 'Integratori'\]/); assert.match(view, /\/supplements\/\.test/);
  const sv = readFileSync(new URL('../js/modules/diet/supplements-view.js', import.meta.url), 'utf8');
  assert.match(sv, /q\('#save'\)\.onclick = sheetAction\(sh,/); assert.match(sv, /#more'\)\?\.addEventListener\('click', sheetAction/);
  assert.match(sv, /#del'\)\?\.addEventListener\('click', sheetAction/);
});

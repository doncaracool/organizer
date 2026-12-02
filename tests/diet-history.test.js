// Passo 4: pulizia dello Storico della dieta (elimina una settimana fotografata o un'intera dieta).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeIDB } from './fake-idb.js';
import { dietDay, weeksToFreeze, historyRows, weekTombstone, deletedWeeks, removeFrom } from '../js/modules/diet/logic.js';
import { loadDiet, dayInfo, dietDayForm } from '../js/modules/diet/api.js';

const P = (o = {}) => ({ id: 'd1', name: 'Massa', type: 'surplus', start: '2027-01-04', plannedEnd: '2027-03-28', weekStartDay: 0,
  delta: 100, maxChangeWeeks: null, defaultType: 'REST', pattern: ['PESI', 'COMBAT', 'PESI', 'COMBAT', 'PESI', 'REST', 'REST'],
  dayTypes: [{ code: 'PESI', kcal: 2600, taskIds: [] }, { code: 'COMBAT', kcal: 2500, taskIds: [] }, { code: 'REST', kcal: 2200, taskIds: [] }],
  vacationKcal: 2400, pauses: [], terminatedAt: null, removedAt: null, seenReminders: [], createdAt: '2027-01-01T00:00:00Z', ...o });
// Dieta vecchia, tolta a dicembre, con una sua settimana fotografata.
const OLD = P({ id: 'd0', name: 'Definizione', type: 'deficit', start: '2026-11-02', plannedEnd: '2026-12-27', createdAt: '2026-11-01T00:00:00Z', removedAt: '2026-11-16' });
const ctx = (o = {}) => ({ tasks: [], periods: [], today: '2027-01-26', ...o });

let db, repo;
const reset = async () => {
  globalThis.indexedDB = fakeIDB();
  db = await import('../js/core/db.js'); repo = await import('../js/modules/diet/repo.js');
  await db.initDb([{ name: 'meta', keyPath: 'k' }, ...repo.stores]);
  await repo.importData({}); // archivi vuoti (il modulo db è condiviso tra i test)
};
// Situazione di partenza: dieta corrente d1 con settimane 0–2 fotografate, dieta vecchia d0 con 2 settimane.
async function seed() {
  await reset();
  const oldWeeks = weeksToFreeze({ protocol: OLD, explicit: new Map(), snapshots: new Map(), ...ctx({ today: '2026-12-01' }) });
  await repo.importData({ protocols: [OLD, P()], dayTypes: [{ date: '2027-01-28', code: 'REST' }], weeks: oldWeeks });
  return loadDiet(ctx());
}

test('logica: la lapide di una settimana non ha giorni e non si rifotografa', () => {
  const s = { protocol: P(), explicit: new Map(), snapshots: new Map(), ...ctx() };
  const snaps = weeksToFreeze(s);
  assert.deepEqual(snaps.map(x => x.week), [0, 1, 2]);
  const tomb = weekTombstone(snaps[1], '2027-01-26');
  assert.deepEqual([tomb.key, tomb.deleted, tomb.deletedAt, 'days' in tomb], ['d1|1', true, '2027-01-26', false]);
  const map = new Map([...snaps.map(x => [x.key, x]), [tomb.key, tomb]]);
  const s2 = { ...s, snapshots: map };
  assert.deepEqual(weeksToFreeze(s2), []);                          // nessuna nuova fotografia della settimana eliminata
  assert.equal(dietDay(s2, '2027-01-13'), null);                    // i suoi giorni restano senza dati (nessun ricalcolo)
  assert.equal(dietDay(s2, '2027-01-05').frozen, true);             // le altre settimane non cambiano
  assert.equal(dietDay(s2, '2027-01-19').kcal, snaps[2].days[1].kcal);
  assert.equal(dietDay(s2, '2027-01-26').frozen, false);            // la settimana in corso si calcola come prima
});

test('logica: storico senza le settimane eliminate, variazione solo tra settimane consecutive', () => {
  const snaps = weeksToFreeze({ protocol: P(), explicit: new Map(), snapshots: new Map(), ...ctx({ today: '2027-02-01' }) });
  const all = [...snaps.filter(x => x.week !== 1), weekTombstone(snaps[1], '2027-02-01')];
  const rows = historyRows(all);
  assert.deepEqual(rows.map(r => r.week), [0, 2, 3]);
  assert.deepEqual(rows.map(r => r.first), [true, false, false]);
  assert.deepEqual(rows.map(r => r.change), [0, null, 100]);        // dopo il buco la variazione non si inventa
  assert.equal(deletedWeeks(all), 1);
  // record rovinato (es. backup modificato a mano): ignorato senza errori
  assert.equal(historyRows([...all, { key: 'd1|9', protocolId: 'd1', week: 9 }]).length, 3);
  // eliminata la prima settimana: la seconda non diventa "prima settimana"
  assert.deepEqual(historyRows([weekTombstone(snaps[0], 't'), snaps[1]]).map(r => [r.first, r.change]), [[false, null]]);
});

test('repository: elimina una settimana; Dieta e Planning restano coerenti, nessuna rifotografia', async () => {
  let d = await seed();
  assert.equal(d.snapshots.size, 5);
  await repo.deleteWeek(weekTombstone(d.snapshots.get('d1|1'), '2027-01-26'));
  d = await loadDiet(ctx());
  const all = await repo.listSnapshots();
  assert.equal(all.length, 5);                                      // la lapide sostituisce la fotografia, niente di nuovo
  assert.equal(all.find(x => x.key === 'd1|1').deleted, true);
  assert.equal(dayInfo(d, ctx(), '2027-01-12'), null);              // nel Planning il giorno non mostra la dieta
  assert.equal(dayInfo(d, ctx(), '2027-01-05').frozen, true);
  assert.equal(dayInfo(d, ctx(), '2027-01-27').editable, true);
  assert.throws(() => dietDayForm(() => ({ ...d, ...ctx() }), '2027-01-12', () => {}));
  // le settimane della dieta vecchia non sono toccate
  assert.equal(all.filter(x => x.protocolId === 'd0' && !x.deleted).length, 2);
  // giorni dopo: la settimana resta eliminata, la 3 si fotografa normalmente
  d = await loadDiet(ctx({ today: '2027-02-02' }));
  assert.equal(d.snapshots.get('d1|1').deleted, true); assert.ok(d.snapshots.get('d1|3').days);
});

test('backup: le settimane eliminate restano eliminate dopo export e import (schemaVersion 1)', async () => {
  let d = await seed();
  await repo.deleteWeek(weekTombstone(d.snapshots.get('d1|0'), '2027-01-26'));
  const json = JSON.parse(JSON.stringify(await repo.exportData()));
  await repo.importData({}); await repo.importData(json);
  d = await loadDiet(ctx());
  assert.equal(d.snapshots.get('d1|0').deleted, true);
  assert.equal((await repo.listSnapshots()).length, 5);
  assert.equal(dayInfo(d, ctx(), '2027-01-06'), null);
  // backup vecchio (senza lapidi né `archived`): si importa e funziona come prima
  await repo.importData({ protocols: [P()] });
  d = await loadDiet(ctx());
  assert.equal(d.protocol.id, 'd1'); assert.equal(d.snapshots.size, 3);
});

test('repository: elimina una dieta non corrente senza toccare la corrente', async () => {
  await seed();
  assert.equal(await repo.deleteDiet('d0'), false);
  const out = await repo.exportData();
  assert.deepEqual(out.protocols.map(p => p.id), ['d1']);
  assert.equal(out.protocols[0].archived, undefined);
  assert.deepEqual(out.weeks.map(w => w.key).sort(), ['d1|0', 'd1|1', 'd1|2']);
  assert.deepEqual(out.dayTypes, [{ date: '2027-01-28', code: 'REST' }]); // le scelte a mano della corrente restano
  const d = await loadDiet(ctx());
  assert.equal(dayInfo(d, ctx(), '2027-01-28').type, 'REST');
});

test('repository: elimina la dieta corrente; le altre non tornano attive, nuova dieta possibile', async () => {
  await seed();
  assert.equal(await repo.deleteDiet('d1'), true);
  const out = await repo.exportData();
  assert.deepEqual(out.protocols.map(p => [p.id, p.archived]), [['d0', true]]);   // archiviata, non ridiventa corrente
  assert.deepEqual(out.weeks.map(w => w.protocolId), ['d0', 'd0']);             // solo le settimane della corrente spariscono
  assert.deepEqual(out.dayTypes, []);                                           // tipologie a mano tolte
  let d = await loadDiet(ctx());
  assert.equal(d.protocol, null);
  assert.equal(dayInfo(d, ctx(), '2027-01-27'), null);                          // il Planning non mostra più la dieta
  assert.equal((await repo.listSnapshots()).length, 2);                         // nessuna fotografia nuova
  // il backup conserva lo stato: dopo l'import nessuna dieta torna attiva
  const json = JSON.parse(JSON.stringify(out));
  await repo.importData({}); await repo.importData(json);
  assert.equal((await loadDiet(ctx())).protocol, null);
  // una nuova dieta diventa la corrente
  await repo.saveProtocol(P({ id: 'd2', name: 'Nuova', createdAt: '2027-01-26T10:00:00Z', start: '2027-01-25' }));
  d = await loadDiet(ctx({ today: '2027-02-02' }));
  assert.equal(d.protocol.id, 'd2'); assert.ok(d.snapshots.get('d2|0'));
  // eliminare anche quella: nessun errore, d0 resta archiviata
  await repo.deleteDiet('d2');
  assert.equal(repo.currentProtocol(await repo.listProtocols()), null);
});

test('repository: elimina una dieta tolta o terminata che è ancora la più recente', async () => {
  await reset();
  const p = removeFrom(P(), '2027-01-20');
  await repo.importData({ protocols: [p] });
  await loadDiet(ctx());
  assert.equal((await repo.listSnapshots()).length, 3);              // 0, 1 e la 2 parziale
  await repo.deleteDiet('d1');
  assert.deepEqual(await repo.exportData(), { protocols: [], dayTypes: [], weeks: [] });
  await repo.deleteDiet('d1');                                         // doppio tocco arrivato comunque: nessun errore
});

test('vista: eliminazioni con scheda di conferma e sheetAction, conferma esplicita per la corrente', () => {
  const src = readFileSync(new URL('../js/modules/diet/view.js', import.meta.url), 'utf8');
  for (const fn of ['deleteWeekForm', 'deleteDietForm']) {
    const body = src.slice(src.indexOf(`function ${fn}`), src.indexOf('\n  }\n', src.indexOf(`function ${fn}`)));
    assert.match(body, /openSheet\(/, fn); assert.match(body, /onclick = sheetAction\(sh,/, fn);
  }
  assert.match(src, /\[data-delweek\],\[data-deldiet\]/);
  assert.match(src, /btn\.disabled = !ok\.checked/);
});

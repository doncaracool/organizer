import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKcal, validateProtocol, weekIndex, weekRange, levelFor, kcalFor, statusOn, effectiveEnd, dietDay, dietSummary,
  weeksToFreeze, pauseFrom, resumeFrom, terminateFrom, resolveType, VACATION } from '../js/modules/diet/logic.js';

// Dieta di prova: inizio lunedì 4 gennaio 2027, settimane da lunedì, fine prevista domenica 28 marzo (12 settimane).
const P = (o = {}) => ({ id: 'd1', name: 'Massa', type: 'surplus', start: '2027-01-04', plannedEnd: '2027-03-28', weekStartDay: 0,
  delta: 100, maxChangeWeeks: null, defaultType: 'REST', pattern: ['PESI', 'COMBAT', 'PESI', 'COMBAT', 'PESI', 'REST', 'REST'],
  dayTypes: [{ code: 'PESI', kcal: 2600, taskIds: [] }, { code: 'COMBAT', kcal: 2500, taskIds: [] }, { code: 'REST', kcal: 2200, taskIds: [] }],
  vacationKcal: 2400, pauses: [], terminatedAt: null, ...o });
const S = (o = {}) => ({ protocol: P(), explicit: new Map(), tasks: [], periods: [], snapshots: new Map(), today: '2027-02-15', ...o });
const day = (s, d) => dietDay(s, d);

test('kcal intere: punti delle migliaia sì, decimali no', () => {
  assert.equal(parseKcal('2.650'), 2650); assert.equal(parseKcal(' 2400 '), 2400);
  assert.ok(Number.isNaN(parseKcal('2650,5'))); assert.ok(Number.isNaN(parseKcal('2650.5'))); assert.ok(Number.isNaN(parseKcal('')));
});
test('configurazione: validazione', () => {
  assert.deepEqual(validateProtocol(P()), []);
  assert.deepEqual(validateProtocol(P({ type: 'maintenance', delta: 0 })), []);
  assert.ok(validateProtocol(P({ delta: 0 })).length);                  // surplus senza variazione
  assert.ok(validateProtocol(P({ plannedEnd: '2026-12-01' })).length);
  assert.ok(validateProtocol(P({ dayTypes: [{ code: 'PESI', kcal: 2600.5, taskIds: [] }], defaultType: 'PESI', pattern: [] })).length);
  assert.ok(validateProtocol(P({ dayTypes: [...P().dayTypes, { code: 'PESI', kcal: 1, taskIds: [] }] })).length); // codice doppio
  assert.ok(validateProtocol(P({ vacationKcal: 0 })).length);
  assert.deepEqual(validateProtocol(P({ vacationKcal: null })), []);
  assert.ok(validateProtocol(P({ maxChangeWeeks: 1.5 })).length);
});
test('settimane dietetiche: dal giorno di avvio, prima settimana anche parziale', () => {
  const p = P();
  assert.equal(weekIndex(p, '2027-01-03'), -1); assert.equal(weekIndex(p, '2027-01-04'), 0); assert.equal(weekIndex(p, '2027-01-10'), 0);
  assert.equal(weekIndex(p, '2027-01-11'), 1); assert.deepEqual(weekRange(p, 1), { from: '2027-01-11', to: '2027-01-17' });
  const q = P({ start: '2027-01-06' }); // mercoledì, avvio il lunedì
  assert.deepEqual(weekRange(q, 0), { from: '2027-01-06', to: '2027-01-10' }); assert.equal(weekIndex(q, '2027-01-11'), 1);
  assert.equal(weekIndex(P({ weekStartDay: 5 }), '2027-01-09'), 1); // avvio il sabato
});
test('surplus, deficit e mantenimento', () => {
  const t = '2027-01-25'; // lunedì della settimana 3
  assert.equal(day(S(), t).kcal, 2600 + 300);
  assert.equal(day(S({ protocol: P({ type: 'deficit' }) }), t).kcal, 2600 - 300);
  assert.equal(day(S({ protocol: P({ type: 'maintenance', delta: 0 }) }), t).kcal, 2600);
  assert.equal(day(S(), '2027-01-26').kcal, 2500 + 300);  // martedì: COMBAT
  assert.equal(day(S(), '2027-01-30').kcal, 2200 + 300);  // sabato: REST
  assert.ok(Number.isInteger(day(S(), t).kcal));
  assert.equal(day(S({ protocol: P({ type: 'deficit', delta: 2000 }) }), t).kcal, 0); // mai sotto zero
});
test('tetto della variazione: le kcal restano all\'ultimo livello consentito', () => {
  const s = S({ protocol: P({ maxChangeWeeks: 2 }) });
  assert.equal(day(s, '2027-01-18').kcal, 2800); assert.equal(day(s, '2027-02-15').kcal, 2800);
  assert.equal(dietSummary(s).capped, true);
});
test('dieta vacanza: un solo valore per ogni giorno di vacanza, la progressione continua', () => {
  const s = S({ periods: [{ id: 'v', start: '2027-01-12', end: '2027-01-13' }] });
  assert.deepEqual([day(s, '2027-01-12').type, day(s, '2027-01-12').kcal, day(s, '2027-01-13').kcal], [VACATION, 2400, 2400]);
  assert.equal(day(s, '2027-01-18').kcal, 2800); // settimana 2: livello 2 come senza vacanza
  assert.equal(day(S({ periods: s.periods, protocol: P({ vacationKcal: null }) }), '2027-01-12').type, 'COMBAT'); // senza Dieta Vacanza
});
test('tipologia del giorno: vacanza > esplicita > attività collegata > schema > predefinita', () => {
  const gym = { id: 'g', taskId: 'gym', plan: 'week', title: 'Palestra', time: '18:00', days: [0, 1, 2, 3, 4, 5, 6], active: true, validFrom: '2026-01-01', validTo: null };
  const mma = { ...gym, id: 'm', taskId: 'mma', title: 'MMA', time: '20:00' };
  const types = [{ code: 'PESI', kcal: 2600, taskIds: ['gym'] }, { code: 'COMBAT', kcal: 2500, taskIds: ['mma'] }, { code: 'REST', kcal: 2200, taskIds: [] }];
  const s = S({ protocol: P({ dayTypes: types }), tasks: [gym, mma] });
  // sabato: schema REST, ma ci sono Palestra e MMA collegate: vince PESI (più in alto nell'elenco)
  assert.deepEqual([day(s, '2027-01-09').type, day(s, '2027-01-09').source, day(s, '2027-01-09').tasks], ['PESI', 'activity', ['Palestra']]);
  assert.equal(day({ ...s, tasks: [mma] }, '2027-01-09').type, 'COMBAT');
  s.explicit.set('2027-01-09', 'REST');
  assert.deepEqual([day(s, '2027-01-09').type, day(s, '2027-01-09').source], ['REST', 'explicit']);
  assert.equal(day({ ...s, periods: [{ start: '2027-01-09', end: '2027-01-09' }] }, '2027-01-09').type, VACATION);
  assert.deepEqual([day(S(), '2027-01-09').source, day(S({ protocol: P({ pattern: [] }) }), '2027-01-09').source], ['pattern', 'default']);
  // attività sospesa nel Planning: non conta
  assert.equal(day(S({ protocol: P({ dayTypes: types, pattern: [] }), tasks: [{ ...gym, active: false }] }), '2027-01-09').type, 'REST');
  // assegnazione esplicita a un codice che non esiste più: ignorata
  assert.equal(resolveType(P(), '2027-01-09', 5, false, new Map([['2027-01-09', 'X']]), []).source, 'pattern');
});
test('blocco: kcal ferme, progressione sospesa, fine spostata a settimane intere', () => {
  const p = P({ pauses: [{ kind: 'block', start: '2027-01-20', end: '2027-01-27' }] }); // tocca settimane 2 e 3
  const s = S({ protocol: p });
  assert.equal(day(s, '2027-01-18').kcal, 2800);                                     // prima del blocco
  assert.deepEqual([day(s, '2027-01-21').status, day(s, '2027-01-21').kcal], ['blocked', 2500 + 200]); // giovedì COMBAT, livello fermo a 2
  assert.equal(day(s, '2027-01-27').kcal, 2800);                                     // mercoledì PESI
  assert.equal(day(s, '2027-01-28').status, 'active'); assert.equal(day(s, '2027-01-28').kcal, 2500 + 200); // ripresa dallo stesso livello
  assert.equal(day(s, '2027-02-01').kcal, 2800);  // settimana 4: livello 2 (le settimane 2 e 3 non contano)
  assert.equal(day(s, '2027-02-08').kcal, 2900);
  assert.deepEqual(effectiveEnd(p, s.today), { date: '2027-04-11', shiftWeeks: 2 });
  assert.equal(statusOn(p, '2027-04-05', s.today), 'active'); assert.equal(statusOn(p, '2027-04-12', s.today), 'terminated');
});
test('blocco aperto: vale fino alla riattivazione, la fine si sposta con il passare delle settimane', () => {
  const p = pauseFrom(P(), 'block', '2027-02-10');
  assert.equal(pauseFrom(p, 'block', '2027-02-11'), p); // già in pausa: niente doppioni
  assert.equal(statusOn(p, '2027-03-20', '2027-02-20'), 'blocked');
  assert.equal(effectiveEnd(p, '2027-02-20').shiftWeeks, 2);
  assert.equal(effectiveEnd(p, '2027-03-01').shiftWeeks, 4); // settimane 5, 6, 7 e 8
  const r = resumeFrom(p, '2027-02-20');
  assert.deepEqual(r.pauses, [{ kind: 'block', start: '2027-02-10', end: '2027-02-19' }]);
  assert.deepEqual(resumeFrom(pauseFrom(P(), 'block', '2027-02-20'), '2027-02-20').pauses, []); // iniziato oggi: annullato
});
test('sospesa: nessun obiettivo kcal, progressione ferma e fine spostata', () => {
  const p = P({ pauses: [{ kind: 'suspend', start: '2027-01-18', end: '2027-01-24' }] });
  const s = S({ protocol: p });
  assert.deepEqual([day(s, '2027-01-19').status, day(s, '2027-01-19').kcal], ['suspended', null]);
  assert.equal(day(s, '2027-01-25').kcal, 2800); // settimana 3 al livello 2
  assert.equal(effectiveEnd(p, s.today).shiftWeeks, 1);
});
test('fine dieta: terminata, kcal ferme all\'ultimo livello; termine manuale', () => {
  const s = S({ today: '2027-04-10' });
  assert.equal(day(s, '2027-03-28').status, 'active');
  assert.deepEqual([day(s, '2027-03-29').status, day(s, '2027-03-29').kcal], ['terminated', 2600 + 1100]);
  assert.equal(day(s, '2027-05-03').kcal, 3700); // lunedì PESI, ancora al livello 11
  const m = terminateFrom(pauseFrom(P(), 'block', '2027-01-27'), '2027-02-03');
  assert.deepEqual(m.pauses, [{ kind: 'block', start: '2027-01-27', end: '2027-02-02' }]);
  const sm = S({ protocol: terminateFrom(P(), '2027-02-03'), today: '2027-02-15' });
  assert.equal(day(sm, '2027-02-02').status, 'active'); assert.equal(day(sm, '2027-02-03').status, 'terminated');
  assert.equal(day(sm, '2027-03-01').kcal, day(sm, '2027-02-01').kcal); // nessuna variazione dopo il termine
});
test('storico: le settimane concluse si fotografano una volta e non cambiano più', () => {
  const s = S({ today: '2027-01-20' });
  const snaps = weeksToFreeze(s);
  assert.deepEqual(snaps.map(x => [x.week, x.from, x.to]), [[0, '2027-01-04', '2027-01-10'], [1, '2027-01-11', '2027-01-17']]);
  assert.equal(snaps[1].kcalByType.PESI, 2700); assert.equal(snaps[0].days.length, 7);
  const map = new Map(snaps.map(x => [x.key, x]));
  // modifiche successive: kcal, schema, variazione, attività collegate
  const changed = P({ delta: 500, pattern: [], dayTypes: [{ code: 'PESI', kcal: 3000, taskIds: ['x'] }, { code: 'COMBAT', kcal: 2900, taskIds: [] }, { code: 'REST', kcal: 2000, taskIds: [] }] });
  const after = S({ protocol: changed, snapshots: map, today: '2027-01-20' });
  const old = day(after, '2027-01-11');
  assert.deepEqual([old.type, old.kcal, old.frozen], ['PESI', 2700, true]);
  assert.equal(day(after, '2027-01-18').frozen, false);  // la settimana in corso segue la nuova configurazione
  assert.deepEqual([day(after, '2027-01-18').type, day(after, '2027-01-18').kcal], ['REST', 2000 + 1000]); // nuovo schema vuoto: predefinita
  assert.deepEqual(weeksToFreeze(after), []);             // già fotografate: niente da rifare
});
test('Planning: dietDay restituisce tutto ciò che serve per un giorno', () => {
  const d = day(S(), '2027-01-11');
  assert.deepEqual(Object.keys(d).sort(), ['date', 'frozen', 'kcal', 'level', 'source', 'status', 'tasks', 'type', 'week', 'weekNumber'].sort());
  assert.deepEqual([d.type, d.kcal, d.weekNumber, d.status], ['PESI', 2700, 2, 'active']);
  assert.equal(dietDay({ ...S(), protocol: null }, '2027-01-11'), null);
  assert.equal(day(S(), '2027-01-01').status, 'inactive'); assert.equal(day(S(), '2027-01-01').kcal, null);
  const sum = dietSummary(S());
  assert.deepEqual([sum.weekNumber, sum.totalWeeks, sum.end, sum.status], [7, 12, '2027-03-28', 'active']);
});

// ---- Archivi e backup (IndexedDB finto) ----
function fakeIDB() {
  const stores = new Map();
  const st = name => { if (!stores.has(name)) stores.set(name, new Map()); return stores.get(name); };
  const makeDb = () => ({ objectStoreNames: { contains: () => true }, close() {}, createObjectStore() {},
    transaction(name) {
      const m = st(name), t = {};
      t.objectStore = () => ({ put: v => { m.set(v.key ?? v.id ?? v.date ?? v.k, v); return {}; }, getAll: () => ({ result: [...m.values()] }),
        get: k => ({ result: m.get(k) }), delete: k => { m.delete(k); return {}; }, clear: () => { m.clear(); return {}; } });
      queueMicrotask(() => t.oncomplete?.());
      return t;
    } });
  return { open() { const r = {}; queueMicrotask(() => { r.result = makeDb(); r.onsuccess(); }); return r; } };
}
test('backup: export e import tolleranti (backup vecchi senza dieta)', async () => {
  globalThis.indexedDB = fakeIDB();
  const db = await import('../js/core/db.js');
  const repo = await import('../js/modules/diet/repo.js');
  await db.initDb([{ name: 'meta', keyPath: 'k' }, ...repo.stores]);
  assert.deepEqual(repo.stores.map(x => x.name), ['diet.protocols', 'diet.dayTypes', 'diet.weeks']);
  await repo.importData({});                                   // blocco vuoto: nessun errore
  assert.deepEqual(await repo.exportData(), { protocols: [], dayTypes: [], weeks: [] });
  const snap = weeksToFreeze(S({ today: '2027-01-12' }));
  await repo.importData({ protocols: [P()], dayTypes: [{ date: '2027-01-09', code: 'REST' }], weeks: snap });
  const out = await repo.exportData();
  assert.equal(out.protocols[0].name, 'Massa'); assert.equal(out.dayTypes[0].code, 'REST'); assert.equal(out.weeks.length, 1);
  // le fotografie non si sovrascrivono
  await repo.addSnapshots([{ ...snap[0], kcalByType: { PESI: 1 } }]);
  assert.equal((await repo.exportData()).weeks[0].kcalByType.PESI, 2600);
  // assegnazione esplicita: imposta e rimuove
  await repo.setDayType('2027-01-12', 'PESI'); await repo.setDayType('2027-01-09', null);
  assert.deepEqual((await repo.listDayTypes()).map(x => [x.date, x.code]), [['2027-01-12', 'PESI']]);
});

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
test('fine dieta: dopo la fine (o il termine manuale) nessun dato attivo; fino al giorno prima tutto come prima', () => {
  const s = S({ today: '2027-04-10' });
  assert.deepEqual([day(s, '2027-03-28').status, day(s, '2027-03-28').kcal], ['active', 2200 + 1100]); // ultimo giorno, livello 11
  assert.equal(day(s, '2027-03-29'), null); assert.equal(day(s, '2027-05-03'), null);
  assert.equal(statusOn(P(), '2027-03-29', s.today), 'terminated');
  const m = terminateFrom(pauseFrom(P(), 'block', '2027-01-27'), '2027-02-03');
  assert.deepEqual(m.pauses, [{ kind: 'block', start: '2027-01-27', end: '2027-02-02' }]);
  const sm = S({ protocol: terminateFrom(P(), '2027-02-03'), today: '2027-02-15' });
  assert.equal(day(sm, '2027-02-02').status, 'active'); assert.equal(day(sm, '2027-02-03'), null);
  // la settimana del termine si fotografa con i giorni "dopo la fine" senza obiettivo kcal
  const w = weeksToFreeze(sm).find(x => x.week === 4);
  assert.deepEqual(w.days.map(d => [d.status, d.kcal == null]).slice(1, 3), [['active', false], ['terminated', true]]);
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

// ---- Passo 3: storico, promemoria, togli dieta ----
import { removeFrom, markSeen, historyRows, reminders, STATUS_LABELS } from '../js/modules/diet/logic.js';
test('togli dieta: da oggi nessun dato, i giorni passati restano', () => {
  const p = removeFrom(pauseFrom(P(), 'block', '2027-01-18'), '2027-01-21');
  assert.deepEqual(p.pauses, [{ kind: 'block', start: '2027-01-18', end: '2027-01-20' }]); // pausa aperta chiusa a ieri
  const s = S({ protocol: p, today: '2027-01-21' });
  assert.equal(dietDay(s, '2027-01-21'), null); assert.equal(dietDay(s, '2027-03-01'), null);
  assert.equal(dietDay(s, '2027-01-19').status, 'blocked');
  assert.equal(statusOn(p, '2027-01-21', '2027-01-21'), 'removed'); assert.equal(STATUS_LABELS.removed, 'Tolta');
  assert.deepEqual(dietSummary(s), { status: 'removed', removedAt: '2027-01-21' });
});
test('togli dieta: la settimana interrotta si fotografa parziale, le successive mai', () => {
  const p = removeFrom(P(), '2027-01-21');
  const snaps = weeksToFreeze(S({ protocol: p, today: '2027-01-21' }));
  assert.deepEqual(snaps.map(x => [x.week, x.from, x.to, x.partial]), [[0, '2027-01-04', '2027-01-10', false], [1, '2027-01-11', '2027-01-17', false], [2, '2027-01-18', '2027-01-20', true]]);
  assert.equal(snaps[2].days.length, 3);
  // mesi dopo: niente di nuovo da fotografare
  const map = new Map(snaps.map(x => [x.key, x]));
  assert.deepEqual(weeksToFreeze(S({ protocol: p, today: '2027-03-01', snapshots: map })), []);
  // rimossa prima dell'inizio: nessuna fotografia
  assert.deepEqual(weeksToFreeze(S({ protocol: removeFrom(P(), '2027-01-04'), today: '2027-02-01' })), []);
});
test('storico immutabile anche dopo blocchi, modifiche e rimozione', () => {
  const snaps = weeksToFreeze(S({ today: '2027-01-26' }));        // settimane 0, 1, 2
  const map = new Map(snaps.map(x => [x.key, x]));
  const later = removeFrom(pauseFrom(P({ delta: 999, dayTypes: [{ code: 'PESI', kcal: 1, taskIds: [] }, { code: 'COMBAT', kcal: 1, taskIds: [] }, { code: 'REST', kcal: 1, taskIds: [] }] }), 'block', '2027-01-05'), '2027-01-26');
  const s = S({ protocol: later, snapshots: map, today: '2027-02-10' });
  assert.deepEqual([dietDay(s, '2027-01-11').kcal, dietDay(s, '2027-01-11').status], [2700, 'active']);
  assert.deepEqual(historyRows(snaps).map(r => r.kcalByType.PESI), historyRows([...map.values()]).map(r => r.kcalByType.PESI));
  const rest = weeksToFreeze(s);                                  // la settimana 3, interrotta il 26, si fotografa con il solo 25
  assert.deepEqual(rest.map(x => [x.week, x.from, x.to, x.partial]), [[3, '2027-01-25', '2027-01-25', true]]);
  assert.equal(rest[0].kcalByType.PESI, 1); // la parziale usa la configurazione in vigore quei giorni; le settimane già fotografate no
});
test('storico: settimane, kcal per tipologia e vacanza, variazioni, pause e settimane parziali', () => {
  const p = P({ pauses: [{ kind: 'block', start: '2027-01-20', end: '2027-01-21' }] });
  const snaps = weeksToFreeze(S({ protocol: p, today: '2027-02-02', periods: [{ start: '2027-01-12', end: '2027-01-12' }] }));
  const rows = historyRows(snaps);
  assert.deepEqual(rows.map(r => [r.weekNumber, r.change]), [[1, 0], [2, 100], [3, 100], [4, 0]]);
  assert.equal(rows[0].first, true);
  assert.deepEqual([rows[1].vacationDays, rows[1].vacationKcal], [1, 2400]);
  assert.deepEqual([rows[2].paused, rows[2].blockedDays], [true, 2]);
  assert.deepEqual(rows[3].kcalByType, { PESI: 2800, COMBAT: 2700, REST: 2400 }); // dopo il blocco: stesso livello
  // fotografie vecchie (senza vacationKcal): il valore si ricava dai giorni salvati, senza ricalcolare
  const old = { ...snaps[1] }; delete old.vacationKcal;
  assert.equal(historyRows([old])[0].vacationKcal, 2400);
});
test('promemoria: preavviso configurabile, ultimo giorno e fine raggiunta', () => {
  assert.deepEqual(reminders(P(), '2027-03-21').map(r => r.key), ['endsoon|2027-03-28', 'week|10']); // preavviso predefinito: 7 giorni
  assert.equal(reminders(P(), '2027-03-21')[0].title, 'Fine dieta tra 7 giorni');
  assert.match(reminders(P(), '2027-03-21')[0].text, /28 marzo/);
  assert.ok(!reminders(P(), '2027-03-20').some(r => r.key.startsWith('endsoon')));
  assert.ok(!reminders(P({ reminderDays: 3 }), '2027-03-21').some(r => r.key.startsWith('endsoon')));
  assert.ok(reminders(P({ reminderDays: 10 }), '2027-03-20').some(r => r.key.startsWith('endsoon')));
  assert.equal(reminders(P(), '2027-03-28')[0].key, 'endtoday|2027-03-28');
  assert.deepEqual(reminders(P(), '2027-03-29').map(r => r.key), ['end|2027-03-28']);
  assert.deepEqual(reminders(terminateFrom(P(), '2027-02-03'), '2027-02-05').map(r => r.key), ['term|2027-02-03']);
  // la fine spostata dai blocchi sposta anche il preavviso
  const b = P({ pauses: [{ kind: 'block', start: '2027-01-20', end: '2027-01-21' }] });
  assert.ok(reminders(b, '2027-03-30').some(r => r.key === 'endsoon|2027-04-04'));
});
test('promemoria: nuova settimana, blocco/sospensione e ripresa; chiusi non ricompaiono', () => {
  const w = reminders(P(), '2027-01-12').find(r => r.key === 'week|1');
  assert.match(w.text, /^\+100 kcal\. PESI 2700, COMBAT 2600, REST 2300 kcal\.$/);
  assert.equal(reminders(P(), '2027-01-05').length, 0); // prima settimana: nessun avviso
  const blocked = pauseFrom(P(), 'block', '2027-01-20');
  assert.deepEqual(reminders(blocked, '2027-01-22').map(r => r.key), ['pause|2027-01-20']);
  assert.equal(reminders(pauseFrom(P(), 'suspend', '2027-01-20'), '2027-01-22')[0].title, 'Dieta sospesa');
  const resumed = resumeFrom(blocked, '2027-01-25');
  const keys = reminders(resumed, '2027-01-26').map(r => r.key);
  assert.deepEqual(keys, ['resume|2027-01-24', 'week|3']);
  assert.match(reminders(resumed, '2027-01-26')[1].text, /nessuna variazione dopo la pausa/);
  assert.deepEqual(reminders(markSeen(resumed, 'resume|2027-01-24'), '2027-01-26').map(r => r.key), ['week|3']);
  assert.equal(markSeen(markSeen(P(), 'x'), 'x').seenReminders.length, 1);
  assert.equal(reminders(P({ maxChangeWeeks: 1 }), '2027-01-19').find(r => r.key === 'week|2').text.startsWith('nessuna variazione: tetto raggiunto'), true);
  assert.deepEqual(reminders(removeFrom(P(), '2027-01-20'), '2027-01-22'), []);
});
test('preavviso: validazione 0–60 giorni', () => {
  assert.deepEqual(validateProtocol(P({ reminderDays: 0 })), []); assert.deepEqual(validateProtocol(P({ reminderDays: 14 })), []);
  assert.ok(validateProtocol(P({ reminderDays: 61 })).length); assert.ok(validateProtocol(P({ reminderDays: 2.5 })).length);
});
test('backup dopo la rimozione: stato e storico coerenti dopo export e import', async () => {
  const db = await import('../js/core/db.js'), repo = await import('../js/modules/diet/repo.js');
  const removed = removeFrom(P(), '2027-01-21');
  const snaps = weeksToFreeze(S({ protocol: removed, today: '2027-01-21' }));
  await repo.importData({ protocols: [removed], dayTypes: [], weeks: snaps });
  const json = JSON.parse(JSON.stringify(await repo.exportData()));
  await repo.importData({}); await repo.importData(json);
  const back = await repo.exportData();
  assert.equal(back.protocols[0].removedAt, '2027-01-21'); assert.equal(back.weeks.length, 3);
  const s = S({ protocol: back.protocols[0], snapshots: new Map(back.weeks.map(x => [x.key, x])), today: '2027-02-10' });
  assert.equal(dietDay(s, '2027-02-01'), null); assert.equal(dietDay(s, '2027-01-19').frozen, true);
  assert.deepEqual(weeksToFreeze(s), []);
});

import { onDate, fromDate } from '../js/modules/diet/logic.js';
test('date in italiano con l\'articolo giusto', () => {
  assert.deepEqual(['2026-12-03', '2026-12-08', '2027-03-11', '2027-05-01'].map(k => onDate(k)), ['il 3 dicembre', "l'8 dicembre", "l'11 marzo", 'il 1° maggio']);
  assert.deepEqual(['2026-12-03', '2026-12-08', '2027-05-01'].map(k => fromDate(k)), ['Dal 3 dicembre', "Dall'8 dicembre", 'Dal 1° maggio']);
  assert.equal(onDate('2026-12-08', true), "l'8 dicembre 2026");
  assert.match(reminders(P(), '2027-03-21')[0].text, /^Fine prevista il 28 marzo\.$/);
});

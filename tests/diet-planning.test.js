import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fakeIDB } from './fake-idb.js';
import { dietDay, weeksToFreeze, pauseFrom } from '../js/modules/diet/logic.js';
import { dayInfo, dietDayForm, loadDiet } from '../js/modules/diet/api.js';
import { dietLine, dietTag } from '../js/modules/planning/diet.js';

const P = (o = {}) => ({ id: 'd1', name: 'Massa', type: 'surplus', start: '2027-01-04', plannedEnd: '2027-03-28', weekStartDay: 0,
  delta: 100, maxChangeWeeks: null, defaultType: 'REST', pattern: ['PESI', 'COMBAT', 'PESI', 'COMBAT', 'PESI', 'REST', 'REST'],
  dayTypes: [{ code: 'PESI', kcal: 2600, taskIds: ['gym'] }, { code: 'COMBAT', kcal: 2500, taskIds: [] }, { code: 'REST', kcal: 2200, taskIds: [] }],
  vacationKcal: 2400, pauses: [], terminatedAt: null, createdAt: '2027-01-01T00:00:00Z', ...o });
const gym = { id: 'g', taskId: 'gym', plan: 'week', title: 'Palestra', time: '18:00', endTime: '', days: [5], active: true, validFrom: '2026-01-01', validTo: null };
const ctx = (o = {}) => ({ tasks: [gym], periods: [], today: '2027-01-20', ...o });
const parts = (o = {}) => ({ protocol: P(), explicit: new Map(), snapshots: new Map(), ...o });

test('dayInfo: gli stessi valori di dietDay, più etichette (nessun calcolo nuovo)', () => {
  const i = dayInfo(parts(), ctx(), '2027-01-25'), d = dietDay({ ...parts(), ...ctx() }, '2027-01-25');
  for (const k of ['type', 'kcal', 'weekNumber', 'status', 'source', 'frozen']) assert.deepEqual(i[k], d[k], k);
  assert.deepEqual([i.typeLabel, i.statusLabel, i.editable], ['PESI', 'Attiva', true]);
  assert.equal(dayInfo({ ...parts(), protocol: null }, ctx(), '2027-01-25'), null);
  assert.equal(dayInfo(parts(), ctx({ periods: [{ start: '2027-01-25', end: '2027-01-25' }] }), '2027-01-25').typeLabel, 'Vacanza');
});
test('riga del giorno nel Planning: tipologia, kcal, settimana e stato', () => {
  const h = dietLine(dayInfo(parts(), ctx(), '2027-01-25'));
  assert.match(h, /PESI/); assert.match(h, /2900 kcal|2\.900 kcal/); assert.match(h, /settimana 4/); assert.match(h, /data-dtype="2027-01-25"/);
  assert.doesNotMatch(h, /attiva/i); // lo stato "attiva" non appesantisce la riga
  // sabato con la Palestra collegata a PESI
  assert.match(dietLine(dayInfo(parts(), ctx(), '2027-01-23')), /da Palestra/);
  // bloccata, sospesa, terminata, non iniziata
  const blocked = parts({ protocol: pauseFrom(P(), 'block', '2027-01-20') });
  assert.match(dietLine(dayInfo(blocked, ctx(), '2027-01-21')), /bloccata/);
  const susp = parts({ protocol: pauseFrom(P(), 'suspend', '2027-01-20') });
  assert.match(dietLine(dayInfo(susp, ctx(), '2027-01-21')), /Nessun obiettivo/); assert.match(dietLine(dayInfo(susp, ctx(), '2027-01-21')), /sospesa/);
  assert.equal(dayInfo(parts(), ctx({ today: '2027-04-10' }), '2027-04-05'), null); // dopo la fine: nessuna riga nel Planning
  assert.match(dietLine(dayInfo(parts(), ctx(), '2027-01-02')), /inizia il/);
  assert.equal(dietLine(null), '');
});
test('striscia dei giorni: tipologia abbreviata, niente prima dell\'inizio', () => {
  assert.match(dietTag(dayInfo(parts(), ctx(), '2027-01-26')), />COMBA</);
  assert.match(dietTag(dayInfo(parts(), ctx({ periods: [{ start: '2027-01-26', end: '2027-01-26' }] }), '2027-01-26')), />VAC</);
  assert.equal(dietTag(dayInfo(parts(), ctx(), '2027-01-02')), '');
});
test('giorni già fotografati: si vedono come storico e non si modificano dal Planning', () => {
  const snaps = new Map(weeksToFreeze({ ...parts(), ...ctx() }).map(x => [x.key, x]));
  const i = dayInfo(parts({ snapshots: snaps }), ctx(), '2027-01-11');
  assert.deepEqual([i.frozen, i.editable], [true, false]);
  const h = dietLine(i);
  assert.match(h, /storico/); assert.doesNotMatch(h, /data-dtype/);
  assert.throws(() => dietDayForm(() => ({ ...parts({ snapshots: snaps }), ...ctx() }), '2027-01-11', () => {}), /fotografata/);
  assert.throws(() => dietDayForm(() => ({ ...parts({ protocol: null }), ...ctx() }), '2027-01-25', () => {}), /nessuna dieta/);
});
test('aggiornamento: cambio tipologia salvato dal modulo diet e riletto dal Planning', async () => {
  globalThis.indexedDB = fakeIDB();
  const db = await import('../js/core/db.js'), repo = await import('../js/modules/diet/repo.js');
  await db.initDb([{ name: 'meta', keyPath: 'k' }, ...repo.stores]);
  await repo.saveProtocol(P());
  let d = await loadDiet(ctx());
  assert.equal((await repo.listSnapshots()).length, 2);       // settimane 0 e 1 fotografate al caricamento
  assert.equal(dayInfo(d, ctx(), '2027-01-21').type, 'COMBAT');
  await repo.setDayType('2027-01-21', 'REST');                // stessa azione della scheda condivisa
  d = await loadDiet(ctx());
  const i = dayInfo(d, ctx(), '2027-01-21');
  assert.deepEqual([i.type, i.source, i.kcal], ['REST', 'explicit', 2400]);
  await repo.setDayType('2027-01-12', 'REST');                // giorno già fotografato: non cambia
  d = await loadDiet(ctx());
  assert.equal(dayInfo(d, ctx(), '2027-01-12').type, 'COMBAT');
  // blocco dalla vista Dieta: il Planning lo vede alla prossima lettura
  await repo.saveProtocol(pauseFrom(P(), 'block', '2027-01-20'));
  d = await loadDiet(ctx());
  assert.equal(dayInfo(d, ctx(), '2027-01-22').status, 'blocked');
});
test('nessuna duplicazione: il Planning usa solo diet/api.js, mai le formule della dieta', () => {
  const dir = new URL('../js/modules/planning/', import.meta.url);
  const src = readdirSync(dir).map(f => readFileSync(new URL(f, dir), 'utf8')).join('\n');
  assert.match(src, /from '\.\.\/diet\/api\.js'/);
  assert.doesNotMatch(src, /diet\/logic\.js|diet\/repo\.js/);
  assert.doesNotMatch(src, /\b(kcalFor|levelFor|signedDelta|weekIndex|effectiveEnd|resolveType|pausedWeeks)\b/);
  assert.doesNotMatch(readFileSync(new URL('../js/modules/diet/api.js', import.meta.url), 'utf8'), /delta\s*\*|\.kcal\s*\+/); // l'interfaccia non ricalcola
});

// v38: modifica dei codici nelle "Tipologie di giorno" (salvataggio) e schema settimanale sempre aggiornato.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeIDB } from './fake-idb.js';
import { normalizeCode, codeRenames, validateProtocol, defaultDayTypes, dietDay } from '../js/modules/diet/logic.js';

const P = (o = {}) => ({ name: 'Massa', type: 'surplus', start: '2026-11-30', plannedEnd: '2027-02-21', weekStartDay: 0, delta: 100, maxChangeWeeks: null,
  dayTypes: [{ code: 'PESI', kcal: 2600, taskIds: [] }, { code: 'COMBAT', kcal: 2500, taskIds: [] }, { code: 'REST', kcal: 2200, taskIds: [] }],
  pattern: ['PESI', 'COMBAT', 'PESI', 'COMBAT', 'PESI', 'REST', 'REST'], defaultType: 'REST', vacationKcal: null, reminderDays: 7, ...o });

test('codici: forma salvata pulita (maiuscole, senza accenti, spazi compattati) e valida', () => {
  assert.deepEqual(['pesi', '  Gambe  ', 'più', 'Giorno  libero', 'cardio-2', 'Rest_1'].map(normalizeCode), ['PESI', 'GAMBE', 'PIU', 'GIORNO LIBERO', 'CARDIO-2', 'REST_1']);
  assert.equal(normalizeCode(undefined), '');
  // rinomina coerente di codici, schema e predefinita: nessun errore
  const renamed = P({ dayTypes: [{ code: 'GYM', kcal: 2600 }, { code: 'MMA', kcal: 2500 }, { code: 'OFF', kcal: 2200 }],
    pattern: ['GYM', 'MMA', 'GYM', 'MMA', 'GYM', 'OFF', ''], defaultType: 'OFF' });
  assert.deepEqual(validateProtocol(renamed), []);
  assert.deepEqual(validateProtocol(P({ dayTypes: [...P().dayTypes.slice(0, 2), { code: normalizeCode('più carbo'), kcal: 2900 }], pattern: Array(7).fill(''), defaultType: 'PIU CARBO' })), []);
  // errori veri restano errori
  assert.match(validateProtocol(P({ pattern: ['PESI', 'NONCE', '', '', '', '', ''] })).join(' '), /schema settimanale/);
  assert.match(validateProtocol(P({ dayTypes: [{ code: 'A', kcal: 2000 }, { code: 'A', kcal: 2100 }], pattern: Array(7).fill(''), defaultType: 'A' })).join(' '), /codice diverso/);
  assert.match(validateProtocol(P({ dayTypes: [{ code: '', kcal: 2000 }], pattern: Array(7).fill(''), defaultType: '' })).join(' '), /Scrivi il codice di ogni tipologia/);
  assert.match(validateProtocol(P({ dayTypes: [{ code: 'A#', kcal: 2000 }], pattern: Array(7).fill(''), defaultType: 'A#' })).join(' '), /Codici tipologia/);
});

test('codici rinominati: mappa vecchio → nuovo per posizione (scambi e codici riusati esclusi)', () => {
  const before = P().dayTypes;
  assert.deepEqual([...codeRenames(before, [{ code: 'GYM' }, { code: 'COMBAT' }, { code: 'OFF' }])], [['PESI', 'GYM'], ['REST', 'OFF']]);
  assert.deepEqual([...codeRenames(before, before)], []);
  // scambio PESI ↔ COMBAT: i codici esistono ancora entrambi → nessuna rinomina automatica
  assert.deepEqual([...codeRenames(before, [{ code: 'COMBAT' }, { code: 'PESI' }, { code: 'REST' }])], []);
  // tipologia aggiunta in fondo: non è una rinomina
  assert.deepEqual([...codeRenames(before, [...before, { code: 'NEW' }])], []);
});

test('repository: le scelte a mano seguono il nuovo codice, gli altri giorni no', async () => {
  globalThis.indexedDB = fakeIDB();
  const db = await import('../js/core/db.js'), repo = await import('../js/modules/diet/repo.js');
  await db.initDb([{ name: 'meta', keyPath: 'k' }, ...repo.stores]);
  await repo.importData({ dayTypes: [{ date: '2026-12-05', code: 'PESI' }, { date: '2026-12-06', code: 'REST' }, { date: '2026-12-07', code: 'COMBAT' }] });
  await repo.renameDayTypeCodes(new Map([['PESI', 'GYM'], ['REST', 'OFF']]));
  assert.deepEqual((await repo.listDayTypes()).sort((a, b) => a.date.localeCompare(b.date)).map(x => x.code), ['GYM', 'OFF', 'COMBAT']);
  await repo.renameDayTypeCodes(new Map());                                // niente da fare: nessun errore
  // il giorno con scelta a mano risolve sul codice nuovo; le fotografie non vengono toccate
  const p = { ...P({ dayTypes: [{ code: 'GYM', kcal: 2600 }, { code: 'COMBAT', kcal: 2500 }, { code: 'OFF', kcal: 2200 }], pattern: Array(7).fill(''), defaultType: 'OFF' }), id: 'd', pauses: [] };
  const explicit = new Map((await repo.listDayTypes()).map(x => [x.date, x.code]));
  assert.deepEqual([dietDay({ protocol: p, explicit, snapshots: new Map(), tasks: [], periods: [], today: '2026-12-04' }, '2026-12-05').type,
    dietDay({ protocol: p, explicit, snapshots: new Map(), tasks: [], periods: [], today: '2026-12-04' }, '2026-12-05').source], ['GYM', 'explicit']);
});

test('scheda dieta: schema e predefinita per posizione, aggiornati mentre scrivi; salvataggio con sheetAction', () => {
  const v = readFileSync(new URL('../js/modules/diet/view.js', import.meta.url), 'utf8');
  assert.match(v, /<option value="#\$\{i\}"/);                                       // valore = posizione, non il testo
  assert.match(v, /pattern: WEEKDAYS\.map\(\(_, i\) => codeAt\(val\(`pat\$\{i\}`\)\)\), defaultType: codeAt\(val\('defaultType'\)\)/);
  assert.match(v, /code: normalizeCode\(val\(`code\$\{i\}`\)\)/);
  assert.match(v, /querySelectorAll\('\[name\^=code\]'\)\.forEach\(inp => inp\.addEventListener\('input', refresh\)\)/);
  assert.match(v, /sel\.innerHTML = opts\(codes, \/\^#\\d\+\$\/\.test\(v\) \? \+v\.slice\(1\) : -1, empty\)/);
  assert.match(v, /q\('#save'\)\.onclick = sheetAction\(sh,/);
  assert.match(v, /if \(er\.length\) \{ q\('\.err'\)\.textContent = er\[0\]; return; \}/);   // errore visibile, scheda aperta
  assert.match(v, /if \(!fresh\) await repo\.renameDayTypeCodes\(codeRenames\(base\.dayTypes, rec\.dayTypes\)\)/);
  assert.ok(defaultDayTypes().length >= 1);
});

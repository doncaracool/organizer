// v39: modalità "Modifica" in fondo alle Spese fisse; niente "Modifica la spesa fissa" nella scheda delle spese a budget.
// La vista Spese vera è montata su un contenitore finto; le schede aperte vengono registrate (documento finto).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeIDB } from './fake-idb.js';
import { monthKey } from '../js/modules/fixed-expenses/logic.js';

// Documento finto: ogni elemento è un "tuttofare" che accetta qualunque chiamata; gli HTML delle schede finiscono in `sheets`.
const sheets = [];
const any = () => new Proxy(function () {}, {
  get: (t, k) => k === 'querySelectorAll' ? () => [] : k === 'value' ? '' : k === 'checked' || k === 'hidden' ? false
    : k === 'dataset' ? {} : typeof k === 'symbol' ? undefined : any(),
  set: (t, k, v) => { if (k === 'innerHTML' && /class="sheet"/.test(v)) sheets.push(v); return true; },
  apply: () => any()
});
const mk = monthKey();
let root, tap;
async function mountSpese() {
  globalThis.indexedDB = fakeIDB();
  globalThis.window = { dispatchEvent() {}, addEventListener() {}, scrollTo() {}, location: { hash: '' } };
  globalThis.document = any();
  globalThis.location = { hash: '#/fixed-expenses' };
  const db = await import('../js/core/db.js'), mod = (await import('../js/modules/fixed-expenses/index.js')).default, repo = await import('../js/modules/fixed-expenses/repo.js');
  await db.initDb([{ name: 'meta', keyPath: 'k' }, ...mod.stores]);
  await repo.importData({ expenses: [
    { id: 'aff', name: 'Affitto', amount: 70000, category: 'Casa', dueDay: 28, cadence: 1, startMonth: '2026-01', endMonth: null, note: '', active: true },
    { id: 'bud', name: 'Spesa casa', amount: 30000, category: 'Altro', dueDay: 1, cadence: 1, startMonth: '2026-01', endMonth: null, note: '', active: true, dynamic: true },
    { id: 'off', name: 'Palestra', amount: 4000, category: 'Altro', dueDay: 1, cadence: 1, startMonth: '2026-01', endMonth: null, note: '', active: false }] });
  const cls = new Set();
  root = { innerHTML: '', contains: () => true, classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) }, cls };
  await (await import('../js/modules/fixed-expenses/view.js')).mount(root);
  tap = async data => root.onclick({ target: { closest: sel => sel.split(',').some(s => Object.keys(data).some(k => s.includes(`data-${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}`) || s === `#${data.id}`)) ? { dataset: data, id: data.id || '' } : null } });
  sheets.length = 0;
}

test('fuori modalità: nessun data-edit sulle righe, un tocco non apre la modifica', async () => {
  await mountSpese();
  const h = root.innerHTML;
  assert.doesNotMatch(h, /data-edit=/);
  assert.match(h, /<button class="editbtn" data-editmode="1" aria-pressed="false">Modifica<\/button>/);
  assert.match(h, /data-pay="aff"/);                    // la spunta resta
  assert.match(h, /data-dyn="bud"/);                    // la spesa a budget apre la sua scheda delle spese
  await tap({ edit: 'aff' });                           // anche se arrivasse un tocco "data-edit": nulla
  assert.equal(sheets.length, 0);
});

test('modalità Modifica: righe modificabili (anche budget e sospese), apertura della scheda, poi "Fine"', async () => {
  await mountSpese();
  await tap({ editmode: '1' });
  let h = root.innerHTML;
  assert.match(h, /<button class="editbtn on" data-editmode="1" aria-pressed="true">Fine<\/button>/);
  assert.match(h, /class="editbanner"/);
  assert.ok(root.cls.has('editing'));
  for (const id of ['aff', 'bud', 'off']) assert.match(h, new RegExp(`data-edit="${id}"`), id);
  assert.doesNotMatch(h, /data-dyn=/);                  // in modifica la riga a budget apre la modifica, non le spese
  await tap({ edit: 'aff' });
  assert.equal(sheets.length, 1);
  assert.match(sheets[0], /Affitto/);
  await tap({ editmode: '1' });                         // "Fine"
  h = root.innerHTML;
  assert.doesNotMatch(h, /data-edit=/); assert.ok(!root.cls.has('editing'));
  // cambiando sezione si esce dalla modalità
  await tap({ editmode: '1' }); await tap({ mode: 'bilancio' }); await tap({ mode: 'spese' });
  assert.doesNotMatch(root.innerHTML, /data-edit=/);
});

test('scheda della spesa a budget: senza "Modifica la spesa fissa", resto invariato', async () => {
  const d = readFileSync(new URL('../js/modules/fixed-expenses/dynamic-view.js', import.meta.url), 'utf8');
  assert.doesNotMatch(d, /Modifica la spesa fissa|editexp|editExpense/);
  for (const s of ['id="addsp"', 'id="closebud"', 'id="reopen"', 'data-delsp', 'Budget da scalare', 'Giorno di riferimento']) assert.ok(d.includes(s), s);
  await mountSpese();
  await tap({ dyn: 'bud' });
  assert.equal(sheets.length, 1);
  assert.doesNotMatch(sheets[0], /Modifica la spesa fissa/);
  const v = readFileSync(new URL('../js/modules/fixed-expenses/view.js', import.meta.url), 'utf8');
  assert.match(v, /if \(d\.edit\) \{ if \(!editMode\) return;/);
  assert.ok(mk);
});

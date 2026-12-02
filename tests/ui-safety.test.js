import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// DOM minimo finto: basta per verificare il comportamento di sheetAction e delegate senza browser.
globalThis.window = { dispatchEvent() {}, addEventListener() {} };
const toasts = [];
globalThis.document = {
  body: { append: el => { if (el.className === 'toast') toasts.push(el.textContent); } },
  createElement: () => ({ setAttribute() {}, remove() {}, className: '', textContent: '' }),
  addEventListener() {}, removeEventListener() {}
};
const { sheetAction, delegate, errorText } = await import('../js/core/ui.js');
const tick = () => new Promise(r => setTimeout(r, 0));

function fakeSheet() {
  const buttons = [{ disabled: false }, { disabled: false }], err = { textContent: '' };
  const sheet = { parentElement: { dataset: {} }, querySelectorAll: () => buttons, querySelector: s => (s === '.err' ? err : null) };
  return { sheet, buttons, err };
}

test('sheetAction: un doppio tocco esegue il salvataggio una sola volta', async () => {
  const { sheet, buttons } = fakeSheet();
  let runs = 0, release;
  const save = sheetAction(sheet, () => { runs++; return runs === 1 ? new Promise(r => { release = r; }) : Promise.resolve(); });
  const first = save(); save(); save();           // tre tocchi mentre il primo lavora
  assert.ok(buttons.every(b => b.disabled));      // pulsanti bloccati durante il salvataggio
  release(); await first;
  assert.equal(runs, 1);
  assert.ok(buttons.every(b => !b.disabled));     // e riattivati alla fine
  await save(); assert.equal(runs, 2);            // un tocco successivo funziona di nuovo
});
test('sheetAction: un errore compare nella scheda e i pulsanti tornano attivi', async () => {
  const { sheet, buttons, err } = fakeSheet();
  await sheetAction(sheet, async () => { throw new Error('Database non disponibile'); })();
  assert.match(err.textContent, /Operazione non riuscita: Database non disponibile/);
  assert.ok(buttons.every(b => !b.disabled));
  assert.equal(sheet.parentElement.dataset.busy, undefined);
});
test('delegate: un\'azione alla volta, gli errori diventano avvisi e la vista si ricarica', async () => {
  const el = { dataset: { id: 'x' } };
  const root = { contains: () => true };
  let runs = 0, recovered = 0, release;
  delegate(root, '[data-id]', () => { runs++; return new Promise(r => { release = r; }); }, () => { recovered++; });
  const ev = { target: { closest: () => el } };
  const p = root.onclick(ev); root.onclick(ev);   // doppio tocco
  release(); await p; assert.equal(runs, 1);
  delegate(root, '[data-id]', async () => { throw new Error('boom'); }, () => { recovered++; });
  await root.onclick(ev); await tick();
  assert.equal(recovered, 1); assert.ok(toasts.at(-1).includes('boom'));
  await root.onclick({ target: { closest: () => null } }); // tocco fuori dalle azioni: nulla
});
test('errorText: messaggio chiaro anche senza dettagli', () => {
  assert.equal(errorText(null), 'Operazione non riuscita. Riprova.');
});

// Ogni modulo usa la delegazione protetta e passa i pulsanti delle schede da sheetAction.
const views = ['fixed-expenses/view.js', 'fixed-expenses/budget-forms.js', 'planning/view.js', 'planning/tasks.js', 'diet/view.js', 'diet/api.js', 'diet/supplements-view.js', 'todo/view.js'];
for (const v of views) {
  test(`${v}: schede e tocchi protetti`, () => {
    const src = readFileSync(new URL(`../js/modules/${v}`, import.meta.url), 'utf8');
    assert.ok(/sheetAction/.test(src), 'usa sheetAction');
    if (v.endsWith('/view.js')) assert.ok(/delegate\(root,/.test(src), 'usa delegate');
    assert.ok(!/root\.onclick\s*=/.test(src), 'nessun gestore root.onclick scritto a mano');
    assert.ok(!/\.onclick\s*=\s*(async\s*)?\(\)\s*=>/.test(src), 'nessun pulsante assegnato senza sheetAction');
    assert.ok(!/addEventListener\('click',\s*async/.test(src), 'nessun click asincrono senza sheetAction');
  });
}
test('errorText: niente punti doppi', () => {
  assert.equal(errorText(new Error('Versione non valida.')), 'Operazione non riuscita: Versione non valida. Riprova.');
});

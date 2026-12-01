import test from 'node:test';
import assert from 'node:assert/strict';

// IndexedDB finto, minimo: basta per verificare riapertura della connessione e transazioni annullate.
function fakeIndexedDB({ failFirstTx = false, abortTx = false } = {}) {
  const data = new Map(); let opens = 0, txCount = 0;
  const makeDb = () => ({
    objectStoreNames: { contains: () => true }, close() {},
    transaction() {
      txCount++;
      if (failFirstTx && txCount === 1) throw new DOMException('The database connection is closing.', 'InvalidStateError');
      const t = {};
      const store = { put: v => { data.set(v.k ?? v.id, v); return {}; }, getAll: () => ({ result: [...data.values()] }), get: k => ({ result: data.get(k) }), delete: k => { data.delete(k); return {}; }, clear: () => { data.clear(); return {}; } };
      t.objectStore = () => store;
      queueMicrotask(() => (abortTx ? t.onabort?.() : t.oncomplete?.()));
      return t;
    }
  });
  return { stats: () => ({ opens, txCount }), open() { opens++; const r = {}; queueMicrotask(() => { r.result = makeDb(); r.onsuccess(); }); return r; } };
}
const load = async () => import(`../js/core/db.js?x=${Math.random()}`); // istanza nuova del modulo per ogni test

test('db: se iOS chiude la connessione, si riapre e l\'operazione va a buon fine', async () => {
  const idb = fakeIndexedDB({ failFirstTx: true }); globalThis.indexedDB = idb;
  const db = await load();
  await db.initDb([{ name: 'meta', keyPath: 'k' }]);
  await db.setMeta('x', 1);
  assert.equal(await db.getMeta('x'), 1);
  assert.equal(idb.stats().opens, 2);
});
test('db: una transazione annullata rifiuta la promessa invece di restare appesa', async () => {
  globalThis.indexedDB = fakeIndexedDB({ abortTx: true });
  const db = await load();
  await db.initDb([{ name: 'meta', keyPath: 'k' }]);
  await assert.rejects(db.setMeta('x', 1), /annullata/);
});

// Wrapper IndexedDB. Ogni modulo dichiara i suoi store; la versione del DB = numero di store,
// quindi aggiungere un modulo con nuovi store fa partire l'upgrade e crea quelli mancanti.
let db;
export async function initDb(defs) {
  db = await new Promise((ok, ko) => {
    const r = indexedDB.open('personal-app', defs.length);
    r.onupgradeneeded = () => defs.forEach(d => { if (!r.result.objectStoreNames.contains(d.name)) r.result.createObjectStore(d.name, { keyPath: d.keyPath }); });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
  navigator.storage?.persist?.(); // richiesta di storage persistente (best effort)
}
const tx = (store, mode, fn) => new Promise((ok, ko) => {
  const t = db.transaction(store, mode), out = fn(t.objectStore(store));
  t.oncomplete = () => ok(out?.result);
  t.onerror = () => ko(t.error);
});
export const getAll = s => tx(s, 'readonly', st => st.getAll());
export const put = (s, v) => tx(s, 'readwrite', st => st.put(v));
export const del = (s, k) => tx(s, 'readwrite', st => st.delete(k));
export const clear = s => tx(s, 'readwrite', st => st.clear());
export const bulkPut = (s, arr) => tx(s, 'readwrite', st => { arr.forEach(v => st.put(v)); });
export const getMeta = async k => (await tx('meta', 'readonly', st => st.get(k)))?.v;
export const setMeta = (k, v) => put('meta', { k, v });

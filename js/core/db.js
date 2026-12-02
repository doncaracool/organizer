// Wrapper IndexedDB. Ogni modulo dichiara i suoi store; la versione del DB = numero di store,
// quindi aggiungere un modulo con nuovi store fa partire l'upgrade e crea quelli mancanti.
//
// Robustezza (iOS Safari / PWA):
// - la connessione si apre "pigramente" e si riapre da sola se il sistema la chiude
//   (succede quando l'app resta a lungo in background);
// - ogni transazione si chiude sempre: completata, in errore o annullata (onabort), così nessuna
//   operazione resta in attesa per sempre bloccando l'interfaccia;
// - se un'altra istanza tiene aperta una versione vecchia del database, l'upgrade viene segnalato.
const NAME = 'personal-app';
let defs = [], conn = null, opening = null, onBlocked = () => {};

function open() {
  if (conn) return Promise.resolve(conn);
  if (opening) return opening;
  opening = new Promise((ok, ko) => {
    const r = indexedDB.open(NAME, defs.length);
    r.onupgradeneeded = () => defs.forEach(d => {
      if (!r.result.objectStoreNames.contains(d.name)) r.result.createObjectStore(d.name, { keyPath: d.keyPath });
    });
    r.onblocked = () => onBlocked();
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => { db.close(); conn = null; }; // una versione più nuova chiede l'upgrade
      db.onclose = () => { conn = null; };                     // chiusa dal sistema
      conn = db;
      ok(db);
    };
    r.onerror = () => ko(r.error);
  }).finally(() => { opening = null; });
  return opening;
}

export async function initDb(storeDefs, options = {}) {
  defs = storeDefs;
  if (options.onBlocked) onBlocked = options.onBlocked;
  await open();
  navigator.storage?.persist?.(); // richiesta di storage persistente (best effort)
}

// Errori tipici di una connessione chiusa dal sistema: si riapre e si riprova una volta.
const isConnectionLost = e => e?.name === 'InvalidStateError' || /connection|closing|closed/i.test(e?.message || '');

async function tx(store, mode, fn, retry = true) {
  const db = await open();
  try {
    return await new Promise((ok, ko) => {
      const t = db.transaction(store, mode), req = fn(t.objectStore(store));
      t.oncomplete = () => ok(req?.result);
      t.onerror = () => ko(t.error);
      t.onabort = () => ko(t.error || new DOMException('Operazione annullata dal database', 'AbortError'));
    });
  } catch (e) {
    if (retry && isConnectionLost(e)) {
      try { db.close(); } catch { /* già chiusa */ }
      conn = null;
      return tx(store, mode, fn, false); // tutte le operazioni sono idempotenti (put/delete/clear)
    }
    throw e;
  }
}
export const getAll = s => tx(s, 'readonly', st => st.getAll());
export const put = (s, v) => tx(s, 'readwrite', st => st.put(v));
export const del = (s, k) => tx(s, 'readwrite', st => st.delete(k));
export const clear = s => tx(s, 'readwrite', st => st.clear());
export const bulkPut = (s, arr) => tx(s, 'readwrite', st => { arr.forEach(v => st.put(v)); });
export const bulkDel = (s, keys) => tx(s, 'readwrite', st => { keys.forEach(k => st.delete(k)); });
export const getMeta = async k => (await tx('meta', 'readonly', st => st.get(k)))?.v;
export const setMeta = (k, v) => put('meta', { k, v });

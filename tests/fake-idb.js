// IndexedDB finto in memoria per i test (un Map per archivio). Non è un file di test: lo importano i test.
export function fakeIDB() {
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

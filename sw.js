// Service worker: aggiornamenti "atomici".
// Tutti i file dell'app vengono scaricati insieme nella cache di questa versione e serviti SOLO da lì:
// non si mescolano mai file vecchi e nuovi (prima il riallineamento in background poteva servire
// moduli di versioni diverse e bloccare l'app). Una nuova versione si pubblica cambiando CACHE:
// il browser installa il nuovo service worker, che prende il controllo e la pagina si ricarica una volta.
// Tieni CACHE allineata a APP_VERSION in js/core/version.js (lo verifica un test).
const CACHE = 'organizer-v36';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'js/main.js',
  'js/core/backup.js', 'js/core/dates.js', 'js/core/db.js', 'js/core/router.js', 'js/core/ui.js', 'js/core/version.js', 'js/core/versions.js',
  'js/modules/fixed-expenses/index.js', 'js/modules/fixed-expenses/logic.js', 'js/modules/fixed-expenses/repo.js', 'js/modules/fixed-expenses/view.js', 'js/modules/fixed-expenses/dynamic-view.js',
  'js/modules/fixed-expenses/budget.js', 'js/modules/fixed-expenses/budget-view.js', 'js/modules/fixed-expenses/budget-forms.js',
  'js/modules/planning/index.js', 'js/modules/planning/logic.js', 'js/modules/planning/repo.js', 'js/modules/planning/view.js', 'js/modules/planning/tasks.js', 'js/modules/planning/diet.js',
  'js/modules/routine/index.js', 'js/modules/routine/logic.js', 'js/modules/routine/repo.js',
  'js/modules/supplements/index.js', 'js/modules/supplements/repo.js',
  'js/modules/diet/index.js', 'js/modules/diet/api.js', 'js/modules/diet/logic.js', 'js/modules/diet/repo.js', 'js/modules/diet/view.js',
  'js/modules/diet/supplements.js', 'js/modules/diet/supplements-view.js',
  'js/modules/todo/index.js', 'js/modules/todo/logic.js', 'js/modules/todo/repo.js', 'js/modules/todo/view.js', 'js/modules/todo/api.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    // ?v=<versione>: indirizzo nuovo a ogni versione, così né la cache del browser né quella di GitHub Pages (CDN, fino a
    // ~10 minuti dopo la pubblicazione) possono restituire un file della versione precedente dentro la cache nuova.
    // Le richieste della pagina (senza ?v) trovano comunque il file grazie a ignoreSearch.
    .then(c => c.addAll(FILES.map(f => new Request(`${f}?v=${CACHE}`, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // Prima la cache di questa versione; la rete solo per ciò che non è in elenco.
  e.respondWith(caches.open(CACHE).then(c => c.match(req, { ignoreSearch: true })).then(hit => hit || fetch(req)));
});

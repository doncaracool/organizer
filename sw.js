// Stale-while-revalidate: apre subito dalla cache, aggiorna in background (visibile al lancio successivo).
const CACHE = 'organizer-v13';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'js/main.js',
  'js/core/db.js', 'js/core/router.js', 'js/core/dates.js', 'js/core/versions.js',
  'js/modules/planning/index.js', 'js/modules/planning/logic.js', 'js/modules/planning/repo.js', 'js/modules/planning/view.js',
  'js/modules/supplements/index.js', 'js/modules/supplements/logic.js', 'js/modules/supplements/repo.js', 'js/modules/supplements/view.js', 'js/modules/todo/index.js', 'js/modules/todo/logic.js', 'js/modules/todo/repo.js', 'js/modules/todo/view.js',
  'js/modules/routine/index.js', 'js/modules/routine/logic.js', 'js/modules/routine/repo.js', 'js/modules/routine/view.js', 'js/core/backup.js', 'js/core/ui.js',
  'js/modules/fixed-expenses/index.js', 'js/modules/fixed-expenses/budget.js', 'js/modules/fixed-expenses/budget-view.js', 'js/modules/fixed-expenses/budget-forms.js', 'js/modules/fixed-expenses/logic.js',
  'js/modules/fixed-expenses/repo.js', 'js/modules/fixed-expenses/view.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request);
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});

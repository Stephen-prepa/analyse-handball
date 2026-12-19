'use strict';
/* Service worker : l'application fonctionne sans connexion après la première ouverture */
const CACHE = 'hb-analyse-v84';
const FILES = ['./', 'index.html', 'styles.css', 'db.js', 'mp.js', 'cloud.js', 'stats.js', 'ui2.js', 'rapide.js', 'seq.js', 'ann.js', 'track.js', 'suivi.js', 'link.js', 'play.js', 'impstats.js', 'videxp.js', 'courbes.js', 'courbes-app.js', 'home.js', 'app.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
/* Réponse depuis le cache, mise à jour en arrière-plan quand il y a du réseau */
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r && r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});

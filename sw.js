// Permite abrir la app sin conexión. Al cambiar cualquier archivo, sube este número.
const CACHE = 'app-v5';
const BASICOS = [
  './', 'index.html', 'estilo.css', 'app.js', 'texto.js', 'voz-worker.js', 'fonemas-worker.js', 'manifest.json', 'prueba.mp3',
  'iconos/icono-180.png', 'iconos/icono-192.png', 'iconos/icono-512.png',
];
// Los archivos grandes (lib/) se guardan la primera vez que se usan.

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE)
    .then(c => c.addAll(BASICOS.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()),
));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('app-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()),
));

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(responder(e));
});

async function responder(e) {
  const cache = await caches.open(CACHE);
  let r = await cache.match(e.request, { ignoreSearch: true });
  if (!r) {
    r = await fetch(e.request, { cache: 'no-cache' });
    if (r.status === 200) e.waitUntil(cache.put(e.request, r.clone()).catch(console.warn));
  }
  // GitHub Pages no permite configurar estas cabeceras; con ellas la voz puede usar varios núcleos.
  const h = new Headers(r.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}

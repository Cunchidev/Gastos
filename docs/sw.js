// Service worker de Gastos: solo sirve para que la aplicación abra sin conexión.
// Primero se pide a la red (así las versiones nuevas llegan solas) y, si no hay red,
// se usa lo último guardado. Los datos de cada persona nunca pasan por aquí: están en su fichero.
const CACHE = 'gastos-v1';
const FICHEROS = ['./', 'index.html', 'app.js', 'tema.js', 'de-serie.js', 'manifest.webmanifest', 'icono.svg', 'icono-192.png', 'icono-512.png', 'plantilla-gastos.csv'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHEROS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copia = res.clone(); caches.open(CACHE).then((c) => c.put(req, copia)); }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});

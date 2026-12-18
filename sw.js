// Service worker: guarda los archivos de la app para que abra rápido y sin conexión.
// - Archivos de la app: «primero la red» y sin usar la caché del navegador (cache: 'no-cache'),
//   así cada versión publicada se ve en cuanto hay conexión, sin borrar nada a mano.
// - Librerías externas con versión fija (Supabase, letras): «primero la copia guardada», no cambian.
// Los datos (Supabase) NO pasan por aquí: van siempre directos.
// VERSION solo hace falta subirla si cambias ESTE archivo; los demás se actualizan solos.
const VERSION = 'v8';
const CACHE = 'mi-app-' + VERSION;
const ARCHIVOS = [
  './', './index.html', './manifest.json', './css/estilos.css',
  './js/app.js', './js/config.js', './js/datos.js', './js/fechas.js', './js/ui.js', './js/hoy.js', './js/calendario.js',
  './js/movimiento.js', './js/resumen.js', './js/grafica.js', './js/semana.js', './js/objetivos.js', './js/plan.js', './js/progreso.js', './js/gimnasio.js', './js/calgym.js',
  './iconos/icono-192.png', './iconos/icono-180.png',
];
const EXTERNOS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const ESPERA_MAXIMA = 4000; // con mala cobertura, a los 4 segundos se usa la copia guardada

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(ARCHIVOS.map(u => new Request(u, { cache: 'no-cache' }))))
    .then(() => self.skipWaiting())); // la versión nueva entra sin esperar a cerrar la app
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('mi-app-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin === self.location.origin) e.respondWith(primeroLaRed(e));
  else if (EXTERNOS.includes(url.hostname)) e.respondWith(primeroLaCopia(e.request));
  // Todo lo demás (Supabase) no se toca
});

async function primeroLaRed(e) {
  const cache = await caches.open(CACHE);
  // Abrir la app (/app-personal/ o index.html, con o sin ?vista=…) da siempre index.html.
  // Otras páginas (p. ej. prototipo.html) se piden tal cual: antes también recibían index.html.
  const url = new URL(e.request.url), raiz = new URL('./', self.location).pathname;
  const esLaApp = e.request.mode === 'navigate' && (url.pathname === raiz || url.pathname === raiz + 'index.html');
  const peticion = esLaApp ? new URL('./index.html', self.location).href : e.request.url;
  const red = fetch(peticion, { cache: 'no-cache' }).then(resp => {
    if (resp.ok) cache.put(peticion, resp.clone());
    return resp;
  });
  e.waitUntil(red.catch(() => {})); // aunque gane la copia, la respuesta nueva se guarda al llegar
  try {
    return await Promise.race([red, new Promise((_, no) => setTimeout(() => no(new Error('lenta')), ESPERA_MAXIMA))]);
  } catch {
    return (await cache.match(peticion, { ignoreSearch: true })) || red; // sin copia: esperar a la red
  }
}

async function primeroLaCopia(peticion) {
  const cache = await caches.open(CACHE);
  const guardada = await cache.match(peticion);
  if (guardada) return guardada;
  const resp = await fetch(peticion);
  if (resp.ok || resp.type === 'opaque') cache.put(peticion, resp.clone());
  return resp;
}

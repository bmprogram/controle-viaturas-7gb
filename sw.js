// Permite abrir o app do motorista mesmo sem internet.
// Ao publicar uma versão nova, mude o número abaixo.
const VERSAO = 'vtr7gb-1.1.0';
const ARQUIVOS = [
  'motorista.html', 'index.html', 'config.js', 'manifest.webmanifest',
  'css/app.css', 'js/comum.js', 'js/motorista.js', 'js/fotos.js', 'js/fila.js',
  'vendor/supabase.js', 'icones/icone-192.png', 'icones/icone-512.png'
];

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', ev => {
  ev.waitUntil(
    caches.keys()
      .then(chaves => Promise.all(chaves.filter(k => k !== VERSAO).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Rede primeiro (pega sempre a versão nova); sem rede, usa a cópia guardada.
// Chamadas ao Supabase (outro endereço) nunca passam por aqui.
self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  ev.respondWith(
    fetch(req)
      .then(resp => {
        if (resp.ok && resp.type === 'basic') {
          const copia = resp.clone();
          caches.open(VERSAO).then(c => c.put(req, copia));
        }
        return resp;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || Response.error()))
  );
});

// Service worker dell'app installata. Prima la rete, sempre: i bandi cambiano
// ogni giorno e una copia vecchia mostrata come nuova farebbe danni. La cache
// serve solo quando la rete manca, per aprire l'app con l'ultimo stato visto.
const CACHE = 'bandi-monitor-v2';
const BASE = ['./', 'style.css', 'app.js', 'inter.woff2', 'icon.svg', 'manifest.webmanifest',
    'data/bandi.json', 'data/valutazioni.json', 'data/valutazioni-auto.json'];

self.addEventListener('install', e => {
    self.skipWaiting();
    // Così l'app si apre senza rete già dalla seconda volta. Un file che non
    // arriva non deve impedire l'installazione degli altri.
    e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(BASE.map(f => c.add(new Request(f, { cache: 'no-cache' }))))));
});

self.addEventListener('activate', e => e.waitUntil(
    caches.keys()
        .then(nomi => Promise.all(nomi.filter(n => n !== CACHE).map(n => caches.delete(n))))
        .then(() => self.clients.claim())
));

self.addEventListener('fetch', e => {
    const req = e.request;
    if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

    // `?v=Date.now()` dei dati cambia a ogni visita, e `#bando=…` a ogni link:
    // la chiave di cache è senza l'uno e senza l'altro
    const chiave = req.url.split(/[?#]/)[0];
    // no-cache: il browser ricontrolla sempre col server (un 304 costa poco);
    // senza, dopo un aggiornamento poteva tenere l'app.js vecchio con l'HTML nuovo
    e.respondWith(
        // req.url e non req: una richiesta di navigazione non accetta opzioni nuove
        fetch(req.url, { cache: 'no-cache' })
            .then(risposta => {
                if (risposta.ok) {
                    const copia = risposta.clone();
                    e.waitUntil(caches.open(CACHE).then(c => c.put(chiave, copia)));
                }
                return risposta;
            })
            .catch(() => caches.match(chiave).then(r => r || Response.error()))
    );
});

// Service worker dell'app installata. Prima la rete, sempre: i bandi cambiano
// ogni giorno e una copia vecchia mostrata come nuova farebbe danni. La cache
// serve solo quando la rete manca, per aprire l'app con l'ultimo stato visto.
const CACHE = 'bandi-monitor-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
    const req = e.request;
    if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

    // `?v=Date.now()` dei dati cambia a ogni visita: la chiave di cache è senza query
    const chiave = req.url.split('?')[0];
    // no-cache: il browser ricontrolla sempre col server (un 304 costa poco);
    // senza, dopo un aggiornamento poteva tenere l'app.js vecchio con l'HTML nuovo
    e.respondWith(
        // req.url e non req: una richiesta di navigazione non accetta opzioni nuove
        fetch(req.url, { cache: 'no-cache' })
            .then(risposta => {
                if (risposta.ok) {
                    const copia = risposta.clone();
                    caches.open(CACHE).then(c => c.put(chiave, copia));
                }
                return risposta;
            })
            .catch(() => caches.match(chiave).then(r => r || Response.error()))
    );
});

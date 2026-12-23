/* ============================================
   BANDI MONITOR – APP.JS
   Legge i dati già lavorati dal monitor e li mostra per schermate.
   ============================================

   I dati arrivano da data/bandi.json, generato ogni giorno da
   server/monitor.js e pubblicato insieme al sito. È un file piccolo servito
   dalla stessa origine della pagina.

   Prima questa pagina interrogava in diretta l'API della Regione Calabria:
   mezzo megabyte di JSON che da telefono, o dentro la webview di Gmail,
   spesso non arrivava mai – e il sito restava a girare a vuoto. In più i
   campi con scadenza e stato lì dentro sono vuoti, quindi le scadenze non si
   vedevano comunque. Quella chiamata resta solo come rete di sicurezza,
   se il file dei dati manca.
*/

// === Configuration ===
const CONFIG = {
    dataUrl: 'data/bandi.json',

    // Rete di sicurezza: usata solo se data/bandi.json non è disponibile
    fallback: {
        calabriaAPI: 'https://calabriaeuropa.regione.calabria.it/wp-json/wp/v2/bando',
        perPage: 50,
        timeoutMs: 12000
    },

    dataTimeoutMs: 8000,

    // Oltre questi giorni senza che nulla cambi, avvisa. Non è più "ogni
    // quanto gira il controllo" (gira ogni giorno) ma "da quanto i bandi
    // sono fermi": il sito viene ripubblicato solo quando cambia qualcosa,
    // quindi una settimana tranquilla è normale.
    staleAfterDays: 8,

    newThresholdDays: 7,

    // Le stesse soglie del monitor (CONFIG.deadlineAlerts): il conto alla
    // rovescia si calcola qui, non arriva più dentro bandi.json
    deadlineAlerts: {
        urgent: 7,   // scade entro una settimana
        soon: 15,    // scade entro due settimane
        plan: 30     // scade entro un mese
    },

    // Etichette dei livelli. L'ordine è quello in cui compaiono i conteggi.
    ambiti: [
        { key: 'europeo', label: 'Europei' },
        { key: 'nazionale', label: 'Nazionali' },
        { key: 'regionale', label: 'Regionali' },
        { key: 'locale', label: 'Locali' }
    ],

    // Da soli o con partner. Le chiavi sono quelle scritte dal monitor
    // (server/monitor.js, modalitaPartecipazione): non vanno rinominate.
    // L'ordine è quello delle sezioni: prima quello che puoi fare subito.
    partecipazione: [
        {
            key: 'singola', label: 'Da soli',
            spiega: 'si presenta come impresa singola, nessun partner obbligatorio'
        },
        {
            key: 'partenariato', label: 'Con partner',
            spiega: 'serve un consorzio o almeno un partner'
        },
        {
            key: 'daVerificare', label: 'Da verificare',
            spiega: 'dal titolo non si capisce: va letto l’avviso'
        }
    ],

    // Usate solo dalla rete di sicurezza, quando i dati veri non ci sono
    relevanceKeywords: {
        high: [
            'economia circolare', 'circular economy', 'riciclo', 'riciclaggio',
            'riuso', 'riutilizzo', 'rifiuti', 'waste', 'raccolta differenziata',
            'gestione rifiuti', 'waste management', 'compostaggio', 'biomassa',
            'pannolini', 'materiali riciclati', 'upcycling', 'downcycling',
            'end of waste', 'materie prime seconde', 'simbiosi industriale',
            'life cycle', 'ciclo di vita', 'ecodesign', 'eco-design',
            'plastic free', 'zero waste', 'circular', 'circolare'
        ],
        medium: [
            'ambiente', 'ambientale', 'environment', 'sostenibilit', 'sustainable',
            'sustainability', 'green', 'ecolog', 'innovazione', 'innovation',
            'ricerca e sviluppo', 'r&s', 'r&d', 'research', 'pmi', 'sme',
            'piccole e medie imprese', 'startup', 'start-up', 'start up',
            'impresa', 'imprese', 'enterprise', 'sviluppo impresa',
            'transizione ecologica', 'green deal', 'energia', 'energy',
            'rinnovabil', 'renewable', 'efficienza energetica', 'carbon',
            'emissioni', 'emission', 'clima', 'climate', 'biodiversit',
            'tutela ambientale', 'inquinamento', 'pollution', 'bonifica',
            'calabria', 'mezzogiorno', 'sud italia', 'meridione',
            'giovani', 'youth', 'donne', 'women', 'imprenditoria',
            'digitalizzazione', 'digital', 'industria 4.0', 'tecnolog'
        ],
        low: [
            'finanziamento', 'funding', 'contributo', 'grant', 'bando',
            'agevolazione', 'incentivo', 'credito', 'investiment',
            'formazione', 'training', 'competenze', 'skills',
            'occupazione', 'lavoro', 'employment', 'assunzion',
            'territorio', 'sviluppo locale', 'coesione', 'cohesion',
            'cooperazione', 'cooperation', 'partenariato', 'partnership',
            'universit', 'ricerca', 'laborator'
        ]
    },
    relevanceThreshold: 3
};

const DEFAULT_SETTINGS = {
    emailIntervalDays: 7,
    notifyNewImmediately: true,
    expiringAlertDays: 30,
    monthlyReport: true
};

// === State ===
const state = {
    bandi: [],
    meta: {},
    settings: { ...DEFAULT_SETTINGS },
    // id del menu -> valore scelto; chi manca vale 'all'
    filtri: {},
    activeView: 'cruscotto',
    searchQuery: '',
    modalitaRipiego: false,
    tutteLeScadenze: false,
    // Quando sei entrato l'ultima volta (dal browser) e quando sono arrivati i dati
    ultimaVisita: null,
    caricatoAlle: 0,
    // La priorità è scelta sezione per sezione: chiave della sezione ->
    // 'all' | 'A' | 'B' | 'C'. "Dei bandi da soli fammi vedere solo gli A"
    // è una domanda diversa da quella che ci si fa sull'archivio.
    prioritaSezione: {}
};

// === DOM ===
const el = id => document.getElementById(id);

// Le griglie da riempire: chiave del gruppo → elementi della pagina
const SEZIONI = [
    { key: 'nuovi', grid: 'gridNuovi', count: 'countNuovi', empty: 'emptyNuovi', prio: 'prioNuovi' },
    { key: 'solo', grid: 'gridSolo', count: 'countSolo', empty: 'emptySolo', prio: 'prioSolo' },
    { key: 'partner', grid: 'gridPartner', count: 'countPartner', empty: 'emptyPartner', prio: 'prioPartner' },
    { key: 'daVerificare', grid: 'gridDaVerificare', count: 'countDaVerificare', empty: 'emptyDaVerificare', prio: 'prioDaVerificare' },
    { key: 'rete', grid: 'gridRete', count: 'countRete', empty: 'emptyRete', prio: 'prioRete' },
    { key: 'tutti', grid: 'gridTutti', count: 'countTutti', empty: 'emptyTutti', prio: 'prioTutti' },
    { key: 'archivio', grid: 'gridArchivio', count: 'countArchivio', empty: 'emptyArchivio', prio: 'prioArchivio' }
];

// Le schermate: il nome è anche l'indirizzo (#nuovi, #rete…)
const VISTE = {
    cruscotto: 'viewCruscotto',
    nuovi: 'viewNuovi',
    panoramica: 'viewPanoramica',
    rete: 'viewRete',
    tutti: 'viewTutti',
    archivio: 'viewArchivio'
};

// I programmi di finanziamento riconosciuti dall'id del bando. Servono a
// filtrare: "fammi vedere solo i Cluster 6" è la domanda che ci si fa davanti
// a trenta bandi europei tutti uguali nel titolo.
// Ripiego per i bandi salvati prima che il monitor scrivesse il campo
// `programma`. Da settembre 2026 il programma lo decide la fonte
// (server/fonti.js) e arriva già dentro bandi.json: questa tabella non va più
// allungata quando si aggiunge una fonte.
const PROGRAMMI = [
    { key: 'cl6', label: 'Horizon CL6', re: /^eu-HORIZON-CL6/i },
    { key: 'cl4', label: 'Horizon CL4', re: /^eu-HORIZON-CL4/i },
    { key: 'missioni', label: 'Missioni e NEB', re: /^eu-HORIZON-MISS/i },
    { key: 'cbe', label: 'CBE JU', re: /^eu-HORIZON-JU-CBE/i },
    { key: 'life', label: 'LIFE', re: /^eu-LIFE/i },
    { key: 'altri-eu', label: 'Altri europei', re: /^eu-/i },
    { key: 'calabria', label: 'Calabria', re: /^calabria|^rcal|^fincalabra/i },
    { key: 'nazionali', label: 'Nazionali', re: /^mimit/i },
    { key: 'een', label: 'EEN', re: /^een-/i }
];

/**
 * Da soli o con partner.
 *
 * L'ordine è lo stesso del monitor: prima il verdetto dato a mano (che arriva
 * da valutazioni.json o dall'analisi di Claude e viaggia anche da solo, senza
 * aspettare che il monitor rigeneri bandi.json), poi il campo scritto dal
 * monitor. Il ripiego finale serve per il bandi.json pubblicato prima di
 * questa modifica: senza, le tre sezioni resterebbero vuote fino al primo
 * controllo notturno.
 */
function partecipazioneDi(bando) {
    const chiavi = CONFIG.partecipazione.map(p => p.key);
    if (chiavi.includes(bando.valutazione?.partecipazione)) return bando.valutazione.partecipazione;
    if (chiavi.includes(bando.partecipazione)) return bando.partecipazione;
    // Stesso ripiego del monitor: sul portale europeo il consorzio è la regola.
    if ((bando.id || '').startsWith('eu-')) return 'partenariato';
    return 'daVerificare';
}

/**
 * La fascia A/B/C, quando qualcuno l'ha assegnata (a mano in valutazioni.json
 * o dall'analisi automatica). Chi non ce l'ha compare solo sotto "Tutte".
 */
function prioritaDi(bando) {
    const p = bando.valutazione?.priorita;
    return PRIORITA[p] ? p : null;
}

/** La riga che spiega cosa serve, quando qualcuno l'ha scritta. */
function partnerRichiestiDi(bando) {
    return bando.valutazione?.partner || bando.partnerRichiesti || null;
}

/** Il programma di un bando: quello scritto dal monitor, o il ripiego sull'id. */
function programmaDi(bando) {
    if (bando.programma) return bando.programma;
    const trovato = PROGRAMMI.find(p => p.re.test(bando.id || ''));
    return trovato ? trovato.label : null;
}

// === Avvio ===
document.addEventListener('DOMContentLoaded', () => {
    initEventListeners();
    loadBandi();
});

// Dopo quanto, tornando sull'app, vale la pena riscaricare i dati
const RICARICA_DOPO_MS = 15 * 60 * 1000;

// === Eventi ===
function initEventListeners() {
    el('searchInput').addEventListener('input', debounce(e => {
        state.searchQuery = e.target.value.toLowerCase().trim();
        render();
        // Dal cruscotto i risultati finirebbero sotto i numeri: si va all'elenco
        if (state.searchQuery && state.activeView === 'cruscotto') location.hash = 'tutti';
    }, 250));

    el('retryButton').addEventListener('click', () => loadBandi());

    // Le schermate sono link (#nuovi): qui serve solo tornare in cima
    // quando si tocca quella in cui si è già
    el('viewTabs').addEventListener('click', e => {
        if (e.target.closest('[aria-current]')) window.scrollTo({ top: 0 });
    });
    window.addEventListener('hashchange', naviga);

    document.addEventListener('click', e => {
        // Un bando si apre dall'indirizzo #bando=<id>, segnando che ci siamo
        // arrivati da dentro: così "chiudi" può tornare indietro davvero
        const link = e.target.closest('a[href^="#bando="]');
        if (link && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
            e.preventDefault();
            el('novitaModal').close();
            history.pushState({ interno: true }, '', link.getAttribute('href'));
            naviga();
            return;
        }

        const scorri = e.target.closest('[data-scorri]');
        if (scorri) el(scorri.dataset.scorri).scrollIntoView({ block: 'start', behavior: movimento() });

        if (e.target.closest('[data-azzera]')) azzeraFiltri();

        // La X, o un tocco fuori dalla finestra
        const finestra = e.target.closest('dialog');
        if (finestra && (e.target === finestra || e.target.closest('[data-chiudi]'))) finestra.close();
    });

    // Chiusa con la X, con Esc o con il tasto Indietro: l'indirizzo segue
    el('bandoModal').addEventListener('close', () => {
        if (!location.hash.startsWith('#bando=')) return;
        if (history.state?.interno) history.back();
        else history.replaceState(null, '', `#${state.activeView}`);
    });

    el('fabSettings').addEventListener('click', () => el('settingsModal').showModal());

    el('scadenzarioTutte').addEventListener('click', () => {
        state.tutteLeScadenze = !state.tutteLeScadenze;
        render();
        if (!state.tutteLeScadenze) el('cruscotto-scadenze').scrollIntoView({ block: 'start' });
    });

    // Priorità: i bottoni sono ricostruiti a ogni render, quindi l'ascolto
    // sta sul contenitore, non sui singoli bottoni.
    el('sections').addEventListener('click', e => {
        const btn = e.target.closest('.prio-btn');
        const sezione = btn && SEZIONI.find(s => s.prio === btn.parentElement.id);
        if (!sezione) return;
        state.prioritaSezione[sezione.key] = btn.dataset.priorita;
        render();
        document.querySelector(`#${sezione.prio} [aria-pressed="true"]`)?.focus({ preventScroll: true });
    });

    FILTRI.forEach(({ id }) => el(id).addEventListener('change', e => {
        state.filtri[id] = e.target.value;
        render();
    }));
    el('filtriToggle').addEventListener('click', () => {
        const chiuso = el('filtriPannello').hidden;
        el('filtriPannello').hidden = !chiuso;
        el('filtriToggle').setAttribute('aria-expanded', String(chiuso));
    });

    // L'app installata resta viva in memoria per giorni: riaprendola si
    // vedevano i bandi dell'ultima volta. Al rientro si riscarica.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && Date.now() - state.caricatoAlle > RICARICA_DOPO_MS) {
            loadBandi({ inSilenzio: state.bandi.length > 0 });
        }
    });
    window.addEventListener('online', () => { if (!el('errorState').hidden) loadBandi(); });
}

function movimento() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

// === Navigazione ===
/**
 * Porta la pagina dove dice l'indirizzo: una schermata (#nuovi) o la scheda
 * di un bando (#bando=<id>, usato anche dai messaggi Telegram). Passando
 * sempre da qui il tasto Indietro del telefono fa la cosa giusta.
 * Ritorna true se ha aperto una scheda.
 */
function naviga() {
    const dove = location.hash.slice(1);
    const finestra = el('bandoModal');

    if (dove.startsWith('bando=')) {
        let id = dove.slice(6);
        try { id = decodeURIComponent(id); } catch (e) { /* indirizzo scritto male: si cerca così com'è */ }
        const bando = state.bandi.find(b => b.id === id);
        if (bando) {
            mostraDettaglio(bando);
            return true;
        }
        if (state.bandi.length) avviso('Quel bando non è più fra quelli seguiti: può essere stato scartato o unito a un altro.');
        history.replaceState(null, '', `#${state.activeView}`);
    }

    if (finestra.open) finestra.close();
    mostraVista(dove);
    return false;
}

/** Mostra una sola schermata alla volta, dall'inizio. */
function mostraVista(nome) {
    const vista = VISTE[nome] ? nome : 'cruscotto';
    const cambiata = vista !== state.activeView;
    state.activeView = vista;

    Object.entries(VISTE).forEach(([chiave, id]) => { el(id).hidden = chiave !== vista; });

    // Sul telefono l'archivio non ha una voce sua: sta dentro "Tutti"
    const archivioNascosto = vista === 'archivio' && window.matchMedia('(max-width: 899px)').matches;
    el('viewTabs').querySelectorAll('[data-view]').forEach(voce => {
        const attiva = voce.dataset.view === (archivioNascosto ? 'tutti' : vista);
        if (attiva) voce.setAttribute('aria-current', 'page');
        else voce.removeAttribute('aria-current');
    });

    if (cambiata) window.scrollTo(0, 0);
}

// === Caricamento dati ===
/** Con `inSilenzio` si aggiorna sotto quello che c'è già, e se va male resta com'era. */
async function loadBandi({ inSilenzio = false } = {}) {
    if (!inSilenzio) mostraCaricamento();
    state.caricatoAlle = Date.now();

    // Le valutazioni viaggiano anche da sole: così un verdetto nuovo compare
    // al primo deploy, senza aspettare che il monitor notturno rigeneri
    // bandi.json. Due file: quelle fatte a mano e quelle dell'analisi
    // automatica (Claude); le manuali vincono. Se un file manca non è un errore.
    const valutazioniPromise = Promise.all([
        fetchJSON(`data/valutazioni.json?v=${Date.now()}`, CONFIG.dataTimeoutMs).catch(() => null),
        fetchJSON(`data/valutazioni-auto.json?v=${Date.now()}`, CONFIG.dataTimeoutMs).catch(() => null)
    ]).then(([manuali, auto]) => {
        const unite = {};
        Object.entries(auto || {}).forEach(([id, v]) => {
            if (!id.startsWith('_') && v && typeof v === 'object') unite[id] = { ...v, automatica: true };
        });
        Object.entries(manuali || {}).forEach(([id, v]) => {
            // automatica: false esplicito, perché il bando in bandi.json può
            // portarsi dietro l'etichetta dell'analisi automatica di prima
            if (!id.startsWith('_') && v && typeof v === 'object') unite[id] = { ...v, automatica: false };
        });
        return unite;
    });

    try {
        const dati = await fetchJSON(`${CONFIG.dataUrl}?v=${Date.now()}`, CONFIG.dataTimeoutMs);

        if (!dati || !Array.isArray(dati.bandi)) throw new Error('Il file dei dati non ha il formato atteso.');

        // Prima si aspetta tutto, poi si sostituisce: nel mezzo qualcuno può toccare lo schermo
        const valutazioni = await valutazioniPromise;
        state.ultimaVisita = segnaVisita();
        state.bandi = dati.bandi;
        state.meta = dati;
        state.settings = { ...DEFAULT_SETTINGS, ...(dati.settings || {}) };
        state.modalitaRipiego = false;

        normalizzaBandi();
        applicaValutazioniLocali(valutazioni);
        mostraContenuti();
        return;
    } catch (errorePrincipale) {
        if (inSilenzio) return;
        console.warn('Dati locali non disponibili, provo la fonte in diretta:', errorePrincipale);
        el('loadingSubtext').textContent = 'Provo a collegarmi direttamente a Calabria Europa…';

        // Rete di sicurezza: dati grezzi dalla fonte, senza scadenze né stato
        try {
            state.bandi = await caricaDaFonteInDiretta();
            state.meta = { generatedAt: new Date().toISOString(), ripiego: true };
            state.modalitaRipiego = true;
            normalizzaBandi();
            applicaValutazioniLocali(await valutazioniPromise);
            mostraContenuti();
        } catch (erroreRipiego) {
            mostraErrore(errorePrincipale, erroreRipiego);
        }
    }
}

/**
 * Scadenza, urgenza ed etichetta "nuovo" calcolate qui, alla lettura.
 *
 * Prima arrivavano già pronte dentro bandi.json, ma erano l'unica cosa che
 * cambiava tutti i giorni: il file risultava sempre diverso e il sito veniva
 * ricostruito ogni notte per niente. Calcolandole nel browser il conto alla
 * rovescia è giusto anche se l'ultima pubblicazione è di una settimana fa.
 *
 * Le regole sono quelle del monitor (`getDeadlineStatus`, `isStillActive`).
 */
function normalizzaBandi() {
    state.bandi.forEach(b => {
        b.deadlineStatus = calcolaScadenza(b);
        b.isNew = eRecente(b.date) || eRecente(b.segnalatoIl) ||
            Boolean(state.ultimaVisita && b.segnalatoIl && new Date(b.segnalatoIl) > state.ultimaVisita);

        // Se nel frattempo il termine è passato, il bando va in archivio
        // anche se il file lo dava ancora aperto
        if (b.attivo !== false && ['expired', 'closed'].includes(b.deadlineStatus.level)) {
            b.attivo = false;
        }
    });
}

function calcolaScadenza(bando) {
    const giorni = giorniAllaScadenza(bando.deadline);

    // Lo stato dichiarato dalla fonte vince su qualunque data: a sportello
    // chiuso non si presentano più domande, scadenza o meno
    if (bando.isOpen === false) {
        return {
            level: 'closed', days: null,
            label: bando.statoLabel || 'Chiuso'
        };
    }

    if (giorni === null) {
        return bando.aSportello
            ? { level: 'sportello', days: null, label: 'A sportello' }
            : { level: 'unknown', days: null, label: 'Senza data' };
    }

    if (giorni < 0) {
        return { level: 'expired', days: giorni, label: 'Scaduto' };
    }

    const etichetta = giorni === 0 ? 'Scade oggi' : giorni === 1 ? 'Scade domani' : `Scade tra ${giorni} giorni`;
    const { urgent, soon, plan } = CONFIG.deadlineAlerts;

    if (giorni <= urgent) return { level: 'urgent', days: giorni, label: etichetta };
    if (giorni <= soon)   return { level: 'soon',   days: giorni, label: etichetta };
    if (giorni <= plan)   return { level: 'plan',   days: giorni, label: etichetta };

    return { level: 'open', days: giorni, label: etichetta };
}

/** Giorni interi che mancano alla data (negativi se già passata). */
function giorniAllaScadenza(valore) {
    if (!valore) return null;
    const data = new Date(valore);
    if (isNaN(data.getTime())) return null;

    const oggi = new Date();
    oggi.setHours(0, 0, 0, 0);
    const scadenza = new Date(data);
    scadenza.setHours(0, 0, 0, 0);

    return Math.round((scadenza - oggi) / 86400000);
}

function eRecente(valore) {
    if (!valore) return false;
    const giorni = giorniDa(valore);
    return giorni >= 0 && giorni <= CONFIG.newThresholdDays;
}

/**
 * Sovrappone ai bandi le valutazioni fatte a mano lette da
 * data/valutazioni.json, con la stessa logica del monitor: il verdetto
 * dell'utente vince sempre; 'forse' lascia la classe che c'era.
 */
function applicaValutazioniLocali(valutazioni) {
    if (!valutazioni || typeof valutazioni !== 'object') return;

    const classePerVerdetto = { si: 'nostro', rete: 'rete', no: 'fuori' };

    state.bandi.forEach(b => {
        const v = valutazioni[b.id];
        if (!v || typeof v !== 'object' || String(b.id).startsWith('_')) return;
        if (!['si', 'rete', 'no', 'forse'].includes(v.verdetto)) return;

        b.valutazione = { ...(b.valutazione || {}), ...v };
        b.classe = classePerVerdetto[v.verdetto] || b.classe || 'nostro';
        b.ruolo = v.ruolo || b.ruolo || null;
        b.decisoDaTe = v.automatica !== true;
        // Alcune schede regionali restano online anni dopo la chiusura e il
        // monitor le crede aperte: 'chiuso' scritto a mano le manda in archivio
        if (v.chiuso === true) b.attivo = false;
    });

    // I bandi bocciati a mano non devono restare in mezzo agli altri
    state.bandi = state.bandi.filter(b => b.classe !== 'fuori' || b.attivo === false);
}

function mostraCaricamento() {
    el('loadingState').hidden = false;
    el('errorState').hidden = true;
    el('sections').hidden = true;
}

function mostraContenuti() {
    const primaVolta = el('sections').hidden;
    el('loadingState').hidden = true;
    el('errorState').hidden = true;
    el('sections').hidden = false;

    costruisciFiltri();
    aggiornaImpostazioniUI();
    render();

    const quando = state.meta.generatedAt ? new Date(state.meta.generatedAt) : new Date();
    el('lastUpdate').textContent = formatDateTime(quando);

    const giorni = giorniDa(quando);
    if (state.modalitaRipiego) {
        avviso('Dati letti in diretta dal sito della Regione: scadenze e stato non sono disponibili.');
    } else if (giorni > CONFIG.staleAfterDays) {
        avviso(`Nessun cambiamento nei bandi da ${giorni} giorni. Le scadenze qui sotto restano aggiornate, ` +
            `ma se ti sembra troppo tempo controlla che il controllo automatico giri ancora.`);
    } else {
        el('avviso')?.remove();
    }

    // Chi arriva dal link "Dettagli sul sito" di Telegram vede subito la
    // scheda di quel bando, al posto del popup delle novità
    const schedaAperta = primaVolta ? naviga() : el('bandoModal').open;
    if (!schedaAperta && !state.modalitaRipiego) mostraNovita();
}

function mostraErrore(errorePrincipale, erroreRipiego) {
    el('loadingState').hidden = true;
    el('sections').hidden = true;
    el('errorState').hidden = false;

    el('errorMessage').textContent = navigator.onLine
        ? 'I dati non sono raggiungibili in questo momento. Riprova tra poco.'
        : 'Sembra che il telefono sia offline. Controlla la connessione e riprova.';

    el('errorDetail').textContent = `Dettaglio tecnico: ${errorePrincipale.message}` +
        (erroreRipiego ? `; ${erroreRipiego.message}` : '');
}

/** Fetch con timeout: senza, su rete lenta la pagina resterebbe a girare a vuoto. */
async function fetchJSON(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
        if (!res.ok) throw new Error(`risposta ${res.status}`);
        return await res.json();
    } catch (e) {
        if (e.name === 'AbortError') throw new Error(`tempo scaduto dopo ${Math.round(timeoutMs / 1000)} secondi`);
        throw e;
    } finally {
        clearTimeout(timer);
    }
}

function avviso(testo) {
    let riquadro = el('avviso');
    if (!riquadro) {
        riquadro = document.createElement('p');
        riquadro.id = 'avviso';
        riquadro.className = 'avviso';
        riquadro.setAttribute('role', 'status');
        el('viewCruscotto').before(riquadro);
    }
    riquadro.textContent = testo;
}

// === Rete di sicurezza: fonte in diretta ===
// Usata solo quando data/bandi.json non è disponibile. Produce bandi nella
// stessa forma, ma senza scadenza né stato: quelle informazioni non stanno
// nell'API, si leggono solo dalle pagine dei bandi (lo fa il monitor).
async function caricaDaFonteInDiretta() {
    const url = `${CONFIG.fallback.calabriaAPI}?per_page=${CONFIG.fallback.perPage}` +
        `&orderby=date&order=desc&_fields=id,title,link,date,modified,slug`;

    const grezzi = await fetchJSON(url, CONFIG.fallback.timeoutMs);

    return grezzi
        .map(raw => {
            const title = decodeHTML(raw.title?.rendered || '');
            const punteggio = calcolaRilevanza(`${title} ${raw.slug || ''}`.toLowerCase());

            return {
                id: `calabria-${raw.id}`,
                title,
                link: raw.link,
                source: 'Calabria Europa',
                sourceUrl: 'https://calabriaeuropa.regione.calabria.it/bandi/',
                date: raw.date,
                deadline: null,
                aSportello: false,
                statoLabel: null,
                isOpen: null,
                relevanceScore: punteggio.score,
                relevanceKeywords: punteggio.keywords.slice(0, 6)
                // isNew e deadlineStatus li mette normalizzaBandi()
            };
        })
        .filter(b => b.relevanceScore >= CONFIG.relevanceThreshold);
}

function calcolaRilevanza(text) {
    let score = 0;
    const keywords = [];
    const pesi = [['high', 3], ['medium', 2], ['low', 1]];

    pesi.forEach(([livello, punti]) => {
        CONFIG.relevanceKeywords[livello].forEach(kw => {
            if (text.includes(kw.toLowerCase())) {
                score += punti;
                keywords.push(kw);
            }
        });
    });

    return { score, keywords };
}

// === Filtri ===
// Quattro menu a tendina: sul telefono si apre il selettore del sistema, che
// con ventuno fonti si usa meglio di ventuno bottoni da far scorrere di lato.
const FILTRI = [
    { id: 'filtroModo', tutti: 'Tutti i modi', valore: partecipazioneDi, opzioni: CONFIG.partecipazione },
    { id: 'filtroLivello', tutti: 'Tutti i livelli', valore: b => b.ambito, opzioni: CONFIG.ambiti },
    { id: 'filtroFonte', tutti: 'Tutte le fonti', valore: b => b.source },
    { id: 'filtroProgramma', tutti: 'Tutti i programmi', valore: programmaDi }
];

/**
 * Le voci vengono dai bandi che ci sono davvero, con accanto quanti sono
 * aperti: se una fonte o un livello è a zero per settimane, si vede.
 */
function costruisciFiltri() {
    const attivi = state.bandi.filter(b => b.attivo !== false);

    FILTRI.forEach(({ id, tutti, valore, opzioni }) => {
        const presenti = new Set(state.bandi.map(valore).filter(Boolean));
        const voci = opzioni
            ? opzioni.filter(o => presenti.has(o.key))
            : [...presenti].sort((a, b) => a.localeCompare(b, 'it')).map(nome => ({ key: nome, label: nome }));

        // Dopo un aggiornamento dei dati la scelta resta, se esiste ancora
        if (!presenti.has(state.filtri[id])) state.filtri[id] = 'all';

        const menu = el(id);
        menu.innerHTML = `<option value="all">${tutti} (${attivi.length})</option>` + voci.map(v =>
            `<option value="${escapeAttr(v.key)}">${escapeHTML(v.label)} (${attivi.filter(b => valore(b) === v.key).length})</option>`).join('');
        menu.value = state.filtri[id];
        menu.parentElement.hidden = voci.length < 2;
    });
}

/** Quanti filtri sono accesi: è il numero sul bottone "Filtri". */
function filtriAttivi() {
    // Anche le priorità scelte dentro le sezioni contano: se no "Azzera"
    // sparisce proprio quando servirebbe.
    return FILTRI.filter(f => (state.filtri[f.id] || 'all') !== 'all').length +
        (state.searchQuery ? 1 : 0) +
        SEZIONI.filter(s => (state.prioritaSezione[s.key] || 'all') !== 'all').length;
}

function azzeraFiltri() {
    FILTRI.forEach(f => {
        state.filtri[f.id] = 'all';
        el(f.id).value = 'all';
    });
    state.prioritaSezione = {};
    state.searchQuery = '';
    el('searchInput').value = '';
    render();
}

/**
 * I bottoni della priorità di una sezione, costruiti sui bandi che la
 * sezione contiene davvero: con una sola fascia presente il selettore non
 * sceglie niente e resta nascosto.
 */
function costruisciFiltriPriorita(key, prioId, lista) {
    const contenitore = el(prioId);
    const presenti = Object.keys(PRIORITA).filter(p => lista.some(b => prioritaDi(b) === p));

    contenitore.hidden = presenti.length < 2;
    if (contenitore.hidden) {
        // Senza bottoni non si potrebbe più togliere un filtro rimasto acceso
        // da prima (per esempio dopo una ricerca che lascia due soli bandi).
        state.prioritaSezione[key] = 'all';
        contenitore.innerHTML = '';
        return;
    }

    const scelta = state.prioritaSezione[key] || 'all';
    const bottone = (valore, testo, numero) =>
        `<button type="button" class="prio-btn" aria-pressed="${scelta === valore}" data-priorita="${valore}">${testo}<span>${numero}</span></button>`;

    contenitore.innerHTML = bottone('all', 'Tutte', lista.length) +
        presenti.map(p => bottone(p, `Priorità ${p}`, lista.filter(b => prioritaDi(b) === p).length)).join('');
}

function bandiFiltrati() {
    return state.bandi.filter(b => {
        if (FILTRI.some(f => state.filtri[f.id] !== 'all' && f.valore(b) !== state.filtri[f.id])) return false;

        if (state.searchQuery) {
            // Si cerca anche nei motivi e nella tua nota: "comuni", "CAM" o
            // "living lab" sono il modo naturale di cercare un bando qui dentro
            const testo = [
                b.title, b.source, b.ruolo,
                (b.motivi || []).join(' '),
                (b.relevanceKeywords || []).join(' '),
                b.valutazione?.nota || ''
            ].join(' ').toLowerCase();
            if (!testo.includes(state.searchQuery)) return false;
        }

        return true;
    });
}

// === Rendering ===
/** Quando un bando è arrivato da noi (o, se non si sa, quando è uscito). */
function arrivatoIl(b) {
    return new Date(b.segnalatoIl || b.date || 0).getTime();
}

function render() {
    const bandi = bandiFiltrati();
    const sogliaScadenza = state.settings.expiringAlertDays;

    // I bandi senza il campo `attivo` vengono da dati vecchi o dal ripiego:
    // in quel caso sono tutti da considerarsi aperti.
    const attivi = bandi.filter(b => b.attivo !== false);

    // I bandi senza classe vengono da dati vecchi o dal ripiego: valgono come
    // nostri, così un aggiornamento a metà non svuota la schermata principale.
    const nostri = attivi.filter(b => (b.classe || 'nostro') === 'nostro');

    // La divisione che conta: un aiuto alle imprese si presenta in due
    // settimane, un consorzio Horizon richiede mesi di ricerca partner.
    // Mescolarli nella stessa lista faceva sembrare tutto ugualmente vicino.
    const conModalita = key => nostri.filter(b => partecipazioneDi(b) === key);

    // I nuovi sono di tutti: per noi e da intermediare. Prima si contavano
    // tutti ma si elencavano solo i nostri, e il numero non portava a niente.
    const perArrivo = [...attivi].sort((a, b) => arrivatoIl(b) - arrivatoIl(a));

    const gruppi = {
        nuovi: perArrivo.filter(b => b.isNew),
        solo: conModalita('singola'),
        partner: conModalita('partenariato'),
        daVerificare: conModalita('daVerificare'),
        rete: attivi.filter(b => b.classe === 'rete'),
        tutti: attivi,
        archivio: bandi.filter(b => b.attivo === false)
    };

    const filtrato = filtriAttivi() > 0;

    SEZIONI.forEach(({ key, grid, count, empty, prio }) => {
        const lista = gruppi[key];

        // Prima i bottoni (che possono spegnere una scelta rimasta senza
        // bandi), poi la lista che ne esce.
        costruisciFiltriPriorita(key, prio, lista);
        const scelta = state.prioritaSezione[key] || 'all';
        const visibili = scelta === 'all' ? lista : lista.filter(b => prioritaDi(b) === scelta);

        // Con la priorità accesa il numero accanto al titolo direbbe una
        // bugia: si mostra "visti su totali".
        el(count).textContent = scelta === 'all' ? lista.length : `${visibili.length} su ${lista.length}`;
        el(grid).innerHTML = visibili.map(b => cardBando(b, key === 'archivio')).join('');
        el(grid).hidden = visibili.length === 0;
        mostraVuoto(el(empty), visibili.length === 0, filtrato);
    });

    const recenti = perArrivo.filter(b => !b.isNew).slice(0, 5);
    el('listaRecenti').innerHTML = recenti.map(b => rigaBando(b, { arrivo: true })).join('');
    el('sezione-recenti').hidden = recenti.length === 0;

    // I numeri in alto contano tutti i bandi attivi, da intermediare compresi
    el('statAttivi').textContent = attivi.length;
    el('statNuovi').textContent = gruppi.nuovi.length;
    el('statScadenza').textContent = attivi.filter(b => inScadenzaEntro(b, sogliaScadenza)).length;
    renderCruscotto(attivi, gruppi.nuovi, perArrivo, filtrato);

    el('tabCountNuovi').textContent = gruppi.nuovi.length;
    el('tabCountNuovi').hidden = gruppi.nuovi.length === 0;
    el('tabCountNostri').textContent = nostri.length;
    el('tabCountRete').textContent = gruppi.rete.length;
    el('tabCountTutti').textContent = attivi.length;
    el('tabCountArchivio').textContent = gruppi.archivio.length;

    // Quanti ne ha scartati il filtro: se il numero è zero o enorme, i profili
    // di pertinenza vanno ritarati, e conviene accorgersene dal sito
    const fuoriTema = state.meta?.counts?.fuoriTema || 0;
    el('footerScartati').hidden = fuoriTema === 0;
    el('footerScartati').textContent =
        `, ${fuoriTema} band${fuoriTema === 1 ? 'o' : 'i'} scartat${fuoriTema === 1 ? 'o' : 'i'} perché fuori tema`;

    const quanti = filtriAttivi();
    el('filtriBadge').hidden = quanti === 0;
    el('filtriBadge').textContent = quanti;
    el('filtriAzzera').hidden = quanti === 0;
}

/**
 * La frase di una sezione vuota. Se a svuotarla sono i filtri lo dice, e
 * offre il modo di toglierli: un filtro dimenticato sembrava un guasto.
 */
function mostraVuoto(elemento, vuoto, filtrato) {
    // Il testo originale si conserva al primo giro: dopo "Azzera" deve tornare
    elemento.dataset.testo ??= elemento.textContent;
    elemento.hidden = !vuoto;
    if (filtrato) {
        elemento.innerHTML = 'Nessun bando corrisponde ai filtri. <button type="button" class="tasto-testo" data-azzera>Azzera i filtri</button>';
    } else {
        elemento.textContent = elemento.dataset.testo;
    }
}

/**
 * Vero quando la fonte dichiara il bando ancora aperto ma il termine è
 * già passato. Succede davvero: certi enti lasciano lo stato "Aperto"
 * sulla propria pagina anche dopo la scadenza. In quel caso l'etichetta
 * diventa "Stato alla fonte", così è chiaro che è la fonte a dirlo, non noi.
 */
function statoDiscordante(bando) {
    return bando.deadlineStatus?.level === 'expired' && bando.isOpen !== false;
}

/** Vero se il bando ha una data e scade entro `giorni` (oggi compreso). */
function inScadenzaEntro(bando, giorni) {
    const d = bando.deadlineStatus?.days;
    return d !== null && d !== undefined && d >= 0 && d <= giorni;
}

const MESI_BREVI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const SCADENZE_IN_VISTA = 6;

function icona(nome) {
    return `<svg class="ico" aria-hidden="true"><use href="#i-${nome}"/></svg>`;
}

function linkBando(bando) {
    return `#bando=${encodeURIComponent(bando.id)}`;
}

/** `breve` toglie "Scade": nelle righe la data è già lì accanto. */
function etichettaScadenza(bando, breve = false) {
    const { level, label } = bando.deadlineStatus;
    const testo = breve ? label.replace(/^Scade (.)/, (_, c) => c.toUpperCase()) : label;
    return `<span class="etichetta livello-${level}">${escapeHTML(testo)}</span>`;
}

/**
 * Un bando in una riga, per il cruscotto e le novità. La data a sinistra è la
 * scadenza, come in un'agenda; con `arrivo` è il giorno in cui è arrivato.
 */
function rigaBando(b, { arrivo = false, passo = false } = {}) {
    const giorno = arrivo ? new Date(arrivatoIl(b)) : b.deadline ? new Date(b.deadline) : null;
    const data = giorno
        ? `<strong>${giorno.getDate()}</strong>${MESI_BREVI[giorno.getMonth()]}${giorno.getFullYear() !== new Date().getFullYear() ? `<br>${giorno.getFullYear()}` : ''}`
        : '–';
    const prio = prioritaDi(b);
    const primoPasso = passo && b.valutazione?.come?.[0];

    return `<li><a class="riga" href="${escapeAttr(linkBando(b))}">
        <span class="riga-data">${data}</span>
        <span>
            <span class="riga-titolo">${escapeHTML(b.title)}</span>
            <span class="riga-meta">
                ${etichettaScadenza(b, !arrivo)}
                <span>${b.classe === 'rete' ? 'Da intermediare' : 'Adatto a noi'}${prio && !passo ? `, priorità ${prio}` : ''}</span>
            </span>
            ${primoPasso ? `<span class="riga-passo"><b>Primo passo:</b> ${escapeHTML(primoPasso)}</span>` : ''}
        </span>
    </a></li>`;
}

/** Le parti del cruscotto, sui bandi attivi che passano i filtri. */
function renderCruscotto(attivi, nuovi, perArrivo, filtrato) {
    // 1. Nuovi: i primi tre, o quando è arrivato l'ultimo
    el('cruscottoNuovi').innerHTML = nuovi.slice(0, 3).map(b => rigaBando(b)).join('');
    el('cruscottoNuovi').hidden = nuovi.length === 0;
    const ultimo = perArrivo[0];
    el('cruscottoNuoviVuoto').dataset.testo = 'Nessuno negli ultimi 7 giorni.' +
        (ultimo ? ` L'ultimo è arrivato il ${formatDate(arrivatoIl(ultimo))}.` : '');
    mostraVuoto(el('cruscottoNuoviVuoto'), nuovi.length === 0, filtrato);

    // 2. Prossime scadenze: tutti quelli con una data, dal più vicino
    const conData = attivi
        .filter(b => b.deadlineStatus?.days !== null && b.deadlineStatus?.days !== undefined)
        .sort((a, b) => a.deadlineStatus.days - b.deadlineStatus.days);
    const senzaData = attivi.length - conData.length;
    const inVista = state.tutteLeScadenze ? conData : conData.slice(0, SCADENZE_IN_VISTA);

    el('countProssime').textContent = conData.length;
    el('scadenzario').innerHTML = inVista.map(b => rigaBando(b)).join('');
    el('scadenzario').hidden = conData.length === 0;
    el('scadenzarioTutte').hidden = conData.length <= SCADENZE_IN_VISTA;
    el('scadenzarioTutte').textContent = state.tutteLeScadenze ? 'Mostra solo le più vicine' : `Mostra tutte le ${conData.length} scadenze`;
    mostraVuoto(el('emptyProssime'), conData.length === 0, filtrato);
    el('scadenzarioNota').hidden = senzaData === 0;
    el('scadenzarioNota').textContent = senzaData === 1
        ? 'Un altro bando attivo è a sportello o senza una data indicata: lo trovi in "Tutti".'
        : `Altri ${senzaData} bandi attivi sono a sportello o senza una data indicata: li trovi in "Tutti".`;

    // 3. Priorità A, dal più urgente (l'ordine di bandi.json è già per urgenza)
    const prioA = attivi.filter(b => prioritaDi(b) === 'A');
    el('statPrioritaA').textContent = prioA.length;
    el('countPrioritaA').textContent = prioA.length;
    el('gridPrioritaA').innerHTML = prioA.map(b => rigaBando(b, { passo: true })).join('');
    el('gridPrioritaA').hidden = prioA.length === 0;
    mostraVuoto(el('emptyPrioritaA'), prioA.length === 0, filtrato);

    // 4. Salute delle fonti. `fonti` lo scrive il monitor da dicembre 2026;
    //    sui dati più vecchi si ripiega su perFonte, senza le voci lette.
    const attiviPerFonte = {};
    state.bandi.filter(b => b.attivo !== false).forEach(b => {
        attiviPerFonte[b.source] = (attiviPerFonte[b.source] || 0) + 1;
    });
    const fonti = Array.isArray(state.meta.fonti) && state.meta.fonti.length
        ? state.meta.fonti
        : Object.keys(state.meta.perFonte || {}).map(nome => ({ nome, voci: null, errore: null }));
    const statoDi = f => f.errore ? 'errore' : f.voci === 0 ? 'vuota' : 'ok';
    const ordine = { errore: 0, vuota: 1, ok: 2 };
    const righe = [...fonti].sort((a, b) =>
        ordine[statoDi(a)] - ordine[statoDi(b)] || (attiviPerFonte[b.nome] || 0) - (attiviPerFonte[a.nome] || 0));

    el('fontiCorpo').innerHTML = righe.map(f => {
        const stato = statoDi(f);
        const etichetta = stato === 'errore' ? `Errore: ${escapeHTML(f.errore)}`
            : stato === 'vuota' ? 'Nessuna voce all\'ultimo giro' : 'Funziona';
        const nome = f.url
            ? `<a href="${linkSicuro(f.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(f.nome)}</a>`
            : escapeHTML(f.nome);
        const quanti = attiviPerFonte[f.nome] || 0;
        return `<tr>
            <th scope="row">${nome}</th>
            <td class="num voci" data-unita=" voci lette">${f.voci ?? '–'}</td>
            <td class="num" data-unita="${quanti === 1 ? ' attivo' : ' attivi'}">${quanti}</td>
            <td class="stato is-${stato}">${etichetta}</td>
        </tr>`;
    }).join('');

    const problemi = righe.filter(f => statoDi(f) !== 'ok').length;
    el('fontiSottotitolo').textContent =
        `${fonti.length} fonti, ${problemi ? `${problemi} senza risultati all'ultimo controllo` : 'tutte con risultati'}`;
}

// === Cosa è cambiato dall'ultima visita ===
const CHIAVE_VISITA = 'bandi-monitor:ultima-visita';

/** Legge quando sei entrato l'ultima volta e segna che sei qui adesso. */
function segnaVisita() {
    try {
        const letta = new Date(localStorage.getItem(CHIAVE_VISITA) || NaN);
        localStorage.setItem(CHIAVE_VISITA, new Date().toISOString());
        return isNaN(letta) ? null : letta;
    } catch (e) {
        return null; // navigazione privata: niente memoria, niente popup
    }
}

/**
 * Mostra cosa è successo dall'ultima volta: bandi comparsi o scaduti. Le
 * scadenze entro una settimana si ricordano una volta al giorno: prima
 * bastava averne una e la finestra si apriva a ogni avvio.
 */
function mostraNovita() {
    const da = state.ultimaVisita;
    if (!da || document.querySelector('dialog[open]')) return;

    const adesso = new Date();
    const attivi = state.bandi.filter(b => b.attivo !== false);
    const comparsi = attivi.filter(b => b.segnalatoIl && new Date(b.segnalatoIl) > da);
    const scaduti = state.bandi.filter(b => b.attivo === false && b.deadline &&
        new Date(b.deadline) > da && new Date(b.deadline) <= adesso);
    const urgenti = da.toDateString() === adesso.toDateString() ? [] :
        attivi.filter(b => inScadenzaEntro(b, 7) && !comparsi.includes(b));

    if (!comparsi.length && !scaduti.length && !urgenti.length) return;

    const blocco = (titolo, lista) => lista.length
        ? `<section class="novita-blocco"><h3>${titolo} <span class="conto">${lista.length}</span></h3>
           <ul class="righe">${lista.map(b => rigaBando(b)).join('')}</ul></section>`
        : '';

    el('novitaTitolo').textContent = `Novità dal ${formatDate(da)}`;
    el('novitaBody').innerHTML =
        blocco('Bandi nuovi', comparsi) +
        blocco('Scadono entro 7 giorni', urgenti) +
        blocco('Scaduti nel frattempo', scaduti);
    el('novitaAzioni').hidden = comparsi.length === 0;
    el('novitaModal').showModal();
}

/** "Pubblicato" o, per i bandi europei annunciati in anticipo, "Apre". */
function quandoEsce(bando) {
    return new Date(bando.date) > new Date() ? 'Apre' : 'Pubblicato';
}

function cardBando(bando, archiviato = false) {
    const prio = prioritaDi(bando);
    const modo = CONFIG.partecipazione.find(p => p.key === partecipazioneDi(bando));

    // Che parte giochiamo, come si partecipa e chi lo pubblica, in una riga.
    // Da soli o con partner resta in evidenza: dice se il lavoro è di settimane o di mesi.
    const ruolo = bando.ruolo || (bando.classe === 'rete' ? 'Da intermediare' : 'Adatto a noi');
    const chi = [
        archiviato ? '' : escapeHTML(ruolo.charAt(0).toUpperCase() + ruolo.slice(1)),
        !archiviato && modo ? `<strong>${escapeHTML(modo.label.toLowerCase())}</strong>` : '',
        escapeHTML(bando.source || '')
    ].filter(Boolean).join(', ');

    const nota = bando.valutazione?.nota || ((bando.motivi || []).length ? `Perché ci riguarda: ${bando.motivi.join(', ')}` : '');

    return `
        <article class="bando${archiviato ? ' archiviato' : ''}">
            <div class="bando-etichette">
                ${bando.isNew && !archiviato ? '<span class="etichetta etichetta-nuovo">Nuovo</span>' : ''}
                ${etichettaScadenza(bando)}
                ${prio && !archiviato ? `<span class="etichetta prio-${prio.toLowerCase()}">Priorità ${prio}</span>` : ''}
            </div>
            <h3><a href="${escapeAttr(linkBando(bando))}">${escapeHTML(bando.title)}</a></h3>
            <p class="bando-chi">${chi}</p>
            ${nota ? `<p class="bando-nota">${escapeHTML(nota)}</p>` : ''}
            <div class="bando-piede">
                <span>${bando.deadline ? `Scade${archiviato ? 'va' : ''} il ${formatDate(bando.deadline)}` : `${quandoEsce(bando)} il ${formatDate(bando.date)}`}</span>
                <a href="${linkSicuro(bando.link)}" target="_blank" rel="noopener noreferrer" aria-label="Vai al bando ufficiale: ${escapeAttr(bando.title)}">Bando ${icona('fuori')}</a>
            </div>
        </article>`;
}

// === Dettaglio bando ===
// L'iter fatto a mano sul resoconto — "possiamo usufruirne? e come?" — vive
// in valutazioni.json: qui viene mostrato aprendo la scheda, senza dover
// riaprire il documento ogni volta.

const VERDETTI = {
    si: 'Beneficiari noi',
    rete: 'Da intermediare',
    forse: 'Possibile, con riserve',
    no: 'Scartato'
};

const PRIORITA = {
    A: 'Priorità A: puntiamo forte',
    B: 'Priorità B: probabile',
    C: 'Priorità C: marginale'
};

/** Riempie e apre la finestra. Da chiamare solo tramite l'indirizzo (naviga). */
function mostraDettaglio(bando) {
    const finestra = el('bandoModal');
    el('bandoModalTipo').textContent = bando.classe === 'rete' ? 'Da intermediare' : 'Adatto a noi';
    el('bandoModalBody').innerHTML = dettaglioBando(bando);
    el('bandoModalAzioni').innerHTML = `
        <a href="${linkSicuro(bando.link)}" target="_blank" rel="noopener noreferrer" class="btn-primary">Vai al bando ufficiale ${icona('fuori')}</a>
        ${bando.linkNotizia ? `<a href="${linkSicuro(bando.linkNotizia)}" target="_blank" rel="noopener noreferrer" class="tasto-testo">La notizia dell'ente</a>` : ''}
        ${bando.sourceUrl ? `<a href="${linkSicuro(bando.sourceUrl)}" target="_blank" rel="noopener noreferrer" class="tasto-testo">Sito della fonte</a>` : ''}`;
    if (!finestra.open) finestra.showModal();
    el('bandoModalBody').scrollTop = 0;
}

/**
 * Le altre fonti che pubblicano lo stesso bando.
 *
 * Il monitor unisce i doppioni tenendo il link migliore, ma le copie hanno
 * spesso qualcosa in più: le associazioni di categoria riassumono importi e
 * requisiti meglio dell'ente che pubblica l'avviso, e assistono gli associati
 * nella domanda. Vale la pena poterci andare.
 */
function ancheSuHTML(bando) {
    return listaLink('Segnalato anche da', (bando.ancheSu || []).map(c => ({ url: c.link, label: c.fonte })));
}

/**
 * Avviso, modulistica e FAQ, quando li abbiamo scritti in bandi-manuali.json.
 *
 * Sono i file che servono davvero per presentare la domanda. Il bando
 * dell'Agenda Urbana è nato così: il link portava al comunicato della
 * proroga, e da lì non si arrivava né all'avviso né agli allegati.
 */
function documentiHTML(bando) {
    return listaLink('Documenti e allegati', bando.documenti || []);
}

function listaLink(titolo, voci) {
    if (!voci.length) return '';
    return `
        <section class="dett-sezione">
            <h3>${titolo}</h3>
            <ul>${voci.map(v => `<li><a href="${linkSicuro(v.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(v.label)}</a></li>`).join('')}</ul>
        </section>`;
}

function dettaglioBando(bando) {
    const v = bando.valutazione;
    const status = bando.deadlineStatus;
    const prio = prioritaDi(bando);
    const modo = CONFIG.partecipazione.find(p => p.key === partecipazioneDi(bando));

    const scadenzaTesto = bando.deadline
        ? formatDate(bando.deadline)
        : bando.aSportello ? 'A sportello' : 'Non indicata';

    const etichette = [
        VERDETTI[v?.verdetto] ? `<span class="etichetta">${VERDETTI[v.verdetto]}</span>` : '',
        prio ? `<span class="etichetta prio-${prio.toLowerCase()}">${PRIORITA[prio]}</span>` : '',
        `<span class="etichetta">${escapeHTML(bando.source || '')}</span>`
    ].join('');

    // Le tre cose da sapere prima di leggere il resto: quando, come, che parte giochiamo
    const fatti = [
        ['Scadenza', `<strong class="testo-${status.level}">${escapeHTML(scadenzaTesto)}</strong>${bando.deadline ? `<span>${escapeHTML(status.label)}</span>` : ''}`],
        modo ? ['Si partecipa', `<strong>${escapeHTML(modo.label)}</strong><span>${escapeHTML(partnerRichiestiDi(bando) || modo.spiega)}</span>`] : null,
        bando.ruolo ? ['Il nostro ruolo', `<strong>${escapeHTML(bando.ruolo.charAt(0).toUpperCase() + bando.ruolo.slice(1))}</strong>`] : null
    ].filter(Boolean).map(([k, val]) => `<div><dt>${k}</dt><dd>${val}</dd></div>`).join('');

    // Con la valutazione si mostrano sintesi, perché e come; senza, i motivi
    // della classificazione automatica e l'avviso che manca il giudizio umano.
    let corpo;
    if (v && ((v.perche || []).length || (v.come || []).length || v.nota)) {
        const punti = lista => lista.map(p => `<li>${escapeHTML(p)}</li>`).join('');
        corpo = `
            ${v.nota ? `<p class="dett-sintesi">${escapeHTML(v.nota)}</p>` : ''}
            ${(v.come || []).length ? `<section class="dett-sezione"><h3>Come partecipare</h3><ol>${punti(v.come)}</ol></section>` : ''}
            ${(v.perche || []).length ? `<section class="dett-sezione"><h3>Perché possiamo usufruirne</h3><ul>${punti(v.perche)}</ul></section>` : ''}
            ${v.automatica ? `<p class="dett-origine">Analisi fatta automaticamente da Claude${v.aggiornato ? ` il ${formatDate(v.aggiornato)}` : ''} sul profilo della società: verificala prima di muoverti. Il tuo verdetto in <code>valutazioni.json</code> la sostituisce.</p>`
                : v.aggiornato ? `<p class="dett-origine">Valutato da te il ${formatDate(v.aggiornato)}</p>` : ''}`;
    } else {
        corpo = `
            <section class="dett-sezione">
                <h3>Perché il monitor l'ha selezionato</h3>
                ${(bando.motivi || []).length
                    ? `<ul>${bando.motivi.map(m => `<li>${escapeHTML(m)}</li>`).join('')}</ul>`
                    : '<p>Selezionato dalla classificazione automatica sul profilo della società.</p>'}
                <p class="dett-origine">Questo bando non ha ancora un'analisi: al prossimo controllo giornaliero
                verrà analizzato automaticamente e qui compariranno il perché e il come. Un tuo verdetto in
                <code>valutazioni.json</code> vince comunque sull'analisi automatica.</p>
            </section>`;
    }

    const altro = [
        (bando.fasi || []).length > 1 ? ['Fasi', bando.fasi.map(f => formatDate(f)).join(' → ')] : null,
        [quandoEsce(bando), formatDate(bando.date)],
        bando.statoLabel ? [statoDiscordante(bando) ? 'Stato alla fonte' : 'Stato', bando.statoLabel] : null,
        bando.programma ? ['Programma', bando.programma] : null
    ].filter(Boolean);

    return `
        <h2 class="dett-titolo" id="bandoModalTitolo">${escapeHTML(bando.title)}</h2>
        <div class="dett-etichette">${etichette}</div>
        <dl class="dett-fatti">${fatti}</dl>
        ${corpo}
        ${documentiHTML(bando)}
        ${ancheSuHTML(bando)}
        <dl class="coppie dett-altro">${altro.map(([k, val]) => `<div><dt>${k}</dt><dd>${escapeHTML(val)}</dd></div>`).join('')}</dl>`;
}

// === Impostazioni ===
// Il pannello è in sola lettura: dice com'è configurato l'invio e dove si
// cambia. Prima c'era un modulo con password che scriveva su GitHub passando
// per una funzione Netlify; il sito ora sta su GitHub Pages, che è statico e
// non ha funzioni, e i valori si cambiano dal workflow "Impostazioni email".
// I valori mostrati arrivano da bandi.json, che il monitor riscrive ogni
// giorno leggendo lo stesso settings.json che il workflow modifica.
function aggiornaImpostazioniUI() {
    const s = state.settings;

    el('sumCadenza').textContent = descriviCadenza(s.emailIntervalDays);
    el('sumNuovi').textContent = s.notifyNewImmediately ? 'segnalati subito' : 'solo nel riepilogo';
    el('sumScadenze').textContent = `${s.expiringAlertDays} giorni prima`;
    el('sumMensile').textContent = s.monthlyReport ? 'il 1° di ogni mese' : 'no';
    el('sumUltimoCheck').textContent = state.meta.generatedAt ? formatDateTime(state.meta.generatedAt) : '–';
    el('sumUltimaEmail').textContent = state.meta.lastEmailSentAt ? formatDateTime(state.meta.lastEmailSentAt) : 'mai inviata';
    el('sumProssimaEmail').textContent = descriviProssimaEmail();
}

function descriviCadenza(giorni) {
    if (giorni === 1) return 'ogni giorno';
    if (giorni === 7) return 'ogni settimana';
    if (giorni === 14) return 'ogni 2 settimane';
    if (giorni === 30) return 'ogni mese';
    return `ogni ${giorni} giorni`;
}

function descriviProssimaEmail() {
    if (!state.meta.nextEmailDueAt) {
        return state.settings.notifyNewImmediately ? 'appena esce un bando nuovo' : '–';
    }

    const giorni = -giorniDa(state.meta.nextEmailDueAt);
    if (giorni <= 0) return 'appena c\'è qualcosa da segnalare';
    return `${formatDate(state.meta.nextEmailDueAt)} (tra ${giorni} giorn${giorni === 1 ? 'o' : 'i'})`;
}

// === Utilities ===
function decodeHTML(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return doc.body.textContent || html;
}

function escapeHTML(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/** Per gli href: i link arrivano da siti esterni, e un `javascript:` partirebbe al clic. */
function linkSicuro(url) {
    return /^https?:\/\//i.test(String(url ?? '').trim()) ? escapeAttr(url) : '#';
}

function escapeAttr(value) {
    return escapeHTML(value).replace(/"/g, '&quot;');
}

function formatDate(value) {
    if (!value) return '–';
    const date = new Date(value);
    if (isNaN(date.getTime())) return '–';
    return date.toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(value) {
    const date = new Date(value);
    if (isNaN(date.getTime())) return '–';
    return date.toLocaleString('it-IT', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function giorniDa(value) {
    const date = new Date(value);
    if (isNaN(date.getTime())) return 0;
    return Math.floor((Date.now() - date.getTime()) / 86400000);
}

function debounce(fn, delay) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), delay);
    };
}

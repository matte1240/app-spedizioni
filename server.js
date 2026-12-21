const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const Costi = require("./app/costi.js");

const PORT = Number(process.env.PORT || 3000);
const APP_DIR = path.join(__dirname, "app");
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "data", "etichette.db");

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS clienti (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    codice TEXT NOT NULL DEFAULT '',
    ragione_sociale TEXT NOT NULL,
    indirizzo TEXT NOT NULL DEFAULT '',
    cap_citta TEXT NOT NULL DEFAULT '',
    piva TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS idx_clienti_nome ON clienti (ragione_sociale);
  -- Anagrafica dei fornitori presso cui si fanno i ritiri: stessa forma dei clienti.
  CREATE TABLE IF NOT EXISTS fornitori (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    codice TEXT NOT NULL DEFAULT '',
    ragione_sociale TEXT NOT NULL,
    indirizzo TEXT NOT NULL DEFAULT '',
    cap_citta TEXT NOT NULL DEFAULT '',
    provincia TEXT NOT NULL DEFAULT '',
    piva TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS idx_fornitori_nome ON fornitori (ragione_sociale);
  CREATE TABLE IF NOT EXISTS sedi (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL UNIQUE,
    ordine INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS vettori (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL UNIQUE,
    ordine INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS spedizioni (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    codice TEXT NOT NULL UNIQUE,
    creato_at TEXT NOT NULL,
    vettore TEXT NOT NULL,
    mittente TEXT NOT NULL,
    cliente_codice TEXT NOT NULL DEFAULT '',
    destinatario TEXT NOT NULL,
    indirizzo TEXT NOT NULL DEFAULT '',
    cap_citta TEXT NOT NULL DEFAULT '',
    colli INTEGER NOT NULL,
    ddt TEXT NOT NULL DEFAULT '',
    peso REAL NOT NULL DEFAULT 0,
    bordero TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS bordero (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    numero TEXT NOT NULL UNIQUE,
    creato_at TEXT NOT NULL,
    giorno TEXT NOT NULL,
    vettore TEXT NOT NULL,
    mittente TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS contatore (
    tipo TEXT NOT NULL,
    anno INTEGER NOT NULL,
    ultimo INTEGER NOT NULL,
    PRIMARY KEY (tipo, anno)
  );
  CREATE TABLE IF NOT EXISTS impostazioni (
    chiave TEXT PRIMARY KEY,
    valore TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS utenti (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    utente TEXT NOT NULL UNIQUE COLLATE NOCASE,
    nome TEXT NOT NULL DEFAULT '',
    hash TEXT NOT NULL,
    creato_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessioni (
    token TEXT PRIMARY KEY,
    utente_id INTEGER NOT NULL,
    creato_at TEXT NOT NULL
  );
  -- Provincia scritta a mano per una località che non la dice (es. «PALAZZOLO DELLO STELLA»):
  -- vale per tutte le spedizioni e i ritiri verso quella località, anche i prossimi.
  CREATE TABLE IF NOT EXISTS province_localita (
    localita TEXT PRIMARY KEY,
    provincia TEXT NOT NULL
  );
  -- Richieste di ritiro presso i fornitori, scritte a mano.
  CREATE TABLE IF NOT EXISTS ritiri (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    numero TEXT NOT NULL UNIQUE,
    creato_at TEXT NOT NULL,
    data TEXT NOT NULL,
    vettore TEXT NOT NULL,
    fornitore TEXT NOT NULL,
    indirizzo TEXT NOT NULL DEFAULT '',
    cap_citta TEXT NOT NULL DEFAULT '',
    provincia TEXT NOT NULL DEFAULT '',
    riferimento TEXT NOT NULL DEFAULT '',
    colli INTEGER NOT NULL DEFAULT 1,
    peso REAL NOT NULL DEFAULT 0,
    prezzo_netto REAL,
    note TEXT NOT NULL DEFAULT '',
    stato TEXT NOT NULL DEFAULT 'richiesto'
  );
`);

migra();

/** Allinea i database creati dalle versioni precedenti. */
function migra() {
  const colonne = (tabella) => db.prepare(`PRAGMA table_info(${tabella})`).all().map((c) => c.name);

  if (!colonne("spedizioni").includes("bordero")) {
    db.exec("ALTER TABLE spedizioni ADD COLUMN bordero TEXT NOT NULL DEFAULT ''");
  }
  // ddt e peso: le spedizioni già registrate restano senza (stringa vuota e 0).
  if (!colonne("spedizioni").includes("ddt")) {
    db.exec("ALTER TABLE spedizioni ADD COLUMN ddt TEXT NOT NULL DEFAULT ''");
  }
  if (!colonne("spedizioni").includes("peso")) {
    db.exec("ALTER TABLE spedizioni ADD COLUMN peso REAL NOT NULL DEFAULT 0");
  }
  // Dati per il calcolo dei costi: costo letto sulla fattura del vettore (NULL = non
  // inserito) e provincia corretta a mano quando la località non basta a trovare la zona.
  if (!colonne("spedizioni").includes("costo_fattura")) {
    db.exec("ALTER TABLE spedizioni ADD COLUMN costo_fattura REAL");
  }
  if (!colonne("spedizioni").includes("provincia_costi")) {
    db.exec("ALTER TABLE spedizioni ADD COLUMN provincia_costi TEXT NOT NULL DEFAULT ''");
  }
  // Provincia in un campo a sé. Le spedizioni già registrate restano come sono (la sigla,
  // se c'era, è ancora nella località); in anagrafica la si stacca dalla località.
  if (!colonne("spedizioni").includes("provincia")) {
    db.exec("ALTER TABLE spedizioni ADD COLUMN provincia TEXT NOT NULL DEFAULT ''");
  }
  if (!colonne("clienti").includes("provincia")) {
    db.exec("ALTER TABLE clienti ADD COLUMN provincia TEXT NOT NULL DEFAULT ''");
    const righe = db.prepare("SELECT id, cap_citta FROM clienti").all();
    const aggiorna = db.prepare("UPDATE clienti SET cap_citta = ?, provincia = ? WHERE id = ?");
    let separate = 0;
    db.exec("BEGIN");
    for (const r of righe) {
      const { capCitta, provincia } = Costi.separaProvincia(r.cap_citta, "");
      if (provincia) {
        aggiorna.run(capCitta, provincia, r.id);
        separate++;
      }
    }
    db.exec("COMMIT");
    console.log(`Anagrafica: provincia separata dalla località in ${separate} righe su ${righe.length}.`);
  }
  // contatore: da una riga per anno a una riga per (tipo, anno).
  if (!colonne("contatore").includes("tipo")) {
    db.exec(`
      ALTER TABLE contatore RENAME TO contatore_vecchio;
      CREATE TABLE contatore (
        tipo TEXT NOT NULL, anno INTEGER NOT NULL, ultimo INTEGER NOT NULL,
        PRIMARY KEY (tipo, anno)
      );
      INSERT INTO contatore (tipo, anno, ultimo) SELECT 'spedizione', anno, ultimo FROM contatore_vecchio;
      DROP TABLE contatore_vecchio;
    `);
  }
}

const VETTORI_DEFAULT = ["Trasporti Bianchi", "Corriere Alpi", "Logistica Padana", "Ritiro in sede"];
const SEDI_DEFAULT = ["Sede principale"];
seedSeNecessario("vettori", VETTORI_DEFAULT);
seedSeNecessario("sedi", SEDI_DEFAULT);

function seedSeNecessario(tabella, valori) {
  if (db.prepare(`SELECT COUNT(*) n FROM ${tabella}`).get().n > 0) return;
  const ins = db.prepare(`INSERT INTO ${tabella} (nome, ordine) VALUES (?, ?)`);
  valori.forEach((nome, i) => ins.run(nome, i));
}

const getImpostazione = db.prepare("SELECT valore FROM impostazioni WHERE chiave = ?");
const setImpostazione = db.prepare(
  "INSERT INTO impostazioni (chiave, valore) VALUES (?, ?) ON CONFLICT(chiave) DO UPDATE SET valore = excluded.valore"
);

/* — utenti e sessioni — */

/* Accesso unico per tutti: chi entra vede e fa tutto, non ci sono ruoli né permessi. */

const COOKIE_SESSIONE = "sessione";
const DURATA_SESSIONE = 30 * 24 * 60 * 60; // secondi
const UTENTE_INIZIALE = process.env.ADMIN_UTENTE || "admin";
// Il file con la password generata sta accanto al database, non nei log.
const FILE_PASSWORD = path.join(path.dirname(DB_PATH), "password-iniziale.txt");

/** La password non viene mai salvata: si conserva `salt:derivata`, entrambi esadecimali. */
function cifraPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  return salt + ":" + crypto.scryptSync(password, salt, 64).toString("hex");
}

function passwordCorretta(password, salvato) {
  const [salt, atteso] = String(salvato || "").split(":");
  if (!salt || !atteso) return false;
  const attesoBuf = Buffer.from(atteso, "hex");
  const calcolato = crypto.scryptSync(password, salt, 64);
  return attesoBuf.length === calcolato.length && crypto.timingSafeEqual(attesoBuf, calcolato);
}

/** Al primo avvio serve un modo per entrare, ma non una password uguale per tutti:
    la si prende da ADMIN_PASSWORD, altrimenti se ne genera una a caso. */
function seedUtente() {
  if (db.prepare("SELECT COUNT(*) n FROM utenti").get().n > 0) return;
  const scelta = process.env.ADMIN_PASSWORD || "";
  const password = scelta || crypto.randomBytes(12).toString("base64url");
  db.prepare("INSERT INTO utenti (utente, nome, hash, creato_at) VALUES (?, ?, ?, ?)").run(
    UTENTE_INIZIALE,
    "Amministratore",
    cifraPassword(password),
    new Date().toISOString()
  );
  if (scelta) return console.log(`Nessun utente: creato «${UTENTE_INIZIALE}» con la password di ADMIN_PASSWORD.`);

  // I log finiscono in giro (docker logs, raccoglitori esterni): la password no.
  try {
    fs.writeFileSync(FILE_PASSWORD, password + "\n", { mode: 0o600 });
    console.log(
      `Nessun utente: creato «${UTENTE_INIZIALE}». La password è in ${FILE_PASSWORD}: ` +
        "entra, cambiala dalla schermata Utenti, poi cancella il file."
    );
  } catch (e) {
    // Senza il file non si entrerebbe più: come ultima spiaggia si scrive a schermo.
    console.log(
      `Nessun utente: creato «${UTENTE_INIZIALE}» con password «${password}» ` +
        `(non ho potuto scrivere ${FILE_PASSWORD}: ${e.message}). Cambiala subito.`
    );
  }
}
seedUtente();

// Le sessioni scadute restano in tabella finché qualcuno non le usa: si ripuliscono all'avvio.
db.prepare("DELETE FROM sessioni WHERE creato_at < ?").run(
  new Date(Date.now() - DURATA_SESSIONE * 1000).toISOString()
);

const elencoUtenti = () =>
  db.prepare("SELECT id, utente, nome, creato_at FROM utenti ORDER BY utente COLLATE NOCASE").all();

const contaUtenti = () => db.prepare("SELECT COUNT(*) n FROM utenti").get().n;

const utentePerId = (id) => db.prepare("SELECT id, utente, nome FROM utenti WHERE id = ?").get(id) || null;

function creaSessione(utenteId) {
  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessioni (token, utente_id, creato_at) VALUES (?, ?, ?)").run(
    token,
    utenteId,
    new Date().toISOString()
  );
  return token;
}

/** L'utente di una sessione valida, oppure null (token sconosciuto, scaduto o utente rimosso). */
function utenteDellaSessione(token) {
  if (!token) return null;
  const s = db.prepare("SELECT utente_id, creato_at FROM sessioni WHERE token = ?").get(token);
  if (!s) return null;
  if (Date.now() - Date.parse(s.creato_at) > DURATA_SESSIONE * 1000) {
    db.prepare("DELETE FROM sessioni WHERE token = ?").run(token);
    return null;
  }
  return utentePerId(s.utente_id);
}

/** Chi cambia password o sparisce non deve restare collegato altrove. */
const chiudiSessioniDi = (utenteId) => db.prepare("DELETE FROM sessioni WHERE utente_id = ?").run(utenteId);

function accedi(nomeUtente, password) {
  const u = db.prepare("SELECT id, utente, nome, hash FROM utenti WHERE utente = ?").get(String(nomeUtente || "").trim());
  if (!u || !passwordCorretta(String(password || ""), u.hash)) return null;
  return { id: u.id, utente: u.utente, nome: u.nome };
}

function creaUtente({ utente, nome, password }) {
  if (db.prepare("SELECT 1 FROM utenti WHERE utente = ?").get(utente)) {
    throw Object.assign(new Error("Nome utente già in uso"), { stato: 409 });
  }
  db.prepare("INSERT INTO utenti (utente, nome, hash, creato_at) VALUES (?, ?, ?, ?)").run(
    utente,
    nome,
    cifraPassword(password),
    new Date().toISOString()
  );
}

/** Cambia nome e, solo se ne arriva una nuova, la password. */
function aggiornaUtente(id, { nome, password }) {
  const u = db.prepare("SELECT id FROM utenti WHERE id = ?").get(id);
  if (!u) throw Object.assign(new Error("Utente inesistente"), { stato: 404 });
  db.prepare("UPDATE utenti SET nome = ? WHERE id = ?").run(nome, id);
  if (password) {
    db.prepare("UPDATE utenti SET hash = ? WHERE id = ?").run(cifraPassword(password), id);
    chiudiSessioniDi(id);
  }
}

function eliminaUtente(id) {
  const u = db.prepare("SELECT id FROM utenti WHERE id = ?").get(id);
  if (!u) throw Object.assign(new Error("Utente inesistente"), { stato: 404 });
  // Senza utenti nessuno potrebbe più entrare: l'ultimo non si cancella.
  if (contaUtenti() <= 1) throw Object.assign(new Error("Serve almeno un utente"), { stato: 400 });
  chiudiSessioniDi(id);
  db.prepare("DELETE FROM utenti WHERE id = ?").run(id);
}

/* — CSV — */

/** Divide una riga CSV rispettando le virgolette. */
function dividiRiga(riga, sep) {
  const campi = [];
  let corrente = "";
  let virgolette = false;
  for (let i = 0; i < riga.length; i++) {
    const c = riga[i];
    if (c === '"') {
      if (virgolette && riga[i + 1] === '"') {
        corrente += '"';
        i++;
      } else virgolette = !virgolette;
    } else if (c === sep && !virgolette) {
      campi.push(corrente);
      corrente = "";
    } else corrente += c;
  }
  campi.push(corrente);
  return campi.map((c) => c.trim());
}

const COLONNE = {
  codice: /^(codice|cod\.? ?cliente|id)$/,
  ragione_sociale: /^(ragione ?sociale|nome|cliente|destinatario|denominazione)$/,
  indirizzo: /^(indirizzo|via|recapito)$/,
  cap_citta: /^(cap ?\/? ?citt[àa]'?|citt[àa]|localit[àa]|comune|cap)$/,
  provincia: /^(prov\.?|provincia|sigla ?prov(incia)?)$/,
  piva: /^(p\.? ?iva|partita ?iva|piva|vat)$/,
};

function parseCsv(text) {
  const righe = String(text || "")
    .split(/\r?\n/)
    .map((r) => r.trim())
    .filter(Boolean);
  if (!righe.length) return [];

  const sep = [";", "\t", ","].reduce(
    (best, s) => (dividiRiga(righe[0], s).length > dividiRiga(righe[0], best).length ? s : best),
    ";"
  );

  const intestazione = dividiRiga(righe[0], sep).map((c) => c.toLowerCase().replace(/\s+/g, " ").trim());
  const mappa = {};
  for (const [campo, re] of Object.entries(COLONNE)) {
    const i = intestazione.findIndex((c) => re.test(c));
    if (i !== -1) mappa[campo] = i;
  }
  const conIntestazione = mappa.ragione_sociale !== undefined;
  const dati = conIntestazione ? righe.slice(1) : righe;
  // Senza intestazione riconoscibile: prime colonne nell'ordine del file.
  if (!conIntestazione) Object.assign(mappa, { ragione_sociale: 0, indirizzo: 1, cap_citta: 2 });

  const out = [];
  const visti = new Set();
  for (const riga of dati) {
    const campi = dividiRiga(riga, sep);
    const val = (campo) => (mappa[campo] !== undefined ? campi[mappa[campo]] || "" : "");
    const ragione = val("ragione_sociale");
    if (!ragione) continue;
    // La provincia va nel suo campo, anche quando il gestionale la mette in fondo alla località.
    const { capCitta, provincia } = Costi.separaProvincia(val("cap_citta"), val("provincia"));
    const cliente = {
      codice: val("codice").replace(/\.0$/, ""),
      ragione_sociale: ragione,
      indirizzo: val("indirizzo"),
      cap_citta: capCitta,
      provincia,
      piva: val("piva"),
    };
    const chiave = cliente.codice || cliente.ragione_sociale + "|" + cliente.indirizzo;
    if (visti.has(chiave)) continue;
    visti.add(chiave);
    out.push(cliente);
  }
  return out;
}

/* — scritture — */

/** Il numero del documento di trasporto: obbligatorio, una riga sola. */
const ddtValido = (v) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 40);

/** Il peso in kg, obbligatorio per le spedizioni nuove (serve al calcolo dei costi):
    0 vuol dire «non indicato» e resta solo sulle spedizioni registrate prima. Accetta la virgola. */
function pesoValido(v) {
  const n = Number(String(v ?? "").replace(",", ".").trim());
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.round(n * 1000) / 1000, 99999);
}

/** Errore con codice HTTP, per le risposte 4xx dalle funzioni di scrittura. */
class ErroreHttp extends Error {
  constructor(stato, messaggio) {
    super(messaggio);
    this.stato = stato;
  }
}

function inTransazione(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

const importaClienti = (clienti) =>
  inTransazione(() => {
    db.prepare("DELETE FROM clienti").run();
    const ins = db.prepare(
      "INSERT INTO clienti (codice, ragione_sociale, indirizzo, cap_citta, provincia, piva) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const c of clienti) ins.run(c.codice, c.ragione_sociale, c.indirizzo, c.cap_citta, c.provincia, c.piva);
  });

/** Sostituisce un elenco di nomi ordinati (sedi o vettori). */
const salvaElenco = (tabella, valori) =>
  inTransazione(() => {
    db.prepare(`DELETE FROM ${tabella}`).run();
    const ins = db.prepare(`INSERT INTO ${tabella} (nome, ordine) VALUES (?, ?)`);
    valori.forEach((nome, i) => ins.run(nome, i));
  });

/** Avanza il contatore annuale del tipo indicato. Da usare dentro una transazione. */
function prossimoSeq(tipo) {
  const anno = new Date().getFullYear();
  const riga = db.prepare("SELECT ultimo FROM contatore WHERE tipo = ? AND anno = ?").get(tipo, anno);
  const seq = (riga ? riga.ultimo : 0) + 1;
  db.prepare(
    `INSERT INTO contatore (tipo, anno, ultimo) VALUES (?, ?, ?)
     ON CONFLICT(tipo, anno) DO UPDATE SET ultimo = excluded.ultimo`
  ).run(tipo, anno, seq);
  return { anno, seq };
}

const creaSpedizione = (sp) =>
  inTransazione(() => {
    const { anno, seq } = prossimoSeq("spedizione");
    const codice = codiceDa(anno, seq);
    db.prepare(
      `INSERT INTO spedizioni
         (codice, creato_at, vettore, mittente, cliente_codice, destinatario, indirizzo, cap_citta,
          provincia, colli, ddt, peso)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      codice,
      new Date().toISOString(),
      sp.vettore,
      sp.mittente,
      sp.cliente_codice,
      sp.destinatario,
      sp.indirizzo,
      sp.cap_citta,
      sp.provincia,
      sp.colli,
      sp.ddt,
      sp.peso
    );
    return codice;
  });

/** Modifica una spedizione già registrata. Il codice e la data non cambiano. */
const aggiornaSpedizione = (codice, sp) =>
  inTransazione(() => {
    const riga = db.prepare("SELECT bordero FROM spedizioni WHERE codice = ?").get(codice);
    if (!riga) throw new ErroreHttp(404, "spedizione inesistente");
    if (riga.bordero) throw new ErroreHttp(409, "La spedizione è nel borderò " + riga.bordero + ": non è più modificabile.");
    db.prepare(
      `UPDATE spedizioni SET vettore = ?, mittente = ?, cliente_codice = ?, destinatario = ?,
              indirizzo = ?, cap_citta = ?, provincia = ?, colli = ?, ddt = ?, peso = ?
       WHERE codice = ?`
    ).run(
      sp.vettore,
      sp.mittente,
      sp.cliente_codice,
      sp.destinatario,
      sp.indirizzo,
      sp.cap_citta,
      sp.provincia,
      sp.colli,
      sp.ddt,
      sp.peso,
      codice
    );
  });

/** Elimina una spedizione. Il contatore non torna indietro: il codice resta bruciato. */
const eliminaSpedizione = (codice) =>
  inTransazione(() => {
    const riga = db.prepare("SELECT bordero FROM spedizioni WHERE codice = ?").get(codice);
    if (!riga) throw new ErroreHttp(404, "spedizione inesistente");
    if (riga.bordero) throw new ErroreHttp(409, "La spedizione è nel borderò " + riga.bordero + ": non è più eliminabile.");
    db.prepare("DELETE FROM spedizioni WHERE codice = ?").run(codice);
  });

const creaBordero = (b) =>
  inTransazione(() => {
    const posti = b.codici.map(() => "?").join(",");
    const righe = db
      .prepare(
        `SELECT codice, colli, mittente FROM spedizioni
         WHERE codice IN (${posti}) AND bordero = ''`
      )
      .all(...b.codici);
    if (!righe.length) throw new Error("nessuna spedizione da inserire");
    // Un borderò è di una sola filiale: le spedizioni di sedi diverse non si mescolano.
    const mittente = b.mittente;
    const altra = righe.find((r) => r.mittente !== mittente);
    if (altra) {
      throw new ErroreHttp(409, `La spedizione ${altra.codice} parte da ${altra.mittente}, non da ${mittente}.`);
    }

    const { anno, seq } = prossimoSeq("bordero");
    const numero = "BO-" + anno + "-" + String(seq).padStart(4, "0");
    db.prepare(
      "INSERT INTO bordero (numero, creato_at, giorno, vettore, mittente) VALUES (?, ?, ?, ?, ?)"
    ).run(numero, new Date().toISOString(), b.giorno, b.vettore, mittente);
    const marca = db.prepare("UPDATE spedizioni SET bordero = ? WHERE codice = ?");
    for (const r of righe) marca.run(numero, r.codice);
    return numero;
  });

/** Aggiunge spedizioni a un borderò già emesso: devono essere della stessa giornata,
    dello stesso vettore e della stessa filiale, e non appartenere già a un altro borderò. */
const aggiungiAlBordero = (numero, codici) =>
  inTransazione(() => {
    const b = db.prepare("SELECT numero, giorno, vettore, mittente FROM bordero WHERE numero = ?").get(numero);
    if (!b) throw new ErroreHttp(404, "borderò inesistente");
    const posti = codici.map(() => "?").join(",");
    const righe = db
      .prepare(`SELECT codice, creato_at, vettore, mittente, bordero FROM spedizioni WHERE codice IN (${posti})`)
      .all(...codici);
    if (righe.length !== codici.length) throw new ErroreHttp(404, "spedizione inesistente");
    for (const r of righe) {
      if (r.bordero) throw new ErroreHttp(409, `La spedizione ${r.codice} è già nel borderò ${r.bordero}.`);
      if (giornoLocale(r.creato_at) !== b.giorno)
        throw new ErroreHttp(409, `La spedizione ${r.codice} non è della giornata del borderò.`);
      if (r.vettore !== b.vettore)
        throw new ErroreHttp(409, `La spedizione ${r.codice} è di un altro vettore (${r.vettore}).`);
      if (r.mittente !== b.mittente)
        throw new ErroreHttp(409, `La spedizione ${r.codice} parte da ${r.mittente}, non da ${b.mittente}.`);
    }
    const marca = db.prepare("UPDATE spedizioni SET bordero = ? WHERE codice = ?");
    for (const r of righe) marca.run(numero, r.codice);
    return righe.length;
  });

/* — letture — */

const codiceDa = (anno, seq) => "SI-" + anno + "-" + String(seq).padStart(4, "0");

function ultimoSeq(tipo) {
  const anno = new Date().getFullYear();
  const riga = db.prepare("SELECT ultimo FROM contatore WHERE tipo = ? AND anno = ?").get(tipo, anno);
  return riga ? riga.ultimo : 0;
}

function prossimoCodice() {
  return codiceDa(new Date().getFullYear(), ultimoSeq("spedizione") + 1);
}

const RIGA_SPEDIZIONE = `SELECT codice, creato_at, vettore, mittente, cliente_codice, destinatario,
                                indirizzo, cap_citta, provincia, colli, ddt, peso, bordero FROM spedizioni`;

const mappaSpedizione = (r) => ({
  codice: r.codice,
  data: r.creato_at,
  vettore: r.vettore,
  mittente: r.mittente,
  clienteCodice: r.cliente_codice,
  nome: r.destinatario,
  indirizzo: r.indirizzo,
  capCitta: r.cap_citta,
  provincia: r.provincia,
  colli: r.colli,
  ddt: r.ddt,
  peso: r.peso,
  bordero: r.bordero,
});

/** Spedizioni di un giorno (data locale YYYY-MM-DD), opzionalmente di un vettore e di una filiale. */
function spedizioniDelGiorno(giorno, vettore, mittente) {
  const righe = db.prepare(`${RIGA_SPEDIZIONE} ORDER BY id`).all();
  return righe
    .map(mappaSpedizione)
    .filter(
      (r) =>
        giornoLocale(r.data) === giorno && (!vettore || r.vettore === vettore) && (!mittente || r.mittente === mittente)
    );
}

function giornoLocale(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function borderoDettaglio(numero) {
  const b = db.prepare("SELECT numero, creato_at, giorno, vettore, mittente FROM bordero WHERE numero = ?").get(numero);
  if (!b) return null;
  const righe = db.prepare(`${RIGA_SPEDIZIONE} WHERE bordero = ? ORDER BY id`).all(numero).map(mappaSpedizione);
  return {
    numero: b.numero,
    creatoAt: b.creato_at,
    giorno: b.giorno,
    vettore: b.vettore,
    mittente: b.mittente,
    righe,
    colli: righe.reduce((n, r) => n + r.colli, 0),
    peso: righe.reduce((n, r) => n + r.peso, 0),
  };
}

function elencoBordero() {
  return db
    .prepare(
      `SELECT b.numero, b.giorno, b.vettore, b.mittente, b.creato_at,
              (SELECT COUNT(*) FROM spedizioni s WHERE s.bordero = b.numero) AS spedizioni,
              (SELECT IFNULL(SUM(s.colli), 0) FROM spedizioni s WHERE s.bordero = b.numero) AS colli
       FROM bordero b ORDER BY b.id DESC LIMIT 50`
    )
    .all()
    .map((r) => ({
      numero: r.numero,
      giorno: r.giorno,
      vettore: r.vettore,
      mittente: r.mittente,
      creatoAt: r.creato_at,
      spedizioni: r.spedizioni,
      colli: r.colli,
    }));
}

/** Le giornate con spedizioni, dalla più recente: alimentano il menu del borderò. */
function giornate(limite = 30) {
  const conteggi = new Map();
  for (const r of db.prepare("SELECT creato_at, colli, bordero, mittente FROM spedizioni").all()) {
    const giorno = giornoLocale(r.creato_at);
    const g = conteggi.get(giorno) || { giorno, spedizioni: 0, colli: 0, liberi: 0, sedi: {} };
    g.spedizioni++;
    g.colli += r.colli;
    if (!r.bordero) g.liberi++;
    // Gli stessi conteggi per filiale: il borderò ne mostra una sola.
    const s = (g.sedi[r.mittente] = g.sedi[r.mittente] || { spedizioni: 0, liberi: 0 });
    s.spedizioni++;
    if (!r.bordero) s.liberi++;
    conteggi.set(giorno, g);
  }
  return [...conteggi.values()].sort((a, b) => b.giorno.localeCompare(a.giorno)).slice(0, limite);
}

const LIMITE_RICERCA = 50;

/* — anagrafiche: clienti (indirizzi di consegna) e fornitori (indirizzi di ritiro) —
   Le due tabelle hanno la stessa forma; ogni riga è un indirizzo, non un'azienda. */

const ANAGRAFICHE = { clienti: "clienti", fornitori: "fornitori" };
const tabellaAnagrafica = (tipo) => ANAGRAFICHE[tipo] || "clienti";
const CAMPI_ANAGRAFICA = ["codice", "ragione_sociale", "indirizzo", "cap_citta", "provincia", "piva"];

/** Ricerca: ogni parola deve comparire in nome, indirizzo, località, provincia, codice o
    P.IVA. Prima chi ha la ragione sociale che comincia con il testo cercato. */
function cercaAnagrafica(tabella, q, limite = LIMITE_RICERCA) {
  const query = String(q || "").trim();
  const { dove, valori } = condizioneRicerca(query, [
    "ragione_sociale", "cap_citta", "provincia", "indirizzo", "codice", "piva",
  ]);
  return db
    .prepare(
      `SELECT id, ${CAMPI_ANAGRAFICA.join(", ")} FROM ${tabella}
       WHERE ${dove}
       ORDER BY CASE WHEN ragione_sociale LIKE ? THEN 0 ELSE 1 END, ragione_sociale, cap_citta
       LIMIT ?`
    )
    .all(...valori, query.replace(/[%_]/g, "") + "%", limite);
}

const cercaClienti = (q, limite) => cercaAnagrafica("clienti", q, limite);

/** Una riga d'anagrafica scritta a mano: la ragione sociale è obbligatoria, la provincia
    va nel suo campo anche se è stata scritta in fondo alla località. */
function anagraficaValida(b) {
  const testo = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const { capCitta, provincia } = Costi.separaProvincia(testo(b.cap_citta, 120), testo(b.provincia, 2));
  const c = {
    codice: testo(b.codice, 40),
    ragione_sociale: testo(b.ragione_sociale, 160),
    indirizzo: testo(b.indirizzo, 200),
    cap_citta: capCitta,
    provincia,
    piva: testo(b.piva, 40),
  };
  if (!c.ragione_sociale) throw new ErroreHttp(400, "Manca la ragione sociale");
  if (testo(b.provincia, 3) && !provincia) throw new ErroreHttp(400, "La provincia è una sigla di due lettere");
  return c;
}

function aggiungiAnagrafica(tabella, c) {
  const ins = db
    .prepare(`INSERT INTO ${tabella} (${CAMPI_ANAGRAFICA.join(", ")}) VALUES (${CAMPI_ANAGRAFICA.map(() => "?").join(", ")})`)
    .run(...CAMPI_ANAGRAFICA.map((k) => c[k]));
  return Number(ins.lastInsertRowid);
}

/** Corregge una riga d'anagrafica. Spedizioni e ritiri già registrati tengono l'indirizzo
    con cui sono nati: l'etichetta stampata non cambia. */
function modificaAnagrafica(tabella, id, c) {
  const esito = db
    .prepare(`UPDATE ${tabella} SET ${CAMPI_ANAGRAFICA.map((k) => k + " = ?").join(", ")} WHERE id = ?`)
    .run(...CAMPI_ANAGRAFICA.map((k) => c[k]), id);
  if (!esito.changes) throw new ErroreHttp(404, "indirizzo inesistente");
}

function eliminaAnagrafica(tabella, id) {
  const esito = db.prepare(`DELETE FROM ${tabella} WHERE id = ?`).run(id);
  if (!esito.changes) throw new ErroreHttp(404, "indirizzo inesistente");
}

const contaRighe = (tabella) => db.prepare(`SELECT COUNT(*) n FROM ${tabella}`).get().n;
const contaClienti = () => contaRighe("clienti");

/** Risposta della schermata Anagrafica: le righe trovate e quante sono in tutto. */
const LIMITE_ANAGRAFICA = 300;
const datiAnagrafica = (tipo, q) => ({
  tipo: tabellaAnagrafica(tipo),
  righe: cercaAnagrafica(tabellaAnagrafica(tipo), q, LIMITE_ANAGRAFICA),
  totali: { clienti: contaRighe("clienti"), fornitori: contaRighe("fornitori") },
  totaleClienti: contaRighe("clienti"),
  limite: LIMITE_ANAGRAFICA,
});

/** Ritrova o aggiunge un indirizzo in anagrafica (clienti per le spedizioni, fornitori per
    i ritiri): se la quaterna nome + indirizzo + località + provincia c'è già, è la stessa
    sede e la si riusa; altrimenti si aggiunge una riga, senza mai sovrascriverne un'altra.
    Una sede nuova di un'azienda già nota si porta dietro il suo codice. */
function ritrovaOAggiungi(tabella, dati) {
  const esistente = db
    .prepare(
      `SELECT id, codice FROM ${tabella}
        WHERE ragione_sociale = ? COLLATE NOCASE
          AND indirizzo = ? COLLATE NOCASE
          AND cap_citta = ? COLLATE NOCASE
          AND provincia = ? COLLATE NOCASE`
    )
    .get(dati.ragione_sociale, dati.indirizzo, dati.cap_citta, dati.provincia);
  if (esistente) return { id: esistente.id, codice: esistente.codice, ...dati };

  const codice =
    db
      .prepare(`SELECT codice FROM ${tabella} WHERE ragione_sociale = ? COLLATE NOCASE AND codice <> '' LIMIT 1`)
      .get(dati.ragione_sociale)?.codice || "";
  const id = aggiungiAnagrafica(tabella, { ...dati, codice, piva: "" });
  return { id, codice, ...dati };
}

/** Il destinatario di una spedizione finisce in anagrafica clienti; restituisce la riga da
    mettere in etichetta. */
function salvaDestinatario(b) {
  const { capCitta, provincia } = Costi.separaProvincia(b.capCitta, b.provincia);
  const dati = {
    ragione_sociale: String(b.destinatario || "").trim(),
    indirizzo: String(b.indirizzo || "").trim(),
    cap_citta: capCitta,
    provincia,
  };
  if (!dati.ragione_sociale) throw Object.assign(new Error("Manca il destinatario"), { stato: 400 });
  return ritrovaOAggiungi("clienti", dati);
}

/** Ricerca per il modulo dei ritiri: prima i fornitori, poi i clienti (un'azienda può
    essere tutte e due le cose). */
function cercaFornitori(q) {
  const fornitori = cercaAnagrafica("fornitori", q, 30).map((r) => ({ ...r, tipo: "fornitore" }));
  const clienti = String(q || "").trim()
    ? cercaAnagrafica("clienti", q, 20).map((r) => ({ ...r, tipo: "cliente" }))
    : [];
  return fornitori.concat(clienti);
}

/** La sede di partenza proposta è di ciascun utente: quella che sceglie un collega non
    cambia quella degli altri. Chi non ne ha ancora scelta una parte dalla vecchia sede
    comune (se c'è) o dalla prima dell'elenco. */
const chiaveMittente = (utente) => "mittente:" + utente.id;

function stato(q, utente) {
  const sedi = db.prepare("SELECT nome FROM sedi ORDER BY ordine, id").all().map((r) => r.nome);
  const mittente =
    (utente && getImpostazione.get(chiaveMittente(utente))?.valore) ||
    getImpostazione.get("mittente")?.valore ||
    sedi[0] ||
    "";
  return {
    clienti: cercaClienti(q),
    totaleClienti: contaClienti(),
    limiteRicerca: LIMITE_RICERCA,
    sedi,
    mittente: sedi.includes(mittente) ? mittente : sedi[0] || "",
    vettori: db.prepare("SELECT nome FROM vettori ORDER BY ordine, id").all().map((r) => r.nome),
    storico: db.prepare(`${RIGA_SPEDIZIONE} ORDER BY id DESC LIMIT 200`).all().map(mappaSpedizione),
    bordero: elencoBordero(),
    giornate: giornate(),
    formato: [2, 4, 1].includes(Number(getImpostazione.get("formato")?.valore))
      ? Number(getImpostazione.get("formato").valore)
      : 2,
    prossimoCodice: prossimoCodice(),
    oggi: giornoLocale(new Date().toISOString()),
    utente: utente ? utentePerId(utente.id) : null,
    utenti: elencoUtenti(),
  };
}

/* — costi di spedizione — */

/* Si lavora su un vettore alla volta: tariffe e gasolio sono quelli della sua fattura,
   salvati per vettore. */

const chiaveTariffe = (vettore) => "tariffe:" + vettore;

/** Le tariffe del vettore, oppure quelle del foglio Excel se non sono ancora state cambiate. */
function tariffeDi(vettore) {
  try {
    const salvate = getImpostazione.get(chiaveTariffe(vettore))?.valore;
    if (salvate) return Costi.validaTariffe(JSON.parse(salvate));
  } catch (e) {
    console.error(`tariffe di ${vettore} non valide, uso quelle predefinite:`, e.message);
  }
  return Costi.TARIFFE_DEFAULT;
}

/** Il gasolio di tutti i vettori, { "TDE": { "2026-09": 144 }, … }. */
function gasolioTutti() {
  try {
    const g = JSON.parse(getImpostazione.get("gasolio")?.valore || "{}");
    return g && typeof g === "object" ? g : {};
  } catch {
    return {};
  }
}

const elencoVettori = () => db.prepare("SELECT nome FROM vettori ORDER BY ordine, id").all().map((r) => r.nome);

/** TDE è il vettore delle tariffe di partenza: in elenco può chiamarsi «TDE Trasporti». */
const eTde = (nome) => /^TDE\b/i.test(String(nome).trim());

/** Il vettore da mostrare: quello chiesto, altrimenti l'ultimo scelto, altrimenti TDE
    se c'è, altrimenti il primo dell'elenco. */
function vettoreCosti(richiesto) {
  if (richiesto) return richiesto;
  const vettori = elencoVettori();
  const ultimo = getImpostazione.get("vettore_costi")?.valore;
  if (ultimo && vettori.includes(ultimo)) return ultimo;
  return vettori.find(eTde) || vettori[0] || "";
}

/* — province scritte a mano, per località — */

/** località normalizzata → sigla. */
const provinceLocalita = () =>
  new Map(db.prepare("SELECT localita, provincia FROM province_localita").all().map((r) => [r.localita, r.provincia]));

/** Ricorda (o dimentica, con sigla vuota) la provincia di una località. Falso se la
    località è vuota: allora non c'è niente a cui legarla. */
function salvaProvinciaLocalita(capCitta, sigla) {
  const chiave = Costi.chiaveLocalita(capCitta);
  if (!chiave) return false;
  if (sigla) {
    db.prepare(
      `INSERT INTO province_localita (localita, provincia) VALUES (?, ?)
       ON CONFLICT(localita) DO UPDATE SET provincia = excluded.provincia`
    ).run(chiave, sigla);
  } else {
    db.prepare("DELETE FROM province_localita WHERE localita = ?").run(chiave);
  }
  return true;
}

/** La provincia usata nel calcolo: quella della riga, poi quella della località. */
const provinciaDi = (propria, capCitta, province) =>
  propria || province.get(Costi.chiaveLocalita(capCitta)) || "";

/** Le spedizioni del vettore nel periodo con i dati che servono al calcolo. Il calcolo
    lo fa l'interfaccia, con le stesse regole (app/costi.js). */
function datiCosti({ anno, mese, vettore }) {
  const v = vettoreCosti(vettore);
  const province = provinceLocalita();
  const tutte = db
    .prepare(
      `SELECT codice, creato_at, destinatario, cap_citta, provincia, ddt, peso, costo_fattura, provincia_costi
       FROM spedizioni WHERE vettore = ? ORDER BY creato_at, id`
    )
    .all(v)
    .map((r) => ({
      codice: r.codice,
      data: giornoLocale(r.creato_at),
      nome: r.destinatario,
      capCitta: r.cap_citta,
      ddt: r.ddt,
      peso: r.peso,
      costoFattura: r.costo_fattura,
      // Correzione a mano della riga, poi della località, poi il campo Provincia.
      provincia: provinciaDi(r.provincia_costi, r.cap_citta, province) || r.provincia,
    }));
  const ritiri = db
    .prepare(`${RIGA_RITIRO} WHERE vettore = ? ORDER BY data, id`)
    .all(v)
    .map((r) => mappaRitiro(r, province));
  const anni = new Set([new Date().getFullYear()]);
  for (const r of tutte) anni.add(Number(r.data.slice(0, 4)));
  for (const r of ritiri) anni.add(Number(r.data.slice(0, 4)));
  return {
    vettore: v,
    spedizioni: tutte.filter((r) => Costi.nelPeriodo(r.data, anno, mese)),
    ritiri: ritiri.filter((r) => Costi.nelPeriodo(r.data, anno, mese)),
    anni: [...anni].sort((a, b) => b - a),
    tariffe: tariffeDi(v),
    gasolio: gasolioTutti()[v] || {},
  };
}

/* — ricerca — */

/** Condizione SQL per una ricerca a parole: ogni parola deve comparire in almeno una
    delle colonne. Maiuscole e minuscole non contano. */
function condizioneRicerca(q, colonne) {
  const parole = String(q || "")
    .replace(/[%_]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8);
  if (!parole.length) return { dove: "1", valori: [] };
  const una = "(" + colonne.map((c) => `${c} LIKE ?`).join(" OR ") + ")";
  return {
    dove: parole.map(() => una).join(" AND "),
    valori: parole.flatMap((p) => colonne.map(() => "%" + p + "%")),
  };
}

const LIMITE_STORICO = 200;
const LIMITE_MESE = 2000; // un mese intero si mostra tutto (fino a questo tetto)

/** Un mese «AAAA-MM» valido, oppure "" (= tutti i mesi). */
const meseValido = (m) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || "")) ? String(m) : "");

/** Spedizioni che contengono il testo cercato (codice, DDT, cliente, località, vettore…),
    eventualmente di un mese solo. Il mese è quello della data locale di registrazione. */
function cercaSpedizioni(q, mese) {
  const { dove, valori } = condizioneRicerca(q, [
    "codice", "ddt", "destinatario", "indirizzo", "cap_citta", "provincia", "vettore", "bordero", "cliente_codice", "mittente",
  ]);
  if (!mese) {
    return db
      .prepare(`${RIGA_SPEDIZIONE} WHERE ${dove} ORDER BY id DESC LIMIT ?`)
      .all(...valori, LIMITE_STORICO)
      .map(mappaSpedizione);
  }
  // creato_at è in UTC: si prende un giorno in più ai due lati e si filtra sulla data locale.
  const [a, m] = mese.split("-").map(Number);
  const da = new Date(Date.UTC(a, m - 1, 1) - 86400000).toISOString();
  const a2 = new Date(Date.UTC(a, m, 1) + 86400000).toISOString();
  return db
    .prepare(`${RIGA_SPEDIZIONE} WHERE ${dove} AND creato_at >= ? AND creato_at < ? ORDER BY id DESC`)
    .all(...valori, da, a2)
    .map(mappaSpedizione)
    .filter((r) => giornoLocale(r.data).slice(0, 7) === mese)
    .slice(0, LIMITE_MESE);
}

/** I mesi che hanno spedizioni, dal più recente, con quante sono: alimentano il filtro. */
function mesiSpedizioni() {
  const conta = new Map();
  for (const r of db.prepare("SELECT creato_at FROM spedizioni").all()) {
    const mese = giornoLocale(r.creato_at).slice(0, 7);
    conta.set(mese, (conta.get(mese) || 0) + 1);
  }
  return [...conta.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([mese, n]) => ({ mese, n }));
}

/* — ritiri presso i fornitori — */

const RIGA_RITIRO = `SELECT id, numero, creato_at, data, vettore, fornitore, indirizzo, cap_citta, provincia,
                            riferimento, colli, peso, prezzo_netto, note, stato FROM ritiri`;

const mappaRitiro = (r, province) => ({
  id: r.id,
  numero: r.numero,
  data: r.data,
  vettore: r.vettore,
  fornitore: r.fornitore,
  indirizzo: r.indirizzo,
  capCitta: r.cap_citta,
  provinciaScritta: r.provincia,
  provincia: provinciaDi(r.provincia, r.cap_citta, province),
  riferimento: r.riferimento,
  colli: r.colli,
  peso: r.peso,
  prezzoNetto: r.prezzo_netto,
  note: r.note,
  stato: r.stato,
});

const STATI_RITIRO = ["richiesto", "ritirato"];

/** Controlla e ripulisce un ritiro scritto nel modulo. */
function ritiroValido(b) {
  const testo = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const data = String(b.data || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new ErroreHttp(400, "Manca la data del ritiro");
  const vettore = testo(b.vettore, 80);
  if (!vettore) throw new ErroreHttp(400, "Manca il vettore");
  const fornitore = testo(b.fornitore, 160);
  if (!fornitore) throw new ErroreHttp(400, "Manca il fornitore");
  if (testo(b.provincia, 3) && !/^[A-Za-z]{2}$/.test(testo(b.provincia, 3))) {
    throw new ErroreHttp(400, "La provincia è una sigla di due lettere");
  }
  // La provincia va nel suo campo, anche se è stata scritta in fondo alla località.
  const { capCitta, provincia } = Costi.separaProvincia(testo(b.capCitta, 120), testo(b.provincia, 2));
  const prezzo = Costi.numero(b.prezzoNetto);
  if (prezzo != null && (prezzo < 0 || prezzo > 1e6)) throw new ErroreHttp(400, "Prezzo netto non valido");
  return {
    data,
    vettore,
    fornitore,
    indirizzo: testo(b.indirizzo, 200),
    cap_citta: capCitta,
    provincia,
    riferimento: testo(b.riferimento, 80),
    colli: Math.max(1, Math.min(99, Number(b.colli) || 1)),
    peso: pesoValido(b.peso),
    prezzo_netto: prezzo == null ? null : Math.round(prezzo * 100) / 100,
    note: String(b.note ?? "").trim().slice(0, 1000),
    stato: STATI_RITIRO.includes(b.stato) ? b.stato : "richiesto",
  };
}

const CAMPI_RITIRO = [
  "data", "vettore", "fornitore", "indirizzo", "cap_citta", "provincia", "riferimento", "colli", "peso",
  "prezzo_netto", "note", "stato",
];

/** Il fornitore di un ritiro finisce nell'anagrafica fornitori (se non c'è già), così la
    volta dopo lo si ritrova cercandolo e il modulo si compila da solo. */
function ricordaFornitore(r) {
  ritrovaOAggiungi("fornitori", {
    ragione_sociale: r.fornitore,
    indirizzo: r.indirizzo,
    cap_citta: r.cap_citta,
    provincia: r.provincia,
  });
}

const creaRitiro = (r) =>
  inTransazione(() => {
    const { anno, seq } = prossimoSeq("ritiro");
    const numero = "RI-" + anno + "-" + String(seq).padStart(4, "0");
    db.prepare(
      `INSERT INTO ritiri (numero, creato_at, ${CAMPI_RITIRO.join(", ")})
       VALUES (?, ?, ${CAMPI_RITIRO.map(() => "?").join(", ")})`
    ).run(numero, new Date().toISOString(), ...CAMPI_RITIRO.map((c) => r[c]));
    ricordaFornitore(r);
    return numero;
  });

const aggiornaRitiro = (id, r) =>
  inTransazione(() => {
    if (!db.prepare("SELECT 1 FROM ritiri WHERE id = ?").get(id)) throw new ErroreHttp(404, "ritiro inesistente");
    db.prepare(`UPDATE ritiri SET ${CAMPI_RITIRO.map((c) => c + " = ?").join(", ")} WHERE id = ?`).run(
      ...CAMPI_RITIRO.map((c) => r[c]),
      id
    );
    ricordaFornitore(r);
  });

function eliminaRitiro(id) {
  const esito = db.prepare("DELETE FROM ritiri WHERE id = ?").run(id);
  if (!esito.changes) throw new ErroreHttp(404, "ritiro inesistente");
}

/** I ritiri (gli ultimi, o quelli che contengono il testo cercato, eventualmente di un mese
    solo), i mesi che ne hanno e le tariffe dei vettori per calcolarne il costo quando manca
    il prezzo netto. */
function datiRitiri(q, mese) {
  const province = provinceLocalita();
  const m = meseValido(mese);
  const { dove, valori } = condizioneRicerca(q, [
    "numero", "fornitore", "indirizzo", "cap_citta", "provincia", "riferimento", "vettore", "note",
  ]);
  const ritiri = db
    .prepare(
      `${RIGA_RITIRO} WHERE ${dove}${m ? " AND substr(data, 1, 7) = ?" : ""}
       ORDER BY data DESC, id DESC LIMIT ?`
    )
    .all(...valori, ...(m ? [m] : []), m ? LIMITE_MESE : 300)
    .map((r) => mappaRitiro(r, province));
  const mesi = db
    .prepare("SELECT substr(data, 1, 7) AS mese, COUNT(*) AS n FROM ritiri GROUP BY mese ORDER BY mese DESC")
    .all();
  const vettori = new Set(elencoVettori());
  for (const r of ritiri) vettori.add(r.vettore);
  const tariffe = {};
  for (const v of vettori) tariffe[v] = tariffeDi(v);
  return { ritiri, mesi, tariffe, oggi: giornoLocale(new Date().toISOString()) };
}

/** Periodo dalla query: anno e mese numerici oppure "tutti". */
function periodo(sp) {
  const anno = sp.get("anno") === "tutti" ? "tutti" : Number(sp.get("anno")) || new Date().getFullYear();
  const m = Number(sp.get("mese"));
  return { anno, mese: m >= 1 && m <= 12 ? m : "tutti", vettore: String(sp.get("vettore") || "").trim() };
}

/* — HTTP — */

const ELENCHI = {
  "/api/sedi": { tabella: "sedi", campo: "sedi", errore: "Serve almeno una sede" },
  "/api/vettori": { tabella: "vettori", campo: "vettori", errore: "Serve almeno un vettore" },
};

function leggiCorpo(req, limite = 20 * 1024 * 1024) {
  return new Promise((risolvi, rifiuta) => {
    let dati = "";
    req.on("data", (c) => {
      dati += c;
      if (dati.length > limite) {
        rifiuta(new Error("corpo troppo grande"));
        req.destroy();
      }
    });
    req.on("end", () => risolvi(dati));
    req.on("error", rifiuta);
  });
}

/** Il valore di un cookie della richiesta, o null. */
function cookie(req, nome) {
  for (const parte of String(req.headers.cookie || "").split(";")) {
    const i = parte.indexOf("=");
    if (i <= 0 || parte.slice(0, i).trim() !== nome) continue;
    try {
      return decodeURIComponent(parte.slice(i + 1).trim());
    } catch {
      // Valore non decodificabile (cookie manomesso o troncato): vale come «nessuna sessione».
      // Senza questa rete perfino /login risponderebbe 500 e il browser resterebbe chiuso fuori.
      return null;
    }
  }
  return null;
}

function json(res, code, body) {
  const testo = JSON.stringify(body);
  res.writeHead(code, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(testo),
  });
  res.end(testo);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".ico": "image/x-icon",
};

/** Impronta del contenuto di un file dell'app, per gli indirizzi versionati. */
function impronta(nome) {
  try {
    return crypto.createHash("sha1").update(fs.readFileSync(path.join(APP_DIR, nome))).digest("hex").slice(0, 10);
  } catch {
    return "0";
  }
}

/** Nelle pagine, script e fogli di stile diventano `app.js?v=<impronta>`: dopo un
    aggiornamento l'indirizzo cambia, e nessuna cache (browser o proxy davanti al
    server) può più servire la versione vecchia insieme alla pagina nuova. */
const versiona = (html) =>
  html.replace(/(src|href)="([\w.-]+\.(?:js|css))"/g, (_, attr, nome) => `${attr}="${nome}?v=${impronta(nome)}"`);

function servi(res, urlPath) {
  const rel = urlPath === "/" ? "index.html" : decodeURIComponent(urlPath).replace(/^\/+/, "");
  const file = path.resolve(APP_DIR, rel);
  if (!file.startsWith(APP_DIR + path.sep)) return json(res, 403, { errore: "vietato" });
  fs.readFile(file, (err, buf) => {
    if (err) return json(res, 404, { errore: "non trovato" });
    const html = path.extname(file) === ".html";
    res.writeHead(200, {
      "content-type": MIME[path.extname(file)] || "application/octet-stream",
      // Si può tenere una copia, ma va riconvalidata a ogni richiesta.
      "cache-control": "no-cache",
    });
    res.end(html ? versiona(buf.toString("utf8")) : buf);
  });
}

/* Pagina di accesso e fogli di stile che le servono: raggiungibili senza essere entrati. */
const PUBBLICI = new Set(["/login", "/login.html", "/app.css", "/nocturne.css"]);

function vaiA(res, dove) {
  res.writeHead(302, { location: dove });
  res.end();
}

/* — aggiornamenti in tempo reale —
   Ogni pagina aperta tiene una connessione a /api/eventi (Server-Sent Events). Quando
   qualcuno salva qualcosa, il server manda a tutti un avviso «cambio» con l'area
   toccata; i dati veri le pagine li rileggono dalle solite API. L'avviso non contiene
   dati, quindi non c'è niente da proteggere oltre alla sessione con cui ci si collega. */

const ascoltatori = new Set(); // { res, token }

function apriEventi(req, res, token) {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    // nginx: niente buffer, gli avvisi devono uscire subito.
    "x-accel-buffering": "no",
  });
  // Se la connessione cade il browser riprova da solo dopo 3 secondi.
  res.write("retry: 3000\n: collegato\n\n");
  const a = { res, token };
  ascoltatori.add(a);
  req.on("close", () => ascoltatori.delete(a));
}

/** Avvisa tutte le pagine aperte che `area` è cambiata. `client` è la pagina che ha
    fatto il cambio: lo ha già a schermo e l'avviso lo ignora. */
function annuncia(area, client) {
  if (!ascoltatori.size) return;
  const messaggio = `event: cambio\ndata: ${JSON.stringify({ area, client: client || "" })}\n\n`;
  for (const a of ascoltatori) a.res.write(messaggio);
}

/** L'area di una scrittura, dal suo indirizzo: /api/costi/tariffe → costi, … */
function areaDi(percorso) {
  const pezzo = percorso.split("/")[2] || "";
  return { clienti: "anagrafica", sedi: "elenchi", vettori: "elenchi" }[pezzo] || pezzo;
}

// Scritture che riguardano solo chi le fa: nessun altro deve rileggere niente.
const SCRITTURE_PERSONALI = new Set(["/api/login", "/api/logout", "/api/mittente", "/api/costi/vettore"]);

// Ogni 25 secondi una riga vuota tiene aperta la connessione attraverso i proxy, e chi
// non ha più una sessione valida (uscito, password cambiata, utente rimosso) viene staccato.
setInterval(() => {
  for (const a of ascoltatori) {
    if (!utenteDellaSessione(a.token)) {
      ascoltatori.delete(a);
      a.res.end();
    } else a.res.write(": ping\n\n");
  }
}, 25000).unref();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  // A risposta inviata: se era una scrittura andata a buon fine, lo si dice a tutti.
  if (req.method !== "GET" && url.pathname.startsWith("/api/") && !SCRITTURE_PERSONALI.has(url.pathname)) {
    res.on("finish", () => {
      if (res.statusCode < 400) annuncia(areaDi(url.pathname), String(req.headers["x-client"] || "").slice(0, 40));
    });
  }
  try {
    // Serve al HEALTHCHECK del container, che non ha una sessione: non espone dati.
    if (url.pathname === "/api/salute" && req.method === "GET") {
      return json(res, 200, { ok: true, utenti: contaUtenti() });
    }

    const utente = utenteDellaSessione(cookie(req, COOKIE_SESSIONE));

    if (url.pathname === "/api/login" && req.method === "POST") {
      const b = JSON.parse((await leggiCorpo(req, 4 * 1024)) || "{}");
      const u = accedi(b.utente, b.password);
      if (!u) return json(res, 401, { errore: "Utente o password non validi" });
      const token = creaSessione(u.id);
      res.setHeader(
        "set-cookie",
        `${COOKIE_SESSIONE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DURATA_SESSIONE}`
      );
      return json(res, 200, { utente: u });
    }

    if (url.pathname === "/api/logout" && req.method === "POST") {
      const token = cookie(req, COOKIE_SESSIONE);
      if (token) db.prepare("DELETE FROM sessioni WHERE token = ?").run(token);
      res.setHeader("set-cookie", `${COOKIE_SESSIONE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
      return json(res, 200, { uscito: true });
    }

    if (!utente) {
      if (url.pathname.startsWith("/api/")) return json(res, 401, { errore: "Sessione scaduta" });
      if (url.pathname === "/login") return servi(res, "/login.html");
      if (PUBBLICI.has(url.pathname)) return servi(res, url.pathname);
      return vaiA(res, "/login");
    }

    if (url.pathname === "/api/eventi" && req.method === "GET") {
      return apriEventi(req, res, cookie(req, COOKIE_SESSIONE));
    }

    // Chi è già dentro non ha motivo di rivedere il modulo di accesso.
    if (url.pathname === "/login" || url.pathname === "/login.html") return vaiA(res, "/");

    if (url.pathname === "/api/utenti" && req.method === "GET") {
      return json(res, 200, { utenti: elencoUtenti() });
    }

    if (url.pathname === "/api/utenti" && req.method === "POST") {
      const b = JSON.parse((await leggiCorpo(req, 4 * 1024)) || "{}");
      const nomeUtente = String(b.utente || "").trim();
      const password = String(b.password || "");
      if (!nomeUtente) return json(res, 400, { errore: "Manca il nome utente" });
      if (password.length < 4) return json(res, 400, { errore: "La password deve avere almeno 4 caratteri" });
      try {
        creaUtente({ utente: nomeUtente, nome: String(b.nome || "").trim(), password });
      } catch (e) {
        return json(res, e.stato || 400, { errore: e.message });
      }
      return json(res, 200, { stato: stato("", utente) });
    }

    if (url.pathname.startsWith("/api/utenti/") && (req.method === "PUT" || req.method === "DELETE")) {
      const id = Number(url.pathname.slice("/api/utenti/".length));
      if (!Number.isInteger(id) || id <= 0) return json(res, 400, { errore: "utente sconosciuto" });
      try {
        if (req.method === "DELETE") {
          eliminaUtente(id);
          return json(res, 200, { stato: stato("", utente), uscito: id === utente.id });
        }
        const b = JSON.parse((await leggiCorpo(req, 4 * 1024)) || "{}");
        const password = String(b.password || "");
        if (password && password.length < 4) {
          return json(res, 400, { errore: "La password deve avere almeno 4 caratteri" });
        }
        aggiornaUtente(id, { nome: String(b.nome || "").trim(), password });
        // Cambiando la propria password si chiudono anche le sessioni: si rientra.
        return json(res, 200, { stato: stato("", utente), uscito: Boolean(password) && id === utente.id });
      } catch (e) {
        return json(res, e.stato || 400, { errore: e.message });
      }
    }

    if (url.pathname === "/api/stato" && req.method === "GET") {
      return json(res, 200, stato(url.searchParams.get("q"), utente));
    }

    if (url.pathname === "/api/clienti" && req.method === "GET") {
      return json(res, 200, { clienti: cercaClienti(url.searchParams.get("q")), totaleClienti: contaClienti() });
    }

    if (url.pathname === "/api/fornitori" && req.method === "GET") {
      return json(res, 200, { risultati: cercaFornitori(url.searchParams.get("q")) });
    }

    if (url.pathname === "/api/anagrafica" && req.method === "GET") {
      return json(res, 200, datiAnagrafica(url.searchParams.get("tipo"), url.searchParams.get("q")));
    }

    if (url.pathname === "/api/anagrafica" && req.method === "POST") {
      const b = JSON.parse((await leggiCorpo(req, 16 * 1024)) || "{}");
      try {
        const id = aggiungiAnagrafica(tabellaAnagrafica(b.tipo), anagraficaValida(b));
        return json(res, 200, { id, ...datiAnagrafica(b.tipo, b.q) });
      } catch (e) {
        return json(res, e.stato || 400, { errore: e.message });
      }
    }

    if (url.pathname.startsWith("/api/anagrafica/") && (req.method === "PUT" || req.method === "DELETE")) {
      const id = Number(url.pathname.slice("/api/anagrafica/".length));
      if (!Number.isInteger(id) || id <= 0) return json(res, 400, { errore: "indirizzo sconosciuto" });
      try {
        if (req.method === "DELETE") {
          const tipo = url.searchParams.get("tipo");
          eliminaAnagrafica(tabellaAnagrafica(tipo), id);
          return json(res, 200, datiAnagrafica(tipo, url.searchParams.get("q")));
        }
        const b = JSON.parse((await leggiCorpo(req, 16 * 1024)) || "{}");
        modificaAnagrafica(tabellaAnagrafica(b.tipo), id, anagraficaValida(b));
        return json(res, 200, datiAnagrafica(b.tipo, b.q));
      } catch (e) {
        return json(res, e.stato || 400, { errore: e.message });
      }
    }

    if (url.pathname === "/api/clienti" && req.method === "POST") {
      const { csv } = JSON.parse((await leggiCorpo(req)) || "{}");
      const clienti = parseCsv(csv);
      if (!clienti.length) return json(res, 400, { errore: "Nessuna riga valida nel CSV" });
      importaClienti(clienti);
      return json(res, 200, { importati: clienti.length, stato: stato("", utente) });
    }

    if (ELENCHI[url.pathname] && req.method === "POST") {
      const { tabella, campo, errore } = ELENCHI[url.pathname];
      const corpo = JSON.parse((await leggiCorpo(req)) || "{}");
      const pulite = (Array.isArray(corpo[campo]) ? corpo[campo] : [])
        .map((s) => String(s).trim())
        .filter(Boolean)
        .filter((s, i, a) => a.indexOf(s) === i);
      if (!pulite.length) return json(res, 400, { errore });
      salvaElenco(tabella, pulite);
      return json(res, 200, { stato: stato("", utente) });
    }

    if (url.pathname === "/api/formato" && req.method === "POST") {
      const { formato } = JSON.parse((await leggiCorpo(req)) || "{}");
      const n = Number(formato);
      if (![2, 4, 1].includes(n)) return json(res, 400, { errore: "formato non previsto" });
      setImpostazione.run("formato", String(n));
      return json(res, 200, { formato: n });
    }

    if (url.pathname === "/api/mittente" && req.method === "POST") {
      const { mittente } = JSON.parse((await leggiCorpo(req)) || "{}");
      if (!mittente) return json(res, 400, { errore: "mittente mancante" });
      setImpostazione.run(chiaveMittente(utente), String(mittente));
      return json(res, 200, { mittente: String(mittente) });
    }

    if (url.pathname === "/api/spedizioni" && req.method === "POST") {
      const b = JSON.parse((await leggiCorpo(req)) || "{}");
      if (!b.vettore || !b.mittente) return json(res, 400, { errore: "dati incompleti" });
      const ddt = ddtValido(b.ddt);
      if (!ddt) return json(res, 400, { errore: "Manca il numero DDT" });
      if (!pesoValido(b.peso)) return json(res, 400, { errore: "Manca il peso in kg" });
      let c;
      try {
        c = salvaDestinatario(b);
      } catch (e) {
        return json(res, e.stato || 400, { errore: e.message });
      }
      const codice = creaSpedizione({
        vettore: String(b.vettore),
        mittente: String(b.mittente),
        cliente_codice: c.codice,
        destinatario: c.ragione_sociale,
        indirizzo: c.indirizzo,
        cap_citta: c.cap_citta,
        provincia: c.provincia,
        colli: Math.max(1, Math.min(99, Number(b.colli) || 1)),
        ddt,
        peso: pesoValido(b.peso),
      });
      return json(res, 200, { codice, stato: stato(b.q || "", utente) });
    }

    if (url.pathname.startsWith("/api/spedizioni/") && (req.method === "PUT" || req.method === "DELETE")) {
      const codice = decodeURIComponent(url.pathname.slice("/api/spedizioni/".length));
      try {
        if (req.method === "DELETE") {
          eliminaSpedizione(codice);
          return json(res, 200, { stato: stato(url.searchParams.get("q") || "", utente) });
        }
        const b = JSON.parse((await leggiCorpo(req)) || "{}");
        if (!b.vettore || !b.mittente) return json(res, 400, { errore: "dati incompleti" });
        const ddt = ddtValido(b.ddt);
        if (!ddt) return json(res, 400, { errore: "Manca il numero DDT" });
        if (!pesoValido(b.peso)) return json(res, 400, { errore: "Manca il peso in kg" });
        // Anche le correzioni fatte qui aggiornano l'anagrafica.
        const c = salvaDestinatario(b);
        aggiornaSpedizione(codice, {
          vettore: String(b.vettore),
          mittente: String(b.mittente),
          cliente_codice: c.codice,
          destinatario: c.ragione_sociale,
          indirizzo: c.indirizzo,
          cap_citta: c.cap_citta,
          provincia: c.provincia,
          colli: Math.max(1, Math.min(99, Number(b.colli) || 1)),
          ddt,
          peso: pesoValido(b.peso),
        });
        return json(res, 200, { codice, stato: stato(b.q || "", utente) });
      } catch (e) {
        return json(res, e.stato || 400, { errore: e.message });
      }
    }

    if (url.pathname === "/api/costi" && req.method === "GET") {
      return json(res, 200, datiCosti(periodo(url.searchParams)));
    }

    if (url.pathname === "/api/costi/vettore" && req.method === "POST") {
      const { vettore } = JSON.parse((await leggiCorpo(req, 4 * 1024)) || "{}");
      if (!vettore) return json(res, 400, { errore: "vettore mancante" });
      setImpostazione.run("vettore_costi", String(vettore));
      return json(res, 200, { vettore: String(vettore) });
    }

    if (url.pathname === "/api/costi/tariffe" && req.method === "POST") {
      const b = JSON.parse((await leggiCorpo(req, 256 * 1024)) || "{}");
      const vettore = String(b.vettore || "").trim();
      if (!vettore) return json(res, 400, { errore: "Le tariffe sono di un vettore: manca quale" });
      let tariffe;
      try {
        // «ripristina»: si torna alle tariffe del foglio Excel.
        tariffe = b.ripristina ? Costi.TARIFFE_DEFAULT : Costi.validaTariffe(b);
      } catch (e) {
        return json(res, 400, { errore: e.message });
      }
      setImpostazione.run(chiaveTariffe(vettore), JSON.stringify(tariffe));
      return json(res, 200, { tariffe });
    }

    if (url.pathname === "/api/costi/gasolio" && req.method === "POST") {
      const b = JSON.parse((await leggiCorpo(req, 4 * 1024)) || "{}");
      const vettore = String(b.vettore || "").trim();
      const anno = Number(b.anno);
      const mese = Number(b.mese);
      if (!vettore) return json(res, 400, { errore: "Il gasolio è di un vettore: manca quale" });
      if (!Number.isInteger(anno) || anno < 2000 || anno > 2100 || !(mese >= 1 && mese <= 12)) {
        return json(res, 400, { errore: "Il gasolio si indica per un mese preciso" });
      }
      const importo = Costi.numero(b.importo);
      if (importo != null && (importo < 0 || importo > 1e7)) return json(res, 400, { errore: "Importo non valido" });
      const tutti = gasolioTutti();
      const mesi = tutti[vettore] || {};
      const chiave = `${anno}-${String(mese).padStart(2, "0")}`;
      if (importo) mesi[chiave] = Math.round(importo * 100) / 100;
      else delete mesi[chiave];
      tutti[vettore] = mesi;
      setImpostazione.run("gasolio", JSON.stringify(tutti));
      return json(res, 200, { gasolio: mesi });
    }

    // Costo da fattura e provincia corretta: dati contabili, si cambiano anche a borderò chiuso.
    if (url.pathname.startsWith("/api/costi/spedizioni/") && req.method === "PUT") {
      const codice = decodeURIComponent(url.pathname.slice("/api/costi/spedizioni/".length));
      const b = JSON.parse((await leggiCorpo(req, 4 * 1024)) || "{}");
      if (!db.prepare("SELECT 1 FROM spedizioni WHERE codice = ?").get(codice)) {
        return json(res, 404, { errore: "spedizione inesistente" });
      }
      if ("costoFattura" in b) {
        const costo = Costi.numero(b.costoFattura);
        if (costo != null && (costo < 0 || costo > 1e6)) return json(res, 400, { errore: "Costo non valido" });
        db.prepare("UPDATE spedizioni SET costo_fattura = ? WHERE codice = ?").run(
          costo == null ? null : Math.round(costo * 100) / 100,
          codice
        );
      }
      if ("provincia" in b) {
        const sigla = String(b.provincia || "").trim().toUpperCase();
        if (sigla && !/^[A-Z]{2}$/.test(sigla)) return json(res, 400, { errore: "La provincia è una sigla di due lettere" });
        const { cap_citta } = db.prepare("SELECT cap_citta FROM spedizioni WHERE codice = ?").get(codice);
        if (salvaProvinciaLocalita(cap_citta, sigla)) {
          // La regola è della località: le correzioni fatte riga per riga verso la stessa
          // località (versione precedente) non devono più coprirla.
          const chiave = Costi.chiaveLocalita(cap_citta);
          const pulisci = db.prepare("UPDATE spedizioni SET provincia_costi = '' WHERE codice = ?");
          for (const r of db.prepare("SELECT codice, cap_citta FROM spedizioni WHERE provincia_costi <> ''").all()) {
            if (Costi.chiaveLocalita(r.cap_citta) === chiave) pulisci.run(r.codice);
          }
        } else {
          // Senza località la provincia resta della sola spedizione.
          db.prepare("UPDATE spedizioni SET provincia_costi = ? WHERE codice = ?").run(sigla, codice);
        }
      }
      return json(res, 200, { ok: true });
    }

    if (url.pathname === "/api/storico" && req.method === "GET") {
      return json(res, 200, {
        spedizioni: cercaSpedizioni(url.searchParams.get("q"), meseValido(url.searchParams.get("mese"))),
        mesi: mesiSpedizioni(),
      });
    }

    if (url.pathname === "/api/ritiri" && req.method === "GET") {
      return json(res, 200, datiRitiri(url.searchParams.get("q"), url.searchParams.get("mese")));
    }

    if (url.pathname === "/api/ritiri" && req.method === "POST") {
      const b = JSON.parse((await leggiCorpo(req, 64 * 1024)) || "{}");
      try {
        const numero = creaRitiro(ritiroValido(b));
        return json(res, 200, { numero, ...datiRitiri(b.q, b.mese) });
      } catch (e) {
        return json(res, e.stato || 400, { errore: e.message });
      }
    }

    if (url.pathname.startsWith("/api/ritiri/") && (req.method === "PUT" || req.method === "DELETE")) {
      const id = Number(url.pathname.slice("/api/ritiri/".length));
      if (!Number.isInteger(id) || id <= 0) return json(res, 400, { errore: "ritiro sconosciuto" });
      try {
        if (req.method === "DELETE") {
          eliminaRitiro(id);
          return json(res, 200, datiRitiri(url.searchParams.get("q"), url.searchParams.get("mese")));
        }
        const b = JSON.parse((await leggiCorpo(req, 64 * 1024)) || "{}");
        aggiornaRitiro(id, ritiroValido(b));
        return json(res, 200, datiRitiri(b.q, b.mese));
      } catch (e) {
        return json(res, e.stato || 400, { errore: e.message });
      }
    }

    if (url.pathname === "/api/spedizioni" && req.method === "GET") {
      const giorno = url.searchParams.get("giorno") || giornoLocale(new Date().toISOString());
      return json(res, 200, {
        giorno,
        spedizioni: spedizioniDelGiorno(giorno, url.searchParams.get("vettore") || "", url.searchParams.get("mittente") || ""),
      });
    }

    if (url.pathname === "/api/bordero" && req.method === "GET") {
      const numero = url.searchParams.get("numero");
      if (numero) {
        const b = borderoDettaglio(numero);
        return b ? json(res, 200, b) : json(res, 404, { errore: "borderò inesistente" });
      }
      return json(res, 200, { bordero: elencoBordero() });
    }

    if (url.pathname.startsWith("/api/bordero/") && req.method === "POST") {
      const numero = decodeURIComponent(url.pathname.slice("/api/bordero/".length));
      const b = JSON.parse((await leggiCorpo(req)) || "{}");
      const codici = (Array.isArray(b.codici) ? b.codici : []).map(String).filter(Boolean);
      if (!codici.length) return json(res, 400, { errore: "Nessuna spedizione selezionata" });
      try {
        aggiungiAlBordero(numero, codici);
      } catch (e) {
        return json(res, e.stato || 400, { errore: e.message });
      }
      return json(res, 200, { bordero: borderoDettaglio(numero), stato: stato("", utente) });
    }

    if (url.pathname === "/api/bordero" && req.method === "POST") {
      const b = JSON.parse((await leggiCorpo(req)) || "{}");
      const codici = (Array.isArray(b.codici) ? b.codici : []).map(String).filter(Boolean);
      if (!codici.length) return json(res, 400, { errore: "Nessuna spedizione selezionata" });
      if (!b.vettore || !b.mittente) return json(res, 400, { errore: "dati incompleti" });
      let numero;
      try {
        numero = creaBordero({
          codici,
          vettore: String(b.vettore),
          mittente: String(b.mittente),
          giorno: String(b.giorno || giornoLocale(new Date().toISOString())),
        });
      } catch (e) {
        return json(res, e.stato || 400, { errore: e.message });
      }
      return json(res, 200, { bordero: borderoDettaglio(numero), stato: stato("", utente) });
    }

    if (url.pathname.startsWith("/api/")) return json(res, 404, { errore: "endpoint sconosciuto" });
    if (req.method !== "GET") return json(res, 405, { errore: "metodo non consentito" });
    return servi(res, url.pathname);
  } catch (e) {
    console.error(e);
    return json(res, 500, { errore: "errore interno" });
  }
});

server.listen(PORT, () => {
  console.log("Etichette di spedizione — http://localhost:" + PORT + " (db: " + DB_PATH + ")");
});

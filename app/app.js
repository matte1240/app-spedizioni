const MAX_COLLI = 20;
const ATTESA_RICERCA = 180;

const stato = {
  tab: "nuova",
  risultati: [],
  totaleClienti: 0,
  limiteRicerca: 50,
  sedi: [],
  vettori: [],
  storico: [],
  mittente: "",
  vettore: "",
  sel: null, // destinatario in etichetta: cliente scelto dalla rubrica oppure scritto a mano
  listaRicerca: false, // l'elenco compare solo mentre si cerca, e si richiude alla scelta
  colli: 1,
  ddt: "",
  peso: "", // in kg, obbligatorio per registrare (le spedizioni vecchie possono non averlo)
  cerca: "",
  csv: "",
  sediTesto: "",
  vettoriTesto: "",
  formato: 2, // etichette per pagina: 2 o 4 su foglio A4, oppure 1 su modulo 4×4" (etichettatrice)
  prossimoCodice: "",
  ristampa: null,
  modifica: null, // spedizione dello storico aperta in modifica: { codice }
  messaggio: null,
  messaggioDove: null, // dove mostrarlo: csv, sedi, vettori, storico
  // borderò
  oggi: "",
  bGiorno: "",
  bVettore: "",
  bSede: "", // filiale del borderò: le spedizioni di sedi diverse non si mescolano
  bSpedizioni: [],
  bSel: [],
  bAperto: null,
  bNota: null, // avviso sul borderò aperto (es. righe aggiunte, da ristampare)
  bVista: "bordero", // cosa mostra e stampa l'anteprima: "bordero" o "etichette"
  giornate: [],
  bordero: [],
  // utenti
  utente: null, // chi è collegato
  utenti: [],
  uNuovo: { utente: "", nome: "", password: "" },
  uModifica: null, // { id, nome, password }
  // ricerca nello storico: vuota = le ultime spedizioni
  sCerca: "",
  sRisultati: null, // spedizioni trovate, null finché non si cerca
  sAttesa: false, // ricerca partita, risposta non ancora arrivata
  sMese: "", // filtro per mese «AAAA-MM», vuoto = tutti
  sMesi: [], // mesi che hanno spedizioni: [{ mese, n }]
  // ritiri presso i fornitori
  rDati: null, // { ritiri, tariffe, oggi } dal server
  rCerca: "",
  rMese: "", // filtro per mese «AAAA-MM», vuoto = tutti
  // anagrafica
  aCerca: "",
  aTipo: "clienti", // "clienti" o "fornitori"
  aDati: null, // { tipo, righe, totali, totaleClienti, limite } dal server
  aModifica: null, // riga in modifica: { id (null se nuova), codice, ragione_sociale, indirizzo, cap_citta, provincia, piva }
  rModulo: null, // ritiro nel modulo (nuovo o in modifica)
  rCercaForn: "", // ricerca del fornitore in anagrafica, nel modulo
  rTrovati: [], // fornitori (e clienti) trovati

  // costi
  cVista: "analisi", // "analisi" o "tariffe"
  cAnno: null, // numero o "tutti"; parte dall'anno corrente
  cMese: null, // 1-12 o "tutti"; parte dal mese corrente
  cVettore: "", // vuoto finché il server non propone l'ultimo usato
  cDati: null, // { vettore, spedizioni, anni, tariffe, gasolio } dal server
  cTipo: "entrambi",
  cFiltro: "tutte", // dettaglio: "tutte" o "controllare"
  cBozza: null, // tariffe in modifica
};

/* Ripiego se il foglio non si può misurare: l'ultima pagina porta anche totali e
   firme, quindi contiene meno righe. */
const RIGHE_PAGINA = 13;
const RIGHE_ULTIMA = 10;

/* Un millimetro in pixel CSS: il foglio è disegnato in millimetri, il layout misura in pixel. */
const MM = 96 / 25.4;

/** Confronto fra testi dell'anagrafica: spazi ai bordi e maiuscole non contano. */
const ugualeTesto = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

/** Un destinatario ancora da compilare: il modulo parte vuoto, non sul primo cliente. */
const destinatarioVuoto = () => ({ id: null, codice: "", ragione_sociale: "", indirizzo: "", cap_citta: "", provincia: "" });

/** La località da mostrare, con la provincia fra parentesi: «33017 TARCENTO (UD)». */
const localita = (capCitta, provincia) => Costi.localitaCompleta(capCitta, provincia);

/** La provincia da proporre nel campo Prov. quando è vuoto: la sigla in fondo alla località
    o, per Friuli e Veneto, quella del CAP. */
function provinciaProposta(capCitta) {
  return Costi.separaProvincia(capCitta, "").provincia || Costi.provinciaDaCap(capCitta);
}

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const view = document.getElementById("view");

/** L'esito dell'ultima azione, mostrato solo accanto ai bottoni che l'hanno prodotto. */
const nota = (dove) =>
  stato.messaggio && stato.messaggioDove === dove
    ? `<p class="note text-muted">${esc(stato.messaggio)}</p>`
    : "";

/** Registra l'esito di un'azione e il punto dell'interfaccia in cui mostrarlo. */
function segnala(dove, testo) {
  stato.messaggioDove = dove;
  stato.messaggio = testo;
}

/** Identifica questa pagina negli avvisi in tempo reale: i cambi fatti da qui sono già a
    schermo e non vanno riletti. */
const ID_PAGINA = Math.random().toString(36).slice(2, 12);

async function api(path, opzioni) {
  // L'ambiente di prova (demo/) sostituisce il backend con uno locale al browser.
  if (window.apiLocale) return window.apiLocale(path, opzioni);
  const res = await fetch(path, {
    headers: { "content-type": "application/json", "x-client": ID_PAGINA },
    ...opzioni,
  });
  // Sessione finita (scaduta, chiusa altrove): si torna al modulo di accesso.
  if (res.status === 401) {
    tornaAlLogin();
    throw new Error("Sessione scaduta");
  }
  const dati = await res.json();
  if (!res.ok) throw new Error(dati.errore || "errore di rete");
  return dati;
}

function applicaStato(s) {
  stato.risultati = s.clienti;
  stato.totaleClienti = s.totaleClienti;
  stato.limiteRicerca = s.limiteRicerca ?? stato.limiteRicerca;
  stato.sedi = s.sedi;
  stato.vettori = s.vettori;
  stato.storico = s.storico;
  stato.mittente = s.mittente;
  stato.prossimoCodice = s.prossimoCodice;
  if (FORMATI.includes(s.formato)) stato.formato = s.formato;
  stato.sediTesto = s.sedi.join("\n");
  stato.vettoriTesto = s.vettori.join("\n");
  stato.bordero = s.bordero || [];
  stato.giornate = s.giornate || [];
  stato.oggi = s.oggi || stato.oggi;
  if (!stato.bGiorno) stato.bGiorno = stato.oggi;
  if (!stato.vettore || !s.vettori.includes(stato.vettore)) stato.vettore = s.vettori[0] || "";
  if (!stato.bVettore || !s.vettori.includes(stato.bVettore)) stato.bVettore = s.vettori[0] || "";
  if (!stato.bSede || !s.sedi.includes(stato.bSede)) stato.bSede = s.mittente || s.sedi[0] || "";
  if (!stato.sel) stato.sel = destinatarioVuoto();
  if (s.utente) stato.utente = s.utente;
  if (s.utenti) stato.utenti = s.utenti;
}

/* — formattazione — */

function dataBreve(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function dataOggi() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** La data di una spedizione registrata, gg/mm/aaaa. */
function dataCompleta(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function etichette(codice) {
  const c = stato.sel;
  const out = [];
  for (let i = 0; i < stato.colli; i++) {
    out.push({
      codiceCliente: c ? c.codice : "",
      nome: c ? c.ragione_sociale : "—",
      indirizzo: c ? c.indirizzo : "",
      capCitta: c ? localita(c.cap_citta, c.provincia) : "",
      codice,
      vettore: stato.vettore,
      ddt: stato.ddt.trim(),
      peso: pesoTesto(String(stato.peso).replace(",", ".")),
      mittente: "Da: " + stato.mittente + " · " + dataOggi(),
      collo: `${i + 1} / ${stato.colli}`,
    });
  }
  return out;
}

/** Il peso per gli elenchi e i documenti: vuoto se non indicato. */
function pesoTesto(kg) {
  const n = Number(kg);
  if (!Number.isFinite(n) || n <= 0) return "";
  return n.toLocaleString("it-IT", { maximumFractionDigits: 3 }) + " kg";
}

/** Le etichette di più spedizioni registrate, una per collo e tutte di fila:
    impaginate due per foglio resta al massimo mezzo foglio libero in fondo. */
function etichetteDaSpedizioni(righe) {
  const out = [];
  for (const r of righe) {
    for (let i = 0; i < r.colli; i++) {
      out.push({
        codiceCliente: r.clienteCodice,
        nome: r.nome,
        indirizzo: r.indirizzo,
        capCitta: localita(r.capCitta, r.provincia),
        codice: r.codice,
        vettore: r.vettore,
        ddt: r.ddt || "",
        peso: pesoTesto(r.peso),
        mittente: "Da: " + r.mittente + " · " + dataCompleta(r.data),
        collo: `${i + 1} / ${r.colli}`,
      });
    }
  }
  return out;
}

/** I formati di stampa: 2 o 4 etichette per foglio A4, oppure 1 per pagina sui moduli
    da 4 × 4 pollici (101,6 mm) dell'etichettatrice. */
const FORMATI = [2, 4, 1];
const NOME_FORMATO = { 2: "2 per foglio", 4: "4 per foglio", 1: "Etichettatrice 4×4″" };

/** L'altezza in mm di una pagina nel formato scelto, per dimensionare l'anteprima. */
const altezzaPagina = () => (stato.formato === 1 ? 101.6 : 297);

/** «3 fogli A4» oppure, per l'etichettatrice, «3 moduli 4×4″». */
const testoPagine = (n) =>
  stato.formato === 1
    ? `${n} ${n === 1 ? "modulo 4×4″" : "moduli 4×4″"}`
    : `${n} ${n === 1 ? "foglio A4" : "fogli A4"}`;

/** Divide le etichette nelle pagine, secondo il formato scelto (2 o 4 per foglio A4, 1 per modulo 4×4). */
function fogli(labels) {
  const per = stato.formato;
  const out = [];
  for (let i = 0; i < labels.length; i += per) {
    out.push(Array.from({ length: per }, (_, k) => labels[i + k] || null));
  }
  return out.length ? out : [Array.from({ length: per }, () => null)];
}

/** I fogli pronti per il markup: ogni foglio porta la classe del formato. */
const htmlFogli = (sheets) =>
  sheets
    .map((sh) => `<div class="sheet foglio-${stato.formato}">${sh.map(htmlSlot).join("")}</div>`)
    .join("");

/** La scelta del formato, accanto all'anteprima: dipende dai fogli adesivi che si hanno. */
const htmlChipsFormato = () =>
  FORMATI.map(
      (n) =>
        `<button class="chip" type="button" aria-pressed="${n === stato.formato}" data-formato="${n}">${NOME_FORMATO[n]}</button>`
    )
    .join("");

/* — render — */

function htmlSlot(l) {
  if (!l) return `<div class="slot"><div class="slot-empty">Slot libero</div></div>`;
  return `
    <div class="slot">
      <div class="label-head">
        <div>
          <div class="label-kicker">Vettore</div>
          <div class="label-vettore">${esc(l.vettore)}</div>
        </div>
        <div class="label-rif">
          <span class="label-codice">${esc(l.codice)}</span>
          ${l.ddt ? `<span class="label-ddt">DDT ${esc(l.ddt)}</span>` : ""}
        </div>
      </div>
      <div class="label-dest">
        <div class="label-kicker">Destinatario${l.codiceCliente ? " · cliente " + esc(l.codiceCliente) : ""}</div>
        <div class="label-nome">${esc(l.nome)}</div>
        <div class="label-sede">${esc(l.indirizzo)}</div>
        <div class="label-sede">${esc(l.capCitta)}</div>
      </div>
      <div class="label-foot">
        <span class="label-mittente">${esc(l.mittente)}</span>
        ${l.peso ? `<span class="label-peso">${esc(l.peso)}</span>` : ""}
        <span class="label-collo">${esc(l.collo)}</span>
      </div>
    </div>`;
}

/** Il codice in anteprima: quello in modifica, quello in ristampa, o il prossimo libero. */
function codiceCorrente() {
  if (stato.modifica) return stato.modifica.codice;
  if (stato.ristampa) return stato.ristampa.codice;
  return stato.prossimoCodice;
}

function htmlAnteprima() {
  const codice = codiceCorrente();
  const sheets = fogli(etichette(codice));
  const altezza = Math.round(sheets.length * altezzaPagina() * 3.7795 * 0.55 + (sheets.length - 1) * 18);
  return `
    <div class="preview-col">
      <div class="preview-head">
        <div class="chips">${htmlChipsFormato()}</div>
        <span class="text-muted" style="font-size:12px">${esc(codice)}</span>
      </div>
      <div class="anteprima-scroll">
        <div class="print-scale" style="height:${altezza}px">
          <div class="print-area">${htmlFogli(sheets)}</div>
        </div>
      </div>
    </div>`;
}

function htmlContatto(c) {
  const scelto = stato.sel && stato.sel.id === c.id;
  return `
    <button class="contact" type="button" data-cliente="${c.id}" aria-selected="${!!scelto}">
      <span class="contact-text">
        <span class="contact-name">${esc(c.ragione_sociale)}</span>
        <span class="contact-sede">${esc([c.indirizzo, localita(c.cap_citta, c.provincia)].filter(Boolean).join(" · "))}</span>
      </span>
      <span class="contact-mark">${scelto ? "SELEZIONATO" : esc(c.codice)}</span>
    </button>`;
}

function htmlNuova() {
  const sheets = Math.ceil(stato.colli / stato.formato);
  const parziale = stato.risultati.length >= stato.limiteRicerca;
  const d = stato.sel || destinatarioVuoto();
  const aperta = stato.listaRicerca && !!stato.cerca.trim();
  // Senza ragione sociale, DDT o peso non si stampa e non si salva. La ristampa non
  // registra niente: vale anche per le spedizioni vecchie, nate senza peso.
  const pesoOk = Number(String(stato.peso).replace(",", ".")) > 0;
  const completo = !!d.ragione_sociale.trim() && !!stato.ddt.trim() && (pesoOk || !!stato.ristampa);
  return `
  <div class="nuova">
    <div class="form-col">
      <div>
        <h2 class="page-title">${stato.modifica ? "Modifica spedizione" : "Nuova etichetta"}</h2>
        <p class="page-sub text-muted">${
          stato.modifica
            ? "Stai correggendo " + esc(stato.modifica.codice) + ": il codice e la data restano quelli originali."
            : "Una etichetta per collo. Il numero progressivo è assegnato alla stampa."
        }</p>
      </div>

      <div class="field">
        <label>Vettore</label>
        <div class="chips">
          ${stato.vettori
            .map(
              (v) =>
                `<button class="chip" type="button" aria-pressed="${v === stato.vettore}" data-vettore="${esc(v)}">${esc(v)}</button>`
            )
            .join("")}
        </div>
      </div>

      <div class="field">
        <label for="mittente">Sede di partenza</label>
        <select class="input" id="mittente">
          ${stato.sedi
            .map((s) => `<option value="${esc(s)}"${s === stato.mittente ? " selected" : ""}>${esc(s)}</option>`)
            .join("")}
        </select>
      </div>

      <div class="campi-affiancati">
        <div class="field">
          <label for="ddt">Numero DDT</label>
          <input class="input" id="ddt" value="${esc(stato.ddt)}" placeholder="es. 1234">
        </div>
        <div class="field">
          <label for="peso">Peso (kg)</label>
          <input class="input" id="peso" value="${esc(stato.peso)}" inputmode="decimal" placeholder="es. 12,5">
        </div>
      </div>

      <div class="stack-10">
        <div class="row-between">
          <h6 class="section-label">Destinatario</h6>
          <span class="text-muted" style="font-size:12px">${stato.totaleClienti} indirizzi in anagrafica</span>
        </div>
        <input class="input" id="cerca" placeholder="Cerca in anagrafica per nome, città o codice…" value="${esc(
          stato.cerca
        )}" autocomplete="off">
        ${
          // L'elenco esce solo mentre si cerca: scelto il cliente si richiude.
          aperta
            ? `<div class="contact-list">
          ${
            stato.risultati.length
              ? stato.risultati.map(htmlContatto).join("")
              : `<div class="list-empty text-muted">Nessun cliente con questo nome: compila i campi qui sotto e
                 finirà in anagrafica.</div>`
          }
        </div>
        ${parziale ? `<p class="note text-muted">Primi ${stato.limiteRicerca} risultati — affina la ricerca.</p>` : ""}`
            : ""
        }
        <div class="field">
          <label for="dest-nome">Ragione sociale</label>
          <input class="input" id="dest-nome" value="${esc(d.ragione_sociale)}" placeholder="es. Rossi Srl">
        </div>
        <div class="field">
          <label for="dest-indirizzo">Indirizzo di consegna</label>
          <input class="input" id="dest-indirizzo" value="${esc(d.indirizzo)}" placeholder="es. Via Roma 1">
        </div>
        <div class="campi-affiancati campi-prov">
          <div class="field">
            <label for="dest-citta">CAP / Città</label>
            <input class="input" id="dest-citta" value="${esc(d.cap_citta)}" placeholder="es. 33100 Udine">
          </div>
          <div class="field">
            <label for="dest-provincia">Prov.</label>
            <input class="input input-prov-modulo" id="dest-provincia" maxlength="2" value="${esc(
              d.provincia || ""
            )}" placeholder="${esc(provinciaProposta(d.cap_citta))}">
          </div>
        </div>
        <div class="rubrica-actions">
          <button class="btn btn-ghost" type="button" id="svuota-dest">Svuota destinatario</button>
        </div>
        <p class="note text-muted">Conta l'indirizzo dove va la merce, non quello della sede legale. Un indirizzo
        nuovo viene aggiunto in anagrafica come sede a sé: le altre sedi dello stesso cliente restano dove sono.</p>
      </div>

      <div class="colli">
        <span class="colli-label">Numero colli</span>
        <div class="colli-controls">
          <button class="btn btn-secondary btn-icon" type="button" id="meno">−</button>
          <span class="colli-count">${stato.colli}</span>
          <button class="btn btn-secondary btn-icon" type="button" id="piu">+</button>
        </div>
      </div>

      <div class="stack-10">
        <p class="note text-muted">${stato.colli} ${stato.colli === 1 ? "etichetta" : "etichette"} · ${testoPagine(sheets)}${stato.ristampa ? " · ristampa di " + esc(stato.ristampa.codice) : ""}${
    d.ragione_sociale.trim() && !stato.ddt.trim() ? " · manca il numero DDT" : ""
  }${d.ragione_sociale.trim() && !pesoOk && !stato.ristampa ? " · manca il peso" : ""}</p>
        ${
          stato.modifica
            ? `<button class="btn btn-primary btn-block btn-stampa" type="button" id="aggiorna"${
                completo ? "" : " disabled"
              }>Salva modifiche</button>
               <button class="btn btn-secondary btn-block" type="button" id="aggiorna-stampa"${
                 completo ? "" : " disabled"
               }>Salva e ristampa</button>
               <button class="btn btn-ghost btn-block" type="button" id="annulla-modifica">Annulla</button>`
            : `<button class="btn btn-primary btn-block btn-stampa" type="button" id="stampa"${
                completo ? "" : " disabled"
              }>${stato.ristampa ? "Ristampa" : "Stampa"}</button>
               <button class="btn btn-secondary btn-block" type="button" id="salva"${
                 completo && !stato.ristampa ? "" : " disabled"
               }>Salva senza stampare</button>`
        }
        <p class="note text-muted">Nella finestra di stampa: scala 100% e margini «Nessuno», altrimenti le etichette non
        coincidono con la fustella del foglio adesivo.</p>
      </div>
    </div>
    ${htmlAnteprima()}
  </div>`;
}

/* — borderò — */

function dataItaliana(giorno) {
  const [a, m, g] = String(giorno || "").split("-");
  return g ? `${g}/${m}/${a}` : giorno;
}

/** Il menu delle giornate: quelle con spedizioni, più la data scelta se non ne ha. */
function opzioniGiornata() {
  const giorni = stato.giornate.slice();
  if (stato.bGiorno && !giorni.some((g) => g.giorno === stato.bGiorno)) {
    giorni.unshift({ giorno: stato.bGiorno, spedizioni: 0, colli: 0, liberi: 0 });
  }
  return giorni
    .map((tutte) => {
      // Si contano solo le spedizioni della filiale scelta.
      const g = { giorno: tutte.giorno, ...((tutte.sedi && tutte.sedi[stato.bSede]) || { spedizioni: 0, liberi: 0 }) };
      // Il giorno per esteso sta nel campo data accanto: qui l'etichetta resta corta.
      const etichetta = [
        g.giorno === stato.oggi ? "Oggi" : dataItaliana(g.giorno),
        g.spedizioni ? `${g.spedizioni} sped.` : "nessuna spedizione",
        g.liberi ? `${g.liberi} liber${g.liberi === 1 ? "a" : "e"}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return `<option value="${esc(g.giorno)}"${g.giorno === stato.bGiorno ? " selected" : ""}>${esc(etichetta)}</option>`;
    })
    .join("");
}

/** Il borderò mostrato: quello aperto, oppure la bozza con le spedizioni spuntate. */
function borderoCorrente() {
  if (stato.bAperto) return stato.bAperto;
  const righe = stato.bSpedizioni.filter((s) => stato.bSel.includes(s.codice));
  return {
    numero: "bozza",
    giorno: stato.bGiorno,
    vettore: stato.bVettore,
    mittente: stato.bSede,
    righe,
    colli: righe.reduce((n, r) => n + r.colli, 0),
    peso: righe.reduce((n, r) => n + (Number(r.peso) || 0), 0),
  };
}

/** Misura sul foglio vero quanto spazio resta alle righe e quanto è alta ciascuna:
    gli indirizzi lunghi vanno a capo, quindi le righe non sono tutte uguali. */
function misureBordero(b, righe) {
  const misura = document.createElement("div");
  misura.className = "print-area";
  misura.style.cssText = "position:absolute;left:-10000px;top:0;visibility:hidden";
  misura.innerHTML = htmlPaginaBordero(b, righe, 1, 1, 0);
  document.body.appendChild(misura);
  const alto = (sel) => {
    const el = misura.querySelector(sel);
    return el ? el.getBoundingClientRect().height : 0;
  };
  const altezze = [...misura.querySelectorAll(".bordero-table tbody tr")].map((tr) => tr.getBoundingClientRect().height);
  const gap = 5 * MM;
  // 297 mm meno i margini interni del foglio (14 sopra, 10 sotto) e un millimetro di sicurezza.
  const utile = (297 - 14 - 10 - 1) * MM;
  const normale = utile - alto(".bordero-head") - alto(".bordero-table thead") - alto(".bordero-pie") - 2 * gap;
  // L'ultima pagina porta anche totali e firme (che hanno 4 mm di stacco sopra).
  const ultima = normale - alto(".bordero-totali") - alto(".bordero-firme") - 4 * MM - 2 * gap;
  misura.remove();
  return { normale, ultima, altezze };
}

/** Divide le righe in pagine A4 riempiendo ogni foglio fino all'altezza disponibile,
    con totali e firme sull'ultima. */
function impagina(b, righe) {
  if (righe.length <= 1) return [righe];
  const { normale, ultima, altezze } = misureBordero(b, righe);
  if (!(ultima > 0) || altezze.length !== righe.length || altezze.some((h) => !(h > 0))) {
    return impaginaFissa(righe);
  }

  const blocchi = [];
  for (let inizio = 0; inizio < righe.length; ) {
    let fine = inizio;
    let usato = 0;
    while (fine < righe.length && (fine === inizio || usato + altezze[fine] <= normale)) {
      usato += altezze[fine];
      fine++;
    }
    blocchi.push([inizio, fine]);
    inizio = fine;
  }

  // Se sull'ultima pagina non ci stanno anche totali e firme, le righe di troppo passano
  // a una pagina nuova.
  const [inizioUltima, fineUltima] = blocchi[blocchi.length - 1];
  const somma = (da, a) => altezze.slice(da, a).reduce((n, h) => n + h, 0);
  if (somma(inizioUltima, fineUltima) > ultima) {
    let taglio = fineUltima;
    let usato = 0;
    while (taglio > inizioUltima && usato + altezze[taglio - 1] <= ultima) {
      usato += altezze[taglio - 1];
      taglio--;
    }
    if (taglio > inizioUltima) {
      blocchi[blocchi.length - 1] = [inizioUltima, taglio];
      blocchi.push([taglio, fineUltima]);
    } else {
      // Nemmeno una riga sta insieme a totali e firme: quelli vanno su una pagina da soli.
      blocchi.push([fineUltima, fineUltima]);
    }
  }

  return blocchi.map(([da, a]) => righe.slice(da, a));
}

/** Ripiego a numero fisso di righe, se la misura sul foglio non è possibile. */
function impaginaFissa(righe) {
  if (righe.length <= RIGHE_ULTIMA) return [righe];
  const prime = righe.slice(0, righe.length - RIGHE_ULTIMA);
  const quante = Math.ceil(prime.length / RIGHE_PAGINA);
  const per = Math.ceil(prime.length / quante);
  const pagine = [];
  for (let i = 0; i < prime.length; i += per) pagine.push(prime.slice(i, i + per));
  pagine.push(righe.slice(righe.length - RIGHE_ULTIMA));
  return pagine;
}

function htmlPaginaBordero(b, righe, pagina, pagine, primo) {
  const ultima = pagina === pagine;
  return `
    <div class="sheet bordero-sheet">
      <div class="bordero-head">
        <div>
          <div class="label-kicker">Borderò di consegna</div>
          <div class="bordero-numero">${esc(b.numero === "bozza" ? "BOZZA" : b.numero)}</div>
          <div class="bordero-filiale">Filiale ${esc(b.mittente)}</div>
        </div>
        <div class="bordero-meta">
          <div><span>Vettore</span><strong>${esc(b.vettore)}</strong></div>
          <div><span>Data</span><strong>${esc(dataItaliana(b.giorno))}</strong></div>
        </div>
      </div>
      <table class="bordero-table">
        <thead>
          <tr><th>#</th><th>Spedizione</th><th>DDT</th><th>Destinatario</th><th>Indirizzo</th><th>Località</th><th class="col-colli">Colli</th><th class="col-peso">Peso</th></tr>
        </thead>
        <tbody>
          ${
            righe.length
              ? righe
                  .map(
                    (r, i) => `
            <tr>
              <td>${primo + i + 1}</td>
              <td class="num">${esc(r.codice)}</td>
              <td class="num">${esc(r.ddt || "—")}</td>
              <td>${esc(r.nome)}</td>
              <td>${esc(r.indirizzo)}</td>
              <td>${esc(localita(r.capCitta, r.provincia))}</td>
              <td class="col-colli">${r.colli}</td>
              <td class="col-peso">${esc(pesoTesto(r.peso) || "—")}</td>
            </tr>`
                  )
                  .join("")
              : b.righe.length
              ? ""
              : `<tr><td colspan="8" class="bordero-vuoto">Nessuna spedizione selezionata</td></tr>`
          }
        </tbody>
      </table>
      ${
        ultima
          ? `<div class="bordero-totali">
               <span>Totale</span>
               <strong>${b.righe.length} ${b.righe.length === 1 ? "spedizione" : "spedizioni"} · ${b.colli} ${
              b.colli === 1 ? "collo" : "colli"
            }${pesoTesto(b.peso) ? " · " + esc(pesoTesto(b.peso)) : ""}</strong>
             </div>
             <div class="bordero-firme">
               <div class="firma"><span>Consegnato da</span><div class="riga-firma"></div></div>
               <div class="firma"><span>Ritirato da (autista) — data e ora</span><div class="riga-firma"></div></div>
             </div>`
          : ""
      }
      <div class="bordero-pie">
        <span>${esc(b.mittente)}</span>
        <span>Pagina ${pagina} di ${pagine}</span>
      </div>
    </div>`;
}

/** L'intestazione dell'anteprima: sceglie quale documento vedere e stampare. */
function htmlTestaAnteprima(descrizione) {
  return `
    <div class="preview-head">
      <div class="chips">
        <button class="chip" type="button" aria-pressed="${stato.bVista === "bordero"}" data-bvista="bordero">Borderò</button>
        <button class="chip" type="button" aria-pressed="${stato.bVista === "etichette"}" data-bvista="etichette">Etichette</button>
      </div>
      ${stato.bVista === "etichette" ? `<div class="chips">${htmlChipsFormato()}</div>` : ""}
      <span class="text-muted" style="font-size:12px">${esc(descrizione)}</span>
    </div>`;
}

/** Tutte le etichette delle spedizioni del borderò, di fila su fogli da due. */
function htmlAnteprimaEtichette(b) {
  const labels = etichetteDaSpedizioni(b.righe);
  const sheets = fogli(labels);
  const altezza = Math.round(sheets.length * altezzaPagina() * 3.7795 * 0.55 + (sheets.length - 1) * 18);
  const descrizione = labels.length
    ? `${labels.length} ${labels.length === 1 ? "etichetta" : "etichette"} · ${testoPagine(sheets.length)}`
    : "nessuna spedizione selezionata";
  return `
    <div class="preview-col">
      ${htmlTestaAnteprima(descrizione)}
      <div class="anteprima-scroll">
        <div class="print-scale" style="height:${altezza}px">
          <div class="print-area">${htmlFogli(sheets)}</div>
        </div>
      </div>
    </div>`;
}

function htmlAnteprimaBordero() {
  const b = borderoCorrente();
  if (stato.bVista === "etichette") return htmlAnteprimaEtichette(b);
  const pagine = impagina(b, b.righe);
  let primo = 0;
  const fogli = pagine.map((righe, i) => {
    const html = htmlPaginaBordero(b, righe, i + 1, pagine.length, primo);
    primo += righe.length;
    return html;
  });
  const altezza = Math.round(pagine.length * 297 * 3.7795 * 0.55 + (pagine.length - 1) * 18);
  return `
    <div class="preview-col">
      ${htmlTestaAnteprima(b.numero === "bozza" ? "non ancora generato" : b.numero)}
      <div class="anteprima-scroll">
        <div class="print-scale" style="height:${altezza}px">
          <div class="print-area">${fogli.join("")}</div>
        </div>
      </div>
    </div>`;
}

function htmlBordero() {
  const b = borderoCorrente();
  const disponibili = stato.bSpedizioni.filter((s) => !s.bordero);
  const tutteSpuntate = disponibili.length > 0 && disponibili.every((s) => stato.bSel.includes(s.codice));
  return `
  <div class="nuova">
    <div class="form-col">
      <div>
        <h2 class="page-title">Borderò</h2>
        <p class="page-sub text-muted">La distinta da consegnare all'autista: scegli filiale, vettore e giornata, spunta le
        spedizioni e stampa. Ogni borderò è di una sola filiale.</p>
      </div>

      <div class="field">
        <label>Filiale</label>
        <div class="chips">
          ${stato.sedi
            .map(
              (v) =>
                `<button class="chip" type="button" aria-pressed="${v === stato.bSede}" data-bsede="${esc(v)}">${esc(v)}</button>`
            )
            .join("")}
        </div>
      </div>

      <div class="field">
        <label>Vettore</label>
        <div class="chips">
          ${stato.vettori
            .map(
              (v) =>
                `<button class="chip" type="button" aria-pressed="${v === stato.bVettore}" data-bvettore="${esc(v)}">${esc(v)}</button>`
            )
            .join("")}
        </div>
      </div>

      <div class="field">
        <label for="giornata">Giornata</label>
        <div class="giornata-riga">
          <select class="input" id="giornata">
            ${opzioniGiornata()}
          </select>
          <input class="input" type="date" id="giorno" value="${esc(stato.bGiorno)}" title="Altra data">
        </div>
      </div>

      <div class="stack-10">
        <div class="row-between">
          <h6 class="section-label">Spedizioni</h6>
          ${
            disponibili.length
              ? `<button class="btn btn-ghost" type="button" id="spunta-tutte">${
                  tutteSpuntate ? "Deseleziona tutte" : "Seleziona tutte"
                }</button>`
              : ""
          }
        </div>
        <div class="contact-list">
          ${
            stato.bSpedizioni.length
              ? stato.bSpedizioni.map(htmlRigaSpedizione).join("")
              : `<div class="list-empty text-muted">Nessuna spedizione da ${esc(stato.bSede)} per ${esc(
                  stato.bVettore
                )} il ${esc(dataItaliana(stato.bGiorno))}.</div>`
          }
        </div>
      </div>

      <div class="colli">
        <span class="colli-label">${b.righe.length} ${b.righe.length === 1 ? "spedizione" : "spedizioni"}</span>
        <span class="colli-count">${b.colli} ${b.colli === 1 ? "collo" : "colli"}${
    pesoTesto(b.peso) ? " · " + esc(pesoTesto(b.peso)) : ""
  }</span>
      </div>

      <div class="stack-10">
        ${
          stato.bAperto
            ? `<p class="note text-muted">${
                stato.bNota
                  ? esc(stato.bNota)
                  : "Borderò " + esc(stato.bAperto.numero) +
                    " generato. Finché resta la giornata puoi ancora aggiungere spedizioni: dopo, ristampalo."
              }</p>
               ${
                 disponibili.length
                   ? `<button class="btn btn-primary btn-block" type="button" id="aggiungi-bordero"${
                       stato.bSel.length ? "" : " disabled"
                     }>Aggiungi al borderò${stato.bSel.length ? ` (${stato.bSel.length})` : ""}</button>`
                   : ""
               }
               <button class="btn ${
                 disponibili.length ? "btn-secondary" : "btn-primary"
               } btn-block btn-stampa" type="button" id="stampa-bordero">Stampa borderò</button>
               <button class="btn btn-secondary btn-block" type="button" id="stampa-etichette"${
                 b.colli ? "" : " disabled"
               }>Stampa etichette${b.colli ? ` (${b.colli})` : ""}</button>
               <button class="btn btn-ghost btn-block" type="button" id="nuovo-bordero">Prepara un altro borderò</button>`
            : `<p class="note text-muted">Le spedizioni inserite in un borderò non possono finire in un secondo borderò.
               Le etichette si stampano tutte di fila, due per foglio: nessun foglio sprecato a metà.</p>
               <button class="btn btn-primary btn-block btn-stampa" type="button" id="genera-bordero"${
                 stato.bSel.length ? "" : " disabled"
               }>Genera e stampa</button>
               <button class="btn btn-secondary btn-block" type="button" id="stampa-etichette"${
                 b.colli ? "" : " disabled"
               }>Stampa etichette${b.colli ? ` (${b.colli})` : ""}</button>`
        }
      </div>

      ${
        stato.bordero.length
          ? `<div class="stack-10">
               <h6 class="text-muted" style="margin:0">Borderò recenti</h6>
               <table class="table bordero-recenti">
                 <tbody>
                   ${stato.bordero
                     .map(
                       (r) => `
                     <tr>
                       <td class="num">${esc(r.numero)}</td>
                       <td class="text-muted">${esc(dataItaliana(r.giorno))}</td>
                       <td><span class="tag ${r.mittente === stato.bSede ? "tag-accent" : "tag-neutral"}">${esc(
                         r.mittente || "—"
                       )}</span></td>
                       <td>${esc(r.vettore)}<div class="text-muted bordero-conta">${r.spedizioni} sped. · ${r.colli} colli</div></td>
                       <td class="cell-right"><button class="btn btn-ghost" type="button" data-apri="${esc(r.numero)}">Apri</button></td>
                     </tr>`
                     )
                     .join("")}
                 </tbody>
               </table>
             </div>`
          : ""
      }
    </div>
    ${htmlAnteprimaBordero()}
  </div>`;
}

function htmlRigaSpedizione(s) {
  const inBordero = !!s.bordero;
  const spuntata = stato.bSel.includes(s.codice);
  return `
    <label class="contact riga-sped${inBordero ? " riga-usata" : ""}">
      <input type="checkbox" data-sped="${esc(s.codice)}"${spuntata ? " checked" : ""}${inBordero ? " disabled" : ""}>
      <span class="contact-text">
        <span class="contact-name">${esc(s.nome)}</span>
        <span class="contact-sede">${esc(s.codice)}${s.ddt ? " · DDT " + esc(s.ddt) : ""} · ${esc(localita(s.capCitta, s.provincia))}</span>
      </span>
      <span class="contact-mark">${
        inBordero
          ? esc(s.bordero)
          : s.colli + (s.colli === 1 ? " collo" : " colli") + (pesoTesto(s.peso) ? " · " + esc(pesoTesto(s.peso)) : "")
      }</span>
    </label>`;
}

/** «2026-12» → «dicembre 2026». */
const nomeMese = (mese) => {
  const [a, m] = String(mese).split("-");
  return Costi.MESI[Number(m) - 1] ? Costi.MESI[Number(m) - 1].toLowerCase() + " " + a : mese;
};

/** Il menu dei mesi per filtrare un elenco: i mesi che hanno dati, con quanti sono. */
function htmlFiltroMese(id, scelto, mesi) {
  const elenco = mesi.slice();
  if (scelto && !elenco.some((x) => x.mese === scelto)) elenco.unshift({ mese: scelto, n: 0 });
  return `
    <select class="input filtro-mese" id="${id}" title="Filtra per mese">
      <option value=""${scelto ? "" : " selected"}>Tutti i mesi</option>
      ${elenco
        .map(
          (x) =>
            `<option value="${esc(x.mese)}"${x.mese === scelto ? " selected" : ""}>${esc(
              nomeMese(x.mese).replace(/^./, (c) => c.toUpperCase())
            )} · ${x.n}</option>`
        )
        .join("")}
    </select>`;
}

/** Lo storico è filtrato se c'è una ricerca o un mese scelto. */
const storicoFiltrato = () => !!(stato.sCerca.trim() || stato.sMese);

/** Le spedizioni mostrate nello storico: quelle trovate, oppure le ultime registrate. */
const righeStorico = () => (storicoFiltrato() && stato.sRisultati ? stato.sRisultati : stato.storico);

/** Una spedizione per codice, fra le ultime registrate e quelle trovate cercando. */
const trovaSpedizione = (codice) =>
  stato.storico.find((x) => x.codice === codice) || (stato.sRisultati || []).find((x) => x.codice === codice);

function htmlStorico() {
  const righe = righeStorico();
  const cercando = storicoFiltrato();
  const nelMese = stato.sMese ? " a " + nomeMese(stato.sMese) : "";
  return `
  <div class="storico">
    <h2 class="page-title">Storico</h2>
    <p class="page-sub text-muted">Ristampa riapre i dati nel modulo mantenendo il codice originale. Una spedizione si
    può correggere o eliminare finché non entra in un borderò.</p>
    <div class="cerca-riga">
      <input class="input" id="cerca-storico" type="search" autocomplete="off" value="${esc(stato.sCerca)}"
        placeholder="Cerca per DDT, cliente, località, codice, vettore, borderò…">
      ${htmlFiltroMese("mese-storico", stato.sMese, stato.sMesi)}
      <span class="text-muted cerca-conta">${
        cercando
          ? stato.sRisultati && !stato.sAttesa
            ? stato.sCerca.trim()
              ? `${!stato.sMese && righe.length >= 200 ? "prime 200" : righe.length} ${
                  righe.length === 1 ? "spedizione trovata" : "spedizioni trovate"
                }${nelMese}`
              : `${righe.length} ${righe.length === 1 ? "spedizione" : "spedizioni"}${nelMese}`
            : "ricerca…"
          : `ultime ${righe.length} spedizioni`
      }</span>
    </div>
    ${nota("storico")}
    ${
      righe.length
        ? `<table class="table">
      <thead><tr><th>Codice</th><th>DDT</th><th>Data</th><th>Vettore</th><th>Destinatario</th><th>Città</th><th>Colli</th><th>Peso</th><th>Borderò</th><th></th></tr></thead>
      <tbody>
        ${righe
          .map(
            (r) => `
          <tr>
            <td class="num">${esc(r.codice)}</td>
            <td class="num">${r.ddt ? esc(r.ddt) : "—"}</td>
            <td class="text-muted">${esc(dataBreve(r.data))}</td>
            <td><span class="tag tag-neutral">${esc(r.vettore)}</span></td>
            <td>${esc(r.nome)}</td>
            <td class="text-muted">${esc(localita(r.capCitta, r.provincia))}</td>
            <td>${r.colli}</td>
            <td class="num text-muted">${pesoTesto(r.peso) || "—"}</td>
            <td class="num text-muted">${r.bordero ? esc(r.bordero) : "—"}</td>
            <td class="cell-right azioni-riga">
              <button class="btn btn-ghost" type="button" data-ristampa="${esc(r.codice)}">Ristampa</button>
              <button class="btn btn-ghost" type="button" data-modifica="${esc(r.codice)}"${
              r.bordero ? ` disabled title="Già nel borderò ${esc(r.bordero)}"` : ""
            }>Modifica</button>
              <button class="btn btn-ghost btn-elimina" type="button" data-elimina="${esc(r.codice)}"${
              r.bordero ? ` disabled title="Già nel borderò ${esc(r.bordero)}"` : ""
            }>Elimina</button>
            </td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>`
        : `<p class="empty-state text-muted">${
            cercando
              ? stato.sCerca.trim()
                ? "Nessuna spedizione corrisponde alla ricerca."
                : "Nessuna spedizione" + nelMese + "."
              : "Nessuna spedizione registrata."
          }</p>`
    }
  </div>`;
}

function htmlRubrica() {
  const righe = stato.csv.split("\n").filter((r) => r.trim()).length;
  return `
  <div class="rubrica">
    <div class="rubrica-col">
      <div>
        <h2 class="page-title">Anagrafica</h2>
        <p class="page-sub text-muted">Importa i clienti da CSV: codice, ragione sociale, indirizzo, CAP / città, provincia
        (anche in fondo alla località, «33100 Udine-UD»: viene separata da sola), P.IVA.
        Ogni riga è un indirizzo di consegna: un cliente con più sedi ne occupa una per sede.</p>
      </div>
      <div class="field">
        <label for="csv">CSV</label>
        <textarea class="input csv-input" id="csv" placeholder="Codice;Ragione Sociale;Indirizzo;CAP / Citta';P.IVA">${esc(
          stato.csv
        )}</textarea>
      </div>
      <div class="rubrica-actions">
        <button class="btn btn-primary" type="button" id="importa"${righe ? "" : " disabled"}>Importa (${righe} righe)</button>
        <button class="btn btn-secondary" type="button" id="scegli-file">Apri file CSV…</button>
        <input type="file" id="file-csv" accept=".csv,.txt" hidden>
      </div>
      <p class="note text-muted">L'importazione sostituisce l'anagrafica corrente. Dal gestionale esporta in CSV (in Excel: <em>Salva con nome → CSV UTF-8</em>).${
        stato.messaggioDove === "csv" && stato.messaggio ? " " + esc(stato.messaggio) : ""
      }</p>

      <div class="field">
        <label for="sedi">Sedi di partenza (una per riga)</label>
        <textarea class="input sedi-input" id="sedi">${esc(stato.sediTesto)}</textarea>
      </div>
      <div class="rubrica-actions">
        <button class="btn btn-secondary" type="button" id="salva-sedi">Salva sedi</button>
      </div>
      ${nota("sedi")}

      <div class="field">
        <label for="vettori">Vettori (uno per riga)</label>
        <textarea class="input sedi-input" id="vettori">${esc(stato.vettoriTesto)}</textarea>
      </div>
      <div class="rubrica-actions">
        <button class="btn btn-secondary" type="button" id="salva-vettori">Salva vettori</button>
      </div>
      ${nota("vettori")}
      <p class="note text-muted">L'ordine è quello dei pulsanti nelle altre schermate. Le spedizioni
      già registrate tengono il vettore con cui sono nate, anche se qui lo togli.</p>
    </div>
    ${htmlListaAnagrafica()}
  </div>`;
}

/* — anagrafica: ricerca e modifica delle righe — */

const CAMPI_ANAGRAFICA = [
  ["codice", "Codice", "es. 2682"],
  ["ragione_sociale", "Ragione sociale", "es. Rossi Srl"],
  ["indirizzo", "Indirizzo", "es. Via Roma 1"],
  ["cap_citta", "CAP / Città", "es. 33100 Udine"],
  ["provincia", "Prov.", "UD"],
  ["piva", "P.IVA", ""],
];

const rigaAnagraficaVuota = () => ({
  id: null, codice: "", ragione_sociale: "", indirizzo: "", cap_citta: "", provincia: "", piva: "",
});

/** La riga in modifica (o quella nuova, in cima): campi al posto del testo. */
function htmlRigaAnagraficaModifica(m) {
  return `
    <tr class="riga-attiva">
      ${CAMPI_ANAGRAFICA.map(
        ([k, , ph]) =>
          `<td><input class="input input-cella input-anagrafica${k === "provincia" ? " input-prov" : ""}" id="a-${k}"${
            k === "provincia" ? ` maxlength="2"` : ""
          } value="${esc(m[k] || "")}" placeholder="${esc(k === "provincia" ? provinciaProposta(m.cap_citta) : ph)}"></td>`
      ).join("")}
      <td class="cell-right azioni-riga">
        <button class="btn btn-ghost" type="button" id="a-salva"${m.ragione_sociale.trim() ? "" : " disabled"}>Salva</button>
        <button class="btn btn-ghost" type="button" id="a-annulla">Annulla</button>
        ${m.id ? `<button class="btn btn-ghost btn-elimina" type="button" id="a-elimina">Elimina</button>` : ""}
      </td>
    </tr>`;
}

function htmlListaAnagrafica() {
  const d = stato.aDati;
  const m = stato.aModifica;
  const righe = d ? d.righe : [];
  const cercando = !!stato.aCerca.trim();
  const fornitori = stato.aTipo === "fornitori";
  const totali = (d && d.totali) || {};
  return `
    <div class="rubrica-list">
      <div class="row-between">
        <div class="chips">
          <button class="chip" type="button" aria-pressed="${!fornitori}" data-atipo="clienti">Clienti${
            totali.clienti != null ? ` (${totali.clienti})` : ""
          }</button>
          <button class="chip" type="button" aria-pressed="${fornitori}" data-atipo="fornitori">Fornitori${
            totali.fornitori != null ? ` (${totali.fornitori})` : ""
          }</button>
        </div>
        <button class="btn btn-secondary" type="button" id="a-nuovo"${m && !m.id ? " disabled" : ""}>${
          fornitori ? "Nuovo fornitore" : "Nuovo indirizzo"
        }</button>
      </div>
      <p class="note text-muted">${
        fornitori
          ? "Gli indirizzi di ritiro: si aggiungono da soli registrando un ritiro, e nel modulo dei ritiri si ritrovano cercandoli."
          : "Gli indirizzi di consegna: si aggiungono da soli registrando una spedizione, oppure importando il CSV."
      }</p>
      <div class="cerca-riga">
        <input class="input" id="cerca-anagrafica" type="search" autocomplete="off" value="${esc(stato.aCerca)}"
          placeholder="Cerca per nome, indirizzo, località, codice, P.IVA…">
        <span class="text-muted cerca-conta">${
          !d
            ? "caricamento…"
            : cercando
            ? `${righe.length >= d.limite ? "primi " + d.limite : righe.length} ${righe.length === 1 ? "trovato" : "trovati"}`
            : righe.length >= d.limite
            ? `primi ${d.limite} in ordine alfabetico`
            : ""
        }</span>
      </div>
      ${nota("anagrafica")}
      ${
        righe.length || (m && !m.id)
          ? `<table class="table costi-table">
        <thead><tr>${CAMPI_ANAGRAFICA.map(([, t]) => `<th>${esc(t)}</th>`).join("")}<th></th></tr></thead>
        <tbody>
          ${m && !m.id ? htmlRigaAnagraficaModifica(m) : ""}
          ${righe
            .map((c) =>
              m && m.id === c.id
                ? htmlRigaAnagraficaModifica(m)
                : `
            <tr>
              <td class="num text-muted">${esc(c.codice)}</td>
              <td>${esc(c.ragione_sociale)}</td>
              <td class="text-muted">${esc(c.indirizzo)}</td>
              <td class="text-muted">${esc(c.cap_citta)}</td>
              <td class="num">${esc(c.provincia || "")}</td>
              <td class="num text-muted">${esc(c.piva || "")}</td>
              <td class="cell-right azioni-riga">
                <button class="btn btn-ghost" type="button" data-amodifica="${c.id}">Modifica</button>
                <button class="btn btn-ghost" type="button" ${fornitori ? "data-usa-fornitore" : "data-usa"}="${c.id}" title="${
                  fornitori ? "Nuovo ritiro da questo fornitore" : "Nuova etichetta per questo indirizzo"
                }">Usa</button>
              </td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>`
          : `<p class="empty-state text-muted">${d ? (cercando ? "Nessun indirizzo corrisponde alla ricerca." : "Nessun indirizzo.") : ""}</p>`
      }
      <p class="note text-muted">Correggere una riga non cambia spedizioni e ritiri già registrati: tengono l'indirizzo
      con cui sono nati.</p>
    </div>`;
}

let giroAnagrafica = 0;
let timerAnagrafica = null;

async function caricaAnagrafica() {
  const giro = ++giroAnagrafica;
  try {
    const d = await api(
      "/api/anagrafica?tipo=" + stato.aTipo + "&q=" + encodeURIComponent(stato.aCerca.trim())
    );
    if (giro !== giroAnagrafica) return;
    stato.aDati = d;
    stato.totaleClienti = d.totaleClienti;
    if (stato.tab === "rubrica") render();
  } catch (err) {
    console.error(err);
  }
}

async function salvaAnagrafica() {
  const m = stato.aModifica;
  if (!m || !m.ragione_sociale.trim()) return;
  try {
    const d = await api(m.id ? "/api/anagrafica/" + m.id : "/api/anagrafica", {
      method: m.id ? "PUT" : "POST",
      body: JSON.stringify({ ...m, tipo: stato.aTipo, q: stato.aCerca.trim() }),
    });
    stato.aDati = d;
    stato.totaleClienti = d.totaleClienti;
    stato.aModifica = null;
    segnala("anagrafica", m.id ? `«${m.ragione_sociale.trim()}» aggiornato.` : `«${m.ragione_sociale.trim()}» aggiunto.`);
    ricercaDifferita();
  } catch (err) {
    segnala("anagrafica", "Non salvato: " + err.message);
  }
  render();
}

async function eliminaAnagrafica() {
  const m = stato.aModifica;
  if (!m || !m.id) return;
  if (!confirm(`Eliminare dall'anagrafica «${m.ragione_sociale}» — ${localita(m.cap_citta, m.provincia)}?`)) return;
  try {
    const d = await api(
      "/api/anagrafica/" + m.id + "?tipo=" + stato.aTipo + "&q=" + encodeURIComponent(stato.aCerca.trim()),
      { method: "DELETE" }
    );
    stato.aDati = d;
    stato.totaleClienti = d.totaleClienti;
    stato.aModifica = null;
    segnala("anagrafica", `«${m.ragione_sociale}» eliminato dall'anagrafica.`);
    ricercaDifferita();
  } catch (err) {
    segnala("anagrafica", "Non eliminato: " + err.message);
  }
  render();
}

view.addEventListener("click", (e) => {
  if (stato.tab !== "rubrica") return;
  const t = e.target;
  const tipo = t.closest("[data-atipo]");
  if (tipo) {
    if (stato.aTipo === tipo.dataset.atipo) return;
    stato.aTipo = tipo.dataset.atipo;
    stato.aModifica = null;
    stato.aDati = null;
    stato.messaggio = null;
    render();
    return caricaAnagrafica();
  }
  const usaForn = t.closest("[data-usa-fornitore]");
  if (usaForn) {
    const c = stato.aDati.righe.find((x) => x.id === Number(usaForn.dataset.usaFornitore));
    if (!c) return;
    // Un ritiro nuovo, già compilato con questo fornitore.
    stato.rModulo = null;
    if (stato.rDati) stato.rModulo = ritiroVuoto();
    stato.rFornitoreDaUsare = c;
    return vaiA("ritiri");
  }
  if (t.closest("#a-nuovo")) {
    stato.aModifica = rigaAnagraficaVuota();
    stato.messaggio = null;
    render();
    const campo = document.getElementById("a-ragione_sociale");
    if (campo) campo.focus();
    return;
  }
  const modifica = t.closest("[data-amodifica]");
  if (modifica) {
    const c = stato.aDati.righe.find((x) => x.id === Number(modifica.dataset.amodifica));
    if (c) stato.aModifica = { ...rigaAnagraficaVuota(), ...c };
    stato.messaggio = null;
    return render();
  }
  if (t.closest("#a-salva")) return salvaAnagrafica();
  if (t.closest("#a-elimina")) return eliminaAnagrafica();
  if (t.closest("#a-annulla")) {
    stato.aModifica = null;
    return render();
  }
});

view.addEventListener("input", (e) => {
  if (stato.tab !== "rubrica") return;
  const el = e.target;
  if (el.id === "cerca-anagrafica") {
    stato.aCerca = el.value;
    clearTimeout(timerAnagrafica);
    timerAnagrafica = setTimeout(caricaAnagrafica, ATTESA_RICERCA);
    return;
  }
  if (el.id && el.id.startsWith("a-") && stato.aModifica && el.id.slice(2) in stato.aModifica) {
    if (el.id === "a-provincia") el.value = el.value.toUpperCase();
    stato.aModifica[el.id.slice(2)] = el.value;
    const salva = document.getElementById("a-salva");
    if (salva) salva.disabled = !stato.aModifica.ragione_sociale.trim();
  }
});

// Invio salva la riga, Esc la abbandona.
view.addEventListener("keydown", (e) => {
  if (stato.tab !== "rubrica" || !stato.aModifica || !e.target.classList.contains("input-anagrafica")) return;
  if (e.key === "Enter") {
    e.preventDefault();
    salvaAnagrafica();
  } else if (e.key === "Escape") {
    stato.aModifica = null;
    render();
  }
});

/** Amministrazione utenti: chi entra nel portale. Tutti hanno gli stessi permessi. */
function htmlUtenti() {
  const m = stato.uModifica;
  const n = stato.uNuovo;
  return `
  <div class="utenti">
    <div class="utenti-col">
      <div>
        <h2 class="page-title">Utenti</h2>
        <p class="page-sub text-muted">Chi può entrare nel portale. Nessuna distinzione di permessi:
        ogni utente vede e fa le stesse cose.</p>
      </div>
      ${
        m
          ? `<h6 class="text-muted" style="margin:0">Modifica «${esc(m.utente)}»</h6>
      <div class="field">
        <label for="u-nome-mod">Nome e cognome</label>
        <input class="input" id="u-nome-mod" value="${esc(m.nome)}">
      </div>
      <div class="field">
        <label for="u-password-mod">Nuova password</label>
        <input class="input" id="u-password-mod" type="password" placeholder="Lascia vuoto per non cambiarla" value="${esc(
          m.password
        )}">
      </div>
      <div class="utenti-azioni">
        <button class="btn btn-primary" type="button" id="salva-utente">Salva</button>
        <button class="btn btn-secondary" type="button" id="annulla-utente">Annulla</button>
      </div>`
          : `<h6 class="text-muted" style="margin:0">Nuovo utente</h6>
      <div class="field">
        <label for="u-utente">Utente</label>
        <input class="input" id="u-utente" placeholder="es. mrossi" value="${esc(n.utente)}">
      </div>
      <div class="field">
        <label for="u-nome">Nome e cognome</label>
        <input class="input" id="u-nome" placeholder="es. Mario Rossi" value="${esc(n.nome)}">
      </div>
      <div class="field">
        <label for="u-password">Password</label>
        <input class="input" id="u-password" type="password" placeholder="almeno 4 caratteri" value="${esc(
          n.password
        )}">
      </div>
      <div class="utenti-azioni">
        <button class="btn btn-primary" type="button" id="crea-utente"${
          n.utente.trim() && n.password ? "" : " disabled"
        }>Aggiungi utente</button>
      </div>`
      }
      ${nota("utenti")}
      <p class="note text-muted">Cambiando la propria password si esce dal portale: si rientra con
      quella nuova.</p>
    </div>
    <div class="utenti-list">
      <h6 class="text-muted" style="margin:0">${stato.utenti.length} utent${
    stato.utenti.length === 1 ? "e" : "i"
  }</h6>
      <table class="table">
        <thead><tr><th>Utente</th><th>Nome</th><th>Creato</th><th></th></tr></thead>
        <tbody>
          ${stato.utenti
            .map((u) => {
              const sonoIo = stato.utente && stato.utente.id === u.id;
              return `
            <tr>
              <td>${esc(u.utente)} ${sonoIo ? `<span class="utente-io">tu</span>` : ""}</td>
              <td class="text-muted">${esc(u.nome)}</td>
              <td class="num text-muted">${esc(dataCompleta(u.creato_at))}</td>
              <td class="cell-right">
                <button class="btn btn-ghost" type="button" data-modifica-utente="${u.id}">Modifica</button>
                <button class="btn btn-ghost" type="button" data-elimina-utente="${u.id}"${
                stato.utenti.length > 1 ? "" : " disabled"
              }>Elimina</button>
              </td>
            </tr>`;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  </div>`;
}

function render() {
  const attivo = document.activeElement;
  const focusId = attivo && attivo.id;
  const caret = attivo && "selectionStart" in attivo ? attivo.selectionStart : null;

  const pagine = {
    storico: htmlStorico,
    rubrica: htmlRubrica,
    bordero: htmlBordero,
    utenti: htmlUtenti,
    costi: htmlCosti,
    ritiri: htmlRitiri,
    nuova: htmlNuova,
  };
  view.innerHTML = (pagine[stato.tab] || htmlNuova)();

  mostraUtente();

  document.querySelectorAll(".app-nav a").forEach((a) => {
    if (a.dataset.tab === stato.tab) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });

  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) {
      el.focus();
      if (caret != null && "setSelectionRange" in el) el.setSelectionRange(caret, caret);
    }
  }
}

/* — eventi — */

function vaiA(tab) {
  stato.tab = tab;
  if (location.hash !== "#" + tab) history.replaceState(null, "", "#" + tab);
  render();
  // Anche con un borderò aperto: nel frattempo possono essere nate altre spedizioni.
  if (tab === "bordero") caricaGiornata();
  if (tab === "costi") caricaCosti();
  if (tab === "ritiri") caricaRitiri();
  if (tab === "rubrica") caricaAnagrafica();
  // Si rilegge sempre: nel frattempo le spedizioni (e i mesi del filtro) possono essere cambiati.
  if (tab === "storico") cercaStorico(true);
}

/** Carica le spedizioni della giornata. Con `conserva` (aggiornamento in tempo reale) le
    spunte già messe restano: si aggiungono solo le spedizioni nuove, come all'apertura. */
async function caricaGiornata(conserva) {
  try {
    const r = await api(
      `/api/spedizioni?giorno=${encodeURIComponent(stato.bGiorno)}&vettore=${encodeURIComponent(
        stato.bVettore
      )}&mittente=${encodeURIComponent(stato.bSede)}`
    );
    const prima = new Set(stato.bSpedizioni.map((x) => x.codice));
    const libere = r.spedizioni.filter((x) => !x.bordero).map((x) => x.codice);
    stato.bSpedizioni = r.spedizioni;
    if (conserva) {
      stato.bSel = libere.filter((c) => stato.bSel.includes(c) || (!stato.bAperto && !prima.has(c)));
    } else {
      // Con un borderò aperto la spunta parte vuota: si aggiunge solo quello che si sceglie.
      stato.bSel = stato.bAperto ? [] : libere;
    }
    render();
  } catch (err) {
    console.error(err);
  }
}

document.querySelector(".app-nav").addEventListener("click", (e) => {
  const a = e.target.closest("a[data-tab]");
  if (!a) return;
  e.preventDefault();
  stato.messaggio = null;
  if (a.dataset.tab === "nuova") {
    stato.modifica = null;
    stato.ristampa = null;
  }
  vaiA(a.dataset.tab);
});

/** Cerca nello storico mentre si scrive: niente da premere, parte dopo una breve pausa.
    Arriva solo l'ultima risposta, così una ricerca lenta non sovrascrive quella dopo. */
let timerStorico = null;
let giroStorico = 0;
function cercaStorico(subito) {
  clearTimeout(timerStorico);
  const q = stato.sCerca.trim();
  const mese = stato.sMese;
  if (!q && !mese) {
    stato.sRisultati = null;
    stato.sAttesa = false;
  }
  timerStorico = setTimeout(
    async () => {
      const giro = ++giroStorico;
      try {
        const r = await api("/api/storico?q=" + encodeURIComponent(q) + "&mese=" + encodeURIComponent(mese));
        if (giro !== giroStorico) return;
        stato.sMesi = r.mesi || [];
        // Senza filtri la risposta sono le ultime spedizioni: valgono come elenco di base.
        if (q || mese) stato.sRisultati = r.spedizioni;
        else stato.storico = r.spedizioni;
        stato.sAttesa = false;
        if (stato.tab === "storico") render();
      } catch (err) {
        console.error(err);
      }
    },
    subito ? 0 : ATTESA_RICERCA
  );
}

let timerRicerca = null;
function ricercaDifferita() {
  clearTimeout(timerRicerca);
  timerRicerca = setTimeout(async () => {
    try {
      const r = await api("/api/clienti?q=" + encodeURIComponent(stato.cerca));
      stato.risultati = r.clienti;
      stato.totaleClienti = r.totaleClienti;
      render();
    } catch (err) {
      console.error(err);
    }
  }, ATTESA_RICERCA);
}

view.addEventListener("click", async (e) => {
  const t = e.target;

  const formato = t.closest("[data-formato]");
  if (formato) return cambiaFormato(Number(formato.dataset.formato));

  const vettore = t.closest("[data-vettore]");
  if (vettore) {
    stato.vettore = vettore.dataset.vettore;
    stato.ristampa = null;
    return render();
  }

  const contatto = t.closest("[data-cliente]");
  if (contatto) {
    const scelto = stato.risultati.find((c) => c.id === Number(contatto.dataset.cliente));
    if (scelto) stato.sel = { ...scelto };
    stato.ristampa = null;
    // Scelto il destinatario la ricerca ha finito il suo lavoro: si chiude.
    stato.listaRicerca = false;
    stato.cerca = "";
    ricercaDifferita();
    return render();
  }

  if (t.closest("#svuota-dest")) {
    stato.sel = destinatarioVuoto();
    stato.ristampa = null;
    stato.listaRicerca = false;
    return render();
  }

  if (t.closest("#piu")) {
    stato.colli = Math.min(MAX_COLLI, stato.colli + 1);
    stato.ristampa = null;
    return render();
  }
  if (t.closest("#meno")) {
    stato.colli = Math.max(1, stato.colli - 1);
    stato.ristampa = null;
    return render();
  }

  const bSede = t.closest("[data-bsede]");
  if (bSede) {
    stato.bSede = bSede.dataset.bsede;
    stato.bAperto = null;
    stato.bNota = null;
    stato.bVista = "bordero";
    render();
    return caricaGiornata();
  }

  const bVettore = t.closest("[data-bvettore]");
  if (bVettore) {
    stato.bVettore = bVettore.dataset.bvettore;
    stato.bAperto = null;
    stato.bNota = null;
    stato.bVista = "bordero";
    render();
    return caricaGiornata();
  }

  if (t.closest("#spunta-tutte")) {
    const disponibili = stato.bSpedizioni.filter((s) => !s.bordero);
    const tutte = disponibili.every((s) => stato.bSel.includes(s.codice));
    stato.bSel = tutte ? [] : disponibili.map((s) => s.codice);
    return render();
  }

  const bVista = t.closest("[data-bvista]");
  if (bVista) {
    stato.bVista = bVista.dataset.bvista;
    return render();
  }

  if (t.closest("#genera-bordero")) return generaBordero();
  if (t.closest("#aggiungi-bordero")) return aggiungiAlBordero();
  if (t.closest("#stampa-etichette")) {
    stato.bVista = "etichette";
    render();
    setTimeout(() => (window.stampaLocale || window.print)(), 60);
    return;
  }
  if (t.closest("#stampa-bordero")) {
    stato.bVista = "bordero";
    render();
    setTimeout(() => (window.stampaLocale || window.print)(), 60);
    return;
  }
  if (t.closest("#nuovo-bordero")) {
    stato.bAperto = null;
    stato.bNota = null;
    stato.bVista = "bordero";
    render();
    return caricaGiornata();
  }

  const apri = t.closest("[data-apri]");
  if (apri) {
    try {
      const b = await api("/api/bordero?numero=" + encodeURIComponent(apri.dataset.apri));
      stato.bAperto = b;
      stato.bNota = null;
      stato.bVista = "bordero";
      stato.bGiorno = b.giorno;
      stato.bVettore = b.vettore;
      stato.bSede = b.mittente;
      stato.bSpedizioni = b.righe;
      stato.bSel = [];
      render();
      await caricaGiornata();
    } catch (err) {
      alert("Impossibile aprire il borderò: " + err.message);
    }
    return;
  }

  if (t.closest("#stampa")) return stampa();
  if (t.closest("#salva")) {
    try {
      await registra();
      azzeraModulo();
      vaiA("storico");
    } catch (err) {
      alert("Impossibile registrare la spedizione: " + err.message);
    }
    return;
  }

  const ristampa = t.closest("[data-ristampa]");
  if (ristampa) return preparaRistampa(ristampa.dataset.ristampa);

  const modifica = t.closest("[data-modifica]");
  if (modifica) return preparaModifica(modifica.dataset.modifica);

  const elimina = t.closest("[data-elimina]");
  if (elimina) return eliminaSpedizione(elimina.dataset.elimina);

  if (t.closest("#aggiorna")) return salvaModifica(false);
  if (t.closest("#aggiorna-stampa")) return salvaModifica(true);
  if (t.closest("#annulla-modifica")) {
    stato.modifica = null;
    stato.sel = destinatarioVuoto();
    stato.colli = 1;
    return vaiA("storico");
  }

  const usa = t.closest("[data-usa]");
  if (usa) {
    const id = Number(usa.dataset.usa);
    const scelto =
      ((stato.aDati && stato.aDati.tipo === "clienti" && stato.aDati.righe) || []).find((c) => c.id === id) ||
      stato.risultati.find((c) => c.id === id);
    if (scelto) stato.sel = { ...scelto };
    stato.ristampa = null;
    stato.listaRicerca = false;
    return vaiA("nuova");
  }

  if (t.closest("#scegli-file")) return document.getElementById("file-csv").click();

  if (t.closest("#importa")) {
    const btn = t.closest("#importa");
    btn.disabled = true;
    btn.textContent = "Importazione…";
    try {
      const r = await api("/api/clienti", { method: "POST", body: JSON.stringify({ csv: stato.csv }) });
      stato.cerca = "";
      stato.sel = destinatarioVuoto();
      applicaStato(r.stato);
      stato.csv = "";
      stato.aModifica = null;
      caricaAnagrafica();
      segnala("csv", `Importati ${r.importati} clienti.`);
    } catch (err) {
      segnala("csv", "Importazione fallita: " + err.message);
    }
    return render();
  }

  if (t.closest("#salva-sedi")) return salvaElenco("sedi", stato.sediTesto);
  if (t.closest("#salva-vettori")) return salvaElenco("vettori", stato.vettoriTesto);

  if (t.closest("#crea-utente")) return creaUtente();
  if (t.closest("#salva-utente")) return salvaUtente();
  if (t.closest("#annulla-utente")) {
    stato.uModifica = null;
    stato.messaggio = null;
    return render();
  }

  const modificaUtente = t.closest("[data-modifica-utente]");
  if (modificaUtente) {
    const u = stato.utenti.find((x) => x.id === Number(modificaUtente.dataset.modificaUtente));
    if (!u) return;
    stato.uModifica = { id: u.id, utente: u.utente, nome: u.nome, password: "" };
    stato.messaggio = null;
    return render();
  }

  const eliminaUtente = t.closest("[data-elimina-utente]");
  if (eliminaUtente) return rimuoviUtente(Number(eliminaUtente.dataset.eliminaUtente));
});

view.addEventListener("input", (e) => {
  if (e.target.id === "cerca-storico") {
    stato.sCerca = e.target.value;
    // I risultati di prima restano a schermo finché non arrivano i nuovi.
    stato.sAttesa = !!stato.sCerca.trim();
    render();
    return cercaStorico();
  }
  if (e.target.id === "cerca") {
    stato.cerca = e.target.value;
    stato.listaRicerca = !!stato.cerca.trim();
    return ricercaDifferita();
  }

  const campiDest = {
    "dest-nome": "ragione_sociale",
    "dest-indirizzo": "indirizzo",
    "dest-citta": "cap_citta",
    "dest-provincia": "provincia",
  };
  if (campiDest[e.target.id]) {
    if (!stato.sel) stato.sel = destinatarioVuoto();
    stato.sel[campiDest[e.target.id]] =
      e.target.id === "dest-provincia" ? e.target.value.toUpperCase() : e.target.value;
    // Modificando i campi non si sta più puntando alla riga da cui erano stati riempiti.
    stato.sel.id = null;
    // Come per DDT e peso: l'anteprima segue quello che si scrive.
    return render();
  }
  if (e.target.id === "csv") {
    stato.csv = e.target.value;
    const importa = document.getElementById("importa");
    if (importa) importa.disabled = !stato.csv.split("\n").some((r) => r.trim());
    return;
  }
  if (e.target.id === "ddt" || e.target.id === "peso") {
    stato[e.target.id] = e.target.value;
    return render();
  }
  if (e.target.id === "sedi") stato.sediTesto = e.target.value;
  if (e.target.id === "vettori") stato.vettoriTesto = e.target.value;

  const campiNuovo = { "u-utente": "utente", "u-nome": "nome", "u-password": "password" };
  if (campiNuovo[e.target.id]) {
    stato.uNuovo[campiNuovo[e.target.id]] = e.target.value;
    const crea = document.getElementById("crea-utente");
    if (crea) crea.disabled = !(stato.uNuovo.utente.trim() && stato.uNuovo.password);
    return;
  }
  if (e.target.id === "u-nome-mod" && stato.uModifica) stato.uModifica.nome = e.target.value;
  if (e.target.id === "u-password-mod" && stato.uModifica) stato.uModifica.password = e.target.value;
});

view.addEventListener("change", async (e) => {
  if (e.target.id === "mittente") {
    stato.mittente = e.target.value;
    stato.ristampa = null;
    render();
    try {
      await api("/api/mittente", { method: "POST", body: JSON.stringify({ mittente: stato.mittente }) });
    } catch (err) {
      console.error(err);
    }
    return;
  }
  if (e.target.id === "mese-storico") {
    stato.sMese = e.target.value;
    stato.sAttesa = storicoFiltrato();
    render();
    return cercaStorico(true);
  }
  if (e.target.id === "mese-ritiri") {
    stato.rMese = e.target.value;
    return caricaRitiri();
  }
  if (e.target.id === "giorno" || e.target.id === "giornata") {
    if (!e.target.value) return;
    stato.bGiorno = e.target.value;
    stato.bAperto = null;
    stato.bNota = null;
    stato.bVista = "bordero";
    render();
    return caricaGiornata();
  }
  if (e.target.dataset && e.target.dataset.sped) {
    const codice = e.target.dataset.sped;
    stato.bSel = e.target.checked ? stato.bSel.concat(codice) : stato.bSel.filter((c) => c !== codice);
    return render();
  }
  if (e.target.id === "file-csv" && e.target.files[0]) {
    stato.csv = await e.target.files[0].text();
    stato.messaggio = null;
    render();
  }
});

/* Un clic in qualsiasi punto di un campo data apre il calendario, non solo sull'icona. */
view.addEventListener("click", (e) => {
  const el = e.target;
  if (el.tagName === "INPUT" && el.type === "date" && typeof el.showPicker === "function") {
    try {
      el.showPicker();
    } catch {
      /* già aperto, o il browser non lo consente: resta il comportamento normale */
    }
  }
});

/* — azioni — */

/** Cambia il formato di stampa delle etichette e lo ricorda per la prossima volta. */
async function cambiaFormato(n) {
  if (!FORMATI.includes(n)) return;
  stato.formato = n;
  render();
  try {
    await api("/api/formato", { method: "POST", body: JSON.stringify({ formato: n }) });
  } catch (err) {
    console.error(err);
  }
}

/** Salva l'elenco di sedi o vettori scritto nella schermata Anagrafica. */
async function salvaElenco(campo, testo) {
  const fatto = campo === "sedi" ? "Sedi aggiornate." : "Vettori aggiornati.";
  try {
    const r = await api("/api/" + campo, {
      method: "POST",
      body: JSON.stringify({ [campo]: testo.split("\n") }),
    });
    const cerca = stato.cerca;
    applicaStato(r.stato);
    stato.cerca = cerca;
    segnala(campo, fatto);
    ricercaDifferita();
  } catch (err) {
    segnala(campo, "Salvataggio fallito: " + err.message);
  }
  render();
}

/** Riporta nel modulo una spedizione dello storico, per ristamparla o correggerla. */
async function apriNelModulo(codiceSpedizione, modo) {
  const r = trovaSpedizione(codiceSpedizione);
  if (!r) return;
  stato.colli = r.colli;
  stato.ddt = r.ddt || "";
  stato.peso = r.peso ? String(r.peso).replace(".", ",") : "";
  stato.vettore = stato.vettori.includes(r.vettore) ? r.vettore : stato.vettore;
  if (stato.sedi.includes(r.mittente)) stato.mittente = r.mittente;
  stato.ristampa = modo === "ristampa" ? { codice: r.codice } : null;
  stato.modifica = modo === "modifica" ? { codice: r.codice } : null;
  stato.messaggio = null;
  // I campi si riempiono con quello che c'è già in etichetta; la ricerca resta chiusa.
  stato.listaRicerca = false;
  stato.sel = {
    id: null,
    codice: r.clienteCodice,
    ragione_sociale: r.nome,
    indirizzo: r.indirizzo,
    cap_citta: r.capCitta,
    provincia: r.provincia || "",
  };
  vaiA("nuova");
  // Si riaggancia la riga d'anagrafica per evidenziarla nella ricerca. Il nome non basta:
  // lo stesso cliente può avere più sedi, quindi devono coincidere anche indirizzo e località.
  const chiave = r.clienteCodice || r.nome;
  try {
    const ric = await api("/api/clienti?q=" + encodeURIComponent(chiave));
    const trovato = ric.clienti.find(
      (c) =>
        ugualeTesto(c.ragione_sociale, r.nome) &&
        ugualeTesto(c.indirizzo, r.indirizzo) &&
        ugualeTesto(c.cap_citta, r.capCitta) &&
        ugualeTesto(c.provincia, r.provincia)
    );
    if (trovato) stato.sel = { ...trovato };
    render();
  } catch (err) {
    console.error(err);
  }
}

const preparaRistampa = (codice) => apriNelModulo(codice, "ristampa");
const preparaModifica = (codice) => apriNelModulo(codice, "modifica");

/** Salva le correzioni sulla spedizione aperta: il codice e la data non cambiano. */
async function salvaModifica(poiStampa) {
  if (!stato.modifica) return;
  const codice = stato.modifica.codice;
  try {
    const { stato: s } = await api("/api/spedizioni/" + encodeURIComponent(codice), {
      method: "PUT",
      body: JSON.stringify({
        vettore: stato.vettore,
        mittente: stato.mittente,
        // Anche qui un indirizzo nuovo diventa una sede in più, non una correzione.
        destinatario: stato.sel ? stato.sel.ragione_sociale : "",
        indirizzo: stato.sel ? stato.sel.indirizzo : "",
        capCitta: stato.sel ? stato.sel.cap_citta : "",
        provincia: stato.sel ? stato.sel.provincia || "" : "",
        colli: stato.colli,
        ddt: stato.ddt,
        peso: stato.peso,
        q: stato.cerca,
      }),
    });
    const sel = stato.sel;
    applicaStato(s);
    stato.sel = sel;
    stato.modifica = null;
    if (poiStampa) {
      stato.ristampa = { codice };
      render();
      return setTimeout(() => (window.stampaLocale || window.print)(), 60);
    }
    segnala("storico", `Spedizione ${codice} aggiornata.`);
    vaiA("storico");
  } catch (err) {
    alert("Impossibile salvare le modifiche: " + err.message);
  }
}

async function eliminaSpedizione(codice) {
  const r = trovaSpedizione(codice);
  const dettaglio = r ? ` — ${r.nome}, ${r.colli} ${r.colli === 1 ? "collo" : "colli"}` : "";
  if (!confirm(`Eliminare la spedizione ${codice}${dettaglio}?\nIl codice non verrà riutilizzato.`)) return;
  try {
    const { stato: s } = await api(
      "/api/spedizioni/" + encodeURIComponent(codice) + "?q=" + encodeURIComponent(stato.cerca),
      { method: "DELETE" }
    );
    const sel = stato.sel;
    const cerca = stato.cerca;
    applicaStato(s);
    stato.sel = sel;
    stato.cerca = cerca;
    if (stato.modifica && stato.modifica.codice === codice) stato.modifica = null;
    if (stato.ristampa && stato.ristampa.codice === codice) stato.ristampa = null;
    segnala("storico", `Spedizione ${codice} eliminata.`);
    render();
    cercaStorico();
  } catch (err) {
    alert("Impossibile eliminare la spedizione: " + err.message);
  }
}

async function generaBordero() {
  try {
    const r = await api("/api/bordero", {
      method: "POST",
      body: JSON.stringify({
        codici: stato.bSel,
        vettore: stato.bVettore,
        mittente: stato.bSede,
        giorno: stato.bGiorno,
      }),
    });
    stato.bAperto = r.bordero;
    stato.bNota = null;
    stato.bVista = "bordero";
    stato.bSel = [];
    stato.bordero = r.stato.bordero;
    stato.storico = r.stato.storico;
    stato.giornate = r.stato.giornate || stato.giornate;
    await caricaGiornata();
    setTimeout(() => (window.stampaLocale || window.print)(), 60);
  } catch (err) {
    alert("Impossibile generare il borderò: " + err.message);
  }
}

/** Aggiunge al borderò aperto le spedizioni spuntate: il documento va ristampato. */
async function aggiungiAlBordero() {
  if (!stato.bAperto || !stato.bSel.length) return;
  const quante = stato.bSel.length;
  try {
    const r = await api("/api/bordero/" + encodeURIComponent(stato.bAperto.numero), {
      method: "POST",
      body: JSON.stringify({ codici: stato.bSel }),
    });
    stato.bAperto = r.bordero;
    stato.bSel = [];
    stato.bordero = r.stato.bordero;
    stato.storico = r.stato.storico;
    stato.giornate = r.stato.giornate || stato.giornate;
    stato.bNota = `${quante} ${quante === 1 ? "spedizione aggiunta" : "spedizioni aggiunte"} a ${
      r.bordero.numero
    }: ristampa il borderò e sostituisci la copia dell'autista.`;
    await caricaGiornata();
  } catch (err) {
    alert("Impossibile aggiungere le spedizioni: " + err.message);
  }
}

async function registra() {
  const d = stato.sel;
  if (!d || !d.ragione_sociale.trim()) return null;
  const { codice, stato: s } = await api("/api/spedizioni", {
    method: "POST",
    body: JSON.stringify({
      vettore: stato.vettore,
      mittente: stato.mittente,
      // Il server ritrova la sede o la aggiunge, e rimanda la riga da stampare.
      destinatario: d.ragione_sociale,
      indirizzo: d.indirizzo,
      capCitta: d.cap_citta,
      provincia: d.provincia || "",
      colli: stato.colli,
      ddt: stato.ddt,
      peso: stato.peso,
      q: stato.cerca,
    }),
  });
  const sel = stato.sel;
  applicaStato(s);
  stato.sel = sel;
  return codice;
}

async function stampa() {
  if (!stato.ristampa) {
    try {
      const codice = await registra();
      if (!codice) return;
      stato.ristampa = { codice };
    } catch (err) {
      alert("Impossibile registrare la spedizione: " + err.message);
      return;
    }
  }
  render();
  // L'ambiente di prova stampa in una finestra separata (vedi demo/).
  setTimeout(() => (window.stampaLocale || window.print)(), 60);
}

/** Svuota i dati della singola spedizione, lasciando vettore, sede e destinatario. */
function azzeraModulo() {
  stato.ddt = "";
  stato.peso = "";
  stato.colli = 1;
}

window.addEventListener("afterprint", () => {
  if (!stato.ristampa) return;
  stato.ristampa = null;
  azzeraModulo();
  render();
});

/* — ritiri presso i fornitori —
   Richieste di ritiro scritte a mano. Il costo è il prezzo netto, se c'è; altrimenti si
   calcola come per le spedizioni, con zona, fascia di peso e tariffe del vettore. */

/** Il vettore proposto per un ritiro nuovo: l'ultimo usato, altrimenti TDE, altrimenti il primo. */
function vettoreRitiro() {
  const ultimo = stato.rModulo && stato.rModulo.vettore;
  if (ultimo && stato.vettori.includes(ultimo)) return ultimo;
  return stato.vettori.find((v) => /^TDE\b/i.test(v.trim())) || stato.vettori[0] || "";
}

function ritiroVuoto() {
  return {
    id: null,
    data: (stato.rDati && stato.rDati.oggi) || stato.oggi,
    vettore: vettoreRitiro(),
    fornitore: "",
    indirizzo: "",
    capCitta: "",
    provincia: "",
    riferimento: "",
    colli: "1",
    peso: "",
    prezzoNetto: "",
    note: "",
    stato: "richiesto",
  };
}

const numeroTesto = (n) => (n == null || n === "" || n === 0 ? "" : String(n).replace(".", ","));

/** Un ritiro dell'elenco come lo vuole il modulo (e l'API). */
const ritiroInModulo = (r) => ({
  id: r.id,
  data: r.data,
  vettore: r.vettore,
  fornitore: r.fornitore,
  indirizzo: r.indirizzo,
  capCitta: r.capCitta,
  provincia: r.provinciaScritta,
  riferimento: r.riferimento,
  colli: String(r.colli),
  peso: numeroTesto(r.peso),
  prezzoNetto: r.prezzoNetto == null ? "" : numeroTesto(r.prezzoNetto),
  note: r.note,
  stato: r.stato,
});

const tariffeRitiro = (vettore) => (stato.rDati && stato.rDati.tariffe[vettore]) || Costi.TARIFFE_DEFAULT;

/** Il costo del ritiro nel modulo, mentre lo si scrive. */
function htmlAnteprimaCostoRitiro(m) {
  const prezzo = Costi.numero(m.prezzoNetto);
  if (String(m.prezzoNetto).trim() && prezzo == null) {
    return `<p class="note costi-avviso-testo">Prezzo netto non valido.</p>`;
  }
  if (prezzo != null) return `<p class="note">Costo: <strong>${euro(prezzo)}</strong> · prezzo netto</p>`;
  const c = Costi.calcolaRiga(
    { capCitta: m.capCitta, provincia: m.provincia, peso: Costi.numero(m.peso) || 0 },
    tariffeRitiro(m.vettore)
  );
  if (c.costo == null) {
    return `<p class="note costi-avviso-testo">Senza prezzo netto il costo si calcola dalla zona: ${
      m.capCitta.trim() ? "scrivi la provincia" : "scrivi località e provincia"
    }.</p>`;
  }
  return `<p class="note">Costo calcolato: <strong>${euro(c.costo)}</strong> · ${esc(c.zona)} · ${esc(c.fasciaNome)}${
    c.pesoMancante ? " (senza peso: fascia minima)" : ""
  }</p>`;
}

function htmlModuloRitiro() {
  const m = stato.rModulo;
  const pronto = !!m.fornitore.trim() && !!m.data && !!m.vettore;
  const provinciaAuto = provinciaProposta(m.capCitta);
  const aperta = !!stato.rCercaForn.trim();
  return `
    <div class="ritiri-modulo">
      <h6 class="section-label">${m.id ? "Modifica ritiro" : "Nuova richiesta di ritiro"}</h6>
      <div class="field">
        <label>Vettore</label>
        <div class="chips">
          ${stato.vettori
            .map(
              (v) =>
                `<button class="chip" type="button" aria-pressed="${v === m.vettore}" data-rvettore="${esc(v)}">${esc(v)}</button>`
            )
            .join("")}
        </div>
      </div>
      <div class="campi-affiancati">
        <div class="field">
          <label for="r-data">Data ritiro</label>
          <input class="input" type="date" id="r-data" value="${esc(m.data)}">
        </div>
        <div class="field">
          <label for="r-colli">Colli</label>
          <input class="input" id="r-colli" inputmode="numeric" value="${esc(m.colli)}">
        </div>
      </div>
      <div class="field">
        <label for="r-cerca-fornitore">Cerca in anagrafica</label>
        <input class="input" id="r-cerca-fornitore" autocomplete="off" value="${esc(stato.rCercaForn)}"
          placeholder="Fornitore o cliente: nome, città, codice…">
        ${
          aperta
            ? `<div class="contact-list contact-list-ritiri">${
                stato.rTrovati.length
                  ? stato.rTrovati
                      .map(
                        (c, i) => `
              <button class="contact" type="button" data-rforn="${i}">
                <span class="contact-text">
                  <span class="contact-name">${esc(c.ragione_sociale)}</span>
                  <span class="contact-sede">${esc(
                    [c.indirizzo, localita(c.cap_citta, c.provincia)].filter(Boolean).join(" · ")
                  )}</span>
                </span>
                <span class="contact-mark">${c.tipo === "fornitore" ? "FORNITORE" : "CLIENTE"}</span>
              </button>`
                      )
                      .join("")
                  : `<div class="list-empty text-muted">Nessuno con questo nome: compila i campi qui sotto e il
                     fornitore finirà in anagrafica.</div>`
              }</div>`
            : ""
        }
      </div>
      <div class="field">
        <label for="r-fornitore">Fornitore</label>
        <input class="input" id="r-fornitore" value="${esc(m.fornitore)}" placeholder="es. Axalta Coating Systems Italy Srl">
      </div>
      <div class="field">
        <label for="r-indirizzo">Indirizzo di ritiro</label>
        <input class="input" id="r-indirizzo" value="${esc(m.indirizzo)}" placeholder="es. Via Roma 1">
      </div>
      <div class="campi-affiancati campi-prov">
        <div class="field">
          <label for="r-capCitta">CAP / Città</label>
          <input class="input" id="r-capCitta" value="${esc(m.capCitta)}" placeholder="es. 35020 Ponte San Nicolò-PD">
        </div>
        <div class="field">
          <label for="r-provincia">Prov.</label>
          <input class="input input-prov-modulo" id="r-provincia" maxlength="2" value="${esc(m.provincia)}" placeholder="${esc(
            provinciaAuto
          )}">
        </div>
      </div>
      <div class="field">
        <label for="r-riferimento">Riferimento</label>
        <input class="input" id="r-riferimento" value="${esc(m.riferimento)}" placeholder="n. ordine, DDT del fornitore…">
      </div>
      <div class="campi-affiancati campi-meta">
        <div class="field">
          <label for="r-peso">Peso (kg)</label>
          <input class="input" id="r-peso" inputmode="decimal" value="${esc(m.peso)}" placeholder="es. 25">
        </div>
        <div class="field">
          <label for="r-prezzoNetto">Prezzo netto (€)</label>
          <input class="input" id="r-prezzoNetto" inputmode="decimal" value="${esc(m.prezzoNetto)}" placeholder="facoltativo">
        </div>
      </div>
      ${htmlAnteprimaCostoRitiro(m)}
      <div class="field">
        <label for="r-note">Note</label>
        <textarea class="input ritiri-note" id="r-note" placeholder="orari, referente, pallet…">${esc(m.note)}</textarea>
      </div>
      <div class="stack-10">
        <button class="btn btn-primary btn-block" type="button" id="r-salva"${pronto ? "" : " disabled"}>${
    m.id ? "Salva modifiche" : "Registra ritiro"
  }</button>
        ${m.id ? `<button class="btn btn-ghost btn-block" type="button" id="r-annulla">Annulla</button>` : ""}
      </div>
      ${nota("ritiri")}
    </div>`;
}

function htmlRigaRitiro(r) {
  const c = costoRitiro(r, tariffeRitiro(r.vettore));
  const ritirato = r.stato === "ritirato";
  const inModifica = stato.rModulo && stato.rModulo.id === r.id;
  return `
    <tr${inModifica ? ` class="riga-attiva"` : ""}>
      <td class="num text-muted">${esc(dataItaliana(r.data))}</td>
      <td class="num">${esc(r.numero)}</td>
      <td><span class="tag tag-neutral">${esc(r.vettore)}</span></td>
      <td>
        <div class="ritiro-fornitore">${esc(r.fornitore)}</div>
        <div class="text-muted ritiro-sede">${esc([r.indirizzo, r.capCitta].filter(Boolean).join(" · "))}${
    r.provincia ? " (" + esc(r.provincia) + ")" : ""
  }</div>
      </td>
      <td class="text-muted">${esc(r.riferimento || "—")}</td>
      <td class="num cell-right">${r.colli}</td>
      <td class="num cell-right">${r.peso ? kgTesto(r.peso) + " kg" : "—"}</td>
      <td class="num cell-right" title="${c.netto ? "Prezzo netto" : c.costo == null ? "Manca la provincia" : "Calcolato: " + esc(c.zona) + ", " + esc(c.fasciaNome)}">${
    c.costo == null ? `<span class="tag tag-outline">DA DEFINIRE</span>` : euro(c.costo)
  }<div class="text-muted ritiro-sede">${c.costo == null ? "" : c.netto ? "netto" : "calcolato"}</div></td>
      <td><button class="chip chip-stato" type="button" aria-pressed="${ritirato}" data-rstato="${r.id}" title="Cambia stato">${
    ritirato ? "Ritirato" : "Da ritirare"
  }</button></td>
      <td class="cell-right azioni-riga">
        <button class="btn btn-ghost" type="button" data-rmodifica="${r.id}">Modifica</button>
        <button class="btn btn-ghost btn-elimina" type="button" data-relimina="${r.id}">Elimina</button>
      </td>
    </tr>`;
}

function htmlRitiri() {
  if (!stato.rDati) {
    return `<div class="storico"><h2 class="page-title">Ritiri presso fornitori</h2><p class="empty-state text-muted">Caricamento…</p></div>`;
  }
  if (!stato.rModulo) stato.rModulo = ritiroVuoto();
  if (stato.rFornitoreDaUsare) {
    usaFornitore(stato.rFornitoreDaUsare);
    stato.rFornitoreDaUsare = null;
  }
  const ritiri = stato.rDati.ritiri;
  const cercando = !!stato.rCerca.trim();
  const daRitirare = ritiri.filter((r) => r.stato !== "ritirato").length;
  return `
  <div class="ritiri">
    <div>
      <h2 class="page-title">Ritiri presso fornitori</h2>
      <p class="page-sub text-muted">Le richieste di ritiro da far fare al vettore. Il costo è il prezzo netto, se lo
      scrivi; altrimenti si calcola come per le spedizioni (zona e peso, con le tariffe del vettore). I ritiri entrano
      nel totale fattura della schermata Costi.</p>
    </div>
    <div class="ritiri-griglia">
      ${htmlModuloRitiro()}
      <div class="ritiri-lista">
        <div class="cerca-riga">
          <input class="input" id="cerca-ritiri" type="search" autocomplete="off" value="${esc(stato.rCerca)}"
            placeholder="Cerca per fornitore, località, riferimento, numero, vettore…">
          ${htmlFiltroMese("mese-ritiri", stato.rMese, stato.rDati.mesi || [])}
          <span class="text-muted cerca-conta">${
            cercando
              ? `${ritiri.length} ${ritiri.length === 1 ? "ritiro trovato" : "ritiri trovati"}`
              : `${ritiri.length} ${ritiri.length === 1 ? "ritiro" : "ritiri"}${
                  stato.rMese ? " a " + nomeMese(stato.rMese) : ""
                } · ${daRitirare} da ritirare`
          }</span>
        </div>
        ${
          ritiri.length
            ? `<table class="table costi-table">
          <thead><tr><th>Data</th><th>Numero</th><th>Vettore</th><th>Fornitore</th><th>Rif.</th><th class="cell-right">Colli</th><th class="cell-right">Peso</th><th class="cell-right">Costo</th><th>Stato</th><th></th></tr></thead>
          <tbody>${ritiri.map(htmlRigaRitiro).join("")}</tbody>
        </table>`
            : `<p class="empty-state text-muted">${
                cercando
                  ? "Nessun ritiro corrisponde alla ricerca."
                  : stato.rMese
                  ? "Nessun ritiro a " + nomeMese(stato.rMese) + "."
                  : "Nessun ritiro registrato."
              }</p>`
        }
      </div>
    </div>
  </div>`;
}

/* — ritiri: azioni — */

let giroRitiri = 0;
let timerRitiri = null;

async function caricaRitiri() {
  const giro = ++giroRitiri;
  try {
    const d = await api(
      "/api/ritiri?q=" + encodeURIComponent(stato.rCerca.trim()) + "&mese=" + encodeURIComponent(stato.rMese)
    );
    if (giro !== giroRitiri) return;
    stato.rDati = d;
    if (stato.tab === "ritiri") render();
  } catch (err) {
    console.error(err);
  }
}

/** Corpo per l'API: il modulo più la ricerca in corso, così la risposta è già filtrata. */
const corpoRitiro = (m) => JSON.stringify({ ...m, q: stato.rCerca.trim(), mese: stato.rMese });

async function salvaRitiro() {
  const m = stato.rModulo;
  try {
    const r = await api(m.id ? "/api/ritiri/" + m.id : "/api/ritiri", {
      method: m.id ? "PUT" : "POST",
      body: corpoRitiro(m),
    });
    stato.rDati = { ...stato.rDati, ...r };
    segnala("ritiri", m.id ? "Ritiro aggiornato." : `Ritiro ${r.numero} registrato.`);
    // Il prossimo ritiro riparte vuoto, con lo stesso vettore e la stessa data.
    stato.rModulo = { ...ritiroVuoto(), vettore: m.vettore, data: m.data };
  } catch (err) {
    segnala("ritiri", "Ritiro non salvato: " + err.message);
  }
  render();
}

async function cambiaStatoRitiro(id) {
  const r = stato.rDati.ritiri.find((x) => x.id === id);
  if (!r) return;
  const m = { ...ritiroInModulo(r), stato: r.stato === "ritirato" ? "richiesto" : "ritirato" };
  try {
    const d = await api("/api/ritiri/" + id, { method: "PUT", body: corpoRitiro(m) });
    stato.rDati = { ...stato.rDati, ...d };
    if (stato.rModulo && stato.rModulo.id === id) stato.rModulo.stato = m.stato;
  } catch (err) {
    alert("Impossibile cambiare lo stato: " + err.message);
  }
  render();
}

async function rimuoviRitiro(id) {
  const r = stato.rDati.ritiri.find((x) => x.id === id);
  if (!r || !confirm(`Eliminare il ritiro ${r.numero} — ${r.fornitore}?`)) return;
  try {
    const d = await api(
      "/api/ritiri/" + id + "?q=" + encodeURIComponent(stato.rCerca.trim()) + "&mese=" + encodeURIComponent(stato.rMese),
      { method: "DELETE" }
    );
    stato.rDati = { ...stato.rDati, ...d };
    if (stato.rModulo && stato.rModulo.id === id) stato.rModulo = ritiroVuoto();
    segnala("ritiri", `Ritiro ${r.numero} eliminato.`);
  } catch (err) {
    alert("Impossibile eliminare il ritiro: " + err.message);
  }
  render();
}

view.addEventListener("click", (e) => {
  if (stato.tab !== "ritiri") return;
  const t = e.target;
  const vettore = t.closest("[data-rvettore]");
  if (vettore) {
    stato.rModulo.vettore = vettore.dataset.rvettore;
    return render();
  }
  const forn = t.closest("[data-rforn]");
  if (forn) {
    const c = stato.rTrovati[Number(forn.dataset.rforn)];
    if (c) usaFornitore(c);
    render();
    const campo = document.getElementById("r-riferimento");
    if (campo) campo.focus();
    return;
  }
  if (t.closest("#r-salva")) return salvaRitiro();
  if (t.closest("#r-annulla")) {
    stato.rModulo = ritiroVuoto();
    stato.messaggio = null;
    return render();
  }
  const modifica = t.closest("[data-rmodifica]");
  if (modifica) {
    const r = stato.rDati.ritiri.find((x) => x.id === Number(modifica.dataset.rmodifica));
    if (r) stato.rModulo = ritiroInModulo(r);
    stato.messaggio = null;
    render();
    const campo = document.getElementById("r-fornitore");
    if (campo) campo.scrollIntoView({ block: "center" });
    return;
  }
  const statoBtn = t.closest("[data-rstato]");
  if (statoBtn) return cambiaStatoRitiro(Number(statoBtn.dataset.rstato));
  const elimina = t.closest("[data-relimina]");
  if (elimina) return rimuoviRitiro(Number(elimina.dataset.relimina));
});

let timerFornitori = null;
let giroFornitori = 0;

/** Cerca fornitori (e clienti) in anagrafica mentre si scrive, come per i destinatari. */
function cercaFornitori() {
  clearTimeout(timerFornitori);
  const q = stato.rCercaForn.trim();
  if (!q) {
    stato.rTrovati = [];
    return;
  }
  timerFornitori = setTimeout(async () => {
    const giro = ++giroFornitori;
    try {
      const r = await api("/api/fornitori?q=" + encodeURIComponent(q));
      if (giro !== giroFornitori) return;
      stato.rTrovati = r.risultati;
      if (stato.tab === "ritiri") render();
    } catch (err) {
      console.error(err);
    }
  }, ATTESA_RICERCA);
}

/** Riempie il modulo con un indirizzo dell'anagrafica. */
function usaFornitore(c) {
  if (!stato.rModulo) stato.rModulo = ritiroVuoto();
  Object.assign(stato.rModulo, {
    fornitore: c.ragione_sociale,
    indirizzo: c.indirizzo,
    capCitta: c.cap_citta,
    provincia: c.provincia || "",
  });
  stato.rCercaForn = "";
  stato.rTrovati = [];
}

view.addEventListener("input", (e) => {
  if (stato.tab !== "ritiri") return;
  const el = e.target;
  if (el.id === "r-cerca-fornitore") {
    stato.rCercaForn = el.value;
    render();
    return cercaFornitori();
  }
  if (el.id === "r-provincia") el.value = el.value.toUpperCase();
  if (el.id === "cerca-ritiri") {
    stato.rCerca = el.value;
    clearTimeout(timerRitiri);
    timerRitiri = setTimeout(caricaRitiri, ATTESA_RICERCA);
    return;
  }
  if (el.id && el.id.startsWith("r-") && stato.rModulo && el.id.slice(2) in stato.rModulo) {
    stato.rModulo[el.id.slice(2)] = el.value;
    // Note e data non cambiano niente a schermo: non si ridisegna. Per la data è essenziale:
    // il ridisegno chiuderebbe il calendario aperto (cambiando mese, per esempio).
    if (el.id !== "r-note" && el.id !== "r-data") render();
  }
});

/* — costi —
   Le regole di calcolo stanno in costi.js (window.Costi), le stesse del foglio Excel
   «analisi costi spedizioni»: qui solo schermata, filtri e salvataggi. Si lavora su un
   vettore alla volta: tariffe e gasolio sono quelli della sua fattura. */

const euro = (n) =>
  n == null || !Number.isFinite(Number(n))
    ? "—"
    : Number(n).toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const kgTesto = (n) => Number(n || 0).toLocaleString("it-IT", { maximumFractionDigits: 1 });
const quotaTesto = (q) => (q * 100).toLocaleString("it-IT", { maximumFractionDigits: 1 }) + " %";
const due = (n) => String(n).padStart(2, "0");

/** Il periodo scelto parte da anno e mese correnti. */
function periodoIniziale() {
  if (stato.cAnno != null) return;
  const [a, m] = String(stato.oggi || "").split("-");
  const d = new Date();
  stato.cAnno = Number(a) || d.getFullYear();
  stato.cMese = Number(m) || d.getMonth() + 1;
}

const meseSpecifico = () => stato.cAnno !== "tutti" && stato.cMese !== "tutti";

/** Il gasolio del periodo: quello del mese, oppure la somma dei mesi compresi. */
function gasolioPeriodo() {
  const mesi = (stato.cDati && stato.cDati.gasolio) || {};
  let tot = 0;
  for (const [chiave, importo] of Object.entries(mesi)) {
    if (Costi.nelPeriodo(chiave + "-01", stato.cAnno, stato.cMese)) tot += Number(importo) || 0;
  }
  return tot;
}

/** Le spedizioni del vettore nel periodo, con zona, fascia, tariffa e costo calcolati. */
function righeCosti() {
  const d = stato.cDati;
  if (!d) return [];
  return d.spedizioni.map((r) => Costi.calcolaRiga(r, d.tariffe));
}

const daControllare = (r) => r.zona === Costi.DA_DEFINIRE || r.pesoMancante;

/** Il costo di un ritiro: il prezzo netto se c'è, altrimenti la formula delle spedizioni
    (zona e fascia di peso con le tariffe del vettore). */
function costoRitiro(r, tariffe) {
  const c = Costi.calcolaRiga({ ...r, costoFattura: null }, tariffe);
  const netto = r.prezzoNetto != null;
  return { ...c, calcolato: c.costo, netto, costo: netto ? r.prezzoNetto : c.costo };
}

/** I ritiri del vettore nel periodo, con il loro costo. */
const ritiriCosti = () => ((stato.cDati && stato.cDati.ritiri) || []).map((r) => costoRitiro(r, stato.cDati.tariffe));

function htmlCosti() {
  periodoIniziale();
  const d = stato.cDati;
  return `
  <div class="costi">
    <div class="costi-testa">
      <div>
        <h2 class="page-title">Costi spedizioni${d ? " · " + esc(d.vettore) : ""}</h2>
        <p class="page-sub text-muted">Costo delle spedizioni registrate nel portale per il vettore scelto, in base a zona
        e peso, con il riepilogo per fascia e per zona e il totale da confrontare con la sua fattura.</p>
      </div>
      <div class="chips">
        <button class="chip" type="button" aria-pressed="${stato.cVista === "analisi"}" data-cvista="analisi">Analisi</button>
        <button class="chip" type="button" aria-pressed="${stato.cVista === "tariffe"}" data-cvista="tariffe">Tariffe</button>
      </div>
    </div>
    ${
      !d
        ? `<p class="empty-state text-muted">Caricamento…</p>`
        : `${htmlFiltriCosti()}${stato.cVista === "tariffe" ? htmlTariffe() : htmlAnalisiCosti()}`
    }
  </div>`;
}

function htmlFiltriCosti() {
  const d = stato.cDati;
  const anni = new Set(d.anni || []);
  if (stato.cAnno !== "tutti") anni.add(stato.cAnno);
  const opzione = (valore, testo, scelto) =>
    `<option value="${esc(valore)}"${String(valore) === String(scelto) ? " selected" : ""}>${esc(testo)}</option>`;
  // Un vettore tolto dall'elenco ma con spedizioni registrate resta sceglibile.
  const vettori = stato.vettori.includes(d.vettore) ? stato.vettori : stato.vettori.concat(d.vettore);
  const analisi = stato.cVista === "analisi";
  return `
    <div class="costi-filtri">
      <div class="field">
        <label>Vettore</label>
        <div class="chips">
          ${vettori
            .map(
              (v) =>
                `<button class="chip" type="button" aria-pressed="${v === d.vettore}" data-cvettore="${esc(v)}">${esc(v)}</button>`
            )
            .join("")}
        </div>
      </div>
      ${
        analisi
          ? `<div class="field">
        <label for="c-anno">Anno</label>
        <select class="input" id="c-anno">
          ${[...anni].sort((a, b) => b - a).map((a) => opzione(a, a, stato.cAnno)).join("")}
          ${opzione("tutti", "Tutti", stato.cAnno)}
        </select>
      </div>
      <div class="field">
        <label for="c-mese">Mese</label>
        <select class="input" id="c-mese">
          ${opzione("tutti", "Tutti", stato.cMese)}
          ${Costi.MESI.map((m, i) => opzione(i + 1, m, stato.cMese)).join("")}
        </select>
      </div>
      <button class="btn btn-secondary costi-esporta" type="button" id="c-esporta">Esporta CSV</button>`
          : ""
      }
    </div>`;
}

function htmlKpi(etichetta, valore, nota, classe = "") {
  return `
    <div class="kpi ${classe}">
      <span class="kpi-label">${esc(etichetta)}</span>
      <span class="kpi-valore">${valore}</span>
      ${nota ? `<span class="kpi-nota text-muted">${nota}</span>` : ""}
    </div>`;
}

function dettaglioCosti(spedizioni, ritiri) {
  const righe = [
    ...(stato.cTipo === "ritiri" ? [] : spedizioni),
    ...(stato.cTipo === "spedizioni" ? [] : ritiri.map((r) => ({
      ...r, ritiro: true, ddt: r.numero, nome: r.fornitore, tariffa: r.netto ? null : r.tariffa,
    }))),
  ].sort((a, b) => a.data.localeCompare(b.data));
  const controllare = righe.filter((r) => r.ritiro ? r.costo == null : daControllare(r));
  return { righe, controllare, mostrate: stato.cFiltro === "controllare" ? controllare : righe };
}

function htmlAnalisiCosti() {
  const righe = righeCosti();
  const ritiri = ritiriCosti();
  const ritiriSenzaCosto = ritiri.filter((r) => r.costo == null).length;
  const a = Costi.riepiloga(
    righe,
    stato.cDati.tariffe,
    gasolioPeriodo(),
    ritiri.reduce((n, r) => n + (r.costo || 0), 0)
  );
  const dettaglio = dettaglioCosti(righe, ritiri);
  const { mostrate } = dettaglio;
  const conCosto = mostrate.filter((r) => r.costo != null);
  const nomeMese = stato.cMese === "tutti" ? "" : Costi.MESI[stato.cMese - 1].toLowerCase();

  const gasolio = meseSpecifico()
    ? `<input class="input kpi-input num" id="c-gasolio" inputmode="decimal" value="${
        a.gasolio ? esc(String(a.gasolio).replace(".", ",")) : ""
      }" placeholder="0,00">`
    : euro(a.gasolio);

  return `
    <div class="kpi-row">
      ${htmlKpi("Spedizioni", a.spedizioni.toLocaleString("it-IT"), kgTesto(a.kg) + " kg")}
      ${htmlKpi("Costo trasporto", euro(a.costo), "calcolato dalle tariffe")}
      ${htmlKpi(
        "Gasolio",
        gasolio,
        meseSpecifico() ? "importo in fattura per " + esc(nomeMese) : "somma dei mesi del periodo"
      )}
      ${
        ritiri.length
          ? htmlKpi("Ritiri", euro(a.ritiri), `${ritiri.length} ${ritiri.length === 1 ? "ritiro" : "ritiri"} presso fornitori`)
          : ""
      }
      ${htmlKpi(
        "Totale fattura",
        euro(a.totaleFattura),
        ritiri.length ? "trasporto + ritiri + gasolio" : "trasporto + gasolio",
        "kpi-hero"
      )}
      ${
        a.nFatturate
          ? htmlKpi(
              "Scostamento",
              (a.scostamento > 0 ? "+" : "") + euro(a.scostamento),
              `fatturato ${euro(a.fatturato)} su ${a.nFatturate} ${a.nFatturate === 1 ? "spedizione" : "spedizioni"}`
            )
          : ""
      }
    </div>

    ${
      a.daDefinire || a.senzaPeso || ritiriSenzaCosto
        ? `<p class="costi-avviso">${
            a.daDefinire
              ? `${a.daDefinire} ${a.daDefinire === 1 ? "spedizione ha" : "spedizioni hanno"} la zona «DA DEFINIRE» e
                 nessun costo: scrivi la provincia nella colonna Prov. oppure aggiungila a una zona in Tariffe. `
              : ""
          }${
            a.senzaPeso
              ? `${a.senzaPeso} ${
                  a.senzaPeso === 1 ? "spedizione è senza peso: conteggiata" : "spedizioni sono senza peso: conteggiate"
                } nella fascia 0-10 kg. `
              : ""
          }${
            ritiriSenzaCosto
              ? `${ritiriSenzaCosto} ${ritiriSenzaCosto === 1 ? "ritiro non ha" : "ritiri non hanno"} un costo: nella
                 schermata Ritiri scrivi il prezzo netto oppure la provincia.`
              : ""
          }</p>`
        : ""
    }

    <div class="costi-riepiloghi">
      <div class="stack-10">
        <h6 class="section-label">Riepilogo per fascia di peso</h6>
        <table class="table costi-table">
          <thead><tr><th>Fascia</th><th class="cell-right">Sped.</th><th class="cell-right">Kg</th><th class="cell-right">Costo</th><th class="cell-right">Medio/sped.</th><th class="cell-right">Medio/kg</th><th class="cell-right">Peso medio</th><th>% costo</th></tr></thead>
          <tbody>
            ${a.fasce
              .map(
                (f) => `
              <tr>
                <td>${esc(f.nome)}</td>
                <td class="num cell-right">${f.spedizioni}</td>
                <td class="num cell-right">${kgTesto(f.kg)}</td>
                <td class="num cell-right">${euro(f.costo)}</td>
                <td class="num cell-right text-muted">${euro(f.medioSpedizione)}</td>
                <td class="num cell-right text-muted">${euro(f.medioKg)}</td>
                <td class="num cell-right text-muted">${kgTesto(f.pesoMedio)} kg</td>
                <td class="num"><span class="quota"><span class="quota-barra"><span style="width:${(f.quota * 100).toFixed(
                  1
                )}%"></span></span>${quotaTesto(f.quota)}</span></td>
              </tr>`
              )
              .join("")}
            <tr class="riga-totale">
              <td>Totale</td>
              <td class="num cell-right">${a.totaleFasce.spedizioni}</td>
              <td class="num cell-right">${kgTesto(a.totaleFasce.kg)}</td>
              <td class="num cell-right">${euro(a.totaleFasce.costo)}</td>
              <td class="num cell-right">${euro(a.totaleFasce.medioSpedizione)}</td>
              <td class="num cell-right">${euro(a.totaleFasce.medioKg)}</td>
              <td class="num cell-right">${kgTesto(a.totaleFasce.pesoMedio)} kg</td>
              <td class="num">${a.totaleFasce.costo ? "100 %" : "—"}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="stack-10">
        <h6 class="section-label">Riepilogo per zona</h6>
        <table class="table costi-table">
          <thead><tr><th>Zona</th><th class="cell-right">Sped.</th><th class="cell-right">Kg</th><th class="cell-right">Costo</th><th class="cell-right">Medio/sped.</th><th class="cell-right">Medio/kg</th></tr></thead>
          <tbody>
            ${a.zone
              .map(
                (z) => `
              <tr${z.nome === Costi.DA_DEFINIRE && z.spedizioni ? ` class="riga-avviso"` : ""}>
                <td>${esc(z.nome)}</td>
                <td class="num cell-right">${z.spedizioni}</td>
                <td class="num cell-right">${kgTesto(z.kg)}</td>
                <td class="num cell-right">${euro(z.costo)}</td>
                <td class="num cell-right text-muted">${euro(z.medioSpedizione)}</td>
                <td class="num cell-right text-muted">${euro(z.medioKg)}</td>
              </tr>`
              )
              .join("")}
            <tr>
              ${
                ritiri.length
                  ? `<td>Ritiri presso fornitori</td>
              <td class="num cell-right">${ritiri.length}</td>
              <td class="num cell-right">${kgTesto(ritiri.reduce((n, r) => n + r.peso, 0))}</td>
              <td class="num cell-right">${euro(a.ritiri)}</td><td></td><td></td>
            </tr>
            <tr>
              `
                  : ""
              }<td>Gasolio</td><td></td><td></td>
              <td class="num cell-right">${euro(a.gasolio)}</td><td></td><td></td>
            </tr>
            <tr class="riga-totale">
              <td>Totale fattura</td><td></td><td></td>
              <td class="num cell-right">${euro(a.totaleFattura)}</td><td></td><td></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="stack-10">
      <div class="row-between">
        <h6 class="section-label">Dettaglio spedizioni e ritiri</h6>
        <div class="chips" role="group" aria-label="Tipo di movimento">
          <button class="chip" type="button" aria-pressed="${stato.cTipo === "entrambi"}" data-ctipo="entrambi">Entrambi (${righe.length + ritiri.length})</button>
          <button class="chip" type="button" aria-pressed="${stato.cTipo === "spedizioni"}" data-ctipo="spedizioni">Spedizioni (${righe.length})</button>
          <button class="chip" type="button" aria-pressed="${stato.cTipo === "ritiri"}" data-ctipo="ritiri">Ritiri (${ritiri.length})</button>
        </div>
      </div>
      <div class="row-between">
        <span class="note">Subtotale senza gasolio · ${euro(conCosto.reduce((tot, r) => tot + r.costo, 0))}
          ${conCosto.length < mostrate.length ? `(${mostrate.length - conCosto.length} senza costo)` : ""}</span>
        <div class="chips">
          <button class="chip" type="button" aria-pressed="${stato.cFiltro === "tutte"}" data-cfiltro="tutte">Tutte le righe (${dettaglio.righe.length})</button>
          <button class="chip" type="button" aria-pressed="${stato.cFiltro === "controllare"}" data-cfiltro="controllare">Da controllare (${dettaglio.controllare.length})</button>
        </div>
      </div>
      ${
        mostrate.length
          ? `<div class="costi-dettaglio">
        <table class="table costi-table">
          <thead><tr><th>Data</th><th>Tipo</th><th>DDT / N. ritiro</th><th>Destinatario / Fornitore</th><th>Località</th><th>Prov.</th><th>Zona</th><th class="cell-right">Peso</th><th>Fascia</th><th class="cell-right">Tariffa</th><th class="cell-right">Costo</th><th class="cell-right">Costo fattura</th><th class="cell-right">Scost.</th></tr></thead>
          <tbody>${mostrate.map(htmlRigaCosto).join("")}</tbody>
        </table>
      </div>`
          : `<p class="empty-state text-muted">${
              stato.cFiltro === "controllare"
                ? "Niente da controllare."
                : "Nessun movimento per i filtri selezionati."
            }</p>`
      }
      <p class="note text-muted">La provincia si ricava dalla sigla in fondo alla località (…-PN); se manca, dal CAP.
      Scritta a mano, resta in memoria per quella località e vale per tutte le spedizioni e i ritiri verso lì, anche
      i prossimi. Il costo fattura è quello letto sulla fattura del vettore: lo scostamento è
      costo fattura meno costo calcolato.</p>
    </div>`;
}

function htmlRigaCosto(r) {
  if (r.ritiro) {
    return `<tr${r.costo == null ? ' class="riga-avviso"' : ""}>
      <td class="num text-muted">${esc(dataItaliana(r.data))}</td>
      <td>Ritiro</td>
      <td class="num">${esc(r.ddt)}</td>
      <td>${esc(r.nome)}</td>
      <td class="text-muted">${esc(r.capCitta)}</td>
      <td>${esc(r.provincia || "—")}</td>
      <td>${esc(r.zona)}</td>
      <td class="num cell-right">${r.pesoMancante ? "—" : kgTesto(r.peso)}</td>
      <td class="text-muted">${r.netto ? "—" : esc(r.fasciaNome)}</td>
      <td class="cell-right text-muted">${r.netto ? "Prezzo netto" : euro(r.tariffa)}</td>
      <td class="num cell-right">${euro(r.costo)}</td>
      <td class="cell-right">—</td><td class="cell-right">—</td>
    </tr>`;
  }
  const id = r.codice.replace(/[^A-Za-z0-9-]/g, "_");
  const scost = r.scostamento;
  return `
    <tr${r.zona === Costi.DA_DEFINIRE ? ` class="riga-avviso"` : ""}>
      <td class="num text-muted">${esc(r.data ? dataItaliana(r.data) : "—")}</td>
      <td>Spedizione</td>
      <td class="num" title="${esc(r.codice)}">${esc(r.ddt || "—")}</td>
      <td>${esc(r.nome)}</td>
      <td class="text-muted">${esc(r.capCitta)}</td>
      <td><input class="input input-cella input-prov" id="c-prov-${id}" data-cprov="${esc(r.codice)}" maxlength="2" value="${esc(
    r.provinciaForzata ? r.provincia : ""
  )}" placeholder="${esc(r.provinciaForzata ? "" : r.provincia || "?")}" title="${
    r.provinciaDaCap ? "Ricavata dal CAP" : "Sigla di provincia"
  }"></td>
      <td>${r.zona === Costi.DA_DEFINIRE ? `<span class="tag tag-outline">DA DEFINIRE</span>` : esc(r.zona)}</td>
      <td class="num cell-right">${r.pesoMancante ? `<span class="text-muted" title="Peso non indicato">—</span>` : kgTesto(r.peso)}</td>
      <td class="text-muted">${esc(r.fasciaNome)}</td>
      <td class="num cell-right text-muted">${euro(r.tariffa)}</td>
      <td class="num cell-right">${euro(r.costo)}</td>
      <td class="cell-right"><input class="input input-cella input-euro num" id="c-fatt-${id}" data-cfatt="${esc(
    r.codice
  )}" inputmode="decimal" value="${r.costoFattura == null ? "" : esc(String(r.costoFattura).replace(".", ","))}"></td>
      <td class="num cell-right${scost ? " scost" : ""}">${scost == null ? "" : (scost > 0 ? "+" : "") + euro(scost)}</td>
    </tr>`;
}

/** Le tariffe in modifica: testo libero finché non si salva. */
function bozzaTariffe() {
  if (!stato.cBozza) {
    stato.cBozza = {
      zone: stato.cDati.tariffe.zone.map((z) => ({
        nome: z.nome,
        province: z.province.join(" "),
        tariffe: z.tariffe.map((n) => String(n).replace(".", ",")),
      })),
    };
  }
  return stato.cBozza;
}

function htmlTariffe() {
  const b = bozzaTariffe();
  return `
    <div class="stack-10 tariffe">
      <h6 class="section-label">Tariffa base di ${esc(stato.cDati.vettore)} per zona e fascia di peso (€)</h6>
      <table class="table costi-table tariffe-table">
        <thead><tr><th>Zona</th><th>Province (sigle)</th>${Costi.FASCE.map(
          (f) => `<th class="cell-right">${esc(f.nome)}</th>`
        ).join("")}<th></th></tr></thead>
        <tbody>
          ${b.zone
            .map(
              (z, i) => `
            <tr>
              <td><input class="input input-cella" data-tz="${i}" data-campo="nome" value="${esc(z.nome)}"></td>
              <td><input class="input input-cella input-province" data-tz="${i}" data-campo="province" value="${esc(
                z.province
              )}" placeholder="es. UD PN"></td>
              ${z.tariffe
                .map(
                  (t, k) =>
                    `<td class="cell-right"><input class="input input-cella input-euro num" data-tz="${i}" data-campo="t${k}" inputmode="decimal" value="${esc(
                      t
                    )}"></td>`
                )
                .join("")}
              <td class="cell-right"><button class="btn btn-ghost btn-elimina" type="button" data-tz-rimuovi="${i}"${
                b.zone.length > 1 ? "" : " disabled"
              }>Rimuovi</button></td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>
      <div class="rubrica-actions">
        <button class="btn btn-primary" type="button" id="c-salva-tariffe">Salva tariffe</button>
        <button class="btn btn-secondary" type="button" id="c-aggiungi-zona">Aggiungi zona</button>
        <button class="btn btn-ghost" type="button" id="c-annulla-tariffe">Annulla modifiche</button>
        <button class="btn btn-ghost" type="button" id="c-ripristina">Ripristina tariffe dell'Excel</button>
      </div>
      ${nota("tariffe")}
      <p class="note text-muted">Ogni vettore ha le sue tariffe; un vettore senza tariffe salvate parte da quelle del
      file Excel. Fino a 100 kg si paga la tariffa della fascia; oltre 100 kg la tariffa «Oltre 100 kg» si paga per
      ogni 100 kg o frazione (140 kg = 2 volte). Le province che non stanno in nessuna zona finiscono in «DA DEFINIRE»
      e non hanno costo.</p>
    </div>`;
}

/* — costi: azioni — */

/** Carica le spedizioni del vettore nel periodo, con le sue tariffe e il suo gasolio.
    Senza vettore scelto il server propone l'ultimo usato (o TDE). */
async function caricaCosti() {
  periodoIniziale();
  const q = new URLSearchParams({ anno: String(stato.cAnno), mese: String(stato.cMese) });
  if (stato.cVettore) q.set("vettore", stato.cVettore);
  try {
    const d = await api("/api/costi?" + q);
    // Cambiando vettore la bozza delle tariffe non vale più.
    if (!stato.cDati || stato.cDati.vettore !== d.vettore) stato.cBozza = null;
    stato.cDati = d;
    stato.cVettore = d.vettore;
    if (stato.tab === "costi") render();
  } catch (err) {
    console.error(err);
  }
}

/** Sceglie il vettore e lo ricorda sul server: è quello che si apre la prossima volta. */
async function scegliVettoreCosti(vettore) {
  if (stato.cDati && vettore === stato.cDati.vettore) return;
  stato.cVettore = vettore;
  stato.messaggio = null;
  await caricaCosti();
  try {
    await api("/api/costi/vettore", { method: "POST", body: JSON.stringify({ vettore }) });
  } catch (err) {
    console.error(err);
  }
}

function esportaCostiCsv() {
  const { mostrate } = dettaglioCosti(righeCosti(), ritiriCosti());
  const testo = Costi.csv(mostrate.map((r) => r.ritiro ? { ...r, nome: "Ritiro · " + r.nome } : r));
  const vettore = String(stato.cDati.vettore).replace(/[^A-Za-z0-9]+/g, "-");
  const nome = `costi-${vettore}-${stato.cAnno}-${stato.cMese === "tutti" ? "tutti" : due(stato.cMese)}.csv`;
  const url = URL.createObjectURL(new Blob([testo], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function salvaGasolio(valore) {
  if (!meseSpecifico()) return;
  try {
    const r = await api("/api/costi/gasolio", {
      method: "POST",
      body: JSON.stringify({ vettore: stato.cDati.vettore, anno: stato.cAnno, mese: stato.cMese, importo: valore }),
    });
    stato.cDati.gasolio = r.gasolio;
  } catch (err) {
    alert("Impossibile salvare il gasolio: " + err.message);
  }
  render();
}

/** Costo da fattura o provincia corretta di una spedizione. */
async function salvaCampoCosto(codice, campo, valore) {
  if (campo === "provincia") valore = valore.trim().toUpperCase();
  if (campo === "provincia" && valore && !/^[A-Z]{2}$/.test(valore)) {
    alert("La provincia è una sigla di due lettere, es. UD.");
    return render();
  }
  if (campo === "costoFattura" && valore.trim() && Costi.numero(valore) == null) {
    alert("Costo non valido: scrivi un importo, es. 7,50.");
    return render();
  }
  try {
    await api("/api/costi/spedizioni/" + encodeURIComponent(codice), {
      method: "PUT",
      body: JSON.stringify({ [campo]: valore }),
    });
    if (campo === "provincia") {
      // La provincia vale per la località: cambia anche altre righe, si rilegge tutto.
      return caricaCosti();
    }
    const r = stato.cDati.spedizioni.find((x) => x.codice === codice);
    if (r) r[campo] = Costi.numero(valore);
  } catch (err) {
    alert("Impossibile salvare: " + err.message);
  }
  render();
}

async function salvaTariffe(corpo, fatto) {
  try {
    const r = await api("/api/costi/tariffe", {
      method: "POST",
      body: JSON.stringify({ ...corpo, vettore: stato.cDati.vettore }),
    });
    stato.cDati.tariffe = r.tariffe;
    stato.cBozza = null;
    segnala("tariffe", fatto);
  } catch (err) {
    segnala("tariffe", "Tariffe non salvate: " + err.message);
  }
  render();
}

view.addEventListener("click", (e) => {
  if (stato.tab !== "costi") return;
  const t = e.target;

  const vista = t.closest("[data-cvista]");
  if (vista) {
    stato.cVista = vista.dataset.cvista;
    stato.messaggio = null;
    return render();
  }
  const vettore = t.closest("[data-cvettore]");
  if (vettore) return scegliVettoreCosti(vettore.dataset.cvettore);
  const tipo = t.closest("[data-ctipo]");
  if (tipo) {
    stato.cTipo = tipo.dataset.ctipo;
    return render();
  }
  const filtro = t.closest("[data-cfiltro]");
  if (filtro) {
    stato.cFiltro = filtro.dataset.cfiltro;
    return render();
  }
  if (t.closest("#c-esporta")) return esportaCostiCsv();

  if (t.closest("#c-aggiungi-zona")) {
    bozzaTariffe().zone.push({ nome: "", province: "", tariffe: Costi.FASCE.map(() => "") });
    return render();
  }
  const rimuovi = t.closest("[data-tz-rimuovi]");
  if (rimuovi) {
    bozzaTariffe().zone.splice(Number(rimuovi.dataset.tzRimuovi), 1);
    return render();
  }
  if (t.closest("#c-salva-tariffe")) return salvaTariffe(bozzaTariffe(), "Tariffe salvate.");
  if (t.closest("#c-annulla-tariffe")) {
    stato.cBozza = null;
    stato.messaggio = null;
    return render();
  }
  if (t.closest("#c-ripristina")) {
    if (!confirm(`Tornare alle tariffe del file Excel per ${stato.cDati.vettore}? Le tariffe attuali vengono sostituite.`)) {
      return;
    }
    return salvaTariffe({ ripristina: true }, "Ripristinate le tariffe dell'Excel.");
  }
});

view.addEventListener("input", (e) => {
  const el = e.target;
  if (el.dataset && el.dataset.tz !== undefined) {
    const z = bozzaTariffe().zone[Number(el.dataset.tz)];
    if (!z) return;
    const campo = el.dataset.campo;
    if (campo.startsWith("t")) z.tariffe[Number(campo.slice(1))] = el.value;
    else z[campo] = el.value;
  }
});

view.addEventListener("change", (e) => {
  const el = e.target;
  if (el.id === "c-anno" || el.id === "c-mese") {
    const v = el.value === "tutti" ? "tutti" : Number(el.value);
    if (el.id === "c-anno") stato.cAnno = v;
    else stato.cMese = v;
    render();
    return caricaCosti();
  }
  if (el.id === "c-gasolio") return salvaGasolio(el.value);
  if (el.dataset && el.dataset.cfatt) return salvaCampoCosto(el.dataset.cfatt, "costoFattura", el.value);
  if (el.dataset && el.dataset.cprov) return salvaCampoCosto(el.dataset.cprov, "provincia", el.value);
});

/* — utenti — */

/** Il server ha chiuso la sessione (password cambiata, utente rimosso, scadenza): si rientra. */
function tornaAlLogin() {
  location.href = "/login";
}

async function creaUtente() {
  const u = stato.uNuovo;
  try {
    const r = await api("/api/utenti", {
      method: "POST",
      body: JSON.stringify({ utente: u.utente.trim(), nome: u.nome.trim(), password: u.password }),
    });
    applicaStato(r.stato);
    stato.uNuovo = { utente: "", nome: "", password: "" };
    segnala("utenti", `Utente «${u.utente.trim()}» aggiunto.`);
  } catch (err) {
    segnala("utenti", err.message);
  }
  render();
}

async function salvaUtente() {
  const m = stato.uModifica;
  if (!m) return;
  try {
    const r = await api(`/api/utenti/${m.id}`, {
      method: "PUT",
      body: JSON.stringify({ nome: m.nome.trim(), password: m.password }),
    });
    if (r.uscito) return tornaAlLogin();
    applicaStato(r.stato);
    stato.uModifica = null;
    segnala("utenti", `Utente «${m.utente}» aggiornato.`);
  } catch (err) {
    segnala("utenti", err.message);
  }
  render();
}

async function rimuoviUtente(id) {
  const u = stato.utenti.find((x) => x.id === id);
  if (!u) return;
  if (!confirm(`Eliminare l'utente «${u.utente}»? Non potrà più entrare nel portale.`)) return;
  try {
    const r = await api(`/api/utenti/${id}`, { method: "DELETE" });
    if (r.uscito) return tornaAlLogin();
    applicaStato(r.stato);
    if (stato.uModifica && stato.uModifica.id === id) stato.uModifica = null;
    segnala("utenti", `Utente «${u.utente}» eliminato.`);
  } catch (err) {
    segnala("utenti", err.message);
  }
  render();
}

async function esci() {
  try {
    await api("/api/logout", { method: "POST" });
  } catch (err) {
    console.error(err);
  }
  tornaAlLogin();
}

/** Chi è collegato, accanto al pulsante di uscita. La chiama render(): il nome cambia
    quando l'utente modifica sé stesso dalla schermata Utenti. */
function mostraUtente() {
  const el = document.getElementById("nav-utente");
  if (el && stato.utente) el.textContent = stato.utente.nome || stato.utente.utente;
}

const bottoneEsci = document.getElementById("esci");
if (bottoneEsci) bottoneEsci.addEventListener("click", esci);

/* — aggiornamenti in tempo reale —
   Il server avvisa (Server-Sent Events, /api/eventi) quando qualcuno salva qualcosa: la
   pagina rilegge i dati della schermata aperta. I moduli in compilazione non si toccano:
   i loro valori stanno nello stato e il ridisegno li rimette uguali. */

/** Campi il cui valore si salva solo uscendo dal campo: se ci si è scritto qualcosa, un
    ridisegno lo cancellerebbe, quindi l'aggiornamento aspetta che se ne esca. */
function campoNonSalvato() {
  const el = document.activeElement;
  if (!el || !view.contains(el) || el.tagName !== "INPUT") return false;
  // Un campo data col focus può avere il calendario aperto: un ridisegno lo chiuderebbe.
  if (el.type === "date") return true;
  const salvaInUscita = el.dataset.cfatt || el.dataset.cprov || el.id === "c-gasolio";
  return !!salvaInUscita && el.value !== el.defaultValue;
}

let timerAggiorna = null;
let aggiornaInAttesa = false;

function programmaAggiornamento() {
  clearTimeout(timerAggiorna);
  // Più salvataggi ravvicinati (un borderò, un'importazione) diventano una lettura sola.
  timerAggiorna = setTimeout(aggiornaDaRemoto, 300);
}

async function aggiornaDaRemoto() {
  if (campoNonSalvato()) {
    aggiornaInAttesa = true;
    return;
  }
  aggiornaInAttesa = false;
  try {
    const s = await api("/api/stato?q=" + encodeURIComponent(stato.cerca));
    // Solo gli elenchi condivisi: sede scelta, ricerca del modulo e testi in modifica restano.
    stato.storico = s.storico;
    stato.bordero = s.bordero || [];
    stato.giornate = s.giornate || [];
    stato.prossimoCodice = s.prossimoCodice;
    stato.totaleClienti = s.totaleClienti;
    if (FORMATI.includes(s.formato)) stato.formato = s.formato;
    if (s.utenti) stato.utenti = s.utenti;
    // Sedi e vettori: il testo della pagina Anagrafica si aggiorna solo se non lo si sta cambiando.
    if (stato.sediTesto === stato.sedi.join("\n")) stato.sediTesto = s.sedi.join("\n");
    if (stato.vettoriTesto === stato.vettori.join("\n")) stato.vettoriTesto = s.vettori.join("\n");
    stato.sedi = s.sedi;
    stato.vettori = s.vettori;
    if (!s.vettori.includes(stato.vettore)) stato.vettore = s.vettori[0] || "";
    if (!s.vettori.includes(stato.bVettore)) stato.bVettore = s.vettori[0] || "";
    if (!s.sedi.includes(stato.bSede)) stato.bSede = s.mittente || s.sedi[0] || "";
  } catch (err) {
    console.error(err);
    return;
  }
  if (stato.tab === "storico") cercaStorico(true);
  if (stato.tab === "costi") caricaCosti();
  if (stato.tab === "ritiri") caricaRitiri();
  if (stato.tab === "rubrica") caricaAnagrafica();
  if (stato.tab === "bordero") {
    if (stato.bAperto) {
      try {
        stato.bAperto = await api("/api/bordero?numero=" + encodeURIComponent(stato.bAperto.numero));
      } catch (err) {
        console.error(err);
      }
    }
    return caricaGiornata(true);
  }
  render();
}

// Uscendo dal campo che bloccava l'aggiornamento, lo si recupera.
view.addEventListener("focusout", () => {
  if (aggiornaInAttesa) setTimeout(() => aggiornaInAttesa && programmaAggiornamento(), 50);
});

/** Il pallino accanto al nome utente: pieno se gli aggiornamenti arrivano, vuoto se no. */
function segnalaCollegamento(attivo) {
  const dot = document.querySelector(".nav-meta .dot");
  if (!dot) return;
  dot.classList.toggle("dot-spento", !attivo);
  dot.title = attivo ? "Aggiornamenti in tempo reale attivi" : "Aggiornamenti in tempo reale non disponibili: riprovo…";
}

function ascoltaCambi() {
  if (window.apiLocale || typeof EventSource === "undefined") return;
  let giaCollegato = false;
  const fonte = new EventSource("/api/eventi");
  fonte.addEventListener("open", () => {
    segnalaCollegamento(true);
    // Dopo un'interruzione si rilegge: nel frattempo qualcuno può aver salvato.
    if (giaCollegato) programmaAggiornamento();
    giaCollegato = true;
  });
  fonte.addEventListener("cambio", (e) => {
    let d = {};
    try {
      d = JSON.parse(e.data);
    } catch {
      /* avviso illeggibile: si aggiorna comunque */
    }
    if (d.client !== ID_PAGINA) programmaAggiornamento();
  });
  fonte.addEventListener("error", () => {
    segnalaCollegamento(false);
    if (fonte.readyState !== EventSource.CLOSED) return; // il browser riprova da solo
    // Chiusa per davvero (sessione scaduta o server giù): si controlla la sessione, che
    // riporta al login se serve, e si riprova fra qualche secondo.
    setTimeout(async () => {
      try {
        await api("/api/stato");
        ascoltaCambi();
      } catch {
        setTimeout(ascoltaCambi, 10000);
      }
    }, 5000);
  });
}

async function avvia() {
  // Nell'ambiente di prova non c'è un server: accesso e utenti non hanno senso.
  if (window.apiLocale) document.querySelectorAll(".solo-server").forEach((el) => el.remove());
  try {
    applicaStato(await api("/api/stato"));
  } catch (err) {
    view.innerHTML = `<div class="storico"><h2 class="page-title">Server non raggiungibile</h2><p class="text-muted">${esc(
      err.message
    )}</p></div>`;
    return;
  }
  const tab = ["nuova", "storico", "ritiri", "costi", "rubrica", "bordero", "utenti"];
  const hash = location.hash.replace("#", "");
  vaiA(tab.includes(hash) && !(hash === "utenti" && window.apiLocale) ? hash : "nuova");
  ascoltaCambi();
}

avvia();

/* Backend locale per l'ambiente di prova: stesse rotte del server, ma i dati
   stanno nel browser (localStorage). Nessuna riga dell'interfaccia cambia. */
(() => {
  const CHIAVE = "etichette-demo-v1";
  const LIMITE = 50;

  // CLIENTI_DEMO è iniettato dal build: [codice, ragione sociale, indirizzo, cap/città]
  /** La provincia nel suo campo, come sul server: «33017 TARCENTO-UD» → «33017 TARCENTO» + UD. */
  const conProvinciaSeparata = (c) => {
    if (c.provincia !== undefined) return c;
    const { capCitta, provincia } = window.Costi.separaProvincia(c.cap_citta, "");
    return { ...c, cap_citta: capCitta, provincia };
  };

  const anagraficaIniziale = (window.CLIENTI_DEMO || []).map((c, i) =>
    conProvinciaSeparata({ id: i + 1, codice: c[0], ragione_sociale: c[1], indirizzo: c[2], cap_citta: c[3] })
  );

  const iniziale = () => ({
    clienti: anagraficaIniziale,
    sedi: ["Magazzino Udine", "Deposito Trieste", "Sede Pordenone", "Filiale Gorizia"],
    vettori: ["Trasporti Bianchi", "Corriere Alpi", "Logistica Padana", "Ritiro in sede"],
    mittente: "Magazzino Udine",
    spedizioni: [],
    bordero: [],
    contatore: {},
    contatoreBordero: {},
  });

  let db;
  try {
    const salvato = localStorage.getItem(CHIAVE);
    db = salvato ? JSON.parse(salvato) : iniziale();
    if (!db.clienti || !db.clienti.length) db.clienti = anagraficaIniziale;
    db.clienti = db.clienti.map(conProvinciaSeparata);
    db.fornitori = db.fornitori || [];
    db.bordero = db.bordero || [];
    db.contatoreBordero = db.contatoreBordero || {};
  } catch {
    db = iniziale();
  }

  function salva() {
    try {
      localStorage.setItem(CHIAVE, JSON.stringify(db));
    } catch (e) {
      console.warn("stato non salvato:", e.message);
    }
  }

  /** Come sul server: ogni riga dell'anagrafica è un indirizzo di consegna.
      Una sede nuova si aggiunge, non sostituisce quelle che il cliente ha già. */
  /** Ritrova o aggiunge un indirizzo nell'anagrafica indicata (clienti o fornitori). */
  function ritrovaOAggiungi(tipo, dati) {
    const uguale = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
    const lista = db[tipo];
    const esistente = lista.find(
      (c) =>
        uguale(c.ragione_sociale, dati.ragione_sociale) &&
        uguale(c.indirizzo, dati.indirizzo) &&
        uguale(c.cap_citta, dati.cap_citta) &&
        uguale(c.provincia, dati.provincia)
    );
    if (esistente) return esistente;
    const codice = lista.find((c) => uguale(c.ragione_sociale, dati.ragione_sociale) && c.codice)?.codice || "";
    const nuovo = { id: Math.max(0, ...lista.map((c) => c.id)) + 1, codice, piva: "", ...dati };
    lista.push(nuovo);
    lista.sort((a, b) => a.ragione_sociale.localeCompare(b.ragione_sociale, "it"));
    return nuovo;
  }

  function salvaDestinatario(corpo) {
    const { capCitta, provincia } = window.Costi.separaProvincia(corpo.capCitta, corpo.provincia);
    const dati = {
      ragione_sociale: String(corpo.destinatario || "").trim(),
      indirizzo: String(corpo.indirizzo || "").trim(),
      cap_citta: capCitta,
      provincia,
    };
    if (!dati.ragione_sociale) throw new Error("Manca il destinatario");
    return ritrovaOAggiungi("clienti", dati);
  }

  function cerca(q) {
    const query = String(q || "").trim().toLowerCase();
    const ordinati = db.clienti;
    if (!query) return ordinati.slice(0, LIMITE);
    const iniziano = [];
    const contengono = [];
    for (const c of ordinati) {
      const nome = c.ragione_sociale.toLowerCase();
      if (c.codice === query || nome.startsWith(query)) iniziano.push(c);
      else if (
        nome.includes(query) ||
        c.cap_citta.toLowerCase().includes(query) ||
        c.indirizzo.toLowerCase().includes(query)
      )
        contengono.push(c);
      if (iniziano.length >= LIMITE) break;
    }
    return iniziano.concat(contengono).slice(0, LIMITE);
  }

  const codiceDa = (anno, seq) => "SI-" + anno + "-" + String(seq).padStart(4, "0");

  /** Il numero del documento di trasporto: obbligatorio, una riga sola. */
  const ddtValido = (v) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 40);

  /** Il peso in kg: obbligatorio per le spedizioni nuove, come sul server. Accetta la virgola. */
  function pesoValido(v) {
    const n = Number(String(v ?? "").replace(",", ".").trim());
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(Math.round(n * 1000) / 1000, 99999);
  }

  function prossimoCodice() {
    const anno = new Date().getFullYear();
    return codiceDa(anno, (db.contatore[anno] || 0) + 1);
  }

  const giornoLocale = (iso) => {
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };

  function elencoBordero() {
    return db.bordero.map((b) => {
      const righe = db.spedizioni.filter((s) => s.bordero === b.numero);
      return {
        numero: b.numero,
        giorno: b.giorno,
        vettore: b.vettore,
        mittente: b.mittente,
        creatoAt: b.creatoAt,
        spedizioni: righe.length,
        colli: righe.reduce((n, r) => n + r.colli, 0),
      };
    });
  }

  function borderoDettaglio(numero) {
    const b = db.bordero.find((x) => x.numero === numero);
    if (!b) return null;
    const righe = db.spedizioni.filter((s) => s.bordero === numero).slice().reverse();
    return {
      ...b,
      righe,
      colli: righe.reduce((n, r) => n + r.colli, 0),
      peso: righe.reduce((n, r) => n + (Number(r.peso) || 0), 0),
    };
  }

  /** Le giornate con spedizioni, dalla più recente: alimentano il menu del borderò. */
  function giornate(limite = 30) {
    const conteggi = new Map();
    for (const s of db.spedizioni) {
      const giorno = giornoLocale(s.data);
      const g = conteggi.get(giorno) || { giorno, spedizioni: 0, colli: 0, liberi: 0, sedi: {} };
      g.spedizioni++;
      g.colli += s.colli;
      if (!s.bordero) g.liberi++;
      const f = (g.sedi[s.mittente] = g.sedi[s.mittente] || { spedizioni: 0, liberi: 0 });
      f.spedizioni++;
      if (!s.bordero) f.liberi++;
      conteggi.set(giorno, g);
    }
    return [...conteggi.values()].sort((a, b) => b.giorno.localeCompare(a.giorno)).slice(0, limite);
  }

  function stato(q) {
    return {
      clienti: cerca(q),
      totaleClienti: db.clienti.length,
      limiteRicerca: LIMITE,
      sedi: db.sedi,
      mittente: db.sedi.includes(db.mittente) ? db.mittente : db.sedi[0] || "",
      vettori: db.vettori,
      storico: db.spedizioni.slice(0, 200),
      bordero: elencoBordero(),
      giornate: giornate(),
      formato: [2, 4, 1].includes(db.formato) ? db.formato : 2,
      prossimoCodice: prossimoCodice(),
      oggi: giornoLocale(new Date().toISOString()),
    };
  }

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
    return campi.map((x) => x.trim());
  }

  const COLONNE = {
    codice: /^(codice|cod\.? ?cliente|id)$/,
    ragione_sociale: /^(ragione ?sociale|nome|cliente|destinatario|denominazione)$/,
    indirizzo: /^(indirizzo|via|recapito)$/,
    cap_citta: /^(cap ?\/? ?citt[àa]'?|citt[àa]|localit[àa]|comune|cap)$/,
  };

  function parseCsv(testo) {
    const righe = String(testo || "")
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter(Boolean);
    if (!righe.length) return [];
    const sep = [";", "\t", ","].reduce(
      (best, s) => (dividiRiga(righe[0], s).length > dividiRiga(righe[0], best).length ? s : best),
      ";"
    );
    const intestazione = dividiRiga(righe[0], sep).map((c) => c.toLowerCase().replace(/\s+/g, " "));
    const mappa = {};
    for (const [campo, re] of Object.entries(COLONNE)) {
      const i = intestazione.findIndex((c) => re.test(c));
      if (i !== -1) mappa[campo] = i;
    }
    const conIntestazione = mappa.ragione_sociale !== undefined;
    const dati = conIntestazione ? righe.slice(1) : righe;
    if (!conIntestazione) Object.assign(mappa, { ragione_sociale: 0, indirizzo: 1, cap_citta: 2 });
    const out = [];
    dati.forEach((riga) => {
      const campi = dividiRiga(riga, sep);
      const val = (campo) => (mappa[campo] !== undefined ? campi[mappa[campo]] || "" : "");
      const ragione = val("ragione_sociale");
      if (!ragione) return;
      out.push({
        id: out.length + 1,
        codice: val("codice").replace(/\.0$/, ""),
        ragione_sociale: ragione,
        indirizzo: val("indirizzo"),
        ...(() => {
          const { capCitta, provincia } = window.Costi.separaProvincia(val("cap_citta"), val("provincia"));
          return { cap_citta: capCitta, provincia };
        })(),
      });
    });
    return out;
  }

  /* — province per località, ricerca e ritiri — */

  const provinciaDi = (propria, capCitta) =>
    propria || (db.province || {})[window.Costi.chiaveLocalita(capCitta)] || "";

  const conProvincia = (r) => ({
    ...r,
    provinciaScritta: r.provincia,
    provincia: provinciaDi(r.provincia, r.capCitta),
  });

  /** Il fornitore di un ritiro finisce nell'anagrafica fornitori, come sul server. */
  function ricordaFornitore(r) {
    ritrovaOAggiungi("fornitori", {
      ragione_sociale: r.fornitore,
      indirizzo: r.indirizzo,
      cap_citta: r.capCitta,
      provincia: r.provincia,
    });
  }

  /** Ogni parola cercata deve comparire in almeno un campo. */
  function corrisponde(q, campi) {
    const testo = campi.map((c) => String(c ?? "").toLowerCase()).join(" \u0001 ");
    return String(q || "")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .every((p) => testo.includes(p));
  }

  function clienteValido(b) {
    const testo = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
    const c = {
      codice: testo(b.codice, 40),
      ragione_sociale: testo(b.ragione_sociale, 160),
      indirizzo: testo(b.indirizzo, 200),
      ...(() => {
        const { capCitta, provincia } = window.Costi.separaProvincia(testo(b.cap_citta, 120), testo(b.provincia, 2));
        return { cap_citta: capCitta, provincia };
      })(),
      piva: testo(b.piva, 40),
    };
    if (!c.ragione_sociale) throw new Error("Manca la ragione sociale");
    return c;
  }

  const tipoAnagrafica = (t) => (t === "fornitori" ? "fornitori" : "clienti");

  function cercaIn(tipo, q, limite) {
    return db[tipo]
      .filter((c) => corrisponde(q, [c.ragione_sociale, c.indirizzo, c.cap_citta, c.provincia, c.codice, c.piva]))
      .sort((a, b) => a.ragione_sociale.localeCompare(b.ragione_sociale, "it"))
      .slice(0, limite);
  }

  function datiAnagrafica(tipo, q) {
    const t = tipoAnagrafica(tipo);
    return {
      tipo: t,
      righe: cercaIn(t, q, 300),
      totali: { clienti: db.clienti.length, fornitori: db.fornitori.length },
      totaleClienti: db.clienti.length,
      limite: 300,
    };
  }

  function ritiroValido(b) {
    const testo = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
    const data = String(b.data || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error("Manca la data del ritiro");
    if (!testo(b.vettore, 80)) throw new Error("Manca il vettore");
    if (!testo(b.fornitore, 160)) throw new Error("Manca il fornitore");
    if (testo(b.provincia, 3) && !/^[A-Za-z]{2}$/.test(testo(b.provincia, 3))) {
      throw new Error("La provincia è una sigla di due lettere");
    }
    const { capCitta, provincia } = window.Costi.separaProvincia(testo(b.capCitta, 120), testo(b.provincia, 2));
    const prezzo = window.Costi.numero(b.prezzoNetto);
    if (prezzo != null && prezzo < 0) throw new Error("Prezzo netto non valido");
    return {
      data,
      vettore: testo(b.vettore, 80),
      fornitore: testo(b.fornitore, 160),
      indirizzo: testo(b.indirizzo, 200),
      capCitta,
      provincia,
      riferimento: testo(b.riferimento, 80),
      colli: Math.max(1, Math.min(99, Number(b.colli) || 1)),
      peso: pesoValido(b.peso),
      prezzoNetto: prezzo == null ? null : Math.round(prezzo * 100) / 100,
      note: String(b.note ?? "").trim().slice(0, 1000),
      stato: b.stato === "ritirato" ? "ritirato" : "richiesto",
    };
  }

  /** I mesi presenti in un elenco di date, dal più recente, con quanti sono. */
  function contaMesi(date) {
    const conta = new Map();
    for (const d of date) conta.set(d.slice(0, 7), (conta.get(d.slice(0, 7)) || 0) + 1);
    return [...conta.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([mese, n]) => ({ mese, n }));
  }

  function datiRitiri(q, mese) {
    const ritiri = (db.ritiri || [])
      .filter((r) => !mese || r.data.slice(0, 7) === mese)
      .filter((r) => corrisponde(q, [r.numero, r.fornitore, r.indirizzo, r.capCitta, r.riferimento, r.vettore, r.note]))
      .sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id)
      .map(conProvincia);
    const tariffe = {};
    for (const v of new Set(db.vettori.concat(ritiri.map((r) => r.vettore)))) {
      tariffe[v] = (db.tariffe || {})[v] || window.Costi.TARIFFE_DEFAULT;
    }
    const mesi = contaMesi((db.ritiri || []).map((r) => r.data));
    return { ritiri, mesi, tariffe, oggi: giornoLocale(new Date().toISOString()) };
  }

  window.apiLocale = async (percorso, opzioni) => {
    const [rotta, query] = percorso.split("?");
    const q = new URLSearchParams(query || "").get("q") || "";
    const corpo = opzioni && opzioni.body ? JSON.parse(opzioni.body) : {};
    const metodo = (opzioni && opzioni.method) || "GET";

    if (rotta === "/api/stato") return stato(q);
    if (rotta === "/api/clienti" && metodo === "GET") return { clienti: cerca(q), totaleClienti: db.clienti.length };

    if (rotta === "/api/clienti" && metodo === "POST") {
      const clienti = parseCsv(corpo.csv);
      if (!clienti.length) throw new Error("Nessuna riga valida nel CSV");
      db.clienti = clienti;
      salva();
      return { importati: clienti.length, stato: stato("") };
    }

    if (rotta === "/api/sedi" || rotta === "/api/vettori") {
      const campo = rotta === "/api/sedi" ? "sedi" : "vettori";
      const pulite = (corpo[campo] || [])
        .map((s) => String(s).trim())
        .filter(Boolean)
        .filter((s, i, a) => a.indexOf(s) === i);
      if (!pulite.length) throw new Error(campo === "sedi" ? "Serve almeno una sede" : "Serve almeno un vettore");
      db[campo] = pulite;
      salva();
      return { stato: stato("") };
    }

    if (rotta === "/api/formato") {
      const n = Number(corpo.formato);
      if (![2, 4, 1].includes(n)) throw new Error("formato non previsto");
      db.formato = n;
      salva();
      return { formato: n };
    }

    if (rotta === "/api/mittente") {
      db.mittente = String(corpo.mittente || "");
      salva();
      return { mittente: db.mittente };
    }

    if (rotta === "/api/spedizioni" && metodo === "GET") {
      const giorno = new URLSearchParams(query || "").get("giorno") || giornoLocale(new Date().toISOString());
      const vettore = new URLSearchParams(query || "").get("vettore") || "";
      const mittente = new URLSearchParams(query || "").get("mittente") || "";
      return {
        giorno,
        spedizioni: db.spedizioni
          .filter(
            (s) =>
              giornoLocale(s.data) === giorno && (!vettore || s.vettore === vettore) && (!mittente || s.mittente === mittente)
          )
          .slice()
          .reverse(),
      };
    }

    if (rotta === "/api/bordero" && metodo === "GET") {
      const numero = new URLSearchParams(query || "").get("numero");
      if (!numero) return { bordero: elencoBordero() };
      const b = borderoDettaglio(numero);
      if (!b) throw new Error("borderò inesistente");
      return b;
    }

    if (rotta.startsWith("/api/bordero/") && metodo === "POST") {
      const numero = decodeURIComponent(rotta.slice("/api/bordero/".length));
      const b = db.bordero.find((x) => x.numero === numero);
      if (!b) throw new Error("borderò inesistente");
      const codici = (corpo.codici || []).map(String);
      const righe = codici.map((c) => db.spedizioni.find((s) => s.codice === c));
      if (righe.some((r) => !r)) throw new Error("spedizione inesistente");
      for (const r of righe) {
        if (r.bordero) throw new Error("La spedizione " + r.codice + " è già nel borderò " + r.bordero + ".");
        if (giornoLocale(r.data) !== b.giorno)
          throw new Error("La spedizione " + r.codice + " non è della giornata del borderò.");
        if (r.vettore !== b.vettore)
          throw new Error("La spedizione " + r.codice + " è di un altro vettore (" + r.vettore + ").");
        if (r.mittente !== b.mittente)
          throw new Error("La spedizione " + r.codice + " parte da " + r.mittente + ", non da " + b.mittente + ".");
      }
      righe.forEach((r) => (r.bordero = numero));
      salva();
      return { bordero: borderoDettaglio(numero), stato: stato("") };
    }

    if (rotta === "/api/bordero" && metodo === "POST") {
      const codici = (corpo.codici || []).map(String);
      const righe = db.spedizioni.filter((s) => codici.includes(s.codice) && !s.bordero);
      if (!righe.length) throw new Error("nessuna spedizione da inserire");
      // Un borderò è di una sola filiale, come sul server.
      const altra = righe.find((r) => r.mittente !== String(corpo.mittente));
      if (altra) throw new Error("La spedizione " + altra.codice + " parte da " + altra.mittente + ", non da " + corpo.mittente + ".");
      const anno = new Date().getFullYear();
      const seq = (db.contatoreBordero[anno] || 0) + 1;
      db.contatoreBordero[anno] = seq;
      const numero = "BO-" + anno + "-" + String(seq).padStart(4, "0");
      db.bordero.unshift({
        numero,
        creatoAt: new Date().toISOString(),
        giorno: String(corpo.giorno || giornoLocale(new Date().toISOString())),
        vettore: String(corpo.vettore),
        mittente: String(corpo.mittente),
      });
      righe.forEach((r) => (r.bordero = numero));
      salva();
      return { bordero: borderoDettaglio(numero), stato: stato("") };
    }

    if (rotta.startsWith("/api/spedizioni/") && (metodo === "PUT" || metodo === "DELETE")) {
      const codice = decodeURIComponent(rotta.slice("/api/spedizioni/".length));
      const sp = db.spedizioni.find((s) => s.codice === codice);
      if (!sp) throw new Error("spedizione inesistente");
      if (sp.bordero)
        throw new Error(
          "La spedizione è nel borderò " + sp.bordero + ": non è più " + (metodo === "DELETE" ? "eliminabile." : "modificabile.")
        );
      if (metodo === "DELETE") {
        // Il contatore non torna indietro: il codice resta bruciato, come sul server.
        db.spedizioni = db.spedizioni.filter((s) => s.codice !== codice);
        salva();
        return { stato: stato(q) };
      }
      const ddt = ddtValido(corpo.ddt);
      if (!ddt) throw new Error("Manca il numero DDT");
      if (!pesoValido(corpo.peso)) throw new Error("Manca il peso in kg");
      const c = salvaDestinatario(corpo);
      Object.assign(sp, {
        vettore: String(corpo.vettore),
        mittente: String(corpo.mittente),
        clienteCodice: c.codice,
        nome: c.ragione_sociale,
        indirizzo: c.indirizzo,
        capCitta: c.cap_citta,
        provincia: c.provincia,
        colli: Math.max(1, Math.min(99, Number(corpo.colli) || 1)),
        ddt,
        peso: pesoValido(corpo.peso),
      });
      salva();
      return { codice, stato: stato(corpo.q || "") };
    }

    if (rotta === "/api/spedizioni") {
      const ddt = ddtValido(corpo.ddt);
      if (!ddt) throw new Error("Manca il numero DDT");
      if (!pesoValido(corpo.peso)) throw new Error("Manca il peso in kg");
      const c = salvaDestinatario(corpo);
      const anno = new Date().getFullYear();
      const seq = (db.contatore[anno] || 0) + 1;
      db.contatore[anno] = seq;
      const codice = codiceDa(anno, seq);
      db.spedizioni.unshift({
        codice,
        data: new Date().toISOString(),
        vettore: String(corpo.vettore),
        mittente: String(corpo.mittente),
        clienteCodice: c.codice,
        nome: c.ragione_sociale,
        indirizzo: c.indirizzo,
        capCitta: c.cap_citta,
        provincia: c.provincia,
        colli: Math.max(1, Math.min(99, Number(corpo.colli) || 1)),
        ddt,
        peso: pesoValido(corpo.peso),
        bordero: "",
      });
      salva();
      return { codice, stato: stato(corpo.q || "") };
    }

    /* — costi: stesse regole del server, in app/costi.js — */
    const Costi = window.Costi;
    // Un vettore alla volta: tariffe e gasolio sono salvati per vettore, come sul server.
    const vettoreCosti = (richiesto) =>
      richiesto ||
      (db.vettori.includes(db.vettoreCosti) && db.vettoreCosti) ||
      db.vettori.find((v) => /^TDE\b/i.test(String(v).trim())) ||
      db.vettori[0] ||
      "";

    if (rotta === "/api/costi" && metodo === "GET") {
      const p = new URLSearchParams(query || "");
      const anno = p.get("anno") === "tutti" ? "tutti" : Number(p.get("anno")) || new Date().getFullYear();
      const m = Number(p.get("mese"));
      const mese = m >= 1 && m <= 12 ? m : "tutti";
      const vettore = vettoreCosti(p.get("vettore") || "");
      const tutte = db.spedizioni
        .filter((s) => s.vettore === vettore)
        .reverse()
        .map((s) => ({
          codice: s.codice,
          data: giornoLocale(s.data),
          nome: s.nome,
          capCitta: s.capCitta,
          ddt: s.ddt,
          peso: s.peso,
          costoFattura: s.costoFattura == null ? null : s.costoFattura,
          provincia: provinciaDi(s.provinciaCosti, s.capCitta) || s.provincia || "",
        }));
      const anni = new Set([new Date().getFullYear()]);
      tutte.forEach((r) => anni.add(Number(r.data.slice(0, 4))));
      return {
        vettore,
        spedizioni: tutte.filter((r) => Costi.nelPeriodo(r.data, anno, mese)),
        anni: [...anni].sort((a, b) => b - a),
        tariffe: (db.tariffe || {})[vettore] || Costi.TARIFFE_DEFAULT,
        gasolio: (db.gasolio || {})[vettore] || {},
        ritiri: (db.ritiri || [])
          .filter((r) => r.vettore === vettore && Costi.nelPeriodo(r.data, anno, mese))
          .map(conProvincia),
      };
    }

    if (rotta === "/api/costi/vettore" && metodo === "POST") {
      db.vettoreCosti = String(corpo.vettore || "");
      salva();
      return { vettore: db.vettoreCosti };
    }

    if (rotta === "/api/costi/tariffe" && metodo === "POST") {
      const vettore = String(corpo.vettore || "").trim();
      if (!vettore) throw new Error("Le tariffe sono di un vettore: manca quale");
      const tariffe = corpo.ripristina ? Costi.TARIFFE_DEFAULT : Costi.validaTariffe(corpo);
      db.tariffe = { ...(db.tariffe || {}), [vettore]: tariffe };
      salva();
      return { tariffe };
    }

    if (rotta === "/api/costi/gasolio" && metodo === "POST") {
      const vettore = String(corpo.vettore || "").trim();
      const anno = Number(corpo.anno);
      const mese = Number(corpo.mese);
      if (!vettore) throw new Error("Il gasolio è di un vettore: manca quale");
      if (!anno || !(mese >= 1 && mese <= 12)) throw new Error("Il gasolio si indica per un mese preciso");
      const importo = Costi.numero(corpo.importo);
      if (importo != null && importo < 0) throw new Error("Importo non valido");
      db.gasolio = db.gasolio || {};
      const mesi = db.gasolio[vettore] || {};
      const chiave = anno + "-" + String(mese).padStart(2, "0");
      if (importo) mesi[chiave] = Math.round(importo * 100) / 100;
      else delete mesi[chiave];
      db.gasolio[vettore] = mesi;
      salva();
      return { gasolio: mesi };
    }

    if (rotta.startsWith("/api/costi/spedizioni/") && metodo === "PUT") {
      const codice = decodeURIComponent(rotta.slice("/api/costi/spedizioni/".length));
      const sp = db.spedizioni.find((s) => s.codice === codice);
      if (!sp) throw new Error("spedizione inesistente");
      if ("costoFattura" in corpo) {
        const costo = Costi.numero(corpo.costoFattura);
        if (costo != null && costo < 0) throw new Error("Costo non valido");
        sp.costoFattura = costo == null ? null : Math.round(costo * 100) / 100;
      }
      if ("provincia" in corpo) {
        const sigla = String(corpo.provincia || "").trim().toUpperCase();
        if (sigla && !/^[A-Z]{2}$/.test(sigla)) throw new Error("La provincia è una sigla di due lettere");
        // Come sul server: la provincia è della località, non della sola spedizione.
        const chiave = Costi.chiaveLocalita(sp.capCitta);
        if (chiave) {
          db.province = db.province || {};
          if (sigla) db.province[chiave] = sigla;
          else delete db.province[chiave];
          db.spedizioni.forEach((x) => {
            if (Costi.chiaveLocalita(x.capCitta) === chiave) x.provinciaCosti = "";
          });
        } else sp.provinciaCosti = sigla;
      }
      salva();
      return { ok: true };
    }

    /* — anagrafica: ricerca e modifica delle righe — */
    const parametri = new URLSearchParams(query || "");
    if (rotta === "/api/anagrafica" && metodo === "GET") return datiAnagrafica(parametri.get("tipo"), q);

    if (rotta === "/api/fornitori" && metodo === "GET") {
      const fornitori = cercaIn("fornitori", q, 30).map((r) => ({ ...r, tipo: "fornitore" }));
      const clienti = q.trim() ? cercaIn("clienti", q, 20).map((r) => ({ ...r, tipo: "cliente" })) : [];
      return { risultati: fornitori.concat(clienti) };
    }

    if (rotta === "/api/anagrafica" && metodo === "POST") {
      const t = tipoAnagrafica(corpo.tipo);
      const c = clienteValido(corpo);
      const id = db[t].reduce((n, x) => Math.max(n, x.id), 0) + 1;
      db[t] = db[t].concat({ id, ...c });
      salva();
      return { id, ...datiAnagrafica(t, corpo.q) };
    }

    if (rotta.startsWith("/api/anagrafica/") && (metodo === "PUT" || metodo === "DELETE")) {
      const id = Number(rotta.slice("/api/anagrafica/".length));
      const t = tipoAnagrafica(metodo === "DELETE" ? parametri.get("tipo") : corpo.tipo);
      const i = db[t].findIndex((x) => x.id === id);
      if (i === -1) throw new Error("indirizzo inesistente");
      db[t] = db[t].slice();
      if (metodo === "DELETE") db[t].splice(i, 1);
      else db[t][i] = { id, ...clienteValido(corpo) };
      salva();
      return datiAnagrafica(t, metodo === "DELETE" ? q : corpo.q);
    }

    /* — ricerca e ritiri, come sul server — */
    if (rotta === "/api/storico" && metodo === "GET") {
      const mese = new URLSearchParams(query || "").get("mese") || "";
      return {
        spedizioni: db.spedizioni
          .filter((x) => !mese || giornoLocale(x.data).slice(0, 7) === mese)
          .filter((x) =>
            corrisponde(q, [x.codice, x.ddt, x.nome, x.indirizzo, x.capCitta, x.vettore, x.bordero, x.clienteCodice, x.mittente])
          )
          .slice(0, mese ? 2000 : 200),
        mesi: contaMesi(db.spedizioni.map((x) => giornoLocale(x.data))),
      };
    }

    if (rotta === "/api/ritiri" && metodo === "GET") return datiRitiri(q, new URLSearchParams(query || "").get("mese") || "");

    if (rotta === "/api/ritiri" && metodo === "POST") {
      const r = ritiroValido(corpo);
      const anno = new Date().getFullYear();
      db.contatoreRitiri = db.contatoreRitiri || {};
      const seq = (db.contatoreRitiri[anno] || 0) + 1;
      db.contatoreRitiri[anno] = seq;
      const numero = "RI-" + anno + "-" + String(seq).padStart(4, "0");
      db.ritiri = db.ritiri || [];
      db.ritiriId = (db.ritiriId || 0) + 1;
      db.ritiri.push({ id: db.ritiriId, numero, ...r });
      ricordaFornitore(r);
      salva();
      return { numero, ...datiRitiri(corpo.q, corpo.mese) };
    }

    if (rotta.startsWith("/api/ritiri/") && (metodo === "PUT" || metodo === "DELETE")) {
      const id = Number(rotta.slice("/api/ritiri/".length));
      const i = (db.ritiri || []).findIndex((x) => x.id === id);
      if (i === -1) throw new Error("ritiro inesistente");
      if (metodo === "DELETE") db.ritiri.splice(i, 1);
      else {
        const r = ritiroValido(corpo);
        db.ritiri[i] = { ...db.ritiri[i], ...r };
        ricordaFornitore(r);
      }
      salva();
      return metodo === "DELETE"
        ? datiRitiri(q, new URLSearchParams(query || "").get("mese") || "")
        : datiRitiri(corpo.q, corpo.mese);
    }

    throw new Error("endpoint sconosciuto: " + rotta);
  };

  /* Nell'anteprima l'app gira dentro un iframe: la stampa diretta stamperebbe
     la pagina ospite, quindi i fogli vanno in una finestra dedicata. */
  window.stampaLocale = () => {
    const area = document.querySelector(".print-area");
    const finestra = area && window.open("", "_blank", "width=900,height=1000");
    if (!finestra) {
      window.print();
      return;
    }
    const stili = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
    finestra.document.write(
      `<!doctype html><html><head><meta charset="utf-8"><title>Etichette</title><style>${stili}
       html,body{margin:0;background:#fff}
       .print-area{display:block}
       .sheet{box-shadow:none !important;break-after:page}
       .print-area .sheet:last-child{break-after:auto}
       @page{size:A4;margin:0}</style></head><body>${area.outerHTML}</body></html>`
    );
    finestra.document.close();
    finestra.focus();
    setTimeout(() => {
      finestra.print();
      window.dispatchEvent(new Event("afterprint"));
    }, 250);
  };

  window.azzeraDemo = () => {
    localStorage.removeItem(CHIAVE);
    location.reload();
  };
})();

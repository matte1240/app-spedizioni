/* Calcolo dei costi di spedizione, con le stesse regole del foglio «analisi costi
   spedizioni» (fogli Spedizioni, Tariffe e Analisi):

   - la provincia è la sigla in fondo a «CAP / città» (…-PN, … GO, TV);
   - la zona dipende dalla provincia (Friuli: UD PN GO TS, Veneto: VE PD TV VR VI BL RO),
     altrimenti «DA DEFINIRE» e il costo non si calcola;
   - la fascia dipende dal peso: fino a 10, 30, 50, 100 kg, poi «Oltre 100 kg»;
   - fino a 100 kg si paga la tariffa della fascia, oltre si paga la tariffa
     «Oltre 100 kg» per ogni 100 kg o frazione (140 kg → 2 × tariffa);
   - il totale fattura è la somma dei costi per zona più il gasolio del mese.

   Rispetto al foglio c'è un ripiego: se la sigla manca («33100 Udine») la provincia
   si ricava dalle prime due cifre del CAP.

   Le tariffe sono di un vettore: ogni vettore ha la sua tabella, e parte da questa.

   Il file gira nel browser (window.Costi) e in Node (require), così server, demo e
   interfaccia usano un'unica versione delle regole. */
(function (radice, fabbrica) {
  if (typeof module === "object" && module.exports) module.exports = fabbrica();
  else radice.Costi = fabbrica();
})(typeof self !== "undefined" ? self : this, function () {
  /** Le fasce di peso del foglio Tariffe. L'ultima si paga a scaglioni di 100 kg. */
  const FASCE = [
    { nome: "0-10 kg", max: 10 },
    { nome: "11-30 kg", max: 30 },
    { nome: "31-50 kg", max: 50 },
    { nome: "51-100 kg", max: 100 },
    { nome: "Oltre 100 kg", max: Infinity },
  ];
  const SCAGLIONE_KG = 100;
  const DA_DEFINIRE = "DA DEFINIRE";

  /** Le tariffe del foglio Tariffe, nell'ordine delle fasce: il punto di partenza di ogni vettore. */
  const TARIFFE_DEFAULT = {
    zone: [
      { nome: "Friuli", province: ["UD", "PN", "GO", "TS"], tariffe: [7.5, 10, 12, 14, 12] },
      { nome: "Veneto", province: ["VE", "PD", "TV", "VR", "VI", "BL", "RO"], tariffe: [8, 11, 13, 15, 13] },
    ],
  };

  /** Fasce di CAP delle province di Friuli e Veneto: [da, a, sigla]. Servono a proporre la
      provincia quando la località non la dice. */
  const FASCE_CAP = [
    [33010, 33059, "UD"], [33100, 33100, "UD"],
    [33070, 33099, "PN"], [33170, 33170, "PN"],
    [34010, 34018, "TS"], [34100, 34151, "TS"],
    [34070, 34079, "GO"], [34170, 34170, "GO"],
    [30010, 30039, "VE"], [30100, 30176, "VE"],
    [31010, 31059, "TV"], [31100, 31100, "TV"],
    [32010, 32047, "BL"], [32100, 32100, "BL"],
    [35010, 35048, "PD"], [35100, 35143, "PD"],
    [36010, 36078, "VI"], [36100, 36100, "VI"],
    [37010, 37069, "VR"], [37100, 37142, "VR"],
    [45010, 45039, "RO"], [45100, 45100, "RO"],
  ];

  /** La provincia di un CAP di Friuli o Veneto, oppure "". */
  function provinciaDaCap(capCitta) {
    const n = Number(capDi(capCitta));
    const f = n ? FASCE_CAP.find(([da, a]) => n >= da && n <= a) : null;
    return f ? f[2] : "";
  }

  /** Prime due cifre del CAP → province possibili. Ripiego per i CAP fuori dalle fasce. */
  const CAP_PROVINCE = {
    30: ["VE"],
    31: ["TV"],
    32: ["BL"],
    33: ["UD", "PN"],
    34: ["TS", "GO"],
    35: ["PD"],
    36: ["VI"],
    37: ["VR"],
    45: ["RO"],
  };

  const MESI = [
    "Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno",
    "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre",
  ];

  const arrotonda = (n) => Math.round(n * 100) / 100;

  /** Un numero scritto all'italiana o all'inglese: «7,50», «1.234,5», «€ 12», «27». */
  function numero(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    let s = String(v ?? "").replace(/[€\s]/g, "").trim();
    if (!s) return null;
    if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
    else if (s.includes(",")) s = s.replace(",", ".");
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  /** La sigla di provincia in fondo alla località, se staccata dal resto
      («…TAGLIA-PN», «MONFALCONE GO», «TV», «Udine (UD)»). «33100 UDINE» non ne ha. */
  function siglaFinale(capCitta) {
    const m = String(capCitta || "")
      .toUpperCase()
      .trim()
      .match(/(?:^|[^A-Z])([A-Z]{2})\)?\.?$/);
    return m ? m[1] : "";
  }

  /** La località come chiave della provincia scritta a mano: maiuscole e spazi non contano.
      Vuota se la località non c'è (una correzione senza località vale solo per la sua riga). */
  const chiaveLocalita = (capCitta) => String(capCitta || "").toUpperCase().replace(/\s+/g, " ").trim();

  /** Le sigle delle province italiane (più le sarde soppresse, che restano negli indirizzi vecchi). */
  const PROVINCE = new Set(
    (
      "AG AL AN AO AP AQ AR AT AV BA BG BI BL BN BO BR BS BT BZ CA CB CE CH CL CN CO CR CS CT CZ EN FC FE " +
      "FG FI FM FR GE GO GR IM IS KR LC LE LI LO LT LU MB MC ME MI MN MO MS MT NA NO NU OR PA PC PD PE PG " +
      "PI PN PO PR PT PU PV PZ RA RC RE RG RI RM RN RO SA SI SO SP SR SS SU SV TA TE TN TO TP TR TS TV UD " +
      "VA VB VC VE VI VR VT VV CI VS OG OT"
    ).split(" ")
  );

  /** Separa la provincia dalla località: «33017 TARCENTO-UD» → { capCitta: "33017 TARCENTO",
      provincia: "UD" }. Una provincia già scritta a parte vince; la sigla in fondo alla località
      si toglie solo se è una provincia italiana vera, così nessun nome di paese si spezza. */
  function separaProvincia(capCitta, provincia) {
    let loc = String(capCitta || "").replace(/\s+/g, " ").trim();
    let prov = String(provincia || "").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(prov)) prov = "";
    // La sigla deve stare in fondo e staccata: «…-UD», «… UD», «(UD)», «UD.» o da sola.
    const m = loc.match(/(^|[\s\-–,(]+)\(?([A-Za-z]{2})\)?\.?$/);
    if (m && PROVINCE.has(m[2].toUpperCase())) {
      const sigla = m[2].toUpperCase();
      // Se la provincia scritta a parte è un'altra, la località resta com'è: meglio non perdere niente.
      if (!prov || prov === sigla) {
        prov = sigla;
        loc = loc.slice(0, m.index).replace(/[\s\-–,(]+$/, "").trim();
      }
    }
    return { capCitta: loc, provincia: prov };
  }

  /** La località da mostrare: «33017 TARCENTO (UD)». */
  const localitaCompleta = (capCitta, provincia) =>
    [String(capCitta || "").trim(), provincia ? "(" + provincia + ")" : ""].filter(Boolean).join(" ");

  const capDi = (capCitta) => (String(capCitta || "").match(/\b(\d{5})\b/) || [])[1] || "";

  const indiceZona = (tariffe, sigla) => tariffe.zone.findIndex((z) => z.province.includes(sigla));

  /** Provincia e zona di una località. `forzata` è una sigla già nota (colonna Provincia). */
  function zonaDi(capCitta, tariffe, forzata) {
    // Una provincia scritta a mano (colonna Provincia, correzione nella schermata) decide da sola.
    if (/^[A-Za-z]{2}$/.test(String(forzata || "").trim())) {
      const s = String(forzata).trim().toUpperCase();
      const i = indiceZona(tariffe, s);
      return { provincia: s, zona: i === -1 ? DA_DEFINIRE : tariffe.zone[i].nome, zonaIndice: i, daCap: false };
    }
    const sigla = siglaFinale(capCitta);
    if (sigla) {
      const i = indiceZona(tariffe, sigla);
      if (i !== -1) return { provincia: sigla, zona: tariffe.zone[i].nome, zonaIndice: i, daCap: false };
    }
    // Ripiego sul CAP: prima la fascia precisa della provincia, poi le prime due cifre
    // (che valgono solo se tutte le province possibili stanno nella stessa zona).
    const daCap = provinciaDaCap(capCitta);
    if (daCap && indiceZona(tariffe, daCap) !== -1) {
      const i = indiceZona(tariffe, daCap);
      return { provincia: daCap, zona: tariffe.zone[i].nome, zonaIndice: i, daCap: true };
    }
    const possibili = CAP_PROVINCE[capDi(capCitta).slice(0, 2)];
    if (possibili) {
      const indici = possibili.map((s) => indiceZona(tariffe, s));
      if (indici[0] !== -1 && indici.every((i) => i === indici[0])) {
        return { provincia: possibili.join("/"), zona: tariffe.zone[indici[0]].nome, zonaIndice: indici[0], daCap: true };
      }
    }
    return { provincia: sigla, zona: DA_DEFINIRE, zonaIndice: -1, daCap: false };
  }

  /** L'indice della fascia di peso. Come nel foglio, peso 0 o mancante cade nella prima
      fascia: la spedizione si paga comunque, ma la riga va segnalata. */
  function fasciaDi(peso) {
    const n = Number(peso) > 0 ? Number(peso) : 0;
    return FASCE.findIndex((f) => n <= f.max);
  }

  /** Arricchisce una spedizione { data, ddt, nome, capCitta, peso, costoFattura, provincia? }
      (`provincia` è la correzione a mano: vuota = si ricava dalla località)
      con provincia, zona, fascia, tariffa, costo calcolato e scostamento. */
  function calcolaRiga(r, tariffe) {
    const z = zonaDi(r.capCitta, tariffe, r.provincia);
    const peso = Number(r.peso) > 0 ? Number(r.peso) : 0;
    const fascia = fasciaDi(peso);
    const tariffa = z.zonaIndice !== -1 ? tariffe.zone[z.zonaIndice].tariffe[fascia] : null;
    let costo = null;
    if (tariffa != null) {
      costo = FASCE[fascia].max === Infinity ? Math.ceil(peso / SCAGLIONE_KG - 1e-9) * tariffa : tariffa;
      costo = arrotonda(costo);
    }
    const fattura = r.costoFattura == null || r.costoFattura === "" ? null : Number(r.costoFattura);
    return {
      ...r,
      peso,
      pesoMancante: peso === 0,
      provinciaForzata: /^[A-Za-z]{2}$/.test(String(r.provincia || "").trim()),
      provincia: z.provincia,
      provinciaDaCap: z.daCap,
      zona: z.zona,
      fascia,
      fasciaNome: FASCE[fascia].nome,
      tariffa,
      costo,
      costoFattura: Number.isFinite(fattura) ? fattura : null,
      scostamento: costo != null && Number.isFinite(fattura) ? arrotonda(fattura - costo) : null,
    };
  }

  /** Il foglio Analisi: riepilogo per fascia, per zona, gasolio e totale fattura.
      `ritiri` è il costo dei ritiri presso i fornitori, che entra solo nel totale fattura. */
  function riepiloga(righe, tariffe, gasolio, ritiri) {
    const voce = (nome) => ({ nome, spedizioni: 0, kg: 0, costo: 0 });
    const fasce = FASCE.map((f) => voce(f.nome));
    const zone = tariffe.zone.map((z) => voce(z.nome)).concat(voce(DA_DEFINIRE));
    let fatturato = 0;
    let nFatturate = 0;
    let scostamento = 0;

    for (const r of righe) {
      const costo = r.costo || 0;
      const f = fasce[r.fascia];
      f.spedizioni++;
      f.kg += r.peso;
      f.costo += costo;
      const z = zone.find((x) => x.nome === r.zona) || zone[zone.length - 1];
      z.spedizioni++;
      z.kg += r.peso;
      z.costo += costo;
      if (r.costoFattura != null) {
        fatturato += r.costoFattura;
        nFatturate++;
      }
      if (r.scostamento != null) scostamento += r.scostamento;
    }

    const medie = (v) => ({
      ...v,
      kg: arrotonda(v.kg),
      costo: arrotonda(v.costo),
      medioSpedizione: v.spedizioni ? v.costo / v.spedizioni : 0,
      medioKg: v.kg ? v.costo / v.kg : 0,
      pesoMedio: v.spedizioni ? v.kg / v.spedizioni : 0,
    });
    const totaleFasce = medie(
      fasce.reduce((t, f) => ({ ...t, spedizioni: t.spedizioni + f.spedizioni, kg: t.kg + f.kg, costo: t.costo + f.costo }), voce("Totale"))
    );
    const fasceOut = fasce.map((f) => ({ ...medie(f), quota: totaleFasce.costo ? f.costo / totaleFasce.costo : 0 }));
    const zoneOut = zone.map(medie);
    const costoZone = arrotonda(zoneOut.reduce((n, z) => n + z.costo, 0));
    const g = Number(gasolio) || 0;
    const rit = Number(ritiri) || 0;

    return {
      fasce: fasceOut,
      totaleFasce,
      zone: zoneOut,
      spedizioni: righe.length,
      kg: arrotonda(righe.reduce((n, r) => n + r.peso, 0)),
      costo: costoZone,
      gasolio: arrotonda(g),
      ritiri: arrotonda(rit),
      totaleFattura: arrotonda(costoZone + rit + g),
      fatturato: arrotonda(fatturato),
      nFatturate,
      scostamento: arrotonda(scostamento),
      daDefinire: righe.filter((r) => r.zona === DA_DEFINIRE).length,
      senzaPeso: righe.filter((r) => r.pesoMancante).length,
    };
  }

  /** La data cade nel periodo? `anno` e `mese` sono numeri oppure "tutti".
      Le righe senza data contano solo senza filtri, come nel foglio Analisi. */
  function nelPeriodo(giorno, anno, mese) {
    const tuttiAnni = anno === "tutti" || anno === "" || anno == null;
    const tuttiMesi = mese === "tutti" || mese === "" || mese == null;
    if (tuttiAnni && tuttiMesi) return true;
    const m = String(giorno || "").match(/^(\d{4})-(\d{2})/);
    if (!m) return false;
    return (tuttiAnni || Number(m[1]) === Number(anno)) && (tuttiMesi || Number(m[2]) === Number(mese));
  }

  /* — tariffe — */

  /** Controlla e ripulisce le tariffe scritte nella schermata. Lancia un Error leggibile. */
  function validaTariffe(t) {
    const zone = Array.isArray(t && t.zone) ? t.zone : [];
    if (!zone.length) throw new Error("Serve almeno una zona");
    if (zone.length > 30) throw new Error("Troppe zone");
    const nomi = new Set();
    const sigle = new Map();
    const pulite = zone.map((z) => {
      const nome = String((z && z.nome) || "").trim().slice(0, 40);
      if (!nome) throw new Error("Ogni zona deve avere un nome");
      if (nome.toUpperCase() === DA_DEFINIRE) throw new Error(`«${DA_DEFINIRE}» non può essere il nome di una zona`);
      if (nomi.has(nome.toLowerCase())) throw new Error(`Zona «${nome}» ripetuta`);
      nomi.add(nome.toLowerCase());
      const elenco = Array.isArray(z.province) ? z.province : String(z.province || "").split(/[\s,;]+/);
      const province = [...new Set(elenco.map((s) => String(s).trim().toUpperCase()).filter(Boolean))];
      for (const s of province) {
        if (!/^[A-Z]{2}$/.test(s)) throw new Error(`«${s}» non è una sigla di provincia (zona ${nome})`);
        if (sigle.has(s)) throw new Error(`La provincia ${s} è sia in ${sigle.get(s)} sia in ${nome}`);
        sigle.set(s, nome);
      }
      const tariffe = FASCE.map((f, i) => {
        const n = numero(z.tariffe && z.tariffe[i]);
        if (n == null || n < 0 || n > 100000) throw new Error(`Tariffa «${f.nome}» non valida per ${nome}`);
        return arrotonda(n);
      });
      return { nome, province, tariffe };
    });
    return { zone: pulite };
  }

  /* — esportazione — */

  /** Le righe calcolate in CSV per Excel (separatore «;», virgola decimale), con le
      colonne del foglio Spedizioni. */
  function csv(righe) {
    const n = (v) => (v == null || v === "" ? "" : String(v).replace(".", ","));
    const testo = (v) => {
      const s = String(v ?? "");
      return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const dataIt = (g) => {
      const m = String(g || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
      return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
    };
    const mese = (g) => {
      const m = String(g || "").match(/^\d{4}-(\d{2})/);
      return m ? MESI[Number(m[1]) - 1].toLowerCase() : "";
    };
    const intest = [
      "Num.Doc.", "Data Doc.", "Ragione Sociale", "Città", "Provincia", "Zona", "Peso kg", "Fascia peso",
      "Tariffa base €", "Costo calcolato €", "Costo inserito €", "Scostamento €", "Mese",
    ];
    const corpo = righe.map((r) =>
      [
        testo(r.ddt), dataIt(r.data), testo(r.nome), testo(r.capCitta), testo(r.provincia), testo(r.zona),
        n(r.peso || ""), testo(r.fasciaNome), n(r.tariffa), n(r.costo), n(r.costoFattura), n(r.scostamento), mese(r.data),
      ].join(";")
    );
    return "﻿" + [intest.join(";"), ...corpo].join("\r\n") + "\r\n";
  }

  return {
    FASCE,
    DA_DEFINIRE,
    TARIFFE_DEFAULT,
    MESI,
    numero,
    siglaFinale,
    zonaDi,
    fasciaDi,
    calcolaRiga,
    riepiloga,
    nelPeriodo,
    chiaveLocalita,
    separaProvincia,
    provinciaDaCap,
    localitaCompleta,
    validaTariffe,
    csv,
  };
});

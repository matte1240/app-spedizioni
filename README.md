# Etichette di spedizione

Portale interno per stampare etichette di spedizione per vettori che non forniscono un proprio
portale. Una etichetta per collo, numerata `1/3`, `2/3`…, impaginata su foglio A4 adesivo: due per
foglio (210 × 148,5 mm) oppure quattro (105 × 148,5 mm), a seconda dei fogli che si hanno.

## Avvio

```bash
npm start          # http://localhost:3000
```

Nessuna dipendenza da installare: il server usa `node:http` e il modulo SQLite integrato di Node
(`node:sqlite`), quindi serve **Node 22.5 o superiore**.

Il database viene creato al primo avvio in `data/etichette.db` (percorso modificabile con
`DB_PATH`, porta con `PORT`). `ADMIN_UTENTE` e `ADMIN_PASSWORD` decidono il primo utente, vedi
[Accesso](#accesso).

### Con Docker

L'immagine viene costruita e pubblicata su GHCR a ogni push su `main`
(`.github/workflows/docker.yml`, amd64 e arm64):

```bash
docker run -d --name etichette -p 3000:3000 -v etichette-dati:/data \
  ghcr.io/matte1240/app-spedizioni:latest
```

Il database sta nel volume montato su `/data`, quindi sopravvive agli aggiornamenti
dell'immagine. Per costruirla in locale: `docker build -t etichette . && docker run -p 3000:3000 -v
etichette-dati:/data etichette`.

### Con Docker Compose

`compose.yaml` fa la stessa cosa in una riga sola:

```bash
docker compose up -d      # http://localhost:3000
docker compose pull && docker compose up -d   # aggiorna all'ultima immagine
docker compose down       # ferma (il volume dei dati resta)
```

Usa l'immagine pubblicata su GHCR; per far costruire l'immagine dal codice di questa cartella,
commenta `image:` e togli il commento a `build: .`.

## Accesso

Il portale è protetto da una login: senza sessione ogni pagina rimanda a `/login` e le API
rispondono `401`.

Al primo avvio (database vuoto) viene creato un solo utente, `admin`, e **la sua password non è
fissa**: la scegli tu con `ADMIN_PASSWORD`, altrimenti il server ne genera una a caso. In quel caso
non finisce nei log — che girano fra `docker logs` e i raccoglitori esterni — ma in un file accanto
al database, leggibile solo dal proprietario:

```bash
docker compose exec etichette cat /data/password-iniziale.txt   # con Docker
cat data/password-iniziale.txt                                  # in locale
```

Entra, cambia la password dalla schermata Utenti e cancella il file. Con `ADMIN_UTENTE` cambi anche
il nome del primo utente. Le due variabili contano solo alla creazione del database: dopo, le
password si gestiscono dalla schermata Utenti.

Ogni utente ha la **sua sede di partenza proposta**: quella scelta nel modulo Nuova etichetta resta
salvata sul server per chi l'ha scelta (non nei cookie, quindi vale anche da un altro PC) e non cambia
quella dei colleghi. La prima volta si parte dalla prima sede dell'elenco.

Non ci sono ruoli né permessi: chi entra vede e fa tutto. La schermata **Utenti** serve solo a dire
chi può entrare — si aggiungono utenti, si cambia nome e password, si eliminano (l'ultimo rimasto
no, altrimenti nessuno potrebbe più entrare).

Le password sono salvate con `scrypt` e un salt per utente, mai in chiaro. La sessione è un cookie
`HttpOnly` che dura 30 giorni; cambiare la password di un utente, o eliminarlo, chiude subito le
sessioni aperte a suo nome. Le sessioni stanno in SQLite, quindi un riavvio del server non fa
uscire nessuno.

Il cookie non ha il flag `Secure`, così funziona anche sulla rete interna in HTTP semplice: se il
portale viene esposto fuori dall'azienda, mettilo dietro HTTPS. Un cookie illeggibile vale come
«nessuna sessione» e riporta alla login, invece di far fallire la richiesta.

L'ambiente di prova (`demo/`) non ha un server: lì accesso e utenti non compaiono.

## Ambiente di prova

`demo/etichette-demo.html` è l'applicazione in un unico file, con l'anagrafica incorporata e i dati
salvati nel browser (localStorage) invece che in SQLite: serve per provare l'interfaccia senza
installare nulla. Si rigenera con:

```bash
node demo/build.mjs [percorso/anagrafica.csv]
```

## Schermate

- **Nuova etichetta** — vettore, sede di partenza, numero DDT, peso, destinatario, numero colli,
  anteprima del foglio A4 e stampa. Il destinatario si cerca in anagrafica — il campo di ricerca
  mostra l'elenco solo mentre si scrive e lo richiude appena si sceglie una riga, riempiendo
  **ragione sociale, indirizzo di consegna e CAP / città**. I tre campi restano modificabili: quello
  che conta è dove va la merce, non la sede legale. Vedi
  [Anagrafica che si scrive da sola](#anagrafica-che-si-scrive-da-sola). `Salva senza stampare` registra la
  spedizione e basta: le etichette si stampano poi tutte insieme dal Borderò, senza sprecare mezzi
  fogli. Il **numero DDT è obbligatorio** (senza,
  i pulsanti restano spenti) e finisce in etichetta sotto il codice; anche il **peso in kg è
  obbligatorio** (accetta la virgola: serve al calcolo dei costi) e compare in etichetta accanto al
  numero di collo.
- **Borderò** — la distinta per l'autista: scegli **filiale**, vettore e giornata, spunta le spedizioni
  create e stampa. **Ogni borderò è di una sola filiale** (la sede di partenza delle spedizioni):
  l'elenco mostra solo le spedizioni partite da quella sede, i conteggi del menu delle giornate sono
  della filiale scelta, il server rifiuta di mettere nello stesso borderò spedizioni di sedi diverse
  (anche aggiungendole dopo), e il documento porta la filiale in evidenza sotto il numero. Nei
  «Borderò recenti» ogni riga mostra la sua filiale. La giornata si sceglie dal menu dei giorni che hanno spedizioni (con quante e quante sono
  ancora da assegnare), oppure dal campo data accanto per una data qualsiasi. Ogni borderò riceve un
  numero `BO-<anno>-<progressivo>`; il documento riporta DDT e peso di ogni riga, con i totali di
  colli e chilogrammi in fondo; una spedizione già inserita in un borderò non può finire in un
  secondo (resta in elenco, barrata, con il numero a cui appartiene). Il documento si impagina da
  solo su più fogli A4 e l'ultima pagina porta totali e firme. Un borderò già stampato si riapre da
  «Borderò recenti» e accetta altre spedizioni **della stessa giornata e dello stesso vettore**: si
  spuntano quelle ancora libere e si preme `Aggiungi al borderò`, poi lo si ristampa per sostituire
  la copia dell'autista. L'anteprima ha due viste, `Borderò` ed `Etichette`: la seconda impagina di
  fila le etichette di tutte le spedizioni scelte, due per foglio, così resta libero al massimo mezzo
  foglio in fondo invece di uno per spedizione con numero di colli dispari. `Stampa etichette` manda
  in stampa quella vista.
- **Storico** — le spedizioni registrate, con il borderò di appartenenza. La **barra di ricerca** filtra
  mentre si scrive, senza premere niente, su tutte le spedizioni (non solo le ultime 200): numero DDT,
  cliente, località, indirizzo, codice, vettore, borderò. Più parole restringono la ricerca
  (`rossi 5502`). Accanto, il menu dei **mesi** (con quante spedizioni ha ciascuno) mostra tutte le
  spedizioni di un mese, anche insieme alla ricerca. `Ristampa` riapre i
  dati nel modulo mantenendo il codice originale, senza consumare un nuovo numero. `Modifica`
  corregge vettore, sede di partenza, destinatario e colli di una spedizione già stampata (codice e
  data restano quelli originali), `Elimina` la cancella — il codice però non viene riutilizzato. Le
  due azioni restano disponibili finché la spedizione non entra in un borderò: da quel momento sono
  disattivate, perché il documento è già in mano all'autista.
- **Ritiri** — le richieste di ritiro presso i fornitori; vedi
  [Ritiri presso i fornitori](#ritiri-presso-i-fornitori).
- **Costi** — per il vettore scelto, il costo di ogni spedizione secondo le sue tariffe, con i
  riepiloghi per fascia di peso e per zona e il totale da confrontare con la sua fattura. Vedi [Costi di spedizione](#costi-di-spedizione).
- **Anagrafica** — due elenchi, scelti con i pulsanti in alto: **Clienti** (indirizzi di consegna) e
  **Fornitori** (indirizzi di ritiro). Una **ricerca** filtra mentre si scrive (nome, indirizzo,
  località, provincia, codice, P.IVA; fino a 300 righe). Ogni riga si corregge con `Modifica`
  direttamente nella tabella (Invio salva, Esc annulla) e si può eliminare; `Nuovo indirizzo` /
  `Nuovo fornitore` ne aggiunge uno a mano; `Usa` apre una nuova etichetta (clienti) o un nuovo
  ritiro (fornitori) già compilati. Spedizioni e ritiri già registrati non cambiano: tengono
  l'indirizzo con cui sono nati. A fianco: importazione dei destinatari da CSV (incolla il testo oppure apri un file) e i due
  elenchi dell'applicazione, uno per riga: le **sedi di partenza** e i **vettori**. L'ordine delle
  righe è quello dei pulsanti nelle altre schermate; le spedizioni già registrate tengono il vettore
  con cui sono nate, anche se lo togli dall'elenco.
- **Utenti** — chi può entrare nel portale: si aggiunge un utente (nome utente, nome e cognome,
  password), se ne cambia il nome o la password, lo si elimina. Tutti hanno gli stessi permessi;
  vedi [Accesso](#accesso).

## Aggiornamenti in tempo reale

Quando qualcuno salva qualcosa (spedizioni, borderò, ritiri, anagrafica, tariffe, sedi, vettori,
utenti), le pagine aperte dagli altri si aggiornano da sole in un secondo circa, senza ricaricare.
Ogni pagina tiene aperta una connessione a `/api/eventi` (*Server-Sent Events*, nessuna dipendenza):
il server manda solo un avviso con l'area cambiata, e la pagina rilegge i dati della schermata aperta
dalle solite API. Il pallino accanto al nome utente è pieno quando gli aggiornamenti arrivano, vuoto
quando la connessione è caduta: il browser riprova da solo e, appena ricollegato, rilegge tutto.

Quello che si sta facendo non si perde: i moduli in compilazione, la sede scelta, le ricerche e le
spunte del borderò restano come sono (nel borderò si aggiungono spuntate solo le spedizioni nuove).
Se si sta scrivendo in un campo che si salva uscendone (costo fattura, provincia, gasolio, data),
l'aggiornamento aspetta che se ne esca. Chi salva non rilegge i propri cambi: li ha già a schermo.

Dietro un proxy la connessione deve passare senza buffer: con nginx il server manda già
`X-Accel-Buffering: no`; se gli aggiornamenti arrivano in ritardo, nel blocco `location` aggiungere
`proxy_buffering off;` e `proxy_read_timeout 1h;`. Ogni 25 secondi il server manda una riga vuota per
tenere viva la connessione, e stacca chi non ha più una sessione valida.

## Anagrafica che si scrive da sola

In anagrafica **ogni riga è un indirizzo di consegna, non un cliente**: lo stesso cliente con tre
sedi occupa tre righe, con la stessa ragione sociale e lo stesso codice, e indirizzi diversi.

Quando si registra una spedizione il destinatario del modulo finisce in anagrafica da solo:

- se la terna ragione sociale + indirizzo + CAP / città esiste già, si riusa quella riga — spedire
  dieci volte alla stessa sede non crea dieci doppioni;
- altrimenti si aggiunge una riga nuova. **Non si sovrascrive mai una riga esistente**: cambiare
  l'indirizzo di un cliente scelto dalla rubrica registra una sua sede in più, e le altre restano
  dove sono;
- una sede nuova di un cliente già in anagrafica eredita il suo codice, così le sedi restano
  raggruppate cercando per codice.

Vale sia registrando una spedizione sia correggendone una dallo Storico.

Due conseguenze da tenere presenti: correggere un refuso in un indirizzo dal modulo non corregge la
riga sbagliata, ne aggiunge una giusta accanto (la vecchia si toglie reimportando il CSV); e
**l'importazione CSV sostituisce l'intera anagrafica**, quindi cancella anche gli indirizzi nati
così — conviene esportare dal gestionale prima di reimportare.

## Costi di spedizione

La schermata **Costi** fa quello che faceva il foglio Excel «analisi costi spedizioni», sulle
spedizioni registrate nel portale e **un vettore alla volta**: si sceglie il vettore (la schermata si
riapre sull'ultimo scelto; la prima volta su TDE, cioè il vettore il cui nome comincia con «TDE», come «TDE Trasporti»), poi anno e mese (anche «Tutti»). Le regole
sono quelle del foglio, in `app/costi.js`, usato sia dall'interfaccia sia dal server:

- **provincia** — il campo *Prov.* della spedizione; per le spedizioni registrate prima che ci fosse,
  la sigla in fondo alla località (`33085 MANIAGO-PN`, `34074 MONFALCONE GO`). Se manca anche quella
  (`33100 Udine`) si ricava dal CAP, con le fasce di CAP delle province di Friuli e Veneto (UD
  33010–33059 e 33100, PN 33070–33099 e 33170, TS, GO, VE, TV, BL, PD, VI, VR, RO). Quando nemmeno così si
  trova (`PALAZZOLO DELLO STELLA`), la si scrive a mano nella colonna *Prov.* del dettaglio: viene
  **salvata nel database per quella località** e vale per tutte le spedizioni e i ritiri verso lì,
  già registrati e futuri (maiuscole e spazi doppi non contano). Svuotare la casella la dimentica;
- **zona** — dalla provincia: Friuli (UD PN GO TS) e Veneto (VE PD TV VR VI BL RO). Una provincia che
  non sta in nessuna zona dà «DA DEFINIRE» e nessun costo: la riga finisce fra quelle *da controllare*;
- **fascia di peso** — 0-10, 11-30, 31-50, 51-100 kg e oltre 100 kg. Una spedizione senza peso cade
  nella prima fascia (come il peso 0 nel foglio) ed è segnalata;
- **costo** — fino a 100 kg la tariffa della fascia; oltre, la tariffa «Oltre 100 kg» per ogni 100 kg
  o frazione (140 kg = 2 volte la tariffa);
- **totale fattura** — somma dei costi per zona più il **gasolio** del mese, che si scrive nel riquadro
  apposito (vale per un mese preciso; con «Tutti» si vede la somma dei mesi).

Il mese di una spedizione è quello in cui è stata registrata nel portale.

Accanto a ogni spedizione si può scrivere il **costo fattura** letto sulla fattura del vettore: lo
**scostamento** è costo fattura meno costo calcolato, e il totale compare in alto. Costo fattura e
provincia corretta si possono cambiare anche per le spedizioni già in un borderò: sono dati contabili,
non toccano l'etichetta. `Esporta CSV` scarica il dettaglio con le colonne del foglio Spedizioni.

La vista **Tariffe** contiene la tabella zona × fascia del foglio Tariffe, **una per vettore**: si
cambiano gli importi e le province di ogni zona, si aggiungono zone, e `Ripristina tariffe dell'Excel`
riporta i valori originali. Un vettore senza tariffe salvate usa quelle del foglio. Anche il gasolio è
salvato per vettore e per mese.

## Stampa

Le etichette vanno stampate **a scala 100% e con i margini su «Nessuno»**: il foglio è disegnato in
millimetri (210 × 297 mm, con etichette da 210 × 148,5 mm o 105 × 148,5 mm) e deve coincidere con la
fustella del foglio adesivo. In stampa l'interfaccia sparisce del tutto (`display: none`) e la pagina diventa bianca,
così il foglio A4 resta l'unica cosa nel documento e il browser non impagina fogli in più.

## Documento di trasporto e peso

Ogni spedizione porta il **numero DDT** (obbligatorio, fino a 40 caratteri) e il **peso in kg**
(obbligatorio, la virgola va bene): senza uno dei due i pulsanti restano spenti e il server rifiuta
la spedizione. I due campi si correggono dallo Storico come il resto della spedizione. Le spedizioni
registrate prima che il peso diventasse obbligatorio possono restarne senza: si ristampano lo
stesso, ma per correggerle va indicato il peso.

## Ritiri presso i fornitori

La schermata **Ritiri** raccoglie le richieste di ritiro da far fare al vettore presso i fornitori,
scritte a mano: vettore, data, fornitore, indirizzo, CAP / città, provincia, riferimento (numero
d'ordine, DDT del fornitore), colli, peso, prezzo netto e note. Ogni ritiro riceve un numero
`RI-<anno>-<progressivo>`.

- Il **costo** è il **prezzo netto**, se lo si scrive. Altrimenti si calcola **con la stessa formula
  delle spedizioni**: zona dalla provincia, fascia dal peso, tariffe del vettore. Il modulo mostra il
  costo mentre si compila; senza prezzo netto e senza una zona riconoscibile chiede la provincia.
- Il campo **Cerca in anagrafica** in cima al modulo trova, mentre si scrive, i fornitori (e anche i
  clienti, perché un'azienda può essere tutte e due le cose): sceglierne uno compila fornitore,
  indirizzo, località e provincia, come il destinatario nel modulo delle spedizioni.
- **Ogni fornitore scritto in un ritiro finisce da solo nell'anagrafica Fornitori** (se c'è già lo
  stesso indirizzo lo si riusa, senza doppioni), così la volta dopo lo si ritrova cercandolo.
- Lo **stato** passa da «Da ritirare» a «Ritirato» con un clic nell'elenco; `Modifica` riapre il
  ritiro nel modulo, `Elimina` lo cancella.
- La **ricerca** filtra mentre si scrive: fornitore, località, riferimento, numero, vettore, note; il
  menu dei **mesi** accanto mostra i ritiri di un mese (per data del ritiro).
- I ritiri del vettore entrano nella schermata **Costi**: riga «Ritiri presso fornitori» nel
  riepilogo per zona e nel **totale fattura** (trasporto + ritiri + gasolio), e in coda al CSV.

## Stampa delle etichette in blocco

Stampare le etichette una spedizione alla volta lascia mezzo foglio inutilizzato ogni volta che i
colli sono dispari. Il giro normale è quindi: durante la giornata si registrano le spedizioni con
`Salva senza stampare`, e a fine giornata, nella schermata Borderò, si passa alla vista `Etichette`
e si stampa tutto in un colpo solo — le etichette scorrono da una spedizione all'altra sullo stesso
foglio. Con 11 etichette servono 6 fogli invece di 8.

Accanto all'anteprima — sia in «Nuova etichetta» sia nella vista `Etichette` del Borderò — si sceglie
l'impaginazione: **2 per foglio** (mezzo A4) o **4 per foglio** (un quarto di A4, in griglia 2 × 2).
L'etichetta rimpicciolisce in proporzione; la scelta resta memorizzata sul server, quindi vale per
tutte le postazioni finché non si cambiano i fogli adesivi. Le stesse 11 etichette stanno in 6 fogli
a due per foglio e in 3 a quattro per foglio.

Il terzo formato, **Etichettatrice 4×4″**, è per le stampanti di etichette con moduli da 4 × 4 pollici
(101,6 × 101,6 mm): un'etichetta per pagina, una pagina per collo, senza A4. Nella finestra di stampa
scegli l'etichettatrice e, nelle sue preferenze, il formato carta 4 × 4″ (101,6 × 101,6 mm), scala 100%
e margini «Nessuno».

## Numerazione

`SI-<anno>-<progressivo>` per le spedizioni, `BO-<anno>-<progressivo>` per i borderò e
`RI-<anno>-<progressivo>` per i ritiri: tutti
assegnati dal server dentro una transazione, quindi senza numeri duplicati o saltati. I contatori
ripartono da 1 a ogni anno solare.

## Provincia in un campo a sé

Anagrafica clienti, anagrafica fornitori, spedizioni e ritiri hanno la **provincia in un campo
separato** dalla località. Nei moduli il campo *Prov.* sta accanto a *CAP / Città*: si compila
scegliendo un indirizzo dall'anagrafica, altrimenti propone in grigio la sigla ricavata dalla
località o dal CAP. Etichette, borderò ed elenchi mostrano la località come `33017 TARCENTO (UD)`.

Al primo avvio dopo l'aggiornamento il server **stacca la provincia dalla località** in tutta
l'anagrafica clienti (`33017 TARCENTO-UD` → `33017 TARCENTO` + `UD`) e scrive nel log quante righe ha
separato; le righe senza sigla restano come sono. Le spedizioni già registrate non si toccano: sono
documenti già stampati, e la sigla che avevano in fondo alla località continua a valere per i costi.

## Formato CSV dell'anagrafica

Separatore `;`, `,` o tabulazione, con riga di intestazione:

```
Codice;Ragione Sociale;Indirizzo;CAP / Citta';P.IVA
2682;.TRRR DI ALEX NAZZI;VIA MADONNA DEL PODGORA, 32;33048 SAN GIOVANNI AL NATIS-UD;02486620301
```

Le intestazioni sono riconosciute per nome (`codice`, `ragione sociale`, `indirizzo`,
`cap / città`, `provincia` / `prov`, `p.iva` e sinonimi). La provincia va in un campo a sé: se il
gestionale la mette in fondo alla località (`33017 TARCENTO-UD`) viene staccata da sola, ma solo
quando è la sigla di una provincia italiana, così nessun nome di paese si spezza; senza intestazione valgono le prime tre colonne come ragione
sociale, indirizzo e città. L'importazione **sostituisce** l'anagrafica corrente.

Dal gestionale esporta in CSV; se hai un file Excel, in Excel usa *Salva con nome → CSV UTF-8*.

Le sedi di partenza e i vettori non arrivano dal CSV: si scrivono nella pagina Anagrafica, uno per
riga, e sostituiscono l'elenco precedente (serve almeno una voce per elenco).

## Struttura

```
server.js       server HTTP + API JSON + schema SQLite
app/index.html  pagina unica
app/login.html  modulo di accesso (l'unica pagina raggiungibile senza sessione)
app/app.js      stato, rendering delle schermate, stampa
app/costi.js    regole di calcolo dei costi (zona, fascia, tariffa), condivise con il server
app/app.css     stili dell'applicazione
app/nocturne.css design system Nocturne (token e classi, copiato dal bundle di design)
demo/build.mjs  genera l'ambiente di prova in un unico file
demo/demo-api.js backend locale (localStorage) usato solo dalla demo
compose.yaml    avvio con Docker Compose
project/        handoff originale di Claude Design (prototipo .dc.html)
chats/          trascrizioni della sessione di design
```

Il server serve le pagine con script e fogli di stile versionati (`app.js?v=<impronta del contenuto>`)
e tutti i file statici con `Cache-Control: no-cache`: dopo un aggiornamento nessuna cache, del browser o
di un proxy, può servire il vecchio `app.js` insieme alla pagina nuova.

L'interfaccia è la stessa nei due ambienti: `app/app.js` chiama `window.apiLocale` se presente,
altrimenti il server.

## API

| Metodo | Percorso          | Descrizione                                                  |
| ------ | ----------------- | ------------------------------------------------------------ |
| POST   | `/api/login`      | `{ utente, password }` — apre la sessione (cookie `sessione`)   |
| POST   | `/api/logout`     | chiude la sessione                                             |
| GET    | `/api/eventi`     | avvisi in tempo reale (`text/event-stream`): `event: cambio`, `data: { area, client }` |
| GET    | `/api/salute`     | stato del servizio per l'`HEALTHCHECK`: non richiede sessione   |
| GET    | `/api/utenti`     | elenco degli utenti (senza password)                           |
| POST   | `/api/utenti`     | `{ utente, nome, password }` — crea un utente (409 se esiste)   |
| PUT    | `/api/utenti/<id>` | `{ nome, password }` — la password si cambia solo se arriva    |
| DELETE | `/api/utenti/<id>` | elimina un utente (400 se è l'ultimo rimasto)                  |
| GET    | `/api/stato`      | anagrafica, sedi, vettori, storico, giornate, prossimo codice  |
| GET    | `/api/clienti?q=` | ricerca clienti (primi 50 per nome, città, indirizzo, codice) |
| GET    | `/api/spedizioni` | `?giorno=YYYY-MM-DD&vettore=&mittente=` — spedizioni di una giornata (di una filiale) |
| GET    | `/api/bordero`    | elenco borderò, oppure `?numero=BO-…` per il dettaglio         |
| POST   | `/api/bordero`    | `{ codici, vettore, mittente, giorno }` — crea il borderò della filiale e lo numera (409 se una spedizione è di un'altra sede) |
| POST   | `/api/bordero/<numero>` | `{ codici }` — aggiunge spedizioni a un borderò esistente |
| POST   | `/api/clienti`    | `{ csv }` — sostituisce l'anagrafica                           |
| POST   | `/api/sedi`       | `{ sedi }` — elenco delle sedi di partenza                     |
| POST   | `/api/vettori`    | `{ vettori }` — elenco dei vettori                             |
| POST   | `/api/mittente`   | `{ mittente }` — memorizza la sede di partenza proposta a **questo utente** |
| GET    | `/api/anagrafica` | `?tipo=clienti|fornitori&q=` — indirizzi trovati (primi 300) e totali |
| POST   | `/api/anagrafica` | `{ tipo, codice, ragione_sociale, indirizzo, cap_citta, provincia, piva }` — aggiunge un indirizzo |
| GET    | `/api/fornitori`  | `?q=` — ricerca per il modulo dei ritiri: fornitori, poi clienti |
| PUT    | `/api/anagrafica/<id>` | corregge un indirizzo                                     |
| DELETE | `/api/anagrafica/<id>` | elimina un indirizzo                                      |
| POST   | `/api/formato`    | `{ formato }` — 2 o 4 per foglio A4, 1 = etichettatrice 4×4″    |
| POST   | `/api/spedizioni` | registra la spedizione, salva il destinatario in anagrafica e assegna il codice |
| PUT    | `/api/spedizioni/<codice>` | corregge una spedizione (409 se è già in un borderò) |
| GET    | `/api/costi`      | `?vettore=&anno=&mese=` — spedizioni del vettore nel periodo, sue tariffe e gasolio (senza vettore: l'ultimo scelto) |
| POST   | `/api/costi/vettore` | `{ vettore }` — memorizza il vettore su cui si apre la schermata Costi |
| POST   | `/api/costi/tariffe` | `{ vettore, zone }` — tariffe del vettore; `{ vettore, ripristina: true }` torna a quelle dell'Excel |
| POST   | `/api/costi/gasolio` | `{ vettore, anno, mese, importo }` — gasolio del mese (vuoto o 0 lo toglie) |
| PUT    | `/api/costi/spedizioni/<codice>` | `{ costoFattura }` e/o `{ provincia }` — costo da fattura; la provincia vale per la località |
| GET    | `/api/storico`    | `?q=&mese=AAAA-MM` — spedizioni trovate (prime 200, o tutte quelle del mese) e mesi con spedizioni |
| GET    | `/api/ritiri`     | `?q=&mese=AAAA-MM` — ritiri (ultimi 300, trovati o del mese), mesi con ritiri e tariffe dei vettori |
| POST   | `/api/ritiri`     | crea un ritiro e gli assegna il numero `RI-…` |
| PUT    | `/api/ritiri/<id>` | corregge un ritiro (anche lo stato: `richiesto` / `ritirato`) |
| DELETE | `/api/ritiri/<id>` | elimina un ritiro |
| DELETE | `/api/spedizioni/<codice>` | elimina una spedizione (409 se è già in un borderò)  |

Tutte le rotte tranne `/api/login` e `/api/salute` vogliono una sessione valida.

## Da definire

- **Vettori e sedi**: si scrivono nella pagina Anagrafica. Il database parte con i quattro nomi di
  esempio del prototipo e con una sola sede, «Sede principale»: vanno sostituiti con quelli veri al
  primo avvio.
- **Dati per vettore**: restano da definire gli eventuali dati che ciascun vettore richiede in
  etichetta (numero conto, formato del codice, barcode).

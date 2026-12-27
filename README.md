# VSC Live Server — Guida unificata del progetto

Questa è la guida principale per il progetto **VSC Live Server**, che include la soluzione completo per la sincronizzazione Google Sheets / CSV, il frontend Borderò e il sistema Eventi.

## Indice

- [Overview](#overview)
- [Architettura progetto](#architettura-progetto)
- [Server e pagine principali](#server-e-pagine-principali)
- [Funzionalità recenti e regole operative (2026-11)](#aggiornamenti-recenti-2026-11)
- [Bordero e sincronizzazione CSV](#bordero-e-sincronizzazione-csv)
- [Eventi e pagine collegate](#eventi-e-pagine-collegate)
- [Documentazione completa](#documentazione-completa)
- [Link rapidi ai file](#link-rapidi-ai-file)
- [Uso operativo](#uso-operativo)
- [Aggiornamenti recenti (2026-07)](#aggiornamenti-recenti-2026-07)
- [Git e versionamento](#git-e-versionamento)
- [Note aggiuntive](#note-aggiuntive)

## Overview

Il progetto si basa su un unico punto di riferimento per la documentazione: questo file `README.md` nella radice del repository. Qui trovi le indicazioni per l'intera soluzione e i link per navigare nelle singole sezioni.

## Runtime attuale (ottobre 2026)

Il flusso operativo standard è consolidato su `unified-server.js` sulla porta `5500`.

Il runtime locale e i workflow Firebase usano Node.js 26 LTS. Gli script Python
del progetto possono essere eseguiti con l'ambiente `.venv` basato su Python
3.15; le relative dipendenze sono elencate in `requirements-dev.txt` e
`LedDisplay/requirements.txt`.

Supportati e attivi:
- `node unified-server.js` — avvio diretto per sviluppo e test locale
- `START-UNATTENDED.bat` — launcher Windows per avvio automatico senza interazione
- `npm run start:portable` — avvio portabile/automatizzato da script dedicato

Sono da considerarsi legacy e non di default:
- i setup multi-server (`server-manager.js`, `simple-server.js`, `pdf-server.js`, ecc.)
- le vecchie porte `3000`, `3010`, `8765`

## Architettura progetto

- Root repository locale: `C:\VSC_Live_Server`
- `Bordero/`: applicazione DJ Manager basata su HTML/CSS/JS e sincronizzazione CSV/Google Sheets.
- `Eventi/`: modulo Eventi, con pagine web per gestione eventi, visualizer e API.
- `server/`: server di sincronizzazione e setup backend per Bordero.
- `pdf/`: documentazione e risorse PDF.

## Server e pagine principali

Il runtime standard utilizza `unified-server.js` su `5500`. Un server statico può servire soltanto per anteprime locali limitate e non sostituisce le API né il flusso Electron.

### Schema delle porte attive

- `5500` → `unified-server.js` (runtime principale)
  - serve la root del progetto, Borderò, Eventi e le API shared
  - URL principali: `http://localhost:5500/index.html`, `http://localhost:5500/Bordero/pages/bordero.html`, `http://localhost:5500/eventi/eventi.html`
- `5503` → Live Server / anteprima editor
  - usato solo per preview statiche in VS Code
  - non è il runtime principale del progetto
- `5512` → controllo Electron
  - porta interna usata da `electron/main.js` per il controllo del launcher Electron
- `4212` → controllo remoto VLC
  - porta usata dall'API VLC di `unified-server.js` per il monitor secondario

### Porte legacy / storiche

- `3000`, `3010`, `8765` sono riferimenti storici del vecchio setup multi-server
- non fanno parte del flusso standard attuale, che usa `unified-server.js` su `5500`

- Portale principale: `http://localhost:5500/index.html`
- Borderò principale: `http://localhost:5500/Bordero/pages/bordero.html`
- API Borderò: `http://localhost:5500/api/health`
- Eventi: `http://localhost:5500/eventi/eventi.html`

## Bordero e sincronizzazione CSV

La cartella `Bordero/` contiene:

- `Bordero/pages/`: le pagine HTML principali come `bordero.html`, `display.html`, `next-coreo.html`, `videoclip.html`, `lista-serata.html`, `risultati.html`.
- `Bordero/js/`: logica JavaScript per caricamento CSV, filtro, ordinamento, sincronizzazione e UX.
- `Bordero/data/`: file CSV locali come `brani.csv`, `comuni_italia.csv`, `deejay.csv`.
- `Bordero/server/google-sheets-sync.js`: script per sincronizzare i CSV da Google Sheets.

Flusso aggiornato Bordero:

- Sync online da Admin Panel tramite pulsante `Sync da Google Sheets`.
- Sync offline/locale da file Excel selezionato manualmente dall'utente.
- Directory di riferimento file Excel locali: `C:\VSC_Live_Server\Excel\`.
- In caso di rete assente: fallback su cache localStorage e CSV locali in `Bordero/data/`.

### Google Account e deploy Firebase Hosting

- Accesso Google e pubblicazione manuale dello stato Borderò si gestiscono nella sezione **Google Account** di Admin.
- I dettagli degli account autorizzati, della modalità browser/Electron e dei requisiti locali sono in [Bordero/FIREBASE_DEPLOYMENT.md](Bordero/FIREBASE_DEPLOYMENT.md).
- Il workflow Firebase Hosting pubblica automaticamente il sito quando viene aggiornato il branch `develop`. Il deploy Hosting sincronizza prima `Bordero/` in `public/`; non distribuisce le regole Auth o Realtime Database, che richiedono un deploy Firebase separato.

## Eventi e pagine collegate

La cartella `Eventi/` contiene la documentazione e i file per il modulo Eventi.

- `Eventi/README_EVENTI.md`: documentazione principale per Eventi.
- `Eventi/DOCUMENTATION*.md`: documenti specifici per amministrazione, sviluppo e operazioni.
- `Eventi/FLUSSO_LOGICO_DEFINITIVO.md`: dettaglio del flusso definitivo.

## Documentazione completa

### Documenti principali della radice

- [GUIDA_USO_PROGETTO.md](GUIDA_USO_PROGETTO.md)
- [Guida operativa completa](GUIDA_USO_PROGETTO.md)
- [CHANGELOG.md](CHANGELOG.md)
- [GUIDA_SELEZIONE_EXCEL.md](GUIDA_SELEZIONE_EXCEL.md)
- [GUIDA_GIT_MAIN_DEVELOP.md](GUIDA_GIT_MAIN_DEVELOP.md)
- [QUICK_START_GUIDE.md](QUICK_START_GUIDE.md)
- [QUICK_START.md](QUICK_START.md)
- [WORKFLOW_AUTOMATICO_README.md](WORKFLOW_AUTOMATICO_README.md)
- [README_SERVER_MANAGER.md](README_SERVER_MANAGER.md)
- [README_SETUP_STABILE.md](README_SETUP_STABILE.md)
- [README_BORDERÒ.md](README_BORDERÒ.md)
- [README_PDF_FIXES.md](README_PDF_FIXES.md)
- [Documentazione ScriptPDF](pdf/README.md)
- [README_SOLUZIONE_DINAMICA.md](README_SOLUZIONE_DINAMICA.md)
- [PROJECT_COMPLETE.md](PROJECT_COMPLETE.md)
- [PROJECT_STATUS.md](PROJECT_STATUS.md)
- [FINAL_SOLUTION.md](FINAL_SOLUTION.md)
- [SOLUZIONE_DEFINITIVA.md](SOLUZIONE_DEFINITIVA.md)
- [SOLUTION_SUMMARY.md](SOLUTION_SUMMARY.md)
- [CHANGELOG.md](CHANGELOG.md)
- [AUTOMAZIONE_COMPLETA.md](AUTOMAZIONE_COMPLETA.md)
- [FIX_COMPLETE_SUMMARY.md](FIX_COMPLETE_SUMMARY.md)
- [FIX_ROBUSTNESS.md](FIX_ROBUSTNESS.md)
- [DEBUG_EXCEL_SYNC.md](DEBUG_EXCEL_SYNC.md)
- [EVENTI_SERVER_SETUP.md](EVENTI_SERVER_SETUP.md)
- [BORDERO_SYNC_SERVER_SETUP.md](BORDERO_SYNC_SERVER_SETUP.md)
- [BORDERO_COMPLETION_STATUS.md](BORDERO_COMPLETION_STATUS.md)
- [GITHUB_COMMIT_SUMMARY.md](GITHUB_COMMIT_SUMMARY.md)
- [CONSOLE_TEST_SCRIPT.md](CONSOLE_TEST_SCRIPT.md)
- [INTEGRITY_CHECK_20260409.md](INTEGRITY_CHECK_20260409.md)
- [HAI_RICEVUTO.md](HAI_RICEVUTO.md)

### Documenti Bordero

- [Bordero/README.md](Bordero/README.md)
- [Bordero/FIREBASE_DEPLOYMENT.md](Bordero/FIREBASE_DEPLOYMENT.md)
- [Bordero/GOOGLE_SHEETS_API_SETUP.md](Bordero/GOOGLE_SHEETS_API_SETUP.md)
- [Bordero/PROJECT_COMPLETION_REPORT.md](Bordero/PROJECT_COMPLETION_REPORT.md)
- [Bordero/PROJECT_STATUS.md](Bordero/PROJECT_STATUS.md)

### Documenti Eventi

- [Eventi/README_EVENTI.md](Eventi/README_EVENTI.md)
- [Eventi/DOCUMENTATION.md](Eventi/DOCUMENTATION.md)
- [Eventi/DOCUMENTATION_ADMIN.md](Eventi/DOCUMENTATION_ADMIN.md)
- [Eventi/DOCUMENTATION_DEVELOPMENT.md](Eventi/DOCUMENTATION_DEVELOPMENT.md)
- [Eventi/DOCUMENTATION_OPERATIONS.md](Eventi/DOCUMENTATION_OPERATIONS.md)
- [Eventi/FLUSSO_LOGICO_DEFINITIVO.md](Eventi/FLUSSO_LOGICO_DEFINITIVO.md)
- [Eventi/RISOLUZIONE_PROBLEMA_CONTAINER.md](Eventi/RISOLUZIONE_PROBLEMA_CONTAINER.md)
- [Eventi/CORREZIONE_FLUSSO_STATI.md](Eventi/CORREZIONE_FLUSSO_STATI.md)
- [Eventi/VERIFICA_NUOVE_FUNZIONALITA.md](Eventi/VERIFICA_NUOVE_FUNZIONALITA.md)
- [Eventi/archive/README_EVENTI.md](Eventi/archive/README_EVENTI.md)
- [Eventi/archive/FLUSSO_LOGICO_DEFINITIVO.md](Eventi/archive/FLUSSO_LOGICO_DEFINITIVO.md)
- [Eventi/archive/RISOLUZIONE_PROBLEMA_CONTAINER.md](Eventi/archive/RISOLUZIONE_PROBLEMA_CONTAINER.md)
- [Eventi/archive/CORREZIONE_FLUSSO_STATI.md](Eventi/archive/CORREZIONE_FLUSSO_STATI.md)

### Altri documenti

- [pdf/README.md](pdf/README.md)

## Link rapidi ai file

- [Bordero/pages/bordero.html](Bordero/pages/bordero.html)
- [Bordero/js/data-loader.js](Bordero/js/data-loader.js)
- [Bordero/js/config.js](Bordero/js/config.js)
- [Bordero/server/google-sheets-sync.js](Bordero/server/google-sheets-sync.js)
- [Bordero/data/brani.csv](Bordero/data/brani.csv)
- [Eventi/eventi/eventi.html](Eventi/eventi/eventi.html)

## Uso operativo

### Avvio principale

1. Apri il progetto in VS Code.
2. Se stai usando il server unificato, avvia `node unified-server.js` dalla radice.
3. Se stai usando il server Bordero statico per test, avvia un server HTTP locale nella cartella `Bordero`.

### URL utili

- Home: `http://localhost:5500/index.html`
- Borderò: `http://localhost:5500/Bordero/pages/bordero.html`
- Eventi: `http://localhost:5500/eventi/eventi.html`

## Aggiornamenti recenti (2026-11)

Queste sono le regole operative attuali per le funzionalità aggiunte o corrette di recente. I documenti datati e quelli in `Eventi/archive/` restano consultabili come storico e non prevalgono sulle note correnti.

### Monitor secondario e navigazione Electron

- Electron mantiene `Bordero/pages/display.html` come pagina persistente sul monitor 2. Quando un'altra pagina dell'app viene aperta sul monitor secondario, DISPLAY resta sotto in background.
- L'apertura di una nuova pagina sostituisce e chiude le precedenti finestre HTML secondarie dell'app e gli overlay temporanei. Il player VideoClip viene chiuso quando si passa a un'altra pagina, ma resta in riproduzione tornando alla pagina Borderò; si arresta solo con `FERMA VIDEO` (o a fine video). Gli eventi di chiusura tardivi non devono perdere il riferimento alla finestra attiva.
- La chiusura manuale di DISPLAY è l'eccezione intenzionale: `CHIUDI DISPLAY` in Borderò chiede il codice segreto configurato prima di chiudere la finestra persistente. Se l'utente l'ha chiusa manualmente, la normale navigazione non la riapre; va riaperta esplicitamente.
- Queste regole si applicano al routing dell'app Electron e alle pagine gestite dall'app. Popup Google OAuth e link a siti esterni hanno i propri flussi e non sono finestre di pagina dell'app.

### VideoClip sul monitor secondario

- PLAY apre il player sul monitor 2. PAUSA alterna pausa/ripresa dello stesso video dal punto corrente; lampeggia solo mentre il video è in pausa.
- `FERMA VIDEO` in Borderò arresta il player secondario. Tornando a Borderò dalla pagina VideoClip il player continua sul monitor 2; la navigazione a un'altra pagina dell'app lo chiude.
- La diagnostica è facoltativa e mostra solo i dati esposti dal browser/player (ad esempio buffering ed eventuali frame persi); non certifica le prestazioni dell'hardware durante una serata.

### Protezioni e contenuti USERFORM

- `CHIUDI DISPLAY` richiede il codice segreto configurato; il tasto è disponibile nel runtime Electron.
- In Eventi, `Borderò single DJ` chiede la password di sistema prima di navigare a Borderò. È una verifica lato interfaccia client, non una barriera server-side.
- SERVIZIO centra il testo pubblicato e adatta automaticamente il font all'area. Accanto a `Pubblica testo` si possono scegliere il font (Segoe UI di default, o un font installato sul PC del display) e la dimensione massima; `Auto` mantiene il fitting automatico.
- La pagina REGISTRO COREOGRAFIE apre entrambi i link in una nuova scheda del browser predefinito, come `Apri Base Dati`; non usa una finestra Electron dedicata.

### Verifica e riavvio

- Dopo modifiche a `electron/main.js` riavvia l'app Electron per caricare le nuove regole di routing.
- Test di riferimento: `node --test test/electron-display-manager.test.js test/navigation-window-routing.test.js test/scriptpdf-workbench.test.js test/userform-servizio.test.js`.
- Dopo l'avvio, verificare sul setup reale a due monitor: una nuova pagina sostituisce l'overlay precedente, DISPLAY resta sottostante e CHIUDI DISPLAY la chiude solo dopo il codice.

Documentazione operativa dettagliata: [GUIDA_USO_PROGETTO.md](GUIDA_USO_PROGETTO.md), [Bordero/README.md](Bordero/README.md), [Eventi/DOCUMENTATION_OPERATIONS.md](Eventi/DOCUMENTATION_OPERATIONS.md) e [USERFORM/README.md](USERFORM/README.md).

## Aggiornamenti recenti (2026-08)

Questa sezione riassume le modifiche funzionali principali applicate nelle ultime iterazioni (Agosto 2026).

### Electron dual monitor e gestione display (`electron/main.js`, `electron/display-manager.js`, `Bordero/pages/admin.html`, `Bordero/pages/admin.js`)

- Introdotto launcher Electron per apertura automatica su doppio monitor:
	- `bordero.html` sul monitor principale
	- `display.html` sul monitor secondario in fullscreen/kiosk.
- Gestione monitor dinamica con re-layout automatico su eventi di aggiunta/rimozione monitor.
- Aggiunto toggle in Admin: `Inverti Monitor: ON/OFF`.
- Persistenza preferenza swap monitor su `electron/monitor-preferences.json`.

### API server per preferenze Electron (`unified-server.js`)

- Aggiunti endpoint:
	- `GET /api/electron/monitor-preferences`
	- `POST /api/electron/swap-monitors`
- Gli endpoint aggiornano lo stato di inversione monitor e lo rendono disponibile alla UI Admin.

### Display: chiusura manuale finestra (`Bordero/pages/display.html`, `Bordero/pages/display.css`, `Bordero/pages/display.js`)

- Inserito piccolo pulsante `X` in alto a destra nella pagina Display.
- Chiusura manuale supportata anche quando la pagina e gestita da Electron.
- In caso di blocco browser su `window.close()`, mostrato messaggio di fallback in footer.

### Navigazione Bordero minimal (`Bordero/pages/*.html`)

- Allineata la navigazione delle pagine Bordero a riga minimale (breadcrumb) su tutte le pagine non-Admin.
- Mantenuti i pulsanti di quick navigation solo in `admin.html`.

### Task VS Code: terminale sempre visibile (`.vscode/tasks.json`)

- `Auto-startup all servers` ora esegue `startup.ps1` in foreground.
- Terminale task impostato su `reveal: always` e `panel: dedicated`.
- Rimossi i `-NoWait` dai task `Start All Servers Manually` e `Restart All Servers` per mantenere il terminale monitorabile.

## Aggiornamenti recenti (2026-07)

Questa sezione riassume le modifiche funzionali principali applicate nelle ultime iterazioni.

### VLC e VideoClip (`Bordero/pages/videoclip.html`, `Bordero/pages/videoclip.js`, `unified-server.js`)

- Avvio VLC reso esclusivo: a ogni nuovo `PLAY` resta attivo solo l'ultimo video selezionato.
- Migliorata la gestione comandi VLC (`PLAY`, `PAUSA`, `FERMA`) tramite endpoint `POST /api/videoclip/vlc/control`.
- Aggiunto `--no-video-title-show` all'avvio VLC per non mostrare il nome file in sovraimpressione.
- Rafforzata la chiusura VLC in `stop` con fallback di terminazione processo quando necessario.
- Migliorata la coerenza UI tra player HTML5 principale e controllo monitor secondario.
- In `videoclip`: click su `SELEZIONA` card con scroll automatico in alto al player.

### Match libreria video (`Bordero/pages/videoclip.js`)

- Refactoring del match brano-file video con catalogo normalizzato e scoring.
- Priorità al prefisso ID (`NNN`) e disambiguazione più severa.
- Nei casi ambigui il sistema evita il match errato (preferisce non associare).

### Tabella Borderò e ordinamento colonne (`Bordero/pages/bordero.html`, `Bordero/pages/bordero.js`, `Bordero/pages/bordero.css`)

- Intestazioni colonna rese cliccabili come tasti di ordinamento.
- Regola ordinamento intestazioni:
	- primo click sulla colonna: crescente
	- click successivi sulla stessa colonna: alternanza crescente/decrescente
	- click su nuova colonna: reset del criterio precedente e nuovo crescente.
- Inserito box rapido `RESET FILTRI + ID ↑` nella barra statistiche.
- Aggiunto indicatore stato `Eseguiti in fondo: ON/OFF`.
- Modalità `SPOSTA IN FONDO GLI ESEGUITI` mantenuta anche con riordino: gli eseguiti restano in fondo ma vengono ordinati internamente quando si applica un sort.
- Dopo la selezione NEXT, spuntare FLAG (verde) registra subito il brano come eseguito nella serata, nel DISPLAY (giallo) e in Brani eseguiti, mantenendo le regole esistenti. Solo FLAG conferma l'esecuzione: VirtualDJ non marca automaticamente a fine riproduzione. La marcatura non cerca o carica file audio: per VirtualDJ usare i comandi DECK 1 / DECK 2. Test del flusso: `node --test test/bordero-flag-flow.test.js`.

### Comandi filtri e popup selezione valori (`Bordero/pages/bordero.html`, `Bordero/pages/bordero.js`, `Bordero/pages/bordero.css`)

- Aggiornati i 4 tasti filtro:
	- `LIVELLO` (campo `info_livello`)
	- `GENERE` (campo `genere`)
	- `COREOGRAFO` (campo `coreografo`)
	- `AUTORE` (campo `autore`)
- Ogni tasto apre popup con elenco valori unici della colonna corrispondente.
- Selezione valore nel popup: applica filtro e chiude popup immediatamente.
- Doppio click sul tasto filtro: reset solo del filtro di quel tasto (`nessun filtro`).
- Filtro popup con confronto esatto del valore (es. `AVANZATO 1` diverso da `SUPERAVANZATO 1`).

### Admin, sync e resilienza offline (`Bordero/pages/admin.html`, `Bordero/pages/admin.js`, `Bordero/js/excel-sync.js`, `Bordero/server/sync-server.js`)

- Consolidato il percorso operativo locale per i file Excel: `C:\VSC_Live_Server\Excel\`.
- Admin Panel aggiornato con azione `Sync da Google Sheets` e log live di sincronizzazione.
- Endpoint sync estesi per Location (`/api/sync/location`, `/api/sync/location-options`).
- In assenza internet, il sistema continua con fallback locale (Excel + cache + CSV).

## Git e versionamento

Per il flusso completo con `main` e `develop` usa:
- [GUIDA_GIT_MAIN_DEVELOP.md](GUIDA_GIT_MAIN_DEVELOP.md)

Sintesi operativa minima:

```powershell
# 1) Aggiorna riferimenti remoti
git fetch --all --prune

# 2) Allinea develop locale
git checkout develop
git pull origin develop

# 3) Sviluppa su feature branch
git checkout -b feature/nome-attivita
git add -A
git commit -m "feat: descrizione breve"
git push -u origin feature/nome-attivita
```

Promozione finale:
- feature -> develop (merge testato)
- develop -> main (preferibilmente via Pull Request)

## Note aggiuntive

- Questo file è la guida unica per il progetto. Tutti i documenti `.md` collegati sono elencati nella sezione [Documentazione completa](#documentazione-completa).
- Se modifichi altri file di documentazione, aggiorna qui i link principali.

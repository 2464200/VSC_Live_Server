# COUNTDOWN

Modulo operativo per countdown assoluti, a durata, programmati e sequenziali.

## Pagine

- `USERFORM/pages/COUNTDOWN.html`: pannello operatore.
- `USERFORM/pages/COUNTDOWN_DISPLAY.html`: visualizzazione pubblica dedicata.
- `USERFORM/pages/REPORT.html`: funzioni report migrate da `PAGINA03.html`.

## Utilizzo

1. Aprire `COUNTDOWN` dall'indice USERFORM.
2. Selezionare modalità, compilare i campi pertinenti e premere **Configura evento**.
3. Usare **START**, **PAUSA**, **RIPRENDI**, **STOP**, **RESET** e gli adeguamenti temporali.
4. Premere **Mostra al pubblico** per aprire la pagina pubblica sul monitor selezionato.
5. Usare **Mini Countdown** o **Finestra flottante** per il monitoraggio operatore.

Lo stato è salvato in `localStorage` e sincronizzato con `BroadcastChannel`/eventi `storage`. Il motore temporale usa timestamp e `Date.now`; la rappresentazione grafica usa `requestAnimationFrame`, mentre i timer non costituiscono la fonte autorevole del tempo.

## Modalità

- **Scadenza assoluta**: countdown verso una data/ora futura.
- **Durata relativa**: avvio manuale, pausa, ripresa e variazioni temporali.
- **Intervallo programmato**: attesa dell'avvio e conclusione all'orario configurato.
- **Sequenza**: eventi consecutivi, avanzamento manuale o automatico.

## Monitor

La pagina pubblica è progettata per essere aperta sul monitor secondario tramite Electron. Se il browser non consente Picture-in-Picture o il posizionamento automatico, usare la finestra manuale o il box interno.

## Persistenza

Eventi, stato, preferenze pubbliche e impostazioni locali sono salvati nel browser. Il ripristino ricostruisce lo stato temporale tramite timestamp.

## Limitazioni

- Il sistema operativo, il browser o i permessi possono impedire Always-on-top e posizionamento automatico.
- Gli eventi assoluti dipendono dall'orologio di sistema.
- La sincronizzazione multischeda richiede browser con supporto alle API web usate.
- Il test multi-monitor e touchscreen richiede verifica manuale su Windows 11.

## Test eseguiti

- `node test/countdown-core.test.js`: PASS.
- `node test/userform-servizio.test.js`: PASS.
- `node test/electron-display-manager.test.js`: PASS (24 test).
- Verifica statica delle pagine tramite server locale: PASS.
- `git diff --check`: PASS.

Il test globale `scripts/verify-html-links.py` non è stato superato per un URL preesistente con spazi in `/Archivio HTML/led-display/`; non è stato modificato.

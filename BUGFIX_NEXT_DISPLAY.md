# Bugfix NEXT / Display secondario

## Descrizione del malfunzionamento

Il campo `#next-coreo` del display secondario poteva passare tra:

- campo vuoto;
- carattere `--`;
- nome della coreografia selezionata con NEXT.

Il passaggio non era coerente, soprattutto con zero richieste e zero eseguiti. Il
refresh dell'empty state cancellava una selezione NEXT valida, mentre il polling
successivo ripristinava `--`, producendo l'alternanza osservata.

## Comportamento funzionale atteso

- All'avvio senza selezioni/richieste/eseguiti, il display mostra la pagina
  iniziale e il box NEXT usa `--`.
- La prima pressione di NEXT acquisisce il nome senza richiedere un FLAG
  precedente.
- Il box NEXT mostra il nome selezionato.
- La sovraimpressione viene attivata e rimossa dopo 15 secondi.
- Le selezioni successive e il comportamento di FLAG rimangono invariati.

## Causa tecnica

`DisplayMonitor.showEmptyState()` chiamava `this.clearNextCoreo()`. Quel metodo
impostava `#next-coreo` a una stringa vuota e nascondeva la sovraimpressione.

La chiamata era indipendente dall'esistenza di una selezione NEXT valida.
Durante il refresh senza richieste, il valore veniva quindi cancellato; il
successivo `loadNextCoreo()` lo riportava a `--`, mentre un evento NEXT poteva
temporaneamente riportare il nome. Questo spiegava l'alternanza vuoto/`--`/
nome.

## Versione precedente funzionante

- Commit: `a1e82e4359220b1d5f22ec0a946642432890f163`
- Data: 7 novembre 2026, 16:58 +01:00
- Oggetto: `fix: SERVIZIO - Logo o immagine salva il blob in IndexedDB come la Presentazione, rimosso il limite di 1,5 MB`

In questa versione `showEmptyState()` non cancellava il valore NEXT.

## Origine della regressione

- Commit responsabile dell'introduzione: `0fd22c839cbcee0c3131a5e46535c10dbcb7eda2`
- Data: 8 novembre 2026, 17:10 +01:00
- Oggetto: `chore: aggiornamenti DISPLAY`

Il commit aggiunse `this.clearNextCoreo()` dentro `showEmptyState()` e introdusse
anche la guardia `hasRequestedBrani` in `loadNextCoreo()`.

Il commit successivo `f276ed18f7b37865b4f1fc2a0f574faf5dd03c2d`
(19 dicembre 2026, 11:49 +01:00, `chore: aggiornamenti NEST-FLAG`) rimosse la
guardia `hasRequestedBrani`, rendendo il conflitto visibile anche alla prima
selezione NEXT senza richieste. Il commit `08c2da7d9d2bc1080946cca00eb48ba6a46adbfe`
(19 dicembre 2026, 12:15 +01:00) modificò il comportamento degli annunci cloud,
ma non è la causa del cancellamento del box.

## Confronto precedente/attuale

Prima della regressione:

- `showEmptyState()` mostrava la pagina iniziale;
- non modificava `#next-coreo`;
- `loadNextCoreo()` poteva leggere la selezione NEXT salvata.

Dopo la regressione:

- `showEmptyState()` azzerava il box;
- il polling successivo riportava `--`;
- un evento NEXT riportava temporaneamente il nome.

## Soluzione implementata

Rimosso esclusivamente `this.clearNextCoreo()` da
`DisplayMonitor.showEmptyState()`. Il refresh dell'empty state ora modifica
soltanto tabella, header e stato iniziale, lasciando invariato il valore NEXT
gestito da `loadNextCoreo()`.

La modifica preserva:

- la gestione dei dati cloud;
- la risoluzione della selezione salvata;
- il timer di 15 secondi;
- la logica di FLAG ed eseguiti;
- la sincronizzazione NEXT.

## File modificati

- `Bordero/pages/display.js`
- `public/Bordero/pages/display.js`
- `test/bordero-finish.test.js`
- `BUGFIX_NEXT_DISPLAY.md`

## Test eseguiti

Comando:

```powershell
npm run test:bordero
```

Risultato: superato.

Il test aggiunto verifica che:

- la prima selezione NEXT sia mostrata con zero richieste;
- la sovraimpressione sia attiva;
- il timer dell'annuncio sia impostato esattamente a 15 secondi;
- `showEmptyState()` non cancelli il nome;
- `showEmptyState()` non nasconda la sovraimpressione attiva.

La suite esistente verifica inoltre il ciclo NEXT, la persistenza, gli ID
numerici, la chiusura su deselect, i brani video-only e il display.

## Test manuali ancora consigliati

- T01: avvio senza dati; verificare pagina iniziale e box `--`.
- T04: attendere 15 secondi dalla prima NEXT; verificare chiusura overlay.
- T07/T08: eseguire FLAG e selezionare una seconda coreografia.
- T09: verificare richieste presenti e regole esistenti.
- T11: ricaricare il display e verificare coerenza dello stato.
- T12: riavviare il progetto con stato iniziale pulito.

Non sono stati eseguiti test browser manuali completi in questa sessione.

## Criticità residue

- Il test automatico usa un DOM simulato, non il browser reale.
- La persistenza tra riavvii deve essere confermata manualmente con il flusso
  reale di Electron/server.

## Istruzioni per annullare soltanto questa correzione

Creare una patch delle modifiche dei tre file sorgente/test e applicarne
l'inverso:

```powershell
git diff -- Bordero/pages/display.js public/Bordero/pages/display.js test/bordero-finish.test.js > bugfix-next-display.patch
git apply -R bugfix-next-display.patch
Remove-Item bugfix-next-display.patch
```

Questo annulla esclusivamente le modifiche elencate, senza toccare il file JSON
locale già modificato dall'utente.

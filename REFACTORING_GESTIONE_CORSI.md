# Refactoring gestione corsi

## Architettura precedente

Il progetto gestiva due archivi dei corsi: un programma manuale memorizzato in Borderò e una copia esterna acquisita da VSC_REGISTRO. Esistevano inoltre un archivio unificato A+B, controlli di confronto, risoluzione dei conflitti e backup del programma manuale.

## Nuova architettura

VSC_REGISTRO e i relativi fogli Google sono diventati l'unica fonte ufficiale dei dati dei corsi. Gli archivi locali e Google rappresentano due modalità di acquisizione della stessa fonte esterna.

## File analizzati

- `Bordero/js/course-archives.js`
- `Bordero/pages/coreografie-corsi.html`
- `Bordero/pages/coreografie-corsi.js`
- `Bordero/pages/bordero.html`
- `Bordero/pages/bordero.js`
- `Bordero/pages/coreografie-stampa.js`
- `Bordero/pages/dj-preselezione.js`
- `Bordero/index.html`
- `test/choreo-program.test.js`
- `test/bordero-course-week.test.js`
- `test/course-archives.test.js`

## File modificati

- `Bordero/js/course-archives.js`
- `Bordero/pages/coreografie-corsi.html`
- `Bordero/pages/coreografie-corsi.js`
- `Bordero/pages/bordero.html`
- `Bordero/pages/bordero.js`
- `Bordero/pages/coreografie-stampa.js`
- `Bordero/pages/dj-preselezione.js`
- `Bordero/index.html`
- test degli archivi, della pagina corsi e delle settimane in Borderò

Le copie in `public/` sono generate dalla sincronizzazione Hosting durante il workflow di deploy; non sono state aggiornate direttamente in questa modifica.

## Funzioni eliminate o dismesse dall'interfaccia

- Selezione manuale tra archivio manuale, esterno e unificato.
- Controlli di confronto, fusione e risoluzione A+B.
- Creazione e gestione manuale degli anni accademici nella pagina corsi.
- Inserimento, modifica ed eliminazione manuale delle coreografie del programma.
- Backup e recupero del programma manuale.
- Impostazione manuale del programma da sincronizzare su Firebase.

## Funzioni modificate

- `courseArchives.getActive()` restituisce esclusivamente `external`.
- `courseArchives.setActive()` accetta soltanto la fonte VSC_REGISTRO.
- `courseArchives.getRecords()` restituisce sempre i record esterni importati.
- La pagina dei corsi mostra solo acquisizione, stato, versioni recuperabili ed esportazione di VSC_REGISTRO.
- Borderò, stampa e preselezione DJ leggono i corsi esclusivamente dall'archivio esterno.

## Nuovo flusso

VSC_REGISTRO -> archivi locali o Google -> acquisizione in `course-archives.js` -> validazione e normalizzazione -> archivio browser/copia locale -> visualizzazione in Borderò.

In caso di errore Google viene mantenuta la copia locale precedente. Un risultato valido con zero record viene distinto da un'acquisizione fallita; i dati validi già acquisiti non vengono cancellati.

All'apertura viene letta solo la scheda Registrazioni, con cache di cinque minuti; il pulsante avvia la lettura completa dei nove fogli. Errori di rete temporanei vengono ritentati una volta. Se Google non risponde, un CSV locale sostituisce l'archivio browser solo se risulta più recente; una copia meno recente o senza data non lo sovrascrive. Righe prive sia di ID sia di titolo restano nel CSV ma sono escluse dal programma, come anche le altre righe non valide o duplicate.

Il deploy Firebase usa `public-display/`, generato da `public/`, e pubblica soltanto DISPLAY e le sue dipendenze: la gestione corsi non è una pagina online di questo sito. I workflow richiedono Node 22. Non eseguire un deploy locale senza autorizzazione esplicita.

## Test

Eseguiti:

- Controllo sintattico dei file JavaScript modificati.
- `node --test test/course-archives.test.js test/choreo-program.test.js test/bordero-course-week.test.js test/choreo-program-files.test.js`: verifica acquisizione locale e Google simulata, copia offline, esportazione, filtri e settimane.
- I casi legati ai controlli manuali e alla fusione A+B eliminati dall'interfaccia sono stati rimossi; le verifiche di ordinamento, filtri e titoli duplicati usano l'archivio VSC_REGISTRO.

## Criticita residue

- Verifica manuale necessaria della lettura Google con autenticazione di rete reale.
- Verifica manuale della disponibilita dei CSV locali in Electron.
- Verifica manuale dei dati offline e delle differenze temporanee locali/Google.

## Rollback

Conservare gli archivi storici. Per un eventuale rollback, individuare il commit del refactoring e verificare separatamente dati e modifiche successive prima di annullarlo.

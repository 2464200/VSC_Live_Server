# Debug sincronizzazione Registro

## Stato dell'intervento

La sincronizzazione del 17 dicembre 2026 è stata completata: **21 schede, 3.554 righe**. I 21 CSV del manifest sono presenti e validi; nessun CSV ha righe con larghezze incoerenti. Gli schemi remoti aggiornati sono stati assimilati senza modificare Google.

Prima dell'aggiornamento ho creato un backup completo e verificato SHA-256 in `C:\Users\lberetta\AppData\Local\VSC_Live_Server\registro-backups\pre-sync-20261217-085316`. Il programma ha inoltre archiviato i 9 CSV preesistenti che differivano dalla sorgente in `Registro/.sync-backups/2026-12-17T07-53-43-857Z`. Le nuove schede sono state aggiunte al manifest; nessuno snapshot di schede non più restituite viene eliminato.

## Problema e causa

`scripts/sync-registro-sheets.js` usa la Google Sheets API v4 in sola lettura. Il collegamento Apps Script presente nell'interfaccia apre un progetto separato e non è usato da questa sincronizzazione. Autenticazione e lettura Google sono riuscite: la risposta effettiva comprende tutte le schede e non è stata restituita una pagina di login o un errore HTTP.

La funzione `checkValues` (circa riga 64) assumeva che la prima riga avesse tanti elementi quante le colonne dell'intero foglio. Google omette i valori vuoti finali nelle risposte `values`: in `Documentazione`, A1 contiene il titolo, mentre le righe del corpo occupano A:H (righe 4–168) e A:F (righe 169–177). Lo snapshot locale `Registro/Documentazione.csv` ha già otto colonne e le intestazioni B:H vuote. Il validatore scambiava quindi celle di contenuto legittime per colonne oltre lo schema e sollevava:

> Righe con più colonne delle intestazioni nella scheda «Documentazione».

La causa è la rappresentazione sparsa delle celle vuote nella risposta Google, non autenticazione, Apps Script o dati personali invalidi. La funzione ora allinea l'intestazione alla larghezza massima delle righe, lasciando vuoti i nomi delle colonne vuote e conservando tutte le celle. Un aumento di larghezza rispetto allo snapshot esistente continua a fallire il confronto dello schema.

## Differenze di schema ancora da approvare

Il confronto live, eseguito su una copia temporanea degli snapshot esistenti, ha identificato:

- `Registrazioni.csv`: nuova intestazione `Inserito da`.
- `Insegnanti.csv`: l'intestazione locale `Data creazione` non è presente nella risposta; Google restituisce `Ultimo accesso`.
- `Settimane.csv`: nuova intestazione `Trimestre`.
- `Sedi.csv`: nuova intestazione `Indirizzo sede`.

Le intestazioni vengono ora trattate come schema corrente del foglio sorgente e annotate nel risultato della sync. Prima di sostituire un CSV cambiato, il programma ne archivia la versione precedente in `.sync-backups`; questo conserva anche localmente il campo `Data creazione` precedente senza attribuirgli il significato di `Ultimo accesso`. Non è stato modificato il foglio remoto.

## Modifiche locali

- `scripts/sync-registro-sheets.js`: normalizza le intestazioni finali omesse dall'API; ritenta al massimo tre volte solo errori di rete e HTTP temporanei (`408`, `429`, `5xx`); non ritenta gli errori di autenticazione; archivia CSV sostituiti; aggiorna i fogli vuoti con le sole intestazioni; conserva CSV di schede non più restituite; la diagnosi segnala chiavi duplicate o mancanti senza mostrarne i valori.
- `test/registro-google-sync.test.js`: copre il layout Documentazione, variazioni di schema, fogli vuoti e mancanti, intestazioni/celle non valide, duplicati, date formattate, retry limitati, idempotenza e ripristino.
- `.vscode/tasks.json`: il task Registro resta disponibile manualmente; rimosso il trigger `folderOpen` duplicato, perché il server unificato esegue già la sync all'avvio e ogni ora. La sync automatica resta abilitata.
- Il lock esclusivo e la pubblicazione transazionale già presenti continuano a proteggere da sovrapposizioni e scritture parziali.

L'import generico non può dichiarare non valida una data in base al solo contenuto: lo schema Google non fornisce un contratto di tipo per ciascuna colonna e alcune schede contengono testo libero. I valori data/ora formattati da Google sono conservati come stringhe, senza conversioni locali arbitrarie. Le righe vuote e le celle mancanti interne restano rappresentate senza compattare le colonne.

## Verifiche svolte

| Verifica | Esito |
|---|---|
| Lettura live Google in sola lettura | Riuscita; risposta di 21 schede |
| Sincronizzazione live in cartella temporanea vuota | Riuscita: 21 CSV, 3.554 righe; la cartella temporanea è stata rimossa |
| Layout reale di Documentazione | Identificato e coperto dal test; contenuti A:H preservati |
| Righe vuote/celle mancanti e intestazioni non valide | Test superati |
| Variazione dello schema remoto | Assimilata e snapshot precedente archiviato |
| Chiavi duplicate | Rilevate nei confronti senza scartare righe o esporre valori |
| Testi data/ora formattati | Conservati senza conversioni |
| Errori endpoint temporanei e autenticazione | Retry limitato per `503`; `403` senza retry |
| Sincronizzazione ripetuta e lock concorrente | Test superati; nessuna duplicazione |
| Ripristino dopo errori di staging/pubblicazione | Test superati; CSV e manifest precedenti conservati |
| `node --test test/registro-google-sync.test.js` | 18 test superati |
| Sync reale su `Registro/` e scheduler server dopo riavvio | Entrambi completati: 21 schede, 3.554 righe; stato API `success` |
| Controllo post-sync manifest/CSV | 21 file presenti; 0 CSV mancanti o malformati |
| Snapshot precedente | Backup SHA-256 verificato e archivio degli snapshot sostituiti creato |

## Interventi residui

La sync è operativa. Gli snapshot sostituiti sono recuperabili dall'archivio locale. Non sono necessarie modifiche ad Apps Script, credenziali o autorizzazioni Google.

## Esecuzione e ripristino

Esecuzione manuale:

```powershell
node .\scripts\sync-registro-sheets.js
```

Oppure in VS Code: **Terminale → Esegui task… → Aggiorna CSV Registro da Google Sheets**. Gli errori e le differenze di schema sono registrati in `logs/registro-sync-diagnosis-<data>.json`; non vengono registrati token o valori delle celle.

Per ripristinare uno snapshot sostituito, copiare il CSV corrispondente da `Registro/.sync-backups/2026-12-17T07-53-43-857Z/` sopra quello attuale. Per ripristinare l'intero stato precedente, copiare i file contenuti nel backup verificato `C:\Users\lberetta\AppData\Local\VSC_Live_Server\registro-backups\pre-sync-20261217-085316` in `Registro/`.

Per annullare le sole modifiche al codice, esaminare prima lo stato Git e ripristinare esclusivamente `scripts/sync-registro-sheets.js`, `test/registro-google-sync.test.js` e `DEBUG_SINCRONIZZAZIONE_REGISTRO.md`. Non ripristinare in blocco gli altri file locali/staged dell'utente.

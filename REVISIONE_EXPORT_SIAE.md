# Revisione export CSV SIAE

## Origine dei dati

- Borderò invia al server i brani della serata marcati come eseguiti (`X`),
  escludendo quelli gestiti solo come videoclip.
- Eventi usa invece il proprio log: nel server unificato esporta i brani
  eseguiti una sola volta per ID. Le due serate non sono intercambiabili.
- La variante Eventi legacy ha criteri propri e non fa parte del percorso
  standard del server unificato.

Il file `29-12-2026-233816_SIAE_VSC.csv` segnalato è stato generato durante
un precedente test dell'export Eventi con zero brani eseguiti: conteneva solo
l'intestazione e non rappresentava l'export dei cinque brani del Borderò.

## Campi e modelli

La struttura esistente è `Titolo,Autore,Compositore,Performer,Durata`.
Come chiarito dall'utente, il campo sorgente storico `autore`, visualizzato
come PERFORMER nel Borderò, confluisce in PERFORMER e non in AUTORE.
Se manca, vengono considerati i campi espliciti dell'interprete.
AUTORE resta vuoto; COMPOSITORE usa il campo sorgente quando disponibile.
Il caricamento del catalogo Eventi conserva un eventuale campo interprete
esplicito presente nel CSV sorgente; resta assente quando non è valorizzato.
La durata viene riportata solo per 107/C, senza conversioni o stime.

L'implementazione mantiene la colonna Durata vuota per 107/SM e valorizzata
per 107/C. Non è stata individuata nel progetto una specifica ufficiale che
certifichi questo tracciato o il formato delle durate per entrambi i modelli:
è necessaria una verifica con il tracciato SIAE applicabile prima dell'invio.

Per esplicita scelta dell'utente, tutti e tre i punti SIAE usano UTF-8 con BOM
e righe CRLF. Virgole, virgolette e a capo nei campi sono normalizzati secondo
la funzione preesistente, non con quoting CSV.

## Correzione

Il primo chiarimento aveva indicato di esportare `autore` come AUTORE; il
successivo chiarimento specifica invece che questo campo storico identifica
il PERFORMER. La logica è ora centralizzata e condivisa. L'export SIAE Eventi nel server unificato
restituisce un errore invece di creare un file con la sola intestazione quando
non trova brani eseguiti. Per Borderò era già previsto un errore se non ci sono
record validi.

## Password

Tutti i punti di creazione (Borderò «Export SIAE» e «Termina serata», Eventi DJ
SET, Amministrazione Eventi) chiedono la password di `Eventi/public/config.js`
prima delle scelte di modello e ordine. In «Termina serata», se il file non
viene creato, archivio e reset avvengono solo con conferma esplicita. Il
controllo è lato client: gli endpoint del server non verificano la password.

## Verifiche

`node --test test/siae-export.test.js test/siae-dialog.test.js` esercita le funzioni delle rotte reali
in un contesto isolato, senza avviare il server né scrivere file di produzione:

- cinque brani sintetici per entrambi i modelli Borderò;
- confronto del CSV Borderò/Eventi per entrambi i modelli e gli ordinamenti,
  inclusi caratteri speciali e performer espliciti;
- mappatura del campo storico `autore` in PERFORMER e del compositore distinto;
- durata presente solo per 107/C e caratteri accentati;
- nessuna scrittura quando mancano brani eseguiti in Borderò o Eventi;
- mappatura dei campi anche nell'export Eventi e nella variante legacy;
- conservazione di un performer esplicito nel catalogo e nei brani aggiuntivi;
- confronto dei CSV e verifica delle scelte in Amministrazione Eventi.

Una verifica isolata ha incrociato i cinque ID marcati in `display.csv` con
`Eventi/data/brani.json` e passato i record alla rotta Borderò: entrambi i
modelli hanno prodotto cinque righe con i dati disponibili, senza scrivere
file. Non è una verifica dello stato corrente nella finestra del browser.
Sono passati anche i test mirati `bordero-flag-flow.test.js` e
`eventi-brani-sync.test.js`.

Gli esempi sintetici sono in `test/fixtures/SIAE_107_SM_example.csv` e
`test/fixtures/SIAE_107_C_example.csv`. Non sono file prodotti dalla serata
corrente e non attestano la conformità ufficiale al portale SIAE.

I dialoghi di scelta modello e ordinamento dei tre punti SIAE usano lo stesso
stile scuro. Gli altri popup dell'applicazione non sono ancora uniformati.
La verifica del pulsante e del file effettivo della serata dal browser rimane
manuale. Il server unificato è stato riavviato e risponde sulla porta 5500.
Una richiesta Borderò senza brani restituisce HTTP 400 senza creare file.
La sincronizzazione iniziale del Registro ha segnalato un lock attivo.

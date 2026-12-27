# Programma Coreografie Corsi

Apri **Programma Coreografie Corsi** dalla Home Borderò oppure dal tabellone. VSC_REGISTRO è l'unica fonte operativa: la pagina mostra le registrazioni acquisite in sola lettura, non consente più di creare o modificare manualmente i programmi.

## Acquisizione e copie locali

All'apertura viene aggiornata in background la scheda Registrazioni, usando per cinque minuti una copia recente. **Leggi fonte Google** acquisisce tutti e nove i fogli pubblicati. Sul PC i fogli acquisiti vengono salvati come CSV più recente e snapshot datato nella cartella `VSC_PROGRAMMA\google-sheets`, configurabile tramite `VSC_PROGRAMMA_DIR`. I pulsanti della pagina permettono di scaricare i CSV più recenti.

**Importa CSV esterno** mostra un'anteprima e richiede conferma prima di sostituire l'archivio nel browser. Le versioni precedenti sono recuperabili dalla pagina. In caso di errore Google viene conservata la copia browser; un CSV locale viene caricato solo se la copia browser è assente o risulta più vecchia. La fonte Google non viene modificata.

Il CSV conserva anche le righe non acquisibili nel programma. Sono escluse dall'archivio le righe prive sia di ID sia di titolo, quelle con settimana non valida e i duplicati rilevati. Le attività “Ripasso” e “Nessuna coreografia inserita” non sono mostrate nel programma della stagione. I titoli associati a più brani del catalogo non ricevono automaticamente un ID.

I CSV possono contenere dati sensibili, incluse password: proteggi l'accesso alla cartella e al browser. L'archivio acquisito è memorizzato nel browser; non presumere che sia stato inviato al Realtime Database o ad altri dispositivi.

## Registrazioni da verificare

La sezione sotto l'archivio elenca le righe non acquisite e le corrispondenze o i dati dubbi dell'ultima acquisizione. Il filtro per insegnante e **Esporta elenco CSV** aiutano il gestore a segnalare i casi ai dance trainer. L'esportazione contiene solo le colonne utili alla verifica, non le password: può comunque contenere dati personali e va condivisa soltanto con persone autorizzate.

**Analizza Registro locale** controlla separatamente `Registro/Registrazioni.csv`, senza importarlo né sostituire l'archivio. La copia locale può essere più vecchia o diversa dalla fonte corrente: verificare con il trainer prima di richiederne il reinserimento. **Archivio corrente** torna alla lista dell'ultima acquisizione. Un titolo duplicato nel catalogo richiede verifica ma non implica necessariamente un errore del trainer. Le correzioni vanno effettuate in VSC_REGISTRO e riacquisite con **Leggi fonte Google**; la sezione non modifica né Google né il database.

**Risoluzione temporanea dei conflitti** usa solo l'archivio corrente acquisito: per un ID mancante sceglie il primo titolo equivalente nell'ordine del catalogo, anche se duplicato; per un titolo mancante usa l'ID solo se presente una volta nel catalogo; ricava la stagione solo da un intervallo di date completo della settimana. Non inventa settimane, corsi, insegnanti o titoli senza corrispondenza e non reimporta le righe scartate. Le attribuzioni sono arbitrarie e segnalate come temporanee; restano esclusi filtri, esportazioni, stampa e archivi. Sono condivise soltanto in memoria con le schede dello stesso browser e terminano con il pulsante, alla chiusura o ricaricamento della scheda che le ha attivate, oppure quando cambia l'archivio. Servono comunque correzioni nella fonte.

## Visualizzazione

Nel programma, **Livello del corso** e **Insegnate fino alla settimana** filtrano la vista; i pulsanti **SETTIMANA**, **LIVELLO**, **ID** e **COREOGRAFIA** ne modificano l'ordinamento. **Esporta CSV** esporta il programma.

Nel tabellone Borderò, la colonna **SETTIMANA** usa le registrazioni dell'archivio acquisito e tiene conto di stagione, corso e livello. Una corrispondenza per titolo viene usata solo quando è univoca nel catalogo; contesti incompleti o ambigui non vengono attribuiti arbitrariamente.

Quando l'attribuzione non è certa, la colonna mostra le settimane possibili seguite da **⚠**; passando il mouse sulla cella si leggono le motivazioni e i dettagli di corso, livello e stagione. Se non è disponibile alcuna settimana compatibile resta **?**. Le settimane possibili non vengono trattate come attribuzioni certe nei filtri della tabella.

## Pubblicazione

Il sito Firebase pubblico è generato da `public-display/` e contiene solo DISPLAY e le sue dipendenze. La pagina di gestione corsi e i CSV locali delle registrazioni non vengono pubblicati da questo sito. Il deploy Hosting non aggiorna le regole del database.

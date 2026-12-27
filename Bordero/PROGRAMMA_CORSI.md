# Programma Coreografie Corsi

Apri **Programma Coreografie Corsi** dalla Home Borderò oppure dal tabellone. VSC_REGISTRO è l'unica fonte operativa: la pagina mostra le registrazioni acquisite in sola lettura, non consente più di creare o modificare manualmente i programmi.

## Acquisizione e copie locali

All'apertura viene aggiornata in background la scheda Registrazioni, usando per cinque minuti una copia recente. **Leggi fonte Google** acquisisce tutti e nove i fogli pubblicati. Sul PC i fogli acquisiti vengono salvati come CSV più recente e snapshot datato nella cartella `VSC_PROGRAMMA\google-sheets`, configurabile tramite `VSC_PROGRAMMA_DIR`. I pulsanti della pagina permettono di scaricare i CSV più recenti.

**Importa CSV esterno** mostra un'anteprima e richiede conferma prima di sostituire l'archivio nel browser. Le versioni precedenti sono recuperabili dalla pagina. In caso di errore Google viene conservata la copia browser; un CSV locale viene caricato solo se la copia browser è assente o risulta più vecchia. La fonte Google non viene modificata.

Il CSV conserva anche le righe non acquisibili nel programma. Sono escluse dall'archivio le righe prive sia di ID sia di titolo, quelle con settimana non valida e i duplicati rilevati. Le attività “Ripasso” e “Nessuna coreografia inserita” non sono mostrate nel programma della stagione. I titoli associati a più brani del catalogo non ricevono automaticamente un ID.

I CSV possono contenere dati sensibili, incluse password: proteggi l'accesso alla cartella e al browser. L'archivio acquisito è memorizzato nel browser; non presumere che sia stato inviato al Realtime Database o ad altri dispositivi.

## Visualizzazione

Nel programma, **Livello del corso** e **Insegnate fino alla settimana** filtrano la vista; i pulsanti **SETTIMANA**, **LIVELLO**, **ID** e **COREOGRAFIA** ne modificano l'ordinamento. **Esporta CSV** esporta il programma.

Nel tabellone Borderò, la colonna **SETTIMANA** usa le registrazioni dell'archivio acquisito e tiene conto di stagione, corso e livello. Una corrispondenza per titolo viene usata solo quando è univoca nel catalogo; contesti incompleti o ambigui non vengono attribuiti arbitrariamente.

## Pubblicazione

Il sito Firebase pubblico è generato da `public-display/` e contiene solo DISPLAY e le sue dipendenze. La pagina di gestione corsi e i CSV locali delle registrazioni non vengono pubblicati da questo sito. Il deploy Hosting non aggiorna le regole del database.

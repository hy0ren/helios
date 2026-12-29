<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/hero-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.light.webp"><img src="assets/hero.webp" width="100%" alt="La città di Helios in 24 ore: il sole percorre l’orologio del tavolo, la luce attraversa gli edifici e poi arriva la notte"></picture>

<h1 align="center">La tua centrale IA personale, sul tuo Mac</h1>

<p align="center">
<a href="../../README.md">English</a> &nbsp;
<a href="README.zh-CN.md">简体中文</a> &nbsp;
<a href="README.ja.md">日本語</a> &nbsp;
<a href="README.ko.md">한국어</a> &nbsp;
<a href="README.es.md">Español</a> &nbsp;
<a href="README.fr.md">Français</a> &nbsp;
<a href="README.de.md">Deutsch</a> &nbsp;
<a href="README.pt-BR.md">Português</a> &nbsp;
<b>Italiano</b> &nbsp;
<a href="README.ru.md">Русский</a> &nbsp;
<a href="README.hi.md">हिन्दी</a> &nbsp;
<a href="README.ar.md">العربية</a> &nbsp;
<a href="README.tr.md">Türkçe</a> &nbsp;
<a href="README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
<a href="#do"><b>Che cosa fa</b></a> &nbsp;
<a href="#try"><b>Provalo</b></a> &nbsp;
<a href="#need"><b>Che cosa serve</b></a> &nbsp;
<a href="#works"><b>Funziona con</b></a> &nbsp;
<a href="#privacy"><b>Privacy</b></a> &nbsp;
<a href="#questions"><b>Domande</b></a>
</p>

Helios riunisce chat, agenti di programmazione, note, calendario, email e mercati in un solo Brain che vive sul tuo Mac. Aprilo nell’app per Mac, sul telefono o nel terminale e riprendi la stessa conversazione. **[Provalo in due minuti](#try)**

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/desk-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/desk-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/desk.dark.webp"><img src="assets/desk.light.webp" width="100%" alt="Una scrivania con un piccolo Mac che mostra Helios su un monitor e un telefono"></picture>

<p align="center"><sub>La scrivania è generata con l’IA. L’app sugli schermi è vera, con dati di esempio.</sub></p>

<a id="do"></a>

## Che cosa puoi delegare

| Tu dici | Che cosa ottieni |
| --- | --- |
| «Quali email aspettano una risposta?» | Le due che la aspettano, chi le ha mandate e un orario da proporre |
| «Trova spazio per il mio lungo.» | Un orario proposto in calendario, con il motivo. Viene fissato quando approvi |
| «Scrivi un messaggio di auguri a Marcus.» | Una bozza che usa quello che le tue note dicono di Marcus. Decidi tu se inviarla |
| «Sistema stanotte i test che falliscono.» | Un rapporto e una patch da rivedere al mattino |
| «Quanto ho speso questo mese?» | La risposta di un modello sul tuo Mac. Le tue finanze non vanno a un modello cloud |
| `/debate gpt+claude Rivedi questo piano.` | Una risposta discussa dai modelli, con le obiezioni rimaste |

Ecco un martedì con Helios. Ogni immagine mostra l’app vera con i suoi dati di esempio, nel tema chiaro o scuro che usi su GitHub.

> La versione di riferimento è il [README](../../README.md) in inglese. Per ora l’app e i documenti qui sotto sono in inglese.

<img src="assets/sun-0530.svg" width="100%" alt="05:30">

## Il briefing è pronto prima di te

Herald, uno degli agenti, lo scrive alle 5:30: i tuoi impegni, le email che aspettano risposta, le persone che volevi chiamare e quello che gli altri agenti hanno fatto durante la notte. Puoi chiedere a Helios di leggertelo.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/briefing.dark.webp"><img src="assets/briefing.light.webp" width="100%" alt="Il briefing del mattino: la giornata, quattro impegni e tre persone da contattare"></picture>

<img src="assets/sun-0910.svg" width="100%" alt="09:10">

## Affida il codice

Apri una cartella e una chat di progetto ci lavora dentro con Claude, Codex, un modello locale o un altro strumento per il codice. Hai punti di ripristino, revisione Git, un terminale e messaggi in coda. Se lo strumento lo permette, puoi correggere la rotta mentre lavora.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/chat.dark.webp"><img src="assets/chat.light.webp" width="100%" alt="Una chat di progetto: una richiesta, la modifica al codice e il passo successivo"></picture>

### Oppure resta nel terminale

Esegui `helios` in qualsiasi cartella e parli con lo stesso Brain. Chiede prima di modificare un file o eseguire un comando. Aggiungi `-p` per usarlo in uno script.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/terminal-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/terminal-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/terminal.dark.webp"><img src="assets/terminal.light.webp" width="100%" alt="Il client da terminale di Helios: chiede prima di modificare un file e lanciare i test, poi dice che cosa è cambiato"></picture>

```sh
helios
git diff | helios -p "review this"
```

<img src="assets/sun-0952.svg" width="100%" alt="09:52">

## Chiedi che cosa ti aspetta

Il prossimo impegno è tra otto minuti e due cose aspettano te, quindi il Command center parte da lì. Tieni premuto Ctrl e parla, oppure scrivi. Attività, calendario, mercati e persone stanno intorno all’orb.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/ask-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/ask-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/ask.dark.webp"><img src="assets/ask.light.webp" width="100%" alt="Il Command center: un clic approva un’installazione, poi una domanda riceve risposta su due email"></picture>

### Basta un sì

Herald ha trovato posto per le 19 miglia di sabato prima del mercato. Apri la proposta, leggi il motivo e approvala. Fino ad allora il calendario non cambia.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/calendar-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/calendar-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/calendar.dark.webp"><img src="assets/calendar.light.webp" width="100%" alt="Il calendario: un lungo proposto viene aperto, spiegato e approvato"></picture>

### Resta vicino alle persone

Il compleanno di Marcus è venerdì e non vi vedete da cinque settimane. Con un clic hai una bozza che sa già della preparazione alla mezza maratona.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/friend-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/friend-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/friend.dark.webp"><img src="assets/friend.light.webp" width="100%" alt="La panoramica: un clic scrive la bozza di un messaggio di auguri per un amico"></picture>

<img src="assets/sun-1330.svg" width="100%" alt="13:30">

## Fai discutere i modelli

Scrivi `/debate` in una chat e scegli due o tre revisori. Ognuno scrive una bozza, legge le altre e sostiene la migliore. Helios le unisce e ti mostra le obiezioni rimaste aperte.

<img src="assets/debate.it.svg" width="100%" alt="Tre modelli scrivono separatamente, si criticano per un massimo di tre turni e arrivano a una sola risposta.">

```text
/debate gpt+claude+gemini Scrivi una presentazione di 30 secondi per la fiera del lavoro di oggi pomeriggio.
```

<img src="assets/sun-1800.svg" width="100%" alt="18:00">

## Portalo con te

In calendario ci sono sei miglia tranquille. Trascina la linea del tempo sotto il cielo per vedere il meteo, poi esci. Il Brain resta sul Mac e il telefono lo raggiunge sulla tua rete Tailscale con una passkey.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/weather-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/weather.dark.webp"><img src="assets/weather.light.webp" width="100%" alt="La pagina del meteo: trascinando la linea del tempo cambiano sole, luna, nuvole e temperatura"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/phones.dark.webp"><img src="assets/phones.light.webp" width="100%" alt="Helios su tre telefoni: il briefing, il Command center e la stanza di un agente"></picture>

<img src="assets/sun-2315.svg" width="100%" alt="23:15">

## Vai a dormire, il turno di notte è degli agenti

Ogni area di lavoro ha un edificio e ogni piano una squadra. Blu vuol dire che un agente lavora, arancione che aspetta te. Affida un compito per la notte e leggi il rapporto al mattino. Guardare una patch non cambia mai il tuo codice.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/rooms-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/rooms-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/rooms.dark.webp"><img src="assets/rooms.light.webp" width="100%" alt="Dentro Helios HQ: gli agenti camminano tra le scrivanie su tre piani e uno aspetta l’approvazione"></picture>

## Altro nella stessa app

<table>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-markets.dark.webp"><img src="assets/more-markets.light.webp" width="100%" alt="Mercati con grafici in tempo reale"></picture><br>Mercati con grafici in tempo reale</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-team.dark.webp"><img src="assets/more-team.light.webp" width="100%" alt="Canali dove gli agenti raccontano il loro lavoro"></picture><br>Canali dove gli agenti raccontano il loro lavoro</td></tr>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-jobs.dark.webp"><img src="assets/more-jobs.light.webp" width="100%" alt="Tutte le attività, in corso o in attesa"></picture><br>Tutte le attività, in corso o in attesa</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-work.dark.webp"><img src="assets/more-work.light.webp" width="100%" alt="Candidature e scadenze"></picture><br>Candidature e scadenze</td></tr>
</table>

<a id="privacy"></a>

## Sappi che cosa lascia il tuo Mac

Helios controlla ogni richiesta con queste regole prima di eseguirla.

<img src="assets/rules.it.svg" width="100%" alt="Le note private restano ai modelli locali, le email vengono riassunte sul Mac, l’invio chiede la passkey e gli acquisti sono rifiutati.">

- **Le note private restano a casa.** Le note segnate come locali, per esempio soldi, salute e persone, vengono lette solo dai modelli sul tuo Mac.
- **Approvi tu.** Serve la tua passkey o una conferma nell’app per Mac. Vale per una sola azione, una volta sola, e scade dopo 10 minuti.
- **I soldi sono in sola lettura.** Acquisti, bonifici e operazioni di borsa vengono rifiutati, anche con la tua approvazione.
- **Niente è esposto al pubblico.** Il Brain usa solo `127.0.0.1`, e l’app per Mac e il terminale passano da un socket che puoi aprire solo tu.
- **I segreti restano in `.env`.** Git ignora quel file. Non mettere credenziali nei file tracciati, nel vault, nei log o negli argomenti dei comandi.

## Come si incastra tutto

<img src="assets/flow.it.svg" width="100%" alt="Telefono, app per Mac e terminale si collegano a un solo Brain, che parla con i modelli, il vault e i servizi.">

| Cartella | Che cos’è |
| --- | --- |
| [`brain/`](../../brain) | Il Brain: chat, modelli, accesso, permessi, vault, connettori, attività e sessioni degli agenti. Node 24 e TypeScript, senza compilazione. |
| [`app/`](../../app) | L’interfaccia per computer e telefono, in JavaScript puro, assemblata in una sola pagina. |
| [`desktop/`](../../desktop) | L’app Electron per macOS, con barra dei menu, orb fluttuante e terminale di progetto. |
| [`cli/`](../../cli) | Il client da terminale `helios`, costruito con Ink. |
| [`ops/`](../../ops) | Script di installazione, backup e launchd che esegui tu. |

<a id="try"></a>

## Fai un giro in due minuti

Questi comandi aprono l’app con dati di esempio. Non servono account, Brain o chiavi. Ti servono macOS, Node.js 24 e Python 3.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

Una volta aperta l’app, premi `⌘K` per cercare, apri **Agents** per visitare la città e cambia l’aspetto in **Settings**.

## Usalo davvero

Avvia il Brain, poi compila e apri l’app per Mac in un secondo terminale. I comandi si aspettano il `node@24` di Homebrew.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

Per avere il comando `helios`, esegui questo nella cartella clonata. `~/.local/bin` deve essere nel tuo `PATH`.

```sh
mkdir -p ~/.local/bin
ln -sfn "$PWD/cli/bin/helios" ~/.local/bin/helios
```

Le tue note stanno in `~/Helios/Vault`, a meno che tu non imposti `HELIOS_VAULT`. Il Brain non parte se quella cartella si trova in un repository Git o in una cartella sincronizzata con il cloud. Modelli locali, voce e servizi collegati sono facoltativi e si configurano uno per uno. Per l’accesso dal telefono, i backup e l’avvio al login, segui [`ops/README.md`](../../ops/README.md).

<a id="need"></a>

## Aggiungi solo quello che ti serve

Non devi configurare tutto subito. Ogni riga funziona senza quelle sotto, salvo dove indicato.

| Aggiungi | Ottieni |
| --- | --- |
| Niente | Tutta l’app con dati di esempio |
| Il comando `claude` o `codex`, con accesso effettuato | Chat, chat di progetto, `/debate` e il client da terminale |
| `llama-server` e un modello locale | Note private, il briefing del mattino, riassunti delle email e risposte offline |
| Un accesso Google | Calendario e documenti. Per le email serve anche il modello locale |
| Tailscale | Helios sul telefono, con passkey e avvisi |
| Whisper e Kokoro, oppure Voicebox | Dettatura e risposte vocali, elaborate sul tuo Mac |

<a id="works"></a>

## Funziona con quello che già usi

| Per | Funziona con |
| --- | --- |
| Chat | Claude, Codex, Antigravity, Groq, Gemini, OpenRouter, llama.cpp |
| Codice | Claude, Codex, Cursor, OpenCode, Hermes, Antigravity |
| Revisione del codice | GitHub, GitLab, Bitbucket |
| Ogni giorno | Google Calendar, Gmail, Google Drive, Apple Contacts, Apple Notes, Apple Reminders, Todoist, iMessage |
| Salute | Apple Health, Strava, Garmin |
| Soldi e progetti | Plaid, GitHub, LinkedIn, YouTube Analytics, Etsy |
| Voce | Whisper, Kokoro, Voicebox |

I servizi collegati sono in sola lettura, tranne Google Calendar e Gmail. Helios ci scrive quando modifichi o approvi qualcosa.

<a id="questions"></a>

## Domande

<details>
<summary><b>Devo pagare?</b></summary>

Helios non ha un abbonamento. Usa i piani Claude e ChatGPT che hai già tramite i loro strumenti da riga di comando, i modelli sul tuo Mac o i livelli gratuiti di Groq, Gemini e OpenRouter. Non chiede mai una chiave API di Anthropic o OpenAI.

</details>

<details>
<summary><b>Che Mac mi serve?</b></summary>

Con i modelli cloud, uno che esegua macOS e Node.js 24. Un modello locale richiede memoria adeguata alla sua dimensione: quello predefinito è un download da 111 GB, e nell’app puoi scegliere un modello GGUF più piccolo da Hugging Face.

</details>

<details>
<summary><b>Che succede se raggiungo il limite del piano?</b></summary>

Con **Auto**, Helios passa al modello locale, o a un fornitore gratuito se non ce n’è uno caricato. Se hai scelto Claude o Codex, aspetta che il limite si azzeri.

</details>

<details>
<summary><b>Funziona offline?</b></summary>

Sì, con un modello locale caricato. Chat, note e ricerca continuano a funzionare e i servizi si aggiornano quando torni online.

</details>

<details>
<summary><b>Un agente può modificare i miei file senza chiedere?</b></summary>

I progetti partono in una modalità che chiede prima di modifiche e comandi, e puoi cambiarla per ciascuno. In una cartella che autorizzi con `ops/grant-folder.sh`, Cursor, OpenCode, Hermes e Antigravity lavorano senza chiedere.

</details>

<details>
<summary><b>Funziona su Windows o Linux?</b></summary>

No. Il Brain si basa sulla sandbox di macOS. Puoi comunque aprire Helios nel browser di un altro dispositivo della tua rete Tailscale.

</details>

<details>
<summary><b>Il Brain non parte. Che cosa controllo?</b></summary>

Controlla che `node --version` indichi 24 e che il tuo vault non sia in un repository Git o in una cartella sincronizzata. Il motivo compare nel terminale. Quando è attivo, `curl -s 127.0.0.1:4100/api/health` risponde.

</details>

## Controlla le tue modifiche

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check:fast
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run eval:ai
```

Il controllo rapido copre i tipi, l’assemblaggio dell’app, i test del Brain e una prova di base nel browser. Quello completo aggiunge gli strumenti in Rust, la CLI, il browser, Electron, le operazioni e la voce. I test usano dati temporanei, mai il tuo vault o un account reale. Leggi [`AGENTS.md`](../../AGENTS.md) prima di contribuire.

## Per approfondire

- [`docs/guide.md`](../../docs/guide.md): L’uso quotidiano: file, code, scorciatoie e Brain remoti
- [`docs/cli.md`](../../docs/cli.md): Il client da terminale e i suoi permessi
- [`docs/desktop-companion.md`](../../docs/desktop-companion.md): L’orb fluttuante, la dettatura e il contesto dello schermo
- [`desktop/README.md`](../../desktop/README.md): L’app per Mac
- [`ops/README.md`](../../ops/README.md): Esecuzione, backup e ripristino
- [`app/DESIGN.md`](../../app/DESIGN.md): L’aspetto e il comportamento dell’interfaccia
- [`app/DATA-CONTRACTS.md`](../../app/DATA-CONTRACTS.md): I dati che l’app si aspetta dal Brain
- [`AGENTS.md`](../../AGENTS.md): Flusso di sviluppo e regole di sicurezza

Helios è un progetto personale pensato per un solo proprietario. Non è un servizio ospitato, e i passaggi che toccano servizi di macOS, accesso alle cartelle, credenziali o rete li esegui tu.

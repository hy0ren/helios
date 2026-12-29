<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/hero-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.light.webp"><img src="assets/hero.webp" width="100%" alt="Die Helios-Stadt über 24 Stunden: Die Sonne wandert um die Uhr des Tisches, Tageslicht zieht über die Gebäude, dann folgt die Nacht"></picture>

<h1 align="center">Deine eigene KI-Zentrale, auf deinem eigenen Mac</h1>

<p align="center">
<a href="../../README.md">English</a> &nbsp;
<a href="README.zh-CN.md">简体中文</a> &nbsp;
<a href="README.ja.md">日本語</a> &nbsp;
<a href="README.ko.md">한국어</a> &nbsp;
<a href="README.es.md">Español</a> &nbsp;
<a href="README.fr.md">Français</a> &nbsp;
<b>Deutsch</b> &nbsp;
<a href="README.pt-BR.md">Português</a> &nbsp;
<a href="README.it.md">Italiano</a> &nbsp;
<a href="README.ru.md">Русский</a> &nbsp;
<a href="README.hi.md">हिन्दी</a> &nbsp;
<a href="README.ar.md">العربية</a> &nbsp;
<a href="README.tr.md">Türkçe</a> &nbsp;
<a href="README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
<a href="#do"><b>Was es kann</b></a> &nbsp;
<a href="#try"><b>Ausprobieren</b></a> &nbsp;
<a href="#need"><b>Was du brauchst</b></a> &nbsp;
<a href="#works"><b>Passt zu</b></a> &nbsp;
<a href="#privacy"><b>Datenschutz</b></a> &nbsp;
<a href="#questions"><b>Fragen</b></a>
</p>

Helios bringt Chats, Coding-Agenten, Notizen, Kalender, E-Mail und Märkte in einem Brain zusammen, das auf deinem Mac läuft. Ob in der Mac-App, auf dem Telefon oder im Terminal: Du machst im selben Gespräch weiter. **[In zwei Minuten ausprobieren](#try)**

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/desk-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/desk-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/desk.dark.webp"><img src="assets/desk.light.webp" width="100%" alt="Ein Schreibtisch mit einem kleinen Mac, der Helios auf Monitor und Telefon zeigt"></picture>

<p align="center"><sub>Der Schreibtisch ist KI-generiert. Die App auf den Bildschirmen ist echt und zeigt Beispieldaten.</sub></p>

<a id="do"></a>

## Was du abgeben kannst

| Du sagst | Du bekommst |
| --- | --- |
| „Welche E-Mails brauchen eine Antwort?“ | Die zwei, um die es geht, wer sie geschickt hat und einen Terminvorschlag |
| „Finde Platz für meinen langen Lauf.“ | Einen Vorschlag im Kalender mit Begründung. Eingetragen wird er, wenn du zustimmst |
| „Schreib Marcus einen Geburtstagsgruß.“ | Einen Entwurf, der deine Notizen über Marcus nutzt. Ob er rausgeht, entscheidest du |
| „Reparier heute Nacht die fehlschlagenden Tests.“ | Einen Bericht und einen Patch zum Prüfen am Morgen |
| „Wie viel habe ich diesen Monat ausgegeben?“ | Eine Antwort von einem Modell auf deinem Mac. Deine Finanzen gehen an kein Cloud-Modell |
| `/debate gpt+claude Prüf diesen Plan.` | Eine Antwort, über die die Modelle gestritten haben, samt offenen Einwänden |

So sieht ein Dienstag mit Helios aus. Jedes Bild zeigt die echte App mit ihren Beispieldaten, im hellen oder dunklen Design, das du auf GitHub nutzt.

> Maßgeblich ist die englische [README](../../README.md). Die App und die folgenden Dokumente sind derzeit auf Englisch.

<img src="assets/sun-0530.svg" width="100%" alt="05:30">

## Das Briefing ist vor dir fertig

Herald, einer der Agenten, schreibt es um 5:30 Uhr: deine Termine, die E-Mails, die eine Antwort brauchen, die Menschen, die du anrufen wolltest, und was die anderen Agenten über Nacht erledigt haben. Helios liest es dir auch vor.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/briefing.dark.webp"><img src="assets/briefing.light.webp" width="100%" alt="Das Morgenbriefing: Tagesverlauf, vier Termine und drei Menschen zum Melden"></picture>

<img src="assets/sun-0910.svg" width="100%" alt="09:10">

## Gib den Code ab

Öffne einen Ordner, und ein Projektchat arbeitet darin mit Claude, Codex, einem lokalen Modell oder einem anderen Coding-Tool. Du hast Checkpoints, Git-Review, ein Terminal und eine Warteschlange für Folgenachrichten. Wenn das Tool es unterstützt, kannst du mitten im Lauf umlenken.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/chat.dark.webp"><img src="assets/chat.light.webp" width="100%" alt="Ein Projektchat: eine Bitte, die Codeänderung dazu und der nächste Schritt"></picture>

### Oder bleib im Terminal

Starte `helios` in einem beliebigen Ordner, und du sprichst mit demselben Brain. Es fragt, bevor es eine Datei ändert oder einen Befehl ausführt. Mit `-p` nutzt du es in Skripten.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/terminal-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/terminal-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/terminal.dark.webp"><img src="assets/terminal.light.webp" width="100%" alt="Der Terminal-Client von Helios: Er fragt vor dem Ändern einer Datei und vor den Tests und sagt dann, was sich geändert hat"></picture>

```sh
helios
git diff | helios -p "review this"
```

<img src="assets/sun-0952.svg" width="100%" alt="09:52">

## Frag, was dich braucht

Dein nächster Termin ist in acht Minuten, und zwei Dinge warten auf dich. Damit fängt das Command center an. Halt Ctrl gedrückt und sprich, oder tippe. Aufgaben, Kalender, Märkte und Menschen liegen rund um den Orb.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/ask-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/ask-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/ask.dark.webp"><img src="assets/ask.light.webp" width="100%" alt="Das Command center: Ein Klick gibt eine Installation frei, dann beantwortet Helios eine getippte Frage zu zwei E-Mails"></picture>

### Einmal Ja sagen

Herald hat für die 19 Meilen am Samstag Platz vor dem Bauernmarkt gefunden. Öffne den Vorschlag, lies die Begründung und stimm zu. Bis dahin ändert sich nichts in deinem Kalender.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/calendar-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/calendar-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/calendar.dark.webp"><img src="assets/calendar.light.webp" width="100%" alt="Der Kalender: Ein vorgeschlagener langer Lauf wird geöffnet, begründet und bestätigt"></picture>

### Bleib in Kontakt

Marcus hat am Freitag Geburtstag, und euer letztes Treffen ist fünf Wochen her. Ein Klick, und du hast einen Entwurf, der vom Halbmarathon-Training weiß.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/friend-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/friend-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/friend.dark.webp"><img src="assets/friend.light.webp" width="100%" alt="Die Übersicht: Ein Klick entwirft einen Geburtstagsgruß für einen Freund"></picture>

<img src="assets/sun-1330.svg" width="100%" alt="13:30">

## Lass die Modelle streiten

Gib im Chat `/debate` ein und wähle zwei oder drei Prüfer. Jeder schreibt einen Entwurf, liest die anderen und spricht sich für den besten aus. Helios führt sie zusammen und zeigt dir Einwände, die offen geblieben sind.

<img src="assets/debate.de.svg" width="100%" alt="Drei Modelle schreiben getrennt, kritisieren sich bis zu drei Runden lang und enden mit einer Antwort.">

```text
/debate gpt+claude+gemini Schreib eine 30-Sekunden-Vorstellung für die Jobmesse heute Nachmittag.
```

<img src="assets/sun-1800.svg" width="100%" alt="18:00">

## Nimm es mit

Im Kalender stehen sechs lockere Meilen. Zieh an der Zeitleiste unter dem Himmel, um das Wetter zu prüfen, und lauf los. Das Brain bleibt auf dem Mac, und dein Telefon erreicht es mit einem Passkey über dein eigenes Tailscale-Netz.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/weather-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/weather.dark.webp"><img src="assets/weather.light.webp" width="100%" alt="Die Wetterseite: Beim Ziehen der Zeitleiste ändern sich Sonne, Mond, Wolken und Temperatur"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/phones.dark.webp"><img src="assets/phones.light.webp" width="100%" alt="Helios auf drei Telefonen: Briefing, Command center und der Raum eines Agenten"></picture>

<img src="assets/sun-2315.svg" width="100%" alt="23:15">

## Geh schlafen, die Agenten haben Nachtschicht

Jeder Arbeitsbereich hat ein Gebäude und jede Etage ein Team. Blau heißt, ein Agent arbeitet. Orange heißt, er wartet auf dich. Gib abends eine Aufgabe ab und lies morgens den Bericht. Einen Patch anzusehen ändert nie deinen Code.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/rooms-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/rooms-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/rooms.dark.webp"><img src="assets/rooms.light.webp" width="100%" alt="Im Helios HQ: Agenten laufen auf drei Etagen zwischen Schreibtischen, einer wartet auf Freigabe"></picture>

## Mehr in derselben App

<table>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-markets.dark.webp"><img src="assets/more-markets.light.webp" width="100%" alt="Märkte mit Live-Charts"></picture><br>Märkte mit Live-Charts</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-team.dark.webp"><img src="assets/more-team.light.webp" width="100%" alt="Kanäle, in denen Agenten ihre Arbeit melden"></picture><br>Kanäle, in denen Agenten ihre Arbeit melden</td></tr>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-jobs.dark.webp"><img src="assets/more-jobs.light.webp" width="100%" alt="Alle Aufgaben, laufend oder wartend"></picture><br>Alle Aufgaben, laufend oder wartend</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-work.dark.webp"><img src="assets/more-work.light.webp" width="100%" alt="Bewerbungen und Fristen"></picture><br>Bewerbungen und Fristen</td></tr>
</table>

<a id="privacy"></a>

## Wisse, was deinen Mac verlässt

Helios prüft jede Anfrage anhand dieser Regeln, bevor sie läuft.

<img src="assets/rules.de.svg" width="100%" alt="Private Notizen bleiben bei lokalen Modellen, E-Mails werden lokal zusammengefasst, Senden braucht deinen Passkey, Käufe werden abgelehnt.">

- **Private Notizen bleiben lokal.** Als lokal markierte Notizen, etwa zu Geld, Gesundheit und Menschen, lesen nur die Modelle auf deinem Mac.
- **Freigaben erteilst du.** Sie brauchen deinen Passkey oder eine Bestätigung in der Mac-App, gelten für eine Aktion, nur einmal, und verfallen nach 10 Minuten.
- **Geld ist schreibgeschützt.** Käufe, Überweisungen und Trades werden abgelehnt, selbst mit Freigabe.
- **Nichts ist öffentlich erreichbar.** Das Brain lauscht nur auf `127.0.0.1`, und Mac-App und Terminal nutzen einen Socket, den nur du öffnen kannst.
- **Geheimnisse bleiben in `.env`.** Git ignoriert diese Datei. Schreib keine Zugangsdaten in versionierte Dateien, den Vault, Logs oder Befehlsargumente.

## So passt alles zusammen

<img src="assets/flow.de.svg" width="100%" alt="Telefon, Mac-App und Terminal verbinden sich mit einem Brain, das mit Modellen, Vault und Diensten spricht.">

| Ordner | Aufgabe |
| --- | --- |
| [`brain/`](../../brain) | Das Brain: Chat, Modelle, Anmeldung, Rechte, Vault, Konnektoren, Jobs und Agentensitzungen. Node 24 und TypeScript, ohne Build-Schritt. |
| [`app/`](../../app) | Die Oberfläche für Desktop und Telefon, in reinem JavaScript, zu einer Seite zusammengesetzt. |
| [`desktop/`](../../desktop) | Die Electron-App für macOS mit Menüleiste, schwebendem Orb und Projektterminal. |
| [`cli/`](../../cli) | Der Terminal-Client `helios`, gebaut mit Ink. |
| [`ops/`](../../ops) | Skripte für Einrichtung, Backup und launchd, die du selbst ausführst. |

<a id="try"></a>

## In zwei Minuten umsehen

Damit öffnest du die App mit Beispieldaten. Du brauchst kein Konto, kein Brain und keine Schlüssel, nur macOS, Node.js 24 und Python 3.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

Wenn die App offen ist, suchst du mit `⌘K`, besuchst unter **Agents** die Stadt und änderst das Aussehen in **Settings**.

## Richtig loslegen

Starte das Brain, dann baue und öffne die Mac-App in einem zweiten Terminal. Die Befehle setzen `node@24` von Homebrew voraus.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

Für den Befehl `helios` führst du das hier im geklonten Ordner aus. `~/.local/bin` muss in deinem `PATH` stehen.

```sh
mkdir -p ~/.local/bin
ln -sfn "$PWD/cli/bin/helios" ~/.local/bin/helios
```

Deine Notizen liegen in `~/Helios/Vault`, sofern du `HELIOS_VAULT` nicht setzt. Das Brain startet nicht, wenn dieser Ordner in einem Git-Repository oder einem mit der Cloud synchronisierten Ordner liegt. Lokale Modelle, Sprache und verbundene Dienste sind optional und werden einzeln eingerichtet. Für Telefonzugriff, Backups und den Start bei der Anmeldung folge [`ops/README.md`](../../ops/README.md).

<a id="need"></a>

## Nimm nur dazu, was du brauchst

Du musst nicht alles auf einmal einrichten. Jede Zeile funktioniert ohne die darunter, sofern nichts anderes dasteht.

| Du fügst hinzu | Du bekommst |
| --- | --- |
| Nichts | Die ganze App mit Beispieldaten |
| Den Befehl `claude` oder `codex`, angemeldet | Chat, Projekt-Chats, `/debate` und den Terminal-Client |
| `llama-server` und ein lokales Modell | Private Notizen, das Morgenbriefing, E-Mail-Zusammenfassungen und Antworten ohne Internet |
| Eine Google-Anmeldung | Deinen Kalender und deine Dokumente. E-Mail braucht zusätzlich das lokale Modell |
| Tailscale | Helios auf dem Handy, mit Passkey und Mitteilungen |
| Whisper und Kokoro oder Voicebox | Diktat und gesprochene Antworten, verarbeitet auf deinem Mac |

<a id="works"></a>

## Passt zu dem, was du schon nutzt

| Für | Passt zu |
| --- | --- |
| Chat | Claude, Codex, Antigravity, Groq, Gemini, OpenRouter, llama.cpp |
| Code | Claude, Codex, Cursor, OpenCode, Hermes, Antigravity |
| Code-Review | GitHub, GitLab, Bitbucket |
| Alltag | Google Calendar, Gmail, Google Drive, Apple Contacts, Apple Notes, Apple Reminders, Todoist, iMessage |
| Gesundheit | Apple Health, Strava, Garmin |
| Geld und Projekte | Plaid, GitHub, LinkedIn, YouTube Analytics, Etsy |
| Sprache | Whisper, Kokoro, Voicebox |

Verbundene Dienste werden nur gelesen, außer Google Kalender und Gmail. Dort schreibt Helios, wenn du etwas änderst oder freigibst.

<a id="questions"></a>

## Fragen

<details>
<summary><b>Kostet es etwas?</b></summary>

Helios selbst hat kein Abo. Es nutzt deine vorhandenen Claude- und ChatGPT-Tarife über deren Befehlszeilentools, Modelle auf deinem Mac oder die kostenlosen Kontingente von Groq, Gemini und OpenRouter. Nach einem API-Schlüssel von Anthropic oder OpenAI fragt es nie.

</details>

<details>
<summary><b>Welchen Mac brauche ich?</b></summary>

Für Cloud-Modelle einen, auf dem macOS und Node.js 24 laufen. Ein lokales Modell braucht Speicher passend zu seiner Größe: Das Standardmodell ist ein Download von 111 GB, und in der App kannst du ein kleineres GGUF-Modell von Hugging Face wählen.

</details>

<details>
<summary><b>Was passiert, wenn mein Tarif am Limit ist?</b></summary>

Bei **Auto** wechselt Helios zu deinem lokalen Modell oder, wenn keines geladen ist, zu einem kostenlosen Anbieter. Hast du Claude oder Codex selbst gewählt, wartet es, bis das Limit zurückgesetzt ist.

</details>

<details>
<summary><b>Funktioniert es offline?</b></summary>

Ja, mit einem geladenen lokalen Modell. Chat, Notizen und Suche laufen weiter, und die Dienste holen auf, sobald du wieder online bist.

</details>

<details>
<summary><b>Kann ein Agent meine Dateien ohne Rückfrage ändern?</b></summary>

Projekte starten in einem Modus, der vor Änderungen und Befehlen fragt. Du kannst ihn je Projekt umstellen. In einem Ordner, den du mit `ops/grant-folder.sh` freigibst, arbeiten Cursor, OpenCode, Hermes und Antigravity ohne Rückfrage.

</details>

<details>
<summary><b>Läuft es unter Windows oder Linux?</b></summary>

Nein. Das Brain braucht die macOS-Sandbox. Du kannst Helios aber im Browser eines anderen Geräts in deinem Tailscale-Netz öffnen.

</details>

<details>
<summary><b>Das Brain startet nicht. Was soll ich prüfen?</b></summary>

Prüfe, ob `node --version` 24 anzeigt und ob dein Vault außerhalb von Git-Repositorys und synchronisierten Ordnern liegt. Der Grund steht im Terminal. Läuft es, antwortet `curl -s 127.0.0.1:4100/api/health`.

</details>

## Änderungen prüfen

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check:fast
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run eval:ai
```

Die schnelle Prüfung umfasst Typen, den App-Build, die Tests des Brain und einen kurzen Browsertest. Die volle Prüfung ergänzt Rust-Tools, CLI, Browser, Electron, Betrieb und Sprache. Tests nutzen temporäre Daten, nie deinen Vault oder ein echtes Konto. Lies [`AGENTS.md`](../../AGENTS.md), bevor du etwas beiträgst.

## Mehr lesen

- [`docs/guide.md`](../../docs/guide.md): Helios im Alltag: Uploads, Warteschlangen, Tastenkürzel, entfernte Brains
- [`docs/cli.md`](../../docs/cli.md): Der Terminal-Client und seine Rechte
- [`docs/desktop-companion.md`](../../docs/desktop-companion.md): Der schwebende Orb, Diktat und Bildschirmkontext
- [`desktop/README.md`](../../desktop/README.md): Die Mac-App
- [`ops/README.md`](../../ops/README.md): Betrieb, Backup und Wiederherstellung
- [`app/DESIGN.md`](../../app/DESIGN.md): Aussehen und Verhalten der Oberfläche
- [`app/DATA-CONTRACTS.md`](../../app/DATA-CONTRACTS.md): Die Daten, die die App vom Brain erwartet
- [`AGENTS.md`](../../AGENTS.md): Entwicklungsablauf und Sicherheitsregeln

Helios ist ein persönliches Projekt für eine einzelne Person. Es ist kein gehosteter Dienst, und Schritte, die macOS-Dienste, Ordnerzugriff, Zugangsdaten oder das Netzwerk betreffen, führst du selbst aus.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.webp"><img src="assets/hero.webp" width="100%" alt="Der Helios-Orb dreht sich über einer kleinen Stadt aus Agentengebäuden"></picture>

<h1 align="center">Deine eigene KI-Zentrale, auf deinem eigenen Mac</h1>

<p align="center"><a href="../../README.md">English</a> &nbsp; <a href="README.zh-CN.md">简体中文</a> &nbsp; <a href="README.ja.md">日本語</a> &nbsp; <a href="README.ko.md">한국어</a> &nbsp; <a href="README.es.md">Español</a> &nbsp; <a href="README.fr.md">Français</a> &nbsp; <b>Deutsch</b></p>

Helios bringt Chats, Coding-Agenten, Notizen, Kalender, E-Mail und Märkte in einem Brain zusammen, das auf deinem Mac läuft. Ob in der Mac-App, auf dem Telefon oder im Terminal: Du machst im selben Gespräch weiter.

> Maßgeblich ist die englische [README](../../README.md). Die App und die folgenden Dokumente sind derzeit auf Englisch.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/overview-still.webp"><img src="assets/overview.webp" width="100%" alt="Command center: Der Orb spricht, während sich Aufgaben, Kalender und Märkte aktualisieren"></picture>

<p align="center"><sub>Alle Bilder auf dieser Seite zeigen die echte App mit ihren eingebauten Beispieldaten.</sub></p>

## Sieh deinen Tag, bevor er beginnt

Morgens wartet ein Briefing mit deinen Terminen, den E-Mails, die eine Antwort brauchen, den Menschen, die du anrufen wolltest, und dem, was die Agenten über Nacht erledigt haben. Helios liest es dir auch vor. Zieh auf der Wetterseite an der Zeitleiste, und der Himmel springt zu dieser Stunde.

<table>
<tr>
<td width="50%"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.webp"><img src="assets/weather.webp" width="100%" alt="Die Wetterseite: Beim Ziehen der Zeitleiste ändern sich Sonne, Wolken und Temperatur"></picture></td>
<td width="50%"><img src="assets/briefing.webp" width="100%" alt="Das Morgenbriefing: Tagesverlauf, Menschen zum Melden und offene E-Mails"></td>
</tr>
</table>

## Sieh deinen Agenten bei der Arbeit zu

Jeder Arbeitsbereich hat ein Gebäude. Auf einer blauen Etage arbeitet ein Agent, eine orangefarbene wartet auf dich. Gib abends eine Aufgabe ab, lies morgens den Bericht und sieh dir den Patch an. Das Ansehen ändert nichts an deinem Code.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/city-still.webp"><img src="assets/city.webp" width="100%" alt="Agent city: fünf Gebäude, deren beleuchtete Etagen zeigen, welche Agenten arbeiten"></picture>

## Ordner öffnen und losbauen

Ein Projektchat arbeitet in einem echten Codeordner mit Claude, Codex, einem lokalen Modell und weiteren Coding-Tools. Du hast Checkpoints, Git-Review, ein Terminal und eine Warteschlange für Folgenachrichten. Bei Tools, die das unterstützen, kannst du auch mitten im Lauf umlenken.

<img src="assets/chat.webp" width="100%" alt="Ein Projektchat mit einer Codeänderung und ihrem Ergebnis">

## Lass die Modelle streiten

Gib im Chat `/debate` ein und wähle zwei oder drei Prüfer. Jeder schreibt einen Entwurf, liest die anderen und spricht sich für den besten aus. Helios führt sie zusammen, macht bis zu drei Runden und zeigt dir Einwände, die offen geblieben sind.

```text
/debate gpt+claude Schreib ein einseitiges Konzept für einen Nachbarschaftsgarten.
```

## Geh weg vom Schreibtisch

Das Brain bleibt auf dem Mac. Dein Telefon erreicht es über dein eigenes Tailscale-Netz und meldet sich mit einem Passkey an. Die Mac-App bringt eine Menüleiste und einen schwebenden Orb mit, und `helios` im Terminal öffnet eine Sitzung im aktuellen Ordner.

<img src="assets/phones.webp" width="100%" alt="Helios auf drei Telefonen: Briefing, Command center und Wetter">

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

## In zwei Minuten umsehen

Damit öffnest du die App mit Beispieldaten. Du brauchst kein Konto, kein Brain und keine Schlüssel, nur macOS, Node.js 24 und Python 3.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

## Richtig loslegen

Starte das Brain, dann baue und öffne die Mac-App in einem zweiten Terminal. Die Befehle setzen `node@24` von Homebrew voraus.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

Deine Notizen liegen in `~/Helios/Vault`, sofern du `HELIOS_VAULT` nicht setzt. Das Brain startet nicht, wenn dieser Ordner in einem Git-Repository oder einem mit der Cloud synchronisierten Ordner liegt. Lokale Modelle, Sprache und verbundene Dienste sind optional und werden einzeln eingerichtet. Für Telefonzugriff, Backups und den Start bei der Anmeldung folge [`ops/README.md`](../../ops/README.md).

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

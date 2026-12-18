<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.webp"><img src="assets/hero.webp" width="100%" alt="L’orbe Helios tourne au-dessus d’une petite ville d’immeubles d’agents"></picture>

<h1 align="center">Votre propre hub d’IA, sur votre propre Mac</h1>

<p align="center"><a href="../../README.md">English</a> &nbsp; <a href="README.zh-CN.md">简体中文</a> &nbsp; <a href="README.ja.md">日本語</a> &nbsp; <a href="README.ko.md">한국어</a> &nbsp; <a href="README.es.md">Español</a> &nbsp; <b>Français</b> &nbsp; <a href="README.de.md">Deutsch</a></p>

Helios réunit vos discussions, agents de code, notes, agenda, e-mails et marchés derrière un seul Brain, installé sur votre Mac. Ouvrez-le dans l’app Mac, sur votre téléphone ou dans le terminal : vous reprenez la même conversation.

> La version de référence est le [README](../../README.md) en anglais. L’app et les documents ci-dessous sont en anglais pour le moment.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/overview-still.webp"><img src="assets/overview.webp" width="100%" alt="Command center : l’orbe parle pendant que les tâches, l’agenda et les marchés se mettent à jour"></picture>

<p align="center"><sub>Chaque écran de cette page vient de la vraie app, avec ses données d’exemple intégrées.</sub></p>

## Voyez votre journée avant qu’elle commence

Le matin, un briefing vous attend avec vos rendez-vous, les e-mails qui demandent une réponse, les personnes que vous vouliez appeler et ce que les agents ont fait pendant la nuit. Helios peut vous le lire. Sur la page météo, faites glisser la frise et le ciel passe à l’heure choisie.

<table>
<tr>
<td width="50%"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.webp"><img src="assets/weather.webp" width="100%" alt="La page météo : faire glisser la frise déplace le soleil, les nuages et la température"></picture></td>
<td width="50%"><img src="assets/briefing.webp" width="100%" alt="Le briefing du matin : la journée, les personnes à contacter et les e-mails à traiter"></td>
</tr>
</table>

## Regardez vos agents travailler

Chaque domaine de travail a son immeuble. Un étage bleu est un agent au travail, un étage orange vous attend. Confiez une tâche pour la nuit, puis lisez le rapport et regardez le correctif le matin. Consulter un correctif ne modifie pas votre code.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/city-still.webp"><img src="assets/city.webp" width="100%" alt="Agent city : cinq immeubles dont les étages éclairés montrent quels agents travaillent"></picture>

## Ouvrez un dossier et construisez

Une discussion de projet travaille dans un vrai dossier de code avec Claude, Codex, un modèle local et d’autres outils de code. Vous avez des points de reprise, la revue Git, un terminal et une file de messages. Avec les outils qui le permettent, vous pouvez aussi corriger le cap en cours de route.

<img src="assets/chat.webp" width="100%" alt="Une discussion de projet avec une modification de code et son résultat">

## Faites débattre les modèles

Tapez `/debate` dans une discussion et choisissez deux ou trois relecteurs. Chacun écrit un brouillon, lit ceux des autres et défend le meilleur. Helios les fusionne, mène jusqu’à trois tours et vous montre les objections restées sans réponse.

```text
/debate gpt+claude Rédige une page de présentation pour un jardin de quartier.
```

## Quittez votre bureau

Le Brain reste sur le Mac. Votre téléphone le rejoint par votre propre réseau Tailscale et s’identifie avec une passkey. L’app Mac ajoute une barre des menus et un orbe flottant, et `helios` dans un terminal ouvre une session dans le dossier courant.

<img src="assets/phones.webp" width="100%" alt="Helios sur trois téléphones : briefing, Command center et météo">

## Sachez ce qui quitte votre Mac

Helios vérifie chaque demande avec ces règles avant de l’exécuter.

<img src="assets/rules.fr.svg" width="100%" alt="Les notes privées restent sur les modèles locaux, l’e-mail est résumé sur le Mac, l’envoi demande votre passkey et les achats sont refusés.">

- **Les notes privées restent chez vous.** Les notes marquées comme locales, par exemple l’argent, la santé et les proches, ne sont lues que par les modèles de votre Mac.
- **C’est vous qui approuvez.** Il faut votre passkey ou une confirmation dans l’app Mac. L’accord vaut pour une action, une seule fois, et expire après 10 minutes.
- **L’argent est en lecture seule.** Les achats, virements et ordres de bourse sont refusés, même avec votre accord.
- **Rien n’écoute en public.** Le Brain n’utilise que `127.0.0.1`, et l’app Mac et le terminal passent par un socket que vous seul pouvez ouvrir.
- **Les secrets restent dans `.env`.** Git ignore ce fichier. Ne mettez pas d’identifiants dans les fichiers suivis, le coffre, les journaux ou les arguments de commande.

## Comment tout s’assemble

<img src="assets/flow.fr.svg" width="100%" alt="Le téléphone, l’app Mac et le terminal se connectent à un seul Brain, qui parle aux modèles, au coffre et aux services.">

| Dossier | Rôle |
| --- | --- |
| [`brain/`](../../brain) | Le Brain : discussions, modèles, connexion, permissions, coffre, connecteurs, tâches et sessions d’agents. Node 24 et TypeScript, sans compilation. |
| [`app/`](../../app) | L’interface pour ordinateur et téléphone, en JavaScript pur, assemblée en une seule page. |
| [`desktop/`](../../desktop) | L’app Electron pour macOS, avec la barre des menus, l’orbe flottant et le terminal de projet. |
| [`cli/`](../../cli) | Le client de terminal `helios`, construit avec Ink. |
| [`ops/`](../../ops) | Les scripts d’installation, de sauvegarde et launchd, que vous lancez vous-même. |

## Faites le tour en deux minutes

Ces commandes ouvrent l’app avec des données d’exemple. Ni compte, ni Brain, ni clés. Il vous faut macOS, Node.js 24 et Python 3.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

## Utilisez-le pour de vrai

Démarrez le Brain, puis construisez et ouvrez l’app Mac dans un second terminal. Les commandes s’appuient sur le `node@24` de Homebrew.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

Vos notes sont dans `~/Helios/Vault`, sauf si vous définissez `HELIOS_VAULT`. Le Brain refuse de démarrer si ce dossier se trouve dans un dépôt Git ou un dossier synchronisé dans le cloud. Les modèles locaux, la voix et les services connectés sont facultatifs et se configurent séparément. Pour l’accès depuis le téléphone, les sauvegardes et le lancement à l’ouverture de session, suivez [`ops/README.md`](../../ops/README.md).

## Vérifiez vos modifications

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check:fast
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run eval:ai
```

La vérification rapide couvre les types, l’assemblage de l’app, les tests du Brain et un test de base dans le navigateur. La vérification complète ajoute les outils Rust, la CLI, le navigateur, Electron, l’exploitation et la voix. Les tests utilisent des données temporaires, jamais votre coffre ni un vrai compte. Lisez [`AGENTS.md`](../../AGENTS.md) avant de contribuer.

## En savoir plus

- [`docs/guide.md`](../../docs/guide.md): L’usage quotidien : fichiers, files d’attente, raccourcis, Brains distants
- [`docs/cli.md`](../../docs/cli.md): Le client de terminal et ses permissions
- [`docs/desktop-companion.md`](../../docs/desktop-companion.md): L’orbe flottant, la dictée et le contexte d’écran
- [`desktop/README.md`](../../desktop/README.md): L’app Mac
- [`ops/README.md`](../../ops/README.md): Exploitation, sauvegarde et restauration
- [`app/DESIGN.md`](../../app/DESIGN.md): L’apparence et le comportement de l’interface
- [`app/DATA-CONTRACTS.md`](../../app/DATA-CONTRACTS.md): Les données que l’app attend du Brain
- [`AGENTS.md`](../../AGENTS.md): Le développement et les règles de sécurité

Helios est un projet personnel conçu pour un seul propriétaire. Ce n’est pas un service hébergé, et les étapes qui touchent aux services macOS, à l’accès aux dossiers, aux identifiants ou au réseau sont à lancer vous-même.

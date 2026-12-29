<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/hero-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.light.webp"><img src="assets/hero.webp" width="100%" alt="La ville Helios sur 24 heures : le soleil fait le tour de l’horloge de la table, la lumière balaie les immeubles, puis vient la nuit"></picture>

<h1 align="center">Votre propre hub d’IA, sur votre propre Mac</h1>

<p align="center">
<a href="../../README.md">English</a> &nbsp;
<a href="README.zh-CN.md">简体中文</a> &nbsp;
<a href="README.ja.md">日本語</a> &nbsp;
<a href="README.ko.md">한국어</a> &nbsp;
<a href="README.es.md">Español</a> &nbsp;
<b>Français</b> &nbsp;
<a href="README.de.md">Deutsch</a> &nbsp;
<a href="README.pt-BR.md">Português</a> &nbsp;
<a href="README.it.md">Italiano</a> &nbsp;
<a href="README.ru.md">Русский</a> &nbsp;
<a href="README.hi.md">हिन्दी</a> &nbsp;
<a href="README.ar.md">العربية</a> &nbsp;
<a href="README.tr.md">Türkçe</a> &nbsp;
<a href="README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
<a href="#do"><b>Ce qu’il fait</b></a> &nbsp;
<a href="#try"><b>Essayer</b></a> &nbsp;
<a href="#need"><b>Ce qu’il faut</b></a> &nbsp;
<a href="#works"><b>Compatible avec</b></a> &nbsp;
<a href="#privacy"><b>Confidentialité</b></a> &nbsp;
<a href="#questions"><b>Questions</b></a>
</p>

Helios réunit vos discussions, agents de code, notes, agenda, e-mails et marchés derrière un seul Brain, installé sur votre Mac. Ouvrez-le dans l’app Mac, sur votre téléphone ou dans le terminal : vous reprenez la même conversation. **[Essayez en deux minutes](#try)**

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/desk-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/desk-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/desk.dark.webp"><img src="assets/desk.light.webp" width="100%" alt="Un bureau avec un petit Mac qui affiche Helios sur un écran et un téléphone"></picture>

<p align="center"><sub>Le bureau est généré par IA. L’app à l’écran est réelle, avec des données d’exemple.</sub></p>

<a id="do"></a>

## Ce que vous pouvez déléguer

| Vous dites | Vous obtenez |
| --- | --- |
| « Quels e-mails attendent une réponse ? » | Les deux concernés, leurs expéditeurs et un créneau à proposer |
| « Trouve un moment pour ma sortie longue. » | Un créneau proposé dans l’agenda, avec la raison. Il est réservé quand vous l’approuvez |
| « Écris un message d’anniversaire à Marcus. » | Un brouillon nourri de vos notes sur Marcus. Vous décidez de l’envoi |
| « Répare cette nuit les tests qui échouent. » | Un rapport et un correctif à relire le matin |
| « Combien ai-je dépensé ce mois-ci ? » | La réponse d’un modèle sur votre Mac. Vos finances ne vont pas vers un modèle cloud |
| `/debate gpt+claude Relis ce plan.` | Une réponse débattue par les modèles, avec les objections restantes |

Voici un mardi avec Helios. Chaque image montre la vraie app avec ses données d’exemple, dans le thème clair ou sombre que vous utilisez sur GitHub.

> La version de référence est le [README](../../README.md) en anglais. L’app et les documents ci-dessous sont en anglais pour le moment.

<img src="assets/sun-0530.svg" width="100%" alt="05:30">

## Le briefing est prêt avant vous

Herald, l’un des agents, l’écrit à 5 h 30 : vos rendez-vous, les e-mails qui demandent une réponse, les personnes que vous vouliez appeler et ce que les autres agents ont fait pendant la nuit. Helios peut vous le lire.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/briefing.dark.webp"><img src="assets/briefing.light.webp" width="100%" alt="Le briefing du matin : la journée, quatre rendez-vous et trois personnes à contacter"></picture>

<img src="assets/sun-0910.svg" width="100%" alt="09:10">

## Confiez le code

Ouvrez un dossier et une discussion de projet y travaille avec Claude, Codex, un modèle local ou un autre outil de code. Vous avez des points de reprise, la revue Git, un terminal et une file de messages. Si l’outil le permet, vous pouvez corriger le cap en cours de route.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/chat.dark.webp"><img src="assets/chat.light.webp" width="100%" alt="Une discussion de projet : une demande, la modification du code et la suite"></picture>

### Ou restez dans le terminal

Lancez `helios` dans n’importe quel dossier et vous parlez au même Brain. Il demande avant de modifier un fichier ou de lancer une commande. Ajoutez `-p` pour l’utiliser dans un script.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/terminal-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/terminal-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/terminal.dark.webp"><img src="assets/terminal.light.webp" width="100%" alt="Le client terminal de Helios : il demande avant de modifier un fichier et de lancer les tests, puis explique ce qui a changé"></picture>

```sh
helios
git diff | helios -p "review this"
```

<img src="assets/sun-0952.svg" width="100%" alt="09:52">

## Demandez ce qui vous attend

Votre prochain rendez-vous est dans huit minutes et deux choses vous attendent : le Command center commence par là. Maintenez Ctrl et parlez, ou écrivez. Les tâches, l’agenda, les marchés et les proches entourent l’orbe.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/ask-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/ask-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/ask.dark.webp"><img src="assets/ask.light.webp" width="100%" alt="Le Command center : un clic approuve une installation, puis une question reçoit une réponse sur deux e-mails"></picture>

### Un seul oui suffit

Herald a trouvé la place des 19 miles de samedi, avant le marché. Ouvrez la proposition, lisez la raison et approuvez. D’ici là, rien ne touche à votre agenda.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/calendar-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/calendar-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/calendar.dark.webp"><img src="assets/calendar.light.webp" width="100%" alt="L’agenda : une sortie longue proposée est ouverte, expliquée et approuvée"></picture>

### Gardez le contact

L’anniversaire de Marcus est vendredi et vous ne vous êtes pas vus depuis cinq semaines. En un clic, vous avez un brouillon qui connaît sa préparation au semi-marathon.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/friend-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/friend-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/friend.dark.webp"><img src="assets/friend.light.webp" width="100%" alt="La vue d’ensemble : un clic rédige un message d’anniversaire pour un ami"></picture>

<img src="assets/sun-1330.svg" width="100%" alt="13:30">

## Faites débattre les modèles

Tapez `/debate` dans une discussion et choisissez deux ou trois relecteurs. Chacun écrit un brouillon, lit ceux des autres et défend le meilleur. Helios les fusionne et vous montre les objections restées sans réponse.

<img src="assets/debate.fr.svg" width="100%" alt="Trois modèles écrivent séparément, se critiquent pendant trois tours au plus et aboutissent à une seule réponse.">

```text
/debate gpt+claude+gemini Rédige une présentation de 30 secondes pour le forum emploi de cet après-midi.
```

<img src="assets/sun-1800.svg" width="100%" alt="18:00">

## Emportez-le

Il y a six miles tranquilles à l’agenda. Faites glisser la frise sous le ciel pour voir la météo, puis partez. Le Brain reste sur le Mac, et votre téléphone le rejoint par votre propre réseau Tailscale avec une passkey.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/weather-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/weather.dark.webp"><img src="assets/weather.light.webp" width="100%" alt="La page météo : faire glisser la frise déplace le soleil, la lune, les nuages et la température"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/phones.dark.webp"><img src="assets/phones.light.webp" width="100%" alt="Helios sur trois téléphones : le briefing, le Command center et la salle d’un agent"></picture>

<img src="assets/sun-2315.svg" width="100%" alt="23:15">

## Allez dormir, les agents sont de nuit

Chaque domaine de travail a son immeuble, et chaque étage son équipe. Bleu : un agent travaille. Orange : il vous attend. Confiez une tâche pour la nuit et lisez le rapport le matin. Regarder un correctif ne modifie jamais votre code.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/rooms-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/rooms-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/rooms.dark.webp"><img src="assets/rooms.light.webp" width="100%" alt="Dans Helios HQ : des agents marchent entre les bureaux sur trois étages, et l’un attend votre accord"></picture>

## Encore plus dans la même app

<table>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-markets.dark.webp"><img src="assets/more-markets.light.webp" width="100%" alt="Les marchés, avec graphiques en direct"></picture><br>Les marchés, avec graphiques en direct</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-team.dark.webp"><img src="assets/more-team.light.webp" width="100%" alt="Des canaux où les agents publient leur travail"></picture><br>Des canaux où les agents publient leur travail</td></tr>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-jobs.dark.webp"><img src="assets/more-jobs.light.webp" width="100%" alt="Toutes les tâches, en cours ou en attente"></picture><br>Toutes les tâches, en cours ou en attente</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-work.dark.webp"><img src="assets/more-work.light.webp" width="100%" alt="Candidatures et échéances"></picture><br>Candidatures et échéances</td></tr>
</table>

<a id="privacy"></a>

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

<a id="try"></a>

## Faites le tour en deux minutes

Ces commandes ouvrent l’app avec des données d’exemple. Ni compte, ni Brain, ni clés. Il vous faut macOS, Node.js 24 et Python 3.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

Une fois l’app ouverte, appuyez sur `⌘K` pour chercher, ouvrez **Agents** pour visiter la ville et changez l’apparence dans **Settings**.

## Utilisez-le pour de vrai

Démarrez le Brain, puis construisez et ouvrez l’app Mac dans un second terminal. Les commandes s’appuient sur le `node@24` de Homebrew.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

Pour obtenir la commande `helios`, lancez ceci dans le dossier cloné. `~/.local/bin` doit figurer dans votre `PATH`.

```sh
mkdir -p ~/.local/bin
ln -sfn "$PWD/cli/bin/helios" ~/.local/bin/helios
```

Vos notes sont dans `~/Helios/Vault`, sauf si vous définissez `HELIOS_VAULT`. Le Brain refuse de démarrer si ce dossier se trouve dans un dépôt Git ou un dossier synchronisé dans le cloud. Les modèles locaux, la voix et les services connectés sont facultatifs et se configurent séparément. Pour l’accès depuis le téléphone, les sauvegardes et le lancement à l’ouverture de session, suivez [`ops/README.md`](../../ops/README.md).

<a id="need"></a>

## N’ajoutez que le nécessaire

Inutile de tout configurer d’un coup. Sauf mention contraire, chaque ligne fonctionne sans les suivantes.

| Vous ajoutez | Vous obtenez |
| --- | --- |
| Rien | Toute l’app avec des données d’exemple |
| La commande `claude` ou `codex`, connectée | Le chat, les chats de projet, `/debate` et le client terminal |
| `llama-server` et un modèle local | Les notes privées, le briefing du matin, les résumés d’e-mails et des réponses hors ligne |
| Un compte Google | Votre agenda et vos documents. L’e-mail demande aussi le modèle local |
| Tailscale | Helios sur votre téléphone, avec clé d’accès et alertes |
| Whisper et Kokoro, ou Voicebox | La dictée et les réponses vocales, traitées sur votre Mac |

<a id="works"></a>

## Compatible avec vos outils

| Pour | Compatible avec |
| --- | --- |
| Chat | Claude, Codex, Antigravity, Groq, Gemini, OpenRouter, llama.cpp |
| Code | Claude, Codex, Cursor, OpenCode, Hermes, Antigravity |
| Revue de code | GitHub, GitLab, Bitbucket |
| Quotidien | Google Calendar, Gmail, Google Drive, Apple Contacts, Apple Notes, Apple Reminders, Todoist, iMessage |
| Santé | Apple Health, Strava, Garmin |
| Argent et projets | Plaid, GitHub, LinkedIn, YouTube Analytics, Etsy |
| Voix | Whisper, Kokoro, Voicebox |

Les services connectés sont en lecture seule, sauf Google Agenda et Gmail. Helios y écrit quand vous modifiez ou approuvez quelque chose.

<a id="questions"></a>

## Questions

<details>
<summary><b>Est-ce payant ?</b></summary>

Helios n’a pas d’abonnement. Il utilise vos forfaits Claude et ChatGPT existants par leurs outils en ligne de commande, des modèles sur votre Mac ou les offres gratuites de Groq, Gemini et OpenRouter. Il ne demande jamais de clé d’API Anthropic ou OpenAI.

</details>

<details>
<summary><b>Quel Mac me faut-il ?</b></summary>

Avec des modèles cloud, un Mac qui fait tourner macOS et Node.js 24. Un modèle local demande une mémoire à la mesure de sa taille : celui par défaut pèse 111 Go à télécharger, et vous pouvez choisir dans l’app un modèle GGUF plus petit sur Hugging Face.

</details>

<details>
<summary><b>Que se passe-t-il à la limite de mon forfait ?</b></summary>

En mode **Auto**, Helios passe à votre modèle local, ou à un fournisseur gratuit si aucun n’est chargé. Si vous avez choisi Claude ou Codex, il attend la réinitialisation de la limite.

</details>

<details>
<summary><b>Fonctionne-t-il hors ligne ?</b></summary>

Oui, avec un modèle local chargé. Le chat, les notes et la recherche continuent, et les services se mettent à jour au retour de la connexion.

</details>

<details>
<summary><b>Un agent peut-il modifier mes fichiers sans demander ?</b></summary>

Les projets démarrent dans un mode qui demande avant toute modification ou commande, et vous pouvez le changer pour chacun. Dans un dossier autorisé avec `ops/grant-folder.sh`, Cursor, OpenCode, Hermes et Antigravity travaillent sans demander.

</details>

<details>
<summary><b>Fonctionne-t-il sous Windows ou Linux ?</b></summary>

Non. Le Brain dépend du bac à sable de macOS. Vous pouvez tout de même ouvrir Helios dans le navigateur d’un autre appareil de votre réseau Tailscale.

</details>

<details>
<summary><b>Le Brain ne démarre pas. Que vérifier ?</b></summary>

Vérifiez que `node --version` affiche 24 et que votre coffre n’est ni dans un dépôt Git ni dans un dossier synchronisé. La raison s’affiche dans le terminal. Une fois lancé, `curl -s 127.0.0.1:4100/api/health` répond.

</details>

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

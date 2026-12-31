<!-- Translations live in docs/readme/README.<lang>.md: change them with this file. Diagram text is in docs/readme/diagrams.py. -->

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/readme/assets/hero-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/assets/hero-still.light.webp"><img src="docs/readme/assets/hero.webp" width="100%" alt="The Helios city over 24 hours: the sun travels around the table’s clock, daylight sweeps across the buildings and night follows"></picture>

<h1 align="center">Your own AI hub, running on your own Mac</h1>

<p align="center">
<b>English</b> &nbsp;
<a href="docs/readme/README.zh-CN.md">简体中文</a> &nbsp;
<a href="docs/readme/README.ja.md">日本語</a> &nbsp;
<a href="docs/readme/README.ko.md">한국어</a> &nbsp;
<a href="docs/readme/README.es.md">Español</a> &nbsp;
<a href="docs/readme/README.fr.md">Français</a> &nbsp;
<a href="docs/readme/README.de.md">Deutsch</a> &nbsp;
<a href="docs/readme/README.pt-BR.md">Português</a> &nbsp;
<a href="docs/readme/README.it.md">Italiano</a> &nbsp;
<a href="docs/readme/README.ru.md">Русский</a> &nbsp;
<a href="docs/readme/README.hi.md">हिन्दी</a> &nbsp;
<a href="docs/readme/README.ar.md">العربية</a> &nbsp;
<a href="docs/readme/README.tr.md">Türkçe</a> &nbsp;
<a href="docs/readme/README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
<a href="#do"><b>What it does</b></a> &nbsp;
<a href="#try"><b>Try it</b></a> &nbsp;
<a href="#need"><b>What you need</b></a> &nbsp;
<a href="#works"><b>Works with</b></a> &nbsp;
<a href="#privacy"><b>Privacy</b></a> &nbsp;
<a href="#questions"><b>Questions</b></a>
</p>

Helios puts your chats, coding agents, notes, calendar, email and markets behind one brain that lives on your Mac. Open it in the Mac app, on your phone or in the terminal and you pick up the same conversation. **[Try it in two minutes](#try)**

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/readme/assets/desk-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/assets/desk-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/desk.dark.webp"><img src="docs/readme/assets/desk.light.webp" width="100%" alt="A desk with a small Mac running Helios on a monitor and a phone"></picture>

<p align="center"><sub>The desk is AI-generated. The app on its screens is real, with sample data.</sub></p>

<a id="do"></a>

## What you can hand over

| You say | What you get |
| --- | --- |
| “Which emails need a reply?” | The two that do, who sent them and a time to offer |
| “Find room for my long run.” | A proposed time on your calendar and the reason for it. It’s booked when you approve |
| “Draft a birthday text to Marcus.” | A draft that uses what your notes say about Marcus. You decide if it’s sent |
| “Fix the failing tests tonight.” | A report and a patch to review in the morning |
| “How much did I spend this month?” | An answer from a model on your Mac. Your finances don’t go to a cloud model |
| `/debate gpt+claude Review this plan.` | One answer the models argued over, with any objections left |

Here is one Tuesday in Helios. Every picture is the real app running on its sample data, in the light or dark theme you use on GitHub.

<img src="docs/readme/assets/sun-0530.svg" width="100%" alt="05:30">

## The briefing is ready before you are

Herald, one of the agents, writes it at 5:30: your events, the email that needs a reply, the people you keep meaning to call and what the other agents did overnight. Ask Helios to read it to you.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/briefing.dark.webp"><img src="docs/readme/assets/briefing.light.webp" width="100%" alt="The morning briefing: a day timeline, four events and three people to reach"></picture>

<img src="docs/readme/assets/sun-0910.svg" width="100%" alt="09:10">

## Hand over the code

Open a folder and a project chat works inside it with Claude, Codex, a local model or another coding tool. You get checkpoints, Git review, a terminal and queued follow-ups. Where the tool supports it, you can steer a turn while it runs.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/chat.dark.webp"><img src="docs/readme/assets/chat.light.webp" width="100%" alt="A project chat: a request, the code change it caused and what happens next"></picture>

### Or stay in the terminal

Run `helios` in any folder and you’re talking to the same brain. It asks before it edits a file or runs a command. Add `-p` to use it in a script.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/readme/assets/terminal-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/assets/terminal-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/terminal.dark.webp"><img src="docs/readme/assets/terminal.light.webp" width="100%" alt="The Helios terminal client: it asks before editing a file and running the tests, then says what changed"></picture>

```sh
helios
git diff | helios -p "review this"
```

<img src="docs/readme/assets/sun-0952.svg" width="100%" alt="09:52">

## Ask what needs you

Your next event is in eight minutes and two things are waiting on you, so the Command center says that first. Hold Ctrl and talk, or type. Jobs, calendar, markets and people sit around the orb.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/readme/assets/ask-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/assets/ask-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/ask.dark.webp"><img src="docs/readme/assets/ask.light.webp" width="100%" alt="The Command center: one click approves an install, then a typed question gets an answer about two emails"></picture>

### Say yes once

Herald found room for Saturday’s 19 miles before the farmers market. Open the proposal, read the reason and approve it. Until you do, nothing touches your calendar.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/readme/assets/calendar-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/assets/calendar-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/calendar.dark.webp"><img src="docs/readme/assets/calendar.light.webp" width="100%" alt="The calendar: a proposed long run is opened, explained and approved"></picture>

### Keep up with people

Marcus’s birthday is Friday and it’s been five weeks. One click gets you a draft that knows about the half marathon training.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/readme/assets/friend-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/assets/friend-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/friend.dark.webp"><img src="docs/readme/assets/friend.light.webp" width="100%" alt="The overview: one click drafts a birthday text to a friend"></picture>

<img src="docs/readme/assets/sun-1330.svg" width="100%" alt="13:30">

## Make the models argue

Type `/debate` in a chat and pick two or three reviewers. Each writes a draft, reads the others and argues for the strongest one. Helios merges them and shows you any objection that was never settled.

<img src="docs/readme/assets/debate.en.svg" width="100%" alt="Three models draft separately, critique each other for up to three rounds and end with one answer.">

```text
/debate gpt+claude+gemini Draft a 30-second pitch for this afternoon’s career fair.
```

<img src="docs/readme/assets/sun-1800.svg" width="100%" alt="18:00">

## Take it with you

There’s an easy six miles on the calendar. Drag the timeline under the sky to check the weather for it, then go. The brain stays on the Mac, and your phone reaches it over your own Tailscale network with a passkey.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/readme/assets/weather-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/assets/weather-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/weather.dark.webp"><img src="docs/readme/assets/weather.light.webp" width="100%" alt="The weather page: dragging the timeline moves the sun, moon, clouds and temperature"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/phones.dark.webp"><img src="docs/readme/assets/phones.light.webp" width="100%" alt="Helios on three phones: the briefing, the Command center and an agent’s room"></picture>

<img src="docs/readme/assets/sun-2315.svg" width="100%" alt="23:15">

## Go to bed, the agents have the night shift

Every area of work has a building, and every floor has a team. Blue means an agent is working and orange means it’s waiting for you. Hand over a task for the night and read the report in the morning. Looking at a patch never changes your code.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/readme/assets/rooms-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/assets/rooms-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/rooms.dark.webp"><img src="docs/readme/assets/rooms.light.webp" width="100%" alt="Inside Helios HQ: agents walk between desks on three floors, and one is waiting for approval"></picture>

## More in the same app

<table>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/more-markets.dark.webp"><img src="docs/readme/assets/more-markets.light.webp" width="100%" alt="Markets, with live charts"></picture><br>Markets, with live charts</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/more-team.dark.webp"><img src="docs/readme/assets/more-team.light.webp" width="100%" alt="Channels where agents post their work"></picture><br>Channels where agents post their work</td></tr>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/more-jobs.dark.webp"><img src="docs/readme/assets/more-jobs.light.webp" width="100%" alt="Every job, running or waiting"></picture><br>Every job, running or waiting</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/assets/more-work.dark.webp"><img src="docs/readme/assets/more-work.light.webp" width="100%" alt="Applications and deadlines"></picture><br>Applications and deadlines</td></tr>
</table>

<a id="privacy"></a>

## Know what leaves your Mac

Helios checks every request against these rules before it runs.

<img src="docs/readme/assets/rules.en.svg" width="100%" alt="Private notes stay on local models, email is summarized locally, sending asks for a passkey, and purchases are refused.">

- **Private notes stay local.** Notes marked local, such as money, health and people, are only read by models on your Mac.
- **Approvals are yours.** They need your passkey or a confirmation in the Mac app, cover one action, work once and expire after 10 minutes.
- **Money is read-only.** Purchases, transfers and trades are refused, even with approval.
- **Nothing listens publicly.** The brain binds to `127.0.0.1`, and the Mac app and terminal use a socket only you can open.
- **Secrets stay in `.env`.** Git ignores that file. Keep credentials out of tracked files, the vault, logs and command arguments.

## How it fits together

<img src="docs/readme/assets/flow.en.svg" width="100%" alt="The phone, Mac app and terminal connect to one brain, which talks to models, the vault and services.">

| Folder | What it is |
| --- | --- |
| [`brain/`](brain) | The brain: chat, models, sign-in, permissions, vault, connectors, jobs and agent sessions. Node 24 and TypeScript, no build step. |
| [`app/`](app) | The interface for desktop and phone, in plain JavaScript, assembled into one page. |
| [`desktop/`](desktop) | The Electron app for macOS, with the menu bar, floating orb and project terminal. |
| [`cli/`](cli) | The `helios` terminal client, built with Ink. |
| [`ops/`](ops) | Setup, backup and launchd scripts that you run yourself. |

<a id="try"></a>

## Look around in two minutes

This opens the app on sample data. It needs no account, no brain and no keys. You need macOS, Node.js 24 and Python 3.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

Once it’s open, press `⌘K` to search, open **Agents** to visit the city and change the look in **Settings**.

## Run it for real

Start the brain, then build and open the Mac app in a second terminal. The commands expect Homebrew’s `node@24`.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

To get the `helios` command, run this in the cloned folder. `~/.local/bin` has to be on your `PATH`.

```sh
mkdir -p ~/.local/bin
ln -sfn "$PWD/cli/bin/helios" ~/.local/bin/helios
```

Your notes live in `~/Helios/Vault` unless you set `HELIOS_VAULT`. The brain won’t start if that folder is inside a Git repository or a cloud-synced folder. Local models, speech and connected services are optional, and each needs its own setup. For phone access, backups and starting at login, follow [`ops/README.md`](ops/README.md).

<a id="need"></a>

## Add only what you need

You don’t have to set everything up at once. Each row works without the ones below it, unless it says otherwise.

| You add | You get |
| --- | --- |
| Nothing | The whole app on sample data |
| The `claude` or `codex` command, signed in | Chat, project chats, `/debate` and the terminal client |
| `llama-server` and a local model | Private notes, the morning briefing, email summaries and answers when you’re offline |
| An existing oMLX server | On-device chat and project windows with shareable context |
| A Google sign-in | Your calendar and documents. Email also needs a llama.cpp model |
| Tailscale | Helios on your phone, with a passkey and alerts |
| Whisper and Kokoro, or Voicebox | Dictation and spoken replies, processed on your Mac |

<a id="works"></a>

## Works with what you already use

| For | Works with |
| --- | --- |
| Chat | Claude, Codex, Antigravity, Groq, Gemini, OpenRouter, llama.cpp, oMLX |
| Code | Claude, Codex, Cursor, OpenCode, Hermes, Antigravity |
| Code review | GitHub, GitLab, Bitbucket |
| Every day | Google Calendar, Gmail, Google Drive, Apple Contacts, Apple Notes, Apple Reminders, Todoist, iMessage |
| Health | Apple Health, Strava, Garmin |
| Money and projects | Plaid, GitHub, LinkedIn, YouTube Analytics, Etsy |
| Voice | Whisper, Kokoro, Voicebox |

The connected services are read-only, except Google Calendar and Gmail. Helios writes to those when you edit or approve something.

<a id="questions"></a>

## Questions

<details>
<summary><b>Do I have to pay for it?</b></summary>

Helios has no subscription of its own. It uses the Claude and ChatGPT plans you already have through their own command-line tools, models on your Mac, or free tiers from Groq, Gemini and OpenRouter. It never asks for an Anthropic or OpenAI API key.

</details>

<details>
<summary><b>What kind of Mac do I need?</b></summary>

With cloud models, one that runs macOS and Node.js 24. Local model memory depends on the weights and context size. The default GGUF is a 111 GB download, and you can pick a smaller GGUF or connect an existing oMLX server from the app. See [local model setup](ops/README.md#models-from-chat).

</details>

<details>
<summary><b>What happens when I reach a plan limit?</b></summary>

On **Auto**, Helios moves to your local model, or to a free provider if no local model is loaded. If you picked Claude or Codex yourself, it waits for the limit to reset.

</details>

<details>
<summary><b>Does it work offline?</b></summary>

Yes, once a local model is loaded. Chat, notes and search keep working, and services catch up when you’re back online.

</details>

<details>
<summary><b>Can an agent change my files without asking?</b></summary>

Projects start in a mode that asks before edits and commands, and you can change it for each project. In a folder you grant with `ops/grant-folder.sh`, Cursor, OpenCode, Hermes and Antigravity work without asking.

</details>

<details>
<summary><b>Does it run on Windows or Linux?</b></summary>

No. The brain relies on the macOS sandbox. You can still open Helios in a browser on another device in your Tailscale network.

</details>

<details>
<summary><b>The brain won’t start. What should I check?</b></summary>

Check that `node --version` says 24, and that your vault isn’t inside a Git repository or a synced folder. The reason is printed in the terminal. Once it’s running, `curl -s 127.0.0.1:4100/api/health` answers.

</details>

## Check your changes

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check:fast
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run eval:ai
```

The fast check covers types, the app build, the brain’s tests and a browser smoke test. The full check adds the Rust tools, CLI, browser, Electron, operations and voice suites. Tests use temporary data, never your vault or a live account. Read [`AGENTS.md`](AGENTS.md) before you contribute.

## Read more

- [`docs/guide.md`](docs/guide.md): Using Helios day to day: uploads, queues, shortcuts, remote Brains
- [`docs/cli.md`](docs/cli.md): The terminal client and its permission rules
- [`docs/desktop-companion.md`](docs/desktop-companion.md): The floating orb, dictation and screen context
- [`desktop/README.md`](desktop/README.md): The Mac app
- [`ops/README.md`](ops/README.md): Running, backing up and restoring
- [`app/DESIGN.md`](app/DESIGN.md): How the interface should look and behave
- [`app/DATA-CONTRACTS.md`](app/DATA-CONTRACTS.md): The data the app expects from the brain
- [`AGENTS.md`](AGENTS.md): Development workflow and security rules

Helios is a personal project built for one owner. It isn’t a hosted service, and steps that touch macOS services, folder access, credentials or the network are left for you to run.

<!-- Translations live in docs/readme/README.<lang>.md. Change them with this file. Diagram text is in docs/readme/diagrams.py. -->

<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/assets/hero-still.webp"><img src="docs/readme/assets/hero.webp" width="100%" alt="The Helios orb turning above a small city of agent buildings"></picture>

<h1 align="center">Your own AI hub, running on your own Mac</h1>

<p align="center"><b>English</b> &nbsp; <a href="docs/readme/README.zh-CN.md">简体中文</a> &nbsp; <a href="docs/readme/README.ja.md">日本語</a> &nbsp; <a href="docs/readme/README.ko.md">한국어</a> &nbsp; <a href="docs/readme/README.es.md">Español</a> &nbsp; <a href="docs/readme/README.fr.md">Français</a> &nbsp; <a href="docs/readme/README.de.md">Deutsch</a></p>

Helios puts your chats, coding agents, notes, calendar, email and markets behind one brain that lives on your Mac. Open it in the Mac app, on your phone or in the terminal and you pick up the same conversation.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/assets/overview-still.webp"><img src="docs/readme/assets/overview.webp" width="100%" alt="The Command center: the orb speaks while jobs, calendar and markets update around it"></picture>

<p align="center"><sub>Every screen on this page is the real app, running on its built-in sample data.</sub></p>

## See your day before it starts

A briefing is waiting in the morning with your events, the email that needs a reply, the people you have been meaning to call and what the agents did overnight. Ask Helios to read it to you. On the weather page, drag the timeline and the sky moves to that hour.

<table>
<tr>
<td width="50%"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/assets/weather-still.webp"><img src="docs/readme/assets/weather.webp" width="100%" alt="The weather page: dragging the timeline moves the sun, clouds and temperature"></picture></td>
<td width="50%"><img src="docs/readme/assets/briefing.webp" width="100%" alt="The morning briefing: a day timeline, people to reach and email to act on"></td>
</tr>
</table>

## Watch your agents work

Each area of work gets a building. A blue floor is an agent at work and an orange one is waiting for you. Hand over a task for the night, then read the report and look at any patch in the morning. Viewing a patch leaves your checkout unchanged.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/assets/city-still.webp"><img src="docs/readme/assets/city.webp" width="100%" alt="Agent city: five buildings with lit floors that show which agents are working"></picture>

## Open a folder and start building

A project chat works in a real code folder with Claude, Codex, a local model and other coding tools. You get checkpoints, Git review, a terminal and queued follow-ups. With tools that support it, you can also steer a turn while it runs.

<img src="docs/readme/assets/chat.webp" width="100%" alt="A project chat with a code change and its result">

## Make the models argue

Type `/debate` in a chat and pick two or three reviewers. Each writes a draft, reads the others and argues for the strongest one. Helios merges them, runs up to three rounds, and shows you any objection that was never settled.

```text
/debate gpt+claude Draft a one-page project brief for a neighborhood garden.
```

## Leave the desk

The brain stays on the Mac. Your phone reaches it over your own Tailscale network and signs in with a passkey. The Mac app adds a menu bar and a floating orb, and `helios` in a terminal opens a session in the folder you are in.

<img src="docs/readme/assets/phones.webp" width="100%" alt="Helios on three phones: briefing, Command center and weather">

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

## Look around in two minutes

This opens the app on sample data. It needs no account, no brain and no keys. You need macOS, Node.js 24 and Python 3.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

## Run it for real

Start the brain, then build and open the Mac app in a second terminal. The commands expect Homebrew’s `node@24`.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

Your notes live in `~/Helios/Vault` unless you set `HELIOS_VAULT`. The brain won’t start if that folder is inside a Git repository or a cloud-synced folder. Local models, speech and connected services are optional, and each needs its own setup. For phone access, backups and starting at login, follow [`ops/README.md`](ops/README.md).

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

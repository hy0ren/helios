# Helios

Helios is a local-first personal AI hub for macOS. It combines a Node.js brain service with a browser-based app, a native Electron desktop app, and a terminal client. Each client connects to the same brain and its shared conversations, projects, local knowledge, integrations, and permission system.

The project is designed for one owner and a locally managed environment. The brain listens on loopback for passkey-authenticated phone/browser access and exposes a private Unix socket to the desktop and CLI. It is not a hosted multi-user service.

## What it does

- **Chat and voice:** stream conversations, save and resume chats, use local dictation, and route sensitive turns to local models. In the Chats workspace, a saved chat can keep its Claude, Codex, or Antigravity model and intelligence level across devices connected to the same Brain. Use **Copy prompt link** in the Chats command palette to open draft text on another device for review.
- **Projects and agents:** choose **Projects → Open code folder** to start a project chat. Select a Git checkout from `Documents/GitHub` on the Brain Mac or enter an absolute path on that Mac. In the local desktop app, use **Browse folder** or drop a folder from Finder onto the Chats sidebar. Organize work by project with guided coding sessions, isolated project windows, dispatcher sessions, checkpoints, and Git review tools. Attach up to four images to a turn in a cloud-level Claude or Codex project chat. Pasting 32 KiB or more adds a **Pasted text** attachment to the draft. Use **⌘⇧V** or **Ctrl+Shift+V** to paste inline. When a model needs a new provider session, Helios carries forward the original request and recent work within a history budget. Type `@` and part of a project chat’s title or drag it from the Chats sidebar to reference it in a managed project chat. Select the reference to open the source. Helios can read the referenced chat on demand during that turn, subject to its privacy level. Type `#` in a project draft to find a GitHub pull request by number or title and insert its link. Use `/clear` or **New agent session** to start fresh in the same project chat with the earlier transcript still visible.
- **Personal knowledge:** search and work with a Markdown vault, collections, briefings, routines, people, and project notes.
- **Connected services:** use configured calendar, email, contacts, health, weather, markets, GitHub, YouTube, and other connectors through the brain.
- **Daily workflows:** manage tasks and scheduled jobs, review events, and receive local notifications where configured. Paired devices with Web Push enabled can open a project chat from approval, completion, and failure alerts.
- **Multiple clients:** use the same brain from the web app, Mac desktop app and companion, or `helios` terminal CLI.

## Review a request with several models

In a regular chat, type `/debate` and press Enter. Search for two or three reviewers, including different models from the same provider. Choose **Use reviewers**, then write your request. You can also type the command directly. The selection applies to that message. For example, try any of these requests.

```
/debate gpt+claude Draft a one-page project brief for a neighborhood garden.
/debate gpt+gemini+claude --slides Create five slides explaining the plan.
/debate local+coder Compare these two implementation options.
```

The picker uses the chat model catalogs and loaded local models. It inserts exact IDs such as `gpt:gpt-5.5+gpt:gpt-5.4`. A bare provider name uses the current chat or configured default. The local pair needs both models loaded. Cloud reviewers cannot join a private turn. All selected reviewers receive the request, permitted chat context and one another’s drafts and feedback.

The reviewers draft concurrently, then each compares all drafts and argues for the strongest answer. A rotating editor combines the drafts and critiques. Everyone sees the critiques, checks the same candidate and reviews earlier objections on the next pass. Expand **View debate** in the live reply to read the critiques and votes. The saved chat keeps the result and any outstanding objections. Helios stops when all approve or after three rounds, showing unresolved objections if necessary. This uses up to 13 model calls for a pair or 18 for three reviewers, plus normal chat preparation. Agreement cannot guarantee accuracy.

Use **Download DOCX** or **Download PDF** under the response for a plain-text document. With `--slides`, Helios creates a private Google Slides presentation only after unanimous approval on a cloud-safe turn. Enable the Slides API for the connected Google project and reconnect Google in Connectors to grant `drive.file` access. If export fails, the slide text remains in chat.

In a project chat, type `@` and a saved project’s folder name to insert its path. **Link folder** also accepts a checkout on the Brain Mac, and the Mac app accepts folder drops from Finder. In a managed project chat, pick, drop, or paste files into the composer to add an attachment to the draft. Supported text attaches as an excerpt and supported images attach inline. Other files upload to the project chat, where you can preview or download them from the attachment. If the connection drops while your project chat is open, the browser keeps pending uploads locally and retries as the connection returns. You can send the draft once the uploads finish, or remove a pending attachment to send sooner. The active chat’s file permissions apply to path references.

Use **+ → Project uploads** to store or download up to twenty files of 10 MiB each. Select **Preview** to inspect supported images, media, and text, browse ZIP folders, or view PDF pages on a macOS Brain. The Mac app build compiles the PDF page renderer when developer tools are installed. On a separate Brain Mac, run `npm run build:pdf-preview` to enable page navigation. The built-in preview shows the first page when the helper is absent. ZIP previews list filenames and sizes without extracting files. Select **Add to draft** to include a file in the next message. In a managed macOS project chat, Helios makes temporary copies of up to four selected uploads available to the permission-checked project shell for that turn.

Features depend on local configuration and connected services. Credentials and personal data are not included in the repository.

## Architecture

| Component | Location | Role |
| --- | --- | --- |
| Brain service | `brain/` | Node 24 service for chat, models, auth, permissions, vault access, integrations, jobs, and agent sessions. |
| Web app | `app/` | Vanilla JavaScript interface assembled into a single-page app for desktop and mobile browsers. |
| Desktop app | `desktop/` | Electron app for macOS, including the native menu bar, companion orb, and local project terminal. |
| CLI | `cli/` | Ink-based `helios` command-line client using the brain's owner-only socket. |
| Operations | `ops/` | Operator-run scripts and launchd templates for local setup, backup, and selected services. |

The TCP API binds to `127.0.0.1:4100` and requires a passkey session for protected routes. The desktop and CLI reach the local Brain through an owner-only Unix socket. The operator can configure private HTTPS access through Tailscale.

**Stop** interrupts the current project turn and pauses its queued follow-ups. Edit or remove them while they are paused. Choose **Send next** or press **⌘⇧Enter** (**Ctrl+Shift+Enter** on other platforms) to run just the first paused message. Choose **Resume queued messages**, run `/resume queue` in the CLI, or send a new message to start the queue in order. Queued text also waits for you after a Brain restart.

In **Settings → Keyboard**, choose whether project follow-ups queue or steer by default on this device. When the current turn supports steering, the composer shows the other action. Drafts that need their own turn, such as uploads or slash commands, keep using Send.

In an empty project composer, press **↑** to recall a sent prompt, including its stored project uploads. Press **↓** to move forward through history or return to an empty draft.

Use **Tab** and **Shift+Tab** to indent and outdent Markdown list items and fenced code in a project draft. Press **Escape**, then **Tab** to leave the composer.

After Helios has loaded successfully on your phone, opening it while the Brain is unreachable shows a reconnect screen. It keeps the original page address and reopens it when the Brain answers. Helios checks your session again before showing the workspace.

In the desktop app, choose **File → Remote Brains** to open another Brain’s project workspace. The same picker is available on the startup screen while the local Brain is offline. Enter a tailnet HTTPS address or a pairing link from that Brain. Each remote window uses its own passkey session, and **Open in browser** uses the system browser.

In a remote project chat, open **Terminal** and choose **Start shell**. A fresh passkey confirmation starts a shell on that Brain inside the project sandbox. Network access, the running Helios installation, and private Brain data are outside that sandbox. Closing the dock stops its shells, and losing the connection for 30 seconds releases them automatically.

To preview a Node HTTP development server in a **Remote Brains** window, check **Enable preview** before starting the shell. Run the server from the checkout, then choose it under **Servers**. The shell connects to a private local socket owned by the Brain, and Electron displays the page and its HTTP assets in an isolated pane. A visible preview reloads its current page after source changes in the checkout. You can also use **Reload**.

## Security and data boundaries

Helios is built around local ownership and explicit boundaries:

- Sensitive vault content is restricted to local models; cloud models receive only the context allowed by the sensitivity policy.
- Approval-gated actions require a fresh passkey step-up or a native desktop confirmation. Approvals are scoped, single-use, and time-limited.
- Financial data is read-only. Purchases, transfers, and trading actions are denied.
- Secrets are kept in the ignored root `.env` file and read by the brain's secret module when needed. Never commit `.env` or place credentials in tracked files, the vault, logs, or command arguments.
- Vault access is confined to the configured vault, with resolved paths and atomic writes. The brain refuses unsafe vault locations.
- Project harnesses and background agents follow separate folder grants, model-sensitivity, and permission rules.

Review `AGENTS.md` before contributing; it documents the project's security invariants and development boundaries.

## Requirements

- macOS for the native desktop app and operator setup scripts
- Node.js 24 (the repository scripts assume `/opt/homebrew/opt/node@24/bin` on macOS)
- Python 3 for assembling the web app
- Optional local model runtimes, speech services, and connected-service credentials for the features that use them

## Development

Install dependencies, then start the brain from the repository root:

```sh
npm install
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

Build the browser app:

```sh
python3 app/assemble.py --out app/dist/index.html
bash app/check.sh app/dist/index.html '#/command/overview?mock=1'
```

Build and open the local Mac app:

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

The CLI can be run from the repository with `npm run cli -- --help`. A user-level `helios` command is installed only through the operator's setup process.

## Tests

Run the brain unit tests with:

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test
```

The repository also includes focused browser, desktop, CLI, connector, and operations suites. Their commands and local-service requirements are documented in `AGENTS.md` and the component docs, including [`desktop/README.md`](desktop/README.md), [`docs/cli.md`](docs/cli.md), and [`ops/README.md`](ops/README.md). Tests should use temporary data and sockets, never a personal vault or live account.

## Documentation

- [`AGENTS.md`](AGENTS.md) — development workflow, architecture boundaries, and security invariants
- [`app/DESIGN.md`](app/DESIGN.md) — interface design direction
- [`app/DATA-CONTRACTS.md`](app/DATA-CONTRACTS.md) — web app data contracts
- [`docs/desktop-companion.md`](docs/desktop-companion.md) — companion, dictation, and screen context
- [`docs/cli.md`](docs/cli.md) — CLI use and permissions
- [`ops/README.md`](ops/README.md) — operator scripts and setup notes

Helios is a personal project. Setup steps that affect macOS services, folder grants, credentials, or network access are intentionally left to the operator; see the relevant documentation before enabling them.

# Using Helios

The day-to-day details, for someone who already has Helios running. Start with the [README](../README.md) if you don't.

## At a glance

- **Chat and voice:** stream conversations, save and resume chats, use local dictation, and route sensitive turns to local models. In the Chats workspace, a saved chat can keep its Claude, Codex, or Antigravity model and intelligence level across devices connected to the same Brain. Use **Copy prompt link** in the Chats command palette to open draft text on another device for review.
- **Projects and agents:** choose **Projects → Open code folder** to start a project chat. Select a Git checkout from `Documents/GitHub` on the Brain Mac or enter an absolute path on that Mac. In the local desktop app, use **Browse folder** or drop a folder from Finder onto the Chats sidebar. Organize work by project with guided coding sessions, isolated project windows, dispatcher sessions, checkpoints, and Git review tools. Attach up to four images to a turn in a cloud-level Claude or Codex project chat. Pasting 32 KiB or more adds a **Pasted text** attachment to the draft. Use **⌘⇧V** or **Ctrl+Shift+V** to paste inline. When a model needs a new provider session, Helios carries forward the original request and recent work within a history budget. Type `@` and part of a project chat’s title or drag it from the Chats sidebar to reference it in a managed project chat. Select the reference to open the source. Helios can read the referenced chat on demand during that turn, subject to its privacy level. Type `#` in a project draft to find a GitHub pull request by number or title and insert its link. Use `/clear` or **New agent session** to start fresh in the same project chat with the earlier transcript still visible.
- **Invisible chats:** choose **New invisible chat** in Chats for a conversation Helios never saves. It's gone when you close it; the model that answers still receives it.
- **Personal knowledge:** search and work with a Markdown vault, collections, briefings, routines, people, and project notes.
- **Connected services:** use configured calendar, email, contacts, health, weather, markets, GitHub, YouTube, and other connectors through the brain.
- **Daily workflows:** manage tasks and scheduled jobs, review events, and receive local notifications where configured. Paired devices with Web Push enabled can open a project chat from approval, completion, and failure alerts.
- **Multiple clients:** use the same brain from the web app, Mac desktop app and companion, or `helios` terminal CLI.

## Catch up and delegate

1. Open **Briefings → Today**. Priorities lists timed deadlines before date-only tasks on the same day. Expand the list to see more tasks or follow a link to a pending approval or overnight report.
2. In **Command center → Timeline**, search for a project name and set **Since** to the last time you checked it. Select an event type to narrow the results, then select it again to clear the filter. Counts include matches on later pages. Open a job or one of its files to see the run’s steps. Overnight jobs lead to the review queue. On a completed job, **Accepted** and **Reverted** record feedback without applying or undoing changes. Agent history includes elapsed time, retries, failures and explicitly selected models. Recommendations use similar tasks run with the agent’s current tool and model selection.
3. In **Briefings → Overnight**, choose an agent or a team, describe the task and set the time. Open **Choose using review history** for suggestions backed by at least five independent reviews of the same work type, tool, and model setting. Selecting a suggestion fills the assignee. Choose **Schedule task** when ready. A team needs an absolute project path on the Mac. Return to **Morning review** for the report and any team patch. Viewing the patch leaves your checkout unchanged.
4. Use **Settings → Memory** to search by topic or text, edit, pin or forget a preference. If someone changes the entry while you edit, copy your draft before cancelling to load the newer version. Check its source and resolve conflicting or stale entries. Memories saved from chats stay local. For a new entry in Settings, enable **Allow cloud models** only for information you want those models to receive.

## Inspect and recover agent work

Open **Agents → Agent command center** to follow queued jobs and the work they delegate. If a job is waiting for a workspace, open the job holding it. Review overlapping paths and check the current files before continuing.

After an interruption, inspect the earlier attempts and describe the remaining work under **Run remaining work**. Helios checks that the review and workspace still match and keeps local attempts on a local tool. Use a fresh assignment if the workspace or the agent has changed. **Request correction** records the review without applying file changes.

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

## Files and uploads

In a project chat, type `@` and a saved project’s folder name to insert its path. **Link folder** also accepts a checkout on the Brain Mac, and the Mac app accepts folder drops from Finder. In a managed project chat, pick, drop, or paste files into the composer to add an attachment to the draft. Supported text attaches as an excerpt and supported images attach inline. Other files upload to the project chat, where you can preview or download them from the attachment. If the connection drops while your project chat is open, the browser keeps pending uploads locally and retries as the connection returns. You can send the draft once the uploads finish, or remove a pending attachment to send sooner. The active chat’s file permissions apply to path references.

Use **+ → Project uploads** to store or download up to twenty files of 10 MiB each. Select **Preview** to inspect supported images, media, and text, browse ZIP folders, or view PDF pages on a macOS Brain. The Mac app build compiles the PDF page renderer when developer tools are installed. On a separate Brain Mac, run `npm run build:pdf-preview` to enable page navigation. The built-in preview shows the first page when the helper is absent. ZIP previews list filenames and sizes without extracting files. Select **Add to draft** to include a file in the next message. In a managed macOS project chat, Helios makes temporary copies of up to four selected uploads available to the permission-checked project shell for that turn.

## Queue, steer and stop

**Stop** interrupts the current project turn and pauses its queued follow-ups. Edit or remove them while they are paused. Choose **Send next** or press **⌘⇧Enter** (**Ctrl+Shift+Enter** on other platforms) to run just the first paused message. Choose **Resume queued messages**, run `/resume queue` in the CLI, or send a new message to start the queue in order. Queued text also waits for you after a Brain restart.

In **Settings → Keyboard**, choose whether project follow-ups queue or steer by default on this device. When the current turn supports steering, the composer shows the other action. Drafts that need their own turn, such as uploads or slash commands, keep using Send.

## Composer keys

In an empty project composer, press **↑** to recall a sent prompt, including its stored project uploads. Press **↓** to move forward through history or return to an empty draft.

Use **Tab** and **Shift+Tab** to indent and outdent Markdown list items and fenced code in a project draft. Press **Escape**, then **Tab** to leave the composer.

## Continue on another device

Open **Device handoff** in the title bar on your Mac or phone. In a conversation, project, or Mission control, choose **Save this location**. On another device signed in to the same Helios Brain, open **Device handoff** and choose **Resume saved handoff**. A handoff remembers your focused conversation or selected project or mission, your mission view, and your approximate reading position. Mission progress comes from the Brain’s current mission record.

For eligible chats, the handoff includes the composer’s plain text. Review it before resuming, then choose whether to add it to the draft on the receiving device. Attachments, terminal state, and side panels stay on the originating device. Invisible chats and local-only drafts are excluded. Handoff contents appear inside Helios.

The Brain holds one saved handoff. If the Mac is unreachable, keep Helios open so a pending save can retry. If another device saves in the meantime, review the saved and pending drafts before keeping either version. Choose **Discard pending change** to keep the saved version, or **Keep this device’s handoff** to replace it. Choose **Clear saved handoff** when you are finished.

## When the Brain is unreachable

After Helios has loaded successfully on your phone, opening it while the Brain is unreachable shows a reconnect screen. It keeps the original page address and reopens it when the Brain answers. Helios checks your session again before showing the workspace.

## Remote Brains

In the desktop app, choose **File → Remote Brains** to open another Brain’s project workspace. The same picker is available on the startup screen while the local Brain is offline. Enter a tailnet HTTPS address or a pairing link from that Brain. Each remote window uses its own passkey session, and **Open in browser** uses the system browser.

In a remote project chat, open **Terminal** and choose **Start shell**. A fresh passkey confirmation starts a shell on that Brain inside the project sandbox. Network access, the running Helios installation, and private Brain data are outside that sandbox. Closing the dock stops its shells, and losing the connection for 30 seconds releases them automatically.

To preview a Node HTTP development server in a **Remote Brains** window, check **Enable preview** before starting the shell. Run the server from the checkout, then choose it under **Servers**. The shell connects to a private local socket owned by the Brain, and Electron displays the page and its HTTP assets in an isolated pane. A visible preview reloads its current page after source changes in the checkout. You can also use **Reload**.

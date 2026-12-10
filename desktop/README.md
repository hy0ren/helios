# Helios desktop

Build and open the native Mac app from the repository root:

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

This creates `~/Applications/Helios.app` with the approved copper/ivory icon, the application name **Helios**, and bundle identifier `com.helios.desktop`. It copies the installed Electron runtime, packages the desktop code and required assets, and signs the generated bundle locally for development. It does not modify Electron in node_modules or write to the system /Applications folder. The user-owned Applications folder avoids file-provider metadata from synced Documents checkouts.

If the generated app is already running, the same command brings it forward and skips the build. Quit Helios and run the command again to get the latest native controls and rebuild the workspace UI. You can also open `~/Applications/Helios.app` in Finder. After opening it, right-click its Dock icon and choose Options → Keep in Dock if you want a permanent shortcut.

The brain remains a separate service. If it is not already running, start it from the repository root:

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

The desktop automatically connects when the brain becomes available. The connected brain serves the workspace UI from its checkout. If that brain is running from another checkout, an updated desktop bundle can still display an older workspace. This build does not install or alter launchd services. A distributable, notarized release is separate from this local development bundle.

Test with a temporary app bundle and fixture data:

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/package.test.mjs
PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/test.mjs --packaged
```

The packaged-app test checks the bundle identity, icon, isolated desktop startup and that the test app stays out of the Dock. The full desktop suite builds a separate bundle with `--packaged` and exercises it against a temporary brain, including the native project picker, chat attachments and interactive terminal.

The native menu bar provides:

| Menu | Actions |
| --- | --- |
| Helios | About, Settings, Ask Helios, Services, Hide, Quit |
| File | New chat or chat tab, project, section or pillar; close chat tab or window |
| Edit | Undo, redo, clipboard commands, select all, Search Helios, macOS speech |
| View | Sidebar and panel toggles, history, section shortcuts, reload, zoom, full screen |
| Window | Minimize, zoom, keep on top, next/previous chat, main window and floating orb |

Common shortcuts: ⌘N new chat, ⌘T new chat tab, ⌘W close the active panel chat tab,
⇧⌘W close the window, ⌘K search, ⌘B sidebar, ⌘J panel, and ⌘, Settings.
Closing a chat tab leaves its saved conversation in Chats. Renderer actions wait
until the main app has loaded and leave an open dialog intact.

When a project terminal has focus, **⌘⇧[** and **⌘⇧]** switch shell tabs. In a browser on other platforms, use **Ctrl+Alt+[** and **Ctrl+Alt+]**.

Each shell keeps up to 5,000 scrollback rows. Heavily styled output can reach the 2 MiB per-shell limit sooner. **Keep history** saves the retained desktop output across relaunches.

To use another local interactive shell, quit Helios and launch it with the
absolute path to a shell that accepts `-i`:

```sh
HELIOS_TERMINAL_SHELL=/bin/bash ~/Applications/Helios.app/Contents/MacOS/Helios
```

The chosen shell reads its own startup files. Fish defaults to `no-query-term`
for terminal compatibility. Set `fish_features` when launching Helios to use a
different set of flags for fish.

Close custom shells manually when
settling a project chat. Browser terminals and project actions use the bundled
zsh launch settings.

After changing desktop code, quit Helios and run the build/open command above to
update the packaged app. A page reload alone does not replace the native menu code.

The Helios icon near the macOS clock also offers **Restart brain** and **Restart
Helios**. Both commands are available under the **Helios** application menu.
Restart brain stops the current brain cleanly, releases its models and connections,
then starts it again with the same runtime, working directory and configuration.
An installed launchd service uses its existing KeepAlive policy; a manually started
brain launches a detached replacement. The desktop waits for the new brain and
reloads its current page. Restart Helios relaunches only the desktop app.

Restart commands run in Electron's main process. Web pages, the phone and agent
HTTP tools cannot invoke them. A stopped or unresponsive brain must still be
started manually with `npm start`; the menu reports a failure instead of killing
unrelated processes. Existing brains need one manual restart after this update to
load the new control route.

Restart checks with disposable data:

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH node --test desktop/restart.test.mjs brain/test/restart.test.ts brain/test/socket.test.ts
PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/restart-live.mjs
```

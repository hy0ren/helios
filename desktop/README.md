# Helios desktop

Build and open the native Mac app from the repository root:

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

This creates `~/Applications/Helios.app` with the approved copper/ivory icon, the application name **Helios**, and bundle identifier `com.helios.desktop`. It copies the installed Electron runtime, packages the desktop code and required assets, and signs the generated bundle locally for development. It does not modify Electron in node_modules or write to the system /Applications folder. The user-owned Applications folder avoids file-provider metadata from synced Documents checkouts.

If the generated app is already running, the same command brings it forward. Quit Helios before rebuilding changed desktop code. You can also open `~/Applications/Helios.app` in Finder; after opening it, right-click its Dock icon and choose Options → Keep in Dock if you want a permanent shortcut.

The brain remains a separate service. If it is not already running, start it from the repository root:

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

The desktop automatically connects when the brain becomes available. This build does not install or alter launchd services. A distributable, notarized release is separate from this local development bundle.

Build and test without opening your real app or data:

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/build-app.mjs
PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/package.test.mjs
```

The packaged-app test uses a temporary home, data directory and socket. It checks the actual bundle identity, icon, isolated desktop startup and Dock visibility.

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

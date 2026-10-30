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

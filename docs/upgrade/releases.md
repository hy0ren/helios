# Helios releases and local updates

Helios 1.0.0, release #1, records the pre-upgrade checkout at 43a6515. This is a historical baseline. The working tree targets 1.1.0. It stays a development build until Daniel explicitly promotes it.

## Check versions

Open Command center → About Helios or choose Check for updates in the Mac menu. Settings → About Helios includes the release and a diagnostics copy action. The CLI reports its own source with `helios --version`. The catalog lists releases in descending order and supports searches by number, version, revision or note. Automatic checks are opt-in, local to this device, and run every five minutes while the app is visible. No update is downloaded or installed automatically.

## First installation

After reviewing the checkout, finish running work and save drafts. Quit Helios completely. In the checkout run

```sh
cd ~/Documents/GitHub/helios
export PATH=/opt/homebrew/opt/node@24/bin:$PATH
npm run check
npm run desktop
```

On the first upgrade, choose Restart brain from the Mac menu once and reload connected devices. Check About Helios. The launch service still starts brain/src/main.ts. On an activated Mac the entry point verifies the local build receipt and loads the packaged brain and UI. Helper locations, dependency resolution, vault configuration and the secret reader keep using the original checkout. Keep that checkout and its dependencies in place. Existing settings, vault notes, sessions and passkeys require no conversion.

## Prepare an update

Run `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run release:prepare` in a trusted checkout. A new local macOS bundle is assembled separately. Open About Helios, check the prepared build and choose **Update and restart**. Confirm the version and fingerprint in the native dialog. If an agent is busy, let it finish first. Close invisible sessions before updating. They cannot be saved. The desktop restarts the brain, checks its reported build and reopens Helios. Reload browser clients to pick up the new UI.

The build tool uses an ad hoc macOS signature and pins its code identity in a private directory beside the app. This is local authorization by the Mac owner. It does not authenticate a publisher on the Internet. The app can activate only a previously prepared, verified bundle for the same checkout. Never prepare a checkout you do not trust.

## Promotion

1. Review changes and edit releases/next.md under Improvements, Fixes and Known issues. Set a higher stable major.minor.patch version in package.json and the root entries in package-lock.json.
2. Run the complete checks. Review and commit those changes manually.
3. From the clean release checkout, run `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run release:promote -- --confirm`. The command writes a numbered JSON record. Review it and commit it yourself. The command never creates a Git commit, tag, push or remote release.
4. Prepare the update. The first installation of the counter uses the historical catalog as its starting point. Future installations restore that catalog from the checkout.

Each promotion records the source revision, runtime source fingerprint, UTC timestamp and notes. A source already in the ledger keeps its number. Rebuilds and app launches never allocate numbers. The owner archive and the portable catalog reconcile missing tails on the next explicit promotion. If the records disagree, promotion stops. Preserve both copies and compare the numbered entries with the reviewed history before retrying. Promote from one authoritative Mac. Independent disconnected clones cannot allocate globally unique numbers.

## Recovery

Choose **Restore previous version** on About Helios to exchange the last verified desktop and its paired brain and UI. This keeps the release counter, source checkout, vault and installed dependencies unchanged. The previous and replacement builds must work with those dependencies. Keep a backup before making schema or dependency changes.

If a restart fails, the updater exchanges the original app back. If an installer dies during the exchange, a recovery record lets the next startup identify the previous bundle. If signature or receipt verification fails, the installer refuses the app. Rebuild from a trusted, known working checkout. No repair needs deleting the vault. Real-world launch service, backup and physical device acceptance are operator checks.

## Verification

The counter and status fixtures are in brain/test/release-counter.test.ts and brain/test/release-build.test.ts. desktop/update.test.mjs covers interrupted installs, concurrent use, tampering, and rollback. desktop/installed.test.mjs prepares and boots signed bundles with a temporary home. app/tests/releases.mjs covers authenticated access, keyboard navigation, preferences, history and responsive widths.

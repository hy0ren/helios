# Phase 3 operator setup

Automated verification uses temporary vaults, fake providers and software passkeys. Real account consent, Keychain operations, institution linking, sending mail, installation and the first scheduled briefing are operator checks. None of those actions was performed during implementation.

Use Node 24 for Node/npm commands:

```sh
export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
```

## Google credentials and consent

Enable Gmail and Calendar APIs in the Google project, configure consent/test users, and download OAuth Desktop client credentials. Helios requests Gmail readonly, Gmail send and Calendar events. It uses the external browser with PKCE and the Mac-local callback `http://127.0.0.1:4100/oauth/google/callback`. This is a same-Mac setup flow; it is not a phone callback.

Store the downloaded client JSON under Keychain service `helios`, account `google-client`, using the repository helper. Supply the file over stdin to a static script, rather than putting its contents in arguments, environment, shell history, the repo or vault:

```sh
node --input-type=module -e '
import { createSecrets } from "./brain/src/secrets.ts";
let input = "";
for await (const chunk of process.stdin) input += chunk;
const data = JSON.parse(input);
const client = data.installed ?? data.web;
await createSecrets().set("google-client", JSON.stringify({ installed: {
  client_id: client.client_id,
  client_secret: client.client_secret
}}));
' < /absolute/path/to/downloaded-client.json
```

Run that command manually from the repository only when ready to write the Keychain. It is not part of a test or installation script. The helper sends one bounded command to `security` over stdin using a printable versioned envelope. It rejects oversized values before invoking the executable; the reduced client object avoids unnecessary downloaded metadata. Reads accept legacy printable values except ambiguous even-length hex; replace ambiguous legacy secrets through the helper rather than decoding them by guesswork.

With the brain running, sign in through localhost using a passkey. The authenticated Connect action fetches `/api/google/connect` using the existing session header and opens the returned URL in the browser. Complete consent and check for the clean callback success response. The refresh token is stored as `google-refresh`; access tokens remain in memory. A callback must supply a fresh refresh grant, so an omitted grant requires consent again instead of reusing another account's token. Testing-mode Google consent can expire and require sign-in again. See Google's [Desktop OAuth protocol](https://developers.google.com/identity/protocols/oauth2/native-app).

## Operational boundaries

`HELIOS_CONNECTORS_DISABLED=1` disables connector scheduling/manual sync and omits OAuth construction. It is used by tests that spawn the real brain, so changing HOME alone never authorizes Keychain access. It also leaves the agent users alone: no sudo, no agent jobs (unless `HELIOS_TEST_AGENT_CLI` stands in for the CLI), and job files stay in the brain's data folder.

`System/Connectors.md` is a machine-managed durable snapshot. Stop the brain before editing it and restart afterward; running connector changes otherwise replace external edits. Secret values never belong in this note. The vault and event log retain connector state; the SQLite index can be rebuilt.

Mail sends and agent calendar approvals require a fresh passkey step-up. The owner-only desktop socket cannot mint approval from page content; those actions use the browser passkey path until the Phase 5 Electron main-process approval dialog exists. Daniel's direct calendar edits count as consent under the design spec.

## Google Calendar

List the calendars Helios syncs in `Helios/System/Calendars.md` (nothing syncs until this exists; Helios never guesses calendars):

```yaml
calendars:
  - {googleId: primary, name: Daniel, cal: personal}
  - {googleId: <training calendar id>, name: Training, cal: training}
```

`cal` is one of `personal`, `training`, `school`, `social`. Events become notes under `Calendar/<YYYY>/<MM>/`; sync runs every 5 minutes with Google's sync tokens (a full resync when Google expires one). Your edits in the Calendar page go to Google first and the note is rewritten from Google's reply; when Google changed the event meanwhile, the newer change wins and a warning records the other. Agent proposals live in `Calendar/Proposals/` and need a passkey to approve. Dismissing a proposal only hides it until Phase 5 adds the proposals API.

## Plaid (read-only)

Store `{"client_id": "...", "secret": "...", "env": "production"}` (or `"sandbox"`) as Keychain account `plaid-client` with the same stdin helper pattern as `google-client`. Connect a bank from Connectors → Linked accounts: Plaid Link opens in its own window, and the brain keeps each item's access token as Keychain `plaid-<itemId>`. Only Balance, Transactions, Investments and Liabilities are ever requested; the connector's endpoint list has no payment or money-movement call, and a test fails if one appears. USD only: other currencies are skipped with a warning. Holdings show Plaid's reported aggregate cost basis (not invented lots); a `basisOverride` you enter in a holding note always wins. Transactions (24 months) live in the rebuildable cache and come back from Plaid. Real Link inside Electron and OAuth banks have not been tried yet.

## Herald

The daily briefing runs at 5:30 AM (once on start if the brain was down then), always on Local general, into `Briefings/Daily/<date>.md`. The weekly review (Sunday 9 PM) also refreshes `Briefings/Yearly/<year>.md`. Goals and the weekly budget live in `Helios/System/Goals.md`:

```yaml
weeklyBudget: {FOOD_AND_DRINK: 100}
goals:
  - {id: read, label: Read 20 books, target: 20, unit: books, source: manual, actual: 0}
  - {id: dining, label: Dining under $2,000, target: 2000, unit: dollars, source: transactions, category: FOOD_AND_DRINK}
```

Within 2% of the line counts as on pace. Training goals show "No data yet" until Phase 6.

Markets come from Stooq's quote CSV. From this Mac, Stooq answered with a browser bot check instead of CSV, so live quotes are unverified: the briefing shows markets as unavailable rather than inventing a 0% move. News comes from the BBC World, NPR and PBS NewsHour RSS feeds; a dead feed is skipped.

`HELIOS_CONNECTORS_DISABLED=1` also turns Herald off, because it fetches news and quotes.

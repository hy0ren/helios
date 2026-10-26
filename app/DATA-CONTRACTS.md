# Helios data and authorization boundary

The assembled prototype consumes canonical records from `shell/11-data.js`. `shell/11-fixtures.js` contains the mock source, outside page renderers. `models.d.ts` describes the wire vocabulary, including legacy short field names so adapters do not require redesigning the existing UI. IDs remain stable across loads, deletions, sorting and local edits. The log uses `key` as its record ID and `id` as its agent foreign key; all other collections use `id`.

Every source record carries `createdAt`, `updatedAt` (ISO 8601) and `provenance: {kind, ref}`. `kind` is `mock`, `vault`, `service` or `user`. Notification `source` separately means `agent`, `job`, `connector` or `system`. Dates are `YYYY-MM-DD`; calendar times are local minutes after midnight, end exclusive. Transaction amounts use major currency units, signed relative to the account, with an explicit currency. This financial adapter currently accepts USD only; it rejects other currencies before aggregation. Brokerage cash comes from the canonical account record; portfolio total is current position value plus that explicit cash. Display dates/status labels are presentation fields, never identity.

## Section ownership

| Section | Canonical collections consumed | Local presentation state |
| --- | --- | --- |
| Command / Jobs | `jobs`, `agents` shared pause state | filters, simulated board progress |
| Chats | `chats` metadata and optional plain message records; existing historical transcript templates remain presentation code | panel tabs, composer input/model/effort |
| Agent city | `agents` and live city organization | buildings/floors, selection, pause map persisted under agent-city v1 |
| Activity log | `runs` | expanded rows, filters, transient live events derived from shared state |
| Briefings | `mail` | period selection, reply draft expansion/sent status; historical briefing prose and market chart series remain presentation fixtures |
| Calendar | `events`, `proposals` | view/anchor, simulated sync indicator |
| People / Social | `people` | cadence is one of 7/14/21/30/60 days; circle selection, contact filters, checklists; Alex’s bespoke relationship timeline remains presentation content |
| Projects | `projects` (including note/file references) | project checklists, boards and workflow controls |
| Financial / Professional | `transactions`, `cards`, `holdings`, `accounts` (explicit brokerage cash), shared jobs | cost-basis overrides, account chart series and historical academic/career prose |
| Wellness | `training` | routine checks/mood entries and historical sleep/chart series |
| Connectors | `connectors` | local tier/health overrides; source credentials never belong in records |
| Plugins | `tools` | selected tool, local configuration overrides, added MCP drafts |
| Search / new vault folders | all above plus live `pages`, `notes` and panel tab API | query/keyboard selection only |

Derived pages, project-note references and panel tabs are read directly from their owners. Search does not maintain a second entity store. Generic vault notes receive UUIDs when created. The specialized historical UI/chart constants listed above are intentionally not proposed as service entities; their eventual source should adapt to named records rather than exposing chart pixel coordinates. Primary entity collections have already moved out of pages. Historical project chart/workflow extensions (phases, monthly, start, read, retro, ledger, carry and span) are retained as local presentation extensions when a source replaces a project row. Service-supplied historical extensions are ignored; only the declared common Project wire fields can replace source data. They are not required in the common Project wire record.

## Swapping a source

```js
await Helios.data.load('people', {
  async list(type) {
    const response = await fetch('/api/' + type);
    if (!response.ok) throw new Error('People unavailable');
    return response.json(); // Person[] matching models.d.ts, including stable IDs
  }
});
```

`collection(type, seed)` returns the same canonical array for consumers; `object(type, seed)` returns a canonical keyed map for legacy city/project renderers. `replace(type, rows)` validates the whole response before mutation, retains the collection identity, emits `data` and rerenders. Agent updates must supply a known building and valid floor; the city reconciles membership and IDs after replacement. Calendar local mutations preserve canonical array identity, including after approval. `live(type, read)` exposes existing owner state, not a copied fixture. `touch(type, row)` marks local edits for subscribers.

`load` exposes `loading`, `ready` or `error` through `status(type)`. Failed validation/network responses retain the previous records and expose an error. Concurrent loads are ordered by request generation so an older result cannot overwrite a newer one. `replace` throws validation errors to its caller. Production sources must supply stable IDs; index IDs are only assigned to static mock fixtures. Validation checks primary and nested fields required by migrated renderers, duplicate IDs, placement, status enums, dates and finite numbers. A source integration must still validate its full upstream schema and escape all display values; do not pass rendered HTML or executable functions as wire data. Chat services should supply `messages`, which render as escaped text; the three original fixture transcript templates remain local presentation functions.

Example transaction: `{id:'tx-bank-42',date:'2026-10-19',displayDate:'Oct 19',merchant:'Etsy payout',category:'Print shop',amount:212.40,currency:'USD',createdAt:'2026-10-19T18:00:00Z',updatedAt:'2026-10-19T18:00:00Z',provenance:{kind:'service',ref:'plaid/tx-bank-42'}}`.

## Agent permissions

Agent city exposes a written permissions page for every agent; Settings links to each page. Limits persist under `helios.permissions.v1` with a validated versioned shape. Unknown agents/actions fail closed. Built-in agents may read, draft and organize local notes autonomously; external side effects need approval by default. Custom agents ask even for read/draft/local edits until explicitly configured.

`Helios.policy.decision(agentId, action)` returns `allow`, `ask` or `deny`. All action executors must call `execute(agentId, action, {approved, detail}, callback)` immediately before their mutation. Only a clearly labeled, scoped user approval control may supply `approved:true`; task text, chat content, schedules and stored policy are not consent. `request(...)` provides a scoped approval dialog for actions initiated by bulk sync/link/install controls. Denied actions never execute, even with approval. Decisions are checked again at execution time; audit entries retain agent/action/verdict/approval/result/scope/time.

Protected ceilings cannot be relaxed by saved data, the editor or an approval: installs always require approval; finances are read-only, so no agent may purchase, pay, move money or trade (`purchase` and `money.move` are always `deny`); Recruiter never sends applications/messages. Recruiter may propose a calendar event, but adding it requires explicit calendar approval. All Google Calendar MCP install entry points share the same gated action; bulk plugin sync and skill linking also request installation approval. Direct calendar editing is a user action, while agent proposals pass the policy gate. Briefing’s explicit Send control dispatches Triage’s send action through the same gate.

This is local prototype enforcement for dispatched app actions, and its persistence is browser-local. It does not secure real banks, tools, background processes or credentials. Before connecting services, implement the same validation and permission decisions at the trusted service executor, issue action-scoped approval credentials there, enforce idempotency keys, and return execution/audit records. Browser flags or localStorage must never authorize a production side effect.

## Verification

Run `python3 assemble.py`, `node tests/agent-city.mjs`, `node tests/calendar.mjs`, and `node tests/contracts-search-policy.mjs` from this build directory. Tests use installed/bundled Playwright and Chrome, no added package dependency. The new regression covers policy invariants/persistence, canonical source replacement and rejection, late loads, keyboard navigation/focus restoration, real agent pause and person navigation, dynamic records and narrow-screen search.

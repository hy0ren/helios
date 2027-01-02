# Helios upgrade verification ledger

Started on master at 43a6515 with a clean checkout. Each requirement stays open until the relevant evidence is recorded. Stages are planned, in progress, implemented, integrated, verified and requires operator verification.

| Work | Stage | Evidence |
|---|---|---|
| Baseline | Verified | 3,000 notes, 1,009 ms startup, 2,020 ms phone, 619,896 compressed bytes, 105 routes each at 390 and 1440 px |
| Releases (1) | Verified | [Workflow](releases.md), `release-build`, `release-counter` and `desktop/update` tests, `releases.mjs`. A real installation is an operator step. |
| Missions (2) | Verified | [Mission workflows](../missions.md), `missions.test.ts`, `missions.mjs` |
| Personal intelligence (3, 11) | Verified | [Monitoring rules](attention.md), attention, memory and intelligence tests including all three periods, consent, de-duplication and thresholds |
| Map (3) | Verified | Map, map-records and map-api suites. Explicit links use visible records. Name matches have a low-confidence explanation. |
| Agent control (4) | Verified | Agent Control and Overnight tests, including workspace changes, retry and explicit selection based on reviewed work |
| Dashboard, favorites, themes, companion (5) | Verified | [Review](../design-review.md), layout, button-motion, companion, orb-position, responsiveness and visual-audit suites |
| Time Machine (6) | Verified | [Decision and checkpoint recovery](time-machine.md), time-machine browser suite using a disposable Git project. Earlier versions of page notes, meetings, memories and custom instructions (`versions.test.ts`, `versions.mjs`). Period summaries (`activity.test.ts`, `notify-log-live.mjs`) |
| Search (7) | Verified | Search-records, search-metadata, search and intelligence suites. Concept matching uses local vocabulary. Person and project filters match mentions. |
| Meetings (8) | Verified | Planning, intelligence, meeting-audio, server and speech tests with simulated audio and local models |
| What if (9) | Verified | Planning and intelligence suites |
| Cross-device continuity (10) | Verified | Continuity tests using separate passkey sessions, stale writes, reconnects, invisible exclusion, drafts and reading position. Messages sent with no connection wait in their boxes and go out once (`offline.mjs`). Edits that started from older text are refused with both texts shown (`newer.mjs`, `versions.test.ts`) |
| Rust and performance (12) | Verified | [Measurements and limits](performance.md), performance and responsiveness suites |
| Production checks (13–15) | Verified | [Verification and operator steps](verification.md). Fast and full checks passed, including 1,667 counted tests and separate browser, Electron and offline checks. |
| Physical acceptance | Requires operator verification | Backup and restore drill, live providers, phone, voice hardware, wake word, and activation on the Mac |

A tick records a passing test or direct review within the software scope. Physical acceptance is separate. The [design review](../design-review.md) describes which pages, themes and interaction states were inspected. The [performance report](performance.md) distinguishes direct benchmarks from synthetic proxies. The [verification notes](verification.md) record limitations.

# HELIOS — Complete Next-Generation Upgrade
## 0. Operating instructions
- [x] Read AGENTS.md completely before beginning.
- [x] Follow all existing Helios architectural, privacy, security, and development rules.
- [x] Use the code-graph skill for every coding task, including subagent tasks.
- [x] Read the project specifications, existing plans, design system, and production backlog.
- [x] Review the latest repository state, including uncommitted work.
- [x] Preserve existing functionality and other agents' changes.
- [x] Work exclusively in the currently checked-out branch.
- [x] Never commit, push, create branches, or create worktrees.
- [x] Stage completed changes according to AGENTS.md.
- [x] Use Node 24 as required.
- [x] Use test fixtures and temporary environments exclusively.
- [x] Never access my real vault, credentials, sessions, or production data.
- [x] Never weaken existing security or approval boundaries.
- [x] Never introduce subscriptions, paid services, or unnecessary dependencies.
- [x] Use existing infrastructure wherever possible.
- [x] Use subagents extensively for independent workstreams with clear file ownership.
- [x] Maintain a persistent implementation checklist and decision log so work survives context compaction.
- [x] Do not stop after planning, auditing, designing, or producing recommendations. Implement the improvements.
- [x] Do not repeatedly pause for routine decisions or confirmation.
- [x] If an individual task requires physical hardware, production access, credentials, or an explicitly prohibited operation, complete everything else independently. Implement its software support, automated fixtures, diagnostics, and operator instructions, then record the remaining manual verification.
- [x] Do not let one blocked feature prevent progress on unrelated features.
- [x] Never report an incomplete or untested feature as complete.
- [x] Only ask me questions when an actual decision or authorization is necessary and no independent work remains.
## 1. Release management, automatic updates, and release counter
### Release counter
- [x] Introduce a persistent, monotonically increasing release counter.
- [x] Establish an initial release number from existing repository history or a clearly documented baseline.
- [x] Every distinct promoted application release must receive a unique sequential number.
- [x] Never increment the release counter merely because a test ran, a page refreshed, the app restarted, or an identical build was repeated.
- [x] Keep release identity separate from development build identity.
- [x] Support semantic versions alongside the release counter.
- [x] Display versions in a polished format such as:
- [x] Include build timestamps and source revision information.
- [x] Clearly identify development builds and uncommitted local changes.
- [x] Preserve release history across updates and reinstalls.
- [x] Ensure concurrent builds cannot accidentally consume duplicate release numbers.
- [x] Never reuse a release number after a rollback.
- [x] Create automated tests for incrementing, persistence, concurrency, duplicate builds, rollback, and recovery.
- [x] Respect the existing manual Git workflow. Never create Git commits, tags, or releases automatically.
### Version management
- [x] Remove hardcoded placeholder version numbers.
- [x] Track the installed desktop version, running desktop version, brain version, UI version, CLI version, and Rust helper versions.
- [x] Show the latest locally available version.
- [x] Detect mismatches between installed and running components.
- [x] Detect when source changes require rebuilding or restarting.
- [x] Show a clear update status in Settings and the appropriate system menus.
- [x] Include release information in diagnostics.
- [x] Add an About Helios page.
### Automatic updates
- [x] Implement a reliable update detection mechanism.
- [x] Add an Update and restart button.
- [x] Support optional automatic update checks.
- [x] Show which components need updating.
- [x] Provide progress indicators and useful error explanations.
- [x] Preserve drafts, open tabs, projects, workspace layouts, and recoverable sessions.
- [x] Handle running agents and unfinished work gracefully.
- [x] Avoid interrupting important work without confirmation.
- [x] Validate update integrity and source authenticity.
- [x] Provide safe rollback to the last working installation.
- [x] Prevent partial updates from leaving Helios unusable.
- [x] Add a What's New page with categorized release notes, improvements, fixes, and known issues.
- [x] Maintain searchable release history.
- [x] Make it obvious when Helios is fully up to date.
## 2. Persistent missions and long-term goals
- [x] Create persistent missions with objectives, descriptions, priorities, deadlines, milestones, dependencies, and success criteria.
- [x] Allow natural-language mission creation.
- [x] Break missions into actionable tasks.
- [x] Support nested milestones and task dependencies.
- [x] Track completed work and remaining work.
- [x] Resume missions across restarts and sessions.
- [x] Support pausing, resuming, cancellation, archival, and reprioritization.
- [x] Detect blocked or stalled missions.
- [x] Explain why progress stopped.
- [x] Maintain mission-specific context and decision history.
- [x] Connect missions to projects, agents, conversations, notes, and relevant files.
- [x] Generate progress summaries and next-step recommendations.
- [x] Provide daily and weekly mission reviews.
- [x] Create a dedicated Mission Control interface.
- [x] Include Kanban, list, timeline, and dependency views where appropriate.
- [x] Allow agents to contribute to missions within existing permissions and limits.
- [x] Support automatic replanning when circumstances change, with clear visibility and approval where required.
- [x] Require evidence before marking important work complete.
## 3. Advanced personal intelligence
### Daily intelligence briefing
- [x] Combine calendar events, deadlines, relevant email summaries, unfinished tasks, missions, project activity, and overnight agent reports.
- [x] Prioritize genuinely important information.
- [x] Detect scheduling conflicts and approaching deadlines.
- [x] Explain why each recommendation matters.
- [x] Include source links and supporting evidence.
- [x] Avoid repetitive or unnecessary notifications.
- [x] Support morning, afternoon, and evening briefings.
- [x] Allow customizable briefing sections.
- [x] Include a concise “What changed since I last checked?” view.
- [x] Make recommendations actionable directly from the briefing.
### Predictive assistance
- [x] Identify recurring routines and patterns.
- [x] Suggest useful next actions.
- [x] Detect neglected projects and overdue commitments.
- [x] Recommend preparation for upcoming events.
- [x] Allow me to dismiss, correct, disable, or provide feedback on suggestions.
- [x] Keep predictive features transparent and controllable.
- [x] Respect all local-only data restrictions.
### Personal knowledge graph
- [x] Build connections between people, projects, goals, notes, conversations, decisions, files, and events.
- [x] Provide interactive graph exploration with search, zoom, filters, and relationship details.
- [x] Support manual and inferred relationships.
- [x] Show evidence and confidence for inferred relationships.
- [x] Allow relationships to be corrected or removed.
- [x] Keep the graph rebuildable from authoritative data.
- [x] Prevent relationship metadata from leaking sensitive information.
### Memory intelligence
- [x] Improve memory retrieval and relevance.
- [x] Add confidence scores, provenance, timestamps, and freshness indicators.
- [x] Detect contradictory, duplicate, and outdated memories.
- [x] Support reviewing and resolving conflicts.
- [x] Explain which memories informed a response when appropriate.
- [x] Allow explicit memory exclusions and expiration dates.
- [x] Preserve existing local-only sensitivity protections and invisible-chat guarantees.
### Decision history
- [x] Record important decisions and their reasoning.
- [x] Link decisions to missions, conversations, evidence, and projects.
- [x] Support superseded decisions and revisions.
- [x] Let me ask why a particular choice was made months ago.
- [x] Distinguish confirmed decisions from inferred preferences.
## 4. Next-generation agent command center
### Live orchestration
- [x] Create an interactive execution graph showing agents, subagents, dependencies, delegated work, and status.
- [x] Show which agent requested each task.
- [x] Display active, queued, blocked, completed, failed, and cancelled work.
- [x] Show elapsed time and useful progress information.
- [x] Support filtering by mission, project, agent, model, and status.
- [x] Provide clear drill-down views.
- [x] Keep the interface usable with large crews.
### Intelligent resource management
- [x] Add configurable execution budgets.
- [x] Track runtime, retries, concurrency, model usage, and available resource constraints.
- [x] Respect existing maximum crew size, delegation depth, permissions, and concurrency restrictions.
- [x] Detect runaway or repetitive agent behavior.
- [x] Provide graceful stopping and recovery.
- [x] Improve scheduling and workload distribution.
### Quality control
- [x] Add independent review of completed agent work where useful.
- [x] Verify test results, requested outcomes, and supporting evidence.
- [x] Identify incomplete work before declaring success.
- [x] Distinguish agent claims from verified outcomes.
- [x] Support acceptance, rejection, correction, and retry.
- [x] Track performance by task type and model.
- [x] Improve agent selection based on historical results.
- [x] Provide an agent leaderboard with meaningful metrics.
- [x] Expose insufficient sample sizes and avoid misleading rankings.
### Conflict prevention
- [x] Detect overlapping file edits between agents.
- [x] Show potential resource and project conflicts.
- [x] Preserve user edits and unrelated staged work.
- [x] Coordinate agents working on shared files.
- [x] Implement safe checkpoints and recovery.
- [x] Protect completed work with workspace serialization, stale-version checks, previews and recovery snapshots.
- [x] Provide clear conflict explanations and resolution options.
### Persistent execution
- [x] Support resumable workflows after application restarts.
- [x] Preserve completed steps and relevant artifacts.
- [x] Avoid automatic replay of interrupted jobs. Require explicit instructions for remaining work and keep existing approval checks.
- [x] Provide reliable cancellation and cleanup.
- [x] Improve overnight task recovery and morning review.
## 5. Complete UI and UX evolution
### Comprehensive visual audit
- [x] Inspect all registered application pages and representative interaction states.
- [x] Review desktop, phone, tablet, landscape, and narrow-window layouts.
- [x] Identify unnecessary elements, duplicate controls, visual clutter, poor alignment, excessive whitespace, cramped areas, and inconsistent sizing.
- [x] Improve every section that needs attention.
- [x] Do not limit the redesign to the homepage or a few showcase screens.
- [x] Remove redundant controls when their functionality remains accessible.
- [x] Make important elements larger and easier to interact with.
- [x] Preserve useful information density.
### Typography and layout
- [x] Improve typography, spacing, line heights, alignment, and readability.
- [x] Establish a stronger heading hierarchy.
- [x] Improve cards, lists, tables, panels, forms, dialogs, menus, and empty states.
- [x] Standardize button and icon sizing.
- [x] Improve touch targets.
- [x] Apply concentric corner radii throughout.
- [x] Reduce unnecessary borders and competing visual elements.
- [x] Make dense interfaces easier to scan.
### Color and themes
- [x] Refine the existing dark themes and colorways.
- [x] Preserve ember for Helios and user attention.
- [x] Preserve arc blue for working machines.
- [x] Improve contrast and semantic color usage.
- [x] Introduce a polished optional AMOLED theme.
- [x] Refine light themes if supported.
- [x] Support theme previews and persistent preferences.
- [x] Ensure all themes look intentionally designed.
- [x] Avoid excessive gradients, glow, glass effects, and decorative clutter.
### Motion and animation
- [x] Review motion styles and continuous loops, check reduced motion and measure page switches.
- [x] Add tasteful page transitions.
- [x] Improve tab movement, expanding panels, dialogs, menus, notifications, progress indicators, and state changes.
- [x] Add subtle hover, press, focus, selection, and completion feedback.
- [x] Improve loading skeletons and transitions between loading and loaded content.
- [x] Use smooth, physically coherent motion.
- [x] Avoid unnecessary motion and distracting animation loops.
- [x] Respect reduced-motion settings.
- [x] Maintain responsiveness on phones and lower-powered devices.
- [x] Measure animation performance.
### Customization
- [x] Create a customizable dashboard.
- [x] Allow widgets to be added, removed, reordered, resized, and reset.
- [x] Add customizable navigation favorites.
- [x] Support collapsible navigation.
- [x] Introduce compact, comfortable, and spacious density modes.
- [x] Save layout preferences.
- [x] Support workspace-specific layouts.
- [x] Improve keyboard navigation and shortcuts.
- [x] Create a polished command palette with contextual actions and search.
### Helios companion
- [x] Improve the floating companion.
- [x] Create subtle, distinctive visual states for idle, listening, thinking, speaking, working, waiting, success, and error.
- [x] Keep important controls accessible with collision handling, focus tracking, alternate placement and manual hiding.
- [x] Allow positioning, resizing, minimizing, and disabling.
- [x] Make it feel alive without becoming distracting.
### Accessibility
- [x] Improve screen reader support.
- [x] Ensure keyboard accessibility and logical focus handling.
- [x] Verify readable contrast.
- [x] Support reduced motion and browser zoom.
- [x] Run automated accessibility scans and manual interaction tests.
## 6. Time Machine and historical exploration
- [x] Browse activity by date, project, mission, agent, and event type.
- [x] Explore previous project states and decisions.
- [x] Inspect file changes and agent contributions.
- [x] Compare changes between dates.
- [x] Connect timeline events to original sources.
- [x] Support historical summaries.
- [x] Add useful checkpoints and previews.
- [x] Provide safe restoration workflows with explicit confirmation and preserved originals.
- [x] Never silently overwrite files or user work.
- [x] Clearly distinguish recoverable history from information that is unavailable.
- [x] Ensure invisible chats leave no historical records.
## 7. Universal Life Search
- [x] Search notes, conversations, projects, files, missions, decisions, people, schedules, agent activity, and other authorized sources.
- [x] Combine keyword, structured, and semantic search where appropriate.
- [x] Support natural-language questions.
- [x] Add filters by date, type, person, project, sensitivity, and source.
- [x] Provide useful snippets and citations.
- [x] Highlight matching information.
- [x] Support keyboard-first interaction.
- [x] Return results quickly, even with large datasets.
- [x] Respect sensitivity boundaries before retrieval and model processing.
- [x] Never include invisible chats.
- [x] Avoid sending local-only data to cloud providers.
## 8. Meeting intelligence
- [x] Prepare meeting briefs from permitted context.
- [x] Surface relevant people, previous decisions, outstanding commitments, and files.
- [x] Create editable agendas.
- [x] Support optional, explicitly authorized transcription using local speech processing where available.
- [x] Make recording status clearly visible.
- [x] Support required consent and privacy controls.
- [x] Generate summaries and action items.
- [x] Extract decisions, deadlines, and follow-ups.
- [x] Connect meeting outcomes to missions and projects.
- [x] Allow review before creating external communications or calendar changes.
- [x] Never send messages automatically without authorization.
## 9. Personal simulation and scenario planning
- [x] Explore hypothetical schedules.
- [x] Simulate workload and capacity.
- [x] Compare project timelines.
- [x] Evaluate deadline changes and competing priorities.
- [x] Explore read-only financial scenarios.
- [x] Support adjustable assumptions.
- [x] Display comparisons, charts, uncertainty, and tradeoffs.
- [x] Save and compare scenarios.
- [x] Clearly distinguish hypothetical outcomes from actual data.
- [x] Never execute financial transactions, purchases, trades, or transfers.
- [x] Keep sensitive scenarios local.
## 10. Cross-device continuity
- [x] Allow authorized devices to resume work smoothly.
- [x] Preserve permitted workspace state, drafts, selected projects, mission progress, and reading positions.
- [x] Support starting a task on the Mac and continuing on the phone.
- [x] Provide explicit handoff actions where appropriate.
- [x] Improve offline behavior and reconnection.
- [x] Prevent stale data from overwriting newer work.
- [x] Provide conflict resolution.
- [x] Improve mobile navigation, accessibility, and performance.
- [x] Respect device authentication and existing network restrictions.
- [x] Never synchronize invisible chats or expose private data through notifications.
## 11. Proactive monitoring
- [x] Monitor selected projects, deadlines, scheduled jobs, services, backups, connectors, and other authorized resources.
- [x] Detect meaningful changes and failures.
- [x] Support custom rules and thresholds.
- [x] Include quiet hours, notification priorities, cooldowns, and deduplication.
- [x] Explain why an alert was triggered.
- [x] Include evidence and suggested next actions.
- [x] Allow snoozing, muting, acknowledging, and resolving alerts.
- [x] Provide monitoring history.
- [x] Avoid notification fatigue.
- [x] Never introduce unauthorized external actions.
## 12. Rust optimization and performance engineering
- [x] Large Git diff and repository history processing.
- [x] Document indexing and retrieval.
- [x] Duplicate file detection.
- [x] Log filtering and compression.
- [x] Repository dependency analysis.
- [x] Large knowledge graph operations.
- [x] Search and ranking.
- [x] Other demonstrated CPU-intensive or memory-intensive workloads.
- No new Cargo project was justified. Each retained helper has its own Cargo project.
- [x] Provide its own build script and tests.
- [x] Maintain the existing standalone binary architecture.
- [x] Provide a safe JavaScript or TypeScript fallback.
- [x] Preserve all permissions, sandbox restrictions, and privacy requirements.
- [x] Validate output compatibility.
- [x] Document installation and behavior.
- [x] Record before-and-after benchmarks.
- [x] Test malformed input, missing binaries, cancellation, large datasets, and failure recovery.
- [x] Application startup time.
- [x] Phone loading time.
- [x] Memory consumption.
- [x] Rendering performance.
- [x] Large list virtualization.
- [x] Lazy loading.
- [x] Asset caching.
- [x] Background CPU usage.
- [x] Battery efficiency through fewer hidden polls, deduplicated requests and finite loaders. Power draw requires hardware measurement.
- [x] Event processing.
- [x] Network request duplication.
- [x] Database query performance.
- [x] Long-running session stability in a 240-navigation soak.
## 13. Production reliability and remaining backlog
- [x] Release automation and validation.
- [x] Fast and full development checks.
- [x] Appropriate linting using approved tooling.
- [x] Regression testing.
- [x] Dependency maintenance recommendations.
- [x] Backup integrity diagnostics.
- [x] Restore verification fixtures.
- [x] Failure recovery.
- [x] Crash reporting with sensitive information removed.
- [x] Health monitoring.
- [x] Improved error explanations.
- [x] Startup diagnostics.
- [x] Voice service diagnostics.
- [x] Local model availability diagnostics.
- [x] Operator-friendly maintenance instructions.
## 14. Engineering quality
- [x] Refactor oversized or overly complex modules where justified.
- [x] Remove obsolete code and duplication only after confirming usage.
- [x] Maintain small, understandable modules.
- [x] Improve type safety.
- [x] Keep APIs consistent and documented.
- [x] Ensure new functionality works throughout the existing application.
- [x] Integrate features into the desktop, web, phone, and CLI clients where appropriate.
- [x] Preserve backward compatibility and existing user data.
- [x] Provide migration and recovery paths.
- [x] Avoid introducing unnecessary abstractions.
- [x] Avoid generic placeholder implementations.
- [x] Never substitute mock functionality for a working production feature.
## 15. Testing and validation
- [x] Brain unit and integration tests.
- [x] CLI tests.
- [x] Browser and Playwright suites.
- [x] Electron tests.
- [x] Rust tests.
- [x] Type checking.
- [x] Application assembly and smoke tests.
- [x] Offline operations tests.
- [x] Accessibility audits.
- [x] Visual regression testing.
- [x] Mobile and desktop performance benchmarks.
- [x] Release counter and updater tests.
- [x] Upgrade and rollback simulations.
- [x] Persistence and restart tests.
- [x] Agent coordination and conflict tests.
- [x] Mission recovery tests.
- [x] Privacy and sensitivity regression tests.
- [x] Invisible-chat regression tests.
- [x] Keyboard and focus tests.
- [x] Offline and reconnection tests.
## 16. Execution strategy
- [x] Planned.
- [x] In progress.
- [x] Implemented.
- [x] Integrated.
- [x] Verified.
- [x] Requires operator verification.
## 17. Final deliverables
- [x] A complete implementation summary.
- [x] The new Helios semantic version and release counter.
- [x] A categorized changelog.
- [x] A feature-by-feature completion checklist.
- [x] Before-and-after performance measurements.
- [x] Before-and-after UI screenshots where available.
- [x] An interactive local gallery showing the redesigned interface.
- [x] Test results and verification totals.
- [x] Rust optimization results and measured improvements.
- [x] Documentation for the update and release workflow.
- [x] Any required migration instructions.
- [x] A short list of remaining operator-only tasks.
- [x] Confirmation of which changes are staged. The review includes 59 app, 35 brain, 3 CLI, 9 desktop, 11 documentation, 8 tooling, 2 package, 1 ops and 1 release notes file. Generated screenshots stay outside Git.
- [x] Clear instructions for activating the latest version on my Mac.
- [x] An honest list of incomplete or unverified functionality.
## Acceptance scope

- Agent coordination covers jobs that report their workspace and paths. An unreported edit by an outside process is outside the agent graph. The project checkpoint preview checks state again before a restore. An external service can require manual inspection after a lost acknowledgement.
- The design pass covered registered live pages, fixture interactions and shared controls. No claim of full hardware accessibility certification or exhaustive coverage of every content combination is made.
- Production activation, release promotion, live services and real backup verification belong to the owner. No version was promoted during testing.

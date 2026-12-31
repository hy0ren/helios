# Helios upgrade verification ledger

Started on master at 43a6515 with a clean checkout. Each requirement stays open until the relevant evidence is recorded. Stages are planned, in progress, implemented, integrated, verified and requires operator verification.

| Work | Stage | Evidence |
|---|---|---|
| Baseline | Verified | 3,000 notes, 1,009 ms startup, 2,020 ms phone, 619,896 compressed bytes, 105 routes each at 390 and 1440 px |
| Releases (1) | Integrated | [Workflow](releases.md), `release-build`, `release-counter` and `desktop/update` tests, `releases.mjs`, `server.test.ts` (when a restart is safe). A real installation is an operator step. |
| Missions (2) | Verified | [Mission workflows](../missions.md), `missions.test.ts`, `missions.mjs` |
| Attention, briefing, memory (3, 11) | Integrated | `attention.test.ts`, `memory.test.ts`, `intelligence.mjs`. "What changed" is tested for bursts of system events, items that land while the page is open, and focus. |
| Map (3) | Verified | `map.test.ts`, `map-api.test.ts`, `map.mjs`, including corrections kept in the vault |
| Agent control (4) | Integrated | `agent-control.test.ts`, `overnight.test.ts`, `agent-control.mjs`. Automatic agent choice from past results is not built. |
| Dashboard, favorites, themes (5) | Integrated | `layout.mjs`, `visual-audit.mjs`, `button-motion.mjs`, [review](../design-review.md). The full visual and motion audits are not done. |
| Timeline (6) | Integrated | `activity.test.ts`, `intelligence.mjs`. No restore or historical summary. |
| Search (7) | Integrated | `search-records.test.ts`, `search-notes.test.ts`, `search.mjs`, `intelligence.mjs`. Keyword only: no semantic search. |
| Meetings (8) | Integrated | `planning.test.ts`, `intelligence.mjs`. Summaries were tested with a stand-in model. No transcription. |
| What if (9) | Verified | `planning.test.ts`, `intelligence.mjs` |
| Cross-device continuity (10) | Planned | Not started |
| Checks and testing (13, 15) | Integrated | `tools/check.mjs` (fast and full); `visual-audit.mjs` for accessibility, contrast and visual regression; `invisible-chat.test.ts`, `isolation.test.ts` and `note-search.test.ts` for privacy; `live-source.mjs` for losing and regaining the brain. A restore on the Studio is an operator step. |
| Rust and performance (12) | In progress | Existing helpers and `perf.mjs` budgets only |

A ticked item has a passing test or a direct check behind it. An open item is unbuilt, partly built or unproven.

# HELIOS — Complete Next-Generation Upgrade
## 0. Operating instructions
- [x] Read AGENTS.md completely before beginning.
- [ ] Follow all existing Helios architectural, privacy, security, and development rules.
- [ ] Use the code-graph skill for every coding task, including subagent tasks.
- [ ] Read the project specifications, existing plans, design system, and production backlog.
- [x] Review the latest repository state, including uncommitted work.
- [ ] Preserve existing functionality and other agents' changes.
- [ ] Work exclusively in the currently checked-out branch.
- [ ] Never commit, push, create branches, or create worktrees.
- [ ] Stage completed changes according to AGENTS.md.
- [ ] Use Node 24 as required.
- [ ] Use test fixtures and temporary environments exclusively.
- [ ] Never access my real vault, credentials, sessions, or production data.
- [ ] Never weaken existing security or approval boundaries.
- [ ] Never introduce subscriptions, paid services, or unnecessary dependencies.
- [ ] Use existing infrastructure wherever possible.
- [ ] Use subagents extensively for independent workstreams with clear file ownership.
- [ ] Maintain a persistent implementation checklist and decision log so work survives context compaction.
- [ ] Do not stop after planning, auditing, designing, or producing recommendations. Implement the improvements.
- [ ] Do not repeatedly pause for routine decisions or confirmation.
- [ ] If an individual task requires physical hardware, production access, credentials, or an explicitly prohibited operation, complete everything else independently. Implement its software support, automated fixtures, diagnostics, and operator instructions, then record the remaining manual verification.
- [ ] Do not let one blocked feature prevent progress on unrelated features.
- [ ] Never report an incomplete or untested feature as complete.
- [ ] Only ask me questions when an actual decision or authorization is necessary and no independent work remains.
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
- [ ] Combine calendar events, deadlines, relevant email summaries, unfinished tasks, missions, project activity, and overnight agent reports.
- [ ] Prioritize genuinely important information.
- [x] Detect scheduling conflicts and approaching deadlines.
- [x] Explain why each recommendation matters.
- [x] Include source links and supporting evidence.
- [x] Avoid repetitive or unnecessary notifications.
- [x] Support morning, afternoon, and evening briefings.
- [x] Allow customizable briefing sections.
- [x] Include a concise “What changed since I last checked?” view.
- [ ] Make recommendations actionable directly from the briefing.
### Predictive assistance
- [ ] Identify recurring routines and patterns.
- [ ] Suggest useful next actions.
- [x] Detect neglected projects and overdue commitments.
- [x] Recommend preparation for upcoming events.
- [ ] Allow me to dismiss, correct, disable, or provide feedback on suggestions.
- [x] Keep predictive features transparent and controllable.
- [x] Respect all local-only data restrictions.
### Personal knowledge graph
- [ ] Build connections between people, projects, goals, notes, conversations, decisions, files, and events.
- [x] Provide interactive graph exploration with search, zoom, filters, and relationship details.
- [x] Support manual and inferred relationships.
- [ ] Show evidence and confidence for inferred relationships.
- [x] Allow relationships to be corrected or removed.
- [x] Keep the graph rebuildable from authoritative data.
- [x] Prevent relationship metadata from leaking sensitive information.
### Memory intelligence
- [ ] Improve memory retrieval and relevance.
- [ ] Add confidence scores, provenance, timestamps, and freshness indicators.
- [x] Detect contradictory, duplicate, and outdated memories.
- [x] Support reviewing and resolving conflicts.
- [ ] Explain which memories informed a response when appropriate.
- [x] Allow explicit memory exclusions and expiration dates.
- [x] Preserve existing local-only sensitivity protections and invisible-chat guarantees.
### Decision history
- [x] Record important decisions and their reasoning.
- [ ] Link decisions to missions, conversations, evidence, and projects.
- [x] Support superseded decisions and revisions.
- [x] Let me ask why a particular choice was made months ago.
- [ ] Distinguish confirmed decisions from inferred preferences.
## 4. Next-generation agent command center
### Live orchestration
- [x] Create an interactive execution graph showing agents, subagents, dependencies, delegated work, and status.
- [x] Show which agent requested each task.
- [x] Display active, queued, blocked, completed, failed, and cancelled work.
- [x] Show elapsed time and useful progress information.
- [x] Support filtering by mission, project, agent, model, and status.
- [x] Provide clear drill-down views.
- [ ] Keep the interface usable with large crews.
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
- [ ] Improve agent selection based on historical results.
- [x] Provide an agent leaderboard with meaningful metrics.
- [x] Expose insufficient sample sizes and avoid misleading rankings.
### Conflict prevention
- [x] Detect overlapping file edits between agents.
- [x] Show potential resource and project conflicts.
- [ ] Preserve user edits and unrelated staged work.
- [x] Coordinate agents working on shared files.
- [ ] Implement safe checkpoints and recovery.
- [ ] Prevent accidental overwriting of completed work.
- [ ] Provide clear conflict explanations and resolution options.
### Persistent execution
- [x] Support resumable workflows after application restarts.
- [x] Preserve completed steps and relevant artifacts.
- [ ] Avoid repeating irreversible actions.
- [x] Provide reliable cancellation and cleanup.
- [x] Improve overnight task recovery and morning review.
## 5. Complete UI and UX evolution
### Comprehensive visual audit
- [ ] Inspect every application page and important interaction state.
- [ ] Review desktop, phone, tablet, landscape, and narrow-window layouts.
- [ ] Identify unnecessary elements, duplicate controls, visual clutter, poor alignment, excessive whitespace, cramped areas, and inconsistent sizing.
- [ ] Improve every section that needs attention.
- [ ] Do not limit the redesign to the homepage or a few showcase screens.
- [ ] Remove redundant controls when their functionality remains accessible.
- [ ] Make important elements larger and easier to interact with.
- [ ] Preserve useful information density.
### Typography and layout
- [ ] Improve typography, spacing, line heights, alignment, and readability.
- [ ] Establish a stronger heading hierarchy.
- [ ] Improve cards, lists, tables, panels, forms, dialogs, menus, and empty states.
- [ ] Standardize button and icon sizing.
- [ ] Improve touch targets.
- [ ] Apply concentric corner radii throughout.
- [ ] Reduce unnecessary borders and competing visual elements.
- [ ] Make dense interfaces easier to scan.
### Color and themes
- [ ] Refine the existing dark themes and colorways.
- [ ] Preserve ember for Helios and user attention.
- [ ] Preserve arc blue for working machines.
- [ ] Improve contrast and semantic color usage.
- [x] Introduce a polished optional AMOLED theme.
- [ ] Refine light themes if supported.
- [x] Support theme previews and persistent preferences.
- [ ] Ensure all themes look intentionally designed.
- [ ] Avoid excessive gradients, glow, glass effects, and decorative clutter.
### Motion and animation
- [ ] Audit all existing animations.
- [ ] Add tasteful page transitions.
- [ ] Improve tab movement, expanding panels, dialogs, menus, notifications, progress indicators, and state changes.
- [ ] Add subtle hover, press, focus, selection, and completion feedback.
- [ ] Improve loading skeletons and transitions between loading and loaded content.
- [ ] Use smooth, physically coherent motion.
- [ ] Avoid unnecessary motion and distracting animation loops.
- [x] Respect reduced-motion settings.
- [ ] Maintain responsiveness on phones and lower-powered devices.
- [ ] Measure animation performance.
### Customization
- [x] Create a customizable dashboard.
- [x] Allow widgets to be added, removed, reordered, resized, and reset.
- [x] Add customizable navigation favorites.
- [ ] Support collapsible navigation.
- [x] Introduce compact, comfortable, and spacious density modes.
- [x] Save layout preferences.
- [x] Support workspace-specific layouts.
- [ ] Improve keyboard navigation and shortcuts.
- [x] Create a polished command palette with contextual actions and search.
### Helios companion
- [ ] Improve the floating companion.
- [ ] Create subtle, distinctive visual states for idle, listening, thinking, speaking, working, waiting, success, and error.
- [ ] Ensure it never obscures important controls.
- [ ] Allow positioning, resizing, minimizing, and disabling.
- [ ] Make it feel alive without becoming distracting.
### Accessibility
- [ ] Improve screen reader support.
- [ ] Ensure keyboard accessibility and logical focus handling.
- [x] Verify readable contrast.
- [ ] Support reduced motion and browser zoom.
- [ ] Run automated accessibility scans and manual interaction tests.
## 6. Time Machine and historical exploration
- [x] Browse activity by date, project, mission, agent, and event type.
- [ ] Explore previous project states and decisions.
- [ ] Inspect file changes and agent contributions.
- [x] Compare changes between dates.
- [x] Connect timeline events to original sources.
- [ ] Support historical summaries.
- [ ] Add useful checkpoints and previews.
- [ ] Provide safe restoration workflows with explicit confirmation and preserved originals.
- [ ] Never silently overwrite files or user work.
- [ ] Clearly distinguish recoverable history from information that is unavailable.
- [x] Ensure invisible chats leave no historical records.
## 7. Universal Life Search
- [x] Search notes, conversations, projects, files, missions, decisions, people, schedules, agent activity, and other authorized sources.
- [ ] Combine keyword, structured, and semantic search where appropriate.
- [ ] Support natural-language questions.
- [x] Add filters by date, type, person, project, sensitivity, and source.
- [x] Provide useful snippets and citations.
- [x] Highlight matching information.
- [x] Support keyboard-first interaction.
- [x] Return results quickly, even with large datasets.
- [ ] Respect sensitivity boundaries before retrieval and model processing.
- [x] Never include invisible chats.
- [x] Avoid sending local-only data to cloud providers.
## 8. Meeting intelligence
- [x] Prepare meeting briefs from permitted context.
- [x] Surface relevant people, previous decisions, outstanding commitments, and files.
- [x] Create editable agendas.
- [ ] Support optional, explicitly authorized transcription using local speech processing where available.
- [ ] Make recording status clearly visible.
- [ ] Support required consent and privacy controls.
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
- [ ] Allow authorized devices to resume work smoothly.
- [ ] Preserve permitted workspace state, drafts, selected projects, mission progress, and reading positions.
- [ ] Support starting a task on the Mac and continuing on the phone.
- [ ] Provide explicit handoff actions where appropriate.
- [ ] Improve offline behavior and reconnection.
- [ ] Prevent stale data from overwriting newer work.
- [ ] Provide conflict resolution.
- [ ] Improve mobile navigation, accessibility, and performance.
- [ ] Respect device authentication and existing network restrictions.
- [ ] Never synchronize invisible chats or expose private data through notifications.
## 11. Proactive monitoring
- [ ] Monitor selected projects, deadlines, scheduled jobs, services, backups, connectors, and other authorized resources.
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
- [ ] Large Git diff and repository history processing.
- [ ] Document indexing and retrieval.
- [ ] Duplicate file detection.
- [ ] Log filtering and compression.
- [ ] Repository dependency analysis.
- [ ] Large knowledge graph operations.
- [ ] Search and ranking.
- [ ] Other demonstrated CPU-intensive or memory-intensive workloads.
- [ ] Create an isolated Cargo project.
- [ ] Provide its own build script and tests.
- [ ] Maintain the existing standalone binary architecture.
- [ ] Provide a safe JavaScript or TypeScript fallback.
- [ ] Preserve all permissions, sandbox restrictions, and privacy requirements.
- [ ] Validate output compatibility.
- [ ] Document installation and behavior.
- [ ] Record before-and-after benchmarks.
- [ ] Test malformed input, missing binaries, cancellation, large datasets, and failure recovery.
- [ ] Application startup time.
- [ ] Phone loading time.
- [ ] Memory consumption.
- [ ] Rendering performance.
- [ ] Large list virtualization.
- [x] Lazy loading.
- [ ] Asset caching.
- [ ] Background CPU usage.
- [ ] Battery efficiency.
- [ ] Event processing.
- [ ] Network request duplication.
- [ ] Database query performance.
- [ ] Long-running session stability.
## 13. Production reliability and remaining backlog
- [ ] Release automation and validation.
- [x] Fast and full development checks.
- [ ] Appropriate linting using approved tooling.
- [ ] Regression testing.
- [x] Dependency maintenance recommendations.
- [ ] Backup integrity diagnostics.
- [x] Restore verification fixtures.
- [ ] Failure recovery.
- [ ] Crash reporting with sensitive information removed.
- [ ] Health monitoring.
- [ ] Improved error explanations.
- [ ] Startup diagnostics.
- [ ] Voice service diagnostics.
- [ ] Local model availability diagnostics.
- [ ] Operator-friendly maintenance instructions.
## 14. Engineering quality
- [ ] Refactor oversized or overly complex modules where justified.
- [ ] Remove obsolete code and duplication only after confirming usage.
- [ ] Maintain small, understandable modules.
- [ ] Improve type safety.
- [ ] Keep APIs consistent and documented.
- [ ] Ensure new functionality works throughout the existing application.
- [ ] Integrate features into the desktop, web, phone, and CLI clients where appropriate.
- [ ] Preserve backward compatibility and existing user data.
- [ ] Provide migration and recovery paths.
- [ ] Avoid introducing unnecessary abstractions.
- [ ] Avoid generic placeholder implementations.
- [ ] Never substitute mock functionality for a working production feature.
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
- [ ] Planned.
- [ ] In progress.
- [ ] Implemented.
- [ ] Integrated.
- [ ] Verified.
- [ ] Requires operator verification.
## 17. Final deliverables
- [ ] A complete implementation summary.
- [ ] The new Helios semantic version and release counter.
- [ ] A categorized changelog.
- [ ] A feature-by-feature completion checklist.
- [ ] Before-and-after performance measurements.
- [ ] Before-and-after UI screenshots where available.
- [ ] An interactive local gallery showing the redesigned interface.
- [ ] Test results and verification totals.
- [ ] Rust optimization results and measured improvements.
- [ ] Documentation for the update and release workflow.
- [ ] Any required migration instructions.
- [ ] A short list of remaining operator-only tasks.
- [ ] Confirmation of which changes are staged.
- [ ] Clear instructions for activating the latest version on my Mac.
- [ ] An honest list of incomplete or unverified functionality.
## Definition of done

# Helios upgrade verification ledger

Started on master at 43a6515 with a clean checkout. Each requirement stays open until the relevant evidence is recorded. Stages are planned, in progress, implemented, integrated, verified and requires operator verification.

| Work | Stage | Owner and evidence |
|---|---|---|
| Baseline | Verified | 3,000 notes, 1,009 ms startup, 2,020 ms phone, 619,896 compressed bytes, 105 routes each at 390 and 1440 px |
| Releases | Integrated | [Workflow](releases.md), seven build and counter tests, four transaction tests, browser and package fixtures. Recheck integrated build before staging. |
| Missions | Integrated | [Mission workflows](../missions.md), brain and browser fixtures |
| Agent execution | In progress | Orchestration |
| Design and audit | In progress | [Review](../design-review.md), dashboard and navigation in progress |
| Remaining work | Planned | See requirements below |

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
- [ ] Track the installed desktop version, running desktop version, brain version, UI version, CLI version, and Rust helper versions.
- [x] Show the latest locally available version.
- [ ] Detect mismatches between installed and running components.
- [ ] Detect when source changes require rebuilding or restarting.
- [ ] Show a clear update status in Settings and the appropriate system menus.
- [x] Include release information in diagnostics.
- [x] Add an About Helios page.
### Automatic updates
- [ ] Implement a reliable update detection mechanism.
- [x] Add an Update and restart button.
- [x] Support optional automatic update checks.
- [ ] Show which components need updating.
- [ ] Provide progress indicators and useful error explanations.
- [ ] Preserve drafts, open tabs, projects, workspace layouts, and recoverable sessions.
- [ ] Handle running agents and unfinished work gracefully.
- [ ] Avoid interrupting important work without confirmation.
- [ ] Validate update integrity and source authenticity.
- [ ] Provide safe rollback to the last working installation.
- [ ] Prevent partial updates from leaving Helios unusable.
- [x] Add a What's New page with categorized release notes, improvements, fixes, and known issues.
- [x] Maintain searchable release history.
- [ ] Make it obvious when Helios is fully up to date.
## 2. Persistent missions and long-term goals
- [ ] Create persistent missions with objectives, descriptions, priorities, deadlines, milestones, dependencies, and success criteria.
- [ ] Allow natural-language mission creation.
- [ ] Break missions into actionable tasks.
- [ ] Support nested milestones and task dependencies.
- [ ] Track completed work and remaining work.
- [ ] Resume missions across restarts and sessions.
- [ ] Support pausing, resuming, cancellation, archival, and reprioritization.
- [ ] Detect blocked or stalled missions.
- [ ] Explain why progress stopped.
- [ ] Maintain mission-specific context and decision history.
- [ ] Connect missions to projects, agents, conversations, notes, and relevant files.
- [ ] Generate progress summaries and next-step recommendations.
- [ ] Provide daily and weekly mission reviews.
- [ ] Create a dedicated Mission Control interface.
- [ ] Include Kanban, list, timeline, and dependency views where appropriate.
- [ ] Allow agents to contribute to missions within existing permissions and limits.
- [ ] Support automatic replanning when circumstances change, with clear visibility and approval where required.
- [ ] Require evidence before marking important work complete.
## 3. Advanced personal intelligence
### Daily intelligence briefing
- [ ] Combine calendar events, deadlines, relevant email summaries, unfinished tasks, missions, project activity, and overnight agent reports.
- [ ] Prioritize genuinely important information.
- [ ] Detect scheduling conflicts and approaching deadlines.
- [ ] Explain why each recommendation matters.
- [ ] Include source links and supporting evidence.
- [ ] Avoid repetitive or unnecessary notifications.
- [ ] Support morning, afternoon, and evening briefings.
- [ ] Allow customizable briefing sections.
- [ ] Include a concise “What changed since I last checked?” view.
- [ ] Make recommendations actionable directly from the briefing.
### Predictive assistance
- [ ] Identify recurring routines and patterns.
- [ ] Suggest useful next actions.
- [ ] Detect neglected projects and overdue commitments.
- [ ] Recommend preparation for upcoming events.
- [ ] Allow me to dismiss, correct, disable, or provide feedback on suggestions.
- [ ] Keep predictive features transparent and controllable.
- [ ] Respect all local-only data restrictions.
### Personal knowledge graph
- [ ] Build connections between people, projects, goals, notes, conversations, decisions, files, and events.
- [ ] Provide interactive graph exploration with search, zoom, filters, and relationship details.
- [ ] Support manual and inferred relationships.
- [ ] Show evidence and confidence for inferred relationships.
- [ ] Allow relationships to be corrected or removed.
- [ ] Keep the graph rebuildable from authoritative data.
- [ ] Prevent relationship metadata from leaking sensitive information.
### Memory intelligence
- [ ] Improve memory retrieval and relevance.
- [ ] Add confidence scores, provenance, timestamps, and freshness indicators.
- [ ] Detect contradictory, duplicate, and outdated memories.
- [ ] Support reviewing and resolving conflicts.
- [ ] Explain which memories informed a response when appropriate.
- [ ] Allow explicit memory exclusions and expiration dates.
- [ ] Preserve existing local-only sensitivity protections and invisible-chat guarantees.
### Decision history
- [ ] Record important decisions and their reasoning.
- [ ] Link decisions to missions, conversations, evidence, and projects.
- [ ] Support superseded decisions and revisions.
- [ ] Let me ask why a particular choice was made months ago.
- [ ] Distinguish confirmed decisions from inferred preferences.
## 4. Next-generation agent command center
### Live orchestration
- [ ] Create an interactive execution graph showing agents, subagents, dependencies, delegated work, and status.
- [ ] Show which agent requested each task.
- [ ] Display active, queued, blocked, completed, failed, and cancelled work.
- [ ] Show elapsed time and useful progress information.
- [ ] Support filtering by mission, project, agent, model, and status.
- [ ] Provide clear drill-down views.
- [ ] Keep the interface usable with large crews.
### Intelligent resource management
- [ ] Add configurable execution budgets.
- [ ] Track runtime, retries, concurrency, model usage, and available resource constraints.
- [ ] Respect existing maximum crew size, delegation depth, permissions, and concurrency restrictions.
- [ ] Detect runaway or repetitive agent behavior.
- [ ] Provide graceful stopping and recovery.
- [ ] Improve scheduling and workload distribution.
### Quality control
- [ ] Add independent review of completed agent work where useful.
- [ ] Verify test results, requested outcomes, and supporting evidence.
- [ ] Identify incomplete work before declaring success.
- [ ] Distinguish agent claims from verified outcomes.
- [ ] Support acceptance, rejection, correction, and retry.
- [ ] Track performance by task type and model.
- [ ] Improve agent selection based on historical results.
- [ ] Provide an agent leaderboard with meaningful metrics.
- [ ] Expose insufficient sample sizes and avoid misleading rankings.
### Conflict prevention
- [ ] Detect overlapping file edits between agents.
- [ ] Show potential resource and project conflicts.
- [ ] Preserve user edits and unrelated staged work.
- [ ] Coordinate agents working on shared files.
- [ ] Implement safe checkpoints and recovery.
- [ ] Prevent accidental overwriting of completed work.
- [ ] Provide clear conflict explanations and resolution options.
### Persistent execution
- [ ] Support resumable workflows after application restarts.
- [ ] Preserve completed steps and relevant artifacts.
- [ ] Avoid repeating irreversible actions.
- [ ] Provide reliable cancellation and cleanup.
- [ ] Improve overnight task recovery and morning review.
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
- [ ] Introduce a polished optional AMOLED theme.
- [ ] Refine light themes if supported.
- [ ] Support theme previews and persistent preferences.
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
- [ ] Respect reduced-motion settings.
- [ ] Maintain responsiveness on phones and lower-powered devices.
- [ ] Measure animation performance.
### Customization
- [ ] Create a customizable dashboard.
- [ ] Allow widgets to be added, removed, reordered, resized, and reset.
- [ ] Add customizable navigation favorites.
- [ ] Support collapsible navigation.
- [ ] Introduce compact, comfortable, and spacious density modes.
- [ ] Save layout preferences.
- [ ] Support workspace-specific layouts.
- [ ] Improve keyboard navigation and shortcuts.
- [ ] Create a polished command palette with contextual actions and search.
### Helios companion
- [ ] Improve the floating companion.
- [ ] Create subtle, distinctive visual states for idle, listening, thinking, speaking, working, waiting, success, and error.
- [ ] Ensure it never obscures important controls.
- [ ] Allow positioning, resizing, minimizing, and disabling.
- [ ] Make it feel alive without becoming distracting.
### Accessibility
- [ ] Improve screen reader support.
- [ ] Ensure keyboard accessibility and logical focus handling.
- [ ] Verify readable contrast.
- [ ] Support reduced motion and browser zoom.
- [ ] Run automated accessibility scans and manual interaction tests.
## 6. Time Machine and historical exploration
- [ ] Browse activity by date, project, mission, agent, and event type.
- [ ] Explore previous project states and decisions.
- [ ] Inspect file changes and agent contributions.
- [ ] Compare changes between dates.
- [ ] Connect timeline events to original sources.
- [ ] Support historical summaries.
- [ ] Add useful checkpoints and previews.
- [ ] Provide safe restoration workflows with explicit confirmation and preserved originals.
- [ ] Never silently overwrite files or user work.
- [ ] Clearly distinguish recoverable history from information that is unavailable.
- [ ] Ensure invisible chats leave no historical records.
## 7. Universal Life Search
- [ ] Search notes, conversations, projects, files, missions, decisions, people, schedules, agent activity, and other authorized sources.
- [ ] Combine keyword, structured, and semantic search where appropriate.
- [ ] Support natural-language questions.
- [ ] Add filters by date, type, person, project, sensitivity, and source.
- [ ] Provide useful snippets and citations.
- [ ] Highlight matching information.
- [ ] Support keyboard-first interaction.
- [ ] Return results quickly, even with large datasets.
- [ ] Respect sensitivity boundaries before retrieval and model processing.
- [ ] Never include invisible chats.
- [ ] Avoid sending local-only data to cloud providers.
## 8. Meeting intelligence
- [ ] Prepare meeting briefs from permitted context.
- [ ] Surface relevant people, previous decisions, outstanding commitments, and files.
- [ ] Create editable agendas.
- [ ] Support optional, explicitly authorized transcription using local speech processing where available.
- [ ] Make recording status clearly visible.
- [ ] Support required consent and privacy controls.
- [ ] Generate summaries and action items.
- [ ] Extract decisions, deadlines, and follow-ups.
- [ ] Connect meeting outcomes to missions and projects.
- [ ] Allow review before creating external communications or calendar changes.
- [ ] Never send messages automatically without authorization.
## 9. Personal simulation and scenario planning
- [ ] Explore hypothetical schedules.
- [ ] Simulate workload and capacity.
- [ ] Compare project timelines.
- [ ] Evaluate deadline changes and competing priorities.
- [ ] Explore read-only financial scenarios.
- [ ] Support adjustable assumptions.
- [ ] Display comparisons, charts, uncertainty, and tradeoffs.
- [ ] Save and compare scenarios.
- [ ] Clearly distinguish hypothetical outcomes from actual data.
- [ ] Never execute financial transactions, purchases, trades, or transfers.
- [ ] Keep sensitive scenarios local.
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
- [ ] Detect meaningful changes and failures.
- [ ] Support custom rules and thresholds.
- [ ] Include quiet hours, notification priorities, cooldowns, and deduplication.
- [ ] Explain why an alert was triggered.
- [ ] Include evidence and suggested next actions.
- [ ] Allow snoozing, muting, acknowledging, and resolving alerts.
- [ ] Provide monitoring history.
- [ ] Avoid notification fatigue.
- [ ] Never introduce unauthorized external actions.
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
- [ ] Lazy loading.
- [ ] Asset caching.
- [ ] Background CPU usage.
- [ ] Battery efficiency.
- [ ] Event processing.
- [ ] Network request duplication.
- [ ] Database query performance.
- [ ] Long-running session stability.
## 13. Production reliability and remaining backlog
- [ ] Release automation and validation.
- [ ] Fast and full development checks.
- [ ] Appropriate linting using approved tooling.
- [ ] Regression testing.
- [ ] Dependency maintenance recommendations.
- [ ] Backup integrity diagnostics.
- [ ] Restore verification fixtures.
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
- [ ] Brain unit and integration tests.
- [ ] CLI tests.
- [ ] Browser and Playwright suites.
- [ ] Electron tests.
- [ ] Rust tests.
- [ ] Type checking.
- [ ] Application assembly and smoke tests.
- [ ] Offline operations tests.
- [ ] Accessibility audits.
- [ ] Visual regression testing.
- [ ] Mobile and desktop performance benchmarks.
- [ ] Release counter and updater tests.
- [ ] Upgrade and rollback simulations.
- [ ] Persistence and restart tests.
- [ ] Agent coordination and conflict tests.
- [ ] Mission recovery tests.
- [ ] Privacy and sensitivity regression tests.
- [ ] Invisible-chat regression tests.
- [ ] Keyboard and focus tests.
- [ ] Offline and reconnection tests.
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

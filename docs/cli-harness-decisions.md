# CLI harness decisions

The Part A harness runs in the brain. Terminal clients reconnect to ordered durable events; closing a terminal does not cancel work. The canonical session journal and transcript live in the vault; the SQLite index is a cache. A brain restart marks unfinished turns interrupted rather than replaying effects.

## Tool authority

Helios owns filesystem and command execution for every model. The project and explicitly added directories define scope. Protected credentials, Helios internals and permission settings remain unavailable to model tools. Modes are `default`, `acceptEdits` and `plan`; saved rules cannot relax a mode ceiling or a protected exclusion.

On macOS, commands and filesystem workers run under a default-deny kernel sandbox. Filesystem workers prevent a directory swapped after validation from redirecting reads or writes outside scope. Commands have no network, Keychain or unrelated process access. Runtime reads are limited to system paths and discovered Node executable/library files. Unsupported platforms or runtimes fail closed. Grep uses a bounded directory walk inside the same confined worker; a host-side ripgrep subprocess is deliberately avoided.

Shell syntax checks reject recognizable forbidden commands before asking. Kernel confinement still applies after approval. Networked installation, sending, publishing, money actions and the Part B tools are outside Part A. A saved permission is not authority to bypass these exclusions.

## Subscription models

Claude and Codex are used only through the installed subscription CLIs. Their native tools stay disabled using the hardened Phase 2 adapter profiles. Each invocation uses an isolated empty working directory and receives explicit eligible context. The model proposes a bounded JSON tool request; Helios validates it, checks scope and permissions, executes the owned tool and supplies the eligible result to the next model invocation.

This adapts the original plan's native headless sessions: it costs extra invocations and tokens per tool step, and does not pass opaque provider session state through. It keeps one permission boundary across local and subscription models. Native tools must not be enabled merely to improve speed.

Sensitivity can only increase during a session. Private context requires a local model before any subsequent provider call. Summary-level context (email, calendar) keeps the harness on local models: there is no local reduction step for tool loops yet, so raw email and calendar content never reaches a subscription model. Filesystem authority overlapping a vault is conservatively local to cover files changing during access. Models cannot change their own mode, scope, backend or saved permissions.

## Turn results

The brain, not the model, decides how a turn ended: every turn closes with `done {outcome: success | error | permission_denied | interrupted, deniedTools?}`. A refused tool stays recorded even if the model then writes a final answer. Print mode is an immutable session policy set at creation, not a fourth mode: an ask is refused immediately without a prompt. Permission ids are single-use per session, so a late answer cannot approve a later request.

The terminal UI is plain `.ts` using `React.createElement` (Ink 6, React 19), which avoids a JSX/TSX loader under Node's type stripping.

## Verification boundary

Automated checks use temporary vaults, sockets, fake providers and synthetic protected data. Real model quality, Keychain operations and operator installation are separate manual checks. During initial CLI verification a worker accidentally ran status without a temporary socket; the default brain returned 404. No personal content was printed or written, and subsequent verification explicitly pins temporary sockets.

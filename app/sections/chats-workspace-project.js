/* Project windows for the Chats workspace: a brain harness session (a folder, tools, permission prompts, subagents),
   and watch-only windows on one subagent's steps. The brain holds all authority; these windows show and ask. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.workspace) return;
  const esc = H.h.esc, BASE = '/api/harness/sessions', GONE = "That subagent isn't running any more.";
  const MODES = [['default', 'Ask first'], ['acceptEdits', 'Accept edits'], ['plan', 'Plan only']];
  const TOOLS = ['Cursor', 'OpenCode', 'Hermes', 'Antigravity'], OWN = 'Works on its own';   /* the brain gates these on a granted folder */
  const own = b => TOOLS.includes(b);
  const displacedDrafts = new Map();
  let list = [], count = 0;
  const folder = p => String(p || '').split('/').filter(Boolean).pop() || String(p || '');
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
  const turnLabel = text => text.trim().replace(/\s+/g, ' ').slice(0, 80);
  const record = id => H.data.list('chats').find(c => c.id === id);
  const displayTitle = session => record(session.id)?.title || session.title;
  const isProject = id => list.some(s => s.id === id) || record(id)?.type === 'harness';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const arg = input => {
    const i = input && typeof input === 'object' ? input : {}, v = ['file_path', 'path', 'command', 'pattern', 'query', 'message'].map(k => i[k]).find(x => typeof x === 'string') ?? JSON.stringify(input ?? {});
    return v.length > 120 ? v.slice(0, 119) + '…' : v;
  };
  /* "Asked <title>", "Opened <title>"…: a row about another window focuses it, or opens it to the right.
     An open learns its window from the result; a refused one stays disabled. */
  const VERBS = { ask_session: 'Asked', open_session: 'Opened', wait_session: 'Waited for', read_session: 'Read', stop_session: 'Stopped' };
  const other = e => {
    const b = el('button', 'ws-asked', `${VERBS[e.name]} ${e.title || 'a window'}`);
    b.type = 'button'; b.dataset.id = String(e.input?.session || ''); b.disabled = !b.dataset.id;
    b.onclick = () => H.workspace.open({ kind: 'project', id: b.dataset.id }, 'right');
    return b;
  };
  const otherArg = e => e.name === 'open_session' ? `${e.input?.harness} · ${folder(e.input?.folder)}` : e.name === 'ask_session' ? arg(e.input) : '';
  /* read_session's JSON (cut at 200 characters) as "State: answer" */
  const readLine = s => {
    const st = /"state":"([^"]*)"/.exec(s), an = /"answer":"((?:[^"\\]|\\.)*)/.exec(s);
    if (!st) return s;
    let a = an ? an[1] : '';
    try { a = JSON.parse(`"${a}"`); } catch { /* cut mid-escape: as is */ }
    return cap(st[1]) + (a ? ': ' + a : '');
  };

  /* a draft box in a dock: Enter sends, Shift+Enter breaks the line, a failed send puts the text back. Returns appendDraft. */
  function composer(dock, placeholder, post, history) {
    const n = ++count;
    dock.innerHTML = `<div class="composer chat-compose"><div class="comp-input"><label class="sr-only" for="ws-pin-${n}">Message</label><textarea id="ws-pin-${n}" rows="1"></textarea>` +
      `<button class="round-btn send" type="button" aria-label="Send" data-tip="Send">${H.icon('arrow-up')}</button></div></div>`;
    const ta = dock.querySelector('textarea'), grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
    let recalled = -1, recallCaret = 0;
    ta.placeholder = placeholder;
    function send() {
      const text = ta.value.trim();
      if (!text) { ta.focus(); return; }
      recalled = -1; ta.value = ''; grow();
      post(text).catch(e => { H.toast(e.message); if (!ta.value) { ta.value = text; grow(); } });
    }
    ta.addEventListener('input', () => { recalled = -1; grow(); });
    ta.addEventListener('keydown', e => {
      if (e.isComposing) return;
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); return; }
      if (!history || e.altKey || e.shiftKey || e.metaKey || e.ctrlKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      const up = e.key === 'ArrowUp';
      if (recalled === -1 && (!up || ta.value)) return;
      const caret = ta.selectionStart;
      if (caret !== ta.selectionEnd || caret !== recallCaret && caret !== (up ? 0 : ta.value.length)) return;
      const prompts = history();
      const next = recalled === -1 ? prompts.length - 1 : recalled + (up ? -1 : 1);
      if (!prompts.length) return;
      e.preventDefault();
      if (next < 0) return;
      recalled = next < prompts.length ? next : -1;
      ta.value = prompts[recalled] || '';
      recallCaret = up ? 0 : ta.value.length;
      ta.setSelectionRange(recallCaret, recallCaret);
      grow();
    });
    dock.querySelector('.send').addEventListener('click', send);
    return (text, focus = true) => { recalled = -1; ta.value += text; grow(); if (focus) ta.focus(); };
  }

  function installPromptStash(dock, id, appendDraft) {
    const url = `${BASE}/${id}/stashes`, ta = dock.querySelector('textarea');
    const button = el('button', 'round-btn');
    button.type = 'button';
    button.innerHTML = H.icon('archive');
    button.setAttribute('aria-label', 'Saved prompts');
    button.setAttribute('aria-haspopup', 'dialog');
    button.dataset.tip = 'Saved prompts';
    dock.querySelector('.send').before(button);
    let busy = false;
    async function run(action) {
      if (busy) return;
      busy = true;
      try { await action(); }
      catch (error) { H.toast(error.message); }
      finally { busy = false; }
    }
    async function save() {
      const text = ta.value;
      if (!text.trim()) return;
      await H.call('POST', url, { text });
      if (ta.value === text) {
        ta.value = '';
        ta.dispatchEvent(new Event('input'));
      }
      H.toast('Prompt saved');
    }
    async function restore(entry, dialog) {
      if (!ta.isConnected) return;
      const text = (ta.value ? '\n\n' : '') + entry.text;
      if (ta.value.length + text.length > 200_000) throw Error('The restored prompt would make this draft too long.');
      if (dialog) {
        dialog.addEventListener('close', () => ta.focus(), { once: true });
        dialog.close();
      }
      appendDraft(text, !dialog);
      try { await H.call('POST', url + '/' + entry.id, {}); }
      catch { H.toast('Prompt restored. The saved copy could not be removed.'); }
    }
    async function show(quick = false) {
      if (quick && ta.value.trim()) { await save(); return; }
      const entries = await H.call('GET', url);
      if (!button.isConnected || !button.closest('.ws-win')?.classList.contains('focus')) return;
      if (quick && entries.length === 1) { await restore(entries[0]); return; }
      H.openDialog({
        title: 'Saved prompts', submit: 'Close',
        fields: '<div class="ws-stash-list"></div>',
        init(dialog) {
          dialog.querySelector('[data-cancel]').hidden = true;
          const list = dialog.querySelector('.ws-stash-list');
          if (ta.value.trim()) {
            const action = el('button', 'btn sm', 'Save current draft');
            action.type = 'button';
            action.onclick = () => run(async () => { await save(); dialog.close(); });
            list.appendChild(action);
          }
          if (!entries.length) list.appendChild(el('p', 'faint', 'No saved prompts'));
          for (const entry of entries) {
            const row = el('div', 'ws-stash-entry'), label = turnLabel(entry.text);
            const actions = el('div', 'ws-stash-actions');
            const use = el('button', 'btn sm', 'Restore');
            use.type = 'button';
            use.setAttribute('aria-label', 'Restore ' + label);
            use.onclick = () => run(() => restore(entry, dialog));
            const remove = el('button', 'btn sm', 'Remove');
            remove.type = 'button';
            remove.setAttribute('aria-label', 'Remove ' + label);
            remove.onclick = () => {
              remove.textContent = 'Confirm removal';
              remove.setAttribute('aria-label', 'Confirm removal of ' + label);
              remove.onclick = () => run(async () => {
                await H.call('POST', url + '/' + entry.id, {});
                row.remove();
                if (!list.querySelector('.ws-stash-entry')) list.appendChild(el('p', 'faint', 'No saved prompts'));
                dialog.querySelector('[type=submit]').focus();
              });
            };
            actions.append(use, remove);
            row.append(el('p', null, label), actions);
            list.appendChild(row);
          }
        },
        onSubmit: () => true
      });
    }
    button.onclick = () => run(() => show());
    dock.addEventListener('keydown', e => {
      if (e.isComposing || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (!e.repeat) void run(() => show(true));
    });
  }

  /* replay then follow a session's events, every window's over one connection (H.mux) */
  let mux = null;
  function follow(id, onEvent, gone) {
    mux = mux || H.mux(BASE.replace('/sessions', '/events'), 's');
    const stop = mux.follow(id, 0, (event, e) => { if (event === 'gone') gone(); else onEvent(e); });
    return { reconnect: () => mux.reconnect(), stop };
  }

  /* one log's rows, shared by project and subagent windows; every model and tool string goes in as text */
  function writer(log, inlineDiffs = true) {
    const tools = new Map();
    const w = {
      stick(fn) { const near = log.scrollHeight - log.scrollTop - log.clientHeight < 80; fn(); if (near) log.scrollTop = log.scrollHeight; },
      add: n => { log.appendChild(n); return n; },
      /* label replaces the turn's "You" or "Helios" ("From <title>", "Task", a subagent's role); CSS shows it as text */
      /* Helios's and a subagent's words render as Markdown (H.markdown builds nodes, never HTML); Daniel's and "From" turns stay text */
      entry(role, text, label) {
        const n = el('div', 'entry ' + role);
        if (role === 'ai') { n.dataset.wsReply = ''; H.markdown(n, text, true); } else n.appendChild(el('p', null, text));
        if (label) n.dataset.label = label;
        return w.add(n);
      },
      say: (reply, v) => H.markdown(reply, reply._md + v),
      line: (text, cls) => w.add(el('p', 'ws-line' + (cls ? ' ' + cls : ''), text)),
      tool(e) {
        const row = el('div', 'ws-tool'), head = el('div', 'ws-tool-h');
        const talk = VERBS[e.name];
        head.append(talk ? other(e) : el('b', null, e.name), el('span', 'ws-arg', talk ? otherArg(e) : arg(e.input)), el('span', 'ws-sum faint'));
        row.appendChild(head); row.dataset.name = e.name; tools.set(e.turnId + ':' + e.id, row);
        return w.add(row);
      },
      result(e) {
        const row = tools.get(e.turnId + ':' + e.id);
        if (!row) return;
        const name = row.dataset.name, b = row.querySelector('.ws-asked');
        if (b && e.session) { b.dataset.id = e.session; b.disabled = false; }
        row.querySelector('.ws-sum').textContent = e.ok && name === 'open_session' ? 'Started' : e.ok && name === 'read_session' ? readLine(e.summary) : e.summary || (e.ok ? 'Done' : 'Failed');
        row.classList.toggle('fail', !e.ok);
        if (e.diff && (inlineDiffs || !e.ok)) { const d = el('details', 'ws-diff'); d.append(el('summary', null, 'Changes'), el('pre', null, e.diff)); row.appendChild(d); }
      }
    };
    return w;
  }

  function patchView(patch) {
    const pre = el('pre');
    const lines = patch.split('\n', 3001);
    if (lines.length > 3000) { pre.textContent = patch; return pre; }
    let inHunk = false;
    for (const [i, line] of lines.entries()) {
      if (i) pre.append('\n');
      if (line.startsWith('diff --git ')) inHunk = false;
      if (line.startsWith('@@')) {
        inHunk = true;
        pre.append(el('span', 'ws-patch-hunk', line));
      } else if (inHunk && line.startsWith('+')) pre.append(el('span', 'ws-patch-add', line));
      else if (inHunk && line.startsWith('-')) pre.append(el('span', 'ws-patch-remove', line));
      else pre.append(line);
    }
    return pre;
  }

  function openGitReview(id) {
    const url = `${BASE}/${id}/git`;
    const baseLabel = ref => ref.replace(/^refs\/(heads|remotes)\//, '');
    let bases = [];
    function createWorktree(selection) {
      const options = selection
        ? `<option value="${esc(selection.commit)}">Commit ${esc(selection.commit.slice(0, 12))}</option>`
        : '<option value="HEAD">Current commit</option>' + bases.map(ref => `<option value="${esc(ref)}">${esc(baseLabel(ref))}</option>`).join('');
      const local = !selection && bases.some(ref => ref.startsWith('refs/heads/'));
      H.openDialog({
        title: 'Create worktree', submit: 'Create worktree',
        text: 'Creates a separate checkout in a sibling folder.',
        fields: '<label class="field"><span>Folder name</span><input class="input" name="name" maxlength="100" autocomplete="off" spellcheck="false"></label>' +
          '<label class="field"><span>Checkout</span><select class="input" name="checkout"><option value="detached">Detached HEAD</option><option value="new">New branch</option>' +
          (local ? '<option value="attach">Existing local branch</option>' : '') + '</select></label>' +
          `<label class="field"><span>Start from</span><select class="input" name="start">${options}</select></label>` +
          '<label class="field" hidden><span>New branch name</span><input class="input" name="branch" maxlength="120" placeholder="helios/my-change" autocomplete="off" spellcheck="false"></label>',
        init(dialog) {
          const { checkout, start, branch } = dialog.querySelector('form').elements;
          checkout.onchange = () => {
            branch.parentElement.hidden = checkout.value !== 'new';
            for (const option of start.options) option.disabled = checkout.value === 'attach' && !option.value.startsWith('refs/heads/');
            if (start.selectedOptions[0]?.disabled) start.value = [...start.options].find(option => !option.disabled).value;
          };
        },
        onSubmit(form, dialog) {
          const { name: nameField, checkout, start, branch } = form.elements;
          const name = nameField.value.trim();
          if (!name) return 'Enter a folder name.';
          if (checkout.value === 'new' && !branch.value.trim()) return 'Enter a branch name.';
          const submit = dialog.querySelector('[type="submit"]');
          if (submit.disabled) return 'Creating worktree…';
          submit.disabled = true;
          H.call('POST', url + '/worktree', {
            name, start: start.value,
            ...(selection?.base ? { base: selection.base } : {}),
            ...(checkout.value === 'new' ? { branch: branch.value.trim() } : {}),
            ...(checkout.value === 'attach' ? { attach: true } : {})
          }).then(({ path }) => {
            if (!dialog.open) { H.toast('Worktree created'); return; }
            dialog.close();
            H.workspace.newProject(path);
          }, error => {
            submit.disabled = false;
            const message = dialog.querySelector('.dlg-error');
            message.textContent = error.message;
            message.hidden = false;
          });
          return 'Creating worktree…';
        }
      });
    }
    H.openDialog({
      title: 'Git changes', submit: 'Close',
      fields: '<div class="ws-git"><label class="field ws-git-source" hidden><span>Review source</span><select class="input"><option value="">Checkout changes</option><option value="commits">Commits</option></select></label>' +
        '<label class="field ws-git-history-base" hidden><span>Commit range</span><select class="input"><option value="">Current history</option></select></label>' +
        '<label class="field ws-git-commit" hidden><span>Commit</span><select class="input" aria-label="Commit"></select></label>' +
        '<div class="ws-git-head"><span role="status"></span><button class="btn sm" type="button">Refresh</button></div>' +
        '<button class="btn sm" type="button" data-git-commit-worktree hidden>Create worktree from commit</button><div class="ws-git-files"></div>' +
        '<details class="ws-git-worktrees" hidden><summary>Other worktrees</summary><p class="faint" aria-live="polite"></p><div class="ws-git-worktree-controls" hidden>' +
        '<select class="input" aria-label="Worktree"></select><button class="btn sm" type="button">Open worktree</button></div>' +
        '<button class="btn sm" type="button" data-git-create>Create worktree</button></details></div>',
      init(d) {
        d.querySelector('[data-cancel]').hidden = true;
        const status = d.querySelector('[role="status"]'), list = d.querySelector('.ws-git-files'), refresh = d.querySelector('.ws-git-head button');
        const source = d.querySelector('.ws-git-source select');
        const historyBase = d.querySelector('.ws-git-history-base select'), commit = d.querySelector('.ws-git-commit select');
        const commitWorktree = d.querySelector('[data-git-commit-worktree]');
        const picker = d.querySelector('.ws-git-worktrees'), choices = picker.querySelector('select');
        const message = picker.querySelector('p'), open = picker.querySelector('button');
        let loadingWorktrees = false;
        picker.addEventListener('toggle', async () => {
          if (!picker.open || loadingWorktrees) return;
          loadingWorktrees = true;
          choices.parentElement.hidden = true;
          message.textContent = 'Reading worktrees…';
          try {
            const result = await H.call('GET', url + '?worktrees=1');
            choices.replaceChildren();
            for (const { path, branch } of result?.worktrees || []) {
              const option = el('option', null, `${branch || 'Detached HEAD'} (${path})`);
              option.value = path;
              choices.appendChild(option);
            }
            message.textContent = choices.length ? '' : 'No other available worktrees';
            choices.parentElement.hidden = choices.length === 0;
          } catch (error) { message.textContent = error.message; }
          finally { loadingWorktrees = false; }
        });
        open.onclick = () => {
          if (!choices.value) return;
          d.close();
          H.workspace.newProject(choices.value);
        };
        picker.querySelector('[data-git-create]').onclick = () => {
          d.close();
          createWorktree();
        };
        function showFile(file, revisionQuery) {
          const details = el('details', 'ws-diff'), summary = el('summary', null, file.path);
          const labels = { A: 'Added', D: 'Deleted', M: 'Modified', T: 'Type changed' };
          const kinds = revisionQuery ? [['', labels[file.status] || 'Patch']] : file.staged === '?' ? [['untracked', 'Untracked']] : [
            ...(file.staged !== ' ' ? [['staged', 'Staged']] : []),
            ...(file.working !== ' ' ? [['working', 'Working tree']] : [])
          ];
          details.appendChild(summary);
          details.addEventListener('toggle', () => {
            if (!details.open || details.childElementCount > 1) return;
            for (const [kind, label] of kinds) {
              const section = el('section', 'ws-git-patch');
              const progress = el('p', 'faint', 'Loading patch…');
              section.append(el('h3', null, label), progress);
              details.appendChild(section);
              const query = revisionQuery ? { path: file.path, ...revisionQuery } : { path: file.path, kind };
              H.call('GET', url + '?' + new URLSearchParams(query)).then(
                result => progress.replaceWith(result?.patch ? patchView(result.patch) : el('p', 'faint', 'No patch available')),
                error => { progress.textContent = error.message; }
              );
            }
          });
          return details;
        }
        function showFiles(files, revisionQuery) {
          for (const file of files) list.appendChild(showFile(file, revisionQuery));
          if (!files.length) list.appendChild(el('p', 'faint', 'No changes to review'));
        }
        const readReview = query => H.call('GET', query ? url + '?' + new URLSearchParams(query) : url);
        async function load(keepHistory = false) {
          const isHistory = source.value === 'commits';
          const base = isHistory ? historyBase.value : source.value;
          for (const control of [refresh, source, historyBase, commit]) control.disabled = true;
          historyBase.parentElement.hidden = !isHistory;
          commitWorktree.hidden = true;
          if (!isHistory) commit.parentElement.hidden = true;
          status.textContent = isHistory ? 'Reading commits…' : 'Reading Git changes…';
          list.replaceChildren();
          try {
            if (isHistory) {
              const range = base ? { base } : {};
              if (!keepHistory) {
                const previous = commit.value;
                commit.parentElement.hidden = true;
                const history = await readReview({ commits: '1', ...range });
                commit.replaceChildren();
                for (const { id, subject, date } of history?.commits || []) {
                  const option = el('option', null, `${id.slice(0, 12)} · ${date} · ${subject || '(No subject)'}`);
                  option.value = id;
                  commit.appendChild(option);
                }
                if ([...commit.options].some(option => option.value === previous)) commit.value = previous;
                commit.parentElement.hidden = commit.length === 0;
              }
              if (!commit.value) { status.textContent = 'No commits in this range'; return; }
              const selection = { commit: commit.value, ...range };
              const result = await readReview(selection);
              status.textContent = 'Changes in commit ' + selection.commit.slice(0, 12);
              showFiles(result?.files || [], selection);
              if (result) {
                commitWorktree.hidden = false;
                commitWorktree.onclick = () => {
                  d.close();
                  createWorktree(selection);
                };
              }
              return;
            }
            const result = await readReview(base ? { base } : null);
            status.textContent = result ? (base ? 'Changes since the merge base with ' + baseLabel(base) : result.branch) : 'Open a Git repository root to review its changes.';
            picker.hidden = !result;
            if (result) {
              if (!base) {
                bases = result.bases || [];
                source.length = 2;
                historyBase.length = 1;
                for (const ref of bases) {
                  const option = el('option', null, baseLabel(ref));
                  option.value = ref;
                  source.appendChild(option);
                  historyBase.appendChild(option.cloneNode(true));
                }
                source.parentElement.hidden = false;
              }
              const comparison = base ? { base, revision: result.revision } : null;
              showFiles(result.files, comparison);
            }
          } catch (error) { status.textContent = error.message; }
          finally { for (const control of [refresh, source, historyBase, commit]) control.disabled = false; }
        }
        refresh.onclick = source.onchange = historyBase.onchange = () => load();
        commit.onchange = () => load(true);
        load();
      },
      onSubmit: () => true
    });
  }

  function trackChanges(turn, e) {
    if (e.t !== 'tool_call' && e.t !== 'tool_result') return;
    const key = JSON.stringify([e.sub || '', e.id]);
    if (e.t === 'tool_call') {
      const path = [e.input?.path, e.input?.file_path].find(value => typeof value === 'string' && value.trim());
      turn.changeCalls.set(key, { path, name: e.name, risk: e.risk });
      return;
    }
    const call = turn.changeCalls.get(key);
    turn.changeCalls.delete(key);
    const patch = typeof e.diff === 'string' ? e.diff : '';
    if (!e.ok || !(patch || call?.risk === 'write' && call.path)) return;
    if (!turn.review) {
      const detail = el('details', 'ws-turn-review'), summary = el('summary');
      detail.appendChild(summary);
      if (turn.prompt) turn.prompt.after(detail);
      else turn.group.prepend(detail);
      turn.review = { detail, summary, files: new Map(), unknown: false };
    }
    const review = turn.review;
    // Unknown paths get their own entry, since two patches from one tool may refer to different files.
    const path = call?.path, fileKey = path ? 'file:' + path : 'result:' + key;
    let file = review.files.get(fileKey);
    if (!file) {
      const detail = el('details', 'ws-diff'), patches = [];
      detail.appendChild(el('summary', null, path || (call ? 'Patch from ' + call.name : 'Recorded patch')));
      file = { detail, patches, render() {
        if (!detail.open) return;
        for (const patch of patches.splice(0)) detail.appendChild(patch ? patchView(patch) : el('p', 'ws-line faint', 'No patch recorded'));
      } };
      detail.addEventListener('toggle', file.render);
      review.detail.appendChild(detail);
      review.files.set(fileKey, file);
      if (!path) review.unknown = true;
      const n = review.files.size;
      const unit = review.unknown ? (n === 1 ? 'entry' : 'entries') : (n === 1 ? 'file' : 'files');
      review.summary.textContent = `Review changes (${n} ${unit})`;
    }
    file.patches.push(patch);
    file.render();
  }

  /* ---------- the session list (the Chats tree's Projects group) ---------- */
  const organizationUrl = '/api/harness/projects/organization';
  let organization = [], organizationVersion = 0, organizationLoaded = false, organizationLoading = false;
  async function loadOrganization() {
    const version = organizationVersion;
    const rows = await H.call('GET', organizationUrl);
    if (version === organizationVersion) organization = rows;
    organizationLoaded = true;
  }
  function loadInitialOrganization() {
    if (organizationLoaded || organizationLoading) return;
    organizationLoading = true;
    loadOrganization().then(() => H.chatsTree?.()).catch(() => {}).finally(() => { organizationLoading = false; });
  }
  async function refresh() {
    try { list = await H.call('GET', BASE); } catch (e) { return; }
    H.addViews('chats', Object.fromEntries(list.map(s => [s.id, H.workspace.view])));
    if (H.chatsTree) H.chatsTree();
  }
  H.workspace.projects = () => list.map(s => Object.assign({}, s, { title: displayTitle(s) }))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  H.workspace.projectOrganization = () => organization;
  function organizeProjects() {
    H.openDialog({
      title: 'Organize projects', submit: 'Close',
      fields: '<div class="ws-stash-list"></div>',
      init(dialog) {
        dialog.querySelector('[data-cancel]').hidden = true;
        const target = dialog.querySelector('.ws-stash-list');
        const folders = () => [...new Set([...list.map(s => s.projectRoot || s.cwd), ...organization.map(p => p.folder)])].sort();
        function render() {
          target.replaceChildren();
          for (const path of folders()) {
            const state = organization.find(p => p.folder === path) || {};
            const row = el('div', 'ws-stash-entry'), actions = el('div', 'ws-stash-actions');
            row.dataset.projectFolder = path;
            row.append(el('p', null, path));
            if (state.archived) row.append(el('span', 'faint', 'Archived'));
            function add(label, key) {
              const button = el('button', 'btn sm', label);
              button.type = 'button';
              button.onclick = async () => {
                target.querySelectorAll('button').forEach(b => { b.disabled = true; });
                try {
                  const rows = await H.call('POST', organizationUrl, { folder: path, [key]: !state[key] });
                  organizationVersion++; organization = rows;
                  H.chatsTree();
                } catch (error) { H.toast(error.message); }
                finally { if (dialog.open) render(); }
              };
              actions.appendChild(button);
            }
            if (!state.archived) add(state.pinned ? 'Unpin' : 'Pin', 'pinned');
            add(state.archived ? 'Unarchive' : 'Archive', 'archived');
            row.appendChild(actions);
            target.appendChild(row);
          }
          if (!target.childElementCount) target.appendChild(el('p', 'faint', 'No projects yet'));
        }
        target.appendChild(el('p', 'faint', 'Loading projects…'));
        loadOrganization().then(() => { if (dialog.open) { H.chatsTree(); render(); } }, error => { target.textContent = error.message; });
      },
      onSubmit: () => true
    });
  }
  H.workspace.newProject = function (cwd = '') {
    let busy = false;
    const archived = new Set(organization.filter(p => p.archived).map(p => p.folder));
    const pinned = organization.filter(p => p.pinned && !p.archived).map(p => p.folder);
    const dirs = [...new Set([...pinned, ...list.filter(s => !archived.has(s.projectRoot || s.cwd)).flatMap(s => s.projectRoot ? [s.projectRoot, s.cwd] : [s.cwd])])];
    H.openDialog({ title: cwd ? 'New session' : 'New project', text: 'Helios works in this folder and asks before it changes anything, unless you pick another mode.', submit: 'Create',
      fields: `<label class="field"><span>Folder</span><input class="input" name="cwd" list="ws-dirs" autocomplete="off" spellcheck="false" placeholder="An absolute path" value="${esc(cwd)}">` +
        `<datalist id="ws-dirs">${dirs.map(d => `<option value="${esc(d)}">`).join('')}</datalist></label>` +
        '<label class="field"><span>Checkout</span><select class="input" name="checkout"><option value="folder">Use project folder</option><option value="worktree">Create worktree</option></select></label>' +
        '<label class="field" data-session-worktree hidden><span>Worktree folder name</span><input class="input" name="worktreeName" maxlength="100" autocomplete="off" spellcheck="false">' +
        '<span class="hint">Creates a sibling folder at the project’s current commit.</span></label>' +
        '<label class="field" data-session-worktree hidden><span>Worktree branch</span><input class="input" name="worktreeBranch" maxlength="120" placeholder="helios/my-change" autocomplete="off" spellcheck="false">' +
        '<span class="hint">Leave blank for detached HEAD.</span></label>' +
        `<label class="field"><span>Model</span><select class="input" name="backend">${H.MODELS.map(m => `<option>${esc(m[0])}</option>`).join('')}` +
        `<optgroup label="${OWN}">${TOOLS.map(t => `<option>${t}</option>`).join('')}</optgroup></select>` +
        `<span class="hint" data-own hidden>Edits and commands in this folder run without asking.</span></label>` +
        `<label class="field" data-mode><span>Mode</span><select class="input" name="mode">${MODES.map(m => `<option value="${m[0]}">${m[1]}</option>`).join('')}</select></label>`,
      init(d) {
        const pick = d.querySelector('[name="backend"]'), checkout = d.querySelector('[name="checkout"]');
        pick.addEventListener('change', () => { d.querySelector('[data-own]').hidden = !own(pick.value); d.querySelector('[data-mode]').hidden = own(pick.value); });
        checkout.addEventListener('change', () => {
          for (const field of d.querySelectorAll('[data-session-worktree]')) field.hidden = checkout.value !== 'worktree';
        });
      },
      onSubmit(form, d) {
        const v = n => form.querySelector(`[name="${n}"]`).value, err = d.querySelector('.dlg-error');
        const entered = v('cwd'), folder = entered === cwd ? cwd : entered.trim();
        if (!folder) return 'Choose a folder.';
        const isolated = v('checkout') === 'worktree', backend = v('backend');
        const input = { cwd: folder, backend, mode: v('mode') };
        if (isolated) {
          if (own(backend)) return 'Choose an existing folder already granted to this model.';
          const name = v('worktreeName').trim(), branch = v('worktreeBranch').trim();
          if (!name) return 'Enter a worktree folder name.';
          input.worktree = { name, ...(branch ? { branch } : {}) };
        }
        if (!busy) {
          busy = true;
          H.call('POST', BASE, input).then(async ({ id }) => {
            d.close(); await refresh();
            H.addViews('chats', { [id]: H.workspace.view });
            H.workspace.open({ kind: 'project', id });
          }, e => { err.textContent = e.message; err.hidden = false; }).finally(() => { busy = false; });
        }
        return isolated ? 'Creating worktree and session…' : 'Checking the folder…';
      } });
  };

  /* ---------- project windows ---------- */
  H.workspace.register('project', (leaf, win) => {
    const id = leaf.id, asks = new Map(), turns = new Map(), pending = new Set(), sent = new Map();
    const lastSubRows = new Map();
    let s = list.find(x => x.id === id) || null;
    const node = el('div', 'ws-pane');
    node.innerHTML = '<div class="ws-turn-nav" hidden><select class="input" aria-label="Jump to turn"><option value="">Jump to turn</option></select></div>' +
      '<div class="ws-log ws-proj-log cx-log" role="log"></div><div class="ws-dock"></div>';
    const log = node.querySelector('.ws-log'), select = node.querySelector('select'), timeline = writer(log);
    select.onchange = () => {
      const turn = turns.get(select.value);
      if (!turn) return;
      const target = turn.prompt || turn.group;
      log.scrollTop += target.getBoundingClientRect().top - log.getBoundingClientRect().top;
      target.focus({ preventScroll: true });
      select.value = '';
    };
    const dock = node.querySelector('.ws-dock');
    const draft = composer(dock, 'Tell Helios what to do in this folder…', text => H.call('POST', `${BASE}/${id}/messages`, { text }),
      () => [...sent.values()].map(turn => turn.promptText));
    installPromptStash(dock, id, draft);
    if (displacedDrafts.has(id)) {
      const previous = displacedDrafts.get(id);
      displacedDrafts.delete(id);
      queueMicrotask(() => draft(previous, false));
    }
    const git = el('button', 'btn sm ws-git-button', 'Git');
    git.type = 'button';
    git.setAttribute('aria-label', 'Git changes');
    git.onclick = () => openGitReview(id);
    dock.querySelector('.comp-input').prepend(git);
    const load = () => H.call('GET', `${BASE}/${id}`).then(v => { s = v; win.refresh(); }, e => { if (/not found/i.test(e.message)) win.close(); });
    const config = patch => H.call('POST', `${BASE}/${id}/config`, patch).then(v => { s = v; win.refresh(); }, e => H.toast(e.message));

    function getTurn(e) {
      let turn = turns.get(e.turnId);
      if (turn) return turn;
      const group = timeline.add(el('div', 'ws-turn'));
      group.tabIndex = -1;
      const sub = e.t === 'user' ? e.sub : undefined;
      let option;
      if (!sub) {
        option = el('option', null, e.t === 'user' ? turnLabel(e.v) : 'Earlier turn');
        option.value = e.turnId;
        select.append(option);
        select.parentElement.hidden = select.options.length < 3;
      }
      turn = { group, option, sub, out: writer(group, false), subs: new Map(), tasks: new Map(), reply: null, prompt: null, queued: null, changeCalls: new Map() };
      turns.set(e.turnId, turn);
      pending.add(e.turnId);
      return turn;
    }
    function subRow(turn, role) {
      const { subs, out } = turn;
      if (subs.has(role)) return subs.get(role);
      const prior = turn.sub === role && lastSubRows.get(role);
      if (prior) { subs.set(role, prior); return prior; }
      const row = el('div', 'ws-sub'), open = el('button', 'btn sm', 'Open');
      row.dataset.s = 'run';
      open.type = 'button'; open.setAttribute('aria-label', 'Open ' + role);
      open.onclick = () => H.workspace.open({ kind: 'sub', id, role }, 'right');
      row.append(el('span', 'ws-dot'), el('b', null, role), el('span', 'ws-step faint'), open);
      subs.set(role, row);
      lastSubRows.set(role, row);
      return out.add(row);
    }
    const step = (turn, role, text) => { subRow(turn, role).querySelector('.ws-step').textContent = text; };
    function addForkButtons(turn, turnId) {
      const actions = el('div', 'ws-fork-actions');
      function add(label, tip, before) {
        const button = el('button', 'btn sm', label);
        button.type = 'button';
        button.dataset.tip = tip;
        button.onclick = async () => {
          const buttons = actions.querySelectorAll('button');
          buttons.forEach(b => { b.disabled = true; });
          try {
            const fork = await H.call('POST', `${BASE}/${id}/fork`, { turnId, ...(before ? { before: true } : {}) });
            await refresh();
            const leaf = { kind: 'project', id: fork.id };
            if (before && node.isConnected) win.focus();
            if (!H.workspace.open(leaf, 'right') && (!before || !H.workspace.open(leaf, 'down'))) {
              const current = H.workspace.windows().find(w => w.focused);
              const draftText = current?.leaf.id === id && dock.querySelector('textarea').value;
              if (before && draftText) displacedDrafts.set(id, draftText);
              H.workspace.open(leaf, 'focus');
            }
            if (before) H.workspace.windows().find(w => w.leaf.id === fork.id)?.pane.appendDraft(fork.draft);
          } catch (error) { H.toast(error.message); }
          finally { buttons.forEach(b => { b.disabled = false; }); }
        };
        actions.appendChild(button);
      }
      if (turn.canFork) add('Fork here', 'Continue this conversation in a new project window', false);
      add('Edit in new session', 'Edit this prompt with the conversation before it', true);
      turn.out.add(actions);
    }
    function previousQueued(group) {
      for (let item = group.previousElementSibling; item; item = item.previousElementSibling) {
        if (item.dataset.queueTurn) return item.dataset.queueTurn;
      }
      return '';
    }
    function refreshMoveButtons() {
      log.querySelectorAll('[data-queue-move]').forEach(button => {
        button.disabled = !!button.dataset.busy || !previousQueued(button.closest('.ws-turn'));
      });
    }
    function hideQueued(turn) {
      if (!turn.queued) return;
      turn.queued.remove(); turn.queued = null;
      delete turn.group.dataset.queueTurn;
      refreshMoveButtons();
    }
    function editQueued(turn, idPath) {
      const revision = turn.revision;
      H.openDialog({
        title: 'Edit queued message', submit: 'Save',
        fields: '<label class="field"><span>Message</span><textarea class="input" name="message" rows="5" maxlength="200000"></textarea></label>',
        init(d) {
          const input = d.querySelector('textarea');
          input.value = turn.prompt.firstElementChild.textContent;
          input.focus();
        },
        onSubmit(form, d) {
          const text = form.elements.message.value.trim();
          if (!text) return 'Enter a message.';
          const save = d.querySelector('[type="submit"]');
          if (save.disabled) return 'Saving…';
          save.disabled = true;
          H.call('POST', idPath, { text, revision }).then(() => d.close(), error => {
            save.disabled = false;
            const message = d.querySelector('.dlg-error');
            message.textContent = error.message; message.hidden = false;
          });
          return 'Saving…';
        }
      });
    }
    function showQueued(turn, e) {
      const row = el('div', 'ws-queued faint', 'Queued');
      if (!e.from) {
        turn.group.dataset.queueTurn = e.turnId;
        turn.revision = e.seq;
        const edit = el('button', 'btn sm', 'Edit');
        edit.type = 'button';
        edit.setAttribute('aria-label', 'Edit queued message');
        edit.onclick = () => editQueued(turn, `${BASE}/${id}/edit-queued/${e.turnId}`);
        const move = el('button', 'btn sm', 'Move up');
        move.type = 'button';
        move.dataset.queueMove = '';
        move.onclick = async () => {
          const before = previousQueued(turn.group);
          if (!before) return;
          move.dataset.busy = 'true'; move.disabled = true;
          try { await H.call('POST', `${BASE}/${id}/move-queued/${e.turnId}`, { before }); }
          catch (error) { H.toast(error.message); }
          finally { delete move.dataset.busy; refreshMoveButtons(); }
        };
        const cancel = el('button', 'btn sm', 'Cancel');
        cancel.type = 'button';
        cancel.setAttribute('aria-label', 'Cancel queued message');
        cancel.onclick = async () => {
          cancel.disabled = true;
          try { await H.call('POST', `${BASE}/${id}/cancel-queued/${e.turnId}`, {}); }
          catch (error) { H.toast(error.message); cancel.disabled = false; }
        };
        row.append(edit, move, cancel);
      }
      turn.queued = turn.prompt.appendChild(row);
      refreshMoveButtons();
    }
    function ask(e, out) {
      const box = el('div', 'ws-ask'), acts = el('div', 'acts');
      box.append(el('p', null, `${e.sub || 'Helios'} wants to use ${e.name}`), el('pre', null, JSON.stringify(e.input ?? {}, null, 2)), el('p', 'faint', e.reason));
      for (const [decision, label] of [['allow', 'Allow'], ['always', 'Always allow'], ['deny', 'Deny']]) {
        const b = el('button', 'btn sm' + (decision === 'allow' ? ' btn-primary' : ''), label);
        b.type = 'button';
        b.onclick = () => {
          acts.querySelectorAll('button').forEach(x => { x.disabled = true; });
          H.call('POST', `${BASE}/${id}/permissions/${encodeURIComponent(e.id)}`, { decision })
            .catch(err => { H.toast(err.message); acts.querySelectorAll('button').forEach(x => { x.disabled = false; }); });
        };
        acts.appendChild(b);
      }
      box.appendChild(acts); asks.set(e.id, box); out.add(box);
    }
    function apply(e) {
      timeline.stick(() => {
        const turn = getTurn(e), { out, group, subs, tasks } = turn;
        trackChanges(turn, e);
        if (e.sub) {   /* a subagent's steps, words and Daniel's messages to it fold into its row; its prompts still need Daniel here */
          if (e.t === 'permission') ask(e, out);
          else step(turn, e.sub, e.t === 'tool_call' ? `${e.name} ${arg(e.input)}` : e.t === 'tool_result' ? e.summary : e.t === 'text' || e.t === 'user' ? e.v : e.message || '');
          if (e.t === 'user' && !e.queued && !e.undelivered) subRow(turn, e.sub).dataset.s = 'run';
          return;
        }
        switch (e.t) {
          case 'user':
            turn.prompt = out.entry('me', e.v, e.from ? `From ${e.from.title}` : '');
            turn.ownPrompt = !e.from;
            turn.promptText = e.v;
            turn.prompt.tabIndex = -1;
            if (pending.size > 1) showQueued(turn, e);
            break;
          case 'queue_cancelled':
            pending.delete(e.turnId);
            hideQueued(turn);
            out.line('Cancelled before starting', 'faint');
            break;
          case 'queue_edited':
            if (turn.prompt) turn.prompt.firstElementChild.textContent = e.text;
            if (turn.option) turn.option.textContent = turnLabel(e.text);
            turn.promptText = e.text;
            turn.revision = e.seq;
            break;
          case 'queue_moved': {
            const before = turns.get(e.before);
            if (!before) break;
            before.group.before(group);
            if (turn.option) before.option?.before(turn.option);
            refreshMoveButtons();
            break;
          }
          case 'text':
            if (!turn.reply || turn.reply !== group.lastElementChild) turn.reply = out.entry('ai', '');
            out.say(turn.reply, e.v);
            break;
          case 'tool_call':
            if (e.name === 'task' && typeof e.input?.role === 'string') { tasks.set(e.id, e.input.role); step(turn, e.input.role, String(e.input.prompt || '')); }
            else out.tool(e);
            break;
          case 'tool_result': {
            const role = tasks.get(e.id);
            if (role) { step(turn, role, e.summary); subRow(turn, role).dataset.s = ''; } else out.result(e);
            break;
          }
          case 'permission': ask(e, out); break;
          case 'permission_resolved': asks.get(e.id)?.remove(); asks.delete(e.id); break;
          case 'approval': {
            const p = out.line(`Waiting for your approval in Helios: ${e.action}`), b = el('button', 'btn sm', 'Open approvals');
            b.type = 'button'; b.onclick = () => H.navigate('command', 'overview');
            p.append(' ', b); break;
          }
          case 'backend': out.line(`Running on ${e.target}: ${e.reason}`, 'faint'); load(); break;
          case 'error': out.line(e.message, 'faint'); break;
          case 'status':
            hideQueued(turn);
            if (e.state === 'thinking' && turn.ownPrompt) sent.set(e.turnId, turn);
            if (e.state === 'idle') {
              pending.delete(e.turnId); turn.reply = null; subs.forEach(r => { r.dataset.s = ''; });
              if (!turn.hasForkActions && (turn.canFork || sent.has(e.turnId))) {
                addForkButtons(turn, e.turnId);
                turn.hasForkActions = true;
              }
            }
            break;
          case 'done':
            hideQueued(turn);
            turn.canFork = turn.ownPrompt && e.outcome !== 'error' && e.outcome !== 'interrupted';
            if (turn.canFork) sent.set(e.turnId, turn);
            if (turn.reply) H.markdown(turn.reply, turn.reply._md, true);
            turn.reply = null;
            load();
            break;
        }
      });
      win.refresh();
    }
    const off = H.on('data', ({ type }) => { if (type === 'chats') win.refresh(); });
    const stream = follow(id, apply, () => win.close());
    load();
    const running = () => pending.size > 0;
    function applySession(summary) {
      s = summary;
      const at = list.findIndex(item => item.id === id);
      if (at >= 0) list[at] = s;
      else list.push(s);
      H.chatsTree();
      win.refresh();
    }
    function renameSession() {
      let saving = false;
      H.openDialog({
        title: 'Rename session', submit: 'Save',
        fields: `<label class="field"><span>Session title</span><input class="input" name="title" maxlength="100" value="${esc(displayTitle(s))}"></label>`,
        init(dialog) { dialog.querySelector('input').select(); },
        onSubmit(form, dialog) {
          const title = form.elements.title.value.trim();
          if (!title) return 'Enter a session title.';
          if (!saving) {
            saving = true;
            H.call('POST', `${BASE}/${id}/title`, { title }).then(summary => {
              const row = record(id);
              if (row) row.title = summary.title;
              applySession(summary);
              dialog.close();
            }, error => {
              saving = false;
              const message = dialog.querySelector('.dlg-error');
              message.textContent = error.message;
              message.hidden = false;
            });
          }
          return 'Saving title…';
        }
      });
    }
    async function organizeSession(key, value, message) {
      try {
        applySession(await H.call('POST', `${BASE}/${id}/organization`, { [key]: value }));
        if (message) H.toast(message, { action: { label: 'Undo', run: () => organizeSession(key, !value) } });
      } catch (error) { H.toast(error.message); }
    }
    return {
      node,
      title: () => s ? displayTitle(s) : record(id)?.title || 'Project',
      state: () => asks.size ? 'you' : running() ? 'run' : '',
      menu: () => !s ? [{ label: 'Loading session…', disabled: true }] : [
        { label: 'Rename session', run: renameSession },
        ...(!s.archived ? [{
          label: s.pinned ? 'Unpin session' : 'Pin session', icon: 'pin',
          run: () => organizeSession('pinned', !s.pinned, s.pinned ? 'Session unpinned' : 'Session pinned')
        }] : []),
        { label: s.archived ? 'Restore session' : 'Archive session', icon: 'archive',
          run: () => organizeSession('archived', !s.archived, s.archived ? 'Session restored' : 'Session archived') }
      ],
      headHtml: () => !s ? '' : `<span class="ws-folder" data-tip="${esc(s.cwd)}">${esc(folder(s.cwd))}</span>` + (own(s.backend)
        ? `<button class="comp-chip model-chip" type="button" data-wp="model" aria-haspopup="menu" aria-label="Model: ${esc(s.backend)}"><span class="cc-m">${esc(s.backend)}</span></button><span class="comp-chip">On its own</span>`
        : H.modelChip('data-wp="model"', s.backend, cap(s.effort || 'medium')) +
        `<button class="comp-chip" type="button" data-wp="mode" aria-haspopup="menu" aria-label="Mode: ${esc((MODES.find(m => m[0] === s.mode) || MODES[0])[1])}">${esc((MODES.find(m => m[0] === s.mode) || MODES[0])[1])}</button>`) +
        (running() ? '<button class="btn sm" type="button" data-wp="stop">Stop</button>' : ''),
      onHead(e) {
        const b = e.target.closest('[data-wp]');
        if (!b || !s) return;
        const act = b.dataset.wp;
        /* the brain takes low, medium or high: the two deeper levels ask for high */
        if (act === 'model') H.modelMenu(b, s.backend, v => config({ backend: v }), own(s.backend) ? null : cap(s.effort || 'medium'), v => config({ effort: ['low', 'medium'].includes(v.toLowerCase()) ? v.toLowerCase() : 'high' }),
          s.forkedFrom ? [] : [{ sep: true }, { head: OWN }, ...TOOLS.map((t, i) => ({ label: t, ...(H.MODELS.length + i < 9 ? { key: String(H.MODELS.length + i + 1) } : {}), checked: t === s.backend }))]);
        else if (act === 'mode') H.popMenu(b, MODES.map(m => ({ label: m[1], value: m[0], checked: m[0] === s.mode })), it => config({ mode: it.value }));
        else if (act === 'stop') H.call('POST', `${BASE}/${id}/interrupt`, {}).catch(err => H.toast(err.message));
      },
      appendDraft: draft,
      level: () => s?.sensitivity || record(id)?.sensitivity || 'cloud',
      takesLocal: () => String(s?.backend || '').startsWith('Local'),
      reconnect: () => stream.reconnect(),
      destroy() { stream.stop(); off(); }
    };
  }, isProject);

  /* ---------- subagent windows: Daniel talks to it while the brain keeps its conversation; otherwise watch-only ---------- */
  H.workspace.register('sub', (leaf, win) => {
    const id = leaf.id, role = leaf.role, tasks = new Set(), pending = [], mine = [];   /* mine: texts sent from this window, which an undelivered one goes back to */
    const node = el('div', 'ws-pane'), log = el('div', 'ws-log cx-log'), dock = el('div', 'ws-dock'), foot = el('p', 'ws-watch faint'), out = writer(log);
    let running = false, talk = false, said = false, reply = null, model = '', s = null;
    log.setAttribute('role', 'log');
    node.append(log, dock, foot);
    const draft = composer(dock, `Tell ${role}…`, text => { mine.push(text); return H.call('POST', `${BASE}/${id}/subs/${encodeURIComponent(role)}/messages`, { text })
      .catch(e => { mine.splice(mine.indexOf(text), 1); if (e.message === GONE) talking(false); throw e; }); });
    const talking = on => { talk = on; dock.hidden = !on; foot.hidden = on; };
    const load = () => H.call('GET', `${BASE}/${id}`).then(v => { s = v; talking(Array.isArray(v.subs) && v.subs.includes(role)); win.refresh(); }, () => {});
    const parent = () => record(id)?.title || 'the project window';
    const paintFoot = () => { foot.textContent = `Watching only. Replies go to ${parent()}.`; };
    /* Daniel's message: a queued one waits under its line; delivered, it moves after the answer it waited for */
    function heard(e) {
      if (e.undelivered) {   /* it stopped or failed before reading it: say so, and give the text back if the box is empty */
        const at = pending.findIndex(p => p.v === e.v);
        if (at < 0) return;
        const [p] = pending.splice(at, 1);
        p.q.className = 'ws-undelivered faint'; p.q.textContent = `Not delivered, ${role} ${e.undelivered === 'error' ? 'ran into an error' : 'stopped'}`;
        const i = mine.indexOf(e.v), ta = dock.querySelector('textarea');
        if (i >= 0) { mine.splice(i, 1); if (talk && !ta.value.trim()) draft(e.v); }
        return;
      }
      if (e.queued) { const m = out.entry('me', e.v); pending.push({ v: e.v, m, q: m.appendChild(el('p', 'ws-queued faint', `Queued, ${role} will read this after its current step`)) }); return; }
      running = true;
      const at = pending.findIndex(p => p.v === e.v);
      if (at < 0) { out.entry('me', e.v); return; }
      const [p] = pending.splice(at, 1);
      p.q.remove(); out.add(p.m);
    }
    const stream = follow(id, e => {
      out.stick(() => {
        const k = e.turnId + ':' + e.id;
        if (!e.sub && e.t === 'tool_call' && e.name === 'task' && e.input?.role === role) {
          tasks.add(k); running = true; said = false; model = e.input.model || '';
          out.entry('me', String(e.input.prompt || ''), 'Task');
          if (!talk) load();
        }
        else if (!e.sub && e.t === 'tool_result' && tasks.has(k)) { running = false; if (!said) out.entry('ai', e.summary, role); }   /* older logs kept no words, only the result */
        else if (!e.sub && e.t === 'status' && e.state === 'idle') running = false;
        else if (e.sub === role) {
          if (e.t === 'user') heard(e);
          else if (e.t === 'text') { said = true; if (!reply || reply !== log.lastElementChild) reply = out.entry('ai', '', role); out.say(reply, e.v); }
          else if (e.t === 'tool_call') out.tool(e);
          else if (e.t === 'tool_result') out.result(e);
          else if (e.t === 'permission') out.line(`Asked to use ${e.name}: ${e.reason}`, 'faint');
          else if (e.t === 'error') out.line(e.message, 'faint');
        }
      });
      win.refresh();
    }, () => win.close());
    const off = H.on('data', ({ type }) => { if (type === 'chats') paintFoot(); });
    talking(false); paintFoot(); load();
    return {
      node,
      title: () => role,
      state: () => running ? 'run' : '',
      get appendDraft() { return talk ? draft : undefined; },   /* Send to… offers it only while it can take a message */
      level: () => s?.sensitivity || record(id)?.sensitivity || 'cloud',
      /* its model: the task's own pick, else the project's (a team member's model isn't on the wire) */
      takesLocal: () => String(model || s?.backend || '').startsWith('Local'),
      destroy() { stream.stop(); off(); }
    };
  });

  if (!H.live) return;
  /* the list follows the chats store: a session note appearing (or leaving) means the session list changed */
  H.on('data', ({ type }) => {
    if (type !== 'chats') return;
    const ids = H.data.list('chats').filter(c => c.type === 'harness').map(c => c.id).sort().join(), have = list.map(s => s.id).sort().join();
    loadInitialOrganization();
    if (ids !== have) refresh();
  });
  H.on('start', () => {
    document.querySelector('#tree').addEventListener('click', e => {
      if (e.target.closest('[data-add="ws-organize-projects"]')) {
        e.preventDefault(); e.stopPropagation(); organizeProjects(); return;
      }
      const add = e.target.closest('[data-add^="ws-project"]')?.dataset.add;   /* "ws-project", or "ws-project:<folder>" from a folder's New session */
      if (!add) return;
      e.preventDefault(); e.stopPropagation();
      H.workspace.newProject(add.slice('ws-project:'.length));
    }, true);
  });
})();

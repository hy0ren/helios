/* Forking, checkpoints and rewind controls for one project window. */
(function () {
  'use strict';
  const H = window.Helios, wsp = H?._wsp;
  if (!wsp) return;

  wsp.projectHistory = function projectHistory({ id, node, win, draft, messageInput, applySession, session, sequenceNumber }) {
    const { BASE, carryEditsField, draftSeparator, el, esc, openBesideProject, refresh, suggestWorktreeBranch } = wsp;
    let forking = false;

    async function forkSession(turnId, before = false, worktree, dialog) {
      if (forking) return;
      forking = true;
      try {
        const fork = await H.call('POST', `${BASE}/${id}/fork`, { turnId, ...(before ? { before: true } : {}), ...(worktree ? { worktree } : {}) });
        const dismissed = dialog && (!dialog.open || dialog.inert);
        if (dialog?.open && !dismissed) await new Promise(resolve => {
          // The dialog restores focus to the source when its close event runs.
          dialog.addEventListener('close', resolve, { once:true });
          dialog.close();
        });
        await refresh();
        if (dismissed) { H.toast('Worktree and session created'); return; }
        if (node.isConnected) win.focus();
        const opened = openBesideProject(fork.id);
        if (before) opened?.appendDraft(fork.draft);
      } catch (error) {
        if (dialog?.open) {
          const message = dialog.querySelector('.dlg-error');
          message.textContent = error.message;
          message.hidden = false;
        } else H.toast(error.message);
      }
      finally { forking = false; }
    }
    function continueInWorktree(turnId, checkpoint, repositories) {
      const grouped = checkpoint ? repositories > 1 : Boolean(session()?.worktreeGroup);
      H.openDialog({
        title: checkpoint ? 'Continue from checkpoint' : 'Continue in new worktree', submit: 'Continue',
        text: grouped ? (checkpoint ? 'The new workspace restores each repository from the checkpoint and carries over the conversation through that turn.'
          : 'Each repository gets a new checkout at its current commit. The new session carries over the conversation.')
          : checkpoint ? 'The new worktree restores the saved code and the conversation through the checkpoint’s turn.'
          : 'The new checkout starts at the current commit. The new session carries over the conversation.',
        fields: '<label class="field"><span>Worktree folder name</span><input class="input" name="name" maxlength="100" autocomplete="off" spellcheck="false"></label>' +
          '<label class="field"><span>Worktree branch</span><input class="input" name="branch" maxlength="120" placeholder="helios/my-change" autocomplete="off" spellcheck="false">' +
          '<span class="hint">Leave blank for detached HEAD.</span></label>' + (checkpoint ? '' : carryEditsField),
        init(dialog) { suggestWorktreeBranch(dialog,id); },
        onSubmit(form, dialog) {
          const name = form.elements.name.value.trim(), branch = form.elements.branch.value.trim();
          if (!name) return 'Enter a worktree folder name.';
          void forkSession(turnId, false, {
            name, ...(branch ? { branch } : {}),
            ...(checkpoint ? { checkpoint } : form.elements.carryEdits.checked ? { carryEdits: true } : {})
          }, dialog);
          return 'Creating worktree and session…';
        }
      });
    }
    function showCheckpoints() {
      const url = `${BASE}/${id}/checkpoints`;
      let saving = false;
      async function restoreCheckpoint(parent, entry, button) {
        button.disabled = true;
        try {
          const git = `${BASE}/${id}/git`;
          const preview = await H.call('POST', git + '/preview-restore', { checkpoint: entry.id });
          if (!parent.open) return;
          const staged = new Set(preview.stagedPaths);
          const currentCommit = preview.currentCommit ?? preview.commit;
          const repositoryFields = preview.repositories?.map(repository => {
            const staged = new Set(repository.stagedPaths);
            return '<p><strong>' + esc(repository.path) + '</strong><br><span class="faint">Snapshot ' +
              esc(repository.commit.slice(0,12)) + ' · Current commit ' + esc(repository.currentCommit.slice(0,12)) + '</span></p>' +
              (repository.paths.length ? '<ul>' + repository.paths.map(path => '<li>' + esc(path) +
                (staged.has(path) ? ' <small class="faint">· Staged after restore</small>' : '') + '</li>').join('') + '</ul>'
                : '<p class="faint">No files will change.</p>');
          }).join('');
          H.openDialog({
            title: 'Restore checkpoint here', submit: preview.paths.length ? 'Restore here' : 'Close',
            text: 'Restore “' + preview.label + '” ' + (preview.repositories ? 'across these repositories' : 'in ' + preview.path) + '. Your branch and conversation are preserved. Helios saves the current edits in a recovery checkpoint before restoring.',
            fields: repositoryFields ?? ((currentCommit!==preview.commit
              ? '<p class="faint">Restoring snapshot '+esc(preview.commit.slice(0,12))+
                ' onto current commit '+esc(currentCommit.slice(0,12))+'.</p>' : '') + (preview.paths.length
              ? '<ul>' + preview.paths.map(path => '<li>' + esc(path) +
                (staged.has(path) ? ' <small class="faint">· Staged after restore</small>' : '') + '</li>').join('') + '</ul>'
              : '<p class="faint">No files will change.</p>')),
            onSubmit(form, dialog) {
              if (!preview.paths.length) return true;
              const submit = form.querySelector('[type=submit]'), error = dialog.querySelector('.dlg-error');
              if (submit.disabled) return 'Waiting for confirmation…';
              submit.disabled = true;
              void (async () => {
                try {
                  const input = { checkpoint: entry.id, revision: preview.revision };
                  let result;
                  if (window.heliosDesktop?.restoreCheckpoint) {
                    result = await window.heliosDesktop.restoreCheckpoint(id, input);
                    if (result.cancelled) { error.hidden = true; return; }
                    if (!result.ok) throw Error(result.error);
                  } else {
                    const step = await H.auth.stepUp();
                    if (!dialog.open) return;
                    result = await H.call('POST', git + '/submit-restore', input, { 'X-Helios-StepUp': step });
                  }
                  dialog.close();
                  if (parent.open) refreshCheckpoints(parent);
                  H.toast('Checkpoint restored. Recovery checkpoint “' + result.recovery.label + '” saved.');
                } catch (e) {
                  error.textContent = e.name === 'NotAllowedError' ? 'Restore cancelled' : e.message;
                  error.hidden = false;
                } finally { submit.disabled = false; }
              })();
              return 'Waiting for confirmation…';
            }
          });
        } catch (error) { H.toast(error.message); }
        finally { button.disabled = false; }
      }
      function deleteCheckpoint(parent, entry) {
        let deleting = false;
        H.openDialog({
          title: 'Delete checkpoint', submit: 'Delete checkpoint',
          text: `Delete “${entry.label}” from this session?`, fields: '',
          onSubmit(_form, dialog) {
            if (!deleting) {
              deleting = true;
              H.call('POST', url + '/' + entry.id, {}).then(() => {
                dialog.close();
                if (parent.open) refreshCheckpoints(parent);
              }, error => {
                deleting = false;
                const message = dialog.querySelector('.dlg-error');
                message.textContent = error.message; message.hidden = false;
              });
            }
            return 'Deleting checkpoint…';
          }
        });
      }
      async function refreshCheckpoints(dialog) {
        const target = dialog.querySelector('.ws-checkpoint-list');
        target.replaceChildren(el('p', 'faint', 'Loading checkpoints…'));
        try {
          const entries = await H.call('GET', url);
          if (!dialog.open) return;
          target.replaceChildren();
          if (!entries.length) target.append(el('p', 'faint', 'No saved checkpoints'));
          for (const entry of entries) {
            const row = el('div', 'ws-checkpoint-row');
            const view = el('button', 'btn sm', 'Continue from checkpoint'), restore = el('button', 'btn sm', 'Restore here'), remove = el('button', 'btn sm', 'Delete');
            view.type = restore.type = remove.type = 'button';
            remove.setAttribute('aria-label', 'Delete ' + entry.label);
            restore.setAttribute('aria-label', 'Restore ' + entry.label + ' here');
            view.onclick = () => { dialog.close(); continueInWorktree(entry.turnId, entry.id, entry.repositories); };
            restore.onclick = () => restoreCheckpoint(dialog, entry, restore);
            remove.onclick = () => deleteCheckpoint(dialog, entry);
            const meta = (entry.before ? 'Before turn · ' : entry.automatic ? 'After turn · ' : '') + entry.commit.slice(0, 12) + (entry.repositories > 1 ? ' · ' + entry.repositories + ' repositories' : '') + ' · ' + new Date(entry.createdAt).toLocaleString();
            view.hidden = Boolean(entry.before);
            row.append(el('strong', null, entry.label), el('small', 'faint', meta), view, restore, remove);
            target.append(row);
          }
        } catch (error) { target.textContent = error.message; }
      }
      H.openDialog({
        title: 'Checkpoints', submit: 'Save checkpoint',
        text: 'Save the current commit, staged and unstaged edits, and new project files with the conversation through the latest finished turn.',
        fields: '<label class="ws-carry-edits"><input type="checkbox" name="automatic" aria-describedby="ws-checkpoint-retention"> Save automatic checkpoints</label>' +
          '<div class="hint" id="ws-checkpoint-retention">Keeps up to five recent snapshots after turns. Linked worktrees also save snapshots before turns.</div>' +
          '<div class="ws-checkpoint-list" aria-live="polite"></div>' +
          H.dialogField('Checkpoint name', 'label', 'Before the refactor'),
        init(dialog) {
          dialog.querySelector('[name="label"]').maxLength = 100;
          const automatic = dialog.querySelector('[name="automatic"]');
          automatic.checked = Boolean(session()?.autoCheckpoint);
          automatic.onchange = async () => {
            automatic.disabled = true;
            try { applySession(await H.call('POST', url + '/automatic', { enabled: automatic.checked })); }
            catch (error) { H.toast(error.message); }
            finally { automatic.checked = Boolean(session()?.autoCheckpoint); automatic.disabled = false; }
          };
          refreshCheckpoints(dialog);
        },
        onSubmit(form, dialog) {
          const label = form.elements.label.value.trim(), message = dialog.querySelector('.dlg-error');
          if (!label) return 'Enter a checkpoint name.';
          if (!saving) {
            saving = true;
            H.call('POST', url, { label }).then(() => {
              form.elements.label.value = ''; message.hidden = true;
              if (dialog.open) refreshCheckpoints(dialog);
              H.toast('Checkpoint saved');
            }, error => { message.textContent = error.message; message.hidden = false; })
              .finally(() => { saving = false; });
          }
          return 'Saving checkpoint…';
        }
      });
    }
    function editFromHere(turn, turnId) {
      const sequence = sequenceNumber(), git = `${BASE}/${id}/git`;
      let preview;
      H.openDialog({
        title: 'Edit from here', submit: 'Return prompt to composer',
        text: 'Return to this point in the conversation. The earlier conversation stays available in Conversation versions.',
        fields: '<div data-rewind-files hidden><label class="ws-carry-edits"><input type="checkbox" name="restoreFiles"> Restore worktree files too</label>' +
          '<div data-rewind-paths hidden></div></div>',
        init(dialog) {
          const s = session();
          if (!s?.projectRoot || s.projectRoot === s.cwd) return;
          H.call('POST',git+'/preview-rewind',{turnId,sequence}).then(result=>{
            if (!dialog.open || !result.paths.length) return;
            preview = result;
            const box = dialog.querySelector('[data-rewind-files]'), paths = box.querySelector('[data-rewind-paths]');
            paths.append(el('p','faint','Files from the checkpoint before this turn'));
            for(const repository of result.repositories ?? [{paths:result.paths}]) {
              if(repository.path)paths.append(el('p',null,repository.path));
              if(!repository.paths.length){paths.append(el('p','faint','No files will change.'));continue;}
              const list=el('ul');
              for(const path of repository.paths)list.append(el('li',null,path));
              paths.append(list);
            }
            dialog.querySelector('[name="restoreFiles"]').onchange = event => { paths.hidden = !event.target.checked; };
            box.hidden = false;
          }).catch(()=>{});
        },
        onSubmit(form, dialog) {
          const current = draft.text();
          if (current.length + draftSeparator(current,turn.promptText).length + turn.promptText.length > 200_000) {
            return 'Save or shorten the current draft first.';
          }
          const submit = form.querySelector('[type=submit]');
          if (submit.disabled) return 'Rewinding…';
          submit.disabled = true;
          void (async()=>{
            let saved;
            if (preview && form.elements.restoreFiles.checked) {
              const input = {turnId,sequence,revision:preview.revision};
              if (window.heliosDesktop?.rewindWithRestore) {
                saved = await window.heliosDesktop.rewindWithRestore(id,input);
                if (saved.cancelled) return;
                if (!saved.ok) throw Error(saved.error);
              } else {
                const step = await H.auth.stepUp();
                if (!dialog.open) return;
                saved = await H.call('POST',git+'/submit-rewind',input,{'X-Helios-StepUp':step});
              }
            } else saved = await H.call('POST', `${BASE}/${id}/rewind/${turnId}`, {revision:sequence});
            await draft.restoreStash(saved,false);
            dialog.addEventListener('close',()=>messageInput.focus(),{once:true});
            dialog.close();
            if (saved.recovery) H.toast('Saved recovery checkpoint “'+saved.recovery.label+'”.');
            if (saved.hadImage) H.toast('Attach the original image again before sending.');
          })().catch(error=>{
            const message = dialog.querySelector('.dlg-error');
            message.textContent = error.message;
            message.hidden = false;
          }).finally(()=>{submit.disabled=false;});
          return 'Rewinding…';
        }
      });
    }
    function showRewindHistory() {
      const url = `${BASE}/${id}/rewind`;
      H.openDialog({
        title: 'Conversation versions', submit: 'Close',
        fields: '<div class="ws-rewind-history" aria-live="polite">Loading conversation versions…</div>',
        init(dialog) {
          const list = dialog.querySelector('.ws-rewind-history');
          H.call('GET',url).then(versions=>{
            list.replaceChildren();
            if (!versions.length) list.textContent = 'No saved conversation versions.';
            for (const version of versions) {
              const row = el('div','ws-stash-entry'), actions = el('div','ws-stash-actions');
              const open = el('button','btn sm','Open in new session');
              open.type = 'button';
              open.onclick = async () => {
                open.disabled = true;
                try {
                  const result = await H.call('POST',url,{revision:version.revision});
                  await refresh();
                  if (dialog.open && !dialog.inert) {
                    dialog.addEventListener('close',()=>openBesideProject(result.id),{once:true});
                    dialog.close();
                  } else H.toast('Conversation recovered',{action:{label:'Open session',run:()=>openBesideProject(result.id)}});
                } catch(error) { H.toast(error.message); }
                finally { open.disabled=false; }
              };
              actions.append(open);
              row.append(el('p',null,version.prompt),el('p','faint',version.count+' archived '+(version.count===1?'turn':'turns')),actions);
              list.append(row);
            }
          }).catch(error=>{list.textContent=error.message;});
        },
        onSubmit:()=>true
      });
    }
    function addForkButtons(turn, turnId) {
      const actions = el('div', 'ws-fork-actions');
      function add(label, tip, before) {
        const button = el('button', 'btn sm', label);
        button.type = 'button';
        button.dataset.tip = tip;
        button.onclick = async () => {
          const buttons = actions.querySelectorAll('button');
          buttons.forEach(b => { b.disabled = true; });
          try { await forkSession(turnId, before); }
          finally { buttons.forEach(b => { b.disabled = false; }); }
        };
        actions.appendChild(button);
      }
      add('Fork here', 'Continue this conversation in a new project window', false);
      const edit = el('button','btn sm','Edit from here');
      edit.type = 'button';
      edit.onclick = () => editFromHere(turn,turnId);
      actions.append(edit);
      add('Edit in new session', 'Edit this prompt with the conversation before it', true);
      if (turn.outcome==='success' && turn.group.querySelector('[data-ws-reply]')) {
        const handoff = el('button','btn sm','Add reply to parent draft');
        handoff.type = 'button';
        handoff.dataset.sideReply = '';
        handoff.hidden = !session()?.sideOf;
        handoff.onclick = async () => {
          handoff.disabled = true;
          try {
            const {parentId,text,localOnly} = await H.call('GET',`${BASE}/${id}/side-chat/${turnId}`);
            if (!node.isConnected || !node.closest('.ws-win.focus')) {
              H.toast('Reopen the side chat to add its reply');
              return;
            }
            H.addViews('chats',{[parentId]:H.workspace.view});
            const parent = openBesideProject(parentId);
            if (!parent?.appendDraft) throw Error('The parent draft is unavailable');
            const existing = parent.appendDraft.text();
            const excerpt = (existing ? '\n\n' : '')+'Side chat reply\n\n'+text;
            if (existing.length+excerpt.length>200_000) throw Error('Shorten the parent draft before adding this reply');
            if (localOnly) parent.markDraftLocal();
            parent.appendDraft(excerpt);
          } catch(error) { H.toast(error.message); }
          finally { handoff.disabled = false; }
        };
        actions.appendChild(handoff);
      }
      turn.out.add(actions);
    }

    return { addForkButtons, continueInWorktree, forkSession, showCheckpoints, showRewindHistory, isForking: () => forking };
  };
})();

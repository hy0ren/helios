/* Pull request review, Git review, push/publish, and turn change tracking for project windows. */
(function () {
  'use strict';
  const H = window.Helios, wsp = H?._wsp;
  if (!H || !H.workspace || !wsp) return;
  const {
    esc, BASE, own, carryEditsField, openBesideProject, folder, cap,
    displayTitle, el, downloadPatch, patchCard, diffFind, openHistoricalFile
  } = wsp;

  function diffLayoutControl(pull = false) {
    return '<div class="ws-git-layout"><ui-segmented-control aria-label="Diff layout" default-value="'+
      (H.prefs.flag('gitSplitDiff') ? 'split' : 'unified')+'"><ui-segmented-control-indicator></ui-segmented-control-indicator>'+
      '<ui-segmented-control-item value="unified">Unified</ui-segmented-control-item>'+
      '<ui-segmented-control-item value="split">Side by side</ui-segmented-control-item></ui-segmented-control>'+
      '<ui-segmented-control aria-label="Open changed files" default-value="'+diffFileDefault()+'">'+
      '<ui-segmented-control-indicator></ui-segmented-control-indicator>'+
      '<ui-segmented-control-item value="auto">Auto</ui-segmented-control-item>'+
      '<ui-segmented-control-item value="expanded">Expanded</ui-segmented-control-item>'+
      '<ui-segmented-control-item value="collapsed">Collapsed</ui-segmented-control-item></ui-segmented-control>'+
      (pull ? '<label class="ws-git-whitespace">Ignore whitespace <ui-switch aria-label="Ignore whitespace"'+
        (H.prefs.flag('gitIgnoreWhitespace') ? ' default-checked' : '')+'><ui-switch-thumb></ui-switch-thumb></ui-switch></label>' : '')+'</div>';
  }
  function diffFileDefault() {
    try {
      const value = localStorage.getItem('helios.gitFileExpansion');
      if (value==='expanded' || value==='collapsed') return value;
    } catch {}
    return 'auto';
  }
  function setDiffFileDefault(value) {
    H.prefs.set('gitFileExpansion',value);
  }
  function bindDiffLayout(dialog,find,setInitialOpen = (row,open) => { row.open = open; }) {
    const bar = dialog.querySelector('.ws-git-layout');
    const [control,expansion] = bar.querySelectorAll('ui-segmented-control');
    control.addEventListener('valuechange',event=>{
      const split = event.detail.value==='split';
      H.prefs.set('gitSplitDiff',split ? '1' : '');
      find.leaveMatch();
      for (const card of dialog.querySelectorAll('.ws-patch-card')) card.setDiffLayout(split);
    });
    expansion.addEventListener('valuechange',event=>{
      const value = event.detail.value;
      setDiffFileDefault(value);
      for (const row of dialog.querySelectorAll('.ws-git-files > details.ws-diff')) setInitialOpen(row,value==='expanded');
    });
    return bar;
  }

  function addPatchToDraft(addDraft, review) {
    if (!addDraft) return;
    return (content,commentDialog) => {
      if (commentDialog) {
        if (!addDraft(content,review)) return false;
        commentDialog.addEventListener('close',()=>review.close(),{once:true});
        return true;
      }
      review.addEventListener('close',()=>addDraft(content),{once:true});
      review.close();
    };
  }

  function pullWhitespace(patch) {
    const lines = patch.split('\n',3001), hidden = new Set();
    if (lines.length>3000) return {hidden,search:patch};
    const before = [], after = [];
    const normalize = line => line.slice(1).replace(/\s/gu,'');
    function matchBlock() {
      if (before.length && after.length && before.length*after.length<=65_536) {
        const oldText = before.map(index=>normalize(lines[index])), newText = after.map(index=>normalize(lines[index]));
        // Match in order so an insertion does not shift all the following comparisons.
        const length = Array.from({length:before.length+1},()=>new Uint16Array(after.length+1));
        for (let i=before.length-1;i>=0;i--) {
          for (let j=after.length-1;j>=0;j--) {
            length[i][j] = oldText[i]===newText[j] ? 1+length[i+1][j+1] : Math.max(length[i+1][j],length[i][j+1]);
          }
        }
        let i=0, j=0;
        while (i<before.length && j<after.length) {
          if (oldText[i]===newText[j]) { hidden.add(before[i++]); hidden.add(after[j++]); }
          else if (length[i+1][j]>=length[i][j+1]) i++;
          else j++;
        }
      } else if (before.length===after.length) {
        before.forEach((index,i)=>{
          if (normalize(lines[index])===normalize(lines[after[i]])) { hidden.add(index); hidden.add(after[i]); }
        });
      }
      before.length = after.length = 0;
    }
    let inHunk = false;
    for (const [i,line] of lines.entries()) {
      if (inHunk && line.startsWith('-')) before.push(i);
      else if (inHunk && line.startsWith('+')) after.push(i);
      else if (!line.startsWith('\\')) {
        matchBlock();
        if (line.startsWith('@@ ')) inHunk = true;
        else if (line.startsWith('diff --git ')) inHunk = false;
      }
    }
    matchBlock();
    // Preserve original character offsets for diff search highlights.
    return {hidden,search:hidden.size ? lines.map((line,i)=>hidden.has(i) ? '\0'.repeat(line.length) : line).join('\n') : patch};
  }

  function hostedReviewLink(value) {
    const url=URL.parse(value);
    if(!url||url.username||url.password||url.search)return;
    if(url.origin==='https://bitbucket.org'){
      const route=/^\/([\w.-]{1,100}\/[\w.-]{1,100})\/pull-requests\/([1-9]\d{0,9})(?:\/diff)?\/?$/.exec(url.pathname);
      if(route&&!route[1].split('/').some(part=>part==='.'||part==='..'))return {
        provider:'bitbucket',host:'Bitbucket',item:'pull request',link:url.origin+'/'+route[1].toLowerCase()+'/pull-requests/'+route[2]
      };
      return;
    }
    if(url.origin!=='https://gitlab.com')return;
    const route=/^\/((?:[\w.-]{1,255}\/){1,12}[\w.-]{1,255})\/-\/merge_requests\/([1-9]\d{0,9})\/?$/.exec(url.pathname);
    if(!route||route[1].length>768||route[1].split('/').some(part=>['.','..','-'].includes(part)))return;
    return {provider:'gitlab',host:'GitLab',item:'merge request',link:url.origin+'/'+route[1]+'/-/merge_requests/'+route[2]};
  }

  function openHostedReview(id,{provider,host,item,link},addDraft) {
    const endpoint=`${BASE}/${id}/pull/${provider}`;
    const read=options=>H.call('GET',endpoint+'?'+new URLSearchParams({link,...options}));
    return H.openDialog({title:`${host} ${item} review`,submit:'Close',
      fields:'<div class="ws-git ws-pull"><div class="ws-git-head"><span role="status"></span><button class="btn sm" type="button" data-refresh>Refresh</button></div>'+
        '<h3 class="ws-pull-title"></h3><p class="faint ws-pull-meta"></p><div class="ws-pull-body" data-description></div>'+
        `<a class="btn sm" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Open on ${esc(host)}</a>`+
        '<ui-select data-review-view default-value="files"><ui-select-trigger><button class="input" type="button" aria-label="Review view"><ui-select-value></ui-select-value></button></ui-select-trigger>'+
        '<ui-select-content><ui-select-item value="files">Changed files</ui-select-item><ui-select-item value="commits">Commits</ui-select-item><ui-select-item value="checks">Checks</ui-select-item>'+
        '<ui-select-item value="discussion">Discussion</ui-select-item></ui-select-content></ui-select>'+
        '<div data-diff-layout>'+diffLayoutControl()+'</div><div class="ws-git-files ws-pull-results"></div><div class="ws-pull-pages" hidden>'+
        '<button class="btn sm" type="button" data-prev>Previous</button><button class="btn sm" type="button" data-next>Next</button></div>'+
        '<div data-hosted-comment hidden><label class="field"><span>Discussion comment</span><ui-textarea>'+
        '<textarea class="input" aria-label="Discussion comment" rows="3" maxlength="4000"></textarea></ui-textarea></label>'+
        '<button class="btn sm" type="button" data-post-comment disabled>Post comment</button> <span role="status" data-comment-status></span></div></div>',
      init(dialog) {
        dialog.querySelector('[data-cancel]').hidden=true;
        const status=dialog.querySelector('[role=status]'), results=dialog.querySelector('.ws-pull-results');
        const previous=dialog.querySelector('[data-prev]'), next=dialog.querySelector('[data-next]');
        const pages={files:1,commits:1,checks:1,discussion:1};
        let view='files', revision, request=0, posting=false, resolving=false;
        const editor=dialog.querySelector('[data-hosted-comment]'), input=editor.querySelector('textarea');
        const post=editor.querySelector('[data-post-comment]'), feedback=editor.querySelector('[data-comment-status]');
        const updatePost=()=>{post.disabled=posting||!revision||!input.value.trim();input.readOnly=posting;};
        async function submitComment(payload){
          if(window.heliosDesktop?.postHostedComment)return window.heliosDesktop.postHostedComment(id,payload);
          const route=`${BASE}/${id}/pull/`;
          const {provider,link,revision,body,reply,inline}=await H.call('POST',route+'preview-hosted-comment',payload);
          return H.call('POST',route+'submit-hosted-comment',{provider,link,revision,body,...(reply?{reply}:{}),...(inline?{inline}:{})},
            {'X-Helios-StepUp':await H.auth.stepUp()});
        }
        input.addEventListener('input',updatePost);
        post.onclick=async()=>{
          if(post.disabled)return;
          const payload={provider,link,revision,body:input.value};
          posting=true;
          updatePost();
          feedback.textContent='Confirming comment…';
          try{
            const result=await submitComment(payload);
            if(!dialog.open)return;
            if(result?.cancelled){feedback.textContent='';return;}
            if(result?.ok===false)throw Error(result.error||'Could not post comment');
            input.value='';
            feedback.textContent='Comment posted on '+host+'.';
            if(view==='discussion')void load();
          }catch(error){
            if(dialog.open)feedback.textContent=error.name==='NotAllowedError'?'':error.message;
          }finally{posting=false;updatePost();}
        };
        function composeComment({title,text,label,fields='',target,posted}){
          const atRevision=revision, lower=label.toLowerCase();
          H.openDialog({
            title,submit:'Post '+lower,text,
            fields:fields+`<label class="field"><span>${label}</span><ui-textarea><textarea class="input" aria-label="${label}" rows="4" maxlength="4000"></textarea></ui-textarea></label>`,
            init(composer){composer.querySelector(fields?'ui-select button':'textarea').focus();},
            async onSubmit(form,composer){
              const location=target(form);
              if(!location)return 'Choose a changed line.';
              const body=form.querySelector('textarea').value;
              if(!body.trim())return 'Enter a '+lower+'.';
              const result=await submitComment({provider,link,revision:atRevision,body,...location});
              if(result?.cancelled)return label+' cancelled.';
              if(result?.ok===false)return result.error||'Could not post '+lower;
              composer.addEventListener('close',()=>{if(dialog.open)posted();},{once:true});
              return true;
            },
          });
        }
        function replyToThread(thread,page){
          const note=thread.notes[0];
          composeComment({title:'Reply to discussion',label:'Reply',
            text:[note.author,note.location,note.body.slice(0,280)].filter(Boolean).join(' · '),
            target:()=>({reply:{thread:thread.replyTo,page}}),posted:()=>{
              feedback.textContent='Reply posted on '+host+'.';
              if(view==='discussion')void load();
            },
          });
        }
        async function updateDiscussion(thread,page){
          if(resolving)return;
          const resolved=!thread.resolved, verb=resolved?'Resolve':'Reopen';
          const payload={provider,link,revision,thread:thread.replyTo,page,resolved};
          const refresh=()=>{if(dialog.open&&view==='discussion')void load();};
          resolving=true;
          try {
            if(window.heliosDesktop?.updateHostedDiscussion){
              const result=await window.heliosDesktop.updateHostedDiscussion(id,payload);
              if(result?.cancelled)return;
              if(!result?.ok)throw Error(result?.error||'Could not update the discussion');
              refresh();
              return;
            }
            const route=`${BASE}/${id}/pull/`;
            const {context,...submission}=await H.call('POST',route+'preview-hosted-resolution',payload);
            if(!dialog.open||view!=='discussion'||revision!==submission.revision)return;
            H.openDialog({title:`${verb} discussion on ${host}?`,text:context,fields:'',submit:verb,
              async onSubmit(_form,confirmation){
                await H.call('POST',route+'submit-hosted-resolution',submission,{'X-Helios-StepUp':await H.auth.stepUp()});
                confirmation.addEventListener('close',refresh,{once:true});
                return true;
              },
            });
          } catch(error){if(dialog.open)status.textContent=error.message;}
          finally{resolving=false;}
        }
        function commentOnLine(file,page){
          const lines=file.patch.split('\n'), key=anchor=>`${anchor.side}:${anchor.line}`;
          const options=file.anchors.map(anchor=>{
            const marker=anchor.side==='left'?'−':'+';
            const excerpt=lines[anchor.row]?.slice(1,141).trim();
            return `<ui-select-item value="${key(anchor)}">${marker}${anchor.line}${excerpt?' · '+esc(excerpt):''}</ui-select-item>`;
          }).join('');
          composeComment({title:'Comment on a changed line',label:'Comment',text:file.path,
            fields:'<ui-select class="field" placeholder="Choose a line"><ui-select-label>Changed line</ui-select-label>'+
              '<ui-select-trigger><button class="input" type="button"><ui-select-value></ui-select-value></button></ui-select-trigger>'+
              `<ui-select-content>${options}</ui-select-content></ui-select>`,
            target(form){
              const anchor=file.anchors.find(anchor=>key(anchor)===form.querySelector('ui-select').value);
              return anchor&&{inline:{path:file.path,side:anchor.side,line:anchor.line,page}};
            },posted:()=>H.toast('Inline comment posted on '+host+'.'),
          });
        }
        const find=diffFind(dialog,results);
        bindDiffLayout(dialog,find);
        async function load(refresh=false) {
          const current=++request;
          const files=view==='files', page=pages[view];
          const active=()=>dialog.open && current===request;
          previous.parentElement.hidden=true;
          editor.hidden=view!=='discussion';
          find.reset();
          if(!files)find.finish();
          dialog.querySelector('[data-diff-layout]').hidden=!files;
          results.replaceChildren();
          status.textContent=`Loading ${item}…`;
          try {
            if(refresh||!revision){
              const {meta}=await read();
              if(!active())return;
              revision=meta.revision;
              updatePost();
              dialog.querySelector('h3').textContent=meta.title;
              dialog.querySelector('.ws-pull-meta').textContent=[meta.state,meta.author,meta.source&&meta.base?meta.source+' → '+meta.base:''].filter(Boolean).join(' · ');
              H.markdown(dialog.querySelector('[data-description]'),meta.description,true);
              if(!revision){status.textContent='The review revision is unavailable. Refresh to try again.';return;}
            }
            const value=await read({revision,page,...(!files?{section:view}:{})});
            if(!active())return;
            if(value.commits){
              for(const commit of value.commits){
                const row=el('p','ws-pull-commit');
                row.append(el('span',null,commit.title||'Untitled commit'),el('span','faint',[commit.id.slice(0,12),commit.author].filter(Boolean).join(' · ')));
                results.append(row);
              }
              if(!value.commits.length)results.append(el('p','faint','No commits on this page.'));
            }
            if(value.checks){
              const label=provider==='gitlab'?'Merge request pipelines':'Pull request build statuses';
              results.append(el('h4',null,label));
              for(const check of value.checks){
                const row=el('p','ws-pull-commit');
                row.append(el('span',null,check.name),el('span','faint',[cap(check.status),check.commit?.slice(0,12)].filter(Boolean).join(' · ')));
                results.append(row);
              }
              if(!value.checks.length)results.append(el('p','faint','No checks on this page.'));
            }
            if(value.discussions){
              for(const discussion of value.discussions){
                const thread=el('article','ws-pull-activity');
                if(discussion.resolved)thread.append(el('p','faint','Resolved'));
                for(const note of discussion.notes){
                  const entry=el('div','entry');
                  const author=note.author||'Unknown author';
                  entry.append(el('div','who',[author,note.location].filter(Boolean).join(' · ')),el('p',null,note.body));
                  thread.append(entry);
                }
                if(discussion.replyTo!==undefined){
                  const reply=el('button','btn sm','Reply');
                  reply.type='button';
                  reply.onclick=()=>replyToThread(discussion,page);
                  thread.append(reply);
                }
                if(typeof discussion.resolved==='boolean'){
                  const toggle=el('ui-button'), button=el('button','btn sm',discussion.resolved?'Reopen discussion':'Resolve discussion');
                  button.type='button';
                  button.onclick=()=>updateDiscussion(discussion,page);
                  toggle.append(button);
                  thread.append(toggle);
                }
                results.append(thread);
              }
              if(value.discussionOmitted)results.append(el('p','faint','Some comments are unavailable in this view.'));
              else if(!value.discussions.length)results.append(el('p','faint','No comments on this page.'));
            }
            for(const file of value.files||[]){
              const row=el('details','ws-diff');
              row.open=diffFileDefault()==='expanded';
              row.append(el('summary',null,file.previous ? file.previous+' → '+file.path : file.path),file.patch
                ? patchCard(file.patch,file.path,'',{source:`${host} ${item} ${link}`,split:H.prefs.flag('gitSplitDiff'),addDraft:addPatchToDraft(addDraft,dialog)})
                : el('p','faint',`${host} has no inline preview for this file.`));
              if(file.anchors?.length&&(provider!=='bitbucket'||!file.previous)){
                const comment=el('button','btn sm','Comment on a line');
                comment.type='button';
                comment.onclick=()=>commentOnLine(file,page);
                row.append(comment);
              }
              results.append(row);
              if(file.patch)find.add({patch:file.patch,open:()=>{row.open=true;return row.querySelector('pre');}});
            }
            if(files){
              if(value.omitted)results.append(el('p','faint','Some file diffs are unavailable in this review.'));
              else if(!value.files.length)results.append(el('p','faint','No changed files on this page.'));
            }
            previous.disabled=page<=1;
            next.disabled=!value.more;
            previous.parentElement.hidden=previous.disabled&&next.disabled;
            find.finish(value.omitted);
            status.textContent=page>1?'Page '+page:'';
          } catch(error) { if(active())status.textContent=error.message; }
        }
        dialog.querySelector('[data-review-view]').addEventListener('valuechange',event=>{
          const value=event.detail.value;
          if(!Object.hasOwn(pages,value)||view===value)return;
          view=value;
          void load();
        });
        dialog.querySelector('[data-refresh]').onclick=()=>{
          for(const section of Object.keys(pages))pages[section]=1;
          void load(true);
        };
        previous.onclick=()=>{pages[view]--;void load();};
        next.onclick=()=>{pages[view]++;void load();};
        void load();
      },onSubmit:()=>true
    });
  }

  function openPullReview(id, location, addDraft, applySession) {
    const {link,section:initialSection,anchor:initialAnchor,href} = location;
    const endpoint = `${BASE}/${id}/pull`;
    const read = options => H.call('GET', endpoint + '?' + new URLSearchParams({ link, ...options }));
    H.openDialog({
      title: 'Pull request review', submit: 'Close',
      fields: '<div class="ws-git ws-pull"><div class="ws-git-head"><span role="status"></span><button class="btn sm" type="button" data-refresh-pull>Refresh</button></div>' +
        '<h3 class="ws-pull-title"></h3><p class="faint ws-pull-meta"></p>' +
        `<a class="btn sm" href="${esc(href)}" target="_blank" rel="noopener noreferrer">Open on GitHub</a>` +
        ' <button class="btn sm" type="button" data-pull-worktree disabled>Work on this pull request</button>' +
        ' <button class="btn sm" type="button" data-request-reviewers disabled>Request reviewers</button>' +
        ' <button class="btn sm" type="button" data-merge-pull disabled>Merge pull request</button>' +
        '<p class="faint" data-current-reviewers aria-live="polite" hidden></p><p class="faint" data-reviewer-result aria-live="polite" hidden></p>' +
        ' <button class="btn sm" type="button" data-pull-link disabled>Link to this chat</button>' +
        ' <button class="btn sm" type="button" data-pull-watch hidden>Watch pull request</button><p class="faint" data-pull-watch-status aria-live="polite" hidden></p>' +
        '<details class="ws-pull-drafts" hidden><summary>Review drafts</summary><div data-draft-list></div>' +
        '<button class="btn sm" type="button" data-copy-drafts>Copy current review</button>' +
        '<label class="field"><span>Review outcome</span><select class="input" data-review-outcome><option value="COMMENT">Comment</option>' +
        '<option value="APPROVE">Approve</option><option value="REQUEST_CHANGES">Request changes</option></select></label>' +
        '<label class="field"><span>Review summary</span><textarea class="input" data-review-summary maxlength="4000" rows="3"></textarea></label>' +
        '<button class="btn sm" type="button" data-submit-review>Submit review to GitHub</button> ' +
        '<a class="btn sm" data-submitted-review hidden target="_blank" rel="noopener noreferrer">View submitted review</a></details>' +
        '<p class="faint" data-draft-status aria-live="polite"></p><div class="ws-pull-editor" hidden>' +
        '<label class="field"><span>Inline review note</span><textarea class="input" maxlength="4000" rows="3"></textarea></label>' +
        '<button class="btn sm" type="button" data-save-draft>Save draft</button> <button class="btn sm" type="button" data-cancel-draft>Cancel</button></div>' +
        '<label class="field"><span>Pull request view</span><select class="input" data-pull-view><option value="">Overview</option><option value="files">Files</option><option value="guide">Guide</option><option value="commits">Commits</option><option value="activity">Activity</option><option value="checks">Checks</option></select></label>' +
        diffLayoutControl(true)+'<p class="faint ws-pull-progress" aria-live="polite" hidden></p><div class="ws-git-files ws-pull-results"></div><div class="ws-pull-pages" hidden><button class="btn sm" type="button" data-prev>Previous</button><button class="btn sm" type="button" data-next>Next</button></div></div>',
      init(dialog) {
        dialog.querySelector('[data-cancel]').hidden = true;
        const status = dialog.querySelector('[role="status"]'), select = dialog.querySelector('[data-pull-view]');
        select.value = initialSection;
        const results = dialog.querySelector('.ws-pull-results'), title = dialog.querySelector('.ws-pull-title'), details = dialog.querySelector('.ws-pull-meta');
        const progress = dialog.querySelector('.ws-pull-progress'), viewedEdits = new Map(), viewing = new Set();
        const prev = dialog.querySelector('[data-prev]'), next = dialog.querySelector('[data-next]');
        const worktree = dialog.querySelector('[data-pull-worktree]');
        const requestReviewers = dialog.querySelector('[data-request-reviewers]');
        const mergePull = dialog.querySelector('[data-merge-pull]');
        const currentReviewers = dialog.querySelector('[data-current-reviewers]'), reviewerResult = dialog.querySelector('[data-reviewer-result]');
        const linkButton = dialog.querySelector('[data-pull-link]');
        const watch = dialog.querySelector('[data-pull-watch]');
        const notice = dialog.querySelector('[data-pull-watch-status]'), url = endpoint + '/watch';
        let overview, page = 1, request = 0, filePages = new Map(), fileRows = new Map(), anchor = initialAnchor, guide, rewriteGuide;
        let watching, linked = false, busy = false, watchAction = false, watchRequest = 0, stale = false;
        let filterWhitespace = H.prefs.flag('gitIgnoreWhitespace');
        const whitespaceViews = new WeakMap();
        function whitespaceView(file) {
          if (!file.patch) return;
          if (!whitespaceViews.has(file)) whitespaceViews.set(file,pullWhitespace(file.patch));
          return whitespaceViews.get(file);
        }
        function paintReviewers() {
          const pending=overview?.requested;
          const names=pending?[...pending.reviewers.map(name=>'@'+name),...pending.teams.map(name=>'Team '+name)]:[];
          currentReviewers.hidden=!names.length;
          currentReviewers.textContent=names.length ? 'Awaiting review from '+names.join(', ') : '';
          requestReviewers.disabled=!overview||stale||['Closed','Merged'].includes(overview.state);
          mergePull.disabled=!overview||stale||overview.state!=='Open';
        }
        requestReviewers.onclick=()=>openReviewerRequest(id,endpoint,link,overview,result=>{
          if(!dialog.open)return;
          overview.requested=result.requested;
          paintReviewers();
          reviewerResult.hidden=false;
          reviewerResult.textContent={requested:'Review requested on GitHub',pending:'These reviewers already have pending requests',
            'already-sent':'Helios already sent this reviewer request for the current revision'}[result.state];
        });
        const draftPanel = dialog.querySelector('.ws-pull-drafts'), draftList = draftPanel.querySelector('[data-draft-list]');
        const draftStatus = dialog.querySelector('[data-draft-status]'), editor = dialog.querySelector('.ws-pull-editor');
        const note = editor.querySelector('textarea'), saveNote = editor.querySelector('[data-save-draft]');
        const copyNotes = draftPanel.querySelector('[data-copy-drafts]'), draftUrl = endpoint + '/drafts';
        const reviewOutcome = draftPanel.querySelector('[data-review-outcome]'), reviewSummary = draftPanel.querySelector('[data-review-summary]');
        const submitReview = draftPanel.querySelector('[data-submit-review]'), postedReview = draftPanel.querySelector('[data-submitted-review]');
        let sendingReview = false;
        let drafts, activeNote, savingNote = false;
        const sameLine = (a,b) => a.revision === b.revision && a.path === b.path && a.side === b.side && a.line === b.line;
        const location = item => item.path + ':' + item.line + ' (' + (item.side === 'left' ? 'removed' : 'added') + ')';
        const currentDraft = item => !stale && item.revision === overview?.revision;
        function paintSubmit() {
          submitReview.disabled = sendingReview || savingNote || !!activeNote || !drafts || !overview || stale
            || ['Closed','Merged'].includes(overview.state) || (reviewOutcome.value !== 'APPROVE' && !reviewSummary.value.trim());
          reviewSummary.readOnly = sendingReview;
          reviewOutcome.disabled = sendingReview;
        }
        function paintDrafts() {
          draftPanel.hidden = !drafts;
          draftList.replaceChildren();
          draftPanel.querySelector('[data-review-copy]')?.remove();
          copyNotes.disabled = !drafts?.some(currentDraft);
          saveNote.disabled = savingNote || !activeNote || !currentDraft(activeNote) || !note.value.trim();
          paintSubmit();
          for (const draft of drafts || []) {
            const row = el('div', 'ws-pull-draft');
            const remove = el('button', 'btn sm', 'Delete draft');
            remove.type = 'button';
            remove.disabled = savingNote || sendingReview;
            remove.setAttribute('aria-label','Delete draft for ' + location(draft));
            remove.onclick = () => changeDraft(draft, '');
            row.append(el('p','faint',location(draft) + (currentDraft(draft) ? '' : ' · Earlier revision')),
              el('p','ws-pull-draft-text',draft.text),remove);
            draftList.append(row);
          }
        }
        async function changeDraft(item,text) {
          if (savingNote || sendingReview || !drafts) return;
          const {revision,path,side,line} = item;
          savingNote = true;
          note.readOnly = true;
          draftStatus.textContent = 'Saving review drafts…';
          paintDrafts();
          try {
            const {draft} = await H.call('POST',draftUrl,{link,revision,page:item.page || 1,path,side,line,text});
            drafts = drafts.filter(row=>!sameLine(row,draft));
            if (draft.text) { drafts.push(draft); draftPanel.open = true; }
            if (activeNote && sameLine(activeNote,draft)) { editor.hidden = true; activeNote = null; }
            draftStatus.textContent = draft.text ? 'Draft saved in Helios' : 'Draft deleted';
          } catch (error) {
            changed(error);
            draftStatus.textContent = error.message;
          } finally {
            savingNote = false;
            note.readOnly = false;
            paintDrafts();
          }
        }
        function draftPicker(file, revision, filePage) {
          const row = el('div','ws-patch-actions'), label = el('label','field');
          const choice = el('select','input ws-patch-pick');
          choice.dataset.reviewLine = '';
          const lines = file.patch.split('\n');
          label.append(el('span',null,'Changed line for review'),choice);
          for (const [index,anchor] of file.anchors.entries()) {
            const option = el('option',null,(anchor.side === 'left' ? '−' : '+') + anchor.line + ' · ' + lines[anchor.row].slice(1,141));
            option.value = index;
            choice.append(option);
          }
          const add = el('button','btn sm','Draft inline note');
          add.type = 'button';
          add.onclick = () => {
            if (!drafts || savingNote || sendingReview || stale || revision !== overview.revision) return;
            const {side,line} = file.anchors[Number(choice.value)];
            const selected = {revision,page:filePage,path:file.path,side,line};
            if (activeNote && !sameLine(activeNote,selected) && note.value.trim() !==
                (drafts.find(item=>sameLine(item,activeNote))?.text || '')) {
              draftStatus.textContent = 'Save or cancel the open note before choosing another line.';
              note.focus();
              return;
            }
            if (!activeNote || !sameLine(activeNote,selected)) note.value = drafts.find(item=>sameLine(item,selected))?.text || '';
            activeNote = selected;
            editor.querySelector('label span').textContent = 'Inline review note for ' + location(activeNote);
            editor.hidden = false;
            draftStatus.textContent = '';
            paintDrafts();
            note.focus();
          };
          label.classList.add('ws-pull-line-picker');
          row.append(label,add);
          return row;
        }
        note.oninput = () => { saveNote.disabled = savingNote || !activeNote || !currentDraft(activeNote) || !note.value.trim(); };
        saveNote.onclick = () => { if (activeNote) void changeDraft(activeNote,note.value); };
        editor.querySelector('[data-cancel-draft]').onclick = () => {
          if (savingNote) return;
          editor.hidden = true;
          activeNote = null;
          draftStatus.textContent = '';
          paintSubmit();
        };
        reviewOutcome.onchange = reviewSummary.oninput = paintSubmit;
        submitReview.onclick = async () => {
          if (submitReview.disabled) return;
          const notes = drafts.filter(currentDraft).map(draft=>draft.fingerprint);
          const input = {link,revision:overview.revision,event:reviewOutcome.value,body:reviewSummary.value,notes};
          sendingReview = true;
          draftStatus.textContent = 'Waiting for your confirmation…';
          paintDrafts();
          try {
            const result = window.heliosDesktop?.submitReview
              ? await window.heliosDesktop.submitReview(id,input)
              : await H.call('POST',endpoint+'/submit-review',input,{'X-Helios-StepUp':await H.auth.stepUp()});
            if (result.cancelled) { draftStatus.textContent = 'Review submission cancelled'; return; }
            if (result.error) throw Error(result.error);
            if (result.cleared) drafts = drafts.filter(draft=>!notes.includes(draft.fingerprint));
            reviewSummary.value = '';
            reviewOutcome.value = 'COMMENT';
            postedReview.href = result.url;
            postedReview.hidden = false;
            draftStatus.textContent = result.cleared ? 'Review submitted to GitHub' : 'Review submitted. Helios could not clear the local drafts.';
          } catch (error) {
            if (!changed(error)) draftStatus.textContent = error.name === 'NotAllowedError' ? 'Review submission cancelled' : error.message;
          } finally {
            sendingReview = false;
            paintDrafts();
          }
        };
        copyNotes.onclick = async () => {
          const text = [link, 'Revision ' + overview.revision, ...drafts.filter(currentDraft)
            .map(draft => location(draft) + '\n' + draft.text)].join('\n\n');
          try {
            await navigator.clipboard.writeText(text);
            draftStatus.textContent = 'Review copied';
          } catch {
            const output = el('textarea','input');
            output.readOnly = true;
            output.dataset.reviewCopy = '';
            output.setAttribute('aria-label','Review text to copy');
            output.value = text;
            draftPanel.querySelector('[data-review-copy]')?.remove();
            draftPanel.append(output);
            output.focus();
            output.select();
            draftStatus.textContent = 'Review selected. Use your copy shortcut.';
          }
        };
        function paintLink() {
          linkButton.textContent = linked ? 'Unlink from this chat' : 'Link to this chat';
          linkButton.disabled = busy || watchAction || !linked && (!overview || stale);
          watch.hidden = notice.hidden = !linked;
          watch.textContent = watching?.enabled ? 'Stop watching' : 'Watch pull request';
          watch.disabled = busy || watchAction || !watching || !watching.enabled && ['Closed','Merged'].includes(watching.state);
          const changes = watching?.changes?.join(' · ');
          notice.textContent = [watching?.enabled ? 'Watching on the Brain' : '',watching?.state,changes,watching?.error].filter(Boolean).join(' · ');
        }
        /* A refresh never disables the toggle and never swallows a change: only a change in flight does, and an
           answer a newer request replaced is dropped. */
        async function watchState(method, value) {
          const action = method !== 'GET';
          if (!dialog.open || busy || watchAction) return;
          const latest = ++watchRequest;
          if (action) watchAction = true;
          paintLink();
          try {
            const result = await H.call(method,action?url:url+'?'+new URLSearchParams({link}),value);
            if (latest !== watchRequest) return;
            linked = result.link === link;
            watching = linked ? result : undefined;
          } catch (error) {
            if (dialog.open && latest === watchRequest) status.textContent = error.message;
          } finally {
            if (action) watchAction = false;
            if (dialog.open) paintLink();
          }
        }
        watch.onclick = () => watchState('POST',{link,enabled:!watching?.enabled});
        linkButton.onclick = async () => {
          const remove = linked;
          if (busy || !remove && (!overview || stale)) return;
          busy = true;
          paintLink();
          try {
            const summary = await H.call('POST',endpoint+'/link',remove?{link,remove:true}:{link,revision:overview.revision});
            linked = summary.pullRequests?.some(item=>item.url===link) ?? false;
            watching = linked ? {enabled:false} : undefined;
            applySession(summary);
            if (dialog.open) status.textContent = linked ? 'Pull request linked' : 'Pull request unlinked';
          } catch (error) {
            if (dialog.open && !changed(error)) status.textContent = error.message;
          } finally {
            busy = false;
            if (dialog.open) paintLink();
          }
        };
        const watchTimer = setInterval(()=>watchState('GET'),15_000);
        const off = H.on('notify',()=>{ if(watching?.enabled)void watchState('GET'); });
        dialog.addEventListener('close',()=>{clearInterval(watchTimer);off();},{once:true});
        void watchState('GET');
        const changedMessage = 'The pull request changed. Refresh the review.';
        function changed(error) {
          if (error.message !== changedMessage) return false;
          request++;
          filePages = new Map();
          fileRows.clear();
          find.reset();
          results.replaceChildren();
          progress.hidden = true;
          prev.parentElement.hidden = true;
          status.textContent = changedMessage;
          worktree.disabled = true;
          stale = true;
          guide = undefined;
          paintReviewers();
          paintLink();
          paintDrafts();
          select.disabled = false;
          return true;
        }
        async function verifyRevision() {
          const revision = overview.revision, cache = filePages;
          const latest = await read();
          if (cache !== filePages) throw Error('Search view changed');
          if (latest.revision !== revision) throw Error(changedMessage);
        }
        function readFiles(number) {
          const cache = filePages;
          if (cache.has(number)) return cache.get(number);
          const value = read({ section:'files',page:number,revision:overview.revision }).catch(error=>{
            if (cache.get(number) === value) cache.delete(number);
            throw error;
          });
          cache.set(number,value);
          return value;
        }
        const find = diffFind(dialog,results,{
          changed, verify:verifyRevision,
          async *read(current) {
            const cache = filePages;
            await verifyRevision();
            for (let number=1;number<=20&&current()&&cache===filePages;number++) {
              const value = await readFiles(number);
              if (!current() || cache !== filePages) return;
              const patches = value.files.map(file=>({patch:filterWhitespace ? whitespaceView(file)?.search : file.patch,open:()=>{
                if (cache !== filePages || select.value !== 'files') return;
                if (page !== number || !fileRows.has(file.path)) {
                  request++;
                  showFilePage(value,number);
                }
                const row = fileRows.get(file.path);
                if (!row) return;
                row.open = true;
                return row.querySelector('pre');
              }}));
              yield {patches,omitted:value.omitted || number===20 && value.more};
              if (!value.more) return;
            }
          },
        });
        function markdown(value) {
          const node = el('div', 'ws-pull-body');
          H.markdown(node, value, true);
          return node;
        }
        function activity(heading, entries) {
          results.append(el('h4', null, heading));
          if (!entries.length) results.append(el('p', 'faint', 'None on this page'));
          for (const item of entries) {
            const location = item.path && (item.path + (item.line ? ':' + item.line : ''));
            const who = [item.author, cap(item.state.toLowerCase().replaceAll('_', ' ')), location, item.date && new Date(item.date).toLocaleString()].filter(Boolean);
            const entry = el('div', 'ws-pull-activity');
            if (item.anchor) entry.dataset.pullAnchor = item.anchor;
            entry.append(el('p', 'faint', who.join(' · ')), ...(item.body ? [markdown(item.body)] : []));
            if (item.replyTo) {
              const reply = el('button','btn sm','Reply');
              reply.type = 'button';
              reply.onclick = () => openReviewReply(id,endpoint,link,overview.revision,item,(url,body)=>{
                if (!entry.isConnected || [...entry.querySelectorAll('a[data-review-reply]')].some(a=>a.href===url)) return;
                const link = el('a','btn sm','Open reply on GitHub');
                link.href=url;
                link.target='_blank';
                link.rel='noopener noreferrer';
                link.dataset.reviewReply='';
                entry.append(el('p','faint','Reply posted'),markdown(body),link);
              });
              entry.append(reply);
            }
            results.append(entry);
          }
        }
        function countViewed() {
          const rows = Array.from(fileRows.values());
          progress.hidden = !rows.length;
          progress.textContent = rows.filter(row=>row.querySelector('[data-file-viewed]').checked).length + ' of ' + rows.length + ' files viewed on this page';
        }
        function fileSummary(row, file, path) {
          const summary = el('summary','ws-pull-file-summary'), label = el('label','ws-pull-viewed');
          const input = el('input');
          const changedBadge = el('span','faint ws-pull-changed','Changed since viewed');
          const revision = overview.revision, filePage = page, key = revision+'\0'+file.path;
          input.type = 'checkbox';
          input.dataset.fileViewed = '';
          input.setAttribute('aria-label','Viewed '+path);
          input.checked = viewedEdits.get(key) ?? file.viewed;
          input.disabled = viewing.has(key);
          changedBadge.hidden = !file.changedSinceViewed || viewedEdits.has(key);
          label.append(input,el('span',null,'Viewed'));
          label.addEventListener('click',event=>event.stopPropagation());
          summary.append(el('span',null,path),changedBadge,label);
          input.addEventListener('change',async()=>{
            const before = viewedEdits.get(key) ?? !!file.viewed;
            let checked = before;
            viewing.add(key);
            input.disabled = true;
            try {
              const result = await H.call('POST',endpoint+'/viewed',{link,revision,page:filePage,path:file.path,viewed:input.checked});
              checked = result.viewed;
              viewedEdits.set(key,checked);
              file.viewed = checked;
              if (row.isConnected) row.open = !checked;
            } catch(error) {
              if (dialog.open && overview.revision===revision && !changed(error)) status.textContent = error.message;
            } finally {
              viewing.delete(key);
              if (dialog.open && overview.revision===revision) {
                const visibleRow = fileRows.get(file.path);
                const visible = visibleRow?.querySelector('[data-file-viewed]');
                if (visible) { visible.checked = checked; visible.disabled = false; }
                if (viewedEdits.has(key)) visibleRow?.querySelector('.ws-pull-changed')?.setAttribute('hidden','');
                countViewed();
              }
            }
          });
          return summary;
        }
        const diffLayout = bindDiffLayout(dialog,find,(row,open)=>{
          row.open = open && !row.querySelector('[data-file-viewed]').checked;
        });
        diffLayout.querySelector('ui-switch').addEventListener('checkedchange',event=>{
          filterWhitespace = event.detail.value;
          H.prefs.set('gitIgnoreWhitespace',filterWhitespace ? '1' : '');
          for (const row of fileRows.values()) {
            const card = row.querySelector('.ws-patch-card');
            if (!card) continue;
            const hidden = filterWhitespace ? row.whitespaceRows() : undefined;
            const anchored = [...row.querySelectorAll('.ws-pull-target[data-patch-row]')]
              .some(line=>hidden?.has(Number(line.dataset.patchRow)));
            card.setWhitespaceRows(anchored ? undefined : hidden);
          }
          find.refresh();
        });
        function render(value) {
          if (value.files) {
            for (const file of value.files) {
              const row = el('details', 'ws-diff'), path = file.previous ? file.previous + ' → ' + file.path : file.path;
              row.whitespaceRows = () => whitespaceView(file)?.hidden;
              const card = file.patch ? patchCard(file.patch,file.path,'',{
                  source:'GitHub pull request #' + overview.number + ' at commit ' + overview.revision.slice(41), downloadable:false, markRows:true,
                  split:H.prefs.flag('gitSplitDiff'),
                  hiddenRows:filterWhitespace ? row.whitespaceRows() : undefined,
                  addDraft: addPatchToDraft(addDraft,dialog)
                }) : el('p', 'faint', 'GitHub has no inline preview for this file.');
              row.append(fileSummary(row,file,path), el('p', 'faint', [cap(file.status), '+' + file.additions, '−' + file.deletions].join(' · ')), card);
              if (drafts && file.anchors?.length) row.append(draftPicker(file,overview.revision,page));
              fileRows.set(file.path,row);
              const key = overview.revision+'\0'+file.path;
              row.open = !(viewedEdits.get(key) ?? file.viewed)
                && (file.changedSinceViewed && !viewedEdits.has(key) || diffFileDefault()==='expanded');
              results.append(row);
            }
            if (!value.files.length && !value.omitted) results.append(el('p', 'faint', 'No changed files on this page'));
            if (value.omitted) results.append(el('p', 'faint', 'Protected paths were excluded.'));
          } else if (value.commits) {
            for (const commit of value.commits) {
              const row = el('p', 'ws-pull-commit'), button = el('button', 'btn sm', 'Review locally');
              row.dataset.pullAnchor = commit.id;
              button.type = 'button';
              button.onclick = () => {
                const href = link.replace(/\/pull\/\d+$/, '/commit/') + commit.id;
                dialog.close();
                openGitReview(id, addDraft, { href, lookup: href });
              };
              row.append(el('span', null, commit.id.slice(0, 12) + ' · ' + commit.title), button);
              results.append(row);
            }
            if (!value.commits.length) results.append(el('p', 'faint', 'No commits on this page'));
          } else if (value.checks) {
            for (const check of value.checks) {
              const row = el('p', null, check.name + ' · ' + cap(check.status.replaceAll('_', ' ')));
              if (check.id) row.dataset.pullAnchor = check.id;
              results.append(row);
            }
            if (!value.checks.length) results.append(el('p', 'faint', 'No checks on this page'));
            for (const name of value.unavailable) results.append(el('p', 'faint', name + ' could not be loaded.'));
          } else {
            activity('Comments', value.comments);
            activity('Reviews', value.reviews);
            activity('Inline review comments', value.inlineComments);
          }
        }
        function showFilePage(value, number) {
          page = number;
          fileRows.clear();
          results.replaceChildren();
          render(value);
          countViewed();
          prev.disabled = page <= 1;
          next.disabled = !value.more || page >= 150;
          prev.parentElement.hidden = prev.disabled && next.disabled;
          status.textContent = page > 1 ? 'Page ' + page : '';
          select.disabled = false;
        }
        function renderGuide() {
          const current=request, revision=overview.revision;
          if(guide?.revision!==revision)guide=undefined;
          const control=el('ui-button'), write=el('button','btn sm',guide||rewriteGuide?'Rewrite guide':'Write guide');
          write.type='button';
          control.append(write);
          const note=el('p','faint');
          note.setAttribute('role','status');
          results.replaceChildren(control,note);
          if(rewriteGuide&&!guide)note.textContent='Write a new guide for this revision.';
          if(guide){
            if(guide.limited)note.textContent='This guide covers a subset of the pull request patches.';
            const stops=el('ol','ws-pull-guide');
            for(const entry of guide.entries){
              const place=entry.anchor ? ` at ${entry.anchor.side==='right' ? 'new' : 'old'} line ${entry.anchor.line}` : '';
              const stop=el('li'), control=el('ui-button'), button=el('button','btn sm','Review '+entry.path+place);
              button.type='button';
              button.onclick=()=>{
                anchor={path:entry.path,...(entry.anchor ? {...entry.anchor,end:entry.anchor.line} : {})};
                page=entry.page;
                select.value='files';
                void load();
              };
              stop.append(el('strong',null,entry.path));
              if(entry.focus)stop.append(el('p','faint','Look closely'));
              control.append(button);
              stop.append(el('p',null,entry.note),control);
              stops.append(stop);
            }
            results.append(stops);
          }
          control.addEventListener('action',event=>{
            note.textContent='Writing guide with a local model…';
            event.detail.waitUntil(H.call('POST',endpoint+'/guide',{link,revision}).then(value=>{
              if(!dialog.open||current!==request)return;
              guide=value;
              rewriteGuide=false;
              renderGuide();
              results.querySelector('button')?.focus();
            }).catch(error=>{
              if(dialog.open&&current===request&&!changed(error))note.textContent=error.message;
            }));
          });
        }
        async function fileHash(path) {
          const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(path));
          return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
        }
        async function locateAnchor(section, first, readPage, wanted, current) {
          if(section==='files' && wanted.path){
            const file=first.files.find(item=>item.path===wanted.path);
            if(file)return {value:first,number:page,file};
            return;
          }
          let value = first;
          for (let number=1;number<=10&&current();number++) {
            if (number>1) value=await readPage(number);
            if (section==='files') {
              const matches=await Promise.all(value.files.map(async file=>await fileHash(file.path)===wanted.hash ||
                file.previous && await fileHash(file.previous)===wanted.hash ? file : null));
              const file=matches.find(Boolean);
              if (file) return {value,number,file};
            } else {
              const entries=value.commits || value.checks || [...value.comments,...value.reviews,...value.inlineComments];
              if (entries.some(item=>String(item.anchor || item.id)===wanted.id)) return {value,number};
            }
            if (!value.more) break;
          }
        }
        function revealAnchor(item,wanted) {
          let row = item.file ? fileRows.get(item.file.path) :
            [...results.querySelectorAll('[data-pull-anchor]')].find(entry=>entry.dataset.pullAnchor===wanted.id);
          if (!row) return;
          if (item.file) {
            row.open = true;
            if (wanted.line) {
              const start=item.file.anchors?.find(line=>line.side===wanted.side&&line.line===wanted.line);
              const anchors = item.file.anchors?.filter(line=>line.side===wanted.side&&line.line>=wanted.line&&line.line<=wanted.end) || [];
              if (filterWhitespace && anchors.some(line=>row.whitespaceRows()?.has(line.row))) {
                row.querySelector('.ws-patch-card')?.setWhitespaceRows(undefined);
              }
              const lines=new Map([...row.querySelectorAll('[data-patch-row]')].map(span=>[Number(span.dataset.patchRow),span]));
              const first=start&&lines.get(start.row);
              if (!first) status.textContent = 'The file is open. The linked line is unavailable in this diff.';
              else {
                for (const line of anchors) lines.get(line.row)?.classList.add('ws-pull-target');
                const choice=row.querySelector('[data-review-line]');
                if(choice)choice.value=String(item.file.anchors.indexOf(start));
                row=first;
              }
            }
          }
          row.classList.add('ws-pull-target');
          row.tabIndex=-1;
          row.focus({preventScroll:true});
          row.scrollIntoView({block:'nearest'});
        }
        async function load(refresh = false, keepFind = false) {
          const current = ++request, section = select.value, wanted = anchor;
          diffLayout.hidden = section!=='files';
          status.textContent = 'Loading pull request…';
          if (keepFind) find.leaveMatch();
          else { find.reset(); filePages = new Map(); }
          fileRows.clear();
          results.replaceChildren();
          progress.hidden = true;
          if (refresh) viewedEdits.clear();
          prev.parentElement.hidden = true;
          select.disabled = !overview || refresh;
          if (refresh) { worktree.disabled = true; mergePull.disabled = true; }
          try {
            if (refresh || !overview) {
              const meta = await read();
              if (!dialog.open || current !== request) return;
              overview = meta;
              worktree.disabled = false;
              stale = false;
              paintReviewers();
              paintLink();
              if (!drafts || refresh && !sendingReview && !savingNote) {
                try {
                  const saved = await H.call('GET',draftUrl+'?'+new URLSearchParams({link}));
                  if (!dialog.open || current !== request) return;
                  drafts = saved.drafts;
                  if (!sendingReview && !savingNote) draftStatus.textContent = '';
                } catch (error) {
                  if (!dialog.open || current !== request) return;
                  draftStatus.textContent = error.message;
                }
              }
              paintDrafts();
              title.textContent = '#' + meta.number + ' ' + meta.title;
              details.textContent = [meta.state, meta.author, meta.head + ' → ' + meta.base, meta.changedFiles + ' files', '+' + meta.additions, '−' + meta.deletions].filter(Boolean).join(' · ');
            }
            if (section === 'files' && keepFind && filePages.has(page)) await verifyRevision();
            if (!dialog.open || current !== request) return;
            if (section==='guide') {
              const saved=await H.call('GET',endpoint+'/guide?'+new URLSearchParams({link,revision:overview.revision}));
              if (!dialog.open || current !== request) return;
              guide=saved.guide;
              rewriteGuide=saved.rewrite;
              renderGuide();
              find.finish();
              status.textContent='';
              return;
            }
            const readPage = number => section === 'files' ? readFiles(number) : read({section,page:number,revision:overview.revision});
            let value = section ? await readPage(page) : null;
            if (!dialog.open || current !== request) return;
            const match = wanted && section && await locateAnchor(section,value,readPage,wanted,()=>dialog.open&&current===request)
              .catch(error=>{ if(error.message===changedMessage)throw error; return null; });
            if (!dialog.open || current !== request) return;
            if (match) await verifyRevision();
            if (!dialog.open || current !== request) return;
            if (match) { value=match.value; page=match.number; }
            if (section === 'files') {
              showFilePage(value,page);
              if (!keepFind) find.finish(false, overview.changedFiles > 0);
            } else {
              if (value) {
                render(value);
                prev.disabled = page <= 1;
                next.disabled = !value.more || page >= 150;
                prev.parentElement.hidden = prev.disabled && next.disabled;
              } else results.append(overview.body ? markdown(overview.body) : el('p', 'faint', 'No description'));
              find.finish();
              status.textContent = page > 1 ? 'Page ' + page : '';
            }
            if (match) revealAnchor(match,wanted);
            else if (wanted) status.textContent = wanted.path ? 'The guided file is unavailable in this diff.' : 'The linked item was unavailable in the first 10 pages. Open it on GitHub.';
          } catch (error) {
            if (dialog.open && current === request) {
              if (!changed(error)) status.textContent = error.message;
            }
          } finally {
            if (current === request) select.disabled = !overview;
          }
        }
        dialog.querySelector('[data-refresh-pull]').onclick = () => { page = 1; load(true); };
        mergePull.onclick = () => openPullMerge(id,endpoint,link,overview,dialog,() => { page = 1; void load(true); });
        worktree.onclick = () => openPullWorktree(id, endpoint, link, overview, dialog);
        select.onchange = () => { anchor = null; page = 1; load(); };
        prev.onclick = () => { anchor = null; page--; load(false,select.value==='files'); };
        next.onclick = () => { anchor = null; page++; load(false,select.value==='files'); };
        load();
      },
      onSubmit: () => true
    });
  }

  function openPullMerge(id,endpoint,link,meta,parent,finished) {
    let preview, merged = false;
    H.openDialog({
      title:'Merge pull request',submit:'Review merge',
      fields:'<label class="field" data-merge-fields><span>Merge method</span><select class="input" name="method">'+
        '<option value="merge">Create a merge commit</option><option value="squash">Squash and merge</option><option value="rebase">Rebase and merge</option></select></label>'+
        '<div data-merge-review></div>',
      onSubmit(form,dialog) {
        if (merged) return true;
        const submit=form.querySelector('[type=submit]'), error=dialog.querySelector('.dlg-error');
        const fields=form.querySelector('[data-merge-fields]'), review=form.querySelector('[data-merge-review]');
        if (submit.disabled) return 'Waiting for GitHub…';
        submit.disabled=true;
        form.elements.method.disabled=true;
        void (async()=>{
          try {
            if (!preview) {
              preview=await H.call('POST',endpoint+'/preview-merge',{link,revision:meta.revision,method:form.elements.method.value});
              if (!dialog.open) return;
              review.replaceChildren(el('p',null,preview.title),el('p',null,preview.head+' → '+preview.base),
                el('p','faint','Head '+preview.revision.slice(41,53)+' · Base '+preview.revision.slice(0,12)));
              submit.textContent='Merge pull request';
              error.hidden=true;
              return;
            }
            const input={link,revision:preview.revision,method:preview.method,confirmation:preview.confirmation};
            let result;
            if (window.heliosDesktop?.mergePullRequest) result=await window.heliosDesktop.mergePullRequest(id,input);
            else {
              const step=await H.auth.stepUp();
              if (!dialog.open) return;
              result=await H.call('POST',endpoint+'/submit-merge',input,{'X-Helios-StepUp':step});
            }
            if (result.cancelled) { error.hidden=true; return; }
            if (result.error) throw Error(result.error);
            merged=true;
            const resultLink=el('a','btn sm','Open on GitHub');
            resultLink.href=result.url; resultLink.target='_blank'; resultLink.rel='noopener noreferrer';
            fields.hidden=true;
            review.replaceChildren(el('p',null,'Pull request merged · '+result.sha.slice(0,12)),resultLink);
            submit.textContent='Close';
            error.hidden=true;
            if (parent.open) finished();
          } catch (e) {
            preview=undefined;
            review.replaceChildren();
            submit.textContent='Review merge';
            error.textContent=e.name==='NotAllowedError'?'Merge cancelled':e.message;
          } finally {
            submit.disabled=false;
            if (!preview) form.elements.method.disabled=false;
          }
        })();
        return preview?'Waiting for confirmation…':'Checking pull request on GitHub…';
      }
    });
  }

  function openReviewerRequest(id,endpoint,link,meta,finished) {
    H.openDialog({
      title:'Request reviewers',submit:'Confirm reviewer request',
      text:'GitHub will notify the people and teams you request.',
      fields:H.dialogField('GitHub usernames','reviewers','octocat','Separate multiple usernames with commas.') +
        H.dialogField('GitHub team slugs','teams','design-team','Separate multiple team slugs with commas.'),
      onSubmit(form,dialog) {
        const submit=form.querySelector('[type=submit]');
        if(submit.disabled)return 'Waiting for confirmation…';
        const names=value=>value.split(',').map(name=>name.trim().replace(/^@/,'')).filter(Boolean);
        const reviewers=names(form.elements.reviewers.value), teams=names(form.elements.teams.value);
        if(!reviewers.length&&!teams.length)return 'Enter at least one reviewer or team.';
        if(reviewers.length+teams.length>20)return 'Enter up to 20 reviewers and teams.';
        const input={link,revision:meta.revision,reviewers,teams}, error=dialog.querySelector('.dlg-error');
        submit.disabled=true;
        void (async()=>{
          try{
            const result=window.heliosDesktop?.requestReviewers
              ? await window.heliosDesktop.requestReviewers(id,input)
              : await H.call('POST',endpoint+'/submit-reviewers',input,{'X-Helios-StepUp':await H.auth.stepUp()});
            if(result.cancelled){error.textContent='Reviewer request cancelled';return;}
            if(result.error)throw Error(result.error);
            finished(result);
            if(dialog.open)dialog.close();
          }catch(e){error.textContent=e.name==='NotAllowedError'?'Reviewer request cancelled':e.message;}
          finally{submit.disabled=false;}
        })();
        return 'Waiting for confirmation…';
      },
    });
  }

  function openReviewReply(id,endpoint,link,revision,comment,finished) {
    H.openDialog({
      title:'Reply to review comment',submit:'Post reply',
      text:[comment.author,comment.path+(comment.line?':'+comment.line:'')].filter(Boolean).join(' · '),
      fields:'<label class="field"><span>Reply</span><textarea class="input" name="reply" rows="4" maxlength="4000"></textarea></label>',
      onSubmit(form,dialog) {
        const body=form.elements.reply.value.trim(), submit=form.querySelector('[type=submit]');
        if(submit.disabled)return 'Waiting for confirmation…';
        if(!body)return 'Enter a reply.';
        const input={link,revision,comment:comment.replyTo,body}, error=dialog.querySelector('.dlg-error');
        submit.disabled=true;
        void (async()=>{
          try{
            const result=window.heliosDesktop?.replyToReview
              ? await window.heliosDesktop.replyToReview(id,input)
              : await H.call('POST',endpoint+'/submit-reply',input,{'X-Helios-StepUp':await H.auth.stepUp()});
            if(result.cancelled){error.textContent='Reply cancelled';return;}
            if(result.error)throw Error(result.error);
            finished(result.url,body);
            if(dialog.open)dialog.close();
          }catch(e){error.textContent=e.name==='NotAllowedError'?'Reply cancelled':e.message;}
          finally{submit.disabled=false;}
        })();
        return 'Waiting for confirmation…';
      },
    });
  }

  function openPullWorktree(id, endpoint, link, meta, review) {
    let busy = false;
    H.openDialog({
      title: 'Work on this pull request', submit: 'Create worktree',
      text: `Start a new project session at commit ${meta.revision.slice(41, 53)}. Helios downloads the reviewed commit from GitHub if needed.`,
      fields: H.dialogField('Worktree folder name', 'name', 'pr-' + meta.number, '', 'pr-' + meta.number) +
        H.dialogField('New branch name', 'branch', 'helios/pr-' + meta.number, 'Leave blank for detached HEAD.'),
      init(dialog) { wsp.suggestWorktreeBranch(dialog,id); },
      onSubmit(form, dialog) {
        const name = form.elements.name.value.trim(), branch = form.elements.branch.value.trim();
        if (!name) return 'Enter a worktree folder name.';
        if (!busy) {
          busy = true;
          H.call('POST', endpoint + '/worktree', { link, revision:meta.revision, name, ...(branch ? { branch } : {}) }).then(async ({ id }) => {
            await wsp.refresh();
            if (!dialog.open || dialog.inert) { H.toast('Pull request worktree created'); return; }
            dialog.addEventListener('close', () => {
              review.addEventListener('close', () => {
                H.addViews('chats', { [id]: H.workspace.view });
                openBesideProject(id)?.appendDraft(`Review GitHub pull request #${meta.number} at commit ${meta.revision.slice(41)}.\n${link}`);
              }, { once:true });
              review.close();
            }, { once:true });
            dialog.close();
          }, error => {
            const message = dialog.querySelector('.dlg-error');
            message.textContent = error.message; message.hidden = false;
          }).finally(() => { busy = false; });
        }
        return 'Creating worktree…';
      }
    });
  }

  async function openPullCreation(id, parent) {
    const endpoint = BASE+'/'+id+'/pull/';
    let options;
    try { options = await H.call('GET',endpoint+'creation-options'); }
    catch (error) { if (parent.open) H.toast(error.message); return; }
    if (!parent.open) return;
    const repositories = options.repositories.map(repo=>'<option value="'+esc(repo)+'">'+esc(repo)+'</option>').join('');
    let preview, published = false;
    H.openDialog({
      title:'Create pull request',submit:'Review pull request',
      textHtml:'From the checked-out branch <strong>'+esc(options.branch)+'</strong>',
      fields:'<div data-pull-creation-fields>'+
        '<label class="field"><span>Source repository</span><select class="input" name="headRepository">'+repositories+'</select></label>'+
        '<label class="field"><span>Target repository</span><select class="input" name="repository">'+repositories+'</select></label>'+
        H.dialogField('Base branch','base','Repository default',null)+
        '<label class="field"><span>Title</span><input class="input" name="title" maxlength="256"></label>'+
        '<label class="field"><span>Description</span><textarea class="input" name="body" rows="4" maxlength="4000"></textarea></label>'+
        '<ui-button><button type="button" class="btn sm" data-draft-pull>Draft pull request</button></ui-button>'+
        '<p class="faint" role="status" data-pull-draft-status hidden></p>'+
        '<label class="ws-carry-edits"><input type="checkbox" name="draft"> Create as draft</label></div>'+
        '<div data-pull-creation-review></div>',
      init(dialog) {
        const form=dialog.querySelector('form'), button=dialog.querySelector('[data-draft-pull]');
        const status=dialog.querySelector('[data-pull-draft-status]'), submit=form.querySelector('[type=submit]');
        let edits=0;
        form.addEventListener('input',()=>edits++);
        button.parentElement.addEventListener('action',event=>{
          if(submit.disabled || preview) return;
          const started=edits;
          const input=Object.fromEntries(['repository','headRepository','base'].map(name=>[name,form.elements[name].value.trim()]));
          status.hidden=false;
          status.textContent='Drafting with a local model…';
          event.detail.waitUntil(H.call('POST',endpoint+'draft-creation',input).then(draft=>{
            if(!dialog.open || preview || submit.disabled) return;
            if(edits!==started) { status.textContent='Your edits were kept'; return; }
            form.elements.title.value=draft.title;
            form.elements.body.value=draft.body;
            status.textContent='Draft ready to edit';
          }).catch(error=>{ if(dialog.open) status.textContent=error.message; }));
        });
      },
      onSubmit(form,dialog) {
        if (published) return true;
        const submit=form.querySelector('[type=submit]'),error=dialog.querySelector('.dlg-error'),fields=form.querySelector('[data-pull-creation-fields]');
        const review=form.querySelector('[data-pull-creation-review]');
        if (submit.disabled) return 'Waiting for GitHub…';
        const input=Object.fromEntries(['repository','headRepository','base','title','body'].map(name=>[name,form.elements[name].value.trim()]));
        input.draft=form.elements.draft.checked;
        if (!input.title) return 'Enter a title.';
        const controls=fields.querySelectorAll('input,select,textarea,button');
        submit.disabled=true;
        controls.forEach(node=>node.disabled=true);
        void (async()=>{
          try {
            if (!preview) {
              const response=await H.call('POST',endpoint+'preview-creation',input);
              if (!dialog.open) return;
              preview=response;
              review.replaceChildren(el('p',null,preview.headRepository+':'+preview.branch+' → '+preview.repository+':'+preview.base),
                el('p','faint','Head '+preview.headCommit.slice(0,12)+' · Base '+preview.baseCommit.slice(0,12)));
              submit.textContent=preview.draft?'Create draft PR':'Create pull request';
              error.hidden=true;
              return;
            }
            const request={...input,base:preview.base,revision:preview.revision};
            let result;
            if (window.heliosDesktop?.createPullRequest) result=await window.heliosDesktop.createPullRequest(id,request);
            else {
              const step=await H.auth.stepUp();
              if (!dialog.open) return;
              result=await H.call('POST',endpoint+'submit-creation',request,{'X-Helios-StepUp':step});
            }
            if (result.cancelled) { error.hidden=true; return; }
            if (result.error) throw Error(result.error);
            published=true;
            const link=el('a','btn sm','Open on GitHub');
            link.href=result.url;
            link.target='_blank';
            link.rel='noopener noreferrer';
            fields.hidden=true;
            review.replaceChildren(el('p',null,result.branchMoved
              ? 'Pull request created. A branch moved during creation. Review the changes on GitHub.'
              : preview.draft?'Draft pull request created.':'Pull request created.'),link);
            submit.textContent='Close';
            error.hidden=true;
          } catch (e) {
            preview=undefined;
            review.replaceChildren();
            submit.textContent='Review pull request';
            error.textContent=e.name==='NotAllowedError'?'Pull request creation cancelled':e.message;
          } finally {
            submit.disabled=false;
            if (!preview) controls.forEach(node=>node.disabled=false);
          }
        })();
        return preview?'Waiting for confirmation…':'Checking branches on GitHub…';
      }
    });
  }

  async function openPushBranch(id, parent) {
    const endpoint = BASE+'/'+id+'/git/';
    let options;
    try { options = await H.call('GET',endpoint+'push-options'); }
    catch (error) { if (parent.open) H.toast(error.message); return; }
    if (!parent.open) return;
    const repositories = options.repositories.map(repo=>'<option value="'+esc(repo)+'">'+esc(repo)+'</option>').join('');
    let preview, finished = false;
    H.openDialog({
      title:'Push branch', submit:'Review push',
      textHtml:'From the checked-out branch <strong>'+esc(options.branch)+'</strong>',
      fields:'<label class="field" data-push-fields><span>Repository</span><select class="input" name="repository">'+repositories+'</select></label><div data-push-review></div>',
      onSubmit(form,dialog) {
        if (finished) return true;
        const submit=form.querySelector('[type=submit]'), error=dialog.querySelector('.dlg-error');
        const fields=form.querySelector('[data-push-fields]'), review=form.querySelector('[data-push-review]');
        const repository=form.elements.repository;
        if (submit.disabled) return 'Waiting for confirmation…';
        submit.disabled=true;
        repository.disabled=true;
        void (async()=>{
          try {
            if (!preview) {
              preview=await H.call('POST',endpoint+'preview-push',{repository:repository.value});
              if (!dialog.open) return;
              review.replaceChildren(el('p',null,preview.repository+':'+preview.branch),
                el('p','faint','Head '+preview.head.slice(0,12)+' · '+(preview.previous ? 'Remote '+preview.previous.slice(0,12) : 'New remote branch')));
              if (preview.upToDate) {
                review.append(el('p',null,'Branch is already up to date.'));
                finished=true;
                submit.textContent='Close';
              } else submit.textContent='Push branch';
              error.hidden=true;
              return;
            }
            const input={repository:preview.repository,revision:preview.revision};
            let result;
            if (window.heliosDesktop?.pushBranch) result=await window.heliosDesktop.pushBranch(id,input);
            else {
              const step=await H.auth.stepUp();
              if (!dialog.open) return;
              result=await H.call('POST',endpoint+'submit-push',input,{'X-Helios-StepUp':step});
            }
            if (result.cancelled) { error.hidden=true; return; }
            if (result.error) throw Error(result.error);
            finished=true;
            fields.hidden=true;
            const link=el('a','btn sm','Open on GitHub');
            link.href=result.url; link.target='_blank'; link.rel='noopener noreferrer';
            review.replaceChildren(el('p',null,'Branch pushed · '+result.head.slice(0,12)),link);
            submit.textContent='Close';
            error.hidden=true;
          } catch (e) {
            preview=undefined;
            review.replaceChildren();
            submit.textContent='Review push';
            error.textContent=e.name==='NotAllowedError'?'Push cancelled':e.message;
          } finally {
            submit.disabled=false;
            if (!preview) repository.disabled=false;
          }
        })();
        return preview?'Waiting for confirmation…':'Checking branch on GitHub…';
      }
    });
  }

  async function openPublishRepository(id, parent, refreshGit) {
    const endpoint = BASE+'/'+id+'/git/';
    let options;
    try { options = await H.call('GET',endpoint+'publish-options'); }
    catch (error) { if (parent.open) H.toast(error.message); return; }
    if (!parent.open) return;
    let preview, finished = false;
    H.openDialog({
      title:'Publish to GitHub', submit:'Review publication',
      textHtml:'Publish branch <strong>'+esc(options.branch)+'</strong> and its commit history to GitHub. Uncommitted files stay local.',
      fields:'<div data-publish-fields><p class="faint">Owner: '+esc(options.owner)+'</p>' +
        '<label class="field"><span>Repository name</span><input class="input" name="name" maxlength="100" autocomplete="off" spellcheck="false" value="'+esc(options.name)+'"></label>' +
        '<label class="field"><span>Visibility</span><select class="input" name="visibility"><option value="private">Private</option><option value="public">Public</option></select></label></div><div data-publish-review></div>',
      onSubmit(form,dialog) {
        if (finished) return true;
        const submit=form.querySelector('[type=submit]'), error=dialog.querySelector('.dlg-error');
        const fields=form.querySelector('[data-publish-fields]'), review=form.querySelector('[data-publish-review]');
        const name=form.elements.name, visibility=form.elements.visibility;
        if (submit.disabled) return 'Waiting for confirmation…';
        if (!preview) {
          name.value=name.value.trim().toLowerCase();
          if (!name.value) return 'Enter a repository name.';
        }
        submit.disabled=true;
        name.disabled=visibility.disabled=true;
        void (async()=>{
          try {
            if (!preview) {
              preview=await H.call('POST',endpoint+'preview-publish',{name:name.value,private:visibility.value==='private'});
              if (!dialog.open || dialog.inert) return;
              const edit=el('button','btn sm','Edit publication details');
              edit.type='button';
              edit.onclick=()=>{
                if (submit.disabled) return;
                preview=undefined;
                review.replaceChildren();
                submit.textContent='Review publication';
                name.disabled=visibility.disabled=false;
                name.focus();
              };
              review.replaceChildren(el('p',null,preview.repository+' ('+(preview.private?'Private':'Public')+')'),
                el('p',null,'Branch '+preview.branch+' at '+preview.head),edit);
              submit.textContent='Publish to GitHub';
              error.hidden=true;
              return;
            }
            const input={name:name.value,private:preview.private,revision:preview.revision};
            let result;
            if (window.heliosDesktop?.publishRepository) result=await window.heliosDesktop.publishRepository(id,input);
            else {
              const step=await H.auth.stepUp();
              if (!dialog.open || dialog.inert) return;
              result=await H.call('POST',endpoint+'submit-publish',input,{'X-Helios-StepUp':step});
            }
            if (result.cancelled) { error.hidden=true; return; }
            if (result.error) throw Error(result.error);
            finished=true;
            fields.hidden=true;
            const link=el('a','btn sm','Open on GitHub');
            link.href=result.url; link.target='_blank'; link.rel='noopener noreferrer';
            review.replaceChildren(el('p',null,result.warning?'Repository created':'Published commit '+result.head.slice(0,12)),link);
            if (result.warning) review.append(el('p','field error',result.warning));
            submit.textContent='Close';
            error.hidden=true;
            if (parent.open) void refreshGit();
            if (!dialog.open || dialog.inert) H.toast(result.warning || 'Repository published to GitHub');
          } catch (e) {
            preview=undefined;
            review.replaceChildren();
            submit.textContent='Review publication';
            error.textContent=e.name==='NotAllowedError'?'Publication cancelled':e.message;
            error.hidden=false;
          } finally {
            submit.disabled=false;
            if (!preview) name.disabled=visibility.disabled=false;
          }
        })();
        return preview?'Waiting for confirmation…':'Checking repository…';
      }
    });
  }

  function openGitReview(id, addDraft, linked, worktree, openFile, initialRepository) {
    const url = `${BASE}/${id}/git`;
    const companionFolders = !linked && !worktree ? wsp.list.find(session=>session.id===id)?.dirs || [] : [];
    function startWorktreeSession(path) {
      const source = wsp.list.find(session => session.id===id);
      H.workspace.newProject(path,source?.projectRoot || source?.cwd);
    }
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
          '<label class="field" hidden><span>New branch name</span><input class="input" name="branch" maxlength="120" placeholder="helios/my-change" autocomplete="off" spellcheck="false"></label>' +
          (selection ? '' : carryEditsField),
        init(dialog) {
          const { checkout, start, branch, carryEdits } = dialog.querySelector('form').elements;
          wsp.suggestWorktreeBranch(dialog,id);
          const updateCopy = () => { if (carryEdits) carryEdits.parentElement.hidden = start.value !== 'HEAD'; };
          start.onchange = updateCopy;
          checkout.onchange = () => {
            branch.parentElement.hidden = checkout.value !== 'new';
            for (const option of start.options) option.disabled = checkout.value === 'attach' && !option.value.startsWith('refs/heads/');
            if (start.selectedOptions[0]?.disabled) start.value = [...start.options].find(option => !option.disabled).value;
            updateCopy();
          };
        },
        onSubmit(form, dialog) {
          const { name: nameField, checkout, start, branch, carryEdits } = form.elements;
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
            ...(checkout.value === 'attach' ? { attach: true } : {}),
            ...(start.value === 'HEAD' && carryEdits?.checked ? { carryEdits: true } : {})
          }).then(({ path }) => {
            if (!dialog.open) { H.toast('Worktree created'); return; }
            dialog.close();
            startWorktreeSession(path);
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
      title: worktree ? 'Worktree changes' : linked ? 'Commit changes' : 'Git changes', submit: 'Close',
      ...(worktree ? {text:worktree} : {}),
      fields: '<div class="ws-git"><label class="field" data-git-repository hidden><span>Repository</span><select class="input"><option value="">Main repository</option></select></label>' +
        '<label class="field ws-git-source" hidden><span>Review source</span><select class="input"><option value="">Checkout changes</option>' +
        (worktree ? '' : '<option value="commits">Commits</option>') + '</select></label>' +
        '<label class="field ws-git-history-base" hidden><span>Commit range</span><select class="input"><option value="">Current history</option></select></label>' +
        '<label class="field ws-git-commit" hidden><span>Commit</span><select class="input" aria-label="Commit"></select></label>' +
        '<div class="ws-git-head"><span role="status"></span><button class="btn sm" type="button">Refresh</button></div>' +
        '<label class="ws-git-whitespace">Ignore whitespace <ui-switch aria-label="Ignore whitespace"'+
        (H.prefs.flag('gitIgnoreWhitespace') ? ' default-checked' : '')+'><ui-switch-thumb></ui-switch-thumb></ui-switch></label>' +
        diffLayoutControl()+
        '<div class="ws-git-actions">' +
        (linked ? `<a class="btn sm" href="${esc(linked.href)}" target="_blank" rel="noopener noreferrer">Open in browser</a>` : '') +
        '<button class="btn sm btn-primary" type="button" data-git-init hidden>Initialize Git</button> ' +
        '<button class="btn sm" type="button" data-git-export hidden>Download full patch</button> ' +
        '<button class="btn sm btn-primary" type="button" data-git-create-commit hidden>Commit staged changes</button> ' +
        '<button class="btn sm" type="button" data-git-push hidden>Push branch</button> ' +
        '<button class="btn sm" type="button" data-git-publish hidden>Publish to GitHub</button> ' +
        '<button class="btn sm" type="button" data-git-pull-creation hidden>Create pull request</button> ' +
        '<button class="btn sm" type="button" data-git-commit-worktree hidden>Create worktree from commit</button></div><div class="ws-git-files"></div>' +
        '<details class="ws-git-worktrees" hidden><summary>Other worktrees</summary><p class="faint" aria-live="polite"></p><div class="ws-git-worktree-controls" hidden>' +
        '<select class="input" aria-label="Worktree"></select><button class="btn sm" type="button">Open worktree</button>' +
        '<button class="btn sm" type="button" data-worktree-review>Review changes</button><button class="btn sm" type="button" data-worktree-cleanup>Check cleanup</button>' +
        '<button class="btn sm" type="button" data-worktree-remove hidden>Remove worktree</button></div>' +
        '<p class="faint ws-worktree-status" role="status"></p><div class="ws-stash-actions ws-worktree-sessions" role="group" aria-label="Sessions in this worktree"></div>' +
        '<div class="faint ws-worktree-status" aria-live="polite" data-worktree-cleanup-result></div>' +
        '<button class="btn sm" type="button" data-git-create>Create worktree</button></details></div>',
      init(d) {
        d.querySelector('[data-cancel]').hidden = true;
        const status = d.querySelector('[role="status"]'), list = d.querySelector('.ws-git-files'), refresh = d.querySelector('.ws-git-head button');
        const find = diffFind(d,list);
        const autoOpened = new WeakSet();
        function setInitialOpen(row,open) {
          if (open && !row.open) autoOpened.add(row);
          else if (!open) autoOpened.delete(row);
          row.open = open;
        }
        bindDiffLayout(d,find,setInitialOpen);
        const visiblePatches = new IntersectionObserver(entries=>{
          for (const entry of entries) {
            if (!entry.isIntersecting || !entry.target.open) continue;
            visiblePatches.unobserve(entry.target);
            entry.target.loadPatch();
          }
        },{root:list,rootMargin:'120px'});
        d.addEventListener('close',()=>visiblePatches.disconnect(),{once:true});
        const whitespace = d.querySelector('.ws-git-whitespace ui-switch');
        let ignoreWhitespace = H.prefs.flag('gitIgnoreWhitespace');
        const repository = d.querySelector('[data-git-repository] select');
        for (const path of companionFolders) repository.add(new Option(path,path));
        if (companionFolders.includes(initialRepository)) repository.value = initialRepository;
        repository.parentElement.hidden = !companionFolders.length;
        const source = d.querySelector('.ws-git-source select');
        const historyBase = d.querySelector('.ws-git-history-base select'), commit = d.querySelector('.ws-git-commit select');
        const commitWorktree = d.querySelector('[data-git-commit-worktree]');
        const createCommit = d.querySelector('[data-git-create-commit]');
        const initialize = d.querySelector('[data-git-init]');
        initialize.onclick = async () => {
          initialize.disabled = true;
          try {
            const {path,branch,revision} = await H.call('POST',url+'/preview-init',{});
            if (!d.open || d.inert) return;
            H.openDialog({
              title:'Initialize Git',submit:'Initialize Git',
              textHtml:'Create a local repository on <strong>'+esc(branch)+'</strong>. Existing files will be left unstaged.',
              fields:'<p class="faint">'+esc(path)+'</p>',
              onSubmit(form, dialog) {
                const submit = form.querySelector('[type=submit]'), error = form.querySelector('.dlg-error');
                if (submit.disabled) return 'Waiting for confirmation…';
                submit.disabled = true;
                void (async () => {
                  try {
                    let result;
                    if (window.heliosDesktop?.initializeGit) result = await window.heliosDesktop.initializeGit(id,{revision});
                    else {
                      const step = await H.auth.stepUp();
                      if (!dialog.open || dialog.inert) return;
                      result = await H.call('POST',url+'/submit-init',{revision},{'X-Helios-StepUp':step});
                    }
                    if (result.cancelled) { error.hidden = true; return; }
                    if (!result.path) throw Error(result.error || 'Could not initialize Git');
                    if (dialog.open) dialog.close();
                    if (d.open) void load();
                    else H.toast('Git repository initialized');
                  } catch (err) {
                    error.textContent = err.name==='NotAllowedError' ? 'Initialization cancelled' : err.message;
                    error.hidden = false;
                  } finally { submit.disabled = false; }
                })();
                return 'Waiting for confirmation…';
              }
            });
          } catch (err) {
            if (d.open) status.textContent = err.message;
          } finally { initialize.disabled = false; }
        };
        const pushBranch = d.querySelector('[data-git-push]');
        pushBranch.onclick = async () => {
          pushBranch.disabled = true;
          try { await openPushBranch(id,d); }
          finally { pushBranch.disabled = false; }
        };
        const publishRepository = d.querySelector('[data-git-publish]');
        publishRepository.onclick = async () => {
          publishRepository.disabled = true;
          try { await openPublishRepository(id,d,load); }
          finally { publishRepository.disabled = false; }
        };
        const pullCreation = d.querySelector('[data-git-pull-creation]');
        pullCreation.onclick = async () => {
          pullCreation.disabled = true;
          try { await openPullCreation(id,d); }
          finally { pullCreation.disabled = false; }
        };
        const download = d.querySelector('[data-git-export]');
        const picker = d.querySelector('.ws-git-worktrees'), choices = picker.querySelector('select');
        const message = picker.querySelector('p'), open = picker.querySelector('button');
        const checkoutStatus = picker.querySelector('.ws-worktree-status'), checkoutSessions = picker.querySelector('.ws-worktree-sessions');
        const cleanup = picker.querySelector('[data-worktree-cleanup]'), cleanupResult = picker.querySelector('[data-worktree-cleanup-result]');
        const remove = picker.querySelector('[data-worktree-remove]');
        let loadingWorktrees = false, worktreeSessions = [], checkoutRequest = 0;
        async function showWorktree() {
          const path = choices.value, request = ++checkoutRequest;
          checkoutStatus.textContent = '';
          checkoutSessions.replaceChildren();
          cleanup.disabled = !path;
          remove.hidden = true;
          cleanupResult.replaceChildren();
          if (!path) return;
          for (const session of worktreeSessions) {
            if (session.cwd!==path || session.archived) continue;
            const resume = el('button','btn sm','Resume '+displayTitle(session));
            resume.type = 'button';
            resume.onclick = () => {
              d.addEventListener('close',() => {
                H.addViews('chats',{[session.id]:H.workspace.view});
                openBesideProject(session.id);
              },{once:true});
              d.close();
            };
            checkoutSessions.appendChild(resume);
          }
          checkoutStatus.textContent = 'Checking for local changes…';
          try {
            const query = new URLSearchParams({worktrees:'1',checkout:path});
            const result = await H.call('GET',url+'?'+query);
            if (d.open && request===checkoutRequest) checkoutStatus.textContent = result?.changed === true ? 'Has local changes'
              : result?.changed === false ? 'No local changes reported' : 'Worktree status unavailable';
          } catch {
            if (d.open && request===checkoutRequest) checkoutStatus.textContent = 'Worktree status unavailable';
          }
        }
        cleanup.onclick = async () => {
          const request = checkoutRequest, path = choices.value;
          if (!path || cleanup.disabled) return;
          cleanup.disabled = true;
          remove.hidden = true;
          cleanupResult.textContent = 'Checking cleanup…';
          try {
            const query = new URLSearchParams({worktrees:'1', checkout:path, cleanup:'1'});
            const result = await H.call('GET',url+'?'+query);
            if (!d.open || request!==checkoutRequest) return;
            if (!Array.isArray(result?.blockers)) throw Error('Worktree cleanup check unavailable');
            if (!result.blockers.length) {
              cleanupResult.textContent = 'No cleanup blockers found.';
              remove.hidden = false;
              return;
            }
            const reasons = el('ul');
            for (const blocker of result.blockers) reasons.append(el('li',null,blocker));
            cleanupResult.replaceChildren(reasons);
          } catch (error) {
            if (d.open && request===checkoutRequest) cleanupResult.textContent = error.message;
          } finally {
            if (request===checkoutRequest) cleanup.disabled = false;
          }
        };
        remove.onclick = async () => {
          const path = choices.value, request = checkoutRequest;
          if (!path || remove.hidden || remove.disabled) return;
          remove.disabled = true;
          const removed = () => {
            H.toast('Worktree removed');
            if (d.open) void loadWorktrees();
          };
          try {
            if (window.heliosDesktop?.removeWorktree) {
              const result = await window.heliosDesktop.removeWorktree(id,path);
              if (result.cancelled) return;
              if (!result.ok) throw Error(result.error);
              removed();
              return;
            }
            const preview = await H.call('POST',url+'/preview-remove-worktree',{checkout:path});
            if (!d.open || request!==checkoutRequest) return;
            H.openDialog({
              title:'Remove worktree',submit:'Remove worktree',fields:'',
              text:'This deletes the checkout folder at '+preview.path+'. '+
                (preview.branch ? 'Git keeps the branch '+preview.branch+'.' : 'An existing branch or tag keeps the commit.'),
              onSubmit(form,dialog) {
                const submit = form.querySelector('[type=submit]'), error = dialog.querySelector('.dlg-error');
                if (submit.disabled) return 'Waiting for confirmation…';
                submit.disabled = true;
                void (async () => {
                  try {
                    const step = await H.auth.stepUp();
                    if (!dialog.open) return;
                    await H.call('POST',url+'/submit-remove-worktree',{checkout:preview.path,revision:preview.revision},{'X-Helios-StepUp':step});
                    dialog.close();
                    removed();
                  } catch (e) {
                    error.textContent = e.name==='NotAllowedError' ? 'Removal cancelled' : e.message;
                  } finally { submit.disabled = false; }
                })();
                return 'Waiting for confirmation…';
              }
            });
          } catch (error) {
            if (d.open && request===checkoutRequest) {
              cleanupResult.textContent = error.message;
              remove.hidden = true;
            }
          } finally { remove.disabled = false; }
        };
        choices.onchange = showWorktree;
        async function loadWorktrees() {
          if (!picker.open || loadingWorktrees) return;
          loadingWorktrees = true;
          checkoutRequest++;
          const previous = choices.value;
          choices.parentElement.hidden = true;
          checkoutStatus.textContent = '';
          checkoutSessions.replaceChildren();
          cleanupResult.replaceChildren();
          remove.hidden = true;
          message.textContent = 'Reading worktrees…';
          try {
            const [result,sessions] = await Promise.all([H.call('GET', url + '?worktrees=1'), H.call('GET',BASE).catch(() => [])]);
            if (!d.open) return;
            worktreeSessions = sessions;
            choices.replaceChildren();
            for (const { path, branch } of result?.worktrees || []) {
              const option = el('option', null, `${branch || 'Detached HEAD'} (${path})`);
              option.value = path;
              choices.appendChild(option);
            }
            message.textContent = choices.length ? '' : 'No other available worktrees';
            choices.parentElement.hidden = choices.length === 0;
            if ([...choices.options].some(option => option.value===previous)) choices.value = previous;
            void showWorktree();
          } catch (error) { message.textContent = error.message; }
          finally { loadingWorktrees = false; }
        }
        picker.addEventListener('toggle',loadWorktrees);
        open.onclick = () => {
          if (!choices.value) return;
          d.close();
          startWorktreeSession(choices.value);
        };
        picker.querySelector('[data-worktree-review]').onclick = () => {
          const path = choices.value;
          if (!path) return;
          d.addEventListener('close',()=>openGitReview(id,null,null,path,openFile),{once:true});
          d.close();
        };
        picker.querySelector('[data-git-create]').onclick = () => {
          d.close();
          createWorktree();
        };
        let updatingIndex = false, commitDraft = '';
        createCommit.onclick = () => {
          let preview;
          H.openDialog({
            title:'Commit staged changes',submit:'Review commit',
            fields:'<label class="field"><span>Commit message</span><textarea class="input" name="message" rows="4" maxlength="4000"></textarea></label>' +
              '<ui-button><button type="button" class="btn sm" data-draft-commit>Draft commit message</button></ui-button>' +
              '<p class="faint" role="status" data-commit-draft-status hidden></p>' +
              '<div data-commit-preview hidden></div>',
            init(dialog) {
              const field = dialog.querySelector('[name="message"]');
              const draftButton = dialog.querySelector('[data-draft-commit]'), status = dialog.querySelector('[data-commit-draft-status]');
              let edit=0;
              field.value = commitDraft;
              field.oninput = () => { commitDraft = field.value; edit++; };
              draftButton.parentElement.addEventListener('action',event=>{
                if (field.readOnly) return;
                const started=edit;
                status.hidden=false;
                status.textContent='Drafting with a local model…';
                event.detail.waitUntil(H.call('POST',url+'/draft-commit',{}).then(({message})=>{
                  if (!dialog.open || field.readOnly) return;
                  if (edit!==started) { status.textContent='Your edits were kept'; return; }
                  commitDraft=field.value=message;
                  status.textContent='Draft ready to edit';
                }).catch(error=>{ if (dialog.open) status.textContent=error.message; }));
              });
              field.focus();
            },
            onSubmit(form, dialog) {
              const field = form.elements.message, submit = form.querySelector('[type=submit]'), error = dialog.querySelector('.dlg-error');
              const review = form.querySelector('[data-commit-preview]');
              if (submit.disabled) return 'Waiting for confirmation…';
              const message = field.value.trim();
              if (!message) return 'Enter a commit message.';
              submit.disabled = true;
              void (async () => {
                try {
                  if (!preview) {
                    const result = await H.call('POST',url+'/preview-commit',{message});
                    if (!dialog.open) return;
                    preview = result;
                    field.readOnly = true;
                    dialog.querySelector('[data-draft-commit]').hidden = true;
                    const paths = el('ul');
                    for (const path of preview.files) paths.appendChild(el('li',null,path));
                    review.replaceChildren(el('p','faint',preview.branch+' · '+preview.author),paths);
                    review.hidden = false;
                    submit.textContent = 'Create commit';
                    error.hidden = true;
                    return;
                  }
                  const input = {message:preview.message,revision:preview.revision};
                  let result;
                  if (window.heliosDesktop?.createCommit) result = await window.heliosDesktop.createCommit(id,input);
                  else {
                    const step = await H.auth.stepUp();
                    if (!dialog.open) return;
                    result = await H.call('POST',url+'/submit-commit',input,{'X-Helios-StepUp':step});
                  }
                  if (result.cancelled) { error.hidden = true; return; }
                  if (result.error) throw Error(result.error);
                  commitDraft = '';
                  H.toast('Commit created · '+result.commit.slice(0,12));
                  if (dialog.open) dialog.close();
                  if (d.open) void load();
                } catch (e) {
                  preview = undefined;
                  review.hidden = true;
                  field.readOnly = false;
                  dialog.querySelector('[data-draft-commit]').hidden = false;
                  submit.textContent = 'Review commit';
                  error.textContent = e.name==='NotAllowedError' ? 'Commit cancelled' : e.message;
                } finally { submit.disabled = false; }
              })();
              return preview ? 'Waiting for confirmation…' : 'Reading staged files…';
            }
          });
        };
        async function updateIndex(file, action, button, hunk) {
          if (updatingIndex || refresh.disabled) return;
          updatingIndex = true;
          const controls = [refresh,source,createCommit,whitespace,...list.querySelectorAll('[data-index-action]')];
          for (const control of controls) control.disabled = true;
          try {
            await H.call('POST',url+'/index',{path:file.path,action,...(hunk ? {hunk} : {})});
            if (d.open) {
              H.toast(hunk ? (action==='stage' ? 'Change staged' : 'Change unstaged') : (action==='stage' ? 'File staged' : 'File unstaged'));
              await load(false,file.path);
            }
          } catch (error) {
            if (d.open) {
              H.toast(error.message);
              button.disabled = false;
              button.focus();
            }
          } finally {
            updatingIndex = false;
            for (const control of [...controls,...list.querySelectorAll('[data-index-action]')]) control.disabled = false;
          }
        }
        function showFile(file, revisionQuery) {
          const details = el('details', 'ws-diff'), summary = el('summary', null, file.path);
          const checkout = repository.value || undefined;
          const filtered = ignoreWhitespace;
          const labels = { A: 'Added', D: 'Deleted', M: 'Modified', T: 'Type changed' };
          const kinds = revisionQuery ? [['', labels[file.status] || 'Patch']] : file.staged === '?' ? [['untracked', 'Untracked']] : [
            ...(file.staged !== ' ' ? [['staged', 'Staged']] : []),
            ...(file.working !== ' ' ? [['working', 'Working tree']] : [])
          ];
          details.appendChild(summary);
          if (!worktree && !repository.value && !revisionQuery) {
            const codes = file.staged + file.working;
            const unmerged = codes.includes('U') || codes==='AA' || codes==='DD';
            const actions = el('div','ws-stash-actions');
            function addAction(action,label) {
              const button = el('button','btn sm',label);
              button.type = 'button';
              button.dataset.indexAction = action;
              button.onclick = () => updateIndex(file,action,button);
              actions.appendChild(button);
            }
            if (file.working!==' ') addAction('stage','Stage file');
            if (file.staged!==' ' && file.staged!=='?' && !unmerged) addAction('unstage','Unstage file');
            if (actions.childElementCount) details.appendChild(actions);
          }
          const sections = [];
          let loading, displayed;
          function read() {
            return loading ??= Promise.all(kinds.map(async ([kind],index) => {
              const query = { path:file.path, ...(revisionQuery || {kind}), ...(filtered ? {ignoreWhitespace:'1'} : {}) };
              try {
                const result = await readReview(query);
                return {patch:result?.patch,hunkRevision:result?.hunkRevision,open:async()=>{
                  details.open = true;
                  await display();
                  return sections[index]?.querySelector('pre');
                }};
              } catch(error) { return {error:error.message}; }
            }));
          }
          function display() {
            if (displayed) return displayed;
            for (const [,label] of kinds) {
              const section = el('section', 'ws-git-patch');
              section.append(el('h3',null,label),el('p','faint','Loading patch…'));
              sections.push(section);
              details.append(section);
            }
            displayed = read().then(patches => {
              if (!d.open || !details.isConnected) return;
              patches.forEach(({patch,error,hunkRevision},index)=>{
                const [kind,label] = kinds[index];
                const commitId = revisionQuery?.commit || (revisionQuery?.link && revisionQuery.revision);
                const patchSource = commitId ? 'Commit ' + commitId : revisionQuery?.base
                  ? 'Branch comparison against ' + baseLabel(revisionQuery.base) + ' (' + revisionQuery.revision + ')'
                  : label;
                sections[index].lastElementChild.replaceWith(patch ? patchCard(patch, file.path, kind, {
                  source: patchSource,
                  split:H.prefs.flag('gitSplitDiff'),
                  whitespaceFiltered: filtered,
                  checkout: repository.value || worktree,
                  openFile: revisionQuery
                    ? line => openHistoricalFile(file.path,line,()=>readReview({...revisionQuery,path:file.path,snapshot:'1'}))
                    : openFile && file.working !== 'D' && file.staged !== 'D'
                      ? line => openFile({file:file.path,repository:checkout,worktree,line})
                      : undefined,
                  fileRevision: revisionQuery ? file.status==='D' ? 'before' : 'after' : undefined,
                  workingLines: !!revisionQuery || kind!=='staged' || file.working===' ',
                  hunkAction: !worktree && !repository.value && !revisionQuery && hunkRevision && (kind === 'working' || kind === 'staged') ? {
                    action: kind === 'working' ? 'stage' : 'unstage',
                    label: kind === 'working' ? 'Stage change' : 'Unstage change',
                    busy: () => updatingIndex || refresh.disabled,
                    run: (index, button) => updateIndex(file, kind === 'working' ? 'stage' : 'unstage', button, {revision:hunkRevision,index})
                  } : undefined,
                  addDraft: addPatchToDraft(addDraft,d)
                }) : el('p','faint',error || (filtered && patch==='' ? 'No changes after ignoring whitespace' : 'No patch available')));
              });
            });
            return displayed;
          }
          details.loadPatch = display;
          details.addEventListener('toggle',()=>{
            if (!details.open || !details.isConnected || displayed) {
              autoOpened.delete(details);
              visiblePatches.unobserve(details);
            } else if (autoOpened.has(details)) visiblePatches.observe(details);
            else display();
          });
          find.add({ read, loaded:()=>!!displayed });
          return details;
        }
        let exportSelection;
        function showFiles(files, revisionQuery, focusedPath) {
          const readOnly = !!worktree || !!repository.value || !!revisionQuery;
          pushBranch.hidden = readOnly;
          pullCreation.hidden = readOnly;
          createCommit.hidden = readOnly || !files.some(file=>file.staged && file.staged!==' ' && file.staged!=='?');
          let focused;
          for (const file of files) {
            const details = list.appendChild(showFile(file, revisionQuery));
            setInitialOpen(details,diffFileDefault()==='expanded');
            if (file.path===focusedPath) focused = details;
          }
          if (!files.length) list.appendChild(el('p', 'faint', 'No changes to review'));
          if (files.length && revisionQuery) {
            exportSelection = revisionQuery;
            download.disabled = false;
            download.hidden = false;
          }
          find.finish();
          if (focused) {
            focused.open = true;
            focused.querySelector('summary').focus();
          }
        }
        const readReview = query => {
          if (worktree) query = {worktrees:'1',checkout:worktree,review:'1',...query};
          if (repository.value) query = {repository:repository.value,...query};
          return H.call('GET',query ? url+'?'+new URLSearchParams(query) : url);
        };
        download.onclick = async () => {
          const selection = exportSelection;
          if (!selection || download.disabled) return;
          download.disabled = true;
          try {
            const result = await readReview({ ...selection, export: '1' });
            if (!d.open || exportSelection !== selection) return;
            if (result?.patch) {
              const id = selection.commit || (selection.link && selection.revision);
              downloadPatch(d, result.patch, id ? id.slice(0, 12) + '.patch' : 'comparison.patch');
              if (result.omitted) H.toast('Patch downloaded. Protected paths were excluded.');
            } else H.toast('No exportable changes');
          } catch (error) {
            if (d.open && exportSelection === selection) H.toast(error.message);
          } finally {
            if (exportSelection === selection) download.disabled = false;
          }
        };
        async function load(keepHistory = false, focusedPath) {
          const isHistory = source.value === 'commits';
          const base = isHistory ? historyBase.value : source.value;
          for (const control of [refresh, repository, source, historyBase, commit, whitespace]) control.disabled = true;
          historyBase.parentElement.hidden = !isHistory;
          initialize.hidden = true;
          commitWorktree.hidden = true;
          createCommit.hidden = true;
          pullCreation.hidden = true;
          pushBranch.hidden = true;
          publishRepository.hidden = true;
          download.hidden = true;
          exportSelection = undefined;
          if (!isHistory) commit.parentElement.hidden = true;
          status.textContent = linked ? 'Looking for the commit…' : isHistory ? 'Reading commits…' : 'Reading Git changes…';
          find.reset();
          visiblePatches.disconnect();
          list.replaceChildren();
          try {
            if (linked) {
              const selection = { link: linked.lookup };
              const result = await readReview(selection);
              status.textContent = result ? 'Changes in commit ' + result.commit.slice(0, 12) : 'This commit is unavailable in this checkout.';
              if (result) showFiles(result.files, { ...selection, revision: result.commit });
              return;
            }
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
              if (result && !repository.value) {
                commitWorktree.hidden = false;
                commitWorktree.onclick = () => {
                  d.close();
                  createWorktree(selection);
                };
              }
              return;
            }
            const result = await readReview(base ? { base } : null);
            status.textContent = result ? (base ? 'Changes since the merge base with ' + baseLabel(base) : result.branch) : worktree ? 'Worktree unavailable' : 'No Git repository in this folder.';
            initialize.hidden = !!worktree || !!repository.value || !!base || !!result;
            picker.hidden = !!worktree || !!repository.value || !result;
            if (result) {
              if (!base) {
                bases = result.bases || [];
                source.length = worktree ? 1 : 2;
                historyBase.length = 1;
                for (const ref of bases) {
                  const option = el('option', null, baseLabel(ref));
                  option.value = ref;
                  source.appendChild(option);
                  historyBase.appendChild(option.cloneNode(true));
                }
                source.parentElement.hidden = false;
              }
              publishRepository.hidden = !!worktree || !!repository.value || !!base || result.canPublish !== true;
              const comparison = base ? { base, revision: result.revision } : null;
              showFiles(result.files, comparison, focusedPath);
              if (!publishRepository.hidden) pushBranch.hidden = pullCreation.hidden = true;
            }
          } catch (error) { status.textContent = error.message; }
          finally {
            for (const control of [refresh, repository, source, historyBase, commit, whitespace]) control.disabled = false;
            if (focusedPath && d.open && !list.querySelector('details[open]')) refresh.focus();
          }
        }
        source.onchange = historyBase.onchange = () => load();
        repository.onchange = () => {
          source.value = historyBase.value = '';
          source.parentElement.hidden = picker.hidden = true;
          void load();
        };
        refresh.onclick = () => { void load(); if (!repository.value) void loadWorktrees(); };
        commit.onchange = () => load(true);
        whitespace.addEventListener('checkedchange',event=>{
          if (refresh.disabled || updatingIndex) { event.detail.cancel(); return; }
          ignoreWhitespace = event.detail.value;
          H.prefs.set('gitIgnoreWhitespace',ignoreWhitespace ? '1' : '');
          void load(true);
        });
        load();
      },
      onSubmit: () => true
    });
  }

  function recordedStatus(patch) {
    if (!patch) return;
    const header = patch.split(/^@@/m,1)[0];
    const pair = /^--- ([^\r\n]+)\r?\n\+\+\+ ([^\r\n]+)/m.exec(header);
    if (pair?.[1]==='/dev/null' && pair[2]!=='/dev/null') return 'A';
    if (pair?.[2]==='/dev/null' && pair[1]!=='/dev/null') return 'D';
    return 'M';
  }

  function trackChanges(turn, e, addDraft, workingFile) {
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
    const changes = Array.isArray(e.changes) && e.changes.length ? e.changes
      : e.ok && (patch || call?.risk === 'write' && call.path) ? [{path:call?.path,diff:patch}] : [];
    if (!changes.length) return;
    if (!turn.review) {
      const detail = el('details', 'ws-turn-review'), summary = el('summary');
      detail.appendChild(summary);
      if (turn.prompt) turn.prompt.after(detail);
      else turn.group.prepend(detail);
      turn.review = { detail, summary, files: new Map(), unknown: false };
    }
    const review = turn.review;
    for (const {path,diff,observed,status} of changes) {
      const fileKey = path ? 'file:' + path : 'result:' + key;
      let file = review.files.get(fileKey);
      if (!file) {
        const detail = el('details', 'ws-diff'), patches = [];
        const label = path || (call ? 'Patch from ' + call.name : 'Recorded patch');
        const summary = el('summary');
        const summaryStatus = el('span','ws-rv-st');
        summaryStatus.hidden = true;
        summary.append(el('span',null,label),summaryStatus);
        detail.appendChild(summary);
        let number = 0;
        file = { detail, path, label, summaryStatus, status:'M', statusLabel:'Modified', patches, render() {
          if (!detail.open) return;
          while (number<patches.length) {
            const {patch,source,observed} = patches[number++];
            detail.appendChild(patch ? patchCard(patch, path, String(number), {
              source, showSource:observed, addDraft, openFile:workingFile(path), recordedLines:true
            }) : el('p', 'ws-line faint', 'No patch recorded'));
          }
          for (const card of detail.children) card.setWorkingCopyAvailable?.(file.status!=='D');
        } };
        detail.addEventListener('toggle', file.render);
        review.detail.appendChild(detail);
        review.files.set(fileKey, file);
        if (!path) review.unknown = true;
      }
      const latest = status==='A' || status==='D' ? status : recordedStatus(diff);
      if (latest) {
        file.initialStatus ??= latest;
        file.status = latest==='D' ? 'D' : file.initialStatus==='A' ? 'A' : 'M';
        file.statusLabel = file.status==='D' ? (file.initialStatus==='A' ? 'Added then deleted' : 'Deleted')
          : file.status==='A' ? 'Added' : 'Modified';
        file.summaryStatus.className = 'ws-rv-st ws-st-'+file.status;
        file.summaryStatus.textContent = file.statusLabel;
        file.summaryStatus.hidden = file.status==='M';
      }
      const source = observed === 'provider-worktree' ? 'Uncommitted change observed during provider turn'
        : observed === 'provider' ? 'Workspace change observed during provider turn'
        : observed ? 'Workspace change observed during shell command' : 'Recorded turn change';
      file.patches.push({patch:diff || '',observed,source});
      file.render();
    }
    const n = review.files.size;
    const unit = review.unknown ? (n === 1 ? 'entry' : 'entries') : (n === 1 ? 'file' : 'files');
    review.summary.textContent = `Review changes (${n} ${unit})`;
    return true;
  }

  Object.assign(wsp, { openPullReview, openHostedReview, hostedReviewLink, openGitReview, trackChanges, diffFileDefault, setDiffFileDefault, patchWhitespaceView:pullWhitespace });
})();

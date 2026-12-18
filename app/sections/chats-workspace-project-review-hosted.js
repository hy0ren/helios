/* GitLab and Bitbucket hosted reviews. */
(function () {
  'use strict';
  const H = window.Helios, wsp = H?._wsp;
  if (!wsp) return;
  const { BASE, addPatchToDraft, bindDiffLayout, cap, diffFileDefault, diffFind, diffLayoutControl, el, esc, patchCard } = wsp;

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

  Object.assign(wsp, { hostedReviewLink, openHostedReview });
})();

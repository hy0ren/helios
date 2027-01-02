(function () {
  const H = window.Helios, esc = H.h.esc, path = '/api/comms/follow-ups';
  H.commsFollowUps = function (root, thread, signal) {
    root.innerHTML = `<details><summary>Reminders and routines</summary>
      <p>Delivered here by Helios while the Mac is awake. Daily and weekly reminders follow the Mac’s time zone.</p>
      <form><label>Reminder<textarea class="input" rows="2" maxlength="2000" name="text" required></textarea></label>
      <label>First delivery<input class="input" type="datetime-local" name="at" required></label>
      <fieldset><legend>Repeat</legend>${['once','daily','weekly'].map((r,i)=>`<label><input type="radio" name="repeat" value="${r}" ${i?'':'checked'}> ${['Once','Daily','Weekly'][i]}</label>`).join('')}</fieldset>
      <button type="submit" class="btn">Schedule reminder</button></form>
      <div role="status"></div><div data-reminders></div></details>`;
    const form=root.querySelector('form'), list=root.querySelector('[data-reminders]'), status=root.querySelector('[role=status]');
    let pending=false;
    async function refresh(input) {
      if (pending) return;
      pending=true;
      try {
        if (input) {
          await H.call('POST',path,input,undefined,signal);
          if (input.action==='create') form.reset();
          status.textContent='Follow-ups updated.';
        }
        const rows=await H.call('GET',path,undefined,undefined,signal);
        list.innerHTML=rows.filter(i=>i.thread===thread).map(i=>`<article data-id="${esc(i.id)}"><strong>${esc(i.text)}</strong>
          <p>${esc(new Date(i.at).toLocaleString())} · ${esc(i.repeat)}${i.paused?' · paused':''}</p>
          ${i.uncertain?'<p>Delivery uncertain. Check the conversation before replacing this reminder.</p>':
            `<button type="button" class="btn" data-reminder="${i.paused?'resume':'pause'}">${i.paused?'Resume':'Pause'}</button>`}
          <button type="button" class="btn" data-reminder="remove">Remove</button></article>`).join('') || '<p>No upcoming reminders in this thread.</p>';
      } catch (e) { if (!signal.aborted) status.textContent=e.message; }
      finally { pending=false; }
    }
    root.querySelector('details').ontoggle=e=>{ if (e.target.open) refresh(); };
    form.onsubmit=e=>{
      e.preventDefault();
      const data=new FormData(form);
      refresh({action:'create',text:data.get('text'),repeat:data.get('repeat'),at:new Date(data.get('at')).toISOString(),thread});
    };
    list.onclick=e=>{
      const b=e.target.closest('[data-reminder]');
      if (b) refresh({action:b.dataset.reminder,id:b.closest('article').dataset.id});
    };
  };
})();

(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc, url = '#/briefing/meetings';
  const clock = m => new Date(2000, 0, 1, Math.floor(m / 60), m % 60).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = d => new Date(d + 'T12:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const button = (act, label, o = {}) => h.button(label, { size: 'sm', variant: o.variant, attrs: `data-meet="${act}"${o.attrs || ''}` });
  const list = (title, rows) => rows.length ? h.group(title, rows.join('')) : '';
  const link = x => h.lrow(esc(x.title), esc(x.detail), '', { href: x.href });

  const unsaved = new Map();   /* what was typed in a meeting he left before it could be saved; gone on reload */

  H.addViews('briefing', { meetings: {
    live: true,
    renderOnData: false,
    render: () => h.pageHead('Meetings', 'Who and what each meeting touches, your agenda, and what came out of it. Everything stays on this Mac.', H.query.meeting ? `<a class="btn" href="${url}">All meetings</a>` : '') +
      '<div class="u-col night-work meet-work"><p role="status" data-night-status></p><div data-meet-body></div></div>',
    mount(el) {
      const status = el.querySelector('[data-night-status]'), root = el.querySelector('[data-meet-body]'), id = H.query.meeting;
      if (!H.live) { status.textContent = 'Connect to the brain to prepare meetings.'; return; }
      let stopAudio, data, missions = [], proposal = null, gone = false, dirty = false;
      const say = text => { if (!gone) status.textContent = text; };
      const today = () => new Date().toLocaleDateString('en-CA');

      function drawList(found) {
        root.innerHTML = h.group('Next seven days', found.upcoming.length ? found.upcoming.map((e, i) => h.lrow(esc(e.title), esc([day(e.date) + ' at ' + clock(e.s), e.loc].filter(Boolean).join('. ')),
          e.id ? `<a class="btn sm" href="${url}?meeting=${esc(e.id)}" aria-label="Open ${esc(e.title)}">Open</a>` : button('prepare', 'Prepare', { attrs: ` data-i="${i}" aria-label="Prepare for ${esc(e.title)}"` }))).join('') : '<p class="set-empty">No timed events this week.</p>') +
          `<form class="night-form"><div class="night-fields"><label>Another meeting<input class="input" name="title" maxlength="240" required placeholder="Coffee with Priya"></label>
            <label>Date<input class="input" type="date" name="date" required value="${today()}"></label></div><div><button class="btn btn-primary" type="submit">Prepare</button></div></form>` +
          list('Past and prepared', found.saved.map(m => h.lrow(esc(m.title), esc(`${day(m.date)}. ${m.outcomes === 1 ? '1 outcome' : m.outcomes + ' outcomes'}`), '', { href: `${url}?meeting=${m.id}` })));
        root.querySelector('form').onsubmit = e => { e.preventDefault(); void open({ title: e.target.elements.title.value, date: e.target.elements.date.value }); };
        root.onclick = e => { const b = e.target.closest('[data-meet="prepare"]'); if (b) { const x = found.upcoming[+b.dataset.i]; void open({ title: x.title, date: x.date, event: x.event }); } };
      }
      async function open(input) {
        try { const made = await H.call('POST', '/api/meetings', { action: 'open', ...input }); location.hash = `/briefing/meetings?meeting=${made.meeting.id}`; }
        catch (e) { say(e.message); }
      }

      const outcome = (o, i) => h.lrow(esc(o.text), esc((o.kind === 'decision' ? 'Decision' : 'Action') + (o.due ? ', due ' + day(o.due) : '')),
        data.meeting.sent.includes(o.text) ? h.pill('In a mission', 'done') : missions.length ? button('send', 'Add to mission', { attrs: ` data-i="${i}" aria-label="Add to mission: ${esc(o.text)}"` }) : '');
      function drawOutcomes() {
        const { meeting: m } = data;
        root.querySelector('[data-meet-outcomes]').innerHTML = h.group('Outcomes', (m.summary ? `<p class="meet-summary">${esc(m.summary)}</p>` : '') +
          (m.outcomes.length ? m.outcomes.map(outcome).join('') : '<p class="set-empty">Write “Decision: …” or “Action: … by 2027-01-08” on its own line and it appears here.</p>'),
          { actions: (missions.length && m.outcomes.length ? `<select class="input" data-meet-mission aria-label="Mission for outcomes">${missions.map(x => `<option value="${esc(x.id)}">${esc(x.title)}</option>`).join('')}</select>` : '') + button('summarize', 'Summarize on this Mac') }) +
          (proposal ? h.group('From the local model', `<p class="meet-summary">${esc(proposal.summary || 'No summary.')}</p>` + proposal.proposed.map(o => `<p>${o.kind === 'decision' ? 'Decision' : 'Action'}: ${esc(o.text)}${o.due ? ' by ' + esc(o.due) : ''}</p>`).join('') +
            `<div class="night-patch">${button('keep', 'Keep', { variant: 'primary' })}${button('discard', 'Discard')}</div>`, { sub: 'Check it before keeping it. It can be wrong.' }) : '');
      }
      function draw() {
        const { meeting: m, brief: b } = data;
        root.innerHTML = `<h2 class="meet-title">${esc(m.title)}</h2><p class="set-empty">${esc(day(m.date))}</p>` +
          list('People', b.people.map(link)) + list('Decisions so far', b.decisions.map(link)) + list('Still open', b.open.map(link)) +
          list('Earlier meetings', b.before.map(x => h.lrow(esc(x.title), esc(x.detail), '', { href: `${url}?meeting=${x.id}` }))) +
          list('Related notes', b.notes.map((n, i) => h.lrow(esc(n.title), esc(n.path), button('note', 'Read', { attrs: ` data-i="${i}" aria-label="Read ${esc(n.title)}"` })))) +
          ([b.people, b.decisions, b.open, b.before, b.notes].some(x => x.length) ? '' : '<p class="set-empty">Nothing in your records mentions this meeting yet.</p>') +
          `<form class="night-form"><label>Agenda<textarea class="input" name="agenda" maxlength="10000" rows="5">${esc(m.agenda)}</textarea></label>
            <div data-mic></div><label>Notes<textarea class="input" name="notes" maxlength="50000" rows="10" placeholder="Decision: …&#10;Action: … by 2027-01-08">${esc(m.notes)}</textarea></label>
            <div class="night-patch"><button class="btn btn-primary" type="submit">Save</button>${button('history', 'History')}${button('remove', 'Move to trash')}</div></form><div data-meet-outcomes></div>`;
        const form = root.querySelector('form');
        stopAudio = H.meetingAudio(form.querySelector('[data-mic]'), form.elements.notes);
        form.oninput = () => { dirty = true; };
        form.onsubmit = e => { e.preventDefault(); void save(); };
        root.onclick = e => { const x = e.target.closest('[data-meet]'); if (x && !x.disabled) void act(x); };
        drawOutcomes();
      }
      const change = (action, more) => H.call('POST', '/api/meetings', { action, id, revision: data.meeting.revision, ...more });
      const clash = form => ['Agenda', 'Notes'].map(label => ({ label, field: form.elements[label.toLowerCase()], text: data.meeting[label.toLowerCase()] }));
      async function save() {
        const form = root.querySelector('form'), { agenda, notes } = form.elements, sent = agenda.value + '\0' + notes.value, foot = form.querySelector('.night-patch');
        try { data = await change('save', { agenda: agenda.value, notes: notes.value }); dirty = agenda.value + '\0' + notes.value !== sent; proposal = null; H.newer.clear(foot); drawOutcomes(); say('Saved.'); return true; }
        catch (e) {   // the words stay in the form
          if (!e.now) { say(e.message); return false; }
          const was = data.meeting; data = { ...data, meeting: e.now };
          if (e.now.agenda === was.agenda && e.now.notes === was.notes) return save();   // only its summary or outcomes moved on
          say(''); H.newer.show(foot, clash(form)); return false;
        }
      }
      async function act(b) {
        const kind = b.dataset.meet;
        if (kind === 'note') { H.readNote({ ...data.brief.notes[+b.dataset.i], snippet: '' }); return; }
        if (kind === 'discard') { proposal = null; drawOutcomes(); return; }
        if (kind !== 'remove' && dirty && !await save()) return;
        if (kind === 'history') {
          H.versions.open({ id, title: data.meeting.title, onRestored: async () => { data = await H.call('GET', '/api/meetings?id=' + encodeURIComponent(id)); if (!gone) { proposal = null; draw(); root.querySelector('[data-meet=history]').focus(); } } });
          return;
        }
        b.disabled = true;
        try {
          if (kind === 'remove') { await change('remove'); dirty = false; H.toast('Meeting moved to the trash.'); location.hash = '/briefing/meetings'; return; }
          if (kind === 'summarize') { say('Reading your notes on this Mac…'); proposal = await change('summarize'); say(''); }
          if (kind === 'keep') {
            data = await change('summary', { summary: proposal.summary });
            const lines = proposal.proposed.map(o => `${o.kind === 'decision' ? 'Decision' : 'Action'}: ${o.text}${o.due ? ' by ' + o.due : ''}`);
            const notes = root.querySelector('form').elements.notes;
            if (lines.length) { notes.value = [notes.value.trim(), ...lines].join('\n'); if (!await save()) return; }
            proposal = null; say('Kept.');
          }
          if (kind === 'send') {
            const o = data.meeting.outcomes[+b.dataset.i], picked = root.querySelector('[data-meet-mission]').value;
            const m = (await H.call('GET', '/api/missions')).missions.find(x => x.id === picked);
            if (!m) throw new Error('That mission is gone.');
            await H.call('POST', '/api/missions', o.kind === 'decision' ? { action: 'decision', id: m.id, revision: m.revision, text: o.text, reason: `Decided in ${data.meeting.title} on ${data.meeting.date}.` } :
              { action: 'task', id: m.id, revision: m.revision, title: o.text, due: o.due, description: `From ${data.meeting.title} on ${data.meeting.date}.` });
            data = await change('sent', { text: o.text }); say(`Added to ${m.title}.`);
          }
          if (!gone) drawOutcomes();
        } catch (e) { say(e.message); b.disabled = false; }
      }
      (async () => {
        try {
          if (!id) { const found = await H.call('GET', '/api/meetings'); if (!gone) drawList(found); return; }
          [data, missions] = await Promise.all([H.call('GET', '/api/meetings?id=' + encodeURIComponent(id)), H.call('GET', '/api/missions').then(r => r.missions.filter(m => m.status === 'active'), () => [])]);
          if (gone) return;
          draw();
          const kept = unsaved.get(id), form = root.querySelector('form'); unsaved.delete(id);
          if (kept) {
            form.elements.agenda.value = kept.agenda; form.elements.notes.value = kept.notes; dirty = true;
            if (data.meeting.agenda === kept.was.agenda && data.meeting.notes === kept.was.notes) say('These notes weren’t saved last time. Save them now.');
            else H.newer.show(form.querySelector('.night-patch'), clash(form));
          }
        } catch (e) { say(e.message); }
      })();
      const warn = e => { if (dirty) e.preventDefault(); };
      addEventListener('beforeunload', warn);
      return () => {
        stopAudio?.();
        if (dirty) {
          const { agenda, notes } = root.querySelector('form').elements, kept = { agenda: agenda.value, notes: notes.value, was: data.meeting };
          void save().then(ok => { if (!ok) { unsaved.set(id, kept); H.toast('Your meeting notes aren’t saved yet. Open the meeting again to save them.'); } });
        }
        gone = true; removeEventListener('beforeunload', warn); };
    }
  } });
})();

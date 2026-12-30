(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const OFTEN = [['every 1h', 'Every hour'], ['every 6h', 'Every 6 hours'], ['daily 09:00', 'Every day at 9:00 AM'], ['weekly mon 09:00', 'Mondays at 9:00 AM']];
  const WAITING = { internet: 'the internet', claude: 'Claude’s limit to reset', codex: 'Codex’s limit to reset', local: 'a local model' };
  const when = date => new Date(date).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const button = (act, label, off) => h.button(label, { size: 'sm', attrs: `data-watch="${act}"${off ? ' aria-disabled="true"' : ''}` });
  const pick = (name, label, options, value) => `<ui-select data-pick="${name}" default-value="${esc(value)}"><ui-select-label>${label}</ui-select-label>` +
    `<ui-select-trigger><button type="button" class="input" aria-label="${label}"><ui-select-value></ui-select-value></button></ui-select-trigger>` +
    `<ui-select-content>${options.map(([id, text]) => `<ui-select-item value="${esc(id)}">${esc(text)}</ui-select-item>`).join('')}</ui-select-content></ui-select>`;

  function row(w, agents) {
    const agent = agents.find(a => a.id === w.agent), what = w.kind === 'page' ? w.url : (agent ? agent.label : w.agent) + ' looks it up';
    const state = w.checking ? 'Checking' : w.paused ? 'Paused' : w.waiting ? 'Waiting for ' + WAITING[w.waiting] : w.fails >= 3 ? 'Stuck: ' + w.error : w.error ? 'Last check failed: ' + w.error : 'Watching';
    return `<article aria-label="${esc(w.look)}" data-watch-id="${esc(w.id)}">` +
      h.lrow(esc(w.look), esc(`${H.cadenceWords(w.when)}. ${what}${w.private ? '. Private' : ''}. ${w.checked ? 'Checked ' + when(w.checked) : 'Not checked yet'}`),
        button('check', 'Check now', w.checking) + button(w.paused ? 'resume' : 'pause', w.paused ? 'Resume' : 'Pause') + button('delete', 'Delete')) +
      `<p class="watch-state${w.error && !w.paused ? ' bad' : ''}">${esc(state)}</p>` +
      (w.seen ? `<p class="watch-seen">Helios can read: ${esc(w.seen)}</p>` : '') +
      (w.past.length ? `<details><summary>${w.past.length === 1 ? '1 change' : w.past.length + ' changes'} found</summary><ol class="watch-past">` +
        w.past.map(p => `<li><time datetime="${esc(p.at)}">${esc(when(p.at))}</time>${esc(p.summary)}</li>`).join('') + '</ol></details>' : '') + '</article>';
  }

  function form(agents, draft) {
    const url = (/https:\/\/[^\s<>"']+/i.exec(draft)?.[0] || '').replace(/[.,;:!?)\]]+$/, ''), kind = agents.length && draft && !url ? 'question' : 'page';
    return `<form class="night-form watch-form" novalidate>
      <label>What to look for<textarea class="input" maxlength="1000" name="look" placeholder="Tell me when applications open">${esc(draft)}</textarea></label>
      <div class="night-fields">
        ${agents.length ? pick('kind', 'Look at', [['page', 'A web page'], ['question', 'A question']], kind) : ''}
        ${pick('when', 'How often', OFTEN, 'daily 09:00')}
        ${agents.length ? pick('agent', 'Who looks', agents.map(a => [a.id, a.label + (a.local ? ' (local, your notes)' : ' (web)')]), agents[0].id) : ''}
      </div>
      <label data-page-only>Page address<input class="input" type="url" name="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://" value="${esc(url)}"></label>
      <label class="watch-private" data-page-only><input type="checkbox" name="private"> Keep this private</label>
      <p class="watch-hint" data-page-only>A private watch needs a local model to read the changes. Its alerts never name it.</p>
      <p class="watch-hint" data-question-only>A web agent can’t see your private notes. For a private question choose a local agent: it watches your notes, not the web.</p>
      <div><button type="submit" class="btn btn-primary" data-watch-add>Add watch</button></div>
    </form>`;
  }

  H.addViews('briefing', { watches: {
    live: true,
    renderOnData: false,
    render() {
      return h.pageHead('Watches', 'Helios keeps checking a page or a question and tells you once when there is news.', '<a class="btn" href="#/briefing/schedule">Schedule</a>') +
        '<div class="u-col night-work watch-work"><div data-planner></div><p aria-live="polite" data-night-status></p><div data-watches></div></div>';
    },
    mount(el) {
      const planner = el.querySelector('[data-planner]'), list = el.querySelector('[data-watches]'), status = el.querySelector('[data-night-status]');
      if (!H.live) { status.textContent = 'Connect to the brain to add watches.'; return; }
      const drawn = new Map();
      let version = 0;
      const fail = e => { status.textContent = e.message; };

      function plan(agents) {
        planner.innerHTML = form(agents, H.state.watchDraft || '');
        delete H.state.watchDraft;
        const editor = planner.querySelector('form'), add = editor.querySelector('[data-watch-add]'), choice = name => editor.querySelector(`[data-pick="${name}"]`);
        const value = name => { const s = choice(name); return s && (s.value || s.getAttribute('default-value')); };
        const show = () => {
          const question = value('kind') === 'question';
          editor.querySelectorAll('[data-page-only]').forEach(n => { n.hidden = question; });
          editor.querySelectorAll('[data-question-only]').forEach(n => { n.hidden = !question; });
          if (choice('agent')) choice('agent').hidden = !question;
        };
        choice('kind')?.addEventListener('valuechange', () => queueMicrotask(show));
        show();
        editor.onsubmit = async e => {
          e.preventDefault();
          if (add.hasAttribute('aria-disabled')) return;
          const fields = editor.elements, look = fields.look.value.trim(), url = fields.url.value.trim(), question = value('kind') === 'question';
          if (!look) { status.textContent = 'Say what to look for.'; fields.look.focus(); return; }
          if (!question && !url) { status.textContent = 'Enter the page’s address.'; fields.url.focus(); return; }
          add.setAttribute('aria-disabled', 'true');
          status.textContent = question ? 'Adding…' : 'Reading the page…';
          try {
            await H.call('POST', '/api/watches', { kind: question ? 'question' : 'page', look, when: value('when'), ...(question ? { agent: value('agent') } : { url, private: fields.private.checked }) });
            fields.look.value = ''; fields.url.value = ''; fields.private.checked = false;
            status.textContent = 'Watch added.';
            await refresh();
          } catch (error) { fail(error); } finally { add.removeAttribute('aria-disabled'); }
        };
      }

      /* A row that hasn't changed keeps its nodes; one that has keeps its open list and the focused button. */
      function draw({ items, broken, agents }) {
        if (!list.firstChild) list.innerHTML = h.group('Your watches', '<p class="night-empty">Nothing is being watched yet.</p>') + '<p class="watch-hint" data-broken hidden></p>';
        const body = list.querySelector('.lgroup-body'), old = new Map([...body.querySelectorAll('article')].map(a => [a.dataset.watchId, a]));
        for (const [id, article] of old) if (!items.some(w => w.id === id)) { article.remove(); drawn.delete(id); }
        let last = body.querySelector('.night-empty');
        for (const w of items) {
          const html = row(w, agents), was = old.get(w.id);
          let article = was;
          if (!was || drawn.get(w.id) !== html) {
            drawn.set(w.id, html);
            const box = document.createElement('div'); box.innerHTML = html; article = box.firstElementChild;
            if (was) {
              const at = [...was.querySelectorAll('button, summary')].indexOf(document.activeElement), details = article.querySelector('details');
              if (details && was.querySelector('details')?.open) details.open = true;
              was.replaceWith(article);
              if (at >= 0) article.querySelectorAll('button, summary')[at]?.focus();
            }
          }
          if (last.nextElementSibling !== article) last.after(article);   /* moving a node drops its focus, so only when it's out of place */
          last = article;
        }
        body.querySelector('.night-empty').hidden = items.length > 0;
        const note = list.querySelector('[data-broken]');
        note.hidden = !broken.length;
        note.textContent = broken.length ? `Helios can’t read ${broken.join(', ')} in your Watches folder.` : '';
      }

      async function refresh() {
        const n = ++version, data = await H.call('GET', '/api/watches');
        if (n !== version || !el.isConnected) return;
        if (!planner.firstChild) plan(data.agents);
        draw(data);
      }

      list.onclick = async e => {
        const b = e.target.closest('[data-watch]');
        if (!b || b.hasAttribute('aria-disabled')) return;
        const article = b.closest('article'), act = b.dataset.watch, url = '/api/watches/' + article.dataset.watchId;
        b.setAttribute('aria-disabled', 'true');
        try {
          if (act === 'delete') {
            const next = article.nextElementSibling || article.previousElementSibling;
            await H.call('DELETE', url);
            if (article.contains(document.activeElement)) (next?.querySelector('[data-watch="delete"]') || planner.querySelector('textarea'))?.focus();
          } else await H.call('POST', url + '/' + act, {});
          status.textContent = { check: 'Checking now.', pause: 'Watch paused.', resume: 'Watch resumed.', delete: 'Watch moved to the trash.' }[act];
          await refresh();
        } catch (error) { fail(error); } finally { b.removeAttribute('aria-disabled'); }
      };
      refresh().catch(fail);
      const timer = setInterval(() => refresh().catch(fail), 15000);
      return () => { version++; clearInterval(timer); };
    }
  } });
})();

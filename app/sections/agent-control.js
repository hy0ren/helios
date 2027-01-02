(function () {
  const H = window.Helios, h = H.h, esc = h.esc, api = '/api/agent-control';
  const status = { active: 'Active', queued: 'Queued', blocked: 'Blocked', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled' };
  const tools = { claude: 'Claude Code', codex: 'Codex', hermes: 'Hermes', cursor: 'Cursor', opencode: 'OpenCode', 'local-coder': 'Local coder', 'local-general': 'Local general' };
  const filters = { status: 'Status', mission: 'Mission', project: 'Project', agent: 'Agent', model: 'Model' };
  const budgets = { crew: 'Active crew jobs', minutes: 'Minutes per attempt', steps: 'Tool steps per attempt', repeats: 'Consecutive repeats', retries: 'Retries per job' };
  const terminal = node => ['completed', 'failed', 'cancelled'].includes(node.status);
  const model = n => [tools[n.tool] ?? n.tool, n.model].filter(Boolean).join(' / ');
  const duration = s => s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
  const button = (text, action, value = '', variant = 'quiet', name = '') => '<ui-button>' + h.button(esc(text), {
    size: 'sm', variant, attrs: `data-ac-action="${action}" data-ac-value="${esc(value)}"${name ? ` aria-label="${esc(name)}"` : ''}`
  }) + '</ui-button>';
  const badge = (key) => `<span class="ac-state" data-state="${esc(key)}">${esc(status[key])}</span>`;
  const field = (label, name, input) => `<ui-field class="ac-field"><ui-field-label for="ac-${name}">${label}</ui-field-label>${input}</ui-field>`;
  const rate = row => row.accepted + row.reverted ? `${row.accepted}/${row.accepted + row.reverted}` : '—';

  function select(key, choices, selected) {
    return `<ui-select name="${key}" default-value="${esc(selected || 'all')}">
      <ui-select-label>${filters[key]}</ui-select-label><ui-select-trigger><button class="input" type="button">
        <ui-select-value></ui-select-value>${h.icon('chevron-down', 's12')}
      </button></ui-select-trigger><ui-select-content class="ac-popover" hidden><ui-select-item value="all">Any ${filters[key].toLowerCase()}</ui-select-item>
      ${choices.map(([id, label]) => `<ui-select-item value="v-${esc(id)}">${esc(label)}</ui-select-item>`).join('')}
      </ui-select-content></ui-select>`;
  }

  function forest(nodes) {
    const ids = new Set(nodes.map(n => n.id)), seen = new Set(), children = new Map();
    const parentOf = node => node.parent || node.requestedByJob;
    for (const n of nodes) if (parentOf(n) && ids.has(parentOf(n))) {
      if (!children.has(parentOf(n))) children.set(parentOf(n), []);
      children.get(parentOf(n)).push(n);
    }
    const result = [];
    function visit(node, depth) {
      if (seen.has(node.id)) return;
      seen.add(node.id);
      result.push({ node, depth: Math.min(depth, 4) });
      for (const item of children.get(node.id) ?? []) visit(item, depth + 1);
    }
    for (const n of nodes) if (!ids.has(parentOf(n))) visit(n, 0);
    for (const n of nodes) visit(n, 0);
    return result;
  }

  function line(node, depth, selected) {
    const label = `Inspect ${node.title} by ${node.agent}`;
    const desc = [node.agent, model(node)].filter(Boolean).join(' / ');
    return `<li data-depth="${depth}"><ui-button><button class="ac-node" type="button" data-ac-action="inspect" data-ac-value="${esc(node.id)}"
      aria-label="${esc(label)}" aria-pressed="${node.id === selected}" ${h.ai([node.title, desc, status[node.status]].join('\n'), 'job')}>
      ${badge(node.status)}<span class="ac-node-text"><strong>${esc(node.title)}</strong><small>${esc(desc)}</small></span>
      <span class="num ac-time">${node.started ? duration(node.seconds) : '—'}</span></button></ui-button></li>`;
  }

  function jobDetail(node, byId, conflicts) {
    if (!node) return '<p class="ac-empty">Select a job to inspect its execution and evidence.</p>';
    const parent = byId.get(node.parent || node.requestedByJob);
    const blocker = byId.get(node.blockedBy);
    const child = [...byId.values()].filter(n => n.parent === node.id && (n.parentAttempt || 1) === node.attempt);
    const linked = node.mission && `<a href="#/command/missions?mission=${encodeURIComponent(node.mission)}">${esc(node.missionTitle)} / ${esc(node.missionTask)}</a>`;
    const live = !terminal(node);
    const canStop = live && /^job-/.test(node.id);
    const evidence = field(node.resumable ? 'Review evidence or remaining work' : 'Review evidence', 'evidence',
      '<ui-textarea><textarea class="input" id="ac-evidence" rows="3" maxlength="500" placeholder="Describe what you checked or what needs to change."></textarea></ui-textarea>');
    return `<article class="ac-detail-body" tabindex="-1" aria-labelledby="ac-detail-title">
      <div class="ac-detail-kicker">${badge(node.status)}${node.review ? `<span>${node.review === 'accepted' ? 'Accepted' : 'Needs correction'}</span>` : ''}</div>
      <h2 id="ac-detail-title">${esc(node.title)}</h2>
      <p class="ac-secondary">${esc([node.agent, model(node), node.project].filter(Boolean).join(' / '))}</p>
      ${node.reason ? `<p>${esc(node.reason)}</p>` : ''}
      ${blocker ? `<div class="ac-relation"><span>Workspace held by</span>
        ${button(blocker.title,'inspect',blocker.id,'ghost','Inspect blocking job '+blocker.title)}</div>` : ''}
      <dl class="ac-meta">
        <div><dt>Requested by</dt><dd>${esc(node.requester || 'Unrecorded')}</dd></div>
        <div><dt>Elapsed</dt><dd class="num">${node.started ? duration(node.seconds) : '—'}</dd></div>
        <div><dt>Attempt</dt><dd class="num">${node.attempt}</dd></div>
        <div><dt>Routing</dt><dd>${esc(node.routeReason || 'Unrecorded')}</dd></div>
        <div><dt>Tokens in / out</dt><dd class="num">${node.usage ? esc(node.usage.input + ' / ' + node.usage.output) : 'Unreported'}</dd></div>
        <div><dt>Reported cost</dt><dd class="num">${Number.isFinite(node.usage?.costUsd) ? '$' + node.usage.costUsd.toLocaleString('en-US',{maximumFractionDigits:6}) : 'Unreported'}</dd></div>
        <div><dt>Tool steps</dt><dd class="num">${node.steps}</dd></div>
      </dl>
      ${linked ? `<p class="ac-related">${linked}</p>` : ''}
      ${node.queueId ? '<p class="ac-related"><a href="#/briefing/overnight">Open Overnight and morning review</a></p>' : ''}
      ${parent ? `<div class="ac-relation"><span>${node.parent ? 'Delegated by' : 'Requested after'}</span>
        ${button(parent.title, 'inspect', parent.id, 'ghost', `Inspect requesting job ${parent.title}`)}</div>` : ''}
      ${child.length ? `<div class="ac-relation"><span>Delegated jobs</span>${child.map(c => button(c.title, 'inspect', c.id, 'ghost', `Inspect delegated job ${c.title}`)).join('')}</div>` : ''}
      ${live && node.last ? `<p class="ac-secondary">Latest recorded step: ${esc(node.last)}</p>` : ''}
      ${!live ? `<h3>Outcome review</h3><p class="ac-secondary">${node.passed} checks passed, ${node.failed} failed.</p>
        ${node.gaps.length ? `<ul class="ac-gaps">${node.gaps.map(g => `<li>${esc(g)}</li>`).join('')}</ul>` : ''}
        ${node.reviewDetail ? `<p class="ac-verdict">${esc(node.reviewDetail)}</p>` : ''}` : ''}
      ${node.paths.length ? `<h3>Reported workspace paths</h3><ul class="ac-paths">${node.paths.map(path => `<li><code>${esc(path)}</code></li>`).join('')}</ul>` : ''}
      ${(node.previous || []).length ? `<h3>Earlier attempts</h3><ol class="ac-history">${node.previous.map(p =>
        `<li>Attempt ${p.attempt}, ${status[p.status]}, ${p.steps} steps, ${p.passed} checks passed${p.paths.length ? `<ul class="ac-paths">${p.paths.map(path => `<li><code>${esc(path)}</code></li>`).join('')}</ul>` : ''}</li>`).join('')}</ol>` : ''}
      ${conflicts.length ? `<h3>Overlapping paths</h3><ul class="ac-gaps">${conflicts.map(c => `<li><code>${esc(c.path)}</code>
        ${c.active ? '<span>Both jobs are still running.</span>' : '<span>Reported during an earlier overlapping attempt.</span>'}
        ${byId.has(c.other) ? button(byId.get(c.other).title, 'inspect', c.other, 'ghost', 'Inspect other job in conflict') : ''}
      </li>`).join('')}</ul>` : ''}
      ${canStop ? `<div class="ac-actions"><ui-alert-dialog>
        <ui-alert-dialog-trigger>${h.button('Stop job', { variant: 'danger', size: 'sm' })}</ui-alert-dialog-trigger>
        <ui-alert-dialog-backdrop hidden></ui-alert-dialog-backdrop>
        <ui-alert-dialog-content class="ac-stop" hidden>
          <ui-alert-dialog-title>Stop this job?</ui-alert-dialog-title>
          <ui-alert-dialog-description>Any jobs it delegated will stop as well.</ui-alert-dialog-description>
          <div class="ac-actions"><ui-alert-dialog-close>${h.button('Keep running')}</ui-alert-dialog-close>
          <ui-alert-dialog-close value="confirm">${h.button('Confirm stop', { variant: 'danger', attrs: `data-ac-action="stop" data-ac-value="${esc(node.id)}"` })}</ui-alert-dialog-close></div>
        </ui-alert-dialog-content></ui-alert-dialog></div>` : ''}
      ${!live && /^job-/.test(node.id) ? `<div class="ac-review">${evidence}<div class="ac-actions">
        ${node.canAccept ? button('Accept outcome', 'accepted', node.id, 'primary') : ''}
        ${button('Request correction', 'reverted', node.id)}${node.resumable ? button('Run remaining work', 'retry', node.id) : ''}</div></div>` : ''}
    </article>`;
  }

  function leaderboard(ranking) {
    return ranking.length ? `<div class="ac-ranking" role="region" aria-label="Agent ranking" tabindex="0"><table><thead><tr><th scope="col">Agent and model</th><th scope="col">Work</th>
      <th scope="col">Outcomes</th><th scope="col">Accepted / reviewed</th><th scope="col">Rank in work type</th></tr></thead><tbody>
      ${ranking.slice(0, 20).map(r => `<tr><th scope="row">${esc(r.agent)}<small>${esc(model(r))}</small></th><td>${esc(r.kind)}</td>
      <td class="num">${r.completed} done, ${r.failed} failed, ${r.cancelled} cancelled<small>${duration(r.runtime)} across ${r.total} jobs, ${r.retries} retries</small></td>
      <td class="num">${rate(r)}</td><td>${r.rank ?? 'Needs 5 reviews'}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="ac-empty">Completed runs and independent reviews appear here.</p>';
  }

  H.addViews('agents', { control: {
    live: true, renderOnData: false,
    render() {
      return h.pageHead('Agent command center', 'Follow delegated work, execution limits and outcome reviews.',
        '<a class="btn" href="#/agents/city">Agent City</a><a class="btn" href="#/briefing/jobs">Jobs</a>') +
        `<div class="ac-content">
          <p class="ac-announcement" role="status" data-ac-message>Loading agent activity…</p>
          <dl class="ac-counts" aria-label="Execution status" data-ac-counts></dl>
          <div class="ac-filters" data-ac-filters></div>
          <div class="ac-layout"><section aria-labelledby="ac-graph-title"><div class="ac-graph-head">
            <h2 id="ac-graph-title">Execution graph</h2><span class="ac-secondary" data-ac-total></span></div>
            <ol class="ac-list" data-ac-graph></ol><div class="ac-actions" data-ac-more></div>
          </section><section class="ac-detail" aria-label="Job details" data-ac-detail></section></div>
          <section class="ac-operations" aria-labelledby="ac-limits-title">
            <h2 id="ac-limits-title">Execution limits</h2><p class="ac-secondary">Runtime and tool limits apply to new attempts. Crew slots adjust as jobs release them.</p>
            <div data-ac-limits></div>
          </section>
          <section class="ac-operations" aria-labelledby="ac-rank-title">
            <h2 id="ac-rank-title">Agent outcomes</h2><p class="ac-secondary">Rank uses independent reviews within each work type. Each ranked entry has at least five reviews.</p>
            <div data-ac-ranking></div>
          </section>
        </div>`;
    },
    mount(el) {
      const get = name => el.querySelector(`[data-ac-${name}]`);
      const message = get('message'), graph = get('graph'), detail = get('detail'), choices = get('filters'), limits = get('limits');
      if (!H.live) { message.textContent = 'Connect to the brain to see agent activity.'; return; }
      const agent = new URLSearchParams(location.hash.split('?')[1]).get('agent');
      const filter = agent ? { agent: 'v-' + agent } : {};
      let report, byId = new Map(), selected, shown = 60, pending = false, loading = false, disposed = false;
      const filterValue = (n, key) => key === 'agent' ? n.agentId : key === 'model' ? model(n) : n[key];
      const matches = n => Object.keys(filter).every(key => 'v-' + filterValue(n, key) === filter[key]);
      const replace = (node, html) => {
        if (node.acMarkup === html) return;
        node.acMarkup = html;
        node.innerHTML = html;
      };
      function updateFilters() {
        if (choices.contains(document.activeElement)) return;
        replace(choices, Object.keys(filters).map(key => {
          const values = key === 'status' ? Object.entries(status) : [...new Map(report.nodes.flatMap(n => {
            const value = filterValue(n, key);
            return value ? [[value, key === 'mission' ? n.missionTitle : key === 'agent' ? n.agent : value]] : [];
          })).entries()].sort((a, b) => a[1].localeCompare(b[1]));
          if (filter[key] && !values.some(([value]) => 'v-' + value === filter[key])) delete filter[key];
          return select(key, values, filter[key]);
        }).join(''));
      }
      function draw(force = false) {
        if (!report) return;
        const nodes = report.nodes.filter(matches);
        selected ||= nodes[0]?.id;
        replace(get('counts'), Object.entries(status).map(([key, label]) =>
          `<div data-state="${key}"><dt>${label}</dt><dd class="num">${report.counts[key]}</dd></div>`).join(''));
        const items = forest(nodes);
        get('total').textContent = report.total > report.nodes.length ? `${nodes.length} of ${report.total}, latest ${report.nodes.length} loaded` : `${nodes.length} jobs`;
        if (!graph.contains(document.activeElement) || force) {
          const focused = graph.contains(document.activeElement) ? document.activeElement.dataset.acValue : '';
          replace(graph, nodes.length ? items.slice(0, shown).map(({ node, depth }) => line(node, depth, selected)).join('') :
            '<li class="ac-empty">No jobs match these filters.</li>');
          if (focused) graph.querySelector(`[data-ac-value="${CSS.escape(focused)}"]`)?.focus();
        }
        replace(get('more'), items.length > shown ? button('Show more jobs', 'more') : '');
        const conflicts = report.conflicts.flatMap(c => c.id === selected ? [c] : c.other === selected ? [{ ...c, other: c.id }] : []);
        if (!detail.contains(document.activeElement) || force) replace(detail, jobDetail(byId.get(selected), byId, conflicts));
        if (!limits.contains(document.activeElement)) {
          replace(limits, `<div class="ac-limit-grid">${Object.entries(budgets).map(([key, label]) => field(label, key,
            `<ui-number-input name="${key}" default-value="${report.limits[key]}" min="${key === 'retries' ? 0 : 1}" max="${report.ceiling[key]}" step="1">
              <ui-number-input-group><ui-number-input-control><input class="input" id="ac-${key}" aria-label="${label}" inputmode="numeric" value="${report.limits[key]}"></ui-number-input-control></ui-number-input-group>
            </ui-number-input>`)).join('')}</div>
            <div class="ac-actions">${button('Save execution limits', 'limits')}</div>`);
        }
        replace(get('ranking'), leaderboard(report.ranking));
      }
      async function refresh() {
        if (loading || disposed) return;
        loading = true;
        try {
          report = await H.call('GET', api);
          if (disposed) return;
          byId = new Map(report.nodes.map(n => [n.id, n]));
          if (selected && !byId.has(selected)) selected = undefined;
          if (message.textContent === 'Loading agent activity…' || message.dataset.error) {
            message.textContent = report.warning || '';
            delete message.dataset.error;
          }
          updateFilters();
          draw();
        } catch (error) {
          if (!disposed) { message.textContent = error.message; message.dataset.error = 'true'; }
        } finally { loading = false; }
      }
      async function send(payload, success) {
        if (pending) return false;
        pending = true;
        try {
          await H.call('POST', api, payload);
          message.textContent = success;
          delete message.dataset.error;
          await refresh();
          return true;
        } catch (error) {
          message.textContent = error.message;
          return false;
        } finally { pending = false; }
      }
      choices.addEventListener('valuechange', event => {
        const key = event.target.getAttribute('name');
        if (!(key in filters)) return;
        if (event.detail.value === 'all') delete filter[key];
        else filter[key] = event.detail.value;
        shown = 60;
        if (selected && !report.nodes.some(n => n.id === selected && matches(n))) selected = undefined;
        draw(true);
      }, true);   // ui-sdk events don't bubble
      el.addEventListener('click', async event => {
        const target = event.target.closest('[data-ac-action]');
        if (!target || pending) return;
        const action = target.dataset.acAction, id = target.dataset.acValue, node = byId.get(id);
        if (action === 'inspect') {
          selected = id;
          draw(true);
          detail.querySelector('article')?.focus({ preventScroll: true });
          detail.scrollIntoView({ block: 'nearest' });
        } else if (action === 'more') {
          shown += 60;
          draw(true);
        } else if (action === 'limits') {
          const inputs = [...limits.querySelectorAll('ui-number-input')];
          const invalid = inputs.find(input => !Number.isSafeInteger(input.value));
          if (invalid) { message.textContent = 'Enter a whole number for each limit.'; invalid.querySelector('input')?.focus(); return; }
          await send({ action, limits: Object.fromEntries(inputs.map(input => [input.getAttribute('name'), input.value])) }, 'Execution limits saved.');
        } else if (node && action === 'stop') {
          if (await send({ action, jobId: id }, 'Job stopped.')) { draw(true); detail.querySelector('article')?.focus(); }
        } else if (node) {
          const input = detail.querySelector('textarea'), evidence = input?.value.trim();
          if (!evidence) { message.textContent = 'Enter review evidence or the remaining work.'; input?.focus(); return; }
          const payload = { jobId: id, version: node.version, detail: evidence };
          const ok = await send(action === 'retry' ? { ...payload, action } : { ...payload, action: 'review', review: action },
            action === 'retry' ? 'New attempt started.' : action === 'accepted' ? 'Outcome accepted.' : 'Correction requested.');
          if (ok) { input.value = ''; draw(true); detail.querySelector('article')?.focus({ preventScroll: true }); }
        }
      });
      const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
      void refresh();
      return () => { disposed = true; clearInterval(timer); };
    }
  } });
})();

(function () {
  'use strict';
  const H = window.Helios, { esc } = H.h;
  const selected = new Map();
  const day = 86400000;
  const localDay = (date = new Date()) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, i) => i ? String(part).padStart(2, '0') : part).join('-');
  const dateText = (date, options = { month: 'short', day: 'numeric' }) =>
    new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });
  const daysEnding = (date, length) => Array.from({ length }, (_, i) =>
    new Date(Date.parse(date + 'T12:00:00Z') - (length - i - 1) * day).toISOString().slice(0, 10));

  // The visual marks and the readable values share one list so missing data stays missing.
  function plot({ id, title, points, kind = 'columns', note, empty = 'No records yet.', format = String, max = 0, initial, controlled, ranges, controls = '', actions = '' }) {
    const key = H.current.page + '/' + id;
    const chosen = selected.get(key);
    const n = ranges && (ranges.includes(chosen?.range) ? chosen.range : ranges[0]);
    const items = n ? points.slice(-n) : points;
    const active = items.findLast(p => p.id === (controlled ? initial : chosen?.point)) || items.find(p => p.id === initial) || items.at(-1);
    const finite = items.map(p => p.value).filter(Number.isFinite);
    const high = Math.max(1, max, ...finite), low = Math.min(0, ...finite), span = high - low;
    const baseline = (high / span) * 100;
    const x = (i) => (i + .5) / items.length * 100;
    const y = (value) => Number.isFinite(value) ? (high - value) / span * 100 : baseline;
    let previous;
    const segments = kind === 'line' ? items.map((point, i) => {
      const coords = Number.isFinite(point.value) ? [x(i), y(point.value)] : null;
      const segment = coords && previous ? '<line x1="' + previous[0] + '%" y1="' + previous[1] + '%" x2="' + coords[0] + '%" y2="' + coords[1] + '%"/>' : '';
      previous = coords;
      return segment;
    }).join('') : '';
    const display = p => p.reading ?? (Number.isFinite(p.value) ? format(p.value) : 'No entry');
    const target = p => '<ui-button><button type="button" class="btn sm ghost" data-pillar-target="' + esc(p.target) + '">Show details</button></ui-button>';
    const reading = p => `<div><strong>${esc(p.label)}</strong><span>${esc(display(p))}</span></div>
      ${p.detail ? `<p>${esc(p.detail)}</p>` : ''}${p.body || ''}${p.target ? target(p) : ''}`;
    const dense = items.length > 9 && (kind === 'line' || kind === 'columns');
    const ringColors = ['#84cbb0', '#789cee', '#c8abf0', '#dfad6b', '#e98c99', '#86a1aa'];
    const total = kind === 'allocation' ? finite.reduce((sum, amount) => sum + amount, 0) : 0;
    let angle = 0;
    const stops = total ? items.map((p, i) => {
      const start = angle;
      angle += p.value / total * 100;
      return `${ringColors[i]} ${start}% ${angle}%`;
    }) : [];
    return `<section class="pillar-plot pillar-plot--${kind}" data-pillar-plot="${esc(id)}" data-plot-key="${esc(key)}" aria-label="${esc(title)}">
      <div class="pillar-plot-head"><div><h2>${esc(title)}</h2>${note ? `<p>${esc(note)}</p>` : ''}</div>${controls}${ranges && points.length > ranges[0] ? `<div class="pillar-plot-ranges" role="group" aria-label="Date range">${ranges.map(r => `<ui-button><button type="button" class="btn sm ghost" data-pillar-range="${r}" aria-pressed="${n === r}">${r === 7 ? '7 days' : r === 30 ? '30 days' : r === 6 ? '6 months' : '12 months'}</button></ui-button>`).join('')}</div>` : ''}</div>
      ${!items.length ? `<p class="pillar-plot-empty">${esc(empty)}</p>` : `
      <div class="pillar-plot-scroll" data-dense="${dense}">
        ${total ? `<div class="pillar-allocation" aria-hidden="true" style="--pillar-alloc:conic-gradient(${stops.join(',')})"><span>${esc(format(total))}</span></div>` : ''}
        <div class="pillar-plot-graphic" style="--plot-count:${items.length};--plot-base:${baseline}%">
        ${kind === 'line' ? `<svg class="pillar-plot-line" aria-hidden="true">${segments}</svg>` : ''}
        ${items.map((p, i) => {
          const value = Number.isFinite(p.value), amount = p.value || 0;
          const part = Math.abs(amount) / span * 100, width = Math.abs(amount) / Math.max(high, -low) * 100;
          const read = display(p);
          const visible = [p.short ?? p.label, p.compact ?? read].join(' ');
          const name = (p.short || p.compact) ? visible + ', ' + p.label + ', ' + read : visible;
          const tick = !dense || i === 0 || i === items.length - 1 || (i % Math.ceil(items.length / 5) === 0 && i < items.length - 2);
          return `<ui-button class="pillar-mark-wrap"><button type="button" class="pillar-mark" data-pillar-point="${esc(p.id)}" data-action="${esc(p.action || '')}" data-missing="${!value}" data-tick="${tick}" tabindex="${active === p ? 0 : -1}" aria-label="${esc(name)}" aria-pressed="${active === p}" style="--plot-y:${y(p.value)}%;--plot-height:${part}%;--plot-top:${Math.min(y(p.value), baseline)}%;--plot-width:${width}%;--plot-goal:${Number.isFinite(p.goal) ? Math.min(100, p.goal / high * 100) : 0}%">
          <span class="pillar-mark-shape" aria-hidden="true"${total ? ` style="--pillar-plot-accent:${ringColors[i]}"` : ''}>${p.goal != null ? '<i></i>' : ''}</span>
          <span class="pillar-mark-label">${esc(p.short ?? p.label)}</span> <span class="pillar-mark-value">${esc(p.compact ?? read)}</span>
          </button></ui-button>`;
        }).join('')}
      </div></div>
      ${items.map(p => `<template data-pillar-reading="${esc(p.id)}">${reading(p)}</template>`).join('')}
      <div class="pillar-plot-reading"><div data-pillar-current="${esc(active.id)}" aria-live="polite">${reading(active)}</div>${actions}</div>`}
    </section>`;
  }

  function select(mark, commit) {
    const chart = mark.closest('[data-pillar-plot]');
    const id = mark.dataset.pillarPoint;
    const current = chart.querySelector('[data-pillar-current]');
    const reading = chart.querySelector(`template[data-pillar-reading="${CSS.escape(id)}"]`);
    if (current && reading && current.dataset.pillarCurrent !== id) {
      current.dataset.pillarCurrent = id;
      current.replaceChildren(reading.content.cloneNode(true));
    }
    if (!commit) return;
    const state = selected.get(chart.dataset.plotKey) || {};
    selected.set(chart.dataset.plotKey, { ...state, point: id });
    chart.querySelectorAll('[data-pillar-point]').forEach(other => other.setAttribute('aria-pressed', String(other === mark)));
    if (mark.dataset.action) mark.dispatchEvent(new CustomEvent('pillar:select', { bubbles: true, detail: { id, action: mark.dataset.action } }));
  }

  document.addEventListener('click', event => {
    const mark = event.target.closest?.('[data-pillar-point]');
    if (mark) return select(mark, true);
    const range = event.target.closest?.('[data-pillar-range]');
    if (range) {
      const { plotKey } = range.closest('[data-pillar-plot]').dataset;
      selected.set(plotKey, { ...selected.get(plotKey), range: Number(range.dataset.pillarRange) });
      H.rerender();
      document.querySelector(`[data-plot-key="${CSS.escape(plotKey)}"] [data-pillar-range="${range.dataset.pillarRange}"]`)?.focus({ preventScroll: true });
      return;
    }
    const jump = event.target.closest?.('[data-pillar-target]');
    if (jump) {
      const detail = document.getElementById(jump.dataset.pillarTarget);
      detail?.focus();
    }
  });

  document.addEventListener('focusin', event => {
    const mark = event.target.closest?.('[data-pillar-point]');
    if (!mark) return;
    mark.closest('[data-pillar-plot]').querySelectorAll('[data-pillar-point]').forEach(button => { button.tabIndex = button === mark ? 0 : -1; });
    select(mark, false);
  });
  document.addEventListener('pointerover', event => {
    const mark = event.target.closest?.('[data-pillar-point]');
    if (mark && event.pointerType === 'mouse' && !mark.contains(event.relatedTarget)) select(mark, false);
  });
  document.addEventListener('pointerout', event => {
    const mark = event.target.closest?.('[data-pillar-point]');
    const chart = mark?.closest('[data-pillar-plot]');
    if (chart && event.pointerType === 'mouse' && !chart.contains(event.relatedTarget)) {
      const active = chart.querySelector('[data-pillar-point][aria-pressed="true"]');
      if (active) select(active, false);
    }
  });
  document.addEventListener('keydown', event => {
    const mark = event.target.closest?.('[data-pillar-point]');
    const delta = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (!mark || (delta === undefined && event.key !== 'Home' && event.key !== 'End')) return;
    const marks = [...mark.closest('[data-pillar-plot]').querySelectorAll('[data-pillar-point]')];
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? marks.length - 1 : marks.indexOf(mark) + delta;
    event.preventDefault();
    marks[Math.max(0, Math.min(index, marks.length - 1))].focus();
  });

  // Keep page headings and their actions in the same order in live and sample mode.
  function afterHeading(page, content) {
    const end = page.indexOf('</header>');
    return end < 0 ? page + content : page.slice(0, end + 9) + content + page.slice(end + 9);
  }
  H.pillarPlot = { plot, afterHeading, dateText, daysEnding, localDay };
})();

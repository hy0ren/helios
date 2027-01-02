/* Saving something that changed elsewhere while it was open. The brain refuses with 409 and sends what it holds as `error.now`.
   H.newer.show(before, rows)          says so above `before`, and lists [{ field, label, text }] so each text can be swapped into its box
                                       (a swap updates the row, so a view that redraws can show the same rows again)
   H.newer.merge(was, now, mine, sets) for short fields: what Daniel left alone takes the newer value; `clash` names a set changed on both sides */
(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  function clear(before) { if (before.previousElementSibling?.matches('.newer')) before.previousElementSibling.remove(); }
  const name = r => (r.mine ? 'Your ' : 'Newer ') + r.label.toLowerCase();
  function show(before, rows) {
    clear(before);
    const box = document.createElement('div'), differ = rows.filter(r => r.field.value.trim() !== r.text.trim());
    box.className = 'newer';
    box.innerHTML = '<p role="alert"></p>' + differ.map((r, i) => `<section><div class="newer-head"><span id="newer-${i}">${esc(name(r))}</span>${h.button('Swap', { variant: 'ghost', size: 'sm', attrs: `data-newer="${i}" aria-label="Swap ${esc(r.label.toLowerCase())}"` })}</div>
      <div class="newer-text" tabindex="0" role="region" aria-labelledby="newer-${i}"></div></section>`).join('');
    const texts = box.querySelectorAll('.newer-text');
    differ.forEach((r, i) => { texts[i].textContent = r.text || 'Empty'; });
    box.onclick = e => {
      const b = e.target.closest('[data-newer]'); if (!b) return;
      const r = differ[b.dataset.newer], mine = r.field.value;
      r.field.value = r.text; r.text = mine; r.mine = !r.mine; texts[b.dataset.newer].textContent = mine || 'Empty';
      box.querySelector('#newer-' + b.dataset.newer).textContent = name(r);
      r.field.dispatchEvent(new Event('input', { bubbles: true }));
    };
    before.before(box);
    box.firstChild.textContent = 'Not saved yet: this changed somewhere else after you opened it. Your text is still in the box. Swap if you want the newer text, then save again.';
    box.scrollIntoView({ block: 'nearest' });
  }
  const plain = x => typeof x === 'string' ? x.replace(/\r\n/g, '\n').trim() : x ?? null;   /* forms trim what they send */
  const same = (a, b) => plain(a) === plain(b);
  function merge(was, now, mine, sets) {
    const value = { ...mine }, clash = [];
    for (const keys of sets) {
      const moved = other => keys.some(k => !same(was[k], other[k]));
      if (!moved(mine)) keys.forEach(k => { value[k] = now[k]; });
      else if (moved(now) && keys.some(k => !same(now[k], mine[k]))) clash.push(keys[0]);
    }
    return { value, clash };
  }
  H.newer = { show, clear, merge };
})();

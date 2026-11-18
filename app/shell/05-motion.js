/* Shared, interruptible motion. Content and event handlers update immediately. */
(function () {
  'use strict';
  const H = window.Helios = window.Helios || {};
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const running = new Map();
  const easing = 'cubic-bezier(.22,1,.36,1)';
  const reduced = () => preference.matches;

  function animate(el, frames, options) {
    if (!el) return null;
    const previous = running.get(el);
    if (previous) previous.cancel();
    if (reduced() || !el.animate) return null;
    const animation = el.animate(frames, Object.assign({ duration: 220, easing }, options));
    running.set(el, animation);
    const done = () => { if (running.get(el) === animation) running.delete(el); };
    animation.finished.then(done, done);
    return animation;
  }
  function enter(el, options) {
    return animate(el, [
      { opacity: 0, transform: 'translateY(6px)' },
      { opacity: 1, transform: 'translateY(0)' }
    ], options);
  }
  function switchView(el, from = '0 4px') {
    return animate(el, [
      { opacity: .76, translate: from },
      { opacity: 1, translate: '0 0' }
    ], { duration: 180 });
  }
  function exit(el, done, options) {
    const style = getComputedStyle(el);
    const animation = animate(el, [
      { opacity: style.opacity, transform: style.transform },
      { opacity: 0, transform: 'translateY(4px)' }
    ], Object.assign({ duration: 140, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }, options));
    if (animation) animation.finished.then(done, () => {});
    else done();
    return animation;
  }

  const folds = new WeakMap();
  function disclosure(body, open) {
    const height = body.getBoundingClientRect().height;
    const previous = folds.get(body);
    if (previous) previous.animation.cancel();
    const overflow = previous ? previous.overflow : body.style.overflow;
    body.inert = !open;
    if (reduced() || !body.animate) {
      body.hidden = !open; body.style.overflow = overflow; folds.delete(body); return;
    }
    body.hidden = false;
    body.style.overflow = 'hidden';
    const animation = body.animate([
      { height: height + 'px', opacity: open ? (height ? 1 : 0) : 1 },
      { height: (open ? body.scrollHeight : 0) + 'px', opacity: open ? 1 : 0 }
    ], { duration: 220, easing });
    folds.set(body, { animation, overflow });
    const finish = () => {
      if (!folds.get(body) || folds.get(body).animation !== animation) return;
      body.hidden = !open;
      body.style.overflow = overflow;
      folds.delete(body);
    };
    animation.finished.then(finish, () => {});
  }

  /* Section-owned dialogs share the same close/focus lifecycle as shell dialogs. */
  const dialogs = new WeakSet();
  function dialog(d) {
    if (dialogs.has(d)) return;
    dialogs.add(d);
    const close = d.close.bind(d);
    let closing = false;
    d.close = function (value) {
      if (!d.open || closing) return;
      closing = true;
      d.inert = true;
      exit(d, () => { closing = false; d.inert = false; close(value); }, { duration: 160 });
    };
    d.addEventListener('cancel', e => { e.preventDefault(); d.close(); });
  }
  new MutationObserver(records => {
    records.forEach(record => record.addedNodes.forEach(node => {
      if (node.nodeType !== 1) return;
      if (node.matches('dialog')) dialog(node);
      node.querySelectorAll('dialog').forEach(dialog);
    }));
  }).observe(document.body, { childList: true, subtree: true });

  preference.addEventListener('change', () => {
    if (reduced()) {
      running.forEach(animation => animation.finish());
      document.getAnimations().forEach(animation => {
        if (animation.effect && animation.effect.getTiming().iterations !== Infinity) animation.finish();
      });
    }
  });
  H.motion = { animate, enter, switchView, exit, disclosure, dialog, reduced, easing };
})();

/* Themes: Helios (the flight deck, dark), Luna (darker, for night), Apollo (light, for day) and Auto, which follows the clock.
   Sets <html data-theme> to the theme in use; colours live in shell/06-themes.css and in each section's own theme blocks.
   Drawings that bake colours in (canvas, SVG built in JS) read tokens with HeliosTheme.css() and redraw on 'helios-theme'.
   QA: a ?theme=luna query in the hash shows that theme without saving it. */
(function () {
  'use strict';
  /* The web font arrives after the page is up: a slow or blocked connection must never hold Helios back. */
  addEventListener('load', () => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=Barlow+Semi+Condensed:wght@400;500;600&display=swap'; document.head.append(l); }, { once: true });
  const KEY = 'helios.theme', NAMES = { helios: 'Helios', luna: 'Luna', amoled: 'AMOLED', apollo: 'Apollo', auto: 'Auto' };
  const options = [['helios', 'Dark flight deck'], ['luna', 'Darker for night'], ['amoled', 'True black'], ['apollo', 'Light for day'], ['auto', 'Follows the clock']];
  const densities = [['compact', 'Compact'], ['comfortable', 'Comfortable'], ['spacious', 'Spacious']];
  const DENSITY_KEY = 'helios.density';
  let density = 'comfortable';
  try { density = localStorage.getItem(DENSITY_KEY) || density; } catch (_) {}
  if (!densities.some(([id]) => id === density)) density = 'comfortable';
  const setDensity = value => {
    if (!densities.some(([id]) => id === value)) return;
    density = value;
    document.documentElement.dataset.density = value;
    try { localStorage.setItem(DENSITY_KEY, value); } catch (_) {}
  };
  document.documentElement.dataset.density = density;
  /* Auto: Apollo through the day, Helios in the evening, Luna late at night, by the local clock */
  const byClock = (d) => { const h = d.getHours(); return h >= 7 && h < 18 ? 'apollo' : h >= 18 && h < 22 ? 'helios' : 'luna'; };
  const peek = () => new URLSearchParams((location.hash.split('?')[1]) || '').get('theme');
  let choice = 'helios';
  try { choice = localStorage.getItem(KEY) || 'helios'; } catch (e) { /* storage blocked: Helios */ }
  if (!NAMES[choice]) choice = 'helios';
  const resolved = () => { const q = peek(); return NAMES[q] && q !== 'auto' ? q : choice === 'auto' ? byClock(new Date()) : choice; };
  let applied = null;
  /* Keep the HUD lettering in the titlebar in sync with the resolved theme,
     including Auto's clock changes and temporary preview overrides. */
  const wordmarks = {
    luna: [
      'M25 4H29V16H41L38 20H25Z',
      'M46 4H50V14L52 16H58L60 14V4H64V16L60 20H50L46 16Z',
      'M70 20V4H74L84 14V4H88V20H84L74 10V20Z',
      'M94 20V8L98 4H108L112 8V20H108V14H98V20ZM98 10H108V9L107 8H99L98 9Z'
    ],
    apollo: [
      'M4 20V8L8 4H18L22 8V20H18V14H8V20ZM8 10H18V9L17 8H9L8 9Z',
      'M27 20V4H41L45 8V12L41 16H31V20ZM31 8V12H39L41 10L39 8Z',
      'M54 4H66L70 8V16L66 20H54L50 16V8ZM56 8L54 10V14L56 16H64L66 14V10L64 8Z',
      'M75 4H79V16H91L88 20H75Z',
      'M96 4H100V16H112L109 20H96Z',
      'M121 4H133L137 8V16L133 20H121L117 16V8ZM123 8L121 10V14L123 16H131L133 14V10L131 8Z'
    ]
  };
  const title = document.querySelector('.tb-title');
  const logo = title && title.querySelector('.tb-wordmark');
  const lettering = logo && logo.querySelector('g');
  const heliosLettering = lettering && lettering.innerHTML;
  function updateWordmark(t) {
    if (!lettering) return;
    title.setAttribute('aria-label', t === 'amoled' ? 'HELIOS' : NAMES[t].toUpperCase());
    logo.setAttribute('viewBox', t === 'apollo' ? '0 0 141 24' : t === 'luna' ? '21 0 95 24' : '0 0 124 24');
    lettering.innerHTML = t === 'helios' || t === 'amoled' ? heliosLettering : wordmarks[t].map(d => `<path fill-rule="evenodd" d="${d}"/>`).join('');
  }
  function apply() {
    const t = resolved();
    if (t === applied) return;
    const first = applied === null;
    applied = t;
    /* the chrome eases into the new theme instead of flashing (91-apple.css) */
    if (!first) { const r = document.documentElement; r.classList.add('theme-fade'); clearTimeout(apply.fade); apply.fade = setTimeout(() => r.classList.remove('theme-fade'), 400); }
    document.documentElement.dataset.theme = t;
    updateWordmark(t);
    window.dispatchEvent(new CustomEvent('helios-theme', { detail: { theme: t, choice } }));
    /* pages bake some colours into their markup, so they draw again in the new theme */
    if (!first && window.Helios && window.Helios.rerender) window.Helios.rerender();
  }
  function set(c) {
    if (!NAMES[c]) return;
    choice = c;
    try { localStorage.setItem(KEY, c); } catch (e) { /* keeps working for this visit */ }
    apply();
  }
  apply();
  setInterval(apply, 60000);
  window.addEventListener('hashchange', apply);
  window.HeliosTheme = {
    NAMES, options, densities, byClock, resolved, set, setDensity,
    getDensity: () => density,
    get: () => choice,
    css: (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  };
})();

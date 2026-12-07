/* Liquid glass (.liquid, styled in 91-apple.css): the lens that bends the backdrop at the rim, splitting it slightly into its
   colours the way thick glass does, and the light that follows the pointer across the glass. Only Chromium takes an SVG
   filter in backdrop-filter (the Electron window, Chrome), so only there does :root get data-lens; elsewhere .liquid is the same
   glass without the bend. */
(function () {
  'use strict';
  /* the lens: neutral grey in the middle (no shift), red rising left to right and blue top to bottom toward the rim */
  const map = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120" preserveAspectRatio="none"><defs><linearGradient id="x"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#f00"/></linearGradient><linearGradient id="y" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#00f"/></linearGradient><filter id="b"><feGaussianBlur stdDeviation="5"/></filter></defs><rect width="200" height="120" fill="url(#x)"/><rect width="200" height="120" fill="url(#y)" style="mix-blend-mode:screen"/><rect x="11" y="11" width="178" height="98" rx="16" fill="rgb(128,0,128)" filter="url(#b)"/></svg>');
  const channel = (k, scale) => `<feDisplacementMap in="SourceGraphic" in2="map" scale="${scale}" xChannelSelector="R" yChannelSelector="B" result="d${k}"/>` +
    `<feColorMatrix in="d${k}" type="matrix" values="${[0, 1, 2].map(r => [0, 1, 2].map(c => +(r === c && r === k)).join(' ') + ' 0 0').join(' ')} 0 0 0 1 0" result="c${k}"/>`;
  const defs = `<svg class="lg-defs" width="0" height="0" aria-hidden="true" focusable="false"><filter id="lg-lens" x="0" y="0" width="1" height="1" primitiveUnits="objectBoundingBox" color-interpolation-filters="sRGB">` +
    `<feImage href="${map}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="map"/>${channel(0, .11)}${channel(1, .1)}${channel(2, .09)}` +
    '<feBlend in="c0" in2="c1" mode="screen" result="rg"/><feBlend in="rg" in2="c2" mode="screen"/></filter></svg>';
  const add = () => document.body.insertAdjacentHTML('afterbegin', defs);
  if (document.body) add(); else addEventListener('DOMContentLoaded', add, { once: true });
  if (navigator.userAgentData) document.documentElement.dataset.lens = '';
  document.addEventListener('pointermove', (e) => {
    const g = e.target.closest?.('.liquid');
    if (!g) return;
    const r = g.getBoundingClientRect();
    g.style.setProperty('--lg-x', `${e.clientX - r.left}px`); g.style.setProperty('--lg-y', `${e.clientY - r.top}px`);
  }, { passive: true });
})();

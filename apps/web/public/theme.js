/* global document, localStorage, window */
/*
 * The saved theme, text size and colours, before the first paint: index.html loads this file ahead
 * of the CSS and the app, so the page never flashes in the wrong theme. A file, because the CSP
 * allows no inline script.
 *
 * It repeats `applyPreferences` of src/features/preferences/preferences.ts, which takes over once
 * the app is up: change both. theme-script.test.ts compares them.
 */
(function () {
  var saved = null;
  try {
    saved = JSON.parse(localStorage.getItem('escolinha-jp:preferences'));
  } catch {
    // Nothing saved, storage blocked or not JSON: the defaults.
  }
  saved = saved || {};

  var root = document.documentElement;
  var dark =
    saved.theme === 'dark' ||
    // No choice yet (or the "system" an earlier version saved): the theme of the device.
    (saved.theme !== 'light' &&
      !!window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  root.dataset.theme = dark ? 'dark' : 'light';
  if (saved.colors === 'red-green' || saved.colors === 'blue-yellow') {
    root.dataset.colors = saved.colors;
  }
  if ([90, 110, 125, 150].indexOf(saved.textSize) !== -1) {
    root.style.fontSize = saved.textSize + '%';
    if (saved.textSize > 110) root.dataset.largeText = '';
  }
  var bar = document.querySelector('meta[name="theme-color"]');
  if (bar) bar.setAttribute('content', dark ? '#00336d' : '#004fa6');
})();

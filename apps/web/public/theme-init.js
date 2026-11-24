// Runs before first paint (loaded synchronously from <head>) so the page never flashes the wrong
// theme. Kept as an external file because the Content-Security-Policy forbids inline scripts.
// Must stay in sync with src/theme/appearance.ts.
(function () {
  var THEMES = ['light', 'dark', 'system'];
  var ACCENTS = ['blue', 'purple', 'pink', 'orange', 'green', 'graphite'];
  var stored = {};
  try {
    stored = JSON.parse(localStorage.getItem('synclab:appearance') || '{}') || {};
  } catch (e) {
    stored = {};
  }
  var theme = THEMES.indexOf(stored.theme) >= 0 ? stored.theme : 'system';
  var accent = ACCENTS.indexOf(stored.accent) >= 0 ? stored.accent : 'blue';
  var dark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  var root = document.documentElement;
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
  root.setAttribute('data-accent', accent);
})();

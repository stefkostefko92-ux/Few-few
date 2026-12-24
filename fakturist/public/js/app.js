// Fakturist — progressive enhancement for the app pages. Every page works without this file.
(() => {
  'use strict';
  // The installed app (src/pwa/manifest.ts): its service worker keeps nothing and only answers a page
  // that cannot load because the device is offline (public/js/sw.js, served as /sw.js).
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  // Links to the install page hide once the page already runs as the installed app.
  const installed =
    window.matchMedia(
      '(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)',
    ).matches || window.navigator.standalone === true;
  if (installed) {
    document.querySelectorAll('[data-install-link]').forEach((el) => {
      el.hidden = true;
    });
  }
  // The side menu scrolls on its own on a wide screen: bring the current section into its visible part.
  document.querySelectorAll('.org-nav, .admin-nav').forEach((nav) => {
    const current = nav.querySelector('[aria-current="page"]');
    if (!current || nav.scrollHeight <= nav.clientHeight) return;
    const overflow =
      current.getBoundingClientRect().bottom -
      nav.getBoundingClientRect().bottom +
      current.offsetHeight;
    if (overflow > 0) nav.scrollTop += overflow;
  });
  // File fields (views/partials/file-pick.ejs): the chosen file's name next to our own button.
  document.querySelectorAll('.file-pick').forEach((pick) => {
    const input = pick.querySelector('input[type="file"]');
    const name = pick.querySelector('[data-file-name]');
    if (!input || !name) return;
    const empty = name.textContent;
    input.addEventListener('change', () => {
      const names = [...(input.files ?? [])].map((file) => file.name);
      name.textContent = names.length ? names.join(' · ') : empty;
    });
  });
})();

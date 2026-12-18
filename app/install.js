// Installation belongs to the top-level page. The player runs inside an iframe.
(() => {
  'use strict';
  const dialog = document.getElementById('install');
  const install = document.getElementById('install-native');
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)');
  let installed = false;
  let promptEvent = null;

  window.canInstallBeta = () => window.isSecureContext && !installed &&
    !navigator.standalone && !standalone.matches;

  function instructions() {
    install.hidden = !promptEvent;
    document.getElementById('install-apple').hidden = !apple || !!promptEvent;
    document.getElementById('install-android').hidden = !android || !!promptEvent;
    document.getElementById('install-other').hidden = apple || android || !!promptEvent;
  }

  window.openBetaInstall = () => {
    if (!window.canInstallBeta() || dialog.open) return;
    instructions();
    dialog.showModal();
  };
  document.getElementById('install-dismiss').onclick = () => dialog.close();
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    promptEvent = event;
    if (dialog.open) instructions();
  });
  install.addEventListener('click', async () => {
    const request = promptEvent;
    if (!request) return;
    promptEvent = null;
    try {
      await request.prompt();
      if ((await request.userChoice).outcome === 'accepted') dialog.close();
    } catch {
      // Some browsers expire the prompt when the tab goes into the background.
    } finally {
      instructions();
    }
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    promptEvent = null;
    dialog.close();
    document.getElementById('player-frame').contentDocument
      ?.querySelector('[data-action="beta-install"]')?.remove();
  });
  if (location.hash === '#install') {
    // Keep the installation guide out of the saved Home Screen URL on iOS.
    history.replaceState(null, '', location.pathname + location.search);
    window.openBetaInstall();
  }
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('../sw.js', { updateViaCache: 'none' })
      .catch(error => console.warn('BETA offline cache', error));
  }
})();

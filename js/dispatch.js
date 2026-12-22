(() => {
  const OWNER_ID = '8318167529';
  const user = window.Telegram && window.Telegram.WebApp &&
    window.Telegram.WebApp.initDataUnsafe && window.Telegram.WebApp.initDataUnsafe.user;
  const isOwner = Boolean(user && String(user.id) === OWNER_ID);
  window.QUESTBOT_OWNER_PREVIEW = isOwner;

  const loadMainApp = () => {
    const script = document.createElement('script');
    script.src = './js/app.js?v=20261222-quest-auto-offers-owner-v2-blue-flames-single-die-quest-panel-spacing-quest-resume-sync-quiet-live-sync-inward-fire-v2';
    document.body.appendChild(script);
  };

  if (isOwner) {
    const catalogue = document.createElement('script');
    catalogue.src = './data/questbot-badges.js?v=20261216-loh-main-secret';
    catalogue.onload = loadMainApp;
    catalogue.onerror = loadMainApp;
    document.body.appendChild(catalogue);
  } else {
    loadMainApp();
  }
})();
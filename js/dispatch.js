(() => {
  'use strict';
  const OWNER_ID = '8318167529';
  const tg = window.Telegram && window.Telegram.WebApp;
  const user = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
  const isOwner = Boolean(user && String(user.id) === OWNER_ID);
  window.QUESTBOT_OWNER_PREVIEW = isOwner;

  const gate = document.getElementById('access-gate');
  const showError = (message) => {
    if (gate) {
      gate.innerHTML = '<span>' + message + '</span>';
      gate.setAttribute('aria-label', message);
    }
  };
  const loadScript = (src) => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Не удалось загрузить ' + src));
    document.body.appendChild(script);
  });

  async function start() {
    try {
      if (tg && tg.ready) tg.ready();
      if (tg && tg.expand) tg.expand();
      await loadScript('./data/badges.js?v=20261222-integrated-quests-v1');
      if (isOwner) {
        await loadScript('./data/questbot-badges.js?v=20261222-integrated-quests-v1');
      }
      await loadScript('./js/app.js?v=20261222-integrated-quests-v1');
      if (gate) gate.remove();
      document.body.classList.remove('access-pending');
    } catch (error) {
      showError('Не удалось загрузить интерфейс Mini App. ' + (error && error.message ? error.message : ''));
    }
  }
  start();
})();
(() => {
  'use strict';

  // Do not reveal the Mini App until the server has authenticated this Telegram account.
  const OWNER_ID = '8318167529';
  const BRIDGE_URL = 'https://script.google.com/macros/s/AKfycbzB49gjuDxYRxAEWN5XQNxSI-4abCMOjBoLkbSxuFtDz0UZxDh0VNeBCeQj95xU5FWp/exec';
  const tg = window.Telegram && window.Telegram.WebApp;
  const initData = tg && typeof tg.initData === 'string' ? tg.initData : '';
  const user = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
  const isOwner = Boolean(user && String(user.id) === OWNER_ID);
  const gate = document.getElementById('access-gate');

  window.QUESTBOT_OWNER_PREVIEW = isOwner;
  if (tg && tg.ready) tg.ready();

  function keepGateClosed() {
    // Intentionally leave the neutral connection screen in place on any denied
    // or unverifiable response. No app scripts or badge catalogues are loaded.
    if (gate) {
      gate.setAttribute('aria-label', 'Синхронизация');
    }
  }

  function preflightAuth() {
    return new Promise((resolve, reject) => {
      if (!initData) {
        reject(new Error('Telegram initData is unavailable'));
        return;
      }

      const frame = document.createElement('iframe');
      frame.name = 'rekbot_preflight_bridge';
      frame.title = 'Connection check';
      frame.setAttribute('aria-hidden', 'true');
      frame.tabIndex = -1;
      frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;bottom:-10px;border:0;opacity:0;pointer-events:none;';
      document.body.appendChild(frame);

      const requestId = 'preflight_' + Date.now();
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        window.removeEventListener('message', onMessage);
        if (error) reject(error);
        else resolve(value);
      };

      const onMessage = event => {
        const trustedOrigin = event.origin === 'https://script.google.com' ||
          event.origin === 'https://script.googleusercontent.com' ||
          (typeof event.origin === 'string' && event.origin.endsWith('.googleusercontent.com'));
        if (!trustedOrigin) return;
        const message = event.data || {};
        if (message.type !== 'rekbot-api-response' || message.id !== requestId) return;
        finish(null, message.result);
      };

      const timeout = setTimeout(() => finish(new Error('Preflight timed out')), 90000);
      window.addEventListener('message', onMessage);

      const form = document.createElement('form');
      form.method = 'POST';
      form.action = BRIDGE_URL;
      form.target = frame.name;
      form.acceptCharset = 'UTF-8';
      form.style.display = 'none';

      const fields = {
        id: requestId,
        action: 'auth',
        payload: JSON.stringify({initData}),
        token: ''
      };
      Object.entries(fields).forEach(([name, value]) => {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = value;
        form.appendChild(input);
      });

      document.body.appendChild(form);
      form.submit();
      form.remove();
    });
  }

  function openTelegramFailure() {
    // A denied account is sent to a deliberately nonexistent Telegram username.
    // Telegram may show its own "username not found" screen; this is client-dependent.
    const unavailableTelegramUrl = 'https://t.me/rekbot_access404_notfound';
    if (tg && typeof tg.openTelegramLink === 'function') {
      tg.openTelegramLink(unavailableTelegramUrl);
      return;
    }
    // Keep the access gate closed if this Telegram client cannot open Telegram links.
    keepGateClosed();
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error('Could not load ' + src));
      document.body.appendChild(script);
    });
  }

  async function startAfterAuthentication() {
    const response = await preflightAuth();
    // A 403 is an explicit access denial, not a network failure.
    if (response && response.status === 403) {
      openTelegramFailure();
      return;
    }

    if (!response || typeof response.status !== 'number' ||
        response.status < 200 || response.status >= 300 ||
        !response.data || response.data.ok !== true ||
        typeof response.data.token !== 'string' || !response.data.token) {
      keepGateClosed();
      return;
    }

    // Pass the already-issued token to app.js so authentication is not repeated.
    window.REKBOT_PREFLIGHT_TOKEN = response.data.token;

    // Badge catalogues are deliberately loaded only after access is confirmed.
    await loadScript('./data/badges.js?v=20261219-preflight-v1');
    if (isOwner) {
      try {
        await loadScript('./data/questbot-badges.js?v=20261216-loh-main-secret');
      } catch (_) {
        // Preserve the existing owner-preview fallback if its optional catalogue fails.
      }
    }

    if (gate) gate.remove();
    document.body.classList.remove('access-pending');

    const app = document.createElement('script');
    app.src = './js/app.js?v=20261219-preflight-v1';
    document.body.appendChild(app);
  }

  startAfterAuthentication().catch(keepGateClosed);
})();

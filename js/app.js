(() => {
  'use strict';

  // GitHub Pages serves the UI; Google Apps Script relays the three Mini App API calls.
  // Replace this with the deployed Apps Script Web App URL ending in /exec.
  const BRIDGE_URL = 'https://script.google.com/macros/s/AKfycbzB49gjuDxYRxAEWN5XQNxSI-4abCMOjBoLkbSxuFtDz0UZxDh0VNeBCeQj95xU5FWp/exec';
  const API_BASE = 'https://old-bot-3iws.onrender.com';

  const ui = {
    categories: document.getElementById('categories'),
    count: document.getElementById('collection-count'),
    art: document.getElementById('selected-art'),
    group: document.getElementById('selected-group'),
    state: document.getElementById('selected-state'),
    name: document.getElementById('selected-name'),
    objective: document.getElementById('selected-objective'),
    lore: document.getElementById('selected-lore'),
    activeMark: document.getElementById('active-mark'),
    action: document.getElementById('badge-action')
  };

  if (!ui.categories || !ui.count || !ui.art || !ui.action) return;

  let currentData = null;
  let selectedCode = null;
  let saving = false;
  let sessionToken = null;

  function showError(message) {
    ui.categories.replaceChildren();
    const notice = document.createElement('div');
    notice.className = 'access-notice';
    notice.textContent = message;
    ui.categories.appendChild(notice);
    ui.count.textContent = 'Нет подключения';
    ui.state.textContent = 'Доступ закрыт';
    ui.name.textContent = 'Не удалось открыть достижения';
    ui.objective.textContent = message;
    ui.lore.textContent = 'Открой Mini App из личного меню Telegram после настройки сервера RekBot.';
    ui.action.hidden = true;
    ui.activeMark.hidden = true;
  }

  const bridgeFrame = document.createElement('iframe');
  bridgeFrame.title = 'RekBot API bridge';
  bridgeFrame.name = 'rekbot_api_bridge';
  bridgeFrame.setAttribute('aria-hidden', 'true');
  bridgeFrame.tabIndex = -1;
  bridgeFrame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;bottom:-10px;border:0;opacity:0;pointer-events:none;';
  bridgeFrame.src = 'about:blank';
  document.body.appendChild(bridgeFrame);

  const bridgePending = new Map();
  let bridgeRequestNumber = 0;

  window.addEventListener('message', event => {
    // Apps Script HTML Service returns content inside nested googleusercontent
    // sandbox frames, so event.source is not the outer iframe's contentWindow.
    const trustedOrigin = event.origin === 'https://script.google.com' ||
      event.origin === 'https://script.googleusercontent.com' ||
      event.origin.endsWith('.googleusercontent.com');
    if (!trustedOrigin) return;

    const message = event.data || {};
    if (message.type !== 'rekbot-api-response' || typeof message.id !== 'string') return;

    const pending = bridgePending.get(message.id);
    if (!pending) return;
    bridgePending.delete(message.id);
    pending.resolve(message.result);
  });

  async function callBridge(action, payload) {
    if (!BRIDGE_URL) {
      const headers = {'Content-Type': 'application/json'};
      if (sessionToken) headers.Authorization = 'Bearer ' + sessionToken;
      const directResponse = await fetch(API_BASE + ({
        auth: '/api/rekbot/miniapp/auth',
        data: '/api/rekbot/miniapp/data',
        select: '/api/rekbot/miniapp/select'
      })[action], {
        method: action === 'data' ? 'GET' : 'POST',
        headers,
        body: action === 'data' ? undefined : JSON.stringify(payload || {}),
        cache: 'no-store',
        credentials: 'omit'
      });
      let directData;
      try {
        directData = await directResponse.json();
      } catch (_) {
        throw new Error('Render вернул некорректный ответ.');
      }
      return {status: directResponse.status, data: directData};
    }

    const id = 'r' + (++bridgeRequestNumber) + '_' + Date.now();
    const resultPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        bridgePending.delete(id);
        reject(new Error('Google Apps Script не вернул ответ. Проверь повторное развертывание веб-приложения.'));
      }, 45000);
      bridgePending.set(id, {
        resolve: result => {
          clearTimeout(timeout);
          resolve(result);
        }
      });
    });

    // A form POST targets the outer Apps Script frame. Its HTML response then
    // posts the result from the sandbox directly to the top-level Mini App.
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = BRIDGE_URL;
    form.target = bridgeFrame.name;
    form.acceptCharset = 'UTF-8';
    form.style.display = 'none';

    const fields = {
      id: id,
      action: action,
      payload: JSON.stringify(payload || {}),
      token: sessionToken || ''
    };
    for (const [name, value] of Object.entries(fields)) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = value;
      form.appendChild(input);
    }

    document.body.appendChild(form);
    form.submit();
    form.remove();

    const result = await resultPromise;
    if (!result || typeof result.status !== 'number' || !result.data) {
      throw new Error('Google Apps Script вернул некорректный ответ.');
    }
    return result;
  }

  async function apiRequest(path, options = {}) {
    const action = path.endsWith('/auth') ? 'auth'
      : path.endsWith('/data') ? 'data'
      : path.endsWith('/select') ? 'select'
      : null;
    if (!action) throw new Error('Неизвестный запрос Mini App.');

    let payload = {};
    if (options.body) {
      try {
        payload = JSON.parse(options.body);
      } catch (_) {
        throw new Error('Некорректные данные запроса Mini App.');
      }
    }

    const response = await callBridge(action, payload);
    const data = response.data;

    if (response.status < 200 || response.status >= 300 || data.ok !== true) {
      const messages = {
        access_denied: 'Доступ разрешён только владельцу RekBot.',
        badge_not_owned: 'Этот значок ещё не получен.',
        user_not_found: 'Пользователь не найден в базе RekBot.'
      };
      throw new Error(messages[data.error] || ('Ошибка API RekBot (' + response.status + ').'));
    }
    return data;
  }

  async function authenticate() {
    const telegramObject = window.Telegram;
    const tg = telegramObject && telegramObject.WebApp;
    const initData = tg && typeof tg.initData === 'string' ? tg.initData : '';

    if (!initData) {
      const sdkLoaded = Boolean(telegramObject);
      const webAppAvailable = Boolean(tg);
      const platform = tg && tg.platform ? String(tg.platform) : 'не определена';
      const version = tg && tg.version ? String(tg.version) : 'не определена';
      const reason = !sdkLoaded
        ? 'SDK Telegram не загрузился на странице.'
        : !webAppAvailable
          ? 'SDK загружен, но объект WebApp отсутствует.'
          : 'Объект WebApp есть, но initData пустой.';
      throw new Error('Диагностика входа: ' + reason + ' Платформа: ' + platform + '. Версия: ' + version + '. Это поможет определить, что именно не передаёт Telegram.');
    }

    if (tg.ready) tg.ready();

    const result = await apiRequest('/api/rekbot/miniapp/auth', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({initData})
    });

    if (!result.token) {
      throw new Error('Render не выдал токен входа. Проверь обновление rek26bot.py на Render.');
    }

    sessionToken = result.token;
    if (tg.ready) tg.ready();
    if (tg.expand) tg.expand();
  }

  function normalizeData(data) {
    if (!data || data.ok !== true || !Array.isArray(data.badges)) {
      throw new Error('Сервер вернул некорректный список достижений.');
    }
    const badges = data.badges.map(item => ({
      code: String(item.code || ''),
      name: String(item.name || item.code || 'Достижение'),
      objective: String(item.objective || ''),
      lore: String(item.lore || ''),
      group: String(item.group || 'Основное'),
      owned: Boolean(item.owned),
      active: Boolean(item.active),
      locked: Boolean(item.locked),
      is_past: Boolean(item.is_past),
      secret: Boolean(item.secret)
    })).filter(item => item.code);

    let categories = Array.isArray(data.categories) ? data.categories : null;
    if (!categories) {
      const grouped = new Map();
      for (const badge of badges) {
        if (!grouped.has(badge.group)) grouped.set(badge.group, []);
        grouped.get(badge.group).push(badge);
      }
      categories = Array.from(grouped, ([name, items]) => ({name, badges: items}));
    }

    return {
      user_id: data.user_id,
      active_badge: data.active_badge || null,
      badges,
      categories: categories.map(category => ({
        name: String(category.name || 'Основное'),
        badges: Array.isArray(category.badges)
          ? category.badges.map(item => badges.find(b => b.code === item.code)).filter(Boolean)
          : []
      })).filter(category => category.badges.length)
    };
  }

  function setSelectedBadge(code) {
    const badge = currentData.badges.find(item => item.code === code);
    if (!badge) return;
    selectedCode = code;

    ui.art.src = './assets/badges/' + encodeURIComponent(badge.code) + '.svg';
    ui.art.alt = 'Значок: ' + badge.name;
    ui.group.textContent = badge.group;
    ui.state.textContent = badge.owned ? 'Получено' : 'Не получено';
    ui.name.textContent = badge.name;
    ui.objective.textContent = badge.objective;
    ui.lore.textContent = badge.lore;
    ui.activeMark.hidden = currentData.active_badge !== badge.code;

    ui.action.hidden = !badge.owned;
    ui.action.disabled = saving;
    ui.action.textContent = currentData.active_badge === badge.code
      ? 'Снять активный значок'
      : 'Надеть значок';

    ui.categories.querySelectorAll('.badge-tile').forEach(tile => {
      const selected = tile.dataset.code === badge.code;
      tile.classList.toggle('selected', selected);
      tile.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });
  }

  function createBadgeTile(badge) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'badge-tile ' + (badge.owned ? 'earned' : 'locked');
    tile.dataset.code = badge.code;
    tile.title = badge.name;
    tile.setAttribute('aria-label', badge.name + (badge.owned ? ', получено' : ', не получено'));
    tile.setAttribute('aria-pressed', 'false');

    const art = document.createElement('img');
    art.src = './assets/badges/' + encodeURIComponent(badge.code) + '.svg';
    art.alt = '';
    art.loading = 'lazy';
    tile.appendChild(art);

    if (badge.owned) {
      const dot = document.createElement('span');
      dot.className = 'earned-dot';
      dot.setAttribute('aria-hidden', 'true');
      tile.appendChild(dot);
    }

    const tooltip = document.createElement('span');
    tooltip.className = 'tile-tooltip';
    tooltip.textContent = badge.name;
    tile.appendChild(tooltip);

    tile.addEventListener('click', () => setSelectedBadge(badge.code));
    return tile;
  }

  function render() {
    ui.categories.replaceChildren();

    const badges = currentData.badges;
    const earnedCount = badges.filter(badge => badge.owned).length;
    ui.count.textContent = earnedCount + ' / ' + badges.length + ' получено';

    for (const category of currentData.categories) {
      const groupBadges = category.badges;
      if (!groupBadges.length) continue;

      // Секретная и административная категории скрыты,
      // пока пользователь не получил хотя бы один значок из группы.
      if ((category.name === 'Секретные' || category.name === 'Админ') &&
          !groupBadges.some(badge => badge.owned)) continue;

      const section = document.createElement('section');
      section.className = 'category';

      const head = document.createElement('div');
      head.className = 'category-head';

      const title = document.createElement('h3');
      title.textContent = category.name;

      const line = document.createElement('div');
      line.className = 'category-line';

      const count = document.createElement('span');
      count.className = 'category-count';
      count.textContent = groupBadges.filter(badge => badge.owned).length + ' / ' + groupBadges.length;

      head.append(title, line, count);

      const grid = document.createElement('div');
      grid.className = 'badge-grid';
      for (const badge of groupBadges) grid.appendChild(createBadgeTile(badge));

      section.append(head, grid);
      ui.categories.appendChild(section);
    }

    if (!badges.length) {
      showError('В базе пока нет достижений для отображения.');
      return;
    }

    const preferred = currentData.active_badge ||
      (badges.find(badge => badge.owned) || badges[0]).code;
    setSelectedBadge(preferred);
  }

  async function loadData() {
    const response = await apiRequest('/api/rekbot/miniapp/data');
    currentData = normalizeData(response);
    render();
  }

  ui.action.addEventListener('click', async () => {
    if (saving || !currentData || !selectedCode) return;
    const selected = currentData.badges.find(item => item.code === selectedCode);
    if (!selected || !selected.owned) return;

    const nextCode = currentData.active_badge === selectedCode ? null : selectedCode;
    saving = true;
    ui.action.disabled = true;
    ui.action.textContent = 'Сохраняю…';
    try {
      await apiRequest('/api/rekbot/miniapp/select', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({badge_code: nextCode})
      });
      await loadData();
      if (selectedCode && currentData.badges.some(item => item.code === selectedCode)) {
        setSelectedBadge(selectedCode);
      }
    } catch (error) {
      ui.action.textContent = error.message || 'Не удалось сохранить';
      ui.action.disabled = false;
    } finally {
      saving = false;
      ui.action.disabled = false;
    }
  });

  async function start() {
    try {
      await authenticate();
      await loadData();
    } catch (error) {
      showError(error && error.message
        ? error.message
        : 'Не удалось подключиться к RekBot.');
    }
  }

  start();
})();

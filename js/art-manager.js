(() => {
  'use strict';

  const BRIDGE_URL = 'https://script.google.com/macros/s/AKfycbzB49gjuDxYRxAEWN5XQNxSI-4abCMOjBoLkbSxuFtDz0UZxDh0VNeBCeQj95xU5FWp/exec';
  const MAX_FILE_SIZE = 4 * 1024 * 1024;
  const list = document.getElementById('badge-select');
  const fileInput = document.getElementById('art-file');
  const preview = document.getElementById('preview');
  const status = document.getElementById('status');
  const save = document.getElementById('save');
  const remove = document.getElementById('remove');
  let chosenFile = null;
  let previewUrl = null;
  let sessionToken = '';
  let requestNumber = 0;
  const pending = new Map();

  function populateBadgeList() {
    const questBadges = Array.isArray(window.QUESTBOT_BADGES_DATA) ? window.QUESTBOT_BADGES_DATA : [];
    const rekBadges = Array.isArray(window.BADGES_DATA) ? window.BADGES_DATA : [];
    const merged = new Map();
    for (const badge of [...questBadges, ...rekBadges]) {
      if (badge && badge.code && !merged.has(String(badge.code))) {
        merged.set(String(badge.code), badge);
      }
    }
    list.replaceChildren();
    for (const badge of merged.values()) {
      const option = document.createElement('option');
      option.value = badge.code;
      option.textContent = badge.name + ' (' + badge.code + ')';
      list.appendChild(option);
    }
    if (!merged.size) throw new Error('Не удалось загрузить каталог достижений.');
  }

  function loadQuestBadgeCatalog() {
    if (Array.isArray(window.QUESTBOT_BADGES_DATA)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = './data/questbot-badges.js?v=20261215-art-manager-catalog';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Не удалось загрузить каталог новых бейджей.'));
      document.head.appendChild(script);
    });
  }

  function message(text, isError) {
    status.textContent = text;
    status.classList.toggle('error', Boolean(isError));
  }

  const bridgeFrame = document.createElement('iframe');
  bridgeFrame.name = 'badge_art_upload_bridge';
  bridgeFrame.title = 'AdminRatingBot secure upload bridge';
  bridgeFrame.setAttribute('aria-hidden', 'true');
  bridgeFrame.tabIndex = -1;
  bridgeFrame.style.cssText = 'position:fixed;width:1px;height:1px;left:-20px;bottom:-20px;border:0;opacity:0;pointer-events:none;';
  document.body.appendChild(bridgeFrame);

  window.addEventListener('message', event => {
    const trustedOrigin = event.origin === 'https://script.google.com' ||
      event.origin === 'https://script.googleusercontent.com' ||
      event.origin.endsWith('.googleusercontent.com');
    if (!trustedOrigin) return;

    const data = event.data || {};
    if (data.type !== 'rekbot-api-response' || typeof data.id !== 'string') return;
    const waiter = pending.get(data.id);
    if (!waiter) return;
    pending.delete(data.id);
    waiter.resolve(data.result);
  });

  function callBridge(action, payload, token) {
    const id = 'art' + (++requestNumber) + '_' + Date.now();
    const responsePromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Google Apps Script не ответил. Проверь публикацию веб-приложения.'));
      }, 60000);
      pending.set(id, {
        resolve: result => {
          clearTimeout(timeout);
          resolve(result);
        }
      });
    });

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
      token: token || ''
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
    return responsePromise;
  }

  async function authenticate() {
    const tg = window.Telegram && window.Telegram.WebApp;
    const initData = tg && typeof tg.initData === 'string' ? tg.initData : '';
    if (!initData) {
      throw new Error('Открой эту страницу через Telegram Mini App владельца AdminRatingBot.');
    }
    if (tg.ready) tg.ready();
    if (tg.expand) tg.expand();

    const response = await callBridge('auth', {initData}, '');
    if (!response || response.status < 200 || response.status >= 300 ||
        !response.data || response.data.ok !== true || !response.data.token) {
      throw new Error('Не удалось подтвердить права владельца через Telegram.');
    }
    sessionToken = response.data.token;
  }

  function showSharedImage() {
    const code = encodeURIComponent(list.value);
    const stamp = Date.now();
    const base = './assets/badges/uploads/' + code;
    preview.onerror = () => {
      if (preview.dataset.format === 'jpg') {
        preview.dataset.format = 'png';
        preview.src = base + '.png?v=' + stamp;
      } else if (preview.dataset.format === 'png') {
        preview.dataset.format = 'svg';
        preview.src = './assets/badges/' + code + '.svg';
      } else {
        preview.onerror = null;
      }
    };
    preview.dataset.format = 'jpg';
    preview.src = base + '.jpg?v=' + stamp;
  }

  function resetChosenFile() {
    chosenFile = null;
    fileInput.value = '';
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
  }

  list.addEventListener('change', () => {
    resetChosenFile();
    showSharedImage();
    message('Загружен текущий общий арт. Можно заменить его новым PNG или JPG.');
  });

  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    chosenFile = file || null;
    if (!chosenFile) return;

    const fileName = chosenFile.name.toLowerCase();
    const isPng = fileName.endsWith('.png') && (!chosenFile.type || chosenFile.type === 'image/png');
    const isJpeg = /\.jpe?g$/.test(fileName) &&
      (!chosenFile.type || chosenFile.type === 'image/jpeg' || chosenFile.type === 'image/jpg');
    if (!isPng && !isJpeg) {
      resetChosenFile();
      message('Поддерживаются только PNG и JPG/JPEG.', true);
      return;
    }
    if (chosenFile.size > MAX_FILE_SIZE) {
      resetChosenFile();
      message('Файл больше 4 МБ. Уменьши PNG и попробуй снова.', true);
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(chosenFile);
    preview.src = previewUrl;
    preview.onerror = null;
    message('Предпросмотр готов. Нажми «Опубликовать для всех».');
  });

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const value = String(reader.result || '');
        const comma = value.indexOf(',');
        if (comma < 0) return reject(new Error('Не удалось прочитать PNG.'));
        resolve(value.slice(comma + 1));
      };
      reader.onerror = () => reject(new Error('Не удалось прочитать выбранный файл.'));
      reader.readAsDataURL(file);
    });
  }

  save.addEventListener('click', async () => {
    if (!chosenFile) {
      message('Сначала выбери PNG- или JPG-файл.', true);
      return;
    }
    save.disabled = true;
    remove.disabled = true;
    try {
      message('Отправляю изображение в GitHub…');
      const contentBase64 = await readFileAsBase64(chosenFile);
      const response = await callBridge('upload_art', {
        code: list.value,
        contentBase64: contentBase64
      }, sessionToken);

      if (!response || response.status < 200 || response.status >= 300 ||
          !response.data || response.data.ok !== true) {
        const error = response && response.data && response.data.error;
        const messages = {
          github_token_not_configured: 'Не найден GITHUB_TOKEN в свойствах Apps Script.',
          access_denied: 'Доступ владельца истёк. Закрой страницу и открой её снова из Telegram.',
          invalid_or_too_large_image: 'Изображение не прошло проверку или превышает 4 МБ.',
          unsupported_image_format: 'Файл не распознан как PNG или JPEG.',
          github_upload_failed: 'GitHub отклонил загрузку. Проверь у токена разрешение Contents: Read and write.',
          github_upload_failed_401: 'GitHub отклонил токен: он недействителен или истёк. Создай новый токен и обнови GITHUB_TOKEN в Apps Script.',
          github_upload_failed_403: 'У GitHub-токена нет права записи. Нужно Contents: Read and write для репозитория Botminiapp.',
          github_upload_failed_404: 'GitHub не нашёл указанный репозиторий или ветку main. Проверь доступ токена к Botminiapp.',
          github_upload_failed_409: 'GitHub сообщил о конфликте версии файла. Повтори загрузку.',
          github_upload_failed_422: 'GitHub не принял файл. Проверь формат и размер изображения.',
          github_lookup_failed_401: 'GitHub-токен недействителен или истёк. Обнови GITHUB_TOKEN в Apps Script.',
          github_lookup_failed_403: 'У токена нет доступа к содержимому репозитория. Проверь Contents: Read and write.',
          github_delete_failed_401: 'GitHub-токен недействителен или истёк.',
          github_delete_failed_403: 'У GitHub-токена нет права изменять файлы. Нужно Contents: Read and write.',
          github_delete_failed_409: 'GitHub сообщил о конфликте при замене старого файла. Повтори загрузку.',
          art_upload_failed: 'Внутренняя ошибка Apps Script. Теперь нужно посмотреть точную запись в разделе «Выполнения» Apps Script.'
        };
        throw new Error(messages[error] || ('Ошибка публикации: ' + (error || 'неизвестная ошибка') + '.'));
      }

      resetChosenFile();
      showSharedImage();
      message('Готово! Арт опубликован в Botminiapp и будет виден всем пользователям.');
      remove.disabled = false;
    } catch (error) {
      message(error.message || 'Ошибка загрузки изображения.', true);
    } finally {
      save.disabled = false;
      remove.disabled = false;
    }
  });

  remove.addEventListener('click', async () => {
    if (!confirm('Удалить общий арт этого бейджа? Все пользователи снова увидят стандартную картинку.')) return;
    remove.disabled = true;
    save.disabled = true;
    try {
      message('Удаляю общий арт из GitHub…');
      const response = await callBridge('delete_art', {code: list.value}, sessionToken);
      if (!response || response.status < 200 || response.status >= 300 ||
          !response.data || response.data.ok !== true) {
        const error = response && response.data && response.data.error;
        const messages = {
          github_token_not_configured: 'Не настроен GITHUB_TOKEN в Apps Script.',
          access_denied: 'Доступ владельца истёк. Открой страницу заново из Telegram.'
        };
        throw new Error(messages[error] || 'Не удалось удалить общий арт.');
      }
      resetChosenFile();
      showSharedImage();
      message('Общий арт удалён. Теперь всем показывается стандартная картинка.');
    } catch (error) {
      message(error.message || 'Ошибка удаления.', true);
    } finally {
      save.disabled = false;
      remove.disabled = false;
    }
  });

  (async () => {
    save.disabled = true;
    remove.disabled = true;
    fileInput.disabled = false;
    message('Проверяю права владельца Telegram…');
    try {
      await authenticate();
      await loadQuestBadgeCatalog();
      populateBadgeList();
      fileInput.disabled = false;
      list.disabled = false;
      showSharedImage();
      save.disabled = false;
      remove.disabled = false;
      message('Доступ подтверждён. Загружай PNG или JPG — арт будет общим для сайта.');
    } catch (error) {
      message(error.message || 'Не удалось проверить доступ.', true);
      fileInput.disabled = true;
      list.disabled = true;
    }
  })();
})();
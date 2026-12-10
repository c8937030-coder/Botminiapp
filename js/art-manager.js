(() => {
  const list = document.getElementById('badge-select');
  const file = document.getElementById('art-file');
  const preview = document.getElementById('preview');
  const status = document.getElementById('status');
  const save = document.getElementById('save');
  const remove = document.getElementById('remove');
  let chosen = null;
  let previewUrl = null;
  const badges = Array.isArray(window.BADGES_DATA) ? window.BADGES_DATA : [];
  for (const badge of badges) {
    const option = document.createElement('option');
    option.value = badge.code;
    option.textContent = badge.name + ' (' + badge.code + ')';
    list.appendChild(option);
  }
  function message(text, error=false) {
    status.textContent = text;
    status.classList.toggle('error', error);
  }
  async function showCurrent() {
    chosen = null;
    file.value = '';
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const blob = await window.BadgeArtStore.get(list.value);
    if (blob) {
      previewUrl = URL.createObjectURL(blob);
      preview.src = previewUrl;
      message('Для этого бейджа уже загружена собственная картинка.');
      remove.disabled = false;
    } else {
      preview.removeAttribute('src');
      message('Пока используется стандартная картинка из проекта.');
      remove.disabled = true;
    }
  }
  list.addEventListener('change', () => showCurrent().catch(e => message(e.message, true)));
  file.addEventListener('change', () => {
    const item = file.files && file.files[0];
    chosen = item || null;
    if (!chosen) return;
    if (!['image/png','image/webp','image/jpeg'].includes(chosen.type)) {
      chosen = null; file.value = '';
      message('Поддерживаются PNG, WebP и JPG.', true);
      return;
    }
    if (chosen.size > 8 * 1024 * 1024) {
      chosen = null; file.value = '';
      message('Файл слишком большой. Максимум — 8 МБ.', true);
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(chosen);
    preview.src = previewUrl;
    message('Файл выбран. Нажми «Сохранить для этого браузера».');
  });
  save.addEventListener('click', async () => {
    if (!chosen) return message('Сначала выбери изображение.', true);
    try {
      await window.BadgeArtStore.put(list.value, chosen);
      chosen = null;
      message('Сохранено. Открой коллекцию в этом же браузере и обнови страницу.');
      remove.disabled = false;
    } catch (e) { message(e.message || 'Ошибка сохранения.', true); }
  });
  remove.addEventListener('click', async () => {
    try {
      await window.BadgeArtStore.remove(list.value);
      await showCurrent();
      message('Собственная картинка удалена. Будет показана стандартная.');
    } catch (e) { message(e.message || 'Не удалось удалить картинку.', true); }
  });
  showCurrent().catch(e => message(e.message, true));
})();
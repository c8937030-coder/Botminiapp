(() => {
  'use strict';

  // GitHub Pages serves the UI; Google Apps Script relays the three Mini App API calls.
  // Replace this with the deployed Apps Script Web App URL ending in /exec.
  const BRIDGE_URL = 'https://script.google.com/macros/s/AKfycbzB49gjuDxYRxAEWN5XQNxSI-4abCMOjBoLkbSxuFtDz0UZxDh0VNeBCeQj95xU5FWp/exec';
  const API_BASE = 'https://old-bot-3iws.onrender.com';

  const ui = {
    categories: document.getElementById('categories'),
    selectedCard: document.querySelector('.selected-card'),
    count: document.getElementById('collection-count'),
    art: document.getElementById('selected-art'),
    artWrap: document.querySelector('.selected-art-wrap'),
    group: document.getElementById('selected-group'),
    state: document.getElementById('selected-state'),
    name: document.getElementById('selected-name'),
    objective: document.getElementById('selected-objective'),
    lore: document.getElementById('selected-lore'),
    activeMark: document.getElementById('active-mark'),
    action: document.getElementById('badge-action')
  };

  if (!ui.categories || !ui.count || !ui.art || !ui.action) return;

  // Prevent the Telegram/WebView image callout from opening badge artwork as a direct PNG/JPG URL.
  document.addEventListener('contextmenu', event => {
    if (event.target instanceof Element && event.target.closest('.badge-art-frame, .selected-art-wrap, .stats-avatar-badge, #stats-profile-badge')) {
      event.preventDefault();
    }
  });
  document.addEventListener('dragstart', event => {
    if (event.target instanceof Element && event.target.closest('.badge-art-frame, .selected-art-wrap, .stats-avatar-badge, #stats-profile-badge')) {
      event.preventDefault();
    }
  });

  const navButtons = Array.from(document.querySelectorAll('[data-view-target]'));
  const collectionView = document.getElementById('collection-view');
  const statsView = document.getElementById('stats-view');
  const participantsView = document.getElementById('participants-view');
  const questsView = document.getElementById('quests-view');
  const ownerQuestsTab = document.getElementById('owner-quests-tab');
  // Restore the last confirmed quest-tab visibility while the profile data syncs.
  // This is only a UI hint; the backend still validates quest access on every request.
  try {
    const cachedQuestRole = String(localStorage.getItem('quest_tab_role_' + currentUserKey) || '').trim().toLowerCase();
    const isServiceOwner = Boolean(telegramUser && String(telegramUser.id) === '8318167529');
    if (ownerQuestsTab && (isServiceOwner || ['owner','bot_owner','chat_admin'].includes(cachedQuestRole))) {
      ownerQuestsTab.hidden = false;
    }
  } catch (_) {}

  const ownerProfilePage = document.getElementById('owner-profile-page');
  const participantsList = document.getElementById('participants-list');
  const participantsSummary = document.getElementById('participants-summary');
  const settingsView = document.getElementById('settings-view');
  const settingsGear = document.getElementById('settings-gear');
  const themeSelect = document.getElementById('theme-select');
  const languageSelect = document.getElementById('language-select');
  const animationsToggle = document.getElementById('animations-toggle');
  const snowToggle = document.getElementById('snow-toggle');
  const winterThemeToggle = document.getElementById('winter-theme-toggle');
  const settingsReset = document.getElementById('settings-reset');
  const statsList = document.getElementById('stats-list');
  const statsSummary = document.getElementById('stats-summary');
  let statsLoaded = false;
  let participantsLoaded = false;
  let ownerProfileLoading = false;
  let ownerProfileLoaded = false;
  let profileReturnView = 'collection';
  let questData = null;
  let questDataLoading = false;
  let questDataReloadRequested = false;
  let questSyncPollId = null;
  let questSyncSignature = '';
  let questHistoryFilter = 'all';
  let selectedQuestOffer = null;
  let appInitialized = false;
  let currentView = 'collection';
  const statsProfileModal = document.getElementById('stats-profile-modal');
  const profileUploadMessage = document.getElementById('profile-upload-message');
  const botAvatarEdit = document.getElementById('bot-avatar-edit');
  const botAvatarFile = document.getElementById('bot-avatar-file');
  const botManagement = document.getElementById('bot-management');
  const botNameInput = document.getElementById('bot-name-input');
  const botNameSave = document.getElementById('bot-name-save');
  let openedProfile = null;
  const profileCache = new Map();
  const PROFILE_CACHE_TTL = 2 * 60 * 1000;
  const statsProfileAvatar = document.getElementById('stats-profile-avatar');
  const statsProfileBadge = document.getElementById('stats-profile-badge');
  const statsProfileName = document.getElementById('stats-profile-name');
  const statsProfileRank = document.getElementById('stats-profile-rank');
  let lastStatsAvatarTrigger = null;

  function closeStatsProfile() {
    if (!statsProfileModal) return;
    statsProfileModal.hidden = true;
    if (lastStatsAvatarTrigger) lastStatsAvatarTrigger.focus();
  }

  function getPersonName(person) {
    if (!person) return 'Участник';
    const firstLast = [person.first_name, person.last_name].filter(Boolean).join(' ').trim();
    return String(person.name || firstLast || (person.username ? '@' + person.username : '') || person.title || 'Участник').trim();
  }

  function fallbackAvatar(name) {
    const initial = Array.from(String(name || 'Участник').trim()).find(char => /[\p{L}\p{N}]/u.test(char)) || 'У';
    const safeInitial = initial.replace(/[&<>"']/g, '');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="#29263d"/><text x="32" y="42" text-anchor="middle" font-family="Arial,sans-serif" font-size="29" fill="#eee9ff">' + safeInitial + '</text></svg>';
    return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
  }

  function setBotAvatarImage(img, fallback) {
    const sources = [
      './assets/profile/bot-avatar.jpg?v=' + Date.now(),
      './assets/profile/bot-avatar.png?v=' + Date.now()
    ];
    let index = 0;
    img.onerror = () => {
      index += 1;
      if (index < sources.length) img.src = sources[index];
      else {
        img.onerror = null;
        img.src = fallback || fallbackAvatar('AdminRatingBot');
      }
    };
    img.src = sources[index];
  }

  function openParticipantCard(person, trigger) {
    if (!person) return;

    // Human participants should open the full RekBot profile, including
    // invitations, joins, points and daily/all-time records.
    if (!person.is_bot) {
      if (person.user_id != null) openProfile(person.user_id, trigger, person);
      return;
    }

    // Keep the dedicated bot preview and owner-only bot management controls.
    if (!statsProfileModal || !statsProfileAvatar) return;
    lastStatsAvatarTrigger = trigger || null;
    statsProfileModal.classList.add('participant-preview');
    statsProfileModal.hidden = false;
    statsProfileName.textContent = getPersonName(person);
    statsProfileRank.hidden = true;
    statsProfileRank.textContent = '';
    const details = document.getElementById('profile-details');
    if (details) details.hidden = true;
    const canManageBot = Boolean(currentUserKey === '8318167529');
    if (botManagement) botManagement.hidden = !canManageBot;
    if (profileUploadMessage) {
      profileUploadMessage.hidden = !canManageBot;
      profileUploadMessage.textContent = '';
    }
    if (botAvatarEdit) botAvatarEdit.hidden = !canManageBot;
    if (botNameInput) {
      botNameInput.value = getPersonName(person);
      botNameInput.disabled = !canManageBot;
    }
    if (botNameSave) botNameSave.hidden = !canManageBot;
    openedProfile = {is_bot: true, name: getPersonName(person)};
    statsProfileAvatar.alt = 'Аватар ' + getPersonName(person);
    setBotAvatarImage(statsProfileAvatar, fallbackAvatar(getPersonName(person) || 'AdminRatingBot'));
    const badgeName = document.getElementById('stats-profile-badge-name');
    if (badgeName) { badgeName.textContent = ''; badgeName.hidden = true; }
    statsProfileBadge.classList.remove('rarity-rainbow', 'rarity-gold', 'rarity-silver', 'rarity-white', 'rarity-turquoise');
    statsProfileBadge.hidden = !person.active_badge;
    if (person.active_badge) {
      statsProfileBadge.alt = person.badge_name || 'Активный бейдж';
      const rarity = getBadgeRarityClass(person.active_badge);
      if (rarity) statsProfileBadge.classList.add(rarity);
      setBadgeImage(statsProfileBadge, person.active_badge);
    } else {
      statsProfileBadge.removeAttribute('src');
    }
    const closeButton = statsProfileModal.querySelector('[data-stats-profile-close]');
    if (closeButton) closeButton.focus();
  }

  async function loadOwnerQuestBotProfilePage() {
    if (!ownerProfilePage || !telegramUser || ownerProfileLoading) return;
    ownerProfileLoading = true;
    const statusNode = document.getElementById('owner-page-status');
    if (statusNode && !ownerProfileLoaded) statusNode.textContent = 'Загружаем данные профиля…';
    const setValue = (id, value) => {
      const node = document.getElementById(id);
      if (node) node.textContent = String(value == null ? '—' : value);
    };

    // Render identity from Telegram immediately; server fields then enrich it.
    const telegramUsername = String(telegramUser.username || '');
    const telegramName = [telegramUser.first_name, telegramUser.last_name].filter(Boolean).join(' ').trim() ||
      (telegramUsername ? '@' + telegramUsername : 'Пользователь Telegram');
    setValue('owner-page-name', telegramName);
    setValue('owner-page-username', telegramUsername ? '@' + telegramUsername : 'Ник не указан');
    setValue('owner-page-id', telegramUser.id || '—');
    setValue('owner-page-role', String(telegramUser.id) === '8318167529' ? 'Владелец' : 'Участник');

    const avatar = document.getElementById('owner-page-avatar');
    const headerAvatar = document.getElementById('profile-avatar');
    if (avatar) {
      avatar.src = headerAvatar && headerAvatar.src ? headerAvatar.src : fallbackAvatar(telegramName);
      avatar.alt = 'Аватар ' + telegramName;
      avatar.onerror = () => { avatar.onerror = null; avatar.src = fallbackAvatar(telegramName); };
    }

    const ownedCountFallback = currentData && Array.isArray(currentData.badges)
      ? currentData.badges.filter(item => item.owned).length
      : 0;
    setValue('owner-page-badges', ownedCountFallback.toLocaleString('ru-RU'));

    try {
      const profile = await apiRequest('/api/rekbot/miniapp/profile');
      const username = profile.username || telegramUsername;
      const displayName = [profile.first_name || telegramUser.first_name, telegramUser.last_name].filter(Boolean).join(' ').trim() ||
        (username ? '@' + username : 'Пользователь Telegram');
      setValue('owner-page-name', displayName);
      setValue('owner-page-username', username ? '@' + username : 'Ник не указан');
      setValue('owner-page-id', profile.user_id || telegramUser.id || '—');
      setValue('owner-page-points', Number(profile.points || 0).toLocaleString('ru-RU'));
      setValue('owner-page-completed', Number(profile.completed_quests || 0).toLocaleString('ru-RU'));
      setValue('owner-page-failed', Number(profile.failed_quests || 0).toLocaleString('ru-RU'));
      const badgeCount = Number.isFinite(Number(profile.badges_count))
        ? Number(profile.badges_count)
        : ownedCountFallback;
      setValue('owner-page-badges', badgeCount.toLocaleString('ru-RU'));
      setValue('owner-page-role', profile.role_label || profile.role || 'Владелец');

      if (avatar) {
        avatar.src = headerAvatar && headerAvatar.src ? headerAvatar.src : fallbackAvatar(displayName);
        avatar.alt = 'Аватар ' + displayName;
      }

      const activeRow = document.getElementById('owner-page-active-badge');
      const activeArt = document.getElementById('owner-page-active-art-img');
      const activeName = document.getElementById('owner-page-active-name');
      const activeBadgeCode = profile.active_badge || '';
      const activeBadge = activeBadgeCode && currentData
        ? currentData.badges.find(item => item.code === activeBadgeCode)
        : null;
      if (activeBadgeCode && activeRow && activeArt && activeName) {
        activeRow.hidden = false;
        activeName.textContent = profile.badge_name || (activeBadge && activeBadge.name) || 'Активное достижение';
        activeArt.classList.remove('rarity-rainbow','rarity-gold','rarity-silver','rarity-white','rarity-turquoise');
        const rarity = getBadgeRarityClass(activeBadgeCode);
        if (rarity) activeArt.classList.add(rarity);
        setBadgeImage(activeArt, activeBadgeCode);
        activeArt.alt = '';
      } else if (activeRow) {
        activeRow.hidden = true;
      }
      if (statusNode) statusNode.textContent = profile.preview_only
        ? 'Служебный профиль владельца · просмотр без участия в рейтинге'
        : 'Текущая статистика';
      ownerProfileLoaded = true;
    } catch (error) {
      if (statusNode) statusNode.textContent = 'Статистика временно недоступна: ' + (error && error.message ? error.message : 'ошибка сервера');
      // Keep Telegram identity, ID, avatar and the count from the loaded collection visible.
      ownerProfileLoaded = false;
    } finally {
      ownerProfileLoading = false;
    }
  }

  async function openProfile(targetId, trigger, fallbackPerson) {
    if (String(targetId) === String(currentUserKey)) {
      switchView(currentView === 'profile' ? profileReturnView : 'profile');
      return;
    }
    if (!statsProfileModal || !statsProfileAvatar || !sessionToken) return;
    lastStatsAvatarTrigger = trigger || null;
    statsProfileModal.classList.remove('participant-preview');
    statsProfileModal.hidden = false;
    statsProfileRank.hidden = false;
    const details = document.getElementById('profile-details');
    if (details) details.hidden = false;
    if (profileUploadMessage) profileUploadMessage.hidden = false;
    if (botManagement) botManagement.hidden = true;
    statsProfileName.textContent = fallbackPerson ? getPersonName(fallbackPerson) : 'Загрузка профиля…';
    statsProfileRank.textContent = 'Загружаем статистику…';
    if (profileUploadMessage) profileUploadMessage.textContent = '';
    if (botAvatarEdit) botAvatarEdit.hidden = true;
    statsProfileAvatar.src = fallbackPerson && fallbackPerson.avatar_data_uri || fallbackAvatar(fallbackPerson && fallbackPerson.name);
    statsProfileBadge.hidden = true;
    const initialBadgeName = document.getElementById('stats-profile-badge-name');
    if (initialBadgeName) { initialBadgeName.textContent = ''; initialBadgeName.hidden = true; }
    ['record-best-points','record-best-invites','record-best-joins','record-today-points','record-today-invites','record-today-joins'].forEach(id => {
      const node = document.getElementById(id);
      if (node) node.textContent = '—';
    });
    const closeButton = statsProfileModal.querySelector('[data-stats-profile-close]');
    if (closeButton) closeButton.focus();
    try {
      const cacheKey = String(targetId);
      const cachedProfile = profileCache.get(cacheKey);
      const profile = cachedProfile && Date.now() - cachedProfile.savedAt < PROFILE_CACHE_TTL
        ? cachedProfile.data
        : await apiRequest('/api/rekbot/miniapp/profile', {
            method: 'POST',
            body: JSON.stringify({user_id: Number(targetId)})
          });
      profileCache.set(cacheKey, {data: profile, savedAt: Date.now()});
      openedProfile = profile;
      if (String(currentUserKey) === cacheKey && profile.avatar_data_uri) applyHeaderAvatar(profile.avatar_data_uri);
      statsProfileName.textContent = getPersonName(profile);
      statsProfileRank.textContent = profile.is_bot ? 'Профиль бота' : profile.is_self ? 'Твой профиль' : (fallbackPerson && fallbackPerson.rank ? 'Место в рейтинге: ' + fallbackPerson.rank : 'Администратор чата');
      statsProfileAvatar.alt = 'Аватар ' + getPersonName(profile);
      if (profile.is_bot) {
        setBotAvatarImage(statsProfileAvatar, profile.avatar_data_uri);
      } else {
        statsProfileAvatar.onerror = () => {
          statsProfileAvatar.onerror = null;
          statsProfileAvatar.src = fallbackAvatar(profile.name);
        };
        statsProfileAvatar.src = profile.avatar_data_uri || fallbackAvatar(profile.name);
      }
      const badgeNameNode = document.getElementById('stats-profile-badge-name');
      if (badgeNameNode) {
        badgeNameNode.textContent = profile.active_badge ? (profile.badge_name || 'Активный бейдж') : '';
        badgeNameNode.hidden = !profile.active_badge;
      }
      statsProfileBadge.hidden = !profile.active_badge;
      if (profile.active_badge) {
        statsProfileBadge.alt = profile.badge_name || 'Активный бейдж';
        statsProfileBadge.classList.remove('rarity-rainbow', 'rarity-gold', 'rarity-silver', 'rarity-white', 'rarity-turquoise');
        const rarity = getBadgeRarityClass(profile.active_badge);
        if (rarity) statsProfileBadge.classList.add(rarity);
        setBadgeImage(statsProfileBadge, profile.active_badge);
      } else {
        statsProfileBadge.removeAttribute('src');
      }
      const values = {
        'record-best-points': profile.records && profile.records.best_points,
        'record-best-invites': profile.records && profile.records.best_invites,
        'record-best-joins': profile.records && profile.records.best_joins,
        'record-today-points': profile.records && profile.records.today_points,
        'record-today-invites': profile.records && profile.records.today_invites,
        'record-today-joins': profile.records && profile.records.today_joins
      };
      Object.entries(values).forEach(([id, value]) => {
        const node = document.getElementById(id);
        if (node) node.textContent = Number(value || 0).toLocaleString('ru-RU');
      });
      if (botAvatarEdit) botAvatarEdit.hidden = !(profile.is_bot && currentUserKey === '8318167529');
    } catch (error) {
      console.error('Не удалось загрузить профиль Mini App:', error);
      statsProfileRank.textContent = error && error.message
        ? 'Не удалось загрузить профиль: ' + error.message
        : CONNECTION_ERROR_TEXT;
    }
  }

  if (statsProfileModal) {
    statsProfileModal.addEventListener('click', event => {
      if (event.target === statsProfileModal || event.target.closest('[data-stats-profile-close]')) closeStatsProfile();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !statsProfileModal.hidden) closeStatsProfile();
    });
  }

  const settingDefaults = {theme:'system', language:'ru', animations:true, snow:true, winterTheme:true};
  const translations = {
    ru:{settingsTitle:'Настройки',settingsSubtitle:'Настрой интерфейс под себя',appearance:'Внешний вид',seasonalAppearance:'Сезонное оформление',theme:'Тема оформления',darkTheme:'Тёмная',lightTheme:'Светлая',systemTheme:'Как в системе',language:'Язык',effects:'Эффекты',animations:'Анимации интерфейса',animationsHint:'Плавные переходы и движение элементов интерфейса.',snowEffect:'Падающий снег',snowHint:'Для снегопада нужны новогодняя тема и анимации интерфейса.',snowNeedBoth:'Чтобы включить снег, включите новогоднюю тему и анимации интерфейса.',snowNeedWinter:'Чтобы включить снег, сначала включите новогоднюю тему.',snowNeedAnimations:'Чтобы включить снег, сначала включите анимации интерфейса.',snowReady:'Все условия выполнены — снегопад можно включить.',winterTheme:'Новогодняя тема',winterThemeHint:'Зимняя ночная палитра, гирлянда и снежный декор.',resetSettings:'Сбросить настройки',collection:'Достижения',stats:'Статистика',participants:'Участники'},
    en:{settingsTitle:'Settings',settingsSubtitle:'Customize your interface',appearance:'Appearance',seasonalAppearance:'Seasonal appearance',theme:'Theme',darkTheme:'Dark',lightTheme:'Light',systemTheme:'System',language:'Language',effects:'Effects',animations:'Interface animations',animationsHint:'Smooth transitions and movement across the interface.',snowEffect:'Falling snow',snowHint:'Falling snow requires the holiday theme and interface animations.',snowNeedBoth:'To turn on snow, enable the holiday theme and interface animations.',snowNeedWinter:'To turn on snow, enable the holiday theme first.',snowNeedAnimations:'To turn on snow, enable interface animations first.',snowReady:'All requirements are met — you can turn on falling snow.',winterTheme:'Holiday theme',winterThemeHint:'Winter night colors, garland and snowy decoration.',resetSettings:'Reset settings',collection:'Achievements',stats:'Statistics',participants:'Participants'}
  };
  const englishText = {
    'Аватар':'Avatar','Аватар выбранного достижения':'Selected achievement badge','Профиль Telegram':'Telegram profile','Разделы Mini App':'Mini App sections',
    'Загрузка профиля…':'Loading profile…','Загрузка профиля':'Loading profile','Подключаем Telegram…':'Connecting to Telegram…',
    'Настройки':'Settings','Настрой интерфейс под себя':'Customize your interface',
    'Внешний вид':'Appearance','Тема оформления':'Theme','Тёмная':'Dark','Светлая':'Light','Как в системе':'System',
    'Язык':'Language','Эффекты':'Effects','Анимации интерфейса':'Interface animations','Падающий снег':'Falling snow','Новогодняя тема':'Holiday theme','Сбросить настройки':'Reset settings',
    'Достижения':'Achievements','Статистика':'Statistics','Участники':'Participants',
    'Основное':'General','Наследие':'Legacy','Админ':'Admin','Секретные':'Secret',
    'Подключение':'Loading','Получено':'Unlocked','Не получено':'Locked','АКТИВНО':'ACTIVE',
    'Описание достижения.':'Achievement description.','Как получить достижение.':'How to unlock this achievement.',
    'Управление артами':'Artwork management','Рейтинг участников':'Participant ranking','РЕЙТИНГ':'RANKING','ЧАТ':'CHAT',
    'Администраторы чата':'Chat administrators','Закрыть':'Close','Участник':'Participant','Твой профиль':'Your profile','Профиль бота':'Bot profile','Администратор чата':'Chat administrator','Загружаем статистику…':'Loading statistics…','Место в рейтинге':'Rank',
    'Отображаемое имя бота':'Bot display name','Имя бота':'Bot name','Сохранить имя':'Save name','Изменить аватар бота':'Change bot avatar',
    'Пригласил':'Invited','Зашло':'Joined','Баллы':'Points','Заходы':'Joins','Лучший рекорд':'Best record','🏆 Лучший рекорд':'🏆 Best record','Рекорд за день':'Daily record','📅 Рекорд за день':'📅 Daily record',
    'Пока нет участников рейтинга':'No ranking participants yet','Загружаем рейтинг…':'Loading ranking…',
    'Не удалось загрузить рейтинг. Попробуй открыть раздел ещё раз.':'Could not load the ranking. Try opening this section again.',
    'В чате пока не найдены администраторы':'No chat administrators found yet','Загружаем участников чата…':'Loading chat participants…',
    'Не удалось загрузить участников. Попробуй открыть раздел ещё раз.':'Could not load participants. Try opening this section again.',
    'АДМИН':'ADMIN','БОТ':'BOT','Открыть свой профиль':'Open your profile',
    'Имя должно содержать от 1 до 32 символов.':'The name must contain 1 to 32 characters.',
    'Сохраняем имя бота…':'Saving bot name…','Изменять имя может только владелец Mini App.':'Only the Mini App owner can change the name.',
    'Не удалось сохранить имя бота.':'Could not save the bot name.','Имя бота сохранено.':'Bot name saved.',
    'Ошибка сохранения имени.':'Error saving the name.','Нужен PNG или JPG размером до 4 МБ.':'PNG or JPG image up to 4 MB required.',
    'Загружаем общий аватар…':'Uploading shared avatar…','Не удалось прочитать изображение.':'Could not read the image.',
    'Не удалось сохранить аватар. Проверь доступ владельца и настройки загрузки.':'Could not save the avatar. Check owner access and upload settings.',
    'Аватар обновлён. Он появится у всех после обновления сайта.':'Avatar updated. It will appear for everyone after the site is refreshed.',
    'Ошибка загрузки аватара.':'Avatar upload error.','Пользователь':'User','Пользователь Telegram':'Telegram user',
    'Превышено время ожидания. Попробуйте ещё раз.':'Request timed out. Please try again.',
    'Не удалось загрузить достижения. Попробуй открыть Mini App ещё раз.':'Could not load achievements. Try opening the Mini App again.',
    'Нет подключения':'No connection','Не удалось загрузить достижения':'Could not load achievements',
    'Нет подключения':'No connection','Сохраняю…':'Saving…','Не удалось сохранить':'Could not save',
    'Синхронизация…':'Synchronizing…','В базе пока нет достижений для отображения.':'There are no achievements to display yet.',
    'Снять активный бейдж':'Unequip badge','Активировать бейдж':'Equip badge','Бейдж':'Badge',
    'Активный бейдж':'Active badge','Этот бейдж ещё не получен.':'You have not unlocked this badge yet.',
    'Пользователь не найден в базе AdminRatingBot.':'User not found in the AdminRatingBot database.',
    'Профиль этого пользователя недоступен.':'This user profile is unavailable.',
    'Сессия Mini App истекла или у аккаунта нет доступа. Закрой и заново открой Mini App из Telegram.':'The Mini App session expired or this account has no access. Close and reopen the Mini App from Telegram.',
    'Неизвестный запрос Mini App.':'Unknown Mini App request.','Некорректные данные запроса Mini App.':'Invalid Mini App request data.',
    'Render вернул некорректный ответ.':'Render returned an invalid response.',
    'Google Apps Script вернул некорректный ответ.':'Google Apps Script returned an invalid response.',
    'Ошибка API AdminRatingBot':'AdminRatingBot API error',
    'не определена':'unknown','SDK Telegram не загрузился на странице.':'Telegram SDK did not load on the page.',
    'SDK загружен, но объект WebApp отсутствует.':'SDK loaded, but the WebApp object is missing.',
    'Объект WebApp есть, но initData пустой.':'WebApp object exists, but initData is empty.',
    'Диагностика входа:':'Login diagnostics:','Платформа:':'Platform:','Версия:':'Version:',
    'Это поможет определить, что именно не передаёт Telegram.':'This will help identify what Telegram is not providing.',
    'Render не выдал токен входа. Проверь обновление rek26bot.py на Render.':'Render did not issue an authentication token. Check the rek26bot.py deployment on Render.',
    'Сервер вернул некорректный список достижений.':'The server returned an invalid achievement list.',
    'Достижение':'Achievement','Получено':'Unlocked','Не получено':'Locked',
    'Младший промоутер':'Junior Promoter','Люди!':'People!','Овердрайв':'Overdrive','Первый круг':'First Lap',
    'Пополнение':'Reinforcements','Стонкс':'Stonks','Инфекция':'Infection','Хорошая смена':'Good Shift',
    'Абсолютный рекорд':'Absolute Record','Выработка':'Productivity','Фабрика':'Factory','Не проходите мимо':'Don’t Walk Past',
    'Владелец':'Owner','Создатель':'Creator',
    'Получите 100 баллов.':'Earn 100 points.','Получите 200 баллов.':'Earn 200 points.','Получите 500 баллов.':'Earn 500 points.',
    'Получите 1000 баллов.':'Earn 1,000 points.','Приведи 10 человек.':'Invite 10 people.','Приведи 25 человек.':'Invite 25 people.',
    'Приведи 50 человек.':'Invite 50 people.','Приведи 100 человек.':'Invite 100 people.','Получи 50 баллов за сутки.':'Earn 50 points in one day.',
    'Получи 100 баллов за сутки.':'Earn 100 points in one day.','Приведи 5 человек за сутки.':'Invite 5 people in one day.',
    'Приведи 10 человек за сутки.':'Invite 10 people in one day.',
    'А когда зарплата?':'And where’s the paycheck?','Работать работать и ещё раз работать':'Work, work, and work some more',
    'Я не чувствую своих пальцев':'I can’t feel my fingers','Они приёмные':'They’re adopted',
    'Чем больше тем больше':'The more, the merrier','Хорошо что мне их считать не надо':'Good thing I don’t have to count them',
    'О боже, здесь столько...':'Oh my, there are so many…','Сегодня в ударе':'On fire today',
    'Превзошёл сам себя':'Outdid yourself','Старания не напрасны':'Hard work pays off',
    'Биологическое производство':'Biological production','Сколько их здесь?':'How many are there?',
    'Стань владельцом канала.':'Become the channel owner.','Что-то твой подвалыш с ботом разбунтовался...':'Looks like your little bot basement has started a rebellion…',
    'Ты сам себе его выдал 🤷‍♂️.':'You awarded it to yourself 🤷‍♂️.',
    'Если ты видишь это достижение — значит ты сам его и придумал.':'If you can see this achievement, you came up with it yourself.',
    'Получите первое место в Неделе рекрутинга 2026.':'Take first place in Recruitment Week 2026.'
  };
  const russianText = Object.fromEntries(Object.entries(englishText).map(([ru, en]) => [en, ru]));
  function translateText(value) {
    const source = String(value == null ? '' : value);
    const trimmed = source.trim();
    if (appSettings.language === 'en') {
      if (englishText[trimmed]) return source.replace(trimmed, englishText[trimmed]);
      let match = trimmed.match(/^(\d+) участников чата$/);
      if (match) return match[1] + (match[1] === '1' ? ' chat participant' : ' chat participants');
      match = trimmed.match(/^(\d+) участников$/);
      if (match) return match[1] + (match[1] === '1' ? ' participant' : ' participants');
      match = trimmed.match(/^(\d+) \/ (\d+) получено$/);
      if (match) return match[1] + ' / ' + match[2] + ' unlocked';
      match = trimmed.match(/^Место в рейтинге: (.+)$/);
      if (match) return 'Rank: ' + match[1];
    } else {
      if (russianText[trimmed]) return source.replace(trimmed, russianText[trimmed]);
      let match = trimmed.match(/^(\d+) chat participants?$/);
      if (match) return match[1] + ' участников чата';
      match = trimmed.match(/^(\d+) participants?$/);
      if (match) return match[1] + ' участников';
      match = trimmed.match(/^(\d+) \/ (\d+) unlocked$/);
      if (match) return match[1] + ' / ' + match[2] + ' получено';
      match = trimmed.match(/^Rank: (.+)$/);
      if (match) return 'Место в рейтинге: ' + match[1];
    }
    return source;
  }
  function translateVisibleDom() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(node => {
      const parent = node.parentElement;
      if (!parent || parent.closest('.stats-name, #bot-name-input')) return;
      const translated = translateText(node.nodeValue);
      if (translated !== node.nodeValue) node.nodeValue = translated;
    });
    document.querySelectorAll('[aria-label],[title],[placeholder],[alt]').forEach(node => {
      ['aria-label','title','placeholder','alt'].forEach(attr => {
        if (node.hasAttribute(attr)) {
          const value = node.getAttribute(attr);
          const translated = translateText(value);
          if (translated !== value) node.setAttribute(attr, translated);
        }
      });
    });
  }
  function readSettings(){try{return {...settingDefaults,...JSON.parse(localStorage.getItem('adminratingbot_settings')||'{}')}}catch(_){return {...settingDefaults}}}
  let appSettings = readSettings();
  // Snowfall cannot remain enabled when either prerequisite is off.
  if (!appSettings.animations || !appSettings.winterTheme) appSettings.snow = false;
  function applyTheme(){
    const theme=appSettings.winterTheme?'dark':(appSettings.theme==='system'?(window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):appSettings.theme);
    document.documentElement.dataset.theme=theme;
    document.documentElement.style.colorScheme=theme;
    document.documentElement.classList.toggle('no-animations',!appSettings.animations);
    document.documentElement.classList.toggle('no-snow',!(appSettings.snow&&appSettings.animations&&appSettings.winterTheme));
    document.documentElement.classList.toggle('winter-theme',!!appSettings.winterTheme);
    if(themeSelect)themeSelect.disabled=!!appSettings.winterTheme;
    if(snowToggle)snowToggle.disabled=false;
    updateSnowRequirementMessage();
  }
  if(window.matchMedia){
    const systemTheme=window.matchMedia('(prefers-color-scheme: light)');
    if(systemTheme.addEventListener)systemTheme.addEventListener('change',()=>{if(appSettings.theme==='system')applyTheme()});
    else if(systemTheme.addListener)systemTheme.addListener(()=>{if(appSettings.theme==='system')applyTheme()});
  }
  function applyLanguage(){
    const lang=translations[appSettings.language]?appSettings.language:'ru';
    document.documentElement.lang=lang;
    document.querySelectorAll('[data-i18n]').forEach(node=>{const key=node.dataset.i18n;if(translations[lang][key])node.textContent=translations[lang][key]});
    translateVisibleDom();
    if(settingsGear){settingsGear.setAttribute('aria-label',translations[lang].settingsTitle);settingsGear.title=translations[lang].settingsTitle}
  }
  function saveSettings(){try{localStorage.setItem('adminratingbot_settings',JSON.stringify(appSettings))}catch(_){}applyTheme();applyLanguage()}
  if(themeSelect)themeSelect.value=appSettings.theme;
  if(languageSelect)languageSelect.value=appSettings.language;
  if(animationsToggle)animationsToggle.checked=appSettings.animations;
  if(snowToggle)snowToggle.checked=appSettings.snow;
  if(winterThemeToggle)winterThemeToggle.checked=appSettings.winterTheme;
  applyTheme();applyLanguage();
  const languageObserver = new MutationObserver(() => {
    translateVisibleDom();
  });
  languageObserver.observe(document.body, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['aria-label','title','placeholder','alt']});
  if(themeSelect)themeSelect.addEventListener('change',()=>{appSettings.theme=themeSelect.value;saveSettings()});
  if(languageSelect)languageSelect.addEventListener('change',()=>{appSettings.language=languageSelect.value;saveSettings()});
  function getSnowRequirementMessage(){
    const t=translations[appSettings.language==='en'?'en':'ru'];
    if(!appSettings.winterTheme&&!appSettings.animations)return t.snowNeedBoth;
    if(!appSettings.winterTheme)return t.snowNeedWinter;
    if(!appSettings.animations)return t.snowNeedAnimations;
    return t.snowReady;
  }
  function updateSnowRequirementMessage(){
    const message=document.getElementById('snow-requirements-message');
    if(!message)return;
    const blocked=!appSettings.winterTheme||!appSettings.animations;
    message.textContent=blocked?getSnowRequirementMessage():'';
    message.classList.toggle('is-warning',blocked);
    message.hidden=!blocked;
  }
  if(animationsToggle)animationsToggle.addEventListener('change',()=>{appSettings.animations=animationsToggle.checked;if(!appSettings.animations){appSettings.snow=false;if(snowToggle)snowToggle.checked=false;}saveSettings()});
  if(snowToggle)snowToggle.addEventListener('change',()=>{
    if(snowToggle.checked&&(!appSettings.winterTheme||!appSettings.animations)){
      snowToggle.checked=false;
      appSettings.snow=false;
      saveSettings();
      const message=document.getElementById('snow-requirements-message');
      if(message){message.textContent=getSnowRequirementMessage();message.classList.add('is-warning');message.hidden=false;}
      return;
    }
    appSettings.snow=snowToggle.checked;saveSettings();
  });
  if(winterThemeToggle)winterThemeToggle.addEventListener('change',()=>{appSettings.winterTheme=winterThemeToggle.checked;if(!appSettings.winterTheme){appSettings.snow=false;if(snowToggle)snowToggle.checked=false;}saveSettings()});
  if(settingsReset)settingsReset.addEventListener('click',()=>{appSettings={...settingDefaults};if(themeSelect)themeSelect.value=appSettings.theme;if(languageSelect)languageSelect.value=appSettings.language;if(animationsToggle)animationsToggle.checked=appSettings.animations;if(snowToggle)snowToggle.checked=appSettings.snow;if(winterThemeToggle)winterThemeToggle.checked=appSettings.winterTheme;saveSettings()});
  function switchView(view) {
    const isOwner = Boolean(telegramUser && String(telegramUser.id) === '8318167529');
    if (view === 'quests' && (!ownerQuestsTab || ownerQuestsTab.hidden)) view = 'collection';
    
    if (view === 'profile' && currentView !== 'profile') profileReturnView = currentView;
    currentView = view;
    document.documentElement.dataset.activeView = view;
    const showCollection = view === 'collection';
    const showStats = view === 'stats';
    const showParticipants = view === 'participants';
    const showSettings = view === 'settings';
    const showQuests = view === 'quests';
    const showProfile = view === 'profile';
    if (collectionView) collectionView.hidden = !showCollection;
    if (statsView) statsView.hidden = !showStats;
    if (participantsView) participantsView.hidden = !showParticipants;
    if (settingsView) settingsView.hidden = !showSettings;
    if (settingsGear) {
      settingsGear.classList.toggle('is-open', showSettings);
      settingsGear.setAttribute('aria-expanded', showSettings ? 'true' : 'false');
    }
    if (questsView) questsView.hidden = !showQuests;
    if (ownerProfilePage) ownerProfilePage.hidden = !showProfile;
    const mainNav = document.querySelector('.view-switch');
    if (mainNav) mainNav.hidden = showProfile;
    navButtons.forEach(button => {
      const active = button.dataset.viewTarget === view;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    if (!appInitialized) return;
    if (showStats && !statsLoaded) loadStats();
    if (showParticipants && !participantsLoaded) loadParticipants();
    if (showQuests) loadQuestData();
    if (showProfile) loadOwnerQuestBotProfilePage();
  }
  if(settingsGear)settingsGear.addEventListener('click',()=>switchView(settingsView && !settingsView.hidden?'collection':'settings'));

  function renderStats(participants) {
    if (!statsList) return;
    statsList.replaceChildren();
    if (!participants.length) {
      statsSummary.textContent = 'Пока нет участников рейтинга';
      return;
    }
    statsSummary.textContent = participants.length + ' участников';
    participants.forEach(person => {
      const row = document.createElement('article');
      row.className = 'stats-row' + (Number(person.rank) === 1 ? ' stats-first-place' : '');

      const rank = document.createElement('span');
      rank.className = 'stats-rank';
      rank.textContent = String(person.rank);

      const avatarWrap = document.createElement('button');
      avatarWrap.type = 'button';
      avatarWrap.className = 'stats-avatar-trigger';
      avatarWrap.setAttribute('aria-label', 'Открыть аватар и активный бейдж участника ' + (person.name || ''));
      avatarWrap.addEventListener('click', () => openParticipantCard(person, avatarWrap));
      const avatar = document.createElement('img');
      avatar.className = 'stats-avatar';
      avatar.alt = 'Аватар ' + (person.name || 'участника');
      avatar.loading = 'lazy';
      avatar.decoding = 'async';
      const initial = Array.from(String(person.name || 'У')).find(char => /[\p{L}\p{N}]/u.test(char)) || 'У';
      const fallbackSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="#29263d"/><text x="32" y="42" text-anchor="middle" font-family="Arial,sans-serif" font-size="29" fill="#eee9ff">' + initial.replace(/[&<>"]/g, '') + '</text></svg>';
      avatar.src = person.avatar_data_uri || ('data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(fallbackSvg));
      avatar.onerror = () => {
        avatar.onerror = null;
        avatar.src = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(fallbackSvg);
      };
      avatarWrap.appendChild(avatar);

      if (person.active_badge) {
        const badge = document.createElement('img');
        badge.className = 'stats-avatar-badge ' + getBadgeRarityClass(person.active_badge);
        badge.alt = person.badge_name || 'Активный бейдж';
        badge.title = person.badge_name || 'Активный бейдж';
        badge.loading = 'lazy';
        setBadgeImage(badge, person.active_badge);
        avatarWrap.appendChild(badge);
      }

      const name = document.createElement('span');
      name.className = 'stats-name';
      name.textContent = getPersonName(person);

      const points = document.createElement('strong');
      points.className = 'stats-points';
      points.textContent = Number(person.points || 0).toLocaleString('ru-RU');

      row.append(rank, avatarWrap, name, points);
      statsList.appendChild(row);
    });
  }

  async function loadStats() {
    if (!statsList) return;
    statsList.replaceChildren();
    const loading = document.createElement('p');
    loading.className = 'stats-message';
    loading.textContent = 'Загружаем рейтинг…';
    statsList.appendChild(loading);
    try {
      const result = await apiRequest('/api/rekbot/miniapp/stats');
      renderStats(Array.isArray(result.participants) ? result.participants : []);
      statsLoaded = true;
    } catch (error) {
      statsList.replaceChildren();
      const notice = document.createElement('p');
      notice.className = 'stats-message';
      notice.textContent = error && error.message ? error.message : 'Не удалось загрузить рейтинг. Попробуй открыть раздел ещё раз.';
      statsList.appendChild(notice);
    }
  }


  function renderParticipants(participants) {
    if (!participantsList) return;
    participantsList.replaceChildren();
    if (!participants.length) {
      if (participantsSummary) participantsSummary.textContent = 'В чате пока не найдены администраторы';
      return;
    }
    if (participantsSummary) participantsSummary.textContent = participants.length + ' участников чата';
    // Keep human participants first and move bot accounts to the bottom.
    [...participants].sort((a, b) => Number(Boolean(a.is_bot)) - Number(Boolean(b.is_bot))).forEach(person => {
      const row = document.createElement('article');
      row.className = 'stats-row participant-row';
      const avatarWrap = document.createElement('button');
      avatarWrap.type = 'button';
      avatarWrap.className = 'stats-avatar-trigger';
      const personName = getPersonName(person);
      avatarWrap.setAttribute('aria-label', 'Открыть профиль ' + personName);
      const avatar = document.createElement('img');
      avatar.className = 'stats-avatar';
      avatar.alt = '';
      avatar.loading = 'lazy';
      avatar.decoding = 'async';
      const fallback = fallbackAvatar(personName);
      if (person.is_bot) {
        setBotAvatarImage(avatar, person.avatar_data_uri || fallback);
      } else {
        avatar.src = person.avatar_data_uri || fallback;
        avatar.onerror = () => { avatar.onerror = null; avatar.src = fallback; };
      }
      avatarWrap.appendChild(avatar);
      avatarWrap.addEventListener('click', () => openParticipantCard(person, avatarWrap));
      if (person.active_badge) {
        const badge = document.createElement('img');
        badge.className = 'stats-avatar-badge ' + getBadgeRarityClass(person.active_badge);
        badge.alt = person.badge_name || 'Активный бейдж';
        badge.title = person.badge_name || 'Активный бейдж';
        setBadgeImage(badge, person.active_badge);
        avatarWrap.appendChild(badge);
      }
      const name = document.createElement('span');
      name.className = 'stats-name';
      name.textContent = getPersonName(person);
      const label = document.createElement('span');
      label.className = 'participant-role';
      label.textContent = person.is_bot ? 'БОТ' : 'АДМИН';
      row.append(avatarWrap, name, label);
      participantsList.appendChild(row);
    });
  }

  async function loadParticipants() {
    if (!participantsList) return;
    participantsList.replaceChildren();
    const loading = document.createElement('p');
    loading.className = 'stats-message';
    loading.textContent = 'Загружаем участников чата…';
    participantsList.appendChild(loading);
    try {
      const result = await apiRequest('/api/rekbot/miniapp/participants');
      renderParticipants(Array.isArray(result.participants) ? result.participants : []);
      participantsLoaded = true;
    } catch (error) {
      participantsList.replaceChildren();
      const notice = document.createElement('p');
      notice.className = 'stats-message';
      notice.textContent = error && error.message ? error.message : 'Не удалось загрузить участников. Попробуй открыть раздел ещё раз.';
      participantsList.appendChild(notice);
    }
  }

  function escapeQuestText(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
      '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    }[ch]));
  }

  function renderQuestOffers(offers, diceLeft, animateIn = false) {
    const list = document.getElementById('quest-offer-list');
    const rerollButton = document.getElementById('quest-reroll-btn');
    if (!list) return;
    list.replaceChildren();
    selectedQuestOffer = null;
    if (!Array.isArray(offers) || !offers.length) {
      const empty = document.createElement('div');
      empty.className = 'quest-empty';
      empty.innerHTML = '<strong>Пока нет списка заданий</strong><span>Нажми «Получить квесты», чтобы открыть общий список заданий.</span>';
      list.appendChild(empty);
    } else {
      offers.forEach((offer, index) => {
        const card = document.createElement('article');
        card.className = 'quest-offer-card' + (offer.is_extra ? ' quest-offer-extra' : '') + (animateIn ? ' quest-offer-arriving' : '');
        if (animateIn) card.style.animationDelay = (index * 95) + 'ms';
        const head = document.createElement('div');
        head.className = 'quest-offer-head';
        const kind = document.createElement('span');
        kind.className = 'quest-offer-kind';
        kind.textContent = offer.is_extra ? '🔥 ЭКСТРА-КВЕСТ' : 'ОБЫЧНЫЙ КВЕСТ';
        const difficulty = document.createElement('span');
        difficulty.className = 'quest-offer-difficulty';
        difficulty.textContent = offer.difficulty || 'Сложность не указана';
        head.append(kind,difficulty);
        const title = document.createElement('h4');
        title.textContent = (index+1)+'. '+(offer.name || 'Задание');
        const description = document.createElement('p');
        description.className = 'quest-offer-description';
        description.textContent = offer.description || '';
        const stats = document.createElement('div');
        stats.className = 'quest-offer-stats';
        const chips = [
          ['🏆', Number(offer.points || 0)+' баллов'],
          ['⏱️', Number(offer.time_mins || 0)+' мин'],
          ['📸', Number(offer.required_proofs || 0)+' док.']
        ];
        if (Number(offer.bonus_points || 0)>0) chips.push(['✨','+'+Number(offer.bonus_points)+' бонус']);
        if (Number(offer.penalty || 0)!==0) chips.push(['⚠️',String(offer.penalty)+' штраф']);
        chips.forEach(([emoji,label])=>{
          const chip=document.createElement('span');chip.className='quest-offer-chip';chip.textContent=emoji+' '+label;stats.appendChild(chip);
        });
        if (questData && questData.can_accept) {
          card.tabIndex = 0;
          card.setAttribute('role', 'button');
          card.setAttribute('aria-pressed', 'false');
          const choose = () => {
            selectedQuestOffer = index;
            list.querySelectorAll('.quest-offer-card').forEach((node, nodeIndex) => {
              const active = nodeIndex === index;
              node.classList.toggle('is-selected', active);
              node.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
            const acceptButton = document.getElementById('quest-accept-btn');
            if (acceptButton) acceptButton.disabled = false;
          };
          card.addEventListener('click', choose);
          card.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              choose();
            }
          });
        }
        card.append(head,title,description,stats);
        list.appendChild(card);
      });
    }
    const count = Number(diceLeft == null ? 3 : diceLeft);
    if (rerollButton) {
      rerollButton.innerHTML = '<span class="quest-dice-icons" aria-hidden="true"><span>🎲</span></span><span>Кубик · '+count+'</span>';
      rerollButton.disabled = !questData || !questData.event || !questData.event.started || questData.event.finished || !questData.draft_id || count <= 0 || !offers || !offers.length;
    }
    const acceptButton = document.getElementById('quest-accept-btn');
    if (acceptButton) {
      acceptButton.hidden = !questData || !questData.can_accept;
      acceptButton.disabled = selectedQuestOffer === null || !questData || !questData.event || !questData.event.started || questData.event.finished;
    }
  }

  function renderQuestRows(containerId, rows, emptyTitle, emptyText, historyMode=false) {
    const container=document.getElementById(containerId);
    if(!container)return;
    container.replaceChildren();
    let items=Array.isArray(rows)?rows.slice():[];
    if(historyMode && questHistoryFilter!=='all') items=items.filter(item=>item.status===questHistoryFilter || (questHistoryFilter==='done'&&item.status==='done') || (questHistoryFilter==='failed'&&item.status==='failed'));
    if(!items.length){
      const empty=document.createElement('div');empty.className='quest-empty';
      empty.innerHTML='<strong>'+escapeQuestText(emptyTitle)+'</strong><span>'+escapeQuestText(emptyText)+'</span>';
      container.appendChild(empty);return;
    }
    items.forEach(item=>{
      const card=document.createElement('article');card.className='quest-active-card';
      const head=document.createElement('div');head.className='quest-active-head';
      const title=document.createElement('strong');title.textContent=item.name||'Задание';
      const status=document.createElement('span');status.className='quest-active-status status-'+String(item.status||'').replace(/[^a-z]/g,'');
      status.textContent=item.status==='done'?'Выполнено':item.status==='failed'?'Провалено':item.status==='pending'?'На проверке':'Активно';
      head.append(title,status);
      if(historyMode && questData && questData.access_mode === 'owner_preview'){
        const ownerLine=document.createElement('small');ownerLine.className='quest-active-owner';
        const participant=[item.first_name,item.username ? '@'+item.username : ''].filter(Boolean).join(' · ');
        ownerLine.textContent='Участник: '+(participant || ('ID '+Number(item.user_id||0)));
        card.append(head,ownerLine);
      }else{
        card.appendChild(head);
      }
      const desc=document.createElement('p');desc.textContent=item.description||'';
      const info=document.createElement('div');info.className='quest-offer-stats';
      const pts=document.createElement('span');pts.className='quest-offer-chip';pts.textContent='🏆 '+Number(item.awarded_points||item.base_points||item.points||0)+' баллов';
      const time=document.createElement('span');time.className='quest-offer-chip';
      if(item.status==='active'||item.status==='pending'){
        const mins=Math.max(0,Math.floor(Number(item.remaining_seconds||0)/60));
        time.textContent='⏳ Осталось '+mins+' мин';
      }else{
        time.textContent=item.end_time?'📅 '+new Date(Number(item.end_time)*1000).toLocaleString('ru-RU'):'История';
      }
      info.append(pts,time);
      if (item.type === 'extra_activity_chat' && Number(item.visit_required || 0) > 0) {
        const progress=document.createElement('span');progress.className='quest-offer-chip';
        progress.textContent='✍️ Участники чата: '+Number(item.visit_done||0)+'/'+Number(item.visit_required||0);info.appendChild(progress);
      } else {
        if (item.type === 'debuff') {
          const proofs=document.createElement('span');proofs.className='quest-offer-chip';
          proofs.textContent='📸 Док.: '+Number(item.proof_count||0);info.appendChild(proofs);
        } else if (Number(item.required_proofs||0) > 0) {
          const proofs=document.createElement('span');proofs.className='quest-offer-chip';
          proofs.textContent='📸 Док.: '+Number(item.proof_count||0)+'/'+Number(item.required_proofs||0);info.appendChild(proofs);
        }
        if (Number(item.visit_required||0) > 0) {
          const visits=document.createElement('span');visits.className='quest-offer-chip';
          visits.textContent='🔗 Заходы: '+Number(item.visit_done||0)+'/'+Number(item.visit_required||0);info.appendChild(visits);
        }
        if (String(item.type||'').includes('visit_chat')) {
          const chat=document.createElement('span');chat.className='quest-offer-chip';
          chat.textContent=(item.chat_action==='rules'?'✍️ Правила: ':'✍️ Сообщение: ')+((item.chat_action==='rules'?item.rules_written:item.chat_written)?'✅':'❌');info.appendChild(chat);
        }
      }
      card.append(desc,info);
      container.appendChild(card);
    });
  }

  function formatQuestCooldown(seconds) {
    const total = Math.max(0, Math.ceil(Number(seconds || 0)));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hours) return hours + ' ч ' + minutes + ' мин';
    if (minutes) return minutes + ' мин';
    return secs + ' сек';
  }

  function animateQuestCardsOut() {
    const list = document.getElementById('quest-offer-list');
    if (!list) return Promise.resolve();
    const cards = Array.from(list.querySelectorAll('.quest-offer-card'));
    if (!cards.length) return Promise.resolve();
    cards.forEach((card, index) => {
      card.style.animationDelay = (index * 55) + 'ms';
      card.classList.add('quest-offer-burning');
    });
    const totalDuration = 680 + Math.max(0, cards.length - 1) * 45;
    return new Promise(resolve => window.setTimeout(resolve, totalDuration));
  }

  function questStateSignature(data) {
    const pick = rows => (Array.isArray(rows) ? rows : []).map(item => [
      Number(item.id || 0),
      String(item.status || ''),
      Number(item.visit_done || 0),
      Number(item.proof_count || 0),
      Boolean(item.chat_written),
      Boolean(item.rules_written)
    ]);
    return JSON.stringify([pick(data && data.active_quests), pick(data && data.history)]);
  }

  async function pollQuestSync() {
    if (!appInitialized || currentView !== 'quests' || document.visibilityState === 'hidden') return;
    try {
      const snapshot = await apiRequest('/api/questbot/miniapp/v2/data');
      const signature = questStateSignature(snapshot);
      if (questSyncSignature && signature !== questSyncSignature) {
        loadQuestData(true);
      }
    } catch (_) {
      // Background sync is silent; normal screen actions and resume refresh can retry.
    }
  }

  function startQuestSyncPolling() {
    if (questSyncPollId !== null) window.clearInterval(questSyncPollId);
    questSyncPollId = window.setInterval(pollQuestSync, 30000);
  }

  async function loadQuestData(force=false) {
    if (questDataLoading) {
      if (force) questDataReloadRequested = true;
      return null;
    }
    questDataLoading=true;
    const status=document.getElementById('quest-preview-note');
    const list=document.getElementById('quest-current-list');
    if(status) status.textContent='Загружаем общие данные квестов…';
    try{
      questData=await apiRequest('/api/questbot/miniapp/v2/data');
      // If the participant has never used /quest, create the first offer draft automatically.
      const mayPrepareOffers = questData.access_mode === 'owner_preview' ||
        (questData.access_mode === 'participant' && Number(questData.cooldown_remaining || 0) <= 0);
      if (mayPrepareOffers && !questData.draft_id &&
          (!Array.isArray(questData.offers) || !questData.offers.length) &&
          questData.event && questData.event.started && !questData.event.finished) {
        try {
          const generated = await apiRequest('/api/questbot/miniapp/v2/offers/create', {method:'POST', body:'{}'});
          questData.draft_id = generated.draft_id;
          questData.offers = generated.offers;
          questData.dice_left = generated.dice_left;
          questData.can_accept = Boolean(generated.can_accept);
          questData.cooldown_remaining = Number(generated.cooldown_remaining || 0);
        } catch (offerError) {
          if (status) status.textContent = offerError.message || 'Не удалось подготовить предложения квестов.';
        }
      }
      questSyncSignature = questStateSignature(questData);
      renderQuestRows('quest-current-list',questData.active_quests,'Активных квестов пока нет',questData.access_mode === 'owner_preview' ? 'Здесь отображаются активные задания участников.' : 'Здесь отображаются твои активные задания.');
      renderQuestRows('quest-history-list',questData.history,'История пока пустая','Выполненные и проваленные квесты появятся здесь.',true);
      const takeCard = document.querySelector('.quest-take-card');
      if (takeCard) takeCard.hidden = !questData.can_take_offers;
      const takeTitle = document.querySelector('.quest-take-card h3');
      if (takeTitle) takeTitle.textContent = questData.can_accept ? 'Выбрать квест' : (questData.access_mode === 'owner_preview' ? 'Предпросмотр заданий' : 'Квесты временно недоступны');
      renderQuestOffers(questData.offers,questData.dice_left);
      const getButton=document.getElementById('quest-get-offers-btn');
      const eventInfo=questData.event||{};
      const canGet=Boolean(eventInfo.started&&!eventInfo.finished);
      if(getButton){
        getButton.disabled=!canGet;
        getButton.textContent=eventInfo.finished?'🏁 Сезон завершён':(!eventInfo.started?'⏳ До старта':(questData.access_mode==='owner_preview'?'🎲 Предпросмотр заданий':'🎲 Получить квесты'));
      }
      if(status) status.textContent=eventInfo.finished
        ? 'Сезон завершён. Новые квесты больше не выдаются.'
        : (!eventInfo.started
          ? 'Новые задания станут доступны после начала сезона.'
          : (Number(questData.cooldown_remaining || 0) > 0
            ? '⏳ До следующего квеста: ' + formatQuestCooldown(questData.cooldown_remaining) + '.'
            : (questData.access_mode === 'owner_preview' ? '' : 'Выбери задание из списка или обнови предложения кубиками.')));
      return questData;
    }catch(error){
      if(status) status.textContent='Не удалось загрузить квесты: '+(error&&error.message?error.message:'ошибка API');
      if(list){list.replaceChildren();const e=document.createElement('div');e.className='quest-empty';e.textContent='Нет соединения с сервером.';list.appendChild(e);}
      return null;
    }finally{
      questDataLoading=false;
      if (questDataReloadRequested) {
        questDataReloadRequested=false;
        loadQuestData(true);
      }
    }
  }

  async function createQuestOffers() {
    const button=document.getElementById('quest-get-offers-btn');
    const status=document.getElementById('quest-preview-note');
    if(button)button.disabled=true;
    if(status)status.textContent='Получаем общий список заданий…';
    try{
      const data=await apiRequest('/api/questbot/miniapp/v2/offers/create',{method:'POST',body:'{}'});
      if(!questData)questData={};
      questData.draft_id=data.draft_id;questData.offers=data.offers;questData.dice_left=data.dice_left;
      questData.can_accept=Boolean(data.can_accept);
      questData.cooldown_remaining=Number(data.cooldown_remaining || 0);
      renderQuestOffers(data.offers,data.dice_left);
      if(status)status.textContent=questData.cooldown_remaining>0
        ? '⏳ До следующего квеста: '+formatQuestCooldown(questData.cooldown_remaining)+'.'
        : '';
    }catch(error){if(status)status.textContent=error.message||'Не удалось получить задания.';}
    finally{if(button)button.disabled=false;}
  }

  async function rerollQuestOffers() {
    const button=document.getElementById('quest-reroll-btn');
    const status=document.getElementById('quest-preview-note');
    if(!questData||!questData.draft_id||!button||button.disabled)return;
    button.disabled=true;
    if(status)status.textContent='Старые карточки исчезают…';
    const burnPromise=animateQuestCardsOut();
    try{
      const data=await apiRequest('/api/questbot/miniapp/v2/offers/reroll',{
        method:'POST',body:JSON.stringify({draft_id:questData.draft_id})
      });
      await burnPromise;
      questData.offers=data.offers;questData.dice_left=data.dice_left;
      questData.can_accept=Boolean(data.can_accept);
      questData.cooldown_remaining=Number(data.cooldown_remaining || 0);
      selectedQuestOffer=null;
      renderQuestOffers(data.offers,data.dice_left,true);
      if(status)status.textContent=questData.cooldown_remaining>0
        ? '⏳ До следующего квеста: '+formatQuestCooldown(questData.cooldown_remaining)+'.'
        : 'Новые задания готовы. Осталось кубиков: '+data.dice_left+'.';
    }catch(error){
      await burnPromise;
      renderQuestOffers(questData.offers,questData.dice_left,true);
      if(status)status.textContent=error.message||'Не удалось перебросить задания.';
    }finally{
      button.disabled=false;
    }
  }

  async function acceptSelectedQuest() {
    const button = document.getElementById('quest-accept-btn');
    const status = document.getElementById('quest-preview-note');
    if (!questData || !questData.can_accept || !questData.draft_id ||
        selectedQuestOffer === null || !button || button.disabled) return;
    button.disabled = true;
    button.textContent = 'Принимаем…';
    if (status) status.textContent = 'Проверяем выбранное задание…';
    try {
      await apiRequest('/api/questbot/miniapp/v2/quests/accept', {
        method: 'POST',
        body: JSON.stringify({draft_id: questData.draft_id, offer_index: selectedQuestOffer})
      });
      selectedQuestOffer = null;
      if (status) status.textContent = '✅ Квест принят. Он появился в списке текущих заданий.';
      await loadQuestData(true);
    } catch (error) {
      if (status) status.textContent = error.message || 'Не удалось принять квест.';
      button.disabled = false;
    } finally {
      button.textContent = '✅ Принять выбранный квест';
      if (questData) renderQuestOffers(questData.offers, questData.dice_left);
    }
  }

  navButtons.forEach(button => button.addEventListener('click', () => switchView(button.dataset.viewTarget)));

  const getQuestOffersButton=document.getElementById('quest-get-offers-btn');
  if(getQuestOffersButton)getQuestOffersButton.addEventListener('click',createQuestOffers);
  const rerollQuestButton=document.getElementById('quest-reroll-btn');
  if(rerollQuestButton)rerollQuestButton.addEventListener('click',rerollQuestOffers);
  const acceptQuestButton=document.getElementById('quest-accept-btn');
  if(acceptQuestButton)acceptQuestButton.addEventListener('click',acceptSelectedQuest);

  // The player may complete a quest in the Telegram bot while this Mini App is in the background.
  // Refresh the shared server state as soon as the Mini App becomes visible/focused again.
  let lastQuestResumeRefresh = 0;
  function refreshQuestsOnResume() {
    if (!appInitialized || currentView !== 'quests' || document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (now - lastQuestResumeRefresh < 1200) return;
    lastQuestResumeRefresh = now;
    loadQuestData(true);
  }
  document.addEventListener('visibilitychange', refreshQuestsOnResume);
  window.addEventListener('pageshow', refreshQuestsOnResume);
  window.addEventListener('focus', refreshQuestsOnResume);
  document.querySelectorAll('[data-quest-history-filter]').forEach(button=>button.addEventListener('click',()=>{
    questHistoryFilter=button.dataset.questHistoryFilter;
    document.querySelectorAll('[data-quest-history-filter]').forEach(x=>x.classList.toggle('active',x===button));
    if(questData)renderQuestRows('quest-history-list',questData.history,'История пока пустая','Выполненные и проваленные квесты появятся здесь.',true);
  }));
  document.querySelectorAll('[data-quest-subview]').forEach(button => {
    button.addEventListener('click', () => {
      const view = button.dataset.questSubview;
      const showHistory = view === 'history';
      const currentPanel = document.getElementById('quest-current-panel');
      const historyPanel = document.getElementById('quest-history-panel');
      if (currentPanel) currentPanel.hidden = showHistory;
      if (historyPanel) historyPanel.hidden = !showHistory;
      // Refresh from the server whenever either quest subview is opened.
      loadQuestData(true);
      document.querySelectorAll('[data-quest-subview]').forEach(item => {
        const active = item === button;
        item.classList.toggle('active', active);
        item.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    });
  });

  let currentData = null;
  let selectedCode = null;
  let saving = false;
  let sessionToken = null;
  let telegramUser = null;
  let currentUserKey = 'guest';

  function getBadgeRarityClass(code) {
    const white = ['new_job','first_fail','black_mage','hate_you','third_fail','tenth_fail','extra_active','quality','not_on_my_watch'];
    const turquoise = ['im_hurrying','efficient','communicative','chaos'];
    const rainbow = ['hardcorer','close_call','loh'];
    if (white.includes(code)) return 'rarity-white';
    if (turquoise.includes(code)) return 'rarity-turquoise';
    if (rainbow.includes(code)) return 'rarity-rainbow';
    if (code === 'top_quest') return 'rarity-gold';
    if (['promoter_first_round','recruit_100','daily_invite_10','daily_points_100'].includes(code)) return 'rarity-rainbow';
    if (code === 'hult_crown') return 'rarity-gold';
    if (['owner','creator'].includes(code)) return 'rarity-silver';
    return '';
  }

  function setBadgeImage(img, code) {
    const encodedCode = encodeURIComponent(code);
    const parentFrame = img.closest('.badge-art-frame, .selected-art-wrap');
    const emojiFallback = parentFrame && parentFrame.querySelector('.badge-emoji-fallback');
    if (emojiFallback) emojiFallback.hidden = true;
    img.onload = () => { if (emojiFallback) emojiFallback.hidden = true; if (parentFrame) parentFrame.classList.remove('badge-art-fallback'); };
    const base = './assets/badges/uploads/' + encodedCode;
    const fallback = './assets/badges/' + encodedCode + '.svg';
    const frame = img.closest('.badge-art-frame');
    img.classList.remove('badge-art-fallback');
    img.style.display = '';
    if (frame) frame.classList.remove('badge-art-fallback');
    img.alt = img.dataset.originalAlt || img.alt;
    // Prefer shared JPEG, then PNG, then the original project SVG.
    img.onerror = () => {
      if (img.dataset.artFormat === 'jpg') {
        img.dataset.artFormat = 'png';
        img.src = base + '.png';
      } else if (img.dataset.artFormat === 'png') {
        img.dataset.artFormat = 'svg';
        img.src = fallback;
      } else {
        img.onerror = null;
        img.removeAttribute('src');
        img.dataset.artFailed = '1';
        img.alt = '';
        if (frame) {
          frame.classList.add('badge-art-fallback');
          img.style.display = 'none';
          if (emojiFallback) emojiFallback.hidden = false;
        } else {
          img.classList.add('badge-art-fallback');
        }
      }
    };
    img.dataset.artFormat = 'jpg';
    img.src = base + '.jpg';
  }


  const ownProfileAvatar = document.getElementById('profile-avatar');
  if (ownProfileAvatar) {
    ownProfileAvatar.setAttribute('role', 'button');
    ownProfileAvatar.setAttribute('tabindex', '0');
    ownProfileAvatar.setAttribute('aria-label', 'Открыть свой профиль');
    ownProfileAvatar.addEventListener('click', () => {
      if (!telegramUser || !telegramUser.id) return;
      switchView(currentView === 'profile' ? profileReturnView : 'profile');
    });
    ownProfileAvatar.addEventListener('keydown', event => {
      if ((event.key === 'Enter' || event.key === ' ') && telegramUser && telegramUser.id) {
        event.preventDefault();
        switchView(currentView === 'profile' ? profileReturnView : 'profile');
      }
    });
  }

  if (botNameSave && botNameInput) {
    botNameSave.addEventListener('click', async () => {
      const name = botNameInput.value.trim();
      if (!name || name.length > 32) {
        if (profileUploadMessage) {
          profileUploadMessage.hidden = false;
          profileUploadMessage.textContent = 'Имя должно содержать от 1 до 32 символов.';
        }
        return;
      }
      botNameSave.disabled = true;
      if (profileUploadMessage) {
        profileUploadMessage.hidden = false;
        profileUploadMessage.textContent = 'Сохраняем имя бота…';
      }
      try {
        const result = await callBridge('bot_name', {name});
        if (!result || result.status < 200 || result.status >= 300 || !result.data || result.data.ok !== true) {
          throw new Error(result && result.data && result.data.error === 'access_denied'
            ? 'Изменять имя может только владелец Mini App.'
            : 'Не удалось сохранить имя бота.');
        }
        statsProfileName.textContent = result.data.name;
        profileCache.clear();
        if (profileUploadMessage) profileUploadMessage.textContent = 'Имя бота сохранено.';
        participantsLoaded = false;
        await loadParticipants();
      } catch (error) {
        if (profileUploadMessage) profileUploadMessage.textContent = error.message || 'Ошибка сохранения имени.';
      } finally {
        botNameSave.disabled = false;
      }
    });
  }

  if (botAvatarEdit && botAvatarFile) {
    botAvatarEdit.addEventListener('click', () => botAvatarFile.click());
    botAvatarFile.addEventListener('change', async () => {
      const file = botAvatarFile.files && botAvatarFile.files[0];
      if (!file) return;
      if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 4 * 1024 * 1024) {
        if (profileUploadMessage) profileUploadMessage.textContent = 'Нужен PNG или JPG размером до 4 МБ.';
        botAvatarFile.value = '';
        return;
      }
      botAvatarEdit.disabled = true;
      if (profileUploadMessage) profileUploadMessage.textContent = 'Загружаем общий аватар…';
      try {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
          reader.readAsDataURL(file);
        });
        const contentBase64 = dataUrl.split(',')[1] || '';
        const result = await callBridge('upload_bot_avatar', {contentBase64});
        if (!result || result.status < 200 || result.status >= 300 || !result.data || result.data.ok !== true) {
          throw new Error('Не удалось сохранить аватар. Проверь доступ владельца и настройки загрузки.');
        }
        profileCache.clear();
        if (profileUploadMessage) profileUploadMessage.textContent = 'Аватар обновлён. Он появится у всех после обновления сайта.';
        if (openedProfile && openedProfile.is_bot) setBotAvatarImage(statsProfileAvatar, fallbackAvatar(openedProfile.name || 'AdminRatingBot'));
        if (participantsLoaded) {
          participantsLoaded = false;
          loadParticipants();
        }
      } catch (error) {
        if (profileUploadMessage) profileUploadMessage.textContent = error.message || 'Ошибка загрузки аватара.';
      } finally {
        botAvatarEdit.disabled = false;
        botAvatarFile.value = '';
      }
    });
  }

  function applyHeaderAvatar(dataUri) {
    const avatar = document.getElementById('profile-avatar');
    if (!avatar || typeof dataUri !== 'string' || !dataUri.startsWith('data:image/')) return;
    avatar.onerror = () => { avatar.onerror = null; avatar.src = avatar.dataset.fallback || fallbackAvatar('Пользователь'); };
    avatar.src = dataUri;
    try { if (dataUri.length < 900000) localStorage.setItem('adminratingbot_avatar_' + currentUserKey, dataUri); } catch (_) {}
  }

  function updateProfile(user) {
    telegramUser = user || null;
    const name = [user && user.first_name, user && user.last_name].filter(Boolean).join(' ') ||
      (user && user.username ? '@' + user.username : 'Пользователь Telegram');
    const nameNode = document.getElementById('profile-name');
    const avatar = document.getElementById('profile-avatar');
    const artManagerLink = document.getElementById('art-manager-link');
    if (artManagerLink) artManagerLink.hidden = !user || String(user.id) !== '8318167529';
    if (ownerQuestsTab) ownerQuestsTab.hidden = !user || String(user.id) !== '8318167529';
    if (nameNode) nameNode.textContent = name;
    if (avatar) {
      const initial = (Array.from(name.trim())[0] || '?').toUpperCase();
      const fallback = 'data:image/svg+xml,' + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="#252339"/><text x="32" y="42" text-anchor="middle" font-family="Arial,sans-serif" font-size="29" fill="#c9bfff">' +
        initial + '</text></svg>'
      );
      avatar.referrerPolicy = 'no-referrer';
      avatar.loading = 'eager';
      avatar.decoding = 'async';
      avatar.onerror = () => {
        avatar.onerror = null;
        avatar.src = fallback;
      };
      avatar.dataset.fallback = fallback;
      avatar.dataset.serverTried = '0';
      let cachedAvatar = '';
      try { cachedAvatar = localStorage.getItem('adminratingbot_avatar_' + String(user && user.id || 'guest')) || ''; } catch (_) {}
      avatar.src = cachedAvatar || (user && typeof user.photo_url === 'string' && /^https:\/\//i.test(user.photo_url)
        ? user.photo_url : fallback);
      avatar.onerror = () => {
        if (avatar.dataset.serverTried !== '1' && sessionToken) {
          avatar.dataset.serverTried = '1';
          loadServerAvatar().catch(() => { avatar.src = fallback; });
        } else {
          avatar.onerror = null;
          avatar.src = fallback;
        }
      };
    }
    currentUserKey = user && user.id ? String(user.id) : 'guest';
  }

  const CONNECTION_ERROR_TEXT = 'Превышено время ожидания. Попробуйте ещё раз.';

  function showError(error) {
    ui.categories.replaceChildren();
    const notice = document.createElement('div');
    notice.className = 'access-notice';
    notice.textContent = typeof error === 'string' ? error : (error && error.message ? error.message : 'Не удалось загрузить достижения. Попробуй открыть Mini App ещё раз.');
    ui.categories.appendChild(notice);
    ui.count.textContent = 'Нет подключения';
    ui.state.textContent = 'Нет подключения';
    ui.name.textContent = 'Не удалось загрузить достижения';
    ui.objective.textContent = CONNECTION_ERROR_TEXT;
    ui.lore.textContent = '';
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
        select: '/api/rekbot/miniapp/select',
        stats: '/api/rekbot/miniapp/stats',
        participants: '/api/rekbot/miniapp/participants',
        profile: '/api/rekbot/miniapp/profile',
        avatar: '/api/rekbot/miniapp/avatar',
        bot_name: '/api/rekbot/miniapp/bot-name',
        quest_data: '/api/questbot/miniapp/v2/data',
        quest_create: '/api/questbot/miniapp/v2/offers/create',
        quest_reroll: '/api/questbot/miniapp/v2/offers/reroll',
        quest_accept: '/api/questbot/miniapp/v2/quests/accept'
      })[action], {
        method: ['data', 'stats', 'participants', 'avatar', 'quest_data'].includes(action) ? 'GET' : 'POST',
        headers,
        body: ['data', 'stats', 'participants', 'avatar', 'quest_data'].includes(action) ? undefined : JSON.stringify(payload || {}),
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
        reject(new Error(CONNECTION_ERROR_TEXT));
      }, 90000);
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
    const action = path.endsWith('/v2/data') ? 'quest_data'
      : path.endsWith('/v2/offers/create') ? 'quest_create'
      : path.endsWith('/v2/offers/reroll') ? 'quest_reroll'
      : path.endsWith('/v2/quests/accept') ? 'quest_accept'
      : path.endsWith('/auth') ? 'auth'
      : path.endsWith('/data') ? 'data'
      : path.endsWith('/select') ? 'select'
      : path.endsWith('/stats') ? 'stats'
      : path.endsWith('/participants') ? 'participants'
      : path.endsWith('/profile') ? 'profile'
      : path.endsWith('/avatar') ? 'avatar'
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
        access_denied: 'Сессия Mini App истекла или у аккаунта нет доступа. Закрой и заново открой Mini App из Telegram.',
        quest_access_denied: 'Квесты доступны только участникам с подтверждённой ролью администратора чата.',
        quest_cooldown: 'Пока действует перерыв перед следующим квестом.',
        event_unavailable: 'Сейчас нельзя получить новые квесты.',
        event_not_started: 'Сезон квестов ещё не начался.',
        event_finished: 'Сезон завершён. Новые квесты больше не выдаются.',
        nightwatch_already_taken: 'Ты уже брал «Ночной дозор» на это ночное окно.',
        invite_link_failed: 'Не удалось создать персональную ссылку. Квест не запущен.',
        draft_not_found: 'Черновик заданий устарел. Получи новый набор.',
        invalid_offer: 'Выбранное задание больше недоступно. Обнови список.',
        no_dice: 'Кубики для переброса закончились.',
        badge_not_owned: 'Этот бейдж ещё не получен.',
        user_not_found: 'Пользователь не найден в базе AdminRatingBot.',
        profile_not_available: 'Профиль этого пользователя недоступен.'
      };
      const errorMessage = data.error === 'quest_cooldown' && Number(data.remaining || 0) > 0
        ? 'Подожди ещё ' + formatQuestCooldown(data.remaining) + ' до следующего квеста.'
        : (data.message || messages[data.error] || ('Ошибка API AdminRatingBot (' + response.status + ').'));
      throw new Error(errorMessage);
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
    updateProfile(tg.initDataUnsafe && tg.initDataUnsafe.user);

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

  function userPhotoAvailable(user) {
    return Boolean(user && typeof user.photo_url === 'string' && /^https:\/\//i.test(user.photo_url));
  }

  async function loadServerAvatar() {
    const avatar = document.getElementById('profile-avatar');
    if (!avatar || !sessionToken) return;
    const result = await apiRequest('/api/rekbot/miniapp/avatar');
    if (result.data_uri) applyHeaderAvatar(result.data_uri);
  }

  function normalizeData(data) {
    if (!data || data.ok !== true || !Array.isArray(data.badges)) {
      throw new Error('Сервер вернул некорректный список достижений.');
    }
    let sourceBadges = data.badges.slice();
    const isBotOwner = Boolean(telegramUser && String(telegramUser.id) === '8318167529');
    const cursesUpdateEnabled = Boolean(data.curses_update_enabled);
    const curseBadgeCodes = new Set(['black_mage','hate_you','not_on_my_watch']);
    if (isBotOwner) {
      const knownCodes = new Set(sourceBadges.map(item => String(item.code || '')));
      for (const meta of (window.QUESTBOT_BADGES_DATA || window.BADGES_DATA || [])) {
        if (!knownCodes.has(meta.code)) {
          sourceBadges.push({...meta, owned:false, active:false, locked:true});
        }
      }
    }
    sourceBadges = sourceBadges.filter(item =>
      isBotOwner || cursesUpdateEnabled || !curseBadgeCodes.has(String(item.code || '')));
    if (isBotOwner && !sourceBadges.some(item => item.code === 'owner')) {
      const ownerMeta = (window.QUESTBOT_BADGES_DATA || window.BADGES_DATA || []).find(item => item.code === 'owner');
      if (ownerMeta) sourceBadges.push({...ownerMeta, owned: true, active: false, locked: false, secret: false});
    }
    const badges = sourceBadges.map(item => ({
      code: String(item.code || ''),
      name: String(item.name || item.code || 'Достижение'),
      emoji: String(item.emoji || ''),
      objective: String(item.objective || ''),
      lore: String(item.lore || ''),
      group: String(item.group || 'Основное'),
      owned: Boolean(item.owned),
      active: Boolean(item.active),
      locked: Boolean(item.locked),
      isNew: false,
      is_past: Boolean(item.is_past),
      secret: Boolean(item.secret)
    })).filter(item => item.code);
    if (isBotOwner) {
      const ownerBadge = badges.find(item => item.code === 'owner');
      if (ownerBadge) {
        ownerBadge.owned = true;
        ownerBadge.locked = false;
        ownerBadge.secret = false;
      }
    }

    const ownedNow = badges.filter(item => item.owned).map(item => item.code);
    const snapshotKey = 'adminratingbot_owned_' + currentUserKey;
    let previousOwned = null;
    try {
      const saved = localStorage.getItem(snapshotKey);
      if (saved !== null) previousOwned = JSON.parse(saved);
    } catch (_) {}
    const seenKey = 'adminratingbot_seen_' + currentUserKey;
    let seen = [];
    try { seen = JSON.parse(localStorage.getItem(seenKey) || '[]'); } catch (_) {}
    if (Array.isArray(previousOwned)) {
      for (const badge of badges) badge.isNew = badge.owned && !previousOwned.includes(badge.code) && !seen.includes(badge.code);
    }
    try { localStorage.setItem(snapshotKey, JSON.stringify(ownedNow)); } catch (_) {}

    let categories = Array.isArray(data.categories) ? data.categories : null;
    if (!categories) {
      const grouped = new Map();
      for (const badge of badges) {
        if (!grouped.has(badge.group)) grouped.set(badge.group, []);
        grouped.get(badge.group).push(badge);
      }
      categories = Array.from(grouped, ([name, items]) => ({name, badges: items}));
    }
    const ownerBadge = isBotOwner ? badges.find(item => item.code === 'owner') : null;
    if (ownerBadge && !categories.some(category => category.badges.some(item => item.code === 'owner'))) {
      let adminCategory = categories.find(category => category.name === 'Админ');
      if (!adminCategory) {
        adminCategory = {name: 'Админ', badges: []};
        categories.push(adminCategory);
      }
      adminCategory.badges.push(ownerBadge);
    }

    const normalizedCategories = categories.map(category => ({
      name: String(category.name || 'Основное'),
      badges: Array.isArray(category.badges)
        ? category.badges.map(item => badges.find(b => b.code === item.code)).filter(Boolean)
        : []
    })).filter(category => category.badges.length);
    const categorized = new Set(normalizedCategories.flatMap(category => category.badges.map(badge => badge.code)));
    // Keep Mini App badge sections in the intended order, even when owner-only
    // Дополнительные достижения добавляют категорию «Испытания».
    const categoryOrder = ['Основное', 'Испытания', 'Наследие', 'Админ'];
    normalizedCategories.sort((a, b) => {
      const ai = categoryOrder.indexOf(a.name);
      const bi = categoryOrder.indexOf(b.name);
      const ar = ai === -1 ? categoryOrder.length : ai;
      const br = bi === -1 ? categoryOrder.length : bi;
      return ar - br;
    });

    for (const badge of badges) {
      if (categorized.has(badge.code)) continue;
      let category = normalizedCategories.find(item => item.name === badge.group);
      if (!category) {
        category = {name: badge.group, badges: []};
        normalizedCategories.push(category);
      }
      category.badges.push(badge);
      categorized.add(badge.code);
    }

    // Keep the secret "Лох" achievement permanently last inside "Основное",
    // regardless of the order returned by the backend.
    for (const category of normalizedCategories) {
      if (category.name === 'Основное') {
        category.badges.sort((a, b) => Number(a.code === 'loh') - Number(b.code === 'loh'));
      }
    }

    return {
      user_id: data.user_id,
      user_role: String(data.user_role || 'user'),
      active_badge: data.active_badge || null,
      curses_update_enabled: Boolean(data.curses_update_enabled),
      badges,
      categories: normalizedCategories
    };
  }

  function renderActiveProfileBadge() {
    const pinned = document.getElementById('profile-active-badge');
    const pin = document.getElementById('profile-pin');
    const activeBadge = currentData && currentData.badges.find(item => item.code === currentData.active_badge);
    if (!pinned || !pin) return;
    if (activeBadge) {
      // Keep rarity as a thin outline around the artwork, never as a filled disk.
      pin.classList.remove('rarity-rainbow', 'rarity-gold', 'rarity-silver', 'rarity-white', 'rarity-turquoise');
      const rarity = getBadgeRarityClass(activeBadge.code);
      if (rarity) pin.classList.add(rarity);
      if (pinned.dataset.badgeCode !== activeBadge.code) {
        setBadgeImage(pinned, activeBadge.code);
        pinned.dataset.badgeCode = activeBadge.code;
      }
      pinned.alt = activeBadge.name;
      // Reveal the badge only after its artwork has actually loaded.
      pin.hidden = true;
      const revealBadge = () => {
        if (currentData && currentData.active_badge === activeBadge.code &&
            pinned.dataset.badgeCode === activeBadge.code && pinned.naturalWidth > 0) {
          pinned.hidden = false;
          pin.hidden = false;
        }
      };
      pinned.onload = revealBadge;
      if (pinned.complete && pinned.naturalWidth > 0) revealBadge();
    } else {
      pinned.hidden = true;
      pin.hidden = true;
      pin.classList.remove('rarity-rainbow', 'rarity-gold', 'rarity-silver', 'rarity-white', 'rarity-turquoise');
    }
  }

  function setSelectedBadge(code) {
    const badge = currentData.badges.find(item => item.code === code);
    if (!badge) return;
    selectedCode = code;
    ui.selectedCard.hidden = false;

    setBadgeImage(ui.art, badge.code);
    ui.art.alt = 'Бейдж: ' + badge.name;
    const selectedEmoji = document.getElementById('selected-art-emoji');
    if (selectedEmoji) selectedEmoji.textContent = badge.emoji || '✦';
    if (ui.artWrap) {
      ui.artWrap.classList.remove('rarity-rainbow', 'rarity-gold', 'rarity-silver', 'rarity-white', 'rarity-turquoise');
      const rarity = getBadgeRarityClass(badge.code);
      if (rarity) ui.artWrap.classList.add(rarity);
    }
    ui.group.textContent = badge.group;
    ui.state.textContent = badge.owned ? 'Получено' : 'Не получено';
    ui.name.textContent = badge.name;
    ui.objective.textContent = badge.objective;
    ui.lore.textContent = badge.lore;
    ui.activeMark.hidden = currentData.active_badge !== badge.code;

    ui.action.hidden = !badge.owned;
    ui.action.disabled = saving;
    ui.action.textContent = currentData.active_badge === badge.code
      ? 'Снять активный бейдж'
      : 'Активировать бейдж';
    renderActiveProfileBadge();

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
    const rarity = getBadgeRarityClass(badge.code);
    if (rarity) tile.classList.add(rarity);
    tile.dataset.code = badge.code;
    tile.title = badge.name;
    tile.setAttribute('aria-label', badge.name + (badge.owned ? ', получено' : ', не получено'));
    tile.setAttribute('aria-pressed', 'false');

    const frame = document.createElement('span');
    frame.className = 'badge-art-frame';
    const art = document.createElement('img');
    setBadgeImage(art, badge.code);
    art.alt = '';
    art.loading = 'eager';
    art.decoding = 'async';
    frame.appendChild(art);
    const emojiFallback = document.createElement('span');
    emojiFallback.className = 'badge-emoji-fallback';
    emojiFallback.textContent = badge.emoji || '✦';
    emojiFallback.hidden = true;
    frame.appendChild(emojiFallback);
    tile.appendChild(frame);

    const seenKey = 'adminratingbot_seen_' + currentUserKey;
    let seen = [];
    try { seen = JSON.parse(localStorage.getItem(seenKey) || '[]'); } catch (_) {}
    if (badge.owned && badge.isNew && !seen.includes(badge.code)) {
      const dot = document.createElement('span');
      dot.className = 'earned-dot';
      dot.setAttribute('aria-hidden', 'true');
      tile.appendChild(dot);
    }

    const tooltip = document.createElement('span');
    tooltip.className = 'tile-tooltip';
    tooltip.textContent = badge.name;
    tile.appendChild(tooltip);

    tile.addEventListener('click', () => {
      if (badge.owned) {
        const key = 'adminratingbot_seen_' + currentUserKey;
        let seen = [];
        try { seen = JSON.parse(localStorage.getItem(key) || '[]'); } catch (_) {}
        if (!seen.includes(badge.code)) {
          seen.push(badge.code);
          try { localStorage.setItem(key, JSON.stringify(seen)); } catch (_) {}
          const dot = tile.querySelector('.earned-dot');
          if (dot) dot.remove();
        }
      }
      setSelectedBadge(badge.code);
    });
    return tile;
  }

  function render() {
    ui.categories.classList.remove('is-loading');
    ui.categories.replaceChildren();

    const badges = currentData.badges;
    const isBotOwner = Boolean(telegramUser && String(telegramUser.id) === '8318167529');
    const countable = badges.filter(badge => !badge.is_past && !badge.secret &&
      (!new Set(['black_mage','hate_you','not_on_my_watch']).has(badge.code) || Boolean(currentData.curses_update_enabled)));
    const earnedCount = countable.filter(badge => badge.owned).length;
    const overallPercent = countable.length ? Math.round(earnedCount / countable.length * 100) : 0;
    ui.count.textContent = `${earnedCount} из ${countable.length} · ${overallPercent}%`;

    for (const category of currentData.categories) {
      const groupBadges = category.badges.filter(badge =>
        (!badge.is_past || badge.owned) && (!badge.secret || badge.owned || isBotOwner) &&
        (isBotOwner || Boolean(currentData.curses_update_enabled) || !['black_mage','hate_you','not_on_my_watch'].includes(badge.code))
      );
      if (!groupBadges.length) continue;

      // Секретная и административная категории скрыты,
      // пока пользователь не получил хотя бы один бейдж из группы.
      if (!isBotOwner && (category.name === 'Секретные' || category.name === 'Админ') &&
          !groupBadges.some(badge => badge.owned)) continue;

      const section = document.createElement('section');
      section.className = 'category';

      const head = document.createElement('div');
      head.className = 'category-head';

      const title = document.createElement('h3');
      title.textContent = category.name;

      const line = document.createElement('div');
      line.className = 'category-line';

      head.append(title, line);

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

    // При входе не выбираем достижение автоматически: подробности появятся
    // только после нажатия пользователя на конкретный бейдж.
    selectedCode = null;
    ui.selectedCard.hidden = true;
    renderActiveProfileBadge();
  }

  async function loadData() {
    const response = await apiRequest('/api/rekbot/miniapp/data');
    currentData = normalizeData(response);
    if (ownerQuestsTab) {
      const isServiceOwner = Boolean(telegramUser && String(telegramUser.id) === '8318167529');
      const role = String(currentData.user_role || '').trim().toLowerCase();
      ownerQuestsTab.hidden = !(isServiceOwner || role === 'owner' || role === 'bot_owner' || role === 'chat_admin');
      try {
        localStorage.setItem('quest_tab_role_' + currentUserKey, role);
      } catch (_) {}

    }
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

  function renderLoadingList() {
    const isOwner = Boolean(telegramUser && String(telegramUser.id) === '8318167529');
    const source = isOwner && Array.isArray(window.QUESTBOT_BADGES_DATA)
      ? window.QUESTBOT_BADGES_DATA
      : (Array.isArray(window.BADGES_DATA) ? window.BADGES_DATA : []);
    const hiddenCurseCodes = new Set(['black_mage','hate_you','not_on_my_watch']);
    const available = source.filter(item => isOwner || (!item.is_past && !hiddenCurseCodes.has(item.code) && (!item.secret || item.code === 'owner')));
    const grouped = new Map();
    for (const item of available) {
      const group = item.group || 'Основное';
      if (!grouped.has(group)) grouped.set(group, []);
      grouped.get(group).push({
        code: item.code, name: item.name, emoji: '', objective: item.objective, lore: item.lore,
        group, owned: false, active: false, locked: true, is_past: false, secret: false
      });
    }
    currentData = {
      active_badge: null,
      badges: Array.from(grouped.values()).flat(),
      categories: Array.from(grouped, ([name, badges]) => ({name, badges}))
    };
    render();
    ui.count.textContent = 'Синхронизация…';
    ui.categories.classList.add('is-loading');
    const nameNode = document.getElementById('profile-name');
    if (nameNode) nameNode.textContent = 'Подключаем Telegram…';
  }

  async function start() {
    renderLoadingList();
    try {
      await authenticate();
      await loadData();
      // Load the Telegram avatar after the initial badge request so both
      // requests do not compete for the single Apps Script bridge iframe.
      await loadServerAvatar().catch(() => {});
      appInitialized = true;
      startQuestSyncPolling();
      if (currentView === 'stats' && !statsLoaded) loadStats();
      if (currentView === 'participants' && !participantsLoaded) loadParticipants();
      if (currentView === 'quests') loadQuestData();
      
    } catch (error) {
      ui.categories.classList.remove('is-loading');
      showError(error);
    }
  }

  start();
})();

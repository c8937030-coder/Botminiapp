(() => {
  'use strict';
  const OWNER_ID = '8318167529';
  const BRIDGE_URL = 'https://script.google.com/macros/s/AKfycbzB49gjuDxYRxAEWN5XQNxSI-4abCMOjBoLkbSxuFtDz0UZxDh0VNeBCeQj95xU5FWp/exec';
  const tg = window.Telegram && window.Telegram.WebApp;
  const tgUser = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
  if (!tg || !tg.initData || !tgUser || String(tgUser.id) !== OWNER_ID) {
    document.body.innerHTML = '<main style="min-height:100vh;display:grid;place-items:center;padding:24px;background:#0b0d17;color:white;font:15px system-ui;text-align:center"><div><h2>Доступ закрыт</h2><p style="color:#9ba4bd">Новая версия доступна только владельцу QuestBot.</p></div></main>';
    return;
  }
  if (tg.ready) tg.ready();
  if (tg.expand) tg.expand();

  const $ = id => document.getElementById(id);
  const state = {token:'', data:null, badges:null, preview:null, filter:'all', busy:false, selected:null};
  const pending = new Map();
  let seq = 0, toastTimer = null;

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function showToast(message) {
    $('qb-toast').textContent = message;
    $('qb-toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('qb-toast').classList.remove('show'), 2600);
  }
  function showError(message) {
    const box = document.createElement('div');
    box.className = 'qb-error';
    box.textContent = message;
    document.querySelector('.qb-shell').replaceChildren(box);
  }

  const frame = document.createElement('iframe');
  frame.name = 'questbot_v2_bridge';
  frame.title = 'QuestBot secure API bridge';
  frame.setAttribute('aria-hidden','true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-20px;bottom:-20px;border:0;opacity:0;pointer-events:none;';
  document.body.appendChild(frame);

  window.addEventListener('message', event => {
    const trusted = event.origin === 'https://script.google.com' ||
      event.origin === 'https://script.googleusercontent.com' ||
      event.origin.endsWith('.googleusercontent.com');
    if (!trusted) return;
    const message = event.data || {};
    if (message.type !== 'rekbot-api-response' || typeof message.id !== 'string') return;
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    waiter.resolve(message.result);
  });

  function bridge(action, payload) {
    const id = 'qv2_' + (++seq) + '_' + Date.now();
    const promise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { pending.delete(id); reject(new Error('Сервер долго не отвечает.')); }, 45000);
      pending.set(id, {resolve: result => { clearTimeout(timeout); resolve(result); }});
    });
    const form = document.createElement('form');
    form.method = 'POST'; form.action = BRIDGE_URL; form.target = frame.name;
    form.acceptCharset = 'UTF-8'; form.style.display = 'none';
    const fields = {id, action, payload:JSON.stringify(payload || {}), token:state.token || ''};
    Object.entries(fields).forEach(([name,value]) => {
      const input = document.createElement('input'); input.type = 'hidden';
      input.name = name; input.value = value; form.appendChild(input);
    });
    document.body.appendChild(form); form.submit(); form.remove();
    return promise;
  }

  async function api(action, payload) {
    const envelope = await bridge(action, payload || {});
    if (!envelope || envelope.status < 200 || envelope.status >= 300 || !envelope.data || envelope.data.ok !== true) {
      const code = envelope && envelope.data && envelope.data.error;
      const messages = {
        access_denied:'Сервер не подтвердил доступ владельца.',
        upstream_unavailable:'QuestBot сейчас не отвечает.',
        no_rerolls_left:'Кубики закончились.',
        badge_not_owned:'Это достижение ещё не получено.'
      };
      throw new Error(messages[code] || ('Ошибка Mini App: ' + (code || 'неизвестная ошибка')));
    }
    return envelope.data;
  }

  function nameOf(user) {
    return [user && user.first_name,user && user.last_name].filter(Boolean).join(' ').trim() ||
      (user && user.username ? '@' + user.username : 'Пользователь Telegram');
  }
  function formatDate(ts) {
    if (!ts) return '—';
    return new Date(Number(ts)*1000).toLocaleString('ru-RU',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
  }
  function duration(seconds) {
    const n = Math.max(0,Math.floor(Number(seconds||0))), h=Math.floor(n/3600), m=Math.floor((n%3600)/60);
    return h ? (m ? h+' ч '+m+' мин' : h+' ч') : m+' мин';
  }
  function statusInfo(status) {
    return status==='done' ? ['Выполнен','done'] : status==='failed' ? ['Провален','failed'] :
      status==='pending' ? ['На проверке','pending'] : ['Активен',''];
  }
  function setScreen(name) {
    document.querySelectorAll('.qb-screen').forEach(el => el.hidden = el.id !== 'screen-'+name);
    document.querySelectorAll('.qb-nav-btn').forEach(el => {
      const active = el.dataset.screen === name;
      el.classList.toggle('active',active); el.setAttribute('aria-pressed',String(active));
    });
    if (name==='history') renderHistory();
    if (name==='badges') renderBadges();
    if (name==='profile') renderProfile();
  }

  function renderActive() {
    const list = $('active-quests'); list.replaceChildren();
    const quests = state.data.current_quests || [];
    if (!quests.length) {
      list.innerHTML = '<div class="qb-empty"><strong>Пока нет активных квестов</strong>Здесь появятся задания, которые ты примешь в сезоне.</div>';
      return;
    }
    quests.forEach(q => {
      const st=statusInfo(q.status), card=document.createElement('article');
      card.className='qb-card';
      const progress=q.type==='extra_activity_chat' ? 'Участники чата: '+q.visit_done+'/'+q.visit_required : 'Доказательства: '+q.proof_count+'/'+q.required_proofs;
      card.innerHTML='<div class="qb-card-top"><span class="qb-chip '+st[1]+'">'+st[0]+'</span><span class="qb-chip">'+escapeHtml(q.difficulty)+'</span></div>'+
        '<h3>'+escapeHtml(q.name)+'</h3><p>'+escapeHtml(q.description)+'</p><div class="qb-card-meta"><span>🏆 '+q.points+' баллов</span><span>📊 '+escapeHtml(progress)+'</span>'+
        (q.status==='active' ? '<span>⏳ '+escapeHtml(duration(q.remaining_seconds))+'</span>' : '')+'</div>';
      list.appendChild(card);
    });
  }

  function renderHistory() {
    const list=$('history-list'); list.replaceChildren();
    const entries=(state.data.history || []).filter(q => state.filter==='all' || q.status===state.filter);
    if (!entries.length) {
      list.innerHTML='<div class="qb-empty"><strong>История пока пуста</strong>Завершённые и проваленные квесты появятся здесь.</div>'; return;
    }
    entries.forEach(q => {
      const st=statusInfo(q.status), card=document.createElement('article'); card.className='qb-card';
      card.innerHTML='<div class="qb-card-top"><span class="qb-chip '+st[1]+'">'+st[0]+'</span><span class="qb-card-meta">'+escapeHtml(formatDate(q.end_time||q.start_time))+'</span></div>'+
        '<h3>'+escapeHtml(q.name)+'</h3><p>'+escapeHtml(q.description)+'</p><div class="qb-card-meta"><span>🏆 '+(q.awarded_points||q.points||0)+' баллов</span>'+
        (q.penalty<0 ? '<span>⚠️ Штраф '+q.penalty+'</span>' : '')+'</div>';
      list.appendChild(card);
    });
  }

  async function startChoosing() {
    if (state.busy) return;
    state.busy=true; $('get-quests-btn').disabled=true;
    try {
      state.preview=await api('quest_preview',{});
      renderOptions(); $('quest-options-wrap').hidden=false;
      $('quest-options-wrap').scrollIntoView({behavior:'smooth',block:'start'});
    } catch(e) { showToast(e.message||'Не удалось получить задания.'); }
    finally { state.busy=false; $('get-quests-btn').disabled=false; }
  }

  function renderOptions() {
    const list=$('quest-options'); list.replaceChildren();
    if (!state.preview || !Array.isArray(state.preview.quests)) return;
    $('rerolls-left').textContent=String(state.preview.rerolls_left);
    $('reroll-btn').disabled=Number(state.preview.rerolls_left)<=0;
    state.preview.quests.forEach((q,i) => {
      const card=document.createElement('article'); card.className='qb-card qb-option'; card.tabIndex=0; card.setAttribute('role','button');
      card.innerHTML='<div class="qb-card-top"><span class="qb-chip '+(q.is_extra?'extra':'')+'">'+(q.is_extra?'🔥 Экстра-квест':escapeHtml(q.difficulty))+'</span><span class="qb-chip">№ '+(i+1)+'</span></div>'+
        '<h3>'+escapeHtml(q.name)+'</h3><p>'+escapeHtml(q.description)+'</p><div class="qb-card-meta"><span>🏆 '+q.points+' баллов</span>'+
        (q.time_mins?'<span>⏱ '+q.time_mins+' мин</span>':'')+(q.penalty<0?'<span>⚠️ Штраф '+q.penalty+'</span>':'')+'</div>';
      card.addEventListener('click',()=>openQuest(q));
      card.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openQuest(q);}});
      list.appendChild(card);
    });
  }

  async function reroll() {
    if (!state.preview || state.busy) return;
    if (Number(state.preview.rerolls_left)<=0) return showToast('Кубики закончились.');
    state.busy=true; $('reroll-btn').disabled=true;
    try {
      const extras=state.preview.quests.filter(q=>q.is_extra).map(q=>({name:q.name,type:q.type}));
      state.preview=await api('quest_reroll',{extras,rerolls_left:Number(state.preview.rerolls_left)});
      renderOptions(); showToast('Обычные задания обновлены. Экстра-квест сохранён.');
    } catch(e) { showToast(e.message||'Не удалось перебросить кубики.'); }
    finally { state.busy=false; $('reroll-btn').disabled=Number(state.preview&&state.preview.rerolls_left||0)<=0; }
  }

  function openQuest(q) {
    state.selected=q;
    $('modal-quest-type').textContent=q.is_extra?'🔥 ЭКСТРА-КВЕСТ':'ВЫПАВШЕЕ ЗАДАНИЕ';
    $('modal-quest-name').textContent=q.name;
    $('modal-quest-description').textContent=q.description;
    const chips=['<span class="qb-chip">🏆 '+q.points+' баллов</span>','<span class="qb-chip">'+escapeHtml(q.difficulty)+'</span>'];
    if(q.time_mins) chips.push('<span class="qb-chip">⏱ '+q.time_mins+' мин</span>');
    if(q.penalty<0) chips.push('<span class="qb-chip failed">Штраф '+q.penalty+'</span>');
    $('modal-quest-stats').innerHTML=chips.join('');
    $('modal-accept-btn').disabled=true;
    $('modal-accept-hint').textContent='Предпросмотр владельца: служебный аккаунт не участвует в сезоне. Квест не будет записан в рейтинг.';
    $('quest-modal').hidden=false;
  }
  function closeQuest() { $('quest-modal').hidden=true; state.selected=null; }

  function renderBadges() {
    const categories=state.badges.categories||[], all=state.badges.badges||[];
    $('badges-count').textContent=all.filter(b=>b.owned).length+' / '+all.length+' получено';
    const root=$('badges-categories'); root.replaceChildren();
    categories.forEach(cat=>{
      const entries=(cat.badges||[]).filter(b=>!b.is_past);
      if(!entries.length)return;
      const group=document.createElement('section'); group.className='qb-badge-group';
      const title=document.createElement('h3'); title.textContent=cat.name; group.appendChild(title);
      const grid=document.createElement('div'); grid.className='qb-badge-grid';
      entries.forEach(b=>{
        const tile=document.createElement('button'); tile.type='button';
        tile.className='qb-badge-tile'+(b.owned?'':' locked')+(b.active?' active':'');
        const image=document.createElement('img'); image.src='./assets/badges/'+encodeURIComponent(b.code)+'.svg'; image.alt='';
        image.onerror=()=>{image.hidden=true;};
        const name=document.createElement('strong'); name.textContent=b.name;
        const label=document.createElement('span'); label.textContent=b.active?'Активно':(b.owned?'Получено':'Не получено');
        tile.append(image,name,label); tile.addEventListener('click',()=>badgeDetails(b)); grid.appendChild(tile);
      });
      group.appendChild(grid); root.appendChild(group);
    });
    if(!root.children.length) root.innerHTML='<div class="qb-empty"><strong>Нет доступных достижений</strong>Список обновится после подключения QuestBot.</div>';
  }

  function badgeDetails(b) {
    const panel=$('badge-detail'); panel.hidden=false; panel.replaceChildren();
    const heading=document.createElement('h3'); heading.textContent=(b.emoji||'')+' '+b.name;
    const lore=document.createElement('p'); lore.textContent=b.lore||'';
    const goal=document.createElement('p'); goal.textContent=b.objective||'';
    const status=document.createElement('p'); status.textContent=b.owned?(b.active?'Достижение сейчас надето.':'Достижение получено.'):'Достижение пока не получено.';
    panel.append(heading,lore,goal,status);
    if(b.owned){
      const button=document.createElement('button'); button.type='button'; button.className='qb-primary-btn';
      button.textContent=b.active?'Снять достижение':'Надеть достижение';
      button.addEventListener('click',async()=>{
        button.disabled=true;
        try{
          await api('select',{badge_code:b.active?null:b.code});
          state.badges=await api('data',{});
          renderBadges();
          const updated=(state.badges.badges||[]).find(x=>x.code===b.code)||b;
          badgeDetails(updated);
          showToast(b.active?'Достижение снято.':'Достижение установлено.');
        }catch(e){showToast(e.message||'Не удалось сохранить достижение.');button.disabled=false;}
      });
      panel.appendChild(button);
    }
    panel.scrollIntoView({behavior:'smooth',block:'nearest'});
  }

  function renderProfile() {
    const p=state.data.profile||{}, name=nameOf(tgUser), username=tgUser.username?'@'+tgUser.username:'Ник не указан';
    const active=(state.badges.badges||[]).find(b=>b.code===p.active_badge);
    const stats=[['Баллы',p.points||0],['Выполнено',p.completed_quests||0],['Провалено',p.failed_quests||0],['Достижения',p.badges_count||0]];
    $('profile-card').innerHTML='<div class="qb-profile-identity"><div class="qb-profile-avatar">'+escapeHtml((name[0]||'?').toUpperCase())+'</div><div><h3>'+escapeHtml(name)+'</h3><p>'+escapeHtml(username)+'</p><p>ID: '+OWNER_ID+'</p></div></div>'+
      '<div class="qb-profile-stats">'+stats.map(x=>'<div class="qb-stat"><span>'+x[0]+'</span><strong>'+Number(x[1]).toLocaleString('ru-RU')+'</strong></div>').join('')+'</div>'+
      '<div class="qb-profile-extra"><div class="qb-profile-row"><span>Роль</span><strong>'+escapeHtml(p.role_label||'Владелец')+'</strong></div>'+
      '<div class="qb-profile-row"><span>Активное достижение</span><strong>'+escapeHtml(active?(active.emoji||'')+' '+active.name:'Не выбрано')+'</strong></div>'+
      '<div class="qb-profile-row"><span>Подарки</span><strong>'+Number(p.gifts||0).toLocaleString('ru-RU')+'</strong></div></div>';
  }

  async function start() {
    document.querySelectorAll('.qb-nav-btn').forEach(b=>b.disabled=true);
    try {
      const auth=await bridge('auth',{initData:tg.initData});
      if(!auth||auth.status!==200||!auth.data||auth.data.ok!==true||!auth.data.token)throw new Error('Сервер не подтвердил вход владельца. Обнови API QuestBot и Apps Script.');
      state.token=auth.data.token;
      state.data=await api('quest_data',{});
      state.badges=await api('data',{});
      const name=nameOf(tgUser);
      $('head-name').textContent=name;
      $('head-username').textContent=tgUser.username?'@'+tgUser.username:'ID: '+OWNER_ID;
      $('head-avatar').textContent=(name[0]||'?').toUpperCase();
      $('event-status').textContent=state.data.event&&state.data.event.finished?'Сезон завершён':(state.data.event&&state.data.event.started?'Сезон идёт':'До старта сезона');
      $('preview-note').hidden=!state.data.preview_only;
      renderActive(); renderHistory(); renderBadges(); renderProfile();
    }catch(e){showError((e&&e.message)||'Не удалось открыть Mini App.');}
    finally{document.querySelectorAll('.qb-nav-btn').forEach(b=>b.disabled=false);}
  }

  document.querySelectorAll('.qb-nav-btn').forEach(b=>b.addEventListener('click',()=>setScreen(b.dataset.screen)));
  document.querySelectorAll('[data-history-filter]').forEach(b=>b.addEventListener('click',()=>{
    state.filter=b.dataset.historyFilter;
    document.querySelectorAll('[data-history-filter]').forEach(x=>x.classList.toggle('active',x===b));
    renderHistory();
  }));
  $('get-quests-btn').addEventListener('click',startChoosing);
  $('reroll-btn').addEventListener('click',reroll);
  document.querySelectorAll('[data-modal-close]').forEach(el=>el.addEventListener('click',closeQuest));
  $('modal-accept-btn').addEventListener('click',()=>showToast('Это только предпросмотр: настоящий квест не создан.'));
  start();
})();
(function () {
  'use strict';

  const api = window.damasLauncher;
  const $ = function (id) { return document.getElementById(id); };

  let state = null;
  let authMode = 'login';
  let busy = false;
  let toastTimer = null;
  let refreshing = false;

  const els = {
    btnMin: $('btnMin'), btnMax: $('btnMax'), btnClose: $('btnClose'),
    serverPill: $('serverPill'), serverLabel: $('serverLabel'), serverInfo: $('serverInfo'),
    newsList: $('newsList'),
    authCard: $('authCard'), accountCard: $('accountCard'),
    authTabs: document.querySelectorAll('.auth-tab'),
    authTitle: $('authTitle'), authSubtitle: $('authSubtitle'),
    authForm: $('authForm'), authNick: $('authNick'), authPass: $('authPass'),
    authMsg: $('authMsg'), authSubmit: $('authSubmit'), passToggle: $('passToggle'),
    accAvatar: $('accAvatar'), accNick: $('accNick'), accMeta: $('accMeta'), accStatus: $('accStatus'),
    accDetail: $('accDetail'), btnLogout: $('btnLogout'), btnPlay: $('btnPlay'), playSub: $('playSub'),
    updateTitle: $('updateTitle'), updateVersion: $('updateVersion'), updateMsg: $('updateMsg'),
    updateDot: $('updateDot'), updateProgress: $('updateProgress'), updateBar: $('updateBar'),
    btnCheckUpdates: $('btnCheckUpdates'), btnInstallUpdate: $('btnInstallUpdate'),
    appVersion: $('appVersion'), btnDataFolder: $('btnDataFolder'), btnChooseDataFolder: $('btnChooseDataFolder'),
    toast: $('toast'), busyOverlay: $('busyOverlay'), busyText: $('busyText')
  };

  if (!api) {
    document.body.innerHTML = '<p style="padding:40px;color:#fff">Falha ao carregar o launcher.</p>';
    return;
  }

  // ------------------------------------------------------------ utilidades
  function showToast(text, kind) {
    if (!text) return;
    if (toastTimer) clearTimeout(toastTimer);
    els.toast.textContent = text;
    els.toast.className = 'toast' + (kind ? ' ' + kind : '');
    els.toast.hidden = false;
    toastTimer = setTimeout(function () { els.toast.hidden = true; }, 3600);
  }

  function setBusy(on, text) {
    busy = !!on;
    if (text) els.busyText.textContent = text;
    els.busyOverlay.hidden = !on;
    updateAuthControls();
  }

  function setAuthMessage(text, kind) {
    if (!text) { els.authMsg.hidden = true; els.authMsg.textContent = ''; return; }
    els.authMsg.textContent = text;
    els.authMsg.className = 'form-msg ' + (kind || 'error');
    els.authMsg.hidden = false;
  }

  function clearFieldErrors() {
    els.authNick.classList.remove('invalid');
    els.authPass.classList.remove('invalid');
  }

  function shortenPath(fullPath) {
    const parts = String(fullPath || '').split(/[\\/]+/).filter(Boolean);
    if (parts.length <= 2) return fullPath;
    return '…\\' + parts.slice(-2).join('\\');
  }

  // ------------------------------------------------------------ estado
  function applyState(next) {
    if (!next || typeof next !== 'object') return;
    state = next;
    const version = state.version || '2.0.0';
    els.appVersion.textContent = version;
    els.updateVersion.textContent = version;

    // servidor
    els.serverPill.classList.toggle('offline', !state.online);
    els.serverLabel.textContent = state.online
      ? (state.remoteServer ? 'Servidor online' : 'Servidor local online')
      : 'Servidor offline';
    if (state.remoteServer) {
      els.serverInfo.textContent = state.online ? 'Conectado a ' + state.apiBase.replace(/^https?:\/\//, '') : 'Sem conexão com o servidor';
      els.serverInfo.title = state.apiBase || '';
    } else {
      const accountsDir = state.paths && state.paths.accountsDir ? state.paths.accountsDir : '';
      els.serverInfo.textContent = state.online
        ? ('Contas em ' + (accountsDir ? shortenPath(accountsDir) : 'pasta local'))
        : 'Sem conexão com o servidor';
      els.serverInfo.title = accountsDir || '';
    }

    renderNews(state.news || []);
    renderAccount(state.account);
    renderUpdate(state.update || { status: 'idle', message: 'Verifique se há uma nova versão disponível.' });
  }

  function renderNews(items) {
    els.newsList.textContent = '';
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'news-item';
      const p = document.createElement('p');
      p.textContent = 'Nenhuma novidade por aqui.';
      empty.appendChild(p);
      els.newsList.appendChild(empty);
      return;
    }
    items.forEach(function (item) {
      const card = document.createElement('article');
      card.className = 'news-item';
      const meta = document.createElement('div');
      meta.className = 'news-meta';
      const tag = document.createElement('span');
      tag.className = 'news-tag';
      tag.textContent = item.tag || 'Novidade';
      const date = document.createElement('span');
      date.className = 'news-date';
      date.textContent = item.date || '';
      meta.appendChild(tag); meta.appendChild(date);
      const h3 = document.createElement('h3');
      h3.textContent = item.title || '';
      const p = document.createElement('p');
      p.textContent = item.text || '';
      card.appendChild(meta); card.appendChild(h3); card.appendChild(p);
      els.newsList.appendChild(card);
    });
  }

  function renderAccount(account) {
    const logged = !!(account && account.nickname);
    els.authCard.hidden = logged;
    els.accountCard.hidden = !logged;
    if (!logged) return;
    const nick = account.nickname;
    els.accAvatar.textContent = nick.charAt(0).toUpperCase();
    els.accNick.textContent = nick;
    const online = account.online !== false && state && state.online;
    els.accStatus.textContent = online ? 'Online' : 'Offline';
    els.accMeta.textContent = account.rating != null ? 'ELO ' + account.rating : 'Conta conectada';
    els.playSub.textContent = online ? 'Entrar no Damas Brasil' : 'Tentar abrir o jogo';
    els.accDetail.textContent = '';
    const chips = [];
    if (account.profile) {
      chips.push({ text: account.profile.games + ' partida' + (account.profile.games === 1 ? '' : 's') });
      chips.push({ text: account.profile.wins + ' vitória' + (account.profile.wins === 1 ? '' : 's') });
      if (account.profile.peakRating != null) chips.push({ text: 'Pico ' + account.profile.peakRating });
    }
    if (!online) chips.push({ text: 'Sem conexão agora' });
    chips.forEach(function (c) {
      const span = document.createElement('span');
      span.className = 'acc-chip' + (c.good ? ' good' : '');
      span.textContent = c.text;
      els.accDetail.appendChild(span);
    });
    updateAuthControls();
  }

  function renderUpdate(up) {
    const status = up.status || 'idle';
    els.updateMsg.textContent = up.message || 'Verifique se há uma nova versão disponível.';
    els.updateDot.className = 'update-dot';
    els.updateProgress.hidden = true;
    els.btnInstallUpdate.hidden = true;
    els.btnCheckUpdates.disabled = false;
    els.btnCheckUpdates.textContent = 'Verificar atualizações';
    if (status === 'checking') {
      els.updateDot.classList.add('warn');
      els.btnCheckUpdates.disabled = true;
      els.btnCheckUpdates.textContent = 'Verificando…';
    } else if (status === 'available' || status === 'downloading') {
      els.updateDot.classList.add('warn');
      els.btnCheckUpdates.disabled = true;
      els.updateProgress.hidden = false;
      const pct = Math.max(0, Math.min(100, Number(up.percent) || 0));
      els.updateBar.style.width = pct + '%';
    } else if (status === 'downloaded') {
      els.updateDot.classList.add('ok');
      els.updateProgress.hidden = false;
      els.updateBar.style.width = '100%';
      els.btnInstallUpdate.hidden = false;
      els.btnCheckUpdates.hidden = true;
    } else if (status === 'not-available' || status === 'dev') {
      els.updateDot.classList.add('ok');
    } else if (status === 'error') {
      els.updateDot.classList.add('err');
    }
    if (status !== 'downloaded') els.btnCheckUpdates.hidden = false;
  }

  function updateAuthControls() {
    if (!els.authSubmit) return;
    els.authSubmit.disabled = busy;
  }

  async function refreshState() {
    if (refreshing) return;
    refreshing = true;
    try {
      const next = await api.getState();
      applyState(next);
    } catch (e) { /* mantém estado atual */ }
    refreshing = false;
  }

  // ------------------------------------------------------------ abas de acesso
  function setAuthMode(mode) {
    authMode = mode === 'register' ? 'register' : 'login';
    els.authTabs.forEach(function (tab) {
      const active = tab.dataset.authTab === authMode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    els.authTitle.textContent = authMode === 'login' ? 'Bem-vindo de volta' : 'Crie sua conta';
    els.authSubtitle.textContent = authMode === 'login'
      ? 'Entre com seu apelido e senha para jogar online.'
      : 'Escolha um apelido único e uma senha. Leva menos de 10 segundos.';
    els.authSubmit.textContent = authMode === 'login' ? 'Entrar' : 'Criar conta e entrar';
    els.authNick.placeholder = authMode === 'login' ? 'Seu apelido' : '3 a 16 caracteres (letras, números, _ ou -)';
    els.authPass.placeholder = authMode === 'login' ? 'Sua senha' : 'Crie uma senha (mínimo 4 caracteres)';
    els.authPass.setAttribute('autocomplete', authMode === 'login' ? 'current-password' : 'new-password');
    setAuthMessage('');
    clearFieldErrors();
  }

  // ------------------------------------------------------------ ações
  async function submitAuth(ev) {
    if (ev) ev.preventDefault();
    if (busy) return;
    clearFieldErrors();
    setAuthMessage('');
    const nickname = els.authNick.value.trim();
    const password = els.authPass.value;
    if (!nickname) { els.authNick.classList.add('invalid'); els.authNick.focus(); setAuthMessage('Digite seu apelido.'); return; }
    if (!password) { els.authPass.classList.add('invalid'); els.authPass.focus(); setAuthMessage('Digite sua senha.'); return; }
    if (authMode === 'register') {
      if (nickname.length < 3 || nickname.length > 16 || !/^[\p{L}\p{N}_-]+$/u.test(nickname)) {
        els.authNick.classList.add('invalid'); els.authNick.focus();
        setAuthMessage('Apelido inválido: use de 3 a 16 caracteres entre letras, números, _ ou -, sem espaços.');
        return;
      }
      if (password.length < 4 || password.length > 72) {
        els.authPass.classList.add('invalid'); els.authPass.focus();
        setAuthMessage('A senha precisa ter de 4 a 72 caracteres.');
        return;
      }
    }
    setBusy(true, authMode === 'login' ? 'Entrando…' : 'Criando sua conta…');
    try {
      const res = authMode === 'login' ? await api.login(nickname, password) : await api.register(nickname, password);
      if (res && res.ok) {
        els.authPass.value = '';
        clearFieldErrors();
        setAuthMessage('');
        if (res.state) applyState(res.state);
        else await refreshState();
        showToast((authMode === 'login' ? 'Bem-vindo(a), ' : 'Conta criada! Bem-vindo(a), ') + (res.account ? res.account.nickname : nickname) + '!', 'success');
      } else {
        const code = res && res.code;
        if (code === 'apelido-em-uso') els.authNick.classList.add('invalid');
        if (code === 'credenciais-invalidas') { els.authPass.classList.add('invalid'); els.authNick.classList.add('invalid'); }
        if (code === 'senha-invalida') els.authPass.classList.add('invalid');
        if (code === 'apelido-invalido') els.authNick.classList.add('invalid');
        setAuthMessage((res && res.message) || 'Não foi possível concluir. Tente novamente.');
        if (res && res.state) applyState(res.state);
      }
    } catch (e) {
      setAuthMessage('Erro inesperado ao falar com o servidor. Tente novamente.');
    }
    setBusy(false);
  }

  async function doLogout() {
    if (busy) return;
    setBusy(true, 'Saindo…');
    try {
      const res = await api.logout();
      setAuthMode('login');
      if (res && res.state) applyState(res.state);
      else await refreshState();
      showToast('Você saiu da conta.', 'success');
    } catch (e) { showToast('Não foi possível sair agora.', 'error'); }
    setBusy(false);
  }

  async function doPlay() {
    if (busy) return;
    setBusy(true, 'Preparando o tabuleiro…');
    try {
      const res = await api.play();
      if (!res || !res.ok) {
        showToast((res && res.message) || 'Não foi possível abrir o jogo.', 'error');
        await refreshState();
        setBusy(false);
      }
      // Se abriu, a janela do launcher é escondida pelo processo principal.
    } catch (e) {
      showToast('Não foi possível abrir o jogo agora.', 'error');
      setBusy(false);
    }
  }

  async function checkUpdates() {
    try {
      const res = await api.checkUpdates();
      if (res) renderUpdate(res);
    } catch (e) { showToast('Não foi possível verificar atualizações.', 'error'); }
  }

  async function installUpdate() {
    try { await api.installUpdate(); } catch (e) { showToast('Não foi possível instalar a atualização.', 'error'); }
  }

  // ------------------------------------------------------------ eventos
  els.btnMin.addEventListener('click', function () { api.minimize(); });
  els.btnMax.addEventListener('click', function () { api.toggleMaximize(); });
  els.btnClose.addEventListener('click', function () { api.close(); });

  els.authTabs.forEach(function (tab) {
    tab.addEventListener('click', function () { setAuthMode(tab.dataset.authTab); });
  });

  els.authForm.addEventListener('submit', submitAuth);
  els.btnLogout.addEventListener('click', doLogout);
  els.btnPlay.addEventListener('click', doPlay);
  els.btnCheckUpdates.addEventListener('click', checkUpdates);
  els.btnInstallUpdate.addEventListener('click', installUpdate);
  els.btnDataFolder.addEventListener('click', function () { api.openDataFolder(); });
  els.btnChooseDataFolder.addEventListener('click', async function () {
    try {
      const res = await api.chooseDataFolder();
      if (!res || res.canceled) return;
      if (res.state) applyState(res.state);
      else await refreshState();
      showToast(res.message || (res.ok ? 'Pasta das contas atualizada.' : 'Não foi possível trocar a pasta.'), res.ok ? 'success' : 'error');
    } catch (e) {
      showToast('Não foi possível escolher a pasta das contas.', 'error');
    }
  });

  els.passToggle.addEventListener('click', function () {
    const show = els.authPass.type === 'password';
    els.authPass.type = show ? 'text' : 'password';
    els.passToggle.title = show ? 'Ocultar senha' : 'Mostrar senha';
    els.passToggle.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
  });

  [els.authNick, els.authPass].forEach(function (input) {
    input.addEventListener('input', function () {
      input.classList.remove('invalid');
      if (!els.authMsg.hidden) setAuthMessage('');
    });
  });

  api.onUpdate(function (up) { if (up) renderUpdate(up); });
  api.onState(function (next) { applyState(next); });
  api.onWindowState(function () { /* estado maximizado é tratado pelo sistema */ });

  window.addEventListener('focus', function () { refreshState(); });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && els.toast && !els.toast.hidden) els.toast.hidden = true;
  });

  // ------------------------------------------------------------ início
  setAuthMode('login');
  refreshState().then(function () {
    // se o usuário já estava logado, não precisa mostrar a tela de login
    if (state && state.account) renderAccount(state.account);
  });
})();

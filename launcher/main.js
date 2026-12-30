/*
 * Damas Brasil Launcher — processo principal do Electron.
 * - Janela própria do launcher (login, novidades, botão Jogar, atualizações)
 * - Janela do jogo como app nativo (sem moldura, controles próprios) usando a
 *   interface empacotada; servidor remoto opcional só para contas/clube/online
 * - Servidor local embutido (offline / aparelho único) ou servidor remoto configurado
 * - Login por apelido + senha (apelido único, sem diferenciar maiúsculas/minúsculas)
 * - Atualização automática via electron-updater (feed configurável)
 * - Dados persistentes em %APPDATA%/Damas Brasil (sobrevivem a atualizações e reinstalações)
 */
'use strict';

const { app, BrowserWindow, ipcMain, shell, Menu, nativeImage, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const net = require('./net.js');

const APP_ID = 'br.com.damasbrasil.launcher';
const LAUNCHER_PRELOAD = path.join(__dirname, 'preload.js');
const GAME_PRELOAD = path.join(__dirname, 'game-preload.js');
const LAUNCHER_HTML = path.join(__dirname, 'index.html');
const ICON_PATH = path.join(__dirname, 'assets', 'icon.png');

let launcherWindow = null;
let gameWindow = null;
let damasServer = null;
let localUrl = '';
let config = null;
let session = null;     // { nickname, token } persistido em session.json
let account = null;     // dados confirmados por /api/me
let newsItems = [];
let lastUpdateState = { status: 'idle', message: 'Verifique se há uma nova versão disponível.' };
let autoUpdaterRef = null;
let quitting = false;

// Permite isolar os dados (testes/portátil) antes de qualquer leitura de caminho.
if (process.env.DAMAS_USER_DATA) {
  try { app.setPath('userData', path.resolve(process.env.DAMAS_USER_DATA)); } catch (e) { /* ignora */ }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

app.setAppUserModelId(APP_ID);

// ------------------------------------------------------------------ arquivos persistentes
function userDataDir() { return app.getPath('userData'); }
function configFile() { return path.join(userDataDir(), 'config.json'); }
function sessionFile() { return path.join(userDataDir(), 'session.json'); }

// Pasta das contas: por padrão %APPDATA%\Damas Brasil\data, ou uma pasta escolhida
// pelo usuário (ex.: D:\DamasBrasil) via config.json -> dataDir / botão no launcher.
function customDataDir() {
  const raw = config && typeof config.dataDir === 'string' ? config.dataDir.trim() : '';
  if (!raw) return '';
  try { return path.isAbsolute(raw) ? path.resolve(raw) : ''; } catch (e) { return ''; }
}
function accountsDir() { return customDataDir() || path.join(userDataDir(), 'data'); }
function accountsFile() { return path.join(accountsDir(), 'accounts.json'); }

function readJson(file, fallback) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data && typeof data === 'object' ? data : fallback;
  } catch (e) { return fallback; }
}

function writeJsonAtomic(file, obj) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch (e) {
    console.error('Falha ao salvar ' + file + ':', e.message);
    return false;
  }
}

function loadConfig() {
  const defaults = {
    serverUrl: '',
    updateFeedUrl: '',
    dataDir: ''
  };
  const stored = readJson(configFile(), {});
  const merged = Object.assign({}, defaults, stored);
  // Mantém o arquivo com todas as opções visíveis para o usuário editar.
  if (!fs.existsSync(configFile())) writeJsonAtomic(configFile(), merged);
  return merged;
}

// Backup diário do accounts.json (mantém os 7 mais recentes).
function backupAccountsDaily() {
  const src = accountsFile();
  if (!fs.existsSync(src)) return;
  try {
    const dir = path.join(accountsDir(), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 10);
    const dest = path.join(dir, 'accounts-' + stamp + '.json');
    if (!fs.existsSync(dest)) fs.copyFileSync(src, dest);
    const backups = fs.readdirSync(dir).filter(function (f) { return /^accounts-\d{4}-\d{2}-\d{2}\.json$/.test(f); }).sort();
    while (backups.length > 7) {
      const old = backups.shift();
      try { fs.unlinkSync(path.join(dir, old)); } catch (e) { /* ignora */ }
    }
  } catch (e) { /* backup é melhor esforço */ }
}

function loadSession() {
  const s = readJson(sessionFile(), null);
  if (s && typeof s.token === 'string' && s.token && typeof s.nickname === 'string' && s.nickname) {
    session = { nickname: s.nickname, token: s.token };
  } else {
    session = null;
  }
}

function saveSession() {
  if (session) writeJsonAtomic(sessionFile(), session);
  else { try { fs.unlinkSync(sessionFile()); } catch (e) { /* já não existe */ } }
}

function clearSession() {
  session = null;
  account = null;
  saveSession();
}

// ------------------------------------------------------------------ servidor / API
function apiBase() {
  if (config) {
    const remote = net.normalizeServerUrl(config.serverUrl, '');
    if (remote) return remote;
  }
  return localUrl;
}

async function apiRequest(method, pathname, body, token, timeoutMs) {
  const base = apiBase();
  if (!base) throw new Error('servidor-indisponivel');
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, timeoutMs || 8000);
  try {
    const headers = { 'Accept': 'application/json' };
    if (body !== undefined && body !== null) headers['Content-Type'] = 'application/json';
    if (token) headers['Authorization'] = 'Bearer ' + token;
    const res = await fetch(base + pathname, {
      method: method,
      headers: headers,
      body: body !== undefined && body !== null ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { ok: res.ok, status: res.status, data: data || {} };
  } finally {
    clearTimeout(timer);
  }
}

function offlineResult() {
  return { ok: false, code: 'servidor-offline', message: 'Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.' };
}

async function refreshAccount() {
  if (!session || !session.token) { account = null; return; }
  try {
    const r = await apiRequest('GET', '/api/me', null, session.token, 6000);
    if (r.ok && r.data && r.data.ok) {
      account = {
        nickname: r.data.nickname,
        rating: r.data.rating,
        profile: r.data.profile || null,
        online: true
      };
      if (session.nickname !== r.data.nickname) { session.nickname = r.data.nickname; saveSession(); }
    } else if (r.status === 401) {
      clearSession();
    }
  } catch (e) {
    // sem internet: mantém a sessão salva, mas marca como offline
    account = {
      nickname: session.nickname,
      rating: account ? account.rating : null,
      profile: null,
      online: false
    };
  }
}

function setSessionFromAuth(data) {
  session = { nickname: data.nickname, token: data.token };
  saveSession();
  account = {
    nickname: data.nickname,
    rating: data.rating,
    profile: null,
    online: true
  };
}

async function login(nickname, password) {
  try {
    const r = await apiRequest('POST', '/api/login', { nickname: nickname, password: password }, null, 8000);
    if (r.ok && r.data && r.data.ok) {
      setSessionFromAuth(r.data);
      await refreshAccount();
      return { ok: true, account: account };
    }
    return {
      ok: false,
      code: (r.data && r.data.code) || 'credenciais-invalidas',
      message: (r.data && r.data.message) || 'Apelido ou senha incorretos.'
    };
  } catch (e) { return offlineResult(); }
}

async function register(nickname, password) {
  try {
    const r = await apiRequest('POST', '/api/register', { nickname: nickname, password: password }, null, 8000);
    if (r.ok && r.data && r.data.ok) {
      setSessionFromAuth(r.data);
      await refreshAccount();
      return { ok: true, account: account };
    }
    return {
      ok: false,
      code: (r.data && r.data.code) || 'erro',
      message: (r.data && r.data.message) || 'Não foi possível criar a conta.'
    };
  } catch (e) { return offlineResult(); }
}

async function logout() {
  const token = session && session.token;
  if (token) {
    try { await apiRequest('POST', '/api/logout', { token: token }, token, 4000); } catch (e) { /* melhor esforço */ }
  }
  clearSession();
  if (gameWindow) { try { gameWindow.close(); } catch (e) {} }
  return { ok: true };
}

// ------------------------------------------------------------------ janelas
function launcherIcon() {
  try { return nativeImage.createFromPath(ICON_PATH); } catch (e) { return undefined; }
}

function createLauncherWindow() {
  launcherWindow = new BrowserWindow({
    width: 1040,
    height: 700,
    minWidth: 860,
    minHeight: 600,
    frame: false,
    show: false,
    backgroundColor: '#080e20',
    title: 'Damas Brasil Launcher',
    icon: launcherIcon(),
    webPreferences: {
      preload: LAUNCHER_PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  Menu.setApplicationMenu(null);
  launcherWindow.loadFile(LAUNCHER_HTML);
  launcherWindow.once('ready-to-show', function () { if (launcherWindow) launcherWindow.show(); });
  launcherWindow.on('closed', function () { launcherWindow = null; });
  launcherWindow.on('maximize', function () { sendToLauncher('launcher:window-state', { maximized: true }); });
  launcherWindow.on('unmaximize', function () { sendToLauncher('launcher:window-state', { maximized: false }); });
}

function sendToLauncher(channel, payload) {
  if (launcherWindow && !launcherWindow.isDestroyed()) {
    try { launcherWindow.webContents.send(channel, payload); } catch (e) { /* janela fechando */ }
  }
}

function createGameWindow() {
  if (gameWindow && !gameWindow.isDestroyed()) { gameWindow.focus(); return; }
  const nick = session ? session.nickname : '';
  const token = session ? session.token : '';
  // A interface do jogo sempre vem empacotada no app (servidor local embutido);
  // o servidor remoto, quando configurado, é usado só para contas/clube/partidas online.
  const remoteBase = net.normalizeServerUrl(config && config.serverUrl, '');
  const uiUrl = localUrl || remoteBase || apiBase();
  gameWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    frame: false,
    show: false,
    backgroundColor: '#0c1326',
    title: 'Damas Brasil',
    icon: launcherIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: GAME_PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: [
        '--damas-nick=' + nick,
        '--damas-token=' + token,
        '--damas-api-base=' + remoteBase
      ]
    }
  });
  gameWindow.setMenuBarVisibility(false);
  gameWindow.once('ready-to-show', function () {
    if (!gameWindow) return;
    gameWindow.maximize();
    gameWindow.show();
    if (launcherWindow && !launcherWindow.isDestroyed()) launcherWindow.hide();
  });
  gameWindow.on('closed', async function () {
    gameWindow = null;
    await refreshAccount();
    if (launcherWindow && !launcherWindow.isDestroyed()) {
      launcherWindow.show();
      launcherWindow.focus();
      sendToLauncher('launcher:state', await buildState());
    }
  });
  gameWindow.webContents.setWindowOpenHandler(function (details) {
    if (/^https?:\/\//i.test(details.url)) shell.openExternal(details.url).catch(function () {});
    return { action: 'deny' };
  });
  gameWindow.loadURL(uiUrl).catch(function () { /* erros de rede são tratados pelo próprio jogo */ });
}

async function buildState() {
  let online = false;
  try {
    const r = await apiRequest('GET', '/health', null, null, 2500);
    online = !!(r.ok && r.data && r.data.ok);
  } catch (e) { online = false; }
  if (online && session && !account) await refreshAccount();
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    platform: process.platform,
    apiBase: apiBase(),
    localUrl: localUrl,
    remoteServer: !!(config && net.normalizeServerUrl(config.serverUrl, '')),
    online: online,
    account: account,
    session: session ? { nickname: session.nickname } : null,
    news: newsItems,
    update: lastUpdateState,
    paths: {
      userData: userDataDir(),
      accountsDir: accountsDir(),
      accountsFile: accountsFile(),
      backupsDir: path.join(accountsDir(), 'backups'),
      configFile: configFile(),
      customDataDir: !!customDataDir()
    },
    window: { maximized: !!(launcherWindow && launcherWindow.isMaximized()) }
  };
}

// ------------------------------------------------------------------ atualização automática
function setupAutoUpdater() {
  try {
    const mod = require('electron-updater');
    autoUpdaterRef = mod.autoUpdater;
  } catch (e) { autoUpdaterRef = null; return; }
  const up = autoUpdaterRef;
  up.autoDownload = true;
  up.autoInstallOnAppQuit = true;
  up.allowPrerelease = false;
  const customFeed = config && (config.updateFeedUrl || process.env.DAMAS_UPDATE_URL);
  if (customFeed) {
    const feed = net.normalizeServerUrl(customFeed, '');
    if (feed) { try { up.setFeedURL({ provider: 'generic', url: feed + '/' }); } catch (e) { /* ignora */ } }
  }
  function setState(next) { lastUpdateState = next; sendToLauncher('launcher:update', next); }
  up.on('checking-for-update', function () {
    setState({ status: 'checking', message: 'Procurando atualizações…' });
  });
  up.on('update-available', function (info) {
    setState({ status: 'available', version: info && info.version, message: 'Nova versão ' + ((info && info.version) || '') + ' encontrada. Baixando…', percent: 0 });
  });
  up.on('update-not-available', function () {
    setState({ status: 'not-available', message: 'Você já está na versão mais recente (' + app.getVersion() + ').' });
  });
  up.on('download-progress', function (progress) {
    const percent = progress && typeof progress.percent === 'number' ? Math.round(progress.percent) : 0;
    setState({ status: 'downloading', percent: percent, message: 'Baixando atualização… ' + percent + '%', version: lastUpdateState.version });
  });
  up.on('update-downloaded', function (info) {
    setState({ status: 'downloaded', version: info && info.version, message: 'Atualização ' + ((info && info.version) || '') + ' pronta. Reinicie para instalar.', percent: 100 });
  });
  up.on('error', function (err) {
    const raw = err && err.message ? String(err.message) : '';
    let msg = 'Não foi possível verificar atualizações agora.';
    if (/404|latest\.yml|ENOTFOUND|ERR_/i.test(raw)) msg = 'Nenhum canal de atualização configurado ou servidor de atualizações indisponível.';
    setState({ status: 'error', message: msg, detail: raw.slice(0, 200) });
  });
}

async function checkForUpdates(manual) {
  if (!app.isPackaged) {
    lastUpdateState = { status: 'dev', message: 'Atualização automática disponível só no app instalado (versão ' + app.getVersion() + ').' };
    sendToLauncher('launcher:update', lastUpdateState);
    return lastUpdateState;
  }
  if (!autoUpdaterRef) {
    lastUpdateState = { status: 'error', message: 'Atualizador indisponível neste sistema.' };
    sendToLauncher('launcher:update', lastUpdateState);
    return lastUpdateState;
  }
  try {
    const result = await autoUpdaterRef.checkForUpdates();
    if (manual && result && result.updateInfo && !result.downloadPromise) {
      // já tratado pelos eventos
    }
  } catch (e) {
    lastUpdateState = { status: 'error', message: 'Não foi possível verificar atualizações agora. Tente novamente mais tarde.' };
    sendToLauncher('launcher:update', lastUpdateState);
  }
  return lastUpdateState;
}

// ------------------------------------------------------------------ IPC
function registerIpc() {
  ipcMain.on('win:minimize', function (ev) {
    const w = BrowserWindow.fromWebContents(ev.sender);
    if (w) w.minimize();
  });
  ipcMain.on('win:toggle-maximize', function (ev) {
    const w = BrowserWindow.fromWebContents(ev.sender);
    if (!w) return;
    if (w.isMaximized()) w.unmaximize(); else w.maximize();
  });
  ipcMain.on('win:close', function (ev) {
    const w = BrowserWindow.fromWebContents(ev.sender);
    if (w) w.close();
  });

  ipcMain.handle('launcher:get-state', async function () {
    return await buildState();
  });

  ipcMain.handle('launcher:login', async function (ev, payload) {
    const p = payload && typeof payload === 'object' ? payload : {};
    const nickname = String(p.nickname == null ? '' : p.nickname).trim();
    const password = String(p.password == null ? '' : p.password);
    if (!nickname || !password) return { ok: false, code: 'campos-obrigatorios', message: 'Preencha o apelido e a senha.' };
    const res = await login(nickname, password);
    if (res.ok) res.state = await buildState();
    return res;
  });

  ipcMain.handle('launcher:register', async function (ev, payload) {
    const p = payload && typeof payload === 'object' ? payload : {};
    const nickname = String(p.nickname == null ? '' : p.nickname).trim();
    const password = String(p.password == null ? '' : p.password);
    if (!nickname || !password) return { ok: false, code: 'campos-obrigatorios', message: 'Preencha o apelido e a senha.' };
    const res = await register(nickname, password);
    if (res.ok) res.state = await buildState();
    return res;
  });

  ipcMain.handle('launcher:logout', async function () {
    const res = await logout();
    res.state = await buildState();
    return res;
  });

  ipcMain.handle('launcher:play', async function () {
    if (!session || !session.token) return { ok: false, code: 'nao-autenticado', message: 'Entre na sua conta para jogar.' };
    try {
      const r = await apiRequest('GET', '/api/me', null, session.token, 6000);
      if (!r.ok || !r.data || !r.data.ok) {
        clearSession();
        return { ok: false, code: 'nao-autenticado', message: 'Sua sessão expirou. Entre novamente.' };
      }
    } catch (e) { return offlineResult(); }
    createGameWindow();
    return { ok: true };
  });

  ipcMain.handle('launcher:refresh', async function () {
    await refreshAccount();
    return await buildState();
  });

  ipcMain.handle('launcher:check-updates', async function () {
    return await checkForUpdates(true);
  });

  ipcMain.handle('launcher:install-update', async function () {
    if (!autoUpdaterRef || lastUpdateState.status !== 'downloaded') return { ok: false, message: 'Nenhuma atualização pronta para instalar.' };
    quitting = true;
    setImmediate(function () { try { autoUpdaterRef.quitAndInstall(false, true); } catch (e) { /* ignora */ } });
    return { ok: true };
  });

  ipcMain.handle('launcher:open-external', async function (ev, url) {
    const text = String(url == null ? '' : url);
    if (!/^https?:\/\//i.test(text)) return { ok: false };
    try { await shell.openExternal(text); return { ok: true }; } catch (e) { return { ok: false }; }
  });

  ipcMain.handle('launcher:open-data-folder', async function () {
    try {
      fs.mkdirSync(accountsDir(), { recursive: true });
      await shell.openPath(accountsDir());
      return { ok: true };
    } catch (e) { return { ok: false }; }
  });

  ipcMain.handle('launcher:choose-data-folder', async function () {
    let picked;
    try {
      picked = await dialog.showOpenDialog(launcherWindow || undefined, {
        title: 'Escolher pasta para guardar as contas (ex.: no seu SSD)',
        defaultPath: accountsDir(),
        properties: ['openDirectory', 'createDirectory']
      });
    } catch (e) { return { ok: false, message: 'Não foi possível abrir o seletor de pastas.' }; }
    if (!picked || picked.canceled || !picked.filePaths || !picked.filePaths.length) return { ok: false, canceled: true };
    const targetDir = path.resolve(picked.filePaths[0]);
    const targetFile = path.join(targetDir, 'accounts.json');
    const currentFile = accountsFile();
    try {
      fs.mkdirSync(targetDir, { recursive: true });
      // Leva o arquivo de contas atual junto para o novo local, sem apagar o antigo.
      if (targetDir !== accountsDir() && fs.existsSync(currentFile) && !fs.existsSync(targetFile)) {
        fs.copyFileSync(currentFile, targetFile);
      }
      config.dataDir = targetDir;
      writeJsonAtomic(configFile(), config);
      process.env.ACCOUNTS_FILE = targetFile;
      if (damasServer && typeof damasServer.setAccountsFile === 'function') {
        damasServer.setAccountsFile(targetFile);
        if (!fs.existsSync(targetFile)) damasServer.saveAccounts();
      }
      backupAccountsDaily();
      await refreshAccount();
      return {
        ok: true,
        message: 'Contas agora ficam em ' + targetFile,
        state: await buildState()
      };
    } catch (e) {
      return { ok: false, message: 'Não foi possível usar essa pasta: ' + (e && e.message ? e.message : 'erro desconhecido') };
    }
  });
}

// ------------------------------------------------------------------ ciclo de vida
app.on('second-instance', function () {
  if (launcherWindow) {
    if (launcherWindow.isMinimized()) launcherWindow.restore();
    launcherWindow.show();
    launcherWindow.focus();
  }
});

app.whenReady().then(async function () {
  config = loadConfig();

  // Arquivo de contas persistente do servidor embutido (fica em %APPDATA%, fora da instalação).
  if (!process.env.ACCOUNTS_FILE) process.env.ACCOUNTS_FILE = accountsFile();

  try { newsItems = JSON.parse(fs.readFileSync(path.join(__dirname, 'news.json'), 'utf8')); }
  catch (e) { newsItems = []; }
  if (!Array.isArray(newsItems)) newsItems = [];

  loadSession();
  backupAccountsDaily();
  fs.mkdirSync(accountsDir(), { recursive: true });

  try {
    damasServer = require(path.join(ROOT, 'server.js'));
    const info = await damasServer.startServer(0, '127.0.0.1');
    localUrl = info.url;
  } catch (e) {
    console.error('Servidor local indisponível:', e && e.message ? e.message : e);
    localUrl = '';
  }

  await refreshAccount();
  registerIpc();
  setupAutoUpdater();
  createLauncherWindow();

  // Verifica atualizações alguns segundos após abrir (somente no app instalado).
  setTimeout(function () { checkForUpdates(false); }, 3500);
});

app.on('window-all-closed', function () {
  app.quit();
});

app.on('before-quit', function () {
  quitting = true;
  if (damasServer && typeof damasServer.stopServer === 'function') {
    try { damasServer.stopServer(); } catch (e) { /* ignora */ }
  }
});

app.on('activate', function () {
  if (!launcherWindow && app.isReady()) createLauncherWindow();
});

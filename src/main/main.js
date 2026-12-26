'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');
const {
  app, BrowserWindow, Tray, Menu, ipcMain, screen, shell, clipboard, dialog, nativeImage, net, safeStorage,
} = require('electron');
const QRCode = require('qrcode');
const { AppStore } = require('./store');
const { TransferServer } = require('./server');
const { MediaBridge } = require('./media');
const { makePng } = require('./icon');
const { Translator, TranslateError, isLang } = require('./translate');
const { Phonetics } = require('./phonetic');
const { LocalAi, AiError } = require('./ai');
const { CloudAi, Keys, PROVIDERS } = require('./ai-cloud');
const { ChatGptLogin } = require('./chatgpt-login');
const { randomToken } = require('./util');

const ROOT = path.join(__dirname, '..');
const PRELOAD = path.join(__dirname, 'preload.js');

let store;
let server;
let media;
let island = null;
let panel = null;
let tray = null;
let qr = { url: '', dataUrl: '' };
let islandHidden = false;
let fullscreenApp = false;
let quitting = false;

// ---------- memory ----------
// The UI is a few flat shapes and small animations, so software compositing is plenty and
// spares the ~150 MB a hardware GPU process holds. The remaining switches trim caches the
// app has no use for.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,CalculateNativeWinOcclusion,MediaRouter,Translate,AutofillServerCommunication');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=128');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => openPanel());
  app.whenReady().then(init);
}

// ---------- state ----------

async function refreshQr() {
  const url = server.url;
  if (url === qr.url) return;
  qr = {
    url,
    dataUrl: await QRCode.toDataURL(url, {
      errorCorrectionLevel: 'M', margin: 1, width: 360, color: { dark: '#000000ff', light: '#ffffffff' },
    }),
  };
}

function fullState() {
  return {
    ...server.snapshot(),
    qr: qr.dataUrl,
    transfers: server.transferList(),
    islandHidden,
    islandMinimized: !!store.s.islandMinimized,
    settings: {
      saveDir: store.s.saveDir,
      pcName: store.s.pcName,
      preferredIp: store.s.preferredIp,
      openAtLogin: store.s.openAtLogin,
      showMedia: store.s.showMedia !== false,
      autoHideFullscreen: store.s.autoHideFullscreen !== false,
      packaged: app.isPackaged,
      translate: translateState(),
    },
  };
}

function withFileInfo(h) {
  if (h.kind !== 'file' || !h.path) return h;
  let exists = false;
  try { exists = fs.statSync(h.path).isFile(); } catch { /* missing */ }
  return { ...h, exists, fileUrl: exists ? pathToFileURL(h.path).href : '' };
}

function windows() { return [island, panel].filter((w) => w && !w.isDestroyed()); }

function broadcast(channel, data) {
  for (const w of windows()) w.webContents.send(channel, data);
}

let stateTimer = null;
function pushState() {
  clearTimeout(stateTimer);
  stateTimer = setTimeout(async () => {
    await refreshQr().catch((e) => console.error(e));
    broadcast('state', fullState());
    updateTrayMenu();
  }, 30);
}

// ---------- translation ----------

const phonetics = new Phonetics();
let translator; // offline; created in init, language packs live in the data folder

function translateState() {
  const t = store.s.translate;
  return { source: t.source, target: t.target, ...translator.state() };
}

/** Runs `fn` and turns its result or failure into { ok, … } for a window. */
async function translateReply(fn) {
  try { return { ok: true, ...await fn() }; } catch (err) {
    if (!(err instanceof TranslateError)) console.error('[translate]', err);
    return { ok: false, error: err instanceof TranslateError ? err.message : 'Không dịch được, hãy thử lại' };
  }
}

// ---------- questions to an AI ----------

const ai = new LocalAi(); // Ollama on this computer
let cloudAi; // services on the Internet, with the user's own keys; created in init

const aiConf = () => ({ provider: '', model: '', think: false, ...store.s.ai, cloud: { ...(store.s.ai && store.s.ai.cloud) } });

function setAi(patch) {
  store.setSetting('ai', { ...aiConf(), ...patch });
  broadcast('ai:changed');
}

/** What the windows may know: which services have a key, never the key. */
function aiCloudList() {
  const { cloud } = aiConf();
  return Object.entries(PROVIDERS).map(([id, p]) => ({ provider: id, label: p.name, company: p.company, keyUrl: p.keyUrl, ready: cloudAi.ready(id) && !!cloud[id], ...(p.login ? { login: true, account: cloudAi.login.email } : {}), ...cloud[id] }));
}

/** Runs `fn` and turns its result or failure into { ok, … } for a window. */
async function aiReply(fn) {
  try { return { ok: true, ...await fn() }; } catch (err) {
    if (!(err instanceof AiError)) console.error('[ai]', err);
    return { ok: false, error: err instanceof AiError ? err.message : 'Không hỏi được AI, hãy thử lại' };
  }
}

const cloudModel = ({ id, name, vision, max }) => ({ model: id, name, vision: !!vision, ...(max ? { max } : {}) });

// ---------- windows ----------

const ISLAND_TOP = 0;
// The island window is always this wide; only its height follows the pill. Changing the width
// would move the window's left edge, and Windows shows the previous frame at the new position
// for a frame or two, so the pill visibly jumps sideways. Instead the window's clickable/drawn
// area is clipped to the pill with setShape, so the transparent sides stay click-through.
const ISLAND_W = 720;
let islandSize = { w: 240, h: 60 }; // the pill's area (incl. room for its shadow)

function islandBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  return {
    x: Math.round(wa.x + (wa.width - ISLAND_W) / 2),
    y: wa.y + ISLAND_TOP,
    width: ISLAND_W,
    height: islandSize.h,
  };
}

function placeIsland() {
  if (!island || island.isDestroyed()) return;
  island.setBounds(islandBounds());
  island.setShape([{ x: (ISLAND_W - islandSize.w) / 2, y: 0, width: islandSize.w, height: islandSize.h }]);
}

// While the island is a small passive pill (clock, song, timer, transfer) it must not get in the
// way of what is under it, e.g. browser tabs: the transparent window around it lets clicks through
// (setIgnoreMouseEvents) and the cursor is polled instead. Only while the cursor is on the pill
// itself does the island take the mouse, so a click there opens it at once. Resting the cursor on
// the pill for HOVER_MS opens it too, and pushing it against the top screen edge opens it in
// EDGE_MS. The poll also tells the renderer when the cursor has left, in case Chromium missed the
// mouseleave (a fast flick out).
const HOVER_MS = 350;
const EDGE_MS = 100;
let passivePill = null; // { w, h, top } of the pill while passive, else null
let peek = { over: false, since: 0, edgeSince: 0, fired: false };
let pointerTimer = null;

function resetPeek(over) {
  peek = { over, since: Date.now(), edgeSince: 0, fired: false };
  if (passivePill && island && !island.isDestroyed()) island.setIgnoreMouseEvents(!over);
}

function setPassive(p) {
  if (!island || island.isDestroyed()) return;
  const next = p && p.w > 0 && p.h > 0 ? { w: +p.w, h: +p.h, top: +p.top || 0 } : null;
  const changed = !!next !== !!passivePill;
  passivePill = next;
  if (changed) {
    if (!next) island.setIgnoreMouseEvents(false);
    resetPeek(false);
  }
}

function pollPointer() {
  if (!island || island.isDestroyed() || !island.isVisible()) return;
  const b = island.getBounds();
  const pt = screen.getCursorScreenPoint();
  // the passive pill itself (plus the sliver above it), or the whole drawn area when interactive
  const w = passivePill ? passivePill.w : islandSize.w;
  const h = passivePill ? passivePill.top + passivePill.h : islandSize.h;
  const x0 = b.x + (b.width - w) / 2;
  const over = pt.x >= x0 && pt.x < x0 + w && pt.y >= b.y && pt.y < b.y + h;
  if (over !== peek.over) {
    resetPeek(over);
    island.webContents.send('island:pointer', { over, passive: !!passivePill });
    return;
  }
  if (!over || !passivePill || peek.fired) return;
  const now = Date.now();
  const atEdge = pt.y <= b.y + 2;
  if (atEdge && !peek.edgeSince) peek.edgeSince = now;
  if (!atEdge) peek.edgeSince = 0;
  const open = (atEdge && now - peek.edgeSince >= EDGE_MS) || now - peek.since >= HOVER_MS;
  if (open) {
    peek.fired = true;
    island.webContents.send('island:pointer', { over: true, passive: true, expand: true });
  }
}

function createIsland() {
  island = new BrowserWindow({
    ...islandBounds(),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    thickFrame: false,
    alwaysOnTop: true,
    show: false,
    title: 'Pisland',
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  island.setAlwaysOnTop(true, 'screen-saver');
  placeIsland();
  island.setVisibleOnAllWorkspaces(true);
  island.loadFile(path.join(ROOT, 'renderer', 'island.html'));
  island.once('ready-to-show', () => applyIslandVisibility());
  clearInterval(pointerTimer);
  pointerTimer = setInterval(pollPointer, 60);
  island.on('close', (e) => { if (!quitting) e.preventDefault(); });
  hardenWebContents(island.webContents);
}

function openPanel(tab) {
  if (panel && !panel.isDestroyed()) {
    if (panel.isMinimized()) panel.restore();
    panel.show();
    panel.focus();
    if (tab) panel.webContents.send('panel:tab', tab);
    return;
  }
  panel = new BrowserWindow({
    width: 980,
    height: 660,
    minWidth: 760,
    minHeight: 500,
    show: false,
    title: 'Pisland',
    backgroundColor: '#0e0e11',
    icon: nativeImage.createFromBuffer(makePng(256)),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0e0e11', symbolColor: '#d4d4d8', height: 40 },
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  const panelUrl = pathToFileURL(path.join(ROOT, 'renderer', 'panel.html'));
  if (tab) panelUrl.searchParams.set('tab', tab);
  panel.loadURL(panelUrl.href);
  panel.once('ready-to-show', () => panel.show());
  panel.on('closed', () => { panel = null; });
  hardenWebContents(panel.webContents);
}

function hardenWebContents(wc) {
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e) => e.preventDefault());
}

// ---------- tray ----------

function updateTrayMenu() {
  if (!tray) return;
  const online = server.snapshot().devices.filter((d) => d.online);
  tray.setToolTip(`Pisland — ${online.length ? `${online.length} thiết bị đã kết nối` : 'chưa có thiết bị'}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mở Pisland', click: () => openPanel() },
    { label: 'Mã QR kết nối', click: () => openPanel('connect') },
    { label: 'Mở thư mục nhận file', click: () => openSaveDir() },
    { type: 'separator' },
    { label: 'Thu nhỏ đảo', type: 'checkbox', checked: !!store.s.islandMinimized, click: (item) => setMinimized(item.checked) },
    { label: islandHidden ? 'Hiện đảo' : 'Ẩn đảo', click: () => toggleIsland() },
    { type: 'separator' },
    { label: 'Thoát', click: () => { quitting = true; app.quit(); } },
  ]));
}

function createTray() {
  tray = new Tray(nativeImage.createFromBuffer(makePng(32)));
  tray.on('click', () => openPanel());
  updateTrayMenu();
}

// The island shows unless the user hid it, or a full-screen app (game, video) is in front.
function applyIslandVisibility() {
  if (!island || island.isDestroyed()) return;
  const visible = !islandHidden && !(fullscreenApp && store.s.autoHideFullscreen !== false);
  if (visible && !island.isVisible()) island.showInactive();
  else if (!visible && island.isVisible()) island.hide();
}

function toggleIsland() {
  islandHidden = !islandHidden;
  applyIslandVisibility();
  pushState();
}

function setMinimized(on) {
  store.setSetting('islandMinimized', !!on);
  pushState();
}

function showIslandMenu() {
  const min = !!store.s.islandMinimized;
  Menu.buildFromTemplate([
    { label: min ? 'Mở rộng đảo' : 'Thu nhỏ đảo', click: () => setMinimized(!min) },
    { label: 'Ẩn đảo', click: () => toggleIsland() },
    { type: 'separator' },
    { label: 'Mở Pisland', click: () => openPanel() },
    { label: 'Cài đặt', click: () => openPanel('settings') },
  ]).popup({ window: island });
}

function openSaveDir() {
  fs.mkdirSync(store.s.saveDir, { recursive: true });
  shell.openPath(store.s.saveDir);
}

// ---------- IPC ----------

function knownPath(p) {
  return typeof p === 'string' && store.historyList().some((h) => h.path === p);
}

// The picture under the cursor while a history file is dragged out. It is fetched when the mouse goes
// down, because the drag itself has to start at once: by the time a slow icon arrives the button may
// be up again, and the file would land on whatever is under the cursor.
let dragIcon = { path: '', image: null };
async function prepareDragIcon(p) {
  if (!knownPath(p) || dragIcon.path === p) return;
  dragIcon = { path: p, image: null };
  const image = await nativeImage.createThumbnailFromPath(p, { width: 96, height: 96 })
    .catch(() => app.getFileIcon(p, { size: 'large' })).catch(() => null);
  if (dragIcon.path === p && image && !image.isEmpty()) dragIcon.image = image;
}

/** Hands a history file to Windows as a normal file drag (copy). Returns when it was dropped or cancelled. */
function dragOut(wc, p) {
  if (!knownPath(p) || !fs.existsSync(p)) return false;
  const icon = (dragIcon.path === p && dragIcon.image) || nativeImage.createFromBuffer(makePng(48));
  // startDrag only returns when the drag is over. Timers still run meanwhile, but Node holds back its
  // streams and promises until this call returns, so phones would get no answer: run them by hand.
  const pump = setInterval(() => process._tickCallback && process._tickCallback(), 10);
  try { wc.startDrag({ file: p, icon }); } finally { clearInterval(pump); }
  return true;
}

/** The clipboard image as PNG bytes, or null. (Electron 45's clipboard is the async W3C-style API.) */
async function clipboardPng() {
  try {
    for (const item of await clipboard.read()) {
      if (item.types.includes('image/png')) {
        const buf = Buffer.from(await (await item.getType('image/png')).arrayBuffer());
        if (buf.length) return buf;
      }
    }
  } catch (err) { console.error('[clipboard image]', err); }
  return null;
}

function saveClipboardImage(png) {
  const dir = path.join(app.getPath('userData'), 'clipboard');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(dir, `Clipboard ${stamp} ${randomToken(3)}.png`);
  fs.writeFileSync(file, png);
  return file;
}

function registerIpc() {
  ipcMain.handle('state:get', () => fullState());
  ipcMain.handle('history:get', () => store.historyList().map(withFileInfo));
  ipcMain.handle('send:files', (_e, paths, deviceIds) => server.sendFiles(
    (Array.isArray(paths) ? paths : []).filter((p) => typeof p === 'string'),
    Array.isArray(deviceIds) ? deviceIds : [],
  ));
  ipcMain.handle('send:text', (_e, text, deviceIds) => server.sendText(text, Array.isArray(deviceIds) ? deviceIds : []));
  ipcMain.handle('send:clipboard', async (_e, deviceIds) => {
    const ids = Array.isArray(deviceIds) ? deviceIds : [];
    const png = await clipboardPng();
    if (png) return server.sendFiles([saveClipboardImage(png)], ids);
    const text = (await clipboard.readText().catch(() => '')) || '';
    if (text.trim()) return server.sendText(text, ids);
    server.emit('notify', { kind: 'error', message: 'Clipboard đang trống' });
    return { sent: 0 };
  });
  ipcMain.handle('pair:respond', (_e, id, allow) => server.respondPair(String(id), !!allow));
  ipcMain.handle('peers:search', () => server.peers.finder.ask());
  ipcMain.handle('peers:pair', (_e, to, code) => server.peers.pair(String(to || ''), code));
  ipcMain.handle('file:open', async (_e, p) => {
    if (!knownPath(p)) return false;
    const err = await shell.openPath(p);
    return !err;
  });
  ipcMain.handle('file:show', (_e, p) => {
    if (!knownPath(p)) return false;
    shell.showItemInFolder(p);
    return true;
  });
  ipcMain.handle('file:drag-ready', (_e, p) => prepareDragIcon(p));
  ipcMain.handle('file:drag', (e, p) => dragOut(e.sender, p));
  ipcMain.handle('folder:open', () => openSaveDir());
  ipcMain.handle('open:panel', (_e, tab) => openPanel(typeof tab === 'string' ? tab : undefined));
  ipcMain.handle('island:resize', (_e, size) => {
    if (!island || island.isDestroyed() || !size) return;
    const w = Math.max(60, Math.min(720, Math.round(size.w / 2) * 2));
    const h = Math.max(20, Math.min(560, Math.round(size.h)));
    if (w === islandSize.w && h === islandSize.h) return;
    islandSize = { w, h };
    placeIsland();
  });
  ipcMain.handle('island:passive', (_e, p) => setPassive(p));
  ipcMain.handle('clipboard:write', async (_e, text) => { await clipboard.writeText(String(text || '')); return true; });
  ipcMain.handle('clipboard:read', async () => (await clipboard.readText().catch(() => '')) || '');
  ipcMain.handle('translate:run', (_e, text, source, target) => translateReply(() => translator.translate({ text, source: String(source), target: String(target) })));
  ipcMain.handle('translate:langs', (_e, source, target) => {
    if (!isLang(target) || (source !== 'auto' && !isLang(source))) return;
    store.setSetting('translate', { source, target });
    pushState();
  });
  ipcMain.handle('translate:install', (_e, langs) => translateReply(async () => ({ done: await translator.install(Array.isArray(langs) ? langs : []) })));
  ipcMain.handle('translate:phonetic', (_e, text, lang) => phonetics.get(text, lang));
  ipcMain.handle('voices:add', () => shell.openExternal('ms-settings:speech'));
  ipcMain.handle('translate:cancel', () => translator.cancel());
  ipcMain.handle('translate:remove', (_e, lang) => translateReply(() => translator.remove(String(lang))));
  ipcMain.handle('ai:state', async () => {
    const { provider, model, think } = aiConf();
    return { ...await ai.state(), provider, model, think, cloud: aiCloudList() };
  });
  ipcMain.handle('ai:ask', (e, id, opts) => aiReply(() => {
    const onDelta = (d) => { if (!e.sender.isDestroyed()) e.sender.send('ai:delta', { id, ...d }); };
    if (!opts.provider) return ai.ask({ model: String(opts.model), think: opts.think, messages: opts.messages }, onDelta);
    const c = aiConf().cloud[opts.provider];
    if (!c) throw new AiError('Dịch vụ AI này chưa được kết nối');
    return cloudAi.ask({ provider: opts.provider, model: c.model, max: c.max, messages: opts.messages }, onDelta);
  }));
  ipcMain.handle('ai:stop', () => { ai.stop(); cloudAi.stop(); });
  ipcMain.handle('ai:key', (_e, provider, key) => aiReply(async () => {
    const { models, first } = await cloudAi.setKey(String(provider), key);
    setAi({ provider, cloud: { ...aiConf().cloud, [provider]: cloudModel(first) } });
    return { models };
  }));
  // the island and the panel stop offering a service
  const dropService = (provider) => {
    const { cloud, provider: used } = aiConf();
    delete cloud[provider];
    setAi({ cloud, provider: used === provider ? '' : used });
  };
  ipcMain.handle('ai:key-remove', (_e, provider) => aiReply(() => {
    if (cloudAi.provider(provider).login) return {};
    cloudAi.keys.remove(provider);
    dropService(provider);
    return {};
  }));
  ipcMain.handle('ai:login', (_e, other) => aiReply(async () => {
    const { email, first: isNew } = await cloudAi.login.signIn({ other: !!other });
    try {
      const { models, first } = await cloudAi.models('chatgpt');
      setAi({ provider: 'chatgpt', cloud: { ...aiConf().cloud, chatgpt: cloudModel(first) } });
      openPanel('settings-ai'); // the browser is in front now
      return { models, email, isNew };
    } catch (err) {
      await cloudAi.login.signOut(); // signed in, but this account can't be used here
      throw err;
    }
  }));
  ipcMain.handle('ai:login-cancel', () => cloudAi.login.cancel());
  ipcMain.handle('ai:logout', () => aiReply(async () => {
    dropService('chatgpt');
    cloudAi.stop();
    const { told } = await cloudAi.login.signOut();
    broadcast('ai:changed');
    return { told };
  }));
  ipcMain.handle('ai:cloud-models', (_e, provider) => aiReply(() => cloudAi.models(String(provider))));
  ipcMain.handle('ai:cloud-model', (_e, provider, m) => aiReply(() => {
    cloudAi.provider(provider);
    if (!m || typeof m.id !== 'string') throw new AiError('Không có model này');
    setAi({ cloud: { ...aiConf().cloud, [provider]: cloudModel(m) } });
  }));
  ipcMain.handle('ai:warm', (_e, model) => ai.warm(String(model)));
  ipcMain.handle('ai:launch', () => ai.launch());
  ipcMain.handle('ai:set', (_e, v) => {
    const provider = String((v && v.provider) || '');
    if (provider && !aiConf().cloud[provider]) return;
    setAi({ provider, ...(provider ? {} : { model: String((v && v.model) || '') }), think: !!(v && v.think) });
  });
  ipcMain.handle('open:url', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
  });
  ipcMain.handle('device:remove', (_e, id) => server.revokeDevice(String(id)));
  ipcMain.handle('history:remove', (_e, id) => { store.removeHistory(String(id)); pushHistory(); });
  ipcMain.handle('history:clear', () => { store.clearHistory(); pushHistory(); });
  ipcMain.handle('settings:set', (_e, key, value) => {
    if (key === 'pcName') {
      store.setSetting('pcName', String(value || '').trim().slice(0, 40) || os.hostname());
      server.renamed();
    } else if (key === 'preferredIp') store.setSetting('preferredIp', String(value || ''));
    else if (key === 'openAtLogin') {
      store.setSetting('openAtLogin', !!value);
      applyLoginItem();
    } else if (key === 'autoHideFullscreen') {
      store.setSetting('autoHideFullscreen', !!value);
      applyIslandVisibility();
    } else if (key === 'islandMinimized') {
      setMinimized(!!value);
      return;
    } else if (key === 'showMedia') {
      store.setSetting('showMedia', !!value);
      setMediaEnabled(!!value);
    } else return;
    pushState();
  });
  ipcMain.handle('settings:chooseFolder', async () => {
    const r = await dialog.showOpenDialog(panel || undefined, {
      title: 'Chọn thư mục lưu file nhận được',
      defaultPath: store.s.saveDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (!r.canceled && r.filePaths[0]) { store.setSetting('saveDir', r.filePaths[0]); pushState(); }
  });
  ipcMain.handle('token:rotate', () => { server.rotateToken(); server.rotateOtp(); });
  ipcMain.handle('files:pick', async () => {
    const r = await dialog.showOpenDialog(panel || undefined, {
      title: 'Chọn file để gửi', properties: ['openFile', 'multiSelections'],
    });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('island:toggle', () => toggleIsland());
  ipcMain.handle('island:minimize', (_e, on) => setMinimized(!!on));
  ipcMain.handle('island:menu', () => showIslandMenu());
  ipcMain.handle('media:get', () => media.state);
  ipcMain.handle('media:open', () => shell.openExternal('spotify:').catch(() => {
    server.emit('notify', { kind: 'error', message: 'Không mở được Spotify — ứng dụng đã được cài chưa?' });
  }));
  ipcMain.handle('media:cmd', (_e, cmd, arg) => media.command(String(cmd), arg));
  ipcMain.handle('app:quit', () => { quitting = true; app.quit(); });
}

let historyTimer = null;
function pushHistory() {
  clearTimeout(historyTimer);
  historyTimer = setTimeout(() => {
    if (panel && !panel.isDestroyed()) panel.webContents.send('history', store.historyList().map(withFileInfo));
  }, 50);
}

function setMediaEnabled(on) {
  media.setEnabled(on);
}

// ---------- startup ----------

/** The app used to be called SendFile: carry its settings, paired phones and history over once. */
function migrateOldData() {
  const oldDir = path.join(app.getPath('appData'), 'SendFile');
  const newDir = app.getPath('userData');
  for (const name of ['settings.json', 'devices.json', 'history.json']) {
    const from = path.join(oldDir, name);
    const to = path.join(newDir, name);
    try {
      if (fs.existsSync(from) && !fs.existsSync(to)) {
        fs.mkdirSync(newDir, { recursive: true });
        fs.copyFileSync(from, to);
      }
    } catch (err) {
      console.error('[migrate]', name, err.message);
    }
  }
}

/**
 * The exe Windows should start at login. The portable build is a launcher that unpacks the app
 * into a random temp folder on every run and deletes it on exit, so process.execPath points at
 * a file that won't exist after a reboot; the launcher tells us its own path instead.
 */
function loginExe() {
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

/** Makes the "start with Windows" entry match the setting (also repairs an entry left by an older build). */
function applyLoginItem() {
  if (!app.isPackaged || process.platform !== 'win32') return;
  try {
    app.setLoginItemSettings({ openAtLogin: !!store.s.openAtLogin, path: loginExe(), args: [] });
  } catch (err) {
    console.error('[login item]', err);
  }
}

async function init() {
  app.setAppUserModelId('local.pisland.app');
  migrateOldData();
  store = new AppStore(
    app.getPath('userData'),
    path.join(app.getPath('downloads'), 'Pisland'),
    os.hostname(),
  );
  if (store.s.translate.keys) store.setSetting('translate', { source: 'auto', target: 'vi' }); // from a build that used online services
  const keys = new Keys(path.join(app.getPath('userData'), 'ai-keys.json'), safeStorage);
  const fetcher = (url, opts) => net.fetch(url, opts); // also through the proxy set in Windows
  cloudAi = new CloudAi(keys, fetcher, {}, new ChatGptLogin({ keys, fetcher, open: (url) => shell.openExternal(url) }));
  translator = new Translator(path.join(app.getPath('userData'), 'translate'));
  translator.on('change', () => pushState());
  let lastProgress = 0;
  translator.on('progress', (p) => {
    if (Date.now() - lastProgress < 120 && p.done < p.total) return;
    lastProgress = Date.now();
    broadcast('translate:progress', p);
  });
  applyLoginItem();
  server = new TransferServer({
    store,
    webDir: path.join(ROOT, 'web'),
    sharedDir: path.join(ROOT, 'shared'),
    peers: { port: 8765, crypt: safeStorage },
  });
  try {
    await server.start(store.s.port);
  } catch (err) {
    dialog.showErrorBox('Pisland', `Không mở được cổng mạng: ${err.message}`);
    app.exit(1);
    return;
  }
  await refreshQr();

  server.on('change', pushState);
  server.on('transfers', (list) => broadcast('transfers', list));
  server.on('history', pushHistory);
  server.on('notify', (n) => broadcast('notify', n.entry ? { ...n, entry: withFileInfo(n.entry) } : n));
  server.on('pair-request', () => {
    if (islandHidden) openPanel('devices');
  });

  media = new MediaBridge();
  media.on('change', (s) => broadcast('media', s));
  media.on('env', (e) => { fullscreenApp = e.fullscreen; applyIslandVisibility(); });
  media.enabled = store.s.showMedia !== false;
  media.start(); // always runs: it also reports full-screen apps

  registerIpc();
  createIsland();
  createTray();
  screen.on('display-metrics-changed', placeIsland);
  screen.on('display-added', placeIsland);
  screen.on('display-removed', placeIsland);
  if (!process.argv.includes('--hidden') && !store.s.firstRunDone) {
    store.setSetting('firstRunDone', true);
    openPanel('connect');
  }
}

app.on('window-all-closed', () => { /* keep running in the tray */ });
app.on('before-quit', () => {
  quitting = true;
  if (server) server.stop();
  if (media) media.stop();
  if (translator) { translator.cancel(); translator.stop(); }
  phonetics.stop();
  ai.stop();
  if (cloudAi) { cloudAi.stop(); cloudAi.login.cancel(); }
  if (store) store.flush();
});

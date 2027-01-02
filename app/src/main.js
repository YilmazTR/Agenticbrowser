const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, Menu, ipcMain, session, shell, dialog, clipboard } = require('electron');
const { Store } = require('./store');
const { Tabs } = require('./tabs');
const { SEARCH, toUrl } = require('./address');
const { Assistant } = require('./assistant');
const ollama = require('./ollama');

const MAC = process.platform === 'darwin';
let window, store, tabs, assistant, queued;
const downloads = [];

const ui = (name, data) => { if (window && !window.isDestroyed()) window.webContents.send('ui', name, data); };

function pushState() {
  if (queued) return;
  queued = setImmediate(() => {
    queued = null;
    if (!window || window.isDestroyed()) return;
    const { active } = tabs;
    window.setTitle(active?.title || active?.url || 'New tab');
    ui('state', {
      ...tabs.state(), bookmarks: store.data.bookmarks, settings: store.data.settings, full: !!tabs.full,
      recent: store.data.history.slice(0, 200).sort((a, b) => b.count - a.count).slice(0, 8),
      working: assistant.worker?.tab.id ?? null,
      downloads: downloads.map(({ item, ...d }) => d),
    });
  });
}

// ---------- commands from the interface ----------

const active = () => tabs.active;
const contents = () => active()?.view?.webContents;
const focusUi = what => { window.webContents.focus(); ui('focus', what); };

const COMMANDS = {
  ready: () => { pushState(); },
  bounds: ({ x, y, width, height }) => {
    tabs.bounds = Object.fromEntries(Object.entries({ x, y, width, height }).map(([k, v]) => [k, Math.max(0, Math.round(Number(v) || 0))]));
    tabs.layout();
  },
  newTab: () => { tabs.open(); focusUi('address'); },
  show: id => { const tab = tabs.get(id); if (tab) tabs.show(tab); },
  close: id => { const tab = tabs.get(id); if (tab) tabs.close(tab); },
  move: (id, before) => {
    const tab = tabs.get(id);
    if (!tab || id === before) return;
    tabs.list.splice(tabs.list.indexOf(tab), 1);
    const at = tabs.list.indexOf(tabs.get(before));
    tabs.list.splice(at < 0 ? tabs.list.length : at, 0, tab);
    tabs.update();
  },
  go: text => {
    if (!String(text).trim()) return;
    tabs.go(active(), toUrl(String(text), store.data.settings.search));
    tabs.show(active());
  },
  back: () => contents()?.navigationHistory.goBack(),
  forward: () => contents()?.navigationHistory.goForward(),
  reload: () => { const tab = active(); if (tab.error) tabs.go(tab, tab.url); else contents()?.reload(); },
  stopLoading: () => contents()?.stop(),
  bookmark: () => { const tab = active(); if (tab.url) { store.toggleBookmark(tab.url, tab.title); pushState(); } },
  suggest: text => store.suggest(String(text)),
  find: (text, next, forward = true) => {
    if (text) contents()?.findInPage(text, { findNext: !next, forward }); else contents()?.stopFindInPage('clearSelection');
  },
  focusPage: () => contents()?.focus(),
  settings: change => {
    for (const key of ['model', 'search', 'sidebar']) if (key in change) store.data.settings[key] = change[key];
    store.save();
    pushState();
  },
  models: async () => {
    try {
      const names = await ollama.models();
      return { running: true, names, chosen: ollama.choose(names, store.data.settings.model), suggested: ollama.suggested() };
    } catch (error) { return { running: false, names: [], error: error.message }; }
  },
  startOllama: async () => {
    try { return await ollama.start() ? {} : { missing: true }; } catch (error) { return { error: error.message }; }
  },
  getOllama: () => { tabs.open({ url: 'https://ollama.com/download' }); },
  downloadModel: async () => {
    try { await ollama.download(ollama.suggested(), percent => ui('model-progress', percent)); return {}; } catch (error) { return { error: error.message }; }
  },
  chat: (mode, text) => { if (String(text).trim()) assistant.start(mode === 'do' ? 'do' : 'ask', String(text).trim()); },
  stop: () => assistant.stop(),
  reset: () => assistant.reset(),
  approve: (id, yes, always) => assistant.reply(id, yes, always),
  showDownload: id => { const d = downloads.find(x => x.id === id); if (d?.state === 'completed') shell.showItemInFolder(d.path); },
  cancelDownload: id => downloads.find(x => x.id === id)?.item.cancel(),
  clearDownloads: () => { downloads.splice(0, downloads.length, ...downloads.filter(d => d.state === 'progressing')); pushState(); },
};

ipcMain.handle('ui', (event, name, ...args) => {
  if (event.sender !== window?.webContents || !Object.hasOwn(COMMANDS, name)) throw new Error('Not allowed');
  return COMMANDS[name](...args);
});

// ---------- web session ----------

function setUpWeb() {
  const web = session.fromPartition('persist:web');
  // Sites should see the ordinary Chromium this is, not an unknown app.
  web.setUserAgent(web.getUserAgent().replace(/\s(Electron|agentic-browser|Agentic Browser|AgenticBrowser)\/\S+/gi, ''));
  const names = { media: 'use your camera or microphone', geolocation: 'know your location', notifications: 'show notifications', 'clipboard-read': 'read your clipboard' };
  const silent = ['fullscreen', 'clipboard-sanitized-write', 'pointerLock'];
  const decided = new Map();
  web.setPermissionRequestHandler(async (_wc, permission, done, details) => {
    if (silent.includes(permission)) return done(true);
    if (!names[permission]) return done(false);
    let site;
    try { site = new URL(details.requestingUrl).host; } catch { return done(false); }
    const key = `${site} ${permission}`;
    if (!decided.has(key)) {
      const { response } = await dialog.showMessageBox(window, {
        message: `Let ${site} ${names[permission]}?`, detail: 'Your choice lasts until you quit the browser.', buttons: ['Allow', "Don't allow"], defaultId: 1, cancelId: 1,
      });
      decided.set(key, response === 0);
    }
    return done(decided.get(key));
  });
  web.setPermissionCheckHandler((_wc, permission, origin) => {
    if (silent.includes(permission)) return true;
    try { return decided.get(`${new URL(origin).host} ${permission}`) === true; } catch { return false; }
  });
  web.on('will-download', (_event, item) => {
    const folder = app.getPath('downloads'), { name, ext } = path.parse(path.basename(item.getFilename()) || 'download');
    let file = path.join(folder, name + ext);
    for (let n = 1; fs.existsSync(file) || downloads.some(d => d.path === file && d.state === 'progressing'); n++) file = path.join(folder, `${name} (${n})${ext}`);
    item.setSavePath(file);
    const entry = { id: Date.now() + Math.random(), item, path: file, name: path.basename(file), state: 'progressing', percent: null };
    downloads.unshift(entry);
    item.on('updated', () => { entry.percent = item.getTotalBytes() ? Math.round(100 * item.getReceivedBytes() / item.getTotalBytes()) : null; pushState(); });
    item.once('done', (_e, state) => { entry.state = state; pushState(); });
    pushState();
  });
}

// ---------- menus ----------

function pageMenu(tab, p) {
  const wc = tab.view.webContents, items = [];
  const add = (label, click, enabled = true) => items.push({ label, click, enabled });
  const line = () => items.push({ type: 'separator' });
  if (p.linkURL) {
    add('Open link in new tab', () => tabs.open({ url: p.linkURL, activate: false, load: true, opener: tab }));
    add('Copy link', () => clipboard.writeText(p.linkURL));
    line();
  }
  if (p.mediaType === 'image') {
    add('Save image', () => wc.downloadURL(p.srcURL));
    add('Copy image', () => wc.copyImageAt(p.x, p.y));
    line();
  }
  if (p.selectionText.trim()) {
    const text = p.selectionText.trim();
    add('Copy', () => wc.copy());
    add('Ask the assistant about this', () => { store.data.settings.sidebar = true; pushState(); focusUi('assistant'); ui('quote', text.slice(0, 4000)); });
    add(`Search for “${text.slice(0, 30)}${text.length > 30 ? '…' : ''}”`, () => tabs.open({ url: SEARCH[store.data.settings.search].query + encodeURIComponent(text), opener: tab }));
    line();
  }
  if (p.isEditable) {
    for (const word of p.dictionarySuggestions) add(word, () => wc.replaceMisspelling(word));
    add('Cut', () => wc.cut(), p.editFlags.canCut);
    add('Paste', () => wc.paste(), p.editFlags.canPaste);
    line();
  }
  add('Back', () => COMMANDS.back(), wc.navigationHistory.canGoBack());
  add('Reload', () => wc.reload());
  add('Inspect', () => wc.inspectElement(p.x, p.y));
  Menu.buildFromTemplate(items).popup({ window });
}

async function clearData() {
  const { response } = await dialog.showMessageBox(window, {
    message: 'Clear browsing data?', detail: 'This removes your history, cookies and saved site data, and signs you out of websites. Bookmarks stay.',
    buttons: ['Clear', 'Cancel'], defaultId: 1, cancelId: 1,
  });
  if (response) return;
  store.data.history = [];
  tabs.closed = [];
  const web = session.fromPartition('persist:web');
  await Promise.all([web.clearStorageData(), web.clearCache()]);
  store.flush();
  pushState();
}

function appMenu() {
  const item = (label, accelerator, click) => ({ label, accelerator, click: () => { if (window && !window.isDestroyed()) click(); } });
  const step = n => { const { list } = tabs; tabs.show(list[(list.indexOf(active()) + n + list.length) % list.length]); };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(MAC ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      item('New Tab', 'CmdOrCtrl+T', COMMANDS.newTab),
      item('Open Address', 'CmdOrCtrl+L', () => focusUi('address')),
      item('Reopen Closed Tab', 'CmdOrCtrl+Shift+T', () => tabs.reopen()),
      item('Close Tab', 'CmdOrCtrl+W', () => tabs.close(active())),
      { type: 'separator' },
      item('Print…', 'CmdOrCtrl+P', () => contents()?.print()),
      item('Clear Browsing Data…', undefined, clearData),
      ...(MAC ? [] : [{ role: 'quit' }]),
    ] },
    { label: 'Edit', submenu: [
      ...['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].map(role => ({ role })),
      { type: 'separator' },
      item('Find in Page', 'CmdOrCtrl+F', () => { if (active().url) focusUi('find'); }),
    ] },
    { label: 'View', submenu: [
      item('Reload', 'CmdOrCtrl+R', COMMANDS.reload),
      item('Show or Hide Assistant', 'CmdOrCtrl+J', () => {
        COMMANDS.settings({ sidebar: !store.data.settings.sidebar });
        if (store.data.settings.sidebar) focusUi('assistant');
      }),
      { type: 'separator' },
      item('Actual Size', 'CmdOrCtrl+0', () => tabs.zoom(0)),
      item('Zoom In', 'CmdOrCtrl+Plus', () => tabs.zoom(1)),
      { ...item('Zoom In', 'CmdOrCtrl+=', () => tabs.zoom(1)), visible: false },
      item('Zoom Out', 'CmdOrCtrl+-', () => tabs.zoom(-1)),
      { role: 'togglefullscreen' },
      item('Developer Tools', MAC ? 'Alt+Cmd+I' : 'Ctrl+Shift+I', () => contents()?.toggleDevTools()),
    ] },
    { label: 'History', submenu: [
      item('Back', 'CmdOrCtrl+[', COMMANDS.back),
      item('Forward', 'CmdOrCtrl+]', COMMANDS.forward),
    ] },
    { label: 'Bookmarks', submenu: [item('Add or Remove Bookmark', 'CmdOrCtrl+D', COMMANDS.bookmark)] },
    { label: 'Tabs', submenu: [
      item('Next Tab', 'Ctrl+Tab', () => step(1)),
      item('Previous Tab', 'Ctrl+Shift+Tab', () => step(-1)),
      ...Array.from({ length: 9 }, (_, n) => item(`Tab ${n + 1}`, `CmdOrCtrl+${n + 1}`, () => {
        const tab = n === 8 ? tabs.list.at(-1) : tabs.list[n];
        if (tab) tabs.show(tab);
      })),
    ] },
    { role: 'windowMenu' },
  ]));
}

// ---------- start ----------

function createWindow() {
  window = new BrowserWindow({
    width: 1360, height: 860, minWidth: 760, minHeight: 480, show: false,
    titleBarStyle: MAC ? 'hiddenInset' : 'default', trafficLightPosition: { x: 14, y: 13 },
    webPreferences: { preload: path.join(__dirname, 'ui-preload.js'), sandbox: true, contextIsolation: true },
  });
  window.webContents.on('will-navigate', e => e.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  tabs = new Tabs({ window, store, changed: pushState, menu: pageMenu, closedLast: () => tabs.open() });
  assistant = new Assistant({ tabs, store, home: () => SEARCH[store.data.settings.search].home, send: event => ui('chat', event) });
  const saved = [...store.data.tabs], current = store.data.active;
  saved.forEach(t => tabs.open({ ...t, activate: false }));
  if (tabs.list.length) tabs.show(tabs.list[current] || tabs.list[0]); else tabs.open();
  window.loadFile(path.join(__dirname, '../ui/index.html'));
  window.once('ready-to-show', () => window.show());
  window.on('resize', () => tabs.layout());
  window.on('close', () => {
    store.flush();
    assistant.stop();
    for (const tab of tabs.list.splice(0)) tab.view?.webContents.close(); // views outlive their window otherwise
  });
  window.on('closed', () => { window = null; });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });
  app.whenReady().then(() => {
    store = new Store(app.getPath('userData'));
    setUpWeb();
    appMenu();
    createWindow();
    app.on('activate', () => { if (!window) createWindow(); });
  });
  app.on('window-all-closed', () => { if (!MAC) app.quit(); });
}

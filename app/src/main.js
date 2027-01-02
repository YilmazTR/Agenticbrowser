// Starts the browser: one window, its commands, and the parts that do the work.
const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, ipcMain, dialog, nativeTheme, clipboard } = require('electron');
const { Store, Chats } = require('./store');
const { Tabs } = require('./tabs');
const { SEARCH, toUrl, isWeb } = require('./address');
const { Assistant, toMarkdown } = require('./assistant');
const { menus } = require('./menus');
const web = require('./web');
const bookmarks = require('./bookmarks');
const ollama = require('./ollama');

const MAC = process.platform === 'darwin';
let window, store, chats, tabs, assistant, queued;

const ui = (name, data) => { if (window && !window.isDestroyed()) window.webContents.send('ui', name, data); };
const downloads = new web.Downloads(() => pushState());

/** Tell the interface what to show. Several changes in a row are sent once. */
function pushState() {
  if (queued) return;
  queued = setImmediate(() => {
    queued = null;
    if (!window || window.isDestroyed()) return;
    const { active } = tabs;
    window.setTitle(active?.title || active?.url || 'New tab');
    ui('state', {
      ...tabs.state(), bookmarks: store.data.bookmarks, settings: store.data.settings, shortcuts: store.data.shortcuts,
      recent: store.data.history.slice(0, 200).sort((a, b) => b.count - a.count).slice(0, 8),
      working: assistant.worker?.tab.id ?? null,
      downloads: downloads.state(), version: app.getVersion(),
    });
  });
}

// ---------- commands from the interface ----------

const active = () => tabs.active;
const contents = () => active()?.view?.webContents;
const focusUi = what => { window.webContents.focus(); ui('focus', what); };
/** Run a change to saved data, then show it. */
const changing = action => (...args) => { const result = action(...args); pushState(); return result; };

async function saveAs(name, content) {
  const { canceled, filePath } = await dialog.showSaveDialog(window, { defaultPath: path.join(app.getPath('documents'), name) });
  if (canceled || !filePath) return {};
  try { await fs.promises.writeFile(filePath, content); return { saved: path.basename(filePath) }; } catch (error) { return { error: error.message }; }
}

const COMMANDS = {
  ready: () => { pushState(); },
  bounds: ({ x, y, width, height }) => {
    tabs.bounds = Object.fromEntries(Object.entries({ x, y, width, height }).map(([k, v]) => [k, Math.max(0, Math.round(Number(v) || 0))]));
    tabs.layout();
  },

  newTab: hidden => { tabs.open({ hidden: hidden === true }); focusUi('address'); },
  openPage: page => tabs.openPage(page),
  show: id => { const tab = tabs.get(id); if (tab) tabs.show(tab); },
  pin: id => tabs.toggle(id, 'pinned'),
  mute: id => tabs.toggle(id, 'muted'),
  reopen: id => tabs.reopen(id),
  close: id => { const tab = tabs.get(id); if (tab) tabs.close(tab); },
  move: (id, before) => {
    const tab = tabs.get(id);
    if (!tab || id === before) return;
    tabs.list.splice(tabs.list.indexOf(tab), 1);
    const at = tabs.list.indexOf(tabs.get(before));
    tabs.list.splice(at < 0 ? tabs.list.length : at, 0, tab);
    tabs.update();
  },
  tabMenu: id => { const tab = tabs.get(id); if (tab) menu.tab(tab); },
  mainMenu: () => menu.main(),

  go: text => {
    if (!String(text).trim()) return;
    tabs.go(active(), toUrl(String(text), store.data.settings.search));
    tabs.show(active());
  },
  back: () => contents()?.navigationHistory.goBack(),
  forward: () => contents()?.navigationHistory.goForward(),
  reload: () => { const tab = active(); if (tab.error) tabs.go(tab, tab.url); else contents()?.reload(); },
  stopLoading: () => contents()?.stop(),
  suggest: text => store.suggest(String(text)),
  find: (text, next, forward = true, matchCase = false, id) => {
    if (id !== active().id || !contents()) return;
    if (!next && text && active().findId) contents().stopFindInPage('clearSelection');
    active().findId = text ? contents().findInPage(text, { findNext: !next, forward, matchCase }) : null;
    if (!text) contents().stopFindInPage('clearSelection');
  },
  focusPage: () => contents()?.focus(),

  settings: changing(change => { store.set(change); nativeTheme.themeSource = store.data.settings.theme; }),
  shortcuts: changing(list => store.setShortcuts(list)),
  clearData: () => clearData(),

  history: text => store.searchHistory(String(text)).map(({ url, title, time }) => ({ url, title, time })),
  forget: changing(url => store.forget(url)),

  bookmark: changing(() => { const tab = active(); if (tab.url) store.toggleBookmark(tab.url, tab.title); }),
  renameBookmark: changing((url, title) => store.renameBookmark(url, String(title))),
  removeBookmark: changing(url => { if (store.data.bookmarks.some(b => b.url === url)) store.toggleBookmark(url); }),
  importBookmarks: async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'Bookmarks', extensions: ['html', 'htm'] }] });
    if (canceled) return {};
    try {
      const found = bookmarks.parse(await fs.promises.readFile(filePaths[0], 'utf8')).filter(b => isWeb(b.url));
      if (!found.length) return { error: 'No bookmarks were found in that file.' };
      const added = store.addBookmarks(found);
      pushState();
      return { added, known: found.length - added };
    } catch (error) { return { error: error.message }; }
  },
  exportBookmarks: () => saveAs('bookmarks.html', bookmarks.write(store.data.bookmarks)),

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

  chat: (mode, text, options) => { if (String(text).trim()) assistant.start(mode === 'do' ? 'do' : 'ask', String(text).trim(), options); },
  stop: () => assistant.stop(),
  reset: () => assistant.reset(),
  approve: (id, yes, always) => assistant.reply(id, yes, always),
  chats: query => active().private ? [] : chats.list(query),
  openChat: id => active().private ? null : assistant.open(id),
  removeChat: id => assistant.remove(id),
  exportChat: id => {
    const chat = chats.get(id);
    return chat ? saveAs(`${chat.title.replace(/[^\p{L}\p{N} ]/gu, '').trim().slice(0, 50) || 'conversation'}.md`, toMarkdown(chat)) : {};
  },
  copy: text => clipboard.writeText(String(text)),

  showDownload: id => downloads.show(id),
  cancelDownload: id => downloads.cancel(id),
  clearDownloads: () => downloads.clear(),
};

ipcMain.handle('ui', (event, name, ...args) => {
  if (event.sender !== window?.webContents || !Object.hasOwn(COMMANDS, name)) throw new Error('Not allowed');
  return COMMANDS[name](...args);
});

async function clearData() {
  const { response } = await dialog.showMessageBox(window, {
    message: 'Clear browsing data?', detail: 'This removes your history, assistant conversations, cookies and saved site data, and signs you out of websites. Bookmarks, shortcuts and settings stay.',
    buttons: ['Clear', 'Cancel'], defaultId: 1, cancelId: 1,
  });
  if (response) return false;
  store.data.history = [];
  tabs.closed = [];
  assistant.chat.private = true; // so a task that is still ending is not saved again
  assistant.reset();
  chats.clear();
  await web.clear(web.NORMAL);
  store.flush();
  ui('cleared');
  pushState();
  return true;
}

const menu = menus({ window: () => window, tabs: () => tabs, store: () => store, commands: COMMANDS, focusUi, ui, clearData });

// ---------- start ----------

function createWindow() {
  window = new BrowserWindow({
    width: 1360, height: 860, minWidth: 760, minHeight: 480, show: false,
    titleBarStyle: MAC ? 'hiddenInset' : 'default', trafficLightPosition: { x: 14, y: 13 },
    webPreferences: { preload: path.join(__dirname, 'ui-preload.js'), sandbox: true, contextIsolation: true },
  });
  window.webContents.on('will-navigate', e => e.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  tabs = new Tabs({ window, store, changed: pushState, menu: menu.page, closedLast: () => tabs.open(), privateDone: () => web.clear(web.PRIVATE).catch(console.error) });
  assistant = new Assistant({ tabs, store, chats, home: () => SEARCH[store.data.settings.search].home, send: event => ui('chat', event) });
  tabs.onPrivacyChange = () => { assistant.reset(); ui('boundary'); };
  tabs.found = (id, index, total) => ui('matches', { id, index, total });
  const saved = store.data.settings.startup === 'restore' ? [...store.data.tabs] : [], current = store.data.active;
  tabs.restore(saved, current);
  window.loadFile(path.join(__dirname, '../ui/index.html'));
  window.once('ready-to-show', () => window.show());
  window.on('resize', () => tabs.layout());
  for (const change of ['enter-full-screen', 'leave-full-screen']) window.on(change, () => ui('full', window.isFullScreen()));
  window.on('close', () => {
    assistant.stop();
    store.flush();
    chats.flush();
    for (const tab of tabs.list.splice(0)) tab.view?.webContents.close(); // views outlive their window otherwise
  });
  window.on('closed', () => { window = null; web.clear(web.PRIVATE).catch(console.error); });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });
  app.whenReady().then(() => {
    store = new Store(app.getPath('userData'));
    chats = new Chats(app.getPath('userData'));
    if (store.readOnly || chats.readOnly) {
      dialog.showErrorBox('Some changes will not be saved',
        'Agentic Browser could not safely read ' +
        [store.readOnly && 'browser settings and browsing data', chats.readOnly && 'saved conversations'].filter(Boolean).join(' and ') +
        '. The affected files will not be changed. Check file permissions and recovery copies before restarting.');
    }
    nativeTheme.themeSource = store.data.settings.theme;
    for (const partition of [web.NORMAL, web.PRIVATE]) web.setUp(partition, { window: () => window, downloads, settings: () => store.data.settings });
    menu.bar();
    createWindow();
    app.on('activate', () => { if (!window) createWindow(); });
  });
  app.on('window-all-closed', () => { if (!MAC) app.quit(); });
}

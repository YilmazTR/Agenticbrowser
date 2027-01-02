// The browser's tabs. Each page runs in its own locked-down view.
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { WebContentsView, shell, dialog } = require('electron');
const { isWeb } = require('./address');
const { NORMAL, PRIVATE } = require('./web');

const PREFS = {
  preload: path.join(__dirname, 'tab-preload.js'), nodeIntegrationInSubFrames: true, // the preload also reads embedded frames
  sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true,
};
const PAGES = { settings: 'Settings', history: 'History', bookmarks: 'Bookmarks' };

class Tabs {
  constructor({ window, store, changed, menu, closedLast, privateDone }) {
    Object.assign(this, { window, store, changed, menu, closedLast, privateDone });
    this.list = [];
    this.active = null;
    this.closed = [];
    this.bounds = { x: 0, y: 0, width: 0, height: 0 };
    this.next = 1;
  }

  get(id) { return this.list.find(t => t.id === id); }

  /** url may be empty for a new tab page. Background tabs load when first shown, unless load is set. */
  open({ url = '', title = '', activate = true, load = activate, opener = null, options = null, hidden = !!opener?.private } = {}) {
    const tab = { id: this.next++, url, title, page: '', private: hidden, favicon: '', loading: false, error: null, view: null, opener };
    const at = opener ? this.list.indexOf(opener) + 1 : this.list.length;
    this.list.splice(at || this.list.length, 0, tab);
    if (options) this.attach(tab, options);
    else if (url && load) this.go(tab, url);
    if (activate) this.show(tab); else this.update();
    return tab;
  }

  /** Show one of the browser's own pages, reusing its tab if it is already open. */
  openPage(page) {
    if (!Object.hasOwn(PAGES, page)) return;
    const blank = this.active && !this.active.url && !this.active.page && !this.active.private;
    const tab = this.list.find(t => t.page === page) || (blank ? this.active : this.open({ activate: false }));
    Object.assign(tab, { page, title: PAGES[page] });
    this.show(tab);
  }

  attach(tab, options) {
    const prefs = { ...PREFS, partition: tab.private ? PRIVATE : NORMAL };
    const view = new WebContentsView(options ? { ...options, webPreferences: { ...options.webPreferences, ...prefs } } : { webPreferences: prefs });
    tab.view = view;
    view.setBackgroundColor('#ffffff');
    view.setVisible(false);
    view.setBounds(this.bounds);
    this.window.contentView.addChildView(view);
    const wc = view.webContents;
    const sync = () => {
      if (wc.isDestroyed()) return;
      const url = wc.getURL();
      if (url && !tab.error) tab.url = url === 'about:blank' ? tab.url : url;
      tab.loading = wc.isLoading();
      this.update();
    };
    wc.on('did-start-loading', sync);
    wc.on('did-stop-loading', sync);
    wc.on('did-start-navigation', e => {
      if (!e.isMainFrame || e.isSameDocument) return;
      tab.error = null;
      tab.favicon = '';
    });
    wc.on('did-navigate', (_e, url) => {
      tab.documentId = randomUUID();
      tab.title = '';
      sync();
      if (isWeb(url) && !tab.private) this.store.visit(url, '');
    });
    wc.on('did-navigate-in-page', (_e, url, main) => {
      if (!main) return;
      tab.documentId = randomUUID();
      sync();
      if (isWeb(url) && !tab.private) this.store.visit(url, tab.title);
    });
    wc.on('page-title-updated', (_e, title) => {
      tab.title = title;
      if (!tab.private) this.store.rename(wc.getURL(), title);
      this.update();
    });
    wc.on('page-favicon-updated', (_e, icons) => {
      tab.favicon = icons.find(i => /^(https?:|data:image\/)/.test(i)) || '';
      this.update();
    });
    wc.on('did-fail-load', (_e, code, text, url, main) => {
      if (!main || code === -3) return; // -3: cancelled, for example because it became a download
      tab.url = url;
      tab.error = { code, text };
      this.update();
    });
    wc.on('render-process-gone', () => {
      tab.error = { code: 0, text: 'The page stopped working.' };
      this.update();
    });
    wc.on('will-navigate', e => this.leave(e, e.url));
    wc.on('will-redirect', e => { if (e.isMainFrame) this.leave(e, e.url); });
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (url && url !== 'about:blank' && !isWeb(url) && !url.startsWith('blob:')) {
        this.external(url);
        return { action: 'deny' };
      }
      return {
        action: 'allow', // keeps the link to the opening page, which sign-in windows need
        createWindow: made => this.open({ url, opener: tab, activate: disposition !== 'background-tab', options: made }).view.webContents,
      };
    });
    wc.on('context-menu', (_e, params) => this.menu(tab, params));
    wc.on('enter-html-full-screen', () => { this.full = tab; this.layout(); });
    wc.on('leave-html-full-screen', () => { this.full = null; this.layout(); });
    wc.on('zoom-changed', (_e, direction) => this.zoom(direction === 'in' ? 1 : -1));
    wc.on('will-prevent-unload', e => {
      const stay = dialog.showMessageBoxSync(this.window, {
        message: 'Leave this page?', detail: 'Changes you made may not be saved.', buttons: ['Leave', 'Stay'], cancelId: 1,
      });
      if (!stay) e.preventDefault();
    });
    wc.on('destroyed', () => { if (this.list.includes(tab)) this.remove(tab); }); // the page closed itself
  }

  leave(event, url) {
    if (isWeb(url) || /^(blob:|about:blank|data:)/.test(url)) return;
    event.preventDefault();
    this.external(url);
  }

  external(url) {
    if (!/^(mailto|tel):/i.test(url)) return;
    const no = dialog.showMessageBoxSync(this.window, {
      message: 'Open another app?', detail: url.slice(0, 300), buttons: ['Open', 'Cancel'], cancelId: 1, defaultId: 1,
    });
    if (!no) shell.openExternal(url);
  }

  go(tab, url) {
    if (!isWeb(url)) return;
    if (!tab.view) this.attach(tab);
    if (tab.page) tab.title = '';
    Object.assign(tab, { url, page: '', error: null });
    tab.view.webContents.loadURL(url).catch(() => {}); // failures arrive through did-fail-load
    this.update();
  }

  show(tab) {
    if (this.active && this.active.private !== tab.private) this.onPrivacyChange?.();
    this.active = tab;
    if (!tab.view && tab.url) this.go(tab, tab.url);
    this.layout();
    this.update();
    if (tab.view && !tab.error) tab.view.webContents.focus();
  }

  close(tab) {
    if (tab.url && !tab.private) this.closed.push({ url: tab.url, title: tab.title });
    this.remove(tab);
  }

  remove(tab) {
    const at = this.list.indexOf(tab);
    if (at < 0) return;
    this.list.splice(at, 1);
    if (this.full === tab) this.full = null;
    if (tab.view) {
      this.window.contentView.removeChildView(tab.view);
      if (!tab.view.webContents?.isDestroyed()) tab.view.webContents?.close();
    }
    if (tab.private && !this.list.some(t => t.private)) this.privateDone();
    if (!this.list.length) return this.closedLast();
    if (this.active === tab) {
      const next = (this.list.includes(tab.opener) && tab.opener) || this.list[Math.min(at, this.list.length - 1)];
      this.show(next);
    } else this.update();
  }

  reopen() {
    const last = this.closed.pop();
    if (last) this.open(last);
  }

  zoom(change) {
    const wc = this.active?.view?.webContents;
    if (wc) wc.setZoomLevel(change === 0 ? 0 : Math.max(-4, Math.min(5, wc.getZoomLevel() + change / 2)));
  }

  layout() {
    const [width, height] = this.window.getContentSize();
    for (const tab of this.list) {
      if (!tab.view) continue;
      tab.view.setVisible(tab === this.active && !!tab.url && !tab.error);
      if (tab === this.active) tab.view.setBounds(this.full === tab ? { x: 0, y: 0, width, height } : this.bounds);
    }
  }

  update() {
    this.layout();
    const kept = this.list.filter(t => t.url && !t.private);
    this.store.data.tabs = kept.map(t => ({ url: t.url, title: t.title }));
    this.store.data.active = Math.max(0, kept.indexOf(this.active));
    this.store.save();
    this.changed();
  }

  state() {
    return {
      active: this.active?.id,
      tabs: this.list.map(({ id, url, title, page, private: hidden, favicon, loading, error, view, documentId }) => {
        const nav = view && !view.webContents.isDestroyed() && view.webContents.navigationHistory;
        return { id, url, title, page, private: hidden, favicon, loading, error, documentId, back: !!nav && nav.canGoBack(), forward: !!nav && nav.canGoForward() };
      }),
    };
  }
}

module.exports = { Tabs };

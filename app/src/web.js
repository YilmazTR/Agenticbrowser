// Web sessions: what sites may do, and where downloads go. Private tabs use a second session kept only in memory.
const fs = require('node:fs');
const path = require('node:path');
const { app, session, dialog, shell } = require('electron');

const NORMAL = 'persist:web', PRIVATE = 'private';
const NEEDS_CONSENT = { media: 'use your camera or microphone', geolocation: 'know your location', notifications: 'show notifications', 'clipboard-read': 'read your clipboard' };
const HARMLESS = ['fullscreen', 'clipboard-sanitized-write', 'pointerLock'];

class Downloads {
  constructor(changed) {
    this.list = [];
    this.changed = changed;
  }

  add(item, ask) {
    const entry = { id: Date.now() + Math.random(), item, path: '', name: path.basename(item.getFilename()) || 'download', state: 'progressing', percent: null };
    const folder = app.getPath('downloads'), { name, ext } = path.parse(entry.name);
    let file = path.join(folder, name + ext);
    for (let n = 1; fs.existsSync(file) || this.list.some(d => d.path === file && d.state === 'progressing'); n++) file = path.join(folder, `${name} (${n})${ext}`);
    if (ask) item.setSaveDialogOptions({ defaultPath: file });
    else {
      item.setSavePath(file);
      Object.assign(entry, { path: file, name: path.basename(file) });
    }
    this.list.unshift(entry);
    item.on('updated', () => {
      entry.percent = item.getTotalBytes() ? Math.round(100 * item.getReceivedBytes() / item.getTotalBytes()) : null;
      this.changed();
    });
    item.once('done', (_event, state) => {
      const saved = item.getSavePath();
      if (saved) Object.assign(entry, { path: saved, name: path.basename(saved) });
      entry.state = state;
      this.changed();
    });
    this.changed();
  }

  find(id) { return this.list.find(d => d.id === id); }
  show(id) { const d = this.find(id); if (d?.state === 'completed') shell.showItemInFolder(d.path); }
  cancel(id) { this.find(id)?.item.cancel(); }
  clear() { this.list = this.list.filter(d => d.state === 'progressing'); this.changed(); }
  state() { return this.list.map(({ id, name, state, percent }) => ({ id, name, state, percent })); }
}

function setUp(partition, { window, downloads, settings }) {
  const web = session.fromPartition(partition);
  // Sites should see the ordinary Chromium this is, not an unknown app.
  web.setUserAgent(web.getUserAgent().replace(/\s(Electron|agentic-browser|Agentic Browser|AgenticBrowser)\/\S+/gi, ''));
  const decided = new Map();
  web.setPermissionRequestHandler(async (_wc, permission, done, details) => {
    if (HARMLESS.includes(permission)) return done(true);
    if (!Object.hasOwn(NEEDS_CONSENT, permission)) return done(false);
    let site;
    try { site = new URL(details.requestingUrl).host; } catch { return done(false); }
    const key = `${site} ${permission}`;
    if (!decided.has(key)) {
      const { response } = await dialog.showMessageBox(window(), {
        message: `Let ${site} ${NEEDS_CONSENT[permission]}?`, detail: 'Your choice lasts until you quit the browser.', buttons: ['Allow', "Don't allow"], defaultId: 1, cancelId: 1,
      });
      decided.set(key, response === 0);
    }
    return done(decided.get(key));
  });
  web.setPermissionCheckHandler((_wc, permission, origin) => {
    if (HARMLESS.includes(permission)) return true;
    try { return decided.get(`${new URL(origin).host} ${permission}`) === true; } catch { return false; }
  });
  web.on('will-download', (_event, item) => downloads.add(item, settings().askSave));
}

async function clear(partition) {
  const web = session.fromPartition(partition);
  await Promise.all([web.clearStorageData(), web.clearCache(), web.clearAuthCache()]);
}

module.exports = { NORMAL, PRIVATE, Downloads, setUp, clear };

// Settings, bookmarks, history and open tabs, kept in one file on this computer.
const fs = require('node:fs');
const path = require('node:path');

const EMPTY = { settings: { model: '', search: 'brave', sidebar: true }, bookmarks: [], history: [], tabs: [], active: 0 };

class Store {
  constructor(folder) {
    this.file = path.join(folder, 'browser-data.json');
    this.data = structuredClone(EMPTY);
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const key of Object.keys(EMPTY)) if (typeof saved[key] === typeof EMPTY[key]) this.data[key] = saved[key];
      this.data.settings = { ...EMPTY.settings, ...saved.settings };
    } catch (error) {
      if (error.code !== 'ENOENT') try { fs.renameSync(this.file, this.file + '.damaged'); } catch { /* keep going */ }
    }
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 500);
  }

  flush() {
    clearTimeout(this.timer);
    fs.writeFileSync(this.file + '.new', JSON.stringify(this.data), { mode: 0o600 });
    fs.renameSync(this.file + '.new', this.file);
  }

  visit(url, title) {
    const { history } = this.data;
    const old = history.findIndex(h => h.url === url);
    const count = old >= 0 ? history.splice(old, 1)[0].count : 0;
    history.unshift({ url, title: title || url, count: count + 1, time: Date.now() });
    history.length = Math.min(history.length, 3000);
    this.save();
  }

  rename(url, title) {
    const entry = this.data.history.find(h => h.url === url);
    if (entry) { entry.title = title; this.save(); }
  }

  toggleBookmark(url, title) {
    const { bookmarks } = this.data;
    const at = bookmarks.findIndex(b => b.url === url);
    if (at >= 0) bookmarks.splice(at, 1); else bookmarks.push({ url, title: title || url });
    this.save();
  }

  suggest(text) {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    const seen = new Set();
    return [...this.data.bookmarks, ...this.data.history]
      .filter(e => words.every(w => (e.url + ' ' + e.title).toLowerCase().includes(w)) && !seen.has(e.url) && seen.add(e.url))
      .slice(0, 8).map(({ url, title }) => ({ url, title }));
  }
}

module.exports = { Store };

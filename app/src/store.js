// Settings, bookmarks, history, open tabs and conversations, kept in files on this computer.
const fs = require('node:fs');
const path = require('node:path');
const { isWeb, SEARCH } = require('./address');

const MAX_HISTORY = 3000, MAX_CHATS = 200, MAX_SHORTCUTS = 50;
const SETTINGS = { model: '', search: 'brave', sidebar: true, theme: 'system', startup: 'restore', askSave: false, keepChats: true };
const CHOICES = { search: Object.keys(SEARCH), theme: ['system', 'light', 'dark'], startup: ['restore', 'new'] };
const EMPTY = { settings: SETTINGS, bookmarks: [], history: [], shortcuts: [], tabs: [], active: 0 };

/** One JSON file, written shortly after a change and never left half-written. */
class File {
  constructor(file, empty) {
    this.file = file;
    this.data = structuredClone(empty);
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const key of Object.keys(empty))
        if (typeof saved[key] === typeof empty[key] && Array.isArray(saved[key]) === Array.isArray(empty[key])) this.data[key] = saved[key];
    } catch (error) {
      if (error.code !== 'ENOENT') try { fs.renameSync(file, file + '.damaged'); } catch { /* keep going */ }
    }
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 500);
  }

  flush() {
    clearTimeout(this.timer);
    try {
      fs.writeFileSync(this.file + '.new', JSON.stringify(this.data), { mode: 0o600 });
      fs.renameSync(this.file + '.new', this.file);
    } catch (error) { console.error('Could not save', this.file, error.message); } // a full disk should not stop browsing
  }
}

const words = text => String(text).toLowerCase().split(/\s+/).filter(Boolean);
const searchable = new WeakMap();
function matches(entry, wanted) {
  if (!wanted.length) return true;
  let row = searchable.get(entry);
  if (!row || row.url !== entry.url || row.title !== entry.title) {
    row = { url: entry.url, title: entry.title, text: `${entry.url} ${entry.title}`.toLowerCase() };
    searchable.set(entry, row);
  }
  return wanted.every(w => row.text.includes(w));
}

class Store extends File {
  constructor(folder) {
    super(path.join(folder, 'browser-data.json'), EMPTY);
    const saved = this.data.settings;
    this.data.settings = { ...SETTINGS };
    this.set(saved);
  }

  /** Apply known settings with allowed values; ignore the rest. */
  set(change) {
    const { settings } = this.data;
    for (const [key, value] of Object.entries(change || {}))
      if (Object.hasOwn(SETTINGS, key) && typeof value === typeof SETTINGS[key] && (!CHOICES[key] || CHOICES[key].includes(value))) settings[key] = value;
    this.save();
  }

  visit(url, title) {
    const { history } = this.data;
    const old = history.findIndex(h => h.url === url);
    const count = old >= 0 ? history.splice(old, 1)[0].count : 0;
    history.unshift({ url, title: title || url, count: count + 1, time: Date.now() });
    history.length = Math.min(history.length, MAX_HISTORY);
    this.save();
  }

  rename(url, title) {
    const entry = this.data.history.find(h => h.url === url);
    if (entry) { entry.title = title; this.save(); }
  }

  searchHistory(text) {
    const wanted = words(text), results = [];
    for (const entry of this.data.history) {
      if (matches(entry, wanted)) results.push(entry);
      if (results.length === 300) break;
    }
    return results;
  }

  forget(url) { this.data.history = this.data.history.filter(h => h.url !== url); this.save(); }

  toggleBookmark(url, title) {
    const { bookmarks } = this.data;
    const at = bookmarks.findIndex(b => b.url === url);
    if (at >= 0) bookmarks.splice(at, 1); else bookmarks.push({ url, title: title || url });
    this.save();
  }

  renameBookmark(url, title) {
    const entry = this.data.bookmarks.find(b => b.url === url);
    if (entry && title.trim()) { entry.title = title.trim().slice(0, 300); this.save(); }
  }

  /** Returns how many were new. */
  addBookmarks(list) {
    const known = new Set(this.data.bookmarks.map(b => b.url));
    const fresh = list.filter(b => isWeb(b.url) && !known.has(b.url) && known.add(b.url));
    this.data.bookmarks.push(...fresh);
    this.save();
    return fresh.length;
  }

  setShortcuts(list) {
    this.data.shortcuts = (Array.isArray(list) ? list : []).slice(0, MAX_SHORTCUTS)
      .map(s => ({ name: String(s.name || '').trim().replace(/^\/+/, '').replace(/\s+/g, '-').slice(0, 30), mode: s.mode === 'do' ? 'do' : 'ask', text: String(s.text || '').trim().slice(0, 2000) }))
      .filter(s => s.name && s.text);
    this.save();
  }

  suggest(text) {
    const wanted = words(text), seen = new Set();
    const results = [];
    for (const group of [this.data.bookmarks, this.data.history]) for (const entry of group) {
      if (seen.has(entry.url) || !matches(entry, wanted)) continue;
      seen.add(entry.url);
      results.push({ url: entry.url, title: entry.title });
      if (results.length === 8) return results;
    }
    return results;
  }
}

/** Saved conversations with the assistant, newest first. */
class Chats extends File {
  constructor(folder) { super(path.join(folder, 'conversations.json'), { chats: [] }); }

  put(chat) {
    this.data.chats = [chat, ...this.data.chats.filter(c => c.id !== chat.id)].slice(0, MAX_CHATS);
    this.save();
  }

  get(id) { return this.data.chats.find(c => c.id === id); }
  remove(id) { this.data.chats = this.data.chats.filter(c => c.id !== id); this.save(); }
  clear() { this.data.chats = []; this.flush(); }
  list(query = '') {
    const terms = words(query);
    return this.data.chats.filter(chat => {
      if (!terms.length) return true;
      const content = [chat.title, ...chat.items.map(item => item.type === 'sources'
        ? item.pages.map(p => p.title + ' ' + p.address).join(' ')
        : item.text)].join(' ').toLowerCase();
      return terms.every(term => content.includes(term));
    }).map(({ id, title, time }) => ({ id, title, time }));
  }
}

module.exports = { Store, Chats };

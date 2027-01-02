/* The browser's interface. Page titles, addresses and model replies are untrusted, so they are only ever set as text. */
const $ = id => document.getElementById(id);
const call = window.browser.call;
let state = { tabs: [], bookmarks: [], recent: [], downloads: [], shortcuts: [], settings: {} };
let busy = false, ready = false;

function make(tag, props = {}, ...children) {
  const { data, ...rest } = props;
  const el = Object.assign(document.createElement(tag), rest);
  Object.assign(el.dataset, data);
  el.append(...children.filter(c => c !== null && c !== undefined));
  return el;
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#' + name);
  svg.append(use);
  return svg;
}
const setIcon = (button, name) => button.querySelector('use').setAttribute('href', '#' + name);
const current = () => state.tabs.find(t => t.id === state.active) || {};
const host = url => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return url; } };

// ---------- tabs, toolbar and built-in pages ----------

let shownTab, shownUrl, lastHome = '', lastPage = '', full = false;
const tabNodes = new Map();

function renderTabs() {
  const strip = $('tabs'), ids = new Set(state.tabs.map(t => t.id));
  for (const [id, cached] of tabNodes) if (!ids.has(id)) {
    cached.node.remove();
    tabNodes.delete(id);
  }
  state.tabs.forEach((t, i) => {
    const title = t.title || (t.url ? host(t.url) : t.private ? 'Private tab' : 'New tab');
    const key = JSON.stringify([title, t.loading, t.favicon, t.pinned, t.muted, t.audible, t.id === state.working]);
    const cached = tabNodes.get(t.id);
    if (cached?.key === key) {
      if (strip.children[i] !== cached.node) strip.insertBefore(cached.node, strip.children[i] || null);
      if (cached.node.getAttribute('aria-selected') !== String(t.id === state.active)) cached.node.setAttribute('aria-selected', t.id === state.active);
      return;
    }
    const picture = t.private ? icon('private') : t.pinned ? icon('pin') : t.favicon && !t.loading ? make('img', { src: t.favicon, alt: '', onerror() { this.replaceWith(make('i', { className: 'dot' })); } })
      : t.private && !t.loading ? icon('private') : make('i', { className: 'dot' });
    const close = make('button', { className: 'icon', title: 'Close tab', onclick: e => { e.stopPropagation(); call('close', t.id); } }, icon('x'));
    const tab = make('div', {
      className: `tab${t.loading ? ' loading' : ''}${t.id === state.working ? ' working' : ''}`, title, tabIndex: 0, draggable: true,
      onclick: () => call('show', t.id),
      oncontextmenu: e => { e.preventDefault(); call('tabMenu', t.id); },
      onauxclick: e => { if (e.button === 1) call('close', t.id); },
      onkeydown: e => { if (e.target === tab && (e.key === 'Enter' || e.key === ' ')) call('show', t.id); },
      ondragstart: e => e.dataTransfer.setData('text/tab', t.id),
      ondragover: e => e.preventDefault(),
      ondrop: e => { const id = Number(e.dataTransfer.getData('text/tab')); if (id) call('move', id, t.id); },
    }, picture, make('span', { textContent: title }), t.muted || t.audible ? make('button', {
      className: 'icon audio', title: t.muted ? 'Unmute tab' : 'Mute tab', onclick: e => { e.stopPropagation(); call('mute', t.id); },
    }, icon(t.muted ? 'muted' : 'sound')) : null, close);
    tab.classList.toggle('pinned', t.pinned);
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', t.id === state.active);
    cached?.node.remove();
    strip.insertBefore(tab, strip.children[i] || null);
    tabNodes.set(t.id, { key, node: tab });
  });
  if (shownTab !== state.active) tabNodes.get(state.active)?.node.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  renderShelf();
}

let shelfKey = '';
const compact = () => matchMedia('(max-width: 990px)').matches;
function shelf(open) {
  $('shelf').hidden = !open;
  $('shelf-toggle').setAttribute('aria-expanded', open);
  $('tab-query').value = '';
  if (open) { renderShelf(); $('tab-query').focus(); }
  else { shelfKey = ''; $('shelf-list').replaceChildren(); }
}
function renderShelf() {
  if ($('shelf').hidden) return;
  const hidden = current().private;
  const query = $('tab-query').value.trim().toLowerCase();
  const words = query.split(/\s+/);
  const match = t => words.every(w => (t.title + ' ' + t.url).toLowerCase().includes(w));
  const open = state.tabs.filter(t => t.private === hidden && match(t));
  const closed = hidden ? [] : (state.closed || []).filter(match);
  const key = JSON.stringify([query, state.active, open.map(t => [t.id, t.title, t.url, t.pinned, t.muted, t.audible]), closed]);
  if (shelfKey === key) return;
  shelfKey = key;
  const list = $('shelf-list');
  const rows = [];
  function group(label, tabs, recent = false) {
    if (!tabs.length) return;
    rows.push(make('h2', { textContent: label + ' · ' + tabs.length }));
    for (const t of tabs) {
      const title = t.title || (t.url ? host(t.url) : hidden ? 'Private tab' : 'New tab');
      const jump = make('button', { className: 'jump', title: t.url || title, onclick: () => {
        if (compact()) shelf(false);
        call(recent ? 'reopen' : 'show', t.id);
      } }, make('span', { textContent: title }), make('small', { textContent: recent ? 'Reopen · ' + host(t.url) : host(t.url) }));
      const row = make('div', { className: 'shelf-row' + (t.id === state.active ? ' active' : '') }, jump);
      const action = (name, title, symbol, pressed) => {
        const el = make('button', { className: 'icon', title, onclick: () => call(name, t.id) }, icon(symbol));
        if (pressed !== undefined) el.setAttribute('aria-pressed', pressed);
        row.append(el);
      };
      if (!recent) {
        action('pin', t.pinned ? 'Unpin tab' : 'Pin tab', 'pin', t.pinned);
        action('mute', t.muted ? 'Unmute tab' : 'Mute tab', t.muted ? 'muted' : 'sound', t.muted);
        action('close', 'Close tab', 'x');
      }
      rows.push(row);
    }
  }
  group('Pinned', open.filter(t => t.pinned));
  group(hidden ? 'Private tabs' : 'Open tabs', open.filter(t => !t.pinned));
  group('Recently closed', closed, true);
  list.replaceChildren(...(rows.length ? rows : [make('p', { className: 'hint', textContent: 'No matching tabs.' })]));
}
$('shelf-toggle').onclick = () => shelf($('shelf').hidden);
$('shelf-close').onclick = () => shelf(false);
$('shelf-new').onclick = () => { if (compact()) shelf(false); call('newTab', !!current().private); };
$('tab-query').oninput = renderShelf;
$('shelf').onkeydown = e => {
  if (e.key === 'Escape') { shelf(false); call('focusPage'); }
  if (e.key === 'Enter' && e.target === $('tab-query')) $('shelf-list').querySelector('.jump')?.click();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const items = [$('tab-query'), ...$('shelf-list').querySelectorAll('.jump')];
    items[(items.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  }
};

function places(title, list) {
  if (!list.length) return [];
  return [make('h2', { textContent: title }), ...list.map(p => make('button', { className: 'place', onclick: () => call('go', p.url) },
    make('b', { textContent: p.title }), make('span', { textContent: host(p.url) })))];
}

function render() {
  const tab = current();
  if (shownTab !== tab.id || shownUrl !== tab.url) resetFind();
  $('show-chats').hidden = !!tab.private;
  updateChoices();
  renderTabs();
  document.body.classList.toggle('full', !navigator.userAgent.includes('Mac') || full);
  document.body.classList.toggle('private', !!tab.private);
  $('go-back').disabled = !tab.back;
  $('go-forward').disabled = !tab.forward;
  $('go-reload').disabled = !tab.url;
  setIcon($('go-reload'), tab.loading ? 'x' : 'reload');
  $('go-reload').title = tab.loading ? 'Stop' : 'Reload';
  if (shownTab !== tab.id || (shownUrl !== tab.url && document.activeElement !== $('address'))) $('address').value = tab.url || '';
  shownTab = tab.id;
  shownUrl = tab.url;
  $('star-button').disabled = !tab.url;
  $('star-button').classList.toggle('on', state.bookmarks.some(b => b.url === tab.url));
  const insecure = /^http:/.test(tab.url || '') && !/^(localhost|127\.|\[::1\])/.test(host(tab.url));
  $('site').hidden = !insecure && !tab.private;
  $('site').className = insecure ? 'bad' : '';
  $('site').textContent = insecure ? 'Not secure' : 'Private';
  $('site').title = insecure ? 'This site does not encrypt what you send or receive.' : 'This tab is not added to your history.';
  $('home').hidden = !!tab.url || !!tab.page;
  $('home-title').textContent = tab.private ? 'Private tab' : 'Where to?';
  $('private-note').hidden = !tab.private;
  $('home-lists').hidden = !!tab.private;
  renderPage(tab.url ? '' : tab.page || '');
  $('failed').hidden = !tab.error;
  if (tab.error) $('failed-text').textContent = `${host(tab.url)}: ${explain(tab.error)}`;
  const home = !tab.url && !tab.page && !tab.private && JSON.stringify([state.bookmarks, state.recent]);
  if (home && home !== lastHome) {
    lastHome = home;
    $('home-lists').replaceChildren(...places('Bookmarks', state.bookmarks), ...places('Visited often', state.recent));
  }
  $('page').classList.toggle('working', state.working === tab.id);
  $('assistant').hidden = !state.settings.sidebar;
  $('toggle').setAttribute('aria-pressed', !!state.settings.sidebar);
  $('downloads').hidden = !state.downloads.length;
  $('downloads').replaceChildren(...state.downloads.map(d => {
    const going = d.state === 'progressing';
    const label = going ? (d.percent === null ? 'downloading' : `${d.percent}%`) : d.state === 'completed' ? 'saved' : 'not finished';
    return make('div', { className: 'download' }, `${d.name} · ${label}`, going ? make('button', { className: 'text', textContent: 'Cancel', onclick: () => call('cancelDownload', d.id) })
      : d.state === 'completed' ? make('button', { className: 'text', textContent: 'Show in folder', onclick: () => call('showDownload', d.id) }) : null);
  }), make('button', { className: 'icon', title: 'Clear finished downloads', onclick: () => call('clearDownloads') }, icon('x')));
  reportBounds();
}

function explain({ code, text }) {
  if (code === -105) return 'no site was found at this address. Check the spelling.';
  if (code === -106) return 'this computer is not connected to the internet.';
  if (code === -102) return 'the site refused the connection.';
  if (code === -7 || code === -118) return 'the site took too long to answer.';
  if (code <= -200 && code > -300) return 'the site’s security certificate is not valid, so the page was blocked to protect you.';
  return text;
}

let previousBounds;
function reportBounds() {
  const r = $('page').getBoundingClientRect(), top = $('page').classList.contains('working') ? 3 : 0;
  const bounds = { x: r.x, y: r.y + top, width: r.width, height: r.height - top };
  if (previousBounds && Object.keys(bounds).every(k => bounds[k] === previousBounds[k])) return;
  previousBounds = bounds;
  call('bounds', bounds);
}
new ResizeObserver(reportBounds).observe($('page'));

$('new-tab').onclick = () => call('newTab');
$('go-back').onclick = () => call('back');
$('go-forward').onclick = () => call('forward');
$('go-reload').onclick = () => call(current().loading ? 'stopLoading' : 'reload');
$('retry').onclick = () => call('reload');
$('star-button').onclick = () => call('bookmark');
$('toggle').onclick = () => {
  if (compact() && !$('shelf').hidden) { shelf(false); if (state.settings.sidebar) return; }
  call('settings', { sidebar: !state.settings.sidebar });
};
$('menu-button').onclick = () => call('mainMenu');
$('address').onfocus = e => e.target.select();
$('address').oninput = async e => {
  const text = e.target.value;
  const found = text.trim() ? await call('suggest', text) : [];
  if (text === $('address').value) $('suggestions').replaceChildren(...found.map(f => make('option', { value: f.url, label: f.title })));
};
$('address').onkeydown = e => { if (e.key === 'Escape') { e.target.value = current().url || ''; call('focusPage'); } };
$('address-form').onsubmit = e => { e.preventDefault(); const text = $('address').value; $('address').blur(); call('go', text); };
$('home-form').onsubmit = e => { e.preventDefault(); call('go', $('home-text').value); $('home-text').value = ''; };

let found = '', findTimer;
function searchPage(forward = true) {
  clearTimeout(findTimer);
  const text = $('find-text').value;
  $('match-count').textContent = '';
  call('find', text, text === found, forward, $('match-case').checked, state.active);
  found = text;
}
function resetFind() {
  clearTimeout(findTimer);
  $('find').hidden = true;
  $('find-text').value = found = '';
  $('match-count').textContent = '';
}
$('find-text').oninput = () => {
  clearTimeout(findTimer);
  findTimer = setTimeout(searchPage, 110);
};
$('match-case').onchange = () => { found = ''; searchPage(); };
$('find-prev').onclick = () => searchPage(false);
$('find').onsubmit = e => { e.preventDefault(); searchPage(); };
function closeFind() { resetFind(); call('find', '', false, true, false, state.active); call('focusPage'); }
$('find-close').onclick = closeFind;
$('find').onkeydown = e => {
  if (e.key === 'Escape') closeFind();
  if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); searchPage(false); }
};

// ---------- settings, history and bookmarks ----------

const button = (text, onclick, props = {}) => make('button', { textContent: text, onclick, ...props });
const removeButton = (title, onclick) => make('button', { className: 'icon', title, onclick }, icon('x'));

function renderPage(name) {
  for (const page of ['settings', 'history', 'bookmarks']) $(page).hidden = page !== name;
  const key = name === 'settings' ? JSON.stringify([state.settings, state.shortcuts]) : name === 'bookmarks' ? JSON.stringify(state.bookmarks) : '';
  if (lastPage === name + key) return;
  const opened = !lastPage.startsWith(name) || !name;
  lastPage = name + key;
  if (name === 'settings') renderSettings();
  if (name === 'bookmarks') { if (opened) { $('bookmark-text').value = ''; $('bookmark-result').textContent = ''; } renderBookmarks(); }
  if (name === 'history' && opened) { $('history-text').value = ''; renderHistory(); }
}

function renderSettings() {
  for (const el of document.querySelectorAll('[data-setting]')) el[el.type === 'checkbox' ? 'checked' : 'value'] = state.settings[el.dataset.setting];
  $('version').textContent = `Agentic Browser ${state.version}`;
  $('shortcut-list').replaceChildren(...state.shortcuts.map(s => make('div', { className: 'entry' },
    make('div', {}, make('b', { textContent: '/' + s.name }), make('small', { textContent: `${s.mode === 'do' ? 'Task: ' : ''}${s.text}` })),
    removeButton(`Delete /${s.name}`, () => call('shortcuts', state.shortcuts.filter(x => x !== s))))));
}
for (const el of document.querySelectorAll('[data-setting]'))
  el.onchange = () => call('settings', { [el.dataset.setting]: el.type === 'checkbox' ? el.checked : el.value });
$('shortcut-form').onsubmit = e => {
  e.preventDefault();
  const made = { name: $('shortcut-name').value, mode: $('shortcut-mode').value, text: $('shortcut-text').value };
  call('shortcuts', [...state.shortcuts.filter(s => s.name !== made.name.trim()), made]);
  e.target.reset();
};
$('clear-data').onclick = () => call('clearData');

const day = time => new Date(time).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
async function renderHistory() {
  const text = $('history-text').value, list = await call('history', text);
  if (text !== $('history-text').value) return;
  const out = [];
  let last = '';
  for (const h of list) {
    if (day(h.time) !== last) out.push(make('h2', { textContent: last = day(h.time) }));
    out.push(make('div', { className: 'entry' },
      make('time', { textContent: new Date(h.time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) }),
      make('button', { className: 'place', title: h.url, onclick: () => call('go', h.url) }, make('b', { textContent: h.title }), make('span', { textContent: host(h.url) })),
      removeButton('Delete from history', async () => { await call('forget', h.url); renderHistory(); })));
  }
  $('history-list').replaceChildren(...(out.length ? out : [make('p', { className: 'hint', textContent: text ? 'Nothing in your history matches.' : 'Pages you visit will be listed here.' })]));
}
$('history-text').oninput = renderHistory;

function renderBookmarks() {
  const wanted = $('bookmark-text').value.toLowerCase();
  const list = state.bookmarks.filter(b => `${b.title} ${b.url}`.toLowerCase().includes(wanted));
  $('bookmark-list').replaceChildren(...(list.length ? list.map(b => {
    const row = make('div', { className: 'entry' },
      make('button', { className: 'place', title: b.url, onclick: () => call('go', b.url) }, make('b', { textContent: b.title }), make('span', { textContent: host(b.url) })),
      button('Rename', () => {
        const box = make('input', { value: b.title, onkeydown: e => { if (e.key === 'Enter') box.blur(); if (e.key === 'Escape') { box.value = b.title; box.blur(); } },
          onblur: () => { if (box.value.trim() && box.value !== b.title) call('renameBookmark', b.url, box.value); else renderBookmarks(); } });
        box.setAttribute('aria-label', 'Bookmark name');
        row.replaceChildren(box);
        box.select();
      }, { className: 'text' }),
      removeButton('Delete bookmark', () => call('removeBookmark', b.url)));
    return row;
  }) : [make('p', { className: 'hint', textContent: wanted ? 'No bookmarks match.' : 'Use the star in the address bar to keep a page here, or import bookmarks exported from another browser.' })]));
}
$('bookmark-text').oninput = renderBookmarks;
$('import').onclick = async () => {
  const r = await call('importBookmarks');
  if (r.error) $('bookmark-result').textContent = r.error;
  else if (r.added !== undefined) $('bookmark-result').textContent = `Added ${r.added}.${r.known ? ` ${r.known} were already here.` : ''}`;
};
$('export').onclick = async () => { const r = await call('exportBookmarks'); $('bookmark-result').textContent = r.error || (r.saved ? `Saved as ${r.saved}.` : ''); };

// ---------- assistant ----------

const chat = $('chat');
let answer = null, answerText = '', quote = '';

function add(el) {
  const near = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80;
  chat.querySelector('.status')?.remove();
  chat.append(el);
  if (near) chat.scrollTop = chat.scrollHeight;
  return el;
}

/** Shows simple Markdown as elements. Anything unknown stays plain text. */
function format(text) {
  const inline = line => line.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map(s =>
    /^\*\*.+\*\*$/.test(s) ? make('b', { textContent: s.slice(2, -2) }) : /^`.+`$/.test(s) ? make('code', { textContent: s.slice(1, -1) }) : s);
  const out = [];
  let list = null, code = null;
  for (const line of text.split('\n')) {
    if (line.trim().startsWith('```')) { if (code) code = null; else out.push(make('pre', {}, code = make('code'))); list = null; continue; }
    if (code) { code.append(line + '\n'); continue; }
    const bullet = line.match(/^\s*(?:[-*•]|(\d+)[.)])\s+(.*)/);
    if (bullet) {
      const tag = bullet[1] ? 'OL' : 'UL';
      if (list?.tagName !== tag) out.push(list = make(tag, bullet[1] ? { start: Number(bullet[1]) } : {}));
      list.append(make('li', {}, ...inline(bullet[2])));
      continue;
    }
    if (!line.trim()) continue;
    list = null;
    const heading = line.match(/^#{1,6}\s+(.*)/);
    out.push(heading ? make('h3', {}, ...inline(heading[1])) : make('p', {}, ...inline(line)));
  }
  return out;
}

const BUILT_IN = [
  { name: 'summarize', label: 'Summarize this page', mode: 'ask', text: 'Summarize this page in a few short points.' },
  { name: 'facts', label: 'List the key facts and figures', mode: 'ask', text: 'List the key facts and figures on this page.' },
  { name: 'explain', label: 'Explain this page simply', mode: 'ask', text: 'Explain this page in simple words, as if to someone new to the subject.' },
  { name: 'compare', label: 'Compare my open tabs', mode: 'ask', scope: 'tabs', text: 'Compare the open pages: what do they have in common, and how do they differ?' },
];
const shortcuts = () => [...state.shortcuts.map(s => ({ ...s, label: s.text })), ...BUILT_IN.filter(b => !state.shortcuts.some(s => s.name === b.name))];

function run(shortcut) {
  setMode(shortcut.mode);
  send(shortcut.text, { scope: $('scope').value === 'selected' ? 'selected' : shortcut.scope || 'page' });
}

function welcome() {
  const idea = (label, onclick) => make('button', { textContent: label, onclick });
  chat.replaceChildren(make('div', { className: 'empty' }, 'Ask about the page you’re on, or give me a task to do in the browser. I check with you before I click or type. Type / for shortcuts.',
    ...BUILT_IN.filter(b => b.name !== 'explain').map(b => idea(b.label, () => run(b))),
    idea('Do a task for me', () => { setMode('do'); $('prompt').focus(); })));
}

const mode = () => document.querySelector('[name=mode]:checked').value;
const selected = new Set();
let choiceKey = '';
function updateChoices() {
  const hidden = current().private;
  const choices = state.tabs.filter(t => t.documentId && t.url && !t.loading && !t.error && t.private === hidden);
  for (const id of selected) if (!choices.some(t => t.documentId === id)) selected.delete(id);
  $('sources').hidden = mode() !== 'ask' || $('scope').value !== 'selected';
  if ($('sources').hidden) { choiceKey = ''; return; }
  const key = JSON.stringify([choices.map(t => [t.documentId, t.title]), [...selected]]);
  if (choiceKey === key) return;
  choiceKey = key;
  const rows = choices.map(t => {
    const input = make('input', { type: 'checkbox', checked: selected.has(t.documentId), disabled: selected.size >= 8 && !selected.has(t.documentId) });
    input.onchange = () => {
      if (input.checked) selected.add(t.documentId); else selected.delete(t.documentId);
      for (const box of $('choices').querySelectorAll('input')) box.disabled = selected.size >= 8 && !box.checked;
    };
    return make('label', { title: t.url }, input, make('span', { textContent: (t.title || host(t.url)) + ' · ' + host(t.url) }));
  });
  $('choices').replaceChildren(...(rows.length ? rows : ['Open a web page to select it here.']));
}
function setMode(value) {
  document.querySelector(`[name=mode][value=${value}]`).checked = true;
  $('prompt').placeholder = value === 'do' ? 'For example: find the opening hours of Halifax Central Library' : $('scope').value === 'tabs' ? 'Ask about your open tabs' : $('scope').value === 'none' ? 'Ask anything' : 'Ask anything about this page';
  $('scope').hidden = value === 'do';
  if ($('scope').value === 'selected' && value === 'ask') $('prompt').placeholder = 'Ask about the checked tabs';
  updateChoices();
}
$('scope').onchange = () => setMode(mode());
$('modes').onchange = () => setMode(mode());

function setQuote(text) {
  quote = text;
  $('quote').hidden = !text;
  $('quote').firstElementChild.textContent = text;
}
$('quote').querySelector('button').onclick = () => setQuote('');

function send(text, options = {}) {
  text = text.trim();
  if (!text || busy) return;
  if (!ready) return checkModels();
  showChats(false);
  chat.querySelector('.empty')?.remove();
  call('chat', mode(), quote ? `${text}\n\nAbout this text from the page:\n"${quote}"` : text, { scope: $('scope').value, documents: [...selected], ...options });
  setQuote('');
}
$('composer').onsubmit = e => {
  e.preventDefault();
  if (busy) return call('stop');
  if (!$('sources').hidden && !selected.size) {
    $('prompt').setCustomValidity('Choose at least one loaded tab.');
    $('prompt').reportValidity();
    $('prompt').setCustomValidity('');
    return;
  }
  const text = $('prompt').value;
  if (text.trim() && ready) $('prompt').value = '';
  send(text);
};
$('prompt').onkeydown = e => {
  if (shortcutKey(e)) return;
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!busy) $('composer').requestSubmit(); }
};
$('new-chat').onclick = () => { call('reset'); answer = null; showChats(false); welcome(); $('prompt').focus(); };

// Typing "/" lists the shortcuts; arrow keys choose, Enter runs.
let options = [], picked = 0;
function renderShortcuts() {
  const typed = $('prompt').value.match(/^\/(\S*)$/);
  options = typed ? shortcuts().filter(s => s.name.toLowerCase().startsWith(typed[1].toLowerCase())) : [];
  picked = Math.min(picked, Math.max(0, options.length - 1));
  $('shortcuts').hidden = !options.length;
  $('shortcuts').replaceChildren(...options.map((s, n) => {
    const row = make('button', { type: 'button', onclick: () => choose(s) }, make('b', { textContent: '/' + s.name }), make('span', { textContent: s.label }));
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', n === picked);
    return row;
  }));
  $('shortcuts').children[picked]?.scrollIntoView({ block: 'nearest' });
}
function choose(shortcut) {
  if (busy) return;
  $('prompt').value = '';
  renderShortcuts();
  run(shortcut);
}
function shortcutKey(e) {
  if (!options.length || e.isComposing) return false;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { picked = (picked + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length; renderShortcuts(); }
  else if (e.key === 'Enter' || e.key === 'Tab') choose(options[picked]);
  else if (e.key === 'Escape') { options = []; $('shortcuts').hidden = true; }
  else return false;
  e.preventDefault();
  return true;
}
$('prompt').oninput = () => { picked = 0; renderShortcuts(); };

// ---------- saved conversations ----------

async function showChats(open) {
  $('chats').hidden = !open;
  chat.hidden = open;
  $('show-chats').setAttribute('aria-pressed', open);
  if (!open) { $('chat-search').value = ''; $('chat-results').replaceChildren(); return; }
  const query = $('chat-search').value;
  const list = await call('chats', query);
  if ($('chats').hidden || query !== $('chat-search').value || current().private) return;
  $('chat-results').replaceChildren(...(list.length ? list.map(c => make('div', { className: 'entry' },
    make('button', { className: 'place', title: c.title, onclick: async () => { const items = await call('openChat', c.id); if (items) { showChats(false); replay(items); } } },
      make('b', { textContent: c.title }), make('span', { textContent: new Date(c.time).toLocaleDateString() })),
    button('Save', () => call('exportChat', c.id), { className: 'text', title: 'Save as a file' }),
    removeButton('Delete conversation', async () => {
      if (await call('removeChat', c.id)) { answer = null; welcome(); }
      showChats(true);
    }))) : [make('p', { className: 'hint', textContent: query ? 'No matching conversations.' : state.settings.keepChats ? 'Your conversations will be listed here.' : 'Saving conversations is turned off in Settings.' })]));
}
$('chat-search').oninput = () => showChats(true);
$('show-chats').onclick = () => showChats($('chats').hidden);

function replay(items) {
  answer = null;
  chat.replaceChildren();
  for (const item of items) {
    if (item.type === 'answer') { answer = null; answerText = ''; onChat({ type: 'text', text: item.text }); finish(); } else onChat(item);
  }
  chat.scrollTop = chat.scrollHeight;
}

/** Once an answer is complete, offer to copy it. */
function finish() {
  if (!answer) return;
  const text = answerText, copy = button('Copy', () => { call('copy', text); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1500); }, { className: 'text' });
  const near = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80;
  answer.after(make('div', { className: 'answer-actions' }, copy));
  if (near) chat.scrollTop = chat.scrollHeight;
  answer = null;
}

function approval({ id, what, why, routine }) {
  const reply = (yes, always) => { box.remove(); call('approve', id, yes, always); };
  const box = make('div', { className: 'ask' }, make('b', { textContent: what }), make('p', { textContent: why }),
    make('div', {}, make('button', { className: 'main', textContent: 'Allow', onclick: () => reply(true, false) }),
      make('button', { textContent: 'Don’t allow', onclick: () => reply(false, false) }),
      routine ? make('button', { textContent: 'Allow all simple steps', title: 'For this task: links on the same site, going back, filling in fields and choosing from lists. Buttons and sending forms still ask.', onclick: () => reply(true, true) }) : null));
  add(box);
  box.scrollIntoView({ block: 'nearest' });
}

function onChat(event) {
  switch (event.type) {
    case 'start': busy = true; answer = null; answerText = ''; break;
    case 'you': add(make('div', { className: 'you', textContent: event.text })); chat.scrollTop = chat.scrollHeight; break;
    case 'sources': {
      const pages = event.pages;
      const list = make('details', { className: 'context' },
        make('summary', { textContent: 'Page context · ' + pages.length + (pages.length === 1 ? ' page' : ' pages') }),
        ...pages.map(p => make('div', {}, make('b', { textContent: p.title }), make('small', { textContent: p.coverage + ' · ' + p.address }))));
      const copy = button('Copy page list', () => {
        call('copy', pages.map(p => p.title + ' · ' + p.address + ' (' + p.coverage + ')').join('\n'));
        copy.textContent = 'Copied';
      }, { className: 'text' });
      list.append(copy);
      add(list);
      break;
    }
    case 'offer-whole': {
      const offer = button('Read the whole page', () => { if (!busy) {
        if (current().documentId !== event.expected) { offer.textContent = 'Return to the original page or ask again'; return; }
        offer.remove(); setMode('ask'); send(event.text, { scope: 'page', whole: true, expected: event.expected });
      } }, { className: 'offer', title: 'Slower: reads up to 12 parts before answering' });
      finish();
      add(offer);
      break;
    }
    case 'status': add(make('div', { className: 'status', textContent: event.text })); break;
    case 'text':
      if (!answer) answer = add(make('div', { className: 'answer' }));
      answerText += event.text;
      { const near = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80;
        answer.replaceChildren(...format(answerText));
        if (near) chat.scrollTop = chat.scrollHeight; }
      break;
    case 'step': add(make('div', { className: 'step ' + event.state }, event.text, event.state === 'failed' ? make('small', { textContent: event.why }) : null)); break;
    case 'approve': approval(event); break;
    case 'note': case 'error': add(make('div', { className: event.type, textContent: event.text })); if (event.type === 'error') checkModels(); break;
    case 'end': busy = false; finish(); chat.querySelectorAll('.status, .ask').forEach(e => e.remove()); break;
  }
  setIcon($('send-button'), busy ? 'stop' : 'send');
  $('send-button').title = busy ? 'Stop' : 'Send';
}

// ---------- local model ----------

function setup(text, label, action) {
  $('setup').hidden = !text;
  const button = label && make('button', { className: 'main', textContent: label, onclick: async () => { button.disabled = true; await action(button); } });
  $('setup').replaceChildren(...(text ? [make('p', { textContent: text }), button || ''] : []));
}

async function checkModels() {
  const info = await call('models');
  ready = info.running && info.names.length > 0;
  $('model').hidden = !ready;
  if (ready) {
    $('model').replaceChildren(...info.names.map(n => make('option', { value: n, textContent: n })));
    $('model').value = info.chosen;
    return setup('');
  }
  if (!info.running) return setup('The assistant uses Ollama, a free app that runs AI on this computer. It isn’t running right now.', 'Start Ollama', async button => {
    button.textContent = 'Starting…';
    const result = await call('startOllama');
    if (result.missing) return setup('Ollama isn’t installed yet. Install it, open it once, then come back here.', 'Get Ollama', async () => { await call('getOllama'); setup('When Ollama is installed and open, check again.', 'Check again', checkModels); });
    if (result.error) return setup(result.error, 'Check again', checkModels);
    return checkModels();
  });
  return setup(`Ollama is running, but it has no AI model yet. Download ${info.suggested}? It takes several gigabytes.`, 'Download', async button => {
    button.textContent = 'Downloading…';
    const result = await call('downloadModel');
    if (result.error) return setup(result.error, 'Try again', checkModels);
    return checkModels();
  });
}
$('model').onchange = e => call('settings', { model: e.target.value });
window.addEventListener('focus', () => { if (!ready && !$('setup').querySelector('button:disabled')) checkModels(); });

window.browser.on((name, data) => {
  if (name === 'matches' && data.id === state.active && !$('find').hidden && found === $('find-text').value)
    $('match-count').textContent = data.total ? data.index + ' of ' + data.total : 'No matches';
  if (name === 'boundary') {
    shelf(false);
    selected.clear(); choiceKey = ''; $('scope').value = 'page'; setMode('ask');
    $('prompt').value = ''; setQuote(''); renderShortcuts();
    answer = null; answerText = ''; showChats(false); welcome();
  }
  if (name === 'state') { state = data; render(); }
  if (name === 'chat') onChat(data);
  if (name === 'full') { full = data; render(); }
  if (name === 'cleared') { answer = null; showChats(false); welcome(); lastPage = ''; render(); }
  if (name === 'quote') setQuote(data);
  if (name === 'model-progress') { const b = $('setup').querySelector('button'); if (b) b.textContent = data === null ? 'Preparing…' : `Downloading ${data}%`; }
  if (name === 'focus') {
    if (data === 'find') { $('find').hidden = false; $('find-text').select(); }
    else if (data === 'shelf') shelf(true);
    else if (data === 'assistant') { if (compact()) shelf(false); requestAnimationFrame(() => $('prompt').focus()); }
    else $('address').focus();
  }
});
setMode('ask');
welcome();
checkModels();
call('ready');

/* The browser's interface. Page titles, addresses and model replies are untrusted, so they are only ever set as text. */
const $ = id => document.getElementById(id);
const call = window.browser.call;
let state = { tabs: [], bookmarks: [], recent: [], downloads: [], settings: {} };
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

let shownTab, shownUrl, lastTabs = '', lastHome = '';

function renderTabs() {
  const key = JSON.stringify([state.tabs, state.active, state.working]);
  if (key === lastTabs) return;
  lastTabs = key;
  $('tabs').replaceChildren(...state.tabs.map(t => {
    const title = t.title || (t.url ? host(t.url) : 'New tab');
    const picture = t.favicon && !t.loading ? make('img', { src: t.favicon, alt: '', onerror() { this.replaceWith(make('i', { className: 'dot' })); } }) : make('i', { className: 'dot' });
    const close = make('button', { className: 'icon', title: 'Close tab', onclick: e => { e.stopPropagation(); call('close', t.id); } }, icon('x'));
    const tab = make('div', {
      className: `tab${t.loading ? ' loading' : ''}${t.id === state.working ? ' working' : ''}`, title, tabIndex: 0, draggable: true,
      onclick: () => call('show', t.id),
      onauxclick: e => { if (e.button === 1) call('close', t.id); },
      onkeydown: e => { if (e.target === tab && (e.key === 'Enter' || e.key === ' ')) call('show', t.id); },
      ondragstart: e => e.dataTransfer.setData('text/tab', t.id),
      ondragover: e => e.preventDefault(),
      ondrop: e => { const id = Number(e.dataTransfer.getData('text/tab')); if (id) call('move', id, t.id); },
    }, picture, make('span', { textContent: title }), close);
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', t.id === state.active);
    return tab;
  }));
}

function places(title, list) {
  if (!list.length) return [];
  return [make('h2', { textContent: title }), ...list.map(p => make('button', { className: 'place', onclick: () => call('go', p.url) },
    make('b', { textContent: p.title }), make('span', { textContent: host(p.url) })))];
}

function render() {
  const tab = current();
  renderTabs();
  document.body.classList.toggle('full', navigator.userAgent.includes('Mac') ? outerHeight === screen.height : true);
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
  $('home').hidden = !!tab.url;
  $('failed').hidden = !tab.error;
  if (tab.error) $('failed-text').textContent = `${host(tab.url)}: ${explain(tab.error)}`;
  const home = JSON.stringify([state.bookmarks, state.recent]);
  if (!tab.url && home !== lastHome) {
    lastHome = home;
    $('home-lists').replaceChildren(...places('Bookmarks', state.bookmarks), ...places('Visited often', state.recent));
  }
  $('page').classList.toggle('working', state.working === tab.id);
  $('assistant').hidden = !state.settings.sidebar;
  $('toggle').setAttribute('aria-pressed', !!state.settings.sidebar);
  $('search').value = state.settings.search;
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

function reportBounds() {
  const r = $('page').getBoundingClientRect(), top = $('page').classList.contains('working') ? 3 : 0;
  call('bounds', { x: r.x, y: r.y + top, width: r.width, height: r.height - top });
}
new ResizeObserver(reportBounds).observe($('page'));

$('new-tab').onclick = () => call('newTab');
$('go-back').onclick = () => call('back');
$('go-forward').onclick = () => call('forward');
$('go-reload').onclick = () => call(current().loading ? 'stopLoading' : 'reload');
$('retry').onclick = () => call('reload');
$('star-button').onclick = () => call('bookmark');
$('toggle').onclick = () => call('settings', { sidebar: !state.settings.sidebar });
$('search').onchange = e => call('settings', { search: e.target.value });
$('address').onfocus = e => e.target.select();
$('address').oninput = async e => {
  const text = e.target.value;
  const found = text.trim() ? await call('suggest', text) : [];
  if (text === $('address').value) $('suggestions').replaceChildren(...found.map(f => make('option', { value: f.url, label: f.title })));
};
$('address').onkeydown = e => { if (e.key === 'Escape') { e.target.value = current().url || ''; call('focusPage'); } };
$('address-form').onsubmit = e => { e.preventDefault(); const text = $('address').value; $('address').blur(); call('go', text); };
$('home-form').onsubmit = e => { e.preventDefault(); call('go', $('home-text').value); $('home-text').value = ''; };

let found = '';
$('find').onsubmit = e => { e.preventDefault(); const text = $('find-text').value; call('find', text, text === found, true); found = text; };
function closeFind() { $('find').hidden = true; found = ''; call('find', ''); call('focusPage'); }
$('find-close').onclick = closeFind;
$('find').onkeydown = e => { if (e.key === 'Escape') closeFind(); };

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

function welcome() {
  const idea = (label, mode, text) => make('button', { textContent: label, onclick: () => { setMode(mode); if (text) send(text); else $('prompt').focus(); } });
  chat.replaceChildren(make('div', { className: 'empty' }, 'Ask about the page you’re on, or give me a task to do in the browser. I check with you before I click or type.',
    idea('Summarize this page', 'ask', 'Summarize this page in a few short points.'),
    idea('List the key facts and figures', 'ask', 'List the key facts and figures on this page.'),
    idea('Do a task for me', 'do')));
}

const mode = () => document.querySelector('[name=mode]:checked').value;
function setMode(value) {
  document.querySelector(`[name=mode][value=${value}]`).checked = true;
  $('prompt').placeholder = value === 'do' ? 'For example: find the opening hours of Halifax Central Library' : 'Ask anything about this page';
}
$('modes').onchange = () => setMode(mode());

function setQuote(text) {
  quote = text;
  $('quote').hidden = !text;
  $('quote').firstElementChild.textContent = text;
}
$('quote').querySelector('button').onclick = () => setQuote('');

function send(text) {
  text = text.trim();
  if (!text || busy) return;
  if (!ready) return checkModels();
  chat.querySelector('.empty')?.remove();
  add(make('div', { className: 'you', textContent: text }));
  chat.scrollTop = chat.scrollHeight;
  call('chat', mode(), quote ? `${text}\n\nAbout this text from the page:\n"${quote}"` : text);
  setQuote('');
}
$('composer').onsubmit = e => {
  e.preventDefault();
  if (busy) return call('stop');
  const text = $('prompt').value;
  if (text.trim() && ready) $('prompt').value = '';
  send(text);
};
$('prompt').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!busy) $('composer').requestSubmit(); }
};
$('new-chat').onclick = () => { call('reset'); answer = null; welcome(); $('prompt').focus(); };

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
    case 'end': busy = false; chat.querySelectorAll('.status, .ask').forEach(e => e.remove()); break;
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
  if (name === 'state') { state = data; render(); }
  if (name === 'chat') onChat(data);
  if (name === 'quote') setQuote(data);
  if (name === 'model-progress') { const b = $('setup').querySelector('button'); if (b) b.textContent = data === null ? 'Preparing…' : `Downloading ${data}%`; }
  if (name === 'focus') {
    if (data === 'find') { $('find').hidden = false; $('find-text').select(); }
    else if (data === 'assistant') requestAnimationFrame(() => $('prompt').focus());
    else $('address').focus();
  }
});
setMode('ask');
welcome();
checkModels();
call('ready');

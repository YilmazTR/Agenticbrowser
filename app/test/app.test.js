// Drives the real app: real windows and pages, with a scripted stand-in for Ollama.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const PAGES = {
  '/reading': '<title>Field notes</title><p>Harbour harbour Harbour</p>',
  '/north': '<title>North Hall</title><p>North Hall has 42 seats.</p>',
  '/south': '<title>South Hall</title><p>South Hall has 67 seats.</p>',
  '/east': '<title>East Hall</title><p>East Hall has 99 seats.</p>',
  '/': `<title>Shop</title><h1>Shop</h1><input type=password aria-label=Secret value=hunter2>
    <form action=/found><input name=q aria-label=Search></form><button onclick="o.textContent='trusted '+event.isTrusted">Go</button><p id=o></p>
    <a href=/two>Two</a> <a href=/two target=_blank>New tab</a>`,
  '/found': '<title>Found</title><p id=r></p><script>r.textContent="Results for "+new URLSearchParams(location.search).get("q")</script>',
  '/two': '<title>Two</title><h1>Second page</h1><p>code 4711</p>',
  '/form': `<title>Form</title><select aria-label=Size onchange="o.textContent='size '+value"><option value=S>Small<option value=L>Large</select><p id=o></p>
    <input type=checkbox id=c style="position:absolute;width:0;height:0;opacity:0"><label for=c>I agree</label>
    <div contenteditable=true aria-label=Note></div><input autocomplete=cc-number aria-label=Card>`,
  '/parts': `<title>Parts</title><div style="height:1500px"></div><div id=h></div><script>h.attachShadow({mode:'open'}).innerHTML=
    '<button onclick="this.textContent=\\'pressed\\'">Inner</button>'</script><iframe src=/framed width=300 height=200></iframe>`,
  '/framed': '<button onclick="this.textContent=\'framed pressed\'">Framed</button>',
  '/cover': `<title>Cover</title><button onclick="o.textContent='bought'">Buy</button><p id=o></p>
    <div role=dialog id=d style="position:fixed;inset:0;background:#fff">Cookies <button onclick="d.remove()">Accept</button></div>`,
  '/longer': '<title>Longer</title>' + '<p>Filler words in a line.</p>'.repeat(1300) + '<p>The secret word is marmalade.</p>',
  '/long': '<title>Long</title>' + '<p>Filler words in a line.</p>'.repeat(600) + '<p>The secret word is marmalade.</p>',
};
let app, ui, base, script = [], prompts = [], requests = [], folder;

const server = http.createServer(async (req, res) => {
  if (req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { messages, format } = JSON.parse(body);
    const prompt = messages.at(-1).content;
    prompts.push(prompt);
    requests.push({ messages, format });
    let step = script.length ? script.shift() : { action: 'done', answer: 'end' };
    if (step === 'hang') return;
    if (Array.isArray(step)) {
      const [action, label, more] = step;
      const id = Number(prompt.match(new RegExp(`\\[(\\d+)\\] \\S+ "${label}"`))?.[1]);
      step = { action, id, ...more };
    }
    const text = typeof step === 'string' ? step : JSON.stringify(step);
    for (const piece of [text.slice(0, 5), text.slice(5)]) res.write(JSON.stringify({ message: { content: piece } }) + '\n');
    return res.end(JSON.stringify({ done: true }) + '\n');
  }
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'test:1' }, { name: 'big:cloud', remote_host: 'x' }, { name: 'e', capabilities: ['embedding'] }] }));
  if (req.url === '/file') { res.setHeader('Content-Disposition', 'attachment; filename="notes.txt"'); return res.end('hello'); }
  const page = PAGES[req.url.split('?')[0]];
  res.writeHead(page ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
  return res.end(page || 'missing');
});

async function launch() {
  app = await _electron.launch({
    executablePath: process.env.APP_PATH || require('electron'),
    args: [...(process.env.APP_PATH ? [] : [path.join(__dirname, '..')]), `--user-data-dir=${folder}`, ...(process.env.CI && process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, AGENTIC_OLLAMA_URL: process.env.LIVE_MODEL ? 'http://127.0.0.1:11434' : base },
  });
  const isUi = page => page.url().endsWith('/ui/index.html'); // restored tabs can appear first
  await app.firstWindow();
  for (let i = 0; i < 100 && !(ui = app.windows().find(isUi)); i++) await new Promise(done => setTimeout(done, 50));
  await ui.waitForFunction(() => typeof state !== 'undefined' && state.tabs.length && ready);
  await app.evaluate(({ app: a }, to) => a.setPath('downloads', to), folder);
}
const until = (fn, arg) => ui.waitForFunction(fn, arg, { timeout: 15000 });
const tabs = () => ui.evaluate(() => state.tabs);
const open = async (where, title) => {
  await ui.fill('#address', where.startsWith('/') ? base + where : where);
  await ui.press('#address', 'Enter');
  if (title) await until(t => current().title === t && !current().loading, title);
};
const command = (...args) => ui.evaluate(a => window.browser.call(...a), args);
const chatText = () => ui.innerText('#chat');

/** Give the assistant a task with scripted replies, answering each approval with the given button. */
async function task(steps, button = 'Allow', mode = 'do') {
  script = steps; prompts = []; requests = [];
  const asked = [];
  await ui.click('#new-chat');
  await ui.click(`#modes input[value=${mode}] + span`);
  await ui.fill('#prompt', 'my task');
  await ui.press('#prompt', 'Enter');
  for (;;) {
    await until(() => document.querySelector('.ask') || (!busy && document.querySelector('.answer, .error, .note')));
    const box = ui.locator('.ask');
    if (!await box.count()) break;
    asked.push(await box.locator('b').innerText());
    const choice = box.getByRole('button', { name: button, exact: true });
    await (await choice.count() ? choice : box.getByRole('button', { name: 'Allow', exact: true })).click();
  }
  return asked;
}

test.before(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-'));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
  await launch();
});
test.after(async () => {
  await app?.close();
  server.closeAllConnections();
  server.close();
  fs.rmSync(folder, { recursive: true, force: true });
});

if (process.env.LIVE_MODEL) test('local model comparison', { timeout: 150000 }, async () => {
  await ui.selectOption('#model', process.env.LIVE_MODEL);
  await open('/north', 'North Hall');
  await ui.click('#new-tab');
  await open('/south', 'South Hall');
  await ui.click('#new-tab');
  await open('/east', 'East Hall');
  await ui.selectOption('#scope', 'selected');
  for (const name of ['North Hall', 'South Hall']) await ui.getByRole('checkbox', { name }).check();
  await ui.fill('#prompt', 'List each hall and its seating capacity in digits. Which is larger?');
  await ui.press('#prompt', 'Enter');
  await ui.waitForFunction(() => !busy && document.querySelector('.answer, .error'), null, { timeout: 120000 });
  const result = await ui.innerText('#chat');
  console.log(result);
  assert.match(result, /42/);
  assert.match(result, /67/);
  assert.doesNotMatch(result, /99|East Hall/);
  assert.equal(await ui.locator('.context div').count(), 2);
});

test('the browser reports the version of the release under test', async () => {
  assert.equal(await ui.evaluate(() => state.version), require('../package.json').version);
});

test('browsing: open, go back and forward, and explain failures', async () => {
  await open('/', 'Shop');
  await open('/two', 'Two');
  await ui.click('#go-back');
  await until(() => current().title === 'Shop' && current().forward);
  await ui.click('#go-forward');
  await until(() => current().title === 'Two');
  await open('http://127.0.0.1:1/');
  await until(() => current().error);
  assert.match(await ui.innerText('#failed'), /didn’t open/);
  await open('/two', 'Two');
  assert.equal(await ui.isVisible('#failed'), false);
});

test('tabs: open, switch, close', async () => {
  const before = (await tabs()).length;
  await ui.click('#new-tab');
  await until(n => state.tabs.length === n && !current().url, before + 1);
  assert.ok(await ui.isVisible('#home'));
  await open('/form', 'Form');
  await ui.locator('.tab').first().click();
  await until(() => current().title === 'Two');
  await ui.locator('.tab', { hasText: 'Form' }).getByTitle('Close tab').click();
  await until(n => state.tabs.length === n, before);
});

test('tab manager filters, switches, pins, mutes and reopens a specific page', async () => {
  await ui.click('#new-tab');
  await open('/reading', 'Field notes');
  const id = await ui.evaluate(() => state.active);
  await ui.click('#shelf-toggle');
  await ui.fill('#tab-query', 'field reading');
  const row = ui.locator('.shelf-row.active');
  await row.getByTitle('Pin tab').click();
  await until(() => current().pinned);
  await row.getByTitle('Mute tab').click();
  await until(() => current().muted);
  assert.equal(await app.evaluate(({ webContents }) => webContents.getAllWebContents().find(w => w.getURL().endsWith('/reading')).isAudioMuted()), true);
  await ui.fill('#tab-query', 'two');
  await ui.press('#tab-query', 'Enter');
  await until(() => current().title === 'Two');
  await command('close', id);
  await until(() => state.closed[0].title === 'Field notes');
  await ui.fill('#tab-query', 'field');
  await ui.locator('.jump', { hasText: 'Reopen' }).click();
  await until(() => current().title === 'Field notes' && current().pinned && current().muted && !current().loading);
  await ui.click('#shelf-close');
});

test('live page search counts matches, changes direction and respects case', async () => {
  await open('/reading', 'Field notes');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('ui', 'focus', 'find'));
  await ui.fill('#find-text', 'Harbour');
  const count = value => until(v => document.querySelector('#match-count').textContent === v, value);
  await count('1 of 3');
  await ui.press('#find-text', 'Enter');
  await count('2 of 3');
  await ui.press('#find-text', 'Shift+Enter');
  await count('1 of 3');
  await ui.check('#match-case');
  await until(() => /^[12] of 2$/.test(document.querySelector('#match-count').textContent));
  await ui.fill('#find-text', 'absent');
  await count('No matches');
  await ui.press('#find-text', 'Escape');
  assert.ok(await ui.isHidden('#find'));
  await command('close', await ui.evaluate(() => state.active));
  await until(() => current().title === 'Two');
});

test('bookmarks and suggestions', async () => {
  await open('/two', 'Two');
  await ui.click('#star-button');
  await until(() => state.bookmarks.length === 1);
  await ui.fill('#address', 'two');
  await until(() => document.querySelector('#suggestions option')?.label === 'Two');
});

test('downloads are saved', async () => {
  await open('/file');
  await until(() => state.downloads[0]?.state === 'completed');
  assert.equal(fs.readFileSync(path.join(folder, 'notes.txt'), 'utf8'), 'hello');
});

test('only models on this computer are offered', async () => {
  assert.deepEqual(await ui.locator('#model option').allInnerTexts(), ['test:1']);
});

test('pages cannot reach the browser or Node', async () => {
  await open('/', 'Shop');
  const page = app.windows().find(p => p.url() === base + '/');
  assert.equal(await page.evaluate(() => [typeof window.browser, typeof require, typeof process].join()), 'undefined,undefined,undefined');
});

test('questions are answered from the page, without private values', async () => {
  await open('/', 'Shop');
  await task(['**Hi** <img src=x onerror=alert(1)>'], 'Allow', 'ask');
  assert.match(prompts[0], /Shop/);
  assert.doesNotMatch(prompts[0], /hunter2|\[\d+\]/);
  assert.equal(await ui.locator('.answer b').innerText(), 'Hi');
  assert.equal(await ui.locator('.answer img').count(), 0);
});

test('tasks: click, search and answer', async () => {
  await open('/', 'Shop');
  const asked = await task([['click', 'Go'], ['type', 'Search', { text: 'çay & tea', submit: true }], { action: 'done', answer: 'all good' }]);
  assert.match(asked[0], /^Click button “Go”/);
  assert.match(asked[1], /Type “çay & tea” into textbox “Search” and press Enter/);
  assert.match(prompts[1], /trusted true/);
  assert.match(prompts[2], /Results for çay & tea/);
  assert.match(await chatText(), /all good/);
});

test('tasks: refusing and private fields', async () => {
  await open('/', 'Shop');
  await task([['click', 'Go'], ['type', 'Secret', { text: 'x' }]], 'Don’t allow');
  assert.match(prompts[1], /user refused/);
  assert.doesNotMatch(prompts[1], /trusted (true|false)/);
  assert.match(prompts[2], /left for the user/);
});

test('tasks: lists, hidden checkboxes and rich text', async () => {
  await open('/form', 'Form');
  const asked = await task([['select', 'Size', { option: 'large' }], ['type', 'Note', { text: 'merhaba' }], ['click', 'I agree']], 'Allow all simple steps');
  assert.equal(asked.length, 2); // the second step was covered by "Allow all simple steps"; the checkbox still asks
  const last = prompts.at(-1);
  assert.match(last, /size L/);
  assert.match(last, /"I agree" \(on\)/);
  assert.match(last, /"Note" contains "merhaba"/);
});

test('tasks: new tabs, and back again', async () => {
  await open('/', 'Shop');
  await task([['click', 'New tab'], { action: 'back' }]);
  assert.match(prompts[1], /code 4711/);
  assert.match(prompts[2], /TITLE: Shop/);
  assert.equal(await ui.locator('.step.failed').count(), 0);
});

test('tasks: shadow parts, frames and covered buttons', async () => {
  await open('/parts', 'Parts');
  await task([['click', 'Inner'], ['click', 'Framed']]);
  assert.match(prompts[1], /"pressed"/);
  assert.match(prompts[2], /"framed pressed"/);
  await open('/cover', 'Cover');
  await task([['click', 'Buy'], ['click', 'Accept'], ['click', 'Buy']]);
  assert.match(prompts[1], /covering it/);
  assert.match(prompts[3], /bought/);
});

test('tasks: long pages are read in parts, and work in a background tab', async () => {
  await open('/long', 'Long');
  await task(Array(4).fill({ action: 'scroll', direction: 'down' }));
  assert.doesNotMatch(prompts[0], /marmalade/);
  assert.ok(prompts.some(p => p.includes('marmalade')), prompts.map(p => p.slice(0, 60) + p.slice(-400)).join('\n----\n'));
  await open('/', 'Shop');
  script = [{ action: 'wait' }, ['click', 'Go']]; prompts = [];
  await ui.click('#new-chat');
  await ui.fill('#prompt', 'x');
  await ui.press('#prompt', 'Enter');
  await ui.click('#new-tab');
  await ui.locator('.ask').getByRole('button', { name: 'Allow', exact: true }).click();
  await until(() => !busy);
  assert.match(prompts[2], /trusted false/);
});

test('tasks: stop works while thinking and while asking', async () => {
  await ui.locator('.tab', { hasText: 'Shop' }).first().click();
  for (const step of ['hang', ['click', 'Go']]) {
    script = [step]; prompts = [];
    await ui.click('#new-chat');
    await ui.fill('#prompt', 'x');
    await ui.press('#prompt', 'Enter');
    await until(waiting => (waiting ? document.querySelector('.ask') : document.querySelector('.status')?.textContent === 'Thinking'), step !== 'hang');
    await ui.click('#send-button');
    await until(() => !busy);
    assert.match(await chatText(), /Stopped/);
  }
});

test('a whole long page can be read on request', async () => {
  await open('/longer', 'Longer');
  await task(['short answer'], 'Allow', 'ask');
  assert.match(await chatText(), /This page is long, so I read about/);
  script = ['note one', 'note two', 'full answer']; prompts = [];
  await ui.getByRole('button', { name: 'Read the whole page' }).click();
  await until(() => !busy && document.querySelector('#chat').textContent.includes('full answer'));
  assert.ok(prompts.slice(0, -1).some(p => p.includes('marmalade')));
  assert.match(prompts.at(-1), /Notes on part 2: note two/);
});

test('questions about all open tabs', async () => {
  await open('/', 'Shop');
  await ui.click('#new-tab');
  await open('/two', 'Two');
  await ui.selectOption('#scope', 'tabs');
  await task(['both'], 'Allow', 'ask');
  await ui.selectOption('#scope', 'page');
  assert.match(prompts[0], /PAGE 1 [\s\S]*code 4711/);
  assert.match(prompts[0], /TITLE: Shop/);
  assert.doesNotMatch(prompts[0], /hunter2/);
});

test('selected context excludes unchecked tabs and keeps a redacted page list on replay', async () => {
  await open('/two?secret=not-for-export#anchor', 'Two');
  await ui.selectOption('#scope', 'selected');
  await ui.locator('#choices input').last().check();
  await task(['selected reply'], 'Allow', 'ask');
  assert.match(prompts[0], /code 4711/);
  assert.doesNotMatch(prompts[0], /TITLE: Shop/);
  await ui.click('#new-chat');
  await ui.click('#show-chats');
  await ui.fill('#chat-search', 'not-for-export');
  await until(() => document.querySelector('#chat-results').textContent.includes('No matching'));
  await ui.fill('#chat-search', 'TWO selected reply');
  await until(() => document.querySelectorAll('#chats .entry').length === 1);
  await ui.locator('#chats .place').first().click();
  await ui.click('.context summary');
  const context = await ui.innerText('.context');
  assert.match(context, /Full text/);
  assert.doesNotMatch(context, /secret|anchor|Shop/);
  await open('/form', 'Form');
  await until(() => !document.querySelector('#choices input:checked'));
  await ui.fill('#prompt', 'keep this draft');
  await ui.press('#prompt', 'Enter');
  assert.equal(await ui.inputValue('#prompt'), 'keep this draft');
  await ui.fill('#prompt', '');
  await ui.selectOption('#scope', 'page');
});

test('reading again cannot silently switch to a new document', async () => {
  await open('/longer', 'Longer');
  await task(['sample'], 'Allow', 'ask');
  const id = await ui.evaluate(() => current().documentId);
  await open('/two', 'Two');
  await ui.click('.offer');
  assert.match(await chatText(), /original page/);
  await command('chat', 'ask', 'read it', { whole: true, expected: id });
  await until(() => !busy && document.querySelector('.error'));
  assert.equal(prompts.length, 1);
});

test('conversations are kept, continued and deleted', async () => {
  await open('/two', 'Two');
  await task(['first answer'], 'Allow', 'ask');
  await ui.click('#new-chat');
  await ui.click('#show-chats');
  await ui.locator('#chats .place').first().click();
  await until(() => document.querySelector('.answer')?.textContent === 'first answer');
  script = ['second answer']; requests = [];
  await ui.fill('#prompt', 'and then?');
  await ui.press('#prompt', 'Enter');
  await until(() => !busy && document.querySelectorAll('.answer').length === 2);
  assert.ok(requests[0].messages.some(m => m.role === 'assistant' && m.content === 'first answer'));
  await ui.click('#show-chats');
  const before = await ui.locator('#chats .entry').count();
  await ui.getByTitle('Delete conversation').first().click();
  await until(n => document.querySelectorAll('#chats .entry').length === n, before - 1);
  await ui.click('#show-chats');
  assert.ok(await ui.isVisible('.empty'));
});

test('shortcuts: add one, run it with the keyboard', async () => {
  await command('openPage', 'settings');
  await ui.fill('#shortcut-name', 'prices');
  await ui.fill('#shortcut-text', 'List every price');
  await ui.getByRole('button', { name: 'Add shortcut' }).click();
  await until(() => state.shortcuts.length === 1);
  await open('/two', 'Two');
  script = ['none']; prompts = [];
  await ui.click('#new-chat');
  await ui.locator('#prompt').pressSequentially('/pri');
  await ui.press('#prompt', 'Enter');
  await until(() => !busy && document.querySelector('.answer'));
  assert.match(prompts[0], /QUESTION: List every price/);
});

test('settings, history and bookmarks pages', async () => {
  await command('openPage', 'settings');
  await ui.selectOption('[data-setting=theme]', 'dark');
  await until(() => matchMedia('(prefers-color-scheme: dark)').matches || state.settings.theme === 'dark');
  assert.equal(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource), 'dark');
  await ui.selectOption('[data-setting=theme]', 'system');

  await open('/two?history-check', 'Two');
  await command('openPage', 'history');
  await ui.fill('#history-text', 'history-check');
  await until(() => document.querySelectorAll('#history-list .entry').length === 1);
  await ui.getByTitle('Delete from history').click();
  await until(() => document.querySelector('#history-list').textContent.includes('Nothing'));

  const file = path.join(folder, 'import.html');
  fs.writeFileSync(file, '<DT><A HREF="https://example.com/">Example</A><DT><A HREF="javascript:1">Bad</A>');
  await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, file);
  await command('openPage', 'bookmarks');
  await ui.click('#import');
  await until(() => document.querySelector('#bookmark-result').textContent === 'Added 1.');
  await ui.fill('#bookmark-text', 'example');
  await ui.getByRole('button', { name: 'Rename' }).click();
  await ui.getByLabel('Bookmark name').fill('Renamed');
  await ui.getByLabel('Bookmark name').press('Enter');
  await until(() => state.bookmarks.some(b => b.title === 'Renamed'));
  await ui.fill('#bookmark-text', 'renamed');
  await ui.getByTitle('Delete bookmark').click();
  await until(() => state.bookmarks.length === 1);
});

test('private tabs leave no trace', async () => {
  await open('/two', 'Two');
  await task(['normal reply'], 'Allow', 'ask');
  const previous = (await command('chats'))[0].id;
  const normalId = await ui.evaluate(() => current().documentId);
  await ui.fill('#prompt', 'unfinished normal draft');
  const normal = app.windows().find(p => p.url() === base + '/two');
  await normal.evaluate(() => { document.cookie = 'who=normal'; });
  await command('newTab', true);
  await until(() => current().private && document.body.classList.contains('private'));
  assert.deepEqual(await ui.evaluate(() => state.closed), []);
  await ui.click('#shelf-toggle');
  assert.doesNotMatch(await ui.innerText('#shelf-list'), /Two|Field notes|Recently closed/);
  await ui.click('#shelf-close');
  assert.equal(await ui.inputValue('#prompt'), '');
  assert.doesNotMatch(await chatText(), /normal reply/);
  assert.deepEqual(await command('chats'), []);
  assert.equal(await command('openChat', previous), null);
  await open('/form', 'Form');
  await command('chat', 'ask', 'wrong scope', { scope: 'selected', documents: [normalId] });
  await until(() => !busy && document.querySelector('.error'));
  assert.match(await chatText(), /Choose 1 to 8/);
  const page = app.windows().filter(p => p.url() === base + '/form').at(-1);
  assert.equal(await page.evaluate(() => document.cookie), '');
  await page.evaluate(() => { document.cookie = 'who=secret'; });
  await task(['hidden answer'], 'Allow', 'ask');
  const id = await ui.evaluate(() => state.active);
  await command('close', id);
  await until(i => !state.tabs.some(t => t.id === i), id);
  assert.doesNotMatch(await chatText(), /hidden answer/);
  assert.ok((await command('chats')).some(c => c.id === previous));
  await ui.click('#new-chat');
  await new Promise(done => setTimeout(done, 900)); // saving happens shortly after a change
  const saved = ['browser-data.json', 'conversations.json'].map(f => fs.readFileSync(path.join(folder, f), 'utf8'));
  assert.doesNotMatch(saved[1], /hidden answer/);
  const entry = JSON.parse(saved[0]).tabs.some(t => t.url.endsWith('/form') && t.private);
  assert.equal(entry, false);
  assert.deepEqual(await app.evaluate(({ session }) => session.fromPartition('private').cookies.get({})), []);
});

test('clearing browsing data', async () => {
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
  await command('clearData');
  assert.deepEqual(await command('history', ''), []);
  assert.deepEqual(await command('chats'), []);
  assert.deepEqual(await app.evaluate(({ session }) => session.fromPartition('persist:web').cookies.get({})), []);
  assert.equal(await ui.evaluate(() => state.bookmarks.length), 1);
});

test('tabs, bookmarks and settings survive a restart', async () => {
  await open('/two', 'Two');
  await command('pin', await ui.evaluate(() => state.active));
  await command('mute', await ui.evaluate(() => state.active));
  await until(() => current().muted && current().pinned);
  const before = (await tabs()).filter(t => t.url).length;
  await app.close();
  await launch();
  await until(() => current().title === 'Two');
  assert.equal((await tabs()).length, before);
  assert.ok(await ui.evaluate(() => current().pinned && current().muted));
  assert.equal(await ui.evaluate(() => state.bookmarks.length), 1);
});

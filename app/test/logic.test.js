const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAction, schemaFor, isRoutine, check, run } = require('../src/agent');
const { toUrl } = require('../src/address');
const ollama = require('../src/ollama');

const { split, pick } = require('../src/reading');
const bookmarks = require('../src/bookmarks');
const { Store, Chats } = require('../src/store');

test('fast lookup preserves bookmark priority, order, limits and edits', () => {
  const history = Array.from({ length: 500 }, (_, i) => ({ title: 'Site ' + i, url: 'https://example.org/' + i }));
  const bookmark = { ...history[0], title: 'Site favorite' };
  const store = Object.assign(Object.create(Store.prototype), { data: { history, bookmarks: [bookmark] } });
  assert.deepEqual(store.suggest('site'), [bookmark, ...history.slice(1, 8)]);
  assert.deepEqual(store.searchHistory('SITE example'), history.slice(0, 300));
  bookmark.title = 'Updated';
  assert.deepEqual(store.suggest('favorite'), []);
  assert.deepEqual(store.suggest('updated'), [bookmark]);
  assert.deepEqual(store.searchHistory('site 499'), [history[499]]);
});
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('a packaging failure preserves unrelated release files', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'packaging-'));
  t.after(() => fs.rmSync(root, { recursive: true }));
  for (const dir of ['dist', 'build', 'node_modules/@electron/fuses', 'node_modules/@electron/packager'])
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  const notes = path.join(root, 'dist', 'notes.txt');
  fs.writeFileSync(notes, 'previous release');
  fs.copyFileSync(path.join(__dirname, '../build/package.js'), path.join(root, 'build/package.js'));
  fs.writeFileSync(path.join(root, 'node_modules/@electron/fuses/index.js'), 'module.exports = {};');
  fs.writeFileSync(path.join(root, 'node_modules/@electron/packager/index.js'), 'throw Error("fixture packaging failure");');
  const result = spawnSync(process.execPath, ['build/package.js'], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /fixture packaging failure/);
  assert.equal(fs.readFileSync(notes, 'utf8'), 'previous release');
});

test('Ollama requests stay on the configured origin and reject redirects', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    calls.push([options.method || 'GET', options.redirect]);
    return new Response(null, { status: 307, headers: { Location: '/moved' } });
  });
  await assert.rejects(ollama.models(), /redirect/);
  await assert.rejects(ollama.chat({ model: 'test', messages: [] }), /redirect/);
  await assert.rejects(ollama.download('test', () => {}), /redirect/);
  assert.deepEqual(calls, [['GET', 'manual'], ['POST', 'manual'], ['POST', 'manual']]);
});

test('bad rows do not break history search, bookmark export or shortcuts', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'store-'));
  t.after(() => fs.rmSync(folder, { recursive: true }));
  const url = 'https://example.org/';
  const rows = [null, 5, {}, { url: 'invalid' }, { url, title: 7, count: 'bad' }];
  const shortcut = { name: 'read', text: 'Read', mode: 'ask' };
  fs.writeFileSync(path.join(folder, 'browser-data.json'), JSON.stringify({
    history: rows, bookmarks: rows, shortcuts: [null, shortcut],
  }));
  const store = new Store(folder);
  store.flush();
  assert.deepEqual(store.suggest('example'), [{ url, title: url }]);
  assert.equal(store.searchHistory('example')[0].count, 1);
  assert.deepEqual(bookmarks.parse(bookmarks.write(store.data.bookmarks)), [{ url, title: url }]);
  assert.deepEqual(store.data.shortcuts, [shortcut]);
  store.visit(url, 'Example');
  store.flush();
  assert.equal(store.data.history[0].count, 2);
});

test('a second damaged file cannot replace the first backup or be overwritten on exit', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'store-'));
  t.after(() => fs.rmSync(folder, { recursive: true }));
  const file = path.join(folder, 'browser-data.json');
  fs.writeFileSync(file, '{first');
  new Store(folder).flush();
  fs.writeFileSync(file, '{second');
  const warning = t.mock.method(console, 'error', () => {});
  const store = new Store(folder);
  store.flush();
  assert.equal(store.readOnly, true);
  assert.equal(warning.mock.callCount(), 1);
  assert.equal(fs.readFileSync(file + '.damaged', 'utf8'), '{first');
  assert.equal(fs.readFileSync(file, 'utf8'), '{second');
});

test('conversation recovery protects both the original backup and a second damaged file', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'chats-'));
  t.after(() => fs.rmSync(folder, { recursive: true }));
  const file = path.join(folder, 'conversations.json');
  fs.writeFileSync(file, '{first');
  const chats = new Chats(folder);
  chats.put({ id: 'example', title: 'Test', time: 1, items: [] });
  chats.flush();
  assert.equal(new Chats(folder).get('example').title, 'Test');
  fs.writeFileSync(file, '{second');
  t.mock.method(console, 'error', () => {});
  const next = new Chats(folder);
  assert.equal(next.readOnly, true);
  next.clear();
  assert.equal(fs.readFileSync(file + '.damaged', 'utf8'), '{first');
  assert.equal(fs.readFileSync(file, 'utf8'), '{second');
});

test('address bar tells addresses from searches', () => {
  assert.equal(toUrl('example.com', 'google'), 'https://example.com/');
  assert.equal(toUrl('localhost:3000/a'), 'http://localhost:3000/a');
  assert.equal(toUrl('HTTPS://Example.com/a b'), 'https://example.com/a%20b');
  for (const text of ['istanbul hava durumu', 'what is 3.5', 'javascript:alert(1)', 'file:///etc/passwd', 'hello'])
    assert.ok(toUrl(text, 'bing').startsWith('https://www.bing.com/search?q='), text);
});

test('broken or unsafe model replies are rejected', () => {
  for (const bad of ['', 'hello', '{', '{"action":"rm"}', '{"action":"click"}', '{"action":"type","id":1}', '{"action":"done","answer":" "}',
    '{"action":"goto","url":"file:///x"}', '{"action":"goto","url":"javascript:alert(1)"}', '{"action":"goto","url":"https://a.com@evil.com"}'])
    assert.throws(() => parseAction(bad), undefined, bad);
  assert.equal(parseAction('<think>{x}</think>```json\n{"action":"click","id":"[3]"}\n```').id, 3);
  assert.equal(parseAction('{"action":"goto","url":"example.com"}').url, 'https://example.com/');
});

const item = (id, kind, more = {}) => ({ id, kind, label: kind, href: '', sends: '', secret: false, options: [], ...more });

test('private fields are never offered or filled', () => {
  const items = [item(1, 'textbox', { secret: true }), item(2, 'link')];
  assert.ok(!JSON.stringify(schemaFor(items)).includes('"type":{"type"'));
  assert.ok(!schemaFor(items).anyOf.some(o => o.properties.action.enum[0] === 'type'));
  assert.throws(() => check({ action: 'type', id: 1, text: 'x' }, items), /left for the user/);
});

test('only harmless steps on the same site count as simple', () => {
  const url = 'https://a.com/x', link = item(1, 'link', { href: 'https://a.com/y' });
  assert.ok(isRoutine({ action: 'click' }, link, url));
  assert.ok(isRoutine({ action: 'type', submit: false }, item(1, 'textbox'), url));
  assert.ok(!isRoutine({ action: 'click' }, item(1, 'link', { href: 'https://b.com/' }), url));
  assert.ok(!isRoutine({ action: 'click' }, item(1, 'button'), url));
  assert.ok(!isRoutine({ action: 'type', submit: true }, item(1, 'textbox'), url));
  assert.ok(!isRoutine({ action: 'goto', url: 'https://b.com/' }, null, url));
});

test('long pages are split without losing text', () => {
  const text = 'word '.repeat(5000) + 'x'.repeat(20000);
  assert.equal(split(text, 6000).join(''), text);
});

test('the assistant stops asking about the end of a page and questions invented numbers', async () => {
  const replies = [{ action: 'scroll', direction: 'down' }, { action: 'scroll', direction: 'down' }, { action: 'done', answer: '999' }, { action: 'done', answer: '42' }];
  const prompts = [];
  const view = { url: 'https://a.com/', title: '', text: 'The number is 42', items: [] };
  const result = await run({
    task: 't', page: { look: async () => view, scroll: async () => {} }, report() {}, approve: assert.fail,
    ask: async messages => { prompts.push(messages[1].content); return JSON.stringify(replies.shift()); },
  });
  assert.equal(result.answer, '42');
  assert.match(prompts[2], /read the whole page/);
  assert.match(prompts[3], /999, which was not on any page/);
});

test('the best installed model is suggested, and a saved choice wins', () => {
  assert.equal(ollama.choose(['phi3:latest', 'qwen3:8b', 'qwen2.5:14b'], ''), 'qwen2.5:14b');
  assert.equal(ollama.choose(['phi3:latest', 'qwen2.5:14b'], 'phi3:latest'), 'phi3:latest');
  assert.equal(ollama.choose([], 'gone'), '');
});

test('a step that does not help is not repeated, and a stuck task ends', async () => {
  const view = { url: 'https://a.com/', title: '', text: '[1] link "Try again"', items: [{ id: 1, kind: 'link', label: 'Try again', href: 'https://a.com/' }] };
  let asked = 0, clicks = 0;
  await assert.rejects(run({
    task: 't', page: { look: async () => view, act: async () => { clicks++; } }, report() {}, approve: () => true,
    ask: async () => { asked++; return JSON.stringify({ action: 'click', id: 1 }); },
  }), /could not find a step/);
  assert.equal(clicks, 2);
  assert.equal(asked, 8);
});

test('long pages: the passages that fit the question are chosen, within the limit', () => {
  const filler = Array.from({ length: 900 }, (_, n) => `Line ${n} says ordinary things about the weather and the town.`);
  filler[700] = 'The library opens at nine on Saturdays.';
  const page = filler.join('\n');
  const found = pick(page, 'When does the library open on Saturday?', 12000);
  assert.match(found.text, /opens at nine/);
  assert.ok(found.text.length <= 12000 && found.share < 1);
  const mixed = [...filler];
  for (let n = 100; n < 400; n += 10) mixed[n] = 'The population and the cities nearby are compared here.';
  for (let n = 800; n < 806; n++) mixed[n] = 'The climate is mild; this climate has wet winters.';
  assert.match(pick(mixed.join('\n'), 'Compare the population and climate of these cities', 9000).text, /wet winters/);
  const general = pick(page, 'Summarize', 12000).text;
  assert.match(general, /Line 0 /);
  assert.match(general, /Line 8\d\d /); // spread to the end, not only the start
  assert.deepEqual(pick('short', 'x', 100), { text: 'short', share: 1 });
});

test('bookmark files can be written and read back', () => {
  const list = [{ url: 'https://a.com/?x=1&y="2"', title: 'Çay <&> "tea"' }, { url: 'https://b.com/', title: 'B' }];
  assert.deepEqual(bookmarks.parse(bookmarks.write(list)), list);
  assert.deepEqual(bookmarks.parse('<DT><A ADD_DATE="1" HREF="https://c.com/" ICON="data:x">It&#39;s</A>'), [{ url: 'https://c.com/', title: "It's" }]);
});

test('saved data: bad values are ignored and damaged files do not stop the browser', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'store-'));
  const file = path.join(folder, 'browser-data.json');
  fs.writeFileSync(file, JSON.stringify({ settings: { search: 'evil', theme: 'dark', sidebar: false, other: 1 }, bookmarks: {}, history: [] }));
  const store = new Store(folder);
  assert.deepEqual([store.data.settings.search, store.data.settings.theme, store.data.settings.sidebar, store.data.settings.other], ['brave', 'dark', false, undefined]);
  assert.deepEqual(store.data.bookmarks, []);
  assert.equal(store.addBookmarks([{ url: 'https://a.com/', title: 'A' }, { url: 'https://a.com/', title: 'A' }, { url: 'javascript:alert(1)', title: 'bad' }]), 1);
  store.setShortcuts([{ name: '/my list', mode: 'x', text: ' hi ' }, { name: '', text: 'x' }]);
  assert.deepEqual(store.data.shortcuts, [{ name: 'my-list', mode: 'ask', text: 'hi' }]);
  clearTimeout(store.timer);
  fs.writeFileSync(file, '{broken');
  const again = new Store(folder);
  clearTimeout(again.timer);
  assert.equal(again.data.settings.search, 'brave');
  assert.ok(fs.existsSync(file + '.damaged'));
  const chats = new Chats(folder);
  for (let n = 0; n < 210; n++) chats.put({ id: n, title: 't', time: n, items: [] });
  clearTimeout(chats.timer);
  assert.equal(chats.list().length, 200);
  assert.equal(chats.list()[0].id, 209);
  fs.rmSync(folder, { recursive: true });
});

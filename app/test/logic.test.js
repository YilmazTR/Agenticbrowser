const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAction, schemaFor, isRoutine, check, split, run } = require('../src/agent');
const { toUrl } = require('../src/address');
const ollama = require('../src/ollama');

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
  assert.equal(split(text).join(''), text);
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

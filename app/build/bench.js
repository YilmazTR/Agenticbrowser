// Synthetic local workloads, not network or renderer timings. Run with node build/bench.js.
const { Store } = require('../src/store');
const { Tabs } = require('../src/tabs');
const { performance } = require('node:perf_hooks');
const assert = require('node:assert/strict');
const entries = Array.from({ length: 3000 }, (_, i) => ({ title: 'Article ' + i, url: 'https://example.org/articles/' + i }));
const store = Object.assign(Object.create(Store.prototype), { data: { bookmarks: [], history: entries }, save() {} });
function bench(label, n, fn) {
  const samples = [];
  for (let i = 0; i < 11; i++) {
    const start = performance.now();
    for (let j = 0; j < n; j++) fn(j);
    if (i >= 2) samples.push(performance.now() - start);
  }
  console.log(label, samples.sort((a, b) => a - b)[4].toFixed(3), 'ms (median of 9)');
}
bench('100 suggestions, frequent term', 100, () => assert.equal(store.suggest('article').length, 8));
bench('100 suggestions, rare term', 100, () => assert.equal(store.suggest('2999').length, 1));
bench('100 history searches', 100, () => assert.equal(store.searchHistory('article').length, 300));
let calls = 0;
const tabs = new Tabs({ window: { getContentSize: () => [1280, 800] }, store, changed() {} });
const saved = entries.slice(0, 100);
for (const t of saved) {
  const tab = tabs.open({ ...t, activate: false });
  tab.view = { setVisible() { calls++; }, setBounds() { calls++; }, webContents: { focus() {} } };
}
tabs.show(tabs.list[0]);
calls = 0;
for (let j = 1; j <= 100; j++) tabs.show(tabs.list[j % 100]);
console.log('Native visibility/bounds calls for 100 switches among 100 mock views:', calls);

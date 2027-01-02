// Chooses what the model reads when a page is longer than it can take in at once.
const CHUNK = 1500;

/** Cut text into pieces of at most `size`, at line or word breaks where possible. Nothing is lost. */
function split(text, size) {
  const parts = [];
  while (text.length > size) {
    let cut = text.lastIndexOf('\n', size);
    if (cut < size / 2) cut = text.lastIndexOf(' ', size);
    if (cut < size / 2) cut = size;
    parts.push(text.slice(0, cut));
    text = text.slice(cut);
  }
  return [...parts, text];
}

const list = text => (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).map(w => w.slice(0, 7)); // the start of a word survives most endings
const count = text => { const found = new Map(); for (const w of list(text)) found.set(w, (found.get(w) || 0) + 1); return found; };

/**
 * The passages most likely to answer the question, in page order, within `limit` characters.
 * Without any matching words, as in "summarize this", passages are spread evenly over the page.
 */
function pick(text, question, limit) {
  if (text.length <= limit) return { text, share: 1 };
  const chunks = split(text, CHUNK), room = Math.max(1, Math.floor(limit / (CHUNK + 5)));
  const counts = chunks.map(count), wanted = [...new Set(list(question))];
  const weight = new Map(wanted.map(w => {
    const found = counts.filter(c => c.has(w)).length;
    return [w, found ? Math.log(1 + chunks.length / found) : 0];
  }));
  // A word on most of the page, or none at all, says nothing about where to look.
  const useful = wanted.filter(w => weight.get(w) > Math.log(3));
  const chosen = new Set([0]);
  const add = i => { if (i < chunks.length && chosen.size < room) chosen.add(i); };
  if (useful.length) {
    // A passage that uses a word often is probably about it; one mention is probably in passing.
    const value = (i, w) => weight.get(w) * (counts[i].get(w) || 0) / ((counts[i].get(w) || 0) + 2);
    const total = chunks.map((_, i) => useful.reduce((sum, w) => sum + value(i, w), 0));
    const order = rate => chunks.map((_, i) => i).filter(i => rate(i) > 0).sort((a, b) => rate(b) - rate(a) || total[b] - total[a] || a - b);
    // First the best passage for each word, so that no part of the question is forgotten; then the best overall.
    const firsts = useful.map(w => order(i => value(i, w))[0]).sort((a, b) => total[b] - total[a]);
    firsts.forEach(add);
    for (const i of order(i => total[i])) { add(i); add(i + 1); }
  }
  const even = Math.max(1, room - chosen.size);
  for (let n = 0; n < even && chosen.size < room; n++) chosen.add(Math.floor((n + 0.5) * chunks.length / even));
  const order = [...chosen].sort((a, b) => a - b);
  const out = order.map((i, n) => (n && order[n - 1] !== i - 1 ? '\n[…]\n' : '') + chunks[i]).join('');
  return { text: out, share: order.reduce((sum, i) => sum + chunks[i].length, 0) / text.length };
}

module.exports = { split, pick };

// Talks to Ollama on this computer. Nothing here can reach an online model.
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');

class ModelError extends Error {}

const HOST = (() => {
  const url = new URL(process.env.AGENTIC_OLLAMA_URL || 'http://127.0.0.1:11434');
  if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('The model must run on this computer.');
  return url.origin;
})();
const CONTEXT = 16384; // the same for every request: changing it makes Ollama reload the model

// Models that did well in testing, best first. Others still work when chosen by hand.
const PREFERRED = [/^gemma4/, /^qwen2\.5:14b/, /^qwen3:(8b|latest|14b)/, /^qwen/, /^mistral/, /^llama3/];

async function call(path, body, signal) {
  let res;
  try {
    // The configured origin is local. Never forward a request to a redirect target.
    res = await fetch(HOST + path, {
      redirect: 'manual', signal,
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ModelError('Ollama is not running.');
  }
  if (res.status >= 300 && res.status < 400) {
    await res.body?.cancel();
    throw new ModelError('Ollama returned a redirect. Use its direct local address.');
  }
  if (!res.ok) {
    const detail = await res.json().then(r => r.error, () => res.statusText);
    throw new ModelError(`Ollama could not do that: ${detail}`);
  }
  return res;
}

async function* lines(res, signal) {
  const decoder = new TextDecoder();
  let rest = '';
  try {
    for await (const chunk of res.body) {
      const parts = (rest + decoder.decode(chunk, { stream: true })).split('\n');
      rest = parts.pop();
      for (const part of parts) if (part.trim()) yield JSON.parse(part);
    }
    if (rest.trim()) yield JSON.parse(rest);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ModelError('The connection to Ollama was interrupted.');
  }
}

/** Names of installed chat models. Cloud models listed by Ollama are left out: they do not run here. */
async function models() {
  const { models: list = [] } = await (await call('/api/tags')).json();
  return list.filter(m => !m.remote_host && !m.remote_model && !/[:-]cloud$/.test(m.name))
    .filter(m => (m.capabilities ? m.capabilities.includes('completion') : !/embed/.test(m.name)))
    .map(m => m.name);
}

function choose(names, saved) {
  if (names.includes(saved)) return saved;
  for (const pattern of PREFERRED) {
    const match = names.find(n => pattern.test(n));
    if (match) return match;
  }
  return names[0] || '';
}

/** Send a conversation. onText receives the reply as it is written. */
async function chat({ model, messages, schema, limit = 1500, signal, onText }) {
  const res = await call('/api/chat', {
    model, messages, stream: true, think: false, keep_alive: '15m', ...(schema && { format: schema }),
    options: { temperature: schema ? 0 : 0.3, num_ctx: CONTEXT, num_predict: limit },
  }, signal);
  let text = '';
  for await (const part of lines(res, signal)) {
    if (part.error) throw new ModelError(`Ollama could not do that: ${part.error}`);
    const piece = part.message?.content || '';
    if (piece) { text += piece; onText?.(piece); }
  }
  return text;
}

function suggested() {
  return os.totalmem() > 20e9 ? 'qwen2.5:14b' : 'qwen3:8b';
}

async function download(name, onProgress, signal) {
  for await (const part of lines(await call('/api/pull', { model: name }, signal), signal)) {
    if (part.error) throw new ModelError(part.error);
    onProgress(part.total ? Math.round(100 * (part.completed || 0) / part.total) : null);
  }
}

/** Start an installed Ollama. Returns false when it is not installed. */
async function start() {
  const binary = ['/opt/homebrew/bin/ollama', '/usr/local/bin/ollama', '/usr/bin/ollama'].find(p => fs.existsSync(p));
  const opened = process.platform === 'darwin' &&
    await new Promise(done => execFile('open', ['-g', '-a', 'Ollama'], error => done(!error)));
  if (!opened && !binary) return false;
  if (!opened) spawn(binary, ['serve'], { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 40; i++) {
    if (await call('/api/version').then(() => true, () => false)) return true;
    await new Promise(r => setTimeout(r, 500));
  }
  throw new ModelError('Ollama was started but is not answering yet. Try again in a moment.');
}

module.exports = { ModelError, models, choose, chat, suggested, download, start };

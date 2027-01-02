// Lets the assistant read and use a tab, through the script in tab-preload.js.
const { randomUUID } = require('node:crypto');
const { ipcMain } = require('electron');
const { AgentError, TaskError } = require('./agent');

const waiting = new Map();
ipcMain.on('bridge-reply', (event, { id, value, error }) => {
  const call = waiting.get(id);
  if (!call || call.frame !== event.senderFrame) return;
  waiting.delete(id);
  if (error) call.reject(new AgentError(error)); else call.resolve(value);
});

/** Ask a frame's preload script to do something. */
function bridge(frame, name, args = [], wait = 8000) {
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const timer = setTimeout(() => {
      waiting.delete(id);
      reject(new AgentError('The page is not responding. It may be showing a message that needs your answer.'));
    }, wait);
    const end = done => value => { clearTimeout(timer); done(value); };
    waiting.set(id, { frame, resolve: end(resolve), reject: end(reject) });
    try { frame.send('bridge', { id, name, args }); } catch {
      waiting.delete(id);
      end(reject)(new AgentError('That part of the page is gone.'));
    }
  });
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});

/** Wait until a page has loaded, without waiting forever for pages that never go quiet. */
async function settle(tab, signal) {
  await sleep(400, signal);
  for (let i = 0; i < 60 && tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents.isLoading(); i++) await sleep(200, signal);
  await sleep(300, signal);
}

/** Everything readable in a tab: its outline, controls, and which frame each control is in. */
async function read(tab) {
  const view = { url: tab.url, title: tab.title, text: '', items: [] }, where = new Map();
  if (!tab.view || tab.error) {
    view.text = tab.error ? `(This page could not be opened: ${tab.error.text})` : '(This is an empty new tab. Use goto.)';
    return { view, where };
  }
  const main = tab.view.webContents.mainFrame;
  for (const frame of main.framesInSubtree) {
    const start = view.items.length + 1;
    let data;
    try { data = await bridge(frame, 'observe', [start], frame === main ? 15000 : 2000); } catch (error) {
      if (frame === main) throw error;
      continue; // an embedded frame that is still loading or has gone
    }
    if (!data?.text && frame !== main) continue;
    if (frame === main) Object.assign(view, { title: data.title, text: data.text });
    else view.text += `\nEMBEDDED FRAME:\n${data.text}`;
    data.items.forEach((item, n) => { view.items.push(item); where.set(item.id, { frame, n }); });
  }
  return { view, where };
}

class Page {
  constructor(tabs, tab, signal) {
    Object.assign(this, { tabs, tab, signal, known: new Set(tabs.list), where: new Map() });
  }

  async look() {
    await settle(this.tab, this.signal);
    for (const tab of this.tabs.list) {
      if (this.known.has(tab)) continue;
      this.known.add(tab);
      if (tab.opener === this.tab) { this.tab = tab; await settle(tab, this.signal); }
    }
    if (!this.tabs.list.includes(this.tab)) {
      if (!this.tabs.list.includes(this.tab.opener)) throw new TaskError('I stopped because the tab I was working in was closed.');
      this.tab = this.tab.opener;
    }
    for (let attempt = 1; ; attempt++) {
      try {
        const { view, where } = await read(this.tab);
        this.where = where;
        return view;
      } catch (error) { // the page moved on while it was being read
        if (!(error instanceof AgentError)) throw error;
        if (attempt === 3) throw new TaskError(error.message);
        await settle(this.tab, this.signal);
      }
    }
  }

  async scroll(fraction) {
    const frame = this.tab.view?.webContents.mainFrame;
    // Only moves what the user sees: the assistant reads the next part either way.
    if (frame) await bridge(frame, 'scroll', [fraction], 2000).catch(() => {});
  }

  async act(action, item) {
    const wc = this.tab.view?.webContents;
    if (action.action === 'goto') return this.tabs.go(this.tab, action.url);
    if (action.action === 'wait') return sleep(2000, this.signal);
    if (action.action === 'back') {
      if (wc?.navigationHistory.canGoBack()) return wc.navigationHistory.goBack();
      if (!this.tabs.list.includes(this.tab.opener)) throw new AgentError('There is no previous page.');
      const { opener } = this.tab;
      this.tabs.close(this.tab);
      this.tab = opener;
      return undefined;
    }
    const { frame, n } = this.where.get(item.id);
    if (action.action === 'select') return bridge(frame, 'select', [n, item, action.option]);
    if (action.action === 'type') {
      await bridge(frame, 'type', [n, item, action.text]);
      if (action.submit) { await sleep(150, this.signal); await bridge(frame, 'enter', [n]); }
      return undefined;
    }
    const aim = await bridge(frame, 'aim', [n, item]);
    if (aim.top && this.tabs.active === this.tab) {
      const zoom = wc.getZoomFactor(), at = { x: Math.round(aim.x * zoom), y: Math.round(aim.y * zoom) };
      wc.sendInputEvent({ type: 'mouseMove', ...at });
      wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...at });
      wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...at });
      await sleep(500, this.signal);
      // No answer, or an answer from a newer page, means the click already opened something.
      const after = await bridge(frame, 'clicked', [], 1500).catch(() => null);
      if (!after || after.clicked || after.visit !== aim.visit) return undefined;
    }
    return bridge(frame, 'click', [n, item]); // tabs in the background and embedded frames
  }
}

module.exports = { Page, read };

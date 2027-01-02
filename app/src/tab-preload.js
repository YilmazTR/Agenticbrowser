// Runs in every page and frame, separated from the page's own scripts. It reads the page for the assistant
// and carries out approved actions. The page cannot see or call it.
const { ipcRenderer } = require('electron');

const observe = (start) => {
  const CONTROLS = 'a[href],button,input,textarea,select,summary,[contenteditable=""],[contenteditable=true],[onclick],' +
    ['button', 'link', 'checkbox', 'radio', 'tab', 'menuitem', 'option', 'switch', 'combobox', 'textbox', 'searchbox']
      .map(r => `[role=${r}]`).join(',');
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IFRAME', 'HEAD']);
  const clean = s => (s || '').replace(/[\s\p{C}]+/gu, ' ').trim();
  const visible = el => {
    const s = getComputedStyle(el);
    return s.visibility === 'visible' && s.display !== 'none';
  };
  const secret = el => {
    const hint = [el.autocomplete, el.name, el.id, el.getAttribute('aria-label'), el.placeholder].join(' ').toLowerCase();
    return el.type === 'password' || /passw|passcode|şifre|parola|one-time-code|\bcc-|card.?num|cvv|cvc|kart.?num/.test(hint);
  };
  const info = el => {
    const tag = el.tagName.toLowerCase(), type = (el.type || '').toLowerCase(), role = el.getAttribute('role') || '';
    let kind = role || 'button';
    if (tag === 'a') kind = 'link';
    else if (tag === 'select') kind = 'dropdown';
    else if (type === 'checkbox' || type === 'radio') kind = type;
    else if (tag === 'textarea' || el.isContentEditable ||
             (tag === 'input' && !['button', 'submit', 'reset', 'image'].includes(type))) kind = 'textbox';
    const by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
      .map(i => el.getRootNode().getElementById?.(i)?.innerText || '').join(' ');
    const form = kind === 'dropdown' || kind === 'textbox' || kind === 'checkbox' || kind === 'radio';
    const label = clean(el.getAttribute('aria-label')) || clean(by) ||
      (el.labels && el.labels.length ? clean([...el.labels].map(l =>
        tag === 'select' ? [...l.childNodes].filter(n => n !== el).map(n => n.textContent).join(' ') : l.innerText).join(' ')) : '') ||
      (form ? '' : clean(el.innerText) || clean(el.value) || clean(el.querySelector?.('img[alt]')?.alt)) ||
      clean(el.placeholder) || clean(el.title) || clean(el.name);
    const isSecret = secret(el);
    const out = {kind, label: label.slice(0, 120), href: tag === 'a' ? el.href : '', secret: isSecret, options: []};
    if (kind === 'dropdown') out.options = [...el.options].filter(o => !o.disabled).map(o => clean(o.label)).slice(0, 60);
    out.sends = el.form ? el.form.action : '';
    return out;
  };
  const state = (el, i) => {
    if (i.secret) return ' (private field, leave alone)';
    if (i.kind === 'dropdown') return ` selected "${clean(el.selectedOptions[0]?.label)}" options: ${i.options.join(' / ')}`;
    if (i.kind === 'checkbox' || i.kind === 'radio' || i.kind === 'switch')
      return (el.checked ?? el.getAttribute('aria-checked') === 'true') ? ' (on)' : ' (off)';
    if (i.kind === 'textbox') return ` contains "${clean(el.value ?? el.innerText).slice(0, 120)}"`;
    return '';
  };

  const els = [], items = [], seen = new Set();
  let text = '';
  const walk = node => {
    if (text.length > 200000 || els.length >= 1500 || seen.has(node)) return;
    if (node.nodeType === 3) { text += node.data.replace(/[\s\p{C}]+/gu, ' '); return; }
    if (node.nodeType !== 1 || SKIP.has(node.tagName.toUpperCase())) return;
    const style = getComputedStyle(node);
    if (style.display === 'none') return;
    seen.add(node);
    if (node.matches(CONTROLS) && visible(node) && !node.disabled && !['hidden', 'file'].includes(node.type)) {
      const box = node.getBoundingClientRect(), labelBox = node.labels?.[0]?.getBoundingClientRect();
      if ((box.width && box.height) || (labelBox && labelBox.width)) {
        const i = info(node);
        i.id = start + els.length;
        els.push(node); items.push(i);
        text += ` [${i.id}] ${i.kind} "${i.label}"${state(node, i)} `;
        if (i.kind !== 'button' || !node.querySelector(CONTROLS)) return;
      }
    }
    if (style.visibility !== 'visible' && !node.children.length) return;
    const block = !style.display.startsWith('inline') && style.display !== 'contents';
    const cell = style.display === 'table-cell';
    if (block && !cell) text += '\n';
    if (/^H[1-6]$/.test(node.tagName)) text += '# ';
    if (node.tagName === 'BR') text += '\n';
    if (node.tagName === 'IMG' && node.alt) text += ` (image: ${clean(node.alt)}) `;
    const kids = node.shadowRoot ? node.shadowRoot.childNodes
      : node.tagName === 'SLOT' && node.assignedNodes().length ? node.assignedNodes() : node.childNodes;
    for (const kid of kids) walk(kid);
    if (cell) text += ' | '; else if (block) text += '\n';
  };
  for (const d of document.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]')) {
    const b = d.getBoundingClientRect();
    if (b.width && b.height && visible(d)) { text += '\nDIALOG ON TOP OF THE PAGE:\n'; walk(d); text += '\nEND OF DIALOG\n'; }
  }
  if (document.body) walk(document.body);
  text = text.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim();
  return {els, info, data: {title: clean(document.title), text, items}};
};

let view = null, clicked = false;
const visit = crypto.getRandomValues(new Uint32Array(2)).join(); // tells this page load apart from the next one in the same frame

const inside = (node, target) => {
  for (let n = node; n; n = n.parentNode || n.host) if (n === target) return true;
  return false;
};

/** The live control, only if it is still what the user was shown. */
function live(n, before) {
  const el = view?.els[n], now = el?.isConnected && view.info(el);
  if (!now || ['kind', 'label', 'href', 'secret', 'sends'].some(k => now[k] !== before[k]))
    throw new Error('The page changed since this was decided, so nothing was done. Look again.');
  return el;
}

const OPERATIONS = {
  observe(start) {
    if (window !== window.top && (innerWidth < 50 || innerHeight < 50)) return null;
    view = observe(start);
    return view.data;
  },
  aim(n, before) {
    let el = live(n, before);
    const box = el.getBoundingClientRect();
    if ((!box.width || !box.height) && el.labels?.[0]) el = el.labels[0]; // styled checkbox: the label is the visible part
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = [...el.getClientRects()].find(c => c.width && c.height);
    if (!r) throw new Error('That control is not visible.');
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    let hit = document.elementFromPoint(x, y);
    while (hit?.shadowRoot?.elementFromPoint(x, y) && hit.shadowRoot.elementFromPoint(x, y) !== hit)
      hit = hit.shadowRoot.elementFromPoint(x, y);
    if (hit && !inside(hit, el))
      throw new Error('Something on top of the page is covering it. Close or accept that first.');
    clicked = false;
    window.addEventListener('click', () => { clicked = true; }, { capture: true, once: true });
    return { x, y, visit, top: window === window.top };
  },
  clicked: () => ({ clicked, visit }),
  click(n, before) {
    const el = live(n, before);
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup'])
      el.dispatchEvent(new (type.startsWith('p') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, composed: true }));
    el.click();
  },
  type(n, before, text) {
    const el = live(n, before);
    el.focus();
    if (el.isContentEditable) {
      getSelection().selectAllChildren(el);
      document.execCommand('insertText', false, text);
      return;
    }
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
    if (!(el instanceof proto)) throw new Error('Text cannot be typed there.');
    if (el.readOnly) throw new Error('That field cannot be edited.');
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, text);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: text, inputType: 'insertText' }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (text && !el.value) throw new Error(`That field did not accept the text. It expects a ${el.type}.`);
  },
  enter(n) {
    const el = view.els[n];
    const key = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
    const go = el.dispatchEvent(new KeyboardEvent('keydown', key)) && el.dispatchEvent(new KeyboardEvent('keypress', key));
    el.dispatchEvent(new KeyboardEvent('keyup', key));
    if (go && el.form && el.isConnected && el.tagName !== 'TEXTAREA') el.form.requestSubmit();
  },
  select(n, before, option) {
    const el = live(n, before);
    const choice = [...el.options].find(o => o.label.replace(/[\s\p{C}]+/gu, ' ').trim() === option);
    if (!choice) throw new Error('That option is no longer there.');
    choice.selected = true;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  },
  scroll(fraction) { window.scrollTo(0, document.documentElement.scrollHeight * fraction); }, // returns a promise we must not pass on
};

ipcRenderer.on('bridge', (_event, { id, name, args }) => {
  let reply;
  try { reply = { value: OPERATIONS[name](...args) }; } catch (error) { reply = { error: error.message }; }
  ipcRenderer.send('bridge-reply', { id, ...reply });
});

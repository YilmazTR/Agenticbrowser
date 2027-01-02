// Turns the page into an outline a model can read: text in page order, with each control shown as [number].
(start) => {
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
}

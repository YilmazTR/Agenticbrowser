// The menu bar, the toolbar menu, and the menus for pages and tabs.
const { Menu, clipboard, shell } = require('electron');
const { SEARCH } = require('./address');

const MAC = process.platform === 'darwin';
const SITE = 'https://github.com/YilmazTR/Agenticbrowser';
const line = { type: 'separator' };

/** context: { window(), tabs(), store, commands, focusUi, ui, clearData } */
function menus({ window, tabs, store, commands, focusUi, ui, clearData }) {
  const active = () => tabs().active, contents = () => active()?.view?.webContents;
  const item = (label, accelerator, click) => ({ label, ...(accelerator && { accelerator }), click: () => { if (window() && !window().isDestroyed()) click(); } });
  const open = template => Menu.buildFromTemplate(template).popup({ window: window() });
  const step = n => { const { list } = tabs(); tabs().show(list[(list.indexOf(active()) + n + list.length) % list.length]); };
  const toggleAssistant = () => {
    commands.settings({ sidebar: !store().data.settings.sidebar });
    if (store().data.settings.sidebar) focusUi('assistant');
  };

  const NEW_TAB = item('New Tab', 'CmdOrCtrl+T', () => commands.newTab());
  const SEARCH_TABS = item('Search Tabs', 'CmdOrCtrl+Shift+A', () => focusUi('shelf'));
  const NEW_PRIVATE = item('New Private Tab', 'CmdOrCtrl+Shift+N', () => commands.newTab(true));
  const HISTORY = item('Show History', MAC ? 'CmdOrCtrl+Y' : 'Ctrl+H', () => commands.openPage('history'));
  const BOOKMARKS = item('Show Bookmarks', MAC ? 'Alt+Cmd+B' : 'Ctrl+Shift+O', () => commands.openPage('bookmarks'));
  const SETTINGS = item('Settings…', 'CmdOrCtrl+,', () => commands.openPage('settings'));
  const FIND = item('Find in Page', 'CmdOrCtrl+F', () => { if (active().url) focusUi('find'); });
  const PRINT = item('Print…', 'CmdOrCtrl+P', () => contents()?.print());
  const CLEAR = item('Clear Browsing Data…', '', clearData);

  function bar() {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...(MAC ? [{ role: 'appMenu', submenu: [{ role: 'about' }, line, SETTINGS, line, { role: 'services' }, line, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, line, { role: 'quit' }] }] : []),
      { label: 'File', submenu: [
        NEW_TAB, NEW_PRIVATE,
        item('Open Address', 'CmdOrCtrl+L', () => focusUi('address')),
        item('Reopen Closed Tab', 'CmdOrCtrl+Shift+T', () => tabs().reopen()),
        item('Close Tab', 'CmdOrCtrl+W', () => tabs().close(active())),
        line, PRINT, CLEAR,
        ...(MAC ? [] : [SETTINGS, line, { role: 'quit' }]),
      ] },
      { label: 'Edit', submenu: [...['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].map(role => ({ role })), line, FIND] },
      { label: 'View', submenu: [
        item('Reload', 'CmdOrCtrl+R', () => commands.reload()),
        item('Show or Hide Assistant', 'CmdOrCtrl+J', toggleAssistant),
        line,
        item('Actual Size', 'CmdOrCtrl+0', () => tabs().zoom(0)),
        item('Zoom In', 'CmdOrCtrl+Plus', () => tabs().zoom(1)),
        { ...item('Zoom In', 'CmdOrCtrl+=', () => tabs().zoom(1)), visible: false },
        item('Zoom Out', 'CmdOrCtrl+-', () => tabs().zoom(-1)),
        { role: 'togglefullscreen' },
        item('Developer Tools', MAC ? 'Alt+Cmd+I' : 'Ctrl+Shift+I', () => contents()?.toggleDevTools()),
      ] },
      { label: 'History', submenu: [item('Back', 'CmdOrCtrl+[', () => commands.back()), item('Forward', 'CmdOrCtrl+]', () => commands.forward()), line, HISTORY] },
      { label: 'Bookmarks', submenu: [item('Add or Remove Bookmark', 'CmdOrCtrl+D', () => commands.bookmark()), BOOKMARKS] },
      { label: 'Tabs', submenu: [
        SEARCH_TABS,
        item('Pin or Unpin Tab', 'CmdOrCtrl+Shift+P', () => commands.pin(active().id)),
        item('Mute or Unmute Tab', 'CmdOrCtrl+Shift+M', () => commands.mute(active().id)),
        line,
        item('Next Tab', 'Ctrl+Tab', () => step(1)),
        item('Previous Tab', 'Ctrl+Shift+Tab', () => step(-1)),
        ...Array.from({ length: 9 }, (_, n) => item(n === 8 ? 'Last Tab' : `Tab ${n + 1}`, `CmdOrCtrl+${n + 1}`, () => {
          const tab = n === 8 ? tabs().list.at(-1) : tabs().list[n];
          if (tab) tabs().show(tab);
        })),
      ] },
      { role: 'windowMenu' },
      { role: 'help', submenu: [
        { label: 'Agentic Browser on GitHub', click: () => shell.openExternal(SITE) },
        { label: 'Report a Problem', click: () => shell.openExternal(`${SITE}/issues/new/choose`) },
      ] },
    ]));
  }

  const main = () => open([NEW_TAB, NEW_PRIVATE, SEARCH_TABS, line, BOOKMARKS, HISTORY, line, FIND, PRINT, line, CLEAR, SETTINGS]);

  function tab(t) {
    const { list } = tabs();
    const close = others => { for (const x of others) tabs().close(x); };
    open([
      item('New Tab', '', () => commands.newTab()),
      item(t.pinned ? 'Unpin Tab' : 'Pin Tab', '', () => commands.pin(t.id)),
      item(t.muted ? 'Unmute Tab' : 'Mute Tab', '', () => commands.mute(t.id)),
      { ...item('Duplicate Tab', '', () => tabs().open({ url: t.url, opener: t })), enabled: !!t.url },
      { ...item('Reload', '', () => t.view?.webContents.reload()), enabled: !!t.view },
      line,
      item('Close Tab', '', () => tabs().close(t)),
      { ...item('Close Other Tabs', '', () => close(list.filter(x => x !== t && !x.pinned && x.private === t.private))), enabled: list.length > 1 },
      { ...item('Close Tabs to the Right', '', () => close(list.slice(list.indexOf(t) + 1).filter(x => !x.pinned && x.private === t.private))), enabled: list.at(-1) !== t },
    ]);
  }

  function page(t, p) {
    const wc = t.view.webContents, items = [];
    const add = (label, click, enabled = true) => items.push({ label, click, enabled });
    if (p.linkURL) {
      add('Open link in new tab', () => tabs().open({ url: p.linkURL, activate: false, load: true, opener: t }));
      if (!t.private) add('Open link in private tab', () => tabs().open({ url: p.linkURL, hidden: true }));
      add('Copy link', () => clipboard.writeText(p.linkURL));
      items.push(line);
    }
    if (p.mediaType === 'image') {
      add('Save image', () => wc.downloadURL(p.srcURL));
      add('Copy image', () => wc.copyImageAt(p.x, p.y));
      items.push(line);
    }
    const text = p.selectionText.trim();
    if (text) {
      add('Copy', () => wc.copy());
      add('Ask the assistant about this', () => { commands.settings({ sidebar: true }); focusUi('assistant'); ui('quote', text.slice(0, 4000)); });
      add(`Search for “${text.slice(0, 30)}${text.length > 30 ? '…' : ''}”`, () => tabs().open({ url: SEARCH[store().data.settings.search].query + encodeURIComponent(text), opener: t }));
      items.push(line);
    }
    if (p.isEditable) {
      for (const word of p.dictionarySuggestions) add(word, () => wc.replaceMisspelling(word));
      add('Cut', () => wc.cut(), p.editFlags.canCut);
      add('Paste', () => wc.paste(), p.editFlags.canPaste);
      items.push(line);
    }
    add('Back', () => wc.navigationHistory.goBack(), wc.navigationHistory.canGoBack());
    add('Reload', () => wc.reload());
    add('Inspect', () => wc.inspectElement(p.x, p.y));
    open(items);
  }

  return { bar, main, tab, page };
}

module.exports = { menus };

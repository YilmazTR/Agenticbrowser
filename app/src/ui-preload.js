const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('browser', {
  call: (name, ...args) => ipcRenderer.invoke('ui', name, ...args),
  on: handler => { ipcRenderer.on('ui', (_event, name, data) => handler(name, data)); },
});

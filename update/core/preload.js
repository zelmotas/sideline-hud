const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sideline', {
  place: o => ipcRenderer.send('place', o),
  state: o => ipcRenderer.send('state', o),
  ghost: v => ipcRenderer.send('ghost', v),
  quit: () => ipcRenderer.send('quit'),
  ov: m => ipcRenderer.send('ov', m),
  ovEdit: v => ipcRenderer.send('ovEdit', v),
  restart: () => ipcRenderer.send('restart'),
  checkUpdate: () => ipcRenderer.send('checkUpdate'),
  info: () => ipcRenderer.invoke('info'),
  onCmd: cb => ipcRenderer.on('cmd', (_e, c) => cb(c))
});

const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ovl', {
  onMsg: cb => ipcRenderer.on('ov', (_e, m) => cb(m)),
  editDone: () => ipcRenderer.send('ovEditDone')
});

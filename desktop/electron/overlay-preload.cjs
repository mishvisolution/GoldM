const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlay', {
  onArm: (callback) => {
    const listener = (_event, kind) => callback(kind || null);
    ipcRenderer.on('arm-draw', listener);
  },
  drawn: (payload) => ipcRenderer.send('region-drawn', payload),
  onMasks: (callback) => {
    const listener = (_event, regions) => callback(regions || []);
    ipcRenderer.on('show-masks', listener);
  }
});

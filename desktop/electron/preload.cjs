const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('goldm', {
  isDesktop: true,
  pickRegions: () => ipcRenderer.invoke('pick-regions'),
  capture: (regions) => ipcRenderer.invoke('capture', regions),
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke('always-on-top', enabled),
  onAlwaysOnTop: (callback) => {
    const listener = (_event, enabled) => callback(!!enabled);
    ipcRenderer.on('always-on-top-changed', listener);
    return () => ipcRenderer.removeListener('always-on-top-changed', listener);
  },
  enterCapture: () => ipcRenderer.invoke('enter-capture'),
  exitCapture: () => ipcRenderer.invoke('exit-capture'),
  revealWindow: () => ipcRenderer.invoke('reveal-window'),
  armDraw: (kind) => ipcRenderer.send('arm-draw', kind),
  showMasks: (regions) => ipcRenderer.send('show-masks', regions),
  clickPoint: (x, y) => ipcRenderer.invoke('click-point', { x, y }),
  fillPoint: (x, y, text) => ipcRenderer.invoke('fill-point', { x, y, text }),
  onRegionDrawn: (callback) => {
    const listener = (_event, region) => callback(region);
    ipcRenderer.on('region-drawn', listener);
    return () => ipcRenderer.removeListener('region-drawn', listener);
  },
  openPopup: (name) => ipcRenderer.invoke('open-popup', name),
  openStrike: (request) => ipcRenderer.invoke('open-strike', request),
  strikeSession: () => ipcRenderer.invoke('strike-session'),
  publishStrike: (feed) => ipcRenderer.send('publish-strike', feed),
  onStrikeFeed: (callback) => {
    const listener = (_event, feed) => callback(feed);
    ipcRenderer.on('strike-feed', listener);
    return () => ipcRenderer.removeListener('strike-feed', listener);
  },
  onStrikeRefresh: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('strike-refresh', listener);
    return () => ipcRenderer.removeListener('strike-refresh', listener);
  },
  setStrikeBusy: (trading) => ipcRenderer.send('strike-busy', !!trading),
  closeWindow: () => ipcRenderer.send('window-close'),
  minimizeWindow: () => ipcRenderer.send('window-minimize'),
  zoomWindow: () => ipcRenderer.invoke('window-zoom'),
  dragWindow: (dx, dy) => ipcRenderer.send('window-drag-to', dx, dy),
  endDrag: () => ipcRenderer.send('window-drag-end'),
  machineId: () => ipcRenderer.invoke('machine-id'),
  closePrivateWindows: () => ipcRenderer.invoke('close-private-windows')
});

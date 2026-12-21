const { contextBridge, ipcRenderer } = require('electron');

function apiBase() {
  const fromEnv = process.env.GOLDM_API;
  if (fromEnv && fromEnv.trim()) return fromEnv.trim().replace(/\/$/, '');
  const arg = process.argv.find((item) => item.startsWith('--goldm-api='));
  if (arg) return decodeURIComponent(arg.slice('--goldm-api='.length)).replace(/\/$/, '');
  return 'http://localhost:5080';
}

contextBridge.exposeInMainWorld('goldm', {
  isDesktop: true,
  apiBase: apiBase(),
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
  setWindowMode: (mode) => ipcRenderer.invoke('window-mode', mode === 'desk' ? 'desk' : 'login'),
  dragWindow: (dx, dy) => ipcRenderer.send('window-drag-to', dx, dy),
  endDrag: () => ipcRenderer.send('window-drag-end'),
  appVersion: () => ipcRenderer.invoke('app-version'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onUpdateProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('update-progress', listener);
    return () => ipcRenderer.removeListener('update-progress', listener);
  },
  machineId: () => ipcRenderer.invoke('machine-id'),
  closePrivateWindows: () => ipcRenderer.invoke('close-private-windows')
});

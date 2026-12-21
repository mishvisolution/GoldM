const { execFile, spawn } = require('child_process');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const { app, BrowserWindow, desktopCapturer, ipcMain, screen, shell } = require('electron');
const path = require('path');
const { clickPhysical, fillPhysical } = require('./click-win.cjs');
const { startStaticServer } = require('./static-server.cjs');

let appBaseUrl = process.env.GOLDM_URL || 'http://localhost:4200';
let staticServer = null;

function pageUrl(route) {
  const base = appBaseUrl.replace(/\/$/, '');
  if (!route) return base;
  return `${base}/${String(route).replace(/^\//, '')}`;
}

function desktopApiBase() {
  const fromEnv = process.env.GOLDM_API;
  if (fromEnv && fromEnv.trim()) return fromEnv.trim().replace(/\/$/, '');
  return app.isPackaged ? 'https://goldmapi.mishvisolution.com' : 'http://localhost:5080';
}

function appWebPreferences(extra = {}) {
  return {
    preload: path.join(__dirname, 'preload.cjs'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: false,
    additionalArguments: [`--goldm-api=${encodeURIComponent(desktopApiBase())}`],
    ...extra
  };
}

let mainWindow = null;
let overlayWindow = null;
let pendingPick = null;
let mainOnTop = true;
let excludeListener = null;
let lastChrome = null;
let captureMode = false;
let normalBounds = null;
let pendingMasks = null;
const popups = {};
const strikeWindows = new Map();
const strikeSessions = new Map();
const strikeBusy = new Set();

function liveContentsId(win) {
  if (!win || win.isDestroyed()) return null;
  try {
    if (!win.webContents || win.webContents.isDestroyed()) return null;
    return win.webContents.id;
  } catch {
    return null;
  }
}

function showMain() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
  }
}

function finishPick(result) {
  const resolve = pendingPick;
  pendingPick = null;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.close();
  }
  stopExcludingApp();
  if (resolve) resolve(result);
  if (result?.buy && result?.sell && result?.chart) {
    placeMainOverChrome(result);
    return;
  }
  showMain();
}

function intersects(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function placeMainOverChrome(selection) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const chrome = lastChrome;
  const display = chrome
    ? screen.getDisplayNearestPoint({
      x: Math.round(chrome.x + chrome.width / 2),
      y: Math.round(chrome.y + chrome.height / 2)
    })
    : screen.getPrimaryDisplay();
  const area = chrome || display.workArea;
  const blocks = [selection?.buy, selection?.sell, selection?.chart].filter(isRect);
  const width = Math.min(980, Math.max(640, Math.round(area.width * 0.42)));
  const height = Math.min(area.height - 24, 740);
  const spots = [
    { x: area.x + area.width - width - 12, y: area.y + 12 },
    { x: area.x + 12, y: area.y + 12 },
    { x: area.x + area.width - width - 12, y: area.y + area.height - height - 12 },
    { x: area.x + 12, y: area.y + area.height - height - 12 }
  ];
  const spot = spots.find((pos) => !blocks.some((block) => intersects({ ...pos, width, height }, block))) || spots[0];
  mainWindow.setBounds({
    x: Math.round(spot.x),
    y: Math.round(spot.y),
    width,
    height
  });
  mainOnTop = true;
  mainWindow.setAlwaysOnTop(true, 'floating');
  mainWindow.show();
  if (!mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('always-on-top-changed', true);
  }
}

function findChromeBounds() {
  const script = path.join(__dirname, 'find-chrome.ps1');
  return new Promise((resolve) => {
    execFile(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script],
      { timeout: 8000, windowsHide: true },
      (error, stdout) => {
        if (error) {
          resolve(null);
          return;
        }
        const line = String(stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
        const parts = line.split(',').map((value) => Number(value));
        if (parts.length !== 4 || parts.some((value) => !Number.isFinite(value))) {
          resolve(null);
          return;
        }
        const [x, y, width, height] = parts;
        const origin = screen.screenToDipPoint({ x, y });
        const far = screen.screenToDipPoint({ x: x + width, y: y + height });
        resolve({
          x: Math.round(origin.x),
          y: Math.round(origin.y),
          width: Math.max(200, Math.round(far.x - origin.x)),
          height: Math.max(200, Math.round(far.y - origin.y))
        });
      }
    );
  });
}

function toScreenRect(rect) {
  if (!overlayWindow || !isRect(rect)) return null;
  const bounds = overlayWindow.getBounds();
  const screenX = bounds.x + rect.x;
  const screenY = bounds.y + rect.y;
  const scaleFactor = screen.getDisplayNearestPoint({ x: Math.round(screenX), y: Math.round(screenY) }).scaleFactor || 1;
  return {
    x: screenX,
    y: screenY,
    width: rect.width,
    height: rect.height,
    scaleFactor
  };
}

let mainIsLogin = true;

function workAreaFor(win) {
  return screen.getDisplayMatching(win.getBounds()).workArea;
}

function placeLoginWindow(win) {
  const area = workAreaFor(win);
  const width = Math.max(480, Math.min(820, area.width - 32));
  const height = Math.max(420, Math.min(540, area.height - 32));
  win.setAlwaysOnTop(false);
  win.setBounds({
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    width,
    height
  });
}

function placeDeskWindow(win) {
  const area = workAreaFor(win);
  win.setBounds({ x: area.x, y: area.y, width: area.width, height: area.height });
  win.setAlwaysOnTop(true, 'floating');
}

function createMain() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = Math.max(480, Math.min(820, area.width - 32));
  const height = Math.max(420, Math.min(540, area.height - 32));

  mainWindow = new BrowserWindow({
    width,
    height,
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    minWidth: 640,
    minHeight: 440,
    title: 'GoldM',
    frame: false,
    transparent: true,
    thickFrame: false,
    backgroundColor: '#00000000',
    autoHideMenuBar: true,
    webPreferences: appWebPreferences({ backgroundThrottling: false })
  });

  mainWindow.setAlwaysOnTop(true, 'floating');
  mainWindow.loadURL(pageUrl());
  const mainContentsId = liveContentsId(mainWindow);
  mainWindow.on('close', (closeEvent) => {
    if (mainContentsId != null && strikeBusy.has(mainContentsId)) closeEvent.preventDefault();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function isRect(value) {
  return !!value
    && Number.isFinite(value.x)
    && Number.isFinite(value.y)
    && Number.isFinite(value.width)
    && Number.isFinite(value.height)
    && value.width >= 1
    && value.height >= 1;
}

function displayForRegion(region) {
  return screen.getDisplayNearestPoint({
    x: Math.round(region.x + region.width / 2),
    y: Math.round(region.y + region.height / 2)
  });
}

async function captureDisplay(display) {
  const scale = display.scaleFactor || 1;
  const width = Math.max(1, Math.floor(display.size.width * scale));
  const height = Math.max(1, Math.floor(display.size.height * scale));
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width, height },
    fetchWindowIcons: false
  });
  const source = sources.find((item) => String(item.display_id) === String(display.id)) || sources[0];
  if (!source) {
    throw new Error('No screen was available to capture.');
  }
  return {
    image: source.thumbnail,
    scale,
    originX: display.bounds.x,
    originY: display.bounds.y
  };
}

function cropBase64(shot, region) {
  if (!isRect(region)) return null;
  const size = shot.image.getSize();
  const x = Math.max(0, Math.round((region.x - shot.originX) * shot.scale));
  const y = Math.max(0, Math.round((region.y - shot.originY) * shot.scale));
  const width = Math.min(size.width - x, Math.max(1, Math.round(region.width * shot.scale)));
  const height = Math.min(size.height - y, Math.max(1, Math.round(region.height * shot.scale)));
  if (width < 1 || height < 1) return null;
  return shot.image.crop({ x, y, width, height }).toPNG().toString('base64');
}

app.whenReady().then(async () => {
  if (app.isPackaged && !process.env.GOLDM_URL) {
    const root = path.join(app.getAppPath(), 'dist', 'desktop', 'browser');
    const started = await startStaticServer(root);
    staticServer = started.server;
    appBaseUrl = started.url;
  }
  createMain();
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('before-quit', () => {
  if (staticServer) staticServer.close();
});

ipcMain.handle('always-on-top', (_event, enabled) => {
  mainOnTop = !!enabled;
  if (mainWindow && !mainWindow.isDestroyed() && !overlayWindow) {
    mainWindow.setAlwaysOnTop(mainOnTop, 'floating');
  }
  return mainOnTop;
});

function excludedRect() {
  if (!mainWindow || mainWindow.isDestroyed() || !overlayWindow || overlayWindow.isDestroyed()) return null;
  if (!mainWindow.isVisible()) return null;
  const appBounds = mainWindow.getBounds();
  const overlayBounds = overlayWindow.getBounds();
  return {
    x: appBounds.x - overlayBounds.x,
    y: appBounds.y - overlayBounds.y,
    width: appBounds.width,
    height: appBounds.height
  };
}

function publishExclude() {
  if (!overlayWindow || overlayWindow.isDestroyed() || overlayWindow.webContents.isDestroyed()) return;
  overlayWindow.webContents.send('exclude-rect', excludedRect());
}

function keepAppAboveOverlay() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isVisible()) mainWindow.showInactive();
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.moveTop();
}

function stopExcludingApp() {
  if (mainWindow && excludeListener) {
    mainWindow.removeListener('move', excludeListener);
    mainWindow.removeListener('resize', excludeListener);
  }
  excludeListener = null;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(mainOnTop, 'floating');
  }
}

ipcMain.handle('pick-regions', async () => {
  if (pendingPick || !mainWindow) return null;
  const chrome = await findChromeBounds();
  lastChrome = chrome;
  const display = chrome
    ? screen.getDisplayNearestPoint({
      x: Math.round(chrome.x + chrome.width / 2),
      y: Math.round(chrome.y + chrome.height / 2)
    })
    : screen.getDisplayMatching(mainWindow.getBounds());
  const bounds = display.bounds;
  return new Promise((resolve) => {
    pendingPick = resolve;
    overlayWindow = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      hasShadow: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, 'overlay-preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });
    overlayWindow.setBounds(bounds);
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    overlayWindow.webContents.once('did-finish-load', () => {
      if (overlayWindow.isDestroyed()) return;
      overlayWindow.setIgnoreMouseEvents(true, { forward: true });
      keepAppAboveOverlay();
      publishExclude();
      excludeListener = () => publishExclude();
      mainWindow.on('move', excludeListener);
      mainWindow.on('resize', excludeListener);
    });
    overlayWindow.loadFile(path.join(__dirname, 'overlay.html'));
    overlayWindow.on('closed', () => {
      overlayWindow = null;
      stopExcludingApp();
      if (pendingPick) {
        const hanging = pendingPick;
        pendingPick = null;
        hanging(null);
        showMain();
      }
    });
  });
});

ipcMain.on('region-picked', (_event, selection) => {
  finishPick({
    buy: toScreenRect(selection?.buy),
    sell: toScreenRect(selection?.sell),
    chart: toScreenRect(selection?.chart),
    onChrome: true
  });
});

ipcMain.on('region-cancelled', () => {
  finishPick(null);
});

ipcMain.on('set-click-through', (_event, enabled) => {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  overlayWindow.setIgnoreMouseEvents(!!enabled, { forward: true });
});

ipcMain.handle('capture', async (_event, payload) => {
  const buy = payload?.buy;
  const sell = payload?.sell;
  const chart = payload?.chart;
  const anchor = [chart, buy, sell].find(isRect);
  if (!anchor) {
    return { buyPng: null, sellPng: null, chartPng: null, scaleFactor: 1 };
  }
  const shot = await captureDisplay(displayForRegion(anchor));
  return {
    buyPng: cropBase64(shot, buy),
    sellPng: cropBase64(shot, sell),
    chartPng: cropBase64(shot, chart),
    scaleFactor: shot.scale
  };
});

function displayForChrome(chrome) {
  if (chrome) {
    return screen.getDisplayNearestPoint({
      x: Math.round(chrome.x + chrome.width / 2),
      y: Math.round(chrome.y + chrome.height / 2)
    });
  }
  if (mainWindow && !mainWindow.isDestroyed()) return screen.getDisplayMatching(mainWindow.getBounds());
  return screen.getPrimaryDisplay();
}

function closeDrawOverlay() {
  if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.close();
  overlayWindow = null;
}

function openDrawOverlay(display) {
  const bounds = display.bounds;
  const top = 78;
  const next = {
    x: bounds.x,
    y: bounds.y + top,
    width: bounds.width,
    height: Math.max(200, bounds.height - top)
  };
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.setBounds(next);
    overlayWindow.setIgnoreMouseEvents(true, { forward: true });
    return;
  }
  overlayWindow = new BrowserWindow({
    x: next.x,
    y: next.y,
    width: next.width,
    height: next.height,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    focusable: true,
    skipTaskbar: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'overlay-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  overlayWindow.setAlwaysOnTop(true, 'floating');
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.webContents.once('did-finish-load', () => {
    if (pendingMasks) publishMasks(pendingMasks);
  });
  overlayWindow.loadFile(path.join(__dirname, 'overlay.html'));
  overlayWindow.on('closed', () => {
    overlayWindow = null;
  });
}

function placeCaptureBar(display) {
  mainWindow.setBounds({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: 78
  });
  openDrawOverlay(display);
}

ipcMain.handle('enter-capture', async () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (!captureMode) {
    normalBounds = mainWindow.getBounds();
    captureMode = true;
    mainWindow.setOpacity(0);
    const display = screen.getDisplayMatching(normalBounds);
    placeCaptureBar(display);
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    void findChromeBounds().then((chrome) => {
      if (!captureMode || !mainWindow || mainWindow.isDestroyed()) return;
      lastChrome = chrome;
      const chromeDisplay = displayForChrome(chrome);
      const bar = mainWindow.getBounds();
      if (bar.x !== chromeDisplay.bounds.x || bar.width !== chromeDisplay.bounds.width) {
        placeCaptureBar(chromeDisplay);
      }
    });
  }
  return true;
});

ipcMain.handle('reveal-window', async () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  for (let step = 1; step <= 6; step += 1) {
    if (mainWindow.isDestroyed()) return false;
    mainWindow.setOpacity(step / 6);
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  return true;
});

ipcMain.handle('exit-capture', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (!captureMode) return true;
  mainWindow.setOpacity(0);
  closeDrawOverlay();
  for (const name of Object.keys(popups)) {
    if (popups[name] && !popups[name].isDestroyed()) popups[name].close();
    delete popups[name];
  }
  if (normalBounds) mainWindow.setBounds(normalBounds);
  captureMode = false;
  normalBounds = null;
  mainWindow.setAlwaysOnTop(mainOnTop, 'floating');
  return true;
});

function publishMasks(regions) {
  pendingMasks = Array.isArray(regions) ? regions : [];
  if (!overlayWindow || overlayWindow.isDestroyed() || overlayWindow.webContents.isDestroyed()) return;
  if (overlayWindow.webContents.isLoading()) return;
  const bounds = overlayWindow.getBounds();
  const mapped = pendingMasks.filter(isRect).map((region) => ({
    kind: region.kind,
    x: region.x - bounds.x,
    y: region.y - bounds.y,
    width: region.width,
    height: region.height
  }));
  overlayWindow.webContents.send('show-masks', mapped);
}

function withGoldmAside(work) {
  const overlay = overlayWindow;
  const barOnTop = !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isAlwaysOnTop());
  const hiddenPopups = [];
  if (overlay && !overlay.isDestroyed()) overlay.hide();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  }
  for (const popup of Object.values(popups)) {
    if (popup && !popup.isDestroyed() && popup.isVisible()) {
      popup.hide();
      hiddenPopups.push(popup);
    }
  }
  return new Promise((resolve) => {
    setTimeout(async () => {
      let ok = false;
      try {
        ok = await work();
      } catch (error) {
        console.error(error);
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setIgnoreMouseEvents(false);
        if (barOnTop) mainWindow.setAlwaysOnTop(true, 'screen-saver');
      }
      if (overlay && !overlay.isDestroyed()) {
        overlay.showInactive();
        overlay.setIgnoreMouseEvents(true, { forward: true });
      }
      for (const popup of hiddenPopups) {
        if (!popup.isDestroyed()) popup.show();
      }
      resolve(ok);
    }, 280);
  });
}

function clickScreenPoint(dipX, dipY) {
  const point = screen.dipToScreenPoint({ x: Math.round(dipX), y: Math.round(dipY) });
  return withGoldmAside(() => clickPhysical(point.x, point.y, process.pid));
}

function fillScreenPoint(dipX, dipY, text) {
  const point = screen.dipToScreenPoint({ x: Math.round(dipX), y: Math.round(dipY) });
  return withGoldmAside(() => fillPhysical(point.x, point.y, text, process.pid));
}

ipcMain.handle('click-point', (_event, payload) => {
  const x = Number(payload?.x);
  const y = Number(payload?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return clickScreenPoint(x, y);
});

ipcMain.handle('fill-point', (_event, payload) => {
  const x = Number(payload?.x);
  const y = Number(payload?.y);
  const text = String(payload?.text ?? '').trim();
  if (!Number.isFinite(x) || !Number.isFinite(y) || !/^\d+(\.\d+)?$/.test(text)) return false;
  return fillScreenPoint(x, y, text);
});

ipcMain.on('show-masks', (_event, regions) => {
  publishMasks(regions);
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
});

ipcMain.on('arm-draw', (_event, kind) => {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  const armed = kind === 'buy' || kind === 'sell' || kind === 'chart' || kind === 'buyLot' || kind === 'placeBuy' || kind === 'sellLot' || kind === 'placeSell';
  overlayWindow.setIgnoreMouseEvents(!armed, { forward: true });
  if (!overlayWindow.webContents.isDestroyed()) {
    overlayWindow.webContents.send('arm-draw', armed ? kind : null);
  }
  if (armed) overlayWindow.focus();
});

ipcMain.on('region-drawn', (_event, payload) => {
  const rect = toScreenRect(payload);
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.setIgnoreMouseEvents(true, { forward: true });
    if (!overlayWindow.webContents.isDestroyed()) overlayWindow.webContents.send('arm-draw', null);
  }
  if (!rect || !mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return;
  mainWindow.webContents.send('region-drawn', { kind: payload?.kind, ...rect });
  mainWindow.focus();
});

ipcMain.handle('open-popup', async (_event, name) => {
  const kind = name === 'settings' ? 'settings' : 'log';
  const chrome = lastChrome || await findChromeBounds();
  lastChrome = chrome;
  const display = displayForChrome(chrome);
  const bounds = popupBounds(kind, display);
  if (kind === 'log') {
    const settings = popups.settings;
    if (settings && !settings.isDestroyed()) {
      const current = settings.getBounds();
      settings.setBounds({
        x: Math.max(display.bounds.x + 16, bounds.x - current.width - 12),
        y: bounds.y,
        width: current.width,
        height: current.height
      });
    }
  }
  const existing = popups[kind];
  if (existing && !existing.isDestroyed()) {
    existing.setBounds(bounds);
    existing.setAlwaysOnTop(true, 'screen-saver');
    existing.show();
    existing.moveTop();
    existing.focus();
    return true;
  }
  const win = new BrowserWindow({
    ...bounds,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    webPreferences: appWebPreferences()
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadURL(pageUrl(kind === 'log' ? 'session-log' : 'trade-settings'));
  win.on('closed', () => {
    if (popups[kind] === win) delete popups[kind];
  });
  popups[kind] = win;
  win.moveTop();
  return true;
});

function popupBounds(kind, display) {
  const width = kind === 'log' ? 420 : 280;
  const height = kind === 'log' ? 300 : 210;
  const top = Math.round(display.bounds.y + 88);
  const right = display.bounds.x + display.bounds.width - 16;
  if (kind === 'log') {
    return { width, height, x: Math.round(right - width), y: top };
  }
  const log = popups.log;
  if (log && !log.isDestroyed()) {
    const x = Math.max(display.bounds.x + 16, log.getBounds().x - width - 12);
    return { width, height, x: Math.round(x), y: top };
  }
  return { width, height, x: Math.round(right - width), y: top };
}

function cleanStrikeSession(value) {
  if (!value || typeof value !== 'object') return null;
  const jwt = typeof value.jwt === 'string' ? value.jwt.slice(0, 4000) : '';
  const feedToken = typeof value.feedToken === 'string' ? value.feedToken.slice(0, 4000) : '';
  if (!jwt || !feedToken) return null;
  return {
    clientCode: typeof value.clientCode === 'string' ? value.clientCode.slice(0, 40) : '',
    apiKey: typeof value.apiKey === 'string' ? value.apiKey.slice(0, 80) : '',
    jwt,
    feedToken
  };
}

ipcMain.handle('open-strike', (event, payload) => {
  const strike = Number(payload?.strike);
  const side = payload?.side === 'PE' ? 'PE' : 'CE';
  const expiry = typeof payload?.expiry === 'string' ? payload.expiry.slice(0, 20) : '';
  const chart = payload?.chart === 'line' ? 'line' : 'candle';
  const trading = payload?.trading === true;
  if (!Number.isFinite(strike) || strike <= 0 || !expiry) return false;
  const key = `${expiry}|${strike}|${side}`;
  const params = new URLSearchParams({
    strike: String(Math.round(strike)),
    side,
    expiry,
    chart
  });
  if (trading) params.set('run', '1');
  const existing = strikeWindows.get(key);
  if (existing && !existing.isDestroyed()) {
    if (trading) existing.loadURL(pageUrl(`strike?${params.toString()}`));
    existing.show();
    existing.focus();
    return true;
  }
  const parent = BrowserWindow.fromWebContents(event.sender);
  const display = parent && !parent.isDestroyed()
    ? screen.getDisplayMatching(parent.getBounds())
    : screen.getPrimaryDisplay();
  const area = display.workArea;
  const width = Math.min(1180, Math.max(900, area.width - 80));
  const height = Math.min(820, Math.max(640, area.height - 80));
  const win = new BrowserWindow({
    width,
    height,
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    minWidth: 880,
    minHeight: 560,
    title: `GoldM ${side} ${strike}`,
    autoHideMenuBar: true,
    backgroundColor: '#e8edf5',
    webPreferences: appWebPreferences({ backgroundThrottling: false })
  });
  win.setAlwaysOnTop(true, 'floating');
  const contentsId = liveContentsId(win);
  const session = cleanStrikeSession(payload?.session);
  if (session && contentsId != null) strikeSessions.set(contentsId, session);
  win.loadURL(pageUrl(`strike?${params.toString()}`));
  win.webContents.on('did-finish-load', () => {
    if (!parent || parent.isDestroyed()) return;
    try {
      if (parent.webContents.isDestroyed()) return;
      parent.webContents.send('strike-refresh');
    } catch {
      // The main window can already be gone when the strike page finishes loading.
    }
  });
  win.on('close', (closeEvent) => {
    if (strikeBusy.has(contentsId)) closeEvent.preventDefault();
  });
  win.on('closed', () => {
    strikeBusy.delete(contentsId);
    strikeSessions.delete(contentsId);
    if (strikeWindows.get(key) === win) strikeWindows.delete(key);
  });
  strikeWindows.set(key, win);
  win.show();
  win.focus();
  return true;
});

ipcMain.handle('close-private-windows', () => {
  for (const [key, win] of [...strikeWindows.entries()]) {
    const id = liveContentsId(win);
    if (id == null) {
      strikeWindows.delete(key);
      continue;
    }
    if (strikeBusy.has(id)) continue;
    strikeSessions.delete(id);
    strikeWindows.delete(key);
    win.destroy();
  }
  for (const name of Object.keys(popups)) {
    if (popups[name] && !popups[name].isDestroyed()) popups[name].destroy();
    delete popups[name];
  }
  return true;
});

ipcMain.handle('strike-session', (event) => strikeSessions.get(event.sender.id) || null);

ipcMain.on('publish-strike', (_event, feed) => {
  if (!feed || typeof feed !== 'object' || strikeWindows.size === 0) return;
  const payload = {
    prices: feed.prices && typeof feed.prices === 'object' ? feed.prices : {},
    books: feed.books && typeof feed.books === 'object' ? feed.books : {}
  };
  for (const win of strikeWindows.values()) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('strike-feed', payload);
  }
});

ipcMain.on('strike-busy', (event, trading) => {
  if (trading) strikeBusy.add(event.sender.id);
  else strikeBusy.delete(event.sender.id);
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return;
  const busy = strikeBusy.has(event.sender.id);
  win.setClosable(!busy);
  win.setMaximizable(!busy);
  win.setMinimizable(true);
});

ipcMain.on('window-close', (event) => {
  if (strikeBusy.has(event.sender.id)) return;
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) win.close();
});

ipcMain.on('window-minimize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) win.minimize();
});

function windowFillsWorkArea(win) {
  const area = screen.getDisplayMatching(win.getBounds()).workArea;
  const bounds = win.getBounds();
  return Math.abs(bounds.x - area.x) < 4
    && Math.abs(bounds.y - area.y) < 4
    && Math.abs(bounds.width - area.width) < 8
    && Math.abs(bounds.height - area.height) < 8;
}

function toggleMainZoom(win) {
  if (!win || win.isDestroyed()) return false;
  const area = screen.getDisplayMatching(win.getBounds()).workArea;
  if (mainIsLogin) {
    if (windowFillsWorkArea(win)) {
      placeLoginWindow(win);
      return false;
    }
    win.setBounds({ x: area.x, y: area.y, width: area.width, height: area.height });
    return true;
  }
  if (windowFillsWorkArea(win)) {
    const width = Math.min(1100, Math.max(720, area.width - 120));
    const height = Math.min(760, Math.max(520, area.height - 120));
    win.setBounds({
      x: Math.round(area.x + (area.width - width) / 2),
      y: Math.round(area.y + (area.height - height) / 2),
      width,
      height
    });
    return false;
  }
  win.setBounds({ x: area.x, y: area.y, width: area.width, height: area.height });
  return true;
}

function savedMachineId() {
  const file = path.join(app.getPath('userData'), 'machine-id.txt');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim().toLowerCase();
    if (/^[a-z0-9]{6,64}$/.test(existing)) return existing;
  } catch {
    // The first sign-in on this computer creates the file.
  }
  const created = crypto.randomBytes(16).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, created);
  return created;
}

function applicationVersion() {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8'));
    const version = String(parsed.version || '').trim();
    if (version) return version;
  } catch {
    // package.json is unreadable, so the Electron version is the fallback.
  }
  return app.getVersion();
}

ipcMain.handle('app-version', () => applicationVersion());

function sendUpdateProgress(sender, progress) {
  if (sender && !sender.isDestroyed()) sender.send('update-progress', progress);
}

function downloadFile(fileUrl, dest, redirects = 0, onProgress) {
  return new Promise((resolve, reject) => {
    if (redirects > 4) {
      reject(new Error('The update download was redirected too many times.'));
      return;
    }
    let parsed;
    try {
      parsed = new URL(fileUrl);
    } catch {
      reject(new Error('The update address is not valid.'));
      return;
    }
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(parsed, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        const next = new URL(res.headers.location, parsed).toString();
        downloadFile(next, dest, redirects + 1, onProgress).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        res.resume();
        reject(new Error('The update could not be downloaded.'));
        return;
      }
      const total = Number(res.headers['content-length']) || 0;
      let received = 0;
      let lastPercent = -1;
      const report = () => {
        if (!onProgress) return;
        const percent = total > 0 ? Math.min(100, Math.floor((received / total) * 100)) : null;
        if (percent != null && percent === lastPercent && percent !== 100) return;
        lastPercent = percent ?? lastPercent;
        onProgress({ received, total, percent });
      };
      report();
      res.on('data', (chunk) => {
        received += chunk.length;
        report();
      });
      const file = fs.createWriteStream(dest);
      res.pipe(file);
      file.on('finish', () => file.close((error) => error ? reject(error) : resolve()));
      file.on('error', reject);
    });
    req.on('error', reject);
  });
}

ipcMain.handle('install-update', async (event) => {
  const base = desktopApiBase();
  const dest = path.join(app.getPath('temp'), 'GoldM-Setup.exe');
  sendUpdateProgress(event.sender, { received: 0, total: 0, percent: 0 });
  await downloadFile(`${base}/api/app/download`, dest, 0, (progress) => sendUpdateProgress(event.sender, progress));
  sendUpdateProgress(event.sender, { received: 0, total: 0, percent: 100 });
  const header = Buffer.alloc(2);
  const opened = fs.openSync(dest, 'r');
  try {
    fs.readSync(opened, header, 0, 2, 0);
  } finally {
    fs.closeSync(opened);
  }
  if (header.toString() !== 'MZ') {
    fs.rmSync(dest, { force: true });
    throw new Error('The downloaded file is not the GoldM installer.');
  }
  await launchInstaller(dest);
  app.quit();
  return true;
});

function launchInstaller(dest) {
  const script = path.join(app.getPath('temp'), 'GoldM-Update.cmd');
  fs.writeFileSync(script, [
    '@echo off',
    'ping 127.0.0.1 -n 3 >nul',
    `start "" "${dest}"`,
    'del "%~f0"'
  ].join('\r\n'));
  const cmd = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, ['/d', '/c', script], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.once('error', async (error) => {
      const openError = await shell.openPath(dest);
      if (openError) reject(new Error(openError || error.message || 'The installer could not be opened.'));
      else resolve();
    });
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

ipcMain.handle('machine-id', () => {
  const skip = /virtual|vpn|hyper-v|vethernet|wsl|loopback|bluetooth|pseudo|tunnel/i;
  const preferred = [];
  const rest = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries || []) {
      const mac = String(entry.mac || '').toLowerCase();
      if (entry.internal || !mac || mac === '00:00:00:00:00:00') continue;
      (skip.test(name) ? rest : preferred).push(mac);
    }
  }
  const chosen = (preferred.length ? preferred : rest).sort()[0] || '';
  return chosen || savedMachineId();
});

ipcMain.handle('window-zoom', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  return toggleMainZoom(win);
});

ipcMain.handle('window-mode', (event, mode) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return false;
  mainIsLogin = mode !== 'desk';
  if (mainIsLogin) placeLoginWindow(win);
  else placeDeskWindow(win);
  return true;
});

let titleDrag = null;

ipcMain.on('window-drag-to', (event, dx, dy) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return;
  if (!titleDrag || titleDrag.id !== win.id) {
    titleDrag = { id: win.id, bounds: win.getBounds() };
  }
  win.setBounds({
    x: Math.round(titleDrag.bounds.x + dx),
    y: Math.round(titleDrag.bounds.y + dy),
    width: titleDrag.bounds.width,
    height: titleDrag.bounds.height
  });
});

ipcMain.on('window-drag-end', () => {
  titleDrag = null;
});

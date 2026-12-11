'use strict';

const { app, BrowserWindow, ipcMain, shell, dialog, Menu, globalShortcut, screen, session, clipboard, nativeTheme } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

app.setName('Vote Stream Studio');
// Software compositing keeps transparent windows reliable across Windows GPUs.
// These overlays contain lightweight 2D layouts and do not need a GPU process.
app.disableHardwareAcceleration();
if (process.env.VOTE_OVERLAY_USER_DATA_DIR) app.setPath('userData', path.resolve(process.env.VOTE_OVERLAY_USER_DATA_DIR));
else app.setPath('userData', path.join(app.getPath('appData'), 'Vote Stream Studio'));
app.setAppUserModelId('com.votestream.studio');
const launchId = crypto.randomUUID();
const port = Number(process.env.PORT || 3217);
const origin = `http://127.0.0.1:${port}`;
const overlays = new Map();
const sizePresets = { small: [720, 600], medium: [1000, 800], wide: [1280, 720] };
let mainWindow, localServer, quitting = false;

function migrateData(destination) {
  if (fs.existsSync(path.join(destination, 'projects.json'))) return;
  const candidates = [];
  if (!app.isPackaged) candidates.push(path.join(__dirname, '..', 'data'));
  let directory = path.dirname(process.execPath);
  for (let i = 0; i < 5; i++, directory = path.dirname(directory)) {
    if (fs.existsSync(path.join(directory, 'Start Vote Stream.cmd'))) candidates.push(path.join(directory, 'data'));
  }
  for (const source of candidates) {
    if (path.resolve(source) === path.resolve(destination)) continue;
    try {
      const value = JSON.parse(fs.readFileSync(path.join(source, 'projects.json'), 'utf8'));
      if (!Array.isArray(value.sources) || !Array.isArray(value.overlays)) continue;
      fs.mkdirSync(path.join(destination, 'images'), { recursive: true });
      for (const name of ['projects.json', 'google-token.dpapi']) {
        if (fs.existsSync(path.join(source, name))) fs.copyFileSync(path.join(source, name), path.join(destination, name), fs.constants.COPYFILE_EXCL);
      }
      if (fs.existsSync(path.join(source, 'images'))) for (const name of fs.readdirSync(path.join(source, 'images'))) {
        if (/^[0-9a-f-]+\.(png|jpg|webp|gif)$/.test(name)) fs.copyFileSync(path.join(source, 'images', name), path.join(destination, 'images', name));
      }
      return;
    } catch { /* A clean install starts with an empty workspace. */ }
  }
}

function windowStates() {
  return [...overlays.values()].filter(item => !item.win.isDestroyed()).map(item => ({
    id: item.id, title: item.title, alwaysOnTop: item.win.isAlwaysOnTop(), locked: item.locked,
    size: item.size, simulation: Boolean(item.demoResults)
  }));
}

function broadcast() {
  const states = windowStates();
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('desktop:windows', states);
}

function showMain() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show(); mainWindow.focus();
}

function localUrl(value) {
  try { const url = new URL(value); return url.origin === origin ? url : null; } catch { return null; }
}

function protectNavigation(win, main = false) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    const target = localUrl(url);
    if (main && target?.pathname === '/overlay') openOverlay(target.searchParams.get('id')).catch(error => dialog.showErrorBox('Could not open overlay', error.message));
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const target = localUrl(url);
    if (main && target?.pathname === '/oauth/start') {
      event.preventDefault(); shell.openExternal(`${origin}/oauth/start`); return;
    }
    if (!target || (main ? target.pathname !== '/' : target.pathname !== '/overlay')) event.preventDefault();
  });
  win.webContents.on('will-attach-webview', event => event.preventDefault());
}

function webPreferences(kind) {
  return { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false,
    sandbox: true, webSecurity: true, backgroundThrottling: kind !== 'overlay',
    additionalArguments: [`--vote-launch=${launchId}`, `--vote-kind=${kind}`] };
}

function applySize(record, preset) {
  const [width, height] = sizePresets[preset];
  const win = record.win, bounds = win.getBounds();
  const display = screen.getDisplayMatching(bounds).workArea;
  const target = { width: Math.min(width, display.width - 24), height: Math.min(height, display.height - 24) };
  target.x = Math.max(display.x, Math.min(bounds.x, display.x + display.width - target.width));
  target.y = Math.max(display.y, Math.min(bounds.y, display.y + display.height - target.height));
  // Windows fixes the minimum size to the current bounds of a non-resizable
  // window. Unlock it for this synchronous resize, then restore the drag lock.
  const resizable = win.isResizable();
  try {
    if (!resizable) win.setResizable(true);
    win.setBounds(target);
  } finally {
    if (!resizable) win.setResizable(false);
  }
  const actual = win.getBounds();
  if (Math.abs(actual.width - target.width) > 1 || Math.abs(actual.height - target.height) > 1) {
    throw new Error('The overlay could not be resized. Close this overlay and open it again.');
  }
  record.size = preset;
}

async function openOverlay(id, demoResults = null) {
  const key = demoResults ? 'tutorial-demo' : id;
  if (overlays.has(key)) { const found = overlays.get(key); found.win.show(); found.win.focus(); return windowStates(); }
  const saved = demoResults ? null : require('../lib/store').read().overlays.find(item => item.id === id);
  if (!demoResults && (!/^[0-9a-f-]{36}$/.test(id || '') || !saved)) throw new Error('This overlay could not be found');
  const title = demoResults ? 'Tutorial practice overlay' : saved.title;
  const win = new BrowserWindow({ width: 1000, height: 800, title, show: false,
    frame: false, transparent: true, backgroundColor: '#00000000', resizable: false,
    maximizable: false, hasShadow: false, alwaysOnTop: Boolean(demoResults),
    icon: path.join(__dirname, 'icon.ico'), webPreferences: webPreferences('overlay') });
  const record = { id: key, title, win, locked: false, size: 'medium', demoResults };
  overlays.set(key, record); applySize(record, 'medium'); protectNavigation(win);
  if (demoResults) {
    const area = screen.getPrimaryDisplay().workArea;
    win.setBounds({ x: area.x + area.width - 576, y: area.y + area.height - 376, width: 560, height: 360 });
    record.locked = true; win.setIgnoreMouseEvents(true, { forward: true });
  }
  win.once('ready-to-show', () => { win.show(); if (demoResults) showMain(); broadcast(); });
  // Windows can acknowledge a z-order change after the IPC handler returns.
  // Refresh both control surfaces from the actual native state at that point.
  win.on('always-on-top-changed', broadcast);
  win.on('closed', () => { overlays.delete(key); broadcast(); });
  const query = demoResults ? 'simulation=1&desktop=1' : `id=${id}&desktop=1`;
  await win.loadURL(`${origin}/overlay?${query}`);
  broadcast();
  return windowStates();
}

function requireSender(event, mainOnly = false) {
  if (!localUrl(event.senderFrame?.url || '') || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid app window');
  if (mainOnly && event.sender !== mainWindow?.webContents) throw new Error('Use the control window');
  const record = [...overlays.values()].find(item => item.win.webContents === event.sender);
  if (event.sender !== mainWindow?.webContents && !record) throw new Error('Unknown app window');
  return record;
}

function installIpc() {
  ipcMain.handle('desktop:info', event => {
    const record = requireSender(event);
    return { launchId, version: app.getVersion(), windows: windowStates(), currentId: record?.id || null,
      demoResults: record?.demoResults || null };
  });
  ipcMain.handle('desktop:open', (event, id) => { requireSender(event, true); return openOverlay(id); });
  ipcMain.handle('desktop:demo', (event, results) => {
    requireSender(event, true);
    if (!results || !Array.isArray(results.characters) || results.characters.length > 10) throw new Error('Invalid practice overlay');
    return openOverlay(null, { ...results, simulation: true });
  });
  ipcMain.handle('desktop:close-demo', event => { requireSender(event, true); overlays.get('tutorial-demo')?.win.close(); });
  ipcMain.handle('desktop:window', (event, id, command, value) => {
    const sender = requireSender(event), record = overlays.get(id);
    if (!record || (sender && sender !== record)) throw new Error('Overlay window not found');
    if (command === 'close') record.win.close();
    else if (command === 'focus') { record.win.show(); record.win.focus(); }
    else if (command === 'locked' && typeof value === 'boolean') {
      record.locked = value; record.win.setIgnoreMouseEvents(value, { forward: true });
    } else if (command === 'alwaysOnTop' && typeof value === 'boolean') record.win.setAlwaysOnTop(value);
    else if (command === 'size' && Object.hasOwn(sizePresets, value)) applySize(record, value);
    else if (command === 'showMain') showMain();
    else throw new Error('Unknown window setting');
    broadcast(); return windowStates();
  });
  ipcMain.handle('desktop:signin', event => { requireSender(event, true); return shell.openExternal(`${origin}/oauth/start`); });
  ipcMain.handle('desktop:copy', (event, text) => {
    requireSender(event, true);
    if (typeof text !== 'string' || text.length > 2000) throw new Error('Invalid text');
    clipboard.writeText(text);
  });
  ipcMain.handle('desktop:theme', (event, theme) => {
    requireSender(event, true);
    const colors = { dark: '#0b0e17', ube: '#FFF4E6', cafe: '#f6efe5' };
    if (!Object.hasOwn(colors, theme)) return;
    nativeTheme.themeSource = theme === 'dark' ? 'dark' : 'light';
    mainWindow.setBackgroundColor(colors[theme]);
  });
}

async function start() {
  const dataDir = process.env.VOTE_OVERLAY_DATA_DIR || path.join(app.getPath('userData'), 'data');
  if (!process.env.VOTE_OVERLAY_DATA_DIR) migrateData(dataDir);
  process.env.VOTE_OVERLAY_DATA_DIR = dataDir;
  process.env.VOTE_OVERLAY_NO_BROWSER = '1';
  process.env.VOTE_OVERLAY_DESKTOP = '1';
  localServer = require('../server'); await localServer.ready;
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  nativeTheme.themeSource = 'dark';
  mainWindow = new BrowserWindow({ width: 1360, height: 900, minWidth: 940, minHeight: 680,
    show: false, title: 'Vote Stream Studio', backgroundColor: '#0b0e17',
    icon: path.join(__dirname, 'icon.ico'), webPreferences: webPreferences('main') });
  protectNavigation(mainWindow, true); installIpc();
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { if (!quitting) app.quit(); });
  localServer.server.on('google-connected', () => { showMain(); mainWindow.webContents.send('desktop:google-connected'); });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [{ label: 'Quit Vote Stream Studio', role: 'quit' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
      { type: 'separator' }, { label: 'Recover overlay controls', accelerator: 'Ctrl+Alt+O', click: () => {
        for (const item of overlays.values()) { item.locked = false; item.win.setIgnoreMouseEvents(false); }
        showMain(); broadcast();
      } }] },
    { label: 'Help', submenu: [{ label: 'Play practice tutorial', click: () => { showMain(); mainWindow.webContents.send('desktop:tutorial'); } },
      { label: 'About', click: () => dialog.showMessageBox(mainWindow, { type: 'info', title: 'Vote Stream Studio',
        message: `Vote Stream Studio ${app.getVersion()}`, detail: 'Live Google Sheets voting overlays. Close the control window to quit the app and all floating overlays.' }) }] }
  ]));
  globalShortcut.register('CommandOrControl+Alt+O', () => {
    for (const item of overlays.values()) { item.locked = false; item.win.setIgnoreMouseEvents(false); }
    showMain(); broadcast();
  });
  await mainWindow.loadURL(origin);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showMain);
  app.whenReady().then(start).catch(error => {
    dialog.showErrorBox('Vote Stream Studio could not start', error.code === 'EADDRINUSE'
      ? `Port ${port} is already in use. Close the older Vote Stream browser/server window, then open the app again.` : error.message);
    app.quit();
  });
}
app.on('before-quit', () => {
  quitting = true; globalShortcut.unregisterAll();
  for (const record of overlays.values()) if (!record.win.isDestroyed()) record.win.destroy();
  localServer?.server.close();
});
app.on('window-all-closed', () => app.quit());

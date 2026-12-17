// Electron main process: windows, overlay behaviour, shortcuts, and credential access.
const { app, BrowserWindow, ipcMain, globalShortcut, screen, shell, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const riot = require('./riot');
const riotClient = require('./riotclient');
const registry = require('./registry');

let mainWin = null;
let adminWin = null;
let clickThrough = false;

// Testing only: run against a throwaway profile folder instead of %APPDATA%\Blackline.
if (process.env.BLACKLINE_USERDATA) app.setPath('userData', process.env.BLACKLINE_USERDATA);

if (!app.requestSingleInstanceLock()) app.quit();

// ---------- performance: stay out of the game's way ----------
// perf.json (in %APPDATA%\Blackline) is read before startup, because the graphics-card choice
// can only be made then. Defaults: game mode on, graphics card on. Measured on this PC: with the
// card the window costs ~8% of one CPU core and ~0.2% GPU; drawing on the CPU instead costs ~38%.
const os = require('os');
const PERF_FILE = path.join(app.getPath('userData'), 'perf.json');
const PERF_DEFAULT = { gameMode: true, gpu: true };
function loadPerf() {
  try { return Object.assign({}, PERF_DEFAULT, JSON.parse(fs.readFileSync(PERF_FILE, 'utf8'))); } catch (e) { return Object.assign({}, PERF_DEFAULT); }
}
let perf = loadPerf();
const gpuAtStart = perf.gpu;
if (!perf.gpu) app.disableHardwareAcceleration(); // draws on the CPU instead (uses more CPU)
app.commandLine.appendSwitch('disable-smooth-scrolling');

// Every Blackline process (window, GPU, helpers) runs below normal priority in game mode, so
// Windows always hands CPU time to the game first. Re-applied because helpers start later.
function applyPriority() {
  const level = perf.gameMode ? os.constants.priority.PRIORITY_BELOW_NORMAL : os.constants.priority.PRIORITY_NORMAL;
  for (const m of app.getAppMetrics()) { try { os.setPriority(m.pid, level); } catch (e) { /* process gone */ } }
}
app.on('second-instance', () => { if (mainWin) { mainWin.show(); mainWin.focus(); } });

const SRC = path.join(__dirname, '..', 'src');
const webPreferences = { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false };

function lockDown(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  if (process.env.BLACKLINE_DEBUG) {
    win.webContents.on('console-message', (e) => console.log('[page]', e.level || '', e.message));
    win.webContents.on('did-finish-load', () => {
      console.log('[load]', win.webContents.getURL());
      setTimeout(() => win.webContents.executeJavaScript(
        `(async () => JSON.stringify({ bridge: !!window.companion, riot: window.companion && await window.companion.riotStatus(),
          panels: document.querySelectorAll('.panel').length, rows: document.querySelectorAll('.sb-body .sb-row').length,
          round: document.querySelector('.rb .round') && document.querySelector('.rb .round').textContent,
          isAdmin: window.companion && await window.companion.isAdmin(),
          plinks: document.querySelectorAll('a.plink').length,
          blocksOtherSite: window.companion && (await window.companion.openProfile('https://evil.example/x')) === false,
          blocksHttp: window.companion && (await window.companion.openProfile('http://tracker.gg/x')) === false,
          blocksLookalike: window.companion && (await window.companion.openProfile('https://tracker.gg.evil.example/x')) === false,
          adminBtn: document.getElementById('adminBtn') ? getComputedStyle(document.getElementById('adminBtn')).display : null,
          lockMsg: document.getElementById('lockMsg') ? document.getElementById('lockMsg').textContent : null,
          adminOpened: ${process.env.BLACKLINE_DEBUG === 'admin' ? "document.getElementById('adminBtn') ? await window.companion.openAdmin() : null" : 'null'} }))()`
      ).then((r) => console.log('[selftest]', r)).catch((e) => console.log('[selftest] failed', e.message)), 3000);
    });
  }
}

function createMainWindow() {
  mainWin = new BrowserWindow({
    width: 1600, height: 900, minWidth: 320, minHeight: 70, frame: false, backgroundColor: '#000000',
    title: 'Blackline', show: false, webPreferences,
  });
  lockDown(mainWin);
  mainWin.loadFile(path.join(SRC, 'index.html'));
  mainWin.once('ready-to-show', () => { mainWin.show(); [500, 3000, 8000].forEach((t) => setTimeout(applyPriority, t)); });
  mainWin.on('closed', () => { mainWin = null; if (adminWin) adminWin.close(); });
}

function openAdmin() {
  if (!registry.isAdmin()) return false; // only the PC holding the owner's key gets the portal
  if (adminWin) { adminWin.show(); adminWin.focus(); return true; }
  adminWin = new BrowserWindow({
    width: 1200, height: 820, minWidth: 820, minHeight: 560, backgroundColor: '#000000', title: 'Blackline Admin',
    autoHideMenuBar: true, webPreferences,
  });
  lockDown(adminWin);
  adminWin.loadFile(path.join(SRC, 'admin.html'));
  adminWin.on('closed', () => { adminWin = null; });
  return true;
}

function fromOurWindow(event) {
  const wc = event.sender;
  return (mainWin && wc === mainWin.webContents) || (adminWin && wc === adminWin.webContents);
}
function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => (fromOurWindow(event) ? fn(event, ...args) : undefined));
}

function setClickThrough(on) {
  clickThrough = !!on;
  if (!mainWin) return;
  mainWin.setIgnoreMouseEvents(clickThrough, { forward: true });
  mainWin.webContents.send('clickthrough:changed', clickThrough);
}

function registerIpc() {
  handle('win:opacity', (e, v) => { if (mainWin) mainWin.setOpacity(Math.min(1, Math.max(0.3, Number(v) || 1))); });
  handle('win:top', (e, on) => { if (mainWin) mainWin.setAlwaysOnTop(!!on, 'screen-saver'); });
  handle('win:size', (e, w, h) => {
    if (!mainWin) return;
    const area = screen.getDisplayMatching(mainWin.getBounds()).workArea;
    const W = Math.round(Math.min(area.width, Math.max(320, Number(w) || 800)));
    const H = Math.round(Math.min(area.height, Math.max(70, Number(h) || 600)));
    if (mainWin.isMaximized()) mainWin.unmaximize();
    mainWin.setSize(W, H);
    const b = mainWin.getBounds(); // keep it on screen
    mainWin.setPosition(Math.min(Math.max(b.x, area.x), area.x + area.width - W), Math.min(Math.max(b.y, area.y), area.y + area.height - H));
  });
  handle('win:minimize', () => mainWin && mainWin.minimize());
  handle('win:close', () => app.quit());
  handle('win:clickthrough', (e, on) => setClickThrough(on));
  // Profile links open in the user's normal browser; only these sites are allowed.
  const PROFILE_HOSTS = ['tracker.gg', 'vtl.lol'];
  handle('open:profile', (e, url) => {
    let u; try { u = new URL(String(url)); } catch (err) { return false; }
    if (u.protocol !== 'https:' || !PROFILE_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith('.' + h))) return false;
    shell.openExternal(u.toString()); return true;
  });
  handle('admin:is', () => registry.isAdmin());
  handle('admin:open', () => openAdmin());
  handle('admin:changed', () => { if (mainWin) mainWin.webContents.send('admin:changed'); });

  // shared registry: everyone can read it
  handle('registry:get', () => registry.get());
  // owner-only: must come from the admin window on the PC holding the key
  const adminOnly = (channel, fn) => ipcMain.handle(channel, (event, ...args) => {
    if (!adminWin || event.sender !== adminWin.webContents || !registry.isAdmin()) throw new Error('Admin only');
    return fn(...args);
  });
  adminOnly('registry:status', () => {
    const creds = riot.load() || {}; const gh = creds.registryPublish && creds.registryPublish.github;
    return Object.assign(registry.status(), { github: gh && gh.repo ? { repo: gh.repo, path: gh.path, branch: gh.branch || 'main', token: !!gh.token } : null });
  });
  adminOnly('registry:draft', () => registry.getDraft());
  adminOnly('registry:saveDraft', (d) => registry.saveDraft(d));
  adminOnly('registry:publish', (d) => registry.publish(d, (riot.load() || {}).registryPublish));
  adminOnly('registry:setUrl', (url) => { registry.setUrl(url); return registry.refresh().then(() => registry.status()); });
  adminOnly('registry:refresh', () => registry.refresh().then(() => registry.status()));
  adminOnly('registry:openFolder', () => shell.openPath(app.getPath('userData')));
  handle('perf:get', () => Object.assign({}, perf, { gpuAtStart }));
  handle('perf:set', (e, p) => {
    perf = { gameMode: p && p.gameMode !== false, gpu: !!(p && p.gpu) };
    try { fs.mkdirSync(path.dirname(PERF_FILE), { recursive: true }); fs.writeFileSync(PERF_FILE, JSON.stringify(perf)); } catch (err) { /* keep running */ }
    applyPriority();
    return Object.assign({}, perf, { gpuAtStart });
  });
  handle('app:restart', () => { app.relaunch(); app.exit(0); });
  handle('henrik:status', () => riot.henrikStatus());
  handle('henrik:set', (e, key) => riot.setHenrikKey(key));
  handle('henrik:clear', () => riot.clearHenrikKey());
  handle('henrik:matches', (e, q) => riot.henrikMatches(q));
  handle('live:current', (e, region) => riotClient.currentMatch(String(region || 'eu')));
  handle('riot:status', () => riot.status());
  handle('creds:info', () => ({ path: riot.credentialsPath(), example: riot.examplePath() }));
  handle('creds:open', () => {
    const dir = path.dirname(riot.credentialsPath());
    fs.mkdirSync(dir, { recursive: true });
    return shell.openPath(dir);
  });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  registry.init(app.getPath('userData'));
  registry.loadCache();
  registry.onChange((cur) => { if (mainWin) mainWin.webContents.send('registry:updated', cur); });
  registerIpc();
  createMainWindow();
  registry.refresh();
  setInterval(() => registry.refresh(), 5 * 60 * 1000);
  applyPriority();
  setInterval(applyPriority, 15000);
  app.on('web-contents-created', () => setTimeout(applyPriority, 1500));

  globalShortcut.register('CommandOrControl+Shift+X', () => setClickThrough(!clickThrough));
  globalShortcut.register('CommandOrControl+Shift+H', () => {
    if (!mainWin) return;
    if (mainWin.isVisible()) mainWin.hide(); else { mainWin.show(); mainWin.focus(); }
  });

  // Admin window: ask before discarding unsaved changes.
  app.on('web-contents-created', (_, wc) => {
    wc.on('will-prevent-unload', (event) => {
      const win = BrowserWindow.fromWebContents(wc);
      const choice = dialog.showMessageBoxSync(win, {
        type: 'question', buttons: ['Discard changes', 'Keep editing'], defaultId: 1, cancelId: 1,
        title: 'Unsaved changes', message: 'You have unsaved admin changes. Discard them?',
      });
      if (choice === 0) event.preventDefault();
    });
  });
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());

'use strict';
/* Sideline NFL HUD — main process (updatable "core"). Windows: HUD (corner), overlay (full-screen, click-through). */
const { BrowserWindow, Tray, Menu, nativeImage, screen, globalShortcut, ipcMain, desktopCapturer, shell } = require('electron');
const path = require('path');

exports.start = function ({ app, dir, version, updater }) {
  let win, ovl, tray, ghost = false, shown = true, detectT = null;
  let st = { corner: 'br', size: 'M', paused: false, autoDetect: true, beginner: true, ovOn: true, games: [], cur: '' };
  let upd = { state: 'none', version: '' };
  const ICON = path.join(dir, 'icon.png'), M = 12;
  const send = (t, v) => { if (win && !win.isDestroyed()) win.webContents.send('cmd', { t, v }); };
  const sendOv = m => { if (ovl && !ovl.isDestroyed()) ovl.webContents.send('ov', m); };
  const safeUrl = u => /^https:\/\//.test(u);

  function createHud() {
    win = new BrowserWindow({
      width: 428, height: 520, frame: false, transparent: true, alwaysOnTop: true, resizable: false, hasShadow: false,
      show: false, icon: ICON, title: 'Sideline NFL HUD', backgroundColor: '#00000000',
      webPreferences: { preload: path.join(dir, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setMenuBarVisibility(false);
    win.loadFile(path.join(dir, 'index.html'));
    win.once('ready-to-show', () => { place({ w: 428, h: 520, corner: st.corner, reanchor: true }); win.showInactive(); updater.markGood(); });
    win.webContents.setWindowOpenHandler(({ url }) => { if (safeUrl(url)) shell.openExternal(url); return { action: 'deny' }; });
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.on('moved', fitOverlayToDisplay);
  }
  function createOverlay() {
    const d = screen.getDisplayMatching(win.getBounds()).bounds;
    ovl = new BrowserWindow({
      x: d.x, y: d.y, width: d.width, height: d.height, frame: false, transparent: true, alwaysOnTop: true, focusable: false, skipTaskbar: true,
      hasShadow: false, resizable: false, movable: false, show: false, backgroundColor: '#00000000', title: 'Sideline overlay',
      webPreferences: { preload: path.join(dir, 'preload-ovl.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
    });
    ovl.setAlwaysOnTop(true, 'screen-saver');
    ovl.setIgnoreMouseEvents(true);
    ovl.loadFile(path.join(dir, 'overlay.html'));
    ovl.once('ready-to-show', () => { if (st.ovOn) ovl.showInactive(); });
    ovl.webContents.on('will-navigate', e => e.preventDefault());
  }
  function fitOverlayToDisplay() {
    if (!ovl || ovl.isDestroyed() || !win) return;
    const d = screen.getDisplayMatching(win.getBounds()).bounds, b = ovl.getBounds();
    if (b.x !== d.x || b.y !== d.y || b.width !== d.width || b.height !== d.height) { ovl.setBounds(d); }
  }
  function place({ w, h, corner, reanchor }) {
    if (!win || win.isDestroyed()) return;
    w = Math.max(200, Math.min(1400, Math.round(w))); h = Math.max(120, Math.min(1400, Math.round(h)));
    const cur = win.getBounds(), wa = screen.getDisplayMatching(cur).workArea;
    let x, y;
    if (reanchor) {
      x = corner.endsWith('l') ? wa.x + M : wa.x + wa.width - w - M;
      y = corner.startsWith('t') ? wa.y + M : wa.y + wa.height - h - M;
    } else {
      x = corner.endsWith('l') ? cur.x : cur.x + cur.width - w;
      y = corner.startsWith('t') ? cur.y : cur.y + cur.height - h;
    }
    win.setResizable(true); win.setBounds({ x: Math.round(x), y: Math.round(y), width: w, height: h }); win.setResizable(false);
  }

  /* ---- tray ---- */
  function buildTray() {
    if (!tray) { tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 32, height: 32 })); tray.on('click', toggleShow); }
    tray.setToolTip('Sideline NFL HUD ' + version);
    const r = (label, key, val) => ({ label, type: 'radio', checked: st[key] === val, click: () => send(key, val) });
    const games = (st.games || []).slice().sort((a, b) => (a.state === 'in' ? -1 : 1) - (b.state === 'in' ? -1 : 1)).slice(0, 18)
      .map(g => ({ label: `${g.state === 'in' ? '● ' : ''}${g.label}`, type: 'radio', checked: g.id === st.cur, click: () => send('game', g.id) }));
    const items = [
      { label: shown ? 'Hide HUD  (Alt+Shift+H)' : 'Show HUD  (Alt+Shift+H)', click: toggleShow },
      { label: 'Watching…', submenu: games.length ? games : [{ label: 'Loading games…', enabled: false }] },
      { label: 'Overlay on the screen  (Alt+Shift+O)', type: 'checkbox', checked: !!st.ovOn, click: () => toggleOverlay() },
      { label: 'Beginner help', type: 'checkbox', checked: !!st.beginner, click: () => send('beginner', !st.beginner) },
      { type: 'separator' },
      { label: 'Next card  (Alt+Shift+N)', click: () => send('next') },
      { label: st.paused ? 'Resume card rotation' : 'Pause card rotation', click: () => send('pause') },
      { label: 'Click-through HUD  (Alt+Shift+G)', type: 'checkbox', checked: ghost, click: toggleGhost },
      { type: 'separator' },
      { label: 'Corner  (Alt+Shift+C)', submenu: [r('Top left', 'corner', 'tl'), r('Top right', 'corner', 'tr'), r('Bottom left', 'corner', 'bl'), r('Bottom right', 'corner', 'br')] },
      { label: 'Size', submenu: [r('Small', 'size', 'S'), r('Medium', 'size', 'M'), r('Large', 'size', 'L')] },
      { label: 'Move overlay pieces…', click: () => startOvEdit() },
      { label: 'Settings', click: () => { win.showInactive(); send('settings'); } },
      { type: 'separator' },
      upd.state === 'ready' ? { label: `Restart to update (v${upd.version})`, click: () => updater.restart() } : { label: 'Check for updates', click: () => updater.check(true) },
      { label: 'Quit Sideline', click: () => app.quit() }
    ];
    tray.setContextMenu(Menu.buildFromTemplate(items));
  }
  function toggleShow() { if (!win) return; shown = !shown; if (shown) win.showInactive(); else win.hide(); buildTray(); }
  function toggleGhost() { ghost = !ghost; win.setIgnoreMouseEvents(ghost, { forward: true }); send('ghost', ghost); buildTray(); }
  function toggleOverlay(v) { send('overlay', v === undefined ? !st.ovOn : v); }
  function setOverlayVisible(on) { if (!ovl || ovl.isDestroyed()) return; if (on) ovl.showInactive(); else ovl.hide(); }
  function startOvEdit() {
    if (!ovl) return;
    ovl.setFocusable(true); ovl.setIgnoreMouseEvents(false); ovl.show(); ovl.focus(); sendOv({ t: 'edit', v: true });
  }
  function endOvEdit() {
    if (!ovl) return;
    sendOv({ t: 'edit', v: false }); ovl.setIgnoreMouseEvents(true); ovl.setFocusable(false); if (!st.ovOn) ovl.hide(); send('ovreset');
  }

  /* ---- detect which game you're watching: titles of open windows (matched against team names inside the HUD; never stored or sent anywhere) ---- */
  async function scanWindows() {
    if (!st.autoDetect || !win || win.isDestroyed()) return;
    try {
      const src = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false });
      send('windows', src.map(s => s.name).filter(Boolean).slice(0, 80));
    } catch (e) {}
    fitOverlayToDisplay();
  }

  /* ---- updates ---- */
  updater.onState(s => { upd = s; buildTray(); send('update', s); });
  setInterval(() => updater.check(false), 25 * 60 * 1000);
  setTimeout(() => updater.check(false), 8000);

  /* ---- boot ---- */
  app.whenReady().then(() => {
    createHud(); createOverlay(); buildTray();
    globalShortcut.register('Alt+Shift+N', () => send('next'));
    globalShortcut.register('Alt+Shift+C', () => send('cycleCorner'));
    globalShortcut.register('Alt+Shift+G', toggleGhost);
    globalShortcut.register('Alt+Shift+H', toggleShow);
    globalShortcut.register('Alt+Shift+O', () => toggleOverlay());
    detectT = setInterval(scanWindows, 6000);
  });
  ipcMain.on('place', (_e, o) => place(o));
  ipcMain.on('state', (_e, o) => { st = Object.assign(st, o); buildTray(); });
  ipcMain.on('ghost', (_e, v) => { ghost = !!v; if (win) win.setIgnoreMouseEvents(ghost, { forward: true }); buildTray(); });
  ipcMain.on('ov', (_e, m) => { if (m && m.t === 'cfg') { st.ovOn = !!m.v?.on; setOverlayVisible(st.ovOn); buildTray(); } sendOv(m); });
  ipcMain.on('ovEdit', (_e, v) => { if (v) startOvEdit(); });
  ipcMain.on('ovEditDone', () => endOvEdit());
  ipcMain.on('quit', () => app.quit());
  ipcMain.on('restart', () => updater.restart());
  ipcMain.on('checkUpdate', () => updater.check(true));
  ipcMain.handle('info', () => ({ version, update: upd }));
  app.on('second-instance', () => { if (win) { shown = true; win.showInactive(); } });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { globalShortcut.unregisterAll(); clearInterval(detectT); });
};

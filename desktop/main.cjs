'use strict';

const {
  Menu,
  Tray,
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  net,
  protocol,
  session,
  shell,
} = require('electron');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const {
  classifyNavigation,
  extractUnreadBadge,
  isRetryableServerStatus,
  isServerAddressError,
  normalizeAppUrl,
} = require('./url-policy.cjs');
const { readSettings, writeSettings } = require('./settings-store.cjs');

const DESKTOP_SCHEME = 'martech';
const DESKTOP_HOST = 'desktop';
const DESKTOP_ORIGIN = `${DESKTOP_SCHEME}://${DESKTOP_HOST}`;
const SESSION_PARTITION = 'persist:martech100';
const DEV_DEFAULT_URL = 'http://localhost:3030';
const ALLOWED_WEB_PERMISSIONS = new Set([
  'notifications',
  'clipboard-read',
  'clipboard-sanitized-write',
  'media',
  'fullscreen',
]);

protocol.registerSchemesAsPrivileged([
  {
    scheme: DESKTOP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);

if (process.platform === 'win32') {
  app.setAppUserModelId('com.martech100.desktop');
}
app.setName('Martech100');

let mainWindow = null;
let tray = null;
let isQuitting = false;
let settingsPath = '';
let settings = null;
let bakedDefaultUrl = null;
let activeAppUrl = null;
let currentBadge = '';
let boundsSaveTimer = null;
let loadingSetupScreen = false;
let currentLoad = null;
let failedChange = null;

function isLiveWindow(win) {
  return !!win && win === mainWindow && !win.isDestroyed() && !win.webContents.isDestroyed();
}

function getOriginSafe(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    return new URL(rawUrl).origin;
  } catch {
    return null;
  }
}

function navigateBack(webContents) {
  const history = webContents?.navigationHistory;
  if (history?.canGoBack()) {
    history.goBack();
  }
}

function navigateForward(webContents) {
  const history = webContents?.navigationHistory;
  if (history?.canGoForward()) {
    history.goForward();
  }
}

function clearNavigationHistory(webContents) {
  webContents?.navigationHistory?.clear();
}

async function probeAppUrl(targetUrl) {
  const webSession = session.fromPartition(SESSION_PARTITION);
  let response;
  try {
    response = await webSession.fetch(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new Error(`Hết thời gian kết nối tới ${targetUrl}.`);
    }
    const detail = error?.message ? ` (${error.message})` : '';
    throw new Error(`Không thể kết nối tới ${targetUrl}${detail}.`);
  }

  response.body?.cancel?.().catch(() => {});

  if (isServerAddressError(response.status)) {
    const detail = response.statusText ? ` ${response.statusText}` : '';
    throw new Error(
      `Máy chủ trả về lỗi HTTP ${response.status}${detail}. Chưa lưu địa chỉ mới.`,
    );
  }
}

function getWindowIconPath() {
  return path.join(
    __dirname,
    'assets',
    process.platform === 'win32' ? 'icon.ico' : 'icon.png',
  );
}

function applyAppIcons() {
  if (process.platform !== 'darwin') return;
  const pngPath = path.join(__dirname, 'assets', 'icon.png');
  const dockIcon = nativeImage.createFromPath(pngPath);
  if (!app.isPackaged && !dockIcon.isEmpty() && app.dock) {
    app.dock.setIcon(dockIcon);
  }
  app.setAboutPanelOptions({
    applicationName: 'Martech100',
    applicationVersion: app.getVersion(),
    iconPath: pngPath,
  });
}

function registerDesktopProtocol() {
  const rendererAssets = new Set(['/setup.html', '/setup.js', '/setup.css']);
  const appSession = session.fromPartition(SESSION_PARTITION);
  appSession.protocol.handle(DESKTOP_SCHEME, (request) => {
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return new Response(null, { status: 400 });
    }
    if (url.hostname !== DESKTOP_HOST) {
      return new Response(null, { status: 404 });
    }
    if (url.pathname === '/icon.png') {
      return net.fetch(pathToFileURL(path.join(__dirname, 'assets', 'icon.png')).href);
    }
    if (!rendererAssets.has(url.pathname)) {
      return new Response(null, { status: 404 });
    }
    const targetFile = path.join(__dirname, 'renderer', url.pathname.slice(1));
    return net.fetch(pathToFileURL(targetFile).href);
  });
}

function readBakedAppUrl() {
  const configFile = app.isPackaged
    ? path.join(process.resourcesPath, 'desktop-config.json')
    : path.join(__dirname, 'build-config', 'desktop-config.json');
  if (!existsSync(configFile)) return null;
  try {
    const parsed = JSON.parse(readFileSync(configFile, 'utf8'));
    const candidate = parsed?.appUrl ?? parsed?.backend ?? null;
    return candidate ? normalizeAppUrl(candidate) : null;
  } catch {
    return null;
  }
}

function getDefaultAppUrl() {
  const envUrl = process.env.MARTECH_DESKTOP_APP_URL?.trim();
  if (envUrl) {
    return normalizeAppUrl(envUrl);
  }
  if (bakedDefaultUrl) {
    return bakedDefaultUrl;
  }
  return app.isPackaged ? null : DEV_DEFAULT_URL;
}

function resolveInitialAppUrl() {
  if (settings?.appUrl) {
    try {
      return normalizeAppUrl(settings.appUrl);
    } catch {
      // Ignore corrupt persisted URL and fall back.
    }
  }
  return getDefaultAppUrl();
}

function isUrlOnAppOrigin(rawUrl) {
  if (!activeAppUrl || typeof rawUrl !== 'string' || !rawUrl) return false;
  try {
    return new URL(rawUrl).origin === new URL(activeAppUrl).origin;
  } catch {
    return false;
  }
}

function createBitmapBadgeIcon(badgeText) {
  const size = 20;
  const buf = Buffer.alloc(size * size * 4, 0);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const r2 = 9.5 * 9.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) {
        const idx = (y * size + x) * 4;
        // BGRA byte order on little-endian systems for Electron Bitmap
        buf[idx] = 0x3b; // B
        buf[idx + 1] = 0x3b; // G
        buf[idx + 2] = 0xef; // R (#ef3b3b red badge)
        buf[idx + 3] = 0xff; // A
      }
    }
  }

  const glyphs = {
    '0': ['111', '101', '101', '101', '111'],
    '1': ['010', '110', '010', '010', '111'],
    '2': ['111', '001', '111', '100', '111'],
    '3': ['111', '001', '111', '001', '111'],
    '4': ['101', '101', '111', '001', '001'],
    '5': ['111', '100', '111', '001', '111'],
    '+': ['000', '010', '111', '010', '000'],
  };

  const label = badgeText.slice(0, 2);
  const chars = label.split('').filter((ch) => glyphs[ch]);
  const totalWidth = chars.length * 4 - 1;
  const startX = Math.floor((size - totalWidth) / 2);
  const startY = Math.floor((size - 5) / 2);

  chars.forEach((ch, ci) => {
    const rows = glyphs[ch];
    const ox = startX + ci * 4;
    for (let ry = 0; ry < 5; ry++) {
      for (let rx = 0; rx < 3; rx++) {
        if (rows[ry][rx] === '1') {
          const px = ox + rx;
          const py = startY + ry;
          if (px >= 0 && px < size && py >= 0 && py < size) {
            const idx = (py * size + px) * 4;
            buf[idx] = 0xff;
            buf[idx + 1] = 0xff;
            buf[idx + 2] = 0xff;
            buf[idx + 3] = 0xff;
          }
        }
      }
    }
  });

  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function updateUnreadIndicators(badgeText) {
  currentBadge = badgeText || '';
  if (process.platform === 'darwin' && app.dock) {
    app.dock.setBadge(currentBadge);
  }
  if (process.platform === 'win32' && mainWindow && !mainWindow.isDestroyed()) {
    if (currentBadge) {
      mainWindow.setOverlayIcon(
        createBitmapBadgeIcon(currentBadge),
        `${currentBadge} thông báo chưa đọc`,
      );
    } else {
      mainWindow.setOverlayIcon(null, '');
    }
  }
  if (tray && !tray.isDestroyed()) {
    tray.setToolTip(
      currentBadge
        ? `Martech100 (${currentBadge} thông báo chưa đọc)`
        : 'Martech100 Control Center',
    );
  }
}

function createMainWindow() {
  const savedBounds = settings?.windowBounds;
  const win = new BrowserWindow({
    title: 'Martech100 Control Center',
    width: savedBounds?.width || 1360,
    height: savedBounds?.height || 860,
    x: Number.isFinite(savedBounds?.x) ? savedBounds.x : undefined,
    y: Number.isFinite(savedBounds?.y) ? savedBounds.y : undefined,
    minWidth: 960,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    icon: getWindowIconPath(),
    webPreferences: {
      partition: SESSION_PARTITION,
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: true,
    },
  });

  mainWindow = win;

  if (savedBounds?.isMaximized) {
    win.maximize();
  }

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show();
    }
  });

  win.on('resize', scheduleBoundsSave);
  win.on('move', scheduleBoundsSave);

  win.on('close', (event) => {
    saveWindowBoundsNow();
    if (!isQuitting && settings?.minimizeToTray) {
      event.preventDefault();
      win.hide();
    }
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  attachWindowSecurityAndNavGuards(win.webContents, false);

  win.webContents.on('page-title-updated', (_event, title) => {
    if (!isLiveWindow(win)) return;
    const currentUrl = win.webContents.getURL() || '';
    if (currentUrl.startsWith(`${DESKTOP_ORIGIN}/`)) {
      updateUnreadIndicators('');
      return;
    }
    updateUnreadIndicators(extractUnreadBadge(title));
  });

  win.webContents.on(
    'did-navigate',
    (_event, url, httpResponseCode, httpStatusText) => {
      if (!isLiveWindow(win) || loadingSetupScreen) return;
      if (url && url.startsWith(`${DESKTOP_ORIGIN}/`)) return;
      // A programmatic load handles its own errors, including redirects.
      if (currentLoad) {
        currentLoad.status = httpResponseCode;
        return;
      }
      if (isUrlOnAppOrigin(url) && isRetryableServerStatus(httpResponseCode)) {
        const detail = httpStatusText ? ` ${httpStatusText}` : '';
        void loadSetupScreen(
          'offline',
          `Máy chủ tạm thời không khả dụng (HTTP ${httpResponseCode}${detail}).`,
        );
      }
    },
  );

  win.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isLiveWindow(win) || currentLoad) return;
      if (!isMainFrame || errorCode === -3 || loadingSetupScreen) return;
      if (validatedURL && validatedURL.startsWith(`${DESKTOP_ORIGIN}/`)) return;
      void loadSetupScreen(
        'offline',
        errorDescription || `Mã lỗi ${errorCode}`,
      );
    },
  );

  return win;
}

function ensureMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return { win: mainWindow, created: false };
  }
  return { win: createMainWindow(), created: true };
}

function showAndFocusMainWindow(loadDefaultIfCreated = true) {
  const { win, created } = ensureMainWindow();
  if (created && loadDefaultIfCreated) {
    void loadMartechApp(activeAppUrl);
  }
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
}

function loadSetupScreen(mode = 'setup', reason = '') {
  const { win } = ensureMainWindow();
  updateUnreadIndicators('');
  if (mode === 'setup') failedChange = null;
  loadingSetupScreen = true;
  const params = new URLSearchParams({ mode });
  if (reason) params.set('reason', reason);
  return win
    .loadURL(`${DESKTOP_ORIGIN}/setup.html?${params.toString()}`)
    .catch((error) => {
      if (isLiveWindow(win) && error.code !== 'ERR_ABORTED') throw error;
    })
    .finally(() => {
      loadingSetupScreen = false;
    });
}

async function loadMartechApp(url, change = null) {
  const { win } = ensureMainWindow();
  const target = url ? normalizeAppUrl(url) : null;
  const previous = currentLoad ? currentLoad.previous : activeAppUrl;
  const attempt = { previous, status: null };
  currentLoad = attempt;
  failedChange = null;
  activeAppUrl = target;
  if (!target) {
    currentLoad = null;
    await loadSetupScreen('setup');
    return false;
  }

  let failure;
  try {
    await win.loadURL(target);
    const invalid = change ? isServerAddressError : isRetryableServerStatus;
    if (invalid(attempt.status)) {
      failure = `Không thể mở trang (HTTP ${attempt.status}).`;
    }
  } catch (error) {
    failure = error?.code || error?.message || 'Không thể kết nối tới máy chủ.';
  }

  // A late result must not overwrite a newer navigation or reopen a closed window.
  if (currentLoad !== attempt) return false;
  currentLoad = null;
  if (failure || !isLiveWindow(win)) {
    if (change) activeAppUrl = previous;
    if (!isLiveWindow(win) || failure === 'ERR_ABORTED' || loadingSetupScreen) return false;
    failedChange = change && { url: target, reset: change.reset };
    await loadSetupScreen('offline', failure);
    if (change && isLiveWindow(win)) clearNavigationHistory(win.webContents);
    return false;
  }

  if (change) {
    // Reset removes the override only once the default server has loaded.
    settings = writeSettings(settingsPath, { appUrl: change.reset ? null : target });
  }
  if (change || getOriginSafe(previous) !== getOriginSafe(target)) {
    clearNavigationHistory(win.webContents);
  }
  return true;
}

function saveWindowBoundsNow() {
  if (!mainWindow || mainWindow.isDestroyed() || !settingsPath) return;
  const isMaximized = mainWindow.isMaximized();
  const bounds = isMaximized
    ? settings?.windowBounds
    : mainWindow.getBounds();
  if (!bounds) return;
  settings = writeSettings(settingsPath, {
    windowBounds: {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      isMaximized,
    },
  });
}

function scheduleBoundsSave() {
  clearTimeout(boundsSaveTimer);
  boundsSaveTimer = setTimeout(saveWindowBoundsNow, 400);
}

function attachWindowSecurityAndNavGuards(webContents, isPopup = false) {
  webContents.setWindowOpenHandler(({ url }) => {
    const allowBlankForAppOrigin = !isPopup && isUrlOnAppOrigin(webContents.getURL());
    const kind = classifyNavigation(url, activeAppUrl, { allowBlankForAppOrigin });
    if (kind === 'same-origin' || kind === 'oauth-popup' || kind === 'preview-popup') {
      const isPreview = kind === 'preview-popup';
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: isPreview ? 1024 : 680,
          height: 780,
          autoHideMenuBar: true,
          title: 'Martech100',
          icon: getWindowIconPath(),
          webPreferences: {
            partition: SESSION_PARTITION,
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            plugins: isPreview,
          },
        },
      };
    }
    if (kind === 'external') {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  webContents.on('did-create-window', (childWindow) => {
    attachWindowSecurityAndNavGuards(childWindow.webContents, true);
  });

  webContents.on('will-navigate', (event, targetUrl) => {
    if (targetUrl.startsWith(`${DESKTOP_ORIGIN}/`)) {
      if (isPopup) {
        event.preventDefault();
      }
      return;
    }
    const allowBlankForAppOrigin = isPopup || isUrlOnAppOrigin(webContents.getURL());
    const kind = classifyNavigation(targetUrl, activeAppUrl, { allowBlankForAppOrigin });
    if (kind === 'same-origin' || kind === 'oauth-popup' || kind === 'preview-popup') {
      return;
    }
    event.preventDefault();
    if (kind === 'external') {
      void shell.openExternal(targetUrl);
      if (isPopup) {
        const currentPopupUrl = webContents.getURL();
        if (!currentPopupUrl || currentPopupUrl === 'about:blank') {
          BrowserWindow.fromWebContents(webContents)?.close();
        }
      }
    }
  });

  webContents.on('context-menu', (_event, params) => {
    const template = [];
    if (params.isEditable) {
      template.push(
        { label: 'Hoàn tác', role: 'undo' },
        { label: 'Làm lại', role: 'redo' },
        { type: 'separator' },
        { label: 'Cắt', role: 'cut' },
        { label: 'Sao chép', role: 'copy' },
        { label: 'Dán', role: 'paste' },
        { label: 'Chọn tất cả', role: 'selectAll' },
      );
    } else if (params.selectionText) {
      template.push(
        { label: 'Sao chép', role: 'copy' },
        { label: 'Chọn tất cả', role: 'selectAll' },
      );
    } else {
      template.push(
        {
          label: 'Quay lại',
          enabled: Boolean(webContents.navigationHistory?.canGoBack()),
          click: () => navigateBack(webContents),
        },
        {
          label: 'Tiến tới',
          enabled: Boolean(webContents.navigationHistory?.canGoForward()),
          click: () => navigateForward(webContents),
        },
        { label: 'Tải lại trang', click: () => webContents.reload() },
      );
    }
    Menu.buildFromTemplate(template).popup({
      window: BrowserWindow.fromWebContents(webContents) ?? undefined,
    });
  });
}

function toggleMinimizeToTray(checked) {
  settings = writeSettings(settingsPath, { minimizeToTray: Boolean(checked) });
  buildApplicationMenu();
  updateTrayMenu();
}

function buildApplicationMenu() {
  const isMac = process.platform === 'darwin';
  const appAndFileItems = [
    {
      label: 'Đổi địa chỉ máy chủ...',
      accelerator: 'CmdOrCtrl+Shift+U',
      click: () => {
        showAndFocusMainWindow(false);
        void loadSetupScreen('setup');
      },
    },
    {
      label: 'Chạy ngầm ở khay hệ thống khi đóng cửa sổ',
      type: 'checkbox',
      checked: Boolean(settings?.minimizeToTray),
      click: (item) => toggleMinimizeToTray(item.checked),
    },
    { type: 'separator' },
    {
      label: 'Thoát Martech100',
      accelerator: 'CmdOrCtrl+Q',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ];

  const template = [
    ...(isMac
      ? [
          {
            label: 'Martech100',
            submenu: [
              { label: 'Giới thiệu Martech100', role: 'about' },
              { type: 'separator' },
              ...appAndFileItems,
            ],
          },
        ]
      : [
          {
            label: 'Ứng dụng',
            submenu: appAndFileItems,
          },
        ]),
    {
      label: 'Chỉnh sửa',
      submenu: [
        { label: 'Hoàn tác', role: 'undo' },
        { label: 'Làm lại', role: 'redo' },
        { type: 'separator' },
        { label: 'Cắt', role: 'cut' },
        { label: 'Sao chép', role: 'copy' },
        { label: 'Dán', role: 'paste' },
        { label: 'Chọn tất cả', role: 'selectAll' },
      ],
    },
    {
      label: 'Hiển thị',
      submenu: [
        {
          label: 'Quay lại',
          accelerator: isMac ? 'Cmd+[' : 'Alt+Left',
          click: () => navigateBack(mainWindow?.webContents),
        },
        {
          label: 'Tiến tới',
          accelerator: isMac ? 'Cmd+]' : 'Alt+Right',
          click: () => navigateForward(mainWindow?.webContents),
        },
        { type: 'separator' },
        { label: 'Tải lại', accelerator: 'CmdOrCtrl+R', role: 'reload' },
        { label: 'Tải lại (bỏ cache)', accelerator: 'CmdOrCtrl+Shift+R', role: 'forceReload' },
        { type: 'separator' },
        { label: 'Kích thước mặc định', role: 'resetZoom' },
        { label: 'Phóng to', role: 'zoomIn' },
        { label: 'Thu nhỏ', role: 'zoomOut' },
        { type: 'separator' },
        { label: 'Toàn màn hình', role: 'togglefullscreen' },
        { label: 'Công cụ nhà phát triển', role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Cửa sổ',
      submenu: [
        { label: 'Thu gọn', role: 'minimize' },
        { label: 'Đóng cửa sổ', role: 'close' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function updateTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  const menu = Menu.buildFromTemplate([
    {
      label: 'Mở Martech100',
      click: () => showAndFocusMainWindow(),
    },
    {
      label: 'Tải lại',
      click: () => {
        showAndFocusMainWindow(false);
        if (activeAppUrl) void loadMartechApp(activeAppUrl);
        else void loadSetupScreen('setup');
      },
    },
    {
      label: 'Đổi địa chỉ máy chủ...',
      click: () => {
        showAndFocusMainWindow(false);
        void loadSetupScreen('setup');
      },
    },
    {
      label: 'Chạy ngầm khi đóng cửa sổ',
      type: 'checkbox',
      checked: Boolean(settings?.minimizeToTray),
      click: (item) => toggleMinimizeToTray(item.checked),
    },
    { type: 'separator' },
    {
      label: 'Thoát hẳn Martech100',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createSystemTray() {
  const trayPath = path.join(__dirname, 'assets', 'tray.png');
  let image = nativeImage.createFromPath(trayPath);
  if (process.platform === 'darwin') {
    image = image.resize({ width: 18, height: 18 });
  } else {
    image = image.resize({ width: 16, height: 16 });
  }
  tray = new Tray(image);
  tray.setToolTip('Martech100 Control Center');
  tray.on('click', () => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      mainWindow.focus();
    } else {
      showAndFocusMainWindow();
    }
  });
  updateTrayMenu();
}

function registerSetupIpc() {
  const guardSetupSender = (handler) => (event, ...args) => {
    const frame = event.senderFrame;
    if (
      !frame ||
      event.sender !== mainWindow?.webContents ||
      frame !== mainWindow.webContents.mainFrame ||
      !frame.url.startsWith(`${DESKTOP_ORIGIN}/`)
    ) {
      throw new Error('Yêu cầu không hợp lệ.');
    }
    return handler(...args);
  };

  ipcMain.handle(
    'desktop:state',
    guardSetupSender(() => ({
      appUrl: failedChange?.url ?? activeAppUrl,
      defaultAppUrl: getDefaultAppUrl(),
    })),
  );

  ipcMain.handle(
    'desktop:save-url',
    guardSetupSender(async (rawUrl) => {
      const normalized = normalizeAppUrl(rawUrl);
      const win = mainWindow;
      const frame = win.webContents.mainFrame;
      await probeAppUrl(normalized);
      if (!isLiveWindow(win) || win.webContents.mainFrame !== frame) return false;
      await loadMartechApp(normalized, { reset: false });
      return normalized;
    }),
  );

  ipcMain.handle(
    'desktop:reset-url',
    guardSetupSender(async () => {
      const fallback = getDefaultAppUrl();
      if (!fallback) throw new Error('Chưa cấu hình máy chủ mặc định.');
      await loadMartechApp(fallback, { reset: true });
      return fallback;
    }),
  );

  ipcMain.handle(
    'desktop:retry',
    guardSetupSender(async () => {
      const target = failedChange?.url ?? activeAppUrl ?? resolveInitialAppUrl();
      await loadMartechApp(target, failedChange);
      return target;
    }),
  );

  ipcMain.handle(
    'desktop:open-external',
    guardSetupSender((rawUrl) => {
      const kind = classifyNavigation(rawUrl, activeAppUrl);
      if (kind === 'external' || kind === 'oauth-popup' || kind === 'same-origin') {
        return shell.openExternal(rawUrl);
      }
      return false;
    }),
  );
}

function registerSessionPermissions() {
  const webSession = session.fromPartition(SESSION_PARTITION);
  webSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
    if (!activeAppUrl || !ALLOWED_WEB_PERMISSIONS.has(permission)) return false;
    try {
      return requestingOrigin === new URL(activeAppUrl).origin;
    } catch {
      return false;
    }
  });
  webSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (!activeAppUrl || !ALLOWED_WEB_PERMISSIONS.has(permission)) {
      callback(false);
      return;
    }
    try {
      const allowedOrigin = new URL(activeAppUrl).origin;
      const currentOrigin = new URL(webContents.getURL()).origin;
      callback(currentOrigin === allowedOrigin);
    } catch {
      callback(false);
    }
  });
}

async function launch() {
  applyAppIcons();
  settingsPath = path.join(app.getPath('userData'), 'desktop-settings.json');
  settings = readSettings(settingsPath);
  bakedDefaultUrl = readBakedAppUrl();
  activeAppUrl = resolveInitialAppUrl();

  registerDesktopProtocol();
  registerSessionPermissions();
  registerSetupIpc();
  buildApplicationMenu();
  createSystemTray();

  createMainWindow();
  await loadMartechApp(activeAppUrl);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (settingsPath) showAndFocusMainWindow(true);
  });
  app.on('activate', () => {
    if (settingsPath) showAndFocusMainWindow(true);
  });
  app.on('before-quit', () => {
    isQuitting = true;
    saveWindowBoundsNow();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && (!settings?.minimizeToTray || isQuitting)) {
      app.quit();
    }
  });
  app.whenReady().then(launch).catch((error) => {
    dialog.showErrorBox(
      'Martech100 Desktop',
      `Không thể khởi động ứng dụng: ${error.message}`,
    );
    app.quit();
  });
}

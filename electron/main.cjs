const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, ipcMain, shell, Menu, session } = require('electron');
const {
  buildGoogleOAuthUrl,
  generateOAuthRandomToken,
  parseGoogleOAuthCallbackUrl,
} = require('./desktopAuth.cjs');

const PREFERRED_LOCAL_PORT = 17420;

let mainWindow = null;
let activeAuthWindow = null;
let embeddedServerHandle = null;
let autoUpdater = null;
let lastUpdateStatus = { status: 'idle' };

function sendUpdateStatus(payload) {
  lastUpdateStatus = payload;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:update-status', payload);
  }
}

function getAppIconPath() {
  return path.join(
    __dirname,
    '..',
    'public',
    process.platform === 'win32' ? 'icon.ico' : 'pwa-512x512.png',
  );
}

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isAuthPopupUrl(rawUrl) {
  if (!rawUrl || rawUrl === 'about:blank') return true;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'accounts.google.com' ||
      host === 'accounts.youtube.com' ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.web.app') ||
      (host.endsWith('.google.com') &&
        (parsed.pathname.includes('/oauth') ||
          parsed.pathname.includes('/signin') ||
          parsed.pathname.includes('/ServiceLogin') ||
          parsed.pathname.includes('/CheckCookie')))
    );
  } catch {
    return false;
  }
}

function getCleanChromeUserAgent(targetSession) {
  const ses = targetSession || session.defaultSession;
  const baseUa = ses?.getUserAgent?.() || '';
  return baseUa
    .replace(/\sElectron\/[\d.]+/g, '')
    .replace(/\sCyver-BMZY\/[\d.]+/gi, '')
    .replace(/\sLuminaTeX\/[\d.]+/gi, '')
    .replace(/\sreact-example\/[\d.]+/gi, '')
    .trim();
}

function applyCleanGoogleOAuthHeaders(targetSession) {
  if (!targetSession) return '';
  const cleanUa = getCleanChromeUserAgent(targetSession);
  if (cleanUa) {
    targetSession.setUserAgent(cleanUa);
  }
  targetSession.webRequest.onBeforeSendHeaders(
    {
      urls: [
        'https://accounts.google.com/*',
        'https://*.google.com/*',
        'https://*.firebaseapp.com/*',
        'https://*.web.app/*',
      ],
    },
    (details, callback) => {
      const headers = { ...details.requestHeaders };
      if (cleanUa) {
        headers['User-Agent'] = cleanUa;
      }
      for (const key of Object.keys(headers)) {
        const lower = key.toLowerCase();
        if (lower === 'sec-ch-ua' || lower === 'sec-ch-ua-full-version-list') {
          const val = String(headers[key] || '');
          headers[key] = val.replace(/,?\s*"Electron";v="[^"]*"/gi, '').replace(/^,\s*/, '');
        }
      }
      callback({ requestHeaders: headers });
    },
  );
  return cleanUa;
}

async function startEmbeddedBackend() {
  process.env.NODE_ENV = 'production';
  const serverModulePath = path.join(__dirname, '..', 'dist-server', 'server.mjs');
  const mod = await import(pathToFileURL(serverModulePath).href);
  if (typeof mod.startServer !== 'function') {
    throw new Error('Embedded server module does not export startServer()');
  }
  // Prefer a deterministic localhost port so local workspace settings and auth state persist across restarts
  try {
    return await mod.startServer({ host: '127.0.0.1', port: PREFERRED_LOCAL_PORT });
  } catch {
    return mod.startServer({ host: '127.0.0.1', port: 0 });
  }
}

function formatUpdaterError(err) {
  const raw = err && typeof err.message === 'string' ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  if (
    lower.includes('404') ||
    lower.includes('latest.yml') ||
    lower.includes('actual status maybe not reported') ||
    lower.includes('cannot find latest')
  ) {
    return '无法获取更新清单（404）：请确认 GitHub 仓库已设为公开（Public），且 Releases 中已发布最新版安装包。';
  }
  if (
    lower.includes('enotfound') ||
    lower.includes('etimedout') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('err_internet_disconnected') ||
    lower.includes('err_connection')
  ) {
    return '无法连接 GitHub 更新服务器，请检查网络连接或代理设置后重试。';
  }
  const stripped = raw.split(/Headers\s*:/i)[0].replace(/\s+/g, ' ').trim();
  const short = stripped.length > 100 ? `${stripped.slice(0, 100)}…` : stripped;
  return short ? `检查更新失败：${short}` : '检查更新暂不可用，请稍后重试。';
}

function setupAutoUpdater() {
  if (!app.isPackaged) return;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch {
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.requestHeaders = {
    'Cache-Control': 'no-cache, no-store, must-revalidate',
  };

  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({ status: 'checking', message: '正在连接 GitHub 检查新版本...' });
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({
      status: 'available',
      version: info?.version || '',
      message: `发现 Cyver-BMZY 新版本 v${info?.version || ''}，正在后台自动下载安装包...`,
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    const percent = Math.round(progress?.percent || 0);
    sendUpdateStatus({
      status: 'downloading',
      percent,
      message: `正在后台下载更新 (${percent}%)...`,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendUpdateStatus({
      status: 'downloaded',
      version: info?.version || '',
      percent: 100,
      message: `新版本 v${info?.version || ''} 已下载就绪，点击即可重启完成升级！`,
    });
  });

  autoUpdater.on('update-not-available', () => {
    sendUpdateStatus({
      status: 'not-available',
      version: app.getVersion(),
      message: `当前 Cyver-BMZY (v${app.getVersion()}) 已是最新版本。`,
    });
  });

  autoUpdater.on('error', (err) => {
    sendUpdateStatus({
      status: 'error',
      message: formatUpdaterError(err),
    });
  });

  // Check shortly after launch, then every 4 hours
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 4000);
  setInterval(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 4 * 60 * 60 * 1000);
}

async function createMainWindow() {
  const cleanUa = applyCleanGoogleOAuthHeaders(session.defaultSession);

  embeddedServerHandle = await startEmbeddedBackend();
  const appUrl = `http://localhost:${embeddedServerHandle.port}`;
  const loopbackAltUrl = `http://127.0.0.1:${embeddedServerHandle.port}`;

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 920,
    minHeight: 620,
    title: 'Cyver-BMZY — 现代 LaTeX 创作工坊',
    backgroundColor: '#070b14',
    icon: getAppIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(appUrl) || url.startsWith(loopbackAltUrl) || isAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          icon: getAppIconPath(),
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (isSafeExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-create-window', (childWindow) => {
    if (cleanUa) {
      childWindow.webContents.setUserAgent(cleanUa);
    }
    childWindow.setMenuBarVisibility(false);
    childWindow.center();
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(appUrl) && !url.startsWith(loopbackAltUrl)) {
      event.preventDefault();
      if (isSafeExternalUrl(url)) {
        shell.openExternal(url);
      }
    }
  });

  await mainWindow.loadURL(appUrl);
  Menu.setApplicationMenu(null);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('desktop:get-version', () => app.getVersion());

ipcMain.handle('desktop:check-updates', async () => {
  if (!autoUpdater) {
    return { status: 'not-available', version: app.getVersion(), message: '当前为开发预览构建。' };
  }
  const appUpdateConfigPath = path.join(process.resourcesPath || '', 'app-update.yml');
  if (app.isPackaged && !fs.existsSync(appUpdateConfigPath)) {
    const portableStatus = {
      status: 'error',
      version: app.getVersion(),
      message: '当前为绿色便携版或缺少更新配置，请下载安装版（Cyver-BMZY-Setup-*.exe）以启用自动更新。',
    };
    sendUpdateStatus(portableStatus);
    return portableStatus;
  }

  lastUpdateStatus = { status: 'checking', version: app.getVersion(), message: '正在连接 GitHub 检查更新...' };
  try {
    const result = await autoUpdater.checkForUpdates();
    if (lastUpdateStatus && lastUpdateStatus.status !== 'checking') {
      return lastUpdateStatus;
    }
    const remoteVersion = result?.updateInfo?.version;
    if (remoteVersion && remoteVersion !== app.getVersion()) {
      const availableStatus = {
        status: 'available',
        version: remoteVersion,
        message: `发现 Cyver-BMZY 新版本 v${remoteVersion}，正在后台自动下载安装包...`,
      };
      sendUpdateStatus(availableStatus);
      return availableStatus;
    }
    const upToDateStatus = {
      status: 'not-available',
      version: app.getVersion(),
      message: `当前 Cyver-BMZY (v${app.getVersion()}) 已是最新版本。`,
    };
    sendUpdateStatus(upToDateStatus);
    return upToDateStatus;
  } catch (err) {
    const errStatus = { status: 'error', message: formatUpdaterError(err) };
    sendUpdateStatus(errStatus);
    return errStatus;
  }
});

ipcMain.handle('desktop:install-update', () => {
  if (autoUpdater) {
    autoUpdater.quitAndInstall(false, true);
  }
});

function readFirebaseDesktopConfig() {
  const cfgPath = path.join(__dirname, '..', 'firebase-applet-config.json');
  const raw = fs.readFileSync(cfgPath, 'utf8');
  return JSON.parse(raw);
}

ipcMain.handle('desktop:google-sign-in', async () => {
  if (activeAuthWindow && !activeAuthWindow.isDestroyed()) {
    activeAuthWindow.focus();
    return { error: 'auth/cancelled-popup-request' };
  }

  let firebaseCfg;
  try {
    firebaseCfg = readFirebaseDesktopConfig();
  } catch {
    return { error: 'auth/internal-error' };
  }

  const clientId = firebaseCfg?.oAuthClientId;
  const authDomain = firebaseCfg?.authDomain;
  if (!clientId || !authDomain) {
    return { error: 'auth/operation-not-allowed' };
  }

  const state = generateOAuthRandomToken();
  const nonce = generateOAuthRandomToken();
  const authUrl = buildGoogleOAuthUrl({ clientId, authDomain, nonce, state });
  const cleanUa = applyCleanGoogleOAuthHeaders(session.defaultSession);

  return new Promise((resolve) => {
    let settled = false;

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      const win = activeAuthWindow;
      activeAuthWindow = null;
      if (win && !win.isDestroyed()) {
        win.close();
      }
      resolve(payload);
    };

    const authWindow = new BrowserWindow({
      width: 520,
      height: 700,
      minWidth: 420,
      minHeight: 560,
      parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
      modal: false,
      title: '使用 Google 账号登录 Cyver-BMZY',
      backgroundColor: '#ffffff',
      icon: getAppIconPath(),
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    activeAuthWindow = authWindow;
    authWindow.setMenuBarVisibility(false);
    authWindow.center();
    if (cleanUa) {
      authWindow.webContents.setUserAgent(cleanUa);
    }

    const inspectUrl = (event, targetUrl, isFinalNavigation) => {
      const parsed = parseGoogleOAuthCallbackUrl(targetUrl, authDomain, state);
      if (!parsed) return;

      if (parsed.pendingHash) {
        if (isFinalNavigation) {
          finish({ error: 'auth/internal-error' });
        }
        return;
      }

      if (event && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }

      if (parsed.error) {
        finish({ error: parsed.error });
        return;
      }

      finish({
        idToken: parsed.idToken,
        accessToken: parsed.accessToken,
      });
    };

    authWindow.webContents.on('will-redirect', (event, url) => {
      inspectUrl(event, url, false);
    });

    authWindow.webContents.on('will-navigate', (event, url) => {
      inspectUrl(event, url, false);
    });

    authWindow.webContents.on('did-navigate', (_event, url) => {
      const current = authWindow.webContents.getURL() || url;
      inspectUrl(null, current, true);
    });

    authWindow.webContents.on('did-navigate-in-page', (_event, url) => {
      const current = authWindow.webContents.getURL() || url;
      inspectUrl(null, current, true);
    });

    authWindow.webContents.on('did-fail-load', (_event, errorCode, _desc, validatedURL) => {
      // Ignore ERR_ABORTED (-3) triggered when we cancel the /__/auth/handler redirect
      if (errorCode === -3) return;
      if (validatedURL && parseGoogleOAuthCallbackUrl(validatedURL, authDomain, state)) return;
      finish({ error: 'auth/network-request-failed' });
    });

    authWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (isAuthPopupUrl(url)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 500,
            height: 660,
            autoHideMenuBar: true,
            icon: getAppIconPath(),
            webPreferences: {
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          },
        };
      }
      if (isSafeExternalUrl(url)) {
        shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    authWindow.on('closed', () => {
      if (!settled) {
        settled = true;
        activeAuthWindow = null;
        resolve({ error: 'auth/popup-closed-by-user' });
      }
    });

    authWindow.loadURL(authUrl).catch(() => {
      finish({ error: 'auth/network-request-failed' });
    });
  });
});

app.whenReady().then(async () => {
  await createMainWindow();
  setupAutoUpdater();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow().catch((err) => console.error('[Electron] Recreate failed:', err));
    }
  });
});

app.on('before-quit', () => {
  if (embeddedServerHandle && typeof embeddedServerHandle.close === 'function') {
    embeddedServerHandle.close();
    embeddedServerHandle = null;
  }
});

app.on('window-all-closed', () => {
  if (embeddedServerHandle && typeof embeddedServerHandle.close === 'function') {
    embeddedServerHandle.close();
    embeddedServerHandle = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

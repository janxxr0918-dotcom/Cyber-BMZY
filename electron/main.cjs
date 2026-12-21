const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, ipcMain, shell, Menu, session, net } = require('electron');

const PREFERRED_LOCAL_PORT = 17420;
const AUTH_PARTITION = 'persist:lumina-auth';

let mainWindow = null;
let embeddedServerHandle = null;
let autoUpdater = null;
let authBridgeSessionInitialized = false;
let activeAuthFlow = null;

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:update-status', payload);
  }
}

function getFirebaseAuthBridgeHost() {
  try {
    const cfgPath = path.join(__dirname, '..', 'firebase-applet-config.json');
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const cfg = JSON.parse(raw);
    if (cfg && typeof cfg.projectId === 'string' && cfg.projectId.trim()) {
      return `${cfg.projectId.trim().toLowerCase()}.web.app`;
    }
    if (cfg && typeof cfg.authDomain === 'string' && cfg.authDomain.endsWith('.firebaseapp.com')) {
      return cfg.authDomain.replace(/\.firebaseapp\.com$/i, '.web.app').toLowerCase();
    }
  } catch (err) {
    console.warn('[Electron] Could not read firebase-applet-config.json:', err?.message || err);
  }
  return '';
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
  // Prefer a deterministic localhost port so Firebase Auth IndexedDB and localStorage persist across restarts
  try {
    return await mod.startServer({ host: '127.0.0.1', port: PREFERRED_LOCAL_PORT });
  } catch {
    return mod.startServer({ host: '127.0.0.1', port: 0 });
  }
}

function ensureAuthBridgeSession(bridgeHost) {
  const authSession = session.fromPartition(AUTH_PARTITION);
  if (authBridgeSessionInitialized) return authSession;
  authBridgeSessionInitialized = true;

  applyCleanGoogleOAuthHeaders(authSession);

  // Serve ONLY the Firebase-authorized `<projectId>.web.app` origin from our local embedded server
  // so `signInWithPopup` runs on an authorized domain while real `*.firebaseapp.com` and `accounts.google.com`
  // requests go straight to Google's servers untouched.
  authSession.protocol.handle('https', async (request) => {
    try {
      const parsed = new URL(request.url);
      if (bridgeHost && parsed.hostname.toLowerCase() === bridgeHost && embeddedServerHandle?.port) {
        const localUrl = `http://127.0.0.1:${embeddedServerHandle.port}${parsed.pathname}${parsed.search}`;
        const forwardHeaders = new Headers(request.headers);
        forwardHeaders.delete('host');
        const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
        const init = {
          method: request.method,
          headers: forwardHeaders,
        };
        if (hasBody) {
          init.body = request.body;
          init.duplex = 'half';
        }
        return net.fetch(localUrl, init);
      }
    } catch {
      // Fall through to standard HTTPS fetch
    }
    if (typeof authSession.fetch === 'function') {
      return authSession.fetch(request, { bypassCustomProtocolHandlers: true });
    }
    return net.fetch(request, { bypassCustomProtocolHandlers: true });
  });

  return authSession;
}

function startDesktopGoogleSignIn() {
  if (activeAuthFlow) {
    if (activeAuthFlow.popupWindow && !activeAuthFlow.popupWindow.isDestroyed()) {
      activeAuthFlow.popupWindow.focus();
    } else if (activeAuthFlow.bridgeWindow && !activeAuthFlow.bridgeWindow.isDestroyed()) {
      activeAuthFlow.bridgeWindow.show();
      activeAuthFlow.bridgeWindow.focus();
    }
    return activeAuthFlow.promise;
  }

  const bridgeHost = getFirebaseAuthBridgeHost();
  if (!bridgeHost || !embeddedServerHandle?.port) {
    return Promise.resolve({
      ok: false,
      code: 'auth/internal-error',
      message: '未找到桌面端登录配置，请重启客户端后重试。',
    });
  }

  const authSession = ensureAuthBridgeSession(bridgeHost);
  const cleanUa = getCleanChromeUserAgent(authSession);

  let settled = false;
  let resolveFlow = null;
  let timeoutId = null;

  const flowState = {
    bridgeWindow: null,
    popupWindow: null,
    promise: null,
    finish: (result) => {
      if (settled) return;
      settled = true;
      if (timeoutId) clearTimeout(timeoutId);
      activeAuthFlow = null;
      if (flowState.popupWindow && !flowState.popupWindow.isDestroyed()) {
        try {
          flowState.popupWindow.close();
        } catch {
          // ignore
        }
      }
      if (flowState.bridgeWindow && !flowState.bridgeWindow.isDestroyed()) {
        try {
          flowState.bridgeWindow.close();
        } catch {
          // ignore
        }
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.focus();
      }
      if (resolveFlow) resolveFlow(result);
    },
  };

  flowState.promise = new Promise((resolve) => {
    resolveFlow = resolve;
  });
  activeAuthFlow = flowState;

  const bridgeWindow = new BrowserWindow({
    width: 440,
    height: 280,
    show: false,
    autoHideMenuBar: true,
    title: 'LuminaTeX Google 登录',
    backgroundColor: '#070b14',
    webPreferences: {
      partition: AUTH_PARTITION,
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  flowState.bridgeWindow = bridgeWindow;

  bridgeWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          title: 'Sign in - Google Accounts',
          webPreferences: {
            partition: AUTH_PARTITION,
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

  bridgeWindow.webContents.on('did-create-window', (popupWin) => {
    flowState.popupWindow = popupWin;
    if (cleanUa) {
      popupWin.webContents.setUserAgent(cleanUa);
    }
    popupWin.setMenuBarVisibility(false);
    popupWin.center();
    popupWin.focus();
  });

  bridgeWindow.webContents.on('did-finish-load', async () => {
    // Poll briefly until React mounts DesktopAuthBridge, then invoke with userGesture=true
    // so Chromium never blocks window.open() inside signInWithPopup.
    for (let attempt = 0; attempt < 40; attempt++) {
      if (settled || bridgeWindow.isDestroyed()) return;
      try {
        const ready = await bridgeWindow.webContents.executeJavaScript(
          'typeof window.__triggerLuminaGoogleAuth === "function"',
        );
        if (ready) {
          await bridgeWindow.webContents.executeJavaScript(
            'window.__triggerLuminaGoogleAuth()',
            true,
          );
          return;
        }
      } catch {
        return;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!settled && !bridgeWindow.isDestroyed()) {
      bridgeWindow.show();
      bridgeWindow.center();
    }
  });

  bridgeWindow.webContents.on('did-fail-load', (_e, _code, desc) => {
    flowState.finish({
      ok: false,
      code: 'auth/network-request-failed',
      message: `无法打开登录页面：${desc || '网络错误'}`,
    });
  });

  bridgeWindow.on('closed', () => {
    flowState.finish({
      ok: false,
      code: 'auth/popup-closed-by-user',
      message: '已取消登录',
    });
  });

  timeoutId = setTimeout(() => {
    flowState.finish({
      ok: false,
      code: 'auth/popup-closed-by-user',
      message: '登录超时，请重试。',
    });
  }, 5 * 60 * 1000);

  bridgeWindow.loadURL(`https://${bridgeHost}/?desktopAuthBridge=1`).catch((err) => {
    flowState.finish({
      ok: false,
      code: 'auth/network-request-failed',
      message: err?.message || '无法加载登录页面',
    });
  });

  return flowState.promise;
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
    return '无法获取更新清单（404）：请确认 GitHub 仓库已设为公开（Public），且 Releases 中已生成正式安装包。';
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

  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({ status: 'checking', message: '正在检查桌面客户端新版本...' });
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({
      status: 'available',
      version: info?.version || '',
      message: `发现新版本 v${info?.version || ''}，正在后台自动下载安装包...`,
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
      message: '当前桌面客户端已是最新版本。',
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
    title: 'LuminaTeX — 流光排版 · 现代 LaTeX 创作工坊',
    backgroundColor: '#070b14',
    icon: path.join(__dirname, '..', 'public', 'pwa-512x512.png'),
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

ipcMain.handle('desktop:google-signin', () => startDesktopGoogleSignIn());

ipcMain.on('desktop:auth-bridge-result', (event, payload) => {
  if (!activeAuthFlow || !activeAuthFlow.bridgeWindow || activeAuthFlow.bridgeWindow.isDestroyed()) {
    return;
  }
  if (event.sender !== activeAuthFlow.bridgeWindow.webContents) {
    return;
  }
  activeAuthFlow.finish({
    ok: Boolean(payload?.ok),
    idToken: typeof payload?.idToken === 'string' ? payload.idToken : '',
    accessToken: typeof payload?.accessToken === 'string' ? payload.accessToken : '',
    code: typeof payload?.code === 'string' ? payload.code : '',
    message: typeof payload?.message === 'string' ? payload.message : '',
  });
});

ipcMain.handle('desktop:check-updates', async () => {
  if (!autoUpdater) {
    return { status: 'not-available', version: app.getVersion(), message: '当前为开发预览构建。' };
  }
  try {
    await autoUpdater.checkForUpdates();
    return { status: 'checking', version: app.getVersion(), message: '正在检查更新...' };
  } catch (err) {
    return { status: 'error', message: formatUpdaterError(err) };
  }
});

ipcMain.handle('desktop:install-update', () => {
  if (autoUpdater) {
    autoUpdater.quitAndInstall(false, true);
  }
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

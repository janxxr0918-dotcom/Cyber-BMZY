const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, ipcMain, shell, Menu, session } = require('electron');

let mainWindow = null;
let embeddedServerHandle = null;
let autoUpdater = null;

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:update-status', payload);
  }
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
          parsed.pathname.includes('/ServiceLogin')))
    );
  } catch {
    return false;
  }
}

function getCleanChromeUserAgent() {
  const baseUa = session.defaultSession?.getUserAgent?.() || '';
  return baseUa
    .replace(/\sElectron\/[\d.]+/g, '')
    .replace(/\sLuminaTeX\/[\d.]+/gi, '')
    .replace(/\sreact-example\/[\d.]+/gi, '')
    .trim();
}

async function startEmbeddedBackend() {
  process.env.NODE_ENV = 'production';
  const serverModulePath = path.join(__dirname, '..', 'dist-server', 'server.mjs');
  const mod = await import(pathToFileURL(serverModulePath).href);
  if (typeof mod.startServer !== 'function') {
    throw new Error('Embedded server module does not export startServer()');
  }
  return mod.startServer({ host: '127.0.0.1', port: 0 });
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
  const cleanUa = getCleanChromeUserAgent();
  if (cleanUa && session.defaultSession) {
    session.defaultSession.setUserAgent(cleanUa);
  }

  embeddedServerHandle = await startEmbeddedBackend();
  // Use `localhost` (Firebase Auth built-in authorized domain) while server binds strictly to 127.0.0.1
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

  // Allow Firebase / Google OAuth popup windows inside Electron; open all other external links in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(appUrl) || url.startsWith(loopbackAltUrl) || isAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          parent: mainWindow,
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

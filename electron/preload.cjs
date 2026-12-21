const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('luminaDesktop', {
  isElectron: true,
  platform: process.platform,
  getVersion: () => ipcRenderer.invoke('desktop:get-version'),
  checkForUpdates: () => ipcRenderer.invoke('desktop:check-updates'),
  installUpdate: () => ipcRenderer.invoke('desktop:install-update'),
  onUpdateStatus: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('desktop:update-status', listener);
    return () => ipcRenderer.removeListener('desktop:update-status', listener);
  },
  signInWithGoogleDesktop: () => ipcRenderer.invoke('desktop:google-signin'),
  completeAuthBridge: (payload) => ipcRenderer.send('desktop:auth-bridge-result', payload),
});

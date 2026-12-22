import { useCallback, useEffect, useState } from 'react';

export interface ElectronUpdateStatus {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'error';
  version?: string;
  percent?: number;
  message?: string;
}

export interface DesktopGoogleSignInResult {
  idToken?: string;
  accessToken?: string;
  error?: string;
}

interface LuminaDesktopBridge {
  isElectron: boolean;
  platform: string;
  getVersion: () => Promise<string>;
  checkForUpdates: () => Promise<ElectronUpdateStatus>;
  installUpdate: () => Promise<void>;
  signInWithGoogle?: () => Promise<DesktopGoogleSignInResult>;
  onUpdateStatus: (cb: (payload: ElectronUpdateStatus) => void) => () => void;
}

declare global {
  interface Window {
    luminaDesktop?: LuminaDesktopBridge;
  }
}

export function useDesktopElectronUpdate() {
  const isElectron =
    typeof window !== 'undefined' && Boolean(window.luminaDesktop?.isElectron);

  const [appVersion, setAppVersion] = useState<string>('');
  const [updateStatus, setUpdateStatus] = useState<ElectronUpdateStatus>({ status: 'idle' });
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.luminaDesktop : undefined;
    if (!bridge?.isElectron) return;

    bridge
      .getVersion()
      .then((v) => {
        if (typeof v === 'string') setAppVersion(v);
      })
      .catch(() => {});

    const unsubscribe = bridge.onUpdateStatus((payload) => {
      setUpdateStatus(payload);
      if (payload.status === 'available' || payload.status === 'downloaded') {
        setDismissed(false);
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  const checkForUpdates = useCallback(async () => {
    const bridge = typeof window !== 'undefined' ? window.luminaDesktop : undefined;
    if (!bridge?.isElectron) return null;
    setUpdateStatus({ status: 'checking', message: '正在连接 GitHub Releases 检查更新...' });
    try {
      const res = await bridge.checkForUpdates();
      if (res && res.status !== 'checking') {
        setUpdateStatus((prev) => {
          if (
            (prev.status === 'downloading' || prev.status === 'downloaded') &&
            res.status === 'available'
          ) {
            return prev;
          }
          return res;
        });
      }
      return res;
    } catch {
      const errStatus: ElectronUpdateStatus = {
        status: 'error',
        message: '检查更新失败，请检查网络连接。',
      };
      setUpdateStatus(errStatus);
      return errStatus;
    }
  }, []);

  const installUpdate = useCallback(async () => {
    const bridge = typeof window !== 'undefined' ? window.luminaDesktop : undefined;
    if (!bridge?.isElectron) return;
    await bridge.installUpdate();
  }, []);

  const dismissUpdate = useCallback(() => {
    setDismissed(true);
  }, []);

  return {
    isElectron,
    appVersion,
    updateStatus,
    dismissed,
    checkForUpdates,
    installUpdate,
    dismissUpdate,
  };
}

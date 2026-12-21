import { useCallback, useEffect, useRef, useState } from 'react';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth } from '../services/firebase';

declare global {
  interface Window {
    __triggerLuminaGoogleAuth?: () => Promise<void>;
  }
}

/**
 * Lightweight authorized-origin bridge rendered inside Electron's isolated auth window
 * (`https://<projectId>.web.app/?desktopAuthBridge=1`).
 * Runs standard Firebase `signInWithPopup` on the Firebase-authorized `.web.app` origin,
 * then hands the verified Google OAuth credential (`idToken` / `accessToken`) back to
 * Electron main process so the local desktop window (`http://localhost:17420`) can sign in
 * via `signInWithCredential` without requiring `localhost` in Firebase Authorized Domains.
 */
export function DesktopAuthBridge() {
  const [status, setStatus] = useState<'starting' | 'waiting' | 'error'>('starting');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const inFlightRef = useRef(false);

  const runAuth = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setStatus('waiting');
    setErrorMsg('');

    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(auth, provider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      const idToken = cred?.idToken ?? '';
      const accessToken = cred?.accessToken ?? '';

      if (!idToken && !accessToken) {
        throw Object.assign(new Error('未能从 Google 登录返回中获取身份凭证。'), {
          code: 'auth/internal-error',
        });
      }

      window.luminaDesktop?.completeAuthBridge?.({
        ok: true,
        idToken,
        accessToken,
      });
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : 'auth/unknown';
      const message =
        err instanceof Error ? err.message : typeof err === 'string' ? err : 'Google 登录未完成';
      setStatus('error');
      setErrorMsg(message);
      window.luminaDesktop?.completeAuthBridge?.({
        ok: false,
        code,
        message,
      });
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    window.__triggerLuminaGoogleAuth = runAuth;
    return () => {
      delete window.__triggerLuminaGoogleAuth;
    };
  }, [runAuth]);

  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100 flex flex-col items-center justify-center p-6 select-none">
      <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900/90 p-6 text-center shadow-2xl">
        <div className="text-base font-semibold tracking-tight text-white">LuminaTeX Google 登录</div>
        <p className="mt-2 text-xs text-slate-400 leading-relaxed">
          {status === 'error'
            ? errorMsg || '登录未完成，请重试。'
            : '正在弹出 Google 账号授权窗口，请在弹出的窗口中完成登录…'}
        </p>
        <button
          type="button"
          onClick={() => void runAuth()}
          className="mt-5 w-full rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-500 transition-colors cursor-pointer"
        >
          {status === 'error' ? '重试 Google 登录' : '打开 Google 登录窗口'}
        </button>
      </div>
    </div>
  );
}

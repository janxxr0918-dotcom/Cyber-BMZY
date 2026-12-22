import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  HardDrive,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  formatFirebaseAuthError,
  validateEmailAuthInput,
} from '../utils/workspaceBackup';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onGoogleSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailRegister: (email: string, password: string, displayName: string) => Promise<void>;
  onPasswordReset: (email: string) => Promise<void>;
  onExportBackup: () => void;
  onImportBackupFile: (file: File) => Promise<void>;
  documentCount: number;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  onClose,
  onGoogleSignIn,
  onEmailSignIn,
  onEmailRegister,
  onPasswordReset,
  onExportBackup,
  onImportBackupFile,
  documentCount,
}) => {
  const [activeTab, setActiveTab] = useState<'local' | 'account'>('local');
  const [emailMode, setEmailMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [infoText, setInfoText] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText(null);
    setInfoText(null);

    const validationError = validateEmailAuthInput({
      mode: emailMode,
      email,
      password,
      displayName,
    });
    if (validationError) {
      setErrorText(validationError);
      return;
    }

    setSubmitting(true);
    try {
      if (emailMode === 'login') {
        await onEmailSignIn(email, password);
        onClose();
      } else if (emailMode === 'register') {
        await onEmailRegister(email, password, displayName);
        onClose();
      } else {
        await onPasswordReset(email);
        setInfoText('重置密码邮件已发送，请查收邮箱收件箱或垃圾箱。');
      }
    } catch (err) {
      setErrorText(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleClick = async () => {
    setErrorText(null);
    setInfoText(null);
    setGoogleLoading(true);
    try {
      await onGoogleSignIn();
      onClose();
    } catch (err) {
      setErrorText(formatFirebaseAuthError(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleBackupUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorText(null);
    try {
      await onImportBackupFile(file);
      setInfoText('已成功导入本地备份文档。');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '导入备份文件失败，请检查文件格式。');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200/80 dark:border-white/[0.12] bg-white dark:bg-[#0f1626] shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/75 dark:border-white/[0.08]">
          <div>
            <h2 id="auth-modal-title" className="text-base font-semibold tracking-tight">
              本地免登录与账号同步
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Cyver-BMZY 默认免登录完整可用，检查更新无需登录任何账号
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭账号与备份窗口"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div
          role="tablist"
          aria-label="模式选择"
          className="grid grid-cols-2 gap-1 p-2 bg-slate-100/80 dark:bg-white/[0.04] border-b border-slate-200/70 dark:border-white/[0.08]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'local'}
            onClick={() => {
              setActiveTab('local');
              setErrorText(null);
              setInfoText(null);
            }}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'local'
                ? 'bg-white dark:bg-[#1a243b] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>免登录本地模式（推荐）</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'account'}
            onClick={() => {
              setActiveTab('account');
              setErrorText(null);
              setInfoText(null);
            }}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'account'
                ? 'bg-white dark:bg-[#1a243b] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Mail className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>邮箱 / Google 云同步</span>
          </button>
        </div>

        <div className="p-5 space-y-4">
          {errorText && (
            <div
              role="alert"
              className="p-3 rounded-lg border border-red-300/70 dark:border-red-500/35 bg-red-50 dark:bg-red-500/10 text-xs text-red-700 dark:text-red-200 leading-relaxed"
            >
              {errorText}
            </div>
          )}
          {infoText && (
            <div
              role="status"
              className="p-3 rounded-lg border border-emerald-300/70 dark:border-emerald-500/35 bg-emerald-50 dark:bg-emerald-500/10 text-xs text-emerald-800 dark:text-emerald-200 leading-relaxed"
            >
              {infoText}
            </div>
          )}

          {activeTab === 'local' ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>当前已处于「免登录本地模式」</span>
                </div>
                <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed list-disc pl-4">
                  <li>
                    所有 LaTeX 文档（当前 {documentCount} 篇）、主题皮肤与设置均已自动保存在本机，关闭软件不会丢失。
                  </li>
                  <li>
                    <strong>检查更新完全不需要登录</strong>：点击顶部「检查更新」按钮即可直接从 GitHub 获取最新安装包。
                  </li>
                  <li>
                    支持左侧「本地」标签页直接打开电脑上的论文文件夹并原位保存 `.tex` 文件。
                  </li>
                </ul>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  免登录跨设备迁移（本地一键备份与恢复）
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={onExportBackup}
                    className="flex items-center justify-center gap-2 py-2.5 px-3.5 rounded-xl text-xs font-medium text-white transition-opacity hover:opacity-90 cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>导出本地全部文档 (.json)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center justify-center gap-2 py-2.5 px-3.5 rounded-xl border border-slate-300/80 dark:border-white/[0.14] bg-white dark:bg-white/[0.04] text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.09] transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>导入本地备份 (.json)</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleBackupUpload}
                    className="hidden"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.08] flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>不登录也不会限制任何编辑、公式或更新功能</span>
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-300/80 dark:border-white/[0.12] text-xs font-medium hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                >
                  继续本地使用
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Sub-mode switcher: Email Login / Register / Reset */}
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="inline-flex rounded-lg border border-slate-200/80 dark:border-white/[0.1] p-0.5 bg-slate-50 dark:bg-white/[0.03]">
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('login');
                      setErrorText(null);
                      setInfoText(null);
                    }}
                    className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                      emailMode === 'login'
                        ? 'bg-white dark:bg-white/[0.12] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    邮箱登录
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('register');
                      setErrorText(null);
                      setInfoText(null);
                    }}
                    className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                      emailMode === 'register'
                        ? 'bg-white dark:bg-white/[0.12] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    注册账号
                  </button>
                </div>
                {emailMode !== 'reset' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('reset');
                      setErrorText(null);
                      setInfoText(null);
                    }}
                    className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    忘记密码？
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('login');
                      setErrorText(null);
                      setInfoText(null);
                    }}
                    className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    返回登录
                  </button>
                )}
              </div>

              <form onSubmit={handleEmailSubmit} className="space-y-3" noValidate>
                {emailMode === 'register' && (
                  <div className="space-y-1">
                    <label
                      htmlFor="auth-display-name"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      昵称（选填）
                    </label>
                    <input
                      id="auth-display-name"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="例如：林知行"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300/80 dark:border-white/[0.14] bg-white dark:bg-white/[0.04] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    邮箱地址
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300/80 dark:border-white/[0.14] bg-white dark:bg-white/[0.04] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>

                {emailMode !== 'reset' && (
                  <div className="space-y-1">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      密码（至少 6 位）
                    </label>
                    <input
                      id="auth-password"
                      type="password"
                      autoComplete={emailMode === 'register' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="请输入密码"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300/80 dark:border-white/[0.14] bg-white dark:bg-white/[0.04] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-xl text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {submitting ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : emailMode === 'register' ? (
                    <UserPlus className="w-3.5 h-3.5" />
                  ) : (
                    <KeyRound className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {submitting
                      ? '正在提交...'
                      : emailMode === 'register'
                        ? '使用邮箱注册并开启云同步'
                        : emailMode === 'reset'
                          ? '发送密码重置邮件'
                          : '使用邮箱密码登录'}
                  </span>
                </button>
              </form>

              <div className="relative flex items-center py-1">
                <div className="flex-1 border-t border-slate-200 dark:border-white/[0.1]" />
                <span className="px-3 text-[11px] text-slate-400 dark:text-slate-500">
                  或其他方式
                </span>
                <div className="flex-1 border-t border-slate-200 dark:border-white/[0.1]" />
              </div>

              <button
                type="button"
                disabled={googleLoading}
                onClick={handleGoogleClick}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-300/80 dark:border-white/[0.14] bg-white dark:bg-white/[0.04] text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.09] transition-colors cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {googleLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{googleLoading ? '正在打开 Google 登录...' : '使用 Google 账号登录'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

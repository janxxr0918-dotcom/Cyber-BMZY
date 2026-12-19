import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  ExternalLink,
  Laptop,
  Check,
  Copy,
  X,
  WifiOff,
  RefreshCw,
  Sparkles,
  Package,
  Rocket,
  Loader2,
  AlertCircle,
  HardDriveDownload,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import type { PWAUpdateState } from '../hooks/usePWAUpdate';
import { useDesktopElectronUpdate } from '../hooks/useDesktopUpdate';
import {
  formatDesktopUpdateError,
  type GithubReleaseAssetItem,
  type ParsedGithubRelease,
  type ParsedGithubRepo,
} from '../utils/desktopReleaseHelpers';

const SAVED_REPO_STORAGE_KEY = 'luminatex_github_release_repo_v1';

interface ReleaseApiResponse {
  repo: ParsedGithubRepo;
  hasRelease: boolean;
  release: ParsedGithubRelease | null;
  message?: string;
}

interface PWAInstallButtonProps {
  onToast?: (msg: string) => void;
  pwaUpdate?: PWAUpdateState;
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ onToast, pwaUpdate }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const electronUpdate = useDesktopElectronUpdate();

  const [modalOpen, setModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'installer' | 'launcher'>('installer');
  const [repoInput, setRepoInput] = useState(() => {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem(SAVED_REPO_STORAGE_KEY) || '';
  });
  const [releaseLoading, setReleaseLoading] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [releaseData, setReleaseData] = useState<ReleaseApiResponse | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const isRunningAsDesktopApp = electronUpdate.isElectron || isInstalled;

  const fetchLatestRelease = async (repoQuery: string) => {
    const trimmed = repoQuery.trim();
    if (!trimmed) {
      setReleaseError('请先粘贴你的 GitHub 仓库地址（例如 用户名/仓库名）。');
      return;
    }
    setReleaseLoading(true);
    setReleaseError(null);
    try {
      const resp = await fetch(`/api/desktop/releases?repo=${encodeURIComponent(trimmed)}`);
      const data = await resp.json();
      if (!resp.ok) {
        setReleaseError(data?.error || '查询 GitHub Release 失败，请核对仓库地址。');
        setReleaseData(null);
        return;
      }
      setReleaseData(data as ReleaseApiResponse);
      try {
        window.localStorage.setItem(SAVED_REPO_STORAGE_KEY, data.repo?.slug || trimmed);
      } catch {
        // ignore storage quota errors
      }
    } catch {
      setReleaseError('无法连接发布查询服务，请稍后重试。');
    } finally {
      setReleaseLoading(false);
    }
  };

  useEffect(() => {
    if (modalOpen && repoInput.trim() && !releaseData && !releaseLoading) {
      void fetchLatestRelease(repoInput);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalOpen]);

  const handleManualCheckUpdate = async () => {
    if (electronUpdate.isElectron) {
      if (electronUpdate.updateStatus.status === 'downloaded') {
        await electronUpdate.installUpdate();
        return;
      }
      const res = await electronUpdate.checkForUpdates();
      if (res?.status === 'error') {
        onToast?.(formatDesktopUpdateError(res.message));
      } else if (res?.message) {
        onToast?.(res.message);
      }
      return;
    }

    if (!pwaUpdate) return;
    if (pwaUpdate.needRefresh) {
      await pwaUpdate.applyUpdate();
      return;
    }
    const result = await pwaUpdate.checkForUpdates();
    if (result === 'found') {
      onToast?.('发现新版本！点击右下角「立即更新」即可升级。');
    } else if (result === 'up-to-date') {
      onToast?.('当前客户端已是最新版本。');
    } else {
      onToast?.('已同步为最新线上版本。');
    }
  };

  const handleCopyTagCmd = async () => {
    const cmd = 'git tag v1.0.0 && git push origin v1.0.0';
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      onToast?.('已复制发版命令');
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore
    }
  };

  // Inside native Electron desktop app or installed standalone window: show Check Update button
  if (isRunningAsDesktopApp) {
    const updateReady =
      electronUpdate.updateStatus.status === 'downloaded' || Boolean(pwaUpdate?.needRefresh);
    const isChecking =
      electronUpdate.updateStatus.status === 'checking' ||
      electronUpdate.updateStatus.status === 'downloading' ||
      Boolean(pwaUpdate?.checking);

    return (
      <button
        type="button"
        data-testid="pwa-check-update-btn"
        disabled={isChecking}
        onClick={handleManualCheckUpdate}
        title={
          electronUpdate.appVersion
            ? `LuminaTeX 桌面版 v${electronUpdate.appVersion} · 点击检查更新`
            : '检查客户端是否有新版本更新'
        }
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
          updateReady
            ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
            : 'border-slate-300/75 dark:border-white/[0.12] bg-white/75 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-white/[0.11]'
        }`}
      >
        <RefreshCw
          className={`w-3.5 h-3.5 ${
            isChecking
              ? 'animate-spin text-[var(--accent)]'
              : updateReady
                ? 'text-emerald-500'
                : 'text-[var(--accent)]'
          }`}
        />
        <span className="hidden lg:inline">
          {updateReady
            ? '立即更新'
            : electronUpdate.updateStatus.status === 'downloading'
              ? `下载更新 ${electronUpdate.updateStatus.percent ?? 0}%`
              : isChecking
                ? '检查中...'
                : electronUpdate.appVersion
                  ? `v${electronUpdate.appVersion} 检查更新`
                  : '检查更新'}
        </span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        data-testid="pwa-install-btn"
        onClick={() => setModalOpen(true)}
        title="下载 Windows / macOS / Linux 桌面客户端（支持自动更新）"
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-300/75 dark:border-white/[0.12] bg-white/75 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-white/[0.11] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <HardDriveDownload className="w-3.5 h-3.5 text-[var(--accent)]" />
        <span className="hidden lg:inline">下载客户端</span>
      </button>

      {modalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-testid="pwa-install-guide-modal"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
            onClick={() => setModalOpen(false)}
          >
            <div
              data-testid="desktop-download-modal"
              className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#0d1425] border border-slate-200 dark:border-white/12 shadow-2xl overflow-hidden max-h-[88vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-white/10 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center text-white shadow-sm"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <Laptop className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      LuminaTeX 桌面客户端下载与自动更新中心
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      支持 Windows (.exe) · macOS (.dmg) · Linux (.AppImage) 原生客户端与免编译桌面启动器
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="关闭安装引导"
                  onClick={() => setModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Mode Tabs */}
              <div className="px-5 pt-3.5 shrink-0">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.06]">
                  <button
                    type="button"
                    data-testid="tab-desktop-installer"
                    onClick={() => setActiveTab('installer')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      activeTab === 'installer'
                        ? 'bg-white dark:bg-white/[0.14] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Package className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>原生安装包 (.exe / .dmg)</span>
                  </button>
                  <button
                    type="button"
                    data-testid="tab-instant-launcher"
                    onClick={() => setActiveTab('launcher')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      activeTab === 'launcher'
                        ? 'bg-white dark:bg-white/[0.14] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Rocket className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>立即下载桌面启动器</span>
                  </button>
                </div>
              </div>

              {/* Scrollable Body */}
              <div className="p-5 overflow-y-auto space-y-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {activeTab === 'installer' ? (
                  <>
                    <div className="space-y-2">
                      <label className="block text-[11.5px] font-medium text-slate-800 dark:text-slate-200">
                        输入你推送的 GitHub 仓库（自动拉取最新 .exe / .dmg / .AppImage 直链）：
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          data-testid="github-repo-input"
                          value={repoInput}
                          onChange={(e) => setRepoInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              void fetchLatestRelease(repoInput);
                            }
                          }}
                          placeholder="例如：你的用户名/LuminaTeX 或粘贴 GitHub 仓库网址"
                          className="flex-1 px-3 py-2 rounded-lg text-xs font-mono bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/12 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[var(--accent)]"
                        />
                        <button
                          type="button"
                          data-testid="fetch-releases-btn"
                          disabled={releaseLoading}
                          onClick={() => void fetchLatestRelease(repoInput)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white shadow-xs hover:opacity-95 disabled:opacity-50 cursor-pointer shrink-0"
                          style={{ backgroundColor: 'var(--accent)' }}
                        >
                          {releaseLoading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          <span>获取下载链接</span>
                        </button>
                      </div>
                    </div>

                    {releaseError && (
                      <div
                        data-testid="release-error-banner"
                        className="flex items-start gap-2 rounded-xl p-3 bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-200 text-[11.5px]"
                      >
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{releaseError}</span>
                      </div>
                    )}

                    {/* Found GitHub Release with direct installer links */}
                    {releaseData?.hasRelease && releaseData.release && (
                      <div
                        data-testid="release-assets-panel"
                        className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                              <span>最新版本：{releaseData.release.name}</span>
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono text-[10.5px]">
                                {releaseData.release.tagName}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              已内置 GitHub Releases 自动更新引擎，后续发版客户端自动提示升级
                            </p>
                          </div>
                          <a
                            href={releaseData.release.htmlUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline shrink-0"
                          >
                            <span>Release 页面</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>

                        {releaseData.release.assets.length > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {releaseData.release.assets.map((asset: GithubReleaseAssetItem) => (
                              <a
                                key={asset.name}
                                href={asset.downloadUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-white dark:bg-[#090f1d] border border-slate-200/90 dark:border-white/12 hover:border-[var(--accent)] transition-colors"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                    {asset.label}
                                  </div>
                                  <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                    {asset.name}
                                    {asset.sizeBytes > 0 ? ` · ${formatFileSize(asset.sizeBytes)}` : ''}
                                  </div>
                                </div>
                                <Download className="w-4 h-4 text-[var(--accent)] shrink-0" />
                              </a>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11.5px] text-slate-600 dark:text-slate-300">
                            该 Release 暂未附带 .exe / .dmg 安装包，请前往 GitHub Actions 等待构建完成。
                          </p>
                        )}
                      </div>
                    )}

                    {/* Repo valid but no Release built yet */}
                    {releaseData && !releaseData.hasRelease && (
                      <div
                        data-testid="release-empty-guide"
                        className="rounded-xl border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-white/[0.04] p-3.5 space-y-2.5"
                      >
                        <p className="text-xs font-medium text-slate-900 dark:text-white">
                          仓库 <span className="font-mono">{releaseData.repo.slug}</span> 尚未生成安装包
                        </p>
                        <p className="text-[11.5px] text-slate-600 dark:text-slate-300">
                          {releaseData.message}
                        </p>
                        <a
                          href={releaseData.repo.actionsWorkflowUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="open-github-actions-link"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white hover:opacity-95"
                          style={{ backgroundColor: 'var(--accent)' }}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>打开 GitHub Actions 一键构建 .exe / .dmg</span>
                        </a>
                      </div>
                    )}

                    {/* Clear 3-step native Electron build + auto-update architecture summary */}
                    <div className="rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] p-3.5 space-y-2">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        如何一键生成真正的 Windows .exe / macOS .dmg 客户端并自动更新？
                      </div>
                      <ol className="space-y-1.5 list-decimal list-inside text-[11.5px]">
                        <li>
                          在当前对话点击 <strong>GitHub 推送</strong>，把已内置的桌面客户端代码和自动化打包脚本推送到你的 GitHub 仓库。
                        </li>
                        <li>
                          推送到 GitHub 的 <strong>main</strong> 分支后，内置的 <strong>GitHub Actions (Build &amp; Release Desktop App)</strong> 会自动（也可在 Actions 页面手动点 <strong>Run workflow</strong>）云端编译出 Windows、macOS、Linux 三端安装包并发布到 <strong>Releases</strong>。
                        </li>
                        <li>
                          以后每次在这里改完代码并推送到 GitHub，云端会自动发布新版本，你电脑上已安装的 <strong>LuminaTeX 客户端</strong> 启动后会自动检测、后台静默下载并弹窗提示 <strong>「立即重启并安装更新」</strong>。
                        </li>
                      </ol>
                      <div className="flex items-center justify-between gap-2 pt-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#080d18] border border-slate-200/80 dark:border-white/10">
                        <code className="font-mono text-[11px] text-slate-700 dark:text-slate-200 truncate">
                          git tag v1.0.0 &amp;&amp; git push origin v1.0.0
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyTagCmd}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline shrink-0 cursor-pointer"
                        >
                          {copiedCmd ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedCmd ? '已复制' : '复制发版命令'}</span>
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  /* Tab 2: Instant Downloadable Standalone Desktop Launchers (Works immediately!) */
                  <div className="space-y-3.5">
                    <div className="rounded-xl p-3 bg-sky-500/10 border border-sky-500/20 text-sky-900 dark:text-sky-200 text-[11.5px]">
                      无需等待 GitHub 编译，现在直接点击下方对应系统即可下载启动器文件到桌面。双击即以<strong>无地址栏独立软件窗口</strong>打开 LuminaTeX，且每次打开自动同步最新云端版本！
                    </div>

                    <div className="grid grid-cols-1 gap-2.5">
                      <a
                        href="/api/desktop/launcher?platform=win"
                        download="LuminaTeX-Desktop-Windows.bat"
                        data-testid="download-launcher-win"
                        className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-50 dark:bg-white/[0.05] border border-slate-200/90 dark:border-white/12 hover:border-[var(--accent)] transition-colors"
                      >
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">
                            Windows 独立桌面启动器 (.bat)
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            自动调用系统自带 Edge / Chrome 独立应用窗口启动，放到桌面双击即用
                          </div>
                        </div>
                        <span
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-white shrink-0"
                          style={{ backgroundColor: 'var(--accent)' }}
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>立即下载</span>
                        </span>
                      </a>

                      <a
                        href="/api/desktop/launcher?platform=mac"
                        download="LuminaTeX-Desktop-macOS.command"
                        data-testid="download-launcher-mac"
                        className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-50 dark:bg-white/[0.05] border border-slate-200/90 dark:border-white/12 hover:border-[var(--accent)] transition-colors"
                      >
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">
                            macOS 独立桌面启动器 (.command)
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            下载后终端执行一次 chmod +x 即可双击以独立应用窗口运行
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-200 dark:bg-white/10 text-slate-800 dark:text-white shrink-0">
                          <Download className="w-3.5 h-3.5" />
                          <span>立即下载</span>
                        </span>
                      </a>

                      <a
                        href="/api/desktop/launcher?platform=linux"
                        download="LuminaTeX.desktop"
                        data-testid="download-launcher-linux"
                        className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-50 dark:bg-white/[0.05] border border-slate-200/90 dark:border-white/12 hover:border-[var(--accent)] transition-colors"
                      >
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">
                            Linux 桌面应用快捷方式 (.desktop)
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            放入 ~/.local/share/applications/ 即可出现在系统应用启动器中
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-200 dark:bg-white/10 text-slate-800 dark:text-white shrink-0">
                          <Download className="w-3.5 h-3.5" />
                          <span>立即下载</span>
                        </span>
                      </a>
                    </div>

                    {isInstallable && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await install();
                          if (ok) setModalOpen(false);
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-white/15 text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <Laptop className="w-3.5 h-3.5 text-[var(--accent)]" />
                        <span>或者通过当前浏览器直接安装快捷应用</span>
                      </button>
                    )}

                    {isIOS && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        iPhone / iPad 用户可在 Safari 点击底部「分享」→「添加到主屏幕」以独立全屏运行。
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};

interface PWAUpdateBannerProps {
  pwaUpdate: PWAUpdateState;
}

export const PWAUpdateBanner: React.FC<PWAUpdateBannerProps> = ({ pwaUpdate }) => {
  const electronUpdate = useDesktopElectronUpdate();

  // Priority 1: Native Electron Desktop App Auto-Updater Banner
  if (
    electronUpdate.isElectron &&
    !electronUpdate.dismissed &&
    (electronUpdate.updateStatus.status === 'downloading' ||
      electronUpdate.updateStatus.status === 'downloaded' ||
      electronUpdate.updateStatus.status === 'available')
  ) {
    const isDownloaded = electronUpdate.updateStatus.status === 'downloaded';
    const pct = electronUpdate.updateStatus.percent ?? 0;

    return (
      <div
        data-testid="desktop-electron-update-banner"
        role="alert"
        aria-live="polite"
        className="no-print fixed bottom-5 right-5 z-50 w-[min(370px,calc(100vw-32px))] rounded-2xl bg-white/95 dark:bg-[#0d1425]/95 backdrop-blur-xl border border-slate-200/90 dark:border-white/15 shadow-2xl p-4"
      >
        <div className="flex items-start gap-3">
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0 mt-0.5"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
              {isDownloaded
                ? `LuminaTeX ${electronUpdate.updateStatus.version ? `v${electronUpdate.updateStatus.version} ` : ''}更新已就绪`
                : '正在自动下载桌面版更新'}
            </h4>
            <p className="mt-1 text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300">
              {electronUpdate.updateStatus.message ||
                '新版本已从 GitHub Releases 下载完成，点击立即重启完成安装。'}
            </p>
            {!isDownloaded && (
              <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${Math.max(8, pct)}%`, backgroundColor: 'var(--accent)' }}
                />
              </div>
            )}
            <div className="mt-3 flex items-center gap-2">
              {isDownloaded && (
                <button
                  type="button"
                  data-testid="electron-install-update-btn"
                  onClick={() => void electronUpdate.installUpdate()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white shadow-xs hover:opacity-95 cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>立即重启并安装</span>
                </button>
              )}
              <button
                type="button"
                onClick={electronUpdate.dismissUpdate}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
              >
                稍后处理
              </button>
            </div>
          </div>
          <button
            type="button"
            aria-label="关闭更新提示"
            onClick={electronUpdate.dismissUpdate}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  // Priority 2: Web / Standalone Launcher Service Worker Update Banner
  if (!pwaUpdate.needRefresh) return null;

  return (
    <div
      data-testid="pwa-update-banner"
      role="alert"
      aria-live="polite"
      className="no-print fixed bottom-5 right-5 z-50 w-[min(360px,calc(100vw-32px))] rounded-2xl bg-white/95 dark:bg-[#0d1425]/95 backdrop-blur-xl border border-slate-200/90 dark:border-white/15 shadow-2xl p-4"
    >
      <div className="flex items-start gap-3">
        <div
          className="w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0 mt-0.5"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          <Sparkles className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
            发现 LuminaTeX 新版本
          </h4>
          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300">
            最新版本已在后台准备就绪，点击即可无缝升级（本地草稿与云端文档均会自动保留）。
          </p>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              data-testid="pwa-apply-update-btn"
              onClick={() => void pwaUpdate.applyUpdate()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white shadow-xs hover:opacity-95 transition-opacity cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>立即更新</span>
            </button>
            <button
              type="button"
              onClick={pwaUpdate.dismissUpdate}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
            >
              稍后提醒
            </button>
          </div>
        </div>
        <button
          type="button"
          aria-label="关闭更新提示"
          onClick={pwaUpdate.dismissUpdate}
          className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      data-testid="pwa-offline-indicator"
      className="no-print fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600/95 backdrop-blur-md px-3.5 py-2 text-xs font-medium text-white shadow-lg border border-amber-400/30"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>当前处于离线模式 — 本地编辑与实时排版预览仍可正常使用</span>
    </div>
  );
};

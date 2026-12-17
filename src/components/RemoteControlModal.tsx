import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  X,
  Smartphone,
  Copy,
  Check,
  RefreshCw,
  ExternalLink,
  Wifi,
  WifiOff,
  Activity,
  MonitorSmartphone,
} from 'lucide-react';
import type { ConnectedPhoneInfo, RemoteCommandLog } from '../hooks/useRemoteControl';
import { buildRemotePairingUrl } from '../utils/preambleManager';
import { MobileRemoteView } from './MobileRemoteView';

interface RemoteControlModalProps {
  open: boolean;
  onClose: () => void;
  pairingCode: string;
  onRegenerateCode: () => void;
  wsStatus: 'connecting' | 'connected' | 'disconnected';
  phones: ConnectedPhoneInfo[];
  commandLogs: RemoteCommandLog[];
}

export function RemoteControlModal({
  open,
  onClose,
  pairingCode,
  onRegenerateCode,
  wsStatus,
  phones,
  commandLogs,
}: RemoteControlModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [showEmbeddedDeck, setShowEmbeddedDeck] = useState(false);

  const pairingUrl =
    typeof window !== 'undefined' ? buildRemotePairingUrl(window.location.origin, pairingCode) : '';

  useEffect(() => {
    if (!open || !pairingUrl) return;
    let active = true;
    QRCode.toDataURL(pairingUrl, {
      width: 220,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, pairingUrl]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(pairingUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="手机-电脑远程操控中心"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${
          showEmbeddedDeck ? 'max-w-5xl' : 'max-w-3xl'
        } max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#0b101d] border border-slate-200/90 dark:border-white/[0.12] shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100 transition-all`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200/80 dark:border-white/[0.08] shrink-0">
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-950 dark:text-white">
                手机-电脑远程操控中心 (Remote Deck)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                扫码即可将手机变身 LaTeX 快捷键盘、论文演讲翻页器与拍照传公式终端
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭手机远程操控中心"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div
          className={`flex-1 overflow-y-auto p-5 grid grid-cols-1 ${
            showEmbeddedDeck ? 'lg:grid-cols-[1.15fr_0.85fr]' : 'md:grid-cols-[260px_1fr]'
          } gap-5`}
        >
          {/* Left / Main Pairing Column */}
          <div className={`grid grid-cols-1 ${showEmbeddedDeck ? 'sm:grid-cols-[230px_1fr]' : 'contents'} gap-5`}>
            {/* QR Code Card */}
            <div className="flex flex-col items-center justify-between rounded-xl border border-slate-200/85 dark:border-white/[0.09] bg-slate-50/70 dark:bg-white/[0.025] p-4 text-center">
              <div className="w-full flex items-center justify-between text-xs mb-3">
                <span className="font-medium text-slate-700 dark:text-slate-300">手机扫码配对</span>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                    wsStatus === 'connected'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {wsStatus === 'connected' ? (
                    <>
                      <Wifi className="w-3 h-3" />
                      <span>通道就绪</span>
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-3 h-3" />
                      <span>重连中</span>
                    </>
                  )}
                </span>
              </div>

              <div className="p-2.5 rounded-xl bg-white shadow-xs border border-slate-200/80">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="手机远程配对二维码"
                    data-testid="remote-qr-image"
                    className="w-44 h-44 block"
                  />
                ) : (
                  <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-400">
                    生成二维码中...
                  </div>
                )}
              </div>

              <div className="mt-3 w-full space-y-2">
                <div className="flex items-center justify-center gap-2">
                  <span className="text-xs text-slate-500 dark:text-slate-400">配对码</span>
                  <code
                    data-testid="remote-pairing-code"
                    className="px-2.5 py-0.5 rounded-md bg-slate-200/80 dark:bg-white/[0.09] font-mono text-sm font-bold tracking-widest text-slate-900 dark:text-white"
                  >
                    {pairingCode}
                  </code>
                  <button
                    type="button"
                    onClick={onRegenerateCode}
                    title="刷新配对码"
                    aria-label="刷新配对码"
                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-white/[0.1] text-slate-500 dark:text-slate-300 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-200/80 dark:bg-white/[0.08] hover:opacity-90 cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span>已复制链接</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>复制链接</span>
                      </>
                    )}
                  </button>
                  <a
                    href={pairingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="remote-open-tab-link"
                    title="在新标签页打开手机遥控端"
                    className="inline-flex items-center justify-center p-1.5 rounded-lg text-white hover:opacity-90 cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>

            {/* Connected Devices & Live Command Activity */}
            <div className="flex flex-col gap-4 min-w-0">
              <div className="rounded-xl border border-slate-200/85 dark:border-white/[0.09] bg-slate-50/50 dark:bg-white/[0.02] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                    已连接移动终端 ({phones.length})
                  </h3>
                  <button
                    type="button"
                    data-testid="toggle-embedded-remote-btn"
                    onClick={() => setShowEmbeddedDeck((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-[var(--accent)] bg-[var(--accent-soft)] hover:opacity-90 cursor-pointer"
                  >
                    <MonitorSmartphone className="w-3.5 h-3.5" />
                    <span>{showEmbeddedDeck ? '收起本机遥控面板' : '本机立即体验遥控'}</span>
                  </button>
                </div>

                {phones.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    使用手机浏览器扫描左侧二维码，或点击右上角「本机立即体验遥控」即可通过实时 WebSocket 通道双向配对。
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {phones.map((phone) => (
                      <div
                        key={phone.id}
                        className="flex items-center justify-between px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                          <span className="font-medium text-slate-900 dark:text-white truncate">
                            {phone.deviceName}
                          </span>
                        </div>
                        <span className="text-[11px] text-emerald-700 dark:text-emerald-300 shrink-0">
                          实时在线
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Capability Highlights */}
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl border border-slate-200/75 dark:border-white/[0.08] p-3">
                  <div className="font-semibold text-slate-900 dark:text-white">LaTeX Stream Deck</div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    16 键公式快键，手机轻点即输入矩阵、偏导与方程组至电脑光标处。
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/75 dark:border-white/[0.08] p-3">
                  <div className="font-semibold text-slate-900 dark:text-white">拍照 / 手写传公式</div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    手机拍草稿纸或指绘公式，AI 识图后直接飞入电脑论文正文。
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/75 dark:border-white/[0.08] p-3">
                  <div className="font-semibold text-slate-900 dark:text-white">演讲翻页与激光脉冲</div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    同步论文大纲与 Beamer 幻灯片，远程切节、触控板滚动与高亮定位。
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/75 dark:border-white/[0.08] p-3">
                  <div className="font-semibold text-slate-900 dark:text-white">实时编排遥控</div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    一键触发重新编译、导出 PDF、专注模式、缩放与纸张色调切换。
                  </p>
                </div>
              </div>

              {/* Recent Remote Command Log */}
              <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] p-3.5 flex-1 min-h-[110px]">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
                  <Activity className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>实时远程指令记录</span>
                </div>
                {commandLogs.length === 0 ? (
                  <p className="text-xs text-slate-400">等待手机端发送操控指令...</p>
                ) : (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {commandLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between gap-2 text-[11px] py-1 px-2 rounded bg-slate-100/70 dark:bg-white/[0.04]"
                      >
                        <span className="truncate text-slate-700 dark:text-slate-200">
                          <strong className="font-medium">{log.fromDeviceName}</strong> · {log.label}
                        </span>
                        <span className="font-mono text-slate-400 shrink-0">
                          {new Date(log.timestamp).toLocaleTimeString('zh-CN', {
                            hour12: false,
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Optional Embedded Live Phone Remote Preview (uses real /ws/remote WebSocket!) */}
          {showEmbeddedDeck && (
            <div className="h-[540px] min-h-[460px]">
              <MobileRemoteView
                initialCode={pairingCode}
                embedded
                deviceName="本机内嵌遥控器"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

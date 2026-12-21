import React, { useCallback, useEffect, useRef, useState } from 'react';
import katex from 'katex';
import {
  RefreshCw,
  Download,
  Link2,
  Unlink2,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Grid,
  Sliders,
  Presentation,
  Camera,
  PenTool,
  Trash2,
  Send,
  Sparkles,
  Loader2,
  Wifi,
  WifiOff,
  CheckCircle2,
  AlertCircle,
  Mic,
  MicOff,
  Wand2,
} from 'lucide-react';
import { REMOTE_STREAM_DECK_TILES } from '../data/mathMacros';
import { usePhoneRemoteControl } from '../hooks/useRemoteControl';
import { sanitizePairingCode } from '../utils/preambleManager';
import {
  convertSpeechToLatex,
  convertSpeechToProseLatex,
} from '../utils/speechLatexEngine';
import { useSpeechRecognition, type SpeechLang } from '../hooks/useSpeechRecognition';

type RemoteTab = 'deck' | 'slides' | 'macros' | 'snap';
type SnapSubMode = 'camera' | 'voice';

interface MobileRemoteViewProps {
  initialCode: string;
  embedded?: boolean;
  deviceName?: string;
}

function renderMiniKatex(tex: string): string {
  try {
    return katex.renderToString(tex, {
      displayMode: false,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
    });
  } catch {
    return tex;
  }
}

export function MobileRemoteView({
  initialCode,
  embedded = false,
  deviceName,
}: MobileRemoteViewProps) {
  const [code, setCode] = useState(() => sanitizePairingCode(initialCode));
  const [codeDraft, setCodeDraft] = useState(() => sanitizePairingCode(initialCode));
  const [activeTab, setActiveTab] = useState<RemoteTab>('deck');

  const resolvedDeviceName =
    deviceName ||
    (typeof navigator !== 'undefined' && /iPhone|iPad|Android/i.test(navigator.userAgent)
      ? /iPhone|iPad/i.test(navigator.userAgent)
        ? 'iPhone / iPad 遥控器'
        : 'Android 手机遥控器'
      : '移动端遥控器');

  const { wsStatus, desktopConnected, snapshot, lastAck, sendCommand } = usePhoneRemoteControl({
    code,
    deviceName: resolvedDeviceName,
  });

  // Touch trackpad state
  const lastTouchYRef = useRef<number | null>(null);
  const trackpadAccumRef = useRef(0);

  // Snap / Finger-draw OCR state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const isDrawingRef = useRef(false);
  const strokesRef = useRef<{ x: number; y: number }[][]>([]);
  const [strokeCount, setStrokeCount] = useState(0);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoMimeType, setPhotoMimeType] = useState('image/jpeg');
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrLatex, setOcrLatex] = useState('');
  const [ocrPackages, setOcrPackages] = useState<string[]>(['amsmath']);

  // Wireless Phone Mic -> Desktop LaTeX Push state
  const [snapSubMode, setSnapSubMode] = useState<SnapSubMode>('camera');
  const [mobileVoiceKind, setMobileVoiceKind] = useState<'math' | 'prose'>('math');
  const [mobileVoiceLang, setMobileVoiceLang] = useState<SpeechLang>('zh-CN');
  const [mobileVoiceOutput, setMobileVoiceOutput] = useState('');
  const [mobileVoicePackages, setMobileVoicePackages] = useState<string[]>(['amsmath']);
  const [mobileVoiceAiLoading, setMobileVoiceAiLoading] = useState(false);
  const [mobileVoiceAiError, setMobileVoiceAiError] = useState<string | null>(null);

  const mobileVoiceSpeech = useSpeechRecognition({
    lang: mobileVoiceLang,
    continuous: true,
  });

  useEffect(() => {
    const t = mobileVoiceSpeech.transcript;
    if (!t.trim()) {
      setMobileVoiceOutput('');
      setMobileVoicePackages(['amsmath']);
      return;
    }
    if (mobileVoiceKind === 'math') {
      const res = convertSpeechToLatex(t);
      setMobileVoiceOutput(res.latex);
      setMobileVoicePackages(res.requiredPackages.length > 0 ? res.requiredPackages : ['amsmath']);
    } else {
      setMobileVoiceOutput(convertSpeechToProseLatex(t));
      setMobileVoicePackages([]);
    }
    setMobileVoiceAiError(null);
  }, [mobileVoiceSpeech.transcript, mobileVoiceKind]);

  useEffect(() => {
    if (activeTab !== 'snap' || snapSubMode !== 'voice') {
      mobileVoiceSpeech.stop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, snapSubMode]);

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const stroke of strokesRef.current) {
      if (stroke.length === 0) continue;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      if (stroke.length === 1) {
        ctx.lineTo(stroke[0].x + 0.1, stroke[0].y + 0.1);
      } else {
        for (let i = 1; i < stroke.length; i++) {
          ctx.lineTo(stroke[i].x, stroke[i].y);
        }
      }
      ctx.stroke();
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'snap' && snapSubMode === 'camera' && !photoDataUrl) {
      redrawCanvas();
    }
  }, [activeTab, snapSubMode, photoDataUrl, redrawCanvas]);

  const vibrateLight = () => {
    try {
      navigator.vibrate?.(12);
    } catch {
      // Ignore browsers without vibration API
    }
  };

  const triggerCommand: typeof sendCommand = (payload) => {
    vibrateLight();
    return sendCommand(payload);
  };

  const handleTrackpadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    lastTouchYRef.current = e.clientY;
    trackpadAccumRef.current = 0;
  };

  const handleTrackpadPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lastTouchYRef.current === null) return;
    const dy = lastTouchYRef.current - e.clientY;
    lastTouchYRef.current = e.clientY;
    trackpadAccumRef.current += dy * 2.2;
    if (Math.abs(trackpadAccumRef.current) >= 48) {
      const delta = Math.round(trackpadAccumRef.current);
      trackpadAccumRef.current = 0;
      sendCommand({ command: 'scroll_delta', scrollDelta: delta, label: '触控板滚动' });
    }
  };

  const handleTrackpadPointerUp = () => {
    lastTouchYRef.current = null;
    trackpadAccumRef.current = 0;
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const pt = {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
    strokesRef.current = [...strokesRef.current, [pt]];
    setStrokeCount(strokesRef.current.length);
    redrawCanvas();
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const pt = {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
    strokesRef.current[strokesRef.current.length - 1]?.push(pt);
    redrawCanvas();
  };

  const handlePhotoSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['image/png', 'image/jpeg', 'image/webp'];
    const mime = allowed.includes(file.type) ? file.type : 'image/jpeg';
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoDataUrl(reader.result);
        setPhotoMimeType(mime);
        setOcrError(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRecognizeSnap = async () => {
    let dataUrl = photoDataUrl;
    let mimeType = photoMimeType;
    if (!dataUrl) {
      if (strokesRef.current.length === 0) {
        setOcrError('请先手写公式或拍摄/上传公式照片。');
        return;
      }
      const canvas = canvasRef.current;
      if (!canvas) return;
      dataUrl = canvas.toDataURL('image/png');
      mimeType = 'image/png';
    }

    setOcrLoading(true);
    setOcrError(null);
    try {
      const resp = await fetch('/api/latex/ocr-math', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: dataUrl, mimeType }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setOcrError(data?.error || '识别失败，请重试。');
        return;
      }
      setOcrLatex(data.latex || '');
      setOcrPackages(Array.isArray(data.requiredPackages) ? data.requiredPackages : ['amsmath']);
    } catch {
      setOcrError('无法连接公式识别服务。');
    } finally {
      setOcrLoading(false);
    }
  };

  const handlePushOcrToDesktop = () => {
    const clean = ocrLatex.trim();
    if (!clean) return;
    triggerCommand({
      command: 'insert_latex',
      latex: `\\begin{equation}\n  ${clean}\n\\end{equation}`,
      requiredPackages: ocrPackages,
      label: '推送手机识别公式',
    });
  };

  const handleRefineMobileVoice = async () => {
    const clean = mobileVoiceSpeech.transcript.trim();
    if (!clean) return;
    setMobileVoiceAiLoading(true);
    setMobileVoiceAiError(null);
    try {
      const resp = await fetch('/api/latex/speech-to-latex', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: clean, mode: mobileVoiceKind }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setMobileVoiceAiError(data?.error || 'AI 精修暂不可用，可直接推送本地转写结果');
        return;
      }
      if (typeof data.latex === 'string' && data.latex.trim()) {
        setMobileVoiceOutput(data.latex.trim());
        setMobileVoicePackages(Array.isArray(data.requiredPackages) ? data.requiredPackages : ['amsmath']);
      }
    } catch {
      setMobileVoiceAiError('无法连接 AI 语义精修服务');
    } finally {
      setMobileVoiceAiLoading(false);
    }
  };

  const handlePushMobileVoiceToDesktop = () => {
    const clean = mobileVoiceOutput.trim();
    if (!clean) return;
    mobileVoiceSpeech.stop();
    if (mobileVoiceKind === 'math') {
      triggerCommand({
        command: 'insert_latex',
        latex: `\\begin{equation}\n  ${clean}\n\\end{equation}`,
        requiredPackages: mobileVoicePackages,
        label: '手机无线语音推送公式',
      });
    } else {
      triggerCommand({
        command: 'insert_text',
        text: clean,
        label: '手机无线语音推送正文',
      });
    }
  };

  return (
    <div
      data-testid="mobile-remote-view"
      className={`${
        embedded
          ? 'h-full rounded-xl border border-slate-200/80 dark:border-white/[0.12]'
          : 'min-h-screen w-screen'
      } flex flex-col bg-[#060913] text-slate-100 overflow-hidden select-none`}
    >
      {/* Top Status Header */}
      <header className="px-4 py-3 border-b border-white/[0.08] bg-[#0b1121]/90 backdrop-blur-md flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold tracking-tight text-white">Cyver-BMZY Remote</span>
            <span
              data-testid="remote-connection-badge"
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${
                wsStatus === 'connected' && desktopConnected
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
              }`}
            >
              {wsStatus === 'connected' && desktopConnected ? (
                <>
                  <Wifi className="w-3 h-3" />
                  <span>已配对电脑</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3 h-3" />
                  <span>{wsStatus === 'connected' ? '等待电脑端在线' : '正在连接...'}</span>
                </>
              )}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 truncate mt-0.5">{snapshot.docTitle}</p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const cleaned = sanitizePairingCode(codeDraft);
            if (cleaned.length >= 4) setCode(cleaned);
          }}
          className="flex items-center gap-1 shrink-0"
        >
          <input
            type="text"
            value={codeDraft}
            onChange={(e) => setCodeDraft(e.target.value.toUpperCase())}
            maxLength={12}
            aria-label="配对码"
            className="w-20 px-2 py-1 rounded-md bg-white/[0.06] border border-white/[0.12] text-center font-mono text-xs tracking-wider text-white focus:outline-none focus:border-blue-400"
          />
          {codeDraft !== code && (
            <button
              type="submit"
              className="px-2 py-1 rounded-md text-xs font-medium bg-blue-600 text-white cursor-pointer"
            >
              连接
            </button>
          )}
        </form>
      </header>

      {/* Live Command Ack Feedback Banner */}
      {lastAck && (
        <div
          data-testid="remote-last-ack"
          className={`px-4 py-1.5 text-[11px] flex items-center gap-1.5 border-b border-white/[0.06] shrink-0 ${
            lastAck.ok
              ? 'bg-emerald-500/10 text-emerald-300'
              : 'bg-amber-500/10 text-amber-300'
          }`}
        >
          {lastAck.ok ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="truncate">{lastAck.message}</span>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* TAB 1: Main Control Deck */}
        {activeTab === 'deck' && (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="remote-btn-compile"
                onClick={() => triggerCommand({ command: 'compile', label: '重新编译' })}
                className="flex flex-col items-center justify-center gap-2 py-4 px-3 rounded-xl bg-blue-600/20 border border-blue-400/35 active:scale-95 transition-transform cursor-pointer"
              >
                <RefreshCw className="w-5 h-5 text-blue-300" />
                <span className="text-xs font-semibold text-white">重新编译</span>
              </button>

              <button
                type="button"
                data-testid="remote-btn-export"
                onClick={() => triggerCommand({ command: 'export_pdf', label: '导出 PDF' })}
                className="flex flex-col items-center justify-center gap-2 py-4 px-3 rounded-xl bg-white/[0.05] border border-white/[0.1] active:scale-95 transition-transform cursor-pointer"
              >
                <Download className="w-5 h-5 text-sky-300" />
                <span className="text-xs font-semibold text-white">导出 PDF</span>
              </button>

              <button
                type="button"
                data-testid="remote-btn-sync"
                onClick={() => triggerCommand({ command: 'toggle_sync', label: '切换双栏同步' })}
                className={`flex flex-col items-center justify-center gap-2 py-3.5 px-3 rounded-xl border active:scale-95 transition-all cursor-pointer ${
                  snapshot.scrollSyncEnabled
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    : 'bg-white/[0.04] border-white/[0.09] text-slate-300'
                }`}
              >
                {snapshot.scrollSyncEnabled ? (
                  <Link2 className="w-5 h-5" />
                ) : (
                  <Unlink2 className="w-5 h-5" />
                )}
                <span className="text-xs font-medium">
                  双栏同步：{snapshot.scrollSyncEnabled ? '已开启' : '已暂停'}
                </span>
              </button>

              <button
                type="button"
                data-testid="remote-btn-zen"
                onClick={() => triggerCommand({ command: 'toggle_zen', label: '切换专注模式' })}
                className={`flex flex-col items-center justify-center gap-2 py-3.5 px-3 rounded-xl border active:scale-95 transition-all cursor-pointer ${
                  snapshot.zenMode
                    ? 'bg-violet-500/20 border-violet-400/40 text-violet-200'
                    : 'bg-white/[0.04] border-white/[0.09] text-slate-300'
                }`}
              >
                {snapshot.zenMode ? (
                  <Minimize2 className="w-5 h-5" />
                ) : (
                  <Maximize2 className="w-5 h-5" />
                )}
                <span className="text-xs font-medium">
                  专注模式：{snapshot.zenMode ? '开启中' : '关闭'}
                </span>
              </button>
            </div>

            {/* Paper Tone & Zoom Row */}
            <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400">纸张色调</span>
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-black/40">
                  {(
                    [
                      { id: 'crisp', label: '素白' },
                      { id: 'ivory', label: '宣纸' },
                      { id: 'night', label: '夜读' },
                    ] as const
                  ).map((tone) => (
                    <button
                      key={tone.id}
                      type="button"
                      onClick={() =>
                        triggerCommand({
                          command: 'set_paper',
                          paperStyle: tone.id,
                          label: `纸张切换为${tone.label}`,
                        })
                      }
                      className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                        snapshot.paperStyle === tone.id
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tone.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                <span className="text-xs text-slate-400">预览缩放</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="缩小"
                    onClick={() => triggerCommand({ command: 'zoom', zoomDelta: -10, label: '缩小预览' })}
                    className="p-2 rounded-lg bg-white/[0.06] active:scale-95 cursor-pointer"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <span className="w-12 text-center font-mono text-xs text-white tabular-nums">
                    {snapshot.zoom}%
                  </span>
                  <button
                    type="button"
                    aria-label="放大"
                    onClick={() => triggerCommand({ command: 'zoom', zoomDelta: 10, label: '放大预览' })}
                    className="p-2 rounded-lg bg-white/[0.06] active:scale-95 cursor-pointer"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Touch Trackpad for Remote Preview Scrolling */}
            <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">远程预览触控板</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      triggerCommand({ command: 'scroll_delta', scrollDelta: -260, label: '向上翻页' })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/[0.07] text-xs cursor-pointer active:scale-95"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>上滑</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerCommand({ command: 'scroll_delta', scrollDelta: 260, label: '向下翻页' })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/[0.07] text-xs cursor-pointer active:scale-95"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>下滑</span>
                  </button>
                </div>
              </div>
              <div
                onPointerDown={handleTrackpadPointerDown}
                onPointerMove={handleTrackpadPointerMove}
                onPointerUp={handleTrackpadPointerUp}
                onPointerCancel={handleTrackpadPointerUp}
                className="h-24 rounded-lg border border-dashed border-white/[0.15] bg-black/30 flex flex-col items-center justify-center text-xs text-slate-400 touch-none cursor-grab active:cursor-grabbing"
              >
                <span>上下滑动此处即可遥控电脑端同步翻页</span>
              </div>
            </div>
          </>
        )}

        {/* TAB 2: Presentation & Outline Navigator */}
        {activeTab === 'slides' && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="remote-btn-prev-section"
                onClick={() => triggerCommand({ command: 'prev_section', label: '上一章节 / 幻灯片' })}
                className="flex items-center justify-center gap-2 py-4 rounded-xl bg-white/[0.06] border border-white/[0.1] text-sm font-semibold active:scale-95 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
                <span>上一节</span>
              </button>
              <button
                type="button"
                data-testid="remote-btn-next-section"
                onClick={() => triggerCommand({ command: 'next_section', label: '下一章节 / 幻灯片' })}
                className="flex items-center justify-center gap-2 py-4 rounded-xl bg-blue-600/25 border border-blue-400/40 text-sm font-semibold active:scale-95 cursor-pointer"
              >
                <span>下一节</span>
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              data-testid="remote-btn-laser"
              onClick={() => triggerCommand({ command: 'laser_ping', label: '激光高亮提示' })}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs font-semibold text-rose-200 active:scale-95 cursor-pointer"
            >
              <Crosshair className="w-4 h-4" />
              <span>演讲激光定位脉冲（高亮电脑端当前行）</span>
            </button>

            <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-white/[0.07] text-xs font-medium text-slate-300">
                同步文档大纲（点击即跳转）
              </div>
              {snapshot.outline.length === 0 ? (
                <div className="p-4 text-xs text-slate-400 text-center">
                  当前文档暂无章节标题
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06] max-h-64 overflow-y-auto">
                  {snapshot.outline.map((sec, i) => (
                    <button
                      key={`${sec.line}-${i}`}
                      type="button"
                      onClick={() =>
                        triggerCommand({
                          command: 'jump_section',
                          line: sec.line,
                          label: `跳转至 ${sec.title}`,
                        })
                      }
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.06] active:bg-blue-500/20 cursor-pointer"
                    >
                      <span
                        className="text-xs text-slate-200 truncate"
                        style={{ paddingLeft: `${Math.max(0, sec.level - 1) * 12}px` }}
                      >
                        {sec.numberLabel ? `${sec.numberLabel} ` : ''}
                        {sec.title}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">
                        L{sec.line}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: LaTeX Stream Deck Macro Pad */}
        {activeTab === 'macros' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-400">
              点击任意公式按键，立即通过 WebSocket 推送至电脑端 LaTeX 光标处并自动补全缺失宏包：
            </p>
            <div className="grid grid-cols-4 gap-2">
              {REMOTE_STREAM_DECK_TILES.map((tile) => (
                <button
                  key={tile.id}
                  type="button"
                  data-testid={`remote-macro-${tile.id}`}
                  onClick={() =>
                    triggerCommand({
                      command: 'insert_latex',
                      latex: tile.insertLatex,
                      requiredPackages: tile.requiredPackages,
                      label: `插入 ${tile.label}`,
                    })
                  }
                  className="flex flex-col items-center justify-between gap-1.5 p-2.5 rounded-xl bg-white/[0.05] border border-white/[0.09] hover:border-blue-400/50 active:scale-95 active:bg-blue-500/20 transition-all min-h-[76px] cursor-pointer"
                >
                  <div
                    className="text-sm text-white flex-1 flex items-center justify-center overflow-hidden max-w-full"
                    dangerouslySetInnerHTML={{ __html: renderMiniKatex(tile.previewLatex) }}
                  />
                  <span className="text-[10px] text-slate-400 truncate max-w-full">
                    {tile.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: Snap / Finger-Draw OCR & Wireless Phone Mic -> Push to Desktop */}
        {activeTab === 'snap' && (
          <div className="space-y-3">
            {/* Sub-Mode Switcher: Camera/Handwriting vs Wireless Voice Mic */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/[0.05] border border-white/[0.08]">
              <button
                type="button"
                data-testid="mobile-camera-mode-btn"
                onClick={() => setSnapSubMode('camera')}
                className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  snapSubMode === 'camera'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>拍照 / 手写</span>
              </button>
              <button
                type="button"
                data-testid="mobile-voice-mode-btn"
                onClick={() => setSnapSubMode('voice')}
                className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  snapSubMode === 'voice'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                <span>无线语音直传</span>
              </button>
            </div>

            {snapSubMode === 'camera' ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-300">
                    拍照或手写公式，识别后一键传入电脑
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        strokesRef.current = [];
                        setStrokeCount(0);
                        setPhotoDataUrl(null);
                        setOcrError(null);
                        redrawCanvas();
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/[0.07] text-xs text-slate-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>清空</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 text-xs font-medium text-white cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>拍照 / 相册</span>
                    </button>
                    <input
                      ref={cameraInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      capture="environment"
                      className="hidden"
                      onChange={handlePhotoSelected}
                    />
                  </div>
                </div>

                {photoDataUrl ? (
                  <div className="h-40 rounded-xl bg-white p-2 flex items-center justify-center overflow-hidden">
                    <img
                      src={photoDataUrl}
                      alt="已拍摄公式"
                      className="max-w-full max-h-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="relative rounded-xl overflow-hidden bg-white">
                    <canvas
                      ref={canvasRef}
                      width={520}
                      height={240}
                      onPointerDown={handleCanvasPointerDown}
                      onPointerMove={handleCanvasPointerMove}
                      onPointerUp={() => {
                        isDrawingRef.current = false;
                      }}
                      onPointerCancel={() => {
                        isDrawingRef.current = false;
                      }}
                      className="w-full h-40 touch-none block cursor-crosshair"
                    />
                    {strokeCount === 0 && (
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400 text-xs gap-1">
                        <PenTool className="w-4 h-4" />
                        <span>手指直接书写公式，或点击右上角拍照</span>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleRecognizeSnap}
                  disabled={ocrLoading}
                  className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer"
                >
                  {ocrLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>{ocrLoading ? 'AI 正在识别公式...' : '识别为 LaTeX'}</span>
                </button>

                {ocrError && (
                  <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
                    {ocrError}
                  </div>
                )}

                {ocrLatex && (
                  <div className="rounded-xl bg-white/[0.05] border border-white/[0.1] p-3 space-y-2.5">
                    <div
                      className="p-2.5 rounded-lg bg-black/40 text-center overflow-x-auto"
                      dangerouslySetInnerHTML={{ __html: renderMiniKatex(ocrLatex) }}
                    />
                    <input
                      type="text"
                      value={ocrLatex}
                      onChange={(e) => setOcrLatex(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-md bg-black/50 border border-white/[0.12] font-mono text-xs text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={handlePushOcrToDesktop}
                      className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>推送至电脑光标处</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              /* Wireless Phone Microphone -> Real-Time LaTeX Push */
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => setMobileVoiceKind('math')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        mobileVoiceKind === 'math'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      说公式
                    </button>
                    <button
                      type="button"
                      onClick={() => setMobileVoiceKind('prose')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        mobileVoiceKind === 'prose'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      说正文
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        mobileVoiceSpeech.stop();
                        setMobileVoiceLang((l) => (l === 'zh-CN' ? 'en-US' : 'zh-CN'));
                      }}
                      className="px-2 py-1 rounded bg-white/[0.07] text-[11px] font-mono text-slate-300 cursor-pointer"
                    >
                      {mobileVoiceLang === 'zh-CN' ? '中文' : 'EN'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        mobileVoiceSpeech.reset();
                        setMobileVoiceOutput('');
                        setMobileVoiceAiError(null);
                      }}
                      className="px-2 py-1 rounded bg-white/[0.07] text-[11px] text-slate-300 cursor-pointer"
                    >
                      清空
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="mobile-voice-mic-btn"
                  onClick={mobileVoiceSpeech.toggle}
                  className={`w-full flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-semibold text-white transition-all cursor-pointer ${
                    mobileVoiceSpeech.listening
                      ? 'bg-rose-600 hover:bg-rose-500 ring-4 ring-rose-500/25'
                      : 'bg-blue-600 hover:bg-blue-500'
                  }`}
                >
                  {mobileVoiceSpeech.listening ? (
                    <>
                      <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                      <MicOff className="w-4 h-4" />
                      <span>正在聆听 · 点击停止</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-4 h-4" />
                      <span>手机当作无线麦克风 · 点击说话</span>
                    </>
                  )}
                </button>

                <textarea
                  data-testid="mobile-voice-transcript"
                  value={mobileVoiceSpeech.transcript}
                  onChange={(e) => mobileVoiceSpeech.setManualTranscript(e.target.value)}
                  rows={2}
                  placeholder={
                    mobileVoiceKind === 'math'
                      ? '说出数学公式，如「u 对 t 的偏导 等于 c 的平方 拉普拉斯 u」...'
                      : '口述论文段落，支持「新建章节 ...」「公式 ... 结束」...'
                  }
                  className="w-full rounded-xl p-2.5 text-xs bg-white/[0.06] border border-white/[0.12] text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-400 resize-none"
                />

                {mobileVoiceSpeech.error && (
                  <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-[11px] text-amber-200">
                    {mobileVoiceSpeech.error}
                  </div>
                )}

                {mobileVoiceAiError && (
                  <div className="p-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-[11px] text-rose-200">
                    {mobileVoiceAiError}
                  </div>
                )}

                {mobileVoiceOutput && (
                  <div className="rounded-xl bg-white/[0.05] border border-white/[0.1] p-3 space-y-2.5">
                    {mobileVoiceKind === 'math' && (
                      <div
                        data-testid="mobile-voice-katex-preview"
                        className="p-2.5 rounded-lg bg-black/45 text-center overflow-x-auto"
                        dangerouslySetInnerHTML={{ __html: renderMiniKatex(mobileVoiceOutput) }}
                      />
                    )}
                    <input
                      type="text"
                      value={mobileVoiceOutput}
                      onChange={(e) => setMobileVoiceOutput(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-md bg-black/50 border border-white/[0.12] font-mono text-xs text-slate-100"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleRefineMobileVoice}
                        disabled={mobileVoiceAiLoading}
                        className="inline-flex items-center justify-center gap-1 px-3 py-2.5 rounded-lg bg-white/[0.09] hover:bg-white/[0.15] text-xs font-medium text-slate-100 disabled:opacity-50 shrink-0 cursor-pointer"
                      >
                        {mobileVoiceAiLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Wand2 className="w-3.5 h-3.5 text-amber-300" />
                        )}
                        <span>AI 精修</span>
                      </button>
                      <button
                        type="button"
                        data-testid="mobile-voice-push-btn"
                        onClick={handlePushMobileVoiceToDesktop}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>语音推送至电脑光标处</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Bottom 4-Tab Navigation Bar */}
      <nav
        aria-label="手机遥控模式切换"
        className="grid grid-cols-4 border-t border-white/[0.08] bg-[#0b1121] shrink-0"
      >
        {(
          [
            { id: 'deck', label: '操控台', icon: Sliders },
            { id: 'slides', label: '大纲翻页', icon: Presentation },
            { id: 'macros', label: '公式快键', icon: Grid },
            { id: 'snap', label: '拍照/语音', icon: Mic },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`remote-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                active ? 'text-blue-400 bg-blue-500/10' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

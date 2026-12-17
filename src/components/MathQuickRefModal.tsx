import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import {
  X,
  Search,
  Copy,
  Check,
  Plus,
  PackageCheck,
  PackagePlus,
  PenTool,
  Trash2,
  Undo2,
  Upload,
  Sparkles,
  Loader2,
  AlertCircle,
  Mic,
  MicOff,
  Wand2,
} from 'lucide-react';
import {
  MATH_MACROS,
  MATH_MACRO_CATEGORIES,
  MATH_PACKAGE_GUIDES,
  type MathMacroCategory,
  type MathMacroItem,
} from '../data/mathMacros';
import { detectLoadedPackages } from '../utils/preambleManager';
import {
  VOICE_MATH_EXAMPLES,
  convertSpeechToLatex,
} from '../utils/speechLatexEngine';
import { useSpeechRecognition, type SpeechLang } from '../hooks/useSpeechRecognition';

type ModalTab = MathMacroCategory | 'ocr' | 'voice';
type InsertWrapMode = 'raw' | 'inline' | 'display';

interface StrokePoint {
  x: number;
  y: number;
}

interface OcrResult {
  latex: string;
  displayMode: boolean;
  requiredPackages: string[];
  confidenceNote: string;
}

interface MathQuickRefModalProps {
  open: boolean;
  onClose: () => void;
  sourceText: string;
  onInsertMacro: (payload: {
    latex: string;
    requiredPackages: string[];
    autoInjectPackages: boolean;
    label: string;
  }) => void;
  onInjectPackage: (pkgName: string, options?: string) => void;
}

function renderKatexHtml(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
    });
  } catch {
    return `<code>${tex.replace(/</g, '&lt;')}</code>`;
  }
}

export function MathQuickRefModal({
  open,
  onClose,
  sourceText,
  onInsertMacro,
  onInjectPackage,
}: MathQuickRefModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('matrices');
  const [searchQuery, setSearchQuery] = useState('');
  const [autoInjectPackages, setAutoInjectPackages] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Handwriting canvas & Image OCR state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isDrawingRef = useRef(false);
  const strokesRef = useRef<StrokePoint[][]>([]);
  const [strokeCount, setStrokeCount] = useState(0);
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string | null>(null);
  const [uploadedMimeType, setUploadedMimeType] = useState<string>('image/png');
  const [ocrHint, setOcrHint] = useState('');
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [editedOcrLatex, setEditedOcrLatex] = useState('');
  const [wrapMode, setWrapMode] = useState<InsertWrapMode>('display');

  // Voice-to-LaTeX state (Web Speech API + AI Semantic Refinement)
  const [voiceLang, setVoiceLang] = useState<SpeechLang>('zh-CN');
  const [voiceLatex, setVoiceLatex] = useState('');
  const [voicePackages, setVoicePackages] = useState<string[]>(['amsmath']);
  const [voiceWrapMode, setVoiceWrapMode] = useState<InsertWrapMode>('display');
  const [voiceAiLoading, setVoiceAiLoading] = useState(false);
  const [voiceAiNote, setVoiceAiNote] = useState<string | null>(null);
  const [voiceAiError, setVoiceAiError] = useState<string | null>(null);

  const voiceSpeech = useSpeechRecognition({
    lang: voiceLang,
    continuous: true,
  });

  const searchVoiceSpeech = useSpeechRecognition({
    lang: 'zh-CN',
    continuous: false,
    onInterimChange: (full) => {
      if (full.trim()) {
        setSearchQuery(full.trim().replace(/[。！？，、]+$/g, ''));
      }
    },
    onFinalSegment: (seg) => {
      if (seg.trim()) {
        setSearchQuery(seg.trim().replace(/[。！？，、]+$/g, ''));
      }
    },
  });

  // Zero-latency live conversion as spoken transcript streams in
  useEffect(() => {
    const t = voiceSpeech.transcript;
    if (!t.trim()) {
      setVoiceLatex('');
      setVoicePackages(['amsmath']);
      setVoiceAiNote(null);
      return;
    }
    const converted = convertSpeechToLatex(t);
    setVoiceLatex(converted.latex);
    setVoicePackages(converted.requiredPackages.length > 0 ? converted.requiredPackages : ['amsmath']);
    setVoiceWrapMode(converted.displayMode ? 'display' : 'inline');
    setVoiceAiNote(null);
    setVoiceAiError(null);
  }, [voiceSpeech.transcript]);

  // Stop microphones cleanly when closing modal or switching tabs
  useEffect(() => {
    if (!open) {
      voiceSpeech.stop();
      searchVoiceSpeech.stop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (activeTab !== 'voice') {
      voiceSpeech.stop();
    }
    if (activeTab === 'ocr' || activeTab === 'voice') {
      searchVoiceSpeech.stop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const loadedPackages = useMemo(() => detectLoadedPackages(sourceText), [sourceText]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle drafting grid for writing guidance
    ctx.fillStyle = '#e2e8f0';
    for (let x = 24; x < canvas.width; x += 28) {
      for (let y = 24; y < canvas.height; y += 28) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3.2;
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
    if (open && activeTab === 'ocr' && !uploadedPreviewUrl) {
      redrawCanvas();
    }
  }, [open, activeTab, uploadedPreviewUrl, redrawCanvas]);

  // Allow pasting formula screenshots (Ctrl+V) directly inside the OCR tab
  useEffect(() => {
    if (!open || activeTab !== 'ocr') return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (!file) continue;
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              setUploadedPreviewUrl(reader.result);
              setUploadedMimeType(
                file.type === 'image/jpeg' || file.type === 'image/webp' ? file.type : 'image/png',
              );
              setOcrError(null);
            }
          };
          reader.readAsDataURL(file);
          e.preventDefault();
          break;
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [open, activeTab]);

  const filteredMacros = useMemo(() => {
    if (activeTab === 'packages' || activeTab === 'ocr' || activeTab === 'voice') return [];
    const q = searchQuery.trim().toLowerCase();
    return MATH_MACROS.filter((item) => {
      if (!q && item.category !== activeTab) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.insertLatex.toLowerCase().includes(q) ||
        item.requiredPackages.some((p) => p.toLowerCase().includes(q)) ||
        item.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [activeTab, searchQuery]);

  const filteredPackages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return MATH_PACKAGE_GUIDES;
    return MATH_PACKAGE_GUIDES.filter(
      (pkg) =>
        pkg.name.toLowerCase().includes(q) ||
        pkg.title.toLowerCase().includes(q) ||
        pkg.description.toLowerCase().includes(q) ||
        pkg.keywords.some((k) => k.toLowerCase().includes(q)),
    );
  }, [searchQuery]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleInsertMacroItem = (item: MathMacroItem) => {
    onInsertMacro({
      latex: item.insertLatex,
      requiredPackages: item.requiredPackages,
      autoInjectPackages,
      label: item.name,
    });
  };

  // Canvas pointer handlers
  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = getCanvasPoint(e);
    strokesRef.current = [...strokesRef.current, [pt]];
    setStrokeCount(strokesRef.current.length);
    redrawCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const pt = getCanvasPoint(e);
    const strokes = strokesRef.current;
    if (strokes.length === 0) return;
    strokes[strokes.length - 1].push(pt);
    redrawCanvas();
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
  };

  const handleUndoStroke = () => {
    if (strokesRef.current.length === 0) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    setStrokeCount(strokesRef.current.length);
    redrawCanvas();
  };

  const handleClearCanvas = () => {
    strokesRef.current = [];
    setStrokeCount(0);
    setUploadedPreviewUrl(null);
    setOcrError(null);
    redrawCanvas();
  };

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['image/png', 'image/jpeg', 'image/webp'];
    const mime = allowed.includes(file.type) ? file.type : 'image/png';
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedPreviewUrl(reader.result);
        setUploadedMimeType(mime);
        setOcrError(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRecognizeFormula = async () => {
    let dataUrl = uploadedPreviewUrl;
    let mimeType = uploadedMimeType;

    if (!dataUrl) {
      if (strokesRef.current.length === 0) {
        setOcrError('请先在左侧画板手写数学公式，或上传/粘贴 (Ctrl+V) 公式截图。');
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
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType,
          hint: ocrHint,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setOcrError(data?.error || '公式识别失败，请稍后重试。');
        return;
      }
      const res: OcrResult = {
        latex: data.latex,
        displayMode: Boolean(data.displayMode),
        requiredPackages: Array.isArray(data.requiredPackages) ? data.requiredPackages : ['amsmath'],
        confidenceNote: data.confidenceNote || '识别完成',
      };
      setOcrResult(res);
      setEditedOcrLatex(res.latex);
      setWrapMode(res.displayMode ? 'display' : 'inline');
    } catch {
      setOcrError('无法连接到公式识别服务，请检查网络后重试。');
    } finally {
      setOcrLoading(false);
    }
  };

  const handleInsertOcrFormula = () => {
    const clean = editedOcrLatex.trim();
    if (!clean) return;
    let finalLatex = clean;
    if (wrapMode === 'inline') {
      finalLatex = `$${clean}$`;
    } else if (wrapMode === 'display') {
      finalLatex = `\\begin{equation}\n  ${clean}\n\\end{equation}`;
    }
    onInsertMacro({
      latex: finalLatex,
      requiredPackages: ocrResult?.requiredPackages ?? ['amsmath'],
      autoInjectPackages,
      label: '识图公式',
    });
    onClose();
  };

  const handleRefineVoiceWithAi = async () => {
    const clean = voiceSpeech.transcript.trim();
    if (!clean) {
      setVoiceAiError('请先开口说出公式，或点击下方示例短语。');
      return;
    }
    setVoiceAiLoading(true);
    setVoiceAiError(null);
    try {
      const resp = await fetch('/api/latex/speech-to-latex', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: clean, mode: 'math' }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setVoiceAiError(data?.error || 'AI 语音语义精修失败，请稍后重试。');
        return;
      }
      if (typeof data.latex === 'string' && data.latex.trim()) {
        setVoiceLatex(data.latex.trim());
        setVoicePackages(
          Array.isArray(data.requiredPackages) && data.requiredPackages.length > 0
            ? data.requiredPackages
            : ['amsmath'],
        );
        setVoiceWrapMode(data.displayMode ? 'display' : 'inline');
        setVoiceAiNote(data.explanation || '已完成 AI 深度语义精修');
      }
    } catch {
      setVoiceAiError('无法连接到 AI 语义精修服务，当前仍可直接使用本地实时转换结果。');
    } finally {
      setVoiceAiLoading(false);
    }
  };

  const handleInsertVoiceFormula = () => {
    const clean = voiceLatex.trim();
    if (!clean) return;
    let finalLatex = clean;
    if (voiceWrapMode === 'inline') {
      finalLatex = `$${clean}$`;
    } else if (voiceWrapMode === 'display') {
      finalLatex = `\\begin{equation}\n  ${clean}\n\\end{equation}`;
    }
    voiceSpeech.stop();
    onInsertMacro({
      latex: finalLatex,
      requiredPackages: voicePackages,
      autoInjectPackages,
      label: '语音公式',
    });
    onClose();
  };

  if (!open) return null;

  const missingPackageCount = MATH_PACKAGE_GUIDES.filter((p) => !loadedPackages.has(p.name)).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="数学公式宏包速查"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#0b101d] border border-slate-200/90 dark:border-white/[0.12] shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200/80 dark:border-white/[0.08] shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-950 dark:text-white">
              数学公式与宏包速查
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              一键插入高级数学符号与矩阵环境，智能补全导言区缺失宏包，支持语音实时说公式与手写/识图转 LaTeX
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭数学公式宏包速查"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Navigation + Auto-Preamble Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 border-b border-slate-200/70 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.02] shrink-0">
          <div className="flex items-center gap-1 overflow-x-auto">
            {MATH_MACRO_CATEGORIES.map((cat) => {
              const active = activeTab === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveTab(cat.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.07]'
                  }`}
                  style={active ? { backgroundColor: 'var(--accent)' } : undefined}
                >
                  {cat.shortLabel}
                  {cat.id === 'packages' && missingPackageCount > 0 ? ` (${missingPackageCount})` : ''}
                </button>
              );
            })}

            <button
              type="button"
              data-testid="math-tab-voice"
              onClick={() => setActiveTab('voice')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'voice'
                  ? 'text-white shadow-xs'
                  : 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 hover:bg-emerald-500/20'
              }`}
              style={activeTab === 'voice' ? { backgroundColor: 'var(--accent)' } : undefined}
            >
              <Mic className={`w-3.5 h-3.5 ${voiceSpeech.listening ? 'animate-pulse' : ''}`} />
              <span>语音说公式</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('ocr')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'ocr'
                  ? 'text-white shadow-xs'
                  : 'text-[var(--accent)] bg-[var(--accent-soft)] hover:opacity-90'
              }`}
              style={activeTab === 'ocr' ? { backgroundColor: 'var(--accent)' } : undefined}
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>手写 / 识图转 LaTeX</span>
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 select-none cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={autoInjectPackages}
              onChange={(e) => setAutoInjectPackages(e.target.checked)}
              className="rounded border-slate-300 dark:border-white/20 accent-[var(--accent)] cursor-pointer"
            />
            <span>插入时自动补全缺失宏包</span>
          </label>
        </div>

        {/* Search Bar (for macro & package tabs) with Voice Search */}
        {activeTab !== 'ocr' && activeTab !== 'voice' && (
          <div className="px-5 py-3 border-b border-slate-200/60 dark:border-white/[0.06] shrink-0">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="全局搜索符号、矩阵或宏包（如 bmatrix、分块矩阵、偏导、LMI、bm、siunitx）..."
                className="w-full pl-9 pr-11 py-2 rounded-lg text-xs bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.1] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={searchVoiceSpeech.toggle}
                aria-label="语音搜索公式或宏包"
                title={searchVoiceSpeech.listening ? '停止语音搜索' : '点击语音搜索公式或宏包'}
                className={`absolute right-2 p-1.5 rounded-md transition-colors cursor-pointer ${
                  searchVoiceSpeech.listening
                    ? 'bg-rose-500 text-white animate-pulse'
                    : 'text-slate-500 dark:text-slate-400 hover:text-[var(--accent)] hover:bg-slate-200/70 dark:hover:bg-white/[0.08]'
                }`}
              >
                {searchVoiceSpeech.listening ? (
                  <MicOff className="w-3.5 h-3.5" />
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
            {searchVoiceSpeech.error && (
              <p className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                {searchVoiceSpeech.error}
              </p>
            )}
          </div>
        )}

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-5">
          {/* 1. Macro Grid View */}
          {activeTab !== 'packages' && activeTab !== 'ocr' && activeTab !== 'voice' && (
            <>
              {filteredMacros.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  未找到匹配的公式或符号，试试切换分类或使用「手写 / 识图转 LaTeX」。
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {filteredMacros.map((item) => {
                    const missing = item.requiredPackages.filter((p) => !loadedPackages.has(p));
                    const html = renderKatexHtml(item.previewLatex, item.displayMode);

                    return (
                      <div
                        key={item.id}
                        data-testid={`math-macro-${item.id}`}
                        className="group flex flex-col justify-between rounded-xl border border-slate-200/85 dark:border-white/[0.09] bg-slate-50/50 dark:bg-white/[0.025] hover:border-[var(--accent)]/60 transition-colors p-3.5"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <div className="min-w-0">
                              <h3 className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                {item.name}
                              </h3>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {item.subtitle}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium ${
                                missing.length === 0
                                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              }`}
                              title={
                                missing.length === 0
                                  ? '当前文档导言区已加载所需宏包'
                                  : `缺失宏包：${missing.join(', ')}（开启自动补全将在插入时自动写入导言区）`
                              }
                            >
                              {missing.length === 0 ? (
                                <>
                                  <PackageCheck className="w-3 h-3" />
                                  <span>已就绪</span>
                                </>
                              ) : (
                                <>
                                  <PackagePlus className="w-3 h-3" />
                                  <span>需 {missing.join(', ')}</span>
                                </>
                              )}
                            </span>
                          </div>

                          {/* Live KaTeX Preview Stage */}
                          <div
                            className="my-2 px-3 py-3 rounded-lg bg-white dark:bg-[#070b14] border border-slate-200/70 dark:border-white/[0.07] flex items-center justify-center min-h-[68px] overflow-x-auto text-slate-900 dark:text-slate-100"
                            dangerouslySetInnerHTML={{ __html: html }}
                          />

                          {/* Raw LaTeX preview */}
                          <code className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 bg-slate-100/70 dark:bg-white/[0.03] px-2.5 py-1.5 rounded-md truncate">
                            {item.insertLatex.replace(/\n\s*/g, ' ')}
                          </code>
                        </div>

                        <div className="flex items-center justify-end gap-2 mt-3 pt-2.5 border-t border-slate-200/60 dark:border-white/[0.06]">
                          <button
                            type="button"
                            onClick={() => handleCopy(item.id, item.insertLatex)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                          >
                            {copiedId === item.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                                <span>已复制</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>复制</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleInsertMacroItem(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium text-white shadow-xs hover:opacity-90 transition-opacity cursor-pointer"
                            style={{ backgroundColor: 'var(--accent)' }}
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>插入光标处</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* 2. Preamble Packages Reference Tab */}
          {activeTab === 'packages' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredPackages.map((pkg) => {
                const isLoaded = loadedPackages.has(pkg.name);
                const html = renderKatexHtml(pkg.previewLatex, false);
                const useCmd = pkg.options
                  ? `\\usepackage[${pkg.options}]{${pkg.name}}`
                  : `\\usepackage{${pkg.name}}`;

                return (
                  <div
                    key={pkg.name}
                    data-testid={`math-pkg-${pkg.name}`}
                    className="flex flex-col justify-between rounded-xl border border-slate-200/85 dark:border-white/[0.09] bg-slate-50/50 dark:bg-white/[0.025] p-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-semibold text-slate-950 dark:text-white">
                              {pkg.name}
                            </span>
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {pkg.title}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                            {pkg.description}
                          </p>
                        </div>
                      </div>

                      <div
                        className="my-2.5 px-3 py-2.5 rounded-lg bg-white dark:bg-[#070b14] border border-slate-200/70 dark:border-white/[0.07] overflow-x-auto text-sm text-slate-900 dark:text-slate-100"
                        dangerouslySetInnerHTML={{ __html: html }}
                      />

                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {pkg.sampleCommands.map((cmd) => (
                          <code
                            key={cmd}
                            className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-200/65 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300"
                          >
                            {cmd}
                          </code>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-3.5 pt-2.5 border-t border-slate-200/60 dark:border-white/[0.06]">
                      <code className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {useCmd}
                      </code>
                      {isLoaded ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 shrink-0">
                          <PackageCheck className="w-3.5 h-3.5" />
                          <span>导言区已加载</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onInjectPackage(pkg.name, pkg.options)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium text-white shadow-xs hover:opacity-90 transition-opacity shrink-0 cursor-pointer"
                          style={{ backgroundColor: 'var(--accent)' }}
                        >
                          <PackagePlus className="w-3.5 h-3.5" />
                          <span>补全至导言区</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 3. Handwriting Canvas & Screenshot OCR Tab */}
          {activeTab === 'ocr' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Left: Drawing Canvas / Screenshot Input */}
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {uploadedPreviewUrl ? '已载入公式截图（支持 Ctrl+V 替换）' : '手写公式画板（或直接 Ctrl+V 粘贴截图）'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {!uploadedPreviewUrl && (
                      <button
                        type="button"
                        onClick={handleUndoStroke}
                        disabled={strokeCount === 0}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] disabled:opacity-40 cursor-pointer"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        <span>撤销</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleClearCanvas}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>清空</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-slate-200/80 dark:bg-white/[0.08] text-slate-800 dark:text-slate-100 hover:opacity-90 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>上传截图</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={handleUploadImage}
                    />
                  </div>
                </div>

                {uploadedPreviewUrl ? (
                  <div className="relative rounded-xl border border-slate-200 dark:border-white/[0.12] bg-white p-3 flex items-center justify-center h-[260px] overflow-hidden">
                    <img
                      src={uploadedPreviewUrl}
                      alt="待识别的数学公式图片"
                      className="max-w-full max-h-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="relative rounded-xl border border-slate-300/90 dark:border-white/[0.14] overflow-hidden bg-white shadow-inner">
                    <canvas
                      ref={canvasRef}
                      data-testid="math-handwriting-canvas"
                      width={640}
                      height={340}
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerUp}
                      className="w-full h-[260px] touch-none cursor-crosshair block"
                    />
                    {strokeCount === 0 && (
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400 text-xs gap-1">
                        <PenTool className="w-5 h-5 opacity-60" />
                        <span>在此手写任意矩阵、积分或希腊符号</span>
                        <span className="text-[11px] opacity-80">或直接按 Ctrl+V 粘贴论文公式截图</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={ocrHint}
                    onChange={(e) => setOcrHint(e.target.value)}
                    placeholder="可选提示（如：3x3 方阵 / 偏微分方程）"
                    className="flex-1 px-3 py-2 rounded-lg text-xs bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.1] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="button"
                    onClick={handleRecognizeFormula}
                    disabled={ocrLoading}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white shadow-xs hover:opacity-90 disabled:opacity-60 transition-opacity shrink-0 cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    {ocrLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>{ocrLoading ? '正在识别...' : 'AI 识别为 LaTeX'}</span>
                  </button>
                </div>

                {ocrError && (
                  <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-300">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{ocrError}</span>
                  </div>
                )}
              </div>

              {/* Right: Live KaTeX Preview & Insertion */}
              <div className="flex flex-col gap-3 rounded-xl border border-slate-200/85 dark:border-white/[0.09] bg-slate-50/50 dark:bg-white/[0.025] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    实时渲染预览与代码微调
                  </span>
                  {ocrResult && (
                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400 truncate max-w-[240px]">
                      {ocrResult.confidenceNote}
                    </span>
                  )}
                </div>

                <div className="rounded-lg bg-white dark:bg-[#070b14] border border-slate-200/70 dark:border-white/[0.08] min-h-[112px] p-4 flex items-center justify-center overflow-x-auto text-slate-900 dark:text-slate-100">
                  {editedOcrLatex.trim() ? (
                    <div
                      dangerouslySetInnerHTML={{
                        __html: renderKatexHtml(editedOcrLatex, wrapMode !== 'inline'),
                      }}
                    />
                  ) : (
                    <span className="text-xs text-slate-400">
                      识别结果将在此实时渲染，支持直接编辑源码再插入
                    </span>
                  )}
                </div>

                <textarea
                  value={editedOcrLatex}
                  onChange={(e) => setEditedOcrLatex(e.target.value)}
                  rows={4}
                  placeholder="识别出的 LaTeX 代码会显示在此处，也可手动微调..."
                  className="w-full rounded-lg p-3 text-xs font-mono bg-white dark:bg-[#070b14] border border-slate-200/80 dark:border-white/[0.1] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)] resize-none"
                />

                {ocrResult && ocrResult.requiredPackages.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400">检测依赖宏包：</span>
                    {ocrResult.requiredPackages.map((pkg) => {
                      const ok = loadedPackages.has(pkg);
                      return (
                        <span
                          key={pkg}
                          className={`px-2 py-0.5 rounded font-mono ${
                            ok
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {pkg} {ok ? '✓' : '(插入时自动补全)'}
                        </span>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.07]">
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-white/[0.06]">
                    {(
                      [
                        { id: 'display', label: '独立公式' },
                        { id: 'inline', label: '行内 $...$' },
                        { id: 'raw', label: '纯代码' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setWrapMode(m.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          wrapMode === m.id
                            ? 'bg-white dark:bg-white/[0.14] text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!editedOcrLatex.trim()}
                      onClick={() => handleCopy('ocr-result', editedOcrLatex)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] disabled:opacity-40 cursor-pointer"
                    >
                      {copiedId === 'ocr-result' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>复制</span>
                    </button>
                    <button
                      type="button"
                      disabled={!editedOcrLatex.trim()}
                      onClick={handleInsertOcrFormula}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium text-white shadow-xs hover:opacity-90 disabled:opacity-40 cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>插入光标处</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 4. Real-Time Web Speech API -> LaTeX Math Dictation Tab */}
          {activeTab === 'voice' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Left: Live Microphone Controls, Transcript & Spoken Examples */}
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="voice-math-mic-btn"
                      onClick={voiceSpeech.toggle}
                      className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-white shadow-sm transition-all cursor-pointer ${
                        voiceSpeech.listening
                          ? 'bg-rose-600 hover:bg-rose-500 ring-4 ring-rose-500/20'
                          : 'hover:opacity-90'
                      }`}
                      style={!voiceSpeech.listening ? { backgroundColor: 'var(--accent)' } : undefined}
                    >
                      {voiceSpeech.listening ? (
                        <>
                          <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                          <MicOff className="w-4 h-4" />
                          <span>停止聆听</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-4 h-4" />
                          <span>开始语音说公式</span>
                        </>
                      )}
                    </button>

                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/75 dark:bg-white/[0.07]">
                      {(
                        [
                          { id: 'zh-CN', label: '中英混说' },
                          { id: 'en-US', label: 'English' },
                        ] as const
                      ).map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => {
                            voiceSpeech.stop();
                            setVoiceLang(l.id);
                          }}
                          className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                            voiceLang === l.id
                              ? 'bg-white dark:bg-white/[0.14] text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {l.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      voiceSpeech.reset();
                      setVoiceLatex('');
                      setVoiceAiNote(null);
                      setVoiceAiError(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>清空</span>
                  </button>
                </div>

                {/* Live Spoken Transcript Box (Editable for instant tweaking or mic-free testing) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      {voiceSpeech.listening
                        ? '正在通过 Web Speech API 实时识别并转译公式...'
                        : '实时口述转写区（可语音朗读，也可直接修改纠正谐音字）'}
                    </span>
                    {!voiceSpeech.supported && (
                      <span className="text-amber-600 dark:text-amber-400">
                        当前浏览器需 Chrome/Edge 启用原生语音
                      </span>
                    )}
                  </div>
                  <textarea
                    data-testid="voice-math-transcript"
                    value={voiceSpeech.transcript}
                    onChange={(e) => voiceSpeech.setManualTranscript(e.target.value)}
                    rows={4}
                    placeholder="试试开口说：「u 对 t 的偏导 等于 c 的平方 拉普拉斯 u」或「从 0 到 无穷 对 e 的负 x 平方 积分」..."
                    className="w-full rounded-xl p-3 text-sm bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.1] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[var(--accent)] resize-none leading-relaxed"
                  />
                </div>

                {voiceSpeech.error && (
                  <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-500/12 border border-amber-500/25 text-xs text-amber-700 dark:text-amber-300">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{voiceSpeech.error}</span>
                  </div>
                )}

                {voiceAiError && (
                  <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-300">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{voiceAiError}</span>
                  </div>
                )}

                {/* Quick Clickable Spoken Math Examples */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    常用数学口语速试（点击即刻体验实时转 LaTeX）：
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {VOICE_MATH_EXAMPLES.map((ex, idx) => (
                      <button
                        key={ex.spoken}
                        type="button"
                        data-testid={`voice-example-${idx}`}
                        onClick={() => voiceSpeech.setManualTranscript(ex.spoken)}
                        className="text-left px-2.5 py-2 rounded-lg border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] hover:border-[var(--accent)]/60 transition-colors cursor-pointer"
                      >
                        <div className="text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                          「{ex.spoken}」
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {ex.hint}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Optional Server-Side Gemini AI Deep Semantic Refinement */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    复杂多行公式 / 自然语言定理描述可用 AI 深度精修
                  </span>
                  <button
                    type="button"
                    data-testid="voice-math-ai-refine-btn"
                    onClick={handleRefineVoiceWithAi}
                    disabled={voiceAiLoading || !voiceSpeech.transcript.trim()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 dark:bg-white/[0.12] text-white hover:opacity-90 disabled:opacity-40 transition-opacity shrink-0 cursor-pointer"
                  >
                    {voiceAiLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5 text-amber-300" />
                    )}
                    <span>{voiceAiLoading ? '正在语义精修...' : 'AI 深度语义精修'}</span>
                  </button>
                </div>
              </div>

              {/* Right: Zero-Latency KaTeX Preview, Editable LaTeX & Auto-Package Insert */}
              <div className="flex flex-col gap-3 rounded-xl border border-slate-200/85 dark:border-white/[0.09] bg-slate-50/50 dark:bg-white/[0.025] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    零延迟 KaTeX 实时渲染预览
                  </span>
                  {voiceAiNote && (
                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400 truncate max-w-[230px]">
                      {voiceAiNote}
                    </span>
                  )}
                </div>

                <div
                  data-testid="voice-math-katex-preview"
                  className="rounded-lg bg-white dark:bg-[#070b14] border border-slate-200/70 dark:border-white/[0.08] min-h-[116px] p-4 flex items-center justify-center overflow-x-auto text-slate-900 dark:text-slate-100"
                >
                  {voiceLatex.trim() ? (
                    <div
                      dangerouslySetInnerHTML={{
                        __html: renderKatexHtml(voiceLatex, voiceWrapMode !== 'inline'),
                      }}
                    />
                  ) : (
                    <span className="text-xs text-slate-400">
                      开口朗读数学公式，将在此零延迟同步渲染为出版级排版
                    </span>
                  )}
                </div>

                <textarea
                  data-testid="voice-math-latex-output"
                  value={voiceLatex}
                  onChange={(e) => setVoiceLatex(e.target.value)}
                  rows={4}
                  placeholder="实时转换生成的 LaTeX 源码（可直接二次微调）..."
                  className="w-full rounded-lg p-3 text-xs font-mono bg-white dark:bg-[#070b14] border border-slate-200/80 dark:border-white/[0.1] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)] resize-none"
                />

                {voiceLatex.trim() && voicePackages.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400">自动检测宏包：</span>
                    {voicePackages.map((pkg) => {
                      const ok = loadedPackages.has(pkg);
                      return (
                        <span
                          key={pkg}
                          data-testid={`voice-pkg-${pkg}`}
                          className={`px-2 py-0.5 rounded font-mono ${
                            ok
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {pkg} {ok ? '✓' : '(插入时自动补全)'}
                        </span>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.07]">
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-white/[0.06]">
                    {(
                      [
                        { id: 'display', label: '独立公式' },
                        { id: 'inline', label: '行内 $...$' },
                        { id: 'raw', label: '纯代码' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setVoiceWrapMode(m.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          voiceWrapMode === m.id
                            ? 'bg-white dark:bg-white/[0.14] text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!voiceLatex.trim()}
                      onClick={() => handleCopy('voice-result', voiceLatex)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] disabled:opacity-40 cursor-pointer"
                    >
                      {copiedId === 'voice-result' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>复制</span>
                    </button>
                    <button
                      type="button"
                      data-testid="voice-math-insert-btn"
                      disabled={!voiceLatex.trim()}
                      onClick={handleInsertVoiceFormula}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium text-white shadow-xs hover:opacity-90 disabled:opacity-40 cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>插入光标处</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

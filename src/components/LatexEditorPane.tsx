import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import {
  Bold,
  Italic,
  Sigma,
  Table2,
  List,
  Heading2,
  Code2,
  Braces,
  AlertCircle,
  BookmarkPlus,
  Search,
  Check,
  FolderOpen,
  X,
  Crosshair,
  Eye,
  EyeOff,
  Mic,
  MicOff,
  Wand2,
  Terminal,
  FileText,
  Loader2,
  CornerDownLeft,
  Languages,
  ImagePlus,
  MessageSquareCode,
  Replace,
  ArrowDownToLine,
  Upload,
} from 'lucide-react';
import type { LatexDiagnostic } from '../utils/latexEngine';
import { extractActiveMathAtCursor } from '../utils/syncEngine';
import { injectPackagesIntoPreamble } from '../utils/preambleManager';
import {
  buildLatexFigureSnippet,
  buildSafeFigureLabel,
  extractDocumentFigures,
  toggleLatexComment,
} from '../utils/editorHelpers';
import {
  convertSpeechToLatex,
  convertSpeechToProseLatex,
  parseVoiceWorkspaceCommand,
  type VoiceInputMode,
  type VoiceWorkspaceAction,
} from '../utils/speechLatexEngine';
import { useSpeechRecognition, type SpeechLang } from '../hooks/useSpeechRecognition';

export interface JumpToLineOptions {
  colStart?: number;
  colEnd?: number;
  flash?: boolean;
}

export interface LatexEditorHandle {
  insertSnippet: (snippet: string, cursorOffsetFromEnd?: number) => void;
  insertMathMacro: (
    snippet: string,
    requiredPackages?: string[],
  ) => { injectedPackages: string[]; line: number };
  jumpToLine: (line: number, options?: JumpToLineOptions) => void;
  syncToSourceLine: (line: number) => void;
}

export interface CitationOption {
  num: number;
  key: string;
  title: string;
  authorLabel: string;
  year: string;
}

export interface WorkspaceImageAsset {
  path: string;
  name: string;
  objectUrl: string;
}

interface LatexEditorPaneProps {
  value: string;
  onChange: (nextValue: string, cursorLine: number) => void;
  onCursorLineChange?: (line: number) => void;
  onScrollLineChange?: (line: number, totalLines: number) => void;
  onSyncToPreview?: (line: number) => void;
  onQuickSave?: () => void;
  onCompileNow?: () => void;
  activeFileLabel?: string;
  engineLabel?: string;
  fontSize: number;
  diagnostics: LatexDiagnostic[];
  citationOptions?: CitationOption[];
  workspaceImages?: WorkspaceImageAsset[];
  onUploadImageAsset?: (file: File) => WorkspaceImageAsset | null;
  onOpenReferenceManager?: () => void;
  onVoiceCommand?: (action: VoiceWorkspaceAction) => void;
  onToast?: (msg: string) => void;
}

interface QuickSnippet {
  label: string;
  title: string;
  icon?: React.ReactNode;
  snippet: string;
  cursorOffset?: number;
}

const SNIPPETS: QuickSnippet[] = [
  {
    label: '章节',
    title: '插入二级标题',
    icon: <Heading2 className="w-3.5 h-3.5" />,
    snippet: '\n\\section{新章节标题}\n',
    cursorOffset: 2,
  },
  {
    label: '加粗',
    title: '加粗文本 (Ctrl+B)',
    icon: <Bold className="w-3.5 h-3.5" />,
    snippet: '\\textbf{}',
    cursorOffset: 1,
  },
  {
    label: '斜体',
    title: '斜体强调 (Ctrl+I)',
    icon: <Italic className="w-3.5 h-3.5" />,
    snippet: '\\textit{}',
    cursorOffset: 1,
  },
  {
    label: '行内公式',
    title: '插入行内数学公式',
    icon: <Sigma className="w-3.5 h-3.5" />,
    snippet: '$  $',
    cursorOffset: 2,
  },
  {
    label: '编号公式',
    title: '插入自动编号 equation 环境',
    icon: <Braces className="w-3.5 h-3.5" />,
    snippet: '\n\\begin{equation}\n  \\label{eq:new}\n  E = mc^2\n\\end{equation}\n',
    cursorOffset: 16,
  },
  {
    label: '分式',
    title: '插入分式 \\frac{a}{b}',
    snippet: '\\frac{a}{b}',
    cursorOffset: 4,
  },
  {
    label: '积分',
    title: '插入定积分',
    snippet: '\\int_{a}^{b} f(x)\\,dx',
    cursorOffset: 0,
  },
  {
    label: '矩阵',
    title: '插入方括号矩阵',
    snippet: '\\begin{bmatrix}\n  a & b \\\\\n  c & d\n\\end{bmatrix}',
    cursorOffset: 0,
  },
  {
    label: '三线表',
    title: '插入标准学术三线表',
    icon: <Table2 className="w-3.5 h-3.5" />,
    snippet:
      '\n\\begin{table}\n\\caption{实验数据对比}\n\\begin{tabular}{lcc}\n\\toprule\n方法 & 指标 A & 指标 B \\\\\n\\midrule\n基线方案 & 88.5\\% & 12.4ms \\\\\n本文方案 & 96.2\\% & 5.1ms \\\\\n\\bottomrule\n\\end{tabular}\n\\end{table}\n',
    cursorOffset: 0,
  },
  {
    label: '列表',
    title: '插入无序列表',
    icon: <List className="w-3.5 h-3.5" />,
    snippet: '\n\\begin{itemize}\n  \\item 要点一\n  \\item 要点二\n\\end{itemize}\n',
    cursorOffset: 0,
  },
  {
    label: '代码块',
    title: '插入代码环境',
    icon: <Code2 className="w-3.5 h-3.5" />,
    snippet: '\n\\begin{lstlisting}\n# 在此粘贴代码\n\\end{lstlisting}\n',
    cursorOffset: 0,
  },
];

/**
 * Estimate visual row offset of targetIdx accounting for wrapped CJK & Latin lines.
 */
function estimateVisualRowOffset(
  lines: string[],
  targetIdx: number,
  textareaWidthPx: number,
  fontSize: number,
): number {
  const usableWidth = Math.max(180, textareaWidthPx - 36);
  const latinCharWidth = fontSize * 0.61;
  let visualRows = 0;

  for (let i = 0; i < targetIdx && i < lines.length; i++) {
    const line = lines[i];
    if (!line) {
      visualRows += 1;
      continue;
    }
    let px = 0;
    for (let c = 0; c < line.length; c++) {
      const code = line.charCodeAt(c);
      px += code > 0x2e80 ? latinCharWidth * 1.68 : latinCharWidth;
    }
    visualRows += Math.max(1, Math.ceil(px / usableWidth));
  }
  return visualRows;
}

export const LatexEditorPane = React.forwardRef<LatexEditorHandle, LatexEditorPaneProps>(
  function LatexEditorPane(
    {
      value,
      onChange,
      onCursorLineChange,
      onScrollLineChange,
      onSyncToPreview,
      onQuickSave,
      onCompileNow,
      activeFileLabel,
      engineLabel = 'XeLaTeX',
      fontSize,
      diagnostics,
      citationOptions = [],
      workspaceImages = [],
      onUploadImageAsset,
      onOpenReferenceManager,
      onVoiceCommand,
      onToast,
    },
    ref,
  ) {
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const gutterRef = useRef<HTMLDivElement | null>(null);
    const citePopoverRef = useRef<HTMLDivElement | null>(null);
    const imagePopoverRef = useRef<HTMLDivElement | null>(null);
    const imageFileInputRef = useRef<HTMLInputElement | null>(null);

    const isProgrammaticScrollRef = useRef(false);
    const programmaticTimerRef = useRef<number | null>(null);
    const flashTimerRef = useRef<number | null>(null);

    const [activeLine, setActiveLine] = useState(1);
    const [cursorOffset, setCursorOffset] = useState(0);
    const [flashedLine, setFlashedLine] = useState<number | null>(null);
    const [mathLoupeEnabled, setMathLoupeEnabled] = useState(true);
    const [citePickerOpen, setCitePickerOpen] = useState(false);
    const [citeQuery, setCiteQuery] = useState('');
    const [selectedCiteKeys, setSelectedCiteKeys] = useState<string[]>([]);

    // Image Insertion & Figure Cross-Reference Popover state
    const [imagePickerOpen, setImagePickerOpen] = useState(false);
    const [imageTab, setImageTab] = useState<'insert' | 'ref'>('insert');
    const [figImagePath, setFigImagePath] = useState('figures/diagram.png');
    const [figCaption, setFigCaption] = useState('实验架构与对比结果示意图');
    const [figLabel, setFigLabel] = useState('fig:diagram');
    const [figWidth, setFigWidth] = useState('0.85\\textwidth');

    // Real-time Academic Translation Dock state
    const [translateDockOpen, setTranslateDockOpen] = useState(false);
    const [translateSource, setTranslateSource] = useState('');
    const [translateRange, setTranslateRange] = useState<{ start: number; end: number } | null>(null);
    const [translateDirection, setTranslateDirection] = useState<'auto' | 'zh2en' | 'en2zh'>('auto');
    const [translateTone, setTranslateTone] = useState<'academic' | 'polish' | 'concise'>('academic');
    const [translateLiveAuto, setTranslateLiveAuto] = useState(true);
    const [translateLoading, setTranslateLoading] = useState(false);
    const [translateOutput, setTranslateOutput] = useState('');
    const [translateMeta, setTranslateMeta] = useState<string | null>(null);
    const [translateError, setTranslateError] = useState<string | null>(null);
    const translateAbortRef = useRef<AbortController | null>(null);
    const lastTranslatedKeyRef = useRef<string>('');

    // Voice Dock state (Math Dictation | Academic Prose Dictation | Hands-Free Commands)
    const [voiceDockOpen, setVoiceDockOpen] = useState(false);
    const [voiceMode, setVoiceMode] = useState<VoiceInputMode>('math');
    const [voiceLang, setVoiceLang] = useState<SpeechLang>('zh-CN');
    const [voiceAutoApply, setVoiceAutoApply] = useState(false);
    const [voiceAiLoading, setVoiceAiLoading] = useState(false);
    const [voiceAiOverride, setVoiceAiOverride] = useState<{
      latex: string;
      packages: string[];
      note?: string;
    } | null>(null);
    const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);

    const voiceModeRef = useRef<VoiceInputMode>(voiceMode);
    const voiceAutoApplyRef = useRef(voiceAutoApply);
    voiceModeRef.current = voiceMode;
    voiceAutoApplyRef.current = voiceAutoApply;

    const citeVoiceSpeech = useSpeechRecognition({
      lang: 'zh-CN',
      continuous: false,
      onInterimChange: (full) => {
        if (full.trim()) {
          setCiteQuery(full.trim().replace(/[。！？，、]+$/g, ''));
        }
      },
      onFinalSegment: (seg) => {
        if (seg.trim()) {
          setCiteQuery(seg.trim().replace(/[。！？，、]+$/g, ''));
        }
      },
    });

    const lines = useMemo(() => value.split('\n'), [value]);
    const errorLineMap = useMemo(() => {
      const map = new Map<number, LatexDiagnostic>();
      for (const d of diagnostics) {
        if (!map.has(d.line) || d.severity === 'error') {
          map.set(d.line, d);
        }
      }
      return map;
    }, [diagnostics]);

    // Live Math Loupe: instant floating KaTeX preview when caret is inside a formula
    const activeMath = useMemo(() => {
      if (!mathLoupeEnabled) return null;
      return extractActiveMathAtCursor(value, cursorOffset);
    }, [mathLoupeEnabled, value, cursorOffset]);

    const activeMathHtml = useMemo(() => {
      if (!activeMath) return '';
      try {
        return katex.renderToString(activeMath.tex, {
          displayMode: activeMath.displayMode,
          throwOnError: false,
          strict: false,
          trust: false,
        });
      } catch {
        return '';
      }
    }, [activeMath]);

    const filteredCitations = useMemo(() => {
      const q = citeQuery.trim().toLowerCase();
      if (!q) return citationOptions;
      return citationOptions.filter(
        (item) =>
          String(item.num) === q ||
          `[${item.num}]`.includes(q) ||
          item.key.toLowerCase().includes(q) ||
          item.title.toLowerCase().includes(q) ||
          item.authorLabel.toLowerCase().includes(q) ||
          item.year.includes(q),
      );
    }, [citationOptions, citeQuery]);

    const documentFigures = useMemo(() => extractDocumentFigures(value), [value]);

    // Close citation & image popovers on outside click
    useEffect(() => {
      if (!citePickerOpen) return;
      const handleOutside = (e: MouseEvent) => {
        if (citePopoverRef.current && !citePopoverRef.current.contains(e.target as Node)) {
          setCitePickerOpen(false);
        }
      };
      document.addEventListener('mousedown', handleOutside);
      return () => document.removeEventListener('mousedown', handleOutside);
    }, [citePickerOpen]);

    useEffect(() => {
      if (!imagePickerOpen) return;
      const handleOutside = (e: MouseEvent) => {
        if (imagePopoverRef.current && !imagePopoverRef.current.contains(e.target as Node)) {
          setImagePickerOpen(false);
        }
      };
      document.addEventListener('mousedown', handleOutside);
      return () => document.removeEventListener('mousedown', handleOutside);
    }, [imagePickerOpen]);

    // Extract selected text or current paragraph around caret for real-time translation
    const captureSelectionOrParagraph = useCallback(() => {
      const el = textareaRef.current;
      const start = el?.selectionStart ?? cursorOffset;
      const end = el?.selectionEnd ?? cursorOffset;

      if (end > start) {
        const selected = value.slice(start, end);
        setTranslateSource(selected);
        setTranslateRange({ start, end });
        return { text: selected, start, end };
      }

      // If cursor has no selection and sits in the preamble, jump to the first body paragraph
      let anchorPos = start;
      const beginDocIdx = value.indexOf('\\begin{document}');
      if (beginDocIdx !== -1 && anchorPos < beginDocIdx + '\\begin{document}'.length) {
        const afterBegin = beginDocIdx + '\\begin{document}'.length;
        const absIdx = value.indexOf('\\begin{abstract}', afterBegin);
        if (absIdx !== -1) {
          const lineEnd = value.indexOf('\n', absIdx);
          anchorPos = lineEnd !== -1 ? lineEnd + 1 : absIdx + '\\begin{abstract}'.length;
        } else {
          const secIdx = value.indexOf('\\section', afterBegin);
          if (secIdx !== -1) {
            const lineEnd = value.indexOf('\n', secIdx);
            anchorPos = lineEnd !== -1 ? lineEnd + 1 : secIdx;
          } else {
            anchorPos = Math.min(value.length, afterBegin + 1);
          }
        }
      }

      // Grab current non-empty paragraph around anchorPos
      let pStart = anchorPos;
      while (pStart > 0 && !(value[pStart - 1] === '\n' && value[pStart - 2] === '\n')) {
        pStart--;
      }
      let pEnd = anchorPos;
      while (pEnd < value.length && !(value[pEnd] === '\n' && value[pEnd + 1] === '\n')) {
        pEnd++;
      }
      // Trim leading/trailing newlines inside the range
      while (pStart < pEnd && value[pStart] === '\n') pStart++;
      while (pEnd > pStart && value[pEnd - 1] === '\n') pEnd--;

      const para = value.slice(pStart, pEnd);
      if (para.trim()) {
        setTranslateSource(para);
        setTranslateRange({ start: pStart, end: pEnd });
        return { text: para, start: pStart, end: pEnd };
      }
      setTranslateRange(null);
      return null;
    }, [cursorOffset, value]);

    const translateDebounceRef = useRef<number | null>(null);

    const runRealtimeTranslation = useCallback(
      async (overrideText?: string) => {
        if (translateDebounceRef.current) {
          window.clearTimeout(translateDebounceRef.current);
          translateDebounceRef.current = null;
        }
        const text = (overrideText ?? translateSource).trim();
        if (!text) return;
        const cacheKey = `${translateDirection}:${translateTone}:${text}`;
        lastTranslatedKeyRef.current = cacheKey;

        if (translateAbortRef.current) {
          translateAbortRef.current.abort();
        }
        const controller = new AbortController();
        translateAbortRef.current = controller;

        setTranslateLoading(true);
        setTranslateError(null);
        try {
          const resp = await fetch('/api/latex/translate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text,
              direction: translateDirection,
              tone: translateTone,
            }),
            signal: controller.signal,
          });
          const data = await resp.json();
          if (!resp.ok) {
            setTranslateError(data?.error || '实时翻译失败，请稍后重试。');
            return;
          }
          setTranslateOutput(typeof data.translatedText === 'string' ? data.translatedText : '');
          const langBadge = data.targetLang === 'zh' ? '已译为学术中文' : '已译为学术英文';
          setTranslateMeta(data.notes ? `${langBadge} · ${data.notes}` : langBadge);
        } catch (err: unknown) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setTranslateError('无法连接翻译服务，请稍后重试。');
        } finally {
          if (translateAbortRef.current === controller) {
            setTranslateLoading(false);
          }
        }
      },
      [translateDirection, translateSource, translateTone],
    );

    // Debounced real-time translation whenever translateSource / direction / tone changes while dock is open
    useEffect(() => {
      if (!translateDockOpen || !translateLiveAuto) return;
      const trimmed = translateSource.trim();
      if (!trimmed) {
        setTranslateOutput('');
        setTranslateMeta(null);
        return;
      }
      const key = `${translateDirection}:${translateTone}:${trimmed}`;
      if (key === lastTranslatedKeyRef.current) return;
      if (translateDebounceRef.current) {
        window.clearTimeout(translateDebounceRef.current);
      }
      translateDebounceRef.current = window.setTimeout(() => {
        translateDebounceRef.current = null;
        runRealtimeTranslation(trimmed);
      }, 750);
      return () => {
        if (translateDebounceRef.current) {
          window.clearTimeout(translateDebounceRef.current);
          translateDebounceRef.current = null;
        }
      };
    }, [
      runRealtimeTranslation,
      translateDirection,
      translateDockOpen,
      translateLiveAuto,
      translateSource,
      translateTone,
    ]);

    useEffect(() => {
      return () => {
        if (translateDebounceRef.current) {
          window.clearTimeout(translateDebounceRef.current);
        }
        translateAbortRef.current?.abort();
      };
    }, []);

    const computeLineFromOffset = (text: string, offset: number): number => {
      return text.slice(0, offset).split('\n').length;
    };

    const markProgrammaticScroll = useCallback((durationMs = 160) => {
      isProgrammaticScrollRef.current = true;
      if (programmaticTimerRef.current) {
        window.clearTimeout(programmaticTimerRef.current);
      }
      programmaticTimerRef.current = window.setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, durationMs);
    }, []);

    const insertAtCursor = (snippet: string, cursorOffsetFromEnd = 0) => {
      const el = textareaRef.current;
      if (!el) return;
      const start = el.selectionStart ?? value.length;
      const end = el.selectionEnd ?? value.length;
      const selected = value.slice(start, end);

      let finalSnippet = snippet;
      if (selected && snippet.includes('{}')) {
        finalSnippet = snippet.replace('{}', `{${selected}}`);
      }

      const nextValue = value.slice(0, start) + finalSnippet + value.slice(end);
      const nextCaret = start + finalSnippet.length - cursorOffsetFromEnd;
      const nextLine = computeLineFromOffset(nextValue, nextCaret);
      setActiveLine(nextLine);
      setCursorOffset(nextCaret);
      onChange(nextValue, nextLine);

      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      });
    };

    const insertMathMacro = (
      snippet: string,
      requiredPackages: string[] = [],
    ): { injectedPackages: string[]; line: number } => {
      const el = textareaRef.current;
      let start = el?.selectionStart ?? value.length;
      let end = el?.selectionEnd ?? value.length;

      const beginDocIdx = value.indexOf('\\begin{document}');
      const endDocIdx = value.lastIndexOf('\\end{document}');
      const bodyStart = beginDocIdx !== -1 ? beginDocIdx + '\\begin{document}'.length : 0;
      const bodyEnd = endDocIdx !== -1 ? endDocIdx : value.length;

      // Guard against inserting math into the preamble when cursor is at initial index 0
      if (beginDocIdx !== -1 && (start < bodyStart || start > bodyEnd)) {
        const bibIdx = value.indexOf('\\begin{thebibliography}');
        const anchor = bibIdx !== -1 && bibIdx > bodyStart ? bibIdx : bodyEnd;
        let insertPos = anchor;
        while (insertPos > bodyStart && /[ \t]/.test(value[insertPos - 1])) {
          insertPos--;
        }
        start = insertPos;
        end = insertPos;
      }

      const trimmed = snippet.trim();
      const insideMath = Boolean(extractActiveMathAtCursor(value, start));
      const isSelfContainedMathEnv =
        /^\\begin\{(equation|align|gather|multline|subequations)\*?\}/.test(trimmed) ||
        /^\$/.test(trimmed) ||
        /^\\\[/.test(trimmed) ||
        /^\\(cite|eqref|ref)\{/.test(trimmed);

      let finalSnippet = snippet;
      if (!insideMath && !isSelfContainedMathEnv) {
        if (trimmed.includes('\n') || /^\\begin\{/.test(trimmed)) {
          finalSnippet = `\n\\begin{equation}\n${trimmed}\n\\end{equation}\n`;
        } else {
          finalSnippet = `$${trimmed}$`;
        }
      } else if (isSelfContainedMathEnv && trimmed.includes('\n')) {
        finalSnippet = `\n${trimmed}\n`;
      }

      const withSnippet = value.slice(0, start) + finalSnippet + value.slice(end);
      const preambleResult =
        requiredPackages.length > 0
          ? injectPackagesIntoPreamble(withSnippet, requiredPackages)
          : { updatedSource: withSnippet, injectedPackages: [] };

      const preambleDelta = preambleResult.updatedSource.length - withSnippet.length;
      const nextCaret = start + preambleDelta + finalSnippet.length;
      const nextLine = computeLineFromOffset(preambleResult.updatedSource, nextCaret);

      setActiveLine(nextLine);
      setCursorOffset(nextCaret);
      setFlashedLine(nextLine);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setFlashedLine(null), 1500);

      onChange(preambleResult.updatedSource, nextLine);

      if (el) {
        requestAnimationFrame(() => {
          el.focus();
          el.setSelectionRange(nextCaret, nextCaret);
        });
      }

      return {
        injectedPackages: preambleResult.injectedPackages,
        line: nextLine,
      };
    };

    const insertCitationAtBodyOrCursor = (citeTex: string) => {
      const el = textareaRef.current;
      if (!el) return;
      let start = el.selectionStart ?? value.length;
      let end = el.selectionEnd ?? value.length;

      // Guard against inserting \cite{...} into the preamble (index 0) or after \end{document}
      const beginDocIdx = value.indexOf('\\begin{document}');
      const endDocIdx = value.lastIndexOf('\\end{document}');
      const bodyStart = beginDocIdx !== -1 ? beginDocIdx + '\\begin{document}'.length : 0;
      const bodyEnd = endDocIdx !== -1 ? endDocIdx : value.length;

      if (beginDocIdx !== -1 && (start < bodyStart || start > bodyEnd)) {
        const bibIdx = value.indexOf('\\begin{thebibliography}');
        const anchor = bibIdx !== -1 && bibIdx > bodyStart ? bibIdx : bodyEnd;
        let insertPos = anchor;
        while (insertPos > bodyStart && /\s/.test(value[insertPos - 1])) {
          insertPos--;
        }
        start = insertPos;
        end = insertPos;
        const prefix = insertPos > bodyStart && !/\s/.test(value[insertPos - 1]) ? ' ' : '';
        const finalSnippet = `${prefix}${citeTex}`;
        const nextValue = value.slice(0, start) + finalSnippet + value.slice(end);
        const nextCaret = start + finalSnippet.length;
        const nextLine = computeLineFromOffset(nextValue, nextCaret);
        setActiveLine(nextLine);
        setCursorOffset(nextCaret);
        onChange(nextValue, nextLine);
        requestAnimationFrame(() => {
          el.focus();
          el.setSelectionRange(nextCaret, nextCaret);
        });
        return;
      }

      insertAtCursor(citeTex, 0);
    };

    const handleInsertSingleCitation = (key: string) => {
      insertCitationAtBodyOrCursor(`\\cite{${key}}`);
      setCitePickerOpen(false);
      setSelectedCiteKeys([]);
    };

    const handleToggleCiteKey = (key: string) => {
      setSelectedCiteKeys((prev) =>
        prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
      );
    };

    const handleInsertMultiCitations = () => {
      if (selectedCiteKeys.length === 0) return;
      const ordered = citationOptions
        .filter((c) => selectedCiteKeys.includes(c.key))
        .map((c) => c.key);
      const keysToInsert = ordered.length > 0 ? ordered : selectedCiteKeys;
      insertCitationAtBodyOrCursor(`\\cite{${keysToInsert.join(', ')}}`);
      setCitePickerOpen(false);
      setSelectedCiteKeys([]);
    };

    const insertProseInBodyOrCursor = (prose: string) => {
      if (!prose.trim()) return;
      const el = textareaRef.current;
      const beginDocIdx = value.indexOf('\\begin{document}');
      const endDocIdx = value.lastIndexOf('\\end{document}');
      const bodyStart = beginDocIdx !== -1 ? beginDocIdx + '\\begin{document}'.length : 0;
      const bodyEnd = endDocIdx !== -1 ? endDocIdx : value.length;
      const start = el?.selectionStart ?? value.length;

      if (beginDocIdx !== -1 && (start < bodyStart || start > bodyEnd)) {
        const bibIdx = value.indexOf('\\begin{thebibliography}');
        const anchor = bibIdx !== -1 && bibIdx > bodyStart ? bibIdx : bodyEnd;
        const nextVal = `${value.slice(0, anchor).trimEnd()}\n${prose}\n\n${value.slice(anchor)}`;
        const nextCaret = anchor + prose.length + 1;
        const nextLine = computeLineFromOffset(nextVal, nextCaret);
        setActiveLine(nextLine);
        setCursorOffset(nextCaret);
        onChange(nextVal, nextLine);
        return;
      }
      insertAtCursor(prose, 0);
    };

    // Main Editor Voice Dock Speech Recognition hook
    const editorVoiceSpeech = useSpeechRecognition({
      lang: voiceLang,
      continuous: true,
      onFinalSegment: (segment) => {
        if (!voiceAutoApplyRef.current || !segment.trim()) return;
        const mode = voiceModeRef.current;
        if (mode === 'command') {
          const cmd = parseVoiceWorkspaceCommand(segment);
          if (cmd && onVoiceCommand) {
            onVoiceCommand(cmd);
            setVoiceFeedback(`已自动执行：${cmd.label}`);
            editorVoiceSpeech.reset();
          }
        } else if (mode === 'prose') {
          const formatted = convertSpeechToProseLatex(segment);
          if (formatted) {
            insertProseInBodyOrCursor(formatted);
            setVoiceFeedback('已自动插入口述正文');
            editorVoiceSpeech.reset();
          }
        } else {
          const converted = convertSpeechToLatex(segment);
          if (converted.latex) {
            insertMathMacro(converted.latex, converted.requiredPackages);
            setVoiceFeedback('已自动插入口述公式');
            editorVoiceSpeech.reset();
          }
        }
      },
    });

    // Clear AI override whenever transcript changes
    useEffect(() => {
      setVoiceAiOverride(null);
    }, [editorVoiceSpeech.transcript, voiceMode]);

    // Stop voice mics when closing popovers/docks
    useEffect(() => {
      if (!voiceDockOpen) editorVoiceSpeech.stop();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [voiceDockOpen]);

    useEffect(() => {
      if (!citePickerOpen) citeVoiceSpeech.stop();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [citePickerOpen]);

    const voiceMathPreview = useMemo(() => {
      if (voiceMode !== 'math') return null;
      if (voiceAiOverride) {
        return {
          latex: voiceAiOverride.latex,
          displayMode: true,
          requiredPackages: voiceAiOverride.packages,
          matchedRules: ['ai-refined'],
        };
      }
      return convertSpeechToLatex(editorVoiceSpeech.transcript);
    }, [voiceMode, voiceAiOverride, editorVoiceSpeech.transcript]);

    const voiceMathHtml = useMemo(() => {
      if (!voiceMathPreview?.latex) return '';
      try {
        return katex.renderToString(voiceMathPreview.latex, {
          displayMode: voiceMathPreview.displayMode,
          throwOnError: false,
          strict: 'ignore',
          trust: false,
        });
      } catch {
        return '';
      }
    }, [voiceMathPreview]);

    const voiceProsePreview = useMemo(() => {
      if (voiceMode !== 'prose') return '';
      if (voiceAiOverride) return voiceAiOverride.latex;
      return convertSpeechToProseLatex(editorVoiceSpeech.transcript);
    }, [voiceMode, voiceAiOverride, editorVoiceSpeech.transcript]);

    const parsedVoiceCommand = useMemo(() => {
      if (voiceMode !== 'command') return null;
      return parseVoiceWorkspaceCommand(editorVoiceSpeech.transcript);
    }, [voiceMode, editorVoiceSpeech.transcript]);

    const handleEditorVoiceAiRefine = async () => {
      const clean = editorVoiceSpeech.transcript.trim();
      if (!clean) return;
      setVoiceAiLoading(true);
      setVoiceFeedback(null);
      try {
        const resp = await fetch('/api/latex/speech-to-latex', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcript: clean,
            mode: voiceMode === 'prose' ? 'prose' : 'math',
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          setVoiceFeedback(data?.error || 'AI 精修暂不可用，可直接插入实时转换结果');
          return;
        }
        if (typeof data.latex === 'string' && data.latex.trim()) {
          setVoiceAiOverride({
            latex: data.latex.trim(),
            packages: Array.isArray(data.requiredPackages) ? data.requiredPackages : ['amsmath'],
            note: data.explanation,
          });
          setVoiceFeedback(data.explanation || '已完成 AI 语义精修');
        }
      } catch {
        setVoiceFeedback('无法连接 AI 精修服务，已保留实时转写结果');
      } finally {
        setVoiceAiLoading(false);
      }
    };

    const handleApplyEditorVoice = () => {
      if (voiceMode === 'math') {
        const tex = voiceMathPreview?.latex?.trim();
        if (!tex) return;
        const res = insertMathMacro(tex, voiceMathPreview?.requiredPackages ?? ['amsmath']);
        const pkgHint =
          res.injectedPackages.length > 0
            ? `（已补全 ${res.injectedPackages.join(', ')}）`
            : '';
        setVoiceFeedback(`已插入第 ${res.line} 行${pkgHint}`);
        editorVoiceSpeech.reset();
        setVoiceAiOverride(null);
        return;
      }

      if (voiceMode === 'prose') {
        const prose = voiceProsePreview.trim();
        if (!prose) return;
        insertProseInBodyOrCursor(prose);
        setVoiceFeedback('已插入学术正文');
        editorVoiceSpeech.reset();
        setVoiceAiOverride(null);
        return;
      }

      if (voiceMode === 'command') {
        if (!parsedVoiceCommand) {
          setVoiceFeedback('未匹配到指令，试试说「重新编译」「跳转到第 25 行」或「插入引用 1」');
          return;
        }
        onVoiceCommand?.(parsedVoiceCommand);
        setVoiceFeedback(`已执行：${parsedVoiceCommand.label}`);
        editorVoiceSpeech.reset();
      }
    };

    const lineHeightPx = Math.round(fontSize * 1.65);

    const jumpToLine = useCallback(
      (lineNum: number, options?: JumpToLineOptions) => {
        const el = textareaRef.current;
        if (!el) return;
        const targetIdx = Math.max(0, Math.min(lines.length - 1, lineNum - 1));
        let lineStartOffset = 0;
        for (let i = 0; i < targetIdx; i++) {
          lineStartOffset += lines[i].length + 1;
        }
        const lineLen = lines[targetIdx]?.length ?? 0;
        const selStart =
          options?.colStart !== undefined
            ? lineStartOffset + Math.max(0, Math.min(lineLen, options.colStart))
            : lineStartOffset;
        const selEnd =
          options?.colEnd !== undefined
            ? lineStartOffset + Math.max(0, Math.min(lineLen, options.colEnd))
            : lineStartOffset + lineLen;

        markProgrammaticScroll(240);
        el.focus({ preventScroll: true });
        el.setSelectionRange(selStart, Math.max(selStart, selEnd));

        const visualRows = estimateVisualRowOffset(lines, targetIdx, el.clientWidth, fontSize);
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        const targetTop = Math.max(
          0,
          Math.min(maxScroll, visualRows * lineHeightPx - el.clientHeight * 0.34),
        );
        el.scrollTo({ top: targetTop, behavior: 'smooth' });
        if (gutterRef.current) {
          gutterRef.current.scrollTop = targetTop;
        }

        const resolvedLine = targetIdx + 1;
        setActiveLine(resolvedLine);
        setCursorOffset(selStart);
        onCursorLineChange?.(resolvedLine);

        if (options?.flash !== false) {
          setFlashedLine(resolvedLine);
          if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
          flashTimerRef.current = window.setTimeout(() => {
            setFlashedLine(null);
          }, 1500);
        }
      },
      [fontSize, lineHeightPx, lines, markProgrammaticScroll, onCursorLineChange],
    );

    const syncToSourceLine = useCallback(
      (lineNum: number) => {
        const el = textareaRef.current;
        if (!el) return;
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        if (maxScroll <= 0) return;

        const clamped = Math.max(1, Math.min(lines.length, lineNum));
        const ratio = lines.length > 1 ? (clamped - 1) / (lines.length - 1) : 0;
        const targetTop = Math.max(0, Math.min(maxScroll, ratio * maxScroll));

        if (Math.abs(el.scrollTop - targetTop) < 1.5) return;
        markProgrammaticScroll(160);
        el.scrollTop = targetTop;
        if (gutterRef.current) {
          gutterRef.current.scrollTop = targetTop;
        }
      },
      [lines.length, markProgrammaticScroll],
    );

    useImperativeHandle(
      ref,
      () => ({
        insertSnippet: insertAtCursor,
        insertMathMacro,
        jumpToLine,
        syncToSourceLine,
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [jumpToLine, syncToSourceLine, value],
    );

    const handleTextareaScroll = () => {
      const el = textareaRef.current;
      if (!el) return;
      if (gutterRef.current) {
        gutterRef.current.scrollTop = el.scrollTop;
      }
      if (isProgrammaticScrollRef.current) return;
      if (onScrollLineChange) {
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        const ratio = maxScroll > 0 ? el.scrollTop / maxScroll : 0;
        const mappedLine = 1 + ratio * Math.max(0, lines.length - 1);
        onScrollLineChange(mappedLine, lines.length);
      }
    };

    const updateActiveLine = () => {
      const el = textareaRef.current;
      if (!el) return;
      const offset = el.selectionStart ?? 0;
      setCursorOffset(offset);
      const line = computeLineFromOffset(el.value, offset);
      if (line !== activeLine) {
        setActiveLine(line);
        onCursorLineChange?.(line);
      }
    };

    const handleToggleComment = () => {
      const el = textareaRef.current;
      const start = el?.selectionStart ?? cursorOffset;
      const end = el?.selectionEnd ?? cursorOffset;
      const res = toggleLatexComment(value, start, end);
      const nextLine = computeLineFromOffset(res.nextValue, res.nextSelectionStart);
      setActiveLine(nextLine);
      setCursorOffset(res.nextSelectionStart);
      onChange(res.nextValue, nextLine);
      onToast?.(
        res.action === 'commented'
          ? `已注释 ${res.affectedLineCount} 行源码`
          : `已取消 ${res.affectedLineCount} 行注释`,
      );
      if (el) {
        requestAnimationFrame(() => {
          el.focus();
          el.setSelectionRange(res.nextSelectionStart, res.nextSelectionEnd);
        });
      }
    };

    const handleInsertFigureBlock = () => {
      const snippet = buildLatexFigureSnippet({
        imagePath: figImagePath,
        caption: figCaption,
        label: figLabel,
        width: figWidth,
      });
      const el = textareaRef.current;
      let start = el?.selectionStart ?? value.length;
      let end = el?.selectionEnd ?? value.length;

      const beginDocIdx = value.indexOf('\\begin{document}');
      const endDocIdx = value.lastIndexOf('\\end{document}');
      const bodyStart = beginDocIdx !== -1 ? beginDocIdx + '\\begin{document}'.length : 0;
      const bodyEnd = endDocIdx !== -1 ? endDocIdx : value.length;

      if (beginDocIdx !== -1 && (start < bodyStart || start > bodyEnd)) {
        const bibIdx = value.indexOf('\\begin{thebibliography}');
        const anchor = bibIdx !== -1 && bibIdx > bodyStart ? bibIdx : bodyEnd;
        start = anchor;
        end = anchor;
      }

      const wrapped = `\n${snippet}\n\n`;
      const withSnippet = value.slice(0, start) + wrapped + value.slice(end);
      const preambleResult = injectPackagesIntoPreamble(withSnippet, ['graphicx']);
      const delta = preambleResult.updatedSource.length - withSnippet.length;
      const nextCaret = start + delta + wrapped.length;
      const nextLine = computeLineFromOffset(preambleResult.updatedSource, nextCaret);

      setActiveLine(nextLine);
      setCursorOffset(nextCaret);
      setFlashedLine(nextLine);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setFlashedLine(null), 1500);
      onChange(preambleResult.updatedSource, nextLine);
      setImagePickerOpen(false);
      const pkgNote =
        preambleResult.injectedPackages.length > 0 ? '（已自动引入 graphicx 宏包）' : '';
      onToast?.(`已插入图片环境 ${buildSafeFigureLabel(figLabel || figImagePath)}${pkgNote}`);
      window.setTimeout(() => onSyncToPreview?.(nextLine), 80);
    };

    const handleInsertFigureRef = (label: string, num: number) => {
      insertCitationAtBodyOrCursor(`图~\\ref{${label}}`);
      setImagePickerOpen(false);
      onToast?.(`已插入图片引用：图 ${num} (\\ref{${label}})`);
    };

    const handleApplyTranslation = (mode: 'replace' | 'append') => {
      const translated = translateOutput.trim();
      if (!translated) return;

      const el = textareaRef.current;
      let targetStart = translateRange?.start ?? el?.selectionStart ?? value.length;
      let targetEnd = translateRange?.end ?? el?.selectionEnd ?? value.length;

      // Guard range bounds in case document changed slightly
      targetStart = Math.max(0, Math.min(value.length, targetStart));
      targetEnd = Math.max(targetStart, Math.min(value.length, targetEnd));

      let nextValue: string;
      let nextCaret: number;
      if (mode === 'replace') {
        nextValue = value.slice(0, targetStart) + translated + value.slice(targetEnd);
        nextCaret = targetStart + translated.length;
      } else {
        const insertion = `\n\n${translated}`;
        nextValue = value.slice(0, targetEnd) + insertion + value.slice(targetEnd);
        nextCaret = targetEnd + insertion.length;
      }

      const nextLine = computeLineFromOffset(nextValue, nextCaret);
      setActiveLine(nextLine);
      setCursorOffset(nextCaret);
      setTranslateRange({ start: targetStart, end: nextCaret });
      setFlashedLine(nextLine);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setFlashedLine(null), 1500);
      onChange(nextValue, nextLine);
      onToast?.(mode === 'replace' ? '已将译文替换写入源码并更新预览' : '已将对照译文插入原文下方');
      if (el) {
        requestAnimationFrame(() => {
          el.focus();
          el.setSelectionRange(targetStart, nextCaret);
        });
      }
      window.setTimeout(() => onSyncToPreview?.(nextLine), 80);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;

      // Smart comment toggle: Ctrl+/ or Cmd+/
      if ((e.metaKey || e.ctrlKey) && e.key === '/') {
        e.preventDefault();
        handleToggleComment();
        return;
      }
      // Overleaf shortcut: Ctrl+Enter / Cmd+Enter to recompile
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        onCompileNow?.();
        return;
      }
      // Forward SyncTeX shortcut: Ctrl+J / Cmd+J to jump preview to current line
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        const ln = computeLineFromOffset(value, start);
        onSyncToPreview?.(ln);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        onQuickSave?.();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        insertAtCursor('\\textbf{}', 1);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        insertAtCursor('\\textit{}', 1);
        return;
      }

      // Soft Tab indentation
      if (e.key === 'Tab') {
        e.preventDefault();
        const nextVal = value.slice(0, start) + '  ' + value.slice(end);
        const nextLine = computeLineFromOffset(nextVal, start + 2);
        setCursorOffset(start + 2);
        onChange(nextVal, nextLine);
        requestAnimationFrame(() => {
          el.setSelectionRange(start + 2, start + 2);
        });
        return;
      }

      // Auto-pair braces when wrapping or typing '{'
      if (e.key === '{' && start === end) {
        const nextChar = value[start] ?? '';
        if (!nextChar || /[\s)\].,;:]/.test(nextChar)) {
          e.preventDefault();
          const nextVal = value.slice(0, start) + '{}' + value.slice(end);
          const nextLine = computeLineFromOffset(nextVal, start + 1);
          setCursorOffset(start + 1);
          onChange(nextVal, nextLine);
          requestAnimationFrame(() => {
            el.setSelectionRange(start + 1, start + 1);
          });
        }
      }
    };

    useEffect(() => {
      if (textareaRef.current && gutterRef.current) {
        gutterRef.current.scrollTop = textareaRef.current.scrollTop;
      }
    }, [fontSize]);

    const selectedNumsPreview = citationOptions
      .filter((c) => selectedCiteKeys.includes(c.key))
      .map((c) => c.num)
      .join(', ');

    return (
      <section
        aria-label="LaTeX 源码编辑器"
        className="relative flex flex-col h-full min-w-0 lumina-glass border-r border-slate-200/70 dark:border-white/[0.08]"
      >
        {/* Clean single-row LaTeX Snippet Ribbon + Citation Inserter + Forward SyncTeX */}
        <div className="relative flex items-center gap-1 px-3 py-2 border-b border-slate-200/70 dark:border-white/[0.08] shrink-0">
          {/* Pinned Citation Inserter trigger */}
          <div ref={citePopoverRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setCitePickerOpen((v) => !v)}
              aria-expanded={citePickerOpen}
              aria-label="插入参考文献引用编号"
              title="按编号选择并插入参考文献引用 \\cite{...}"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                citePickerOpen
                  ? 'text-white shadow-xs'
                  : 'border border-slate-200/90 dark:border-white/[0.12] text-slate-800 dark:text-slate-100 hover:bg-slate-900/6 dark:hover:bg-white/[0.08]'
              }`}
              style={citePickerOpen ? { backgroundColor: 'var(--accent)' } : undefined}
            >
              <BookmarkPlus
                className="w-3.5 h-3.5 text-[var(--accent)]"
                style={citePickerOpen ? { color: '#ffffff' } : undefined}
              />
              <span>
                插入引用{citationOptions.length > 0 ? ` (${citationOptions.length})` : ''}
              </span>
            </button>

            {/* Floating Numbered Citation Picker Popover */}
            {citePickerOpen && (
              <div
                role="dialog"
                aria-label="选择参考文献编号插入"
                className="absolute left-0 top-full mt-2 z-40 w-[360px] max-w-[90vw] rounded-xl bg-white dark:bg-[#0b101d] border border-slate-200/90 dark:border-white/12 shadow-2xl overflow-hidden"
              >
                <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-200/70 dark:border-white/10">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    选择参考文献编号插入
                  </span>
                  <button
                    type="button"
                    onClick={() => setCitePickerOpen(false)}
                    aria-label="关闭引用选择面板"
                    className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {citationOptions.length === 0 ? (
                  <div className="p-5 text-center space-y-2.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      当前论文与文献库中暂无可引用的参考文献编号。
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setCitePickerOpen(false);
                        onOpenReferenceManager?.();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>打开文献库导入文件夹</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="p-2.5 border-b border-slate-200/60 dark:border-white/[0.08]">
                      <div className="relative flex items-center">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={citeQuery}
                          onChange={(e) => setCiteQuery(e.target.value)}
                          aria-label="搜索参考文献编号或标题"
                          placeholder="输入编号（如 1）、作者或标题筛选..."
                          className="w-full pl-8 pr-8 py-1.5 rounded-md text-xs border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[var(--accent)]"
                        />
                        <button
                          type="button"
                          onClick={citeVoiceSpeech.toggle}
                          aria-label="语音筛选参考文献"
                          title={citeVoiceSpeech.listening ? '停止语音筛选' : '语音筛选参考文献'}
                          className={`absolute right-1.5 p-1 rounded transition-colors cursor-pointer ${
                            citeVoiceSpeech.listening
                              ? 'bg-rose-500 text-white animate-pulse'
                              : 'text-slate-400 hover:text-[var(--accent)]'
                          }`}
                        >
                          {citeVoiceSpeech.listening ? (
                            <MicOff className="w-3 h-3" />
                          ) : (
                            <Mic className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>

                    <ul className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.06]">
                      {filteredCitations.map((item) => {
                        const checked = selectedCiteKeys.includes(item.key);
                        return (
                          <li
                            key={item.key}
                            className="flex items-start gap-2.5 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleCiteKey(item.key)}
                              aria-label={`勾选参考文献 [${item.num}]`}
                              className="mt-1 rounded border-slate-300 dark:border-white/20 accent-[var(--accent)] cursor-pointer shrink-0"
                            />
                            <button
                              type="button"
                              onClick={() => handleInsertSingleCitation(item.key)}
                              className="flex-1 min-w-0 text-left cursor-pointer group"
                            >
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold tabular-nums shrink-0"
                                  style={{
                                    backgroundColor: 'var(--accent-soft)',
                                    color: 'var(--accent)',
                                  }}
                                >
                                  [{item.num}]
                                </span>
                                <span className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate group-hover:text-[var(--accent)] transition-colors">
                                  {item.title}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {item.authorLabel}
                                {item.year ? ` · ${item.year}` : ''} ·{' '}
                                <span className="font-mono opacity-80">{item.key}</span>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleInsertSingleCitation(item.key)}
                              aria-label={`插入编号 [${item.num}]`}
                              className="px-2 py-1 rounded text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors shrink-0 cursor-pointer"
                            >
                              插入
                            </button>
                          </li>
                        );
                      })}
                      {filteredCitations.length === 0 && (
                        <li className="py-6 text-center text-xs text-slate-400">
                          无匹配参考文献
                        </li>
                      )}
                    </ul>

                    <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-slate-200/70 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]">
                      <button
                        type="button"
                        onClick={() => {
                          setCitePickerOpen(false);
                          onOpenReferenceManager?.();
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-[var(--accent)] transition-colors cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>管理文献文件夹 / IEEE</span>
                      </button>

                      {selectedCiteKeys.length > 0 && (
                        <button
                          type="button"
                          onClick={handleInsertMultiCitations}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium text-white cursor-pointer"
                          style={{ backgroundColor: 'var(--accent)' }}
                        >
                          <Check className="w-3 h-3" />
                          <span>合并插入 [{selectedNumsPreview}]</span>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Forward SyncTeX trigger: jump preview to current editor line */}
          {onSyncToPreview && (
            <button
              type="button"
              onClick={() => onSyncToPreview(activeLine)}
              aria-label="定位到右侧预览位置"
              title="将右侧预览定位到当前光标所在行 (Ctrl+J / 点击行号)"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-900/6 dark:hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span className="hidden xl:inline">定位</span>
            </button>
          )}

          {/* One-Click Line/Block Comment Toggle (Ctrl+/) */}
          <button
            type="button"
            data-testid="editor-comment-btn"
            onClick={handleToggleComment}
            aria-label="一键注释或取消注释选中行"
            title="一键注释 / 取消注释当前行或选中段落 (Ctrl+/)"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-900/6 dark:hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MessageSquareCode className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="hidden sm:inline">注释</span>
          </button>

          {/* Image Inserter & Figure Reference Popover */}
          <div ref={imagePopoverRef} className="relative shrink-0">
            <input
              ref={imageFileInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.svg,.gif,image/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file && onUploadImageAsset) {
                  const asset = onUploadImageAsset(file);
                  if (asset) {
                    setFigImagePath(asset.path);
                    setFigLabel(buildSafeFigureLabel(asset.name));
                    setFigCaption(asset.name.replace(/\.[^.]+$/, ''));
                  }
                }
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              data-testid="editor-image-btn"
              onClick={() => {
                setImagePickerOpen((v) => !v);
                setCitePickerOpen(false);
              }}
              aria-expanded={imagePickerOpen}
              aria-label="插入或引用图片"
              title="上传并插入 LaTeX 图片环境，或一键引用已有图表 \\ref{fig:...}"
              className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                imagePickerOpen
                  ? 'text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-900/6 dark:hover:bg-white/[0.08]'
              }`}
              style={imagePickerOpen ? { backgroundColor: 'var(--accent)' } : undefined}
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">图片</span>
            </button>

            {imagePickerOpen && (
              <div
                role="dialog"
                data-testid="editor-image-popover"
                aria-label="插入与引用图片"
                className="absolute left-0 top-full mt-2 z-40 w-[360px] max-w-[92vw] rounded-xl bg-white dark:bg-[#0b101d] border border-slate-200/90 dark:border-white/12 shadow-2xl overflow-hidden"
              >
                <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200/70 dark:border-white/10">
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.06]">
                    <button
                      type="button"
                      data-testid="image-tab-insert"
                      onClick={() => setImageTab('insert')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        imageTab === 'insert'
                          ? 'text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                      style={imageTab === 'insert' ? { backgroundColor: 'var(--accent)' } : undefined}
                    >
                      插入图片
                    </button>
                    <button
                      type="button"
                      data-testid="image-tab-ref"
                      onClick={() => setImageTab('ref')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        imageTab === 'ref'
                          ? 'text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                      style={imageTab === 'ref' ? { backgroundColor: 'var(--accent)' } : undefined}
                    >
                      引用文中图 ({documentFigures.length})
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setImagePickerOpen(false)}
                    aria-label="关闭图片面板"
                    className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {imageTab === 'insert' ? (
                  <div className="p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => imageFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-dashed border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-90 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>上传本地图片即时预览</span>
                      </button>
                      <span className="text-[10px] text-slate-400">PNG / JPG / SVG / WebP</span>
                    </div>

                    {workspaceImages.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          已载入图片素材（点击选用）：
                        </div>
                        <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                          {workspaceImages.map((img) => (
                            <button
                              key={img.path}
                              type="button"
                              onClick={() => {
                                setFigImagePath(img.path);
                                setFigLabel(buildSafeFigureLabel(img.name));
                              }}
                              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] border transition-colors cursor-pointer ${
                                figImagePath === img.path
                                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              <img
                                src={img.objectUrl}
                                alt={img.name}
                                className="w-4 h-4 rounded object-cover shrink-0"
                              />
                              <span className="font-mono truncate max-w-[120px]">{img.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      <input
                        type="text"
                        data-testid="figure-path-input"
                        value={figImagePath}
                        onChange={(e) => setFigImagePath(e.target.value)}
                        placeholder="图片路径（如 figures/arch.png 或 https://...）"
                        className="w-full px-2.5 py-1.5 rounded-md text-xs font-mono border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-white/[0.04] text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)]"
                      />
                      <input
                        type="text"
                        data-testid="figure-caption-input"
                        value={figCaption}
                        onChange={(e) => setFigCaption(e.target.value)}
                        placeholder="图片标题 \\caption{...}"
                        className="w-full px-2.5 py-1.5 rounded-md text-xs border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-white/[0.04] text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)]"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          data-testid="figure-label-input"
                          value={figLabel}
                          onChange={(e) => setFigLabel(e.target.value)}
                          placeholder="标签 fig:name"
                          className="px-2.5 py-1.5 rounded-md text-xs font-mono border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-white/[0.04] text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)]"
                        />
                        <select
                          value={figWidth}
                          onChange={(e) => setFigWidth(e.target.value)}
                          aria-label="图片宽度"
                          className="px-2 py-1.5 rounded-md text-xs font-mono border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-[#070b15] text-slate-800 dark:text-slate-100"
                        >
                          <option value="0.6\\textwidth">0.6\textwidth</option>
                          <option value="0.85\\textwidth">0.85\textwidth</option>
                          <option value="1.0\\textwidth">1.0\textwidth</option>
                          <option value="0.9\\columnwidth">0.9\columnwidth</option>
                        </select>
                      </div>
                    </div>

                    <button
                      type="button"
                      data-testid="insert-figure-block-btn"
                      onClick={handleInsertFigureBlock}
                      className="w-full py-1.5 rounded-lg text-xs font-medium text-white shadow-xs hover:opacity-90 cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      插入图片环境 (\begin&#123;figure&#125;)
                    </button>
                  </div>
                ) : (
                  <div className="p-2 max-h-60 overflow-y-auto">
                    {documentFigures.length === 0 ? (
                      <div className="py-6 px-3 text-center space-y-2">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          当前文档尚无带 \label&#123;fig:...&#125; 的图片环境。
                        </p>
                        <button
                          type="button"
                          onClick={() => setImageTab('insert')}
                          className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          去插入第一张图片 →
                        </button>
                      </div>
                    ) : (
                      <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                        {documentFigures.map((fig) => (
                          <li
                            key={`${fig.label}-${fig.line}`}
                            className="flex items-center justify-between gap-2 px-2 py-2 hover:bg-slate-50 dark:hover:bg-white/[0.04] rounded-md"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold"
                                  style={{
                                    backgroundColor: 'var(--accent-soft)',
                                    color: 'var(--accent)',
                                  }}
                                >
                                  图 {fig.num}
                                </span>
                                <span className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                                  {fig.caption}
                                </span>
                              </div>
                              <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                \ref&#123;{fig.label}&#125; · L{fig.line}
                              </div>
                            </div>
                            <button
                              type="button"
                              data-testid={`insert-fig-ref-${fig.num}`}
                              onClick={() => handleInsertFigureRef(fig.label, fig.num)}
                              className="px-2 py-1 rounded text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] shrink-0 cursor-pointer"
                            >
                              引用
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Real-Time Academic Translation & Replace Dock trigger */}
          <button
            type="button"
            data-testid="editor-translate-btn"
            onClick={() => {
              const nextOpen = !translateDockOpen;
              setTranslateDockOpen(nextOpen);
              if (nextOpen) {
                setVoiceDockOpen(false);
                captureSelectionOrParagraph();
              }
            }}
            aria-expanded={translateDockOpen}
            aria-label="打开实时学术翻译并替换写入台"
            title="中英学术实时翻译（保留公式与 LaTeX 命令），支持一键替换写入源码"
            className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              translateDockOpen
                ? 'text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-900/6 dark:hover:bg-white/[0.08]'
            }`}
            style={translateDockOpen ? { backgroundColor: 'var(--accent)' } : undefined}
          >
            <Languages className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">翻译</span>
          </button>

          {/* Voice Dictation & Command Dock trigger */}
          <button
            type="button"
            data-testid="editor-voice-btn"
            onClick={() => {
              const nextOpen = !voiceDockOpen;
              setVoiceDockOpen(nextOpen);
              if (nextOpen) setTranslateDockOpen(false);
            }}
            aria-expanded={voiceDockOpen}
            aria-label="打开语音公式听写与指令台"
            title="Web Speech 实时语音说公式、口述正文与免提语音指令"
            className={`relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              voiceDockOpen || editorVoiceSpeech.listening
                ? 'text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-900/6 dark:hover:bg-white/[0.08]'
            }`}
            style={
              editorVoiceSpeech.listening
                ? { backgroundColor: '#e11d48' }
                : voiceDockOpen
                  ? { backgroundColor: 'var(--accent)' }
                  : undefined
            }
          >
            <Mic className={`w-3.5 h-3.5 ${editorVoiceSpeech.listening ? 'animate-pulse' : ''}`} />
            <span className="hidden md:inline">
              {editorVoiceSpeech.listening ? '聆听中' : '语音'}
            </span>
          </button>

          <div aria-hidden="true" className="w-px h-4 bg-slate-200/80 dark:bg-white/10 mx-1 shrink-0" />

          {/* Scrollable Quick LaTeX Snippets */}
          <div className="flex items-center gap-1 overflow-x-auto min-w-0">
            {SNIPPETS.map((item) => (
              <button
                key={item.label}
                type="button"
                title={item.title}
                onClick={() => insertAtCursor(item.snippet, item.cursorOffset ?? 0)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-900/6 dark:hover:bg-white/[0.07] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Code Surface with Clickable SyncTeX Line Numbers + Live Math Loupe */}
        <div className="relative flex-1 flex min-h-0 overflow-hidden">
          <div
            ref={gutterRef}
            className="w-12 shrink-0 overflow-hidden py-4 pr-2 pl-1 text-right select-none border-r border-slate-200/60 dark:border-white/[0.06] bg-slate-50/40 dark:bg-black/20 font-mono tabular-nums"
            style={{ fontSize: `${Math.max(11, fontSize - 2)}px`, lineHeight: `${lineHeightPx}px` }}
          >
            {lines.map((_, i) => {
              const ln = i + 1;
              const diag = errorLineMap.get(ln);
              const isCurrent = ln === activeLine;
              const isFlashed = ln === flashedLine;
              return (
                <button
                  key={ln}
                  type="button"
                  tabIndex={-1}
                  aria-label={`定位预览至第 ${ln} 行`}
                  title={`点击在右侧预览高亮第 ${ln} 行对应区域`}
                  onClick={() => {
                    setActiveLine(ln);
                    onCursorLineChange?.(ln);
                    onSyncToPreview?.(ln);
                  }}
                  className={`w-full flex items-center justify-end gap-1 pr-1 rounded-sm transition-colors cursor-pointer hover:text-[var(--accent)] ${
                    isFlashed
                      ? 'editor-line-flash text-[var(--accent)] font-bold'
                      : diag
                        ? diag.severity === 'error'
                          ? 'text-red-500 dark:text-red-400 font-semibold'
                          : 'text-amber-600 dark:text-amber-400 font-medium'
                        : isCurrent
                          ? 'text-slate-900 dark:text-white font-semibold bg-[var(--accent-soft)]'
                          : 'text-slate-400 dark:text-slate-600'
                  }`}
                  style={{ height: `${lineHeightPx}px` }}
                >
                  {diag && <AlertCircle className="w-3 h-3 shrink-0" />}
                  <span>{ln}</span>
                </button>
              );
            })}
          </div>

          <textarea
            ref={textareaRef}
            data-testid="latex-editor-textarea"
            aria-label="LaTeX 源码输入区"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={value}
            onScroll={handleTextareaScroll}
            onClick={updateActiveLine}
            onKeyUp={updateActiveLine}
            onKeyDown={handleKeyDown}
            onChange={(e) => {
              const nextVal = e.target.value;
              const offset = e.target.selectionStart ?? 0;
              const line = computeLineFromOffset(nextVal, offset);
              setActiveLine(line);
              setCursorOffset(offset);
              onChange(nextVal, line);
            }}
            className="flex-1 h-full w-full resize-none bg-transparent py-4 px-4 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none overflow-auto font-mono"
            style={{
              fontSize: `${fontSize}px`,
              lineHeight: `${lineHeightPx}px`,
              tabSize: 2,
            }}
            placeholder="在此编写 LaTeX 源码，支持中文与 KaTeX 数学公式实时编译..."
          />

          {/* Clever Feature: Live Math Loupe floating instant KaTeX preview when editing a formula */}
          {activeMath && activeMathHtml && (
            <div
              data-testid="live-math-loupe"
              className="no-print absolute right-3 bottom-3 z-20 max-w-[min(420px,82%)] rounded-xl bg-white/95 dark:bg-[#0b1120]/94 backdrop-blur-md border border-slate-200/90 dark:border-white/15 shadow-2xl px-3.5 py-2.5"
            >
              <div className="flex items-center justify-between gap-3 mb-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-1.5">
                  <Sigma className="w-3 h-3 text-[var(--accent)]" />
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    公式即时放大镜
                  </span>
                  <span className="font-mono opacity-75">
                    {activeMath.envName} · L{activeMath.startLine}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {onSyncToPreview && (
                    <button
                      type="button"
                      onClick={() => onSyncToPreview(activeMath.startLine)}
                      title="在右侧预览高亮该公式"
                      className="px-1.5 py-0.5 rounded text-[10px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                    >
                      定位
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMathLoupeEnabled(false)}
                    aria-label="收起公式即时预览"
                    className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div
                className="latex-paper text-slate-900 dark:text-slate-100 overflow-x-auto max-h-32 py-0.5"
                style={{ color: 'inherit', fontSize: '13.5px' }}
                dangerouslySetInnerHTML={{ __html: activeMathHtml }}
              />
            </div>
          )}

          {/* Floating Voice Dictation & Hands-Free Command Dock */}
          {voiceDockOpen && (
            <div
              data-testid="editor-voice-dock"
              role="region"
              aria-label="语音公式听写与指令台"
              className="no-print absolute right-3 top-3 z-30 w-[min(420px,calc(100%-24px))] rounded-2xl bg-white/97 dark:bg-[#0b1120]/96 backdrop-blur-xl border border-slate-200/90 dark:border-white/15 shadow-2xl overflow-hidden"
            >
              {/* Dock Header + Mode Switcher */}
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-200/75 dark:border-white/[0.08]">
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.06]">
                  {(
                    [
                      { id: 'math', label: '公式听写', icon: Sigma },
                      { id: 'prose', label: '正文听写', icon: FileText },
                      { id: 'command', label: '语音指令', icon: Terminal },
                    ] as const
                  ).map((m) => {
                    const Icon = m.icon;
                    const active = voiceMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        data-testid={`editor-voice-mode-${m.id}`}
                        onClick={() => {
                          setVoiceMode(m.id);
                          setVoiceFeedback(null);
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                        }`}
                        style={active ? { backgroundColor: 'var(--accent)' } : undefined}
                      >
                        <Icon className="w-3 h-3" />
                        <span>{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      editorVoiceSpeech.stop();
                      setVoiceLang((l) => (l === 'zh-CN' ? 'en-US' : 'zh-CN'));
                    }}
                    title="切换语音识别语言"
                    className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 dark:bg-white/[0.07] text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    {voiceLang === 'zh-CN' ? '中文' : 'EN'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoiceDockOpen(false)}
                    aria-label="关闭语音听写台"
                    className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="p-3.5 space-y-2.5">
                {/* Live Mic Control Row */}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="editor-voice-mic-btn"
                    onClick={editorVoiceSpeech.toggle}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white transition-all cursor-pointer ${
                      editorVoiceSpeech.listening
                        ? 'bg-rose-600 hover:bg-rose-500 ring-2 ring-rose-500/30'
                        : 'hover:opacity-90'
                    }`}
                    style={
                      !editorVoiceSpeech.listening ? { backgroundColor: 'var(--accent)' } : undefined
                    }
                  >
                    {editorVoiceSpeech.listening ? (
                      <>
                        <MicOff className="w-3.5 h-3.5" />
                        <span>停止聆听</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5" />
                        <span>开始语音识别</span>
                      </>
                    )}
                  </button>

                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 select-none cursor-pointer">
                    <input
                      type="checkbox"
                      checked={voiceAutoApply}
                      onChange={(e) => setVoiceAutoApply(e.target.checked)}
                      className="rounded border-slate-300 dark:border-white/20 accent-[var(--accent)] cursor-pointer"
                    />
                    <span>说完自动{voiceMode === 'command' ? '执行' : '插入'}</span>
                  </label>
                </div>

                {/* Live Spoken Transcript Input */}
                <textarea
                  data-testid="editor-voice-input"
                  value={editorVoiceSpeech.transcript}
                  onChange={(e) => editorVoiceSpeech.setManualTranscript(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleApplyEditorVoice();
                    }
                  }}
                  rows={2}
                  placeholder={
                    voiceMode === 'math'
                      ? '说出数学公式，如「从 0 到 无穷 对 e 的负 x 平方 积分」...'
                      : voiceMode === 'prose'
                        ? '口述学术正文，支持「新建章节 ...」「加粗 ...」「公式 ... 结束」...'
                        : '说出操控指令，如「重新编译」「跳转到第 25 行」「插入引用 1」「夜读模式」...'
                  }
                  className="w-full rounded-lg px-2.5 py-2 text-xs bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.1] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[var(--accent)] resize-none"
                />

                {editorVoiceSpeech.error && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400 leading-snug">
                    {editorVoiceSpeech.error}
                  </p>
                )}

                {/* Mode-Specific Live Preview */}
                {voiceMode === 'math' && voiceMathPreview?.latex && (
                  <div className="rounded-lg bg-slate-50 dark:bg-[#070b14] border border-slate-200/75 dark:border-white/[0.08] p-2.5 space-y-1.5">
                    {voiceMathHtml && (
                      <div
                        data-testid="editor-voice-math-preview"
                        className="overflow-x-auto text-center text-slate-900 dark:text-slate-100 py-1"
                        dangerouslySetInnerHTML={{ __html: voiceMathHtml }}
                      />
                    )}
                    <code className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {voiceMathPreview.latex}
                    </code>
                  </div>
                )}

                {voiceMode === 'prose' && voiceProsePreview && (
                  <div className="rounded-lg bg-slate-50 dark:bg-[#070b14] border border-slate-200/75 dark:border-white/[0.08] p-2.5">
                    <div className="text-[10px] text-slate-400 mb-1">格式化 LaTeX 预览</div>
                    <pre className="text-[11px] font-mono text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-all max-h-20 overflow-y-auto">
                      {voiceProsePreview}
                    </pre>
                  </div>
                )}

                {voiceMode === 'command' && (
                  <div className="space-y-2">
                    {parsedVoiceCommand ? (
                      <div
                        data-testid="editor-voice-command-match"
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-emerald-500/12 border border-emerald-500/25 text-xs text-emerald-700 dark:text-emerald-300"
                      >
                        <span>已识别指令：{parsedVoiceCommand.label}</span>
                        <CornerDownLeft className="w-3.5 h-3.5 opacity-75" />
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {['重新编译', '跳转到第 25 行', '插入引用 1', '夜读模式', '打开公式速查'].map(
                          (sample) => (
                            <button
                              key={sample}
                              type="button"
                              onClick={() => editorVoiceSpeech.setManualTranscript(sample)}
                              className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06] text-[10px] text-slate-600 dark:text-slate-300 hover:text-[var(--accent)] cursor-pointer"
                            >
                              「{sample}」
                            </button>
                          ),
                        )}
                      </div>
                    )}
                  </div>
                )}

                {voiceFeedback && (
                  <p
                    data-testid="editor-voice-feedback"
                    className="text-[11px] text-emerald-600 dark:text-emerald-400"
                  >
                    {voiceFeedback}
                  </p>
                )}

                {/* Action Footer */}
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-white/[0.07]">
                  {voiceMode !== 'command' ? (
                    <button
                      type="button"
                      disabled={voiceAiLoading || !editorVoiceSpeech.transcript.trim()}
                      onClick={handleEditorVoiceAiRefine}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-slate-200 hover:opacity-90 disabled:opacity-40 cursor-pointer"
                    >
                      {voiceAiLoading ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Wand2 className="w-3 h-3 text-amber-500" />
                      )}
                      <span>{voiceMode === 'prose' ? 'AI 润色' : 'AI 精修'}</span>
                    </button>
                  ) : (
                    <span className="text-[10px] text-slate-400">按 Enter 立即执行</span>
                  )}

                  <button
                    type="button"
                    data-testid="editor-voice-apply-btn"
                    disabled={
                      voiceMode === 'command'
                        ? !parsedVoiceCommand
                        : !editorVoiceSpeech.transcript.trim()
                    }
                    onClick={handleApplyEditorVoice}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white shadow-xs hover:opacity-90 disabled:opacity-40 cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <span>
                      {voiceMode === 'math'
                        ? '插入公式'
                        : voiceMode === 'prose'
                          ? '插入正文'
                          : '执行指令'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Floating Real-Time Academic Translation & Write-Back Dock */}
          {translateDockOpen && (
            <div
              data-testid="editor-translate-dock"
              role="region"
              aria-label="学术实时翻译与替换台"
              className="no-print absolute right-3 top-3 z-30 w-[min(450px,calc(100%-24px))] rounded-2xl bg-white/97 dark:bg-[#0b1120]/96 backdrop-blur-xl border border-slate-200/90 dark:border-white/15 shadow-2xl overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-200/75 dark:border-white/[0.08]">
                <div className="flex items-center gap-1.5">
                  <Languages className="w-4 h-4 text-[var(--accent)]" />
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    学术实时翻译（保留公式）
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={captureSelectionOrParagraph}
                    className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/[0.08] text-[10.5px] text-slate-600 dark:text-slate-300 hover:text-[var(--accent)] cursor-pointer"
                  >
                    抓取选中/当前段
                  </button>
                  <button
                    type="button"
                    onClick={() => setTranslateDockOpen(false)}
                    aria-label="关闭学术翻译台"
                    className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="p-3.5 space-y-2.5">
                {/* Direction & Tone controls */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.06]">
                    {(
                      [
                        { id: 'auto', label: '自动中↔英' },
                        { id: 'zh2en', label: '中 → 英' },
                        { id: 'en2zh', label: '英 → 中' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTranslateDirection(opt.id)}
                        className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                          translateDirection === opt.id
                            ? 'text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                        style={
                          translateDirection === opt.id
                            ? { backgroundColor: 'var(--accent)' }
                            : undefined
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={translateTone}
                      onChange={(e) =>
                        setTranslateTone(e.target.value as 'academic' | 'polish' | 'concise')
                      }
                      aria-label="翻译文风"
                      className="px-2 py-1 rounded-md text-[11px] bg-slate-100 dark:bg-[#070b15] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200"
                    >
                      <option value="academic">学术严谨</option>
                      <option value="polish">顶刊润色</option>
                      <option value="concise">精炼表达</option>
                    </select>
                    <label className="inline-flex items-center gap-1 text-[10.5px] text-slate-500 dark:text-slate-400 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={translateLiveAuto}
                        onChange={(e) => setTranslateLiveAuto(e.target.checked)}
                        className="rounded border-slate-300 dark:border-white/20 accent-[var(--accent)] cursor-pointer"
                      />
                      <span>实时</span>
                    </label>
                  </div>
                </div>

                {/* Source input */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                    <span>待翻译 LaTeX 原文</span>
                    {translateRange && (
                      <span className="font-mono">
                        选区 {translateRange.start}–{translateRange.end}
                      </span>
                    )}
                  </div>
                  <textarea
                    data-testid="translate-source-input"
                    value={translateSource}
                    onChange={(e) => setTranslateSource(e.target.value)}
                    rows={3}
                    placeholder="选中源码段落或在此输入待翻译内容（公式与 \\cite/\\ref 将自动保留）..."
                    className="w-full rounded-lg px-2.5 py-2 text-xs font-mono bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.1] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[var(--accent)] resize-none"
                  />
                </div>

                {/* Translated output */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-slate-400">
                      {translateLoading ? '正在实时翻译...' : '译文结果（可直接微调后写入）'}
                    </span>
                    {translateLoading && (
                      <Loader2 className="w-3 h-3 animate-spin text-[var(--accent)]" />
                    )}
                  </div>
                  <textarea
                    data-testid="translate-output-textarea"
                    value={translateOutput}
                    onChange={(e) => setTranslateOutput(e.target.value)}
                    rows={3}
                    placeholder="译文将在此实时生成..."
                    className="w-full rounded-lg px-2.5 py-2 text-xs font-mono bg-slate-50 dark:bg-[#070b14] border border-slate-200/80 dark:border-white/[0.1] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[var(--accent)] resize-none"
                  />
                  {translateMeta && (
                    <p className="text-[10.5px] text-emerald-600 dark:text-emerald-400 leading-snug">
                      {translateMeta}
                    </p>
                  )}
                  {translateError && (
                    <p className="text-[10.5px] text-amber-600 dark:text-amber-400 leading-snug">
                      {translateError}
                    </p>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-white/[0.07]">
                  <button
                    type="button"
                    data-testid="translate-run-btn"
                    disabled={translateLoading || !translateSource.trim()}
                    onClick={() => runRealtimeTranslation()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-slate-200 hover:opacity-90 disabled:opacity-40 cursor-pointer"
                  >
                    {translateLoading ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Languages className="w-3 h-3 text-[var(--accent)]" />
                    )}
                    <span>立即翻译</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="translate-append-btn"
                      disabled={!translateOutput.trim()}
                      onClick={() => handleApplyTranslation('append')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-slate-200 dark:border-white/12 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowDownToLine className="w-3 h-3" />
                      <span>对照插入</span>
                    </button>
                    <button
                      type="button"
                      data-testid="translate-replace-btn"
                      disabled={!translateOutput.trim()}
                      onClick={() => handleApplyTranslation('replace')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white shadow-xs hover:opacity-90 disabled:opacity-40 cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      <Replace className="w-3.5 h-3.5" />
                      <span>替换写入</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Minimal Quiet Editor Info Strip */}
        <div className="flex items-center justify-between px-4 py-1.5 border-t border-slate-200/70 dark:border-white/[0.08] text-xs text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
          <div className="flex items-center gap-2 min-w-0">
            <span data-testid="editor-active-line">第 {activeLine} 行</span>
            <span aria-hidden="true">·</span>
            <span>共 {lines.length} 行</span>
            {flashedLine !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--accent)] font-medium">
                  SyncTeX 已定位
                </span>
              </>
            )}
            {activeFileLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono truncate text-slate-600 dark:text-slate-300">
                  {activeFileLabel}
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setMathLoupeEnabled((v) => !v)}
              aria-pressed={mathLoupeEnabled}
              title={mathLoupeEnabled ? '公式即时放大镜已开启' : '点击开启公式即时放大镜'}
              className={`hidden sm:inline-flex items-center gap-1 text-[11px] transition-colors cursor-pointer ${
                mathLoupeEnabled
                  ? 'text-[var(--accent)]'
                  : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              {mathLoupeEnabled ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              <span>公式浮窗</span>
            </button>
            <span>UTF-8</span>
            <span aria-hidden="true">·</span>
            <span>{engineLabel}</span>
          </div>
        </div>
      </section>
    );
  },
);

import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  RefreshCw,
  SlidersHorizontal,
  Terminal,
  Link2,
  Unlink2,
  Undo2,
  ArrowUpRight,
  Compass,
  Sigma,
} from 'lucide-react';
import {
  COMPILER_ENGINES,
  type CompiledLatexResult,
  type CompilerConfig,
} from '../utils/latexEngine';
import {
  computeViewportAnchorRestore,
  findActiveSectionForLine,
  interpolateEditorLineForPreviewScroll,
  interpolatePreviewScrollForLine,
  resolveClickedSourceLine,
  type ClickedSourceLocation,
  type SavedViewportState,
  type ScrollAnchor,
} from '../utils/syncEngine';
import type { PaperStyle } from '../data/themes';

const VIEWPORT_STORAGE_KEY = 'luminatex_viewport_v1';

export interface PreviewPaneHandle {
  syncToSourceLine: (line: number, totalLines: number) => void;
  jumpToSourceLine: (line: number) => void;
  scrollByDelta: (deltaY: number) => void;
  pulseLaserHighlight: () => void;
}

interface PreviewPaneProps {
  docKey: string;
  sourceText: string;
  compileRevision: number;
  compiled: CompiledLatexResult;
  compilerConfig: CompilerConfig;
  hasPendingEdits: boolean;
  scrollSyncEnabled: boolean;
  onToggleScrollSync: () => void;
  onPreviewScrollLine?: (line: number) => void;
  onRecompileNow: () => void;
  onOpenMathQuickRef?: () => void;
  onOpenCompilerSettings: () => void;
  onOpenBuildLog: () => void;
  onSyncTexJump?: (location: ClickedSourceLocation) => void;
  zoom: number;
  onZoomChange: (next: number) => void;
  paperStyle: PaperStyle;
  onPaperStyleChange: (style: PaperStyle) => void;
}

interface HoverPeekState {
  kind: 'cite' | 'ref';
  key: string;
  badge: string;
  html: string;
  targetLine: number;
  x: number;
  y: number;
}

function loadSavedViewports(): Record<string, SavedViewportState> {
  try {
    const raw = localStorage.getItem(VIEWPORT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return {};
}

function persistSavedViewport(docKey: string, state: SavedViewportState) {
  try {
    const all = loadSavedViewports();
    all[docKey] = state;
    // Keep at most 24 recent documents
    const keys = Object.keys(all);
    if (keys.length > 24) {
      keys
        .sort((a, b) => (all[a]?.savedAtMs ?? 0) - (all[b]?.savedAtMs ?? 0))
        .slice(0, keys.length - 24)
        .forEach((k) => delete all[k]);
    }
    localStorage.setItem(VIEWPORT_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Extract a short phrase around the clicked point to pinpoint the exact source line
 * inside multi-line LaTeX paragraphs.
 */
function extractClickedTextSnippet(e: React.MouseEvent<HTMLElement>, blockEl: HTMLElement): string {
  const selection = window.getSelection?.()?.toString().trim();
  if (selection && selection.length >= 2 && selection.length <= 80) {
    return selection;
  }

  // Try caretRangeFromPoint (Chromium/Safari) or caretPositionFromPoint (Firefox)
  let textNode: Text | null = null;
  let offset = 0;

  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };

  if (typeof doc.caretRangeFromPoint === 'function') {
    const range = doc.caretRangeFromPoint(e.clientX, e.clientY);
    if (range && range.startContainer.nodeType === Node.TEXT_NODE) {
      textNode = range.startContainer as Text;
      offset = range.startOffset;
    }
  } else if (typeof doc.caretPositionFromPoint === 'function') {
    const pos = doc.caretPositionFromPoint(e.clientX, e.clientY);
    if (pos && pos.offsetNode.nodeType === Node.TEXT_NODE) {
      textNode = pos.offsetNode as Text;
      offset = pos.offset;
    }
  }

  if (textNode && textNode.textContent) {
    // Skip KaTeX internal visual math spans where glyphs don't match raw TeX text literally
    if (textNode.parentElement?.closest('.katex')) {
      return '';
    }
    const content = textNode.textContent;
    const start = Math.max(0, offset - 10);
    const end = Math.min(content.length, offset + 14);
    const snippet = content.slice(start, end).trim();
    if (snippet.length >= 2) return snippet;
  }

  // Fallback: direct text of clicked leaf element if non-math
  const clickedEl = e.target as HTMLElement | null;
  if (clickedEl && clickedEl !== blockEl && !clickedEl.closest('.katex')) {
    const t = clickedEl.textContent?.trim() ?? '';
    if (t.length >= 2 && t.length <= 48) return t;
  }

  return '';
}

export const PreviewPane = React.forwardRef<PreviewPaneHandle, PreviewPaneProps>(
  function PreviewPane(
    {
      docKey,
      sourceText,
      compileRevision,
      compiled,
      compilerConfig,
      hasPendingEdits,
      scrollSyncEnabled,
      onToggleScrollSync,
      onPreviewScrollLine,
      onRecompileNow,
      onOpenMathQuickRef,
      onOpenCompilerSettings,
      onOpenBuildLog,
      onSyncTexJump,
      zoom,
      onZoomChange,
      paperStyle,
      onPaperStyleChange,
    },
    ref,
  ) {
    const sectionRef = useRef<HTMLElement | null>(null);
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const paperRef = useRef<HTMLElement | null>(null);

    const savedViewportMapRef = useRef<Record<string, SavedViewportState>>(loadSavedViewports());
    const lastDocKeyRef = useRef<string>(docKey);
    const isProgrammaticScrollRef = useRef(false);
    const programmaticTimerRef = useRef<number | null>(null);
    const persistTimerRef = useRef<number | null>(null);
    const hidePeekTimerRef = useRef<number | null>(null);
    const flashTimerRef = useRef<number | null>(null);
    const laserTimerRef = useRef<number | null>(null);

    const [scrollProgress, setScrollProgress] = useState(0);
    const [activeReadLine, setActiveReadLine] = useState(1);
    const [returnScrollStack, setReturnScrollStack] = useState<number[]>([]);
    const [hoverPeek, setHoverPeek] = useState<HoverPeekState | null>(null);
    const [laserActive, setLaserActive] = useState(false);

    const sourceLines = useMemo(() => sourceText.split('\n'), [sourceText]);

    const paperClass =
      paperStyle === 'ivory'
        ? 'latex-paper-ivory'
        : paperStyle === 'night'
          ? 'latex-paper-night'
          : 'latex-paper-crisp';

    const engineMeta =
      COMPILER_ENGINES.find((e) => e.id === compilerConfig.engine) ?? COMPILER_ENGINES[0];

    const activeSection = useMemo(
      () => findActiveSectionForLine(compiled.outline, activeReadLine),
      [compiled.outline, activeReadLine],
    );

    const markProgrammaticScroll = useCallback((durationMs = 160) => {
      isProgrammaticScrollRef.current = true;
      if (programmaticTimerRef.current) {
        window.clearTimeout(programmaticTimerRef.current);
      }
      programmaticTimerRef.current = window.setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, durationMs);
    }, []);

    // Measure all [data-source-line] elements relative to viewport scroll coordinates
    const measureAnchors = useCallback((): ScrollAnchor[] => {
      const viewport = viewportRef.current;
      const paper = paperRef.current;
      if (!viewport || !paper) return [];

      const viewportRect = viewport.getBoundingClientRect();
      const scrollTop = viewport.scrollTop;
      const nodes = paper.querySelectorAll<HTMLElement>('[data-source-line]');
      const anchors: ScrollAnchor[] = [];

      nodes.forEach((node) => {
        const line = Number(node.getAttribute('data-source-line'));
        if (!Number.isFinite(line) || line <= 0) return;
        const endLineAttr = node.getAttribute('data-source-end-line');
        const endLine = endLineAttr ? Number(endLineAttr) : line;
        const rect = node.getBoundingClientRect();
        const top = rect.top - viewportRect.top + scrollTop;
        anchors.push({
          line,
          endLine: Number.isFinite(endLine) ? endLine : line,
          top,
          height: rect.height,
        });
      });

      return anchors;
    }, []);

    const flashElement = useCallback((el: HTMLElement | null) => {
      if (!el) return;
      const paper = paperRef.current;
      if (paper) {
        paper.querySelectorAll('.latex-synctex-flash').forEach((prev) => {
          prev.classList.remove('latex-synctex-flash');
        });
      }
      // Force reflow so rapid clicks re-trigger the pulse smoothly
      void el.offsetWidth;
      el.classList.add('latex-synctex-flash');
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => {
        el.classList.remove('latex-synctex-flash');
      }, 1500);
    }, []);

    // Ensure even atomic unbreakable wide blocks (e.g., large matrices or two-column IEEE equations) never overflow or clip in preview/PDF
    const fitOversizedEquations = useCallback(() => {
      const root = paperRef.current;
      if (!root) return;
      const bodies = root.querySelectorAll<HTMLElement>('.latex-display-math-body');
      bodies.forEach((bodyEl) => {
        const katexEl = bodyEl.querySelector<HTMLElement>('.katex');
        if (!katexEl) return;
        katexEl.style.fontSize = '';
        bodyEl.style.overflowX = '';
        const available = bodyEl.clientWidth;
        if (available <= 0) return;
        const katexHtmlEl = katexEl.querySelector<HTMLElement>('.katex-html');
        const contentWidth = Math.max(
          katexEl.scrollWidth,
          katexHtmlEl ? katexHtmlEl.scrollWidth : 0,
          bodyEl.scrollWidth,
        );
        if (contentWidth > available + 2) {
          const ratio = Math.max(0.5, Math.min(1, (available - 4) / contentWidth));
          katexEl.style.fontSize = `${(ratio * 100).toFixed(1)}%`;
          // If still wider after 50% scale, enable smooth scroll instead of clipping past the column edge
          if (Math.max(katexEl.scrollWidth, bodyEl.scrollWidth) > available + 2) {
            bodyEl.style.overflowX = 'auto';
          }
        }
      });
    }, []);

    // Capture current viewport reading anchor (for recompile & reload persistence)
    const captureCurrentViewport = useCallback((): SavedViewportState | null => {
      const viewport = viewportRef.current;
      if (!viewport) return null;
      const scrollTop = viewport.scrollTop;
      const maxScroll = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      const scrollRatio = maxScroll > 0 ? scrollTop / maxScroll : 0;

      const anchors = measureAnchors();
      // Find the anchor closest to the upper-third focal reading line
      const focalY = scrollTop + Math.min(80, viewport.clientHeight * 0.16);
      let focalAnchor: ScrollAnchor | null = null;
      for (const a of anchors) {
        if (a.top <= focalY) {
          focalAnchor = a;
        } else if (!focalAnchor) {
          focalAnchor = a;
          break;
        }
      }

      const state: SavedViewportState = {
        line: focalAnchor ? focalAnchor.line : null,
        offsetFromAnchorTop: focalAnchor ? scrollTop - focalAnchor.top : 0,
        scrollTop,
        scrollRatio,
        savedAtMs: Date.now(),
      };
      return state;
    }, [measureAnchors]);

    const updateProgressAndBreadcrumb = useCallback(
      (viewport: HTMLDivElement, anchors: ScrollAnchor[]) => {
        const maxScroll = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
        const pct = maxScroll > 0 ? Math.round((viewport.scrollTop / maxScroll) * 100) : 0;
        setScrollProgress(Math.max(0, Math.min(100, pct)));

        const mappedLine = Math.round(
          interpolateEditorLineForPreviewScroll(
            viewport.scrollTop,
            anchors,
            maxScroll,
            sourceLines.length,
          ),
        );
        const focalTop = Math.min(
          maxScroll,
          viewport.scrollTop + Math.min(110, viewport.clientHeight * 0.2),
        );
        const breadcrumbLine = Math.round(
          interpolateEditorLineForPreviewScroll(focalTop, anchors, maxScroll, sourceLines.length),
        );
        setActiveReadLine(breadcrumbLine);
        return { maxScroll, mappedLine };
      },
      [sourceLines.length],
    );

    // Restore saved reading position after initial mount, document switch, or recompile!
    const restoreSavedPosition = useCallback(
      (keyToRestore: string) => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        const saved = savedViewportMapRef.current[keyToRestore] ?? null;
        if (!saved) {
          const anchors = measureAnchors();
          updateProgressAndBreadcrumb(viewport, anchors);
          return;
        }
        const anchors = measureAnchors();
        const maxScroll = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
        const targetTop = computeViewportAnchorRestore(saved, anchors, maxScroll);
        if (Math.abs(viewport.scrollTop - targetTop) > 1) {
          markProgrammaticScroll(200);
          viewport.scrollTop = targetTop;
        }
        updateProgressAndBreadcrumb(viewport, anchors);
      },
      [markProgrammaticScroll, measureAnchors, updateProgressAndBreadcrumb],
    );

    useLayoutEffect(() => {
      const switchedDoc = lastDocKeyRef.current !== docKey;
      lastDocKeyRef.current = docKey;
      if (switchedDoc) {
        setReturnScrollStack([]);
        setHoverPeek(null);
      }

      fitOversizedEquations();
      restoreSavedPosition(docKey);

      const timer = window.setTimeout(() => {
        fitOversizedEquations();
        // Re-confirm position after equation reflow & fonts settle
        restoreSavedPosition(docKey);
      }, 110);
      return () => window.clearTimeout(timer);
    }, [compiled.html, compiled.isTwoColumn, compileRevision, docKey, zoom, fitOversizedEquations, restoreSavedPosition]);

    useEffect(() => {
      const root = paperRef.current;
      if (!root) return;
      const ro = new ResizeObserver(() => fitOversizedEquations());
      ro.observe(root);
      const onBeforePrint = () => fitOversizedEquations();
      window.addEventListener('beforeprint', onBeforePrint);
      return () => {
        ro.disconnect();
        window.removeEventListener('beforeprint', onBeforePrint);
      };
    }, [fitOversizedEquations]);

    // Expose SyncTeX & Scroll-Sync imperative API to App
    useImperativeHandle(
      ref,
      () => ({
        syncToSourceLine(line: number, totalLines: number) {
          const viewport = viewportRef.current;
          if (!viewport) return;
          const anchors = measureAnchors();
          const maxScroll = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
          const targetTop = interpolatePreviewScrollForLine(line, anchors, maxScroll, totalLines);
          if (Math.abs(viewport.scrollTop - targetTop) < 1.5) return;

          markProgrammaticScroll(160);
          viewport.scrollTop = targetTop;
          updateProgressAndBreadcrumb(viewport, anchors);

          // Update saved reading position so recompiling after editor-scroll stays here!
          const captured = captureCurrentViewport();
          if (captured) {
            savedViewportMapRef.current[docKey] = captured;
          }
        },
        jumpToSourceLine(line: number) {
          const viewport = viewportRef.current;
          const paper = paperRef.current;
          if (!viewport || !paper) return;

          const nodes = Array.from(paper.querySelectorAll<HTMLElement>('[data-source-line]'));
          if (nodes.length === 0) return;

          // Pick the best matching block containing `line` or nearest to `line`
          let bestEl: HTMLElement | null = null;
          let bestScore = Infinity;

          for (const el of nodes) {
            const start = Number(el.getAttribute('data-source-line'));
            const endAttr = el.getAttribute('data-source-end-line');
            const end = endAttr ? Number(endAttr) : start;
            if (!Number.isFinite(start)) continue;

            if (line >= start && line <= end) {
              // Prefer the tightest enclosing block (e.g., individual align row over group)
              const spanSize = Math.max(0, end - start);
              const score = spanSize * 0.01;
              if (score < bestScore) {
                bestScore = score;
                bestEl = el;
              }
            } else {
              const dist = Math.min(Math.abs(line - start), Math.abs(line - end));
              const score = 10 + dist;
              if (score < bestScore) {
                bestScore = score;
                bestEl = el;
              }
            }
          }

          if (!bestEl) return;

          const viewportRect = viewport.getBoundingClientRect();
          const elRect = bestEl.getBoundingClientRect();
          const targetTop = Math.max(
            0,
            viewport.scrollTop + (elRect.top - viewportRect.top) - viewport.clientHeight * 0.28,
          );

          markProgrammaticScroll(340);
          viewport.scrollTo({ top: targetTop, behavior: 'smooth' });
          flashElement(bestEl);

          window.setTimeout(() => {
            const captured = captureCurrentViewport();
            if (captured) {
              savedViewportMapRef.current[docKey] = captured;
              persistSavedViewport(docKey, captured);
            }
            updateProgressAndBreadcrumb(viewport, measureAnchors());
          }, 360);
        },
        scrollByDelta(deltaY: number) {
          const viewport = viewportRef.current;
          if (!viewport) return;
          viewport.scrollBy({ top: deltaY, behavior: 'smooth' });
        },
        pulseLaserHighlight() {
          setLaserActive(true);
          if (laserTimerRef.current) window.clearTimeout(laserTimerRef.current);
          laserTimerRef.current = window.setTimeout(() => setLaserActive(false), 1400);
        },
      }),
      [
        captureCurrentViewport,
        docKey,
        flashElement,
        markProgrammaticScroll,
        measureAnchors,
        updateProgressAndBreadcrumb,
      ],
    );

    const handleViewportScroll = () => {
      const viewport = viewportRef.current;
      if (!viewport) return;

      const anchors = measureAnchors();
      const { mappedLine } = updateProgressAndBreadcrumb(viewport, anchors);

      // Always save latest viewing position so recompile returns right here
      const captured = captureCurrentViewport();
      if (captured) {
        savedViewportMapRef.current[docKey] = captured;
        if (persistTimerRef.current) window.clearTimeout(persistTimerRef.current);
        persistTimerRef.current = window.setTimeout(() => {
          persistSavedViewport(docKey, captured);
        }, 220);
      }

      if (isProgrammaticScrollRef.current) return;
      if (scrollSyncEnabled && onPreviewScrollLine) {
        onPreviewScrollLine(mappedLine);
      }
    };

    // Jump internally inside preview to a cited bibliography entry or labeled equation
    const jumpToInternalTarget = useCallback(
      (kind: 'cite' | 'ref', key: string) => {
        const viewport = viewportRef.current;
        const paper = paperRef.current;
        if (!viewport || !paper) return;

        const selector =
          kind === 'cite'
            ? `[data-bib-key="${CSS.escape(key)}"]`
            : `[data-latex-label="${CSS.escape(key)}"]`;
        const targetEl = paper.querySelector<HTMLElement>(selector);
        if (!targetEl) return;

        // Push current position to Back-Jump Stack so user can return in one click
        setReturnScrollStack((prev) => [...prev.slice(-7), viewport.scrollTop]);
        setHoverPeek(null);

        const viewportRect = viewport.getBoundingClientRect();
        const elRect = targetEl.getBoundingClientRect();
        const targetTop = Math.max(
          0,
          viewport.scrollTop + (elRect.top - viewportRect.top) - viewport.clientHeight * 0.28,
        );

        markProgrammaticScroll(340);
        viewport.scrollTo({ top: targetTop, behavior: 'smooth' });
        flashElement(targetEl);

        // Also sync editor to the jumped target if SyncTeX callback exists
        const targetLineAttr = targetEl.getAttribute('data-source-line');
        const targetLine = targetLineAttr ? Number(targetLineAttr) : NaN;
        if (!Number.isNaN(targetLine) && targetLine > 0 && onSyncTexJump) {
          onSyncTexJump({ line: targetLine });
        }
      },
      [flashElement, markProgrammaticScroll, onSyncTexJump],
    );

    const handleReturnPreviousPosition = () => {
      const viewport = viewportRef.current;
      if (!viewport || returnScrollStack.length === 0) return;
      const prevTop = returnScrollStack[returnScrollStack.length - 1];
      setReturnScrollStack((prev) => prev.slice(0, -1));
      markProgrammaticScroll(300);
      viewport.scrollTo({ top: prevTop, behavior: 'smooth' });
    };

    const handlePaperClick = (e: React.MouseEvent<HTMLElement>) => {
      // Allow clicking external links normally
      if ((e.target as HTMLElement)?.closest('a[href]')) return;

      // Ctrl/Cmd+Click on a citation chip or equation ref navigates internally in preview
      const citeChip = (e.target as HTMLElement)?.closest('[data-cite-key]') as HTMLElement | null;
      if (citeChip && (e.ctrlKey || e.metaKey)) {
        const key = citeChip.getAttribute('data-cite-key');
        if (key) {
          e.preventDefault();
          jumpToInternalTarget('cite', key);
          return;
        }
      }
      const refChip = (e.target as HTMLElement)?.closest('[data-ref-key]') as HTMLElement | null;
      if (refChip && (e.ctrlKey || e.metaKey)) {
        const key = refChip.getAttribute('data-ref-key');
        if (key) {
          e.preventDefault();
          jumpToInternalTarget('ref', key);
          return;
        }
      }

      if (!onSyncTexJump) return;
      const target = (e.target as HTMLElement)?.closest('[data-source-line]') as HTMLElement | null;
      if (!target) return;

      const startLine = Number(target.getAttribute('data-source-line'));
      const endLineAttr = target.getAttribute('data-source-end-line');
      const endLine = endLineAttr ? Number(endLineAttr) : startLine;

      if (Number.isNaN(startLine) || startLine <= 0) return;

      const rect = target.getBoundingClientRect();
      const verticalRatio = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0;
      const clickedText = extractClickedTextSnippet(e, target);

      const resolved = resolveClickedSourceLine(
        sourceLines,
        startLine,
        Number.isFinite(endLine) ? endLine : startLine,
        clickedText,
        verticalRatio,
      );

      flashElement(target);
      onSyncTexJump(resolved);
    };

    // Hover peek for \cite ([1]) and \ref/\eqref ((1))
    const handlePaperMouseOver = (e: React.MouseEvent<HTMLElement>) => {
      const container = sectionRef.current;
      if (!container) return;

      const citeChip = (e.target as HTMLElement)?.closest('[data-cite-key]') as HTMLElement | null;
      if (citeChip) {
        const key = citeChip.getAttribute('data-cite-key') || '';
        const preview = compiled.bibPreviews[key];
        if (preview) {
          if (hidePeekTimerRef.current) window.clearTimeout(hidePeekTimerRef.current);
          const containerRect = container.getBoundingClientRect();
          const chipRect = citeChip.getBoundingClientRect();
          setHoverPeek({
            kind: 'cite',
            key,
            badge: `参考文献 [${preview.num}]`,
            html: preview.html,
            targetLine: preview.line,
            x: Math.max(12, Math.min(containerRect.width - 332, chipRect.left - containerRect.left)),
            y: Math.max(48, chipRect.bottom - containerRect.top + 8),
          });
          return;
        }
      }

      const refChip = (e.target as HTMLElement)?.closest('[data-ref-key]') as HTMLElement | null;
      if (refChip) {
        const key = refChip.getAttribute('data-ref-key') || '';
        const preview = compiled.labelPreviews[key];
        if (preview) {
          if (hidePeekTimerRef.current) window.clearTimeout(hidePeekTimerRef.current);
          const containerRect = container.getBoundingClientRect();
          const chipRect = refChip.getBoundingClientRect();
          setHoverPeek({
            kind: 'ref',
            key,
            badge: `引用目标 (${preview.num})`,
            html: preview.html,
            targetLine: preview.line,
            x: Math.max(12, Math.min(containerRect.width - 332, chipRect.left - containerRect.left)),
            y: Math.max(48, chipRect.bottom - containerRect.top + 8),
          });
        }
      }
    };

    const scheduleHidePeek = () => {
      if (hidePeekTimerRef.current) window.clearTimeout(hidePeekTimerRef.current);
      hidePeekTimerRef.current = window.setTimeout(() => {
        setHoverPeek(null);
      }, 240);
    };

    const cancelHidePeek = () => {
      if (hidePeekTimerRef.current) window.clearTimeout(hidePeekTimerRef.current);
    };

    return (
      <section
        ref={sectionRef}
        aria-label="实时排版预览"
        className="relative flex flex-col h-full min-w-0 min-h-0 overflow-hidden lumina-glass-subtle"
      >
        {/* Overleaf-Inspired Compile & Preview Toolbar */}
        <div className="no-print flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-200/70 dark:border-white/[0.08] shrink-0 overflow-x-auto">
          {/* Left: Recompile CTA + Sync Lock + Compiler Engine Selector + Build Log */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onRecompileNow}
              title="立即重新编译并保持当前阅读位置 (Ctrl+Enter)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                hasPendingEdits
                  ? 'text-white shadow-xs'
                  : 'border border-slate-200/90 dark:border-white/[0.1] text-slate-800 dark:text-slate-100 hover:bg-slate-900/5 dark:hover:bg-white/[0.07]'
              }`}
              style={hasPendingEdits ? { backgroundColor: 'var(--accent)' } : undefined}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{hasPendingEdits ? '待重编译' : '重新编译'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleScrollSync}
              aria-pressed={scrollSyncEnabled}
              aria-label={scrollSyncEnabled ? '关闭双栏滚动同步' : '开启双栏滚动同步'}
              title={scrollSyncEnabled ? '双栏滚动与进度同步已开启（点击暂停）' : '点击开启双栏滚动与进度同步'}
              className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scrollSyncEnabled
                  ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-900/5 dark:hover:bg-white/[0.06]'
              }`}
            >
              {scrollSyncEnabled ? (
                <Link2 className="w-3.5 h-3.5" />
              ) : (
                <Unlink2 className="w-3.5 h-3.5" />
              )}
              <span>{scrollSyncEnabled ? '同步' : '已停'}</span>
            </button>

            {onOpenMathQuickRef && (
              <button
                type="button"
                data-testid="open-math-quickref-btn"
                onClick={onOpenMathQuickRef}
                title="打开数学公式与宏包速查弹窗（含手写/识图转 LaTeX）"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium text-[var(--accent)] bg-[var(--accent-soft)] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sigma className="w-3.5 h-3.5" />
                <span>公式速查</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenCompilerSettings}
              aria-label="打开编译器引擎设置"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-900/5 dark:hover:bg-white/[0.07] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>
                {engineMeta.shortLabel}
                {compilerConfig.compileMode === 'draft' ? ' · 草稿' : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenBuildLog}
              aria-label="查看编译日志"
              title="查看编译日志与警告"
              className="hidden 2xl:inline-flex items-center gap-1 px-1.5 py-1.5 rounded-md text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-900/5 dark:hover:bg-white/[0.06] transition-colors tabular-nums whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>{compiled.compileDurationMs}ms</span>
            </button>
          </div>

          {/* Right: Quiet stats + Paper tone + Zoom */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden 2xl:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              <span>{compiled.stats.wordCount} 字</span>
              <span aria-hidden="true">·</span>
              <span>{compiled.stats.equationCount} 公式</span>
            </div>

            {/* Paper tone segmented switcher */}
            <div
              role="group"
              aria-label="纸张色调"
              className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-white/[0.06]"
            >
              {(
                [
                  { id: 'crisp', label: '素白' },
                  { id: 'ivory', label: '宣纸' },
                  { id: 'night', label: '夜读' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onPaperStyleChange(opt.id)}
                  className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    paperStyle === opt.id
                      ? 'bg-white dark:bg-white/[0.13] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Zoom controls */}
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                aria-label="缩小预览"
                onClick={() => onZoomChange(Math.max(70, zoom - 10))}
                className="p-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-900/6 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="w-8 text-center text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                {zoom}%
              </span>
              <button
                type="button"
                aria-label="放大预览"
                onClick={() => onZoomChange(Math.min(140, zoom + 10))}
                className="p-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-900/6 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              {zoom !== 100 && (
                <button
                  type="button"
                  aria-label="重置缩放"
                  onClick={() => onZoomChange(100)}
                  className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Hairline Reading Progress Bar */}
        <div
          aria-hidden="true"
          className="no-print h-[2px] w-full bg-slate-200/40 dark:bg-white/[0.04] shrink-0 overflow-hidden"
        >
          <div
            data-testid="preview-progress-bar"
            className="h-full transition-[width] duration-100 ease-out"
            style={{
              width: `${scrollProgress}%`,
              backgroundColor: 'var(--accent)',
            }}
          />
        </div>

        {/* Scrollable Paper Viewport */}
        <div
          ref={viewportRef}
          data-testid="latex-preview-viewport"
          onScroll={handleViewportScroll}
          className="flex-1 min-h-0 overflow-auto p-2.5 md:p-5 xl:p-8 flex justify-center items-start"
        >
          <div
            className="w-full flex justify-center transition-transform duration-150 origin-top"
            style={{
              transform: zoom === 100 ? undefined : `scale(${zoom / 100})`,
              width: zoom > 100 ? `${100 / (zoom / 100)}%` : '100%',
            }}
          >
            {compiled.isBeamer ? (
              <div
                ref={(el) => {
                  paperRef.current = el;
                }}
                data-testid="latex-preview-paper"
                onClick={handlePaperClick}
                onMouseOver={handlePaperMouseOver}
                onMouseOut={(e) => {
                  const related = e.relatedTarget as HTMLElement | null;
                  if (!related?.closest('[data-cite-key],[data-ref-key]')) {
                    scheduleHidePeek();
                  }
                }}
                className={`print-only-paper w-full max-w-[780px] ${paperClass} bg-transparent`}
                dangerouslySetInnerHTML={{ __html: compiled.html }}
              />
            ) : (
              <article
                ref={(el) => {
                  paperRef.current = el;
                }}
                data-testid="latex-preview-paper"
                onClick={handlePaperClick}
                onMouseOver={handlePaperMouseOver}
                onMouseOut={(e) => {
                  const related = e.relatedTarget as HTMLElement | null;
                  if (!related?.closest('[data-cite-key],[data-ref-key]')) {
                    scheduleHidePeek();
                  }
                }}
                className={`print-only-paper latex-paper ${paperClass} ${
                  compiled.isTwoColumn ? 'latex-two-col' : ''
                } w-full max-w-[760px] min-h-[360px] md:min-h-[820px] rounded-lg border border-slate-200/80 dark:border-white/[0.08] shadow-sm px-4 py-5 md:px-9 md:py-10 xl:px-14 xl:py-14 transition-colors duration-200`}
                dangerouslySetInnerHTML={{ __html: compiled.html }}
              />
            )}
          </div>
        </div>

        {/* Remote Presentation Laser Pulse Overlay */}
        {laserActive && (
          <div
            aria-hidden="true"
            className="no-print pointer-events-none absolute inset-x-0 top-1/3 z-20 flex justify-center"
          >
            <div className="px-4 py-1.5 rounded-full bg-rose-500/20 border border-rose-400/60 shadow-[0_0_32px_rgba(244,63,94,0.45)] text-xs font-semibold text-rose-500 dark:text-rose-200 backdrop-blur-sm animate-pulse">
              手机演讲激光聚焦提示
            </div>
          </div>
        )}

        {/* Interactive Citation & Cross-Reference Hover Peek Tooltip */}
        {hoverPeek && (
          <div
            role="tooltip"
            data-testid="preview-hover-peek"
            onMouseEnter={cancelHidePeek}
            onMouseLeave={scheduleHidePeek}
            className="no-print absolute z-30 w-[320px] max-w-[85%] rounded-xl bg-white/95 dark:bg-[#0b1120]/96 backdrop-blur-md border border-slate-200/90 dark:border-white/15 shadow-2xl p-3 text-xs text-slate-700 dark:text-slate-200"
            style={{
              left: `${hoverPeek.x}px`,
              top: `${hoverPeek.y}px`,
            }}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5 pb-1.5 border-b border-slate-200/70 dark:border-white/10">
              <span
                className="font-semibold text-[11px] px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                {hoverPeek.badge}
              </span>
              <button
                type="button"
                onClick={() => jumpToInternalTarget(hoverPeek.kind, hoverPeek.key)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                <span>跳至该处</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>
            <div
              className="latex-paper text-[12px] leading-relaxed max-h-36 overflow-auto"
              style={{ color: 'inherit', fontSize: '12px' }}
              dangerouslySetInnerHTML={{ __html: hoverPeek.html }}
            />
          </div>
        )}

        {/* Quiet Preview Reading Breadcrumb & SyncTeX Footer Strip */}
        <div className="no-print flex items-center justify-between gap-3 px-4 py-1.5 border-t border-slate-200/70 dark:border-white/[0.08] text-xs text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
          <div className="flex items-center gap-2 min-w-0">
            <Compass className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span className="truncate text-slate-700 dark:text-slate-300">
              {activeSection
                ? `${activeSection.numberLabel ? `${activeSection.numberLabel} ` : ''}${activeSection.title}`
                : compiled.metadata.title}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {returnScrollStack.length > 0 && (
              <button
                type="button"
                onClick={handleReturnPreviousPosition}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium text-[var(--accent)] bg-[var(--accent-soft)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Undo2 className="w-3 h-3" />
                <span>返回上次位置</span>
              </button>
            )}
            <span className="hidden lg:inline opacity-80">点击正文可反查源码</span>
            <span className="font-mono text-slate-600 dark:text-slate-300" data-testid="preview-scroll-pct">
              {scrollProgress}%
            </span>
          </div>
        </div>
      </section>
    );
  },
);

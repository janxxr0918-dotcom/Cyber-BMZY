import type { OutlineNode } from './latexEngine';

export interface ScrollAnchor {
  line: number;
  endLine?: number;
  top: number;
  height?: number;
}

export interface SavedViewportState {
  line: number | null;
  offsetFromAnchorTop: number;
  scrollTop: number;
  scrollRatio: number;
  savedAtMs: number;
}

export interface ClickedSourceLocation {
  line: number;
  colStart?: number;
  colEnd?: number;
}

export interface ActiveMathBlock {
  tex: string;
  displayMode: boolean;
  envName: string;
  startLine: number;
  endLine: number;
}

/**
 * Deduplicate and sort anchors by ascending source line number.
 */
export function normalizeAnchors(anchors: ScrollAnchor[]): ScrollAnchor[] {
  const sorted = [...anchors]
    .filter((a) => Number.isFinite(a.line) && a.line > 0 && Number.isFinite(a.top))
    .sort((a, b) => a.line - b.line || a.top - b.top);

  const deduped: ScrollAnchor[] = [];
  for (const item of sorted) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.line === item.line) {
      continue;
    }
    deduped.push(item);
  }
  return deduped;
}

/**
 * Piecewise-linearly map an editor source line (may be fractional) to a preview scrollTop.
 */
export function interpolatePreviewScrollForLine(
  targetLine: number,
  rawAnchors: ScrollAnchor[],
  maxScrollTop: number,
  totalLines: number,
): number {
  const safeMax = Math.max(0, maxScrollTop);
  if (safeMax === 0) return 0;

  const safeTotal = Math.max(1, totalLines);
  const clampedLine = Math.max(1, Math.min(safeTotal, targetLine));
  const anchors = normalizeAnchors(rawAnchors);

  if (anchors.length === 0) {
    const ratio = safeTotal > 1 ? (clampedLine - 1) / (safeTotal - 1) : 0;
    return Math.max(0, Math.min(safeMax, ratio * safeMax));
  }

  // Before first anchor: interpolate smoothly from (line 1, top 0) -> first anchor
  const first = anchors[0];
  if (clampedLine <= first.line) {
    if (first.line <= 1) return Math.max(0, Math.min(safeMax, first.top));
    const t = (clampedLine - 1) / (first.line - 1);
    return Math.max(0, Math.min(safeMax, t * first.top));
  }

  // After last anchor: interpolate smoothly from last anchor -> (totalLines, maxScrollTop)
  const last = anchors[anchors.length - 1];
  if (clampedLine >= last.line) {
    if (safeTotal <= last.line) return Math.max(0, Math.min(safeMax, last.top));
    const t = (clampedLine - last.line) / (safeTotal - last.line);
    return Math.max(0, Math.min(safeMax, last.top + t * Math.max(0, safeMax - last.top)));
  }

  // Between two surrounding anchors
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (clampedLine >= a.line && clampedLine <= b.line) {
      const span = b.line - a.line;
      const t = span > 0 ? (clampedLine - a.line) / span : 0;
      const top = a.top + t * (b.top - a.top);
      return Math.max(0, Math.min(safeMax, top));
    }
  }

  return Math.max(0, Math.min(safeMax, last.top));
}

/**
 * Inverse piecewise-linear mapping from preview scrollTop to an editor source line (1..totalLines).
 */
export function interpolateEditorLineForPreviewScroll(
  scrollTop: number,
  rawAnchors: ScrollAnchor[],
  maxScrollTop: number,
  totalLines: number,
): number {
  const safeTotal = Math.max(1, totalLines);
  const safeMax = Math.max(0, maxScrollTop);
  if (safeMax === 0) return 1;

  const clampedTop = Math.max(0, Math.min(safeMax, scrollTop));
  const anchors = normalizeAnchors(rawAnchors);

  // Filter to monotonic non-decreasing top offsets so two-column layouts don't jump backward wildly
  const monotonic: ScrollAnchor[] = [];
  for (const a of anchors) {
    if (monotonic.length === 0 || a.top >= monotonic[monotonic.length - 1].top) {
      monotonic.push(a);
    }
  }

  if (monotonic.length === 0) {
    const ratio = clampedTop / safeMax;
    return 1 + ratio * Math.max(0, safeTotal - 1);
  }

  const first = monotonic[0];
  if (clampedTop <= first.top) {
    if (first.top <= 0) return first.line;
    const t = clampedTop / first.top;
    return 1 + t * Math.max(0, first.line - 1);
  }

  const last = monotonic[monotonic.length - 1];
  if (clampedTop >= last.top) {
    const remaining = safeMax - last.top;
    if (remaining <= 0) return last.line;
    const t = (clampedTop - last.top) / remaining;
    return Math.min(safeTotal, last.line + t * Math.max(0, safeTotal - last.line));
  }

  for (let i = 0; i < monotonic.length - 1; i++) {
    const a = monotonic[i];
    const b = monotonic[i + 1];
    if (clampedTop >= a.top && clampedTop <= b.top) {
      const span = b.top - a.top;
      const t = span > 0 ? (clampedTop - a.top) / span : 0;
      return Math.max(1, Math.min(safeTotal, a.line + t * (b.line - a.line)));
    }
  }

  return last.line;
}

/**
 * Strip common LaTeX inline markup from a source line to improve clicked-text matching.
 */
function stripInlineLatexCommands(line: string): string {
  return line
    .replace(/\\(textbf|textit|emph|underline|texttt|textsc)\{/g, '')
    .replace(/\\(section|subsection|subsubsection|paragraph|caption|title)\*?\{/g, '')
    .replace(/[{}]/g, '')
    .trim();
}

/**
 * Refine a clicked preview block's [startLine..endLine] range down to the exact line
 * and optional character column by matching the clicked word/phrase against source lines,
 * falling back to vertical click ratio inside the block.
 */
export function resolveClickedSourceLine(
  sourceLines: string[],
  startLine: number,
  endLine: number,
  clickedText?: string,
  verticalRatio = 0,
): ClickedSourceLocation {
  const total = Math.max(1, sourceLines.length);
  const safeStart = Math.max(1, Math.min(total, startLine));
  const safeEnd = Math.max(safeStart, Math.min(total, endLine || safeStart));

  const query = (clickedText ?? '').replace(/\s+/g, ' ').trim();
  if (query.length >= 2) {
    // 1. Try direct literal substring match inside [safeStart..safeEnd]
    const needleLower = query.toLowerCase();
    for (let ln = safeStart; ln <= safeEnd; ln++) {
      const raw = sourceLines[ln - 1] ?? '';
      const idx = raw.toLowerCase().indexOf(needleLower);
      if (idx !== -1) {
        return { line: ln, colStart: idx, colEnd: idx + query.length };
      }
    }

    // 2. Try matching meaningful tokens (Chinese 2+ chars or Latin words 3+ chars)
    const tokens = query
      .split(/[\s,.;:!?()[\]{}，。；：！？（）【】]+/)
      .map((t) => t.trim())
      .filter((t) => (/[\u4e00-\u9fff]/.test(t) ? t.length >= 2 : t.length >= 3))
      .sort((a, b) => b.length - a.length);

    for (const token of tokens.slice(0, 4)) {
      const tokLower = token.toLowerCase();
      for (let ln = safeStart; ln <= safeEnd; ln++) {
        const raw = sourceLines[ln - 1] ?? '';
        const idx = raw.toLowerCase().indexOf(tokLower);
        if (idx !== -1) {
          return { line: ln, colStart: idx, colEnd: idx + token.length };
        }
        const stripped = stripInlineLatexCommands(raw);
        if (stripped.toLowerCase().includes(tokLower)) {
          return { line: ln };
        }
      }
    }
  }

  // 3. Fallback to proportional vertical position inside multi-line block
  const clampedRatio = Math.max(0, Math.min(1, verticalRatio));
  const estimated = safeStart + Math.round((safeEnd - safeStart) * clampedRatio);
  return { line: Math.max(safeStart, Math.min(safeEnd, estimated)) };
}

/**
 * Compute restored scrollTop after recompilation so the user returns to the exact
 * block/paragraph they were viewing, even if earlier content grew or shrank.
 */
export function computeViewportAnchorRestore(
  saved: SavedViewportState | null,
  rawAnchors: ScrollAnchor[],
  maxScrollTop: number,
): number {
  const safeMax = Math.max(0, maxScrollTop);
  if (!saved || safeMax === 0) return 0;

  const anchors = normalizeAnchors(rawAnchors);
  if (saved.line !== null && anchors.length > 0) {
    // Exact anchor match or nearest anchor within +/- 8 lines
    let best: ScrollAnchor | null = null;
    let bestDist = Infinity;
    for (const a of anchors) {
      const dist = Math.abs(a.line - saved.line);
      if (dist < bestDist) {
        bestDist = dist;
        best = a;
      }
    }
    if (best && bestDist <= 8) {
      const target = best.top + saved.offsetFromAnchorTop;
      return Math.max(0, Math.min(safeMax, target));
    }
  }

  // Fallback to preserved pixel scrollTop (or ratio if document height changed dramatically)
  if (Number.isFinite(saved.scrollTop) && saved.scrollTop >= 0) {
    return Math.max(0, Math.min(safeMax, saved.scrollTop));
  }
  return Math.max(0, Math.min(safeMax, saved.scrollRatio * safeMax));
}

/**
 * Find the active section heading at or immediately before currentLine.
 */
export function findActiveSectionForLine(
  outline: OutlineNode[],
  currentLine: number,
): OutlineNode | null {
  if (outline.length === 0) return null;
  let active: OutlineNode | null = null;
  for (const node of outline) {
    if (node.line <= currentLine) {
      active = node;
    } else {
      break;
    }
  }
  return active;
}

/**
 * Detect whether the editor caret is currently inside a LaTeX math block
 * ($...$, \(...\), $$...$$, \[...\], or equation/align/gather/multline/flalign/eqnarray)
 * to power the Live Math Loupe floating instant preview.
 */
export function extractActiveMathAtCursor(
  source: string,
  cursorOffset: number,
): ActiveMathBlock | null {
  if (!source || cursorOffset < 0 || cursorOffset > source.length) return null;

  const lineAt = (idx: number) => source.slice(0, idx).split('\n').length;

  // 1. Check multi-line math environments first
  const envRegex =
    /\\begin\{(equation\*?|align\*?|gather\*?|multline\*?|flalign\*?|eqnarray\*?)\}([\s\S]*?)\\end\{\1\}/g;
  let m: RegExpExecArray | null;
  while ((m = envRegex.exec(source)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (cursorOffset >= start && cursorOffset <= end) {
      const envName = m[1];
      let inner = m[2]
        .replace(/\\label\{[^}]*\}/g, '')
        .replace(/\\(notag|nonumber)\b/g, '')
        .replace(/\\tag\*?\{[^}]*\}/g, '')
        .trim();
      if (!inner) return null;
      if (envName.startsWith('align') || envName.startsWith('flalign') || envName.startsWith('eqnarray')) {
        inner = `\\begin{aligned}${inner}\\end{aligned}`;
      } else if (envName.startsWith('gather') || envName.startsWith('multline')) {
        inner = `\\begin{gathered}${inner}\\end{gathered}`;
      }
      return {
        tex: inner,
        displayMode: true,
        envName,
        startLine: lineAt(start),
        endLine: lineAt(end),
      };
    }
  }

  // 2. Check display math \[ ... \] and $$ ... $$
  const displayRegex = /\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\]/g;
  while ((m = displayRegex.exec(source)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (cursorOffset >= start && cursorOffset <= end) {
      const tex = (m[1] ?? m[2] ?? '').trim();
      if (!tex) return null;
      return {
        tex,
        displayMode: true,
        envName: m[1] !== undefined ? '$$' : '\\[...\\]',
        startLine: lineAt(start),
        endLine: lineAt(end),
      };
    }
  }

  // 3. Check inline math \( ... \) and $ ... $ on the current line
  const lineStart = source.lastIndexOf('\n', Math.max(0, cursorOffset - 1)) + 1;
  const nextNewline = source.indexOf('\n', cursorOffset);
  const lineEnd = nextNewline === -1 ? source.length : nextNewline;
  const lineText = source.slice(lineStart, lineEnd);
  const localOffset = cursorOffset - lineStart;

  const parenRegex = /\\\(([\s\S]*?)\\\)/g;
  while ((m = parenRegex.exec(lineText)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (localOffset >= start && localOffset <= end) {
      const tex = m[1].trim();
      if (!tex) return null;
      const ln = lineAt(lineStart);
      return {
        tex,
        displayMode: false,
        envName: '\\(...\\)',
        startLine: ln,
        endLine: ln,
      };
    }
  }

  const inlineDollarRegex = /(?<!\\)\$(?!\$)([^\n$]+?)(?<!\\)\$/g;
  while ((m = inlineDollarRegex.exec(lineText)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (localOffset >= start && localOffset <= end) {
      const tex = m[1].trim();
      if (!tex) return null;
      const ln = lineAt(lineStart);
      return {
        tex,
        displayMode: false,
        envName: '$...$',
        startLine: ln,
        endLine: ln,
      };
    }
  }

  return null;
}

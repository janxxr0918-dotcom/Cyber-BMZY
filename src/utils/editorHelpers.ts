/**
 * Pure LaTeX editor helper utilities:
 * - Smart line/selection comment toggle (% )
 * - Figure label extraction & LaTeX figure block generator
 * - DOI / arXiv identifier detection & safe BibTeX / Crossref / arXiv XML parsing
 */

export interface CommentToggleResult {
  nextValue: string;
  nextSelectionStart: number;
  nextSelectionEnd: number;
  action: 'commented' | 'uncommented';
  affectedLineCount: number;
}

/**
 * Toggle LaTeX line comments (`% `) across the selected line range (or current line when collapsed).
 * If all non-empty lines in the target range already start with optional whitespace + `%`,
 * uncomments them; otherwise comments every line in the range.
 */
export function toggleLatexComment(
  source: string,
  selectionStart: number,
  selectionEnd: number,
): CommentToggleResult {
  const safeStart = Math.max(0, Math.min(source.length, selectionStart));
  const safeEnd = Math.max(safeStart, Math.min(source.length, selectionEnd));

  // Find start of first selected line
  const blockStart = source.lastIndexOf('\n', Math.max(0, safeStart - 1)) + 1;

  // If selection ends exactly at start of a new line (and isn't collapsed), exclude that trailing line
  let effectiveEnd = safeEnd;
  if (safeEnd > safeStart && source[safeEnd - 1] === '\n') {
    effectiveEnd = safeEnd - 1;
  }
  const nextNewline = source.indexOf('\n', effectiveEnd);
  const blockEnd = nextNewline === -1 ? source.length : nextNewline;

  const blockText = source.slice(blockStart, blockEnd);
  const blockLines = blockText.split('\n');
  const nonEmptyLines = blockLines.filter((l) => l.trim().length > 0);
  const allCommented =
    nonEmptyLines.length > 0 && nonEmptyLines.every((l) => /^\s*%/.test(l));

  let firstLineDelta = 0;
  let totalDelta = 0;

  const updatedLines = blockLines.map((line, idx) => {
    if (allCommented) {
      const m = line.match(/^(\s*)% ?/);
      if (m) {
        const removed = m[0].length - m[1].length;
        if (idx === 0) firstLineDelta = -removed;
        totalDelta -= removed;
        return m[1] + line.slice(m[0].length);
      }
      return line;
    } else {
      const m = line.match(/^(\s*)/);
      const indent = m ? m[1] : '';
      if (idx === 0) firstLineDelta = 2;
      totalDelta += 2;
      return `${indent}% ${line.slice(indent.length)}`;
    }
  });

  const nextBlock = updatedLines.join('\n');
  const nextValue = source.slice(0, blockStart) + nextBlock + source.slice(blockEnd);

  const nextSelectionStart = Math.max(blockStart, safeStart + firstLineDelta);
  const nextSelectionEnd = Math.max(nextSelectionStart, safeEnd + totalDelta);

  return {
    nextValue,
    nextSelectionStart,
    nextSelectionEnd,
    action: allCommented ? 'uncommented' : 'commented',
    affectedLineCount: blockLines.length,
  };
}

export interface DocumentFigureOption {
  num: number;
  label: string;
  caption: string;
  imagePath: string;
  line: number;
}

/**
 * Extract all \begin{figure}...\end{figure} entries (with labels, captions, and image paths)
 * from a LaTeX source document so users can insert \ref{fig:...} references in one click.
 */
export function extractDocumentFigures(source: string): DocumentFigureOption[] {
  const figures: DocumentFigureOption[] = [];
  const regex = /\\begin\{figure\*?\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{figure\*?\}/g;
  let match: RegExpExecArray | null;
  let num = 0;

  while ((match = regex.exec(source)) !== null) {
    num++;
    const content = match[1];
    const line = source.slice(0, match.index).split('\n').length;
    const labelMatch = content.match(/\\label\{([^}]+)\}/);
    const captionMatch = content.match(/\\caption(?:\[[^\]]*\])?\{([^}]*)\}/);
    const imgMatch = content.match(/\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/);

    const label = labelMatch ? labelMatch[1].trim() : '';
    const caption = captionMatch ? captionMatch[1].trim() : `图 ${num}`;
    const imagePath = imgMatch ? imgMatch[1].trim() : '';

    if (label) {
      figures.push({ num, label, caption, imagePath, line });
    }
  }

  return figures;
}

export interface BuildFigureSnippetOptions {
  imagePath: string;
  caption: string;
  label: string;
  width?: string;
  placement?: string;
}

/**
 * Sanitize a user-provided image filename/label into a safe LaTeX figure label (fig:...).
 */
export function buildSafeFigureLabel(raw: string): string {
  const base = raw
    .replace(/^fig:/i, '')
    .replace(/\.[a-zA-Z0-9]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return `fig:${base || 'diagram'}`;
}

/**
 * Generate a standard publication-grade LaTeX figure environment snippet.
 */
export function buildLatexFigureSnippet(opts: BuildFigureSnippetOptions): string {
  const cleanPath = opts.imagePath.trim() || 'figures/diagram.png';
  const cleanCaption = opts.caption.trim() || '实验结果示意图';
  const cleanLabel = buildSafeFigureLabel(opts.label || cleanPath);
  const width = opts.width?.trim() || '0.85\\textwidth';
  const placement = opts.placement?.trim() || 'htbp';

  return [
    `\\begin{figure}[${placement}]`,
    '  \\centering',
    `  \\includegraphics[width=${width}]{${cleanPath}}`,
    `  \\caption{${cleanCaption}}`,
    `  \\label{${cleanLabel}}`,
    '\\end{figure}',
  ].join('\n');
}

export type ParsedReferenceIdentifier =
  | { kind: 'doi'; id: string; url: string }
  | { kind: 'arxiv'; id: string; url: string }
  | null;

/**
 * Strictly parse a pasted DOI (raw or doi.org URL) or arXiv identifier (raw, arXiv:..., or arxiv.org URL).
 * Returns null if the input does not match a strict canonical DOI or arXiv identifier (preventing SSRF).
 */
export function parseReferenceIdentifier(rawInput: string): ParsedReferenceIdentifier {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 300) return null;

  // 1. Check arXiv URL or prefix first (e.g. https://arxiv.org/abs/2010.08895v2, arXiv:2303.08774, 2010.08895)
  const arxivUrlMatch = trimmed.match(
    /(?:https?:\/\/)?(?:www\.)?arxiv\.org\/(?:abs|pdf)\/((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)(?:\.pdf)?(?:[?#].*)?$/i,
  );
  if (arxivUrlMatch) {
    const id = arxivUrlMatch[1];
    return { kind: 'arxiv', id, url: `https://arxiv.org/abs/${id}` };
  }

  const arxivPrefixMatch = trimmed.match(
    /^(?:arxiv\s*:\s*)?((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)$/i,
  );
  if (arxivPrefixMatch) {
    const id = arxivPrefixMatch[1];
    return { kind: 'arxiv', id, url: `https://arxiv.org/abs/${id}` };
  }

  // 2. Check arXiv DOI form (10.48550/arXiv.2010.08895)
  const arxivDoiMatch = trimmed.match(
    /(?:https?:\/\/(?:dx\.)?doi\.org\/|doi\s*:\s*)?10\.48550\/arxiv\.(\d{4}\.\d{4,5}(?:v\d+)?)/i,
  );
  if (arxivDoiMatch) {
    const id = arxivDoiMatch[1];
    return { kind: 'arxiv', id, url: `https://arxiv.org/abs/${id}` };
  }

  // 3. Check DOI URL, doi: prefix, or bare DOI (10.xxxx/...)
  const doiMatch = trimmed.match(
    /(?:https?:\/\/(?:dx\.)?doi\.org\/|doi\s*:\s*)?(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)/i,
  );
  if (doiMatch) {
    const id = doiMatch[1].replace(/[.,;]+$/, '');
    if (id.length <= 180 && /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/.test(id)) {
      return { kind: 'doi', id, url: `https://doi.org/${id}` };
    }
  }

  return null;
}

/**
 * Validate external DOI / arXiv URLs before rendering anchor hrefs.
 */
export function buildSafeDoiUrl(doi?: string): string | null {
  if (!doi) return null;
  const parsed = parseReferenceIdentifier(doi);
  if (parsed?.kind === 'doi') return parsed.url;
  return null;
}

export function buildSafeArxivUrl(arxivId?: string): string | null {
  if (!arxivId) return null;
  const parsed = parseReferenceIdentifier(arxivId);
  if (parsed?.kind === 'arxiv') return parsed.url;
  return null;
}

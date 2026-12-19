import katex from 'katex';

export type CompilerEngine = 'xelatex' | 'lualatex' | 'pdflatex' | 'latex' | 'uplatex';
export type TexLiveVersion = '2025' | '2024' | '2023';
export type CompileMode = 'normal' | 'draft';
export type BibEngine = 'bibtex' | 'biber';

export interface CompilerEngineMeta {
  id: CompilerEngine;
  name: string;
  shortLabel: string;
  cjkNative: boolean;
  summary: string;
  bestFor: string;
}

export const COMPILER_ENGINES: CompilerEngineMeta[] = [
  {
    id: 'xelatex',
    name: 'XeLaTeX',
    shortLabel: 'XeLaTeX',
    cjkNative: true,
    summary: '原生 Unicode 与系统字体引擎，完美支持 ctex / xeCJK 中英混排。',
    bestFor: '中文论文、学位论文、双语文档（推荐）',
  },
  {
    id: 'lualatex',
    name: 'LuaLaTeX',
    shortLabel: 'LuaLaTeX',
    cjkNative: true,
    summary: '现代可扩展 TeX 引擎，原生 OpenType 字体、微排版与 Lua 脚本支持。',
    bestFor: '复杂排版、现代宏包、自动化图表',
  },
  {
    id: 'pdflatex',
    name: 'pdfLaTeX',
    shortLabel: 'pdfLaTeX',
    cjkNative: false,
    summary: '经典高速编译引擎，arXiv 与 IEEE / ACM 英文期刊默认标准。',
    bestFor: '纯英文国际顶会论文、快速编译',
  },
  {
    id: 'latex',
    name: 'LaTeX (dvipdfmx)',
    shortLabel: 'LaTeX',
    cjkNative: false,
    summary: '传统 DVI 管线，兼容老旧 EPS 矢量图与 PSTricks 绘图宏包。',
    bestFor: '传统 EPS 矢量图、历史工程迁移',
  },
  {
    id: 'uplatex',
    name: 'upLaTeX',
    shortLabel: 'upLaTeX',
    cjkNative: true,
    summary: '东亚 Unicode pTeX 引擎，针对中日文标点挤压与竖排排版深度优化。',
    bestFor: '东亚期刊规范、精细汉字标点排版',
  },
];

export interface CompilerConfig {
  engine: CompilerEngine;
  texLiveVersion: TexLiveVersion;
  compileMode: CompileMode;
  bibEngine: BibEngine;
  autoCompile: boolean;
  stopOnFirstError: boolean;
}

export const DEFAULT_COMPILER_CONFIG: CompilerConfig = {
  engine: 'xelatex',
  texLiveVersion: '2025',
  compileMode: 'normal',
  bibEngine: 'bibtex',
  autoCompile: true,
  stopOnFirstError: false,
};

export interface ProjectFileAsset {
  content?: string;
  objectUrl?: string;
  kind: 'text' | 'image' | 'other';
}

export type ProjectFileMap = Record<string, ProjectFileAsset>;

export interface CompileLogEntry {
  level: 'info' | 'warn' | 'error';
  step: string;
  message: string;
}

export interface LatexDiagnostic {
  id: string;
  line: number;
  severity: 'error' | 'warning' | 'suggestion';
  category: 'syntax' | 'math' | 'cjk' | 'style' | 'compiler';
  title: string;
  explanation: string;
  originalSnippet?: string;
  suggestedFix?: string;
  source: 'local' | 'ai';
}

export interface OutlineNode {
  id: string;
  level: 1 | 2 | 3;
  title: string;
  numberLabel: string;
  line: number;
}

export interface BibEntry {
  key: string;
  type: string;
  author: string;
  title: string;
  venue: string;
  year: string;
  pages?: string;
}

export interface CompiledLatexResult {
  html: string;
  documentClass: string;
  isBeamer: boolean;
  isTwoColumn: boolean;
  isCjk: boolean;
  engineUsed: CompilerEngine;
  compileMode: CompileMode;
  texLiveVersion: TexLiveVersion;
  compileDurationMs: number;
  resolvedFiles: string[];
  resolvedBibCount: number;
  compileLog: CompileLogEntry[];
  metadata: {
    title: string;
    author: string;
    date: string;
  };
  outline: OutlineNode[];
  diagnostics: LatexDiagnostic[];
  labelPreviews: Record<string, { num: string; html: string; line: number }>;
  bibPreviews: Record<string, { num: number; html: string; line: number }>;
  stats: {
    characters: number;
    cjkCount: number;
    wordCount: number;
    equationCount: number;
    sectionCount: number;
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^(https?:\/\/|mailto:|#|blob:|data:image\/)/i.test(trimmed)) {
    return trimmed.replace(/"/g, '&quot;');
  }
  return '#';
}

function normalizeProjectPath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

function findProjectAsset(
  projectFiles: ProjectFileMap | undefined,
  rawPath: string,
  defaultExtensions: string[],
): { path: string; asset: ProjectFileAsset } | null {
  if (!projectFiles) return null;
  const norm = normalizeProjectPath(rawPath);
  const candidates = [norm];
  for (const ext of defaultExtensions) {
    if (!norm.toLowerCase().endsWith(ext)) {
      candidates.push(`${norm}${ext}`);
    }
  }

  for (const cand of candidates) {
    if (projectFiles[cand]) {
      return { path: cand, asset: projectFiles[cand] };
    }
  }

  // Case-insensitive or basename match inside nested folders
  const entries = Object.entries(projectFiles);
  for (const cand of candidates) {
    const lower = cand.toLowerCase();
    const match = entries.find(([k]) => {
      const nk = normalizeProjectPath(k).toLowerCase();
      return nk === lower || nk.endsWith(`/${lower}`);
    });
    if (match) {
      return { path: match[0], asset: match[1] };
    }
  }

  return null;
}

/**
 * Parse BibTeX (.bib) entries into structured academic references.
 */
export function parseBibtexEntries(bibText: string): BibEntry[] {
  const entries: BibEntry[] = [];
  const entryRegex = /@([a-zA-Z]+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)\n\}/g;
  let m: RegExpExecArray | null;

  while ((m = entryRegex.exec(bibText)) !== null) {
    const type = m[1].toLowerCase();
    if (type === 'comment' || type === 'preamble' || type === 'string') continue;
    const key = m[2].trim();
    const body = m[3];

    const extractField = (fieldName: string): string => {
      const re = new RegExp(`\\b${fieldName}\\s*=\\s*(?:\\{([\\s\\S]*?)\\}|"([^"]*)"|(\\d+))`, 'i');
      const fm = body.match(re);
      const raw = fm ? (fm[1] ?? fm[2] ?? fm[3] ?? '') : '';
      return raw.replace(/\s+/g, ' ').replace(/[{}]/g, '').trim();
    };

    const author = extractField('author') || extractField('editor') || 'Anonymous';
    const title = extractField('title') || key;
    const venue =
      extractField('journal') ||
      extractField('booktitle') ||
      extractField('publisher') ||
      extractField('howpublished') ||
      '';
    const year = extractField('year') || '';
    const pages = extractField('pages') || undefined;

    entries.push({ key, type, author, title, venue, year, pages });
  }

  return entries;
}

/**
 * Extract balanced braced argument starting at index where source[start] === '{'.
 */
function extractBraced(source: string, start: number): { content: string; endIndex: number } | null {
  if (source[start] !== '{') return null;
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (ch === '\\' && i + 1 < source.length) {
      i++;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return { content: source.slice(start + 1, i), endIndex: i + 1 };
      }
    }
  }
  return null;
}

/**
 * Strip LaTeX % comments while preserving escaped \% and line structure.
 */
function stripComments(source: string): string {
  return source
    .split('\n')
    .map((line) => {
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '\\') {
          i++;
          continue;
        }
        if (line[i] === '%') {
          return line.slice(0, i);
        }
      }
      return line;
    })
    .join('\n');
}

/**
 * Expand multi-file \input{...} and \include{...} directives using projectFiles.
 */
function expandProjectIncludes(
  source: string,
  projectFiles: ProjectFileMap | undefined,
  log: CompileLogEntry[],
  resolvedFiles: string[],
  depth = 0,
  visited = new Set<string>(),
): string {
  if (!projectFiles || depth >= 6) return source;
  return source.replace(/\\(input|include)\{([^}]+)\}/g, (full, cmd: string, rawPath: string) => {
    const found = findProjectAsset(projectFiles, rawPath, ['.tex']);
    if (!found || found.asset.kind !== 'text' || typeof found.asset.content !== 'string') {
      log.push({
        level: 'warn',
        step: '多文件解析',
        message: `未在工作区找到 \\${cmd}{${rawPath}}，已保留原始引用标记。`,
      });
      return full;
    }
    if (visited.has(found.path)) {
      log.push({
        level: 'warn',
        step: '多文件解析',
        message: `检测到循环引用 ${found.path}，已自动跳过。`,
      });
      return '';
    }
    visited.add(found.path);
    if (!resolvedFiles.includes(found.path)) {
      resolvedFiles.push(found.path);
    }
    log.push({
      level: 'info',
      step: '多文件解析',
      message: `已载入子文件 ${found.path} (${found.asset.content.length} 字符)`,
    });
    const expanded = expandProjectIncludes(
      found.asset.content,
      projectFiles,
      log,
      resolvedFiles,
      depth + 1,
      visited,
    );
    return cmd === 'include' ? `\n\n${expanded}\n\n` : expanded;
  });
}

/**
 * Insert \allowbreak after commas at top-level or inside plain delimiter groups
 * (skipping subscripts/superscripts like d_{k,n} and tabular/matrix environments)
 * so long vectors and expressions wrap naturally like real PDF typesetting.
 */
export function injectMathWrapOpportunities(tex: string): string {
  // Don't touch environments that manage their own 2D column layout
  if (/\\begin\{(bmatrix|pmatrix|vmatrix|Vmatrix|Bmatrix|matrix|smallmatrix|array|cases|dcases|aligned|gathered|split)\}/.test(tex)) {
    return tex;
  }

  let out = '';
  let braceDepth = 0;
  let scriptBraceDepth = -1;

  for (let i = 0; i < tex.length; i++) {
    const ch = tex[i];

    // Preserve escaped sequences intact (e.g. \, \; \{ \})
    if (ch === '\\' && i + 1 < tex.length) {
      const next = tex[i + 1];
      out += ch + next;
      i++;
      continue;
    }

    if ((ch === '_' || ch === '^') && tex[i + 1] === '{') {
      if (scriptBraceDepth === -1) {
        scriptBraceDepth = braceDepth + 1;
      }
      out += ch;
      continue;
    }

    if (ch === '{') {
      braceDepth++;
      out += ch;
      continue;
    }

    if (ch === '}') {
      if (scriptBraceDepth === braceDepth) {
        scriptBraceDepth = -1;
      }
      braceDepth = Math.max(0, braceDepth - 1);
      out += ch;
      continue;
    }

    if (ch === ',' && scriptBraceDepth === -1 && braceDepth <= 1) {
      out += ',\\allowbreak ';
      continue;
    }

    out += ch;
  }

  return out;
}

/**
 * Split a multi-row math environment (align/gather/eqnarray/multline) by top-level \\
 * without splitting inside nested matrices, cases, or split blocks.
 */
function splitTopLevelMathRows(body: string): string[] {
  const rows: string[] = [];
  let current = '';
  let nestedEnvDepth = 0;

  for (let i = 0; i < body.length; i++) {
    if (body.startsWith('\\begin{', i)) {
      nestedEnvDepth++;
      current += '\\begin{';
      i += 6;
      continue;
    }
    if (body.startsWith('\\end{', i)) {
      nestedEnvDepth = Math.max(0, nestedEnvDepth - 1);
      current += '\\end{';
      i += 4;
      continue;
    }
    if (nestedEnvDepth === 0 && body[i] === '\\' && body[i + 1] === '\\') {
      // Skip optional vertical spacing argument like \\[4pt] or \\*
      let j = i + 2;
      if (body[j] === '*') j++;
      if (body[j] === '[') {
        const closeBracket = body.indexOf(']', j);
        if (closeBracket !== -1) j = closeBracket + 1;
      }
      rows.push(current);
      current = '';
      i = j - 1;
      continue;
    }
    current += body[i];
  }
  if (current.trim().length > 0) {
    rows.push(current);
  }
  return rows;
}

/**
 * Sanitize a LaTeX array/tabular column specification so KaTeX accepts it cleanly.
 * Expands `*{n}{spec}`, strips `@{...}`, `!{...}`, `>{...}`, `<{...}`, converts `p{...}`/`m{...}`/`b{...}`/`X`/`S` to `l`,
 * and keeps only KaTeX-supported alignment/divider tokens (`l`, `c`, `r`, `|`, `:`).
 */
export function sanitizeArrayColumnSpec(rawSpec: string): string {
  // Expand *{n}{subspec} up to 4 nested passes
  let spec = rawSpec;
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    let out = '';
    for (let i = 0; i < spec.length; i++) {
      if (spec[i] === '*') {
        let j = i + 1;
        while (j < spec.length && /\s/.test(spec[j])) j++;
        const countArg = extractBraced(spec, j);
        if (countArg) {
          let k = countArg.endIndex;
          while (k < spec.length && /\s/.test(spec[k])) k++;
          const bodyArg = extractBraced(spec, k);
          if (bodyArg) {
            const repeatCount = Math.min(24, Math.max(0, parseInt(countArg.content.trim(), 10) || 0));
            out += bodyArg.content.repeat(repeatCount);
            i = bodyArg.endIndex - 1;
            changed = true;
            continue;
          }
        }
      }
      out += spec[i];
    }
    spec = out;
    if (!changed) break;
  }

  let sanitized = '';
  for (let i = 0; i < spec.length; i++) {
    const ch = spec[i];
    if (ch === '@' || ch === '!' || ch === '>' || ch === '<') {
      let j = i + 1;
      while (j < spec.length && /\s/.test(spec[j])) j++;
      if (spec[j] === '{') {
        const arg = extractBraced(spec, j);
        if (arg) {
          i = arg.endIndex - 1;
          continue;
        }
      }
      continue;
    }
    if (ch === 'p' || ch === 'm' || ch === 'b') {
      let j = i + 1;
      while (j < spec.length && /\s/.test(spec[j])) j++;
      if (spec[j] === '{') {
        const arg = extractBraced(spec, j);
        if (arg) {
          sanitized += 'l';
          i = arg.endIndex - 1;
          continue;
        }
      }
    }
    if (ch === 'X' || ch === 'S') {
      sanitized += 'l';
      continue;
    }
    if (ch === 'l' || ch === 'c' || ch === 'r' || ch === '|' || ch === ':') {
      sanitized += ch;
    }
  }

  return /[lcr]/.test(sanitized) ? sanitized : 'l';
}

/**
 * Rewrite unsupported column specs inside \begin{array} / \begin{darray} (e.g. `{@{}l@{\;}l@{}}`)
 * into KaTeX-compatible column specs (`{ll}`) using balanced brace parsing.
 */
export function sanitizeLatexArraySpecs(tex: string): string {
  const re = /\\begin\{(d?array)\}/g;
  let out = '';
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(tex)) !== null) {
    const afterBegin = match.index + match[0].length;
    let cursor = afterBegin;
    while (cursor < tex.length && /\s/.test(tex[cursor])) cursor++;
    // Optional vertical alignment [t], [c], [b]
    if (tex[cursor] === '[') {
      const closeBracket = tex.indexOf(']', cursor);
      if (closeBracket !== -1) {
        cursor = closeBracket + 1;
        while (cursor < tex.length && /\s/.test(tex[cursor])) cursor++;
      }
    }
    if (tex[cursor] === '{') {
      const specArg = extractBraced(tex, cursor);
      if (specArg) {
        const cleanSpec = sanitizeArrayColumnSpec(specArg.content);
        out += tex.slice(lastIdx, cursor) + `{${cleanSpec}}`;
        lastIdx = specArg.endIndex;
        re.lastIndex = specArg.endIndex;
        continue;
      }
    }
  }

  return out + tex.slice(lastIdx);
}

/**
 * Safely unwrap commands like \resizebox{w}{h}{body} or \scalebox{s}[v]{body}
 * using balanced brace extraction so nested math environments remain intact.
 */
function unwrapBalancedCommandArg(
  tex: string,
  cmdName: string,
  keepArgIndex: number,
  totalArgs: number,
  allowOptAfterFirst = false,
): string {
  const needle = `\\${cmdName}`;
  let result = tex;
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    let out = '';
    let i = 0;
    while (i < result.length) {
      const idx = result.indexOf(needle, i);
      if (idx === -1) {
        out += result.slice(i);
        break;
      }
      const nextChar = result[idx + needle.length];
      if (nextChar && /[a-zA-Z]/.test(nextChar)) {
        out += result.slice(i, idx + needle.length);
        i = idx + needle.length;
        continue;
      }
      let cursor = idx + needle.length;
      const args: string[] = [];
      let ok = true;
      for (let a = 0; a < totalArgs; a++) {
        while (cursor < result.length && /\s/.test(result[cursor])) cursor++;
        if (allowOptAfterFirst && a === 1 && result[cursor] === '[') {
          const closeB = result.indexOf(']', cursor);
          if (closeB !== -1) {
            cursor = closeB + 1;
            while (cursor < result.length && /\s/.test(result[cursor])) cursor++;
          }
        }
        const braced = extractBraced(result, cursor);
        if (!braced) {
          ok = false;
          break;
        }
        args.push(braced.content);
        cursor = braced.endIndex;
      }
      if (ok && args[keepArgIndex] !== undefined) {
        let inner = args[keepArgIndex].trim();
        if (inner.startsWith('$$') && inner.endsWith('$$') && inner.length >= 4) {
          inner = inner.slice(2, -2).trim();
        } else if (inner.startsWith('$') && inner.endsWith('$') && inner.length >= 2) {
          inner = inner.slice(1, -1).trim();
        } else if (inner.startsWith('\\(') && inner.endsWith('\\)') && inner.length >= 4) {
          inner = inner.slice(2, -2).trim();
        }
        out += result.slice(i, idx) + inner;
        i = cursor;
        changed = true;
      } else {
        out += result.slice(i, idx + needle.length);
        i = idx + needle.length;
      }
    }
    result = out;
    if (!changed) break;
  }
  return result;
}

/**
 * Convert \intertext{...} and \shortintertext{...} into KaTeX-compatible \text{...}.
 */
function replaceIntertextCommands(tex: string): string {
  let result = tex;
  for (const cmd of ['\\shortintertext', '\\intertext']) {
    let out = '';
    let i = 0;
    while (i < result.length) {
      const idx = result.indexOf(cmd, i);
      if (idx === -1) {
        out += result.slice(i);
        break;
      }
      let cursor = idx + cmd.length;
      while (cursor < result.length && /\s/.test(result[cursor])) cursor++;
      const arg = extractBraced(result, cursor);
      if (!arg) {
        out += result.slice(i, idx + cmd.length);
        i = idx + cmd.length;
        continue;
      }
      const before = out + result.slice(i, idx);
      const after = result.slice(arg.endIndex);
      const hasLeadingBreak = /\\\\\s*$|\\begin\{[a-zA-Z*]+\}\s*$/.test(before.trimEnd());
      const hasTrailingBreak = /^\s*(\\\\|\\end\{[a-zA-Z*]+\})/.test(after);
      const prefix = before.trim().length > 0 && !hasLeadingBreak ? ' \\\\ ' : '';
      const suffix = after.trim().length > 0 && !hasTrailingBreak ? ' \\\\ ' : '';
      out += result.slice(i, idx) + `${prefix}\\text{${arg.content}}${suffix}`;
      i = arg.endIndex;
    }
    result = out;
  }
  return result;
}

/**
 * Convert \begin{numcases}{LHS}...\end{numcases} and subnumcases into standard equation + cases.
 */
function convertNumcasesEnvironments(source: string): string {
  const re = /\\begin\{(subnumcases|numcases)\}/g;
  let out = '';
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    const envName = match[1];
    let cursor = match.index + match[0].length;
    while (cursor < source.length && /\s/.test(source[cursor])) cursor++;
    const lhsArg = extractBraced(source, cursor);
    if (!lhsArg) continue;
    const endTag = `\\end{${envName}}`;
    const endIdx = source.indexOf(endTag, lhsArg.endIndex);
    if (endIdx === -1) continue;
    const inner = source.slice(lhsArg.endIndex, endIdx);
    const replacement = `\\begin{equation}${lhsArg.content}\\begin{cases}${inner}\\end{cases}\\end{equation}`;
    out += source.slice(lastIdx, match.index) + replacement;
    lastIdx = endIdx + endTag.length;
    re.lastIndex = lastIdx;
  }
  return out + source.slice(lastIdx);
}

/**
 * Extract KaTeX-compatible math macros from preamble (\newcommand, \renewcommand, \providecommand,
 * \DeclareMathOperator, simple \def) merged with standard academic control/optimization defaults.
 */
export function extractPreambleMacros(cleaned: string): Record<string, string> {
  const macros: Record<string, string> = {
    '\\Sym': '\\operatorname{Sym}',
    '\\col': '\\operatorname{col}',
    '\\diag': '\\operatorname{diag}',
    '\\He': '\\operatorname{He}',
    '\\tr': '\\operatorname{tr}',
    '\\rank': '\\operatorname{rank}',
    '\\sgn': '\\operatorname{sgn}',
    '\\argmin': '\\operatorname*{arg\\,min}',
    '\\argmax': '\\operatorname*{arg\\,max}',
    '\\bm': '\\boldsymbol',
    '\\mathbbm': '\\mathbb',
    '\\mathscr': '\\mathcal',
    '\\qedhere': '',
  };

  const beginDocIdx = cleaned.indexOf('\\begin{document}');
  const scope = beginDocIdx !== -1 ? cleaned.slice(0, beginDocIdx) : cleaned;

  const isSafeKatexBody = (name: string, body: string): boolean => {
    if (!body) return true;
    // Skip internal TeX hacks or self-referential macros that can cause KaTeX infinite expansion
    if (/@|\\if[a-zA-Z]*|\\expandafter|\\csname|\\makeat/.test(body)) return false;
    const selfRef = new RegExp(`\\\\${name}(?![a-zA-Z])`);
    if (selfRef.test(body)) return false;
    return true;
  };

  // \newcommand, \renewcommand, \providecommand (optional *, braced or unbraced cmd, optional [n])
  const newCmdRe = /\\(?:re|provide)?newcommand\*?\s*(?:\{\\([a-zA-Z]+)\}|\\([a-zA-Z]+))\s*(?:\[(\d+)\]\s*)?(?:\[[^\]]*\]\s*)?(?=\{)/g;
  let m: RegExpExecArray | null;
  while ((m = newCmdRe.exec(scope)) !== null) {
    const name = m[1] || m[2];
    const fullMatch = m[0];
    // Skip definitions with optional default parameter [n][default] which KaTeX macros don't support
    const bracketCount = (fullMatch.match(/\[/g) || []).length;
    const bodyStart = m.index + fullMatch.length;
    const bodyArg = extractBraced(scope, bodyStart);
    if (!bodyArg) continue;
    if (bracketCount <= 1 && isSafeKatexBody(name, bodyArg.content)) {
      macros[`\\${name}`] = bodyArg.content;
    }
    newCmdRe.lastIndex = bodyArg.endIndex;
  }

  // \DeclareMathOperator and \DeclareMathOperator*
  const opRe = /\\DeclareMathOperator(\*)?\s*(?:\{\\([a-zA-Z]+)\}|\\([a-zA-Z]+))\s*(?=\{)/g;
  while ((m = opRe.exec(scope)) !== null) {
    const starred = Boolean(m[1]);
    const name = m[2] || m[3];
    const bodyStart = m.index + m[0].length;
    const bodyArg = extractBraced(scope, bodyStart);
    if (!bodyArg) continue;
    if (isSafeKatexBody(name, bodyArg.content)) {
      macros[`\\${name}`] = starred
        ? `\\operatorname*{${bodyArg.content}}`
        : `\\operatorname{${bodyArg.content}}`;
    }
    opRe.lastIndex = bodyArg.endIndex;
  }

  // Parameterless \def\cmd{body}
  const defRe = /\\def\\([a-zA-Z]+)\s*(?=\{)/g;
  while ((m = defRe.exec(scope)) !== null) {
    const name = m[1];
    const bodyStart = m.index + m[0].length;
    const bodyArg = extractBraced(scope, bodyStart);
    if (!bodyArg) continue;
    if (isSafeKatexBody(name, bodyArg.content)) {
      macros[`\\${name}`] = bodyArg.content;
    }
    defRe.lastIndex = bodyArg.endIndex;
  }

  return macros;
}

interface TheoremDef {
  zh: string;
  en: string;
  unnumbered?: boolean;
}

/**
 * Build theorem-like environment map from built-in long/short academic aliases
 * plus any \newtheorem declarations in the document preamble.
 */
function extractPreambleTheorems(cleaned: string): Record<string, TheoremDef> {
  const defs: Record<string, TheoremDef> = {
    theorem: { zh: '定理', en: 'Theorem' },
    thm: { zh: '定理', en: 'Theorem' },
    lemma: { zh: '引理', en: 'Lemma' },
    lem: { zh: '引理', en: 'Lemma' },
    proposition: { zh: '命题', en: 'Proposition' },
    prop: { zh: '命题', en: 'Proposition' },
    definition: { zh: '定义', en: 'Definition' },
    defn: { zh: '定义', en: 'Definition' },
    def: { zh: '定义', en: 'Definition' },
    corollary: { zh: '推论', en: 'Corollary' },
    cor: { zh: '推论', en: 'Corollary' },
    coro: { zh: '推论', en: 'Corollary' },
    remark: { zh: '注', en: 'Remark' },
    rem: { zh: '注', en: 'Remark' },
    rmk: { zh: '注', en: 'Remark' },
    assumption: { zh: '假设', en: 'Assumption' },
    assum: { zh: '假设', en: 'Assumption' },
    assump: { zh: '假设', en: 'Assumption' },
    example: { zh: '例', en: 'Example' },
    exmp: { zh: '例', en: 'Example' },
    exam: { zh: '例', en: 'Example' },
    ex: { zh: '例', en: 'Example' },
    problem: { zh: '问题', en: 'Problem' },
    prob: { zh: '问题', en: 'Problem' },
    property: { zh: '性质', en: 'Property' },
    pty: { zh: '性质', en: 'Property' },
    claim: { zh: '断言', en: 'Claim' },
    conjecture: { zh: '猜想', en: 'Conjecture' },
    conj: { zh: '猜想', en: 'Conjecture' },
    axiom: { zh: '公理', en: 'Axiom' },
    criterion: { zh: '判据', en: 'Criterion' },
  };

  const beginDocIdx = cleaned.indexOf('\\begin{document}');
  const scope = beginDocIdx !== -1 ? cleaned.slice(0, beginDocIdx) : cleaned;
  const thmRe = /\\newtheorem(\*)?\{([a-zA-Z0-9_-]+)\}(?:\[[^\]]*\])?\{([^}]+)\}(?:\[[^\]]*\])?/g;
  let m: RegExpExecArray | null;
  while ((m = thmRe.exec(scope)) !== null) {
    const unnumbered = Boolean(m[1]);
    const envName = m[2].trim();
    const title = m[3].trim();
    if (envName && title) {
      defs[envName] = { zh: title, en: title, unnumbered };
    }
  }
  return defs;
}

export function normalizeMathTex(rawTex: string, displayMode: boolean): string {
  let tex = rawTex
    .replace(/@@SL:\d+@@/g, '')
    .replace(/\\allowdisplaybreaks(?:\[\d+\])?/g, '')
    .replace(/\\displaybreak(?:\[\d+\])?/g, '')
    .replace(/\\(begingroup|endgroup|bgroup|egroup|qedhere|selectfont)\b/g, '')
    .replace(/\\(setlength|addtolength|fontsize)\{[^}]*\}\{[^}]*\}/g, '')
    .replace(/\\hdotsfor(?:\[[^\]]*\])?\{[^}]*\}/g, '\\cdots')
    .replace(/\\begin\{alignat\*?\}\{[^}]*\}/g, '\\begin{aligned}')
    .replace(/\\end\{alignat\*?\}/g, '\\end{aligned}')
    .replace(/\\begin\{alignedat\}\{[^}]*\}/g, '\\begin{aligned}')
    .replace(/\\end\{alignedat\}/g, '\\end{aligned}')
    .replace(/\\begin\{subequations\}/g, '')
    .replace(/\\end\{subequations\}/g, '');

  tex = unwrapBalancedCommandArg(tex, 'resizebox', 2, 3, false);
  tex = unwrapBalancedCommandArg(tex, 'scalebox', 1, 2, true);
  tex = replaceIntertextCommands(tex);
  tex = sanitizeLatexArraySpecs(tex);
  tex = tex.trim();

  if (displayMode) {
    tex = injectMathWrapOpportunities(tex);
  } else {
    tex = injectMathWrapOpportunities(tex);
  }
  return tex;
}

function renderKatexSafe(tex: string, displayMode: boolean, macros: Record<string, string>): string {
  try {
    const normalized = normalizeMathTex(tex, displayMode);
    if (!normalized) return '';
    return katex.renderToString(normalized, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      macros,
    });
  } catch {
    return `<span class="latex-math-error">${escapeHtml(tex)}</span>`;
  }
}

function toChineseNumeral(n: number): string {
  const digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  if (n <= 10) return n === 10 ? '十' : digits[n] || String(n);
  if (n < 20) return `十${digits[n - 10]}`;
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return `${digits[tens]}十${ones > 0 ? digits[ones] : ''}`;
}

/**
 * Fast, deterministic static LaTeX linter with Overleaf-style compiler compatibility checks.
 */
export function lintLatex(
  source: string,
  config: Partial<CompilerConfig> = DEFAULT_COMPILER_CONFIG,
): LatexDiagnostic[] {
  const engine = config.engine ?? DEFAULT_COMPILER_CONFIG.engine;
  const diagnostics: LatexDiagnostic[] = [];
  const lines = source.split('\n');

  const envStack: Array<{ name: string; line: number }> = [];
  let braceBalance = 0;
  let lastUnclosedBraceLine = 1;
  let hasDocClass = false;
  let hasBeginDoc = false;
  let hasEndDoc = false;
  let hasCjkChars = false;
  let firstCjkLine = 1;
  let usesCtexOrFontspecLine: number | null = null;
  let usesXeCjkLine: number | null = null;
  let usesDirectLuaLine: number | null = null;
  let usesCjkUtf8 = false;

  let inVerbatimEnv: string | null = null;
  let openInlineDollarLine: number | null = null;

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    const rawLine = lines[idx];

    if (inVerbatimEnv) {
      if (rawLine.includes(`\\end{${inVerbatimEnv}}`)) {
        inVerbatimEnv = null;
      }
      continue;
    }

    const verbBeginMatch = rawLine.match(/\\begin\{(verbatim|lstlisting)\}/);
    if (verbBeginMatch && !rawLine.includes(`\\end{${verbBeginMatch[1]}}`)) {
      inVerbatimEnv = verbBeginMatch[1];
      continue;
    }

    let line = rawLine;
    for (let i = 0; i < rawLine.length; i++) {
      if (rawLine[i] === '\\') {
        i++;
        continue;
      }
      if (rawLine[i] === '%') {
        line = rawLine.slice(0, i);
        break;
      }
    }

    if (/\\documentclass(\[[^\]]*\])?\{/.test(line)) hasDocClass = true;
    if (/\\begin\{document\}/.test(line)) hasBeginDoc = true;
    if (/\\end\{document\}/.test(line)) hasEndDoc = true;
    if (/\\usepackage(\[[^\]]*\])?\{[^}]*CJKutf8/.test(line)) usesCjkUtf8 = true;

    if (
      usesCtexOrFontspecLine === null &&
      (/\\documentclass(\[[^\]]*\])?\{ctex/.test(line) ||
        /\\usepackage(\[[^\]]*\])?\{[^}]*(ctex|fontspec|xeCJK)/.test(line))
    ) {
      usesCtexOrFontspecLine = lineNum;
    }

    if (usesXeCjkLine === null && /\\usepackage(\[[^\]]*\])?\{[^}]*xeCJK/.test(line)) {
      usesXeCjkLine = lineNum;
    }

    if (usesDirectLuaLine === null && /\\directlua\b/.test(line)) {
      usesDirectLuaLine = lineNum;
    }

    if (!hasCjkChars && /[\u4e00-\u9fff]/.test(line)) {
      hasCjkChars = true;
      firstCjkLine = lineNum;
    }

    // Detect full-width Chinese backslash typo
    if (/＼[a-zA-Z]+/.test(line)) {
      const match = line.match(/＼([a-zA-Z]+)/);
      if (match) {
        diagnostics.push({
          id: `cjk-backslash-${lineNum}`,
          line: lineNum,
          severity: 'error',
          category: 'cjk',
          title: '检测到全角反斜杠',
          explanation: `命令 ${match[0]} 使用了中文全角反斜杠，编译时无法识别，应改为半角 \\${match[1]}。`,
          originalSnippet: match[0],
          suggestedFix: `\\${match[1]}`,
          source: 'local',
        });
      }
    }

    // Track braces (skip \verb|...| inline code)
    const lineForSyntax = line.replace(/\\verb\|[^|]*\|/g, '');
    for (let i = 0; i < lineForSyntax.length; i++) {
      const ch = lineForSyntax[i];
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === '{') {
        if (braceBalance === 0) lastUnclosedBraceLine = lineNum;
        braceBalance++;
      } else if (ch === '}') {
        braceBalance--;
        if (braceBalance < 0) {
          diagnostics.push({
            id: `brace-extra-${lineNum}-${i}`,
            line: lineNum,
            severity: 'error',
            category: 'syntax',
            title: '多余的右花括号 }',
            explanation: `第 ${lineNum} 行存在未匹配的右花括号 "}"，请检查前后命令参数是否遗漏 "{"。`,
            source: 'local',
          });
          braceBalance = 0;
        }
      }
    }

    // Track inline $ parity across lines within the same paragraph (valid LaTeX allows line-wrapped $...$)
    const isParagraphBreak =
      line.trim().length === 0 ||
      /\\(begin|end)\{(document|equation\*?|align\*?|alignat\*?|gather\*?|multline\*?|flalign\*?|eqnarray\*?|figure\*?|table\*?|itemize|enumerate|abstract|proof|pf|IEEEproof)\}/.test(
        line,
      );
    if (isParagraphBreak && openInlineDollarLine !== null) {
      diagnostics.push({
        id: `dollar-unclosed-${openInlineDollarLine}`,
        line: openInlineDollarLine,
        severity: 'error',
        category: 'math',
        title: '行内数学公式 $ 未闭合',
        explanation: `第 ${openInlineDollarLine} 行开启的 "$" 在段落结束前未闭合，请确认是否遗漏配对的 "$" 或转义 "\\$"。`,
        source: 'local',
      });
      openInlineDollarLine = null;
    }

    const strippedDouble = lineForSyntax.replace(/\\\$/g, '').replace(/\$\$/g, '');
    const singleDollarMatches = strippedDouble.match(/\$/g);
    if (singleDollarMatches && singleDollarMatches.length % 2 !== 0) {
      if (openInlineDollarLine === null) {
        openInlineDollarLine = lineNum;
      } else {
        openInlineDollarLine = null;
      }
    }

    // Track \begin{...} and \end{...}
    const envRegex = /\\(begin|end)\{([a-zA-Z0-9_*]+)\}/g;
    let m: RegExpExecArray | null;
    while ((m = envRegex.exec(lineForSyntax)) !== null) {
      const kind = m[1];
      const name = m[2];
      if (kind === 'begin') {
        envStack.push({ name, line: lineNum });
      } else {
        if (envStack.length === 0) {
          diagnostics.push({
            id: `env-orphan-${lineNum}-${name}`,
            line: lineNum,
            severity: 'error',
            category: 'syntax',
            title: `多余的 \\end{${name}}`,
            explanation: `第 ${lineNum} 行关闭了环境 "${name}"，但前方没有对应的 \\begin{${name}}。`,
            source: 'local',
          });
        } else {
          const top = envStack[envStack.length - 1];
          if (top.name === name) {
            envStack.pop();
          } else {
            diagnostics.push({
              id: `env-mismatch-${lineNum}-${name}`,
              line: lineNum,
              severity: 'error',
              category: 'syntax',
              title: `环境不匹配：期望 \\end{${top.name}}，实际为 \\end{${name}}`,
              explanation: `第 ${top.line} 行开启的 \\begin{${top.name}} 在第 ${lineNum} 行被 \\end{${name}} 错误闭合。`,
              originalSnippet: `\\end{${name}}`,
              suggestedFix: `\\end{${top.name}}`,
              source: 'local',
            });
            envStack.pop();
          }
        }
      }
    }
  }

  if (openInlineDollarLine !== null) {
    diagnostics.push({
      id: `dollar-unclosed-${openInlineDollarLine}`,
      line: openInlineDollarLine,
      severity: 'error',
      category: 'math',
      title: '行内数学公式 $ 未闭合',
      explanation: `第 ${openInlineDollarLine} 行开启的 "$" 直到文档末尾仍未闭合，请确认是否遗漏配对的 "$" 或转义 "\\$"。`,
      source: 'local',
    });
  }

  // Overleaf-style compiler compatibility checks
  if (engine === 'pdflatex') {
    if (usesCtexOrFontspecLine !== null) {
      diagnostics.push({
        id: 'compiler-pdflatex-ctex',
        line: usesCtexOrFontspecLine,
        severity: 'warning',
        category: 'compiler',
        title: 'pdfLaTeX 不原生支持 ctex / fontspec 宏包',
        explanation:
          '当前编译器为 pdfLaTeX，但文档使用了 Unicode/中文宏包。参考 Overleaf 最佳实践，建议在右上角编译器菜单切换为 XeLaTeX 或 LuaLaTeX。',
        source: 'local',
      });
    } else if (hasCjkChars && !usesCjkUtf8) {
      diagnostics.push({
        id: 'compiler-pdflatex-cjk',
        line: firstCjkLine,
        severity: 'warning',
        category: 'compiler',
        title: 'pdfLaTeX 编译中文字符可能乱码',
        explanation:
          '文档包含中文内容且未加载 CJKutf8。建议将编译器切换为 XeLaTeX、LuaLaTeX 或 upLaTeX 以获得原生高质量中文排版。',
        source: 'local',
      });
    }
  } else if (engine === 'latex') {
    if (usesCtexOrFontspecLine !== null) {
      diagnostics.push({
        id: 'compiler-dvi-fontspec',
        line: usesCtexOrFontspecLine,
        severity: 'warning',
        category: 'compiler',
        title: 'LaTeX (dvipdfmx) 与 fontspec/xeCJK 兼容性受限',
        explanation: '传统 DVI 引擎不支持现代系统字体直调，建议中文论文改用 XeLaTeX。',
        source: 'local',
      });
    }
  } else if (engine === 'lualatex' && usesXeCjkLine !== null) {
    diagnostics.push({
      id: 'compiler-lua-xecjk',
      line: usesXeCjkLine,
      severity: 'suggestion',
      category: 'compiler',
      title: 'LuaLaTeX 下建议使用 luatexja 或 ctex 替代 xeCJK',
      explanation: 'xeCJK 专为 XeLaTeX 设计；若使用 LuaLaTeX 编译中文，ctex 会自动调度 luatexja 后端。',
      source: 'local',
    });
  }

  if (usesDirectLuaLine !== null && engine !== 'lualatex') {
    diagnostics.push({
      id: 'compiler-directlua',
      line: usesDirectLuaLine,
      severity: 'error',
      category: 'compiler',
      title: '\\directlua 需要 LuaLaTeX 编译器',
      explanation: `当前使用 ${engine}，无法执行 Lua 内嵌代码，请切换编译器至 LuaLaTeX。`,
      source: 'local',
    });
  }

  if (braceBalance > 0) {
    diagnostics.push({
      id: `brace-unclosed-${lastUnclosedBraceLine}`,
      line: lastUnclosedBraceLine,
      severity: 'error',
      category: 'syntax',
      title: `存在 ${braceBalance} 个未闭合的花括号 {`,
      explanation: `从第 ${lastUnclosedBraceLine} 行附近开始的花括号未能正确闭合，可能导致后续排版错乱。`,
      source: 'local',
    });
  }

  for (const unclosed of envStack) {
    diagnostics.push({
      id: `env-unclosed-${unclosed.line}-${unclosed.name}`,
      line: unclosed.line,
      severity: 'error',
      category: 'syntax',
      title: `环境 \\begin{${unclosed.name}} 未闭合`,
      explanation: `第 ${unclosed.line} 行开启了 ${unclosed.name} 环境，但文档末尾前缺少 \\end{${unclosed.name}}。`,
      source: 'local',
    });
  }

  if (hasDocClass && hasBeginDoc && !hasEndDoc) {
    diagnostics.push({
      id: 'missing-end-document',
      line: lines.length,
      severity: 'warning',
      category: 'syntax',
      title: '缺少 \\end{document}',
      explanation: '标准 LaTeX 文档应以 \\end{document} 结尾，以确保跨编译器兼容性。',
      source: 'local',
    });
  }

  // Validate math expressions via KaTeX using the exact same normalization and preamble macros as compileLatex
  const cleaned = stripComments(source);
  const lintMacros = extractPreambleMacros(cleaned);
  const mathSource = convertNumcasesEnvironments(cleaned);
  const mathChecks: Array<{ tex: string; display: boolean; index: number }> = [];

  const displayRegex = /\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\]/g;
  let dm: RegExpExecArray | null;
  while ((dm = displayRegex.exec(mathSource)) !== null) {
    mathChecks.push({ tex: dm[1] ?? dm[2] ?? '', display: true, index: dm.index });
  }

  const envMathRegex =
    /\\begin\{(equation\*?|align\*?|alignat\*?|gather\*?|multline\*?|flalign\*?|eqnarray\*?)\}([\s\S]*?)\\end\{\1\}/g;
  let em: RegExpExecArray | null;
  while ((em = envMathRegex.exec(mathSource)) !== null) {
    const envName = em[1];
    let body = em[2];
    if (envName.startsWith('alignat')) {
      body = body.replace(/^\s*\{[^}]*\}/, '');
    }
    body = body
      .replace(/\\label\{[^}]*\}/g, '')
      .replace(/\\(notag|nonumber)\b/g, '')
      .replace(/\\tag\*?\{[^}]*\}/g, '');
    if (envName.startsWith('align') || envName.startsWith('flalign') || envName.startsWith('eqnarray')) {
      body = `\\begin{aligned}${body}\\end{aligned}`;
    } else if (envName.startsWith('gather') || envName.startsWith('multline')) {
      body = `\\begin{gathered}${body}\\end{gathered}`;
    }
    mathChecks.push({ tex: body, display: true, index: em.index });
  }

  for (const check of mathChecks) {
    const normalized = normalizeMathTex(check.tex, check.display);
    if (!normalized) continue;
    try {
      katex.renderToString(normalized, {
        displayMode: check.display,
        throwOnError: true,
        strict: false,
        macros: { ...lintMacros },
      });
    } catch (err: unknown) {
      const lineNum = mathSource.slice(0, check.index).split('\n').length;
      const errMsg = err instanceof Error ? err.message.replace(/^KaTeX parse error:\s*/i, '') : String(err);
      diagnostics.push({
        id: `katex-err-${lineNum}-${diagnostics.length}`,
        line: lineNum,
        severity: 'error',
        category: 'math',
        title: '数学公式语法错误',
        explanation: `第 ${lineNum} 行公式解析失败：${errMsg}`,
        source: 'local',
      });
    }
  }

  return diagnostics.sort((a, b) => a.line - b.line);
}

/**
 * Extract document outline (\section, \subsection, \subsubsection, Beamer \begin{frame})
 */
export function extractOutline(source: string): OutlineNode[] {
  const lines = source.split('\n');
  const outline: OutlineNode[] = [];
  const isCjkClass = /\\documentclass(\[[^\]]*\])?\{ctex/.test(source);

  let sec = 0;
  let sub = 0;
  let subsub = 0;
  let frameCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('%')) continue;

    const frameMatch = line.match(/\\begin\{frame\}(?:\[[^\]]*\])?(?:\{([^}]+)\})?/);
    if (frameMatch) {
      frameCount++;
      const title = frameMatch[1]?.trim() || `幻灯片 ${frameCount}`;
      outline.push({
        id: `frame-${frameCount}`,
        level: 1,
        title,
        numberLabel: `${frameCount}.`,
        line: i + 1,
      });
      continue;
    }

    const secMatch = line.match(/\\(section|subsection|subsubsection)(\*)?\{(.+)\}/);
    if (secMatch) {
      const kind = secMatch[1];
      const starred = Boolean(secMatch[2]);
      const rawTitle = secMatch[3].replace(/\\[a-zA-Z]+\{([^}]*)\}/g, '$1').trim();
      if (kind === 'section') {
        if (!starred) {
          sec++;
          sub = 0;
          subsub = 0;
        }
        const label = starred ? '' : isCjkClass ? `${toChineseNumeral(sec)}、` : `${sec}`;
        outline.push({
          id: `sec-${i + 1}`,
          level: 1,
          title: rawTitle,
          numberLabel: label,
          line: i + 1,
        });
      } else if (kind === 'subsection') {
        if (!starred) {
          sub++;
          subsub = 0;
        }
        const label = starred ? '' : `${sec}.${sub}`;
        outline.push({
          id: `sub-${i + 1}`,
          level: 2,
          title: rawTitle,
          numberLabel: label,
          line: i + 1,
        });
      } else {
        if (!starred) subsub++;
        const label = starred ? '' : `${sec}.${sub}.${subsub}`;
        outline.push({
          id: `subsub-${i + 1}`,
          level: 3,
          title: rawTitle,
          numberLabel: label,
          line: i + 1,
        });
      }
    }
  }

  return outline;
}

/**
 * Compile LaTeX source into semantic, KaTeX-rendered HTML with Overleaf-style engine,
 * multi-file \input/\include, BibTeX .bib resolution, local image embedding, and SyncTeX line markers.
 */
export function compileLatex(
  source: string,
  options?: {
    config?: Partial<CompilerConfig>;
    projectFiles?: ProjectFileMap;
    mainFileName?: string;
  },
): CompiledLatexResult {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const config: CompilerConfig = { ...DEFAULT_COMPILER_CONFIG, ...(options?.config ?? {}) };
  const projectFiles = options?.projectFiles;
  const compileLog: CompileLogEntry[] = [];
  const resolvedFiles: string[] = [];

  const engineMeta = COMPILER_ENGINES.find((e) => e.id === config.engine) ?? COMPILER_ENGINES[0];
  compileLog.push({
    level: 'info',
    step: '编译启动',
    message: `${engineMeta.name} · TeX Live ${config.texLiveVersion} · ${
      config.compileMode === 'draft' ? '极速草稿模式 (Fast Draft)' : '标准多遍完整编译 (Normal)'
    }${options?.mainFileName ? ` · 主入口 ${options.mainFileName}` : ''}`,
  });

  // Expand \input and \include before linting/compiling when projectFiles are mounted
  const expandedSource = expandProjectIncludes(source, projectFiles, compileLog, resolvedFiles);
  const diagnostics = lintLatex(expandedSource, config);
  const outline = extractOutline(source);
  const cleaned = stripComments(expandedSource);

  // Detect document class & options
  const docClassMatch = cleaned.match(/\\documentclass(?:\[([^\]]*)\])?\{([^}]+)\}/);
  const docOptions = docClassMatch?.[1] ?? '';
  const documentClass = docClassMatch?.[2]?.trim() ?? 'article';
  const isBeamer = documentClass === 'beamer';
  const isTwoColumn = docOptions.includes('twocolumn') || documentClass === 'IEEEtran';
  const cjkCharHits = cleaned.match(/[\u4e00-\u9fff]/g);
  const isCjk =
    documentClass.startsWith('ctex') ||
    /\\usepackage(\[[^\]]*\])?\{[^}]*(ctex|xeCJK|CJK|luatexja)/.test(cleaned) ||
    (cjkCharHits !== null && cjkCharHits.length >= 8);

  compileLog.push({
    level: 'info',
    step: '文档类分析',
    message: `文档类 \\documentclass{${documentClass}}${isTwoColumn ? ' (双栏)' : ''}${isBeamer ? ' (演示文稿)' : ''}${isCjk ? ' · CJK 中文环境已激活' : ''}`,
  });

  // Extract preamble macros (\newcommand, \renewcommand, \providecommand, \DeclareMathOperator) + academic defaults
  const macros = extractPreambleMacros(cleaned);
  const thmDefs = extractPreambleTheorems(cleaned);

  // Extract preamble metadata
  const extractMeta = (cmd: string): string => {
    const idx = cleaned.indexOf(`\\${cmd}{`);
    if (idx === -1) return '';
    const extracted = extractBraced(cleaned, idx + cmd.length + 1);
    return extracted ? extracted.content.trim() : '';
  };

  const rawTitle = extractMeta('title');
  const rawAuthor = extractMeta('author');
  const rawDate = extractMeta('date');
  const formattedDate =
    rawDate === '\\today' || !rawDate
      ? new Date().toLocaleDateString(isCjk ? 'zh-CN' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' })
      : rawDate;

  // Collect BibTeX / Biber entries from \addbibresource{...} or \bibliography{...}
  const bibDatabase = new Map<string, BibEntry>();
  if (projectFiles && config.compileMode !== 'draft') {
    const bibTargets: string[] = [];
    const bibResRegex = /\\(?:addbibresource|bibliography)\{([^}]+)\}/g;
    let bm: RegExpExecArray | null;
    while ((bm = bibResRegex.exec(cleaned)) !== null) {
      for (const name of bm[1].split(',')) {
        const trimmed = name.trim();
        if (trimmed) bibTargets.push(trimmed);
      }
    }

    for (const target of bibTargets) {
      const found = findProjectAsset(projectFiles, target, ['.bib']);
      if (found && found.asset.kind === 'text' && typeof found.asset.content === 'string') {
        const parsed = parseBibtexEntries(found.asset.content);
        for (const entry of parsed) {
          bibDatabase.set(entry.key, entry);
        }
        if (!resolvedFiles.includes(found.path)) resolvedFiles.push(found.path);
        compileLog.push({
          level: 'info',
          step: config.bibEngine === 'biber' ? 'Biber 文献' : 'BibTeX 文献',
          message: `已解析 ${found.path}，载入 ${parsed.length} 条参考文献条目`,
        });
      } else {
        compileLog.push({
          level: 'warn',
          step: config.bibEngine === 'biber' ? 'Biber 文献' : 'BibTeX 文献',
          message: `未在当前工作区找到文献库 ${target}`,
        });
      }
    }
  }

  // Isolate document body and stamp non-empty lines with SyncTeX line markers
  let body = cleaned;
  let bodyStartLine = 1;
  const beginDocIdx = cleaned.indexOf('\\begin{document}');
  if (beginDocIdx !== -1) {
    const bodyStartOffset = beginDocIdx + '\\begin{document}'.length;
    bodyStartLine = cleaned.slice(0, bodyStartOffset).split('\n').length;
    const endDocIdx = cleaned.lastIndexOf('\\end{document}');
    body =
      endDocIdx > beginDocIdx
        ? cleaned.slice(bodyStartOffset, endDocIdx)
        : cleaned.slice(bodyStartOffset);
  }

  const titleCmdIdx = cleaned.indexOf('\\title{');
  const titleSourceLine =
    titleCmdIdx !== -1 ? cleaned.slice(0, titleCmdIdx).split('\n').length : 1;

  const SL_MARKER_RE = /@@SL:(\d+)@@/g;
  const stripLineMarkers = (text: string): string => text.replace(SL_MARKER_RE, '');

  const getBlockLineSpan = (
    matched: string,
    fullStr: string,
    offset: number,
  ): { startLine: number; endLine: number } => {
    const nums: number[] = [];
    const lineStartIdx = Math.max(0, fullStr.lastIndexOf('\n', Math.max(0, offset - 1)) + 1);
    const beforeOnLine = fullStr.slice(lineStartIdx, offset);
    const beforeHits = Array.from(beforeOnLine.matchAll(SL_MARKER_RE));
    if (beforeHits.length > 0) {
      nums.push(Number(beforeHits[beforeHits.length - 1][1]));
    }
    for (const hit of matched.matchAll(SL_MARKER_RE)) {
      nums.push(Number(hit[1]));
    }
    if (nums.length === 0) {
      const preceding = fullStr.slice(0, offset);
      const lastIdx = preceding.lastIndexOf('@@SL:');
      if (lastIdx !== -1) {
        const hit = preceding.slice(lastIdx, lastIdx + 20).match(/@@SL:(\d+)@@/);
        if (hit) nums.push(Number(hit[1]));
      }
    }
    const startLine = nums.length > 0 ? nums[0] : bodyStartLine;
    const endLine = nums.length > 0 ? nums[nums.length - 1] : startLine;
    return { startLine, endLine };
  };

  const syncAttrs = (startLine: number, endLine?: number): string => {
    const endPart = endLine && endLine > startLine ? ` data-source-end-line="${endLine}"` : '';
    return ` data-source-line="${startLine}"${endPart}`;
  };

  body = body
    .split('\n')
    .map((ln, idx) => (ln.trim().length > 0 ? `@@SL:${bodyStartLine + idx}@@${ln}` : ln))
    .join('\n');

  // Store placeholder blocks so inline processing doesn't corrupt rendered HTML/KaTeX
  const placeholders: string[] = [];
  const hold = (htmlSnippet: string): string => {
    const token = `@@LATEXBLOCK_${placeholders.length}@@`;
    placeholders.push(stripLineMarkers(htmlSnippet));
    return token;
  };

  // Label & Citation registry + Interactive Hover Peek metadata
  const labels: Record<string, string> = {};
  const labelPreviews: Record<string, { num: string; html: string; line: number }> = {};
  const citations: Record<string, number> = {};
  const bibPreviews: Record<string, { num: number; html: string; line: number }> = {};
  const citedBibOrder: BibEntry[] = [];
  let eqCounter = 0;
  let figCounter = 0;
  let tableCounter = 0;
  let thmCounter = 0;
  let secCounter = 0;
  let subCounter = 0;
  let subsubCounter = 0;
  let footnoteCounter = 0;
  const footnotes: Array<{ num: number; html: string }> = [];

  // Map section titles from original source to source line for SyncTeX click-to-source
  const outlineLineQueue = [...outline];
  const takeOutlineLine = (level: 1 | 2 | 3): number | undefined => {
    const idx = outlineLineQueue.findIndex((o) => o.level === level);
    if (idx === -1) return undefined;
    return outlineLineQueue.splice(idx, 1)[0].line;
  };

  // Inline renderer (safe HTML escaping + inline math + inline commands)
  const renderInline = (raw: string): string => {
    const localHold: string[] = [];
    const stash = (h: string) => {
      const tok = `%%INLINE_${localHold.length}%%`;
      localHold.push(h);
      return tok;
    };

    let s = stripLineMarkers(raw);

    s = s.replace(/@@LATEXBLOCK_\d+@@/g, (m) => stash(m));

    // Inline math: \( ... \) and $ ... $ (supports line-wrapped inline math within a paragraph)
    s = s.replace(/\\\(([\s\S]*?)\\\)/g, (_, tex) =>
      stash(`<span class="latex-inline-math">${renderKatexSafe(tex, false, macros)}</span>`),
    );
    s = s.replace(/(?<!\\)\$(?!\$)((?:[^$\n]|\n(?!\s*\n))+?)(?<!\\)\$/g, (_, tex) =>
      stash(`<span class="latex-inline-math">${renderKatexSafe(tex, false, macros)}</span>`),
    );

    // Inline code \verb|...|
    s = s.replace(/\\verb\|([^|]*)\|/g, (_, code) =>
      stash(`<code class="latex-code-inline">${escapeHtml(code)}</code>`),
    );

    // Escaped LaTeX symbols
    s = s
      .replace(/\\LaTeX\b/g, () => stash('<span class="latex-logo">L<sup>A</sup>T<sub>E</sub>X</span>'))
      .replace(/\\TeX\b/g, () => stash('<span class="latex-logo">T<sub>E</sub>X</span>'))
      .replace(/\\&/g, () => stash('&amp;'))
      .replace(/\\%/g, () => stash('%'))
      .replace(/\\\$/g, () => stash('$'))
      .replace(/\\#/g, () => stash('#'))
      .replace(/\\_/g, () => stash('_'))
      .replace(/\\\{/g, () => stash('{'))
      .replace(/\\\}/g, () => stash('}'))
      .replace(/\\qquad\b/g, () => stash('<span style="display:inline-block;width:2em"></span>'))
      .replace(/\\quad\b/g, () => stash('<span style="display:inline-block;width:1em"></span>'))
      .replace(/~/g, () => stash('&nbsp;'))
      .replace(/\\\\(?:\[[^\]]*\])?/g, () => stash('<br />'))
      .replace(/\\newline\b/g, () => stash('<br />'))
      .replace(/\\and\b/g, () => stash('<span class="mx-3 opacity-45">·</span>'))
      .replace(/---/g, '—')
      .replace(/--/g, '–')
      .replace(/``/g, '“')
      .replace(/''/g, '”');

    // Escape remaining raw text so no HTML injection can happen
    s = escapeHtml(s);

    // Replace nested inline commands iteratively
    for (let pass = 0; pass < 4; pass++) {
      s = s
        .replace(/\\IEEEPARstart\{([^{}]*)\}\{([^{}]*)\}/g, '<strong>$1</strong>$2')
        .replace(/\\textbf\{([^{}]*)\}/g, '<strong>$1</strong>')
        .replace(/\\textit\{([^{}]*)\}/g, '<em>$1</em>')
        .replace(/\\emph\{([^{}]*)\}/g, '<em>$1</em>')
        .replace(/\\underline\{([^{}]*)\}/g, '<span class="underline underline-offset-4">$1</span>')
        .replace(/\\texttt\{([^{}]*)\}/g, '<code class="latex-code-inline">$1</code>')
        .replace(/\\textsc\{([^{}]*)\}/g, '<span class="uppercase tracking-wider text-[0.9em]">$1</span>')
        .replace(/\\textsuperscript\{([^{}]*)\}/g, '<sup>$1</sup>')
        .replace(/\\textsubscript\{([^{}]*)\}/g, '<sub>$1</sub>')
        .replace(/\\textcolor\{([a-zA-Z0-9#]+)\}\{([^{}]*)\}/g, (_, color, text) => {
          const safeColor = /^[a-zA-Z]+$|^#[0-9a-fA-F]{3,6}$/.test(color) ? color : 'inherit';
          return `<span style="color:${safeColor}">${text}</span>`;
        })
        .replace(/\\href\{([^{}]*)\}\{([^{}]*)\}/g, (_, url, label) => {
          return `<a href="${sanitizeUrl(url)}" target="_blank" rel="noopener noreferrer" class="latex-link">${label}</a>`;
        })
        .replace(/\\url\{([^{}]*)\}/g, (_, url) => {
          return `<a href="${sanitizeUrl(url)}" target="_blank" rel="noopener noreferrer" class="latex-link font-mono text-[0.9em]">${url}</a>`;
        })
        .replace(/\\footnote\{([^{}]*)\}/g, (_, note) => {
          footnoteCounter++;
          footnotes.push({ num: footnoteCounter, html: note });
          return `<sup class="latex-footnote-ref">[${footnoteCounter}]</sup>`;
        })
        .replace(/\\eqref\{([^{}]*)\}/g, (_, key) => `@@EQREF_${key.trim()}@@`)
        .replace(/\\ref\{([^{}]*)\}/g, (_, key) => `@@REF_${key.trim()}@@`)
        .replace(/\\cite[a-z]*(?:\[[^\]]*\])?\{([^{}]*)\}/g, (_, keys) => `@@CITE_${keys.trim()}@@`)
        .replace(/\\label\{([^{}]*)\}/g, '')
        .replace(/\\bibliographystyle\{[^}]*\}/g, '')
        .replace(/\\(setlength|addtolength|fontsize)\{[^}]*\}\{[^}]*\}/g, '')
        .replace(/\\(thispagestyle|pagestyle)\{[^}]*\}/g, '')
        .replace(/\\(allowdisplaybreaks|pagebreak|nopagebreak|linebreak|nolinebreak)(?:\[\d+\])?/g, '')
        .replace(
          /\\(noindent|centering|raggedright|raggedleft|clearpage|newpage|vspace\*?\{[^}]*\}|hspace\*?\{[^}]*\}|smallskip|medskip|bigskip|vfill|hfill|begingroup|endgroup|bgroup|egroup|selectfont|normalfont|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|bfseries|itshape|upshape|mdseries|rmfamily|sffamily|ttfamily|scshape|slshape|sloppy|fussy|flushbottom|raggedbottom|IEEEpeerreviewmaketitle|qedhere)\b/g,
          '',
        );
    }

    for (let i = localHold.length - 1; i >= 0; i--) {
      s = s.replace(`%%INLINE_${i}%%`, localHold[i]);
    }
    return s;
  };

  // Pre-scan explicit thebibliography environment
  body = body.replace(
    /\\begin\{thebibliography\}\{[^}]*\}([\s\S]*?)\\end\{thebibliography\}/g,
    (full, bibContent: string, offset: number, whole: string) => {
      const span = getBlockLineSpan(full, whole, offset);
      const items: Array<{ key: string; text: string; num: number; startLine: number; endLine: number }> = [];
      const bibItemRegex = /\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}([\s\S]*?)(?=\\bibitem(?:\[[^\]]*\])?\{|$)/g;
      let bm: RegExpExecArray | null;
      while ((bm = bibItemRegex.exec(bibContent)) !== null) {
        const key = bm[1].trim();
        const rawText = bm[2] ?? '';
        const itemSpan = getBlockLineSpan(bm[0], bibContent, bm.index);
        const startLine = itemSpan.startLine || span.startLine;
        const endLine = itemSpan.endLine || startLine;
        const num = items.length + 1;
        citations[key] = num;
        items.push({ key, text: stripLineMarkers(rawText).trim(), num, startLine, endLine });
      }
      const listHtml = items
        .map((item) => {
          const renderedText = renderInline(item.text);
          bibPreviews[item.key] = { num: item.num, html: renderedText, line: item.startLine };
          return `<li class="latex-bib-item latex-synctex-block" data-bib-key="${escapeHtml(item.key)}"${syncAttrs(item.startLine, item.endLine)}><span class="latex-bib-num">[${item.num}]</span><span>${renderedText}</span></li>`;
        })
        .join('');
      return `\n\n${hold(`<section class="latex-bibliography"${syncAttrs(span.startLine, span.endLine)}><h2 class="latex-sec-heading latex-synctex-target"${syncAttrs(span.startLine)}>${isCjk ? '参考文献' : 'References'}</h2><ol class="latex-bib-list">${listHtml}</ol></section>`)}\n\n`;
    },
  );

  // Register placeholder for \bibliography{...} or \printbibliography (resolved after citations scan)
  let dynamicBibLine = bodyStartLine;
  const BIB_PLACEHOLDER_TOKEN = '@@DYNAMIC_BIBTEX_BLOCK@@';
  body = body.replace(
    /\\bibliography\{[^}]*\}|\\printbibliography(?:\[[^\]]*\])?/g,
    (full, offset: number, whole: string) => {
      dynamicBibLine = getBlockLineSpan(full, whole, offset).startLine;
      return `\n\n${BIB_PLACEHOLDER_TOKEN}\n\n`;
    },
  );

  // Code environments: verbatim & lstlisting
  body = body.replace(
    /\\begin\{(verbatim|lstlisting)\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{\1\}/g,
    (full, _env, code: string, offset: number, whole: string) => {
      const span = getBlockLineSpan(full, whole, offset);
      const cleanCode = stripLineMarkers(code).replace(/^\n/, '').replace(/\n$/, '');
      return `\n\n${hold(`<pre class="latex-code-block latex-synctex-block"${syncAttrs(span.startLine, span.endLine)}><code>${escapeHtml(cleanCode)}</code></pre>`)}\n\n`;
    },
  );

  // Unwrap subequations & layout wrappers, convert numcases/subnumcases, and strip pure grouping directives
  body = body
    .replace(/\\begin\{subequations\}([\s\S]*?)\\end\{subequations\}/g, '$1')
    .replace(/\\(begingroup|endgroup|bgroup|egroup)\b/g, '')
    .replace(/\\(setlength|addtolength|fontsize)\{[^}]*\}\{[^}]*\}/g, '')
    .replace(/\\allowdisplaybreaks(?:\[\d+\])?/g, '');
  body = convertNumcasesEnvironments(body);

  // Display math environments: equation, align, alignat, gather, multline, flalign, eqnarray
  body = body.replace(
    /\\begin\{(equation\*?|align\*?|alignat\*?|gather\*?|multline\*?|flalign\*?|eqnarray\*?)\}([\s\S]*?)\\end\{\1\}/g,
    (full, envName: string, rawContent: string, offset: number, whole: string) => {
      const span = getBlockLineSpan(full, whole, offset);
      const content = envName.startsWith('alignat')
        ? rawContent.replace(/^\s*\{[^}]*\}/, '')
        : rawContent;
      const numberedEnv = !envName.endsWith('*');
      const isMultiRowEnv =
        envName.startsWith('align') ||
        envName.startsWith('gather') ||
        envName.startsWith('flalign') ||
        envName.startsWith('eqnarray') ||
        envName.startsWith('multline');

      // Multi-row environments: render each top-level row independently so long rows wrap naturally
      // and each row gets its own right-aligned equation number + SyncTeX line number
      if (isMultiRowEnv && !/\\begin\{split\}/.test(content)) {
        const rows = splitTopLevelMathRows(content);
        if (rows.length > 0) {
          const isMultline = envName.startsWith('multline');
          let lastRowLine = span.startLine;
          const rowHtmls = rows.map((rawRow, rowIdx) => {
            const rowMarkerHits = Array.from(rawRow.matchAll(SL_MARKER_RE)).map((h) => Number(h[1]));
            const rowStartLine = rowMarkerHits.length > 0 ? rowMarkerHits[0] : lastRowLine;
            const rowEndLine = rowMarkerHits.length > 0 ? rowMarkerHits[rowMarkerHits.length - 1] : rowStartLine;
            lastRowLine = rowEndLine;

            const strippedRowRaw = stripLineMarkers(rawRow);
            const hasNoTag = /\\(notag|nonumber)\b/.test(strippedRowRaw);
            const customTagMatch = strippedRowRaw.match(/\\tag\*?\{([^}]*)\}/);
            const labelMatch = strippedRowRaw.match(/\\label\{([^}]+)\}/);

            let rowTag = '';
            const shouldNumberThisRow = isMultline
              ? numberedEnv && rowIdx === rows.length - 1 && !hasNoTag
              : numberedEnv && !hasNoTag;

            if (customTagMatch) {
              rowTag = customTagMatch[1].trim();
            } else if (shouldNumberThisRow) {
              eqCounter++;
              rowTag = String(eqCounter);
            }

            // Strip only top-level alignment & tabs (preserving & inside nested bmatrix/pmatrix/cases/array)
            let cleanRow = strippedRowRaw
              .replace(/\\label\{[^}]*\}/g, '')
              .replace(/\\(notag|nonumber)\b/g, '')
              .replace(/\\tag\*?\{[^}]*\}/g, '')
              .trim();

            {
              let stripped = '';
              let envDepth = 0;
              for (let ci = 0; ci < cleanRow.length; ci++) {
                if (cleanRow.startsWith('\\begin{', ci)) {
                  envDepth++;
                  stripped += '\\begin{';
                  ci += 6;
                  continue;
                }
                if (cleanRow.startsWith('\\end{', ci)) {
                  envDepth = Math.max(0, envDepth - 1);
                  stripped += '\\end{';
                  ci += 4;
                  continue;
                }
                if (cleanRow[ci] === '\\' && ci + 1 < cleanRow.length) {
                  stripped += cleanRow[ci] + cleanRow[ci + 1];
                  ci++;
                  continue;
                }
                if (cleanRow[ci] === '&' && envDepth === 0) {
                  stripped += ' ';
                  continue;
                }
                stripped += cleanRow[ci];
              }
              cleanRow = stripped.trim();
            }

            const renderedRow = renderKatexSafe(cleanRow, true, macros);
            let labelAttr = '';
            if (labelMatch) {
              const labelKey = labelMatch[1].trim();
              if (rowTag) {
                labels[labelKey] = rowTag;
              }
              labelPreviews[labelKey] = {
                num: rowTag || '•',
                html: renderedRow,
                line: rowStartLine,
              };
              labelAttr = ` data-latex-label="${escapeHtml(labelKey)}"`;
            }

            const tagHtml = rowTag ? `<span class="latex-eq-tag">(${escapeHtml(rowTag)})</span>` : '';
            const alignClass =
              envName.startsWith('align') || envName.startsWith('flalign') || isMultline
                ? 'latex-display-math-body latex-display-math-body-left'
                : 'latex-display-math-body';
            return `<div class="latex-display-math-row latex-synctex-block"${labelAttr}${syncAttrs(rowStartLine, rowEndLine)}><div class="${alignClass}">${renderedRow}</div>${tagHtml}</div>`;
          });
          return `\n\n${hold(`<div class="latex-display-math-group"${syncAttrs(span.startLine, span.endLine)}>${rowHtmls.join('')}</div>`)}\n\n`;
        }
      }

      // Single equation or equation+split environment
      const cleanContent = stripLineMarkers(content);
      const hasNoTag = /\\(notag|nonumber)\b/.test(cleanContent);
      const customTagMatch = cleanContent.match(/\\tag\*?\{([^}]*)\}/);
      let eqNumber = '';
      if (customTagMatch) {
        eqNumber = customTagMatch[1].trim();
      } else if (numberedEnv && !hasNoTag) {
        eqCounter++;
        eqNumber = String(eqCounter);
      }
      const labelMatch = cleanContent.match(/\\label\{([^}]+)\}/);
      let tex = cleanContent
        .replace(/\\label\{[^}]*\}/g, '')
        .replace(/\\(notag|nonumber)\b/g, '')
        .replace(/\\tag\*?\{[^}]*\}/g, '')
        .replace(/\\begin\{split\}([\s\S]*?)\\end\{split\}/g, '\\begin{aligned}$1\\end{aligned}')
        .trim();
      if (envName.startsWith('align') || envName.startsWith('flalign') || envName.startsWith('eqnarray')) {
        tex = `\\begin{aligned}${tex}\\end{aligned}`;
      } else if (envName.startsWith('gather') || envName.startsWith('multline')) {
        tex = `\\begin{gathered}${tex}\\end{gathered}`;
      }
      const rendered = renderKatexSafe(tex, true, macros);
      let labelAttr = '';
      if (labelMatch) {
        const labelKey = labelMatch[1].trim();
        if (eqNumber) {
          labels[labelKey] = eqNumber;
        }
        labelPreviews[labelKey] = {
          num: eqNumber || '•',
          html: rendered,
          line: span.startLine,
        };
        labelAttr = ` data-latex-label="${escapeHtml(labelKey)}"`;
      }
      const tagHtml = eqNumber ? `<span class="latex-eq-tag">(${escapeHtml(eqNumber)})</span>` : '';
      return `\n\n${hold(`<div class="latex-display-math-row latex-synctex-block"${labelAttr}${syncAttrs(span.startLine, span.endLine)}><div class="latex-display-math-body">${rendered}</div>${tagHtml}</div>`)}\n\n`;
    },
  );

  // Display math: $$ ... $$ and \[ ... \]
  body = body.replace(/\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\]/g, (full, m1, m2, offset: number, whole: string) => {
    const span = getBlockLineSpan(full, whole, offset);
    const tex = stripLineMarkers(m1 ?? m2 ?? '').trim();
    eqCounter++;
    return `\n\n${hold(`<div class="latex-display-math-row latex-synctex-block"${syncAttrs(span.startLine, span.endLine)}><div class="latex-display-math-body">${renderKatexSafe(tex, true, macros)}</div></div>`)}\n\n`;
  });

  // Helper to render tabular environment
  const renderTabular = (colSpec: string, inner: string): string => {
    const aligns = colSpec
      .replace(/[^lcr]/g, '')
      .split('')
      .map((c) => (c === 'r' ? 'right' : c === 'c' ? 'center' : 'left'));

    const hasBooktabs = /\\(toprule|midrule|bottomrule)/.test(inner);
    const rowsRaw = inner
      .replace(/\\toprule/g, '@@TOPRULE@@')
      .replace(/\\midrule/g, '@@MIDRULE@@')
      .replace(/\\bottomrule/g, '@@BOTTOMRULE@@')
      .replace(/\\hline/g, '@@HLINE@@')
      .split(/\\\\(?:\[[^\]]*\])?/);

    const rowsHtml: string[] = [];
    let seenMidrule = false;

    for (let r = 0; r < rowsRaw.length; r++) {
      let rowStr = rowsRaw[r].trim();
      if (!rowStr) continue;
      const startsMid = rowStr.includes('@@MIDRULE@@');
      const isHeaderRow = hasBooktabs ? !seenMidrule && r === 0 : r === 0;
      if (startsMid) seenMidrule = true;

      rowStr = rowStr.replace(/@@(TOPRULE|MIDRULE|BOTTOMRULE|HLINE)@@/g, '').trim();
      if (!rowStr) continue;

      const cells = rowStr.split('&').map((cell, ci) => {
        const align = aligns[ci] || 'left';
        const tag = isHeaderRow ? 'th' : 'td';
        return `<${tag} style="text-align:${align}">${renderInline(cell.trim())}</${tag}>`;
      });

      const rowClass = isHeaderRow ? 'latex-tr-header' : '';
      rowsHtml.push(`<tr class="${rowClass}">${cells.join('')}</tr>`);
    }

    return `<div class="latex-table-wrap"><table class="latex-table ${hasBooktabs ? 'latex-booktabs' : ''}">${rowsHtml.join('')}</table></div>`;
  };

  // Table environments
  body = body.replace(
    /\\begin\{table\*?\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{table\*?\}/g,
    (full, content: string, offset: number, whole: string) => {
      const span = getBlockLineSpan(full, whole, offset);
      const cleanContent = stripLineMarkers(content);
      tableCounter++;
      const capMatch = cleanContent.match(/\\caption\{([^}]*)\}/);
      const labelMatch = cleanContent.match(/\\label\{([^}]*)\}/);
      const labelKey = labelMatch ? labelMatch[1].trim() : '';
      if (labelKey) {
        labels[labelKey] = String(tableCounter);
        labelPreviews[labelKey] = {
          num: String(tableCounter),
          html: `<strong>${isCjk ? `表 ${tableCounter}` : `Table ${tableCounter}`}</strong> ${capMatch ? renderInline(capMatch[1]) : ''}`,
          line: span.startLine,
        };
      }

      const tabMatch = cleanContent.match(/\\begin\{tabular\}\{([^}]*)\}([\s\S]*?)\\end\{tabular\}/);
      const tableBody = tabMatch ? renderTabular(tabMatch[1], tabMatch[2]) : '';
      const captionHtml = capMatch
        ? `<figcaption class="latex-caption"><strong>${isCjk ? `表 ${tableCounter}` : `Table ${tableCounter}`}</strong> ${renderInline(capMatch[1])}</figcaption>`
        : '';
      const labelAttr = labelKey ? ` data-latex-label="${escapeHtml(labelKey)}"` : '';
      return `\n\n${hold(`<figure class="latex-float-table latex-synctex-block"${labelAttr}${syncAttrs(span.startLine, span.endLine)}>${captionHtml}${tableBody}</figure>`)}\n\n`;
    },
  );

  // Standalone tabular
  body = body.replace(
    /\\begin\{tabular\}\{([^}]*)\}([\s\S]*?)\\end\{tabular\}/g,
    (full, spec: string, inner: string, offset: number, whole: string) => {
      const span = getBlockLineSpan(full, whole, offset);
      return `\n\n${hold(`<div class="latex-synctex-block"${syncAttrs(span.startLine, span.endLine)}>${renderTabular(spec, stripLineMarkers(inner))}</div>`)}\n\n`;
    },
  );

  // Helper to render \includegraphics (supports local folder images, uploaded workspace images, https URLs + Overleaf Fast Draft mode!)
  const renderGraphicVisual = (fileLabel: string): string => {
    if (config.compileMode === 'draft') {
      return `<div class="latex-figure-placeholder latex-figure-draft"><div class="latex-figure-frame"><div class="latex-figure-file">[草稿占位] ${escapeHtml(fileLabel)}</div></div></div>`;
    }
    const foundImg = findProjectAsset(projectFiles, fileLabel, ['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif']);
    if (foundImg && foundImg.asset.kind === 'image' && foundImg.asset.objectUrl) {
      if (!resolvedFiles.includes(foundImg.path)) resolvedFiles.push(foundImg.path);
      return `<div class="latex-figure-image-wrap"><img src="${sanitizeUrl(foundImg.asset.objectUrl)}" alt="${escapeHtml(fileLabel)}" class="latex-figure-img" /></div>`;
    }
    const trimmedLabel = fileLabel.trim();
    if (/^(https?:\/\/|blob:|data:image\/)/i.test(trimmedLabel)) {
      const safeSrc = sanitizeUrl(trimmedLabel);
      if (safeSrc !== '#') {
        return `<div class="latex-figure-image-wrap"><img src="${safeSrc}" alt="LaTeX Figure" class="latex-figure-img" /></div>`;
      }
    }
    return `<div class="latex-figure-placeholder"><div class="latex-figure-frame"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="8.5" cy="8.5" r="1.5"/></svg><div class="latex-figure-file">${escapeHtml(fileLabel)}</div></div></div>`;
  };

  // Figure environments
  body = body.replace(
    /\\begin\{figure\*?\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{figure\*?\}/g,
    (full, content: string, offset: number, whole: string) => {
      const span = getBlockLineSpan(full, whole, offset);
      const cleanContent = stripLineMarkers(content);
      figCounter++;
      const capMatch = cleanContent.match(/\\caption\{([^}]*)\}/);
      const labelMatch = cleanContent.match(/\\label\{([^}]*)\}/);
      const labelKey = labelMatch ? labelMatch[1].trim() : '';
      if (labelKey) {
        labels[labelKey] = String(figCounter);
        labelPreviews[labelKey] = {
          num: String(figCounter),
          html: `<strong>${isCjk ? `图 ${figCounter}` : `Figure ${figCounter}`}</strong> ${capMatch ? renderInline(capMatch[1]) : ''}`,
          line: span.startLine,
        };
      }
      const imgMatch = cleanContent.match(/\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/);
      const fileLabel = imgMatch ? imgMatch[1] : 'diagram.pdf';
      const visual = renderGraphicVisual(fileLabel);
      const captionHtml = capMatch
        ? `<figcaption class="latex-caption"><strong>${isCjk ? `图 ${figCounter}` : `Figure ${figCounter}`}</strong> ${renderInline(capMatch[1])}</figcaption>`
        : '';
      const labelAttr = labelKey ? ` data-latex-label="${escapeHtml(labelKey)}"` : '';
      return `\n\n${hold(`<figure class="latex-float-figure latex-synctex-block"${labelAttr}${syncAttrs(span.startLine, span.endLine)}>${visual}${captionHtml}</figure>`)}\n\n`;
    },
  );

  // Standalone \includegraphics outside figure environment
  body = body.replace(
    /\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g,
    (full, fileLabel: string, offset: number, whole: string) => {
      const span = getBlockLineSpan(full, whole, offset);
      return `\n\n${hold(`<div class="latex-synctex-block"${syncAttrs(span.startLine, span.endLine)}>${renderGraphicVisual(stripLineMarkers(fileLabel))}</div>`)}\n\n`;
    },
  );

  // Theorem-like environments (built-in long/short aliases + preamble \newtheorem declarations)
  const thmCounters: Record<string, number> = {};
  const thmEnvNames = Object.keys(thmDefs)
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (thmEnvNames.length > 0) {
    const thmRegex = new RegExp(
      `\\\\begin\\{(${thmEnvNames.join('|')})\\}(?:\\[([^\\]]*)\\])?([\\s\\S]*?)\\\\end\\{\\1\\}`,
      'g',
    );
    body = body.replace(
      thmRegex,
      (full, kind: string, optTitle: string | undefined, content: string, offset: number, whole: string) => {
        const span = getBlockLineSpan(full, whole, offset);
        const def = thmDefs[kind];
        const cleanRaw = stripLineMarkers(content);
        const isNumbered = !def?.unnumbered;
        let currentNum = '';
        if (isNumbered) {
          thmCounter++;
          thmCounters[kind] = (thmCounters[kind] ?? 0) + 1;
          currentNum = String(thmCounters[kind]);
        }
        const labelMatch = cleanRaw.match(/\\label\{([^}]*)\}/);
        const labelKey = labelMatch ? labelMatch[1].trim() : '';
        const cleanBody = cleanRaw.replace(/\\label\{[^}]*\}/g, '').trim();
        const head = def ? (isCjk ? def.zh : def.en) : kind;
        const headWithNum = currentNum ? `${head} ${currentNum}` : head;
        const subtitle = optTitle
          ? isCjk
            ? `（${renderInline(optTitle)}）`
            : ` (${renderInline(optTitle)})`
          : '';
        const renderedBody = renderInline(cleanBody);
        if (labelKey) {
          labels[labelKey] = currentNum || head;
          labelPreviews[labelKey] = {
            num: currentNum || '•',
            html: `<strong>${headWithNum}${subtitle}</strong> ${renderedBody}`,
            line: span.startLine,
          };
        }
        const labelAttr = labelKey ? ` data-latex-label="${escapeHtml(labelKey)}"` : '';
        return `\n\n${hold(`<div class="latex-theorem latex-synctex-block"${labelAttr}${syncAttrs(span.startLine, span.endLine)}><span class="latex-theorem-head">${headWithNum}${subtitle}${isCjk ? '' : '.'}</span> ${renderedBody}</div>`)}\n\n`;
      },
    );
  }

  // Proof environments (\begin{proof}, \begin{pf}, \begin{IEEEproof})
  body = body.replace(
    /\\begin\{(proof|pf|IEEEproof)\}(?:\[([^\]]*)\])?([\s\S]*?)\\end\{\1\}/g,
    (full, _env: string, optTitle: string | undefined, content: string, offset: number, whole: string) => {
      const span = getBlockLineSpan(full, whole, offset);
      const head = optTitle ? renderInline(optTitle) : isCjk ? '证明' : 'Proof';
      return `\n\n${hold(`<div class="latex-proof latex-synctex-block"${syncAttrs(span.startLine, span.endLine)}><span class="latex-proof-head">${head}.</span> ${renderInline(content.trim())}<span class="latex-qed" aria-label="Q.E.D.">&#9633;</span></div>`)}\n\n`;
    },
  );

  // Abstract & IEEEkeywords environments
  body = body.replace(
    /\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/g,
    (full, content: string, offset: number, whole: string) => {
      const span = getBlockLineSpan(full, whole, offset);
      const absTitle = isCjk ? '摘 要' : 'Abstract';
      const cleanRaw = stripLineMarkers(content);
      const kwMatch = cleanRaw.match(/\\keywords\{([^}]*)\}/);
      const cleanBody = cleanRaw.replace(/\\keywords\{[^}]*\}/g, '').trim();
      const kwHtml = kwMatch
        ? `<div class="latex-keywords"><strong>${isCjk ? '关键词：' : 'Keywords: '}</strong>${renderInline(kwMatch[1])}</div>`
        : '';
      return `\n\n${hold(`<section class="latex-abstract latex-synctex-block"${syncAttrs(span.startLine, span.endLine)}><div class="latex-abstract-title">${absTitle}</div><div class="latex-abstract-body">${renderInline(cleanBody)}</div>${kwHtml}</section>`)}\n\n`;
    },
  );

  body = body.replace(
    /\\begin\{IEEEkeywords\}([\s\S]*?)\\end\{IEEEkeywords\}/g,
    (full, content: string, offset: number, whole: string) => {
      const span = getBlockLineSpan(full, whole, offset);
      return `\n\n${hold(`<div class="latex-keywords latex-synctex-block"${syncAttrs(span.startLine, span.endLine)}><strong>Index Terms—</strong>${renderInline(content.trim())}</div>`)}\n\n`;
    },
  );

  // Quote environments
  body = body.replace(
    /\\begin\{(quote|quotation)\}([\s\S]*?)\\end\{\1\}/g,
    (full, _env, content: string, offset: number, whole: string) => {
      const span = getBlockLineSpan(full, whole, offset);
      return `\n\n${hold(`<blockquote class="latex-quote latex-synctex-block"${syncAttrs(span.startLine, span.endLine)}>${renderInline(content.trim())}</blockquote>`)}\n\n`;
    },
  );

  // Lists: itemize & enumerate with per-item SyncTeX line markers
  const renderList = (tag: 'ul' | 'ol', inner: string, fallbackLine: number): string => {
    const itemRegex = /\\item(?:\[([^\]]*)\])?([\s\S]*?)(?=\\item(?:\[[^\]]*\])?|$)/g;
    const lis: string[] = [];
    let im: RegExpExecArray | null;
    while ((im = itemRegex.exec(inner)) !== null) {
      const customLabel = im[1];
      const itemSpan = getBlockLineSpan(im[0], inner, im.index);
      const itemStart = itemSpan.startLine || fallbackLine;
      const itemEnd = itemSpan.endLine || itemStart;
      const text = stripLineMarkers(im[2] ?? '').trim();
      if (!text && !customLabel) continue;
      if (customLabel) {
        lis.push(
          `<li class="latex-list-custom latex-synctex-block"${syncAttrs(itemStart, itemEnd)}><strong class="mr-1.5">${renderInline(customLabel)}</strong>${renderInline(text)}</li>`,
        );
      } else {
        lis.push(`<li class="latex-synctex-block"${syncAttrs(itemStart, itemEnd)}>${renderInline(text)}</li>`);
      }
    }
    return `<${tag} class="latex-list latex-list-${tag}"${syncAttrs(fallbackLine)}>${lis.join('')}</${tag}>`;
  };

  for (let pass = 0; pass < 2; pass++) {
    body = body.replace(
      /\\begin\{itemize\}([\s\S]*?)\\end\{itemize\}/g,
      (full, inner: string, offset: number, whole: string) => {
        const span = getBlockLineSpan(full, whole, offset);
        return `\n\n${hold(renderList('ul', inner, span.startLine))}\n\n`;
      },
    );
    body = body.replace(
      /\\begin\{enumerate\}([\s\S]*?)\\end\{enumerate\}/g,
      (full, inner: string, offset: number, whole: string) => {
        const span = getBlockLineSpan(full, whole, offset);
        return `\n\n${hold(renderList('ol', inner, span.startLine))}\n\n`;
      },
    );
  }

  // Beamer frames
  if (isBeamer) {
    let slideIdx = 0;
    body = body.replace(
      /\\begin\{frame\}(?:\[[^\]]*\])?(?:\{([^}]*)\})?([\s\S]*?)\\end\{frame\}/g,
      (full, frameTitle: string | undefined, content: string, offset: number, whole: string) => {
        slideIdx++;
        const span = getBlockLineSpan(full, whole, offset);
        const srcLine = takeOutlineLine(1) ?? span.startLine;
        const lineAttr = syncAttrs(srcLine, span.endLine);
        const cleanContent = stripLineMarkers(content).trim();
        const isTitleSlide = /\\titlepage/.test(cleanContent);
        if (isTitleSlide) {
          return `\n\n${hold(
            `<article class="latex-slide latex-slide-title latex-synctex-block" id="frame-${slideIdx}"${lineAttr}><div class="latex-slide-inner"><h1 class="latex-slide-main-title">${renderInline(rawTitle || '演示文稿')}</h1><div class="latex-slide-meta">${renderInline(rawAuthor)}</div><div class="latex-slide-date">${renderInline(formattedDate)}</div></div><footer class="latex-slide-footer"><span>${escapeHtml(rawTitle.slice(0, 36))}</span><span>${slideIdx}</span></footer></article>`,
          )}\n\n`;
        }
        const fTitle = frameTitle ? renderInline(frameTitle) : '';
        const paragraphs = cleanContent
          .split(/\n\s*\n/)
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p) => (p.startsWith('@@LATEXBLOCK_') ? p : `<p>${renderInline(p)}</p>`))
          .join('');
        return `\n\n${hold(
          `<article class="latex-slide latex-synctex-block" id="frame-${slideIdx}"${lineAttr}>${fTitle ? `<header class="latex-slide-header">${fTitle}</header>` : ''}<div class="latex-slide-body">${paragraphs}</div><footer class="latex-slide-footer"><span>${escapeHtml(rawTitle.slice(0, 36))}</span><span>${slideIdx}</span></footer></article>`,
        )}\n\n`;
      },
    );
  }

  // \maketitle
  const titleHeaderHtml = rawTitle
    ? `<header class="latex-doc-header latex-synctex-block"${syncAttrs(titleSourceLine)}><h1 class="latex-doc-title">${renderInline(rawTitle)}</h1>${rawAuthor ? `<div class="latex-doc-author">${renderInline(rawAuthor)}</div>` : ''}<div class="latex-doc-date">${renderInline(formattedDate)}</div></header>`
    : '';
  body = body.replace(/\\maketitle\b/g, `\n\n${hold(titleHeaderHtml)}\n\n`);

  // \tableofcontents
  body = body.replace(/\\tableofcontents\b/g, (full, offset: number, whole: string) => {
    if (outline.length === 0) return '';
    const span = getBlockLineSpan(full, whole, offset);
    const tocItems = outline
      .map(
        (node) =>
          `<div class="latex-toc-row latex-toc-l${node.level}" data-source-line="${node.line}"><span>${escapeHtml(node.numberLabel)} ${escapeHtml(node.title)}</span><span class="latex-toc-dots"></span><span class="tabular-nums">L${node.line}</span></div>`,
      )
      .join('');
    return `\n\n${hold(`<nav class="latex-toc"${syncAttrs(span.startLine)}><div class="latex-toc-title">${isCjk ? '目 录' : 'Contents'}</div>${tocItems}</nav>`)}\n\n`;
  });

  // \keywords standalone command
  body = body.replace(/\\keywords\{([^}]*)\}/g, (full, kw: string, offset: number, whole: string) => {
    const span = getBlockLineSpan(full, whole, offset);
    return `\n\n${hold(`<div class="latex-keywords latex-synctex-block"${syncAttrs(span.startLine)}><strong>${isCjk ? '关键词：' : 'Keywords: '}</strong>${renderInline(kw)}</div>`)}\n\n`;
  });

  // Horizontal rule
  body = body.replace(/\\hrule\b|\\rule\{[^}]*\}\{[^}]*\}/g, `\n\n${hold('<hr class="latex-hr" />')}\n\n`);

  // Section headings with SyncTeX data-source-line attributes
  body = body.replace(
    /\\(section|subsection|subsubsection|paragraph)(\*)?\{([^}]*)\}/g,
    (full, kind: string, starred: string | undefined, title: string, offset: number, whole: string) => {
      const span = getBlockLineSpan(full, whole, offset);
      if (kind === 'paragraph') {
        return `<p class="latex-paragraph-head latex-synctex-block"${syncAttrs(span.startLine)}><strong>${renderInline(title)}</strong></p>`;
      }
      if (kind === 'section') {
        if (!starred) {
          secCounter++;
          subCounter = 0;
          subsubCounter = 0;
        }
        const line = takeOutlineLine(1) ?? span.startLine;
        const lineAttr = `${syncAttrs(line)} title="点击反向定位源码第 ${line} 行"`;
        const num = starred ? '' : documentClass.startsWith('ctex') ? `${toChineseNumeral(secCounter)}、` : `${secCounter} `;
        return `\n\n${hold(`<h2 class="latex-sec-heading latex-synctex-target"${lineAttr}><span class="latex-sec-num">${num}</span>${renderInline(title)}</h2>`)}\n\n`;
      }
      if (kind === 'subsection') {
        if (!starred) {
          subCounter++;
          subsubCounter = 0;
        }
        const line = takeOutlineLine(2) ?? span.startLine;
        const lineAttr = `${syncAttrs(line)} title="点击反向定位源码第 ${line} 行"`;
        const num = starred ? '' : `${secCounter}.${subCounter} `;
        return `\n\n${hold(`<h3 class="latex-subsec-heading latex-synctex-target"${lineAttr}><span class="latex-sec-num">${num}</span>${renderInline(title)}</h3>`)}\n\n`;
      }
      if (!starred) subsubCounter++;
      const line = takeOutlineLine(3) ?? span.startLine;
      const lineAttr = `${syncAttrs(line)} title="点击反向定位源码第 ${line} 行"`;
      const num = starred ? '' : `${secCounter}.${subCounter}.${subsubCounter} `;
      return `\n\n${hold(`<h4 class="latex-subsubsec-heading latex-synctex-target"${lineAttr}><span class="latex-sec-num">${num}</span>${renderInline(title)}</h4>`)}\n\n`;
    },
  );

  // Convert remaining paragraphs with exact source line spans
  const blocks = body
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);

  let html = blocks
    .map((block) => {
      const stripped = stripLineMarkers(block).trim();
      if (!stripped) return '';
      if (/^@@LATEXBLOCK_\d+@@$/.test(stripped) || stripped === BIB_PLACEHOLDER_TOKEN) {
        return stripped;
      }
      const markerNums = Array.from(block.matchAll(SL_MARKER_RE)).map((m) => Number(m[1]));
      const startLine = markerNums.length > 0 ? markerNums[0] : bodyStartLine;
      const endLine = markerNums.length > 0 ? markerNums[markerNums.length - 1] : startLine;
      const rendered = renderInline(block);
      if (!rendered.trim()) return '';
      return `<p class="latex-p latex-synctex-block"${syncAttrs(startLine, endLine)}>${rendered}</p>`;
    })
    .filter(Boolean)
    .join('\n');

  // Unwrap all placeholders
  for (let pass = 0; pass < 3; pass++) {
    html = html.replace(/@@LATEXBLOCK_(\d+)@@/g, (_, idx) => placeholders[Number(idx)] ?? '');
  }

  // Resolve \eqref, \ref, \cite references with interactive hover-peek & jump hooks
  html = html.replace(/@@EQREF_([^@]+)@@/g, (_, key: string) => {
    const val = labels[key] ?? '?';
    return `<span class="latex-ref latex-ref-interactive" data-ref-key="${escapeHtml(key)}">(${escapeHtml(val)})</span>`;
  });
  html = html.replace(/@@REF_([^@]+)@@/g, (_, key: string) => {
    const val = labels[key] ?? '?';
    return `<span class="latex-ref latex-ref-interactive" data-ref-key="${escapeHtml(key)}">${escapeHtml(val)}</span>`;
  });
  html = html.replace(/@@CITE_([^@]+)@@/g, (_, rawKeys: string) => {
    const chips = rawKeys
      .split(',')
      .map((rawK) => {
        const k = rawK.trim();
        let display = k;
        if (citations[k]) {
          display = String(citations[k]);
        } else {
          const bibHit = bibDatabase.get(k);
          if (bibHit) {
            const nextNum = Object.keys(citations).length + 1;
            citations[k] = nextNum;
            citedBibOrder.push(bibHit);
            display = String(nextNum);
          }
        }
        return `<span class="latex-cite-chip" data-cite-key="${escapeHtml(k)}">${escapeHtml(display)}</span>`;
      })
      .join(', ');
    return `<span class="latex-cite">[${chips}]</span>`;
  });

  // Render dynamic BibTeX / Biber bibliography block
  if (html.includes(BIB_PLACEHOLDER_TOKEN)) {
    const entriesToShow =
      citedBibOrder.length > 0 ? citedBibOrder : Array.from(bibDatabase.values());
    if (entriesToShow.length > 0) {
      const listHtml = entriesToShow
        .map((entry, idx) => {
          const num = citations[entry.key] ?? idx + 1;
          const venuePart = entry.venue ? ` <em>${escapeHtml(entry.venue)}</em>,` : '';
          const yearPart = entry.year ? ` ${escapeHtml(entry.year)}` : '';
          const pagePart = entry.pages ? `, pp. ${escapeHtml(entry.pages)}` : '';
          const formattedHtml = `${escapeHtml(entry.author)}. “${escapeHtml(entry.title)}.”${venuePart}${yearPart}${pagePart}.`;
          bibPreviews[entry.key] = { num, html: formattedHtml, line: dynamicBibLine };
          return `<li class="latex-bib-item latex-synctex-block" data-bib-key="${escapeHtml(entry.key)}"${syncAttrs(dynamicBibLine)}><span class="latex-bib-num">[${num}]</span><span>${formattedHtml}</span></li>`;
        })
        .join('');
      const bibHtml = `<section class="latex-bibliography"${syncAttrs(dynamicBibLine)}><h2 class="latex-sec-heading latex-synctex-target"${syncAttrs(dynamicBibLine)}>${isCjk ? '参考文献' : 'References'}</h2><ol class="latex-bib-list">${listHtml}</ol></section>`;
      html = html.replace(BIB_PLACEHOLDER_TOKEN, bibHtml);
    } else {
      html = html.replace(BIB_PLACEHOLDER_TOKEN, '');
    }
  }

  // Final safety sweep so no internal line markers ever leak
  html = stripLineMarkers(html);

  // Append footnotes block if any
  if (footnotes.length > 0) {
    const fnHtml = footnotes
      .map((f) => `<div class="latex-footnote-item"><span class="latex-footnote-num">${f.num}.</span> <span>${f.html}</span></div>`)
      .join('');
    html += `<aside class="latex-footnotes">${fnHtml}</aside>`;
  }

  // Document statistics
  const cjkMatches = expandedSource.match(/[\u4e00-\u9fff]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const latinWords = expandedSource
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[\u4e00-\u9fff]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => /[a-zA-Z0-9]/.test(w)).length;

  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const compileDurationMs = Math.max(1, Math.round(endTime - startTime));

  const errCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = diagnostics.filter((d) => d.severity === 'warning').length;
  compileLog.push({
    level: errCount > 0 ? 'error' : warnCount > 0 ? 'warn' : 'info',
    step: '编译完成',
    message: `耗时 ${compileDurationMs}ms · ${eqCounter} 个数学公式 · ${tableCounter} 个表格 · ${errCount} 错误 / ${warnCount} 警告`,
  });

  return {
    html,
    documentClass,
    isBeamer,
    isTwoColumn,
    isCjk,
    engineUsed: config.engine,
    compileMode: config.compileMode,
    texLiveVersion: config.texLiveVersion,
    compileDurationMs,
    resolvedFiles,
    resolvedBibCount: bibDatabase.size,
    compileLog,
    metadata: {
      title: rawTitle || '未命名文档',
      author: rawAuthor,
      date: formattedDate,
    },
    outline,
    diagnostics,
    labelPreviews,
    bibPreviews,
    stats: {
      characters: expandedSource.length,
      cjkCount,
      wordCount: cjkCount + latinWords,
      equationCount: eqCounter,
      sectionCount: outline.filter((n) => n.level === 1).length,
    },
  };
}

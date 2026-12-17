/**
 * Pure utilities for LaTeX preamble package detection/injection
 * and Phone-to-Desktop remote pairing validation.
 */

export const REMOTE_COMMAND_TYPES = [
  'compile',
  'export_pdf',
  'toggle_sync',
  'toggle_zen',
  'set_paper',
  'zoom',
  'scroll_delta',
  'jump_section',
  'prev_section',
  'next_section',
  'insert_latex',
  'insert_text',
  'laser_ping',
] as const;

export type RemoteCommandType = (typeof REMOTE_COMMAND_TYPES)[number];

export interface RemoteCommandPayload {
  command: RemoteCommandType;
  paperStyle?: 'crisp' | 'ivory' | 'night';
  zoomDelta?: number;
  scrollDelta?: number;
  line?: number;
  latex?: string;
  text?: string;
  requiredPackages?: string[];
  label?: string;
}

/**
 * Strip unescaped LaTeX `%` comments from a single line.
 */
function stripLatexComment(line: string): string {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '%') {
      let backslashes = 0;
      for (let j = i - 1; j >= 0 && line[j] === '\\'; j--) {
        backslashes++;
      }
      if (backslashes % 2 === 0) {
        return line.slice(0, i);
      }
    }
  }
  return line;
}

/**
 * Detect all packages currently loaded via `\usepackage{...}` in the document preamble.
 * Handles optional `[...]` arguments, comma-separated lists, and ignores `%` comments.
 */
export function detectLoadedPackages(latexSource: string): Set<string> {
  const loaded = new Set<string>();
  const beginDocIdx = latexSource.indexOf('\\begin{document}');
  const preamble = beginDocIdx >= 0 ? latexSource.slice(0, beginDocIdx) : latexSource;

  const lines = preamble.split(/\r?\n/);
  const usePkgRegex = /\\usepackage(?:\s*\[[^\]]*\])?\s*\{([^}]+)\}/g;

  for (const rawLine of lines) {
    const cleanLine = stripLatexComment(rawLine);
    let match: RegExpExecArray | null;
    usePkgRegex.lastIndex = 0;
    while ((match = usePkgRegex.exec(cleanLine)) !== null) {
      const pkgs = match[1]
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      for (const pkg of pkgs) {
        loaded.add(pkg);
      }
    }
  }

  // mathtools automatically loads amsmath in LaTeX
  if (loaded.has('mathtools')) {
    loaded.add('amsmath');
  }

  return loaded;
}

/**
 * Inject a `\usepackage[options]{pkgName}` line cleanly into the document preamble.
 * Idempotent: returns `{ injected: false }` if the package is already present.
 */
export function injectPackageIntoPreamble(
  latexSource: string,
  pkgName: string,
  options?: string,
): { updatedSource: string; injected: boolean; line: number } {
  const cleanPkg = pkgName.trim();
  if (!cleanPkg || !/^[a-zA-Z0-9_-]+$/.test(cleanPkg)) {
    return { updatedSource: latexSource, injected: false, line: 1 };
  }

  const loaded = detectLoadedPackages(latexSource);
  if (loaded.has(cleanPkg)) {
    return { updatedSource: latexSource, injected: false, line: 1 };
  }

  const optPart = options && /^[a-zA-Z0-9_=,\s-]+$/.test(options) ? `[${options.trim()}]` : '';
  const pkgLine = `\\usepackage${optPart}{${cleanPkg}}`;

  const lines = latexSource.split('\n');
  const beginDocLineIdx = lines.findIndex((l) => stripLatexComment(l).includes('\\begin{document}'));
  const searchEnd = beginDocLineIdx >= 0 ? beginDocLineIdx : lines.length;

  let lastUsePkgIdx = -1;
  let docClassIdx = -1;

  for (let i = 0; i < searchEnd; i++) {
    const clean = stripLatexComment(lines[i]);
    if (/\\usepackage(?:\s*\[[^\]]*\])?\s*\{/.test(clean)) {
      lastUsePkgIdx = i;
    }
    if (/\\documentclass(?:\s*\[[^\]]*\])?\s*\{/.test(clean)) {
      docClassIdx = i;
    }
  }

  let insertAt = 0;
  if (lastUsePkgIdx >= 0) {
    insertAt = lastUsePkgIdx + 1;
  } else if (docClassIdx >= 0) {
    insertAt = docClassIdx + 1;
  } else if (beginDocLineIdx >= 0) {
    insertAt = beginDocLineIdx;
  } else {
    insertAt = 0;
  }

  const nextLines = [...lines.slice(0, insertAt), pkgLine, ...lines.slice(insertAt)];
  return {
    updatedSource: nextLines.join('\n'),
    injected: true,
    line: insertAt + 1,
  };
}

/**
 * Inject multiple packages in order without duplicates.
 */
export function injectPackagesIntoPreamble(
  latexSource: string,
  pkgNames: string[],
): { updatedSource: string; injectedPackages: string[] } {
  let current = latexSource;
  const injectedPackages: string[] = [];

  for (const pkg of pkgNames) {
    const res = injectPackageIntoPreamble(current, pkg);
    if (res.injected) {
      current = res.updatedSource;
      injectedPackages.push(pkg);
    }
  }

  return { updatedSource: current, injectedPackages };
}

/**
 * Sanitize pairing code to uppercase alphanumeric (4-12 chars).
 */
export function sanitizePairingCode(raw: string): string {
  const cleaned = (raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
  return cleaned;
}

/**
 * Generate a 6-character human-readable pairing code (omits ambiguous 0/O/1/I).
 */
export function generatePairingCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

/**
 * Build the phone companion pairing URL.
 */
export function buildRemotePairingUrl(origin: string, code: string): string {
  const cleanCode = sanitizePairingCode(code);
  const base = origin.replace(/\/+$/, '');
  return `${base}/?remote=${encodeURIComponent(cleanCode)}`;
}

/**
 * Strict allowlist validation for incoming phone-to-desktop WebSocket commands.
 */
export function validateRemoteCommand(raw: unknown): RemoteCommandPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const cmd = obj.command;

  if (typeof cmd !== 'string' || !(REMOTE_COMMAND_TYPES as readonly string[]).includes(cmd)) {
    return null;
  }

  const command = cmd as RemoteCommandType;
  const result: RemoteCommandPayload = { command };

  if (command === 'set_paper') {
    if (obj.paperStyle !== 'crisp' && obj.paperStyle !== 'ivory' && obj.paperStyle !== 'night') {
      return null;
    }
    result.paperStyle = obj.paperStyle;
  }

  if (command === 'zoom') {
    if (typeof obj.zoomDelta !== 'number' || !Number.isFinite(obj.zoomDelta)) {
      return null;
    }
    result.zoomDelta = Math.max(-50, Math.min(50, Math.round(obj.zoomDelta)));
  }

  if (command === 'scroll_delta') {
    if (typeof obj.scrollDelta !== 'number' || !Number.isFinite(obj.scrollDelta)) {
      return null;
    }
    result.scrollDelta = Math.max(-1200, Math.min(1200, Math.round(obj.scrollDelta)));
  }

  if (command === 'jump_section') {
    if (typeof obj.line !== 'number' || !Number.isInteger(obj.line) || obj.line < 1 || obj.line > 500000) {
      return null;
    }
    result.line = obj.line;
  }

  if (command === 'insert_latex') {
    if (typeof obj.latex !== 'string' || obj.latex.length === 0 || obj.latex.length > 8000) {
      return null;
    }
    result.latex = obj.latex;
    if (Array.isArray(obj.requiredPackages)) {
      result.requiredPackages = obj.requiredPackages
        .filter((p): p is string => typeof p === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(p))
        .slice(0, 8);
    }
  }

  if (command === 'insert_text') {
    if (typeof obj.text !== 'string' || obj.text.length === 0 || obj.text.length > 8000) {
      return null;
    }
    result.text = obj.text;
  }

  if (typeof obj.label === 'string') {
    result.label = obj.label.slice(0, 60);
  }

  return result;
}

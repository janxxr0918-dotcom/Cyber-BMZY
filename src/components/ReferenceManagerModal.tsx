import React, { useRef, useState } from 'react';
import {
  X,
  FolderOpen,
  FileUp,
  Sparkles,
  BookMarked,
  Trash2,
  ArrowUp,
  ArrowDown,
  Download,
  Check,
  FileSearch,
  Plus,
  Loader2,
  BookmarkPlus,
  Link2,
  ExternalLink,
  Copy,
} from 'lucide-react';
import {
  CITATION_STYLES,
  buildBibtexFile,
  buildSingleBibtex,
  createSampleReferenceLibrary,
  extractReferencesFromFiles,
  formatReferencePlain,
  generateCitationKey,
  parsePlainTextReferences,
  splitAuthorString,
  type CitationStyle,
  type ReferenceEntryType,
  type ReferenceItem,
  type ScannedReferenceFile,
} from '../utils/referenceEngine';
import {
  buildSafeArxivUrl,
  buildSafeDoiUrl,
  parseReferenceIdentifier,
} from '../utils/editorHelpers';

interface ReferenceManagerModalProps {
  open: boolean;
  onClose: () => void;
  references: ReferenceItem[];
  onReferencesChange: (next: ReferenceItem[]) => void;
  citationStyle: CitationStyle;
  onCitationStyleChange: (style: CitationStyle) => void;
  onExtractFromCurrentPaper: () => number;
  onWriteBibliographyToPaper: (refs: ReferenceItem[], style: CitationStyle) => void;
  onInsertCitationKey: (key: string) => void;
  onToast: (msg: string) => void;
}

const SUPPORTED_REF_EXTS = ['.bib', '.ris', '.enw', '.pdf', '.txt', '.md', '.tex'];

function isSupportedRefFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return SUPPORTED_REF_EXTS.some((ext) => lower.endsWith(ext));
}

async function readBrowserFileToScanned(file: File, relPath: string): Promise<ScannedReferenceFile> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) {
    const buffer = await file.arrayBuffer();
    return { name: file.name, path: relPath, buffer };
  }
  const text = await file.text();
  return { name: file.name, path: relPath, text };
}

async function scanDirectoryHandleForRefs(
  dirHandle: FileSystemDirectoryHandle,
  prefix = '',
  depth = 0,
  out: ScannedReferenceFile[] = [],
): Promise<ScannedReferenceFile[]> {
  if (depth > 4 || out.length >= 120) return out;
  const iterator = (
    dirHandle as unknown as {
      entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
    }
  ).entries();

  for await (const [name, handle] of iterator) {
    if (name.startsWith('.')) continue;
    if (handle.kind === 'directory') {
      await scanDirectoryHandleForRefs(
        handle as FileSystemDirectoryHandle,
        prefix ? `${prefix}/${name}` : name,
        depth + 1,
        out,
      );
    } else if (handle.kind === 'file' && isSupportedRefFile(name)) {
      const file = await (handle as FileSystemFileHandle).getFile();
      if (file.size > 15 * 1024 * 1024) continue;
      const relPath = prefix ? `${prefix}/${name}` : name;
      out.push(await readBrowserFileToScanned(file, relPath));
    }
  }
  return out;
}

export function ReferenceManagerModal({
  open,
  onClose,
  references,
  onReferencesChange,
  citationStyle,
  onCitationStyleChange,
  onExtractFromCurrentPaper,
  onWriteBibliographyToPaper,
  onInsertCitationKey,
  onToast,
}: ReferenceManagerModalProps) {
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const [folderLabel, setFolderLabel] = useState<string | null>(null);
  const [pastePanelOpen, setPastePanelOpen] = useState(false);
  const [rawPasteText, setRawPasteText] = useState('');
  const [aiExtracting, setAiExtracting] = useState(false);
  const [manualFormOpen, setManualFormOpen] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualAuthors, setManualAuthors] = useState('');
  const [manualVenue, setManualVenue] = useState('');
  const [manualYear, setManualYear] = useState(String(new Date().getFullYear()));
  const [manualVol, setManualVol] = useState('');
  const [manualIssue, setManualIssue] = useState('');
  const [manualPages, setManualPages] = useState('');
  const [manualDoi, setManualDoi] = useState('');
  const [manualArxivId, setManualArxivId] = useState('');
  const [manualType, setManualType] = useState<ReferenceEntryType>('article');

  // DOI / arXiv one-click lookup & auto-fill BibTeX state
  const [resolverQuery, setResolverQuery] = useState('');
  const [resolvingId, setResolvingId] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [resolvedPreview, setResolvedPreview] = useState<{
    kind: 'doi' | 'arxiv';
    directUrl: string;
    reference: ReferenceItem;
    bibtex: string;
  } | null>(null);

  if (!open) return null;

  const detectedInputId = parseReferenceIdentifier(resolverQuery);

  const handleResolveIdentifier = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? resolverQuery).trim();
    if (!q) return;
    if (overrideQuery !== undefined) setResolverQuery(overrideQuery);
    setResolvingId(true);
    setResolveError(null);

    try {
      const resp = await fetch('/api/references/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setResolveError(data?.error || '未能解析该 DOI 或 arXiv 编号，请核对后重试。');
        return;
      }

      const ref: ReferenceItem = data.reference;
      const bibtex: string = typeof data.bibtex === 'string' ? data.bibtex : buildSingleBibtex(ref);
      setResolvedPreview({
        kind: data.kind === 'arxiv' ? 'arxiv' : 'doi',
        directUrl: data.directUrl || ref.url || '',
        reference: ref,
        bibtex,
      });

      // Auto-fill manual form fields so user can tweak any metadata before adding
      setManualTitle(ref.title || '');
      setManualAuthors((ref.authors || []).join(' and '));
      setManualVenue(ref.venue || '');
      setManualYear(ref.year || String(new Date().getFullYear()));
      setManualVol(ref.volume || '');
      setManualIssue(ref.issue || '');
      setManualPages(ref.pages || '');
      setManualDoi(ref.doi || '');
      setManualArxivId(ref.arxivId || '');
      setManualType(ref.entryType || 'article');
      setManualFormOpen(true);

      onToast(`已解析 ${data.kind === 'arxiv' ? 'arXiv' : 'DOI'} 题录并自动填充 BibTeX`);
    } catch {
      setResolveError('题录查询请求失败，请检查网络连接后重试。');
    } finally {
      setResolvingId(false);
    }
  };

  const handleCopyBibtex = async (bib: string, label: string) => {
    try {
      await navigator.clipboard.writeText(bib);
      onToast(`已复制 ${label} 的 BibTeX`);
    } catch {
      onToast('浏览器未授予剪贴板权限，请手动选中复制');
    }
  };

  const mergeExtracted = (incoming: ReferenceItem[], sourceLabel: string) => {
    if (incoming.length === 0) {
      onToast(`未在「${sourceLabel}」中识别到有效参考文献条目`);
      return;
    }
    const existingTitles = new Set(
      references.map((r) => r.title.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '')),
    );
    const usedKeys = new Set(references.map((r) => r.key));
    const additions: ReferenceItem[] = [];

    for (const item of incoming) {
      const normTitle = item.title.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
      if (normTitle && existingTitles.has(normTitle)) continue;
      if (normTitle) existingTitles.add(normTitle);
      let key = item.key;
      if (usedKeys.has(key)) {
        key = generateCitationKey(item.authors, item.year, item.title, usedKeys);
      } else {
        usedKeys.add(key);
      }
      additions.push({ ...item, key });
    }

    if (additions.length === 0) {
      onToast(`所选文献均已存在于当前文献库中`);
      return;
    }

    onReferencesChange([...references, ...additions]);
    onToast(`已从「${sourceLabel}」自动提取 ${additions.length} 篇文献并编排为 ${citationStyle.toUpperCase()} 格式`);
  };

  const handleConnectRefFolder = async () => {
    const picker = (
      window as unknown as {
        showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;

    if (typeof picker === 'function') {
      try {
        const dirHandle = await picker({ mode: 'read' });
        const scanned = await scanDirectoryHandleForRefs(dirHandle);
        setFolderLabel(dirHandle.name);
        const extracted = extractReferencesFromFiles(scanned);
        mergeExtracted(extracted, dirHandle.name);
        return;
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Fall through to webkitdirectory input inside iframe or restricted browser
      }
    }
    folderInputRef.current?.click();
  };

  const handleFallbackFolderSelected = async (fileList: FileList) => {
    const arr = Array.from(fileList).filter((f) => isSupportedRefFile(f.name));
    if (arr.length === 0) {
      onToast('所选文件夹中未发现 .pdf / .bib / .ris / .enw / .txt / .tex 文献文件');
      return;
    }
    const firstRel = (arr[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    const detectedFolder = firstRel.includes('/') ? firstRel.split('/')[0] : '本地文献文件夹';
    setFolderLabel(detectedFolder);

    const scanned: ScannedReferenceFile[] = [];
    for (const file of arr) {
      if (file.size > 15 * 1024 * 1024) continue;
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      scanned.push(await readBrowserFileToScanned(file, rel));
    }
    const extracted = extractReferencesFromFiles(scanned);
    mergeExtracted(extracted, detectedFolder);
  };

  const handleFilesSelected = async (fileList: FileList) => {
    const arr = Array.from(fileList).filter((f) => isSupportedRefFile(f.name));
    const scanned: ScannedReferenceFile[] = [];
    for (const file of arr) {
      if (file.size > 15 * 1024 * 1024) continue;
      scanned.push(await readBrowserFileToScanned(file, file.name));
    }
    const extracted = extractReferencesFromFiles(scanned);
    mergeExtracted(extracted, `${arr.length} 个文献文件`);
  };

  const handleLoadSampleRefs = () => {
    const sample = createSampleReferenceLibrary();
    setFolderLabel('references/ (IEEE 示例文献夹)');
    onReferencesChange(sample);
    onToast(`已载入示例文献文件夹（${sample.length} 篇 IEEE/控制与 AI 经典论文）`);
  };

  const handleLocalParsePaste = () => {
    const parsed = parsePlainTextReferences(rawPasteText, '粘贴文本');
    mergeExtracted(parsed, '粘贴文本');
    if (parsed.length > 0) {
      setRawPasteText('');
      setPastePanelOpen(false);
    }
  };

  const handleAiExtractPaste = async () => {
    const text = rawPasteText.trim();
    if (!text) return;
    setAiExtracting(true);
    try {
      const resp = await fetch('/api/references/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText: text }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        onToast(data?.error || 'AI 提取失败，已尝试本地规则解析');
        handleLocalParsePaste();
        return;
      }
      const usedKeys = new Set(references.map((r) => r.key));
      const aiItems: ReferenceItem[] = (Array.isArray(data.references) ? data.references : []).map(
        (raw: Partial<ReferenceItem>, idx: number) => {
          const authors = Array.isArray(raw.authors) && raw.authors.length > 0 ? raw.authors : ['Anonymous'];
          const title = raw.title || 'Untitled';
          const year = raw.year || '';
          const key =
            raw.key && !usedKeys.has(raw.key)
              ? (usedKeys.add(raw.key), raw.key)
              : generateCitationKey(authors, year, title, usedKeys);
          return {
            id: `ai_ref_${Date.now()}_${idx}`,
            key,
            entryType:
              raw.entryType === 'inproceedings' ||
              raw.entryType === 'book' ||
              raw.entryType === 'phdthesis' ||
              raw.entryType === 'misc'
                ? raw.entryType
                : 'article',
            authors,
            title,
            venue: raw.venue || '',
            volume: raw.volume || undefined,
            issue: raw.issue || undefined,
            pages: raw.pages || undefined,
            year,
            month: raw.month || undefined,
            doi: raw.doi || undefined,
            sourceFile: 'AI 智能提取',
          };
        },
      );
      mergeExtracted(aiItems, 'AI 智能解析');
      if (aiItems.length > 0) {
        setRawPasteText('');
        setPastePanelOpen(false);
      }
    } catch {
      onToast('无法连接 AI 提取服务，已自动使用本地解析');
      handleLocalParsePaste();
    } finally {
      setAiExtracting(false);
    }
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= references.length) return;
    const next = [...references];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    onReferencesChange(next);
  };

  const handleDelete = (id: string) => {
    onReferencesChange(references.filter((r) => r.id !== id));
  };

  const handleManualAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim()) return;
    const authors = splitAuthorString(manualAuthors || 'Anonymous');
    const usedKeys = new Set(references.map((r) => r.key));
    const key = generateCitationKey(authors, manualYear, manualTitle, usedKeys);
    const cleanDoi = manualDoi.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
    const cleanArxiv = manualArxivId
      .trim()
      .replace(/^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf)\//i, '')
      .replace(/^arxiv:\s*/i, '')
      .replace(/\.pdf$/i, '');
    const entry: ReferenceItem = {
      id: `manual_${Date.now()}`,
      key,
      entryType: manualType,
      authors,
      title: manualTitle.trim(),
      venue: manualVenue.trim(),
      volume: manualVol.trim() || undefined,
      issue: manualIssue.trim() || undefined,
      pages: manualPages.trim() || undefined,
      year: manualYear.trim(),
      doi: cleanDoi || undefined,
      arxivId: cleanArxiv || undefined,
      url: cleanDoi
        ? `https://doi.org/${cleanDoi}`
        : cleanArxiv
          ? `https://arxiv.org/abs/${cleanArxiv}`
          : undefined,
      sourceFile: cleanDoi
        ? `DOI:${cleanDoi}`
        : cleanArxiv
          ? `arXiv:${cleanArxiv}`
          : '手动录入',
    };
    onReferencesChange([...references, entry]);
    setManualTitle('');
    setManualAuthors('');
    setManualVenue('');
    setManualVol('');
    setManualIssue('');
    setManualPages('');
    setManualDoi('');
    setManualArxivId('');
    setResolvedPreview(null);
    setResolverQuery('');
    setManualFormOpen(false);
    onToast(`已添加文献 [${references.length + 1}] (${key})`);
  };

  const handleExportBib = () => {
    if (references.length === 0) return;
    const content = buildBibtexFile(references);
    const blob = new Blob([content], { type: 'application/x-bibtex;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'references.bib';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast(`已导出 references.bib（共 ${references.length} 篇）`);
  };

  const activeStyleMeta = CITATION_STYLES.find((s) => s.id === citationStyle) ?? CITATION_STYLES[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="参考文献库与自动生成"
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
      onClick={onClose}
    >
      {/* Hidden inputs for reference folder & multi-file import */}
      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleFallbackFolderSelected(e.target.files);
            e.target.value = '';
          }
        }}
        className="hidden"
      />
      <input
        ref={filesInputRef}
        type="file"
        accept=".pdf,.bib,.ris,.enw,.txt,.md,.tex"
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
        className="hidden"
      />

      <div
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-xl bg-white dark:bg-[#0b101d] border border-slate-200/80 dark:border-white/10 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/70 dark:border-white/10 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <BookMarked className="w-4 h-4 text-[var(--accent)]" />
              <span>参考文献文件夹与自动编排</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              连接本地文献夹（支持 PDF / BibTeX / RIS / EndNote / 文本）或从论文自动提取，一键编译为 IEEE 等格式写入正文。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭参考文献窗口"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source Import Bar + Format Selector */}
        <div className="px-6 py-3.5 border-b border-slate-200/70 dark:border-white/10 bg-slate-50/60 dark:bg-white/[0.02] space-y-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleConnectRefFolder}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white shadow-xs transition-opacity hover:opacity-90 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>连接参考文献文件夹</span>
            </button>

            <button
              type="button"
              onClick={() => filesInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-white/12 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>选择文献文件 (.pdf/.bib/.ris)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const count = onExtractFromCurrentPaper();
                if (count === 0) {
                  onToast('当前论文中未检测到可提取的参考文献节或 \\bibitem 条目');
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-white/12 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <FileSearch className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>从当前论文提取</span>
            </button>

            <button
              type="button"
              onClick={() => setPastePanelOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                pastePanelOpen
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-slate-200 dark:border-white/12 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>粘贴 / AI 提取</span>
            </button>

            <button
              type="button"
              onClick={handleLoadSampleRefs}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <span>载入 IEEE 示例文献夹</span>
            </button>
          </div>

          {/* DOI / arXiv One-Click Paste & BibTeX Resolver */}
          <div className="rounded-lg border border-slate-200/85 dark:border-white/[0.1] bg-white/80 dark:bg-[#070b15]/90 p-2.5 space-y-2">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1 flex items-center">
                <Link2 className="w-3.5 h-3.5 text-[var(--accent)] absolute left-2.5 pointer-events-none" />
                <input
                  type="text"
                  data-testid="doi-arxiv-input"
                  value={resolverQuery}
                  onChange={(e) => {
                    setResolverQuery(e.target.value);
                    setResolveError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleResolveIdentifier();
                    }
                  }}
                  aria-label="粘贴 DOI 或 arXiv 链接一键解析"
                  placeholder="粘贴 DOI（如 10.1109/... 或 https://doi.org/...）或 arXiv（如 2010.08895）一键解析 BibTeX..."
                  className="w-full pl-8 pr-16 py-1.5 rounded-md text-xs bg-slate-50 dark:bg-white/[0.04] border border-slate-200/90 dark:border-white/10 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[var(--accent)] font-mono"
                />
                {detectedInputId && (
                  <span
                    className="absolute right-2 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold uppercase"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent)',
                    }}
                  >
                    {detectedInputId.kind}
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid="doi-arxiv-resolve-btn"
                disabled={resolvingId || !resolverQuery.trim()}
                onClick={() => handleResolveIdentifier()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium text-white shadow-xs transition-opacity hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {resolvingId ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{resolvingId ? '解析中...' : '一键解析题录'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-1.5">
                <span>快捷示例：</span>
                <button
                  type="button"
                  onClick={() => handleResolveIdentifier('2010.08895')}
                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06] font-mono text-[10px] hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  arXiv:2010.08895
                </button>
                <button
                  type="button"
                  onClick={() => handleResolveIdentifier('1706.03762')}
                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06] font-mono text-[10px] hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  arXiv:1706.03762
                </button>
                <button
                  type="button"
                  onClick={() => handleResolveIdentifier('10.1038/s41586-021-03819-2')}
                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06] font-mono text-[10px] hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  DOI:10.1038/s41586-021-03819-2
                </button>
              </div>
              {detectedInputId && (
                <a
                  href={detectedInputId.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                >
                  <span>直达原文页面</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            {resolveError && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">{resolveError}</p>
            )}
          </div>

          {/* Citation Format Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">目标格式：</span>
              <div
                role="group"
                aria-label="选择参考文献编译格式"
                className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-white/[0.06]"
              >
                {CITATION_STYLES.map((style) => (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => onCitationStyleChange(style.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      citationStyle === style.id
                        ? 'bg-white dark:bg-white/[0.14] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {style.label}
                  </button>
                ))}
              </div>
              <span className="hidden md:inline text-[11px] text-slate-500 dark:text-slate-400">
                {activeStyleMeta.description}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {folderLabel && (
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                  来源：{folderLabel}
                </span>
              )}
              <button
                type="button"
                onClick={() => setManualFormOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/[0.07] transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>手动新增</span>
              </button>
            </div>
          </div>
        </div>

        {/* Optional Paste / AI Parse Drawer */}
        {pastePanelOpen && (
          <div className="px-6 py-3 border-b border-slate-200/70 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] space-y-2.5 shrink-0">
            <textarea
              value={rawPasteText}
              onChange={(e) => setRawPasteText(e.target.value)}
              rows={4}
              aria-label="粘贴原始参考文献文本"
              placeholder="在此粘贴论文中的 References 列表、Google Scholar 引文、BibTeX、RIS 或 PDF 文件名列表，支持一键规则解析或 Gemini AI 深度结构化提取..."
              className="w-full rounded-lg border border-slate-200 dark:border-white/12 bg-white dark:bg-[#070b15] px-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[var(--accent)] font-mono"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleLocalParsePaste}
                disabled={!rawPasteText.trim() || aiExtracting}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-white/12 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-40 cursor-pointer"
              >
                本地规则解析
              </button>
              <button
                type="button"
                onClick={handleAiExtractPaste}
                disabled={!rawPasteText.trim() || aiExtracting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white disabled:opacity-40 cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {aiExtracting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{aiExtracting ? 'AI 解析中...' : 'AI 智能提取'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Optional Manual / Auto-Filled BibTeX Reference Entry Form */}
        {manualFormOpen && (
          <div className="px-6 py-3 border-b border-slate-200/70 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] space-y-2.5 shrink-0">
            {resolvedPreview && (
              <div
                data-testid="resolved-bibtex-preview"
                className="rounded-lg border border-[var(--accent)]/30 bg-white dark:bg-[#070b15] p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--accent)]">
                      已自动解析 {resolvedPreview.kind.toUpperCase()} 题录并生成 BibTeX
                    </span>
                    {resolvedPreview.directUrl && (
                      <a
                        href={resolvedPreview.directUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-300 hover:text-[var(--accent)]"
                      >
                        <span>打开原文直链</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyBibtex(resolvedPreview.bibtex, resolvedPreview.reference.key)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-white/[0.08] text-slate-600 dark:text-slate-200 hover:text-[var(--accent)] cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>复制 BibTeX</span>
                    </button>
                  </div>
                </div>
                <pre className="text-[10.5px] leading-relaxed font-mono text-slate-600 dark:text-slate-300 overflow-x-auto max-h-24">
                  {resolvedPreview.bibtex}
                </pre>
              </div>
            )}

            <form
              onSubmit={handleManualAdd}
              className="grid grid-cols-1 sm:grid-cols-6 gap-2"
            >
              <input
                type="text"
                required
                data-testid="manual-ref-title"
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="论文标题 *"
                className="sm:col-span-3 px-2.5 py-1.5 rounded-md text-xs border border-slate-200 dark:border-white/12 bg-white dark:bg-[#070b15] text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)]"
              />
              <input
                type="text"
                value={manualAuthors}
                onChange={(e) => setManualAuthors(e.target.value)}
                placeholder="作者（多位用 and 或逗号分隔）"
                className="sm:col-span-3 px-2.5 py-1.5 rounded-md text-xs border border-slate-200 dark:border-white/12 bg-white dark:bg-[#070b15] text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)]"
              />
              <input
                type="text"
                value={manualVenue}
                onChange={(e) => setManualVenue(e.target.value)}
                placeholder="期刊 / 会议名称（如 IEEE Trans. Autom. Control）"
                className="sm:col-span-2 px-2.5 py-1.5 rounded-md text-xs border border-slate-200 dark:border-white/12 bg-white dark:bg-[#070b15] text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)]"
              />
              <select
                value={manualType}
                onChange={(e) => setManualType(e.target.value as ReferenceEntryType)}
                aria-label="文献类型"
                className="px-2 py-1.5 rounded-md text-xs border border-slate-200 dark:border-white/12 bg-white dark:bg-[#070b15] text-slate-800 dark:text-slate-100"
              >
                <option value="article">期刊论文</option>
                <option value="inproceedings">会议论文</option>
                <option value="book">专著/书籍</option>
                <option value="phdthesis">学位论文</option>
                <option value="misc">预印本 / arXiv</option>
              </select>
              <input
                type="text"
                value={manualDoi}
                onChange={(e) => setManualDoi(e.target.value)}
                placeholder="DOI (如 10.1109/...)"
                className="px-2.5 py-1.5 rounded-md text-xs border border-slate-200 dark:border-white/12 bg-white dark:bg-[#070b15] text-slate-800 dark:text-slate-100 font-mono"
              />
              <input
                type="text"
                value={manualArxivId}
                onChange={(e) => setManualArxivId(e.target.value)}
                placeholder="arXiv (如 2010.08895)"
                className="px-2.5 py-1.5 rounded-md text-xs border border-slate-200 dark:border-white/12 bg-white dark:bg-[#070b15] text-slate-800 dark:text-slate-100 font-mono"
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={manualYear}
                  onChange={(e) => setManualYear(e.target.value)}
                  placeholder="年份"
                  className="w-16 px-2 py-1.5 rounded-md text-xs border border-slate-200 dark:border-white/12 bg-white dark:bg-[#070b15] text-slate-800 dark:text-slate-100"
                />
                <button
                  type="submit"
                  data-testid="resolved-add-ref-btn"
                  className="flex-1 py-1.5 rounded-md text-xs font-medium text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  加入文献库
                </button>
              </div>
              <input
                type="text"
                value={manualVol}
                onChange={(e) => setManualVol(e.target.value)}
                placeholder="卷号 vol."
                className="sm:col-span-2 px-2.5 py-1.5 rounded-md text-xs border border-slate-200 dark:border-white/12 bg-white dark:bg-[#070b15] text-slate-800 dark:text-slate-100"
              />
              <input
                type="text"
                value={manualIssue}
                onChange={(e) => setManualIssue(e.target.value)}
                placeholder="期号 no."
                className="sm:col-span-2 px-2.5 py-1.5 rounded-md text-xs border border-slate-200 dark:border-white/12 bg-white dark:bg-[#070b15] text-slate-800 dark:text-slate-100"
              />
              <input
                type="text"
                value={manualPages}
                onChange={(e) => setManualPages(e.target.value)}
                placeholder="页码如 12-24"
                className="sm:col-span-2 px-2.5 py-1.5 rounded-md text-xs border border-slate-200 dark:border-white/12 bg-white dark:bg-[#070b15] text-slate-800 dark:text-slate-100"
              />
            </form>
          </div>
        )}

        {/* Extracted & Formatted Reference List */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {references.length === 0 ? (
            <div className="py-14 text-center space-y-3">
              <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-white/[0.06] flex items-center justify-center mx-auto text-slate-400 dark:text-slate-500">
                <FolderOpen className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                  尚未导入参考文献
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                  您可以直接选择装有论文 PDF / BibTeX / RIS 文件的本地文件夹，或点击「从当前论文提取」，系统会自动解析并编译为标准 IEEE 格式。
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleConnectRefFolder}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>连接参考文献文件夹</span>
                </button>
                <button
                  type="button"
                  onClick={handleLoadSampleRefs}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-white/12 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
                >
                  <span>载入 IEEE 示例文献夹</span>
                </button>
              </div>
            </div>
          ) : (
            <ol className="space-y-2.5">
              {references.map((ref, idx) => {
                const num = idx + 1;
                const formatted = formatReferencePlain(ref, citationStyle);
                return (
                  <li
                    key={ref.id}
                    className="group rounded-lg border border-slate-200/80 dark:border-white/[0.09] bg-white dark:bg-white/[0.025] p-3.5 hover:border-[var(--accent)]/50 transition-colors"
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className="inline-flex items-center justify-center min-w-[30px] h-6 px-1.5 rounded-md text-xs font-mono font-semibold tabular-nums shrink-0 mt-0.5"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--accent)',
                        }}
                      >
                        [{num}]
                      </span>

                      <div className="flex-1 min-w-0 space-y-1.5">
                        <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-100 font-serif">
                          {formatted}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <code className="font-mono text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-white/[0.06] px-1.5 py-0.5 rounded">
                            \cite{'{'}
                            {ref.key}
                            {'}'}
                          </code>
                          {(() => {
                            const doiUrl = buildSafeDoiUrl(ref.doi);
                            if (!doiUrl) return null;
                            return (
                              <a
                                href={doiUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid={`ref-doi-link-${num}`}
                                title={`访问 DOI 直链：${doiUrl}`}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-600 dark:text-sky-300 hover:bg-sky-500/20 font-mono text-[10.5px] transition-colors"
                              >
                                <span>DOI</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            );
                          })()}
                          {(() => {
                            const arxivUrl = buildSafeArxivUrl(ref.arxivId);
                            if (!arxivUrl) return null;
                            return (
                              <a
                                href={arxivUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid={`ref-arxiv-link-${num}`}
                                title={`访问 arXiv 论文页：${arxivUrl}`}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 font-mono text-[10.5px] transition-colors"
                              >
                                <span>arXiv:{ref.arxivId}</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() => handleCopyBibtex(buildSingleBibtex(ref), ref.key)}
                            title="复制此文献的 BibTeX"
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-white/[0.07] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                          >
                            <Copy className="w-2.5 h-2.5" />
                            <span>BibTeX</span>
                          </button>
                          {ref.sourceFile && (
                            <span className="truncate max-w-[180px] font-mono opacity-70">
                              {ref.sourceFile}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onInsertCitationKey(ref.key);
                            onClose();
                          }}
                          title={`在光标处插入 [${num}] (\\cite{${ref.key}})`}
                          aria-label={`插入参考文献 [${num}]`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          <span>引用</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMove(idx, -1)}
                          disabled={idx === 0}
                          aria-label={`上移参考文献 [${num}]`}
                          className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMove(idx, 1)}
                          disabled={idx === references.length - 1}
                          aria-label={`下移参考文献 [${num}]`}
                          className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(ref.id)}
                          aria-label={`删除参考文献 [${num}]`}
                          className="p-1 rounded text-slate-400 hover:text-red-500 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {/* Footer with Single Primary CTA */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-t border-slate-200/70 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] shrink-0">
          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>共 {references.length} 篇文献</span>
            <span aria-hidden="true">·</span>
            <span>格式：{activeStyleMeta.label}</span>
            {references.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleExportBib}
                  className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>导出 .bib</span>
                </button>
                <button
                  type="button"
                  onClick={() => onReferencesChange([])}
                  className="text-slate-500 hover:text-red-500 transition-colors cursor-pointer"
                >
                  清空
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            disabled={references.length === 0}
            onClick={() => {
              onWriteBibliographyToPaper(references, citationStyle);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white shadow-xs transition-opacity hover:opacity-90 disabled:opacity-40 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Check className="w-3.5 h-3.5" />
            <span>自动写入论文参考文献节 ({activeStyleMeta.label})</span>
          </button>
        </div>
      </div>
    </div>
  );
}

import type { ProjectFileMap } from './latexEngine';

export type LocalAccessMode = 'fs-access' | 'webkit-directory' | 'virtual';

export interface LocalFileEntry {
  path: string; // e.g. "main.tex", "chapters/intro.tex", "refs.bib"
  name: string;
  kind: 'text' | 'image' | 'other';
  content?: string;
  objectUrl?: string;
  dirty?: boolean;
  size: number;
  lastModified: number;
  handle?: FileSystemFileHandle;
}

export interface LocalWorkspace {
  folderName: string;
  accessMode: LocalAccessMode;
  dirHandle?: FileSystemDirectoryHandle;
  files: LocalFileEntry[];
  mainFilePath: string;
}

export class LocalFolderError extends Error {
  code: 'iframe-blocked' | 'cancelled' | 'unsupported' | 'failed';
  constructor(code: 'iframe-blocked' | 'cancelled' | 'unsupported' | 'failed', message: string) {
    super(message);
    this.code = code;
  }
}

const TEXT_EXTENSIONS = new Set([
  '.tex',
  '.bib',
  '.cls',
  '.sty',
  '.bst',
  '.txt',
  '.md',
  '.json',
  '.cfg',
  '.def',
]);

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif']);

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '__pycache__']);

function classifyFileKind(fileName: string): 'text' | 'image' | 'other' {
  const lower = fileName.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot === -1) return 'other';
  const ext = lower.slice(dot);
  if (TEXT_EXTENSIONS.has(ext)) return 'text';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  return 'other';
}

export function pickDefaultMainTex(files: LocalFileEntry[]): string {
  const texFiles = files.filter((f) => f.path.toLowerCase().endsWith('.tex'));
  if (texFiles.length === 0) return files[0]?.path ?? '';

  // Priority 1: root main.tex / paper.tex / thesis.tex
  const preferred = texFiles.find((f) => /^(main|paper|thesis|index)\.tex$/i.test(f.path));
  if (preferred) return preferred.path;

  // Priority 2: any .tex containing \documentclass
  const withDocClass = texFiles.find((f) => f.content?.includes('\\documentclass'));
  if (withDocClass) return withDocClass.path;

  return texFiles[0].path;
}

export function supportsNativeDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

async function scanDirectoryHandle(
  dirHandle: FileSystemDirectoryHandle,
  prefix = '',
  depth = 0,
  out: LocalFileEntry[] = [],
): Promise<LocalFileEntry[]> {
  if (depth > 5 || out.length > 200) return out;

  const iterator = (
    dirHandle as unknown as {
      entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
    }
  ).entries();

  for await (const [name, handle] of iterator) {
    if (name.startsWith('.') && name !== '.latexmkrc') continue;
    if (handle.kind === 'directory') {
      if (SKIP_DIRS.has(name)) continue;
      await scanDirectoryHandle(
        handle as FileSystemDirectoryHandle,
        prefix ? `${prefix}/${name}` : name,
        depth + 1,
        out,
      );
    } else if (handle.kind === 'file') {
      const fileHandle = handle as FileSystemFileHandle;
      const kind = classifyFileKind(name);
      if (kind === 'other') continue;
      const file = await fileHandle.getFile();
      // Skip oversized files (> 8 MB)
      if (file.size > 8 * 1024 * 1024) continue;
      const relPath = prefix ? `${prefix}/${name}` : name;
      if (kind === 'text') {
        const content = await file.text();
        out.push({
          path: relPath,
          name,
          kind: 'text',
          content,
          size: file.size,
          lastModified: file.lastModified,
          handle: fileHandle,
          dirty: false,
        });
      } else if (kind === 'image') {
        const objectUrl = URL.createObjectURL(file);
        out.push({
          path: relPath,
          name,
          kind: 'image',
          objectUrl,
          size: file.size,
          lastModified: file.lastModified,
          handle: fileHandle,
        });
      }
    }
  }

  return out;
}

function sortLocalFiles(files: LocalFileEntry[]): LocalFileEntry[] {
  return [...files].sort((a, b) => {
    const aDepth = a.path.split('/').length;
    const bDepth = b.path.split('/').length;
    if (aDepth !== bDepth) return aDepth - bDepth;
    return a.path.localeCompare(b.path, 'zh-CN');
  });
}

/**
 * Connect directly to a local folder with full read/write permissions via File System Access API.
 */
export async function connectNativeLocalFolder(): Promise<LocalWorkspace> {
  if (!supportsNativeDirectoryPicker()) {
    throw new LocalFolderError('unsupported', '当前浏览器不支持直接目录读写 API，已切换兼容目录挂载模式。');
  }

  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;
    const dirHandle = await picker({ mode: 'readwrite' });
    const rawFiles = await scanDirectoryHandle(dirHandle);
    const files = sortLocalFiles(rawFiles);
    return {
      folderName: dirHandle.name,
      accessMode: 'fs-access',
      dirHandle,
      files,
      mainFilePath: pickDefaultMainTex(files),
    };
  } catch (err: unknown) {
    if (err instanceof DOMException) {
      if (err.name === 'AbortError') {
        throw new LocalFolderError('cancelled', '已取消选择本地文件夹。');
      }
      if (err.name === 'SecurityError') {
        throw new LocalFolderError(
          'iframe-blocked',
          '当前预览处于嵌入式沙盒中，系统限制直接磁盘写句柄；正在自动切换为兼容本地文件夹导入模式。',
        );
      }
    }
    throw new LocalFolderError('failed', '无法读取所选本地文件夹。');
  }
}

/**
 * Refresh an already-connected native local folder to pick up external edits.
 */
export async function refreshNativeLocalFolder(workspace: LocalWorkspace): Promise<LocalWorkspace> {
  if (!workspace.dirHandle) return workspace;
  const rawFiles = await scanDirectoryHandle(workspace.dirHandle);
  const files = sortLocalFiles(rawFiles);
  const stillHasMain = files.some((f) => f.path === workspace.mainFilePath);
  return {
    ...workspace,
    files,
    mainFilePath: stillHasMain ? workspace.mainFilePath : pickDefaultMainTex(files),
  };
}

/**
 * Fallback local folder mounting via standard <input type="file" webkitdirectory multiple>.
 * Works reliably inside embedded iframes and all desktop browsers.
 */
export async function mountFilesFromFileList(fileList: FileList): Promise<LocalWorkspace> {
  const entries: LocalFileEntry[] = [];
  let folderName = '本地 LaTeX 项目';

  const arr = Array.from(fileList);
  for (const file of arr) {
    const rawRel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const segments = rawRel.split('/').filter(Boolean);
    if (segments.length > 1 && folderName === '本地 LaTeX 项目') {
      folderName = segments[0];
    }
    // Skip ignored folders
    if (segments.some((seg) => SKIP_DIRS.has(seg) || (seg.startsWith('.') && seg !== '.latexmkrc'))) {
      continue;
    }

    const relPath = segments.length > 1 ? segments.slice(1).join('/') : segments[0];
    const kind = classifyFileKind(file.name);
    if (kind === 'other' || file.size > 8 * 1024 * 1024) continue;

    if (kind === 'text') {
      const content = await file.text();
      entries.push({
        path: relPath,
        name: file.name,
        kind: 'text',
        content,
        size: file.size,
        lastModified: file.lastModified,
        dirty: false,
      });
    } else if (kind === 'image') {
      entries.push({
        path: relPath,
        name: file.name,
        kind: 'image',
        objectUrl: URL.createObjectURL(file),
        size: file.size,
        lastModified: file.lastModified,
      });
    }
  }

  const files = sortLocalFiles(entries);
  return {
    folderName,
    accessMode: 'webkit-directory',
    files,
    mainFilePath: pickDefaultMainTex(files),
  };
}

/**
 * Write modified file content directly back to local disk when using native File System Access API.
 */
export async function writeLocalFileToDisk(entry: LocalFileEntry, content: string): Promise<boolean> {
  if (!entry.handle) return false;
  const writable = await entry.handle.createWritable();
  await writable.write(content);
  await writable.close();
  return true;
}

/**
 * Create a new text file directly inside a mounted native local directory.
 */
export async function createFileInNativeFolder(
  dirHandle: FileSystemDirectoryHandle,
  relativePath: string,
  initialContent: string,
): Promise<LocalFileEntry> {
  const parts = relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
  let currentDir = dirHandle;
  for (let i = 0; i < parts.length - 1; i++) {
    currentDir = await currentDir.getDirectoryHandle(parts[i], { create: true });
  }
  const fileName = parts[parts.length - 1];
  const fileHandle = await currentDir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(initialContent);
  await writable.close();

  return {
    path: parts.join('/'),
    name: fileName,
    kind: 'text',
    content: initialContent,
    size: initialContent.length,
    lastModified: Date.now(),
    handle: fileHandle,
    dirty: false,
  };
}

/**
 * Build a flat ProjectFileMap for compileLatex() from mounted local/multi-file workspace.
 */
export function buildProjectFileMap(files: LocalFileEntry[]): ProjectFileMap {
  const map: ProjectFileMap = {};
  for (const f of files) {
    map[f.path] = {
      kind: f.kind,
      content: f.content,
      objectUrl: f.objectUrl,
    };
  }
  return map;
}

/**
 * Revoke object URLs created for local image assets when switching/unmounting a folder.
 */
export function disposeWorkspaceAssets(workspace: LocalWorkspace | null): void {
  if (!workspace) return;
  for (const f of workspace.files) {
    if (f.objectUrl && f.objectUrl.startsWith('blob:')) {
      URL.revokeObjectURL(f.objectUrl);
    }
  }
}

/**
 * Create a ready-to-explore multi-file Overleaf-style sample project with \input & BibTeX .bib.
 */
export function createSampleMultiFileWorkspace(): LocalWorkspace {
  const now = Date.now();
  const files: LocalFileEntry[] = [
    {
      path: 'main.tex',
      name: 'main.tex',
      kind: 'text',
      size: 620,
      lastModified: now,
      content: `\\documentclass[UTF8]{ctexart}
\\usepackage{amsmath, amssymb, booktabs}

\\title{面向深空光谱反演的多尺度神经算子框架}
\\author{陈星河 \\and 沈清澜}
\\date{\\today}

\\begin{document}
\\maketitle

\\begin{abstract}
本文构建了一个模块化多文件 \\LaTeX{} 工程示例，演示如何通过 \\texttt{\\textbackslash input} 组织分章节源码，并结合独立 \\texttt{refs.bib} 文献库实现 Overleaf 风格的自动交叉引用与编译。
\\keywords{多文件项目；BibTeX 文献库；XeLaTeX；神经算子}
\\end{abstract}

\\input{chapters/intro}
\\input{chapters/method}

\\bibliographystyle{plain}
\\bibliography{refs}

\\end{document}`,
    },
    {
      path: 'chapters/intro.tex',
      name: 'intro.tex',
      kind: 'text',
      size: 480,
      lastModified: now,
      content: `\\section{研究背景与动机}
近年来，以 Transformer 架构 \\cite{vaswani2017} 与傅里叶神经算子 \\cite{li2021fno} 为代表的深度学习方法在科学计算与高维物理场建模中展现出显著优势。

与传统有限元离散求解器相比，神经算子能够在不同网格分辨率之间保持零样本泛化能力，大幅降低计算开销。`,
    },
    {
      path: 'chapters/method.tex',
      name: 'method.tex',
      kind: 'text',
      size: 640,
      lastModified: now,
      content: `\\section{多尺度谱卷积算子}
设输入物理场为 $a(x) \\in L^2(\\Omega)$，第 $\\ell$ 层谱卷积更新定义为：
\\begin{equation}
  \\label{eq:fno_layer}
  v_{\\ell+1}(x) = \\sigma\\Big( W_\\ell v_\\ell(x) + \\mathcal{F}^{-1}\\big( R_\\ell \\cdot (\\mathcal{F} v_\\ell) \\big)(x) \\Big)
\\end{equation}
如公式 \\eqref{eq:fno_layer} 所示，低频全局相关性通过频域核矩阵 $R_\\ell$ 捕获，高频局部特征由线性映射 $W_\\ell$ 保留。

\\begin{table}
\\caption{不同求解器在 $128 \\times 128$ 网格上的误差与吞吐对比}
\\begin{tabular}{lcc}
\\toprule
模型方案 & 相对 $L^2$ 误差 & 单步耗时 \\\\
\\midrule
有限差分基线 & 2.41\\% & 185.0ms \\\\
标准 FNO \\cite{li2021fno} & 1.18\\% & 9.4ms \\\\
本文多尺度架构 & 0.64\\% & 6.2ms \\\\
\\bottomrule
\\end{tabular}
\\end{table}`,
    },
    {
      path: 'refs.bib',
      name: 'refs.bib',
      kind: 'text',
      size: 510,
      lastModified: now,
      content: `@inproceedings{vaswani2017,
  author = {Ashish Vaswani and Noam Shazeer and Niki Parmar and Jakob Uszkoreit},
  title = {Attention Is All You Need},
  booktitle = {Advances in Neural Information Processing Systems (NeurIPS)},
  year = {2017},
  pages = {5998--6008}
}

@inproceedings{li2021fno,
  author = {Zongyi Li and Nikola Kovachki and Kamyar Azizzadenesheli and Anima Anandkumar},
  title = {Fourier Neural Operator for Parametric Partial Differential Equations},
  booktitle = {International Conference on Learning Representations (ICLR)},
  year = {2021}
}`,
    },
  ];

  return {
    folderName: '多文件论文示例工程',
    accessMode: 'virtual',
    files,
    mainFilePath: 'main.tex',
  };
}

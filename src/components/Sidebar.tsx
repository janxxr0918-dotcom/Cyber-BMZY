import React, { useRef, useState } from 'react';
import {
  FileText,
  Plus,
  Trash2,
  Cloud,
  LogOut,
  LogIn,
  BookOpen,
  Sigma,
  ListTree,
  Search,
  FolderOpen,
  RefreshCw,
  FolderGit2,
  Image as ImageIcon,
  FileCode2,
  Save,
  Unplug,
  FilePlus2,
  Star,
  HardDrive,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { OutlineNode } from '../utils/latexEngine';
import type { LocalWorkspace } from '../utils/localWorkspace';

export interface WorkspaceDoc {
  id: string;
  title: string;
  content: string;
  templateId: string;
  updatedAtMs: number;
  syncedToCloud: boolean;
}

interface SidebarProps {
  documents: WorkspaceDoc[];
  activeDocId: string;
  onSelectDoc: (id: string) => void;
  onCreateDoc: () => void;
  onDeleteDoc: (id: string) => void;
  // Local folder & multi-file workspace props
  localWorkspace: LocalWorkspace | null;
  activeLocalFilePath: string | null;
  onConnectLocalFolder: () => void;
  onFallbackFolderFiles: (files: FileList) => void;
  onLoadSampleMultiFile: () => void;
  onSelectLocalFile: (path: string) => void;
  onSetMainLocalFile: (path: string) => void;
  onCreateLocalFile: (path: string) => void;
  onSaveLocalFile: () => void;
  onRefreshLocalFolder: () => void;
  onDisconnectLocalFolder: () => void;
  folderInputRef: React.RefObject<HTMLInputElement | null>;
  // Outline & Symbols & Cloud
  outline: OutlineNode[];
  onJumpToLine: (line: number) => void;
  onInsertSymbol: (tex: string) => void;
  user: User | null;
  authLoading: boolean;
  cloudSyncStatus: 'local' | 'saving' | 'synced' | 'error';
  onSignIn: () => void;
  onSignOut: () => void;
  onResendVerification?: () => void;
}

const SYMBOL_GROUPS: Array<{ title: string; items: Array<{ label: string; tex: string }> }> = [
  {
    title: '常用希腊字母',
    items: [
      { label: 'α', tex: '\\alpha' },
      { label: 'β', tex: '\\beta' },
      { label: 'γ', tex: '\\gamma' },
      { label: 'δ', tex: '\\delta' },
      { label: 'ε', tex: '\\varepsilon' },
      { label: 'θ', tex: '\\theta' },
      { label: 'λ', tex: '\\lambda' },
      { label: 'μ', tex: '\\mu' },
      { label: 'π', tex: '\\pi' },
      { label: 'σ', tex: '\\sigma' },
      { label: 'φ', tex: '\\varphi' },
      { label: 'ω', tex: '\\omega' },
      { label: 'Δ', tex: '\\Delta' },
      { label: 'Σ', tex: '\\Sigma' },
      { label: 'Ω', tex: '\\Omega' },
    ],
  },
  {
    title: '微积分与算子',
    items: [
      { label: '∫', tex: '\\int_{a}^{b}' },
      { label: '∮', tex: '\\oint_{\\partial D}' },
      { label: '∑', tex: '\\sum_{i=1}^{n}' },
      { label: '∏', tex: '\\prod_{i=1}^{n}' },
      { label: '∂', tex: '\\partial' },
      { label: '∇', tex: '\\nabla' },
      { label: '∞', tex: '\\infty' },
      { label: 'lim', tex: '\\lim_{x \\to \\infty}' },
      { label: '√', tex: '\\sqrt{x}' },
      { label: 'a/b', tex: '\\frac{a}{b}' },
    ],
  },
  {
    title: '逻辑与集合关系',
    items: [
      { label: '≤', tex: '\\leq' },
      { label: '≥', tex: '\\geq' },
      { label: '≠', tex: '\\neq' },
      { label: '≈', tex: '\\approx' },
      { label: '∈', tex: '\\in' },
      { label: '⊂', tex: '\\subset' },
      { label: '∪', tex: '\\cup' },
      { label: '∩', tex: '\\cap' },
      { label: '∀', tex: '\\forall' },
      { label: '∃', tex: '\\exists' },
      { label: '→', tex: '\\to' },
      { label: '⇒', tex: '\\Rightarrow' },
      { label: 'ℝ', tex: '\\mathbb{R}' },
      { label: 'ℂ', tex: '\\mathbb{C}' },
      { label: 'ℕ', tex: '\\mathbb{N}' },
    ],
  },
];

export function Sidebar({
  documents,
  activeDocId,
  onSelectDoc,
  onCreateDoc,
  onDeleteDoc,
  localWorkspace,
  activeLocalFilePath,
  onConnectLocalFolder,
  onFallbackFolderFiles,
  onLoadSampleMultiFile,
  onSelectLocalFile,
  onSetMainLocalFile,
  onCreateLocalFile,
  onSaveLocalFile,
  onRefreshLocalFolder,
  onDisconnectLocalFolder,
  folderInputRef,
  outline,
  onJumpToLine,
  onInsertSymbol,
  user,
  authLoading,
  cloudSyncStatus,
  onSignIn,
  onSignOut,
  onResendVerification,
}: SidebarProps) {
  const [tab, setTab] = useState<'docs' | 'local' | 'outline' | 'symbols'>('docs');
  const [searchQuery, setSearchQuery] = useState('');
  const [creatingFile, setCreatingFile] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const newFileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredDocs = searchQuery.trim()
    ? documents.filter((d) => d.title.toLowerCase().includes(searchQuery.trim().toLowerCase()))
    : documents;

  const activeLocalEntry = localWorkspace?.files.find((f) => f.path === activeLocalFilePath);

  const handleSubmitNewFile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFileName.trim().replace(/^\/+/, '');
    if (!cleaned) return;
    const finalPath = cleaned.includes('.') ? cleaned : `${cleaned}.tex`;
    onCreateLocalFile(finalPath);
    setNewFileName('');
    setCreatingFile(false);
  };

  return (
    <aside
      aria-label="文档与本地项目侧边栏"
      className="no-print w-[264px] shrink-0 h-full flex flex-col lumina-glass border-r border-slate-200/70 dark:border-white/[0.08]"
    >
      {/* Hidden webkitdirectory fallback input (always mounted so programmatic click works reliably) */}
      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onFallbackFolderFiles(e.target.files);
            setTab('local');
            e.target.value = '';
          }
        }}
        className="hidden"
      />

      {/* Segmented Navigation Tabs */}
      <div className="p-2.5 border-b border-slate-200/70 dark:border-white/[0.08]">
        <div
          role="tablist"
          aria-label="侧栏视图切换"
          className="grid grid-cols-4 gap-0.5 p-1 rounded-lg bg-slate-200/60 dark:bg-white/[0.05]"
        >
          {(
            [
              { id: 'docs', label: '文档', icon: <BookOpen className="w-3.5 h-3.5" /> },
              { id: 'local', label: '本地', icon: <FolderOpen className="w-3.5 h-3.5" /> },
              { id: 'outline', label: '大纲', icon: <ListTree className="w-3.5 h-3.5" /> },
              { id: 'symbols', label: '符号', icon: <Sigma className="w-3.5 h-3.5" /> },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              role="tab"
              type="button"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`inline-flex flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                tab === item.id
                  ? 'bg-white dark:bg-white/[0.11] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-3">
        {tab === 'docs' && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="筛选文档"
                  placeholder="搜索文档..."
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200/80 dark:border-white/[0.1] bg-white/70 dark:bg-white/[0.04] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <button
                type="button"
                onClick={onCreateDoc}
                aria-label="新建空白文档"
                title="新建文档"
                className="p-1.5 rounded-lg border border-slate-200/80 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 hover:bg-slate-900/6 dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {filteredDocs.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                未找到匹配的文档
              </div>
            ) : (
              <ul className="space-y-1" aria-label="文档列表">
                {filteredDocs.map((doc) => {
                  const isActive = !activeLocalFilePath && doc.id === activeDocId;
                  return (
                    <li key={doc.id} className="group flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSelectDoc(doc.id)}
                        className={`flex-1 min-w-0 text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[var(--accent-soft)] text-slate-950 dark:text-white font-medium'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-900/5 dark:hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <FileText
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: isActive ? 'var(--accent)' : undefined }}
                          />
                          <span className="text-xs truncate">{doc.title}</span>
                        </div>
                        <div className="mt-1 pl-5.5 flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                          <span>{doc.syncedToCloud ? '已同步云端' : '本地草稿'}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {new Date(doc.updatedAtMs).toLocaleTimeString('zh-CN', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      </button>
                      {documents.length > 1 && (
                        <button
                          type="button"
                          aria-label={`删除文档 ${doc.title}`}
                          onClick={() => onDeleteDoc(doc.id)}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 rounded-md text-slate-400 hover:text-red-500 transition-all cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {tab === 'local' && (
          <div className="space-y-3">
            {!localWorkspace ? (
              <div className="space-y-3 py-2">
                <div className="p-3.5 rounded-lg border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/60 dark:bg-white/[0.03] space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <FolderOpen className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    <span>连接本地 LaTeX 文件夹</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    直接挂载您电脑上的论文文件夹，自动解析多章节{' '}
                    <code className="font-mono">\input</code>、
                    <code className="font-mono">.bib</code> 参考文献库与本地插图，在独立浏览器标签页中支持原位保存写入硬盘。
                  </p>
                  <button
                    type="button"
                    onClick={onConnectLocalFolder}
                    className="w-full py-2 px-3 rounded-lg text-xs font-medium text-white transition-opacity hover:opacity-90 cursor-pointer flex items-center justify-center gap-1.5"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>选择本地文件夹</span>
                  </button>
                </div>

                <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.07] space-y-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    或立即体验多文件工程编译：
                  </div>
                  <button
                    type="button"
                    onClick={onLoadSampleMultiFile}
                    className="w-full py-2 px-3 rounded-lg border border-slate-200/90 dark:border-white/[0.1] text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-900/5 dark:hover:bg-white/[0.06] transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <FolderGit2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>载入多文件论文示例工程</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {/* Connected Folder Header */}
                <div className="p-2.5 rounded-lg border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {localWorkspace.folderName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        {localWorkspace.accessMode === 'fs-access'
                          ? '本地直连读写'
                          : localWorkspace.accessMode === 'webkit-directory'
                            ? '本地目录已挂载'
                            : '示例多文件工程'}{' '}
                        · {localWorkspace.files.length} 个文件
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        title="新建项目文件"
                        aria-label="在本地目录新建文件"
                        onClick={() => {
                          setCreatingFile((v) => !v);
                          window.setTimeout(() => newFileInputRef.current?.focus(), 20);
                        }}
                        className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/[0.08] cursor-pointer"
                      >
                        <FilePlus2 className="w-3.5 h-3.5" />
                      </button>
                      {localWorkspace.accessMode === 'fs-access' && (
                        <button
                          type="button"
                          title="从硬盘重新扫描"
                          aria-label="刷新本地目录"
                          onClick={onRefreshLocalFolder}
                          className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/[0.08] cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        title="断开本地文件夹"
                        aria-label="断开本地文件夹"
                        onClick={onDisconnectLocalFolder}
                        className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-red-500 hover:bg-slate-900/5 dark:hover:bg-white/[0.08] cursor-pointer"
                      >
                        <Unplug className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Direct Save Action for Active Modified Local File */}
                  {activeLocalEntry && activeLocalEntry.kind === 'text' && (
                    <button
                      type="button"
                      onClick={onSaveLocalFile}
                      className="mt-2 w-full py-1.5 px-2.5 rounded-md border border-slate-200/80 dark:border-white/[0.1] text-[11px] font-medium text-slate-800 dark:text-slate-200 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Save className="w-3 h-3" />
                      <span>
                        {localWorkspace.accessMode === 'fs-access'
                          ? activeLocalEntry.dirty
                            ? '写入本地硬盘 (有修改)'
                            : '已同步至本地硬盘'
                          : '导出保存当前修改文件'}
                      </span>
                    </button>
                  )}
                </div>

                {/* Inline New File Form */}
                {creatingFile && (
                  <form onSubmit={handleSubmitNewFile} className="flex items-center gap-1.5">
                    <input
                      ref={newFileInputRef}
                      type="text"
                      value={newFileName}
                      onChange={(e) => setNewFileName(e.target.value)}
                      placeholder="如 chapters/exp.tex"
                      aria-label="新文件路径"
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md border border-[var(--accent)] bg-white dark:bg-[#0d1424] text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 rounded-md text-xs font-medium text-white cursor-pointer shrink-0"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      创建
                    </button>
                  </form>
                )}

                {/* File Tree List */}
                <ul className="space-y-0.5" aria-label="本地项目文件列表">
                  {localWorkspace.files.map((file) => {
                    const isSelected = activeLocalFilePath === file.path;
                    const isMain = localWorkspace.mainFilePath === file.path;
                    const isTex = file.path.toLowerCase().endsWith('.tex');
                    return (
                      <li key={file.path} className="group flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectLocalFile(file.path)}
                          className={`flex-1 min-w-0 text-left px-2 py-1.5 rounded-md transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                            isSelected
                              ? 'bg-[var(--accent-soft)] text-slate-950 dark:text-white font-medium'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-900/5 dark:hover:bg-white/[0.05]'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            {file.kind === 'image' ? (
                              <ImageIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : isTex ? (
                              <FileCode2
                                className="w-3.5 h-3.5 shrink-0"
                                style={{ color: isMain || isSelected ? 'var(--accent)' : undefined }}
                              />
                            ) : (
                              <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <span className="text-xs font-mono truncate">
                              {file.path}
                              {file.dirty ? ' *' : ''}
                            </span>
                          </div>
                          {isMain && (
                            <span className="text-[10px] text-[var(--accent)] font-medium shrink-0">
                              主入口
                            </span>
                          )}
                        </button>
                        {isTex && !isMain && (
                          <button
                            type="button"
                            title="设为主编译入口 (Main Document)"
                            aria-label={`将 ${file.path} 设为主入口`}
                            onClick={() => onSetMainLocalFile(file.path)}
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-slate-400 hover:text-[var(--accent)] transition-all cursor-pointer shrink-0"
                          >
                            <Star className="w-3 h-3" />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>

                <button
                  type="button"
                  onClick={onConnectLocalFolder}
                  className="w-full mt-2 py-1.5 px-2.5 rounded-lg border border-dashed border-slate-300 dark:border-white/15 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  更换其他本地文件夹
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'outline' && (
          <div>
            {outline.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                当前文档尚无章节标题。
                <br />
                输入 <code className="font-mono">\section&#123;...&#125;</code> 自动生成目录大纲。
              </div>
            ) : (
              <ul className="space-y-0.5" aria-label="文档大纲">
                {outline.map((node) => (
                  <li key={`${node.id}-${node.line}`}>
                    <button
                      type="button"
                      onClick={() => onJumpToLine(node.line)}
                      className={`w-full text-left py-1.5 px-2 rounded-md text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-900/5 dark:hover:bg-white/[0.06] transition-colors flex items-baseline justify-between gap-2 cursor-pointer ${
                        node.level === 2 ? 'pl-5' : node.level === 3 ? 'pl-8 opacity-85' : 'font-medium'
                      }`}
                    >
                      <span className="truncate">
                        {node.numberLabel ? `${node.numberLabel} ` : ''}
                        {node.title}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                        L{node.line}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === 'symbols' && (
          <div className="space-y-4">
            {SYMBOL_GROUPS.map((group) => (
              <div key={group.title}>
                <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  {group.title}
                </h3>
                <div className="grid grid-cols-5 gap-1">
                  {group.items.map((sym) => (
                    <button
                      key={sym.tex}
                      type="button"
                      title={sym.tex}
                      aria-label={`插入符号 ${sym.tex}`}
                      onClick={() => onInsertSymbol(sym.tex)}
                      className="h-9 flex items-center justify-center rounded-md border border-slate-200/70 dark:border-white/[0.08] bg-transparent dark:bg-white/[0.02] text-sm text-slate-800 dark:text-slate-200 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer font-serif"
                    >
                      {sym.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Local Guest Mode & Optional Cloud Sync Footer */}
      <div className="p-3 border-t border-slate-200/70 dark:border-white/[0.08] shrink-0">
        {authLoading ? (
          <div className="text-xs text-slate-500 dark:text-slate-400 py-1.5">正在载入工作区...</div>
        ) : user ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                  {user.displayName || user.email || '已登录用户'}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  <Cloud className="w-3 h-3 shrink-0" />
                  <span>
                    {!user.emailVerified
                      ? '待验证邮箱（本地已保存）'
                      : cloudSyncStatus === 'saving'
                        ? '正在同步云端...'
                        : cloudSyncStatus === 'synced'
                          ? '云端已实时同步'
                          : cloudSyncStatus === 'error'
                            ? '同步异常，请重试'
                            : '云端已就绪'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                aria-label="退出云端账号"
                title="退出登录（切回本地免登录模式）"
                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
            {!user.emailVerified && onResendVerification && (
              <button
                type="button"
                onClick={onResendVerification}
                className="w-full py-1.5 px-2.5 rounded-md border border-amber-400/40 bg-amber-500/10 text-[11px] font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/15 transition-colors cursor-pointer"
              >
                重新发送验证邮件以启用云同步
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-900 dark:text-slate-100">
                  <HardDrive className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span className="truncate">本地免登录模式</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  自动保存在本机 · 免登录可更新
                </div>
              </div>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-1 py-1.5 px-2.5 rounded-lg border border-slate-200/90 dark:border-white/[0.12] text-[11px] font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-900/5 dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              >
                <LogIn className="w-3 h-3" />
                <span>备份 / 登录</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

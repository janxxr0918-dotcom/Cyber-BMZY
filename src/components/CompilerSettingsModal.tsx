import { X, Check, Cpu, Zap, BookMarked, FileCode2, RefreshCw } from 'lucide-react';
import {
  COMPILER_ENGINES,
  type BibEngine,
  type CompileMode,
  type CompilerConfig,
  type TexLiveVersion,
} from '../utils/latexEngine';

interface CompilerSettingsModalProps {
  open: boolean;
  onClose: () => void;
  config: CompilerConfig;
  onUpdateConfig: (patch: Partial<CompilerConfig>) => void;
  availableTexFiles?: string[];
  mainFilePath?: string;
  onMainFileChange?: (path: string) => void;
  onRecompileNow: () => void;
}

export function CompilerSettingsModal({
  open,
  onClose,
  config,
  onUpdateConfig,
  availableTexFiles,
  mainFilePath,
  onMainFileChange,
  onRecompileNow,
}: CompilerSettingsModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="编译引擎与构建设置"
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/65 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b101d] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-white/8 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              编译引擎与构建配置
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              对标 Overleaf 多编译器工作流：自由切换 TeX 引擎、发行版、极速草稿、文献工具与多文件主入口
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭编译设置"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/8 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* 1. Compiler Engine Selection */}
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 mb-3">
              <Cpu className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>LaTeX 编译器引擎</span>
            </div>
            <div className="space-y-2">
              {COMPILER_ENGINES.map((eng) => {
                const active = config.engine === eng.id;
                return (
                  <button
                    key={eng.id}
                    type="button"
                    onClick={() => onUpdateConfig({ engine: eng.id })}
                    className={`w-full text-left px-4 py-3 rounded-lg border transition-colors cursor-pointer flex items-start justify-between gap-4 ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-slate-200 dark:border-white/8 hover:border-slate-300 dark:hover:border-white/20 bg-slate-50/50 dark:bg-white/[0.02]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                        <span>{eng.name}</span>
                        <span className="font-normal text-slate-500 dark:text-slate-400">
                          · {eng.cjkNative ? '原生中文支持' : '英文经典引擎'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                        {eng.summary}
                      </p>
                      <div className="text-[11px] text-slate-500 dark:text-slate-500 mt-1">
                        适用场景：{eng.bestFor}
                      </div>
                    </div>
                    <div
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 border ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {active && <Check className="w-3 h-3" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. TeX Live Version & Compile Mode & Bibliography */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-200 dark:border-white/8">
            <div>
              <label
                htmlFor="texlive-version-select"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2"
              >
                TeX Live 发行版
              </label>
              <select
                id="texlive-version-select"
                value={config.texLiveVersion}
                onChange={(e) => onUpdateConfig({ texLiveVersion: e.target.value as TexLiveVersion })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-white/12 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)] cursor-pointer"
              >
                <option value="2025">TeX Live 2025 (最新)</option>
                <option value="2024">TeX Live 2024</option>
                <option value="2023">TeX Live 2023 (传统兼容)</option>
              </select>
            </div>

            <div>
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                <Zap className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>编译模式</span>
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-white/[0.05]">
                {(
                  [
                    { id: 'normal', label: '标准完整' },
                    { id: 'draft', label: '极速草稿' },
                  ] as Array<{ id: CompileMode; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateConfig({ compileMode: opt.id })}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      config.compileMode === opt.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                <BookMarked className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>参考文献工具</span>
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-white/[0.05]">
                {(
                  [
                    { id: 'bibtex', label: 'BibTeX' },
                    { id: 'biber', label: 'Biber' },
                  ] as Array<{ id: BibEngine; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateConfig({ bibEngine: opt.id })}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      config.bibEngine === opt.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 3. Main Document Selector (for Local Folder / Multi-File Projects) */}
          {availableTexFiles && availableTexFiles.length > 0 && onMainFileChange && (
            <div className="pt-4 border-t border-slate-200 dark:border-white/8">
              <label
                htmlFor="main-tex-select"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2"
              >
                <FileCode2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>多文件工程主入口文档 (Main Document)</span>
              </label>
              <select
                id="main-tex-select"
                value={mainFilePath}
                onChange={(e) => onMainFileChange(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-white/12 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)] cursor-pointer"
              >
                {availableTexFiles.map((file) => (
                  <option key={file} value={file}>
                    {file}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                编辑任意子章节或 .bib 文件时，系统会自动从主入口文档展开 \input / \include 与本地图片进行完整编译。
              </p>
            </div>
          )}

          {/* 4. Auto-compile & Error handling toggles */}
          <div className="pt-4 border-t border-slate-200 dark:border-white/8 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-white/8 bg-slate-50/50 dark:bg-white/[0.02] cursor-pointer">
              <div>
                <div className="text-xs font-medium text-slate-900 dark:text-slate-100">实时自动编译</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  关闭后可手动点击“重新编译”或按 Ctrl+Enter 触发，适合超长论文
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.autoCompile}
                onChange={(e) => onUpdateConfig({ autoCompile: e.target.checked })}
                className="mt-0.5 h-4 w-4 accent-[var(--accent)] cursor-pointer"
              />
            </label>

            <label className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-white/8 bg-slate-50/50 dark:bg-white/[0.02] cursor-pointer">
              <div>
                <div className="text-xs font-medium text-slate-900 dark:text-slate-100">严格语法检查</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  编译引擎与宏包不兼容时立即高亮提示并定位行号
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.stopOnFirstError}
                onChange={(e) => onUpdateConfig({ stopOnFirstError: e.target.checked })}
                className="mt-0.5 h-4 w-4 accent-[var(--accent)] cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-3.5 border-t border-slate-200 dark:border-white/8 shrink-0">
          <button
            type="button"
            onClick={() => {
              onRecompileNow();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>立即使用当前引擎重新编译</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium text-white transition-opacity hover:opacity-90 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            保存配置
          </button>
        </div>
      </div>
    </div>
  );
}

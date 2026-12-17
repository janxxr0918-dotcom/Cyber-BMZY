import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Wand2,
  X,
  Loader2,
  Wrench,
  Terminal,
} from 'lucide-react';
import type { CompileLogEntry, LatexDiagnostic } from '../utils/latexEngine';

interface DiagnosticsDrawerProps {
  open: boolean;
  activeTab: 'diagnostics' | 'log';
  onTabChange: (tab: 'diagnostics' | 'log') => void;
  onClose: () => void;
  localDiagnostics: LatexDiagnostic[];
  aiDiagnostics: LatexDiagnostic[];
  compileLog: CompileLogEntry[];
  resolvedFiles: string[];
  aiSummary: string | null;
  aiLoading: boolean;
  aiError: string | null;
  onRunAiCheck: (mode: 'syntax' | 'polish') => void;
  onJumpToLine: (line: number) => void;
  onApplyFix: (issue: LatexDiagnostic) => void;
  onApplyAllFixes: () => void;
}

export function DiagnosticsDrawer({
  open,
  activeTab,
  onTabChange,
  onClose,
  localDiagnostics,
  aiDiagnostics,
  compileLog,
  resolvedFiles,
  aiSummary,
  aiLoading,
  aiError,
  onRunAiCheck,
  onJumpToLine,
  onApplyFix,
  onApplyAllFixes,
}: DiagnosticsDrawerProps) {
  if (!open) return null;

  const allIssues = [...localDiagnostics, ...aiDiagnostics];
  const fixableCount = allIssues.filter((i) => i.originalSnippet && i.suggestedFix !== undefined).length;

  return (
    <section
      aria-label="智能语法检查与编译日志面板"
      className="no-print h-[256px] shrink-0 flex flex-col lumina-glass border-t border-slate-200/80 dark:border-white/[0.08]"
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-4 px-4 py-2 border-b border-slate-200/70 dark:border-white/[0.08] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div
            role="tablist"
            aria-label="诊断与编译日志切换"
            className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/60 dark:bg-white/[0.06] shrink-0"
          >
            <button
              role="tab"
              type="button"
              aria-selected={activeTab === 'diagnostics'}
              onClick={() => onTabChange('diagnostics')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'diagnostics'
                  ? 'bg-white dark:bg-white/[0.12] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              语法纠错 ({allIssues.length})
            </button>
            <button
              role="tab"
              type="button"
              aria-selected={activeTab === 'log'}
              onClick={() => onTabChange('log')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'log'
                  ? 'bg-white dark:bg-white/[0.12] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Terminal className="w-3 h-3" />
              <span>编译日志</span>
            </button>
          </div>

          <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
            {activeTab === 'diagnostics'
              ? `本地实时检测 ${localDiagnostics.length} 项 · 智能深度检测 ${aiDiagnostics.length} 项`
              : resolvedFiles.length > 0
                ? `已链接 ${resolvedFiles.length} 个关联文件`
                : '单文件即时编译通道'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeTab === 'diagnostics' && fixableCount > 0 && (
            <button
              type="button"
              onClick={onApplyAllFixes}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white transition-opacity hover:opacity-90 cursor-pointer whitespace-nowrap"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>一键修复全部 ({fixableCount})</span>
            </button>
          )}
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => {
              onTabChange('diagnostics');
              onRunAiCheck('syntax');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300/80 dark:border-white/[0.12] text-slate-800 dark:text-slate-100 hover:bg-slate-900/5 dark:hover:bg-white/[0.07] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
            <span>AI 语法纠错</span>
          </button>
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => {
              onTabChange('diagnostics');
              onRunAiCheck('polish');
            }}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300/80 dark:border-white/[0.12] text-slate-700 dark:text-slate-200 hover:bg-slate-900/5 dark:hover:bg-white/[0.07] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>学术润色建议</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭诊断面板"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Drawer Body */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
        {activeTab === 'log' ? (
          <div className="space-y-1.5 font-mono text-xs">
            {compileLog.map((entry, idx) => (
              <div
                key={`${entry.step}-${idx}`}
                className="flex items-start gap-3 py-1.5 border-b border-slate-200/50 dark:border-white/[0.05] last:border-b-0"
              >
                <span
                  className={`shrink-0 font-semibold w-24 ${
                    entry.level === 'error'
                      ? 'text-red-500 dark:text-red-400'
                      : entry.level === 'warn'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-[var(--accent)]'
                  }`}
                >
                  [{entry.step}]
                </span>
                <span className="text-slate-700 dark:text-slate-300 leading-relaxed">
                  {entry.message}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <>
            {aiError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            )}

            {aiSummary && !aiError && (
              <div className="text-xs text-slate-700 dark:text-slate-300 pb-2 border-b border-slate-200/60 dark:border-white/[0.06]">
                <span className="font-semibold text-slate-900 dark:text-slate-100 mr-2">诊断总结：</span>
                {aiSummary}
              </div>
            )}

            {allIssues.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center py-6 text-center">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mb-2" />
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  当前源码未发现语法错误或编译器冲突
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  点击上方“AI 语法纠错”或“学术润色建议”可进行深层语义与中英文排版体检。
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
                {allIssues.map((issue) => {
                  const canFix = Boolean(issue.originalSnippet && issue.suggestedFix !== undefined);
                  return (
                    <li key={issue.id} className="py-2.5 flex items-start justify-between gap-4">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {issue.severity === 'error' ? (
                          <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                        ) : issue.severity === 'warning' ? (
                          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                        )}

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => onJumpToLine(issue.line)}
                              className="font-mono tabular-nums text-[var(--accent)] hover:underline cursor-pointer shrink-0"
                            >
                              第 {issue.line} 行
                            </button>
                            <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {issue.title}
                            </span>
                            <span className="text-slate-400 dark:text-slate-500 shrink-0">
                              {issue.source === 'ai' ? 'AI 诊断' : '实时校验'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                            {issue.explanation}
                          </p>
                          {canFix && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] font-mono">
                              <span className="text-red-600 dark:text-red-400 line-through">
                                {issue.originalSnippet}
                              </span>
                              <span className="text-slate-400">→</span>
                              <span className="text-emerald-700 dark:text-emerald-400">
                                {issue.suggestedFix || '(删除)'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      {canFix && (
                        <button
                          type="button"
                          onClick={() => onApplyFix(issue)}
                          className="px-2.5 py-1 rounded-md border border-slate-300/80 dark:border-white/[0.12] text-xs font-medium text-slate-800 dark:text-slate-100 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          一键修复
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}

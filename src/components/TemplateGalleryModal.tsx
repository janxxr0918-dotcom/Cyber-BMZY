import { useState } from 'react';
import { X, FilePlus2, Replace } from 'lucide-react';
import { LATEX_TEMPLATES, type LatexTemplate } from '../data/templates';

interface TemplateGalleryModalProps {
  open: boolean;
  onClose: () => void;
  onCreateFromTemplate: (template: LatexTemplate) => void;
  onApplyToCurrent: (template: LatexTemplate) => void;
}

const CATEGORIES: Array<{ id: 'all' | LatexTemplate['category']; label: string }> = [
  { id: 'all', label: '全部模板' },
  { id: 'academic', label: '学术期刊与竞赛' },
  { id: 'thesis', label: '学位论文' },
  { id: 'presentation', label: '演示文稿' },
  { id: 'personal', label: '笔记与简历' },
];

export function TemplateGalleryModal({
  open,
  onClose,
  onCreateFromTemplate,
  onApplyToCurrent,
}: TemplateGalleryModalProps) {
  const [category, setCategory] = useState<'all' | LatexTemplate['category']>('all');
  const [selectedId, setSelectedId] = useState<string>(LATEX_TEMPLATES[0].id);

  if (!open) return null;

  const filtered =
    category === 'all'
      ? LATEX_TEMPLATES
      : LATEX_TEMPLATES.filter((t) => t.category === category);

  const selected = filtered.find((t) => t.id === selectedId) ?? filtered[0] ?? LATEX_TEMPLATES[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="LaTeX 模板库"
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/65 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[85vh] flex flex-col rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b101d] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-white/8 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              精选学术与排版模板库
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              开箱即用的中文与双语 LaTeX 模板，内置数学公式、三线表与参考文献范例
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭模板库"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div className="px-6 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setCategory(cat.id);
                const first =
                  cat.id === 'all'
                    ? LATEX_TEMPLATES[0]
                    : LATEX_TEMPLATES.find((t) => t.category === cat.id);
                if (first) setSelectedId(first.id);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === cat.id
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Two-column Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Left Template List */}
          <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 overflow-y-auto p-4 space-y-2">
            {filtered.map((tpl) => {
              const active = tpl.id === selected.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setSelectedId(tpl.id)}
                  className={`w-full text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {tpl.name}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>{tpl.categoryLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{tpl.engineHint}</span>
                  </div>
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2">
                    {tpl.description}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Right Preview & Actions */}
          <div className="md:col-span-7 flex flex-col min-h-0 p-5">
            <div className="flex items-start justify-between gap-4 mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {selected.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {selected.description}
                </p>
              </div>
            </div>

            <pre className="flex-1 min-h-[200px] overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-xs font-mono text-slate-700 dark:text-slate-300 leading-relaxed">
              <code>{selected.content}</code>
            </pre>

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onApplyToCurrent(selected);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Replace className="w-3.5 h-3.5" />
                <span>替换当前文档</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onCreateFromTemplate(selected);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white transition-opacity hover:opacity-90 cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>作为新文档使用</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

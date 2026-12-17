import React, { useRef, useState } from 'react';
import { X, Sun, Moon, Upload, Link2, RotateCcw, Check } from 'lucide-react';
import {
  ACCENT_PRESETS,
  DEFAULT_SKIN,
  WALLPAPER_PRESETS,
  type FluidMotionLevel,
  type WorkspaceSkin,
} from '../data/themes';

interface ThemeStudioModalProps {
  open: boolean;
  onClose: () => void;
  skin: WorkspaceSkin;
  onUpdateSkin: (patch: Partial<WorkspaceSkin>) => void;
  onResetSkin: () => void;
}

export function ThemeStudioModal({
  open,
  onClose,
  skin,
  onUpdateSkin,
  onResetSkin,
}: ThemeStudioModalProps) {
  const [urlInput, setUrlInput] = useState(skin.customWallpaperUrl || '');
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleApplyUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = urlInput.trim();
    if (!cleaned) return;
    if (!/^https?:\/\//i.test(cleaned)) {
      setUploadNotice('请输入以 https:// 或 http:// 开头的有效壁纸图片链接。');
      return;
    }
    setUploadNotice(null);
    onUpdateSkin({
      wallpaperId: 'custom',
      customWallpaperUrl: cleaned,
      localWallpaperObjectUrl: undefined,
      localWallpaperIsVideo: false,
    });
  };

  const handleLocalWallpaper = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isVideo = file.type.startsWith('video/');
    const isImage = file.type.startsWith('image/');
    if (!isVideo && !isImage) {
      setUploadNotice('仅支持图片（JPG/PNG/WebP）或动态壁纸视频（MP4/WebM）。');
      return;
    }
    const objUrl = URL.createObjectURL(file);
    setUploadNotice(`已连接本地${isVideo ? '动态视频' : '高清'}壁纸：${file.name}`);
    onUpdateSkin({
      wallpaperId: 'custom',
      localWallpaperObjectUrl: objUrl,
      localWallpaperIsVideo: isVideo,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="流体皮肤与壁纸工坊"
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
              皮肤自定义与壁纸连接
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              自由切换光影模式、流动氛围壁纸与毛玻璃透光质感，支持接入本地或外部动态壁纸
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭皮肤工坊"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* 1. Mode & Accent */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5">
                光影模式
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSkin({
                      mode: 'light',
                      paperStyle: skin.paperStyle === 'night' ? 'crisp' : skin.paperStyle,
                    })
                  }
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    skin.mode === 'light'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                  }`}
                >
                  <Sun className="w-4 h-4" />
                  <span>晨纸浅色</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSkin({
                      mode: 'dark',
                      paperStyle: skin.paperStyle === 'crisp' ? 'night' : skin.paperStyle,
                    })
                  }
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    skin.mode === 'dark'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <Moon className="w-4 h-4" />
                  <span>墨夜深色</span>
                </button>
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5">
                点缀色系
              </span>
              <div className="flex items-center gap-2.5">
                {ACCENT_PRESETS.map((preset) => {
                  const active = skin.accent === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.name}
                      aria-label={`选择点缀色 ${preset.name}`}
                      onClick={() => onUpdateSkin({ accent: preset.id })}
                      className={`w-9 h-9 rounded-lg flex items-center justify-center transition-transform cursor-pointer ${
                        active ? 'scale-105 ring-2 ring-offset-2 ring-slate-400 dark:ring-offset-slate-900' : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    >
                      {active && <Check className="w-4 h-4 text-white" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 2. Curated Wallpaper Gallery */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5">
              沉浸壁纸库
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {WALLPAPER_PRESETS.map((wp) => {
                const active = skin.wallpaperId === wp.id;
                return (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() =>
                      onUpdateSkin({
                        wallpaperId: wp.id,
                        mode: wp.recommendedMode,
                        paperStyle: wp.recommendedMode === 'dark' ? 'night' : 'crisp',
                      })
                    }
                    className={`group relative overflow-hidden rounded-lg border text-left transition-all cursor-pointer ${
                      active
                        ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600'
                    }`}
                  >
                    <div
                      className="h-20 w-full relative overflow-hidden"
                      style={{ background: wp.previewGradient }}
                    >
                      {wp.imageUrl && (
                        <img
                          src={wp.imageUrl}
                          alt={wp.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
                      <div className="absolute bottom-2 left-2.5 right-2.5">
                        <div className="text-xs font-semibold text-white leading-tight">{wp.name}</div>
                        <div className="text-[11px] text-white/80 truncate">{wp.subtitle}</div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Connect External / Local Wallpaper (Wallpaper Engine friendly) */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              连接外部壁纸 / 本地 Wallpaper 媒体
            </span>
            <form onSubmit={handleApplyUrl} className="flex items-center gap-2">
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  aria-label="壁纸图片 URL"
                  placeholder="粘贴壁纸图片链接 (https://...)"
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <button
                type="submit"
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
              >
                应用链接
              </button>
            </form>

            <div className="flex items-center justify-between gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/mp4,video/webm"
                onChange={handleLocalWallpaper}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>导入本地壁纸图片或 MP4/WebM 动态视频</span>
              </button>
              {uploadNotice && (
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate">{uploadNotice}</span>
              )}
            </div>
          </div>

          {/* 4. Fluid Motion & Glass Surface Tuning */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                界面流动性
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    { id: 'off', label: '静止' },
                    { id: 'gentle', label: '微澜' },
                    { id: 'lively', label: '流光' },
                  ] as Array<{ id: FluidMotionLevel; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onUpdateSkin({ fluidMotion: m.id })}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      skin.fluidMotion === m.id
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="editor-font-slider"
                className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2"
              >
                <span>源码字号</span>
                <span className="font-mono tabular-nums text-slate-500">{skin.fontSize}px</span>
              </label>
              <input
                id="editor-font-slider"
                type="range"
                min={12}
                max={20}
                step={1}
                value={skin.fontSize}
                onChange={(e) => onUpdateSkin({ fontSize: Number(e.target.value) })}
                className="w-full accent-[var(--accent)] cursor-pointer"
              />
            </div>

            <div>
              <label
                htmlFor="glass-opacity-slider"
                className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2"
              >
                <span>面板不透明度</span>
                <span className="font-mono tabular-nums text-slate-500">
                  {Math.round(skin.glassOpacity * 100)}%
                </span>
              </label>
              <input
                id="glass-opacity-slider"
                type="range"
                min={0.58}
                max={0.98}
                step={0.02}
                value={skin.glassOpacity}
                onChange={(e) => onUpdateSkin({ glassOpacity: Number(e.target.value) })}
                className="w-full accent-[var(--accent)] cursor-pointer"
              />
            </div>

            <div>
              <label
                htmlFor="glass-blur-slider"
                className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2"
              >
                <span>毛玻璃磨砂深度</span>
                <span className="font-mono tabular-nums text-slate-500">{skin.glassBlur}px</span>
              </label>
              <input
                id="glass-blur-slider"
                type="range"
                min={0}
                max={28}
                step={2}
                value={skin.glassBlur}
                onChange={(e) => onUpdateSkin({ glassBlur: Number(e.target.value) })}
                className="w-full accent-[var(--accent)] cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => {
              onResetSkin();
              setUrlInput(DEFAULT_SKIN.customWallpaperUrl);
              setUploadNotice(null);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>恢复默认配置</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium text-white transition-opacity hover:opacity-90 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            完成应用
          </button>
        </div>
      </div>
    </div>
  );
}

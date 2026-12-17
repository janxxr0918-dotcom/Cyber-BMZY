import { useState } from 'react';
import { getAccentPreset, getWallpaperPreset, type WorkspaceSkin } from '../data/themes';

interface FluidBackdropProps {
  skin: WorkspaceSkin;
}

export function FluidBackdrop({ skin }: FluidBackdropProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const preset = getWallpaperPreset(skin.wallpaperId);
  const accent = getAccentPreset(skin.accent);
  const isDark = skin.mode === 'dark';

  const activeCustomUrl =
    skin.wallpaperId === 'custom'
      ? skin.localWallpaperObjectUrl || skin.customWallpaperUrl.trim()
      : '';
  const activeImageUrl =
    skin.wallpaperId === 'custom'
      ? activeCustomUrl
      : preset.kind === 'image'
        ? preset.imageUrl || ''
        : '';

  const orbClassA =
    skin.fluidMotion === 'off'
      ? ''
      : skin.fluidMotion === 'lively'
        ? 'animate-fluid-lively'
        : 'animate-fluid-gentle';

  const orbClassB =
    skin.fluidMotion === 'off'
      ? ''
      : skin.fluidMotion === 'lively'
        ? 'animate-fluid-lively-rev'
        : 'animate-fluid-gentle-rev';

  return (
    <div
      aria-hidden="true"
      className="no-print fixed inset-0 -z-10 overflow-hidden select-none pointer-events-none transition-colors duration-300"
      style={{
        background: isDark ? '#050811' : '#eef2f6',
        contain: 'strict',
      }}
    >
      {/* Layer 1: Wallpaper Image or Video (or graceful gradient fallback) */}
      {skin.wallpaperId === 'custom' && skin.localWallpaperObjectUrl && skin.localWallpaperIsVideo ? (
        <video
          key={skin.localWallpaperObjectUrl}
          src={skin.localWallpaperObjectUrl}
          autoPlay
          loop
          muted
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : activeImageUrl && !imgFailed ? (
        <img
          key={activeImageUrl}
          src={activeImageUrl}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          onLoad={() => setImgFailed(false)}
          className="absolute inset-0 h-full w-full object-cover transition-opacity duration-500"
        />
      ) : (
        <div
          className="absolute inset-0 transition-all duration-500"
          style={{
            background:
              preset.kind === 'minimal'
                ? isDark
                  ? '#070b14'
                  : '#f3f5f8'
                : preset.previewGradient,
          }}
        />
      )}

      {/* Layer 2: Lightweight Radial-Gradient Deep Abyssal Light Motion */}
      {preset.kind !== 'minimal' && skin.fluidMotion !== 'off' && (
        <div className="absolute inset-0 overflow-hidden">
          <div
            className={`absolute -top-36 -left-32 h-[660px] w-[660px] rounded-full ${orbClassA}`}
            style={{
              background: isDark
                ? `radial-gradient(circle, ${accent.hex}2e 0%, ${accent.hex}0e 42%, transparent 70%)`
                : `radial-gradient(circle, ${accent.hex}20 0%, ${accent.hex}07 42%, transparent 72%)`,
            }}
          />
          <div
            className={`absolute -bottom-40 -right-32 h-[700px] w-[700px] rounded-full ${orbClassB}`}
            style={{
              background: isDark
                ? 'radial-gradient(circle, rgba(30, 64, 135, 0.24) 0%, rgba(15, 36, 74, 0.08) 45%, transparent 72%)'
                : 'radial-gradient(circle, rgba(148, 163, 184, 0.24) 0%, rgba(148, 163, 184, 0.08) 45%, transparent 72%)',
            }}
          />
        </div>
      )}

      {/* Layer 3: Deep Vignette Contrast Scrim */}
      <div
        className="absolute inset-0 transition-colors duration-300"
        style={{
          background: isDark
            ? 'radial-gradient(ellipse at 50% 0%, rgba(7, 11, 22, 0.24) 0%, rgba(4, 7, 15, 0.62) 100%)'
            : 'linear-gradient(180deg, rgba(248, 250, 252, 0.24) 0%, rgba(241, 245, 249, 0.42) 100%)',
        }}
      />
    </div>
  );
}

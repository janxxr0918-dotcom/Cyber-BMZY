export type ThemeMode = 'light' | 'dark';
export type FluidMotionLevel = 'off' | 'gentle' | 'lively';
export type PaperStyle = 'crisp' | 'ivory' | 'night';

export interface AccentPreset {
  id: string;
  name: string;
  hex: string;
  hexHover: string;
  softLight: string;
  softDark: string;
}

export interface WallpaperPreset {
  id: string;
  name: string;
  subtitle: string;
  recommendedMode: ThemeMode;
  kind: 'image' | 'fluid' | 'minimal' | 'custom';
  imageUrl?: string;
  previewGradient: string;
}

export interface WorkspaceSkin {
  mode: ThemeMode;
  accent: string;
  wallpaperId: string;
  customWallpaperUrl: string;
  localWallpaperObjectUrl?: string;
  localWallpaperIsVideo?: boolean;
  glassOpacity: number; // 0.55 - 0.98
  glassBlur: number; // 0 - 28
  fluidMotion: FluidMotionLevel;
  paperStyle: PaperStyle;
  fontSize: number; // 12 - 20
}

export const ACCENT_PRESETS: AccentPreset[] = [
  {
    id: 'sapphire',
    name: '深海靛',
    hex: '#4F7DF3',
    hexHover: '#3B67DC',
    softLight: 'rgba(79, 125, 243, 0.11)',
    softDark: 'rgba(99, 145, 255, 0.18)',
  },
  {
    id: 'celadon',
    name: '青瓷玉',
    hex: '#14B8A6',
    hexHover: '#0D9488',
    softLight: 'rgba(13, 148, 136, 0.11)',
    softDark: 'rgba(45, 212, 191, 0.17)',
  },
  {
    id: 'ochre',
    name: '暮光琥珀',
    hex: '#D97706',
    hexHover: '#B45309',
    softLight: 'rgba(217, 119, 6, 0.11)',
    softDark: 'rgba(245, 158, 11, 0.18)',
  },
  {
    id: 'seal',
    name: '绯砂印',
    hex: '#E11D48',
    hexHover: '#BE123C',
    softLight: 'rgba(225, 29, 72, 0.10)',
    softDark: 'rgba(251, 113, 133, 0.18)',
  },
  {
    id: 'slate',
    name: '月影银',
    hex: '#64748B',
    hexHover: '#475569',
    softLight: 'rgba(71, 85, 105, 0.11)',
    softDark: 'rgba(148, 163, 184, 0.20)',
  },
];

export const WALLPAPER_PRESETS: WallpaperPreset[] = [
  {
    id: 'deep-abyss',
    name: '深海曜石',
    subtitle: '暗流光影 · 深邃沉思',
    recommendedMode: 'dark',
    kind: 'image',
    imageUrl: '/src/assets/images/wallpaper_deep_abyss_1797490180774.jpg',
    previewGradient: 'linear-gradient(135deg, #050811 0%, #0d1629 55%, #16243d 100%)',
  },
  {
    id: 'obsidian-study',
    name: '玄石夜读',
    subtitle: '月影书斋 · 建筑沉静',
    recommendedMode: 'dark',
    kind: 'image',
    imageUrl: '/src/assets/images/wallpaper_obsidian_study_1797490182377.jpg',
    previewGradient: 'linear-gradient(135deg, #080b12 0%, #151e2c 55%, #233042 100%)',
  },
  {
    id: 'aurora-silk',
    name: '流光极夜',
    subtitle: '绸缎暗波 · 深夜沉浸',
    recommendedMode: 'dark',
    kind: 'image',
    imageUrl: '/src/assets/images/wallpaper_aurora_silk_1797476114087.jpg',
    previewGradient: 'linear-gradient(135deg, #090f1d 0%, #142236 55%, #193640 100%)',
  },
  {
    id: 'kyoto-rain',
    name: '雨后松窗',
    subtitle: '雾玻苔庭 · 静谧疗愈',
    recommendedMode: 'dark',
    kind: 'image',
    imageUrl: '/src/assets/images/wallpaper_kyoto_rain_1797476116746.jpg',
    previewGradient: 'linear-gradient(135deg, #1b2621 0%, #34443b 55%, #55665a 100%)',
  },
  {
    id: 'ink-mist',
    name: '水墨烟岚',
    subtitle: '宣纸意境 · 晨间留白',
    recommendedMode: 'light',
    kind: 'image',
    imageUrl: '/src/assets/images/wallpaper_ink_mist_1797476115726.jpg',
    previewGradient: 'linear-gradient(135deg, #f5f2eb 0%, #dcd8ce 55%, #b8bec2 100%)',
  },
  {
    id: 'celestial-dune',
    name: '暮色沙丘',
    subtitle: '建筑光影 · 温润静谧',
    recommendedMode: 'light',
    kind: 'image',
    imageUrl: '/src/assets/images/wallpaper_celestial_dune_1797476118525.jpg',
    previewGradient: 'linear-gradient(135deg, #dfe4f0 0%, #dfd5c9 55%, #b9ae9f 100%)',
  },
  {
    id: 'fluid-mesh',
    name: '星渊流光',
    subtitle: '动态流体 · 呼吸光幕',
    recommendedMode: 'dark',
    kind: 'fluid',
    previewGradient: 'linear-gradient(135deg, #050812 0%, #101f3d 48%, #0e2e36 100%)',
  },
  {
    id: 'minimal-paper',
    name: '素净无界',
    subtitle: '零干扰 · 纯净画布',
    recommendedMode: 'light',
    kind: 'minimal',
    previewGradient: 'linear-gradient(135deg, #f8fafc 0%, #eef2f6 100%)',
  },
];

export const DEFAULT_SKIN: WorkspaceSkin = {
  mode: 'dark',
  accent: 'sapphire',
  wallpaperId: 'deep-abyss',
  customWallpaperUrl: '',
  glassOpacity: 0.78,
  glassBlur: 12,
  fluidMotion: 'gentle',
  paperStyle: 'night',
  fontSize: 14,
};

export function getAccentPreset(id: string): AccentPreset {
  return ACCENT_PRESETS.find((p) => p.id === id) ?? ACCENT_PRESETS[0];
}

export function getWallpaperPreset(id: string): WallpaperPreset {
  return WALLPAPER_PRESETS.find((p) => p.id === id) ?? WALLPAPER_PRESETS[0];
}

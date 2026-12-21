import path from 'path';

export interface ParsedGithubRepo {
  owner: string;
  repo: string;
  slug: string;
  repoUrl: string;
  releasesPageUrl: string;
  actionsWorkflowUrl: string;
}

export interface GithubReleaseAssetItem {
  name: string;
  downloadUrl: string;
  sizeBytes: number;
  platform: 'windows-installer' | 'windows-portable' | 'macos' | 'linux' | 'other';
  label: string;
}

export interface ParsedGithubRelease {
  tagName: string;
  name: string;
  publishedAt: string;
  htmlUrl: string;
  body: string;
  assets: GithubReleaseAssetItem[];
}

const SAFE_REPO_SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/;

/**
 * Strictly parse a GitHub repository identifier ("owner/repo" or "https://github.com/owner/repo").
 * Rejects path traversal, query tricks, and non-GitHub hosts.
 */
export function parseGithubRepoSlug(rawInput: string): ParsedGithubRepo | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 260) return null;

  let candidate = trimmed;

  // Accept full github.com URLs (with optional .git or trailing path)
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const url = new URL(candidate);
      if (url.hostname.toLowerCase() !== 'github.com' && url.hostname.toLowerCase() !== 'www.github.com') {
        return null;
      }
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length < 2) return null;
      candidate = `${parts[0]}/${parts[1]}`;
    } catch {
      return null;
    }
  } else {
    candidate = candidate.replace(/^github\.com\//i, '').replace(/^\/+|\/+$/g, '');
  }

  candidate = candidate.replace(/\.git$/i, '');
  const segments = candidate.split('/');
  if (segments.length !== 2) return null;

  const [owner, repo] = segments;
  if (
    !SAFE_REPO_SEGMENT.test(owner) ||
    !SAFE_REPO_SEGMENT.test(repo) ||
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..'
  ) {
    return null;
  }

  const slug = `${owner}/${repo}`;
  return {
    owner,
    repo,
    slug,
    repoUrl: `https://github.com/${slug}`,
    releasesPageUrl: `https://github.com/${slug}/releases/latest`,
    actionsWorkflowUrl: `https://github.com/${slug}/actions/workflows/release-desktop.yml`,
  };
}

/**
 * Validate that a release download URL belongs strictly to GitHub over HTTPS.
 */
export function isSafeGithubDownloadUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string' || rawUrl.length > 1000) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host === 'objects.githubusercontent.com' ||
      host === 'release-assets.githubusercontent.com'
    );
  } catch {
    return false;
  }
}

export function classifyReleaseAssets(rawAssets: unknown[]): GithubReleaseAssetItem[] {
  const results: GithubReleaseAssetItem[] = [];
  for (const item of rawAssets) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    const downloadUrl = obj.browser_download_url;
    const sizeBytes = typeof obj.size === 'number' && Number.isFinite(obj.size) ? obj.size : 0;

    if (!name || !isSafeGithubDownloadUrl(downloadUrl)) continue;
    // Skip electron-updater metadata / blockmap files from user download cards
    if (/\.(yml|yaml|blockmap|sha256|sig)$/i.test(name)) continue;

    const lower = name.toLowerCase();
    let platform: GithubReleaseAssetItem['platform'] = 'other';
    let label = name;

    if (lower.endsWith('.exe') || lower.endsWith('.msi')) {
      if (lower.includes('portable')) {
        platform = 'windows-portable';
        label = 'Windows 绿色便携版 (.exe)';
      } else {
        platform = 'windows-installer';
        label = 'Windows 安装程序 (.exe)';
      }
    } else if (lower.endsWith('.dmg') || (lower.endsWith('.zip') && lower.includes('mac'))) {
      platform = 'macos';
      label = lower.includes('arm64') ? 'macOS Apple Silicon (.dmg)' : 'macOS 客户端 (.dmg)';
    } else if (lower.endsWith('.appimage') || lower.endsWith('.deb') || lower.endsWith('.rpm')) {
      platform = 'linux';
      label = lower.endsWith('.appimage') ? 'Linux 桌面版 (.AppImage)' : `Linux 安装包 (${path.extname(name)})`;
    }

    results.push({
      name,
      downloadUrl,
      sizeBytes,
      platform,
      label,
    });
  }

  const order: Record<GithubReleaseAssetItem['platform'], number> = {
    'windows-installer': 0,
    'windows-portable': 1,
    macos: 2,
    linux: 3,
    other: 4,
  };
  return results.sort((a, b) => order[a.platform] - order[b.platform]).slice(0, 12);
}

/**
 * Strictly validate an HTTP(S) origin before embedding it into a generated desktop launcher file.
 * Blocks all shell metacharacters, credentials, whitespace, and non-HTTP(S) schemes.
 */
export function sanitizeLauncherOrigin(rawOrigin: string): string | null {
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed.length > 200) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    if (!/^[a-zA-Z0-9.-]+$/.test(parsed.hostname)) return null;
    if (parsed.port && !/^\d{1,5}$/.test(parsed.port)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export type DesktopLauncherPlatform = 'win' | 'mac' | 'linux';

export interface GeneratedDesktopLauncher {
  filename: string;
  contentType: string;
  content: string;
}

/**
 * Generate a safe, zero-dependency native standalone window launcher for Windows, macOS, or Linux.
 * Launches the app in Chrome/Edge `--app=` standalone window mode (no address bar / tabs).
 */
export function buildDesktopLauncherFile(
  platform: DesktopLauncherPlatform,
  safeOrigin: string,
): GeneratedDesktopLauncher {
  const validated = sanitizeLauncherOrigin(safeOrigin);
  if (!validated) {
    throw new Error('Invalid launcher origin');
  }

  if (platform === 'win') {
    const content = [
      '@echo off',
      'setlocal',
      `set "APP_URL=${validated}"`,
      'set "EDGE1=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
      'set "EDGE2=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
      'set "CHROME1=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
      'set "CHROME2=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
      'set "CHROME3=%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"',
      '',
      'if exist "%EDGE1%" (',
      '  start "" "%EDGE1%" --app="%APP_URL%" --new-window',
      '  exit /b 0',
      ')',
      'if exist "%EDGE2%" (',
      '  start "" "%EDGE2%" --app="%APP_URL%" --new-window',
      '  exit /b 0',
      ')',
      'if exist "%CHROME1%" (',
      '  start "" "%CHROME1%" --app="%APP_URL%" --new-window',
      '  exit /b 0',
      ')',
      'if exist "%CHROME2%" (',
      '  start "" "%CHROME2%" --app="%APP_URL%" --new-window',
      '  exit /b 0',
      ')',
      'if exist "%CHROME3%" (',
      '  start "" "%CHROME3%" --app="%APP_URL%" --new-window',
      '  exit /b 0',
      ')',
      'start "" "%APP_URL%"',
      'exit /b 0',
      '',
    ].join('\r\n');

    return {
      filename: 'Cyver-BMZY-Desktop-Windows.bat',
      contentType: 'application/octet-stream',
      content,
    };
  }

  if (platform === 'mac') {
    const content = [
      '#!/bin/bash',
      `APP_URL="${validated}"`,
      'if [ -d "/Applications/Google Chrome.app" ]; then',
      '  open -na "Google Chrome" --args --app="$APP_URL"',
      'elif [ -d "/Applications/Microsoft Edge.app" ]; then',
      '  open -na "Microsoft Edge" --args --app="$APP_URL"',
      'else',
      '  open "$APP_URL"',
      'fi',
      '',
    ].join('\n');

    return {
      filename: 'Cyver-BMZY-Desktop-macOS.command',
      contentType: 'application/octet-stream',
      content,
    };
  }

  const content = [
    '[Desktop Entry]',
    'Version=1.0',
    'Type=Application',
    'Name=Cyver-BMZY',
    'Comment=Modern Immersive LaTeX Studio',
    `Exec=sh -c 'if command -v google-chrome >/dev/null 2>&1; then google-chrome --app="${validated}"; elif command -v microsoft-edge >/dev/null 2>&1; then microsoft-edge --app="${validated}"; elif command -v chromium >/dev/null 2>&1; then chromium --app="${validated}"; else xdg-open "${validated}"; fi'`,
    'Terminal=false',
    'Categories=Office;Education;Science;',
    '',
  ].join('\n');

  return {
    filename: 'Cyver-BMZY.desktop',
    contentType: 'application/x-desktop; charset=utf-8',
    content,
  };
}

/**
 * Convert verbose electron-updater errors (which often include raw HTTP headers/cookies)
 * into concise, actionable Chinese feedback without leaking raw response headers.
 */
export function formatDesktopUpdateError(rawError: unknown): string {
  const raw = typeof rawError === 'string'
    ? rawError
    : rawError instanceof Error
      ? rawError.message
      : String(rawError ?? '');
  const text = raw.trim();
  if (!text) return '检查更新暂不可用，请稍后重试。';

  const lower = text.toLowerCase();
  if (
    lower.includes('404') ||
    lower.includes('latest.yml') ||
    lower.includes('actual status maybe not reported') ||
    lower.includes('cannot find latest')
  ) {
    return '无法获取更新清单（404）：请确认你的 GitHub 仓库已设为公开（Public），且 Releases 中已生成正式安装包。';
  }
  if (
    lower.includes('enotfound') ||
    lower.includes('etimedout') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('err_internet_disconnected') ||
    lower.includes('err_connection') ||
    lower.includes('network')
  ) {
    return '无法连接 GitHub 更新服务器，请检查网络连接或代理设置后重试。';
  }
  if (lower.includes('portable') || lower.includes('appimage') || lower.includes('not supported')) {
    return '当前便携版不支持原地自动升级，请使用安装版（Cyver-BMZY-Setup.exe）。';
  }

  // Strip raw HTTP header dumps if present and cap length
  const stripped = text.split(/Headers\s*:/i)[0].replace(/\s+/g, ' ').trim();
  const short = stripped.length > 100 ? `${stripped.slice(0, 100)}…` : stripped;
  return short ? `检查更新失败：${short}` : '检查更新暂不可用，请稍后重试。';
}


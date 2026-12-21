import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDesktopLauncherFile,
  classifyReleaseAssets,
  formatDesktopUpdateError,
  isSafeGithubDownloadUrl,
  parseGithubRepoSlug,
  sanitizeLauncherOrigin,
} from './desktopReleaseHelpers.ts';

test('parseGithubRepoSlug parses owner/repo and full GitHub URLs strictly', () => {
  const fromSlug = parseGithubRepoSlug('alice-lab/lumina-tex');
  assert.ok(fromSlug);
  assert.equal(fromSlug.slug, 'alice-lab/lumina-tex');
  assert.equal(
    fromSlug.actionsWorkflowUrl,
    'https://github.com/alice-lab/lumina-tex/actions/workflows/release-desktop.yml',
  );

  const fromUrl = parseGithubRepoSlug('https://github.com/alice-lab/lumina-tex.git');
  assert.ok(fromUrl);
  assert.equal(fromUrl.slug, 'alice-lab/lumina-tex');

  // Rejects SSRF, traversal, and non-GitHub hosts
  assert.equal(parseGithubRepoSlug('https://evil.example.com/a/b'), null);
  assert.equal(parseGithubRepoSlug('http://127.0.0.1:8080/a/b'), null);
  assert.equal(parseGithubRepoSlug('../etc/passwd'), null);
  assert.equal(parseGithubRepoSlug('alice/repo?foo=bar'), null);
  assert.equal(parseGithubRepoSlug('only-one-segment'), null);
});

test('classifyReleaseAssets sorts installers and drops updater yml/unsafe URLs', () => {
  const assets = classifyReleaseAssets([
    {
      name: 'latest.yml',
      browser_download_url: 'https://github.com/a/b/releases/download/v1.0.0/latest.yml',
      size: 400,
    },
    {
      name: 'LuminaTeX-1.0.0.AppImage',
      browser_download_url: 'https://github.com/a/b/releases/download/v1.0.0/LuminaTeX-1.0.0.AppImage',
      size: 95_000_000,
    },
    {
      name: 'LuminaTeX-Setup-1.0.0.exe',
      browser_download_url: 'https://github.com/a/b/releases/download/v1.0.0/LuminaTeX-Setup-1.0.0.exe',
      size: 88_000_000,
    },
    {
      name: 'LuminaTeX-1.0.0-arm64.dmg',
      browser_download_url: 'https://github.com/a/b/releases/download/v1.0.0/LuminaTeX-1.0.0-arm64.dmg',
      size: 102_000_000,
    },
    {
      name: 'malicious.exe',
      browser_download_url: 'https://evil.example.com/malicious.exe',
      size: 1000,
    },
  ]);

  assert.equal(assets.length, 3);
  assert.equal(assets[0].platform, 'windows-installer');
  assert.equal(assets[1].platform, 'macos');
  assert.equal(assets[2].platform, 'linux');
  assert.equal(isSafeGithubDownloadUrl('javascript:alert(1)'), false);
});

test('sanitizeLauncherOrigin and buildDesktopLauncherFile prevent injection and produce valid scripts', () => {
  assert.equal(
    sanitizeLauncherOrigin('https://ais-pre-example.run.app/foo?bar=1'),
    'https://ais-pre-example.run.app',
  );
  assert.equal(sanitizeLauncherOrigin('https://example.com" & calc.exe'), null);
  assert.equal(sanitizeLauncherOrigin('javascript:alert(1)'), null);
  assert.equal(sanitizeLauncherOrigin('file:///etc/passwd'), null);

  const win = buildDesktopLauncherFile('win', 'https://ais-pre-example.run.app');
  assert.equal(win.filename, 'Cyver-BMZY-Desktop-Windows.bat');
  assert.ok(win.content.includes('--app="%APP_URL%"'));
  assert.ok(win.content.includes('https://ais-pre-example.run.app'));

  const mac = buildDesktopLauncherFile('mac', 'https://ais-pre-example.run.app');
  assert.equal(mac.filename, 'Cyver-BMZY-Desktop-macOS.command');
  assert.ok(mac.content.includes('--app="$APP_URL"'));

  const linux = buildDesktopLauncherFile('linux', 'https://ais-pre-example.run.app');
  assert.equal(linux.filename, 'Cyver-BMZY.desktop');
  assert.ok(linux.content.includes('[Desktop Entry]'));
});

test('formatDesktopUpdateError converts verbose GitHub 404 header dumps into concise Chinese guidance', () => {
  const gh404 =
    'HttpError: 404 Not Found "For security reasons, actual status maybe not reported, but 404.\\n" Headers: { "server": "github.com", "set-cookie": ["logged_in=no"] }';
  const msg = formatDesktopUpdateError(gh404);
  assert.ok(msg.includes('404'));
  assert.ok(msg.includes('Public'));
  assert.equal(msg.includes('set-cookie'), false);
  assert.equal(msg.includes('Headers:'), false);

  assert.ok(formatDesktopUpdateError('Error: net::ERR_INTERNET_DISCONNECTED').includes('网络'));
  const generic = formatDesktopUpdateError('Something odd happened Headers: { "x-secret": "123" }');
  assert.equal(generic.includes('x-secret'), false);
  assert.ok(generic.includes('Something odd happened'));
});


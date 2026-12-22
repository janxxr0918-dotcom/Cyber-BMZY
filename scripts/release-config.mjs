import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const SAFE_REPO_SLUG = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SAFE_SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$/;

export function parseAndValidateRepoSlug(repoSlug) {
  const trimmed = String(repoSlug || '').trim();
  if (!SAFE_REPO_SLUG.test(trimmed)) {
    throw new Error(`Invalid GitHub repository slug: "${trimmed}"`);
  }
  const [owner, repo] = trimmed.split('/');
  if (owner === '.' || owner === '..' || repo === '.' || repo === '..') {
    throw new Error(`Unsafe GitHub repository slug: "${trimmed}"`);
  }
  return { owner, repo, slug: `${owner}/${repo}` };
}

export function validateSemver(version) {
  const trimmed = String(version || '').trim();
  if (!SAFE_SEMVER.test(trimmed)) {
    throw new Error(`Invalid SemVer version: "${trimmed}"`);
  }
  return trimmed;
}

/**
 * Build the direct GitHub Latest Release download URL used by electron-updater's
 * generic provider so updates never hit GitHub API rate limits or draft-tag 404s.
 */
export function buildLatestDownloadUrl(repoSlug) {
  const { slug } = parseAndValidateRepoSlug(repoSlug);
  return `https://github.com/${slug}/releases/latest/download`;
}

/**
 * Replace or append the top-level `publish:` block in electron-builder.yml so
 * electron-builder generates latest*.yml + resources/app-update.yml locally
 * without creating conflicting draft releases across parallel matrix runners.
 */
export function applyGenericPublishToBuilderYaml(yamlText, repoSlug) {
  const downloadUrl = buildLatestDownloadUrl(repoSlug);
  const publishBlock = [
    'publish:',
    '  provider: generic',
    `  url: ${downloadUrl}`,
    '  useMultipleRangeRequest: false',
    '',
  ].join('\n');

  const withoutOldPublish = String(yamlText || '').replace(
    /^publish:\r?\n(?:[ \t]+.*\r?\n?)*/m,
    '',
  );
  const normalized = withoutOldPublish.replace(/\s+$/, '');
  return `${normalized}\n${publishBlock}`;
}

/**
 * Compute an electron-updater-compatible latest.yml manifest for a Windows NSIS
 * installer as a verified fallback if electron-builder did not emit one.
 */
export function buildLatestYmlContent({ version, installerFileName, sha512Base64, sizeBytes, releaseDate }) {
  const safeVersion = validateSemver(version);
  const safeName = path.basename(String(installerFileName || '').trim());
  if (!safeName) {
    throw new Error('installerFileName is required');
  }
  const isoDate = releaseDate || new Date().toISOString();
  return [
    `version: ${safeVersion}`,
    'files:',
    `  - url: ${safeName}`,
    `    sha512: ${sha512Base64}`,
    `    size: ${sizeBytes}`,
    `path: ${safeName}`,
    `sha512: ${sha512Base64}`,
    `releaseDate: '${isoDate}'`,
    '',
  ].join('\n');
}

export function computeFileSha512AndSize(filePath) {
  const data = fs.readFileSync(filePath);
  const sha512Base64 = crypto.createHash('sha512').update(data).digest('base64');
  return { sha512Base64, sizeBytes: data.length };
}

/**
 * Inspect a release directory for a given OS and ensure both the installer binary
 * and its auto-updater metadata (`latest*.yml` + `app-update.yml`) are valid.
 */
export function verifyBuiltDesktopArtifacts({ releaseDir, runnerOs, version, repoSlug }) {
  const expectedUrl = buildLatestDownloadUrl(repoSlug);
  const osKey = String(runnerOs || '').toLowerCase();
  const entries = fs.existsSync(releaseDir) ? fs.readdirSync(releaseDir) : [];

  if (osKey.includes('win')) {
    const expectedInstaller = `Cyver-BMZY-Setup-${version}.exe`;
    const installerPath = path.join(releaseDir, expectedInstaller);
    if (!fs.existsSync(installerPath)) {
      throw new Error(
        `Missing Windows installer "${expectedInstaller}" in ${releaseDir}. Found: ${entries.join(', ')}`,
      );
    }

    const latestYmlPath = path.join(releaseDir, 'latest.yml');
    if (!fs.existsSync(latestYmlPath)) {
      const { sha512Base64, sizeBytes } = computeFileSha512AndSize(installerPath);
      const fallbackContent = buildLatestYmlContent({
        version,
        installerFileName: expectedInstaller,
        sha512Base64,
        sizeBytes,
      });
      fs.writeFileSync(latestYmlPath, fallbackContent, 'utf8');
    }

    const latestContent = fs.readFileSync(latestYmlPath, 'utf8');
    if (!latestContent.includes(`version: ${version}`) || !latestContent.includes(expectedInstaller)) {
      throw new Error(`Invalid latest.yml content in ${latestYmlPath}:\n${latestContent}`);
    }

    const appUpdatePath = path.join(releaseDir, 'win-unpacked', 'resources', 'app-update.yml');
    if (!fs.existsSync(appUpdatePath)) {
      throw new Error(`Missing embedded app-update.yml at ${appUpdatePath}`);
    }
    const appUpdateContent = fs.readFileSync(appUpdatePath, 'utf8');
    if (!appUpdateContent.includes(expectedUrl)) {
      throw new Error(
        `Embedded app-update.yml does not point to ${expectedUrl}. Actual:\n${appUpdateContent}`,
      );
    }

    const appDir = path.join(releaseDir, 'win-unpacked', 'resources', 'app');
    if (fs.existsSync(appDir)) {
      for (const requiredMod of ['express', 'electron-updater']) {
        const modPath = path.join(appDir, 'node_modules', requiredMod);
        if (!fs.existsSync(modPath)) {
          throw new Error(`Missing bundled runtime dependency "${requiredMod}" at ${modPath}`);
        }
      }
    }

    return {
      os: 'windows',
      installer: expectedInstaller,
      metadataFile: 'latest.yml',
      appUpdateUrl: expectedUrl,
    };
  }

  if (osKey.includes('mac') || osKey.includes('darwin')) {
    const dmgFiles = entries.filter((f) => f.endsWith('.dmg'));
    if (dmgFiles.length === 0) {
      throw new Error(`Missing macOS .dmg installer in ${releaseDir}. Found: ${entries.join(', ')}`);
    }
    return {
      os: 'macos',
      installer: dmgFiles[0],
      metadataFile: entries.includes('latest-mac.yml') ? 'latest-mac.yml' : null,
      appUpdateUrl: expectedUrl,
    };
  }

  const appImages = entries.filter((f) => f.endsWith('.AppImage'));
  if (appImages.length === 0) {
    throw new Error(`Missing Linux .AppImage in ${releaseDir}. Found: ${entries.join(', ')}`);
  }
  return {
    os: 'linux',
    installer: appImages[0],
    metadataFile: entries.includes('latest-linux.yml') ? 'latest-linux.yml' : null,
    appUpdateUrl: expectedUrl,
  };
}

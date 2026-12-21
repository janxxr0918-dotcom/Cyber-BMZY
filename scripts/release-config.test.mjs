import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyGenericPublishToBuilderYaml,
  buildLatestDownloadUrl,
  buildLatestYmlContent,
  parseAndValidateRepoSlug,
  validateSemver,
  verifyBuiltDesktopArtifacts,
} from './release-config.mjs';

test('parseAndValidateRepoSlug & buildLatestDownloadUrl produce exact GitHub latest download feed', () => {
  const parsed = parseAndValidateRepoSlug('alice-dev/Cyver-BMZY');
  assert.equal(parsed.owner, 'alice-dev');
  assert.equal(parsed.repo, 'Cyver-BMZY');
  assert.equal(
    buildLatestDownloadUrl('alice-dev/Cyver-BMZY'),
    'https://github.com/alice-dev/Cyver-BMZY/releases/latest/download',
  );
  assert.throws(() => parseAndValidateRepoSlug('not-a-valid-slug'));
  assert.throws(() => parseAndValidateRepoSlug('../evil/repo'));
  assert.throws(() => validateSemver('1.0'));
  assert.equal(validateSemver('1.0.42'), '1.0.42');
});

test('applyGenericPublishToBuilderYaml replaces draft github publish with generic latest release feed', () => {
  const input = [
    'appId: com.cyverbmzy.studio',
    'productName: Cyver-BMZY',
    'publish:',
    '  provider: github',
    '  releaseType: draft',
    '',
  ].join('\n');

  const out = applyGenericPublishToBuilderYaml(input, 'alice/cyver-bmzy');
  assert.equal(out.includes('releaseType: draft'), false);
  assert.ok(out.includes('provider: generic'));
  assert.ok(out.includes('url: https://github.com/alice/cyver-bmzy/releases/latest/download'));
});

test('verifyBuiltDesktopArtifacts validates Windows installer, generates latest.yml fallback if missing, and verifies app-update.yml', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cyver-release-test-'));
  try {
    const installerName = 'Cyver-BMZY-Setup-1.0.9.exe';
    fs.writeFileSync(path.join(tmpDir, installerName), Buffer.from('mock-exe-payload'));
    const resourcesDir = path.join(tmpDir, 'win-unpacked', 'resources');
    fs.mkdirSync(resourcesDir, { recursive: true });
    fs.writeFileSync(
      path.join(resourcesDir, 'app-update.yml'),
      'provider: generic\nurl: https://github.com/alice/cyver-bmzy/releases/latest/download\n',
      'utf8',
    );

    const summary = verifyBuiltDesktopArtifacts({
      releaseDir: tmpDir,
      runnerOs: 'Windows',
      version: '1.0.9',
      repoSlug: 'alice/cyver-bmzy',
    });

    assert.equal(summary.installer, installerName);
    assert.equal(summary.metadataFile, 'latest.yml');

    const latestYml = fs.readFileSync(path.join(tmpDir, 'latest.yml'), 'utf8');
    assert.ok(latestYml.includes('version: 1.0.9'));
    assert.ok(latestYml.includes(`path: ${installerName}`));
    assert.ok(latestYml.includes('sha512: '));

    const manualYml = buildLatestYmlContent({
      version: '1.0.9',
      installerFileName: installerName,
      sha512Base64: 'abc123==',
      sizeBytes: 16,
      releaseDate: '2026-12-20T00:00:00.000Z',
    });
    assert.ok(manualYml.includes('size: 16'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

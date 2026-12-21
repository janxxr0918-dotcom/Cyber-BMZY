import fs from 'fs';
import path from 'path';
import {
  applyGenericPublishToBuilderYaml,
  parseAndValidateRepoSlug,
  validateSemver,
  verifyBuiltDesktopArtifacts,
} from './release-config.mjs';

function getArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return '';
  return process.argv[idx + 1];
}

const mode = getArg('--mode') || 'prepare';
const version = validateSemver(getArg('--version') || process.env.RELEASE_VERSION);
const repoSlug = getArg('--repo') || process.env.GITHUB_REPOSITORY;
const { slug } = parseAndValidateRepoSlug(repoSlug);

const rootDir = process.cwd();

if (mode === 'prepare') {
  const pkgPath = path.join(rootDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  pkg.version = version;
  pkg.repository = {
    type: 'git',
    url: `https://github.com/${slug}.git`,
  };
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

  const builderPath = path.join(rootDir, 'electron-builder.yml');
  const currentYaml = fs.readFileSync(builderPath, 'utf8');
  const nextYaml = applyGenericPublishToBuilderYaml(currentYaml, slug);
  fs.writeFileSync(builderPath, nextYaml, 'utf8');

  console.log(`[Release] Prepared v${version} for https://github.com/${slug}/releases/latest/download`);
} else if (mode === 'verify') {
  const runnerOs = getArg('--os') || process.env.RUNNER_OS || process.platform;
  const releaseDir = path.join(rootDir, 'release');
  const summary = verifyBuiltDesktopArtifacts({
    releaseDir,
    runnerOs,
    version,
    repoSlug: slug,
  });
  console.log('[Release] Verified desktop build outputs:', JSON.stringify(summary));
} else {
  throw new Error(`Unknown mode "${mode}". Use --mode prepare or --mode verify.`);
}

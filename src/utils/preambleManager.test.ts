import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRemotePairingUrl,
  detectLoadedPackages,
  generatePairingCode,
  injectPackageIntoPreamble,
  injectPackagesIntoPreamble,
  sanitizePairingCode,
  validateRemoteCommand,
} from './preambleManager.ts';

describe('preambleManager — package detection & auto-injection', () => {
  it('detects comma-separated packages, optional brackets, and ignores comments', () => {
    const src = [
      '\\documentclass[UTF8]{ctexart}',
      '\\usepackage{amsmath, amssymb}',
      '\\usepackage[ruled,vlined]{algorithm2e}',
      '% \\usepackage{physics}',
      '\\begin{document}',
      'Hello \\usepackage{fakeinbody}',
      '\\end{document}',
    ].join('\n');

    const loaded = detectLoadedPackages(src);
    assert.equal(loaded.has('amsmath'), true);
    assert.equal(loaded.has('amssymb'), true);
    assert.equal(loaded.has('algorithm2e'), true);
    assert.equal(loaded.has('physics'), false);
    assert.equal(loaded.has('fakeinbody'), false);
  });

  it('recognizes that mathtools automatically provides amsmath', () => {
    const src = '\\documentclass{article}\n\\usepackage{mathtools}\n\\begin{document}\n\\end{document}';
    const loaded = detectLoadedPackages(src);
    assert.equal(loaded.has('mathtools'), true);
    assert.equal(loaded.has('amsmath'), true);
  });

  it('injects a missing package right after the last \\usepackage idempotently', () => {
    const src = [
      '\\documentclass{article}',
      '\\usepackage{amsmath}',
      '',
      '\\begin{document}',
      'Body',
      '\\end{document}',
    ].join('\n');

    const first = injectPackageIntoPreamble(src, 'bm');
    assert.equal(first.injected, true);
    assert.equal(first.line, 3);
    assert.ok(first.updatedSource.includes('\\usepackage{bm}'));
    assert.ok(first.updatedSource.indexOf('\\usepackage{bm}') < first.updatedSource.indexOf('\\begin{document}'));

    const second = injectPackageIntoPreamble(first.updatedSource, 'bm');
    assert.equal(second.injected, false);
    assert.equal(second.updatedSource, first.updatedSource);
  });

  it('injects multiple packages with options and rejects invalid package names', () => {
    const src = '\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}';
    const res = injectPackagesIntoPreamble(src, ['bm', 'siunitx', 'bad;pkg', 'bm']);
    assert.deepEqual(res.injectedPackages, ['bm', 'siunitx']);
    assert.ok(res.updatedSource.includes('\\usepackage{bm}'));
    assert.ok(res.updatedSource.includes('\\usepackage{siunitx}'));
    assert.equal(res.updatedSource.includes('bad;pkg'), false);

    const optRes = injectPackageIntoPreamble(res.updatedSource, 'algorithm2e', 'ruled,vlined');
    assert.equal(optRes.injected, true);
    assert.ok(optRes.updatedSource.includes('\\usepackage[ruled,vlined]{algorithm2e}'));
  });
});

describe('preambleManager — remote pairing & command validation', () => {
  it('sanitizes and builds pairing URLs safely', () => {
    assert.equal(sanitizePairingCode(' ab-92!x '), 'AB92X');
    assert.equal(buildRemotePairingUrl('https://example.com/', 'k7m2p9'), 'https://example.com/?remote=K7M2P9');
    const generated = generatePairingCode();
    assert.match(generated, /^[A-Z0-9]{6}$/);
  });

  it('validates allowed remote commands and rejects malicious/invalid payloads', () => {
    assert.deepEqual(validateRemoteCommand({ command: 'compile', label: '编译' }), {
      command: 'compile',
      label: '编译',
    });
    assert.deepEqual(validateRemoteCommand({ command: 'set_paper', paperStyle: 'night' }), {
      command: 'set_paper',
      paperStyle: 'night',
    });
    assert.equal(validateRemoteCommand({ command: 'set_paper', paperStyle: 'invalid' }), null);
    assert.equal(validateRemoteCommand({ command: 'exec_shell' }), null);

    const insertOk = validateRemoteCommand({
      command: 'insert_latex',
      latex: '\\bm{x}',
      requiredPackages: ['bm', '../etc/passwd'],
    });
    assert.deepEqual(insertOk, {
      command: 'insert_latex',
      latex: '\\bm{x}',
      requiredPackages: ['bm'],
    });

    assert.equal(validateRemoteCommand({ command: 'insert_latex', latex: '' }), null);
    assert.equal(validateRemoteCommand({ command: 'jump_section', line: -5 }), null);
  });
});

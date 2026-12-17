import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  convertSpeechToLatex,
  convertSpeechToProseLatex,
  parseVoiceWorkspaceCommand,
} from './speechLatexEngine.ts';

describe('speechLatexEngine — real-time spoken math to LaTeX', () => {
  it('converts Chinese partial derivative & Laplacian equations accurately', () => {
    const res = convertSpeechToLatex('u 对 t 的偏导 等于 c 的平方 拉普拉斯 u');
    assert.equal(res.latex, '\\frac{\\partial u}{\\partial t} = c^2 \\nabla^2 u');
    assert.equal(res.displayMode, true);
    assert.ok(res.requiredPackages.includes('amsmath'));
  });

  it('converts spoken definite Gaussian integral with negative squared exponent', () => {
    const res = convertSpeechToLatex('从 0 到 无穷 对 e 的负 x 平方 积分');
    assert.equal(res.latex, '\\int_{0}^{\\infty} e^{-x^2}\\,\\mathrm{d}x');
    assert.equal(res.displayMode, true);
  });

  it('converts summation, Greek letters, subscripts, and bold vectors with bm auto-detection', () => {
    const res = convertSpeechToLatex('求和 i 从 1 到 n 阿尔法 下标 i 乘以 粗体 x');
    assert.equal(res.latex, '\\sum_{i=1}^{n} \\alpha_i \\times \\bm{x}');
    assert.ok(res.requiredPackages.includes('bm'));
  });

  it('converts spoken matrices and fractions', () => {
    const m2 = convertSpeechToLatex('二乘二矩阵');
    assert.ok(m2.latex.includes('\\begin{bmatrix}'));
    assert.equal(m2.displayMode, true);

    const frac = convertSpeechToLatex('二 分之 根号 三');
    assert.ok(frac.latex.includes('\\sqrt{三}') || frac.latex.includes('\\frac'));

    const simpleFrac = convertSpeechToLatex('2 分之 1 加 x 的立方');
    assert.equal(simpleFrac.latex, '\\frac{1}{2} + x^3');
  });

  it('converts logic quantifiers and real number fields with amssymb detection', () => {
    const res = convertSpeechToLatex('对于任意 艾普西龙 大于 0 存在 x 属于 实数域');
    assert.equal(res.latex, '\\forall \\varepsilon > 0 \\exists x \\in \\mathbb{R}');
    assert.ok(res.requiredPackages.includes('amssymb'));
  });
});

describe('speechLatexEngine — academic prose dictation & workspace voice commands', () => {
  it('formats spoken section headings, inline bold, and inline math in prose mode', () => {
    assert.equal(convertSpeechToProseLatex('新建章节 实验结果与分析。'), '\n\\section{实验结果与分析}\n');
    assert.equal(convertSpeechToProseLatex('新建子章节 消融实验'), '\n\\subsection{消融实验}\n');
    const prose = convertSpeechToProseLatex('其中 公式 阿尔法 大于等于 0 结束 表示加粗 收敛系数');
    assert.ok(prose.includes('$\\alpha \\ge 0$'));
    assert.ok(prose.includes('\\textbf{收敛系数}'));
  });

  it('parses hands-free workspace voice commands', () => {
    assert.deepEqual(parseVoiceWorkspaceCommand('重新编译'), { type: 'compile', label: '重新编译' });
    assert.deepEqual(parseVoiceWorkspaceCommand('导出 PDF'), { type: 'export_pdf', label: '导出 PDF' });
    assert.deepEqual(parseVoiceWorkspaceCommand('跳转到第 25 行'), {
      type: 'jump_line',
      line: 25,
      label: '跳转至第 25 行',
    });
    assert.deepEqual(parseVoiceWorkspaceCommand('插入引用 2'), {
      type: 'insert_citation',
      citationNum: 2,
      label: '插入参考文献 [2]',
    });
    assert.deepEqual(parseVoiceWorkspaceCommand('切换为夜读纸张'), {
      type: 'set_paper',
      paperStyle: 'night',
      label: '切换为夜读纸张',
    });
    assert.equal(parseVoiceWorkspaceCommand('今天天气不错'), null);
  });
});

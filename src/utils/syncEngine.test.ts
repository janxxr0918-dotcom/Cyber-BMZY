import test from 'node:test';
import assert from 'node:assert/strict';
import { compileLatex } from './latexEngine';
import {
  computeViewportAnchorRestore,
  extractActiveMathAtCursor,
  findActiveSectionForLine,
  interpolateEditorLineForPreviewScroll,
  interpolatePreviewScrollForLine,
  resolveClickedSourceLine,
} from './syncEngine';

test('compileLatex emits granular data-source-line on paragraphs, equations, lists, and bibitems without leaking markers', () => {
  const source = [
    '\\documentclass[UTF8]{ctexart}',
    '\\title{测试论文}',
    '\\begin{document}',
    '\\maketitle',
    '\\section{引言}',
    '第一段正文内容引用了\\cite{k1}与公式\\eqref{eq:one}。',
    '',
    '\\begin{equation}',
    '  \\label{eq:one}',
    '  E = mc^2',
    '\\end{equation}',
    '',
    '\\begin{itemize}',
    '  \\item 要点甲',
    '  \\item 要点乙',
    '\\end{itemize}',
    '',
    '\\begin{thebibliography}{9}',
    '\\bibitem{k1} A. Author, Test Paper, 2025.',
    '\\end{thebibliography}',
    '\\end{document}',
  ].join('\n');

  const result = compileLatex(source);
  assert.ok(!result.html.includes('@@SL:'), 'must not leak internal line markers');
  assert.ok(result.html.includes('data-source-line="5"'), 'section heading carries line 5');
  assert.ok(result.html.includes('data-source-line="6"'), 'paragraph carries line 6');
  assert.ok(result.html.includes('data-source-line="8"'), 'equation carries line 8');
  assert.ok(result.html.includes('data-source-line="14"'), 'first list item carries line 14');
  assert.ok(result.html.includes('data-source-line="15"'), 'second list item carries line 15');
  assert.ok(result.html.includes('data-bib-key="k1"'), 'bibitem carries data-bib-key');
  assert.ok(result.html.includes('data-cite-key="k1"'), 'inline cite chip carries data-cite-key');
  assert.ok(result.html.includes('data-ref-key="eq:one"'), 'eqref carries data-ref-key');
  assert.equal(result.labelPreviews['eq:one']?.num, '1');
  assert.equal(result.bibPreviews['k1']?.num, 1);
  assert.equal(result.bibPreviews['k1']?.line, 19);
});

test('interpolatePreviewScrollForLine and interpolateEditorLineForPreviewScroll are consistent inverses', () => {
  const anchors = [
    { line: 10, top: 100 },
    { line: 30, top: 500 },
    { line: 60, top: 900 },
  ];

  // Exact midpoint between line 10 (top 100) and line 30 (top 500) -> line 20 = top 300
  assert.equal(interpolatePreviewScrollForLine(20, anchors, 1200, 100), 300);
  // Inverse: scrollTop 300 -> line 20
  assert.equal(interpolateEditorLineForPreviewScroll(300, anchors, 1200, 100), 20);

  // Boundary: top of document and bottom of document
  assert.equal(interpolatePreviewScrollForLine(1, anchors, 1200, 100), 0);
  assert.equal(interpolatePreviewScrollForLine(100, anchors, 1200, 100), 1200);
  assert.equal(interpolateEditorLineForPreviewScroll(0, anchors, 1200, 100), 1);
  assert.equal(interpolateEditorLineForPreviewScroll(1200, anchors, 1200, 100), 100);
});

test('resolveClickedSourceLine pinpoints exact line and character column inside multi-line paragraph', () => {
  const lines = [
    '\\section{方法}',
    '本文提出自适应傅里叶神经算子框架，',
    '并在高频湍流偏微分方程上实现了显著加速。',
    '实验结果验证了该方法的鲁棒性。',
  ];

  const hit = resolveClickedSourceLine(lines, 2, 4, '高频湍流偏微分方程', 0.1);
  assert.equal(hit.line, 3);
  assert.ok(typeof hit.colStart === 'number' && hit.colStart >= 0);
  assert.equal(lines[2].slice(hit.colStart, hit.colEnd), '高频湍流偏微分方程');

  // Fallback to vertical click ratio when clicked text is non-literal (e.g. KaTeX glyph)
  const fallback = resolveClickedSourceLine(lines, 2, 4, '', 0.95);
  assert.equal(fallback.line, 4);
});

test('computeViewportAnchorRestore keeps user glued to viewed anchor even when earlier content expands', () => {
  const saved = {
    line: 45,
    offsetFromAnchorTop: 24,
    scrollTop: 624,
    scrollRatio: 0.5,
    savedAtMs: Date.now(),
  };

  // Suppose earlier paragraph grew by +180px after editing & recompiling
  const newAnchors = [
    { line: 10, top: 120 },
    { line: 45, top: 780 },
    { line: 80, top: 1400 },
  ];

  const restored = computeViewportAnchorRestore(saved, newAnchors, 1600);
  assert.equal(restored, 804); // 780 + 24
});

test('extractActiveMathAtCursor detects inline, display, and equation environments around caret', () => {
  const source = [
    '普通中文段落 $a^2 + b^2 = c^2$ 后接正文。',
    '\\begin{equation}',
    '  \\int_0^1 x^2\\,dx = \\frac{1}{3}',
    '\\end{equation}',
  ].join('\n');

  // Inside ordinary text -> null
  assert.equal(extractActiveMathAtCursor(source, 2), null);

  // Inside inline math $a^2 + b^2 = c^2$
  const inlineIdx = source.indexOf('b^2');
  const inlineMath = extractActiveMathAtCursor(source, inlineIdx);
  assert.ok(inlineMath);
  assert.equal(inlineMath.displayMode, false);
  assert.equal(inlineMath.tex, 'a^2 + b^2 = c^2');

  // Inside equation environment
  const eqIdx = source.indexOf('\\frac{1}{3}');
  const eqMath = extractActiveMathAtCursor(source, eqIdx);
  assert.ok(eqMath);
  assert.equal(eqMath.displayMode, true);
  assert.equal(eqMath.envName, 'equation');
  assert.equal(eqMath.startLine, 2);
});

test('findActiveSectionForLine returns the active section heading for breadcrumb display', () => {
  const outline = [
    { id: 's1', level: 1 as const, title: '引言', numberLabel: '一、', line: 12 },
    { id: 's2', level: 2 as const, title: '研究背景', numberLabel: '1.1', line: 24 },
    { id: 's3', level: 1 as const, title: '实验分析', numberLabel: '二、', line: 58 },
  ];

  assert.equal(findActiveSectionForLine(outline, 5), null);
  assert.equal(findActiveSectionForLine(outline, 18)?.title, '引言');
  assert.equal(findActiveSectionForLine(outline, 40)?.title, '研究背景');
  assert.equal(findActiveSectionForLine(outline, 75)?.title, '实验分析');
});

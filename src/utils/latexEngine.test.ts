import test from 'node:test';
import assert from 'node:assert/strict';
import { compileLatex, lintLatex, extractOutline, parseBibtexEntries } from './latexEngine';
import { buildProjectFileMap, createSampleMultiFileWorkspace } from './localWorkspace';

test('compiles Chinese CTeX article with inline and display math via KaTeX', () => {
  const src = `\\documentclass{ctexart}
\\title{量子傅里叶变换研究}
\\author{林知行}
\\begin{document}
\\maketitle
\\section{核心公式}
考虑高斯积分 $E = mc^2$ 与经典积分：
\\begin{equation}
\\label{eq:gauss}
\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}
\\end{equation}
由公式 \\eqref{eq:gauss} 可知结论成立。
\\end{document}`;

  const result = compileLatex(src);
  assert.equal(result.isCjk, true);
  assert.equal(result.documentClass, 'ctexart');
  assert.equal(result.engineUsed, 'xelatex');
  assert.equal(result.metadata.title, '量子傅里叶变换研究');
  assert.equal(result.stats.equationCount, 1);
  assert.equal(result.diagnostics.length, 0);
  assert.match(result.html, /katex/);
  assert.match(result.html, /一、/);
  assert.match(result.html, /\(1\)/);
  assert.ok(result.compileLog.length >= 2);
});

test('compiles booktabs table, theorem, proof, and bibliography citations', () => {
  const src = `\\documentclass{article}
\\begin{document}
\\begin{theorem}[Convergence]
The sequence converges \\cite{knuth1984}.
\\end{theorem}
\\begin{proof}
Trivial by induction.
\\end{proof}
\\begin{table}
\\caption{Benchmark Results}
\\begin{tabular}{lcr}
\\toprule
Method & Accuracy & Latency \\\\
\\midrule
Baseline & 91.2\\% & 14ms \\\\
Ours & 97.8\\% & 6ms \\\\
\\bottomrule
\\end{tabular}
\\end{table}
\\begin{thebibliography}{9}
\\bibitem{knuth1984} Donald E. Knuth, The TeXbook, 1984.
\\end{thebibliography}
\\end{document}`;

  const result = compileLatex(src);
  assert.equal(result.diagnostics.length, 0);
  assert.match(result.html, /latex-booktabs/);
  assert.match(result.html, /Theorem 1/);
  assert.match(result.html, /\[1\]/);
  assert.match(result.html, /Donald E\. Knuth/);
});

test('compiles Beamer presentation slides and extracts frame outline', () => {
  const src = `\\documentclass{beamer}
\\title{AI 科研排版汇报}
\\author{张明远}
\\begin{document}
\\begin{frame}
\\titlepage
\\end{frame}
\\begin{frame}{研究动机}
\\begin{itemize}
\\item 实时渲染数学公式
\\item 原生支持中文排版
\\end{itemize}
\\end{frame}
\\end{document}`;

  const result = compileLatex(src);
  assert.equal(result.isBeamer, true);
  assert.match(result.html, /latex-slide-title/);
  assert.match(result.html, /研究动机/);
  const outline = extractOutline(src);
  assert.equal(outline.length, 2);
  assert.equal(outline[1].title, '研究动机');
});

test('static linter catches unmatched braces, unclosed environments, unclosed math, and full-width backslash', () => {
  const broken = `\\documentclass{ctexart}
\\begin{document}
\\begin{equation}
x = \\frac{1}{2
\\end{align}
这里有一个未闭合公式 $a + b
以及全角命令 ＼alpha
\\end{document}`;

  const issues = lintLatex(broken);
  assert.ok(issues.length >= 4, `Expected at least 4 diagnostics, got ${issues.length}`);
  assert.ok(issues.some((d) => d.category === 'syntax' && d.title.includes('环境不匹配')));
  assert.ok(issues.some((d) => d.category === 'syntax' && d.title.includes('花括号')));
  assert.ok(issues.some((d) => d.category === 'math' && d.title.includes('未闭合')));
  assert.ok(issues.some((d) => d.category === 'cjk' && d.suggestedFix === '\\alpha'));
});

test('escapes raw HTML tags to prevent XSS injection', () => {
  const malicious = `\\documentclass{article}
\\begin{document}
Hello <script>alert("xss")</script> world!
\\end{document}`;

  const result = compileLatex(malicious);
  assert.doesNotMatch(result.html, /<script>/);
  assert.match(result.html, /&lt;script&gt;/);
});

test('multi-compiler diagnostics warn when using pdfLaTeX on CTeX Chinese documents but succeed on XeLaTeX/LuaLaTeX', () => {
  const ctexSrc = `\\documentclass[UTF8]{ctexart}
\\begin{document}
\\section{引言}
中文公式测试 $a^2 + b^2 = c^2$。
\\end{document}`;

  const pdfResult = compileLatex(ctexSrc, { config: { engine: 'pdflatex' } });
  assert.ok(
    pdfResult.diagnostics.some((d) => d.category === 'compiler' && d.title.includes('pdfLaTeX')),
    'Expected pdfLaTeX warning for ctexart',
  );

  const xeResult = compileLatex(ctexSrc, { config: { engine: 'xelatex' } });
  assert.equal(xeResult.diagnostics.length, 0);

  const luaResult = compileLatex(ctexSrc, { config: { engine: 'lualatex' } });
  assert.equal(luaResult.diagnostics.length, 0);
});

test('expands multi-file \\input chapters and parses external BibTeX .bib citations', () => {
  const sample = createSampleMultiFileWorkspace();
  const projectFiles = buildProjectFileMap(sample.files);
  const mainEntry = sample.files.find((f) => f.path === sample.mainFilePath)!;

  const result = compileLatex(mainEntry.content!, {
    projectFiles,
    mainFileName: sample.mainFilePath,
    config: { engine: 'xelatex', bibEngine: 'bibtex', compileMode: 'normal' },
  });

  assert.equal(result.diagnostics.length, 0);
  assert.ok(result.resolvedFiles.includes('chapters/intro.tex'));
  assert.ok(result.resolvedFiles.includes('chapters/method.tex'));
  assert.ok(result.resolvedFiles.includes('refs.bib'));
  assert.equal(result.resolvedBibCount, 2);
  assert.match(result.html, /研究背景与动机/);
  assert.match(result.html, /多尺度谱卷积算子/);
  assert.match(result.html, /Attention Is All You Need/);
  assert.match(result.html, /Fourier Neural Operator/);
  assert.match(result.html, /\[1\]/);
  assert.match(result.html, /\[2\]/);
});

test('Fast Draft mode renders lightweight placeholder frames instead of full local images', () => {
  const src = `\\documentclass{article}
\\begin{document}
\\begin{figure}
\\includegraphics{fig/arch.png}
\\caption{Architecture}
\\end{figure}
\\end{document}`;

  const projectFiles = {
    'fig/arch.png': { kind: 'image' as const, objectUrl: 'blob:http://localhost/demo-arch' },
  };

  const normalRes = compileLatex(src, { projectFiles, config: { compileMode: 'normal' } });
  assert.match(normalRes.html, /<img src="blob:http:\/\/localhost\/demo-arch"/);

  const draftRes = compileLatex(src, { projectFiles, config: { compileMode: 'draft' } });
  assert.doesNotMatch(draftRes.html, /<img /);
  assert.match(draftRes.html, /草稿占位/);
});

test('parseBibtexEntries extracts multiple structured entries accurately', () => {
  const bib = `@article{einstein1905,
  author = {Albert Einstein},
  title = {On the Electrodynamics of Moving Bodies},
  journal = {Annalen der Physik},
  year = {1905}
}`;
  const entries = parseBibtexEntries(bib);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].key, 'einstein1905');
  assert.equal(entries[0].author, 'Albert Einstein');
  assert.equal(entries[0].year, '1905');
});

test('injectMathWrapOpportunities inserts \\allowbreak at top-level commas while preserving subscripts and matrices', async () => {
  const { injectMathWrapOpportunities } = await import('./latexEngine');
  const vec = 'd_{k,n}(t)\\sigma_1(0, d_{k,n}(t)), h^2\\sigma_2(0, h), \\dot{x}(t)';
  const wrapped = injectMathWrapOpportunities(vec);
  assert.ok(wrapped.includes('d_{k,n}'), 'Subscript comma inside _{k,n} must stay intact');
  assert.ok(wrapped.includes(',\\allowbreak '), 'Top-level commas must allow line wrapping');

  const mat = '\\begin{bmatrix} a, b & c \\\\ d & e \\end{bmatrix}';
  assert.equal(injectMathWrapOpportunities(mat), mat);
});

test('align environment renders per-row right-aligned equation numbers, nested bmatrix, and respects \\notag', () => {
  const src = `\\documentclass[twocolumn]{IEEEtran}
\\begin{document}
\\begin{align}
  \\dot{\\eta}_f N_{2,p} + \\sum_{v=1, v \\neq f}^{r} \\bar{\\alpha}_v (Q_{p,v} + N_{2,p}) - T_p &\\le 0 \\label{eq:a} \\\\
  \\Psi_{p,ii} &= \\begin{bmatrix} A & B \\\\ * & -S_p \\end{bmatrix} \\notag \\\\
  \\Psi_{p,ij} + \\Psi_{p,ji} &< 0 \\label{eq:b}
\\end{align}
See \\eqref{eq:a} and \\eqref{eq:b}.
\\end{document}`;

  const res = compileLatex(src);
  assert.equal(res.isTwoColumn, true);
  assert.equal(res.stats.equationCount, 2);
  assert.match(res.html, /\(1\)/);
  assert.match(res.html, /\(2\)/);
  assert.match(res.html, /latex-display-math-group/);
  assert.doesNotMatch(res.html, /latex-math-error/);
});

test('compiles IEEEtran array {@{}l@{\\;}l@{}}, \\begingroup/\\endgroup, \\begin{thm}/\\newtheorem, and English Proof cleanly with 0 diagnostics', () => {
  const src = `\\documentclass[twocolumn]{IEEEtran}
\\newtheorem{thm}{Theorem}
\\newtheorem{rem}{Remark}
\\DeclareMathOperator{\\Sym}{Sym}
\\newcommand{\\norm}[1]{\\left\\|#1\\right\\|}
\\begin{document}
\\begin{thm}[Exponential Stability]
Let the feedback gain $K_d(t)$ satisfy the piecewise bound and multi-line inline condition
$P_1 > 0,
P_2 > 0$.
\\begingroup
\\begin{equation}
\\label{eq:kd}
K_d(t)=\\left\\{ \\begin{array}{@{}l@{\\;}l@{}}
K_{d\\max}, & K_d(t)\\ge K_{d\\max},\\\\[3pt]
e^{-(\\tau_1L_1)^{\\tau_2}(\\tau_3R_c)^{\\tau_4}}P_{(L_1,R_c)}, & K_d(t)<K_{d\\max},
\\end{array}\\right.
\\end{equation}
\\endgroup
Then $\\norm{x(t)}$ converges with $\\Sym\\{P\\} < 0$.
\\end{thm}
\\begin{pf}
Follows directly from \\eqref{eq:kd}.
\\end{pf}
\\begin{rem}
The gain is bounded.
\\end{rem}
\\end{document}`;

  const res = compileLatex(src);
  assert.equal(res.diagnostics.length, 0, `Unexpected diagnostics: ${JSON.stringify(res.diagnostics)}`);
  assert.equal(res.isCjk, false);
  assert.doesNotMatch(res.html, /latex-math-error/);
  assert.doesNotMatch(res.html, /katex-error/);
  assert.doesNotMatch(res.html, /\\begingroup|\\endgroup|\\end\{thm\}/);
  assert.match(res.html, /Theorem 1 \(Exponential Stability\)/);
  assert.match(res.html, /Remark 1/);
  assert.match(res.html, /Proof\./);
  assert.doesNotMatch(res.html, /证明\./);
  assert.match(res.html, /\(1\)/);
});

test('supports advanced array *{n}{spec}, alignat, numcases, \\resizebox, \\mathbbm, and \\bm without lint or compile errors', () => {
  const src = `\\documentclass{article}
\\usepackage{amsmath,amssymb}
\\begin{document}
\\begin{equation}
\\resizebox{\\linewidth}{!}{$A = \\begin{array}{*{3}{c}|p{2cm}} 1 & 2 & 3 & x \\end{array}$}
\\end{equation}
\\begin{alignat}{2}
  \\bm{x} &= \\mathbbm{1}_n & \\qquad \\diag(a, b) &= \\He(M)
\\end{alignat}
\\begin{numcases}{f(x)=}
  x^2, & x \\ge 0 \\\\
  -x^2, & x < 0
\\end{numcases}
\\end{document}`;

  const res = compileLatex(src);
  assert.equal(res.diagnostics.length, 0, `Unexpected diagnostics: ${JSON.stringify(res.diagnostics)}`);
  assert.doesNotMatch(res.html, /latex-math-error/);
  assert.doesNotMatch(res.html, /katex-error/);
  assert.equal(res.stats.equationCount, 3);
});

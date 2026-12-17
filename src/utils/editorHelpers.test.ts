import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toggleLatexComment,
  extractDocumentFigures,
  buildSafeFigureLabel,
  buildLatexFigureSnippet,
  parseReferenceIdentifier,
  buildSafeDoiUrl,
  buildSafeArxivUrl,
} from './editorHelpers.ts';
import {
  buildSingleBibtex,
  parseArxivAtomXml,
  parseCrossrefWorkJson,
} from './referenceEngine.ts';

test('toggleLatexComment comments and uncomments single line cleanly', () => {
  const src = '\\section{引言}\n这是正文内容\n\\end{document}';
  const lineStart = src.indexOf('这是正文内容');
  const commented = toggleLatexComment(src, lineStart + 2, lineStart + 2);
  assert.equal(commented.action, 'commented');
  assert.equal(commented.affectedLineCount, 1);
  assert.equal(commented.nextValue, '\\section{引言}\n% 这是正文内容\n\\end{document}');

  const uncommented = toggleLatexComment(
    commented.nextValue,
    commented.nextSelectionStart,
    commented.nextSelectionEnd,
  );
  assert.equal(uncommented.action, 'uncommented');
  assert.equal(uncommented.nextValue, src);
});

test('toggleLatexComment handles multi-line selection and preserves indentation', () => {
  const src = '  alpha\n  beta\n  gamma';
  const res = toggleLatexComment(src, 2, 13);
  assert.equal(res.action, 'commented');
  assert.equal(res.affectedLineCount, 2);
  assert.equal(res.nextValue, '  % alpha\n  % beta\n  gamma');

  const back = toggleLatexComment(res.nextValue, res.nextSelectionStart, res.nextSelectionEnd);
  assert.equal(back.action, 'uncommented');
  assert.equal(back.nextValue, src);
});

test('extractDocumentFigures extracts labels, captions, paths, and line numbers', () => {
  const doc = [
    '\\section{实验}',
    '\\begin{figure}[htbp]',
    '  \\centering',
    '  \\includegraphics[width=0.8\\textwidth]{figures/arch.png}',
    '  \\caption{网络架构示意图}',
    '  \\label{fig:arch}',
    '\\end{figure}',
    '如图 \\ref{fig:arch} 所示。',
  ].join('\n');

  const figs = extractDocumentFigures(doc);
  assert.equal(figs.length, 1);
  assert.equal(figs[0].num, 1);
  assert.equal(figs[0].label, 'fig:arch');
  assert.equal(figs[0].caption, '网络架构示意图');
  assert.equal(figs[0].imagePath, 'figures/arch.png');
  assert.equal(figs[0].line, 2);
});

test('buildSafeFigureLabel and buildLatexFigureSnippet produce valid figure blocks', () => {
  assert.equal(buildSafeFigureLabel('figures/My Arch 01.png'), 'fig:figures_my_arch_01');
  const snippet = buildLatexFigureSnippet({
    imagePath: 'figures/loss.png',
    caption: '训练损失曲线',
    label: 'fig:loss',
    width: '0.75\\textwidth',
  });
  assert.match(snippet, /\\begin\{figure\}\[htbp\]/);
  assert.match(snippet, /\\includegraphics\[width=0\.75\\textwidth\]\{figures\/loss\.png\}/);
  assert.match(snippet, /\\label\{fig:loss\}/);
});

test('parseReferenceIdentifier strictly parses DOI and arXiv forms and blocks SSRF/unsafe URLs', () => {
  assert.deepEqual(parseReferenceIdentifier('10.1109/TFUZZ.2024.3358120'), {
    kind: 'doi',
    id: '10.1109/TFUZZ.2024.3358120',
    url: 'https://doi.org/10.1109/TFUZZ.2024.3358120',
  });
  assert.deepEqual(parseReferenceIdentifier('https://doi.org/10.1038/s41586-021-03819-2'), {
    kind: 'doi',
    id: '10.1038/s41586-021-03819-2',
    url: 'https://doi.org/10.1038/s41586-021-03819-2',
  });
  assert.deepEqual(parseReferenceIdentifier('https://arxiv.org/abs/2010.08895v3'), {
    kind: 'arxiv',
    id: '2010.08895v3',
    url: 'https://arxiv.org/abs/2010.08895v3',
  });
  assert.deepEqual(parseReferenceIdentifier('arXiv:1706.03762'), {
    kind: 'arxiv',
    id: '1706.03762',
    url: 'https://arxiv.org/abs/1706.03762',
  });
  assert.deepEqual(parseReferenceIdentifier('10.48550/arXiv.2010.08895'), {
    kind: 'arxiv',
    id: '2010.08895',
    url: 'https://arxiv.org/abs/2010.08895',
  });

  // Security / invalid inputs must return null
  assert.equal(parseReferenceIdentifier('http://127.0.0.1:8080/admin'), null);
  assert.equal(parseReferenceIdentifier('http://169.254.169.254/latest/meta-data/'), null);
  assert.equal(parseReferenceIdentifier('javascript:alert(1)'), null);
  assert.equal(buildSafeDoiUrl('javascript:alert(1)'), null);
  assert.equal(buildSafeArxivUrl('https://evil.example/foo'), null);
});

test('parseCrossrefWorkJson and buildSingleBibtex generate clean BibTeX', () => {
  const sampleJson = {
    message: {
      DOI: '10.1038/s41586-021-03819-2',
      type: 'journal-article',
      title: ['Highly accurate protein structure prediction with AlphaFold'],
      author: [
        { given: 'John', family: 'Jumper' },
        { given: 'Richard', family: 'Evans' },
      ],
      'container-title': ['Nature'],
      volume: '596',
      issue: '7873',
      page: '583-589',
      'published-print': { 'date-parts': [[2021, 8]] },
    },
  };
  const ref = parseCrossrefWorkJson(sampleJson, '10.1038/s41586-021-03819-2');
  assert.ok(ref);
  assert.equal(ref.title, 'Highly accurate protein structure prediction with AlphaFold');
  assert.deepEqual(ref.authors, ['John Jumper', 'Richard Evans']);
  assert.equal(ref.venue, 'Nature');
  assert.equal(ref.year, '2021');
  assert.equal(ref.month, 'Aug.');
  assert.equal(ref.url, 'https://doi.org/10.1038/s41586-021-03819-2');

  const bib = buildSingleBibtex(ref);
  assert.match(bib, /@article\{jumper2021highly/);
  assert.match(bib, /doi = \{10\.1038\/s41586-021-03819-2\}/);
});

test('parseArxivAtomXml extracts arXiv metadata cleanly', () => {
  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
    <entry>
      <id>http://arxiv.org/abs/2010.08895v3</id>
      <published>2020-10-18T17:19:00Z</published>
      <title>Fourier Neural Operator for Parametric
        Partial Differential Equations</title>
      <author><name>Zongyi Li</name></author>
      <author><name>Anima Anandkumar</name></author>
      <arxiv:primary_category term="cs.LG" />
    </entry>
  </feed>`;
  const ref = parseArxivAtomXml(sampleXml, '2010.08895');
  assert.ok(ref);
  assert.equal(ref.title, 'Fourier Neural Operator for Parametric Partial Differential Equations');
  assert.deepEqual(ref.authors, ['Zongyi Li', 'Anima Anandkumar']);
  assert.equal(ref.year, '2020');
  assert.equal(ref.arxivId, '2010.08895v3');
  assert.equal(ref.url, 'https://arxiv.org/abs/2010.08895v3');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBibtexFile,
  buildThebibliographyBlock,
  createSampleReferenceLibrary,
  extractMetadataFromPdfBytes,
  extractReferencesFromFiles,
  extractReferencesFromLatexSource,
  formatAuthorIeee,
  formatReferenceLatex,
  formatReferencePlain,
  injectBibliographyIntoLatex,
  parseBibtexToReferences,
  parseEnwToReferences,
  parsePlainTextReferences,
  parseRisToReferences,
} from './referenceEngine';

test('formatAuthorIeee formats Western initials and preserves Chinese names', () => {
  assert.equal(formatAuthorIeee('Ashish Vaswani'), 'A. Vaswani');
  assert.equal(formatAuthorIeee('Zhang, Xian-Ming'), 'X. M. Zhang');
  assert.equal(formatAuthorIeee('陈星河'), '陈星河');
});

test('formatReferenceLatex produces strict IEEE journal & conference citations', () => {
  const sample = createSampleReferenceLibrary();
  const journalIeee = formatReferenceLatex(sample[0], 'ieee');
  assert.match(journalIeee, /X\. M\. Zhang, Q\. L\. Han, and X\. Ge,/);
  assert.match(journalIeee, /“Augmented Piecewise Fuzzy/);
  assert.match(journalIeee, /\\textit\{IEEE Trans\. Fuzzy Syst\.\}, vol\. 32, no\. 4, pp\. 1842–1855, Apr\. 2024\./);

  const confIeee = formatReferenceLatex(sample[1], 'ieee');
  assert.match(confIeee, /Z\. Li, N\. Kovachki, K\. Azizzadenesheli, and A\. Anandkumar,/);
  assert.match(confIeee, /in \\textit\{Proc\. Int\. Conf\. Learn\. Represent\. \(ICLR\)\}, 2021, pp\. 1–16\./);

  const gbt = formatReferencePlain(sample[0], 'gbt7714');
  assert.match(gbt, /\[J\]/);
  assert.match(gbt, /32\(4\)/);
});

test('parses BibTeX, RIS, EndNote, and PDF filename/metadata cleanly', () => {
  const bib = `@article{seuret2013,
  author = {Alexandre Seuret and Frederic Gouaisbaut},
  title = {Wirtinger-Based Integral Inequality},
  journal = {Automatica},
  volume = {49},
  number = {9},
  pages = {2860--2866},
  year = {2013}
}`;
  const bibItems = parseBibtexToReferences(bib, 'refs.bib');
  assert.equal(bibItems.length, 1);
  assert.equal(bibItems[0].key, 'seuret2013');
  assert.equal(bibItems[0].volume, '49');

  const ris = `TY  - CONF
AU  - Vaswani, Ashish
AU  - Shazeer, Noam
TI  - Attention Is All You Need
T2  - Proc. NeurIPS
SP  - 5998
EP  - 6008
PY  - 2017
ER  -`;
  const risItems = parseRisToReferences(ris, 'vaswani.ris');
  assert.equal(risItems.length, 1);
  assert.equal(risItems[0].entryType, 'inproceedings');
  assert.equal(risItems[0].pages, '5998-6008');

  const enw = `%0 Journal Article
%A Raissi, Maziar
%T Physics-Informed Neural Networks
%J J. Comput. Phys.
%V 378
%P 686-707
%D 2019`;
  const enwItems = parseEnwToReferences(enw, 'raissi.enw');
  assert.equal(enwItems.length, 1);
  assert.equal(enwItems[0].year, '2019');

  // Fake minimal PDF bytes with /Info Title & Author
  const pdfBytes = new TextEncoder().encode(
    '%PDF-1.7\n<< /Title (Adaptive Control of Switched Systems) /Author (Qing-Long Han) /CreationDate (D:20240501) >>\n%%EOF',
  ).buffer;
  const pdfRef = extractMetadataFromPdfBytes(pdfBytes, 'han2024.pdf', 'refs/han2024.pdf');
  assert.equal(pdfRef.title, 'Adaptive Control of Switched Systems');
  assert.equal(pdfRef.authors[0], 'Qing-Long Han');
  assert.equal(pdfRef.year, '2024');
});

test('extractReferencesFromFiles scans mixed folder and deduplicates titles', () => {
  const bib = `@article{dup1,
  author = {Zongyi Li},
  title = {Fourier Neural Operator},
  journal = {ICLR},
  year = {2021}
}`;
  const txt = `[1] Z. Li, "Fourier Neural Operator," ICLR, 2021.
[2] A. Vaswani, "Attention Is All You Need," NeurIPS, 2017.`;
  const items = extractReferencesFromFiles([
    { name: 'a.bib', path: 'folder/a.bib', text: bib },
    { name: 'b.txt', path: 'folder/b.txt', text: txt },
  ]);
  assert.equal(items.length, 2);
});

test('extractReferencesFromLatexSource and injectBibliographyIntoLatex work end-to-end', () => {
  const sample = createSampleReferenceLibrary().slice(0, 2);
  const paper = `\\documentclass[twocolumn]{IEEEtran}
\\begin{document}
\\section{Introduction}
As shown in \\cite{zhang2024switched}.
\\section*{References}
[1] Old rough reference line, 2020.
\\end{document}`;

  const extractedOld = extractReferencesFromLatexSource(paper);
  assert.equal(extractedOld.length, 1);

  const { updatedSource, action } = injectBibliographyIntoLatex(paper, sample, 'ieee');
  assert.equal(action, 'inserted-after-section');
  assert.ok(updatedSource.includes('\\begin{thebibliography}{9}'));
  assert.ok(updatedSource.includes('\\bibitem{zhang2024switched}'));
  assert.ok(updatedSource.includes('\\bibitem{li2021fno}'));
  assert.ok(updatedSource.includes('\\end{document}'));

  // Re-extracting from updated thebibliography yields exact 2 structured references
  const reExtracted = extractReferencesFromLatexSource(updatedSource);
  assert.equal(reExtracted.length, 2);
  assert.equal(reExtracted[0].key, 'zhang2024switched');

  // Round-trip BibTeX export
  const bibOut = buildBibtexFile(sample);
  assert.ok(bibOut.includes('@article{zhang2024switched,'));
  assert.ok(buildThebibliographyBlock(sample, 'ieee').includes('\\end{thebibliography}'));
  assert.equal(parsePlainTextReferences('[1] A. Smith, "Test Paper," IEEE Access, vol. 10, pp. 1-5, 2023.').length, 1);
});

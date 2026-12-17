export type CitationStyle = 'ieee' | 'gbt7714' | 'acm' | 'apa';

export type ReferenceEntryType = 'article' | 'inproceedings' | 'book' | 'phdthesis' | 'misc';

export interface ReferenceItem {
  id: string;
  key: string;
  entryType: ReferenceEntryType;
  authors: string[];
  title: string;
  venue: string;
  volume?: string;
  issue?: string;
  pages?: string;
  year: string;
  month?: string;
  doi?: string;
  arxivId?: string;
  url?: string;
  sourceFile?: string;
}

export interface CitationStyleMeta {
  id: CitationStyle;
  label: string;
  description: string;
}

export const CITATION_STYLES: CitationStyleMeta[] = [
  { id: 'ieee', label: 'IEEE', description: 'IEEE 期刊/会议标准（作者缩写 + 引号标题 + 斜体刊名）' },
  { id: 'gbt7714', label: 'GB/T 7714', description: '中国国家标准文后参考文献格式（[J]/[C]/[M]）' },
  { id: 'acm', label: 'ACM', description: 'ACM 计算机学会标准引文格式' },
  { id: 'apa', label: 'APA 7th', description: '美国心理学会通用学术引文格式' },
];

export interface ScannedReferenceFile {
  name: string;
  path: string;
  text?: string;
  buffer?: ArrayBuffer;
}

function cleanFieldValue(raw: string): string {
  return raw
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^["{]+|[}"]+$/g, '')
    .replace(/[{}]/g, '')
    .trim();
}

function hasCjk(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

/**
 * Normalize an author string into individual author names.
 */
export function splitAuthorString(raw: string): string[] {
  const cleaned = cleanFieldValue(raw);
  if (!cleaned) return ['Anonymous'];

  // BibTeX standard separator " and "
  if (/\s+and\s+/i.test(cleaned)) {
    return cleaned
      .split(/\s+and\s+/i)
      .map((a) => a.trim())
      .filter(Boolean);
  }

  // Semicolon or Chinese enumeration comma
  if (/[;；、]/.test(cleaned)) {
    return cleaned
      .split(/[;；、]/)
      .map((a) => a.trim())
      .filter(Boolean);
  }

  // Comma-separated list of IEEE-style authors like "A. Vaswani, N. Shazeer, and J. Uszkoreit"
  const commaParts = cleaned
    .replace(/,\s*and\s+/gi, ', ')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  // Detect single "Last, First" format vs multiple authors
  if (commaParts.length === 2 && !commaParts[0].includes(' ') && !commaParts[1].includes('.')) {
    return [`${commaParts[1]} ${commaParts[0]}`.trim()];
  }

  if (commaParts.length > 1) {
    return commaParts;
  }

  return [cleaned];
}

/**
 * Format a single author name in IEEE style ("Ashish Vaswani" -> "A. Vaswani", CJK preserved).
 */
export function formatAuthorIeee(author: string): string {
  const trimmed = author.trim();
  if (!trimmed) return 'Anonymous';
  if (hasCjk(trimmed)) return trimmed;

  // Handle "Last, First Middle"
  let firstMiddle = '';
  let last = '';
  if (trimmed.includes(',')) {
    const [l, fm] = trimmed.split(',').map((s) => s.trim());
    last = l;
    firstMiddle = fm || '';
  } else {
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    if (tokens.length === 1) return tokens[0];
    last = tokens[tokens.length - 1];
    firstMiddle = tokens.slice(0, -1).join(' ');
  }

  const initials = firstMiddle
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((part) => {
      if (/^[A-Za-z]\.$/.test(part)) return part.toUpperCase();
      return `${part[0].toUpperCase()}.`;
    })
    .join(' ');

  return initials ? `${initials} ${last}` : last;
}

function formatAuthorListIeee(authors: string[]): string {
  const list = authors.map(formatAuthorIeee).filter(Boolean);
  if (list.length === 0) return 'Anonymous';
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  if (list.length > 6) return `${list[0]} et al.`;
  return `${list.slice(0, -1).join(', ')}, and ${list[list.length - 1]}`;
}

function formatAuthorListGbt(authors: string[]): string {
  const list = authors.map((a) => a.trim()).filter(Boolean);
  if (list.length === 0) return 'Anonymous';
  if (list.length > 3) {
    const suffix = list.some(hasCjk) ? '等' : 'et al';
    return `${list.slice(0, 3).join(', ')}, ${suffix}`;
  }
  return list.join(', ');
}

function formatAuthorApa(author: string): string {
  const trimmed = author.trim();
  if (!trimmed || hasCjk(trimmed)) return trimmed || 'Anonymous';
  if (trimmed.includes(',')) {
    const [last, rest] = trimmed.split(',').map((s) => s.trim());
    const initials = (rest || '')
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => `${p[0].toUpperCase()}.`)
      .join(' ');
    return initials ? `${last}, ${initials}` : last;
  }
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length === 1) return tokens[0];
  const last = tokens[tokens.length - 1];
  const initials = tokens
    .slice(0, -1)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join(' ');
  return `${last}, ${initials}`;
}

function formatAuthorListApa(authors: string[]): string {
  const list = authors.map(formatAuthorApa).filter(Boolean);
  if (list.length === 0) return 'Anonymous';
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]}, & ${list[1]}`;
  return `${list.slice(0, -1).join(', ')}, & ${list[list.length - 1]}`;
}

/**
 * Generate a deterministic, collision-free BibTeX / \bibitem citation key.
 */
export function generateCitationKey(
  authors: string[],
  year: string,
  title: string,
  usedKeys?: Set<string>,
): string {
  const firstAuthor = (authors[0] || 'ref').trim();
  let surname = 'ref';
  if (hasCjk(firstAuthor)) {
    surname = 'ref';
  } else if (firstAuthor.includes(',')) {
    surname = firstAuthor.split(',')[0].trim();
  } else {
    const parts = firstAuthor.split(/\s+/).filter(Boolean);
    surname = parts[parts.length - 1] || 'ref';
  }

  const cleanSurname = surname.toLowerCase().replace(/[^a-z0-9]/g, '') || 'ref';
  const cleanYear = (year || '').replace(/[^0-9]/g, '').slice(0, 4) || 'nd';
  const stopWords = new Set(['a', 'an', 'the', 'of', 'on', 'for', 'in', 'to', 'and', 'with', 'via', 'by']);
  const titleWord =
    title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .find((w) => w.length >= 3 && !stopWords.has(w)) || '';

  const base = `${cleanSurname}${cleanYear}${titleWord}`.slice(0, 28) || `ref${Date.now().toString(36)}`;
  if (!usedKeys) return base;

  let candidate = base;
  let suffix = 2;
  while (usedKeys.has(candidate)) {
    candidate = `${base}_${suffix}`;
    suffix++;
  }
  usedKeys.add(candidate);
  return candidate;
}

function normalizeEntryType(raw: string): ReferenceEntryType {
  const t = raw.toLowerCase().trim();
  if (t === 'article' || t === 'jour' || t === 'journal article') return 'article';
  if (t === 'inproceedings' || t === 'conference' || t === 'conf' || t === 'cpaper' || t === 'proceedings') {
    return 'inproceedings';
  }
  if (t === 'book' || t === 'inbook' || t === 'incollection') return 'book';
  if (t === 'phdthesis' || t === 'mastersthesis' || t === 'thes' || t === 'thesis') return 'phdthesis';
  return 'misc';
}

function escapeLatexText(text: string): string {
  return text.replace(/(?<!\\)&/g, '\\&').replace(/(?<!\\)%/g, '\\%').replace(/(?<!\\)_/g, '\\_');
}

/**
 * Format a ReferenceItem as publication-grade LaTeX content for \bibitem{key}.
 */
export function formatReferenceLatex(ref: ReferenceItem, style: CitationStyle = 'ieee'): string {
  const title = escapeLatexText(ref.title.replace(/\.$/, '').trim());
  const venue = escapeLatexText(ref.venue.trim());
  const year = ref.year.trim();
  const pages = ref.pages ? ref.pages.replace(/--/g, '–').replace(/-/g, '–') : '';
  const doiPart = ref.doi ? ` doi: ${escapeLatexText(ref.doi.replace(/^https?:\/\/doi\.org\//i, ''))}.` : '';

  if (style === 'ieee') {
    const authorsStr = escapeLatexText(formatAuthorListIeee(ref.authors));
    if (ref.entryType === 'book') {
      const pubPart = venue ? ` ${venue},` : '';
      const yearPart = year ? ` ${year}.` : '.';
      return `${authorsStr}, \\textit{${title}}.${pubPart}${yearPart}${doiPart}`;
    }
    if (ref.entryType === 'inproceedings') {
      const venuePart = venue ? ` in \\textit{${venue}},` : '';
      const yearPart = year ? ` ${year}` : '';
      const pagesPart = pages ? `, pp. ${pages}` : '';
      return `${authorsStr}, “${title},”${venuePart}${yearPart}${pagesPart}.${doiPart}`;
    }
    // Default IEEE journal / article style
    const venuePart = venue ? ` \\textit{${venue}}` : '';
    const volPart = ref.volume ? `, vol. ${escapeLatexText(ref.volume)}` : '';
    const issuePart = ref.issue ? `, no. ${escapeLatexText(ref.issue)}` : '';
    const pagesPart = pages ? `, pp. ${pages}` : '';
    const datePart = [ref.month, year].filter(Boolean).join(' ');
    const dateChunk = datePart ? `, ${escapeLatexText(datePart)}` : '';
    return `${authorsStr}, “${title},”${venuePart}${volPart}${issuePart}${pagesPart}${dateChunk}.${doiPart}`;
  }

  if (style === 'gbt7714') {
    const authorsStr = escapeLatexText(formatAuthorListGbt(ref.authors));
    const typeTag =
      ref.entryType === 'article'
        ? '[J]'
        : ref.entryType === 'inproceedings'
          ? '[C]'
          : ref.entryType === 'book'
            ? '[M]'
            : ref.entryType === 'phdthesis'
              ? '[D]'
              : '[EB/OL]';
    const venuePart = venue ? ` ${venue},` : '';
    const volIssue = ref.volume
      ? `, ${escapeLatexText(ref.volume)}${ref.issue ? `(${escapeLatexText(ref.issue)})` : ''}`
      : '';
    const pagesPart = pages ? `: ${pages}` : '';
    return `${authorsStr}. ${title}${typeTag}.${venuePart} ${year}${volIssue}${pagesPart}.${doiPart}`;
  }

  if (style === 'acm') {
    const authorsStr = escapeLatexText(ref.authors.join(', '));
    const yearPart = year ? ` ${year}.` : '';
    const venuePart = venue ? ` \\textit{${venue}}` : '';
    const volIssue = ref.volume
      ? ` ${escapeLatexText(ref.volume)}${ref.issue ? `, ${escapeLatexText(ref.issue)}` : ''}`
      : '';
    const pagesPart = pages ? `, ${pages}` : '';
    return `${authorsStr}.${yearPart} ${title}.${venuePart}${volIssue}${pagesPart}.${doiPart}`;
  }

  // APA 7th
  const authorsStr = escapeLatexText(formatAuthorListApa(ref.authors));
  const yearPart = year ? ` (${year}).` : ' (n.d.).';
  const venuePart = venue ? ` \\textit{${venue}}` : '';
  const volIssue = ref.volume
    ? `, \\textit{${escapeLatexText(ref.volume)}}${ref.issue ? `(${escapeLatexText(ref.issue)})` : ''}`
    : '';
  const pagesPart = pages ? `, ${pages}` : '';
  return `${authorsStr}${yearPart} ${title}.${venuePart}${volIssue}${pagesPart}.${doiPart}`;
}

/**
 * Plain human-readable string preview of a formatted reference (for UI cards).
 */
export function formatReferencePlain(ref: ReferenceItem, style: CitationStyle = 'ieee'): string {
  return formatReferenceLatex(ref, style)
    .replace(/\\textit\{([^}]*)\}/g, '$1')
    .replace(/\\&/g, '&')
    .replace(/\\%/g, '%')
    .replace(/\\_/g, '_');
}

/**
 * Build a complete LaTeX \begin{thebibliography}{99} ... \end{thebibliography} block.
 */
export function buildThebibliographyBlock(refs: ReferenceItem[], style: CitationStyle = 'ieee'): string {
  const widthToken = refs.length >= 10 ? '99' : '9';
  const lines = refs.map((ref) => `\\bibitem{${ref.key}}\n${formatReferenceLatex(ref, style)}`);
  return `\\begin{thebibliography}{${widthToken}}\n\n${lines.join('\n\n')}\n\n\\end{thebibliography}`;
}

/**
 * Build a single standard BibTeX entry string from a ReferenceItem.
 */
export function buildSingleBibtex(ref: ReferenceItem): string {
  const fields: string[] = [
    `  author = {${ref.authors.join(' and ')}}`,
    `  title = {${ref.title}}`,
  ];
  if (ref.venue) {
    const venueKey =
      ref.entryType === 'inproceedings'
        ? 'booktitle'
        : ref.entryType === 'book'
          ? 'publisher'
          : 'journal';
    fields.push(`  ${venueKey} = {${ref.venue}}`);
  }
  if (ref.volume) fields.push(`  volume = {${ref.volume}}`);
  if (ref.issue) fields.push(`  number = {${ref.issue}}`);
  if (ref.pages) fields.push(`  pages = {${ref.pages}}`);
  if (ref.month) fields.push(`  month = {${ref.month}}`);
  if (ref.year) fields.push(`  year = {${ref.year}}`);
  if (ref.doi) fields.push(`  doi = {${ref.doi}}`);
  if (ref.arxivId) {
    fields.push(`  eprint = {${ref.arxivId}}`);
    fields.push('  archivePrefix = {arXiv}');
  }
  if (ref.url) fields.push(`  url = {${ref.url}}`);
  return `@${ref.entryType}{${ref.key},\n${fields.join(',\n')}\n}`;
}

/**
 * Build a clean standard BibTeX (.bib) file from ReferenceItems.
 */
export function buildBibtexFile(refs: ReferenceItem[]): string {
  return refs.map((ref) => buildSingleBibtex(ref)).join('\n\n');
}

/**
 * Parse BibTeX (.bib) content into full ReferenceItem objects.
 */
export function parseBibtexToReferences(bibText: string, sourceFile?: string): ReferenceItem[] {
  const items: ReferenceItem[] = [];
  const usedKeys = new Set<string>();
  const entryRegex = /@([a-zA-Z]+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)\n\s*\}/g;
  let m: RegExpExecArray | null;

  while ((m = entryRegex.exec(bibText)) !== null) {
    const rawType = m[1].toLowerCase();
    if (rawType === 'comment' || rawType === 'preamble' || rawType === 'string') continue;
    const rawKey = m[2].trim();
    const body = m[3];

    const getField = (name: string): string => {
      const re = new RegExp(`\\b${name}\\s*=\\s*(?:\\{([\\s\\S]*?)\\}|"([^"]*)"|([\\w.-]+))`, 'i');
      const fm = body.match(re);
      const raw = fm ? (fm[1] ?? fm[2] ?? fm[3] ?? '') : '';
      return cleanFieldValue(raw);
    };

    const authors = splitAuthorString(getField('author') || getField('editor') || 'Anonymous');
    const title = getField('title') || rawKey;
    const venue =
      getField('journal') ||
      getField('booktitle') ||
      getField('publisher') ||
      getField('school') ||
      getField('howpublished') ||
      '';
    const year = getField('year') || '';
    const key = usedKeys.has(rawKey) ? generateCitationKey(authors, year, title, usedKeys) : rawKey;
    usedKeys.add(key);

    items.push({
      id: `ref_${key}_${items.length}`,
      key,
      entryType: normalizeEntryType(rawType),
      authors,
      title,
      venue,
      volume: getField('volume') || undefined,
      issue: getField('number') || getField('issue') || undefined,
      pages: getField('pages') || undefined,
      year,
      month: getField('month') || undefined,
      doi: getField('doi') || undefined,
      arxivId: getField('eprint') || getField('arxiv') || undefined,
      url: getField('url') || undefined,
      sourceFile,
    });
  }

  return items;
}

/**
 * Parse RIS (.ris) citation files exported from IEEE Xplore / Zotero / Google Scholar.
 */
export function parseRisToReferences(risText: string, sourceFile?: string): ReferenceItem[] {
  const items: ReferenceItem[] = [];
  const usedKeys = new Set<string>();
  const blocks = risText.split(/\nER\s*-\s*/);

  for (const block of blocks) {
    if (!/\bTY\s*-/.test(block)) continue;
    const lines = block.split(/\r?\n/);
    let type = 'article';
    const authors: string[] = [];
    let title = '';
    let venue = '';
    let volume = '';
    let issue = '';
    let startPage = '';
    let endPage = '';
    let year = '';
    let doi = '';

    for (const line of lines) {
      const match = line.match(/^([A-Z0-9]{2})\s*-\s*(.*)$/);
      if (!match) continue;
      const tag = match[1];
      const val = match[2].trim();
      if (!val) continue;
      if (tag === 'TY') type = val;
      else if (tag === 'AU' || tag === 'A1') authors.push(val);
      else if ((tag === 'TI' || tag === 'T1') && !title) title = val;
      else if ((tag === 'JO' || tag === 'JF' || tag === 'T2' || tag === 'JA') && !venue) venue = val;
      else if (tag === 'VL') volume = val;
      else if (tag === 'IS') issue = val;
      else if (tag === 'SP') startPage = val;
      else if (tag === 'EP') endPage = val;
      else if ((tag === 'PY' || tag === 'Y1') && !year) year = val.slice(0, 4);
      else if (tag === 'DO') doi = val;
    }

    if (!title && authors.length === 0) continue;
    const finalAuthors = authors.length > 0 ? authors : ['Anonymous'];
    const key = generateCitationKey(finalAuthors, year, title, usedKeys);
    const pages = startPage && endPage ? `${startPage}-${endPage}` : startPage || undefined;

    items.push({
      id: `ris_${key}_${items.length}`,
      key,
      entryType: normalizeEntryType(type),
      authors: finalAuthors,
      title: title || 'Untitled Reference',
      venue,
      volume: volume || undefined,
      issue: issue || undefined,
      pages,
      year,
      doi: doi || undefined,
      sourceFile,
    });
  }

  return items;
}

/**
 * Parse EndNote Tagged (.enw) files.
 */
export function parseEnwToReferences(enwText: string, sourceFile?: string): ReferenceItem[] {
  const items: ReferenceItem[] = [];
  const usedKeys = new Set<string>();
  const blocks = enwText.split(/\n\s*\n/).filter((b) => /%0\s+/.test(b));

  for (const block of blocks) {
    let type = 'article';
    const authors: string[] = [];
    let title = '';
    let venue = '';
    let volume = '';
    let issue = '';
    let pages = '';
    let year = '';
    let doi = '';

    for (const line of block.split(/\r?\n/)) {
      const m = line.match(/^%([0-9A-Za-z])\s+(.*)$/);
      if (!m) continue;
      const tag = m[1];
      const val = m[2].trim();
      if (tag === '0') type = val;
      else if (tag === 'A') authors.push(val);
      else if (tag === 'T') title = val;
      else if ((tag === 'J' || tag === 'B') && !venue) venue = val;
      else if (tag === 'V') volume = val;
      else if (tag === 'N') issue = val;
      else if (tag === 'P') pages = val;
      else if (tag === 'D') year = val.slice(0, 4);
      else if (tag === 'R') doi = val;
    }

    if (!title && authors.length === 0) continue;
    const finalAuthors = authors.length > 0 ? authors : ['Anonymous'];
    const key = generateCitationKey(finalAuthors, year, title, usedKeys);

    items.push({
      id: `enw_${key}_${items.length}`,
      key,
      entryType: normalizeEntryType(type),
      authors: finalAuthors,
      title: title || 'Untitled Reference',
      venue,
      volume: volume || undefined,
      issue: issue || undefined,
      pages: pages || undefined,
      year,
      doi: doi || undefined,
      sourceFile,
    });
  }

  return items;
}

/**
 * Parse a single plain-text academic citation line (IEEE, GB/T 7714, APA, or \bibitem text).
 */
export function parseSingleCitationLine(
  rawLine: string,
  explicitKey?: string,
  usedKeys?: Set<string>,
  sourceFile?: string,
): ReferenceItem | null {
  const cleaned = rawLine
    .replace(/^\s*(?:\[\d+\]|\(\d+\)|\d+\.)\s*/, '')
    .replace(/\\textit\{([^}]*)\}/g, '$1')
    .replace(/\\emph\{([^}]*)\}/g, '$1')
    .replace(/\\textbf\{([^}]*)\}/g, '$1')
    .replace(/``|''/g, '"')
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length < 8) return null;

  const yearMatch = cleaned.match(/\b(19\d{2}|20\d{2})\b/);
  const year = yearMatch ? yearMatch[1] : '';
  const doiMatch = cleaned.match(/(?:doi:\s*|https?:\/\/doi\.org\/)(10\.\d{4,9}\/[^\s,;]+)/i);
  const doi = doiMatch ? doiMatch[1].replace(/\.$/, '') : undefined;
  const volMatch = cleaned.match(/\bvol\.\s*(\d+)/i);
  const issueMatch = cleaned.match(/\bno\.\s*(\d+)/i);
  const pagesMatch = cleaned.match(/\bpp?\.\s*([0-9]+\s*[-–—]+\s*[0-9]+|[0-9]+)/i);

  let authorsStr = '';
  let title = '';
  let venue = '';
  let entryType: ReferenceEntryType = 'article';

  // Pattern 1: IEEE quoted title: Author, "Title," Venue, vol. X, ...
  const quotedMatch = cleaned.match(/^([^"]+?)[,.]?\s*"([^"]+)"[,.]?\s*(.*)$/);
  if (quotedMatch) {
    authorsStr = quotedMatch[1].replace(/[,.]\s*$/, '').trim();
    title = quotedMatch[2].replace(/[,.]\s*$/, '').trim();
    const tail = quotedMatch[3];
    if (/\bin\s+Proc\.|Conference|Symposium|Workshop|NeurIPS|ICLR|ICML|CVPR/i.test(tail)) {
      entryType = 'inproceedings';
    }
    venue = tail
      .replace(/^in\s+/i, '')
      .replace(/,?\s*vol\..*$/i, '')
      .replace(/,?\s*pp?\..*$/i, '')
      .replace(/,?\s*doi:.*$/i, '')
      .replace(/,?\s*(?:Jan\.|Feb\.|Mar\.|Apr\.|May|Jun\.|Jul\.|Aug\.|Sep\.|Oct\.|Nov\.|Dec\.)?\s*(19\d{2}|20\d{2}).*$/i, '')
      .replace(/[,.]\s*$/, '')
      .trim();
  } else {
    // Pattern 2: Period-delimited (GB/T 7714 / APA / plain): Authors. Title[J]. Venue, Year.
    const segments = cleaned.split(/\.\s+/).map((s) => s.trim()).filter(Boolean);
    if (segments.length >= 2) {
      authorsStr = segments[0];
      title = segments[1].replace(/\[[JCMDB/OL]+\]$/i, '').trim();
      if (/\[C\]/i.test(segments[1])) entryType = 'inproceedings';
      else if (/\[M\]/i.test(segments[1])) entryType = 'book';
      else if (/\[D\]/i.test(segments[1])) entryType = 'phdthesis';
      venue = (segments[2] || '')
        .replace(/,?\s*(19\d{2}|20\d{2}).*$/, '')
        .replace(/[,.]\s*$/, '')
        .trim();
    } else {
      title = cleaned;
      authorsStr = 'Anonymous';
    }
  }

  const authors = splitAuthorString(authorsStr || 'Anonymous');
  const key = explicitKey && !usedKeys?.has(explicitKey)
    ? (usedKeys?.add(explicitKey), explicitKey)
    : generateCitationKey(authors, year, title, usedKeys);

  return {
    id: `txt_${key}_${Math.random().toString(36).slice(2, 6)}`,
    key,
    entryType,
    authors,
    title: title || cleaned,
    venue,
    volume: volMatch?.[1],
    issue: issueMatch?.[1],
    pages: pagesMatch?.[1]?.replace(/\s+/g, ''),
    year,
    doi,
    sourceFile,
  };
}

/**
 * Parse raw plain-text reference list or BibTeX/RIS/ENW auto-detected text.
 */
export function parsePlainTextReferences(rawText: string, sourceFile?: string): ReferenceItem[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (/@[a-zA-Z]+\s*\{/.test(trimmed)) {
    const bib = parseBibtexToReferences(trimmed, sourceFile);
    if (bib.length > 0) return bib;
  }
  if (/^TY\s*-\s*/m.test(trimmed)) {
    const ris = parseRisToReferences(trimmed, sourceFile);
    if (ris.length > 0) return ris;
  }
  if (/^%0\s+/m.test(trimmed)) {
    const enw = parseEnwToReferences(trimmed, sourceFile);
    if (enw.length > 0) return enw;
  }

  const usedKeys = new Set<string>();
  const results: ReferenceItem[] = [];

  // Check for \bibitem entries first
  if (/\\bibitem/.test(trimmed)) {
    const parts = trimmed.split(/\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}/);
    for (let i = 1; i < parts.length; i += 2) {
      const key = parts[i].trim();
      const body = (parts[i + 1] || '').trim();
      const parsed = parseSingleCitationLine(body, key, usedKeys, sourceFile);
      if (parsed) results.push(parsed);
    }
    if (results.length > 0) return results;
  }

  // Split by numbered lines ([1], 1.) or non-empty lines
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 6 && !l.startsWith('%') && !/^\\(begin|end|section|bibliographystyle)/.test(l));

  for (const line of lines) {
    const parsed = parseSingleCitationLine(line, undefined, usedKeys, sourceFile);
    if (parsed) results.push(parsed);
  }

  return results;
}

/**
 * Extract references from an existing LaTeX paper's References / 参考文献 section.
 */
export function extractReferencesFromLatexSource(source: string): ReferenceItem[] {
  // Priority 1: Explicit \begin{thebibliography}...\end{thebibliography}
  const bibEnvMatch = source.match(/\\begin\{thebibliography\}\{[^}]*\}([\s\S]*?)\\end\{thebibliography\}/);
  if (bibEnvMatch) {
    return parsePlainTextReferences(bibEnvMatch[1], '当前论文 thebibliography');
  }

  // Priority 2: Plain-text references written under \section{References} or \section{参考文献}
  const secMatch = source.match(
    /\\section\*?\{(?:References|REFERENCES|参考文献)\}([\s\S]*?)(?=\\section\*?\{|\\end\{document\}|$)/,
  );
  if (secMatch && secMatch[1].trim().length > 10) {
    return parsePlainTextReferences(secMatch[1], '当前论文参考文献节');
  }

  return [];
}

/**
 * Decode PDF literal string escapes & UTF-16BE BOM when reading PDF /Info fields.
 */
function decodePdfString(raw: string): string {
  const cleaned = raw
    .replace(/\\n/g, ' ')
    .replace(/\\r/g, ' ')
    .replace(/\\t/g, ' ')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .trim();
  return cleaned;
}

/**
 * Fast client-side bibliographic metadata extractor for academic paper PDF files.
 * Reads PDF /Info dictionary, XMP XML metadata, DOI strings, and academic filename conventions.
 */
export function extractMetadataFromPdfBytes(
  buffer: ArrayBuffer | undefined,
  fileName: string,
  sourcePath?: string,
  usedKeys?: Set<string>,
): ReferenceItem {
  let title = '';
  let authors: string[] = [];
  let venue = '';
  let year = '';
  let doi = '';

  if (buffer && buffer.byteLength > 0) {
    // Inspect first 64KB + last 32KB (where PDF XMP & /Info dictionaries reside)
    const bytes = new Uint8Array(buffer);
    const headLen = Math.min(bytes.length, 65536);
    const tailStart = Math.max(headLen, bytes.length - 32768);
    const decoder = new TextDecoder('latin1');
    const textChunk =
      decoder.decode(bytes.subarray(0, headLen)) +
      '\n' +
      (tailStart < bytes.length ? decoder.decode(bytes.subarray(tailStart)) : '');

    // 1. XMP XML metadata (<dc:title>, <dc:creator>, <prism:publicationName>, <prism:doi>)
    const xmpTitle = textChunk.match(/<dc:title>[\s\S]*?<rdf:li[^>]*>([^<]+)<\/rdf:li>/i);
    if (xmpTitle?.[1]?.trim()) title = xmpTitle[1].trim();

    const xmpCreators = Array.from(
      textChunk.matchAll(/<dc:creator>[\s\S]*?<\/dc:creator>/gi),
    )
      .flatMap((block) => Array.from(block[0].matchAll(/<rdf:li[^>]*>([^<]+)<\/rdf:li>/gi)).map((m) => m[1].trim()))
      .filter(Boolean);
    if (xmpCreators.length > 0) authors = xmpCreators;

    const xmpVenue = textChunk.match(/<prism:publicationName>([^<]+)<\/prism:publicationName>/i);
    if (xmpVenue?.[1]?.trim()) venue = xmpVenue[1].trim();

    const xmpYear = textChunk.match(/<prism:coverDate>(\d{4})/i) || textChunk.match(/<xmp:CreateDate>(\d{4})/i);
    if (xmpYear?.[1]) year = xmpYear[1];

    const xmpDoi =
      textChunk.match(/<prism:doi>([^<]+)<\/prism:doi>/i) ||
      textChunk.match(/\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/);
    if (xmpDoi?.[1]) doi = xmpDoi[1].replace(/[.)]+$/, '');

    // 2. Classic PDF /Info dictionary (/Title (...) /Author (...) /CreationDate (D:YYYY...))
    if (!title) {
      const infoTitle = textChunk.match(/\/Title\s*\(([^()\\]*(?:\\.[^()\\]*)*)\)/);
      if (infoTitle?.[1]) {
        const decoded = decodePdfString(infoTitle[1]);
        if (decoded.length >= 4 && !/^untitled|microsoft word|latex/i.test(decoded)) {
          title = decoded;
        }
      }
    }
    if (authors.length === 0) {
      const infoAuthor = textChunk.match(/\/Author\s*\(([^()\\]*(?:\\.[^()\\]*)*)\)/);
      if (infoAuthor?.[1]) {
        const decoded = decodePdfString(infoAuthor[1]);
        if (decoded.length >= 2 && !/^admin|user$/i.test(decoded)) {
          authors = splitAuthorString(decoded);
        }
      }
    }
    if (!year) {
      const infoDate = textChunk.match(/\/CreationDate\s*\(D:(\d{4})/);
      if (infoDate?.[1]) year = infoDate[1];
    }
  }

  // 3. Filename heuristic fallback (e.g. "2024_Zhang_Adaptive_Fuzzy_Control.pdf" or "Vaswani - 2017 - Attention.pdf")
  const stem = fileName.replace(/\.pdf$/i, '').trim();
  if (!year) {
    const fnYear = stem.match(/\b(19\d{2}|20\d{2})\b/);
    if (fnYear) year = fnYear[1];
  }

  if (!title || authors.length === 0) {
    const dashParts = stem.split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean);
    if (dashParts.length >= 3) {
      if (authors.length === 0) authors = splitAuthorString(dashParts[0].replace(/\s+et\s+al\.?/i, ''));
      if (!year && /^\d{4}$/.test(dashParts[1])) year = dashParts[1];
      if (!title) title = dashParts.slice(2).join(' - ').replace(/_/g, ' ');
    } else {
      const underscoreParts = stem.split(/[_]+/).filter(Boolean);
      if (underscoreParts.length >= 3 && /^\d{4}$/.test(underscoreParts[0])) {
        if (!year) year = underscoreParts[0];
        if (authors.length === 0) authors = [underscoreParts[1]];
        if (!title) title = underscoreParts.slice(2).join(' ');
      } else if (!title) {
        title = stem.replace(/[_]+/g, ' ').replace(/\b(19\d{2}|20\d{2})\b/, '').trim() || stem;
      }
    }
  }

  const finalAuthors = authors.length > 0 ? authors : ['Unknown Author'];
  const finalTitle = title || stem;
  const key = generateCitationKey(finalAuthors, year, finalTitle, usedKeys);

  return {
    id: `pdf_${key}_${Math.random().toString(36).slice(2, 6)}`,
    key,
    entryType: 'article',
    authors: finalAuthors,
    title: finalTitle,
    venue: venue || 'IEEE Trans. (待补充期刊/会议名)',
    year: year || String(new Date().getFullYear()),
    doi: doi || undefined,
    sourceFile: sourcePath || fileName,
  };
}

/**
 * Scan an entire folder / batch of reference files (.bib, .ris, .enw, .pdf, .txt, .md, .tex)
 * and extract deduplicated ReferenceItems.
 */
export function extractReferencesFromFiles(files: ScannedReferenceFile[]): ReferenceItem[] {
  const extracted: ReferenceItem[] = [];
  const usedKeys = new Set<string>();
  const seenTitles = new Set<string>();

  const pushUnique = (item: ReferenceItem) => {
    const normTitle = item.title.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
    if (normTitle && seenTitles.has(normTitle)) return;
    if (normTitle) seenTitles.add(normTitle);

    let finalKey = item.key;
    if (usedKeys.has(finalKey)) {
      finalKey = generateCitationKey(item.authors, item.year, item.title, usedKeys);
    } else {
      usedKeys.add(finalKey);
    }
    extracted.push({ ...item, key: finalKey });
  };

  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.bib') && file.text) {
      parseBibtexToReferences(file.text, file.path).forEach(pushUnique);
    } else if (lower.endsWith('.ris') && file.text) {
      parseRisToReferences(file.text, file.path).forEach(pushUnique);
    } else if (lower.endsWith('.enw') && file.text) {
      parseEnwToReferences(file.text, file.path).forEach(pushUnique);
    } else if (lower.endsWith('.pdf')) {
      pushUnique(extractMetadataFromPdfBytes(file.buffer, file.name, file.path, usedKeys));
    } else if ((lower.endsWith('.txt') || lower.endsWith('.md')) && file.text) {
      parsePlainTextReferences(file.text, file.path).forEach(pushUnique);
    } else if (lower.endsWith('.tex') && file.text) {
      extractReferencesFromLatexSource(file.text).forEach(pushUnique);
    }
  }

  return extracted;
}

/**
 * Automatically inject or replace the References section in a LaTeX paper
 * using the chosen academic format (IEEE default, GB/T 7714, ACM, APA).
 */
export function injectBibliographyIntoLatex(
  source: string,
  refs: ReferenceItem[],
  style: CitationStyle = 'ieee',
): {
  updatedSource: string;
  action: 'replaced-thebibliography' | 'replaced-bib-cmd' | 'inserted-after-section' | 'inserted-before-end';
} {
  const bibBlock = buildThebibliographyBlock(refs, style);

  // 1. Replace existing \begin{thebibliography}...\end{thebibliography}
  if (/\\begin\{thebibliography\}\{[^}]*\}[\s\S]*?\\end\{thebibliography\}/.test(source)) {
    return {
      updatedSource: source.replace(
        /\\begin\{thebibliography\}\{[^}]*\}[\s\S]*?\\end\{thebibliography\}/,
        bibBlock,
      ),
      action: 'replaced-thebibliography',
    };
  }

  // 2. Replace \bibliography{...} or \printbibliography (and optional preceding \bibliographystyle{...})
  if (/\\bibliography\{[^}]*\}|\\printbibliography(?:\[[^\]]*\])?/.test(source)) {
    const cleaned = source.replace(/\\bibliographystyle\{[^}]*\}\s*/g, '');
    return {
      updatedSource: cleaned.replace(
        /\\bibliography\{[^}]*\}|\\printbibliography(?:\[[^\]]*\])?/,
        bibBlock,
      ),
      action: 'replaced-bib-cmd',
    };
  }

  // 3. Replace manual References / 参考文献 section body cleanly (thebibliography already renders the heading)
  const refSectionRegex =
    /\\section\*?\{(?:References|REFERENCES|参考文献)\}[\s\S]*?(?=\\section\*?\{|\\end\{document\}|$)/;
  if (refSectionRegex.test(source)) {
    return {
      updatedSource: source.replace(refSectionRegex, `${bibBlock}\n\n`),
      action: 'inserted-after-section',
    };
  }

  // 4. Insert cleanly before \end{document}
  const endDocIdx = source.lastIndexOf('\\end{document}');
  if (endDocIdx !== -1) {
    const before = source.slice(0, endDocIdx).trimEnd();
    const after = source.slice(endDocIdx);
    return {
      updatedSource: `${before}\n\n${bibBlock}\n\n${after}`,
      action: 'inserted-before-end',
    };
  }

  return {
    updatedSource: `${source.trimEnd()}\n\n${bibBlock}\n`,
    action: 'inserted-before-end',
  };
}

/**
 * Built-in realistic IEEE reference folder sample (control systems + deep learning + PDEs)
 * so users can experience folder extraction, IEEE formatting, and [1]/[2] citation insertion immediately.
 */
export function createSampleReferenceLibrary(): ReferenceItem[] {
  return [
    {
      id: 'sample_ref_1',
      key: 'zhang2024switched',
      entryType: 'article',
      authors: ['Xian-Ming Zhang', 'Qing-Long Han', 'Xiaohua Ge'],
      title: 'Augmented Piecewise Fuzzy Lyapunov–Krasovskii Functional for Switched Vehicle–Driver Systems Under Aperiodic Sampling',
      venue: 'IEEE Trans. Fuzzy Syst.',
      volume: '32',
      issue: '4',
      pages: '1842-1855',
      month: 'Apr.',
      year: '2024',
      doi: '10.1109/TFUZZ.2024.3358120',
      sourceFile: 'references/zhang2024switched.pdf',
    },
    {
      id: 'sample_ref_2',
      key: 'li2021fno',
      entryType: 'inproceedings',
      authors: ['Zongyi Li', 'Nikola Kovachki', 'Kamyar Azizzadenesheli', 'Anima Anandkumar'],
      title: 'Fourier Neural Operator for Parametric Partial Differential Equations',
      venue: 'Proc. Int. Conf. Learn. Represent. (ICLR)',
      pages: '1-16',
      year: '2021',
      arxivId: '2010.08895',
      url: 'https://arxiv.org/abs/2010.08895',
      sourceFile: 'references/li2021fno.bib',
    },
    {
      id: 'sample_ref_3',
      key: 'vaswani2017attention',
      entryType: 'inproceedings',
      authors: ['Ashish Vaswani', 'Noam Shazeer', 'Niki Parmar', 'Jakob Uszkoreit', 'Llion Jones', 'Aidan N. Gomez'],
      title: 'Attention Is All You Need',
      venue: 'Proc. Adv. Neural Inf. Process. Syst. (NeurIPS)',
      pages: '5998-6008',
      year: '2017',
      arxivId: '1706.03762',
      url: 'https://arxiv.org/abs/1706.03762',
      sourceFile: 'references/vaswani2017.ris',
    },
    {
      id: 'sample_ref_4',
      key: 'seuret2013wirtinger',
      entryType: 'article',
      authors: ['Alexandre Seuret', 'Frédéric Gouaisbaut'],
      title: 'Wirtinger-Based Integral Inequality: Application to Time-Delay Systems',
      venue: 'Automatica',
      volume: '49',
      issue: '9',
      pages: '2860-2866',
      month: 'Sep.',
      year: '2013',
      doi: '10.1016/j.automatica.2013.05.030',
      url: 'https://doi.org/10.1016/j.automatica.2013.05.030',
      sourceFile: 'references/seuret2013wirtinger.pdf',
    },
    {
      id: 'sample_ref_5',
      key: 'raissi2019pinn',
      entryType: 'article',
      authors: ['Maziar Raissi', 'Paris Perdikaris', 'George Em Karniadakis'],
      title: 'Physics-Informed Neural Networks: A Deep Learning Framework for Solving Forward and Inverse Problems Involving Nonlinear Partial Differential Equations',
      venue: 'J. Comput. Phys.',
      volume: '378',
      pages: '686-707',
      month: 'Feb.',
      year: '2019',
      doi: '10.1016/j.jcp.2018.10.045',
      url: 'https://doi.org/10.1016/j.jcp.2018.10.045',
      sourceFile: 'references/raissi2019pinn.bib',
    },
  ];
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const MONTH_ABBR = [
  'Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'Jun.',
  'Jul.', 'Aug.', 'Sep.', 'Oct.', 'Nov.', 'Dec.',
];

/**
 * Parse a Crossref REST API (/works/{doi}) JSON message into a ReferenceItem.
 */
export function parseCrossrefWorkJson(
  payload: unknown,
  fallbackDoi: string,
): ReferenceItem | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as { message?: Record<string, unknown> };
  const msg = root.message && typeof root.message === 'object' ? root.message : (payload as Record<string, unknown>);
  if (!msg || typeof msg !== 'object') return null;

  const rawTitle = Array.isArray(msg.title) ? msg.title[0] : msg.title;
  const title = typeof rawTitle === 'string' ? decodeXmlEntities(rawTitle) : '';
  if (!title) return null;

  const authors: string[] = [];
  if (Array.isArray(msg.author)) {
    for (const a of msg.author) {
      if (!a || typeof a !== 'object') continue;
      const rec = a as { given?: string; family?: string; name?: string };
      const full = rec.name
        ? rec.name.trim()
        : [rec.given, rec.family].filter((s) => typeof s === 'string' && s.trim()).join(' ').trim();
      if (full) authors.push(full);
    }
  }
  const finalAuthors = authors.length > 0 ? authors : ['Anonymous'];

  const rawType = typeof msg.type === 'string' ? msg.type.toLowerCase() : '';
  let entryType: ReferenceEntryType = 'article';
  if (rawType.includes('proceedings') || rawType.includes('conference')) {
    entryType = 'inproceedings';
  } else if (rawType.includes('book') || rawType.includes('monograph')) {
    entryType = 'book';
  } else if (rawType.includes('dissertation')) {
    entryType = 'phdthesis';
  } else if (rawType === 'posted-content') {
    entryType = 'misc';
  }

  const containerArr = Array.isArray(msg['container-title']) ? msg['container-title'] : [];
  const shortContainerArr = Array.isArray(msg['short-container-title']) ? msg['short-container-title'] : [];
  const venue =
    (typeof shortContainerArr[0] === 'string' && shortContainerArr[0].trim()) ||
    (typeof containerArr[0] === 'string' && containerArr[0].trim()) ||
    (typeof msg.publisher === 'string' ? msg.publisher.trim() : '');

  const dateObj =
    (msg['published-print'] as { 'date-parts'?: number[][] } | undefined) ||
    (msg['published-online'] as { 'date-parts'?: number[][] } | undefined) ||
    (msg.issued as { 'date-parts'?: number[][] } | undefined) ||
    (msg.created as { 'date-parts'?: number[][] } | undefined);
  const dateParts = dateObj?.['date-parts']?.[0] ?? [];
  const year = dateParts[0] ? String(dateParts[0]) : '';
  const month =
    dateParts[1] && dateParts[1] >= 1 && dateParts[1] <= 12
      ? MONTH_ABBR[dateParts[1] - 1]
      : undefined;

  const doi = typeof msg.DOI === 'string' && msg.DOI.trim() ? msg.DOI.trim() : fallbackDoi;
  const key = generateCitationKey(finalAuthors, year, title);

  return {
    id: `doi_${key}_${Date.now().toString(36)}`,
    key,
    entryType,
    authors: finalAuthors,
    title,
    venue: decodeXmlEntities(venue),
    volume: typeof msg.volume === 'string' && msg.volume.trim() ? msg.volume.trim() : undefined,
    issue: typeof msg.issue === 'string' && msg.issue.trim() ? msg.issue.trim() : undefined,
    pages: typeof msg.page === 'string' && msg.page.trim() ? msg.page.trim() : undefined,
    year,
    month,
    doi,
    url: `https://doi.org/${doi}`,
    sourceFile: `DOI:${doi}`,
  };
}

/**
 * Parse an arXiv Atom API XML response into a ReferenceItem.
 */
export function parseArxivAtomXml(xml: string, fallbackArxivId: string): ReferenceItem | null {
  const entryMatch = xml.match(/<entry>([\s\S]*?)<\/entry>/i);
  if (!entryMatch) return null;
  const entry = entryMatch[1];

  const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
  if (!title || /^error$/i.test(title)) return null;

  const authors: string[] = [];
  const authorRegex = /<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi;
  let am: RegExpExecArray | null;
  while ((am = authorRegex.exec(entry)) !== null) {
    const name = decodeXmlEntities(am[1]);
    if (name) authors.push(name);
  }
  const finalAuthors = authors.length > 0 ? authors : ['Anonymous'];

  const pubMatch = entry.match(/<published>(\d{4})-(\d{2})-/i);
  const year = pubMatch ? pubMatch[1] : '';
  const monthNum = pubMatch ? Number(pubMatch[2]) : 0;
  const month = monthNum >= 1 && monthNum <= 12 ? MONTH_ABBR[monthNum - 1] : undefined;

  const idMatch = entry.match(/<id>[\s\S]*?arxiv\.org\/abs\/([^<\s]+)/i);
  const arxivId = idMatch ? idMatch[1].trim() : fallbackArxivId;

  const doiMatch = entry.match(/<arxiv:doi[^>]*>([\s\S]*?)<\/arxiv:doi>/i);
  const doi = doiMatch ? decodeXmlEntities(doiMatch[1]) : undefined;

  const journalMatch = entry.match(/<arxiv:journal_ref[^>]*>([\s\S]*?)<\/arxiv:journal_ref>/i);
  const journalRef = journalMatch ? decodeXmlEntities(journalMatch[1]) : '';

  const catMatch = entry.match(/<arxiv:primary_category[^>]*term="([^"]+)"/i);
  const primaryCat = catMatch ? catMatch[1] : '';

  const venue = journalRef || (primaryCat ? `arXiv preprint arXiv:${arxivId} [${primaryCat}]` : `arXiv preprint arXiv:${arxivId}`);
  const key = generateCitationKey(finalAuthors, year, title);

  return {
    id: `arxiv_${key}_${Date.now().toString(36)}`,
    key,
    entryType: journalRef ? 'article' : 'misc',
    authors: finalAuthors,
    title,
    venue,
    year,
    month,
    doi,
    arxivId,
    url: `https://arxiv.org/abs/${arxivId}`,
    sourceFile: `arXiv:${arxivId}`,
  };
}


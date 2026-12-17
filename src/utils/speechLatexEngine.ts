/**
 * Pure zero-latency Speech-to-LaTeX engine & hands-free voice command parser.
 * Supports natural Chinese & English spoken math, academic prose dictation,
 * and hands-free LuminaTeX workspace commands.
 */

export type VoiceInputMode = 'math' | 'prose' | 'command';

export interface SpeechMathResult {
  latex: string;
  displayMode: boolean;
  requiredPackages: string[];
  matchedRules: string[];
}

export type VoiceWorkspaceAction =
  | { type: 'compile'; label: string }
  | { type: 'export_pdf'; label: string }
  | { type: 'toggle_zen'; label: string }
  | { type: 'toggle_sync'; label: string }
  | { type: 'next_section'; label: string }
  | { type: 'prev_section'; label: string }
  | { type: 'zoom'; delta: number; label: string }
  | { type: 'set_paper'; paperStyle: 'crisp' | 'ivory' | 'night'; label: string }
  | { type: 'open_math_quickref'; label: string }
  | { type: 'run_ai_check'; label: string }
  | { type: 'jump_line'; line: number; label: string }
  | { type: 'insert_citation'; citationNum: number; label: string }
  | { type: 'insert_section'; title: string; level: 1 | 2; label: string }
  | { type: 'insert_math'; latex: string; requiredPackages: string[]; displayMode: boolean; label: string };

const CHINESE_NUM_MAP: Record<string, string> = {
  零: '0',
  〇: '0',
  一: '1',
  二: '2',
  两: '2',
  三: '3',
  四: '4',
  五: '5',
  六: '6',
  七: '7',
  八: '8',
  九: '9',
  十: '10',
};

function chineseTokenToDigit(token: string): string {
  const t = token.trim();
  if (/^\d+$/.test(t)) return t;
  if (CHINESE_NUM_MAP[t]) return CHINESE_NUM_MAP[t];
  if (t.startsWith('十') && t.length === 2 && CHINESE_NUM_MAP[t[1]]) {
    return `1${CHINESE_NUM_MAP[t[1]]}`;
  }
  if (t.length === 2 && CHINESE_NUM_MAP[t[0]] && t[1] === '十') {
    return `${CHINESE_NUM_MAP[t[0]]}0`;
  }
  if (t.length === 3 && CHINESE_NUM_MAP[t[0]] && t[1] === '十' && CHINESE_NUM_MAP[t[2]]) {
    return `${CHINESE_NUM_MAP[t[0]]}${CHINESE_NUM_MAP[t[2]]}`;
  }
  return t;
}

function normalizeSpokenMathAtom(raw: string): string {
  let s = raw.trim();
  if (!s) return s;
  if (s === '无穷' || s === '无穷大' || /^infinity$/i.test(s)) return '\\infty';
  if (s === '负无穷' || /^minus infinity$/i.test(s)) return '-\\infty';
  if (s === '正无穷') return '+\\infty';
  const mappedDigit = chineseTokenToDigit(s);
  if (mappedDigit !== s) return mappedDigit;
  s = replaceGreekAndSymbols(s);
  return s.trim();
}

const GREEK_REPLACEMENTS: [RegExp, string][] = [
  // Multi-word / uppercase Greek first
  [/大\s*(德尔塔|(?<!\\)\bdelta\b)/gi, '\\Delta'],
  [/大\s*(西格玛|(?<!\\)\bsigma\b)/gi, '\\Sigma'],
  [/大\s*(欧米伽|欧米茄|(?<!\\)\bomega\b)/gi, '\\Omega'],
  [/大\s*(拉姆达|兰姆达|(?<!\\)\blambda\b)/gi, '\\Lambda'],
  [/大\s*(伽马|伽玛|(?<!\\)\bgamma\b)/gi, '\\Gamma'],
  [/大\s*(西塔|(?<!\\)\btheta\b)/gi, '\\Theta'],
  [/大\s*(派|(?<!\\)\bpi\b)/gi, '\\Pi'],
  [/大\s*(菲|fai|(?<!\\)\bphi\b)/gi, '\\Phi'],
  [/大\s*(普西|(?<!\\)\bpsi\b)/gi, '\\Psi'],

  // Lowercase Greek (Chinese phonetic + English with negative lookbehind so \alpha is never doubled)
  [/(阿尔法|阿法|(?<!\\)\balpha\b)/gi, '\\alpha'],
  [/(贝塔|倍塔|(?<!\\)\bbeta\b)/gi, '\\beta'],
  [/(伽马|伽玛|(?<!\\)\bgamma\b)/gi, '\\gamma'],
  [/(德尔塔|(?<!\\)\bdelta\b)/gi, '\\delta'],
  [/(艾普西龙|伊普西龙|(?<!\\)\bepsilon\b|(?<!\\)\bvarepsilon\b)/gi, '\\varepsilon'],
  [/(泽塔|(?<!\\)\bzeta\b)/gi, '\\zeta'],
  [/(艾塔|伊塔|(?<!\\)\beta\b)/gi, '\\eta'],
  [/(西塔|塞塔|(?<!\\)\btheta\b)/gi, '\\theta'],
  [/(卡帕|(?<!\\)\bkappa\b)/gi, '\\kappa'],
  [/(拉姆达|兰姆达|朗达|(?<!\\)\blambda\b)/gi, '\\lambda'],
  [/(缪|(?<!\\)\bmu\b)/gi, '\\mu'],
  [/(纽|(?<!\\)\bnu\b)/gi, '\\nu'],
  [/(克西|(?<!\\)\bxi\b)/gi, '\\xi'],
  [/(圆周率|派|(?<!\\)\bpi\b)/gi, '\\pi'],
  [/(柔|(?<!\\)\brho\b)/gi, '\\rho'],
  [/(西格玛|(?<!\\)\bsigma\b)/gi, '\\sigma'],
  [/(陶|(?<!\\)\btau\b)/gi, '\\tau'],
  [/(菲|法伊|(?<!\\)\bphi\b|(?<!\\)\bvarphi\b)/gi, '\\phi'],
  [/(凯|(?<!\\)\bchi\b)/gi, '\\chi'],
  [/(普西|普赛|(?<!\\)\bpsi\b)/gi, '\\psi'],
  [/(欧米伽|欧米茄|(?<!\\)\bomega\b)/gi, '\\omega'],
];

const SYMBOL_REPLACEMENTS: [RegExp, string][] = [
  // Sets, fields, logic, operators (negative lookbehind prevents re-matching \partial, \nabla, \in, \to, etc.)
  [/(实数集|实数域|(?<!\\)\breal numbers\b)/gi, '\\mathbb{R}'],
  [/(复数集|复数域|(?<!\\)\bcomplex numbers\b)/gi, '\\mathbb{C}'],
  [/(整数集|整数域)/gi, '\\mathbb{Z}'],
  [/(自然数集|自然数域)/gi, '\\mathbb{N}'],
  [/(负无穷大?|(?<!\\)\bminus infinity\b)/gi, '-\\infty'],
  [/(正无穷大?|(?<!\\)\bplus infinity\b)/gi, '+\\infty'],
  [/(无穷大?|(?<!\\)\binfinity\b)/gi, '\\infty'],
  [/(拉普拉斯算子|拉普拉斯|(?<!\\)\blaplacian\b)/gi, '\\nabla^2'],
  [/(梯度算子|梯度|纳布拉|(?<!\\)\bnabla\b|(?<!\\)\bgradient\b)/gi, '\\nabla'],
  [/(偏导数?|偏微分|(?<!\\)\bpartial\b)/gi, '\\partial'],
  [/(全称量词|对于任意|对任意|任意|(?<!\\)\bfor all\b)/gi, '\\forall '],
  [/(存在量词|存在|(?<!\\)\bexists\b)/gi, '\\exists '],
  [/(不属于|(?<!\\)\bnot in\b)/gi, ' \\notin '],
  [/(属于|(?<!\\)\bin\b)/gi, ' \\in '],
  [/(包含于|子集|(?<!\\)\bsubset\b)/gi, ' \\subseteq '],
  [/(并集|(?<!\\)\bunion\b)/gi, ' \\cup '],
  [/(交集|(?<!\\)\bintersection\b)/gi, ' \\cap '],
  [/(空集|(?<!\\)\bempty set\b)/gi, '\\emptyset'],
  [/(当且仅当|充要条件|(?<!\\)\biff\b)/gi, ' \\iff '],
  [/(推出|蕴含|(?<!\\)\bimplies\b)/gi, ' \\implies '],
  [/(趋近于|趋于|映射到|(?<!\\)\bto\b|(?<!\\)\bapproaches\b)/gi, ' \\to '],
  [/(定义为|定义等于)/gi, ' \\triangleq '],
  [/(恒等于|(?<!\\)\bequivalent to\b)/gi, ' \\equiv '],
  [/(约等于|(?<!\\)\bapproximately\b)/gi, ' \\approx '],
  [/(大于等于|不小于|(?<!\\)\bgreater than or equal to\b)/gi, ' \\ge '],
  [/(小于等于|不大于|(?<!\\)\bless than or equal to\b)/gi, ' \\le '],
  [/(不等于|(?<!\\)\bnot equal to\b)/gi, ' \\ne '],
  [/(正负号?|加减|(?<!\\)\bplus or minus\b)/gi, ' \\pm '],
  [/(点乘|(?<!\\)\bdot product\b)/gi, ' \\cdot '],
  [/(叉乘|乘以|乘上|(?<!\\)\btimes\b)/gi, ' \\times '],
  [/(大于|(?<!\\)\bgreater than\b)/gi, ' > '],
  [/(小于|(?<!\\)\bless than\b)/gi, ' < '],
  [/(等于|(?<!\\)\bequals\b)/gi, ' = '],
  [/(加上|加|(?<!\\)\bplus\b)/gi, ' + '],
  [/(减去|减|(?<!\\)\bminus\b)/gi, ' - '],
  [/(省略号|等等)/gi, '\\dots'],

  // Chinese math functions
  [/正弦/g, '\\sin'],
  [/余弦/g, '\\cos'],
  [/正切/g, '\\tan'],
  [/自然对数/g, '\\ln'],
  [/对数/g, '\\log'],
];

const MATH_FUNC_REGEX =
  /(?<!\\)\b(sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|det|max|min|sup|inf|arg)\b/gi;

function replaceGreekOnly(text: string): string {
  let out = text;
  for (const [pattern, replacement] of GREEK_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function replaceGreekAndSymbols(text: string): string {
  let out = replaceGreekOnly(text);
  for (const [pattern, replacement] of SYMBOL_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  out = out.replace(MATH_FUNC_REGEX, (_match: string, fn: string) => `\\${fn.toLowerCase()}`);
  return out;
}

/**
 * Convert natural spoken Chinese / English mathematical speech into clean LaTeX in real time.
 */
export function convertSpeechToLatex(transcript: string): SpeechMathResult {
  const raw = transcript
    .trim()
    .replace(/[。！？，、；：]+$/g, '')
    .replace(/^(请)?(帮我)?(输入|插入|写一个|写|生成)(数学)?(公式|符号)?[:：]?\s*/i, '')
    .trim();

  if (!raw) {
    return { latex: '', displayMode: false, requiredPackages: [], matchedRules: [] };
  }

  const matchedRules: string[] = [];
  const requiredPackages = new Set<string>(['amsmath']);
  let displayMode = false;

  // 1. Complete structural templates (matrices, piecewise, align)
  if (/(二乘二|2\s*[×xX乘]\s*2|二阶).*(方括号|括号)?矩阵/.test(raw)) {
    matchedRules.push('2x2-matrix');
    return {
      latex: '\\begin{bmatrix}\n  a_{11} & a_{12} \\\\\n  a_{21} & a_{22}\n\\end{bmatrix}',
      displayMode: true,
      requiredPackages: ['amsmath'],
      matchedRules,
    };
  }

  if (/(三乘三|3\s*[×xX乘]\s*3|三阶).*(方括号|括号)?矩阵/.test(raw)) {
    matchedRules.push('3x3-matrix');
    return {
      latex:
        '\\begin{bmatrix}\n  a_{11} & a_{12} & a_{13} \\\\\n  a_{21} & a_{22} & a_{23} \\\\\n  a_{31} & a_{32} & a_{33}\n\\end{bmatrix}',
      displayMode: true,
      requiredPackages: ['amsmath'],
      matchedRules,
    };
  }

  if (/^(分段函数|分情况讨论|piecewise)$/i.test(raw)) {
    matchedRules.push('cases');
    return {
      latex: 'f(x) = \\begin{cases}\n  x^2, & x \\ge 0 \\\\\n  -x, & x < 0\n\\end{cases}',
      displayMode: true,
      requiredPackages: ['amsmath'],
      matchedRules,
    };
  }

  if (/^(多行对齐|对齐公式|align)$/i.test(raw)) {
    matchedRules.push('align');
    return {
      latex: '\\begin{align}\n  y &= f(x) \\\\\n    &= g(x)\n\\end{align}',
      displayMode: true,
      requiredPackages: ['amsmath'],
      matchedRules,
    };
  }

  let expr = raw;

  // 2. Spoken Calculus & Big Operator Constructs
  // Partial derivative: "u 对 t 的二阶偏导" / "u 对 t 的偏导" / "偏 u 偏 t"
  expr = expr.replace(
    /([a-zA-Z\\]+)\s*对\s*([a-zA-Z\\]+)\s*的\s*(二阶|2阶)\s*偏导(?:数)?/g,
    (_, num: string, den: string) => {
      displayMode = true;
      matchedRules.push('second-partial');
      return `\\frac{\\partial^2 ${num}}{\\partial ${den}^2}`;
    },
  );
  expr = expr.replace(
    /([a-zA-Z\\]+)\s*对\s*([a-zA-Z\\]+)\s*的\s*偏导(?:数)?/g,
    (_, num: string, den: string) => {
      displayMode = true;
      matchedRules.push('partial-derivative');
      return `\\frac{\\partial ${num}}{\\partial ${den}}`;
    },
  );
  expr = expr.replace(/偏\s*([a-zA-Z])\s*偏\s*([a-zA-Z])/g, (_, num: string, den: string) => {
    displayMode = true;
    matchedRules.push('partial-derivative');
    return `\\frac{\\partial ${num}}{\\partial ${den}}`;
  });

  // Definite integral: "从 0 到 无穷 对 ... 积分" OR "从 a 到 b 积分" OR "积分 从 a 到 b"
  expr = expr.replace(
    /从\s*([^\s到]+)\s*到\s*([^\s的对]+)\s*(?:对\s*(.+?)\s*)?(?:的)?(?:定)?积分/g,
    (_, lower: string, upper: string, body?: string) => {
      displayMode = true;
      matchedRules.push('definite-integral');
      const lo = normalizeSpokenMathAtom(lower);
      const hi = normalizeSpokenMathAtom(upper);
      if (body && body.trim()) {
        return `\\int_{${lo}}^{${hi}} ${body.trim()}\\,\\mathrm{d}x`;
      }
      return `\\int_{${lo}}^{${hi}} `;
    },
  );
  expr = expr.replace(
    /(?:定)?积分\s*从\s*([^\s到]+)\s*到\s*([^\s,，。]+)/g,
    (_, lower: string, upper: string) => {
      displayMode = true;
      matchedRules.push('definite-integral');
      return `\\int_{${normalizeSpokenMathAtom(lower)}}^{${normalizeSpokenMathAtom(upper)}} `;
    },
  );
  expr = expr.replace(/(二重积分|面积分)/g, () => {
    displayMode = true;
    matchedRules.push('double-integral');
    return '\\iint_{\\Omega} ';
  });
  expr = expr.replace(/(环路积分|曲线积分)/g, () => {
    displayMode = true;
    matchedRules.push('contour-integral');
    return '\\oint_{\\partial\\Omega} ';
  });
  expr = expr.replace(/(?:不定)?积分/g, () => {
    displayMode = true;
    return '\\int ';
  });

  // Summation: "求和 i 从 1 到 n" OR "从 i 等于 1 到 n 求和"
  expr = expr.replace(
    /求和\s*([a-zA-Z])\s*从\s*([^\s到]+)\s*到\s*([^\s,，。]+)/g,
    (_, idx: string, lo: string, hi: string) => {
      displayMode = true;
      matchedRules.push('sum');
      return `\\sum_{${idx}=${normalizeSpokenMathAtom(lo)}}^{${normalizeSpokenMathAtom(hi)}} `;
    },
  );
  expr = expr.replace(
    /从\s*([a-zA-Z])\s*(?:等于|=)\s*([^\s到]+)\s*到\s*([^\s求]+)\s*求和/g,
    (_, idx: string, lo: string, hi: string) => {
      displayMode = true;
      matchedRules.push('sum');
      return `\\sum_{${idx}=${normalizeSpokenMathAtom(lo)}}^{${normalizeSpokenMathAtom(hi)}} `;
    },
  );
  expr = expr.replace(/求和/g, () => {
    displayMode = true;
    return '\\sum_{i=1}^{n} ';
  });

  // Limit: "极限 x 趋于 无穷"
  expr = expr.replace(
    /极限\s*([a-zA-Z])\s*(?:趋近于|趋于|to)\s*([^\s,，。]+)/gi,
    (_, v: string, target: string) => {
      displayMode = true;
      matchedRules.push('limit');
      return `\\lim_{${v} \\to ${normalizeSpokenMathAtom(target)}} `;
    },
  );

  // 3. Roots first (so "二 分之 根号 三" -> \frac{\sqrt{3}}{2})
  expr = expr.replace(
    /(三次|3次|立方)根号下?\s*([a-zA-Z0-9一二两三四五六七八九十]+(?:\s*[+\-]\s*[a-zA-Z0-9一二两三四五六七八九十]+)?)/g,
    (_, _n: string, inner: string) => {
      matchedRules.push('cbrt');
      return `\\sqrt[3]{${chineseTokenToDigit(inner.trim())}}`;
    },
  );
  expr = expr.replace(
    /(?:开)?(?:平方)?根号下?\s*([a-zA-Z0-9一二两三四五六七八九十]+(?:\s*[+\-]\s*[a-zA-Z0-9一二两三四五六七八九十]+)?)/g,
    (_, inner: string) => {
      matchedRules.push('sqrt');
      return `\\sqrt{${chineseTokenToDigit(inner.trim())}}`;
    },
  );

  // 4. Fractions: "a 分之 b" -> \frac{b}{a}, "a 除以 b" -> \frac{a}{b}
  expr = expr.replace(
    /(\\sqrt(?:\[\d+\])?\{[^}]+\}|[a-zA-Z0-9一二两三四五六七八九十]+)\s*分之\s*(\\sqrt(?:\[\d+\])?\{[^}]+\}|(?:sin|cos|tan|ln|log)\s+[a-zA-Z0-9]+|[a-zA-Z0-9一二两三四五六七八九十]+)/gi,
    (_, den: string, num: string) => {
      displayMode = true;
      matchedRules.push('fraction');
      return `\\frac{${chineseTokenToDigit(num)}}{${chineseTokenToDigit(den)}}`;
    },
  );
  expr = expr.replace(
    /(\\sqrt(?:\[\d+\])?\{[^}]+\}|[a-zA-Z0-9]+)\s*(?:除以|over)\s*(\\sqrt(?:\[\d+\])?\{[^}]+\}|[a-zA-Z0-9]+)/gi,
    (_, num: string, den: string) => {
      displayMode = true;
      matchedRules.push('fraction');
      return `\\frac{${num}}{${den}}`;
    },
  );

  // 5. Greek letters early so subscripts & exponents bind cleanly (e.g. "阿尔法 下标 i" -> \alpha_i)
  expr = replaceGreekOnly(expr);

  // 6. Bold vectors, norms, hats, dots, expectations
  expr = expr.replace(/(?:粗体|向量)\s*(\\[a-zA-Z]+|[a-zA-Z])/g, (_, v: string) => {
    requiredPackages.add('bm');
    matchedRules.push('bold-vector');
    return `\\bm{${v}}`;
  });
  expr = expr.replace(/(\\[a-zA-Z]+|[a-zA-Z])\s*的?\s*二阶导(?:数)?/g, (_, v: string) => `\\ddot{${v}}`);
  expr = expr.replace(/(\\[a-zA-Z]+|[a-zA-Z])\s*的?\s*一阶导(?:数)?/g, (_, v: string) => `\\dot{${v}}`);
  expr = expr.replace(/(\\[a-zA-Z]+|[a-zA-Z])\s*的?\s*转置/g, (_, v: string) => `${v}^T`);
  expr = expr.replace(/(\\[a-zA-Z]+|[a-zA-Z])\s*的?\s*(?:二|2)?范数/g, (_, v: string) => `\\left\\| ${v} \\right\\|_2`);
  expr = expr.replace(/期望\s*([a-zA-Z](?:\([^)]*\))?)/g, (_, v: string) => {
    requiredPackages.add('amssymb');
    return `\\mathbb{E}\\left[${v}\\right]`;
  });

  // 7. Exponents & subscripts (supports both ASCII variables and \alpha, \sigma, etc.)
  expr = expr.replace(/e\s*的\s*负\s*([a-zA-Z])\s*(?:的)?平方/gi, (_, v: string) => {
    matchedRules.push('exp-neg-sq');
    return `e^{-${v}^2}`;
  });
  expr = expr.replace(/(\\[a-zA-Z]+|[a-zA-Z0-9)\]}])\s*的\s*平方/g, '$1^2');
  expr = expr.replace(/(\\[a-zA-Z]+|[a-zA-Z0-9)\]}])\s*的\s*立方/g, '$1^3');
  expr = expr.replace(
    /(\\[a-zA-Z]+|[a-zA-Z0-9)\]}])\s*的\s*(负)?([a-zA-Z0-9一二两三四五六七八九十]+)\s*次方/g,
    (_, base: string, neg: string | undefined, exp: string) => {
      const cleanExp = `${neg ? '-' : ''}${chineseTokenToDigit(exp)}`;
      return cleanExp.length > 1 ? `${base}^{${cleanExp}}` : `${base}^${cleanExp}`;
    },
  );
  expr = expr.replace(
    /(\\[a-zA-Z]+|[a-zA-Z])\s*下标\s*([a-zA-Z0-9,]+(?:\s*[a-zA-Z0-9])?)/g,
    (_, base: string, sub: string) => {
      const cleanSub = sub.replace(/\s+/g, '');
      return cleanSub.length > 1 ? `${base}_{${cleanSub}}` : `${base}_${cleanSub}`;
    },
  );

  // 8. Remaining sets, relations, operators, and math functions
  expr = replaceGreekAndSymbols(expr);

  // Detect packages needed by resulting LaTeX
  if (/\\(mathbb|triangleq|varnothing|emptyset|preceq|succeq|succ|prec)\b/.test(expr)) {
    requiredPackages.add('amssymb');
  }
  if (/\\bm\b/.test(expr)) {
    requiredPackages.add('bm');
  }

  // Clean up redundant whitespace
  expr = expr.replace(/\s{2,}/g, ' ').trim();

  return {
    latex: expr,
    displayMode,
    requiredPackages: Array.from(requiredPackages),
    matchedRules,
  };
}

/**
 * Convert spoken academic prose dictation into clean LaTeX body text,
 * honoring structural commands ("新建章节 ...", "新起一段", "加粗 ...")
 * and automatically wrapping inline spoken math phrases if indicated.
 */
export function convertSpeechToProseLatex(transcript: string): string {
  let text = transcript.trim();
  if (!text) return '';

  // Structural spoken directives
  const secMatch = text.match(/^(?:新建|插入|添加)(?:一级)?章节[:：]?\s*(.+)$/);
  if (secMatch) {
    const title = secMatch[1].replace(/[。！？]+$/g, '').trim();
    return `\n\\section{${title}}\n`;
  }

  const subSecMatch = text.match(/^(?:新建|插入|添加)(?:二级|子)章节[:：]?\s*(.+)$/);
  if (subSecMatch) {
    const title = subSecMatch[1].replace(/[。！？]+$/g, '').trim();
    return `\n\\subsection{${title}}\n`;
  }

  const itemMatch = text.match(/^(?:插入|添加)?列表项[:：]?\s*(.+)$/);
  if (itemMatch) {
    return `\n  \\item ${itemMatch[1].trim()}`;
  }

  // Inline formatting cues
  text = text
    .replace(/新起一段|换行分段/g, '\n\n')
    .replace(/换行/g, '\n')
    .replace(/加粗\s*[「“"]?([^」”"\s，。；]+)[」”"]?/g, '\\textbf{$1}')
    .replace(/斜体\s*[「“"]?([^」”"\s，。；]+)[」”"]?/g, '\\textit{$1}');

  // Inline spoken math triggers: "公式 ... 结束"
  text = text.replace(/公式\s*(.+?)\s*(?:结束|完毕)/g, (_, inner: string) => {
    const converted = convertSpeechToLatex(inner);
    return converted.latex ? `$${converted.latex}$` : inner;
  });

  return text;
}

/**
 * Parse hands-free LuminaTeX workspace voice commands.
 * Returns null if the transcript does not match a known command.
 */
export function parseVoiceWorkspaceCommand(transcript: string): VoiceWorkspaceAction | null {
  const clean = transcript.trim().replace(/[。！？，、\s]+$/g, '');
  if (!clean) return null;

  if (/^(重新编译|编译一下|立刻编译|立即编译|编译)$/i.test(clean)) {
    return { type: 'compile', label: '重新编译' };
  }
  if (/^(导出\s*pdf|生成\s*pdf|打印\s*pdf)$/i.test(clean)) {
    return { type: 'export_pdf', label: '导出 PDF' };
  }
  if (/^(开启专注|退出专注|切换专注|专注模式)$/i.test(clean)) {
    return { type: 'toggle_zen', label: '切换专注模式' };
  }
  if (/^(开启同步|关闭同步|暂停同步|切换同步|双栏同步)$/i.test(clean)) {
    return { type: 'toggle_sync', label: '切换双栏滚动同步' };
  }
  if (/^(下一节|下一章|下一页|下一张)$/i.test(clean)) {
    return { type: 'next_section', label: '跳转至下一章节' };
  }
  if (/^(上一节|上一章|上一页|上一张)$/i.test(clean)) {
    return { type: 'prev_section', label: '跳转至上一章节' };
  }
  if (/^(放大预览|放大页面|放大)$/i.test(clean)) {
    return { type: 'zoom', delta: 10, label: '放大预览 (+10%)' };
  }
  if (/^(缩小预览|缩小页面|缩小)$/i.test(clean)) {
    return { type: 'zoom', delta: -10, label: '缩小预览 (-10%)' };
  }
  if (/(夜读|夜间纸张|暗色纸张)/.test(clean)) {
    return { type: 'set_paper', paperStyle: 'night', label: '切换为夜读纸张' };
  }
  if (/(宣纸|护眼纸张|暖色纸张)/.test(clean)) {
    return { type: 'set_paper', paperStyle: 'ivory', label: '切换为宣纸色调' };
  }
  if (/(素白|白色纸张|纯白纸张)/.test(clean)) {
    return { type: 'set_paper', paperStyle: 'crisp', label: '切换为素白纸张' };
  }
  if (/(打开)?(数学)?公式速查|宏包速查/.test(clean)) {
    return { type: 'open_math_quickref', label: '打开数学公式宏包速查' };
  }
  if (/(运行|开始|打开)?(AI)?\s*(语法纠错|语法检查|论文润色)/i.test(clean)) {
    return { type: 'run_ai_check', label: '执行 AI 语法纠错' };
  }

  // Jump to line number: "跳转到第 25 行" / "跳到三十行"
  const lineMatch = clean.match(/跳转?(?:到)?第?\s*([0-9一二两三四五六七八九十]+)\s*行/);
  if (lineMatch) {
    const parsedLine = Number(chineseTokenToDigit(lineMatch[1]));
    if (Number.isInteger(parsedLine) && parsedLine >= 1 && parsedLine <= 100000) {
      return { type: 'jump_line', line: parsedLine, label: `跳转至第 ${parsedLine} 行` };
    }
  }

  // Insert citation by number: "插入引用 1" / "引用文献 2"
  const citeMatch = clean.match(/(?:插入|添加)?(?:参考文献|文献|引用)(?:编号)?\s*([0-9一二两三四五六七八九十]+)/);
  if (citeMatch) {
    const num = Number(chineseTokenToDigit(citeMatch[1]));
    if (Number.isInteger(num) && num >= 1 && num <= 500) {
      return { type: 'insert_citation', citationNum: num, label: `插入参考文献 [${num}]` };
    }
  }

  // Insert section / subsection: "新建章节 实验分析"
  const subSecMatch = clean.match(/^(?:新建|插入)(?:子|二级)章节\s*(.+)$/);
  if (subSecMatch && subSecMatch[1].trim()) {
    const title = subSecMatch[1].trim();
    return { type: 'insert_section', title, level: 2, label: `新建子章节「${title}」` };
  }
  const secMatch = clean.match(/^(?:新建|插入)(?:一级)?章节\s*(.+)$/);
  if (secMatch && secMatch[1].trim()) {
    const title = secMatch[1].trim();
    return { type: 'insert_section', title, level: 1, label: `新建章节「${title}」` };
  }

  // Direct math insertion command: "插入公式 ..."
  const mathCmdMatch = clean.match(/^(?:插入|输入)(?:数学)?公式\s*(.+)$/);
  if (mathCmdMatch && mathCmdMatch[1].trim()) {
    const converted = convertSpeechToLatex(mathCmdMatch[1]);
    if (converted.latex) {
      return {
        type: 'insert_math',
        latex: converted.latex,
        requiredPackages: converted.requiredPackages,
        displayMode: converted.displayMode,
        label: `语音插入公式`,
      };
    }
  }

  return null;
}

export const VOICE_MATH_EXAMPLES: { spoken: string; hint: string }[] = [
  { spoken: 'u 对 t 的偏导 等于 c 的平方 拉普拉斯 u', hint: '波动/扩散偏微分方程' },
  { spoken: '从 0 到 无穷 对 e 的负 x 平方 积分', hint: '高斯定积分' },
  { spoken: '求和 i 从 1 到 n 阿尔法 下标 i 乘以 粗体 x', hint: '加权向量求和（自动补 bm）' },
  { spoken: '二乘二矩阵', hint: '方括号矩阵环境' },
  { spoken: '对于任意 艾普西龙 大于 0 存在 德尔塔 大于 0', hint: '分析量词命题' },
  { spoken: '极限 x 趋于 无穷 x 分之 sin x 等于 0', hint: '极限与分式' },
];

export type MathMacroCategory =
  | 'matrices'
  | 'calculus'
  | 'logic'
  | 'control'
  | 'packages';

export interface MathMacroItem {
  id: string;
  category: Exclude<MathMacroCategory, 'packages'>;
  name: string;
  subtitle: string;
  /** LaTeX string rendered cleanly by KaTeX inside the reference card */
  previewLatex: string;
  /** Exact LaTeX snippet inserted at the editor cursor */
  insertLatex: string;
  displayMode: boolean;
  /** Required LaTeX packages for full compilation (checked against preamble) */
  requiredPackages: string[];
  keywords: string[];
}

export interface MathPackageGuide {
  name: string;
  title: string;
  description: string;
  options?: string;
  sampleCommands: string[];
  previewLatex: string;
  keywords: string[];
}

export const MATH_MACRO_CATEGORIES: {
  id: MathMacroCategory;
  label: string;
  shortLabel: string;
  description: string;
}[] = [
  {
    id: 'matrices',
    label: '矩阵与方程组',
    shortLabel: '矩阵方程',
    description: '方括号、圆括号、行列式、分块矩阵、分段函数与多行对齐环境',
  },
  {
    id: 'calculus',
    label: '微积分与算子',
    shortLabel: '微积分',
    description: '偏导、多重积分、极限求和、矩阵迹、范数内积与自定义算子',
  },
  {
    id: 'logic',
    label: '集合逻辑与关系',
    shortLabel: '集合逻辑',
    description: '数域花体、量词、矩阵不等式、蕴含推导与定义等价符号',
  },
  {
    id: 'control',
    label: '控制科研与物理',
    shortLabel: '科研物理',
    description: '矢量粗体、时间导数、估计波浪号、期望概率、标注括号与物理单位',
  },
  {
    id: 'packages',
    label: '导言区宏包速查',
    shortLabel: '宏包速查',
    description: '检测当前文档导言区缺失的常用数学与学术排版宏包，一键补全',
  },
];

export const MATH_MACROS: MathMacroItem[] = [
  // ===================== 矩阵与方程组 =====================
  {
    id: 'mat-bmatrix',
    category: 'matrices',
    name: '方括号矩阵 (bmatrix)',
    subtitle: '最常用的线性代数与状态空间矩阵',
    previewLatex: '\\begin{bmatrix} a_{11} & a_{12} \\\\ a_{21} & a_{22} \\end{bmatrix}',
    insertLatex: '\\begin{bmatrix}\n  a_{11} & a_{12} \\\\\n  a_{21} & a_{22}\n\\end{bmatrix}',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['matrix', 'bmatrix', '矩阵', '方括号', '线性代数'],
  },
  {
    id: 'mat-pmatrix',
    category: 'matrices',
    name: '圆括号矩阵 (pmatrix)',
    subtitle: '适合列向量、雅可比矩阵与变换矩阵',
    previewLatex: '\\begin{pmatrix} x_1 \\\\ x_2 \\\\ \\vdots \\\\ x_n \\end{pmatrix}',
    insertLatex: '\\begin{pmatrix}\n  x_1 \\\\\n  x_2 \\\\\n  \\vdots \\\\\n  x_n\n\\end{pmatrix}',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['matrix', 'pmatrix', '向量', '圆括号', '矩阵'],
  },
  {
    id: 'mat-vmatrix',
    category: 'matrices',
    name: '行列式 (vmatrix)',
    subtitle: '单竖线包围的行列式环境',
    previewLatex: '\\det(A) = \\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix} = ad - bc',
    insertLatex: '\\begin{vmatrix}\n  a & b \\\\\n  c & d\n\\end{vmatrix}',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['det', 'vmatrix', '行列式', '矩阵'],
  },
  {
    id: 'mat-block-lmi',
    category: 'matrices',
    name: '对称分块矩阵 (LMI)',
    subtitle: '控制论与凸优化中常见的对称星号分块矩阵',
    previewLatex: '\\begin{bmatrix} \\Psi_{11} & P B & C^T \\\\ * & -\\gamma I & D^T \\\\ * & * & -\\gamma I \\end{bmatrix} < 0',
    insertLatex: '\\begin{bmatrix}\n  \\Psi_{11} & P B & C^T \\\\\n  * & -\\gamma I & D^T \\\\\n  * & * & -\\gamma I\n\\end{bmatrix} < 0',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['lmi', 'block', '分块矩阵', '对称', '控制'],
  },
  {
    id: 'mat-augmented',
    category: 'matrices',
    name: '增广矩阵 (array)',
    subtitle: '带竖虚线或实线分隔的线性方程增广矩阵',
    previewLatex: '\\left[\\begin{array}{cc|c} a_{11} & a_{12} & b_1 \\\\ a_{21} & a_{22} & b_2 \\end{array}\\right]',
    insertLatex: '\\left[\\begin{array}{cc|c}\n  a_{11} & a_{12} & b_1 \\\\\n  a_{21} & a_{22} & b_2\n\\end{array}\\right]',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['augmented', 'array', '增广矩阵', '分块'],
  },
  {
    id: 'mat-smallmatrix',
    category: 'matrices',
    name: '行内微型矩阵 (smallmatrix)',
    subtitle: '嵌入正文段落而不撑高行距的小矩阵',
    previewLatex: 'M = \\bigl[\\begin{smallmatrix} 1 & 0 \\\\ 0 & -1 \\end{smallmatrix}\\bigr]',
    insertLatex: '\\bigl[\\begin{smallmatrix} 1 & 0 \\\\ 0 & -1 \\end{smallmatrix}\\bigr]',
    displayMode: false,
    requiredPackages: ['amsmath'],
    keywords: ['smallmatrix', '行内矩阵', '小矩阵'],
  },
  {
    id: 'mat-cases',
    category: 'matrices',
    name: '分段函数 (cases)',
    subtitle: '左大括号条件分支定义',
    previewLatex: 'f(x) = \\begin{cases} x^2, & x \\ge 0 \\\\ -x, & x < 0 \\end{cases}',
    insertLatex: 'f(x) = \\begin{cases}\n  x^2, & x \\ge 0 \\\\\n  -x, & x < 0\n\\end{cases}',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['cases', 'piecewise', '分段函数', '方程组'],
  },
  {
    id: 'mat-dcases',
    category: 'matrices',
    name: '行间分式分段 (dcases)',
    subtitle: 'mathtools 增强版，分式与积分保持原尺寸不压扁',
    previewLatex: 'g(t) = \\begin{cases} \\dfrac{1}{1+t^2}, & t > 0 \\\\[6pt] 0, & t \\le 0 \\end{cases}',
    insertLatex: 'g(t) = \\begin{dcases}\n  \\frac{1}{1+t^2}, & t > 0 \\\\\n  0, & t \\le 0\n\\end{dcases}',
    displayMode: true,
    requiredPackages: ['mathtools'],
    keywords: ['dcases', 'mathtools', '分段', '大括号'],
  },
  {
    id: 'mat-align',
    category: 'matrices',
    name: '多行编号对齐 (align)',
    subtitle: '用 & 对齐等号，每行自动生成独立公式编号',
    previewLatex: '\\begin{aligned} \\dot{x}(t) &= A x(t) + B u(t) \\\\ y(t) &= C x(t) + D u(t) \\end{aligned}',
    insertLatex: '\\begin{align}\n  \\dot{x}(t) &= A x(t) + B u(t) \\\\\n  y(t) &= C x(t) + D u(t)\n\\end{align}',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['align', '对齐', '多行公式', '状态方程'],
  },
  {
    id: 'mat-subequations',
    category: 'matrices',
    name: '子编号方程组 (subequations)',
    subtitle: '生成 (1a), (1b) 连续子编号，适合优化问题建模',
    previewLatex: '\\begin{aligned} \\min_{x} &\\quad f_0(x) \\\\ \\text{s.t.} &\\quad g_i(x) \\le 0,\\; i=1,\\dots,m \\end{aligned}',
    insertLatex: '\\begin{subequations}\n\\begin{align}\n  \\min_{x} &\\quad f_0(x) \\\\\n  \\text{s.t.} &\\quad g_i(x) \\le 0, \\quad i = 1, \\dots, m\n\\end{align}\n\\end{subequations}',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['subequations', '优化', '子编号', '方程组'],
  },

  // ===================== 微积分与算子 =====================
  {
    id: 'calc-partial',
    category: 'calculus',
    name: '高阶偏导数',
    subtitle: '支持一阶、二阶与混合偏微分',
    previewLatex: '\\frac{\\partial^2 u}{\\partial t^2} = c^2 \\nabla^2 u',
    insertLatex: '\\frac{\\partial^2 u}{\\partial t^2} = c^2 \\nabla^2 u',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['partial', '偏导', '拉普拉斯', '微积分', 'pde'],
  },
  {
    id: 'calc-integral',
    category: 'calculus',
    name: '定积分与微分算子',
    subtitle: '规范正体 d 与上下限排版',
    previewLatex: '\\int_{t-h}^{t} x^T(s) Q x(s)\\,\\mathrm{d}s',
    insertLatex: '\\int_{t-h}^{t} x^T(s) Q x(s)\\,\\mathrm{d}s',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['int', 'integral', '积分', '定积分', 'lyapunov'],
  },
  {
    id: 'calc-double-int',
    category: 'calculus',
    name: '二重与环路积分',
    subtitle: '面积分、体积分与闭环路径积分',
    previewLatex: '\\iint_{\\Omega} \\nabla \\cdot \\mathbf{F}\\,\\mathrm{d}S = \\oint_{\\partial\\Omega} \\mathbf{F} \\cdot \\mathrm{d}\\mathbf{r}',
    insertLatex: '\\iint_{\\Omega} \\nabla \\cdot \\mathbf{F}\\,\\mathrm{d}S = \\oint_{\\partial\\Omega} \\mathbf{F} \\cdot \\mathrm{d}\\mathbf{r}',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['iint', 'oint', '二重积分', '曲线积分', '高斯公式'],
  },
  {
    id: 'calc-sum-prod',
    category: 'calculus',
    name: '多重求和与连乘',
    subtitle: '带上下标约束条件的求和/连乘记号',
    previewLatex: '\\sum_{i=1}^{r} \\eta_i(t) A_i, \\quad \\prod_{k=1}^{n} \\lambda_k',
    insertLatex: '\\sum_{i=1}^{r} \\eta_i(t) A_i',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['sum', 'prod', '求和', '连乘', '级数'],
  },
  {
    id: 'calc-lim-argmax',
    category: 'calculus',
    name: '极限与 argmax 算子',
    subtitle: '下标置于正下方的规范优化算子',
    previewLatex: '\\theta^* = \\operatorname*{arg\\,max}_{\\theta \\in \\Theta} \\lim_{N \\to \\infty} \\frac{1}{N} \\sum_{i=1}^N \\ell(x_i;\\theta)',
    insertLatex: '\\theta^* = \\operatorname*{arg\\,max}_{\\theta \\in \\Theta} \\mathcal{J}(\\theta)',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['lim', 'argmax', 'argmin', '极限', '优化'],
  },
  {
    id: 'calc-norm-inner',
    category: 'calculus',
    name: '范数与内积',
    subtitle: '自适应伸缩双竖线范数与尖括号内积',
    previewLatex: '\\left\\| e(t) \\right\\|_{L_2} \\le \\gamma \\left\\| w(t) \\right\\|_{L_2}, \\quad \\langle x, y \\rangle',
    insertLatex: '\\left\\| e(t) \\right\\|_{L_2} \\le \\gamma \\left\\| w(t) \\right\\|_{L_2}',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['norm', 'inner', '范数', '内积', 'L2'],
  },
  {
    id: 'calc-sym-col',
    category: 'calculus',
    name: '控制算子 Sym / col / diag',
    subtitle: '矩阵对称化、列堆叠与分块对角算子',
    previewLatex: '\\operatorname{Sym}\\{P A\\} = P A + A^T P, \\quad \\operatorname{diag}\\{Q_1, Q_2\\}',
    insertLatex: '\\operatorname{Sym}\\{P A\\}',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['sym', 'col', 'diag', 'tr', '算子', '矩阵'],
  },
  {
    id: 'calc-stackrel',
    category: 'calculus',
    name: '带上下标注的推导箭头',
    subtitle: '在箭头上方或下方标注定理依据与收敛条件',
    previewLatex: 'X_n \\xrightarrow[n \\to \\infty]{\\text{a.s.}} X',
    insertLatex: 'X_n \\xrightarrow[n \\to \\infty]{\\text{a.s.}} X',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['xrightarrow', '箭头', '收敛', '标注'],
  },

  // ===================== 集合逻辑与关系 =====================
  {
    id: 'logic-fields',
    category: 'logic',
    name: '黑板粗体数域 (mathbb)',
    subtitle: '实数、复数、整数、自然数与期望符号',
    previewLatex: '\\mathbb{R}^{n \\times m},\\; \\mathbb{C},\\; \\mathbb{Z}_+,\\; \\mathbb{N},\\; \\mathbb{S}_+^n',
    insertLatex: '\\mathbb{R}^{n \\times m}',
    displayMode: false,
    requiredPackages: ['amssymb'],
    keywords: ['mathbb', '实数', '复数', '数域', '黑板粗体'],
  },
  {
    id: 'logic-mathcal',
    category: 'logic',
    name: '花体空间与泛函 (mathcal)',
    subtitle: '拉格朗日量、希尔伯特空间、复杂度与集合族',
    previewLatex: '\\mathcal{L},\\; \\mathcal{H}_\\infty,\\; \\mathcal{O}(n \\log n),\\; \\mathcal{F}',
    insertLatex: '\\mathcal{L}',
    displayMode: false,
    requiredPackages: ['amsmath'],
    keywords: ['mathcal', '花体', '空间', '泛函', '复杂度'],
  },
  {
    id: 'logic-quantifiers',
    category: 'logic',
    name: '全称与存在量词',
    subtitle: '逻辑命题、集合归属与子集关系',
    previewLatex: '\\forall \\varepsilon > 0,\\; \\exists \\delta > 0 \\text{ s.t. } x \\in \\Omega \\subseteq \\mathbb{R}^n',
    insertLatex: '\\forall \\varepsilon > 0,\\; \\exists \\delta > 0',
    displayMode: false,
    requiredPackages: ['amssymb'],
    keywords: ['forall', 'exists', '量词', '逻辑', '集合'],
  },
  {
    id: 'logic-implies',
    category: 'logic',
    name: '蕴含与充要条件',
    subtitle: '双线推导箭头与当且仅当关系',
    previewLatex: 'P \\succ 0 \\iff x^T P x > 0 \\implies \\dot{V} < 0',
    insertLatex: 'P \\succ 0 \\iff x^T P x > 0',
    displayMode: false,
    requiredPackages: ['amsmath', 'amssymb'],
    keywords: ['implies', 'iff', '蕴含', '充要', '正定'],
  },
  {
    id: 'logic-def-eq',
    category: 'logic',
    name: '定义等于与近似关系',
    subtitle: '三角形定义符、冒号定义符与渐近等价',
    previewLatex: '\\triangleq,\\quad :=,\\quad \\approx,\\quad \\equiv,\\quad \\propto',
    insertLatex: '\\triangleq',
    displayMode: false,
    requiredPackages: ['amssymb'],
    keywords: ['triangleq', 'coloneqq', '定义', '等于', '近似'],
  },
  {
    id: 'logic-set-ops',
    category: 'logic',
    name: '集合并交差与空集',
    subtitle: '集合运算与补集记号',
    previewLatex: 'A \\cup B,\\quad A \\cap B,\\quad A \\setminus B,\\quad \\emptyset',
    insertLatex: 'A \\cup B \\setminus C',
    displayMode: false,
    requiredPackages: ['amssymb'],
    keywords: ['cup', 'cap', 'emptyset', '集合', '并集', '交集'],
  },

  // ===================== 控制科研与物理 =====================
  {
    id: 'ctrl-bm',
    category: 'control',
    name: '斜体粗体向量/希腊字母 (bm)',
    subtitle: '比 mathbf 更适合粗体希腊字母与斜体向量',
    previewLatex: '\\boldsymbol{x}(t),\\; \\boldsymbol{\\theta},\\; \\boldsymbol{\\Psi}_{p,ij}',
    insertLatex: '\\bm{x}(t),\\; \\bm{\\theta}',
    displayMode: false,
    requiredPackages: ['bm'],
    keywords: ['bm', 'bold', '向量', '粗体', '希腊字母'],
  },
  {
    id: 'ctrl-accents',
    category: 'control',
    name: '时间导数与估计/误差帽',
    subtitle: '一二阶时间导数、观测器估计值与误差波浪号',
    previewLatex: '\\dot{x},\\; \\ddot{x},\\; \\widehat{\\theta},\\; \\widetilde{e},\\; \\overline{\\gamma},\\; \\underline{d}',
    insertLatex: '\\dot{x}(t),\\; \\widehat{\\theta},\\; \\widetilde{e}',
    displayMode: false,
    requiredPackages: ['amsmath'],
    keywords: ['dot', 'hat', 'tilde', 'bar', '导数', '估计', '控制'],
  },
  {
    id: 'ctrl-expectation',
    category: 'control',
    name: '随机期望、条件概率与方差',
    subtitle: '随机系统与机器学习论文高频表达式',
    previewLatex: '\\mathbb{E}\\left[ \\dot{V}(x_t) \\mid \\mathcal{F}_t \\right] \\le -2\\alpha \\mathbb{E}\\left[ V(x_t) \\right]',
    insertLatex: '\\mathbb{E}\\left[ \\dot{V}(x_t) \\mid \\mathcal{F}_t \\right] \\le -2\\alpha \\mathbb{E}\\left[ V(x_t) \\right]',
    displayMode: true,
    requiredPackages: ['amsmath', 'amssymb'],
    keywords: ['expectation', '期望', '概率', '随机', '马尔可夫'],
  },
  {
    id: 'ctrl-underbrace',
    category: 'control',
    name: '下括号物理含义标注 (underbrace)',
    subtitle: '对长公式各项添加清晰的物理或数学注释',
    previewLatex: '\\underbrace{A x(t)}_{\\text{系统动态}} + \\underbrace{B u(t)}_{\\text{控制输入}} + \\underbrace{D w(t)}_{\\text{外部扰动}}',
    insertLatex: '\\underbrace{A x(t)}_{\\text{系统动态}} + \\underbrace{B u(t)}_{\\text{控制输入}}',
    displayMode: true,
    requiredPackages: ['amsmath'],
    keywords: ['underbrace', 'overbrace', '括号', '标注', '注释'],
  },
  {
    id: 'ctrl-braket',
    category: 'control',
    name: '量子力学狄拉克 Bra-Ket',
    subtitle: '物理与量子计算态矢、投影与期待值',
    previewLatex: '\\langle \\psi | \\hat{H} | \\phi \\rangle = E \\langle \\psi | \\phi \\rangle',
    insertLatex: '\\langle \\psi | \\hat{H} | \\phi \\rangle',
    displayMode: true,
    requiredPackages: ['physics'],
    keywords: ['braket', 'quantum', 'physics', '量子', '物理'],
  },
  {
    id: 'ctrl-siunitx',
    category: 'control',
    name: '国际单位制规范排版 (siunitx)',
    subtitle: '正体单位与数字间自动插入细空格',
    previewLatex: 'g = 9.81\\,\\mathrm{m/s^2}, \\quad f_s = 100\\,\\mathrm{kHz}',
    insertLatex: 'g = \\SI{9.81}{m/s^2}',
    displayMode: false,
    requiredPackages: ['siunitx'],
    keywords: ['siunitx', 'SI', '单位', '物理', '工程'],
  },
];

export const MATH_PACKAGE_GUIDES: MathPackageGuide[] = [
  {
    name: 'amsmath',
    title: 'AMS 核心数学排版宏包',
    description: '提供 align、gather、bmatrix、cases、\\text、\\operatorname 等现代论文必备数学环境。',
    sampleCommands: ['\\begin{align}', '\\begin{bmatrix}', '\\begin{cases}', '\\operatorname{}'],
    previewLatex: '\\begin{aligned} \\mathcal{J} &= \\int_0^T \\|x\\|_Q^2\\,\\mathrm{d}t \\end{aligned}',
    keywords: ['amsmath', '核心', '公式', '矩阵', '对齐'],
  },
  {
    name: 'amssymb',
    title: 'AMS 扩展数学符号库',
    description: '提供 \\mathbb（黑板粗体）、\\triangleq、\\preceq、\\succ、\\varnothing 等数百个高频符号。',
    sampleCommands: ['\\mathbb{R}', '\\triangleq', '\\succeq', '\\varnothing'],
    previewLatex: '\\mathbb{R}^n \\ni x \\triangleq \\arg\\min f(x)',
    keywords: ['amssymb', '符号', '黑板粗体', '数域'],
  },
  {
    name: 'mathtools',
    title: 'amsmath 超集与精密微调工具',
    description: '自动加载 amsmath，新增 dcases、\\coloneqq、\\DeclarePairedDelimiter、带星号矩阵对齐与超长公式折行。',
    sampleCommands: ['\\begin{dcases}', '\\coloneqq', '\\begin{bmatrix*}[r]', '\\smashoperator'],
    previewLatex: 'f(x) \\coloneqq \\begin{cases} \\dfrac{1}{x}, & x > 0 \\\\ 0, & x \\le 0 \\end{cases}',
    keywords: ['mathtools', 'dcases', 'coloneqq', '微调'],
  },
  {
    name: 'bm',
    title: '智能数学粗体宏包 (Bold Math)',
    description: '无需改变斜体字形即可加粗任意希腊字母、向量与算子（\\bm{\\theta}），比 \\mathbf 更规范。',
    sampleCommands: ['\\bm{x}', '\\bm{\\theta}', '\\bm{\\Sigma}', '\\bm{\\nabla}'],
    previewLatex: '\\boldsymbol{x}(t) = \\boldsymbol{\\Phi}(t,t_0)\\boldsymbol{x}_0',
    keywords: ['bm', 'bold', '粗体', '向量', '希腊字母'],
  },
  {
    name: 'amsthm',
    title: '定理、引理与证明环境',
    description: '提供可自定义的 theorem / lemma / remark / assumption / proof 环境及句末 QED 符号。',
    sampleCommands: ['\\newtheorem{theorem}{Theorem}', '\\begin{proof}', '\\qedhere'],
    previewLatex: '\\text{Theorem 1: } \\dot{V}(x) < 0 \\implies \\text{GES } \\square',
    keywords: ['amsthm', 'theorem', 'lemma', 'proof', '定理', '证明'],
  },
  {
    name: 'physics',
    title: '物理与微分快捷宏包',
    description: '极简语法书写常微分 \\dv{y}{x}、偏微分 \\pdv{u}{t}、自适应括号 \\qty() 与量子态 \\bra{}\\ket{}。',
    sampleCommands: ['\\dv{y}{x}', '\\pdv{u}{t}', '\\qty(...)', '\\braket{a}{b}'],
    previewLatex: '\\frac{\\mathrm{d}y}{\\mathrm{d}x},\\; \\frac{\\partial u}{\\partial t},\\; \\langle \\psi | \\phi \\rangle',
    keywords: ['physics', 'dv', 'pdv', '物理', '微分', '量子'],
  },
  {
    name: 'siunitx',
    title: 'SI 国际单位制与科学计数法',
    description: '自动格式化数值、不确定度、表格小数点对齐与国际标准物理单位。',
    sampleCommands: ['\\SI{9.81}{m/s^2}', '\\num{1.23e-4}', '\\ang{45}'],
    previewLatex: '1.23 \\times 10^{-4}\\,\\mathrm{rad/s}',
    keywords: ['siunitx', '单位', '表格', '小数点', '物理'],
  },
  {
    name: 'algorithm2e',
    title: '伪代码与算法框图宏包',
    description: 'IEEE / 计算机顶会常用浮动算法块，支持带行号、输入输出、循环与条件缩进。',
    options: 'ruled,vlined',
    sampleCommands: ['\\begin{algorithm}', '\\KwIn{}', '\\KwOut{}', '\\While{}{}'],
    previewLatex: '\\text{Algorithm 1: } x_{k+1} \\leftarrow x_k - \\alpha \\nabla f(x_k)',
    keywords: ['algorithm2e', '伪代码', '算法', '计算机'],
  },
  {
    name: 'booktabs',
    title: '三线表学术排版宏包',
    description: '提供 \\toprule、\\midrule、\\bottomrule，打造期刊级专业学术三线表格。',
    sampleCommands: ['\\toprule', '\\midrule', '\\bottomrule', '\\cmidrule'],
    previewLatex: '\\begin{array}{lcc} \\hline \\text{Method} & \\text{MSE} & \\text{Time} \\\\ \\hline \\text{Ours} & \\mathbf{0.012} & 4.2\\,\\text{ms} \\\\ \\hline \\end{array}',
    keywords: ['booktabs', '三线表', '表格', '论文'],
  },
];

/** Quick-tap Stream Deck tiles for the Phone-to-Desktop remote controller */
export interface RemoteMacroTile {
  id: string;
  label: string;
  previewLatex: string;
  insertLatex: string;
  requiredPackages: string[];
}

export const REMOTE_STREAM_DECK_TILES: RemoteMacroTile[] = [
  {
    id: 'tile-frac',
    label: '分式',
    previewLatex: '\\frac{a}{b}',
    insertLatex: '\\frac{a}{b}',
    requiredPackages: ['amsmath'],
  },
  {
    id: 'tile-sum',
    label: '求和',
    previewLatex: '\\sum_{i=1}^{n}',
    insertLatex: '\\sum_{i=1}^{n} ',
    requiredPackages: ['amsmath'],
  },
  {
    id: 'tile-int',
    label: '定积分',
    previewLatex: '\\int_{a}^{b}',
    insertLatex: '\\int_{a}^{b} f(x)\\,\\mathrm{d}x',
    requiredPackages: ['amsmath'],
  },
  {
    id: 'tile-partial',
    label: '偏导',
    previewLatex: '\\frac{\\partial u}{\\partial t}',
    insertLatex: '\\frac{\\partial u}{\\partial t}',
    requiredPackages: ['amsmath'],
  },
  {
    id: 'tile-bmatrix',
    label: '方阵',
    previewLatex: '\\bigl[\\begin{smallmatrix} a & b \\\\ c & d \\end{smallmatrix}\\bigr]',
    insertLatex: '\\begin{bmatrix}\n  a & b \\\\\n  c & d\n\\end{bmatrix}',
    requiredPackages: ['amsmath'],
  },
  {
    id: 'tile-cases',
    label: '分段',
    previewLatex: '\\begin{cases} a \\\\ b \\end{cases}',
    insertLatex: '\\begin{cases}\n  x^2, & x \\ge 0 \\\\\n  -x, & x < 0\n\\end{cases}',
    requiredPackages: ['amsmath'],
  },
  {
    id: 'tile-align',
    label: '对齐组',
    previewLatex: 'a &= b',
    insertLatex: '\\begin{align}\n  y &= f(x) \\\\\n    &= g(x)\n\\end{align}',
    requiredPackages: ['amsmath'],
  },
  {
    id: 'tile-norm',
    label: '范数',
    previewLatex: '\\|x\\|_2',
    insertLatex: '\\left\\| x \\right\\|_{2}',
    requiredPackages: ['amsmath'],
  },
  {
    id: 'tile-real',
    label: '实数域',
    previewLatex: '\\mathbb{R}^n',
    insertLatex: '\\mathbb{R}^n',
    requiredPackages: ['amssymb'],
  },
  {
    id: 'tile-bm',
    label: '粗体向量',
    previewLatex: '\\boldsymbol{x}',
    insertLatex: '\\bm{x}',
    requiredPackages: ['bm'],
  },
  {
    id: 'tile-forall',
    label: '量词',
    previewLatex: '\\forall x \\in',
    insertLatex: '\\forall x \\in \\mathbb{R}^n',
    requiredPackages: ['amssymb'],
  },
  {
    id: 'tile-iff',
    label: '充要',
    previewLatex: '\\iff',
    insertLatex: ' \\iff ',
    requiredPackages: ['amsmath'],
  },
  {
    id: 'tile-expect',
    label: '期望',
    previewLatex: '\\mathbb{E}[\\cdot]',
    insertLatex: '\\mathbb{E}\\left[ X \\right]',
    requiredPackages: ['amssymb'],
  },
  {
    id: 'tile-dot',
    label: '时间导数',
    previewLatex: '\\dot{x}(t)',
    insertLatex: '\\dot{x}(t)',
    requiredPackages: ['amsmath'],
  },
  {
    id: 'tile-eqref',
    label: '引用公式',
    previewLatex: '(1)',
    insertLatex: '\\eqref{eq:}',
    requiredPackages: ['amsmath'],
  },
  {
    id: 'tile-cite',
    label: '引用文献',
    previewLatex: '[1]',
    insertLatex: '\\cite{}',
    requiredPackages: [],
  },
];

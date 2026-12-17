export interface LatexTemplate {
  id: string;
  name: string;
  category: 'academic' | 'thesis' | 'presentation' | 'personal';
  categoryLabel: string;
  description: string;
  engineHint: string;
  content: string;
}

export const LATEX_TEMPLATES: LatexTemplate[] = [
  {
    id: 'ctex-journal',
    name: '中文核心期刊论文',
    category: 'academic',
    categoryLabel: '学术期刊',
    description: '标准 CTeX 排版规范，内置摘要、中英数学公式推导、三线表、定理证明与参考文献。',
    engineHint: 'XeLaTeX · CTeX',
    content: `\\documentclass[UTF8]{ctexart}
\\usepackage{amsmath, amssymb, booktabs}

\\title{基于自适应傅里叶神经算子的偏微分方程高效求解}
\\author{林知行 \\and 苏婉清 \\\\ 清华大学交叉信息研究院}
\\date{\\today}

\\begin{document}
\\maketitle

\\begin{abstract}
偏微分方程（PDE）在流体力学、量子演化与气候模拟中占据核心地位。本文提出一种融合频域注意力机制的自适应傅里叶神经算子架构，在保证数值稳定性的同时，将高维非线性方程的推理延迟降低了 $64.8\\%$。数值实验表明，该方法在 Navier-Stokes 湍流基准测试上取得了显著优于传统有限元与基准神经算子的泛化精度。
\\keywords{神经算子；傅里叶变换；偏微分方程；科学计算；深度学习}
\\end{abstract}

\\section{引言}
在连续物理系统的数值建模中，经典有限差分法与有限元法往往需要极细的时空网格划分，导致计算复杂度随维度呈指数级增长 \\cite{li2021fno}。神经算子通过在无限维函数空间之间建立直接映射，为实时物理仿真提供了全新范式。

考虑定义在有界区域 $\\Omega \\subset \\mathbb{R}^d$ 上的非线性偏微分方程初值问题：
\\begin{equation}
\\label{eq:pde}
\\frac{\\partial u}{\\partial t} + \\mathcal{L}u + \\mathcal{N}(u) = f(x, t), \\quad (x, t) \\in \\Omega \\times (0, T]
\\end{equation}
其中 $\\mathcal{L}$ 为线性耗散算子，$\\mathcal{N}(\\cdot)$ 为非线性对流项，$f(x, t)$ 表示外部强迫源。

\\section{频域神经算子架构}
\\subsection{积分核的谱空间分解}
受卷积定理启发，我们在每一隐层 $v_l(x)$ 上引入谱积分算子 $\\mathcal{K}_l$：
\\begin{align}
\\label{eq:fno_layer}
v_{l+1}(x) &= \\sigma\\Big( W_l v_l(x) + \\mathcal{F}^{-1}\\big( R_\\phi \\cdot \\mathcal{F}(v_l) \\big)(x) \\Big) \\\\
\\mathcal{F}(v)(k) &= \\int_{\\Omega} v(x) e^{-2\\pi i \\langle x, k \\rangle}\\,dx
\\end{align}
其中 $\\sigma(\\cdot)$ 为平滑激活函数，$R_\\phi$ 为截断频率 $k_{\\max}$ 内的可学习复值权重张量。

\\begin{theorem}[谱近似误差上界]
设目标解算子 $\\mathcal{G}^\\dagger : H^s(\\Omega) \\to H^s(\\Omega)$ 为 Lipschitz 连续映射，则存在宽度与深度多项式有界的频域神经算子 $\\mathcal{G}_\\theta$，使得对于任意 $\\varepsilon > 0$，满足
$$\\sup_{a \\in \\mathcal{A}} \\| \\mathcal{G}^\\dagger(a) - \\mathcal{G}_\\theta(a) \\|_{L^2(\\Omega)} < \\varepsilon.$$
\\end{theorem}

\\begin{proof}
由式 \\eqref{eq:fno_layer} 及 Parseval 恒等式，频域截断误差以 $\\mathcal{O}(k_{\\max}^{-s})$ 速率衰减，结合通用逼近定理即可证得全局 $L^2$ 一致收敛性。
\\end{proof}

\\section{数值实验与性能对比}
表 \\ref{tab:benchmark} 汇总了在二维不可压缩 Navier-Stokes 方程（黏度 $\\nu = 10^{-4}$）上的相对 $L^2$ 误差与单步推理耗时。

\\begin{table}
\\caption{不同求解器在二维湍流数据集上的精度与效率对比}
\\label{tab:benchmark}
\\begin{tabular}{lccc}
\\toprule
求解方法 & 相对 $L^2$ 误差 & 单步耗时 (ms) & 显存占用 (GB) \\\\
\\midrule
传统谱方法 (FEM-256) & $0.0084$ & $142.6$ & $4.8$ \\\\
U-Net 物理网络 & $0.0412$ & $11.4$ & $2.1$ \\\\
标准 FNO-2D & $0.0156$ & $8.9$ & $1.9$ \\\\
\\textbf{本文自适应算子} & \\textbf{0.0091} & \\textbf{5.2} & \\textbf{1.6} \\\\
\\bottomrule
\\end{tabular}
\\end{table}

\\subsection{核心结论}
\\begin{itemize}
\\item \\textbf{精度突破}：在仅保留前 $24$ 阶低频模态的条件下，相对误差较标准 FNO 下降 $41.7\\%$。
\\item \\textbf{网格无关性}：训练于 $64 \\times 64$ 分辨率的模型可直接零样本迁移至 $256 \\times 256$ 精细网格。
\\end{itemize}

\\begin{thebibliography}{9}
\\bibitem{li2021fno} Zongyi Li, Nikola Kovachki, Kamyar Azizzadenesheli, et al. Fourier Neural Operator for Parametric Partial Differential Equations. \\textit{ICLR}, 2021.
\\bibitem{lu2021deeponet} Lu Lu, Pengzhan Jin, Guofei Pang, et al. Learning nonlinear operators via DeepONet based on the universal approximation theorem of operators. \\textit{Nature Machine Intelligence}, 2021.
\\end{thebibliography}

\\end{document}`,
  },
  {
    id: 'ieee-paper',
    name: 'IEEE 双栏科研论文',
    category: 'academic',
    categoryLabel: '国际会议',
    description: '经典 IEEEtran 双栏学术排版风格，适用于 CVPR、NeurIPS、ICML 与 IEEE 期刊投稿。',
    engineHint: 'pdfLaTeX · IEEEtran',
    content: `\\documentclass[conference,twocolumn]{IEEEtran}
\\usepackage{amsmath, amssymb, booktabs}

\\title{Sparse Spectral Attention for Long-Horizon Physical Simulation}
\\author{Zhi-Xing Lin \\and Elena Vance \\\\ Department of Computer Science}
\\date{December 2026}

\\begin{document}
\\maketitle

\\begin{abstract}
Long-horizon physical modeling suffers from cumulative autoregressive drift and quadratic attention overhead. We introduce \\textbf{Sparse Spectral Attention (SSA)}, a hybrid time-frequency transformer layer that achieves $\\mathcal{O}(N \\log N)$ complexity while preserving conservation invariants across $10^3$ rollout steps.
\\keywords{Transformers, Spectral Methods, Conservation Laws, Scientific ML}
\\end{abstract}

\\section{Introduction}
Modern neural simulators must simultaneously resolve sharp local shocks and global wave propagation \\cite{vaswani2017}. Standard dot-product attention scales quadratically with spatial tokens $N$, limiting real-time deployment on high-resolution 3D grids.

\\section{Methodology}
Given input state embeddings $X \\in \\mathbb{R}^{N \\times d}$, we project queries and keys into the discrete cosine domain and apply top-$k$ spectral gating:
\\begin{equation}
\\label{eq:ssa}
\\text{SSA}(X) = \\mathcal{F}^{-1}\\!\\left(\\text{softmax}\\left(\\frac{\\hat{Q}\\hat{K}^\\top}{\\sqrt{d_k}}\\right) \\odot M_k \\, \\hat{V}\\right)
\\end{equation}
where $M_k$ selects the dominant $k$ energy modes. To guarantee discrete energy stability, we add a symplectic residual step:
\\begin{align}
p_{t+\\frac{1}{2}} &= p_t - \\frac{\\Delta t}{2} \\nabla_q H_\\theta(q_t, p_t) \\\\
q_{t+1} &= q_t + \\Delta t \\, \\nabla_p H_\\theta(q_t, p_{t+\\frac{1}{2}})
\\end{align}

\\section{Experimental Results}
As shown in Table \\ref{tab:ieee}, SSA consistently outperforms dense baselines on 1000-step energy drift while running $3.4\\times$ faster.

\\begin{table}
\\caption{1000-Step Rollout Error and Throughput}
\\label{tab:ieee}
\\begin{tabular}{lcr}
\\toprule
Model & Energy Drift & FPS \\\\
\\midrule
Dense ViT & $1.84 \\times 10^{-2}$ & 28.4 \\\\
GraphNet & $6.21 \\times 10^{-3}$ & 41.2 \\\\
\\textbf{SSA (Ours)} & $\\mathbf{8.90 \\times 10^{-4}}$ & \\textbf{96.5} \\\\
\\bottomrule
\\end{tabular}
\\end{table}

\\begin{thebibliography}{9}
\\bibitem{vaswani2017} A. Vaswani et al., "Attention Is All You Need," \\textit{NeurIPS}, 2017.
\\end{thebibliography}

\\end{document}`,
  },
  {
    id: 'math-modeling',
    name: '数学建模竞赛论文',
    category: 'academic',
    categoryLabel: '竞赛论文',
    description: '专为全国大学生数学建模（CUMCM）与美赛（MCM/ICM）打造，含符号说明、假设与规划模型。',
    engineHint: 'XeLaTeX · CUMCM',
    content: `\\documentclass[UTF8]{ctexart}
\\usepackage{amsmath, amssymb, booktabs}

\\title{多能互补微电网的鲁棒经济调度与碳排放优化模型}
\\author{全国大学生数学建模竞赛参赛队}
\\date{\\today}

\\begin{document}
\\maketitle

\\begin{abstract}
针对风光新能源出力的强随机性与负荷峰谷差波动问题，本文建立了面向区域综合能源系统的\\textbf{两阶段分布鲁棒优化模型}。首先基于核密度估计刻画新能源出力不确定集，其次构建以综合运行成本与碳排放量最小化为目标的多目标混合整数规划，并采用列与约束生成（C\\&CG）算法求解。算例结果显示，本文方案可将弃风弃光率由 $14.3\\%$ 降至 $2.1\\%$，日均碳排放减少 $18.6\\%$。
\\keywords{数学建模；分布鲁棒优化；微电网调度；混合整数规划；碳中和}
\\end{abstract}

\\section{问题重述与模型假设}
为聚焦核心物理规律并保证模型可解性，提出如下合理假设：
\\begin{enumerate}
\\item 调度周期 $T = 24$ 小时，以 $\\Delta t = 1$ 小时作为离散时间步长，时段内功率视为恒定。
\\item 储能系统充放电效率 $\\eta_c, \\eta_d$ 为常数，且不考虑极端故障停机情形。
\\item 碳交易价格遵循阶梯式累进定价机制。
\\end{enumerate}

\\section{符号说明}
\\begin{table}
\\caption{主要数学符号与物理含义}
\\begin{tabular}{lll}
\\toprule
符号 & 物理含义 & 单位 \\\\
\\midrule
$P^{\\text{pv}}_t, P^{\\text{wt}}_t$ & 时段 $t$ 光伏与风电实际出力 & kW \\\\
$E_t$ & 时段 $t$ 储能电池剩余电量（SOC） & kWh \\\\
$c_{\\text{grid}}(t)$ & 时段 $t$ 分时购电电价 & 元/kWh \\\\
$\\lambda_{\\text{CO}_2}$ & 单位碳排放阶梯惩罚系数 & 元/kg \\\\
\\bottomrule
\\end{tabular}
\\end{table}

\\section{两阶段鲁棒优化模型}
目标函数综合最小化购电成本、储能折旧与碳排放成本：
\\begin{equation}
\\label{eq:obj}
\\min_{x \\in \\mathcal{X}} \\max_{\\xi \\in \\mathcal{U}} \\sum_{t=1}^{24} \\Big( c_{\\text{grid}}(t) P^{\\text{buy}}_t + \\alpha_{\\text{deg}} (P^{\\text{ch}}_t + P^{\\text{dis}}_t) + \\lambda_{\\text{CO}_2} E^{\\text{carbon}}_t \\Big)
\\end{equation}
并满足功率平衡与储能状态递推约束：
\\begin{align}
P^{\\text{buy}}_t + P^{\\text{pv}}_t + P^{\\text{wt}}_t + P^{\\text{dis}}_t &= P^{\\text{load}}_t + P^{\\text{ch}}_t \\\\
E_{t+1} &= E_t + \\eta_c P^{\\text{ch}}_t \\Delta t - \\frac{1}{\\eta_d} P^{\\text{dis}}_t \\Delta t
\\end{align}

\\section{敏感性分析与结论}
当不确定度预算参数 $\\Gamma$ 从 $0$ 增至 $6$ 时，系统最坏场景下的期望运行成本仅上升 $3.4\\%$，而供电可靠率提升至 $99.92\\%$，验证了所提模型在经济性与鲁棒性之间的优良折中。
\\end{document}`,
  },
  {
    id: 'beamer-slides',
    name: 'Beamer 学术答辩幻灯片',
    category: 'presentation',
    categoryLabel: '演示文稿',
    description: '清晰的学术汇报与毕业答辩演示模板，预览区自动分页呈现 16:9 精致幻灯片。',
    engineHint: 'XeLaTeX · Beamer',
    content: `\\documentclass{beamer}
\\usepackage{amsmath, amssymb, booktabs}

\\title{下一代沉浸式科研排版系统设计}
\\author{陈思源 · 计算机科学与技术系}
\\date{2026 年 12 月 · 学术前沿报告}

\\begin{document}

\\begin{frame}
\\titlepage
\\end{frame}

\\begin{frame}{研究背景与痛点}
传统 LaTeX 创作流程面临三大核心瓶颈：
\\begin{itemize}
\\item \\textbf{编译反馈滞后}：修改一处公式常需等待数秒完整重编，打断深度思考心流。
\\item \\textbf{中文环境配置繁琐}：XeLaTeX、CTeX 与系统字体路径冲突频发。
\\item \\textbf{错误日志晦涩}：缺失花括号或环境错配往往抛出数十行难以定位的堆栈。
\\end{itemize}
\\end{frame}

\\begin{frame}{核心数学渲染管线}
我们将增量词法分析与 KaTeX 矢量渲染引擎深度结合，实现毫秒级公式预览：
\\begin{equation}
\\mathcal{H}(\\psi) = -\\frac{\\hbar^2}{2m} \\nabla^2 \\psi + V(\\mathbf{r}) \\psi = i\\hbar \\frac{\\partial \\psi}{\\partial t}
\\end{equation}
同时支持自动编号、交叉引用与矩阵排版：
$$A = \\begin{bmatrix} \\cos\\theta & -\\sin\\theta \\\\ \\sin\\theta & \\cos\\theta \\end{bmatrix}, \\quad \\det(A) = 1$$
\\end{frame}

\\begin{frame}{多端协同与智能纠错对比}
\\begin{table}
\\caption{主流 LaTeX 编辑器核心能力评估}
\\begin{tabular}{lccc}
\\toprule
能力维度 & 本地 IDE & 传统云端 & LuminaTeX \\\\
\\midrule
实时公式预览 & 手动编译 & 3--8 秒 & 毫秒级实时 \\\\
中文原生支持 & 需配字体 & 部分支持 & 开箱即用 \\\\
AI 语法诊断 & 无 & 有限 & 逐行精准修复 \\\\
流体沉浸皮肤 & 固定主题 & 固定白底 & 壁纸与玻璃态定制 \\\\
\\bottomrule
\\end{tabular}
\\end{table}
\\end{frame}

\\begin{frame}{总结与展望}
\\begin{quote}
好的工具应当隐退于创作之后，让思想在公式与文字之间自然流淌。
\\end{quote}
感谢各位老师与同学聆听，欢迎提问交流！
\\end{frame}

\\end{document}`,
  },
  {
    id: 'thesis-cn',
    name: '高校硕博学位论文',
    category: 'thesis',
    categoryLabel: '学位论文',
    description: '规范的目录、摘要、章节结构与定义引理体系，适合毕业论文与开题报告起草。',
    engineHint: 'XeLaTeX · 学位论文',
    content: `\\documentclass[UTF8]{ctexart}
\\usepackage{amsmath, amssymb}

\\title{面向高维流形的数据几何表征与谱聚类理论研究}
\\author{学位申请人：周砚白 \\\\ 指导教师：陆明德 教授}
\\date{2026 年 6 月}

\\begin{document}
\\maketitle

\\begin{abstract}
高维观测数据往往蕴含低维黎曼流形结构。本学位论文系统研究了带噪观测下的图拉普拉斯算子谱收敛速率，证明了自适应局部带宽核函数在非均匀采样密度下的几何不变性，并将理论成果应用于单细胞转录组测序数据的轨迹推断。
\\keywords{流形学习；图拉普拉斯；谱聚类；黎曼几何}
\\end{abstract}

\\tableofcontents

\\section{绪论}
\\subsection{研究意义}
随着生物信息学与遥感成像技术的发展，单一样本维度动辄突破 $10^4$ 维。揭示隐藏在高维欧氏空间中的本征几何维度，是实现可解释机器学习的基石。

\\section{黎曼流形上的核扩散算子}
\\begin{definition}[归一化图拉普拉斯]
给定采样点集 $\\{x_i\\}_{i=1}^n \\subset \\mathcal{M}$ 与高斯核权重 $W_{ij} = \\exp(-\\|x_i - x_j\\|^2 / 4\\epsilon)$，定义度矩阵 $D_{ii} = \\sum_j W_{ij}$，则随机游走拉普拉斯算子为
$$L_{\\text{rw}} = I - D^{-1}W.$$
\\end{definition}

\\begin{lemma}[逐点渐近收敛性]
当样本量 $n \\to \\infty$ 且核带宽 $\\epsilon \\to 0$ 满足 $n \\epsilon^{d/2 + 2} / \\log n \\to \\infty$ 时，对任意光滑函数 $f \\in C^3(\\mathcal{M})$ 有
$$\\lim_{\\epsilon \\to 0} \\frac{1}{\\epsilon} (L_{\\text{rw}} f)(x) = -\\Delta_{\\mathcal{M}} f(x)$$
其中 $\\Delta_{\\mathcal{M}}$ 为流形 $\\mathcal{M}$ 上的 Laplace-Beltrami 算子。
\\end{lemma}

\\section{总结与致谢}
本论文建立了非均匀采样条件下的误差界，并在三个真实公开数据集上验证了算法优越性。谨以此文献给所有给予支持与启发的师长与同窗。
\\end{document}`,
  },
  {
    id: 'lecture-notes',
    name: '高等数学 / 物理讲义',
    category: 'personal',
    categoryLabel: '课程笔记',
    description: '结构明快的课堂笔记与公式推导讲义，内置定义、定理、证明与代码块支持。',
    engineHint: 'XeLaTeX · Notes',
    content: `\\documentclass[UTF8]{ctexart}
\\usepackage{amsmath, amssymb}

\\title{复分析与留数定理核心讲义}
\\author{数学分析研讨班 · 第七讲}
\\date{\\today}

\\begin{document}
\\maketitle

\\section{Cauchy 积分公式}
设区域 $D \\subset \\mathbb{C}$ 为单连通区域，函数 $f(z)$ 在 $\\overline{D}$ 上解析，则对任意内点 $z_0 \\in D$：
\\begin{equation}
\\label{eq:cauchy}
f^{(n)}(z_0) = \\frac{n!}{2\\pi i} \\oint_{\\partial D} \\frac{f(\\zeta)}{(\\zeta - z_0)^{n+1}}\\,d\\zeta
\\end{equation}

\\begin{example}[经典实积分计算]
利用上半平面半圆围道与留数定理，可优雅地计算实反常积分：
$$\\int_{-\\infty}^{\\infty} \\frac{\\cos x}{x^2 + a^2}\\,dx = \\text{Re}\\left( 2\\pi i \\cdot \\text{Res}_{z=ia} \\frac{e^{iz}}{z^2 + a^2} \\right) = \\frac{\\pi}{a} e^{-a}, \\quad (a > 0).$$
\\end{example}

\\section{数值验证脚本}
以下 Python 代码片段可用于快速验证上述积分的数值精度：
\\begin{lstlisting}
import numpy as np
from scipy import integrate

a = 2.0
val, _ = integrate.quad(lambda x: np.cos(x) / (x**2 + a**2), -np.inf, np.inf)
print(f"Numerical: {val:.8f}, Analytical: {np.pi / a * np.exp(-a):.8f}")
\\end{lstlisting}
\\end{document}`,
  },
  {
    id: 'modern-cv',
    name: '现代学术简历 (CV)',
    category: 'personal',
    categoryLabel: '个人简历',
    description: '极简清爽的学术与工程求职简历模板，突出教育背景、发表论文与核心技能。',
    engineHint: 'XeLaTeX · CV',
    content: `\\documentclass[UTF8]{ctexart}

\\title{沈清歌 · 个人学术简历}
\\author{博士候选人 · 人工智能与科学计算方向 \\\\ 北京 · github.com/shenqg}
\\date{更新于 2026 年 12 月}

\\begin{document}
\\maketitle

\\hrule

\\section*{教育背景}
\\begin{itemize}
\\item[2022 -- 2027] \\textbf{北京大学 · 智能学院}，计算机应用技术博士（直博），GPA 3.94 / 4.00
\\item[2018 -- 2022] \\textbf{复旦大学 · 数学科学学院}，信息与计算科学学士，荣誉毕业生
\\end{itemize}

\\section*{代表性学术论文}
\\begin{enumerate}
\\item \\textbf{Q. Shen}, Z. Lin, H. Wang. \\textit{Symplectic Neural Operators for Long-Term Fluid Dynamics}. NeurIPS 2026 (Oral).
\\item \\textbf{Q. Shen}, M. Chen. \\textit{Fast Adaptive Spectral Solvers on Unstructured Meshes}. SIAM Journal on Scientific Computing, 2025.
\\end{enumerate}

\\section*{科研与工程经历}
\\begin{itemize}
\\item[2025.06 -- 2025.12] \\textbf{科学智能研究院 · 访问研究员}：主导高精度气象大模型频域加速模块研发，推理吞吐提升 $2.8\\times$。
\\item[2023.09 -- 2025.05] \\textbf{开源计算框架核心维护者}：设计自动化微分与 CUDA 稀疏矩阵算子，GitHub 获星 3,400+。
\\end{itemize}

\\section*{专业技能与荣誉}
\\begin{itemize}
\\item \\textbf{编程与框架}：Python, C++, CUDA, TypeScript, PyTorch, JAX, \\LaTeX
\\item \\textbf{所获荣誉}：国家奖学金（2024、2025）、国际大学生超算竞赛一等奖
\\end{itemize}
\\end{document}`,
  },
];

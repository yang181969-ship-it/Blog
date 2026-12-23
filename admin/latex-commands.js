// ============================================================
// 写作后台常用的 LaTeX 命令：编辑器补全（admin.js）优先列这些，代码表页面用它们对应缩写
//   全部命令在 latex-catalog.js；这里加的命令那边也要有（测试会检查）
//   SYMBOL_GROUPS：不带参数的命令，值是补全列表里的说明（一般是符号本身）
//   SNIPPET_GROUPS：带参数的命令模板，#{} 是光标停留的空位，#{x} 表示空位里预先填了 x
//   自己的缩写在 admin/snippets.json；公式里的自动替换（<= → \leqslant 等）在 writing.js 的 asciiCommand
// ============================================================
import { symbolTex, preferredCommand } from "./writing.js";
export { IME_IN_MATH, ASCII_RELATIONS, asciiCommand } from "./writing.js";

export const SYMBOL_GROUPS = [
  ["希腊字母", {
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ϵ", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ",
    iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", varpi: "ϖ", rho: "ρ", varrho: "ϱ", sigma: "σ",
    varsigma: "ς", tau: "τ", upsilon: "υ", phi: "ϕ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
    Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  }],
  ["运算", {
    cdot: "·", times: "×", div: "÷", pm: "±", mp: "∓", ast: "∗", star: "⋆", circ: "∘", bullet: "•", dagger: "†",
    oplus: "⊕", otimes: "⊗", odot: "⊙", wedge: "∧", vee: "∨", cup: "∪", cap: "∩", setminus: "∖",
  }],
  ["关系", {
    leqslant: "⩽", geqslant: "⩾", leq: "≤", geq: "≥", neq: "≠", approx: "≈", equiv: "≡", sim: "∼", simeq: "≃", cong: "≅",
    propto: "∝", ll: "≪", gg: "≫", prec: "≺", succ: "≻", mid: "∣", parallel: "∥", perp: "⊥",
    in: "∈", notin: "∉", ni: "∋", subseteq: "⊆", subsetneq: "⊊", subset: "⊂", nsubseteq: "⊈", supseteq: "⊇", supset: "⊃",
    vdash: "⊢", models: "⊨",
  }],
  ["逻辑与箭头", {
    forall: "∀", exists: "∃", neg: "¬", land: "∧", lor: "∨", implies: "⟹", iff: "⟺", therefore: "∴", because: "∵",
    to: "→", mapsto: "↦", longmapsto: "⟼", rightarrow: "→", leftarrow: "←", leftrightarrow: "↔", Rightarrow: "⇒",
    Leftarrow: "⇐", Leftrightarrow: "⇔", longrightarrow: "⟶", longleftrightarrow: "⟷", Longrightarrow: "⟹",
    Longleftarrow: "⟸", Longleftrightarrow: "⟺", hookrightarrow: "↪", uparrow: "↑", downarrow: "↓", nearrow: "↗",
    searrow: "↘", top: "⊤", bot: "⊥",
  }],
  ["括号", {
    langle: "⟨", rangle: "⟩", lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉", lvert: "|", rvert: "|", lVert: "‖",
    rVert: "‖", vert: "|", Vert: "‖", bigl: "", bigr: "", Bigl: "", Bigr: "", colon: ":",
  }],
  ["大型运算符", {
    sum: "∑", prod: "∏", coprod: "∐", int: "∫", iint: "∬", iiint: "∭", oint: "∮", bigcup: "⋃", bigcap: "⋂",
    bigoplus: "⨁", bigotimes: "⨂",
  }],
  ["函数与算子", {
    lim: "极限", liminf: "下极限", limsup: "上极限", sup: "上确界", inf: "下确界", max: "", min: "", log: "", ln: "", exp: "",
    sin: "", cos: "", tan: "", sec: "", csc: "", cot: "", arcsin: "", arccos: "", arctan: "", sinh: "", cosh: "", tanh: "",
    det: "", gcd: "", arg: "", deg: "", dim: "", ker: "", hom: "", Pr: "", bmod: "mod", mod: "mod",
  }],
  ["其他符号", {
    varnothing: "∅", emptyset: "∅", infty: "∞", partial: "∂", nabla: "∇", angle: "∠", triangle: "△", prime: "′",
    hbar: "ℏ", ell: "ℓ", Re: "ℜ", Im: "ℑ", aleph: "ℵ", ldots: "…", cdots: "⋯", vdots: "⋮", ddots: "⋱", dots: "…",
  }],
  ["排版", {
    quad: "空格", qquad: "两个空格", displaystyle: "按块级大小排版", textstyle: "按行内大小排版",
    limits: "上下限放在正上下方", nolimits: "上下限放在右侧", not: "否定（\\not\\in）",
  }],
];

export const SNIPPET_GROUPS = [
  ["分式与根式", [
    ["frac", "\\frac{#{}}{#{}}", "分数"], ["dfrac", "\\dfrac{#{}}{#{}}", "大分数"], ["tfrac", "\\tfrac{#{}}{#{}}", "小分数"],
    ["cfrac", "\\cfrac{#{}}{#{}}", "连分数"], ["sqrt", "\\sqrt{#{}}", "根号"], ["sqrt[]", "\\sqrt[#{n}]{#{}}", "n 次根号"],
    ["binom", "\\binom{#{n}}{#{k}}", "组合数"], ["dbinom", "\\dbinom{#{n}}{#{k}}", "大组合数"],
  ]],
  ["上下修饰", [
    ["hat", "\\hat{#{}}", "x̂"], ["bar", "\\bar{#{}}", "x̄"], ["vec", "\\vec{#{}}", "向量"], ["tilde", "\\tilde{#{}}", "x̃"],
    ["dot", "\\dot{#{}}", "ẋ"], ["ddot", "\\ddot{#{}}", "ẍ"], ["widehat", "\\widehat{#{}}", "宽帽子"], ["widetilde", "\\widetilde{#{}}", "宽波浪"],
    ["overline", "\\overline{#{}}", "上划线"], ["underline", "\\underline{#{}}", "下划线"],
    ["overrightarrow", "\\overrightarrow{#{AB}}", "向量箭头"], ["overleftarrow", "\\overleftarrow{#{}}", "左箭头"],
    ["overbrace", "\\overbrace{#{}}^{#{}}", "上花括号"], ["underbrace", "\\underbrace{#{}}_{#{}}", "下花括号"],
    ["overset", "\\overset{#{上}}{#{}}", "上方加字"], ["underset", "\\underset{#{下}}{#{}}", "下方加字"],
    ["stackrel", "\\stackrel{#{上}}{#{}}", "符号上方加字"], ["xrightarrow", "\\xrightarrow{#{}}", "带字箭头"],
    ["xleftarrow", "\\xleftarrow{#{}}", "带字左箭头"], ["xRightarrow", "\\xRightarrow{#{}}", "带字双箭头"],
    ["cancel", "\\cancel{#{}}", "斜线划掉"], ["bcancel", "\\bcancel{#{}}", "反斜线划掉"], ["boxed", "\\boxed{#{}}", "方框"],
  ]],
  ["字体与文字", [
    ["mathbb", "\\mathbb{#{R}}", "ℝ"], ["mathbf", "\\mathbf{#{}}", "粗体"], ["boldsymbol", "\\boldsymbol{#{}}", "粗斜体"], ["mathrm", "\\mathrm{#{}}", "正体"],
    ["mathcal", "\\mathcal{#{}}", "花体"], ["mathfrak", "\\mathfrak{#{}}", "哥特体"], ["mathsf", "\\mathsf{#{}}", "无衬线"],
    ["mathscr", "\\mathscr{#{}}", "手写体"], ["mathit", "\\mathit{#{}}", "斜体"], ["text", "\\text{#{}}", "公式里的文字"],
    ["textbf", "\\textbf{#{}}", "粗体文字"], ["operatorname", "\\operatorname{#{}}", "自定义算子"],
    ["operatorname*", "\\operatorname*{#{}}", "算子（上下限在正下方）"], ["color", "\\color{#{red}}{#{}}", "从这里往后都变色"],
    ["textcolor", "\\textcolor{#{red}}{#{}}", "文字颜色"],
  ]],
  // 括号里不留空格（空格不影响显示）；\langle、\lfloor 这类命令后面的空格要留着，否则会和字母连成另一个命令
  ["括号", [
    ["left(", "\\left(#{}\\right)", "自动大小的括号"], ["left[", "\\left[#{}\\right]", "自动大小的方括号"],
    ["left\\{", "\\left\\{#{}\\right\\}", "自动大小的花括号"], ["left|", "\\left|#{}\\right|", "自动大小的竖线"],
    ["left\\|", "\\left\\|#{}\\right\\|", "自动大小的双竖线"], ["left\\langle", "\\left\\langle #{}\\right\\rangle", "尖括号 ⟨⟩"],
    ["left\\lfloor", "\\left\\lfloor #{}\\right\\rfloor", "下取整 ⌊⌋"], ["left\\lceil", "\\left\\lceil #{}\\right\\rceil", "上取整 ⌈⌉"],
    ["bigl(", "\\bigl(#{}\\bigr)", "大一号的括号"], ["pmod", "\\pmod{#{}}", "(mod n)"],
  ]],
  ["带上下限", [
    ["sum_", "\\sum_{#{i=1}}^{#{n}}", "求和"], ["prod_", "\\prod_{#{i=1}}^{#{n}}", "连乘"],
    ["int_", "\\int_{#{a}}^{#{b}}", "定积分"], ["iint_", "\\iint_{#{D}}", "二重积分"], ["oint_", "\\oint_{#{C}}", "环路积分"],
    ["lim_", "\\lim_{#{n \\to \\infty}}", "极限"], ["sup_", "\\sup_{#{}}", "上确界"], ["inf_", "\\inf_{#{}}", "下确界"],
    ["max_", "\\max_{#{}}", "最大值"], ["min_", "\\min_{#{}}", "最小值"],
  ]],
  ["环境", [
    ...["aligned", "cases", "rcases", "pmatrix", "bmatrix", "Bmatrix", "vmatrix", "Vmatrix", "matrix", "smallmatrix",
      "gathered", "split", "align*", "gather*"].map(env => [`begin{${env}}`, `\\begin{${env}}\n\t#{}\n\\end{${env}}`, "环境"]),
    ["begin{array}", "\\begin{array}{#{cc}}\n\t#{}\n\\end{array}", "环境"],
  ]],
  ["其他", [
    ["tag", "\\tag{#{}}", "公式编号"], ["phantom", "\\phantom{#{}}", "占位（不显示）"], ["hspace", "\\hspace{#{1em}}", "水平空白"],
    ["substack", "\\substack{#{} \\\\ #{}}", "多行下标"],
  ]],
];

export const SYMBOLS = Object.assign({}, ...SYMBOL_GROUPS.map(([, items]) => items));
export const SNIPPETS = SNIPPET_GROUPS.flatMap(([, items]) => items);

// 自己的缩写按写作偏好调整：微分 d 的字体，\leq / \geq / 空集的首选写法
export function snippetTemplate(tpl, prefs) {
  return tpl.replaceAll("\\mathrm{d}", symbolTex("diff", prefs))
    .replace(/\\(leqslant|leq|geqslant|geq|emptyset|varnothing)(?![A-Za-z])/g, (_, name) => "\\" + preferredCommand(name, prefs));
}

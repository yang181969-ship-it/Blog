// 工具栏菜单里有什么（toolbar.js 画出来；示例的 tex 由 scripts/admin.mjs 渲染）
//   patch 交给 applyStyle，wrap / short / cursor 交给 applyWrap，symbol 插入符号，block 插入语义块
//   加一项快捷方式：在「快捷方式」里加一行 { label, tex, wrap: [左, 右] }
const COLOR_NAMES = { red: "红", blue: "蓝", green: "绿", orange: "橙", purple: "紫", yellow: "黄", gray: "灰" };

const size = (value, label) => ({ label, patch: { size: value }, sample: "字 x", sampleClass: value && `tx-${value}`, is: c => c.size === value });
const font = (value, label, tex, title) => ({ label, title, tex, patch: { font: value }, is: c => c.font === value });
const vector = (value, label, tex) => ({ label, tex, vector: value, patch: { vector: value }, is: c => value === "boldsymbol" ? c.font === value : c.arrow === value });
const wrap = (label, tex, a, b, extra) => ({ label, tex, wrap: [a, b], ...extra });
const symbol = (key, label, tex) => ({ label, tex, symbol: key });
const block = (value, label) => ({ label, block: value });

export const MENUS = [
  { id: "size", label: "字号", title: "改选中内容的字号（文字、公式都行）", groups: [{ items: [
    size("footnotesize", "更小"), size("small", "小"), size("", "正常"), size("large", "大"), size("Large", "更大"), size("LARGE", "特大"),
  ] }] },
  { id: "font", label: "字体", title: "改选中内容的字体；再点一次去掉", groups: [
    { title: "文字、公式都能用", items: [
      font("mathbf", "粗体", "\\textbf{Ab}\\;\\mathbf{x}"), font("mathit", "斜体", "\\textit{Ab}\\;\\mathit{x}"),
    ] },
    { title: "公式", items: [
      font("mathrm", "正体", "\\mathrm{ABx}"), font("boldsymbol", "粗斜体", "\\boldsymbol{ABx}"), font("mathbb", "黑板体", "\\mathbb{NZR}", "数集"),
      font("mathcal", "花体", "\\mathcal{ABF}"), font("mathscr", "手写体", "\\mathscr{ABF}"), font("mathfrak", "哥特体", "\\mathfrak{ABx}"), font("mathsf", "无衬线", "\\mathsf{ABx}"),
    ] },
    { items: [{ label: "去掉字体", patch: { font: "" } }] },
  ] },
  { id: "color", label: "颜色", title: "改选中内容的颜色（和作图同一套，深色模式自动换深浅）", groups: [{ items: [
    ...Object.entries(COLOR_NAMES).map(([value, label]) => ({ label, patch: { color: value }, sampleClass: `swatch tx-${value}`, is: c => c.color === value })),
    { label: "去掉颜色", patch: { color: "" }, is: c => !c.color },
  ] }] },
  { id: "quick", label: "快捷方式", title: "给选中的字母、式子套上向量、根号等；再点一次去掉", groups: [
    { title: "向量、矩阵", grid: true, items: [
      vector("boldsymbol", "粗斜体向量", "\\boldsymbol{v}"), vector("vec", "短箭头向量", "\\vec{v}"), vector("overrightarrow", "长箭头向量", "\\overrightarrow{AB}"),
      { label: "矩阵", tex: "\\boldsymbol{A}", title: "按写作偏好里的矩阵写法", matrix: true },
    ] },
    { title: "上下加东西", grid: true, items: [
      wrap("帽子", "\\hat{x}", "\\widehat{", "}", { short: ["\\hat{", "}"] }), wrap("上划线", "\\bar{x}", "\\overline{", "}", { short: ["\\bar{", "}"] }),
      wrap("波浪线", "\\tilde{x}", "\\widetilde{", "}", { short: ["\\tilde{", "}"] }), wrap("下划线", "\\underline{x}", "\\underline{", "}"),
      wrap("上花括号", "\\overbrace{a+b}^{n}", "\\overbrace{", "}^{}", { cursor: 3 }), wrap("下花括号", "\\underbrace{a+b}_{n}", "\\underbrace{", "}_{}", { cursor: 3 }),
    ] },
    { title: "括号、分式", grid: true, items: [
      wrap("括号", "\\left(x\\right)", "\\left(", "\\right)"), wrap("绝对值", "\\lvert x\\rvert", "\\lvert ", "\\rvert"), wrap("范数", "\\lVert x\\rVert", "\\lVert ", "\\rVert"),
      wrap("集合", "\\{x\\}", "\\left\\{", "\\right\\}"), wrap("分数", "\\tfrac{a}{b}", "\\frac{", "}{}", { cursor: 2, title: "选中的放在分子" }),
      wrap("根号", "\\sqrt{x}", "\\sqrt{", "}"), wrap("方框", "\\boxed{x}", "\\boxed{", "}"),
    ] },
    { title: "插入符号", grid: true, items: [
      symbol("diff", "微分 d", "\\mathrm{d}"), symbol("euler", "自然常数", "\\mathrm{e}"), symbol("imaginary", "虚数单位", "\\mathrm{i}"),
      symbol("leq", "小于等于", "\\leqslant"), symbol("geq", "大于等于", "\\geqslant"), symbol("emptyset", "空集", "\\varnothing"),
    ] },
  ] },
  { id: "block", label: "插入块", title: "插入语义块；选中几行文字时，把它们包成块", groups: [{ items: [
    block("definition", "定义"), block("lemma", "引理"), block("theorem", "定理"), block("proof", "证明"), block("proof {status=sketch}", "证明概要"),
    block("proof {status=attempt}", "证明尝试"), block("proof {status=heuristic}", "直觉解释"), block("result", "结论（加框）"), block("note", "补充（侧栏里看）"), block("figure", "插图"),
  ] }] },
];
export const SAMPLE_TEX = [...new Set(MENUS.flatMap(m => m.groups.flatMap(g => g.items.map(i => i.tex).filter(Boolean))))];

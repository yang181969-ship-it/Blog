// 写作检查的测试：npm run test:writing
//   修复：「一键修复」之后应该得到的结果（只用默认偏好、只应用可批量修复的建议）
//   只提示：会报出来、但不自动改的写法
//   不报：容易误报的写法，一条建议都不应该有
//   幂等：修复过的内容再检查，不再有可批量修复的建议；现有文章也一样
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { texMarkdown } from "./tex-markdown.js";
import { checkWriting, writingPreferences, fixOf, normalizeText } from "./writing.js";
import { jumpOutTarget } from "./jump-out.js";
import { halfWidthTex } from "../scripts/tex-chars.mjs";
import { createMarkdown } from "../scripts/build.mjs";

const parser = markdown({ base: markdownLanguage, extensions: [texMarkdown] }).language.parser;
const check = (src, prefs = writingPreferences()) => checkWriting(src, parser.parse(src), prefs);

// 和后台的「一键修复」一样：合并所有可批量修复的修改，重叠的只取第一条
function fixOnce(src, prefs) {
  const edits = check(src, prefs).filter(i => i.batch !== false).flatMap(i => fixOf(i) || [])
    .sort((a, b) => a.from - b.from || a.to - b.to);
  let out = "", pos = 0, last = null;
  for (const e of edits) {
    if (last && (e.from < last.to || (e.from === last.from && e.to === last.to))) continue;
    out += src.slice(pos, e.from) + e.insert;
    pos = e.to;
    last = e;
  }
  return out + src.slice(pos);
}
function fixAll(src, prefs) {
  for (let round = 0; round < 3; round++) {
    const next = fixOnce(src, prefs);
    if (next === src) return src;
    src = next;
  }
  throw new Error("修复三轮后仍有可批量修复的建议：\n" + src);
}

const FIXES = [
  // 混排空格
  ["中文English中文", "中文 English 中文"],
  ["中文  English", "中文 English"],
  ["这是**加粗**English", "这是**加粗** English"],
  ["中**English**文", "中 **English** 文"],
  ["原题见*AMM*期刊", "原题见 *AMM* 期刊"],
  ["设$x$为实数", "设 $x$ 为实数"],
  // 标点
  ["中文,再看", "中文，再看"],
  // [[…]] 引用
  ["由 [[#cs]] 得", "由[[#cs]]得"],
  ["见 [[高斯和|这个和]]。", "见[[高斯和|这个和]]。"],
  ["即 [[#cs]] ，故", "即[[#cs]]，故"],
  // 英文段落里的全角标点
  ["Hello，world。This is fine！", "Hello, world. This is fine!"],
  ["## Part 1：Intro", "## Part 1: Intro"],
  ["$f$ is continuous（by Lemma）。", "$f$ is continuous (by Lemma)."],
  ["Hello， world", "Hello, world"],
  ["中文段落。\n\nSecond paragraph，ok", "中文段落。\n\nSecond paragraph, ok"],
  ["结束.", "结束。"],
  ["所以:", "所以："],
  ["则,$x$ 成立", "则，$x$ 成立"],
  ["见 $A$ 。", "见 $A$。"],
  ["好的 ， 继续", "好的，继续"],
  ["此处(利用 Gauss 和公式)成立", "此处（利用 Gauss 和公式）成立"],
  ["公式 $x$ (其中 $f(x)$ 连续) 成立", "公式 $x$（其中 $f(x)$ 连续）成立"],
  ["他说\"你好\"。", "他说“你好”。"],
  ["等等...", "等等……"],
  ["然后…再", "然后……再"],
  // 公式：首选写法
  ["设 $a \\leq b$ 且 $c \\geq d$，$\\emptyset$。", "设 $a \\leqslant b$ 且 $c \\geqslant d$，$\\varnothing$。"],
  ["$a \\le b$，$c \\ge d$", "$a \\leqslant b$，$c \\geqslant d$"],
  ["$a<=b$，$a>=b$，$p<=>q$，$p=>q$，$f: A->B$", "$a\\leqslant b$，$a\\geqslant b$，$p\\iff q$，$p\\implies q$，$f: A\\to B$"],
  // 公式：运算符、花括号
  ["$sin x + cos(x) + log_2 n$", "$\\sin x + \\cos(x) + \\log_2 n$"],
  ["$x_{max}$", "$x_{\\max}$"],
  ["$\\frac12 + \\frac 1 2 + \\frac{a}2$", "$\\frac{1}{2} + \\frac{1}{2} + \\frac{a}{2}$"],
  ["$\\mathbb R$ 和 $\\sqrt2$ 和 $\\sqrt[3]x$", "$\\mathbb{R}$ 和 $\\sqrt{2}$ 和 $\\sqrt[3]{x}$"],
  ["$\\frac\\alpha\\beta$", "$\\frac{\\alpha}{\\beta}$"],
  ["$1, 2, ..., n$ 与 $1 + 2 + ... + n$", "$1, 2, \\ldots, n$ 与 $1 + 2 + \\cdots + n$"],
  ["$x，y：z$", "$x,y:z$"],
  // 公式里的全角括号
  ["当 $x\\in（0,1]$ 时，$f\\left（x\\right）$", "当 $x\\in(0,1]$ 时，$f\\left(x\\right)$"],
  ["$a·b + f‘(x) + 【1】$", "$a\\cdot b + f'(x) + [1]$"],
  // \begin…\end 的缩进
  ["$$\n\\begin{cases}\nx=1,\\\\\n   y=2.\n\\end{cases}\n$$", "$$\n\\begin{cases}\n  x=1,\\\\[4pt]\n  y=2.\n\\end{cases}\n$$"],
  // 大括号里的换行统一写 \\[4pt]
  ["$$\n\\begin{cases}\n  x=1,\\\\ \n  \\\\ \n  y=2,\\\\\n  z=3.\n\\end{cases}\n$$", "$$\n\\begin{cases}\n  x=1,\\\\[4pt]\n  y=2,\\\\[4pt]\n  z=3.\n\\end{cases}\n$$"],
  ["$$\n\\begin{cases}\n  x=1,\\\\[4pt]\n  \\\\[4pt]\n  y=2,\\\\[8pt]\n  \\\\\n  z=3.\n\\end{cases}\n$$", "$$\n\\begin{cases}\n  x=1,\\\\[4pt]\n  y=2,\\\\[8pt]\n  z=3.\n\\end{cases}\n$$"],
  ["$\\begin{cases}a\\\\b\\end{cases}$ 和 $\\begin{rcases}a\\\\[0,1)\\end{rcases}$", "$\\begin{cases}a\\\\[4pt]b\\end{cases}$ 和 $\\begin{rcases}a\\\\[4pt][0,1)\\end{rcases}$"],
  ["$$\n\\begin{cases}\n  A=\\begin{pmatrix}a\\\\b\\end{pmatrix},\\\\\n  \\substack{i\\\\j}\n\\end{cases}\n$$", "$$\n\\begin{cases}\n  A=\\begin{bmatrix}a\\\\b\\end{bmatrix},\\\\[4pt]\n  \\substack{i\\\\j}\n\\end{cases}\n$$"],
  ["$$\n  \\begin{aligned}\nx&=1\n  \\end{aligned}\n$$", "$$\n\\begin{aligned}\n  x&=1\n\\end{aligned}\n$$"],
  ["$$\n\\begin{aligned}\nA&=\\begin{cases}\n1\\\\\n0\n\\end{cases}\n\\end{aligned}\n$$",
    "$$\n\\begin{aligned}\n  A&=\\begin{cases}\n    1\\\\[4pt]\n    0\n  \\end{cases}\n\\end{aligned}\n$$"],
  ["$\\mathrm{d}x$ 与 $\\cdot\\mathrm{e}^x$ 与 $2\\mathrm{i}$", "$dx$ 与 $\\cdot e^x$ 与 $2i$"],
  ["$f(\\mathrm{i})$ 与 $(\\mathrm{i})^2$", "$f(i)$ 与 $(i)^2$"],
  // 编号：以前被改坏的 (i) 改回来
  ["$(i)$ 甲\n$(\\mathrm{ii})$ 乙", "$(\\mathrm{i})$ 甲\n$(\\mathrm{ii})$ 乙"],
  // 矩阵：括号、粗体范围、转置、\det
  ["$$\n\\begin{pmatrix}\n  a&b\\\\\n  c&d\n\\end{pmatrix}\n$$", "$$\n\\begin{bmatrix}\n  a&b\\\\\n  c&d\n\\end{bmatrix}\n$$"],
  ["$\\begin{pmatrix}\\begin{pmatrix}1\\end{pmatrix}&2\\end{pmatrix}$", "$\\begin{bmatrix}\\begin{bmatrix}1\\end{bmatrix}&2\\end{bmatrix}$"],
  ["$\\begin{pmatrix*}[r]1\\end{pmatrix*}$", "$\\begin{bmatrix*}[r]1\\end{bmatrix*}$"],
  ["$$\nA=\\left(\\begin{matrix}a&b\\end{matrix}\\right)x\n$$", "$$\nA=\\begin{bmatrix}a&b\\end{bmatrix}x\n$$"],
  ["$\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}$", "$\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}$"],
  ["$\\boldsymbol{R(\\theta)}+\\boldsymbol{I_2}+T\\boldsymbol{(0)}+\\mathbf{e_{12}}$", "$\\boldsymbol{R}(\\theta)+\\boldsymbol{I}_2+T(\\boldsymbol{0})+\\mathbf{e}_{12}$"],
  ["$\\boldsymbol{A}^T\\boldsymbol{A}^\\mathrm{T}\\boldsymbol{e}_1^{T}\\boldsymbol{B}^\\top$", "$\\boldsymbol{A}^{\\mathrm{T}}\\boldsymbol{A}^{\\mathrm{T}}\\boldsymbol{e}_1^{\\mathrm{T}}\\boldsymbol{B}^{\\mathrm{T}}$"],
  ["$\\mathrm{det}R=\\mathrm{det}\\boldsymbol{R}$", "$\\det R=\\det\\boldsymbol{R}$"],
];

for (const [input, expected] of FIXES) {
  test("修复：" + input, () => assert.equal(fixAll(input), expected));
}

// [写法, 建议里应出现的文字]：会提示，但「一键修复」不改它
const HINTS = [
  ["$A \\subset B$", "是否允许相等"],
  ["$x^10$", "^{10}"],
  ["$a_12$", "_{12}"],
  ["$x^-1$", "^{-1}"],
  ["$sinx$", "\\sin x"],
  ["$n!=120$", "阶乘"],
  ["$2*3$", "星号"],
  ["$x 为正数$", "公式里的中文"],
  ["$x=1。$", "句末标点"],
  ["$a ... b$", "\\ldots"],
  ["$x……2$", "「^」"],
  ["$a——1$", "「_」"],
  ["$、alpha$", "「\\」"],
  // 块标题、插图文字里的式子没加 $
  ["::: figure x^6-2x+9的部分图像\n内容\n:::", "$x^6-2x+9$"],
  ["::: theorem 关于 x^{2} + 2ab 的结论 {#id}\n内容\n:::", "$x^{2} + 2ab$"],
  ["```figure\ntext((5.61, 15.54), \"x^6+2x^4-2x+9\")\n```", "$x^6+2x^4-2x+9$"],
  ["```figure\nA = (0, 0) {label=\"P_1\"}\n```", "$P_1$"],
  ["```figure\nstep 作 y=x^2 的图像\n```", "$y=x^2$"],
  // 括号大小：都只逐条确认
  ["$f\\left(x^2\\right)$", "撑大"],
  ["$\\left\\{ x \\mid x \\geqslant 0 \\right\\}$", "普通括号"],
  ["$bq^{n-1}\\left(a+(n-1)d\\right)$", "\\bigl"],
  ["$$\n\\left[1+2\\left(a+b\\right)\\right]\n$$", "普通括号"],
  ["$$\n(1+\\frac{1}{n})^n\n$$", "\\left("],
  ["$$\n\\{ x \\mid \\sum_{i=1}^n x_i = 1 \\}\n$$", "\\left\\{"],
  ["$$\nA=(\\begin{matrix} a & b \\\\ c & d \\end{matrix})\n$$", "\\left("],
  ["$(1+\\dfrac{1}{n})^n$", "\\left("],
  ["$\\begin{pmatrix}1&2&3\\\\2&3&1\\end{pmatrix}$", "置换"],
  ["$\\begin{pmatrix}1&2&\\cdots&n\\\\i_1&i_2&\\cdots&i_n\\end{pmatrix}$", "置换"],
  ["$\\boldsymbol{R}=1$，$R=2$", "字母 R"],
  ["$a_1+\\ldots +a_n$", "\\cdots"],
];
for (const [input, needle] of HINTS) {
  test("只提示：" + input, () => {
    const issues = check(input);
    assert.ok(issues.some(i => i.message.includes(needle) || (fixOf(i) || []).some(e => e.insert.includes(needle))),
      "没有报出：" + needle + "\n" + JSON.stringify(issues, null, 1));
    assert.equal(fixAll(input), input);
  });
}

const CLEAN = [
  // 字母、数字、公式后面用英文标点（作者的习惯），不提示
  "用到了 Gauss, 然后",
  "则有 $OB=a+b$.",
  "设 $x$, 则 $y$. 再看点 A.",
  "设 $a$, $b$ 为实数",
  "见 Gauss，Euler 的书。",
  "由[[#cs]]得，见[[高斯和|这个和]]。",
  "see [[#cs]] for details",
  "由[[#cs|Gauss 不等式]]得结论",
  "$x$，$y$。",
  "1，2，3",
  "中文\nHello，world",
  "> Hello，world",
  "Hello, world. This is fine!",
  "1. 第一项\n2. 第二项",
  "## 1. 引言\n\n### 2.1 推导",
  "- (i) 若 $x > 0$，则成立。",
  "* 列表项（注）",
  "::: theorem Cauchy–Schwarz 不等式 {#cs}\n设 $a, b$ 为实数。\n:::",
  "::: proof {status=sketch}\n略。\n:::",
  "::: result {#res}\n$$\nx = 1.\n$$\n:::",
  "见 [引理 2](#lemma-2)，网址 https://blog.yang181969.com/notes/a,b 中。",
  "时间为 10:30，版本 2.0 发布，例如 e.g. 中文。",
  "作者 V. N. Murty 提出。",
  "`code,中文` 和 **加粗** English。",
  "$$\nf(x) = x, \\quad x \\in \\mathbb{R}.\n$$",
  "他说“hello,世界”。",
  "> 引用,中文。",
  "```\n中文,代码 x<=y\n```",
  "$\\sin x + \\cosh y + \\arctan z + \\operatorname{rank} A + \\text{if } x$",
  "$A^* + x_*$ 与 $f^{*}$",
  "$\\{ x \\mid x \\geqslant 0 \\}$",
  "$$\n\\begin{cases}\n  x=1,\\\\[4pt]\n  y=2,\\\\[8pt]\n  z=3.\n\\end{cases}\n$$",
  "$$\n\\begin{cases}\n  x=1,\\\\[4pt]\n  y=2.\\\\\n\\end{cases}\n$$",
  "$$\n\\begin{aligned}\n  x&=1\\\\\n  \\\\\n  y&=2\n\\end{aligned}\n$$",
  "$$\nf(x)=\\begin{cases}\n  x^2, & x \\geqslant 0\\\\[4pt]\n  -x, & x < 0\n\\end{cases}\n$$",
  "$\\begin{bmatrix}a\\\\b\\end{bmatrix}$ 和 $\\begin{vmatrix}a&b\\\\c&d\\end{vmatrix}$",
  // 编号不是虚数单位、微分
  "$(\\mathrm{i})$ 甲\n$(\\mathrm{ii})$ 乙\n$(\\mathrm{d})$ 丁\n$(\\mathrm{e})\\quad x=1$",
  "设 $(i)$ 为下标",
  "$\\boldsymbol{R}(\\theta)\\boldsymbol{I}_2\\boldsymbol{A}^{\\mathrm{T}}$ 和 $x^\\boldsymbol{I_2}$ 和 $5\\,\\mathrm{min}$",
  "$a_1+\\cdots+a_n$ 和 $a_1,\\ldots,a_n$",
  "$\\boldsymbol{S}\\in SO(3)$，$\\boldsymbol{R}\\in\\mathbb{R}^{3\\times3}$",
  // 括号大小：该用 \left 的、说不准的、普通括号在行内或 cases 里的、跨行的、区间，都不提示
  "$\\left(\\frac{a}{b}\\right)^2 + \\left(\\sqrt{2}+1\\right) + \\left(\\sum_{i\\in M}\\omega^i\\right)$",
  "$\\left.\\frac{d}{dx}f\\right|_{x=0}$ 和 $\\left(a \\bigl(b+c\\bigr)\\right)$",
  "$(1+\\frac{1}{n})^n$ 和 $f(x^2)$",
  "$$\nx\\in[0,\\frac{\\pi}{2}) \\cup (\\frac{\\pi}{2}, \\pi]\n$$",
  "$$\n\\begin{cases}\n  T_n=(1+\\frac{1}{n})^n,\\\\[4pt]\n  x=1.\n\\end{cases}\n$$",
  "$$\n\\begin{aligned}\n  S&=(a+\\frac{1}{2}\\\\\n  &\\quad+b)\n\\end{aligned}\n$$",
  "$\\text{(若 \\left(x\\right))}$",
  "$e^{i\\pi} + 1 = 0$，$\\int_0^1 f(x)\\,dx$",
  "这是 (i) 和 (a) 两种情形。",
  "English sentence, with commas. And periods!",
  "中文……省略。",
  "$\\text{当 } x > 0 \\text{ 时}$",
  "第一行  \n第二行",
  "::: figure $x^6-2x+9$ 的部分图像 {#id}\n内容\n:::",
  "::: theorem 见[[#a_1]]，n=5 的情形 {#thm_1}\n内容\n:::",
  "```figure\nf(x) = x^2 {blue}\nA_1 = (0, 0) {label=\"$A_{1}$\"}\nstep 作 $y=x^2$ 的图像\ntext(A_1, \"原点 O\")\n```",
  "````\n::: figure x^2\n```figure\ntext(O, \"x^2\")\n```\n:::\n````",
];
for (const input of CLEAN) {
  test("不报：" + JSON.stringify(input).slice(0, 40), () => assert.deepEqual(check(input), []));
}

test("括号大小：确认修复后的写法", () => {
  const fixBracket = src => {
    const issue = check(src).find(i => /括号/.test(i.message));
    let out = src;
    for (const e of [...fixOf(issue)].sort((a, b) => b.from - a.from)) out = out.slice(0, e.from) + e.insert + out.slice(e.to);
    return out;
  };
  assert.equal(fixBracket("$f\\left(x^2\\right)y$"), "$f(x^2)y$");
  assert.equal(fixBracket("$\\left\\{ x \\right\\}$"), "$\\{ x \\}$");
  assert.equal(fixBracket("$\\left\\langle u, v\\right\\rangle$"), "$\\langle u, v\\rangle$");
  assert.equal(fixBracket("$$\n(1+\\frac{1}{n})^n\n$$"), "$$\n\\left(1+\\frac{1}{n}\\right)^n\n$$");
  assert.equal(fixBracket("$$\n\\{ \\frac{1}{n} \\}\n$$"), "$$\n\\left\\{ \\frac{1}{n} \\right\\}\n$$");
});

test("偏好：选 \\leq、正体 d 时不改它们", () => {
  const prefs = writingPreferences({ leq: "leq", diff: "upright" });
  assert.equal(fixAll("$a \\leq b$，$\\mathrm{d}x$", prefs), "$a \\leq b$，$\\mathrm{d}x$");
  assert.equal(fixAll("$a<=b$", prefs), "$a\\leq b$");
  assert.equal(fixAll("$a \\le b$", prefs), "$a \\leq b$");
});

test("偏好：矩阵用圆括号时反过来改", () => {
  const prefs = writingPreferences({ brackets: "pmatrix" });
  assert.equal(fixAll("$\\begin{bmatrix}a\\end{bmatrix}$", prefs), "$\\begin{pmatrix}a\\end{pmatrix}$");
  assert.equal(writingPreferences({}).brackets, "bmatrix");
});

test("偏好：关掉标点、空格检查后不再提示", () => {
  const prefs = writingPreferences({ punctuation: false, english: false, spacing: false });
  assert.deepEqual(check("中文English,设$x$为", prefs), []);
});

// 现有文章：修复一次后应该稳定（第二次检查没有可批量修复的建议），说明规则之间不打架
const ROOT = path.resolve(import.meta.dirname, "..", "content");
const articles = [];
for (const dir of ["notes/math", "notes/tools", "problems"]) {
  const full = path.join(ROOT, dir);
  if (fs.existsSync(full)) for (const f of fs.readdirSync(full)) if (f.endsWith(".md")) articles.push(path.join(full, f));
}
for (const file of articles) {
  test("幂等：" + path.basename(file), () => {
    const body = fs.readFileSync(file, "utf8").replace(/\r\n?/g, "\n").replace(/^---\n[\s\S]*?\n---\n+/, "");
    const fixed = fixAll(body);
    assert.equal(fixOnce(fixed), fixed);
  });
}

test("保存时自动规范：和反复一键修复的结果一样，并给出每一轮的修改", () => {
  const src = "设$x$为实数,用到了 Gauss, 然后(注)\n\nHello，world";
  const { text, passes } = normalizeText(src, t => parser.parse(t), writingPreferences());
  assert.equal(text, fixAll(src));
  assert.ok(passes.length >= 1);
  assert.deepEqual(normalizeText(text, t => parser.parse(t), writingPreferences()).passes, []);
});

// Tab 跳出括号：| 是光标，左边是按 Tab 之前，右边是之后；null 表示不跳（Tab 照常缩进）
test("Tab 跳出括号", () => {
  const cases = [
    ["\\left( \\sum_{i\\in M}\\omega^i| \\right)", "\\left( \\sum_{i\\in M}\\omega^i \\right)|"],
    ["\\left( \\sum_{i|\\in M}\\omega^i \\right)", "\\left( \\sum_{i\\in M}|\\omega^i \\right)"],
    ["\\frac{a|}{b}", "\\frac{a}{|b}"],
    ["\\frac{a}{b|}+1", "\\frac{a}{b}|+1"],
    ["\\left\\{ x| \\right\\} y", "\\left\\{ x \\right\\}| y"],
    ["\\left\\langle u, v| \\right\\rangle", "\\left\\langle u, v \\right\\rangle|"],
    ["\\sqrt{17+3\\sqrt{17}|}-1", "\\sqrt{17+3\\sqrt{17}}|-1"],
    ["\\Bigg(-1+x|\\Bigg)", "\\Bigg(-1+x\\Bigg)|"],
    ["见 [[单位根|]]。", "见 [[单位根]]|。"],
    ["$\\alpha|$ 和", "$\\alpha$| 和"],
    ["和 |$b$", null],
    ["|\\left( x \\right)", null],
    ["  |x", null],
    ["a \\\\ b|", null],
  ];
  for (const [before, after] of cases) {
    const col = before.indexOf("|"), line = before.replace("|", "");
    const to = jumpOutTarget(line, col);
    assert.equal(to < 0 ? null : line.slice(0, to) + "|" + line.slice(to), after, before);
  }
});

// 「\」加换行也是空格命令；检查时不能崩溃，否则后台存不了
test("反斜杠后面直接换行，检查不出错", () => {
  for (const tex of ["(a,\\\nb)", "x^\\\n2", "a_\\\nb", "\\frac\\\n12", "\\sum_\\\n1", "\\left(a,\\\nb\\right)", "\\mathrm\\\nx"])
    for (const src of [`$$\n${tex}\n$$`, `$${tex}$`]) assert.doesNotThrow(() => check(src), JSON.stringify(src));
});

// 漏改的全角括号、标点：渲染时当半角，\text{…} 里的不动
test("渲染：公式里的全角括号当半角", () => {
  assert.equal(halfWidthTex("x\\in（0，1]"), "x\\in(0,1]");
  assert.equal(halfWidthTex("f\\left（x\\right）"), "f\\left(x\\right)");
  assert.equal(halfWidthTex("x \\text{（其中 $x$，略）}（1）"), "x \\text{（其中 $x$，略）}(1)");
  const html = createMarkdown().render("$f\\left（x\\right）$");
  assert.ok(!html.includes("katex-error") && !html.includes("（"), html);
});

// 工具栏改样式的测试：npm run test:writing
//   「」标出选中的范围；改完以后的文字和选中范围也这样写
import test from "node:test";
import assert from "node:assert/strict";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { texMarkdown } from "./tex-markdown.js";
import { applyStyle, applyWrap, currentStyle } from "./style-tools.js";
import { styleContext } from "./style-context.js";
import { normalizeText, writingPreferences } from "./writing.js";
import { jumpOutTarget } from "./jump-out.js";
import { createMarkdown } from "../scripts/build.mjs";

const parser = markdown({ base: markdownLanguage, extensions: [texMarkdown] }).language.parser;
function ctx(marked, open = false) {
  const from = marked.indexOf("「"), to = marked.indexOf("」") - 1;
  const doc = marked.replace("「", "").replace("」", "");
  return { ...styleContext(doc, parser.parse(doc)), from, to, open };
}
function show(marked, r) {
  if (r.error) return "× " + r.error;
  let doc = marked.replace("「", "").replace("」", "");
  for (const c of [...r.changes].reverse()) doc = doc.slice(0, c.from) + c.insert + doc.slice(c.to);
  return doc.slice(0, r.from) + "「" + doc.slice(r.from, r.to) + "」" + doc.slice(r.to);
}
const style = (s, patch, open) => show(s, applyStyle(ctx(s, open), patch));
const wrap = (s, w) => show(s, applyWrap(ctx(s), w));
const eq = (a, b) => assert.equal(a, b);

test("公式里的一段：套上、换掉、去掉", () => {
  eq(style("设 $a+「b」$", { size: "large" }), "设 $a+「{\\large b}」$");
  eq(style("设 $a+「{\\large b}」$", { size: "small" }), "设 $a+「{\\small b}」$");
  eq(style("设 $a+{\\large 「b」}$", { size: "" }), "设 $a+「b」$");
  eq(style("$「{\\large b}」+1$", { color: "red" }), "$「{\\large \\textcolor{red}{b}}」+1$");
  eq(style("$「{\\large \\textcolor{red}{b}}」+1$", { color: "blue" }), "$「{\\large \\textcolor{blue}{b}}」+1$");
  eq(style("$\\mathbf{「x」}+1$", { font: "mathbb" }), "$「\\mathbb{x}」+1$");
  eq(style("$「\\mathbb{x}」+1$", { font: "mathbb" }), "$「x」+1$");
});

test("向量：三种形式互相换，再点一次去掉", () => {
  eq(style("$「v」+w$", { vector: "boldsymbol" }), "$「\\boldsymbol{v}」+w$");
  eq(style("$「\\boldsymbol{v}」+w$", { vector: "vec" }), "$「\\vec{v}」+w$");
  eq(style("$「\\vec{v}」+w$", { vector: "vec" }), "$「v」+w$");
  eq(style("设「v」是", { vector: "vec" }), "设「$\\vec{v}$」是");
  eq(style("设「」是", { vector: "vec" }), "设$\\vec{「」}$是");
});

test("公式：补全切断的命令和参数，上下标加花括号，命令后面留空格", () => {
  eq(style("$1+\\al「ph」a x$", { color: "red" }), "$1+「\\textcolor{red}{\\alpha}」 x$");
  eq(style("$1+「\\frac」{1}{2}$", { color: "red" }), "$1+「\\textcolor{red}{\\frac{1}{2}}」$");
  eq(style("$x^「2」$", { color: "red" }), "$x^{「\\textcolor{red}{2}」}$");
  eq(style("$\\textcolor{red}{「\\alpha」}x$", { color: "" }), "$「\\alpha」 x$");
  eq(style("$\\cdot{\\large 「x」}+1$", { size: "" }), "$\\cdot 「x」+1$");
  eq(style("$\\frac{「a}{b」}$", { size: "large" }), "× 选中的公式不完整：括号或环境缺了一半");
  eq(style("$1+「\\left( x」 \\right)$", { size: "large" }), "× 选中的公式不完整：括号或环境缺了一半");
});

test("整个公式：字号写在最前面；跨了 & 和换行的一格一格改", () => {
  eq(style("「$a=b$」", { size: "large" }), "「$\\large a=b$」");
  eq(style("「$\\large a=b$」", { size: "" }), "「$a=b$」");
  eq(style("「$$\na=b\n\\tag{1}\n$$」", { size: "large" }), "「$$\n\\large\na=b\n\\tag{1}\n$$」");
  eq(style("$$\n「\\large\na=b\n\\tag{1}」\n$$", { size: "Large" }), "「$$\n\\Large\na=b\n\\tag{1}\n$$」");
  eq(style("$$\n\\begin{aligned}\n「a&=b\\\\\nc」&=d\n\\end{aligned}\n$$", { color: "red" }),
    "$$\n\\begin{aligned}\n「\\textcolor{red}{a}&\\textcolor{red}{=b}\\\\\n\\textcolor{red}{c}」&=d\n\\end{aligned}\n$$");
});

test("正文：颜色、字号合在一起写，粗体斜体写在里面", () => {
  eq(style("这是「重点」。", { color: "red" }), "这是「[重点]{red}」。");
  eq(style("这是「[重点]{red}」。", { size: "large" }), "这是「[重点]{red large}」。");
  eq(style("这是[「重点」]{red large}。", { color: "" }), "这是「[重点]{large}」。");
  eq(style("这是「[重点]{large}」。", { size: "" }), "这是「重点」。");
  eq(style("这是「[重点]{red}」。", { font: "mathbf" }), "这是「[**重点**]{red}」。");
  eq(style("这是**「重点」**。", { color: "red" }), "这是「[**重点**]{red}」。");
  eq(style("这是「**重点**」。", { font: "mathbf" }), "这是「重点」。");
  eq(style("「重点，」后面", { font: "mathbf" }), "「**重点**，」后面");
  eq(style("「」", { color: "red" }), "[「」]{red}");
  eq(style("「」", { font: "mathbf" }), "**「」**");
  eq(style("「重点」", { font: "mathbb" }), "× 这个只用在公式里：先选中公式，或者选中字母");
  eq(style("实数集「R」", { font: "mathbb" }), "实数集「$\\mathbb{R}$」");
  eq(style("见「[链接」](a)", { color: "red" }), "× 选中的文字里方括号不完整，换个范围再试");
});

test("跨几行：列表标记、::: 行、代码不动，中间的公式按整个公式改", () => {
  eq(style("「## 标题\n\n- 甲 $x$\n::: theorem\n$$\na\n$$\n乙」", { color: "red" }),
    "## 「[标题]{red}\n\n- [甲 $x$]{red}\n::: theorem\n$$\n\\textcolor{red}{a}\n$$\n[乙]{red}」");
  eq(style("甲「乙 $a」+b$ 丙", { size: "large" }), "甲「[乙 $a+b$]{large}」 丙");
  eq(style("```\na「b」c\n```", { size: "large" }), "× 代码里的文字不能改样式");
});

test("还没写完的公式", () => {
  eq(style("设 $「」", { color: "red" }, true), "设 $\\textcolor{red}{「」}");
});

test("快捷写法：套上、去掉、光标停在空位", () => {
  const hat = { wrap: ["\\widehat{", "}"], short: ["\\hat{", "}"] }, frac = { wrap: ["\\frac{", "}{}"], cursor: 2 };
  eq(wrap("$「x」+1$", hat), "$「\\hat{x}」+1$");
  eq(wrap("$「AB」+1$", hat), "$「\\widehat{AB}」+1$");
  eq(wrap("$「\\hat{x}」+1$", hat), "$「x」+1$");
  eq(wrap("$「x+1」+1$", frac), "$\\frac{x+1}{「」}+1$");
  eq(wrap("$「」+1$", frac), "$\\frac{「」}{}+1$");
  eq(wrap("$2^「n」$", hat), "$2^{「\\hat{n}」}$");
  eq(wrap("「x」是", hat), "「$\\hat{x}$」是");
  eq(wrap("$$\n「a\\\\b」\n$$", hat), "× 一次只能选一个式子：不要跨过 & 或换行");
});

test("自动规范不动 {red}，方括号里外的文字照常检查；Tab 跳过整个 {red}", () => {
  const parse = s => parser.parse(s), fix = s => normalizeText(s, parse, writingPreferences()).text;
  eq(fix("这是[重点内容]{red large}之后的文字，还有[abc]{blue}。"), "这是[重点内容]{red large}之后的文字，还有[abc]{blue}。");
  eq(fix("这是[重点,内容]{red}。"), "这是[重点，内容]{red}。");
  eq(fix("这是[设 $x\\leq 1$ 时]{red}。"), "这是[设 $x\\leqslant 1$ 时]{red}。");
  eq(jumpOutTarget("a[b]{red large}c", 3), 15);
  eq(jumpOutTarget("a[b](c)", 3), 4);
});

test("菜单里打勾", () => {
  const cur = s => currentStyle(ctx(s));
  assert.deepEqual(cur("$「{\\large \\textcolor{red}{\\mathbf{x}}}」+1$"), { kind: "math", size: "large", color: "red", font: "mathbf", arrow: "" });
  assert.deepEqual(cur("[「x」]{blue}"), { kind: "text", size: "", color: "blue", font: "", arrow: "" });
});

test("网站上的样子", () => {
  const md = createMarkdown(), html = s => md.render(s, { warnings: [] });
  eq(html("这是[重点 $x$]{red large}。"), html("这是[重点 $x$]{large red}。").replace("tx-red tx-large", "tx-red tx-large"));
  assert.match(html("这是[重点]{red large}。"), /这是<span class="tx-red tx-large">重点<\/span>。/);
  assert.match(html("中[**粗**]{red}中"), /<span class="tx-red"><strong>粗<\/strong><\/span>中/);
  assert.match(html("[[链接](https://a.com/)]{blue}"), /<span class="tx-blue"><a href="https:\/\/a.com\/"/);
  assert.match(html("[a $x]$ b]{red}"), /<span class="tx-red">a /);
  // 不认识的名字、普通的方括号原样显示
  assert.match(html("[x]{pink} [y]{red blue} [z] {red} []{red}"), /\[x\]\{pink\} \[y\]\{red blue\} \[z\] \{red\} \[\]\{red\}/);
  // 公式里的颜色用网站的颜色（深色模式跟着换）
  assert.match(html("$\\textcolor{red}{x}$"), /style="color:var\(--tx-red\);?"/);
});

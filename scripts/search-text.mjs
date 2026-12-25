// 从渲染好的正文取文字：读者看到什么就取什么，引用取显示出来的「定理 1」，不取代码里的 id
//   searchBlocks  全站搜索的索引：一段一条，记着在哪一节。app.js 的本文搜索（postBlocks、textOf、mathText）用同样的规则，两边要一起改
//   lineText      一行纯文字：网页描述、RSS、目录和图的名字
// 测试：scripts/search-text.test.mjs；和网页上的本文搜索是否一致，由 npm run test:ui 核对
import { parseHtml, isTag, hasClass, isFormula, isFigure, allText, find } from "./html-tree.mjs";

// 公式：没有上下标、分数、根号，只有数字、字母和简单符号的（年份、n = 17）才当文字；从 MathML 里取，每个公式只有一份
const SIMPLE_MATH = /^[A-Za-z0-9 .,+=()/:!'%]+$/;
const LAID_OUT = new Set("msup msub msubsup mfrac msqrt mroot mover munder munderover mtable menclose".split(" "));
function mathText(node) {
  const math = find(node, n => n.tag === "math");
  if (!math || find(math, n => LAID_OUT.has(n.tag))) return "";
  const s = allText(math).replace(/[\u2061\u200b\u00a0]/g, "");
  return SIMPLE_MATH.test(s) ? s : "";
}

const tidy = s => s.replace(/\s+/g, " ").trim();

// 一段的文字；里面另外成段的（列表项里的段落、嵌套的列表）不算，它们自己会各成一段
const APART = new Set(["ul", "ol", "pre", "p"]);
function blockText(node) {
  let s = "";
  for (const n of node.children) {
    if (!isTag(n)) s += n;
    else if (isFormula(n)) s += mathText(n);
    else if (!APART.has(n.tag) && !hasClass(n, "formula") && !isFigure(n)) s += blockText(n) + (hasClass(n, "sb-head") ? " " : "");
  }
  return s;
}

// [{ text, head }]：head 是这一段所在的小标题的锚点（h1–h3），还没到第一个标题时是空的。标题自己不算一段
const BLOCK = new Set(["h4", "p", "li", "td", "th"]);
export function searchBlocks(html) {
  const out = [];
  let head = "";
  (function walk(node) {
    if (!isTag(node) || isFigure(node) || isFormula(node)) return;
    if (/^h[1-3]$/.test(node.tag)) { head = /\bid="([^"]*)"/.exec(node.attrs)?.[1] || head; return; }
    if (BLOCK.has(node.tag)) {
      const text = tidy(blockText(node));
      if (text) out.push({ text, head });
    }
    node.children.forEach(walk);
  })(parseHtml(html));
  return out;
}

// 排成一行：复杂的公式写成 …
export function lineText(html) {
  let s = "";
  (function walk(node) {
    if (!isTag(node)) { s += node; return; }
    if (isFormula(node)) { if (!hasClass(node, "tex-more")) s += mathText(node) || " … "; return; }
    if (isFigure(node)) return;
    node.children.forEach(walk);
    if (/^(p|li|br|h\d|td|th)$/.test(node.tag) || hasClass(node, "sb-head")) s += " ";
  })(parseHtml(html));
  return tidy(s).replace(/ (?=[，、。；：？！）])|(?<=[，、。；：？！（]) /g, "");
}

// 列表里整条都是链接：里面的链接、引用按钮只留文字、公式和加粗；引用两边留的空隙（xref--gl、xref--gr）保留
export function withoutLinks(html) {
  const plain = (_, attrs) => {
    const gap = (/\bclass="([^"]*)"/.exec(attrs)?.[1] || "").split(" ").filter(c => /^xref--g[lr]$/.test(c)).join(" ");
    return gap ? `<span class="${gap}">` : "<span>";
  };
  return html.replace(/<a\b([^>]*)>/g, plain).replace(/<\/a>/g, "</span>").replace(/<span\b([^>]*\bdata-xref=[^>]*)>/g, plain);
}

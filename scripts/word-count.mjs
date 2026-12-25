// 字数：网页和写作后台共用
//   countHtml    渲染后的字数：读者在网页上看到的文字，中文按字、英文和数字按词，标点不算。
//                公式没有公认的数法，不算进字数，单独数个数（写错的公式也算一个）；插图里的文字、公式、报错都不算（图的标题和说明算）
//                要等别的文章的引用换成「定理 1」以后再数（build.mjs 的 finalizePost）
//   countSource  源码的字符数：空格和换行不算，公式代码、插图代码都算
// 测试：scripts/word-count.test.mjs（npm run test:kb）
import { parseHtml, isTag, hasClass, isFormula, isFormulaStart, isFigure } from "./html-tree.mjs";

const SKIP = new Set(["svg", "script", "style", "template", "math"]);
// 这些标签不断开单词（加粗、链接、引用、颜色）；其余的断开，换行、图片也断开
const INLINE = new Set("a b i em strong span button code sub sup wbr".split(" "));

export function countText(text) {
  const han = (text.match(/\p{Script=Han}/gu) || []).length;
  const words = (text.replace(/\p{Script=Han}/gu, " ").match(/[\p{L}\p{N}]+(?:[.'’-][\p{L}\p{N}]+)*/gu) || []).length;
  return han + words;
}

export function countHtml(html) {
  let text = "", formulas = 0;
  (function walk(node) {
    if (!isTag(node)) { text += node; return; }
    if (isFormula(node)) { if (isFormulaStart(node)) formulas++; text += " "; return; }
    if (SKIP.has(node.tag) || isFigure(node)) { text += " "; return; }
    // 语义块的标题（.sb-head）写成 span，但单独占一行
    const apart = node.tag && (!INLINE.has(node.tag) || hasClass(node, "sb-head"));
    if (apart) text += " ";
    node.children.forEach(walk);
    if (apart) text += " ";
  })(parseHtml(html));
  return { words: countText(text), formulas };
}

export const countSource = source => [...source.replace(/\s+/gu, "")].length;

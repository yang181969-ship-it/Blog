// 字数：网页和写作后台共用
//   countHtml    渲染后的字数：读者在网页上看到的文字，中文按字、英文和数字按词，标点不算。
//                公式没有公认的数法，不算进字数，单独数个数；插图里的文字、公式都不算（图的标题和说明算）
//   countSource  源码的字符数：空格和换行不算，公式代码、插图代码都算
// 测试：scripts/word-count.test.mjs（npm run test:kb）

const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));
const SKIP = new Set(["svg", "script", "style", "template"]);
const FIGURE = /\bclass="fig-(?:stage|steps)[ "]/;   // 图上的标签叠在 svg 外面，分步说明是藏起来的列表
const ENTITIES = { "&amp;": " ", "&lt;": " ", "&gt;": " ", "&quot;": " ", "&#39;": "'", "&nbsp;": " " };

export function countText(text) {
  const han = (text.match(/\p{Script=Han}/gu) || []).length;
  const words = (text.replace(/\p{Script=Han}/gu, " ").match(/[\p{L}\p{N}]+(?:[.'’-][\p{L}\p{N}]+)*/gu) || []).length;
  return han + words;
}

export function countHtml(html) {
  let text = "", formulas = 0, last = 0, depth = 0;   // depth > 0：在公式或插图里面，记着还有几层没关上
  for (const m of html.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g)) {
    if (!depth) text += html.slice(last, m.index);
    last = m.index + m[0].length;
    const [, close, name, attrs] = m, tag = name?.toLowerCase();
    if (!tag || VOID.has(tag) || attrs.endsWith("/")) continue;
    if (depth) { depth += close ? -1 : 1; continue; }
    const formula = !close && /\bclass="katex(?: [^"]*)?"/.test(attrs);
    if (formula) formulas++;
    if (formula || (!close && (SKIP.has(tag) || FIGURE.test(attrs)))) depth = 1;
    // 行内标签（加粗、链接、引用）不断开单词，其余的断开；公式两边一定断开
    if (depth || !/^(a|b|i|em|strong|span|button|code|sub|sup)$/.test(tag)) text += " ";
  }
  if (!depth) text += html.slice(last);
  return { words: countText(text.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, e => ENTITIES[e])), formulas };
}

export const countSource = source => [...source.replace(/\s+/gu, "")].length;

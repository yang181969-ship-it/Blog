// 渲染好的正文（markdown-it 和 KaTeX 生成，标签都是配好对的）→ 一棵树。数字数、取搜索文字都在树上做，
//   哪些东西读者看得到、哪里断开，只在一个地方判断
//   节点：文字是字符串（实体已还原），标签是 { tag, cls, attrs, children }
// 测试：scripts/word-count.test.mjs、scripts/search-text.test.mjs
const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0", "#39": "'", "#x27": "'" };
export const decode = s => s.replace(/&(amp|lt|gt|quot|nbsp|#39|#x27);/g, (_, e) => ENTITIES[e]);

export function parseHtml(html) {
  const root = { tag: "", cls: [], attrs: "", children: [] }, stack = [root];
  const text = s => { if (s) stack.at(-1).children.push(decode(s)); };
  let last = 0;
  for (const m of html.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g)) {
    text(html.slice(last, m.index));
    last = m.index + m[0].length;
    const [, close, name, attrs] = m;
    if (!name) continue;   // 注释
    const tag = name.toLowerCase();
    if (close) { if (stack.length > 1) stack.pop(); continue; }
    const node = { tag, attrs, cls: (/\bclass="([^"]*)"/.exec(attrs)?.[1] || "").split(/\s+/).filter(Boolean), children: [] };
    stack.at(-1).children.push(node);
    if (!VOID.has(tag) && !attrs.endsWith("/")) stack.push(node);
  }
  text(html.slice(last));
  return root;
}

export const isTag = n => typeof n !== "string";
export const hasClass = (n, ...names) => names.some(c => n.cls.includes(c));
// 一个公式（tex-html.mjs）：最前面的一段算公式，被标点拆开的后几段（tex-more）不重复算；写错的公式也是一个公式
export const isFormula = n => hasClass(n, "katex", "katex-error");
export const isFormulaStart = n => isFormula(n) && !hasClass(n, "tex-more");
// 插图：图上的标签、分步说明、报错都不是正文
export const isFigure = n => hasClass(n, "fig", "fig-err");
export const allText = n => isTag(n) ? n.children.map(allText).join("") : n;
export function find(n, test) {
  if (!isTag(n)) return null;
  if (test(n)) return n;
  for (const c of n.children) { const hit = find(c, test); if (hit) return hit; }
  return null;
}

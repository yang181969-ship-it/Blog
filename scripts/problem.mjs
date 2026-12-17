// ============================================================
// 杂题的题目：从正文里取出来，给列表、搜索、浏览器标签用（杂题可以不写标题）
//   statementOf  「## 题目」到下一个 ## 之间的原文；没有这个标题就取第一个 ## 之前的内容
//   listSource   列表里显示的题目（Markdown）：去掉图、链接和引用的外壳，太长就只取前几段
//   leadOf       题目的第一句（Markdown，公式保留），相关杂题里用
//   leadText     题目的第一句（纯文字，公式写成 …），搜索、浏览器标签、后台列表用
// ============================================================
const LIST_MAX = 500;   // 列表最多显示约四行（样式里截断），多出来的不用放进页面

export function statementOf(body) {
  const text = body.replace(/\r\n/g, "\n");
  const head = /^##[ \t]*题目[ \t]*$/m.exec(text);
  const rest = head ? text.slice(head.index + head[0].length) : text;
  const next = /^##[ \t]/m.exec(rest);
  return (next ? rest.slice(0, next.index) : rest).trim();
}

// 列表整条都是链接，里面不能再有链接和按钮
function unwrap(src) {
  return src
    .replace(/^:::[ \t]*note\b[\s\S]*?^:::[ \t]*$/gm, "")
    .replace(/^:::[ \t]*figure\b[\s\S]*?^:::[ \t]*$/gm, "")
    .replace(/^```[\s\S]*?^```[ \t]*$/gm, "")
    .replace(/^:::.*$/gm, "")
    .replace(/^#{1,6}[ \t]+/gm, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[\[[^\]|\n]*\|([^\]\n]*)\]\]/g, "$1")
    .replace(/\[\[([^\]#\n]*)(?:#[^\]\n]*)?\]\]/g, "$1")
    .replace(/(?<!\\)\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function listSource(body) {
  const out = [];
  let size = 0;
  for (const block of unwrap(statementOf(body)).split(/\n\s*\n/)) {
    if (size >= LIST_MAX) break;
    out.push(block);
    size += block.length;
  }
  return out.join("\n\n");
}

// 到第一个句号、分号、冒号、问号、换行或单独成行的公式为止；行内公式里的标点不算
export function leadOf(body) {
  const text = unwrap(statementOf(body)).replace(/^(?:\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\])\s*/, "");
  return (/^(?:\$[^$\n]+\$|\\\([\s\S]*?\\\)|(?!\\\[)[^$。；：？\n])*/.exec(text)?.[0] || "").trim();
}

const MATH = /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\$[^$\n]+\$|\\\([\s\S]*?\\\)/g;
export const hideMath = src => src.replace(MATH, " … ");

export function leadText(body, max = 24) {
  const text = hideMath(leadOf(body)).replace(/\]\{[A-Za-z ]+\}/g, "]").replace(/[*_`[\]]/g, "").replace(/\s+/g, " ").replace(/([，、。（）]) | (?=[，、。（）])/g, "$1").trim();
  const chars = [...text];
  return chars.length > max ? chars.slice(0, max).join("").replace(/[\s…，、]+$/, "") + "…" : text;
}

// 编辑器里的公式语法：让 Markdown 解析器把公式当成一个整体，里面的 * _ 不再被当成强调
// 规则和 scripts/build.mjs 的 math_inline / math_block 一致：花括号配平 + 反斜杠转义
// 后台编辑器（admin.js）和写作检查的测试（writing.test.mjs）共用
import { Tag } from "@lezer/highlight";
import { styleAt } from "../scripts/text-style.mjs";

export const mathTag = Tag.define();
export const mathMarkTag = Tag.define();
const INLINE = [["$$", "$$"], ["$", "$"], ["\\(", "\\)"], ["\\[", "\\]"]];

function texEnd(cx, close, start) {
  let depth = 0;
  for (let i = start; i < cx.end; i++) {
    if (depth <= 0 && cx.slice(i, i + close.length) === close) return i;
    const ch = cx.char(i);
    if (ch === 92) i++;
    else if (ch === 123) depth++;
    else if (ch === 125) depth--;
  }
  return -1;
}

// [文字]{red large}（scripts/text-style.mjs）：from 处是 [，返回 ] 的位置；不是这种写法返回 -1
function styledEnd(cx, from) {
  let depth = 0;
  for (let i = from; i < cx.end; i++) {
    const ch = cx.char(i);
    if (ch === 92) i++;
    else if (ch === 36) { const e = texEnd(cx, "$", i + 1); if (e > 0) i = e; }
    else if (ch === 91) depth++;
    else if (ch === 93 && --depth === 0) return i > from + 1 && styleAt(cx.slice(i + 1, Math.min(cx.end, i + 41)), 0) ? i : -1;
  }
  return -1;
}

export const texMarkdown = {
  defineNodes: [
    { name: "BlockMath", block: true, style: mathTag },
    { name: "InlineMath", style: mathTag },
    { name: "MathMark", style: mathMarkTag },
    { name: "StyledText" },
    { name: "StyleMark", style: mathMarkTag },
  ],
  parseInline: [{
    name: "InlineMath",
    before: "Escape",
    parse(cx, next, pos) {
      if (next !== 36 /* $ */ && next !== 92 /* \ */) return -1;
      const d = INLINE.find(([l]) => cx.slice(pos, pos + l.length) === l);
      if (!d) return -1;
      const [l, r] = d;
      const end = texEnd(cx, r, pos + l.length);
      if (end < 0) return -1;
      return cx.addElement(cx.elt("InlineMath", pos, end + r.length, [
        cx.elt("MathMark", pos, pos + l.length),
        cx.elt("MathMark", end, end + r.length),
      ]));
    },
  }, {
    name: "StyledText",
    before: "Link",
    parse(cx, next, pos) {
      if (next !== 91 /* [ */) return -1;
      const end = styledEnd(cx, pos);
      if (end < 0) return -1;
      const to = end + 1 + styleAt(cx.slice(end + 1, Math.min(cx.end, end + 41)), 0).length;
      return cx.addElement(cx.elt("StyledText", pos, to, [
        cx.elt("StyleMark", pos, pos + 1),
        ...cx.parser.parseInline(cx.slice(pos + 1, end), pos + 1),
        cx.elt("StyleMark", end, to),
      ]));
    },
  }],
  parseBlock: [{
    name: "BlockMath",
    before: "FencedCode",
    parse(cx, line) {
      const rest = line.text.slice(line.pos);
      const close = rest.startsWith("$$") ? "$$" : rest.startsWith("\\[") ? "\\]" : null;
      if (!close) return false;
      const from = cx.lineStart + line.pos;
      const same = rest.indexOf(close, 2);
      if (same >= 0) {
        const to = from + same + 2;
        cx.nextLine();
        cx.addElement(cx.elt("BlockMath", from, to));
        return true;
      }
      while (cx.nextLine()) {
        const i = line.text.indexOf(close);
        if (i >= 0) {
          const to = cx.lineStart + i + 2;
          cx.nextLine();
          cx.addElement(cx.elt("BlockMath", from, to));
          return true;
        }
      }
      cx.addElement(cx.elt("BlockMath", from, cx.lineStart));   // 没有闭合：一直到文末，提醒还没写完
      return true;
    },
    endLeaf: (_cx, line) => /^(\$\$|\\\[)/.test(line.text.slice(line.pos)),
  }],
};

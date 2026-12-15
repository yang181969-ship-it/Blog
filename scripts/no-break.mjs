// 公式和紧贴的标点不分行：浏览器允许在行内公式的前后换行，「$x$，」的逗号会掉到下一行行首。
//   KaTeX 的行内公式是几段 .katex-base（在等号、加号后面断开），段与段之间可以换行。
//   把最后一段和后面的标点、第一段和前面的左括号左引号各放进一个 <span class="nb">（inline-block，样式在 _reader.scss），
//   这一小块不会拆开，公式其余的地方照常换行，长公式不会撑破纸张。
//   只在公式外面套 white-space: nowrap 没有用：.katex-base 是独立的块，它两边能不能换行不看外层的设置
//   （Chrome、Firefox、Safari 都一样）；整个公式不换行又会撑破窄屏。
//   直引号分不清左右，不管；公式和标点之间隔着加粗、颜色的边界时（**$x$**，）也不管。
export const CLOSERS = /^[，。、；：？！）」』】〕》〉”’…,.;:?!)\]%]+/;
export const OPENERS = /[（「『【〔《〈“‘(\[]+$/;

const BASE = '<span class="katex-base">';
const HEAD = '<span class="katex"><span class="katex-html" aria-hidden="true">', TAIL = "</span></span>";
const nb = s => `<span class="nb">${s}</span>`;

// html：KaTeX 输出的一个行内公式；before、after：已经转义好的标点
export function gluePunct(html, before, after) {
  if (!before && !after) return html;
  const bases = html.startsWith(HEAD + BASE) && html.endsWith(TAIL)
    ? html.slice(HEAD.length, -TAIL.length).split(BASE).slice(1).map(s => BASE + s) : [];
  if (bases.length < 2) return nb(before + html + after);   // 只有一段，或者是报错的公式
  const tex = list => list.length ? HEAD + list.join("") + TAIL : "";
  const first = before ? nb(before + tex([bases.shift()])) : "";
  const last = after ? nb(tex([bases.pop()]) + after) : "";
  return first + tex(bases) + last;
}

// Markdown：标点从旁边的文字移到公式的 meta 里，渲染公式时一起输出。
//   放在 core 规则的最后（锚点、引用都算完以后），所以不影响标题的锚点和引用两侧的间距
export function noBreakMath(md) {
  md.core.ruler.push("no_break_math", state => {
    for (const { type, children } of state.tokens) {
      if (type !== "inline" || !children) continue;
      children.forEach((token, i) => {
        if (token.type !== "math_inline" || token.meta.display) return;
        const prev = children[i - 1], next = children[i + 1];
        const before = prev?.type === "text" ? prev.content.match(OPENERS)?.[0] || "" : "";
        const after = next?.type === "text" ? next.content.match(CLOSERS)?.[0] || "" : "";
        if (before) prev.content = prev.content.slice(0, -before.length);
        if (after) next.content = next.content.slice(after.length);
        Object.assign(token.meta, { before, after });
      });
    }
  });
}

// 已经分好段的文字（插图的步骤说明）：parts 是 [文字, 公式, 文字, 公式…]，math、esc 把两种段变成 HTML
export function noBreakParts(parts, math, esc) {
  const rest = [...parts];
  let html = "";
  for (let i = 0; i < rest.length; i += 2) {
    const formula = rest[i + 1];
    if (formula === undefined) { html += esc(rest[i]); break; }
    const before = rest[i].match(OPENERS)?.[0] || "", after = (rest[i + 2] || "").match(CLOSERS)?.[0] || "";
    html += esc(rest[i].slice(0, rest[i].length - before.length)) + gluePunct(math(formula), esc(before), esc(after));
    if (after) rest[i + 2] = rest[i + 2].slice(after.length);
  }
  return html;
}

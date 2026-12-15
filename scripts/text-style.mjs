// ============================================================
// 正文文字的颜色和字号：[文字]{red}、[文字]{large}、[文字]{red large}
//   名字和公式里一样：颜色同 \textcolor{red}，字号同 \large（大小写有区别：large < Large < LARGE）
//   网站构建（build.mjs）、编辑器高亮（tex-markdown.js）、工具栏（style-tools.js）共用这一份
// ============================================================
export const TEXT_COLORS = ["red", "blue", "green", "orange", "purple", "yellow", "gray"];
export const TEXT_SIZES = ["footnotesize", "small", "large", "Large", "LARGE"];

// src 的 pos 处是不是 {red}、{large}、{red large}：返回 { color, size, length }，不是返回 null
export function styleAt(src, pos) {
  const m = /^\{([A-Za-z]+)(?: ([A-Za-z]+))?\}/.exec(src.slice(pos, pos + 40));
  if (!m) return null;
  const out = { color: "", size: "", length: m[0].length };
  for (const name of [m[1], m[2]]) {
    if (!name) continue;
    const key = TEXT_COLORS.includes(name) ? "color" : TEXT_SIZES.includes(name) ? "size" : "";
    if (!key || out[key]) return null;
    out[key] = name;
  }
  return out;
}
export const styleAttr = ({ color, size }) => `{${[color, size].filter(Boolean).join(" ")}}`;
export const styleClass = ({ color, size }) => [color, size].filter(Boolean).map(n => `tx-${n}`).join(" ");

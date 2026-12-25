// 公式 → HTML（KaTeX）。每个公式有两份：给眼睛看的 .katex-html（对读屏软件隐藏），和给读屏软件的 MathML（.katex-mathml，看不见）
//   KaTeX 附在 MathML 里的 TeX 源码去掉：读屏软件用不到，还会让页面变大
//   写错的公式（throwOnError: false）照 KaTeX 的样子原样标红，没有 MathML
// 一个公式被标点拆成几段时，MathML 只跟着第一段，见 no-break.mjs
export function texToHtml(katex, tex, options = {}) {
  return katex.renderToString(tex, { ...options, output: "htmlAndMathml" })
    .replace(/<math [^>]*?( display="block")?><semantics>([\s\S]*?)<annotation[^>]*>[^<]*<\/annotation><\/semantics><\/math>/g, "<math$1>$2</math>");
}

// 只留给眼睛看的那一份：字体按页面里看得见的字挑切片，MathML 里的字不用算。JSON 里的 < 写成 \u003c
export const withoutMathml = html => html.replace(/(?:<|\\u003c)math(?: [^>]*)?>[\s\S]*?(?:<|\\u003c)\/math>/g, "");

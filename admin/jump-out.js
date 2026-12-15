// Tab 跳出括号：光标在 \left( … \right)、{…}、(…)、[…]、[[…]]、$…$ 里面时，按 Tab 跳到右边的结尾后面
//   找这一行光标右边第一个「没配对的结尾」：} ) ] \} \right<定界符> ]]（左边的开头不用在同一行）
//   跳出 } 后紧跟着 {（比如 \frac{a}{b} 的第一个参数）就进到下一个 { 里
//   右边没有结尾时，光标在行内公式 $…$ 里、右边只隔着空格就是收尾的 $：跳到 $ 后面
//   光标左边只有空白（行首）时不跳，Tab 照常缩进；找不到可跳的位置也照常缩进
// 后台编辑器（admin.js）和测试（writing.test.mjs）共用
import { styleAt } from "../scripts/text-style.mjs";

const RIGHT_DELIM = /^\\right(?:\\[A-Za-z]+|\\[{}|]|[.)\]|/<>])/;
const LEFT_DELIM = /^\\left(?:\\[A-Za-z]+|\\[{}|]|[.(\[|/<>])/;

// line：这一行的文字；col：光标在行里的位置。返回跳到的位置，不跳返回 -1
//   跳出 [文字]{red} 的 ] 时连后面的 {red} 一起跳过
export function jumpOutTarget(line, col) {
  if (!line.slice(0, col).trim()) return -1;
  let depth = 0;
  for (let i = col; i < line.length; i++) {
    const rest = line.slice(i);
    const ch = line[i];
    let open = 0, close = 0;
    if (ch === "\\") {
      const right = RIGHT_DELIM.exec(rest), left = LEFT_DELIM.exec(rest);
      if (right) close = right[0].length;
      else if (left) open = left[0].length;
      else if (rest.startsWith("\\{")) open = 2;
      else if (rest.startsWith("\\}")) close = 2;
      else { i += /^\\(?:[A-Za-z]+|.)?/.exec(rest)[0].length - 1; continue; }   // 其他命令（\alpha、\,、\\）整个跳过
    } else if ("{([".includes(ch)) open = 1;
    else if ("})]".includes(ch)) close = ch === "]" && line[i + 1] === "]" && depth === 0 ? 2 : 1;
    if (open) { depth++; i += open - 1; continue; }
    if (close) {
      if (depth > 0) { depth--; i += close - 1; continue; }
      const to = i + close;
      if (ch === "]" && close === 1) return to + (styleAt(line, to)?.length || 0);
      return ch === "}" && line[to] === "{" ? to + 1 : to;
    }
  }
  // 行内公式的收尾 $：光标左边这一行里没转义的 $ 是奇数个（在公式里）
  const dollars = (line.slice(0, col).match(/(?<!\\)\$/g) || []).length;
  const m = /^\s*\$/.exec(line.slice(col));
  if (dollars % 2 === 1 && m) return col + m[0].length;
  return -1;
}

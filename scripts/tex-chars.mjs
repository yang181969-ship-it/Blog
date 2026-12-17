// 公式里的全角符号 → 半角。写作检查、打字时的自动纠正（admin/）和渲染（build.mjs、figure.mjs）共用这一份
//   中文输入法下 Shift 6 是「……」、Shift - 是「——」、\ 是「、」、` 是「·」
//   「……」「——」「、」也可能是有意写的：检查器只提示、不批量改，渲染时也不动
export const IME_IN_MATH = {
  "，": ",", "；": ";", "：": ":", "。": ".", "（": "(", "）": ")", "！": "!", "？": "?", "【": "[", "】": "]",
  "｛": "{", "｝": "}", "《": "<", "》": ">", "＜": "<", "＞": ">", "‘": "'", "’": "'", "｜": "|", "＝": "=",
  "＋": "+", "－": "-", "……": "^", "——": "_", "、": "\\", "·": "\\cdot ",
};

// 这些命令的参数是文字、名字或选项，不按公式处理
const TEXT_ARG = /\\(?:text(?:bf|it|rm|sf|tt|normal|up)?|mbox|operatorname\*?|mathrm|label|tag\*?|color|textcolor|href|url|hspace|vspace|begin|end)\s*\{/g;

// s[i] 是 {：返回配对的 } 之后的位置；没有配对返回 -1
export function groupEnd(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") j++;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return j + 1;
  }
  return -1;
}

// 公式里哪些位置是文字：返回判断函数 inText(i)
export function textRanges(s) {
  const ranges = [];
  for (const m of s.matchAll(TEXT_ARG)) {
    const stop = groupEnd(s, m.index + m[0].length - 1);
    ranges.push([m.index, stop < 0 ? s.length : stop]);
  }
  return i => ranges.some(([a, b]) => i >= a && i < b);
}

// 渲染前用：漏改的全角括号、标点当半角处理（不然 \left（ 会报错，（0,1] 的括号是中文字形）；\text{…} 里的照原样
const FULL_WIDTH = /[，；：（）！？【】｛｝《》＜＞‘’｜＝＋－·]/g;
export function halfWidthTex(tex) {
  if (tex.search(FULL_WIDTH) < 0) return tex;
  const inText = textRanges(tex);
  return tex.replace(FULL_WIDTH, (ch, i) => inText(i) ? ch : IME_IN_MATH[ch]);
}

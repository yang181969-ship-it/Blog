// 两份文字按行比较：[{ type: "same" | "del" | "add", text }]，del 只在 a 里，add 只在 b 里
export function lineDiff(a, b) {
  const x = a.split("\n"), y = b.split("\n");
  let start = 0, ex = x.length, ey = y.length;
  while (start < ex && start < ey && x[start] === y[start]) start++;
  while (ex > start && ey > start && x[ex - 1] === y[ey - 1]) { ex--; ey--; }
  const n = ex - start, m = ey - start;
  // 最长公共子序列；中间这一段一般只有几行
  const len = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    len[i][j] = x[start + i] === y[start + j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  }
  const out = x.slice(0, start).map(text => ({ type: "same", text }));
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && x[start + i] === y[start + j]) { out.push({ type: "same", text: x[start + i] }); i++; j++; }
    else if (j >= m || (i < n && len[i + 1][j] >= len[i][j + 1])) out.push({ type: "del", text: x[start + i++] });
    else out.push({ type: "add", text: y[start + j++] });
  }
  return out.concat(x.slice(ex).map(text => ({ type: "same", text })));
}

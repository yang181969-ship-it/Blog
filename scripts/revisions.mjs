// ============================================================
// 修订记录：文件头里的 revisions，一行一条，「日期 说明」，新的写在上面（顺序写乱了也会按日期排）
//
//   revisions:
//     - 2026-12-21 新增[[#注记一|注记]]。
//     - 2026-12-18 更正：[[#Step-2|Step 2]] 里的 $d$ 不总是对的，已改正。
//
//   只记内容上的改动，排版和错字不用记。「更正：」开头的在网页上标出「更正」
//   说明里可以写公式和 [[引用]]；引用本文的章节、块时，点了直接跳到那里
//   网页上的「修订于」取最新一条的日期。以前单独写的 updated 仍然认得，但有 revisions 时以它为准
// ============================================================

import { isDay } from "./dates.mjs";

// 文件头里的多行文字 → { list: [{ date, text, fix }]（新的在前）, warnings }
export function parseRevisions(value) {
  const list = [], warnings = [];
  String(value || "").split("\n").forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const m = /^(\d{4}-\d{2}-\d{2})(?:\s+(.*))?$/.exec(line);
    if (!m) {
      warnings.push(`修订记录第 ${i + 1} 条看不懂，要写成「2026-12-21 改了什么」：${line.slice(0, 40)}`);
      return;
    }
    if (!isDay(m[1])) { warnings.push(`修订记录第 ${i + 1} 条的日期 ${m[1]} 不存在，网页上不显示这一条`); return; }
    const fix = /^更正\s*[：:]\s*/.exec(m[2] || "");
    const text = (m[2] || "").slice(fix ? fix[0].length : 0).trim();
    if (!text) { warnings.push(`修订记录 ${m[1]} 这一条还没写改了什么，网页上不显示`); return; }
    list.push({ date: m[1], text, fix: !!fix });
  });
  list.sort((a, b) => b.date.localeCompare(a.date));   // 稳定排序：同一天的保持原来的先后
  return { list, warnings };
}

// 搜索索引的正文（build.mjs 的 plainText）
import test from "node:test";
import assert from "node:assert/strict";
import { plainText } from "./build.mjs";

const search = s => plainText(s, { simpleMath: true });

test("只有数字、字母和简单符号的行内公式留下来", () => {
  assert.equal(search("Gauss 在 $1796$ 年发现"), "Gauss 在 1796 年发现");
  assert.equal(search("设$n = 17$，\\(p\\) 是素数"), "设n = 17，p 是素数");
});

test("带命令、上下标的公式和块级公式照样去掉", () => {
  assert.equal(search("设 $\\omega^{13}$ 和 $x_1$ 满足"), "设 和 满足");
  assert.equal(search("得\n$$\n17\n$$\n完"), "得 完");
});

test("不加选项（字数、摘要）时公式全部去掉", () => {
  assert.equal(plainText("在 $1796$ 年"), "在 年");
});

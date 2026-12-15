// 杂题没有标题时，从正文取题目（scripts/problem.mjs）
import test from "node:test";
import assert from "node:assert/strict";
import { statementOf, listSource, leadOf, leadText } from "./problem.mjs";

test("取出题目一节，到下一个 ## 为止", () => {
  assert.equal(statementOf("## 题目\n求 $x$。\n\n### 提示\n想一想\n## 解答\n略"), "求 $x$。\n\n### 提示\n想一想");
  assert.equal(statementOf("## 题目\r\n求 $x$。\r\n## 解答\r\n略"), "求 $x$。");
  assert.equal(statementOf("求 $x$。\n\n## 解答\n略"), "求 $x$。");
  assert.equal(statementOf("## 题目\n\n## 解答\n略"), "");
  assert.equal(statementOf(""), "");
});

test("列表里的题目：去掉图、链接、引用的外壳，保留公式", () => {
  const body = "## 题目\n见[[单位根]]和[[#a|上图]]，[原题](https://a.b)。\n\n::: figure 图 {#f}\n```figure\nO = (0, 0)\n```\n:::\n\n![图](/a.png)\n\n$$\nx[1](2)\n$$\n## 解答";
  const src = listSource(body);
  assert.match(src, /^见单位根和上图，原题。/);
  assert.doesNotMatch(src, /figure|:::|https|\[\[|a\.png/);
  assert.match(src, /\$\$\nx/);
});

test("太长时只取前几段，不切断一段", () => {
  const p = "甲".repeat(300);
  assert.equal(listSource(`## 题目\n${[p, p, p, p].join("\n\n")}`), `${p}\n\n${p}`);
});

test("第一句：公式里的标点不算结尾", () => {
  assert.equal(leadOf("## 题目\n设 $f: A\\to B$，求 $a；b$。再求 $c$。"), "设 $f: A\\to B$，求 $a；b$");
  assert.equal(leadOf("## 题目\n求和：\n$$\n1+2\n$$"), "求和");
  assert.equal(leadOf("## 题目\n$$\nx=1\n$$\n求 $y$。"), "求 $y$");
  assert.equal(leadText("## 题目\n\n求 $\\tan\\frac{2\\pi}{13}$ 的值。"), "求 … 的值");
  assert.equal(leadText("## 题目\n" + "长".repeat(40) + "。"), "长".repeat(24) + "…");
  assert.equal(leadText("## 题目\n\n## 解答"), "");
});

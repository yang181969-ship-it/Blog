// 导出 Markdown 通用版（npm run test:kb 一起跑）：语义块、引用、插图、代码不动、zip
import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { createMarkdown } from "./build.mjs";
import { collector, portable, zip } from "./admin-md.mjs";

const md = createMarkdown();
const run = (text, opts) => {
  const out = collector(opts);
  return { text: portable(text, { md, out }), out };
};
const F = "```";

test("定理、证明变成引用块，编号写进去，证明结尾有 □", () => {
  const { text } = run("前文\n::: theorem 名称 {#thm-a}\n内容 $x$\n:::\n::: proof\n由[[#thm-a]]得。\n:::\n后文");
  assert.equal(text, "前文\n\n> **定理 1**（名称）\n>\n> 内容 $x$\n\n> **证明**\n>\n> 由定理 1得。\n>\n> □\n\n后文\n");
});

test("补充显示名称；结论块只留内容", () => {
  assert.equal(run("::: note 推导\n甲\n:::").text, "> **补充**：推导\n>\n> 甲\n");
  assert.equal(run("::: result\n$$\nx=1\n$$\n:::").text, "> $$\n> x=1\n> $$\n");
});

test("公式统一成 $，行间公式前后空一行；公式里的换行间距不动", () => {
  assert.equal(run("设 \\(x\\) 满足\n\\[\nx=1 \\\\[4pt]\n\\]\n所以").text, "设 $x$ 满足\n\n$$\nx=1 \\\\[4pt]\n$$\n\n所以\n");
});

test("颜色字号去掉；段内换行用两个空格；引用可以换文字", () => {
  assert.equal(run("用[**唯一** $a$]{red large}分解\n第二行").text, "用**唯一** $a$分解  \n第二行\n");
  assert.equal(run("::: lemma {#l}\n甲\n:::\n见[[#l|这里]]").text, "> **引理 1**\n>\n> 甲\n\n见这里\n");
});

test("代码里的示例一个字也不改", () => {
  const code = `${F}markdown\n::: theorem 名称 {#a}\n[[#a]] \\(x\\) [红]{red}\n\n\n:::\n${F}\n`;
  assert.equal(run(code).text, code);
  assert.equal(run("写 `[[#a]]`、`[红]{red}`、`\\(x\\)`").text, "写 `[[#a]]`、`[红]{red}`、`\\(x\\)`\n");
});

test("插图：展开时一步一张，不展开时只有一张", () => {
  const src = `::: figure 图名\n${F}figure\nstep 作 $A$\nA = (0, 0)\nstep 作 $B$\nB = (1, 0)\n${F}\n:::`;
  const all = run(src, { steps: true });
  assert.deepEqual(all.out.figures[0].shots, ["1-1", "1-2"]);
  assert.equal(all.text, "**图 1** · 图名\n\n![图 1 第 1 步](images/fig-1-1.png)\n\n第 1 步：作 $A$\n\n![图 1 第 2 步](images/fig-1-2.png)\n\n第 2 步：作 $B$\n");
  assert.equal(run(src).text, "**图 1** · 图名\n\n![图 1](images/fig-1.png)\n");
});

test("站内图片放进 images/，重名的加编号；站内链接补全域名", () => {
  const { text, out } = run("![甲](/assets/a/x.png) ![乙](/assets/b/x.png) [文](/notes/a/) [外](https://example.com/)");
  assert.equal(text, "![甲](images/x.png) ![乙](images/x-2.png) [文](https://blog.yang181969.com/notes/a/) [外](https://example.com/)\n");
  assert.equal(out.assets.size, 2);
});

test("zip：目录、校验和、UTF-8 文件名都对，内容能解出来", () => {
  const text = "正文".repeat(200), buf = zip([{ name: "文章.md", data: text }, { name: "images/a.png", data: Buffer.from([1, 2, 3]) }]);
  const end = buf.length - 22;
  assert.equal(buf.readUInt32LE(end), 0x06054b50);
  assert.equal(buf.readUInt16LE(end + 10), 2);
  let at = buf.readUInt32LE(end + 16);
  const files = [0, 1].map(() => {
    const method = buf.readUInt16LE(at + 10), crc = buf.readUInt32LE(at + 16), size = buf.readUInt32LE(at + 20);
    const len = buf.readUInt16LE(at + 28), local = buf.readUInt32LE(at + 42), start = local + 30 + buf.readUInt16LE(local + 26);
    const name = buf.toString("utf8", at + 46, at + 46 + len), packed = buf.subarray(start, start + size);
    const data = method ? zlib.inflateRawSync(packed) : packed;
    assert.equal(buf.readUInt16LE(at + 8), 0x0800);
    assert.equal(zlib.crc32(data), crc);
    at += 46 + len;
    return [name, data];
  });
  assert.deepEqual(files.map(f => f[0]), ["文章.md", "images/a.png"]);
  assert.equal(files[0][1].toString(), text);
  assert.deepEqual([...files[1][1]], [1, 2, 3]);
});

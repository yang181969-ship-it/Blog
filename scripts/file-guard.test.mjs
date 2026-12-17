// 保存前检查文件有没有被别处改过（file-guard.mjs）、按行比较（admin/line-diff.js）：npm run test:kb
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-guard-"));
process.env.ADMIN_CONFLICTS = path.join(dir, "conflicts");
const { checkRev, revOf } = await import("./file-guard.mjs");
const { lineDiff } = await import("../admin/line-diff.js");
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const file = path.join(dir, "a.md");
const backups = () => fs.existsSync(process.env.ADMIN_CONFLICTS) ? fs.readdirSync(process.env.ADMIN_CONFLICTS).map(f => fs.readFileSync(path.join(process.env.ADMIN_CONFLICTS, f), "utf8")) : [];

test("没被改过可以写；只换了换行符不算改过", () => {
  fs.writeFileSync(file, "一\r\n二\r\n");
  assert.equal(checkRev(file, revOf("一\n二\n"), "新"), null);
});

test("别处改过：不写，返回两边的内容；内容已经一样就不问", () => {
  fs.writeFileSync(file, "别处\n");
  const out = checkRev(file, revOf("原来\n"), "我的\n");
  assert.deepEqual(out, { conflict: true, theirs: "别处\n", mine: "我的\n", rev: revOf("别处\n") });
  assert.equal(checkRev(file, revOf("原来\n"), "别处\n"), null);
});

test("选了用自己的：先备份别处的；期间又被改过就再问一次", () => {
  const seen = revOf("别处\n");
  fs.writeFileSync(file, "又改了\n");
  assert.equal(checkRev(file, revOf("原来\n"), "我的\n", seen).rev, revOf("又改了\n"));
  assert.deepEqual(backups(), []);
  assert.equal(checkRev(file, revOf("原来\n"), "我的\n", revOf("又改了\n")), null);
  assert.deepEqual(backups(), ["又改了\n"]);
});

test("文件被删了也要问；旧版本的页面不给写", () => {
  fs.rmSync(file);
  assert.equal(checkRev(file, revOf("原来\n"), "我的\n").theirs, null);
  assert.equal(checkRev(file, revOf("原来\n"), "我的\n", ""), null);
  assert.throws(() => checkRev(file, undefined, "我的\n"), /旧版本/);
});

test("按行比较", () => {
  const show = (a, b) => lineDiff(a, b).map(r => ({ same: " ", del: "-", add: "+" })[r.type] + r.text).join("|");
  assert.equal(show("a\nb\nc", "a\nB\nc"), " a|-b|+B| c");
  assert.equal(show("a\nb", "a\nx\nb\ny"), " a|+x| b|+y");
  assert.equal(show("a", "a"), " a");
});

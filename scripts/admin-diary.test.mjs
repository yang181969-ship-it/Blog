// 日记的读写（admin-diary.mjs）：只在自己的文件夹里动，npm run test:kb
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "blog-diary-"));
const dir = path.join(root, "日记");
process.env.DIARY_DIR = dir;
const diary = await import("./admin-diary.mjs");
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const DAY = "日记/2026-12-24.md";
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("x")]);

test("没写过的那天能打开，保存时才建文件夹和文件", () => {
  assert.deepEqual(diary.listDays().entries, []);
  const day = diary.readDay(DAY);
  assert.equal(day.exists, false);
  assert.equal(fs.existsSync(dir), false);
  const out = diary.saveDay({ path: DAY, data: day.data, body: "今天下雪。\n", rev: day.rev });
  assert.equal(out.path, DAY);
  assert.equal(fs.readFileSync(path.join(dir, "2026-12-24.md"), "utf8"), "---\ndate: 2026-12-24\n---\n\n今天下雪。\n");
  const again = diary.readDay(DAY);
  assert.deepEqual([again.exists, again.rev, again.body], [true, out.rev, "今天下雪。\n"]);
});

test("列表按日期从新到旧，带星期和第一句；别的文件不列", () => {
  diary.saveDay({ path: "日记/2026-12-25.md", data: {}, body: "![](图片/a.png)\n\n## **圣诞节**\n", rev: "" });
  fs.writeFileSync(path.join(dir, "随手记.md"), "x");
  fs.writeFileSync(path.join(dir, "2026-02-30.md"), "x");
  assert.deepEqual(diary.listDays().entries.map(e => [e.date, e.title, e.lead]), [
    ["2026-12-25", "2026 年 12 月 25 日 星期五", "圣诞节"],
    ["2026-12-24", "2026 年 12 月 24 日 星期四", "今天下雪。"],
  ]);
});

test("同一天在另一个窗口写过：不覆盖；选了用自己的，先备份在日记文件夹里", () => {
  const out = diary.saveDay({ path: DAY, data: {}, body: "另一篇\n", rev: "" });
  assert.equal(out.conflict, true);
  assert.match(out.theirs, /今天下雪/);
  assert.ok(!diary.saveDay({ path: DAY, data: {}, body: "另一篇\n", rev: "", overwrite: out.rev }).conflict);
  const kept = fs.readdirSync(path.join(dir, "冲突备份"));
  assert.equal(kept.length, 1);
  assert.match(fs.readFileSync(path.join(dir, "冲突备份", kept[0]), "utf8"), /今天下雪/);
  assert.match(diary.keep(DAY, "我的").path, /^日记\/冲突备份\/2026-12-24 /);
});

test("只认「日记/日期.md」，别的路径都不给读写", () => {
  for (const rel of ["", "日记/../x.md", "日记/2026-13-01.md", "日记/a.md", "content/notes/math/a.md", "日记/冲突备份/2026-12-24.md"]) {
    assert.throws(() => diary.readDay(rel), /不允许/);
    assert.throws(() => diary.saveDay({ path: rel, data: {}, body: "", rev: "" }), /不允许/);
    assert.throws(() => diary.deleteDay({ path: rel }), /不允许/);
  }
  for (const name of ["../2026-12-24.md", "..\\a.png", "a/b.png", ""]) assert.equal(diary.imageFile(name), "");
});

test("图片存在日记文件夹里；删日记时只删没有别的日子用到的", () => {
  assert.throws(() => diary.saveImage({ bytes: Buffer.from("x"), type: "image/png" }), /对不上/);
  const a = diary.saveImage({ bytes: PNG, type: "image/png" }).url;
  const b = diary.saveImage({ bytes: Buffer.concat([PNG, PNG]), type: "image/png" }).url;
  const file = url => diary.imageFile(url.split("/")[1]);
  assert.ok(file(a).startsWith(path.join(dir, "图片")));
  const write = (day, body) => diary.saveDay({ path: day, data: {}, body, rev: diary.readDay(day).rev });
  write(DAY, `![](${a})\n\n![](${b})\n`);
  write("日记/2026-12-25.md", `![](${b})\n`);
  assert.equal(diary.deleteDay({ path: DAY, rev: diary.readDay(DAY).rev }).images, 1);
  assert.deepEqual([fs.existsSync(file(a)), fs.existsSync(file(b)), diary.readDay(DAY).exists], [false, true, false]);
});

// 删除前检查版本、删图片前看冲突备份（admin-store.mjs、admin-kb.mjs、admin-diary.mjs）：npm run test:kb
//   在临时目录的网站里跑，碰不到真的文章、日记、知识库
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { copySite } from "./test-site.mjs";

const copy = copySite();
Object.assign(process.env, copy.env);
test.after(() => copy.remove());
const { KB_DIR, DIARY_DIR, ADMIN_CONFLICTS } = copy.env;
const load = name => import(pathToFileURL(path.join(copy.site, "scripts", name)));
fs.mkdirSync(path.join(KB_DIR, "entries/math"), { recursive: true });
const store = await load("admin-store.mjs"), kb = await load("admin-kb.mjs"), diary = await load("admin-diary.mjs");

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("x")]);
const png = n => Buffer.concat([PNG, Buffer.from(String(n))]);
const DAY = "日记/2026-01-02.md";

// 每一种：建一个文件，返回 { path, rev }
const KINDS = {
  文章: { file: p => path.join(copy.site, p), remove: store.deletePost,
    make: () => store.savePost({ path: null, kind: "blog", folder: "math", data: { title: "草稿", slug: "d", date: "2026-01-01", type: "topic", draft: "true" }, body: "原文\n", rev: "" }) },
  条目: { file: p => path.join(KB_DIR, p), remove: kb.deleteEntry,
    make: () => kb.saveEntry({ path: null, id: "kk", discipline: "math", data: { title: "条目", kind: "definition" }, body: "原文\n", rev: "" }) },
  日记: { file: () => path.join(DIARY_DIR, "2026-01-02.md"), remove: async b => diary.deleteDay(b),
    make: () => diary.saveDay({ path: DAY, data: {}, body: "原文\n", rev: "" }) },
};
for (const [name, { file, remove, make }] of Object.entries(KINDS)) {
  test(`删除${name}：别处改过就不删；看过的那一版才能删`, async () => {
    const { path: rel, rev } = await make(), f = file(rel);
    fs.appendFileSync(f, "别处新写的\n");
    const out = await remove({ path: rel, rev });
    assert.equal(out.conflict, true);
    assert.match(out.theirs, /别处新写的/);
    assert.ok(fs.existsSync(f));
    fs.appendFileSync(f, "又写了\n");
    assert.equal((await remove({ path: rel, rev: out.rev })).conflict, true, "期间又被改过，再问一次");
    await assert.rejects(remove({ path: rel }), /旧版本/, "没带版本的旧页面");
    assert.ok(fs.existsSync(f));
    const again = await remove({ path: rel, rev });
    assert.equal((await remove({ path: rel, rev: again.rev })).path, rel);
    assert.ok(!fs.existsSync(f));
    await assert.rejects(remove({ path: rel, rev: again.rev }), /不存在/);
  });
  test(`删除${name}：没被改过直接删，只换了换行符不算改过`, async () => {
    const { path: rel, rev } = await make(), f = file(rel);
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/\n/g, "\r\n"));
    assert.equal((await remove({ path: rel, rev })).conflict, undefined);
    assert.ok(!fs.existsSync(f));
  });
}

test("删日记：冲突备份、别的笔记还在用的图片留着，只有这一天用的才删", () => {
  const [own, kept, noted] = [1, 2, 3].map(n => diary.saveImage({ bytes: png(n), type: "image/png" }).url);
  const has = url => fs.existsSync(path.join(DIARY_DIR, url));
  const { rev } = diary.saveDay({ path: DAY, data: {}, body: [own, kept, noted].map(u => `![](${u})`).join("\n\n"), rev: "" });
  diary.keep(DAY, `没选中的那份 ![](${kept})\n`);
  fs.writeFileSync(path.join(DIARY_DIR, "随手记.md"), `![](${noted})\n`);
  assert.equal(diary.deleteDay({ path: DAY, rev }).images, 1);
  assert.deepEqual([has(own), has(kept), has(noted)], [false, true, true]);
});

test("删日记：查不清图片还有谁在用时，日记也不删", () => {
  const { url } = diary.saveImage({ bytes: png(4), type: "image/png" });
  const { rev } = diary.saveDay({ path: DAY, data: {}, body: `![](${url})\n`, rev: "" });
  const broken = path.join(DIARY_DIR, "读不了.md");
  fs.mkdirSync(broken);   // 名字像笔记、其实是文件夹：读的时候会出错
  try {
    assert.throws(() => diary.deleteDay({ path: DAY, rev }));
    assert.ok(fs.existsSync(path.join(DIARY_DIR, "2026-01-02.md")) && fs.existsSync(path.join(DIARY_DIR, url)));
  } finally { fs.rmdirSync(broken); }
});

test("清理无用图片：冲突备份、知识库条目、快照还在用的不算无用，也不给删", async () => {
  const [kept, loose, inEntry, inSnapshot] = await Promise.all([5, 6, 7, 8].map(n => store.saveImage({ bytes: png(n), type: "image/png" })));
  fs.writeFileSync(path.join(KB_DIR, "entries/math/pic.md"), `---\ntitle: 有图\nkind: definition\n---\n![](${inEntry.url})\n`);
  fs.writeFileSync(path.join(copy.site, "content/_kb.json"), JSON.stringify({ entries: [{ body: `![](${inSnapshot.url})` }] }));
  fs.mkdirSync(ADMIN_CONFLICTS, { recursive: true });
  fs.writeFileSync(path.join(ADMIN_CONFLICTS, "草稿.md"), `![](${kept.url})\n`);
  const list = (await store.unusedImages()).map(i => i.url);
  assert.deepEqual([kept, inEntry, inSnapshot, loose].map(i => list.includes(i.url)), [false, false, false, true]);
  await assert.rejects(store.deleteImages({ paths: [`src${inEntry.url}`] }), /在用/);
  await assert.rejects(store.deleteImages({ paths: [`src${kept.url}`] }), /在用/);
  assert.ok(fs.existsSync(path.join(copy.site, "src", kept.url)));
});

// 保存条目不盖掉别的文件（admin-kb.mjs）：npm run test:kb
//   写坏的条目读不进来，不在列表里，但文件还在；在临时目录里跑，碰不到真的知识库
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { copySite } from "./test-site.mjs";

const copy = copySite();
Object.assign(process.env, copy.env);
test.after(() => copy.remove());
const ENTRIES = path.join(copy.env.KB_DIR, "entries");
fs.mkdirSync(path.join(ENTRIES, "math"), { recursive: true });
const kb = await import(pathToFileURL(path.join(copy.site, "scripts/admin-kb.mjs")));

const BROKEN = "---\ntitle: 写坏的\nkind: 不存在的类型\n---\n很重要的内容。\n";
const GOOD = "---\ntitle: 另一条\nkind: definition\n---\n别的内容。\n";
const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(ENTRIES, rel)), { recursive: true }); fs.writeFileSync(path.join(ENTRIES, rel), text); };
const read = rel => fs.readFileSync(path.join(ENTRIES, rel), "utf8");
const save = more => kb.saveEntry({ path: null, id: "kk", discipline: "math", data: { title: "条目", kind: "definition" }, body: "新写的\n", rev: "", ...more });
test.beforeEach(() => { fs.rmSync(ENTRIES, { recursive: true, force: true }); fs.mkdirSync(path.join(ENTRIES, "math"), { recursive: true }); });

test("新建：同名文件写坏了、没列出来，也不盖掉", async () => {
  put("math/kk.md", BROKEN);
  await assert.rejects(save(), /entries\/math\/kk\.md.*kind/s);
  assert.equal(read("math/kk.md"), BROKEN);
});

test("新建：写坏的同名文件在别的学科里，也不再建一个重复的 id", async () => {
  put("tools/kk.md", BROKEN);
  await assert.rejects(save(), /entries\/tools\/kk\.md/);
  assert.deepEqual([fs.existsSync(path.join(ENTRIES, "math/kk.md")), read("tools/kk.md")], [false, BROKEN]);
});

test("改 id：不盖掉写坏的同名文件，原来的条目和引用不动", async () => {
  const old = await save({ id: "old" });
  put("math/ref.md", "---\ntitle: 引用\nkind: definition\n---\n见 [[old]]。\n");
  put("math/kk.md", BROKEN);
  await assert.rejects(save({ path: old.path, rev: old.rev }), /entries\/math\/kk\.md/);
  assert.equal(read("math/kk.md"), BROKEN);
  assert.match(read("math/old.md"), /新写的/);
  assert.match(read("math/ref.md"), /\[\[old\]\]/);
});

for (const [name, text] of [["写坏的", BROKEN], ["正常的", GOOD]]) {
  test(`换学科：不盖掉那边${name}同名条目`, async () => {
    const old = await save({ discipline: "tools" });
    put("math/kk.md", text);
    await assert.rejects(save({ path: old.path, rev: old.rev }), /已经有/);
    assert.deepEqual([read("math/kk.md"), /新写的/.test(read("tools/kk.md"))], [text, true]);
  });
}

test("平常的新建、原地保存、改 id、换学科照常", async () => {
  const a = await save();
  const b = await save({ path: a.path, rev: a.rev, body: "改过\n" });
  const c = await save({ path: b.path, rev: b.rev, id: "new-id" });
  const d = await save({ path: c.path, rev: c.rev, id: "new-id", discipline: "tools" });
  assert.equal(d.path, "entries/tools/new-id.md");
  assert.deepEqual(fs.readdirSync(ENTRIES, { recursive: true }).filter(f => f.endsWith(".md")).map(f => f.replace(/\\/g, "/")), ["tools/new-id.md"]);
  await assert.rejects(save({ id: "new-id" }), /已经有/);
});

test("两个学科里已经有重复 id 时，原地保存还能存", async () => {
  const old = await save({ discipline: "tools" });
  put("math/kk.md", BROKEN);
  await save({ path: old.path, rev: old.rev, discipline: "tools", body: "改过\n" });
  assert.match(read("tools/kk.md"), /改过/);
});

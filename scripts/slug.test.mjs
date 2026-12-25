// 网址（slug）不撞名：[[slug#id]]、[[0003]] 只靠它找文章（build.mjs、admin-store.mjs）：npm run test:kb
//   在临时目录的网站里跑，碰不到真的文章
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { copySite } from "./test-site.mjs";

const copy = copySite();
Object.assign(process.env, copy.env);
test.after(() => copy.remove());
const load = name => import(pathToFileURL(path.join(copy.site, "scripts", name)));
const { parsePost, postIndex, findPost, loadTaxonomy } = await load("build.mjs"), store = await load("admin-store.mjs");

const at = rel => path.join(copy.site, rel);
const head = (slug, title = "文章") => `---\ntitle: ${title}\n${slug ? `slug: ${slug}\n` : ""}date: 2026-01-01\ntype: topic\n---\n正文。\n`;
const put = (rel, text) => { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), text); };
const save = more => store.savePost({ path: null, kind: "blog", folder: "math", data: { title: "新稿", slug: "new-one", date: "2026-01-01", type: "topic", draft: "true" }, body: "新写的\n", rev: "", ...more });
const data = slug => ({ title: "新稿", slug, date: "2026-01-01", type: "topic", draft: "true" });
test.beforeEach(() => { fs.rmSync(at("content/notes/math"), { recursive: true, force: true }); put("content/notes/math/x.md", head("x", "假文章")); });

const parse = (slug, rel = "math/a.md") => parsePost({ data: { ...data(slug), draft: "" }, body: "正文。\n", kind: "blog", rel, taxonomy: loadTaxonomy(), warnings: [] });

test("构建：博客不能用杂题编号的写法作网址，没写 slug、文件名是编号的也算", () => {
  for (const slug of ["0001", "2024", "杂题3", "杂题0012"]) assert.throws(() => parse(slug), /留给杂题/, slug);
  assert.throws(() => parse("", "math/0001.md"), /留给杂题/);
  for (const slug of ["001", "20240", "2024-note", "杂题选讲", "gosper"]) assert.equal(parse(slug).slug, slug);
});

test("[[杂题 9]] 不会指到网址写成 0009 的博客", () => {
  put("content/notes/math/a.md", head("0009", "冒充的"));
  assert.equal(findPost(postIndex(), "杂题 9"), null);
  put("content/problems/0009.md", "---\ndate: 2026-01-01\ndiscipline: math\n---\n题目。\n");
  try { assert.equal(findPost(postIndex(), "0009").kind, "problem"); } finally { fs.rmSync(at("content/problems/0009.md")); }
});

test("后台：新稿、改 slug 时撞名就不保存，说明和哪篇撞了；没写 slug 的按文件名算", async () => {
  await assert.rejects(save({ data: data("x") }), /《假文章》/);
  await assert.rejects(save({ data: data("0001") }), /留给杂题/);
  assert.deepEqual(fs.readdirSync(at("content/notes/math")), ["x.md"]);

  const a = await save(), before = fs.readFileSync(at(a.path), "utf8");
  await assert.rejects(save({ path: a.path, rev: a.rev, data: data("x") }), /《假文章》/);
  assert.equal(fs.readFileSync(at(a.path), "utf8"), before);
  await assert.rejects(save({ folder: "tools", data: { ...data(""), title: "x" } }), /《假文章》/);

  const b = await save({ path: a.path, rev: a.rev, data: data("other") });
  assert.match(fs.readFileSync(at(b.path), "utf8"), /slug: other/);
});

test("后台：文件里早就撞名的，正文照样能存，也能改成别的 slug", async () => {
  put("content/notes/math/b.md", head("x", "撞名的"));
  const { rev } = await store.readPost("content/notes/math/b.md");
  const out = await save({ path: "content/notes/math/b.md", rev, data: data("x"), body: "接着写\n" });
  assert.match(fs.readFileSync(at(out.path), "utf8"), /接着写/);
  await save({ path: out.path, rev: out.rev, data: data("free") });
});

test("后台：和已发布的文章撞名，不会被当成已发布而锁住网址；挪过文件夹的仍然认得", async () => {
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=", ...args], { cwd: copy.site, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("add", "content/notes/math/x.md");
  git("commit", "-q", "-m", "t");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  put("content/notes/math/b.md", head("x", "撞名的"));
  const b = await store.readPost("content/notes/math/b.md");
  assert.equal(b.published, false);
  assert.equal((await store.readPost("content/notes/math/x.md")).published, true);
  await save({ path: "content/notes/math/b.md", rev: b.rev, data: data("free") });

  put("content/notes/tools/x.md", fs.readFileSync(at("content/notes/math/x.md"), "utf8"));
  fs.rmSync(at("content/notes/math/x.md"));
  const moved = await store.readPost("content/notes/tools/x.md");
  assert.equal(moved.published, true);
  await assert.rejects(save({ path: "content/notes/tools/x.md", folder: "tools", rev: moved.rev, data: data("y") }), /已发布/);
  fs.rmSync(at("content/notes/tools"), { recursive: true });
});

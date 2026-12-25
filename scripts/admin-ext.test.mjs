// 预览里引用别的文章：照硬盘上已发布的文章来，不留删掉、改名、转草稿以前的（admin-ext.mjs），npm run test:server
//   在临时目录里真的启动写作后台，走保存、删除、预览的接口；碰不到真的文章、日记、知识库
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { copySite } from "./test-site.mjs";

const freePort = () => new Promise(resolve => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function start(files = {}) {
  const copy = copySite(), port = await freePort();
  const at = rel => path.join(copy.site, rel);
  for (const [rel, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), text); }
  const child = spawn(process.execPath, [at("scripts/admin.mjs")], {
    cwd: copy.site, env: { ...process.env, ...copy.env, PORT: port, ADMIN_CHILD: "first" }, stdio: ["ignore", "ignore", "pipe"],
  });
  let log = "";
  child.stderr.on("data", d => { log += d; });
  const closed = new Promise(r => child.on("close", r));
  const api = async (name, body) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/${name}`, body
      ? { method: "POST", headers: { "x-admin": "1" }, body: JSON.stringify(body) } : {});
    const out = await res.json();
    if (!res.ok) throw new Error(out.error);
    return out;
  };
  for (let i = 0; i < 300 && child.exitCode === null; i++) {
    if (await api("ping").catch(() => null)) break;
    await sleep(100);
  }
  return { at, api, log: () => log, stop: async () => { child.kill(); await closed; copy.remove(); } };
}

const TARGET = "content/notes/math/target.md", NEST = "content/notes/math/nest.md";
const head = (slug, more = "") => `---\ntitle: ${slug} 的标题\nslug: ${slug}\ndate: 2026-01-01\ntype: topic\n${more}---\n\n`;
const THEOREM = "::: theorem 甲定理 {#t1}\n内容一。\n:::\n";
const FILES = {
  [TARGET]: head("target") + THEOREM,
  [NEST]: head("nest") + "::: lemma 乙引理 {#n1}\n用到 [[target#t1]]。\n:::\n",
};

test("引用跟着文章变：删掉、改 slug、转草稿、在别处改过", { timeout: 90000 }, async t => {
  const s = await start(FILES);
  const render = body => s.api("render", { path: null, kind: "blog", folder: "math", data: { title: "正在写", slug: "me", date: "2026-01-01", type: "topic", ...body.data }, body: body.body });
  // 正文里写一个引用，返回 { 编辑器里的提示, 问题栏 }
  const ref = async raw => { const out = await render({ body: `见 [[${raw}]]。\n` }); return { hint: out.xrefs[0].hint, warn: out.warnings.join("\n"), html: out.html }; };
  const post = rel => s.api(`post?path=${encodeURIComponent(rel)}`);
  const save = async (rel, more = {}) => {
    const p = await post(rel);
    return s.api("save", { path: rel, kind: "blog", folder: "math", data: { ...p.data, ...more.data }, body: more.body ?? p.body, rev: p.rev });
  };
  const restore = () => { for (const [rel, text] of Object.entries(FILES)) fs.writeFileSync(s.at(rel), text); };
  const GONE = "找不到";
  try {
    assert.match((await ref("target#t1")).hint, /定理.*《target 的标题》/, s.log());

    await t.test("删掉", async () => {
      restore();
      await s.api("delete", { path: TARGET, rev: (await post(TARGET)).rev });
      const out = await ref("target#t1");
      assert.equal(out.hint, GONE);
      assert.match(out.warn, /没有网址为「target」的文章/);
      restore();
      assert.match((await ref("target#t1")).hint, /定理/, "放回来以后又能引用");
    });

    await t.test("改 slug：旧的没了，新的能用", async () => {
      restore();
      await save(TARGET, { data: { slug: "renamed" } });
      assert.equal((await ref("target#t1")).hint, GONE);
      assert.match((await ref("renamed#t1")).hint, /定理/);
      restore();
      assert.equal((await ref("renamed#t1")).hint, GONE);
    });

    await t.test("转草稿，再转回来", async () => {
      restore();
      await save(TARGET, { data: { draft: "true" } });
      const out = await ref("target#t1");
      assert.equal(out.hint, GONE);
      assert.match(out.warn, /没有网址为「target」的文章/, "不说成「文章里没有这个块」");
      await save(TARGET, { data: { draft: "" } });
      assert.match((await ref("target#t1")).hint, /定理/);
    });

    await t.test("后台以外改的也算：标题、块的 id、延伸阅读", async () => {
      restore();
      fs.writeFileSync(s.at(TARGET), FILES[TARGET].replace("target 的标题", "换了标题").replace("#t1", "#t2"));
      assert.equal((await ref("target#t1")).hint, GONE);
      assert.match((await ref("target#t2")).hint, /《换了标题》/);
      const out = await render({ data: { related: "target" }, body: "正文。\n" });
      assert.match(out.html, /class="after"[\s\S]*换了标题/);
      restore();
    });

    await t.test("别的文章的块里再引用的，侧栏里也跟着变", async () => {
      restore();
      const panel = html => JSON.parse(/id="rn-data">([\s\S]*?)<\/script>/.exec(html)[1]).ext["nest#n1"].html;
      assert.match(panel((await ref("nest#n1")).html), /href="\/notes\/target\/#t1"/);
      await s.api("delete", { path: TARGET, rev: (await post(TARGET)).rev });
      const gone = panel((await ref("nest#n1")).html);
      assert.match(gone, /xref--missing/);
      assert.doesNotMatch(gone, /href="\/notes\/target\//);
      restore();
      // 按名称引用的：定理挪到别的 slug 下面，链接跟过去
      fs.writeFileSync(s.at(NEST), FILES[NEST].replace("[[target#t1]]", "[[甲定理]]"));
      assert.match(panel((await ref("nest#n1")).html), /href="\/notes\/target\/#t1"/);
      await save(TARGET, { data: { slug: "renamed" } });
      assert.match(panel((await ref("nest#n1")).html), /href="\/notes\/renamed\/#t1"/);
      restore();
    });

    await t.test("字数和构建时一样：引用换成编号以后再数；条目的证明不算「网站上默认折叠」", async () => {
      restore();
      const out = await render({ body: "参见[[target#t1]]和 $a=b+c$，。\n" });
      assert.deepEqual([out.words, out.formulas], [6, 1]);   // 参见定理 1 和
      assert.match(out.html, /另有 1 个公式">6 字</);
      const entry = await s.api("kb-render", { path: null, id: "kk", discipline: "math", data: { title: "条目", kind: "theorem" }, body: "正文四字。\n\n::: proof\n略。\n:::\n" });
      assert.equal(entry.words, 7);   // 正文四字 + 证明 + 略
      assert.match(entry.html, /网站上默认折叠/);
    });

    await t.test("文章写坏了：先沿用上一次能用的", async () => {
      restore();
      await ref("target#t1");
      fs.writeFileSync(s.at(TARGET), "---\ntitle: 写了一半\n");
      assert.match((await ref("target#t1")).hint, /定理/);
      restore();
    });
  } finally { await s.stop(); }
});

test("启动时有别的文章写坏了、完整构建失败：好的文章照样能引用", { timeout: 60000 }, async () => {
  const s = await start({ ...FILES, "content/notes/math/broken.md": "---\ntitle: 没有日期\ntype: topic\n---\n正文。\n" });
  try {
    const out = await s.api("render", { path: null, kind: "blog", folder: "math", data: { title: "正在写", slug: "me", date: "2026-01-01", type: "topic" }, body: "见 [[target#t1]]。\n" });
    assert.match(out.xrefs[0].hint, /定理/, s.log());
  } finally { await s.stop(); }
});

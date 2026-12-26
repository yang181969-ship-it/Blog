// 测试用：在临时目录里放一份网站（只有一篇假文章），真的读写、启动都在那里，碰不到真的文章、日记、知识库
//   env 要交给子进程，或者在 import 临时目录里的脚本之前写进 process.env；用完调用 remove()
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function copySite() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-server-")), site = path.join(dir, "Blog");
  for (const name of ["scripts", "admin", "src", "package.json", "version.json", "activity.json"]) {
    fs.cpSync(path.join(ROOT, name), path.join(site, name), { recursive: true });
  }
  fs.mkdirSync(path.join(site, "content/notes/math"), { recursive: true });
  fs.mkdirSync(path.join(site, "content/problems"));
  for (const f of fs.readdirSync(path.join(ROOT, "content")).filter(f => f.endsWith(".json"))) fs.copyFileSync(path.join(ROOT, "content", f), path.join(site, "content", f));
  fs.copyFileSync(path.join(ROOT, "content/notes/_legacy.json"), path.join(site, "content/notes/_legacy.json"));
  fs.writeFileSync(path.join(site, "content/notes/math/x.md"), "---\ntitle: 假文章\nslug: x\ndate: 2026-01-01\ntype: topic\n---\n正文。\n");
  const link = path.join(site, "node_modules");
  fs.symlinkSync(path.join(ROOT, "node_modules"), link, "junction");
  return {
    site,
    env: { DIARY_DIR: path.join(dir, "日记"), KB_DIR: path.join(dir, "Knowledge"), ADMIN_CONFLICTS: path.join(dir, "conflicts") },
    remove() {
      fs.unlinkSync(link);   // 先拆掉指向真 node_modules 的链接（拆不掉就报错停下），再删临时目录
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

const freePort = () => new Promise(resolve => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// 在那份网站里真的启动写作后台；files：再放进去的文件
//   repo：把它变成 Git 仓库，files 都已提交、推送；「远端」是旁边的一个空仓库 origin.git，发布真的推到那里
export async function startAdmin(files = {}, { repo = false } = {}) {
  const copy = copySite(), port = await freePort();
  const at = rel => path.join(copy.site, rel);
  for (const [rel, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), text); }
  const git = (...args) => execFileSync("git", ["-c", "core.quotepath=false", ...args], { cwd: copy.site, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (repo) {
    const remote = path.join(copy.site, "..", "origin.git");
    for (const name of [".githooks", ".gitattributes", ".gitignore"]) fs.cpSync(path.join(ROOT, name), at(name), { recursive: true });
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
    git("init", "-q", "-b", "main");
    for (const [key, value] of [["user.name", "test"], ["user.email", "test@example.com"], ["core.autocrlf", "true"], ["core.safecrlf", "false"], ["core.hooksPath", ".githooks"]]) git("config", key, value);
    git("add", "--", ".gitattributes", ".gitignore", ".githooks", "admin", "content", "scripts", "src", "package.json", "version.json", "activity.json");
    git("commit", "-q", "-m", "开始");
    git("remote", "add", "origin", remote);
    git("push", "-q", "origin", "main");
  }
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
  return { at, api, git, env: copy.env, url: `http://localhost:${port}/`, log: () => log, stop: async () => { child.kill(); await closed; copy.remove(); } };
}

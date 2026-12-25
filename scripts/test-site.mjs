// 测试用：在临时目录里放一份网站（只有一篇假文章），真的读写、启动都在那里，碰不到真的文章、日记、知识库
//   env 要交给子进程，或者在 import 临时目录里的脚本之前写进 process.env；用完调用 remove()
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

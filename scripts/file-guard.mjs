// ============================================================
// 保存前检查：文件在后台打开以后有没有被别处改过（另一个窗口、编辑器、AI 助手……）
//   打开时把文件的版本 rev 交给页面，保存时带回来；和现在的文件对不上就不写，返回 { conflict }，由作者选用哪一份
//   没被选中的那一份先备份到 .admin/conflicts/（只在本机，不进仓库）
// 文章（admin-store.mjs）、知识库条目（admin-kb.mjs）、日记（admin-diary.mjs，备份放在它自己的文件夹里）共用
// ============================================================
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const BACKUP = process.env.ADMIN_CONFLICTS || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".admin", "conflicts");

const unix = text => text.replace(/\r\n?/g, "\n");   // Git 可能换掉换行符，这不算改动
export const revOf = text => crypto.createHash("sha256").update(unix(text)).digest("hex").slice(0, 16);
export const fileRev = file => fs.existsSync(file) ? revOf(fs.readFileSync(file, "utf8")) : "";

export function backup(name, text, dir = BACKUP) {
  const d = new Date(), two = n => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  const base = `${path.basename(name, ".md")} ${stamp}`;
  fs.mkdirSync(dir, { recursive: true });
  for (let n = 1; ; n++) {
    const file = path.join(dir, `${base}${n > 1 ? `-${n}` : ""}.md`);
    try { fs.writeFileSync(file, text, { flag: "wx" }); return `.admin/conflicts/${path.basename(file)}`; }
    catch (err) { if (err.code !== "EEXIST") throw err; }
  }
}

// 写之前调用。rev：页面打开（或上次保存）时的版本；next：准备写进去的内容
//   返回 null 可以写；返回 { conflict, theirs, rev } 不能写（theirs 是现在文件里的内容，文件没了是 null）
//   overwrite：作者看过差别、选了用自己的——只对他看到的那一版有效，期间又被改过就再问一次
export function checkRev(file, rev, next, overwrite, dir) {
  if (typeof rev !== "string") throw new Error("这个页面是旧版本，保存会盖掉别处的修改。请把还没保存的内容复制出来，再重新打开后台");
  const now = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  const current = now === null ? "" : revOf(now);
  if (current === rev || (now !== null && unix(now) === unix(next))) return null;
  if (overwrite !== undefined && overwrite === current) {
    if (now !== null) backup(file, now, dir);
    return null;
  }
  return { conflict: true, theirs: now === null ? null : unix(now), mine: next, rev: current };
}

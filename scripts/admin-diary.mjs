// ============================================================
// 写作后台：日记的读写。日记是私人的，只存在本机：
//   放在 Blog 旁边的「日记」文件夹（或环境变量 DIARY_DIR），不在任何 Git 仓库里，网站的构建、发布都读不到
//   一天一个文件「日记/2026-12-24.md」，文件头只有 date；粘贴的图片在「日记/图片/」
//   没有 Git 可以恢复：保存先写临时文件再换名，冲突时没选中的那份留在「日记/冲突备份/」
// 对外的路径写成「日记/2026-12-24.md」，和文章（content/…）、条目（entries/…）区分开
// ============================================================
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseFrontMatter } from "./build.mjs";
import { checkImage, serialize } from "./admin-store.mjs";
import { backup, checkDelete, checkRev, fileRev, revOf } from "./file-guard.mjs";

const DIR = path.resolve(process.env.DIARY_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "日记"));
const IMAGES = "图片";
const KEEP = path.join(DIR, "冲突备份");
const PREFIX = "日记/";

const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
export const isDiary = rel => String(rel || "").startsWith(PREFIX);
export function dayTitle(date) {
  const [y, m, d] = date.split("-").map(Number);
  return `${y} 年 ${m} 月 ${d} 日 星期${"日一二三四五六"[new Date(y, m - 1, d).getDay()]}`;
}

// 只认「日记/<日期>.md」，别的路径一律不碰
function resolveDay(rel) {
  const date = /^日记\/(\d{4}-\d{2}-\d{2})\.md$/.exec(String(rel || ""))?.[1];
  if (!date || !isDay(date)) throw new Error(`不允许的日记路径：${rel}`);
  return { date, file: path.join(DIR, `${date}.md`) };
}

function parse(source, rel) {
  try {
    const { data, body } = parseFrontMatter(source, rel);
    return { data, body: body.replace(/^\n+/, "") };
  } catch {
    return { data: {}, body: source.replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/^\n+/, "") };
  }
}

function writeSafe(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, content);
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

const days = () => !fs.existsSync(DIR) ? [] : fs.readdirSync(DIR).map(f => f.replace(/\.md$/, "")).filter(d => isDay(d) && fs.existsSync(path.join(DIR, `${d}.md`))).sort().reverse();
const bodyOf = date => parse(fs.readFileSync(path.join(DIR, `${date}.md`), "utf8"), date).body;
// 列表里的一句话：第一行有字的内容，去掉 Markdown 记号
const lead = body => (body.split("\n").map(s => s.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/^[#>\s*+-]+|[*_`]/g, "").trim()).find(Boolean) || "").slice(0, 60);

export const listDays = () => ({ dir: DIR, entries: days().map(date => ({ path: `${PREFIX}${date}.md`, date, title: dayTitle(date), lead: lead(bodyOf(date)) })) });

// 还没写过的那天：exists 是 false，保存时才建文件
export function readDay(rel) {
  const { date, file } = resolveDay(rel);
  if (!fs.existsSync(file)) return { path: `${PREFIX}${date}.md`, date, exists: false, rev: "", data: { date }, body: "" };
  const source = fs.readFileSync(file, "utf8");
  const { data, body } = parse(source, rel);
  return { path: `${PREFIX}${date}.md`, date, exists: true, rev: revOf(source), data: { ...data, date }, body };
}

export function saveDay({ path: rel, data, body, rev, overwrite }) {
  const { date, file } = resolveDay(rel);
  const source = serialize({ ...data, date }, String(body ?? ""));
  const conflict = checkRev(file, rev, source, overwrite, KEEP);
  if (conflict) return conflict;
  writeSafe(file, source);
  return { path: rel, rev: fileRev(file) };
}

const imagesIn = text => [...text.matchAll(/图片\/[^\s)"'<>\]]+/g)].map(m => path.basename(m[0]));

const notesIn = dir => !fs.existsSync(dir) ? [] : fs.readdirSync(dir).filter(f => f.endsWith(".md")).map(f => path.join(dir, f));

// 删除：文件和只有这一天用到的图片一起删掉，找不回来。在页面打开以后被别处改过就不删，返回 { conflict }
//   别的日子、冲突备份、文件夹里别的笔记还在用的图片留着；先全部查清再动手，中途读不了就什么都不删
export function deleteDay({ path: rel, rev }) {
  const { date, file } = resolveDay(rel);
  if (!fs.existsSync(file)) throw new Error("文件不存在");
  const conflict = checkDelete(file, rev);
  if (conflict) return conflict;
  const mine = new Set(imagesIn(bodyOf(date)));
  for (const f of [...notesIn(DIR), ...notesIn(KEEP)]) {
    if (f !== file) for (const name of imagesIn(fs.readFileSync(f, "utf8"))) mine.delete(name);
  }
  fs.rmSync(file);
  for (const name of mine) fs.rmSync(path.join(DIR, IMAGES, name), { force: true });
  return { path: rel, images: mine.size };
}

// 地址写相对路径「图片/…」：在后台、别的 Markdown 软件里都能显示
export function saveImage({ bytes, type }) {
  const ext = checkImage({ bytes, type });
  const name = `${crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 12)}.${ext}`;
  const file = path.join(DIR, IMAGES, name);
  if (!fs.existsSync(file)) writeSafe(file, bytes);
  return { url: `${IMAGES}/${name}`, bytes: bytes.length };
}
export const imageFile = name => /^[\w.-]+$/.test(name) ? path.join(DIR, IMAGES, name) : "";

export const keep = (rel, text) => ({ path: `${PREFIX}冲突备份/${path.basename(backup(resolveDay(rel).date, text, KEEP))}` });

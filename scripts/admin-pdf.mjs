// ============================================================
// 导出 PDF（写作后台的「导出」，admin.mjs 调用）
//   用本机的 Chrome / Edge 在后台打开导出页，打印成 A4 的 PDF，不装别的东西
//   导出页 = postPage 生成的文章页 + admin/export.css（纸张、分页）+ admin/export.js（代替 app.js：展开动图、缩小放不下的公式）
//   找不到浏览器时设置环境变量 CHROME=浏览器路径
// ============================================================

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { SITE, kbPanelHtml } from "./build.mjs";

const run = promisify(execFile);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const unesc = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

export function findBrowser() {
  const { ProgramFiles, LOCALAPPDATA } = process.env, x86 = process.env["ProgramFiles(x86)"];
  return [
    process.env.CHROME,
    ProgramFiles && `${ProgramFiles}\\Google\\Chrome\\Application\\chrome.exe`,
    x86 && `${x86}\\Google\\Chrome\\Application\\chrome.exe`,
    LOCALAPPDATA && `${LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
    x86 && `${x86}\\Microsoft\\Edge\\Application\\msedge.exe`,
    ProgramFiles && `${ProgramFiles}\\Microsoft\\Edge\\Application\\msedge.exe`,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome", "/usr/bin/chromium",
  ].filter(Boolean).find(p => fs.existsSync(p)) || "";
}

// 下载时的文件名（不带扩展名）：文章标题；没写标题的杂题用「杂题 5」。去掉 Windows 不允许的字符
export function exportName(post) {
  const title = post.kind === "problem" ? `杂题 ${post.number}${post.name ? ` ${post.name}` : ""}` : post.title;
  return title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "") || "未命名";
}

// 附录：正文引用过的知识库条目、别的文章的块，按出现顺序，各一次。条目里再引用的不往下找
export function appendix(html, { kb, ext }) {
  const seen = new Set(), items = [];
  for (const [, attr, raw] of html.matchAll(/data-(kb|key)="([^"]+)"/g)) {
    const key = unesc(raw), node = `${attr}:${key}`;
    if (seen.has(node)) continue;
    seen.add(node);
    if (attr === "kb") {
      const e = kb?.entries.get(key), r = kb?.rendered.get(key);
      if (e && r) items.push(`<section class="pdf-entry" id="${esc(refId(node))}">${kbPanelHtml({ ...e, html: r.html, proof: r.proof, see: [], links: [] }, { proofOpen: true })}</section>`);
    } else {
      const x = ext?.get(key);
      if (x) items.push(`<section class="pdf-entry" id="${esc(refId(node))}"><h3 class="rnote-title">《${esc(x.title)}》${esc(x.label)}</h3><div class="prose rnote-prose">${x.html}</div></section>`);
    }
  }
  return items.length ? `<section class="pdf-appendix"><h2>附录：文中引用的条目</h2>${items.join("\n")}</section>` : "";
}
const refId = node => `pdf-ref-${node}`;   // export.js 里按同样的写法找

// 文章页 → 导出页。options：steps 动图展开成每一步（否则只留画完的图），appendix 附录
export function exportPage(html, { base, options, appendixHtml = "" }) {
  const data = JSON.stringify({ steps: !!options.steps, site: SITE.url }).replace(/</g, "\\u003c");
  return html
    .replace("</head>", () => `<link rel="stylesheet" href="${base}export.css">\n<script type="application/json" id="export-opts">${data}</script>\n</head>`)
    .replace("</article>", () => `${appendixHtml}</article>`);
}

// 导出 Markdown 用的插图页：每张图一块，export.js 按 data-fig 记下每一步在页面上的位置
//   figures：admin-md.mjs 收集的 [{ n, src }]，html 是 renderFigure 的结果
export const figureBlocks = figures => figures.map(f => `<section class="sb sb-figure" data-fig="${f.n}" style="border:0">${f.html}</section>`).join("\n");

// 打开插图页，把每张图截成 PNG（两倍大小），返回 Map：「6-1」→ 图片
//   命令行截图一次只能截一张，所以用调试接口（Node 自带的 WebSocket）
export async function shootPage(url) {
  const browser = findBrowser();
  if (!browser) throw new Error("找不到 Chrome 或 Edge，没法生成插图（可以设置环境变量 CHROME=浏览器路径）");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-fig-")), profile = path.join(dir, "profile");
  const child = spawn(browser, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions", `--user-data-dir=${profile}`,
    "--remote-debugging-port=0", "--window-size=650,1000", "about:blank",
  ], { stdio: "ignore", windowsHide: true });
  const exited = new Promise(resolve => { child.on("exit", resolve); child.on("error", resolve); });
  const until = Date.now() + 60000;
  const poll = async (what, fn) => {
    for (;;) {
      const hit = await fn().catch(() => null);
      if (hit) return hit;
      if (Date.now() > until) throw new Error(`生成插图失败：${what}`);
      await new Promise(r => setTimeout(r, 50));
    }
  };
  let ws;
  try {
    const port = await poll("浏览器没有启动", async () => fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
    const page = await poll("浏览器没有打开页面", async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === "page"));
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error("生成插图失败：连不上浏览器")); });
    let seq = 0;
    const waiting = new Map();
    ws.onmessage = e => {
      const m = JSON.parse(e.data), w = waiting.get(m.id);
      if (!w) return;
      waiting.delete(m.id);
      if (m.error) w.reject(new Error(`生成插图失败：${m.error.message}`)); else w.resolve(m.result);
    };
    ws.onclose = () => { for (const w of waiting.values()) w.reject(new Error("生成插图失败：浏览器中途退出了")); };
    const call = (method, params = {}) => new Promise((resolve, reject) => {
      waiting.set(++seq, { resolve, reject });
      ws.send(JSON.stringify({ id: seq, method, params }));
    });
    await call("Page.navigate", { url });
    const { shots, error } = await poll("页面脚本没有跑完", async () =>
      (await call("Runtime.evaluate", { expression: "window.exportResult || null", returnByValue: true })).result.value);
    if (error) throw new Error(`生成插图失败：${error}`);
    const out = new Map();
    for (const { name, ...clip } of shots) {
      const { data } = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { ...clip, scale: 2 } });
      out.set(name, Buffer.from(data, "base64"));
    }
    return out;
  } finally {
    ws?.close();
    child.kill();
    await Promise.race([exited, new Promise(r => setTimeout(r, 3000))]);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* 临时文件 */ }
  }
}

// 打开 url，打印成 PDF，返回文件内容
export async function printPdf(url) {
  const browser = findBrowser();
  if (!browser) throw new Error("找不到 Chrome 或 Edge，没法生成 PDF（可以设置环境变量 CHROME=浏览器路径）");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-pdf-"));
  const file = path.join(dir, "out.pdf");
  try {
    // 窗口宽度等于纸上正文的宽度（A4 减页边距约 650px），这样量出来的和打印出来的一样
    await run(browser, [
      "--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions", `--user-data-dir=${path.join(dir, "profile")}`,
      "--window-size=650,1000", "--virtual-time-budget=30000", "--no-pdf-header-footer", "--generate-pdf-document-outline",
      `--print-to-pdf=${file}`, url,
    ], { timeout: 90000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
    if (!fs.existsSync(file)) throw new Error("浏览器没有生成文件");
    return fs.readFileSync(file);
  } catch (err) {
    throw new Error(`生成 PDF 失败：${err.killed ? "超过 90 秒没有完成" : err.message.split("\n")[0]}`);
  } finally {
    // 浏览器刚退出时配置文件夹可能还被占着：多试几次，删不掉就留给系统清理
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* 临时文件 */ }
  }
}

// ============================================================
// 写作后台：npm run admin → http://localhost:4322
//
//   右边写 Markdown + 公式，左边是真实的文章页面（同一个 parsePost / postPage、同一套样式），
//   保存写进 content/，发布 = 构建检查 + git commit + push（之后 Cloudflare 自动上线）
//
// 只监听本机（127.0.0.1），不需要登录。读写文件和 git 都在 admin-store.mjs 里。
// 所有后台地址都从 BASE 出发：本地是「/」；以后挂到 admin.yang181969.com/blog/ 时改成「/blog/」。
// 预览页里网站自己的资源（/css/、/js/、/assets/ …）仍然在根目录，直接用 dist/ 里的文件。
// ============================================================

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import {
  build, siteAssets, createMarkdown, parsePost, postPage, loadCategories,
  parseFrontMatter, fontFaces, SITE,
} from "./build.mjs";
import * as store from "./admin-store.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const ADMIN = path.join(ROOT, "admin");
const PORT = Number(process.env.PORT) || 4322;
const BASE = process.env.ADMIN_BASE || "/";
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

// ------------------------------------------------------------
// 启动：完整构建一次（预览页要用 dist/ 里的样式、脚本、纸纹、搜索索引）
// 有文章写坏了导致构建失败时，只生成资源，后台照样能打开去修
// ------------------------------------------------------------
let base;
try {
  base = (await build({ quiet: true })).ctx;
} catch (err) {
  console.warn(`⚠ 完整构建失败（后台仍可使用，发布前需要修好）：${err.message}`);
  base = siteAssets();
}

const fonts = fontFaces(null, `${BASE}fonts/`);   // 全部字体切片：新字也能用正式字体显示
const previewMd = createMarkdown({ lines: true });
let latestPreview = "";

// related（延伸阅读）要用到其他文章的标题和网址：只读文件头，不渲染
function slugIndex() {
  const map = new Map();
  const walk = dir => !fs.existsSync(dir) ? [] : fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".md") && !e.name.startsWith("_") ? [path.join(dir, e.name)] : []);
  for (const [kind, dir] of [["blog", "notes"], ["diary", "diary"]]) {
    for (const file of walk(path.join(ROOT, "content", dir))) {
      try {
        const { data } = parseFrontMatter(fs.readFileSync(file, "utf8"), file);
        const slug = data.slug || path.basename(file, ".md");
        map.set(slug, { slug, title: data.title || slug, url: kind === "diary" ? `/diary/${slug}/` : `/notes/${slug}/` });
      } catch { /* 写了一半的文件跳过 */ }
    }
  }
  return map;
}
let bySlug = slugIndex();

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// 预览：和构建走同一条路，只是 Markdown 带行号、字体用全量切片
function renderPreview({ path: rel, kind, folder, data, body }) {
  const warnings = [];
  const categories = loadCategories();
  const name = rel ? path.posix.basename(rel) : "preview.md";
  const postRel = kind === "diary" ? name : `${folder}/${name}`;
  const fields = { ...data, title: data.title || "（未命名）" };
  if (!fields.date) fields.date = today();
  const post = parsePost({ data: fields, body, kind, rel: postRel, categories, warnings, markdown: previewMd });
  const ctx = { ...base, categories, bySlug, warnings, assets: { ...base.assets, fonts: `${BASE}fonts.css` } };
  const html = postPage(post, ctx);
  // 构建警告以「content/…/xxx.md：」开头，后台里去掉文件名
  const clean = w => w.replace(/^content\/[^：]*：/, "");
  const seen = new Set();
  return {
    html,
    words: post.words,
    errors: post.mathErrors.filter(e => {
      const key = `${e.line}:${e.message}`;
      return seen.has(key) ? false : seen.add(key);
    }),
    warnings: warnings.filter(w => !w.includes("公式有误")).map(clean),
  };
}

// 发布：先完整构建（和 Cloudflare 上跑的是同一条命令），有错误就停；有警告时要求确认
async function publish({ message, force }) {
  let result;
  try {
    result = await build({ quiet: true });
  } catch (err) {
    return { ok: false, stage: "build", error: err.message };
  } finally {
    bySlug = slugIndex();
  }
  if (result.warnings.length && !force) return { ok: false, stage: "warnings", warnings: result.warnings };
  try {
    return { ok: true, ...(await store.publish({ message })), site: SITE.url };
  } catch (err) {
    return { ok: false, stage: "git", error: err.message };
  }
}

// ------------------------------------------------------------
// HTTP
// ------------------------------------------------------------
const API = {
  "GET posts": async () => ({ posts: await store.listPosts(), categories: loadCategories() }),
  "GET post": async (_body, url) => store.readPost(url.searchParams.get("path") || ""),
  "POST render": async body => {
    try {
      // 页面也存一份：预览需要整页重新加载时，加载的就是最新这一版
      const out = renderPreview(body);
      latestPreview = out.html;
      return { ...out, ok: true };
    } catch (err) {
      return { ok: false, error: err.message.replace(/^content\/[^：]*：/, "") };
    }
  },
  "POST save": async body => {
    const out = await store.savePost(body);
    bySlug = slugIndex();
    return out;
  },
  "POST delete": async body => {
    const out = await store.deletePost(body);
    bySlug = slugIndex();
    return out;
  },
  // 无用图片：texts 是后台里还没保存的编辑内容，里面引用的图片不算无用
  "POST images/unused": async body => ({ images: await store.unusedImages({ texts: body.texts || [] }) }),
  "POST images/delete": body => store.deleteImages({ paths: body.paths || [], texts: body.texts || [] }),
  // 图片：请求体就是图片本身（不是 JSON），文件名和类型放在地址里
  "POST upload": async (_body, url, req) => store.saveImage({
    bytes: await readRaw(req, 21 * 1024 * 1024),
    type: url.searchParams.get("type") || "",
    name: url.searchParams.get("name") || "",
  }),
  "GET status": () => store.status(),
  "POST publish": body => publish(body),
};

function send(res, status, type, body) {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}
const sendJson = (res, status, data) => send(res, status, TYPES[".json"], JSON.stringify(data));

function sendFile(res, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
  send(res, 200, TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", fs.readFileSync(file));
  return true;
}

function readRaw(req, limit = 16 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", c => {
      size += c.length;
      if (size > limit) { reject(new Error("请求太大")); req.destroy(); }
      else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readBody(req) {
  const raw = await readRaw(req);
  try { return raw.length ? JSON.parse(raw.toString("utf8")) : {}; }
  catch { throw new Error("请求不是合法的 JSON"); }
}

// 编辑器脚本：每次请求时用 esbuild 打包（几十毫秒），改了 admin/ 里的文件刷新页面就生效
async function bundle() {
  const out = await esbuild.build({
    entryPoints: [path.join(ADMIN, "admin.js")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    sourcemap: "inline",
    logLevel: "silent",
  });
  return out.outputFiles[0].contents;
}

const PLACEHOLDER = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><style>
html{height:100%;background:#E4E4E0;color:#686964;font:15px/1.6 system-ui,"Microsoft YaHei",sans-serif}
body{height:100%;margin:0;display:grid;place-items:center}</style></head><body><p>预览会出现在这里</p></body></html>`;

const server = http.createServer(async (req, res) => {
  // 只接受本机地址：防止别的网页借浏览器访问这个服务（DNS 重绑定）
  if (!HOSTS.has(req.headers.host)) return send(res, 403, "text/plain; charset=utf-8", "forbidden");
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(url.pathname);

  try {
    if (pathname.startsWith(`${BASE}api/`)) {
      // 写操作必须带自定义请求头、来源必须是本页：别的网站的页面发不出这样的请求
      if (req.method !== "GET") {
        const origin = req.headers.origin;
        if (req.headers["x-admin"] !== "1" || (origin && !HOSTS.has(origin.replace(/^https?:\/\//, "")))) {
          return sendJson(res, 403, { error: "forbidden" });
        }
      }
      const handler = API[`${req.method} ${pathname.slice(BASE.length + 4)}`];
      if (!handler) return sendJson(res, 404, { error: "没有这个接口" });
      const raw = pathname.endsWith("/upload");   // 上传图片：由接口自己读原始字节
      const body = req.method === "GET" || raw ? {} : await readBody(req);
      return sendJson(res, 200, await handler(body, url, req));
    }

    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "text/plain", "method not allowed");

    if (pathname === BASE || pathname === `${BASE}index.html`) {
      const html = fs.readFileSync(path.join(ADMIN, "index.html"), "utf8").replace("__BASE__", JSON.stringify(BASE));
      return send(res, 200, TYPES[".html"], html);
    }
    if (pathname === `${BASE}admin.js`) return send(res, 200, TYPES[".js"], await bundle());
    if (pathname === `${BASE}snippets.json`) {
      const file = path.join(ADMIN, "snippets.json");
      return send(res, 200, TYPES[".json"], fs.existsSync(file) ? fs.readFileSync(file) : "{}");
    }
    if (pathname === `${BASE}admin.css` || pathname === `${BASE}preview.js`) {
      return sendFile(res, path.join(ADMIN, pathname.slice(BASE.length)));
    }
    if (pathname === `${BASE}preview/`) {
      const html = latestPreview
        ? latestPreview.replace("</body>", `<script src="${BASE}preview.js"></script>\n</body>`)
        : PLACEHOLDER;
      return send(res, 200, TYPES[".html"], html);
    }
    if (pathname === `${BASE}fonts.css`) return send(res, 200, TYPES[".css"], fonts.css);
    if (pathname.startsWith(`${BASE}fonts/`)) {
      const [pkg, file] = pathname.slice(BASE.length + 6).split("/");
      const hit = fonts.files.find(f => f.pkg === pkg && f.file === file);
      if (hit) return sendFile(res, hit.from);
    }

    // 网站自己的资源：图片优先用 src/assets/ 里的原件（新放进去的图片不用重新构建），其余用 dist/
    if (pathname.startsWith("/assets/")) {
      const file = path.join(ROOT, "src", pathname);
      if (file.startsWith(path.join(ROOT, "src", "assets")) && sendFile(res, file)) return;
    }
    let file = path.join(DIST, pathname);
    if (!file.startsWith(DIST)) return send(res, 403, "text/plain", "forbidden");
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (sendFile(res, file)) return;
    send(res, 404, "text/plain; charset=utf-8", "not found");
  } catch (err) {
    console.error(err);
    if (pathname.startsWith(`${BASE}api/`)) sendJson(res, 500, { error: err.message });
    else send(res, 500, "text/plain; charset=utf-8", err.message);
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`\n  写作后台：http://localhost:${PORT}${BASE}\n  只在本机可以打开；Ctrl+C 退出\n`);
});

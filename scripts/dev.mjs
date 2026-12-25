// ============================================================
// 本地预览：npm run dev
//   1. 先完整构建一次
//   2. 在 http://localhost:4321 打开 dist/
//   3. content/、src/ 或知识库（../Knowledge/entries）里的文件一改，自动重新构建，浏览器自动刷新
// 自动刷新只在本地生效：脚本是服务器临时插进页面的，不会写进 dist/
// ============================================================

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./build.mjs";
import { kbDir } from "./kb.mjs";
import { parseRequest } from "./request-url.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const PORT = Number(process.env.PORT) || 4321;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const RELOAD = `<script>new EventSource("/__reload").onmessage = () => location.reload();</script>`;
const clients = new Set();

async function rebuild(reason) {
  try {
    await build({ quiet: true });
    console.log(`↻ ${reason}，已重新构建`);
    clients.forEach(res => res.write("data: reload\n\n"));
  } catch (err) {
    console.error(`✗ 构建失败：${err.message}`);
  }
}

await build();

http.createServer((req, res) => {
  const parsed = parseRequest(req.url);
  if (!parsed) { res.writeHead(400).end(); return; }
  const { pathname } = parsed;
  if (pathname === "/__reload") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write("\n");
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }

  // 和线上一样：/notes/xxx/ → /notes/xxx/index.html，找不到时给 404.html
  let file = path.join(DIST, pathname);
  if (!(file + path.sep).startsWith(DIST + path.sep)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  let status = 200;
  if (!fs.existsSync(file)) { file = path.join(DIST, "404.html"); status = 404; }

  const type = TYPES[path.extname(file)] || "application/octet-stream";
  let body = fs.readFileSync(file);
  if (type.startsWith("text/html")) body = body.toString().replace("</body>", `${RELOAD}</body>`);
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}).listen(PORT, () => {
  console.log(`\n  本地预览：http://localhost:${PORT}\n  改动 content/ 或 src/ 会自动刷新，Ctrl+C 退出\n`);
});

let timer = 0;
const kbEntries = path.join(kbDir(ROOT), "entries");
for (const [dir, label] of [[path.join(ROOT, "content"), "content"], [path.join(ROOT, "src"), "src"], [kbEntries, "Knowledge/entries"]]) {
  if (!fs.existsSync(dir)) continue;
  fs.watch(dir, { recursive: true }, (_event, name) => {
    // 构建自己会更新知识库快照：内容没变时不写，所以不会来回触发
    clearTimeout(timer);
    timer = setTimeout(() => rebuild(`${label}/${name ?? ""}`.replace(/\\/g, "/")), 120);
  });
}

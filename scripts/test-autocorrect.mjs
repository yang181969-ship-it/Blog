// 打字时自动纠正的测试（npm run test:autocorrect）：
//   把 admin/autocorrect.browser-test.js 打包成一个网页，用本机的 Chrome / Edge 无头运行，读回结果
//   找不到浏览器时设置环境变量 CHROME=浏览器路径
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const candidates = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome", "/usr/bin/chromium",
].filter(Boolean);
const chrome = candidates.find(p => fs.existsSync(p));
if (!chrome) {
  console.error("找不到 Chrome 或 Edge：请设置环境变量 CHROME=浏览器路径");
  process.exit(1);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-autocorrect-"));
try {
  const { outputFiles } = await esbuild.build({
    entryPoints: [path.join(ROOT, "admin/autocorrect.browser-test.js")],
    bundle: true, format: "esm", write: false, logLevel: "warning",
  });
  fs.writeFileSync(path.join(dir, "test.js"), outputFiles[0].text);
  fs.writeFileSync(path.join(dir, "index.html"), '<!DOCTYPE html><meta charset="utf-8"><body><script type="module" src="test.js"></script></body>');
  const html = execFileSync(chrome, [
    "--headless=new", "--disable-gpu", "--allow-file-access-from-files", `--user-data-dir=${path.join(dir, "profile")}`,
    "--virtual-time-budget=20000", "--dump-dom", pathToFileURL(path.join(dir, "index.html")).href,
  ], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024, timeout: 120000 });
  const m = /<pre id="result">([\s\S]*?)<\/pre>/.exec(html);
  if (!m) throw new Error("测试页没有输出结果（脚本可能出错了）");
  const decode = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  const results = JSON.parse(decode(m[1]));
  const failed = results.filter(r => !r.ok);
  for (const r of failed) console.log(`✗ ${r.start} + ${r.typed}\n    期望 ${r.expected}\n    实际 ${r.got}`);
  console.log(`${failed.length ? "✗" : "✓"} 自动纠正：${results.length - failed.length} / ${results.length} 通过`);
  process.exitCode = failed.length ? 1 : 0;
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

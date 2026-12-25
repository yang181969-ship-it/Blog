// 保存途中切换文章、删除前检查版本的测试（npm run test:switch）：
//   把 admin/switch.browser-test.js 连同真正的 admin.js 打包，放进后台的页面，用本机的 Chrome / Edge 无头运行，读回结果
//   服务器是测试里假的，不启动后台，不读写 content/、知识库和日记
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { findBrowser } from "./admin-pdf.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const chrome = process.env.CHROME || findBrowser();
if (!chrome) {
  console.error("找不到 Chrome 或 Edge：请设置环境变量 CHROME=浏览器路径");
  process.exit(1);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-switch-"));
try {
  const { outputFiles } = await esbuild.build({
    entryPoints: [path.join(ROOT, "admin/switch.browser-test.js")],
    bundle: true, format: "esm", target: "es2022", write: false, logLevel: "warning",
  });
  fs.writeFileSync(path.join(dir, "test.js"), outputFiles[0].text);
  const page = fs.readFileSync(path.join(ROOT, "admin/index.html"), "utf8")
    .replace("__BASE__", JSON.stringify("/"))
    .replace(/^.*<link rel="(?:icon|stylesheet)".*$/gm, "")
    .replace('src="admin.js"', 'src="test.js"');
  fs.writeFileSync(path.join(dir, "index.html"), page);
  // 等待都是虚拟时间，一两百秒的「等自动保存」实际几秒跑完
  const html = execFileSync(chrome, [
    "--headless=new", "--disable-gpu", "--allow-file-access-from-files", `--user-data-dir=${path.join(dir, "profile")}`,
    "--virtual-time-budget=300000", "--dump-dom", pathToFileURL(path.join(dir, "index.html")).href,
  ], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024, timeout: 120000, stdio: ["ignore", "pipe", "ignore"] });
  const m = /<pre id="result">([\s\S]*?)<\/pre>/.exec(html);
  if (!m) throw new Error("测试页没有输出结果（脚本可能出错了）");
  const decode = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  const results = JSON.parse(decode(m[1]));
  const failed = results.filter(r => !r.ok);
  for (const r of failed) console.log(`✗ ${r.name}\n    ${r.fails.join("\n    ")}`);
  console.log(`${failed.length ? "✗" : "✓"} 切换和删除：${results.length - failed.length} / ${results.length} 通过`);
  process.exitCode = failed.length ? 1 : 0;
} finally {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

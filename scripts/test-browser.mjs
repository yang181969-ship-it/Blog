// 测试用：在本机的 Chrome / Edge（无头）里打开网页，像人一样按键、点鼠标、改窗口大小（用浏览器的调试接口，不装别的东西）
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { findBrowser } from "./admin-pdf.mjs";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
// 把构建好的 dist/ 当网站打开；端口由系统分配
export async function serve(dist) {
  const server = http.createServer((req, res) => {
    let file = path.join(dist, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (file.startsWith(dist) && fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!file.startsWith(dist) || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" }).end(fs.readFileSync(file));
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const KEYS = { Tab: 9, Enter: 13, Escape: 27, " ": 32, ArrowUp: 38, ArrowDown: 40 };

export async function openBrowser() {
  const browser = findBrowser();
  if (!browser) throw new Error("找不到 Chrome 或 Edge：请设置环境变量 CHROME=浏览器路径");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-ui-"));
  const child = spawn(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions", `--user-data-dir=${dir}`, "--remote-debugging-port=0", "about:blank"], { stdio: "ignore", windowsHide: true });
  const exited = new Promise(r => { child.on("exit", r); child.on("error", r); });
  const poll = async (what, fn, ms = 15000) => {
    for (const until = Date.now() + ms; ;) {
      const hit = await fn().catch(err => { if (err.fatal) throw err; return null; });
      if (hit) return hit;
      if (Date.now() > until) throw new Error(`等不到：${what}`);
      await sleep(25);
    }
  };
  const port = await poll("浏览器启动", async () => fs.readFileSync(path.join(dir, "DevToolsActivePort"), "utf8").split("\n")[0]);
  const target = await poll("浏览器页面", async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === "page"));
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error("连不上浏览器")); });
  let seq = 0;
  const waiting = new Map(), errors = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.method === "Page.javascriptDialogOpening") call("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});   // 「还没保存，要离开吗」这类没人点会一直卡着
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result);
  };
  const call = (method, params = {}) => new Promise((resolve, reject) => { waiting.set(++seq, { resolve, reject }); ws.send(JSON.stringify({ id: seq, method, params })); });
  for (const d of ["Page", "Runtime", "Network", "DOM", "Accessibility"]) await call(`${d}.enable`);
  await call("Emulation.setFocusEmulationEnabled", { enabled: true });   // 无头窗口也当作在最前面，焦点才照常走
  await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });   // 不等动画

  // 在网页里运行一段代码，返回结果
  const run = async code => {
    const r = await call("Runtime.evaluate", { expression: code, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Object.assign(new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text), { fatal: true });
    return r.result.value;
  };
  let injected = null;
  return {
    run, call, errors, sleep,
    wait: (code, what = code) => poll(what, () => run(code), 5000),
    // block：这些地址打不开；before：网页自己的脚本之前先运行的代码
    async open(url, { width = 1440, height = 900, touch = false, block = [], before = "" } = {}) {
      await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: touch });
      await call("Emulation.setTouchEmulationEnabled", { enabled: touch });
      await call("Network.setBlockedURLs", { urls: block });
      await call("Network.setCacheDisabled", { cacheDisabled: true });
      if (injected) await call("Page.removeScriptToEvaluateOnNewDocument", { identifier: injected });
      injected = before ? (await call("Page.addScriptToEvaluateOnNewDocument", { source: before })).identifier : null;
      errors.length = 0;
      await call("Page.navigate", { url: "about:blank" });
      await poll("空白页", () => run("location.href === 'about:blank'"));
      await call("Page.navigate", { url });
      await poll("网页打开", () => run("location.href !== 'about:blank' && document.readyState === 'complete' && document.fonts.ready.then(() => true)"));
    },
    async key(key, { shift = false, ctrl = false, times = 1 } = {}) {
      const text = key === "Enter" ? "\r" : key === " " ? " " : undefined;
      const e = { key, code: key === " " ? "Space" : key, windowsVirtualKeyCode: KEYS[key] || key.toUpperCase().charCodeAt(0), modifiers: (shift ? 8 : 0) + (ctrl ? 2 : 0) };
      for (let i = 0; i < times; i++) {
        await call("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...e, text });
        await call("Input.dispatchKeyEvent", { type: "keyUp", ...e });
      }
    },
    type: text => call("Input.insertText", { text }),
    // 鼠标点：selector 可以是一段返回元素的代码（以 ( 开头）
    async click(selector) {
      const el = selector.startsWith("(") ? selector : `document.querySelector(${JSON.stringify(selector)})`;
      const p = await run(`(() => { const e = ${el}; if (!e) return null; e.scrollIntoView({ block: "center", behavior: "instant" }); const r = e.getClientRects()[0]; return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      if (!p) throw new Error(`页面上没有 ${selector}`);
      for (const type of ["mousePressed", "mouseReleased"]) await call("Input.dispatchMouseEvent", { type, ...p, button: "left", clickCount: 1 });
    },
    shot: async file => fs.writeFileSync(file, Buffer.from((await call("Page.captureScreenshot", { format: "png" })).data, "base64")),
    async close() {
      ws.close();
      child.kill();
      await Promise.race([exited, sleep(3000)]);
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* 临时文件 */ }
    },
  };
}

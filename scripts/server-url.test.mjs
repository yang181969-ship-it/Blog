// 坏地址不能让本机的服务器退出：写作后台（admin.mjs）和本地预览（dev.mjs），npm run test:server
//   在临时目录里放一份网站，真的启动，再发坏地址。用空闲端口、一篇假文章；日记、知识库、冲突备份都指到临时目录
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { copySite } from "./test-site.mjs";

const freePort = () => new Promise(resolve => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// 用 http 模块发：fetch 会先把坏地址挡在客户端。连接断了返回 0
const get = (port, url) => new Promise(resolve => {
  http.get({ host: "127.0.0.1", port, path: url, agent: false, timeout: 5000, headers: { Host: `localhost:${port}` } }, res => { res.resume(); resolve(res.statusCode); })
    .on("error", () => resolve(0)).on("timeout", function () { this.destroy(); });
});

const BAD = ["/%", "/%E4%BD", "/notes/%zz/", "/api/%ff", "//", "//["];

for (const [name, script] of [["写作后台", "admin.mjs"], ["本地预览", "dev.mjs"]]) {
  test(`${name}：坏地址回 400，服务器不退出`, { timeout: 60000 }, async () => {
    const copy = copySite(), port = await freePort();
    // ADMIN_CHILD：直接起服务器本身，不经过守护进程，退出了看得到
    const child = spawn(process.execPath, [path.join(copy.site, "scripts", script)], {
      cwd: copy.site, env: { ...process.env, ...copy.env, PORT: port, ADMIN_CHILD: "first" }, stdio: ["ignore", "ignore", "pipe"],
    });
    let log = "";
    child.stderr.on("data", d => { log += d; });
    const closed = new Promise(r => child.on("close", r));
    try {
      for (let i = 0; i < 200 && child.exitCode === null && !await get(port, "/notes/x/"); i++) await sleep(100);
      assert.equal(await get(port, "/notes/x/"), 200, `没能启动：${log}`);
      for (const url of BAD) {
        assert.equal(await get(port, url), 400, `${url}\n${log}`);
        assert.equal(await get(port, "/notes/x/"), 200, `${url} 之后打不开正常的页面了\n${log}`);
      }
      assert.equal(await get(port, "/notes/%E6%B2%A1%E6%9C%89/"), 404, "编码正确的中文地址照常处理");
      assert.equal(await get(port, "/%00"), 404, "解得开、但不是文件名的地址");
      // dist 旁边名字也以 dist 开头的文件夹，不能顺着 .. 读到
      fs.mkdirSync(path.join(copy.site, "dist-old"));
      fs.writeFileSync(path.join(copy.site, "dist-old", "a.txt"), "x");
      assert.match(String(await get(port, "/..%2fdist-old/a.txt")), /^40[034]$/);
      assert.equal(await get(port, "/notes/x/"), 200);
      assert.equal(child.exitCode, null);
    } finally {
      child.kill();
      await closed;
      copy.remove();
    }
  });
}

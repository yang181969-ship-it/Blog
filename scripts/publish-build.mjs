// 发布前的构建检查，由 admin-store.mjs 的 tryPublish 启动：node publish-build.mjs <文件夹>
//   文件夹里是「这次发布以后仓库的样子」，用它自己的 build.mjs 完整构建一遍（和 Cloudflare 上线时一样），结果发回后台
import path from "node:path";
import { pathToFileURL } from "node:url";

let out;
try {
  const { build } = await import(pathToFileURL(path.join(process.argv[2], "scripts", "build.mjs")));
  const { warnings, ctx } = await build({ quiet: true });
  out = { warnings, publicKb: [...ctx.publicKb] };
} catch (err) {
  out = { error: err.message };
}
process.send(out, () => process.disconnect());

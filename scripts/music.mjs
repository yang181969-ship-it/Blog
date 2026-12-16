// ============================================================
// 音乐播放器和主站共用一份，以主站仓库（本机 ../Home）为准：改在那边改，再运行 npm run music:sync 复制过来。
// Cloudflare 构建时读不到主站仓库，所以复制过来的文件要一起提交。音频只放在主站，歌单里写它的完整网址。
// 只属于本站的是 src/scss/_music-skin.scss（颜色、字体、质感）。
// ============================================================

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOME = path.resolve(ROOT, "../Home");
const HOME_URL = "https://yang181969.com/";
export const PLAYLIST = "src/static/data/playlist.json";

const withUrls = text => {
  const { tracks } = JSON.parse(text);
  return JSON.stringify({ tracks: tracks.map(t => ({ ...t, src: new URL(t.src, HOME_URL).href })) }, null, 2) + "\n";
};
const FILES = [
  ["js/music-player.js", "src/js/music-player.js"],
  ["css/scss/components/_music-player.scss", "src/scss/_music-player.scss"],
  ["css/scss/components/_music-trigger.scss", "src/scss/_music-trigger.scss"],
  ["data/playlist.json", PLAYLIST, withUrls],
];
const read = file => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n") : null);

// 和主站不一样的文件；本机没有主站仓库时（Cloudflare 上）返回空
export function musicChanges() {
  return FILES.flatMap(([from, to, change = x => x]) => {
    const source = read(path.join(HOME, from));
    if (source === null) return [];
    const text = change(source);
    return text === read(path.join(ROOT, to)) ? [] : [{ to, text }];
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!fs.existsSync(HOME)) { console.error(`✗ 找不到主站仓库：${HOME}`); process.exit(1); }
  const changes = musicChanges();
  for (const { to, text } of changes) {
    fs.mkdirSync(path.dirname(path.join(ROOT, to)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, to), text);
    console.log(`  · ${to}`);
  }
  console.log(changes.length ? `✓ 已从主站更新 ${changes.length} 个文件` : "✓ 和主站一致，没有要更新的");
}

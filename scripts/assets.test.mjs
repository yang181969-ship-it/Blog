import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { Face, Blob } from "harfbuzzjs";
import woff from "wawoff2";
import { buildFonts } from "./fonts.mjs";
import { paperTexture } from "./paper.mjs";

const digest = data => createHash("sha256").update(data).digest("hex");

test("首页与正文的汉字分开加载，生僻字和标点有对应字形", async () => {
  const files = new Map();
  await buildFonts("首页", "首页正文，龘。", (key, data) => files.set(key, data), digest);
  const css = files.get("fonts/fonts.css");
  const faces = [];
  for (const [name, data] of files) {
    if (!name.startsWith("fonts/noto-sans-sc/")) continue;
    assert.ok(css.includes("/" + name));
    const raw = await woff.decompress(data);
    faces.push(new Set(new Face(new Blob(raw.slice().buffer)).collectUnicodes()));
  }
  const forChar = c => faces.filter(face => face.has(c.codePointAt(0)));
  for (const c of "首页正文，龘。") assert.equal(forChar(c).length, 1, c);
  assert.equal(forChar("首")[0], forChar("页")[0]);
  assert.notEqual(forChar("首")[0], forChar("文")[0]);
});

test("纸纹解码后的灰度与透明度逐像素匹配 2.37", () => {
  const files = new Map();
  paperTexture((key, png) => files.set(key, png));
  for (const [name, size, expected] of [
    ["grain", 256, "575b80bd73b750d15e04df854fef86099beea8b101e34e9d32d892bf5794642c"],
    ["mottle", 512, "93e3a687065248b2e2276c1c533697ee8e9d7a067db909b900d37b8c0293f8b9"],
  ]) {
    const png = files.get("assets/paper-" + name + ".png");
    const chunks = {};
    for (let i = 8; i < png.length; ) {
      const length = png.readUInt32BE(i);
      chunks[png.toString("ascii", i + 4, i + 8)] = png.subarray(i + 8, i + 8 + length);
      i += length + 12;
    }
    const raw = inflateSync(chunks.IDAT);
    const pixels = Buffer.alloc(2 * size * size);
    let pos = 0;
    for (let i = 0; i < raw.length; i++) {
      if (i % (size + 1) === 0) { assert.equal(raw[i], 0); continue; }
      pixels[pos++] = chunks.PLTE[3 * raw[i]];
      pixels[pos++] = chunks.tRNS[raw[i]];
    }
    assert.equal(digest(pixels), expected);
  }
});

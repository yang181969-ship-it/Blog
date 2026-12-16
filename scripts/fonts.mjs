import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

// 网页字体：@fontsource 的切片（每片一段 unicode-range），只复制本站文字用得到的
//   标题 Inter 600 + 思源黑体 600；正文 Source Serif 4 400 / 400 斜体 / 600 + 思源宋体 400 / 600
//   拉丁字体整包（很小）；中文字体按字重合并，缺字再从切片补齐：只看 U+2070 以上的字符（拉丁部分由前面的西文字体负责）
//   新文章用到新字时，下次构建会自动带上对应切片
// ============================================================
const FONTS = [
  { pkg: "inter", css: ["latin-600.css"] },
  { pkg: "source-serif-4", css: ["latin-400.css", "latin-400-italic.css", "latin-600.css"] },
  { pkg: "noto-sans-sc", css: ["600.css"], cjk: true },
  { pkg: "noto-serif-sc", css: ["400.css", "600.css"], cjk: true },
];

// codes：用到的字符；null = 全部切片（后台预览用，新文章里第一次出现的字也能显示成正式字体）
// urlPrefix：字体文件的网址前缀，文件在 <urlPrefix><包名>/<文件名>
export function fontFaces(codes, urlPrefix = "/fonts/", families = FONTS) {
  const files = [];
  for (const font of families) {
    const dir = path.join(ROOT, "node_modules", "@fontsource", font.pkg);
    for (const name of font.css) {
      const source = fs.readFileSync(path.join(dir, name), "utf8");
      for (const block of source.match(/@font-face\s*{[^}]+}/g) || []) {
        const range = block.match(/unicode-range:\s*([^;}]+)/);
        let face = block;
        if (codes && font.cjk && range) {
          const ranges = range[1].split(",").map(s => s.trim().replace(/^U\+/i, "")).map(r => {
            const [a, b = a] = r.split("-");
            return [parseInt(a.replace(/\?/g, "0"), 16), parseInt(b.replace(/\?/g, "f"), 16)];
          });
          const used = codes.filter(c => ranges.some(([a, b]) => c >= a && c <= b));
          if (!used.length) continue;
          face = block.replace(range[1], used.map(c => "U+" + c.toString(16)).join(","));
        }
        const file = block.match(/files\/([^)'"]+\.woff2)/)[1];
        const css = face
          .replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, "")
          .replace(/url\(['"]?\.\/files\/([^)'"]+)['"]?\)/g, (_, f) => `url(${urlPrefix}${font.pkg}/${f})`) + "\n";
        files.push({ pkg: font.pkg, file, from: path.join(dir, "files", file), css });
      }
    }
  }
  return { css: files.map(f => f.css).join(""), files };
}

async function loadFontTools() {
  try {
    const [{ default: subset }, { default: woff }, { Blob, Face }] =
      await Promise.all([import("subset-font"), import("wawoff2"), import("harfbuzzjs")]);
    return {
      subset: (source, text) => subset(source, text, { targetFormat: "woff2" }),
      async glyphs(data) {
        const bytes = await woff.decompress(data);
        return new Set(new Face(new Blob(bytes.slice().buffer)).collectUnicodes());
      },
    };
  } catch (error) {
    if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
    console.warn("字体工具未安装，使用原切片。运行 npm install 可启用字体合并。");
    return null;
  }
}

// 正式站共用一套字表，后台仍按原始 unicode-range 使用完整切片。
export async function buildFonts(common, pages, write, hash) {
  const glyphs = [...new Set(common + pages)];
  const codes = glyphs.map(c => c.codePointAt(0)).filter(c => c >= 0x2070 && c !== 0xfeff);
  const initial = new Set(common);
  const han = glyphs.filter(c => /\p{Script=Han}/u.test(c));
  const groups = [han.filter(c => initial.has(c)), han.filter(c => !initial.has(c))];
  const tools = await loadFontTools();

  let css = "", bytes = 0, count = 0;
  function emit(face, data, hashed = false) {
    const name = hashed ? face.file.replace(".woff2", "-" + hash(data) + ".woff2") : face.file;
    write("fonts/" + face.pkg + "/" + name, data);
    css += face.css.replace(face.file, name);
    bytes += data.length;
    count++;
  }

  for (const font of FONTS) {
    if (!font.cjk || !tools) {
      for (const face of fontFaces(codes, "/fonts/", [font]).files) emit(face, fs.readFileSync(face.from));
      continue;
    }
    for (const weight of font.css) {
      const combined = { ...font, css: ["chinese-simplified-" + weight] };
      const [face] = fontFaces(null, "/fonts/", [combined]).files;
      const source = fs.readFileSync(face.from);
      const covered = new Set();
      // 两层字表互不重叠。正文只增加首页尚未用到的汉字；标点沿用原切片的字距。
      for (const group of groups) {
        if (!group.length) continue;
        const data = await tools.subset(source, group.join(""));
        const present = await tools.glyphs(data);
        const used = group.map(c => c.codePointAt(0)).filter(c => present.has(c));
        if (!used.length) continue;
        for (const code of used) covered.add(code);
        const range = used.map(c => "U+" + c.toString(16)).join(",");
        emit({ ...face, css: face.css.replace("}", "unicode-range:" + range + ";}") }, data, true);
      }
      const missing = codes.filter(c => !covered.has(c));
      if (!missing.length) continue;
      const extra = fontFaces(missing, "/fonts/", [{ ...font, css: [weight] }]);
      const characters = missing.map(c => String.fromCodePoint(c)).join("");
      for (const part of extra.files) {
        emit(part, await tools.subset(fs.readFileSync(part.from), characters), true);
      }
    }
  }
  write("fonts/fonts.css", css);
  return { href: "/fonts/fonts.css?v=" + hash(css), files: count, bytes };
}

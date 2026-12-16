import zlib from "node:zlib";

// 纸纹：两张可平铺的灰度 + 透明度 PNG，构建时生成（不需要图片文件，也不在浏览器里现算）
//   paper-grain.png   256px 细颗粒：每个像素随机偏黑或偏白
//   paper-mottle.png  512px 纸浆云纹：90 个半径 50–150px 的极淡斑块，跨边界环绕，平铺无接缝
// 平均颜色仍是纸色；强度由 CSS 的 --tex-opacity 控制（明亮 .6，黑暗 .69）
// ============================================================
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function encodePng(size, la /* Uint8Array：每像素 灰度, 透明度 */) {
  const chunk = (type, data) => {
    const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(body));
    return Buffer.concat([head, body, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  // 纹理只含黑白两色与有限的透明度。用调色板精确保留每个像素。
  const palette = new Map(), rgb = [], alpha = [];
  const indices = new Uint8Array(size * size);
  for (let i = 0; i < indices.length; i++) {
    const gray = la[2 * i], opacity = la[2 * i + 1];
    const key = (gray << 8) | opacity;
    if (!palette.has(key)) {
      if (palette.size === 256) throw new Error("纸纹超出 PNG 调色板容量");
      palette.set(key, palette.size);
      rgb.push(gray, gray, gray);
      alpha.push(opacity);
    }
    indices[i] = palette.get(key);
  }
  ihdr[8] = 8; ihdr[9] = 3;
  const stride = size + 1; // 每行首字节为 PNG 过滤类型 0
  const raw = Buffer.alloc(size * stride);
  for (let y = 0; y < size; y++) {
    raw.set(indices.subarray(y * size, (y + 1) * size), y * stride + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("PLTE", Buffer.from(rgb)),
    chunk("tRNS", Buffer.from(alpha)),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function paperTexture(write) {
  // 细颗粒
  {
    const N = 256, r = random(2166136261), px = new Uint8Array(N * N * 2);
    for (let i = 0; i < N * N; i++) {
      const v = (r() + r()) / 2 - 0.5;
      px[i * 2] = v > 0 ? 0 : 255;
      px[i * 2 + 1] = Math.round(Math.abs(v) * 2.4 * 0.07 * 255);
    }
    write("assets/paper-grain.png", encodePng(N, px));
  }
  // 云纹
  {
    const N = 512, r = random(97531), field = new Float32Array(N * N);
    for (let k = 0; k < 90; k++) {
      const cx = Math.round(r() * N), cy = Math.round(r() * N), rad = 50 + r() * 150;
      const sign = r() < 0.5 ? -1 : 1, a = 0.016 * (0.3 + r() * 0.7);
      const R = Math.ceil(rad);
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          const d = Math.hypot(dx, dy);
          if (d >= rad) continue;
          const x = (cx + dx + N * 2) % N, y = (cy + dy + N * 2) % N;
          field[y * N + x] += sign * a * (1 - d / rad);
        }
      }
    }
    const dither = random(424242), px = new Uint8Array(N * N * 2);
    for (let i = 0; i < N * N; i++) {
      const v = field[i];
      px[i * 2] = v > 0 ? 255 : 0;
      px[i * 2 + 1] = Math.min(255, Math.floor(Math.abs(v) * 255 + dither()));
    }
    write("assets/paper-mottle.png", encodePng(N, px));
  }
}

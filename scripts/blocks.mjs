// ============================================================
// 语义块的类型、::: 那一行的写法，以及直接从源文件里找块（不渲染）
//   build.mjs 渲染时用；写作后台用 blocksIn 列出可以引用的块，给没写 {#id} 的块补上 id
//   不依赖 Node，admin.js 打包时也能引入
// ============================================================
export const BLOCK_TYPES = {
  definition: { label: "定义", numbered: true },
  lemma: { label: "引理", numbered: true },
  theorem: { label: "定理", numbered: true },
  proof: { label: "证明", numbered: false, qed: true },
  figure: { label: "图", numbered: true },
  // 结论：只加框、不写标题（写了名称就只显示名称）；不编号，引用时显示名称或「结论」
  result: { label: "结论", numbered: false, headless: true },
  // 补充：正文里只显示一个入口「补充：名称」，点开在右侧栏看（app.js）；没有 JS、打印时内容直接显示在入口下面
  note: { label: "补充", numbered: false, aside: true },
};
export const PROOF_STATUS = { sketch: "证明概要", attempt: "证明尝试", heuristic: "直觉解释" };

export const BLOCK_OPEN = /^:::[ \t]*([A-Za-z]+)(.*)$/;
export const BLOCK_CLOSE = /^:::[ \t]*$/;

// 开头一行 ::: 类型 之后的部分：「名称 {#id key=value}」
export function parseBlockInfo(rest) {
  const m = /\{([^}]*)\}\s*$/.exec(rest);
  const name = (m ? rest.slice(0, m.index) : rest).trim();
  const attrs = {};
  for (const part of (m ? m[1] : "").trim().split(/\s+/).filter(Boolean)) {
    if (part.startsWith("#")) attrs.id = part.slice(1);
    else if (part.includes("=")) {
      const [key, value] = part.split("=");
      attrs[key] = value.replace(/^["']|["']$/g, "");
    }
  }
  return { name, attrs };
}

// 正文里的块，按出现的顺序：{ type, n 同类里的第几个, name, id 没写就是 "", label「定理 2」, at 这一行里 id 该插入的位置, inBraces }
//   和渲染时一样：代码块里的不算，块里面的 ::: 不算（不能嵌套）
export function blocksIn(body) {
  const out = [], counts = {};
  let pos = 0, fence = "", inside = false;
  for (const raw of body.split("\n")) {
    const line = raw.replace(/\r$/, ""), from = pos;
    pos += raw.length + 1;
    if (inside) { if (BLOCK_CLOSE.test(line)) inside = false; continue; }
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = ""; continue; }
    if (f) { fence = f[1]; continue; }
    const m = BLOCK_OPEN.exec(line), type = m?.[1].toLowerCase();
    if (!m || !BLOCK_TYPES[type]) continue;
    inside = true;
    const n = counts[type] = (counts[type] || 0) + 1;
    const { name, attrs } = parseBlockInfo(m[2]);
    const def = BLOCK_TYPES[type], brace = /\{[^}]*\}\s*$/.exec(line);
    out.push({
      type, n, name, id: attrs.id || "",
      label: def.numbered ? `${def.label} ${n}` : type === "proof" ? PROOF_STATUS[attrs.status] || def.label : name || def.label,
      at: from + (brace ? brace.index + 1 : line.trimEnd().length), inBraces: !!brace,
    });
  }
  return out;
}

// 查名称时不分大小写、不管空格：「Gauss 和」「gauss和」是同一个（kb.mjs 的 kbKey 也是它）
export const nameKey = name => String(name).normalize("NFKC").toLowerCase().replace(/\s+/g, "");
// 能按名称引用的块：写了名称的定义、引理、定理（名称里有公式或引用符号的不算）
//   id 没写时用渲染时的默认锚点（definition-1），编号变了会跟着变，按名称引用不受影响
const NAMED = new Set(["definition", "lemma", "theorem"]);
export const isNamed = b => NAMED.has(b.type) && !!b.name && !/[$|#[\]]/.test(b.name);
// 「工具」里的文章讲写法，块是举例用的，不算（path：content/notes/tools/…）
export const hasNames = path => !path.startsWith("content/notes/tools/");
export const namedBlocks = body => blocksIn(body).filter(isNamed).map(b => ({ ...b, id: b.id || `${b.type}-${b.n}` }));

// 给没写 id 的块起一个：thm-2、fig-3；重了就 thm-2-2
const PREFIX = { definition: "def", lemma: "lem", theorem: "thm", figure: "fig", result: "res", note: "note", proof: "proof" };
export function newBlockId(blocks, block) {
  // 补充、有编号的块不写 id 时用 note-1、theorem-2 当锚点，也要避开
  const used = new Set(blocks.flatMap(b => [b.id, ...(b === block ? [] : [`${b.type}-${b.n}`])]).filter(Boolean));
  const base = `${PREFIX[block.type]}-${block.n}`;
  let id = base;
  for (let k = 2; used.has(id); k++) id = `${base}-${k}`;
  return id;
}
export const blockIdInsert = (block, id) => ({ from: block.at, insert: block.inBraces ? `#${id} ` : ` {#${id}}` });

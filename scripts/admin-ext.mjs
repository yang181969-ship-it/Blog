// ============================================================
// 写作后台：别的文章、杂题里能引用的块（[[slug#id]]），照硬盘上已发布的文章来
//   每次预览前核对一遍文件：新增、改过的重新解析，删掉、转成草稿、换了 slug 的跟着消失；都没变就用上一次的。
//   不管是后台保存、删除的，还是别的编辑器、AI 助手改的都算，所以保存和删除那边不用再通知这里
//   写坏了的（写到一半）沿用上一次能用的；一次也没解析成功过的跳过
// ============================================================
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseFrontMatter, isDraft, loadTaxonomy, parsePost, buildExtIndex, linkExternal } from "./build.mjs";

const CONTENT = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "content");
const KINDS = { notes: "blog", problems: "problem" };

let cache = new Map();   // 文件 → { source, names, post }；草稿的 post 是 null
let index = null;

const filesOf = dir => !fs.existsSync(dir) ? [] : fs.readdirSync(dir, { recursive: true })
  .map(f => f.split(path.sep).join("/")).filter(f => f.endsWith(".md") && !path.posix.basename(f).startsWith("_")).sort();

// 能按名称引用的全部内容。它变了，写着 [[…]] 的文章要重新解析：同一个名称可能换了去处
const namesOf = kb => !kb ? "" : JSON.stringify([
  [...kb.posts.values()].map(p => [p.slug, p.label]),
  [...kb.posts.names].map(([name, list]) => [name, list.map(b => [b.slug, b.id, b.label])]),
  [...kb.entries.values()].map(e => [e.id, e.title, e.en, e.aliases]),
]);

// kb：刚读的知识库（prepareKnowledge）。返回和 buildExtIndex 一样的索引，块里的引用已经接好
export function freshExt(kb) {
  const names = namesOf(kb), next = new Map();
  let taxonomy, changed = !index;
  for (const [dir, kind] of Object.entries(KINDS)) {
    for (const rel of filesOf(path.join(CONTENT, dir))) {
      const file = `${dir}/${rel}`, old = cache.get(file);
      let source;
      try { source = fs.readFileSync(path.join(CONTENT, file), "utf8"); } catch { continue; }   // 刚被删掉
      if (old && old.source === source && (old.names === names || !source.includes("[["))) { next.set(file, old); continue; }
      try {
        const { data, body } = parseFrontMatter(source, file);
        const post = isDraft(data) ? null : parsePost({ data, body, kind, rel, taxonomy: taxonomy ??= loadTaxonomy(), warnings: [], kb });
        next.set(file, { source, names, post });
        changed = true;
      } catch {
        if (old) next.set(file, { ...old, source: null });   // 下次再试
      }
    }
  }
  if (changed || next.size !== cache.size) {
    // 每次从没接过引用的原样（post.html）重新接，指向的文章没了才看得出来
    index = buildExtIndex([...next.values()].map(x => x.post).filter(Boolean));
    for (const x of index.values()) x.html = linkExternal(x.html, index, [], "");
  }
  cache = next;
  return index;
}

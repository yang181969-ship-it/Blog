// ============================================================
// 杂题的题目：从正文里取出来，给列表、搜索、浏览器标签用（杂题可以不写标题）
//   problemNo    显示用的编号：文件名和网址是 0004，页面上写 4
//   statementOf  「## 题目」到下一个 ## 之间的原文；没有这个标题就取第一个 ## 之前的内容
//   listSource   列表里显示的题目（Markdown）：去掉图、链接和引用的外壳，太长就只取前几段
//   leadOf       题目的第一句（Markdown，公式保留），相关杂题里用
//   splitStatement  详情页用：把渲染好的正文分成「5.解方程……」和后面的部分
//   leadText     题目的第一句（纯文字），搜索、浏览器标签、后台列表用。简单的公式写成看得懂的文字，复杂的写成 …；
//                「解方程：」后面单独成行的公式，写得成文字就带上，不然几道题的标题都是「解方程」
// ============================================================
import { readableTex } from "./tex-text.mjs";

const LIST_MAX = 500;   // 列表最多显示约四行（样式里截断），多出来的不用放进页面

export const problemNo = slug => String(Number(slug));

export function statementOf(body) {
  const text = body.replace(/\r\n/g, "\n");
  const head = /^##[ \t]*题目[ \t]*$/m.exec(text);
  const rest = head ? text.slice(head.index + head[0].length) : text;
  const next = /^##[ \t]/m.exec(rest);
  return (next ? rest.slice(0, next.index) : rest).trim();
}

// 渲染好的正文 → { statement, rest, headingId }：「题目」两个字不显示，编号写在题目第一段的开头，
// 题目一上来就是公式、列表时编号单独一行。headingId 是去掉的那个标题，目录里也要去掉；它的锚点移到编号所在的那段，旧链接照样能用
export function splitStatement(html, number, name = "") {
  const head = /<h2\b[^>]*\bid="(题目)"[^>]*>[\s\S]*?<\/h2>\s*/.exec(html);
  const start = head ? head.index + head[0].length : 0;
  const next = html.slice(start).search(/<h2\b/);
  const end = next < 0 ? html.length : start + next;
  const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const no = `<span class="q-no">${number}.</span>${name ? `<span class="q-name">（${esc(name)}）</span>` : ""}`;
  const id = head ? ' id="题目"' : "";
  const body = html.slice(start, end).trim();
  const statement = /^<p[\s>]/.test(body) ? body.replace(/^<p([^>]*)>/, (_, attrs) => `<p${id}${attrs}>${no}`) : `<p${id}>${no}</p>${body && "\n"}${body}`;
  return { statement: html.slice(0, head ? head.index : 0) + statement, rest: html.slice(end).trim(), headingId: head ? head[1] : "" };
}

// keepRefs：[[#图一]]、[[0003#cs]] 显示的是编号，要等渲染时才知道，先留着（build.mjs 的 finalizePost 再去掉链接）；
//   不留的话只能整个去掉
function unwrap(src, keepRefs = false) {
  return src
    .replace(/^:::[ \t]*note\b[\s\S]*?^:::[ \t]*$/gm, "")
    .replace(/^:::[ \t]*figure\b[\s\S]*?^:::[ \t]*$/gm, "")
    .replace(/^```[\s\S]*?^```[ \t]*$/gm, "")
    .replace(/^:::.*$/gm, "")
    .replace(/^#{1,6}[ \t]+/gm, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[\[[^\]|\n]*\|([^\]\n]*)\]\]/g, "$1")
    .replace(/\[\[([^\]#\n]*)(#[^\]\n]*)?\]\]/g, (all, name, id) => keepRefs && id ? all : name)
    .replace(/(?<!\\)\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function listSource(body) {
  const out = [];
  let size = 0;
  for (const block of unwrap(statementOf(body), true).split(/\n\s*\n/)) {
    if (size >= LIST_MAX) break;
    out.push(block);
    size += block.length;
  }
  return out.join("\n\n");
}

// 到第一个句号、分号、冒号、问号、换行或单独成行的公式为止；行内公式里的标点不算
function firstSentence(body) {
  const text = unwrap(statementOf(body)).replace(/^(?:\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\])\s*/, "");
  const lead = /^(?:\$[^$\n]+\$|\\\([\s\S]*?\\\)|(?!\\\[)[^$。；：？\n])*/.exec(text)?.[0] || "";
  return { lead: lead.trim(), rest: text.slice(lead.length) };
}
export const leadOf = body => firstSentence(body).lead;

const LEAD_MATH = /\$([^$\n]+)\$|\\\(([\s\S]*?)\\\)/g;
export function leadText(body, max = 24) {
  const { lead, rest } = firstSentence(body);
  const words = s => s.replace(/\]\{[A-Za-z ]+\}/g, "]").replace(/[*_`[\]]/g, "");
  // 一段文字、一个公式、一段文字……放不下时文字可以从中间断开，公式不断开
  const parts = [];
  let last = 0;
  for (const m of lead.matchAll(LEAD_MATH)) {
    parts.push({ text: words(lead.slice(last, m.index)) }, { text: readableTex(m[1] ?? m[2]) || " … ", whole: true });
    last = m.index + m[0].length;
  }
  parts.push({ text: words(lead.slice(last)) });
  const tidy = s => s.replace(/\s+/g, " ").replace(/([，、。（）]) | (?=[，、。（）])/g, "$1").trim();
  const full = tidy(parts.map(p => p.text).join(""));
  if ([...full].length > max) {
    let out = "";
    for (const p of parts) {
      const room = max - [...tidy(out)].length;
      if ([...p.text].length > room) { if (!p.whole) out += [...p.text].slice(0, room).join(""); break; }
      out += p.text;
    }
    return tidy(out).replace(/[\s…，、]+$/, "") + "…";
  }
  const block = /^[：:]?\s*(?:\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\])/.exec(rest);
  const formula = full && block ? readableTex(block[1] ?? block[2]) : "";
  return formula && [...full + formula].length <= max + 12 ? `${full} ${formula}` : full;
}

/* ============================================================
   写作后台的页面逻辑（scripts/admin.mjs 用 esbuild 打包后提供给浏览器）
     编辑器：CodeMirror 6，Markdown 高亮 + 公式（$…$、$$…$$、\(…\)、\[…\]）高亮 + LaTeX 命令补全
     文件头：表单（标题、分类、slug、日期、草稿、更多字段）；已发布的文章锁住 slug 和分类
     预览：每次修改约 150ms 后请服务器渲染，交给预览页原地更新；双向同步滚动
     保存（Ctrl S）、文章列表（Ctrl O）、删除、发布（构建检查 → 提交 → 推送）
   所有接口地址都从 window.ADMIN_BASE 出发
   ============================================================ */
import { EditorView, basicSetup } from "codemirror";
import { EditorState, EditorSelection, StateField, StateEffect, Prec, RangeSetBuilder, ChangeSet } from "@codemirror/state";
import { keymap, Decoration, MatchDecorator, ViewPlugin, WidgetType } from "@codemirror/view";
import { indentWithTab, isolateHistory } from "@codemirror/commands";
import { notationFields, writingPreferences, preferredCommand, checkWriting, fixOf, batchFixable, mergeEdits, normalizeText } from "./writing.js";
import { mathTag, mathMarkTag } from "./tex-markdown.js";
import { SYMBOLS, SNIPPETS, snippetTemplate } from "./latex-commands.js";
import { extraCompletions } from "./latex-catalog.js";
import { mathLanguage, inFormula, inProse, autoCorrect } from "./autocorrect.js";
import { refItems, matchRefs } from "./xref-complete.js";
import { jumpOutTarget } from "./jump-out.js";
import { lineDiff } from "./line-diff.js";
import { linkLabel } from "../scripts/link-label.mjs";
import { countSource } from "../scripts/word-count.mjs";
import { initToolbar } from "./toolbar.js";
import { initCompare } from "./compare.js";
import { attachPicker, splitList as listOf } from "./picker.js";
import { placeFigure } from "./board-core.js";
import { FIGURE_TOOLS, figureTool, findFigure, insertAt } from "./figure-tools.js";
import { HighlightStyle, syntaxHighlighting, ensureSyntaxTree } from "@codemirror/language";
import { snippet, snippetCompletion, completionStatus, currentCompletions, insertCompletionText, pickedCompletion } from "@codemirror/autocomplete";
import { tags as t } from "@lezer/highlight";

const BASE = window.ADMIN_BASE || "/";
const ORIGIN = location.origin;
const $ = s => document.querySelector(s);
let lastEdit = 0;   // 最近一次改正文的时间（同步滚动用）
let cursorMoved = 0;   // 最近一次打字、移动光标的时间（预览跟着光标走）
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function api(name, body) {
  const res = await fetch(BASE + "api/" + name, body === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Admin": "1" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status} ${res.statusText}`);
  return data;
}

// 公式语法（texMarkdown）在 tex-markdown.js；判断光标在不在公式里、打字时自动纠正在 autocorrect.js

const highlight = HighlightStyle.define([
  { tag: t.heading1, fontWeight: "700", fontSize: "1.18em" },
  { tag: [t.heading2, t.heading3], fontWeight: "700", fontSize: "1.06em" },
  { tag: [t.heading4, t.heading5, t.heading6], fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.link, t.url], color: "var(--accent)" },
  { tag: t.monospace, color: "var(--code)" },
  { tag: t.quote, color: "var(--muted)" },
  { tag: [t.processingInstruction, t.contentSeparator, t.labelName], color: "var(--muted)" },
  { tag: mathTag, color: "var(--math)" },
  { tag: mathMarkTag, color: "var(--muted)" },
]);

// \命令 另外上色（在公式里最有用；正文里很少出现反斜杠）
const texCommands = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = TEX_CMD.createDeco(view); }
  update(u) { this.decorations = TEX_CMD.updateDeco(u, this.decorations); }
}, { decorations: v => v.decorations });
const TEX_CMD = new MatchDecorator({ regexp: /\\[A-Za-z]+/g, decoration: Decoration.mark({ class: "cm-texcmd" }) });

// 语义块的 ::: 行整行上色，一眼看出块从哪里开始、到哪里结束
const FENCE_LINE = Decoration.line({ class: "cm-sbfence" });
const blockFences = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = this.build(view); }
  update(u) { if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view); }
  build(view) {
    const builder = new RangeSetBuilder();
    for (const { from, to } of view.visibleRanges) {
      for (let pos = from; pos <= to;) {
        const line = view.state.doc.lineAt(pos);
        if (/^:::/.test(line.text)) builder.add(line.from, line.from, FENCE_LINE);
        pos = line.to + 1;
      }
    }
    return builder.finish();
  }
}, { decorations: v => v.decorations });

// 语义块的编号（引理 1、定理 1……）显示在 ::: 行末尾，只是显示、不写进文件；
// 编号来自服务器的渲染结果（和预览、线上用同一个解析器），渲染之间随编辑移动位置
const setBlockLabels = StateEffect.define();
class BlockLabel extends WidgetType {
  constructor(text) { super(); this.text = text; }
  eq(other) { return other.text === this.text; }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-sblabel";
    el.textContent = this.text;
    el.setAttribute("aria-hidden", "true");
    return el;
  }
  ignoreEvent() { return true; }
}
const blockLabels = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setBlockLabels)) continue;
      const doc = tr.state.doc;
      deco = Decoration.set(e.value.filter(b => b.line >= 0 && b.line < doc.lines)
        .map(b => Decoration.widget({ widget: new BlockLabel(b.label), side: 1 }).range(doc.line(b.line + 1).to)), true);
    }
    return deco;
  },
  provide: f => EditorView.decorations.from(f),
});

// ============================================================
// LaTeX 补全：输入 \ 后出现；带参数的命令是片段，Tab 在空位之间跳
// ============================================================
// 命令表（SYMBOLS 符号、SNIPPETS 带参数的模板）在 latex-commands.js；
// 其余命令从代码表（latex-catalog.js）补上，排在常用的后面
//
// CodeMirror 的片段模板里 \{ \} 表示「字面的花括号」（反斜杠会被吃掉），而 LaTeX 的 \{ \} 要原样保留：
// 先把反斜杠加倍。这样内置片段和 snippets.json 都可以照常写 LaTeX
const template = tpl => tpl.replace(/\\([{}])/g, "\\\\$1");
const TEX_OPTIONS = [
  ...SNIPPETS.map(([label, tpl, detail]) => snippetCompletion(template(tpl), { label: "\\" + label, detail, type: "function" })),
  ...Object.entries(SYMBOLS).map(([name, detail]) => ({ label: "\\" + name, detail, type: "keyword" })),
];
const EXTRA_OPTIONS = extraCompletions(new Set([...Object.keys(SYMBOLS), ...SNIPPETS.map(s => s[0])])).map(({ label, detail, rare, tpl }) => {
  const option = { label, detail, boost: rare ? -60 : -40 };
  return tpl ? snippetCompletion(template(tpl), { ...option, type: "function" }) : { ...option, type: "keyword" };
});
// 自己的缩写（admin/snippets.json），排在补全列表最前面
let userOptions = [];
let snippets = [];
function refreshSnippets() {
  userOptions = snippets.map(s => {
    const label = "\\" + String(s.label).replace(/^\\/, "");
    return snippetCompletion(template(snippetTemplate(s.template, writing)), { label, detail: s.detail || "", type: "variable", boost: 10 });
  });
}
async function loadSnippets() {
  try {
    const res = await fetch(BASE + "snippets.json", { cache: "no-store" });
    const json = await res.json();
    snippets = (json.snippets || []).filter(s => s && s.label && s.template);
    refreshSnippets();
  } catch (err) {
    console.warn("snippets.json 读取失败", err);
    setTimeout(() => updateState("admin/snippets.json 格式有误，自定义缩写没有加载", "error"), 0);
  }
}
function texComplete(cx) {
  const m = cx.matchBefore(/\\[A-Za-z*]*/);
  if (!m || (m.from === m.to && !cx.explicit)) return null;
  const mine = new Set(userOptions.map(o => o.label));   // 和自己的缩写重名的命令不再列一遍
  return { from: m.from, options: [...userOptions, ...TEX_OPTIONS, ...EXTRA_OPTIONS.filter(o => !mine.has(o.label))], validFor: /^\\[A-Za-z*]*$/ };
}

// 补全列表编号：列表里当前看得见的前 9 项标上 1–9，按数字直接补全成那一项
//   只用在 \ 命令的补全里；[[ 引用的补全里数字照常输入（文章编号、id 里常有数字）
//   编号跟着列表滚动更新；补全里的命令后面要紧跟数字时（很少见），先按 Esc 关掉列表
function texPrefixStart(state) {
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  const m = /(^|[^\\])(\\[A-Za-z*]*)$/.exec(line.text.slice(0, head - line.from));
  return m ? head - m[2].length : -1;
}
const completionNumbers = ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    this.ul = null;
    this.onScroll = () => this.number();
  }
  update(u) {
    if (completionStatus(u.state) || completionStatus(u.startState)) requestAnimationFrame(() => this.number());
  }
  number() {
    const ul = this.view.dom.querySelector(".cm-tooltip-autocomplete > ul");
    if (ul !== this.ul) {
      this.ul?.removeEventListener("scroll", this.onScroll);
      ul?.addEventListener("scroll", this.onScroll, { passive: true });
      this.ul = ul;
    }
    if (!ul) return;
    const tex = completionStatus(this.view.state) === "active" && texPrefixStart(this.view.state) >= 0;
    const box = ul.getBoundingClientRect();
    let n = 0;
    for (const li of ul.querySelectorAll(":scope > li")) {
      const r = li.getBoundingClientRect();
      if (tex && n < 9 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1) li.dataset.num = ++n;
      else delete li.dataset.num;
    }
  }
  destroy() { this.ul?.removeEventListener("scroll", this.onScroll); }
});
function pickNumbered(view, digit) {
  if (completionStatus(view.state) !== "active") return false;
  const from = texPrefixStart(view.state);
  const li = from >= 0 && view.dom.querySelector(`.cm-tooltip-autocomplete > ul > li[data-num="${digit}"]`);
  const option = li && currentCompletions(view.state)[Number(li.id.split("-").pop())];
  if (!option) return false;
  const to = view.state.selection.main.head;
  if (typeof option.apply === "function") option.apply(view, option, from, to);
  else view.dispatch({
    ...insertCompletionText(view.state, option.apply ?? option.label, from, to),
    annotations: pickedCompletion.of(option),
    userEvent: "input.complete",
  });
  return true;
}
const completionDigits = Prec.highest(keymap.of(
  [1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => ({ key: String(d), run: view => pickNumbered(view, d) })),
));

// Tab 跳出括号（规则见 jump-out.js）：只看光标所在的这一行；多个光标、选中了文字时不跳
//   片段的空位（\frac{}{} 的分子、分母）优先：片段的 Tab 键位优先级最高，先在空位之间跳，跳完才轮到这里
function jumpOut(view) {
  const { ranges, main } = view.state.selection;
  if (ranges.length > 1 || !main.empty) return false;
  const line = view.state.doc.lineAt(main.head);
  const to = jumpOutTarget(line.text, main.head - line.from);
  // 公式里光标左边有字、又没处可跳：什么也不做（不然整行被缩进，按两次就成了 4 个空格的代码块）
  if (to < 0) return !!line.text.slice(0, main.head - line.from).trim() && inFormula(view.state, main.head);
  view.dispatch({ selection: { anchor: line.from + to }, scrollIntoView: true, userEvent: "select" });
  return true;
}

// 引用的补全（能引用什么、怎么匹配在 xref-complete.js）：[[ 列出全部；【…】里的字对上了已有的内容才弹出来，选中后换成 [[…]]
//   条目、文章来自 api/xref-targets；本文的块从编辑器里现找，章节来自最近一次预览（localTargets）
let xrefTargets = { entries: [], posts: [] };
let localTargets = [];
async function loadXrefTargets() {
  try { xrefTargets = await api("xref-targets"); } catch { /* 补全少一些，不影响写作 */ }
}
function refComplete(cx) {
  const open = cx.matchBefore(/\[\[[^[\]|\n]*/), m = open || cx.matchBefore(/【[^【】[\]\n]*/);
  if (!m || (!open && !inProse(cx.state, m.from))) return null;
  const items = refItems(xrefTargets, {
    slug: currentSlug(), body: cx.state.doc.toString(), headings: localTargets.filter(t => t.kind === "heading"),
  }, taxonomy.disciplines);
  const query = m.text.slice(open ? 2 : 1);
  const options = matchRefs(items, query, { strict: !open }).map(item => ({
    label: item.label, detail: item.detail, type: item.type, apply: (v, _c, from, to) => applyRef(v, item, from, to),
  }));
  if (!options.length) return null;
  const getMatch = c => {   // 对上的那一段标出来
    const at = query.trim() ? c.label.toLowerCase().indexOf(query.trim().toLowerCase()) : -1;
    return at < 0 ? [] : [at, at + query.trim().length];
  };
  return { from: m.from, options, filter: false, getMatch };
}
// from 是 [[ 或 【 的位置；光标后面自动补的 ]]、】 一起换掉
function applyRef(v, item, from, to) {
  const { state } = v, line = state.doc.lineAt(from);
  const end = to + (/^(?:\]\]|】)/.exec(state.sliceDoc(to, to + 2))?.[0].length || 0);
  const insert = `[[${/^\s*\|/.test(line.text) ? item.insert.replace(/\|/g, "\\|") : item.insert}]]`;   // 表格里 | 要写成 \|
  const id = item.make?.here;   // 本文的块没写 id：同一步里补上，撤销也一起撤销
  v.dispatch({
    changes: [{ from, to: end, insert }, ...(id ? [id] : [])],
    selection: { anchor: from + insert.length + (id && id.from < from ? id.insert.length : 0) },
    userEvent: "input.complete",
  });
  if (item.make?.path) makeBlockId(item.make);
}
async function makeBlockId({ path, type, n, name }) {
  try {
    const { added } = await api("block-id", { path, type, n, name });
    await loadXrefTargets();
    if (added) updateState(`已给「${path.split("/").pop().replace(/\.md$/, "")}」里的这个块补上 id`);
    render(0);
  } catch (err) { updateState(err.message, "error"); }
}
const currentSlug = () => doc.kind === "problem" ? numberOf(doc.path) : F("slug")?.value.trim() || "";

// Ctrl M：行内公式；Ctrl Alt M：块级公式。有选中文字就把它包起来
function wrapMath(block) {
  return view => {
    view.dispatch(view.state.changeByRange(range => {
      const text = view.state.sliceDoc(range.from, range.to);
      const atLineStart = range.from === view.state.doc.lineAt(range.from).from;
      const [l, r] = block ? [(atLineStart ? "" : "\n") + "$$\n", "\n$$"] : ["$", "$"];
      return {
        changes: { from: range.from, to: range.to, insert: l + text + r },
        range: EditorSelection.range(range.from + l.length, range.from + l.length + text.length),
      };
    }), { scrollIntoView: true, userEvent: "input" });
    return true;
  };
}

// ============================================================
// 编辑器：公式出错的行标红（行号来自服务器的渲染结果）
// ============================================================
// [[…]] 后面显示「→ 定理 1」「→ 条目整理中」：来自服务器的渲染结果，只是显示、不写进文件
const setRefHints = StateEffect.define();
class RefHint extends WidgetType {
  constructor(text, bad) { super(); this.text = text; this.bad = bad; }
  eq(other) { return other.text === this.text && other.bad === this.bad; }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-refhint" + (this.bad ? " is-bad" : "");
    el.textContent = "→ " + this.text;
    el.setAttribute("aria-hidden", "true");
    return el;
  }
  ignoreEvent() { return true; }
}
const BAD_HINTS = new Set(["条目整理中", "找不到", "有歧义"]);
const refHints = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setRefHints)) continue;
      const d = tr.state.doc;
      const after = new Map();   // 同一行里有几个引用：按顺序往后找
      const ranges = [];
      for (const h of e.value) {
        if (h.line < 0 || h.line >= d.lines) continue;
        const line = d.line(h.line + 1);
        const at = line.text.indexOf(`[[${h.raw}]]`, after.get(h.line) || 0);
        if (at < 0) continue;
        const end = at + h.raw.length + 4;
        after.set(h.line, end);
        ranges.push(Decoration.widget({ widget: new RefHint(h.hint, BAD_HINTS.has(h.hint)), side: 1 }).range(line.from + end));
      }
      deco = Decoration.set(ranges, true);
    }
    return deco;
  },
  provide: f => EditorView.decorations.from(f),
});

const setErrors = StateEffect.define();
const errorLines = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setErrors)) continue;
      const doc = tr.state.doc;
      deco = Decoration.set([...new Set(e.value)].filter(l => l >= 0 && l < doc.lines).sort((a, b) => a - b)
        .map(l => Decoration.line({ class: "cm-errline" }).range(doc.line(l + 1).from)));
    }
    return deco;
  },
  provide: f => EditorView.decorations.from(f),
});

// 写作偏好存在 content/_writing.json（换浏览器也不丢）；启动时读取，读不到先用默认值
let writing = writingPreferences();
const oldWritingKey = "admin-writing-v1";   // 以前存在浏览器里：第一次打开时搬进文件
async function loadWriting() {
  try {
    const out = await api("writing");
    let old = null;
    try { old = JSON.parse(localStorage.getItem(oldWritingKey)); } catch { /* 没有旧偏好 */ }
    if (!out.saved && old) {
      writing = writingPreferences((await api("writing", { prefs: old })).prefs);
    } else {
      writing = writingPreferences(out.prefs);
    }
    localStorage.removeItem(oldWritingKey);
  } catch (err) {
    console.warn("写作偏好读取失败", err);
    setTimeout(() => updateState("写作偏好读取失败，暂时使用默认值", "error"), 0);
  }
}

const expandTypedTex = EditorState.transactionFilter.of(tr => {
  if (!writing.expand || !tr.isUserEvent("input.type") || tr.isUserEvent("input.type.compose")) return tr;
  const changes = [];
  tr.changes.iterChanges((from, to, start, end, inserted) => {
    if (inserted.length !== 1 || /[A-Za-z]/.test(inserted.toString())) return;
    const line = tr.startState.doc.lineAt(from);
    const match = tr.startState.sliceDoc(line.from, from).match(/(?<!\\)(?:\\\\)*\\([A-Za-z]+)$/);
    if (!match) return;
    const insert = preferredCommand(match[1], writing);
    if (insert !== match[1] && inFormula(tr.startState, from)) {
      changes.push({ from: start - match[1].length, to: start, insert });
    }
  });
  return changes.length ? [tr, { changes, sequential: true, annotations: isolateHistory.of("full") }] : tr;
});

// Keep fixes scoped to pasted text. Positions follow subsequent edits and undo.
const pastedStyles = StateField.define({
  create: () => [],
  update(previous, tr) {
    if (!tr.docChanged) return previous;
    const kept = previous.map(range => ({
      from: tr.changes.mapPos(range.from, 1), to: tr.changes.mapPos(range.to, -1),
    })).filter(range => range.from < range.to);
    if (!tr.isUserEvent("input.paste")) return kept;
    tr.changes.iterChanges((_from, _to, start, end) => {
      kept.push({ from: start, to: end });
    });
    return kept.sort((a, b) => a.from - b.from);
  },
});

const extensions = [
  basicSetup,
  EditorView.lineWrapping,
  mathLanguage,
  expandTypedTex,
  // 打字时自动纠正（中文后的标点、公式里的全角符号和 <= 等），见 autocorrect.js
  autoCorrect(() => writing),
  pastedStyles,
  syntaxHighlighting(highlight),
  texCommands,
  blockFences,
  blockLabels,
  refHints,
  errorLines,
  // Leave dollar delimiters to the author or the formula shortcuts.
  EditorState.languageData.of(() => [{ autocomplete: texComplete, closeBrackets: { brackets: ["(", "[", "{", "'", '"', "【"] } }, { autocomplete: refComplete }]),
  Prec.high(keymap.of([{ key: "Tab", run: jumpOut }])),
  keymap.of([indentWithTab]),
  completionNumbers,
  completionDigits,
  // Ctrl M 在 CodeMirror 默认键位里是「切换 Tab 焦点模式」，这里优先级调高，改成插入公式
  Prec.high(keymap.of([{ key: "Mod-m", run: wrapMath(false) }, { key: "Mod-Alt-m", run: wrapMath(true) }])),
  EditorView.domEventHandlers({
    paste(e, view) {
      // 复制的是文字（哪怕同时带着图片，比如从 Word 复制）就按文字粘贴
      if (e.clipboardData.getData("text/plain")) return false;
      const files = imageFiles(e.clipboardData);
      if (!files.length) return false;
      e.preventDefault();
      insertImages(view, files, view.state.selection.main, true);
      return true;
    },
    drop(e, view) {
      const files = imageFiles(e.dataTransfer);
      if (!files.length) return false;
      e.preventDefault();
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head;
      insertImages(view, files, { from: pos, to: pos }, false);
      return true;
    },
  }),
  // 光标跟随（见「同步滚动」一节的 revealCursor）
  EditorView.updateListener.of(u => {
    if (!u.transactions.some(tr => ["input", "delete", "select", "undo", "redo"].some(e => tr.isUserEvent(e)))) return;
    cursorMoved = Date.now();
    if (!u.docChanged) requestAnimationFrame(revealCursor);
  }),
  EditorView.updateListener.of(u => {
    if (u.docChanged) {
      lastEdit = Date.now();
      changed();
      scheduleWritingCheck();
    } else if (u.selectionSet) updatePasteButton();
  }),
  EditorView.updateListener.of(u => { if (u.docChanged || u.selectionSet) syncFigTools(); }),
  EditorView.contentAttributes.of({ spellcheck: "false", "aria-label": "正文" }),
];

const view = new EditorView({ parent: $("#editor"), state: EditorState.create({ doc: "", extensions }) });
const body = () => view.state.doc.toString();
// 插入语义块：选中了文字就把选中的那几行包成块；没选就在当前行（空行）或下一行放一个空块，
// 光标停在类型后面，可以接着写名称
function insertBlock(open) {
  const { state } = view;
  const sel = state.selection.main;
  let changes, cursor;
  if (!sel.empty) {
    const first = state.doc.lineAt(sel.from), last = state.doc.lineAt(sel.to);
    const inner = state.sliceDoc(first.from, last.to);
    changes = { from: first.from, to: last.to, insert: `::: ${open}\n${inner}\n:::` };
    cursor = first.from + 4 + open.length;
  } else {
    const line = state.doc.lineAt(sel.head);
    const at = line.text.trim() ? line.to : line.from;
    const before = line.text.trim() ? "\n\n" : "";
    // 插图：块里先放一个空的 ```figure 代码块
    const inner = open === "figure" ? "```figure\n\n```" : "";
    changes = { from: at, to: line.text.trim() ? at : line.to, insert: `${before}::: ${open}\n${inner}\n:::` };
    cursor = at + before.length + 4 + open.length;
  }
  // 类型后面留一个空格、光标停在空格后写名称；带 {status=…} 的证明一般不写名称，光标跳到下一行
  // （两种情况都是 cursor + 1：一个是空格之后，一个是换行之后）
  const named = !open.includes("{");
  const text = changes.insert.replace(`::: ${open}\n`, `::: ${open}${named ? " " : ""}\n`);
  view.dispatch({
    changes: { ...changes, insert: text },
    selection: { anchor: cursor + 1 },
    userEvent: "input",
  });
  view.focus();
}
initToolbar($("#tools"), { view, prefs: () => writing, samples: () => api("tool-samples"), insertBlock });

// ----- 作图按钮：光标在插图代码里时出现，点一下在代码里加一行（加什么由 figure-tools.js 决定）-----
//   参数填好了最近的点、线，做成片段空位：直接改，或者 Tab 跳到下一个
const figTools = $("#fig-tools");
const docLines = () => view.state.doc.toString().split("\n");
const cursorLine = () => view.state.doc.lineAt(view.state.selection.main.head).number - 1;
figTools.innerHTML = FIGURE_TOOLS.filter(t => !t[3]).map(([id, label, title]) =>
  `<button type="button" class="btn small" data-tool="${id}" title="${esc(title)}">${label}</button>`).join("") +
  `<select aria-label="更多作图工具"><option value="">更多</option>${FIGURE_TOOLS.filter(t => t[3]).map(([id, label, title]) =>
    `<option value="${id}" title="${esc(title)}">${label}</option>`).join("")}</select><button type="button" class="btn small ghost" data-board title="把这张图放到画板里用鼠标改，改完放回来">在画板里改</button><a class="btn small ghost" href="${BASE}figures/" target="_blank" rel="noopener" title="插图代码的所有写法：点、线、圆、样式、动画，每条都有图">作图速查</a><span class="hint" role="status"></span>`;
function syncFigTools() {
  // 先看正文里有没有插图，没有就不用逐行找
  const doc = view.state.doc.toString();
  figTools.hidden = !doc.includes("```figure") || !findFigure(doc.split("\n"), cursorLine());
  $("#fig-tools .hint").textContent = "";
}
function addFigureLine(id) {
  const lines = docLines(), cursor = cursorLine(), fig = findFigure(lines, cursor);
  if (!fig) return;
  const at = insertAt(lines, fig, cursor);
  const r = figureTool(id, lines.slice(fig.open + 1, fig.close), at.line - fig.open - 1);
  if (r.error) { $("#fig-tools .hint").textContent = r.error; return; }
  const doc = view.state.doc;
  if (at.replace) { const ln = doc.line(at.line + 1); snippet(r.template)(view, null, ln.from, ln.to); }
  else { const end = doc.line(at.line).to; snippet("\n" + r.template)(view, null, end, end); }
  view.focus();
  cursorMoved = Date.now();   // 预览跟过来
}
figTools.addEventListener("mousedown", e => { if (e.target.closest("button")) e.preventDefault(); });   // 光标留在编辑器里
figTools.addEventListener("click", e => { const b = e.target.closest("[data-tool]"); if (b) addFigureLine(b.dataset.tool); });
// ----- 画板（board.html）：新画一张放进文章，或者改光标所在的那张 -----
//   board:ready 画板载入好了；board:open 打开（code 是 null 时接着画上次的）；board:insert 画好了；board:close 关闭
const boardDialog = $("#board");
let boardFrame = null, boardEdit = null, boardReady = null;
async function openBoard(edit) {
  boardEdit = edit;
  boardDialog.showModal();
  if (!boardFrame) {
    boardFrame = document.createElement("iframe");
    boardFrame.title = "画板";
    boardReady = new Promise(done => addEventListener("message", e => { if (e.source === boardFrame.contentWindow && e.data?.type === "board:ready") done(); }));
    boardFrame.src = BASE + "board/";
    boardDialog.append(boardFrame);
  }
  await boardReady;
  boardFrame.contentWindow.postMessage({ type: "board:open", code: edit ? edit.code : null, mode: prefs.mode, paper: prefs.paper }, ORIGIN);
  boardFrame.contentWindow.focus();
}
boardDialog.addEventListener("cancel", e => e.preventDefault());   // Esc 在画板里是「取消这一笔」，不关窗口
$("#open-board").onclick = () => openBoard(null);
figTools.addEventListener("click", e => {
  if (!e.target.closest("[data-board]")) return;
  const lines = docLines(), fig = findFigure(lines, cursorLine());
  if (fig) openBoard({ ...fig, code: lines.slice(fig.open + 1, fig.close).join("\n") });
});
window.addEventListener("message", e => {
  if (!boardFrame || e.origin !== ORIGIN || e.source !== boardFrame.contentWindow) return;
  if (e.data.type === "board:insert") putFigure(e.data);
  else if (e.data.type !== "board:close") return;
  boardDialog.close();
  view.focus();
});
function putFigure({ code, name }) {
  const lines = docLines(), d = view.state.doc;
  let changes, at;
  if (boardEdit && lines.slice(boardEdit.open + 1, boardEdit.close).join("\n") === boardEdit.code) {
    // 改已有的图：只换代码，::: 那一行（名称、id）不动
    const { open, close } = boardEdit, from = d.line(open + 1).to;
    changes = { from, to: d.line(close + 1).from - 1, insert: "\n" + code };
    at = from + 1;
  } else {
    const r = placeFigure(lines, cursorLine(), name, code);
    let from;
    if (r.line >= d.lines) { from = d.length; changes = { from, insert: "\n" + r.text }; from++; }
    else {
      const ln = d.line(r.line + 1);
      from = ln.from;
      changes = { from, to: r.remove ? ln.to : from, insert: r.text + (r.remove ? "" : "\n") };
    }
    at = from + r.text.indexOf("```figure");   // 光标放在代码块上：作图按钮跟着出现，预览滚过去
  }
  view.dispatch({ changes, selection: { anchor: at }, scrollIntoView: true, userEvent: "input", annotations: isolateHistory.of("full") });
}
$("#fig-tools select").onchange = e => { const id = e.target.value; e.target.value = ""; if (id) addFigureLine(id); };

const writingDialog = $("#writing-dialog");
const writingForm = $("#writing-form");
for (const [key, [label, options]] of Object.entries(notationFields)) {
  const field = document.createElement("label");
  field.className = "msg";
  field.textContent = label;
  const select = document.createElement("select");
  select.name = key;
  for (const [value, title] of Object.entries(options)) select.add(new Option(title, value));
  field.append(select);
  $("#notation-fields").append(field);
}
function showWritingPrefs(values) {
  for (const [key, value] of Object.entries(values)) {
    const field = writingForm.elements.namedItem(key);
    if (field.type === "checkbox") field.checked = value;
    else field.value = value;
  }
}
$("#open-writing").onclick = () => {
  showWritingPrefs(writing);
  writingForm.querySelector(".bad").textContent = "";
  writingDialog.showModal();
};
$("#writing-reset").onclick = () => showWritingPrefs(writingPreferences());
$("#writing-cancel").onclick = () => writingDialog.close();
writingForm.onsubmit = async event => {
  event.preventDefault();
  const next = Object.fromEntries(new FormData(writingForm));
  for (const field of writingForm.querySelectorAll("[type=checkbox]")) next[field.name] = field.checked;
  try {
    writing = writingPreferences((await api("writing", { prefs: next })).prefs);
  } catch (err) {
    writingForm.querySelector(".bad").textContent = "偏好没有保存：" + err.message;
    return;
  }
  refreshSnippets();
  writingDialog.close();
  view.focus();
  runWritingCheck();
};

let checkedDoc;
let writingIssues = [];
let checkTimer;
const checkBox = $("#writing-check");
const pasteButton = $("#normalize-paste");
function scheduleWritingCheck() {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(runWritingCheck, 220);
  pasteButton.hidden = true;
  checkBox.inert = true;
}

function selectedPasteFixes() {
  const { state } = view;
  if (state.doc !== checkedDoc) return [];
  const range = state.selection.main;
  const pasted = state.field(pastedStyles);
  return writingIssues.filter(issue => issue.kind === "symbol" && fixOf(issue) && issue.batch !== false &&
    (range.empty || (range.from <= issue.from && issue.to <= range.to)) &&
    pasted.some(span => span.from <= issue.from && issue.to <= span.to));
}

function updatePasteButton() {
  const count = selectedPasteFixes().length;
  pasteButton.hidden = !count;
  pasteButton.textContent = "统一粘贴的符号（" + count + " 处）";
}

function runWritingCheck() {
  clearTimeout(checkTimer);
  checkedDoc = view.state.doc;
  const text = checkedDoc.toString();
  const tree = ensureSyntaxTree(view.state, checkedDoc.length, 50) || mathLanguage.language.parser.parse(text);
  writingIssues = checkWriting(text, tree, writing);
  updatePasteButton();
  checkBox.inert = false;
  const rows = [];
  let count = 0;
  for (const [index, issue] of writingIssues.entries()) {
    if (!writing.notation && issue.kind !== "text") continue;
    const fixable = !!fixOf(issue);
    if (batchFixable(issue, writing)) count++;
    const line = checkedDoc.lineAt(issue.from).number;
    // batch: false 的建议可能改变含义，只能逐条确认修复，不进「一键修复」
    rows.push('<li class="warn"><button type="button" class="locate" data-locate="' + index +
      '"><span class="ln">第 ' + line + ' 行</span>' + esc(issue.message) + '</button>' +
      (fixable ? '<button type="button" data-fix="' + index + '"' + (issue.batch === false ? ' title="请确认含义后再修复"' : '') + '>' +
        (issue.batch === false ? '确认修复' : '修复') + '</button>' : '') + '</li>');
  }
  checkBox.innerHTML = rows.length ? '<div class="sum"><span>写作建议 · ' + rows.length + '</span>' +
    (count ? '<button type="button" data-fix="all">一键修复 ' + count + ' 处</button>' : '') +
    '</div><ul>' + rows.join("") + '</ul>' : "";
}

// 保存时自动规范：把「一键修复」反复做到没有可改的，正文合成一步（Ctrl Z 整体撤销）；
// 标题、摘要、来源、用时也一样处理。返回改了几处
const parseMarkdown = text => mathLanguage.language.parser.parse(text);
const NORMALIZED_FIELDS = ["title", "summary", "source", "time"];
function normalizeOnSave() {
  if (!writing.normalize) return 0;
  let count = 0;
  const { passes } = normalizeText(body(), parseMarkdown, writing);
  if (passes.length) {
    let changes = ChangeSet.empty(view.state.doc.length);
    for (const pass of passes) changes = changes.compose(ChangeSet.of(pass, changes.newLength));
    view.dispatch({ changes, annotations: isolateHistory.of("full"), userEvent: "input.normalize" });
    count += passes.reduce((n, pass) => n + pass.length, 0);
  }
  for (const name of NORMALIZED_FIELDS) {
    const input = F(name);
    if (!input || !input.value) continue;
    const { text, passes } = normalizeText(input.value, parseMarkdown, writing);
    if (text !== input.value) { input.value = text; count += passes.reduce((n, pass) => n + pass.length, 0); }
  }
  if (count) runWritingCheck();
  return count;
}

function applyWritingFixes(fixes) {
  if (checkedDoc !== view.state.doc || !fixes.length) return;
  // 一条建议可以有几处修改（比如一对括号）；几条建议改到同一处时只取第一条，其余的下次检查再给
  const changes = mergeEdits(fixes);
  view.dispatch({
    changes,
    annotations: isolateHistory.of("full"),
    userEvent: "input",
  });
  view.focus();
  runWritingCheck();
}
pasteButton.onclick = () => applyWritingFixes(selectedPasteFixes());
checkBox.onclick = event => {
  const button = event.target.closest("button");
  if (!button || checkedDoc !== view.state.doc) return;
  const { fix, locate } = button.dataset;
  if (locate !== undefined) {
    const { from, to } = writingIssues[locate];
    view.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: "center" }) });
    view.focus();
  } else if (fix === "all") {
    applyWritingFixes(writingIssues.filter(i => batchFixable(i, writing)));
  } else {
    applyWritingFixes([writingIssues[fix]]);
  }
};

// ============================================================
// 图片：粘贴或拖进编辑器 → 存进 src/assets/img/<年份>/ → 插入 ![](/assets/img/…)
//   粘贴的截图转成 WebP（宽度超过 2000px 的缩小），通常小很多；拖进来的文件保持原样
//   上传期间先放一个占位，传完再替换成真正的地址
// ============================================================
const imageFiles = data => [...(data?.files || [])].filter(f => /^image\//.test(f.type));
let uploadSeq = 0;

async function shrink(file) {
  if (!/^image\/(png|jpeg)$/.test(file.type) || typeof OffscreenCanvas === "undefined") return file;
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / bmp.width);
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext("2d").drawImage(bmp, 0, 0, w, h);
  const webp = await canvas.convertToBlob({ type: "image/webp", quality: 0.92 });
  return webp.size < file.size || scale < 1 ? webp : file;
}

// 日记里的图片存进日记文件夹，不能进网站仓库
async function upload(blob, name, kind) {
  const res = await fetch(`${BASE}api/${kind === "diary" ? "diary/" : ""}upload?type=${encodeURIComponent(blob.type)}&name=${encodeURIComponent(name || "")}`, {
    method: "POST", headers: { "X-Admin": "1", "Content-Type": "application/octet-stream" }, body: blob,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function replaceText(from, to) {
  const at = view.state.doc.toString().indexOf(from);
  if (at >= 0) view.dispatch({ changes: { from: at, to: at + from.length, insert: to } });
}

async function insertImages(view, files, range, pasted) {
  const marks = files.map(() => `![上传中…](#upload-${++uploadSeq})`);
  // 图片单独成段：前后不是换行就补空行
  const d = view.state.doc;
  const before = range.from > 0 ? d.sliceString(range.from - 1, range.from) : "\n";
  const after = range.to < d.length ? d.sliceString(range.to, range.to + 1) : "\n";
  const text = (before === "\n" ? "" : "\n\n") + marks.join("\n\n") + (after === "\n" ? "" : "\n\n");
  view.dispatch({ changes: { from: range.from, to: range.to, insert: text }, selection: { anchor: range.from + text.length }, userEvent: "input" });
  updateState(`正在上传 ${files.length} 张图片…`);
  const failed = [], kind = doc.kind;   // 上传途中可能换了文章，先记下来
  for (let i = 0; i < files.length; i++) {
    try {
      const out = await upload(pasted ? await shrink(files[i]) : files[i], pasted ? "" : files[i].name, kind);
      replaceText(marks[i], `![](${out.url})`);
    } catch (err) {
      replaceText(marks[i], "");
      failed.push(`${files[i].name || "图片"}：${err.message}`);
    }
  }
  if (failed.length) updateState(`图片上传失败：${failed.join("；")}`, "error");
  else updateState();
}
// 文件拖到编辑器以外的地方时，不要让浏览器直接打开它
window.addEventListener("dragover", e => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });
window.addEventListener("drop", e => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });

// ============================================================
// 文章状态 + 文件头表单
// ============================================================
const form = $("#meta");
const F = name => form.elements[name];
// blog 博客（content/notes/<学科>/，学科就是文件夹）、problem 杂题（content/problems/0001.md）、entry 知识库条目、
// diary 日记（Blog 外面的「日记」文件夹，一天一个文件，只存在本机，没有文件头要填，也没有发布）
const FIELDS = ["title", "slug", "date", "revisions", "summary", "written", "place", "related"];
const PROBLEM_FIELDS = ["status", "source", "difficulty", "time", "article"];
const PROBLEM_TEMPLATE = "## 题目\n\n";
let taxonomy = { disciplines: {}, types: {} };
let statuses = {};
let posts = [];
let doc = { path: null, kind: "blog", folder: "", data: {}, published: false, tracked: false, initial: "" };
let saved = "";      // 上次保存时的快照，用来判断有没有未保存的修改
let saving = false;
let opened = 0;   // 打开过几篇：保存会换掉 doc 这个对象，要看是不是还是同一篇时比这个

const options = (table, extra = "") => Object.entries(table).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join("") + extra;
const numberOf = path => (path || "").split("/").pop().replace(/\.md$/, "");   // 杂题的文件名（网址）：0004
const problemNo = path => String(Number(numberOf(path)));                          // 显示用的编号：4

// 知识库条目的类型（和 scripts/kb.mjs 的 KB_KINDS 一致）
const KB_KINDS = { definition: "定义", theorem: "定理", formula: "公式", notation: "记号" };
// 条目 id：小写英文、数字、连字符；不写时按英文名生成
const idFrom = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

function fillSelects() {
  F("discipline").innerHTML = options(taxonomy.disciplines);
  F("kbkind").innerHTML = options(KB_KINDS);
  F("type").innerHTML = options(taxonomy.types);
  F("status").innerHTML = options(statuses);
}
// 文件里写的值不在列表里（比如手改过文件）：先加进去，免得被悄悄换掉
function selectValue(select, value, label = value) {
  if (value && ![...select.options].some(o => o.value === value)) {
    select.insertAdjacentHTML("afterbegin", `<option value="${esc(value)}">${esc(label)}（不在列表里）</option>`);
  }
  select.value = value;
}

// ----- 新增学科 / 类型 -----
const taxonomyDialog = $("#taxonomy-dialog");
const taxonomyForm = $("#taxonomy-form");
const taxonomyError = taxonomyForm.querySelector("[role=alert]");
const taxonomyHint = () => {
  $("#taxonomy-hint").textContent = taxonomyForm.elements.group.value === "disciplines"
    ? "学科会成为文件夹 content/notes/<英文标识>/ 和网址 /category/<英文标识>/，之后不要再改。"
    : "类型写在文章文件头的 type 里，例如 type: essay。";
};
$("#add-taxonomy").onclick = () => {
  taxonomyForm.reset();
  taxonomyError.textContent = "";
  taxonomyHint();
  taxonomyDialog.showModal();
};
taxonomyForm.addEventListener("change", taxonomyHint);
taxonomyForm.querySelector(".ghost").onclick = () => taxonomyDialog.close();
taxonomyForm.onsubmit = async event => {
  event.preventDefault();
  const submit = taxonomyForm.querySelector("[type=submit]");
  if (submit.disabled) return;
  submit.disabled = true;
  const current = doc;
  try {
    const result = await api("taxonomy", Object.fromEntries(new FormData(taxonomyForm)));
    const keep = { discipline: F("discipline").value, type: F("type").value, status: F("status").value };
    taxonomy = result.taxonomy;
    fillSelects();
    for (const [k, v] of Object.entries(keep)) if (v) selectValue(F(k), v);
    const field = result.group === "disciplines" ? "discipline" : "type";
    // 只有还开着同一篇文章时才自动选上新加的那一项
    const use = taxonomyDialog.open && doc === current;
    if (use) F(field).value = result.key;
    syncKind();
    changed();
    taxonomyDialog.close();
  } catch (err) {
    taxonomyError.textContent = err.message;
  } finally {
    submit.disabled = false;
  }
};

const formKind = () => doc.kind;
// 2026-12-24 → 2026 年 12 月 24 日 星期四
const dayTitle = date => {
  const [y, m, d] = date.split("-").map(Number);
  return `${y} 年 ${m} 月 ${d} 日 星期${"日一二三四五六"[new Date(y, m - 1, d).getDay()]}`;
};

function readForm() {
  if (doc.kind === "diary") return { kind: "diary", folder: "", data: { ...doc.data } };
  if (doc.kind === "entry") {
    const data = { ...doc.data, title: F("title").value.trim(), kind: F("kbkind").value, tags: listOf(F("tags").value).join(", ") };
    for (const f of ["en", "aliases", "see", "links"]) data[f] = listOf(F(f).value).join(", ");
    data.en = F("en").value.trim();
    return { kind: "entry", folder: F("discipline").value, data, id: F("kbid").value.trim() };
  }
  const kind = formKind();
  const data = { ...doc.data };
  for (const f of FIELDS) data[f] = F(f).value.trim();
  data.draft = F("draft").checked ? "true" : "";
  data.tags = F("tags").value.split(/[,，、]/).map(s => s.trim()).filter(Boolean).join(", ");
  if (kind === "blog") data.type = F("type").value;
  if (kind === "problem") {
    for (const f of PROBLEM_FIELDS) data[f] = F(f).value.trim();
    data.sourceVerified = F("unverified").checked ? "false" : "";
    data.discipline = F("discipline").value;
    delete data.slug;
  }
  return { kind, folder: F("discipline").value, data };
}

function fillForm() {
  fillSelects();
  if (doc.kind === "diary") {
    F("title").value = F("tags").value = "";
    $("#diary-day").textContent = dayTitle(doc.data.date);
    $("#more").hidden = true;
    syncKind();
    return;
  }
  if (doc.kind === "entry") {
    F("title").value = doc.data.title || "";
    for (const f of ["en", "aliases", "see", "links"]) F(f).value = doc.data[f] || "";
    F("tags").value = listOf(doc.data.tags).join(", ");
    F("kbid").value = doc.id || "";
    selectValue(F("kbkind"), doc.data.kind || "definition", doc.data.kind);
    selectValue(F("discipline"), doc.folder, doc.folder);
    $("#more").hidden = true;
    syncKind();
    return;
  }
  for (const f of FIELDS) F(f).value = doc.data[f] || "";
  F("tags").value = (doc.data.tags || "").split(/[,，、]/).map(s => s.trim()).filter(Boolean).join(", ");
  for (const f of PROBLEM_FIELDS) if (f !== "status") F(f).value = doc.data[f] || "";
  F("draft").checked = /^(true|yes)$/i.test(doc.data.draft || "");
  F("unverified").checked = /^(false|no)$/i.test(doc.data.sourceVerified || "");
  selectValue(F("discipline"), doc.folder, doc.folder);
  selectValue(F("type"), doc.data.type || Object.keys(taxonomy.types)[0] || "");
  selectValue(F("status"), doc.data.status || "unsolved");
  // 杂题的网址就是编号：新杂题保存时才分到编号
  if (doc.kind === "problem") F("slug").value = doc.path ? numberOf(doc.path) : "";
  // 已发布：slug 锁住（改了会让已有链接失效）；杂题的网址就是编号，不能改
  F("slug").readOnly = doc.published || doc.kind === "problem";
  F("slug").placeholder = doc.kind === "problem" ? "保存时自动编号" : "英文短网址，如 gosper-algorithm";
  F("slug").title = doc.published && doc.kind !== "problem" ? "已发布的文章不能改网址（会让已有链接失效）" : "";
  const extra = ["summary", "written", "place", "related"].some(f => doc.data[f]);
  $("#more").hidden = !extra;
  $("#btn-more").setAttribute("aria-expanded", String(extra));
  syncKind();
}

// 跟着文章种类切换：显示哪些字段、网址前缀、日期叫什么
function syncKind() {
  const kind = formKind();
  form.dataset.kind = kind;
  for (const el of document.querySelectorAll("[data-only]")) el.hidden = !el.dataset.only.split(" ").includes(kind);
  $("#slug-prefix").textContent = { blog: "/notes/", problem: "/problems/" }[kind] || "";
  F("title").placeholder = { entry: "条目名称，如 二次 Gauss 和", problem: "标题可以不写；有名字的题才写，如 巴塞尔问题" }[kind] || "标题";
  $("#date-label").textContent = kind === "problem" ? "记录于" : "日期";
  metaSummary();
}

// 点一下从已有的里面选（picker.js）：标签、条目的相关和延伸阅读、文章的延伸阅读、杂题的成文
// 标签：同一区域（博客 / 杂题 / 知识库）用过的，按使用次数排
attachPicker(F("tags"), {
  chips: true,
  empty: q => q ? `新标签「${q}」` : "还没有用过标签",
  options() {
    const kind = formKind(), count = new Map();
    const others = kind === "entry" ? kbList.entries : posts.filter(p => p.kind === kind);
    for (const p of others) if (p.path !== doc.path) for (const t of p.tags) count.set(t, (count.get(t) || 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh")).map(([value]) => ({ value }));
  },
});
attachPicker(F("see"), {
  empty: q => q ? `没有条目叫「${q}」` : "还没有别的条目",
  options: () => kbList.entries.filter(e => e.path !== doc.path).map(e => ({
    value: e.id, label: e.title, search: e.aliases.join(" "),
    detail: [e.en, KB_KINDS[e.kind]].filter(Boolean).join(" · "),
    group: taxonomy.disciplines[e.discipline] || e.discipline,
  })).sort((a, b) => a.group.localeCompare(b.group, "zh")),
});
// 条目的延伸阅读：自己发布过的文章（写成 /notes/…/，侧栏里显示标题）、条目里用过的链接
attachPicker(F("links"), {
  empty: q => q ? "没有用过这个链接，直接写网址就行" : "还没有用过链接，粘贴网址就行",
  options() {
    const own = posts.filter(p => p.kind === "blog" && p.published && !p.draft && p.slug).map(p => ({ value: `/notes/${p.slug}/`, label: p.title, detail: p.date, group: "我的文章" }));
    const used = new Map();
    for (const e of kbList.entries) for (const url of e.links || []) {
      if (!url.startsWith("/")) used.set(url, [...(used.get(url) || []), ...(e.path === doc.path ? [] : [e.title])]);
    }
    return [...own, ...[...used].map(([url, from]) => {
      const { name, site } = linkLabel(url);
      return { value: url, label: name || url, detail: [site, from.length && `「${from.join("」「")}」用过`].filter(Boolean).join(" · "), group: "条目里用过的链接" };
    })];
  },
});
const articleOptions = () => posts.filter(p => p.kind === "blog" && p.slug && p.path !== doc.path).map(p => ({
  value: p.slug, label: p.title, detail: [taxonomy.disciplines[p.folder], p.date, p.draft && "草稿"].filter(Boolean).join(" · "),
}));
attachPicker(F("related"), { options: articleOptions, empty: q => q ? `没有文章匹配「${q}」` : "还没有别的文章" });
attachPicker(F("article"), { options: articleOptions, single: true, empty: q => q ? `没有文章匹配「${q}」` : "还没有文章" });

const snapshot = () => JSON.stringify({ ...readForm(), body: body() });
// 新文章（还没有文件）写了标题、或者正文和起始模板不一样，才算有未保存的内容
const dirty = () => doc.path ? snapshot() !== saved : !!(body().trim() !== (doc.initial || "").trim() || F("title").value.trim());

function setDoc(next, text) {
  compare.toggle(false);
  if (!next.path) setBrowse(false);   // 新文章还没有东西可看，直接写
  doc = next;
  opened++;
  fillForm();
  view.setState(EditorState.create({ doc: text, extensions }));
  syncFigTools();   // setState 不触发 updateListener
  runWritingCheck();
  saved = doc.path ? snapshot() : "";
  frameReady = false;                   // 换了文章：预览整页重新加载，从顶部开始
  history.replaceState(null, "", doc.path ? "#" + encodeURIComponent(doc.path) : location.pathname);
  updateCrumb();
  updateState();
  renderList();
  render(0);
}

function updateCrumb() {
  const { kind, folder, data } = readForm();
  if (kind === "diary") { $("#crumb").innerHTML = `日记 / <b>${esc(data.date)}</b>`; return; }
  if (kind === "entry") {
    $("#crumb").innerHTML = `知识库 / ${esc(taxonomy.disciplines[folder] || folder)} / <b>${esc(doc.id || "新条目")}</b>`;
    return;
  }
  const name = doc.path ? doc.path.split("/").pop() : kind === "problem" ? "新杂题" : "新文章";
  const where = kind === "problem" ? `杂题 / ${taxonomy.disciplines[folder] || folder}`
    : `博客 / ${taxonomy.disciplines[folder] || folder} · ${taxonomy.types[data.type] || data.type}`;
  $("#crumb").innerHTML = `${esc(where)} / <b>${esc(name)}</b>`;
}

const thingName = () => ({ entry: "条目", diary: "日记" })[doc.kind] || "文章";
function updateState(text, cls) {
  const el = $("#save-state");
  if (text) { el.textContent = text; el.className = "state " + (cls || ""); return; }
  if (saving) { el.textContent = "保存中…"; el.className = "state"; return; }
  const d = dirty();
  const thing = thingName();
  el.textContent = !doc.path ? (d ? `未保存的新${thing}` : `新${thing}`) : d ? "有未保存的修改" : "已保存";
  el.className = "state" + (d ? " dirty" : "");
}

function changed() {
  updateState();
  render();
  scheduleAutosave();
}

// ----- 自动保存：已经存成文件的文章 / 条目，停笔 3 秒就存（一直在写也最多 30 秒存一次）-----
//   只写本地文件，不发布；不做「保存时自动规范」（免得改动正在写的字），规范留给手动保存和发布
//   新文章、新条目还没有文件名，等第一次手动保存；日记的文件名就是日期，写了就存
const canAutosave = () => (doc.path || doc.kind === "diary") && !doc.returnTo && dirty();
const AUTOSAVE_IDLE = 3000, AUTOSAVE_MAX = 30000;
let autosaveTimer = 0, dirtySince = 0;
function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  if (!canAutosave()) { dirtySince = 0; return; }
  if (!dirtySince) dirtySince = Date.now();
  const wait = Math.max(0, Math.min(AUTOSAVE_IDLE, dirtySince + AUTOSAVE_MAX - Date.now()));
  autosaveTimer = setTimeout(autosave, wait);
}
async function autosave() {
  if (saving) { autosaveTimer = setTimeout(autosave, 1000); return; }
  if (!canAutosave()) return;
  try { await save({ auto: true }); } catch { /* 状态栏已经显示「自动保存失败」，下次改动再试 */ }
}

form.addEventListener("input", e => {
  if (e.target.name === "discipline" || e.target.name === "type") { syncKind(); updateCrumb(); }
  changed();
});
form.addEventListener("submit", e => e.preventDefault());

// ----- 文件头折叠：收起后只留一行摘要，编辑区和预览一样高；状态记在本机 -----
const FOLD_KEY = "admin-meta-folded";
function metaSummary() {
  const kind = formKind();
  const title = kind === "diary" ? dayTitle(doc.data.date) : F("title").value.trim();
  const t = $("#meta-sum .ms-title");
  t.textContent = title || (kind === "problem" ? (doc.path ? `杂题 ${problemNo(doc.path)}` : "新杂题") : "（无标题）");
  t.classList.toggle("is-empty", !title && kind !== "problem");
  const pick = name => { const sel = F(name); const o = sel && sel.selectedOptions[0]; return o && o.value ? o.textContent.trim() : ""; };
  const parts = [];
  if (kind === "diary") parts.push("只存在这台电脑上，不会发布");
  else if (kind === "entry") parts.push(pick("discipline"), pick("kbkind"), F("kbid").value.trim() || F("kbid").placeholder);
  else {
    parts.push(pick("discipline"));
    if (kind === "blog") parts.push(pick("type"));
    if (kind === "problem") parts.push(pick("status"));
    const slug = F("slug").value.trim();
    if (slug) parts.push($("#slug-prefix").textContent + slug);
    if (F("date").value) parts.push(F("date").value);
    if (F("draft").checked) parts.push("草稿");
  }
  $("#meta-sum .ms-info").textContent = parts.filter(Boolean).join(" · ");
}
function setFolded(folded, focus) {
  $(".sheet").classList.toggle("is-folded", folded);
  $("#meta-sum").hidden = !folded;
  $("#meta-sum").setAttribute("aria-expanded", String(!folded));
  $("#meta-fold").setAttribute("aria-expanded", String(!folded));
  localStorage.setItem(FOLD_KEY, folded ? "1" : "");
  if (folded) metaSummary();
  view.requestMeasure();
  if (focus) (folded ? $("#meta-sum") : F("title")).focus();
}
$("#meta-fold").addEventListener("click", () => setFolded(true, true));
$("#meta-sum").addEventListener("click", () => setFolded(false, true));
form.addEventListener("input", () => { if ($(".sheet").classList.contains("is-folded")) metaSummary(); });
setFolded(localStorage.getItem(FOLD_KEY) === "1", false);
// 修订说明：在最上面加一行今天的日期，光标放在后面；今天那行已经开了头还没写，就接着写
$("#btn-revise").addEventListener("click", () => {
  $("#more").hidden = false;
  $("#btn-more").setAttribute("aria-expanded", "true");
  const d = new Date(), box = F("revisions");
  const start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} `;
  const first = box.value.split("\n")[0];
  if (first.trim() === start.trim()) box.value = start + box.value.slice(first.length);
  else box.value = start + (box.value ? "\n" + box.value : "");
  box.focus();
  box.setSelectionRange(start.length, start.length);
  changed();
});
$("#btn-more").addEventListener("click", e => {
  const more = $("#more");
  more.hidden = !more.hidden;
  e.currentTarget.setAttribute("aria-expanded", String(!more.hidden));
});

// ============================================================
// 预览
// ============================================================
const frame = $("#preview");
const viewBox = $("#view");
let frameReady = false;      // 预览页里的 preview.js 已经就绪
let frameRequested = false;  // 已经让 iframe 加载，等它加载完
let lastHtml = "";
let renderTimer = 0;
let renderSeq = 0;

function render(delay = 150) {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(renderNow, delay);
}

async function renderNow() {
  const seq = ++renderSeq, at = opened, sent = body();   // 字数、提示都对应发出去的这一份，等回应的时候可能又写了几个字
  const { kind, folder, data, id } = readForm();
  let out;
  try {
    out = kind === "entry"
      ? await api("kb-render", { path: doc.path, id: id || idFrom(data.en) || doc.id || "", discipline: folder, data, body: sent })
      : await api("render", { path: doc.path, kind, folder, data, body: sent });
  } catch (err) {
    out = { ok: false, error: err.message };
  }
  if (seq !== renderSeq || at !== opened) return;   // 已经有更新的一次渲染，或者换到别的文章了
  showIssues(out, sent);
  if (!out.ok) return;
  view.dispatch({ effects: [
    setErrors.of(out.errors.map(e => e.line).filter(l => l != null)),
    setBlockLabels.of(out.blocks || []),
    setRefHints.of(out.xrefs || []),
  ] });
  localTargets = out.targets || [];
  lastHtml = out.html;
  pushPreview();
}

function pushPreview() {
  if (frameReady) {
    frame.contentWindow.postMessage({ type: "update", html: lastHtml }, ORIGIN);
    if (Date.now() - cursorMoved < 5000) requestAnimationFrame(revealCursor);
  } else if (!frameRequested) {
    frameRequested = true;
    frame.src = BASE + "preview/?t=" + Date.now();
  }
}
frame.addEventListener("load", () => { frameRequested = false; });

function showIssues(out, sent) {
  const box = $("#issues");
  if (!out.ok) {
    box.innerHTML = `<div class="sum"><span class="bad">预览失败，右边还是上一次的样子</span></div>
      <ul><li><span class="ln">错误</span><span class="msg">${esc(out.error)}</span></li></ul>`;
    return;
  }
  const items = [
    ...out.errors.map(e => `<li data-line="${e.line ?? ""}"><span class="ln">${e.line != null ? `第 ${e.line + 1} 行` : "公式"}</span>` +
      `<span class="msg">${e.kind === "figure" ? "插图：" : ""}${esc(e.message)}${e.tex ? `<br><code>${esc(e.tex.slice(0, 120))}</code>` : ""}</span></li>`),
    ...out.warnings.map(w => `<li class="warn"><span class="ln">提示</span><span class="msg">${esc(w)}</span></li>`),
  ];
  // 文章里引用了、知识库里还没有的条目：一键新建（保存条目后回到这里）；条目：谁引用了它
  const missing = (out.missing || []).length
    ? `<div class="kb-line"><span>知识库里还没有：</span>${out.missing.map(n => `<button type="button" class="btn small" data-new-entry="${esc(n)}">新建「${esc(n)}」</button>`).join("")}</div>` : "";
  const back = !out.backlinks ? "" : out.backlinks.length
    ? `<div class="kb-line"><span>被引用：</span>${out.backlinks.map(b => `<button type="button" class="btn small ghost" data-open="${esc(b.path)}" data-line="${b.lines[0]}">${esc(b.title)}${b.type === "entry" ? "（条目）" : b.draft ? "（草稿）" : ""}</button>`).join("")}</div>`
    : `<div class="kb-line"><span>还没有文章引用这个条目（不会出现在网站上）</span></div>`;
  const figErrors = out.errors.filter(e => e.kind === "figure").length, mathErrors = out.errors.length - figErrors;
  const num = n => n.toLocaleString("en-US");
  box.innerHTML = `<div class="sum">` +
    `<span title="网页上看到的文字：中文按字，英文和数字按词；标点、公式和插图里的字不算">网页 ${num(out.words)} 字${out.formulas ? `，${num(out.formulas)} 个公式` : ""}</span>` +
    `<span title="编辑器里的正文：公式代码、插图代码都算，空格和换行不算">源码 ${num(countSource(sent))} 字符</span>` +
    (mathErrors ? `<span class="bad">${mathErrors} 处公式错误</span>` : `<span class="ok">公式渲染正常</span>`) +
    (figErrors ? `<span class="bad">${figErrors} 处插图错误</span>` : "") +
    (out.warnings.length ? `<span>${out.warnings.length} 条提示</span>` : "") + `</div>` +
    (items.length ? `<ul>${items.join("")}</ul>` : "") + missing + back;
}
$("#issues").addEventListener("click", async e => {
  const li = e.target.closest("li[data-line]");
  if (li && li.dataset.line !== "") gotoLine(Number(li.dataset.line));
  const add = e.target.closest("[data-new-entry]");
  if (add) newEntryFrom(add.dataset.newEntry);
  const open = e.target.closest("[data-open]");
  if (open && confirmLeave()) {
    await openAny(open.dataset.open).catch(openFailed);
    if (open.dataset.line) gotoLine(Number(open.dataset.line));
  }
});

function gotoLine(line) {
  const d = view.state.doc;
  const pos = d.line(Math.min(d.lines, line + 1)).from;
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "center" }) });
  view.focus();
}

// ----- 同步滚动：编辑器顶端是第几行（可以带小数）↔ 预览里对应的段落 -----
const MARGIN = 8;
let editorDriven = 0;
const docOffset = () => view.documentTop - view.scrollDOM.getBoundingClientRect().top + view.scrollDOM.scrollTop;

function topLine() {
  const y = view.scrollDOM.scrollTop - docOffset() + MARGIN;
  const block = view.lineBlockAtHeight(Math.max(0, y));
  const n = view.state.doc.lineAt(block.from).number - 1;
  return n + Math.max(0, Math.min(1, (y - block.top) / Math.max(1, block.height)));
}

// 编辑器自己滚（滚轮、拖滚动条）：预览对齐顶端那一行；滚到底时预览也到底
// 打字、移动光标带来的滚动不在这里处理，交给下面的「光标跟随」
let scrollTicking = false;
view.scrollDOM.addEventListener("scroll", () => {
  if (Date.now() < editorDriven || scrollTicking || !frameReady) return;
  if (Date.now() - cursorMoved < 400) return;
  scrollTicking = true;
  requestAnimationFrame(() => {
    scrollTicking = false;
    const s = view.scrollDOM;
    const atBottom = s.scrollTop > 0 && s.scrollTop + s.clientHeight >= s.scrollHeight - 2;
    frame.contentWindow.postMessage({ type: "scrollTo", line: topLine(), atBottom }, ORIGIN);
  });
}, { passive: true });

// 光标跟随：打字、移动光标后，让预览里光标所在的那段待在视野里（在 preview.js 的 reveal 判断要不要滚）
//   改了正文时，等新的预览放进去以后再跟（renderPreview 末尾）；只移动光标就马上跟
function revealCursor() {
  if (!frameReady || !view.hasFocus) return;
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  const c = view.coordsAtPos(head), r = view.scrollDOM.getBoundingClientRect();
  const ratio = c ? Math.min(0.85, Math.max(0.15, (c.top - r.top) / Math.max(1, r.height))) : 0.5;
  frame.contentWindow.postMessage({ type: "reveal", line: line.number - 1, ratio }, ORIGIN);
}
//   （监听写在编辑器的 extensions 里：换文章时 setState 会换掉整个状态）

function scrollEditorTo(line) {
  const d = view.state.doc;
  const n = Math.min(d.lines - 1, Math.floor(line));
  const block = view.lineBlockAt(d.line(n + 1).from);
  editorDriven = Date.now() + 250;
  view.scrollDOM.scrollTop = docOffset() + block.top + (line - n) * block.height - MARGIN;
}

window.addEventListener("message", e => {
  if (e.origin !== ORIGIN || !e.data || compare.message(e)) return;
  const m = e.data;
  if (m.type === "preview:key") { window.dispatchEvent(new KeyboardEvent("keydown", { key: m.key, ctrlKey: m.ctrl, cancelable: true })); return; }
  if (e.source !== frame.contentWindow) return;
  if (m.type === "preview:ready") {
    frameReady = true;
    sendPrefs();
    if (lastHtml) frame.contentWindow.postMessage({ type: "update", html: lastHtml }, ORIGIN);
    // 预览整页重新载入（加了标题、目录变了）后，接着跟光标
    if (Date.now() - cursorMoved < 5000) requestAnimationFrame(revealCursor);
  } else if (m.type === "preview:scroll") {
    // 刚打过字时，预览重排、重载带来的滚动不是用户在翻页，不要拿来拽编辑器
    if (Date.now() - lastEdit > 1500) scrollEditorTo(m.line);
  }
  else if (m.type === "preview:goto") gotoLine(m.line);
  else if (m.type === "preview:figmove") figMove(m);
});

// ----- 插图：预览里拖动自由点（preview.js 发来新坐标）-----
//   改写正文第 line 行第 from–to 个字符（原来的 (x, y)）；第一次移动还带着 viewText：先在 viewLine 行前加一行 view，
//   这时 line 是加了之后的行号
//   不带 userEvent：编辑器把相邻、500 毫秒以内的修改合成一步撤销（带 input.type 又会触发自动纠正、缩写展开）
//   拖动时不等 150 毫秒的防抖：上一次渲染一回来就渲染下一次，图跟得上鼠标
function figMove({ line, from, to, text, viewLine, viewText }) {
  const doc = view.state.doc;
  const n = viewText ? line - 1 : line;
  if (n + 1 > doc.lines || (viewText && viewLine + 1 > doc.lines)) return;
  const ln = doc.line(n + 1);
  if (to > ln.text.length || !/^\([^()]*\)$/.test(ln.text.slice(from, to))) return;   // 那里已经不是坐标了（正文改过），不动
  const changes = [{ from: ln.from + from, to: ln.from + to, insert: text }];
  if (viewText) changes.unshift({ from: doc.line(viewLine + 1).from, insert: viewText + "\n" });
  view.dispatch({ changes });
  figRender();
}
let figRendering = false, figPending = false;
async function figRender() {
  clearTimeout(renderTimer);
  if (figRendering) { figPending = true; return; }
  figRendering = true;
  try { await renderNow(); } finally { figRendering = false; }
  if (figPending) { figPending = false; figRender(); }
}

// ----- 预览的纸张、明暗、宽度（后台自己的界面也跟着变） -----
const PREFS_KEY = "admin-prefs";
const prefs = Object.assign({ paper: "cotton", mode: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light", width: "fit" },
  JSON.parse(localStorage.getItem(PREFS_KEY) || "{}"));

function applyPrefs() {
  document.documentElement.dataset.paper = prefs.paper;
  document.documentElement.dataset.mode = prefs.mode;
  for (const [id, key] of [["#seg-paper", "paper"], ["#seg-mode", "mode"], ["#seg-width", "width"]]) {
    for (const b of document.querySelectorAll(`${id} button`)) b.setAttribute("aria-pressed", String(b.dataset.v === prefs[key]));
  }
  fitFrame();
  sendPrefs();
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}
function sendPrefs() {
  if (frameReady) frame.contentWindow.postMessage({ type: "prefs", prefs: { paper: prefs.paper, mode: prefs.mode } }, ORIGIN);
  compare.sendPrefs();
}
// 「桌面」：按 1440 宽排版，再整体缩小放进左边。浏览模式总是原大
function fitFrame() {
  const width = browsing() ? "fit" : prefs.width;
  viewBox.dataset.width = width;
  if (width !== "desktop") { frame.style.width = frame.style.height = frame.style.transform = ""; return; }
  const W = 1440, s = viewBox.clientWidth / W;
  frame.style.width = W + "px";
  frame.style.height = viewBox.clientHeight / s + "px";
  frame.style.transform = `scale(${s})`;
}
new ResizeObserver(fitFrame).observe(viewBox);
for (const [id, key] of [["#seg-paper", "paper"], ["#seg-mode", "mode"], ["#seg-width", "width"]]) {
  $(id).addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) { prefs[key] = b.dataset.v; applyPrefs(); }
  });
}

// ----- 浏览模式：收起编辑板，整个窗口看网页的效果（样式在 admin.css，预览页里的变化在 preview.js 的 previewBrowse）-----
//   记在 sessionStorage：刷新后还在浏览，下次打开后台照常是编辑。预览页载入时也读它
const BROWSE_KEY = "admin-browse";
const browsing = () => document.body.classList.contains("is-browsing");
function setBrowse(on) {
  if (on === browsing()) return;
  const relayout = () => {
    document.body.classList.toggle("is-browsing", on);
    fitFrame();
  };
  sessionStorage.setItem(BROWSE_KEY, on ? "1" : "");
  const page = frame.contentWindow;
  if (frameReady && page.previewBrowse) page.previewBrowse(on, relayout);   // 版面变了，读到的地方不变
  else relayout();
  const btn = $("#btn-browse");
  btn.textContent = on ? "编辑" : "浏览";
  btn.title = on ? "打开编辑板（Ctrl E）" : "收起编辑板，整个窗口看网页的效果（Ctrl E）";
  if (on) page.focus(); else view.focus();   // 空格、PageDown 直接翻网页；回来接着写
}
$("#btn-browse").addEventListener("click", () => setBrowse(!browsing()));

// ----- 双文章：左右同时看两篇，只读（compare.js）。读的是硬盘上的文件，所以先把正在写的存好 -----
const compare = initCompare({
  base: BASE, api, esc, posts: () => posts, disciplines: () => taxonomy.disciplines, current: () => doc.path,
  prefs: () => ({ paper: prefs.paper, mode: prefs.mode }),
  extensions: [basicSetup, EditorView.lineWrapping, mathLanguage, syntaxHighlighting(highlight), texCommands, blockFences],
});
async function setCompare(on) {
  if (on && canAutosave()) {
    await save({ auto: true }).catch(() => {});
    if (canAutosave()) return;   // 没存上：状态栏、弹窗里写着原因
  }
  if (on) setBrowse(false);
  compare.toggle(on);
  if (!on) view.focus();
}
$("#btn-compare").addEventListener("click", () => setCompare(!compare.on()));

// ============================================================
// 保存
//   等服务器回应时可能已经换到别的文章、条目、日记（doc 换成了另一个对象）：这时编辑器、doc、saved、地址栏
//   都是后一篇的，一样都不能动，否则下次自动保存会把后一篇写进前一篇的文件。三种保存都要先判断
// ============================================================
function savedAfterLeave(name, out) {
  if (out.conflict) updateState(`刚才的「${name}」没有保存：文件在别处改过`, "error");
  else updateState();
}
const idle = async () => { while (saving) await new Promise(r => setTimeout(r, 50)); };
async function save({ auto = false, overwrite } = {}) {
  if (saving) {
    // 正存着的是刚才那一份，后来写的几个字不在里面：等它存完再存一次。发布、新建条目都靠这里保证存全了
    const at = opened;
    await idle();
    if (at !== opened) return;   // 等的时候换到别的文章了：离开时已经问过要不要放弃
  }
  clearTimeout(autosaveTimer);
  dirtySince = 0;
  if (doc.kind === "entry") return saveEntry({ auto, overwrite });
  if (doc.kind === "diary") return saveDiary({ auto, overwrite });
  const { kind, folder, data } = readForm();
  if (!data.date) { data.date = today(); F("date").value = data.date; }
  const normalized = auto ? 0 : normalizeOnSave();
  const current = doc, sent = body();
  saving = true;
  updateState();
  try {
    const out = await api("save", { path: doc.path, kind, folder, data, body: sent, rev: doc.rev, overwrite });
    saving = false;
    if (doc !== current) { savedAfterLeave(data.title || out.path || current.path, out); await Promise.all([loadList(), loadXrefTargets()]); return; }
    if (out.conflict) { showConflict(out, auto); throw new Error(CONFLICT); }
    doc = { ...doc, path: out.path, rev: out.rev, kind, folder, data };
    if (kind === "problem") { F("slug").value = numberOf(out.path); metaSummary(); }   // 新杂题：显示分到的编号
    saved = JSON.stringify({ ...readForm(), body: sent });
    history.replaceState(null, "", "#" + encodeURIComponent(out.path));
    updateCrumb();
    updateState(auto ? (dirty() ? "" : `已自动保存 ${clock()}`) : normalized ? `已保存，自动规范了 ${normalized} 处（Ctrl Z 可撤销）` : "");
    if (auto) scheduleAutosave();
    else render(0);   // 保存时可能自动补了日期 / slug，提示要跟着更新
    localStorage.setItem("admin-last-folder", folder);
    if (kind === "blog") localStorage.setItem("admin-last-type", data.type);
    await Promise.all([loadList(), loadXrefTargets()]);
  } catch (err) {
    saving = false;
    updateState(`${auto ? "自动" : ""}保存失败：${err.message}`, "error");
    throw err;
  }
}
const clock = () => new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
$("#btn-save").addEventListener("click", () => save().catch(() => {}));

// ----- 文件在别处改过（另一个窗口、别的编辑器、AI 助手）：不保存，列出差别，由作者选用哪一份 -----
//   没选中的那一份备份在 .admin/conflicts/。选「先不处理」后，自动保存停下，点保存再问
const CONFLICT = "文件在别处改过，没有覆盖";
const conflictBox = $("#conflict");
let conflict = null;
// 两份内容的差别，只列有改动的行和前后各一行：− 只在 theirs 里，+ 只在 mine 里
function diffHtml(theirs, mine) {
  const rows = lineDiff(theirs, mine), near = i => rows.slice(Math.max(0, i - 1), i + 2).some(r => r.type !== "same");
  let html = "", skipped = false;
  rows.forEach((r, i) => {
    if (!near(i)) { if (!skipped) html += '<div class="gap">⋯</div>'; skipped = true; return; }
    skipped = false;
    html += `<div class="${r.type}">${{ same: " ", del: "−", add: "+" }[r.type]} ${esc(r.text)}</div>`;
  });
  return `<div class="diff">${html}</div>`;
}
function showConflict(out, auto) {
  if (auto && doc.held === out.rev) return;   // 选过「先不处理」：自动保存只在状态栏提示，不再弹出来
  conflict = out;
  const gone = out.theirs === null;
  $("#conflict-body").innerHTML = gone
    ? "<p>文件已经被删除或挪走了。「用我的版本」会在原来的位置重新建一个。</p>"
    : `<p>为免盖掉别处的修改，这次没有保存。<span class="bad">− 只在别处的版本里</span>，<span class="good">+ 只在你这边</span>。没选中的那份会备份到 <code>${doc.kind === "diary" ? "日记/冲突备份/" : ".admin/conflicts/"}</code>。</p>${diffHtml(out.theirs, out.mine)}`;
  conflictBox.querySelector("[data-pick=theirs]").hidden = gone;
  if (!conflictBox.open) conflictBox.showModal();
  conflictBox.focus();   // 正在打字时弹出来：焦点不能落在按钮上，免得空格、回车误选
}
conflictBox.addEventListener("click", async e => {
  const pick = e.target.closest("[data-pick]")?.dataset.pick;
  if (!pick) return;
  const { mine, rev } = conflict;
  conflictBox.close();
  try {
    if (pick === "mine") await save({ overwrite: rev });
    else if (pick === "theirs") {
      const path = doc.path || doc.day, at = view.state.selection.main.head, top = view.scrollDOM.scrollTop;
      const kept = await api("backup", { path, text: mine });
      await openAny(path);
      view.dispatch({ selection: { anchor: Math.min(at, view.state.doc.length) } });
      view.focus();
      requestAnimationFrame(() => { view.scrollDOM.scrollTop = top; });
      updateState(`已换成别处的版本，你的那份在 ${kept.path}`);
    } else { doc.held = rev; view.focus(); }
  } catch (err) { if (err.message !== CONFLICT) updateState(err.message, "error"); }
});

// 保存日记：写进本机的「日记/<日期>.md」（scripts/admin-diary.mjs），和网站、Git 都没有关系
async function saveDiary({ auto = false, overwrite } = {}) {
  if (!doc.path && !body().trim()) { updateState("还没有写内容"); return; }
  const normalized = auto ? 0 : normalizeOnSave();
  const current = doc, sent = body(), then = snapshot();
  saving = true;
  updateState();
  try {
    const out = await api("diary/save", { path: doc.day, data: doc.data, body: sent, rev: doc.rev, overwrite });
    saving = false;
    if (doc !== current) return savedAfterLeave(dayTitle(current.data.date), out);
    if (out.conflict) { showConflict(out, auto); throw new Error(CONFLICT); }
    doc = { ...doc, path: out.path, rev: out.rev };
    saved = then;
    history.replaceState(null, "", "#" + encodeURIComponent(out.path));
    updateState(auto ? (dirty() ? "" : `已自动保存 ${clock()}`) : normalized ? `已保存，自动规范了 ${normalized} 处（Ctrl Z 可撤销）` : "");
    if (auto) scheduleAutosave();
    await loadDiary();
  } catch (err) {
    saving = false;
    updateState(`${auto ? "自动" : ""}保存失败：${err.message}`, "error");
    throw err;
  }
}

// 保存条目：写进 Knowledge/entries/<学科>/<id>.md；改了 id 时服务器同时改掉所有 [[旧 id]]
//   从文章的「新建条目」过来的：保存后回到那篇文章原来的位置
async function saveEntry({ auto = false, overwrite } = {}) {
  const form0 = readForm();
  if (auto && form0.id !== doc.id) return;   // 正在改 id：等手动保存
  const id = form0.id || idFrom(form0.data.en);
  if (!id) {
    updateState("请写条目 id（小写英文和连字符，如 gauss-sum），或者先填英文名", "error");
    F("kbid").focus();
    throw new Error("没有条目 id");
  }
  F("kbid").value = id;
  const normalized = auto ? 0 : normalizeOnSave();
  const { folder, data } = readForm();
  const current = doc, sent = body();
  saving = true;
  updateState();
  try {
    const out = await api("kb-save", { path: doc.path, id, discipline: folder, data, body: sent, rev: doc.rev, overwrite });
    saving = false;
    if (doc !== current) { savedAfterLeave(data.title, out); await Promise.all([loadKb(), loadXrefTargets()]); return; }
    if (out.conflict) { showConflict(out, auto); throw new Error(CONFLICT); }
    const back = doc.returnTo;
    doc = { ...doc, path: out.path, rev: out.rev, id: out.id, folder, data, returnTo: null };
    const mine = doc;
    saved = JSON.stringify({ ...readForm(), body: sent });
    history.replaceState(null, "", "#" + encodeURIComponent(out.path));
    updateCrumb();
    localStorage.setItem("admin-last-kb-folder", folder);
    await Promise.all([loadKb(), loadXrefTargets()]);
    if (doc !== mine) return;   // 刷新列表时换走了：不要拉回来
    if (back) {
      await openAny(back.path);
      view.dispatch({ selection: { anchor: Math.min(back.pos, view.state.doc.length) }, scrollIntoView: true });
      view.focus();
      updateState(`已保存条目「${data.title}」，回到了原来的位置`);
      return;
    }
    if (auto) {
      updateState(dirty() ? "" : `已自动保存 ${clock()}`);
      scheduleAutosave();
      return;
    }
    const notes = [normalized && `自动规范了 ${normalized} 处`, out.rewritten && `改 id 时更新了 ${out.rewritten} 个文件里的引用`].filter(Boolean);
    updateState(notes.length ? `已保存，${notes.join("，")}` : "");
    render(0);
  } catch (err) {
    saving = false;
    updateState(`${auto ? "自动" : ""}保存失败：${err.message}`, "error");
    throw err;
  }
}

// ============================================================
// 文章列表
// ============================================================
const drawer = $("#drawer");

async function loadList() {
  const out = await api("posts");
  posts = out.posts;
  statuses = out.statuses;
  // 学科 / 类型有变化（比如手改了 _taxonomy.json）才重新填下拉，免得打断正在选的值
  if (JSON.stringify(out.taxonomy) !== JSON.stringify(taxonomy)) {
    taxonomy = out.taxonomy;
    const keep = { discipline: F("discipline").value, type: F("type").value, status: F("status").value };
    fillSelects();
    for (const [k, v] of Object.entries(keep)) if (v) selectValue(F(k), v);
  }
  renderList();
}

function renderList() {
  const q = $("#filter").value.trim().toLowerCase();
  const match = p => !q || [p.title, p.slug, p.number, p.kind === "problem" ? numberOf(p.path) : "", ...p.tags].some(s => s.toLowerCase().includes(q));
  const item = p => {
    const disc = taxonomy.disciplines[p.folder] || p.folder;
    const cat = p.kind === "problem" ? `${p.number} · ${disc} · ${statuses[p.status] || "未填状态"}`
      : `${disc} · ${taxonomy.types[p.type] || p.type || "未填类型"}`;
    const tags = [
      p.draft && '<span class="tag draft">草稿</span>',
      !p.published && !p.draft && '<span class="tag new">未发布</span>',
      p.published && p.changed && '<span class="tag changed">有改动</span>',
    ].filter(Boolean).join("");
    return `<button type="button" class="post" data-path="${esc(p.path)}"${p.path === doc.path ? ' aria-current="true"' : ""}>
      <span class="t">${esc(p.title)}</span><span class="d">${esc(p.date)}</span>
      <span class="c"><span>${esc(cat)}</span>${tags}</span></button>`;
  };
  const group = (name, list) => list.length ? `<h3>${name}</h3>${list.map(item).join("")}` : "";
  const shown = posts.filter(match);
  const problems = shown.filter(p => p.kind === "problem").sort((a, b) => b.number - a.number);
  $("#posts").innerHTML = group("博客", shown.filter(p => p.kind === "blog")) + group("杂题", problems) ||
    `<p style="padding: 0 10px; color: var(--muted)">${q ? "没有匹配的文章" : "还没有文章"}</p>`;
}

function confirmLeave() {
  if (!dirty()) return true;
  if (!confirm(`当前${thingName()}有未保存的修改，要放弃这些修改吗？`)) return false;
  clearTimeout(autosaveTimer);   // 说了放弃，就不要在打开下一篇的空当里又自动存下来
  dirtySince = 0;
  return true;
}

// ----- 知识库 -----
let kbList = { available: true, entries: [], missing: [], blocks: [] };
async function loadKb() {
  try { kbList = await api("kb"); } catch (err) { kbList = { available: false, error: err.message, entries: [], missing: [], blocks: [] }; }
  const keep = [$("#kb-discipline").value, $("#kb-kind").value];
  $("#kb-discipline").innerHTML = `<option value="">全部学科</option>` + options(taxonomy.disciplines);
  $("#kb-kind").innerHTML = `<option value="">全部类型</option>` + options(KB_KINDS);
  [$("#kb-discipline").value, $("#kb-kind").value] = keep;
  renderKbList();
}

function renderKbList() {
  const box = $("#kb-list");
  if (!kbList.available) {
    box.innerHTML = `<p class="empty">找不到知识库仓库${kbList.dir ? `（${esc(kbList.dir)}）` : ""}：把 Knowledge 放在 Blog 旁边，或者设置环境变量 KB_DIR。${kbList.error ? esc(kbList.error) : ""}</p>`;
    return;
  }
  const q = $("#filter").value.trim().toLowerCase();
  const d = $("#kb-discipline").value, k = $("#kb-kind").value;
  const hit = s => String(s || "").toLowerCase().includes(q);
  const shown = kbList.entries.filter(e => (!q || [e.title, e.en, e.id, ...e.aliases, ...e.tags].some(hit)) && (!d || e.discipline === d) && (!k || e.kind === k));
  const todo = kbList.missing.filter(m => !q || hit(m.name));
  const todoHtml = todo.length ? `<h3>待补：文章引用了、还没有条目（${todo.length}）</h3>` + todo.map(m => {
    const from = m.from.map(f => f.title).join("、");
    return m.status === "ambiguous"
      ? `<button type="button" class="post" data-open="${esc(m.from[0].path)}" data-line="${m.from[0].line}"><span class="t">${esc(m.name)}</span><span class="d">有歧义</span><span class="c"><span>对应多个条目，去改成 [[id]] · ${esc(from)}</span></span></button>`
      : `<button type="button" class="post" data-new-entry="${esc(m.name)}"><span class="t">${esc(m.name)}</span><span class="d">新建 ›</span><span class="c"><span>${esc(from)}</span></span></button>`;
  }).join("") : "";
  const item = e => {
    const refs = e.posts || e.entries
      ? [e.posts && `被 ${e.posts} 篇文章引用`, e.entries && `${e.entries} 个条目链到`].filter(Boolean).join("、") : "没有被引用";
    const tags = [
      e.public && '<span class="tag pub">已公开</span>',
      !e.posts && !e.entries && '<span class="tag draft">未引用</span>',
      e.changed && '<span class="tag changed">有改动</span>',
    ].filter(Boolean).join("");
    return `<button type="button" class="post" data-entry="${esc(e.path)}"${e.path === doc.path ? ' aria-current="true"' : ""}>
      <span class="t">${esc(e.title)}</span><span class="d">${esc(KB_KINDS[e.kind] || e.kind)}</span>
      <span class="c"><span>${esc(taxonomy.disciplines[e.discipline] || e.discipline)} · ${esc(e.id)} · ${refs}</span>${tags}</span></button>`;
  };
  // 文章里写了名称的定义、引理、定理：点了打开原文那一行。引理归在「定理」里
  const kindOf = b => b.type === "definition" ? "definition" : "theorem";
  const blocks = kbList.blocks.filter(b => (!q || [b.name, b.title, b.id].some(hit)) && (!d || b.discipline === d) && (!k || kindOf(b) === k));
  const same = new Map();
  for (const b of kbList.blocks) same.set(b.name, (same.get(b.name) || 0) + 1);
  const blocksHtml = blocks.length ? `<h3 title="已发布文章里的，可以直接写 [[名称]] 引用；新建同名条目后以条目为准">文章中的定义、定理（${blocks.length}）</h3>` + blocks.map(b =>
    `<button type="button" class="post" data-open="${esc(b.path)}" data-line="${b.line}"><span class="t">${esc(b.name)}</span><span class="d">${esc(b.label)}</span>
      <span class="c"><span>${esc(b.title)}</span>${same.get(b.name) > 1 ? '<span class="tag changed">重名</span>' : ""}</span></button>`).join("") : "";
  box.innerHTML = todoHtml + (shown.length ? `<h3>条目（${shown.length}）</h3>${shown.map(item).join("")}`
    : `<p class="empty">${q || d || k ? "没有匹配的条目" : "还没有条目"}</p>`) + blocksHtml;
}

// ----- 日记：按月列出，点了打开那一天 -----
let days = [];
async function loadDiary() {
  try { days = (await api("diary")).entries; }
  catch (err) { days = []; $("#diary-list").innerHTML = `<p class="empty">读不到日记：${esc(err.message)}</p>`; return; }
  renderDiary();
}
function renderDiary() {
  const q = $("#filter").value.trim().toLowerCase();
  let month = "", html = "";
  for (const d of days.filter(d => !q || `${d.date} ${d.title} ${d.lead}`.toLowerCase().includes(q))) {
    const m = d.title.replace(/ \d+ 日.*$/, "");
    if (m !== month) html += `<h3>${esc(month = m)}</h3>`;
    html += `<button type="button" class="post" data-path="${esc(d.path)}"${d.path === doc.path ? ' aria-current="true"' : ""}>
      <span class="t">${esc(d.title.replace(/^\d+ 年 /, ""))}</span><span class="d">${esc(d.date)}</span>
      <span class="c"><span>${esc(d.lead)}</span></span></button>`;
  }
  $("#diary-list").innerHTML = html || `<p class="empty">${q ? "没有匹配的日记" : "还没有日记"}</p>`;
}
const dayPath = date => `日记/${date}.md`;
// 那天还没写过也能打开，写了字才建文件
async function openDay(path) {
  const d = await api("diary/entry?path=" + encodeURIComponent(path));
  setDoc({ path: d.exists ? d.path : null, day: d.path, rev: d.rev, kind: "diary", folder: "", data: d.data, published: false, tracked: false, initial: "" }, d.body);
  view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
  view.focus();
}

function setTab(tab) {
  drawer.dataset.tab = tab;
  for (const b of drawer.querySelectorAll("[data-tab][role=tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  $("#filter").placeholder = { kb: "筛选名称、别名、英文名、id、标签", diary: "筛选日期、第一句" }[tab] || "筛选标题";
  if (tab !== "diary") localStorage.setItem("admin-drawer-tab", tab);   // 日记不记：下次打开后台不直接亮出来
}

// 没打开：还留在原来那篇，放弃时停掉的自动保存接着来
function openFailed(err) {
  scheduleAutosave();
  updateState(`打开失败：${err.message}`, "error");
}
const openAny = path => path.startsWith("entries/") ? openEntry(path) : path.startsWith("日记/") ? openDay(path) : openPost(path);
async function openEntry(path) {
  const e = await api("kb-entry?path=" + encodeURIComponent(path));
  setDoc({ path: e.path, rev: e.rev, kind: "entry", folder: e.discipline, id: e.id, data: e.data, published: e.public, tracked: true }, e.body);
}
function newEntry(title = "") {
  const last = localStorage.getItem("admin-last-kb-folder");
  const folder = taxonomy.disciplines[last] ? last : Object.keys(taxonomy.disciplines)[0] || "";
  setDoc({ path: null, kind: "entry", folder, id: "", data: { title, kind: "definition" }, published: false, initial: "" }, "");
  F(title ? "en" : "title").focus();
}
// 从文章里的「新建条目」：先保存文章，记住光标位置，条目保存后回来
async function newEntryFrom(name) {
  if (dirty()) { try { await save(); } catch { return; } }
  const back = doc.path ? { path: doc.path, pos: view.state.selection.main.head } : null;
  if (drawer.open) drawer.close();
  newEntry(name);
  doc.returnTo = back;
  updateState(back ? "新条目：保存后回到原来的文章" : "");
}

async function openPost(path) {
  const post = await api("post?path=" + encodeURIComponent(path));
  setDoc({ path: post.path, rev: post.rev, kind: post.kind, folder: post.folder, data: post.data, published: post.published, tracked: post.tracked }, post.body);
}

// 新文章：学科、类型沿用上次保存时选的；新杂题只带「## 题目」，后面的小标题自己写
function newPost(kind) {
  const last = localStorage.getItem("admin-last-folder");
  const lastType = localStorage.getItem("admin-last-type");
  const folder = taxonomy.disciplines[last] ? last : Object.keys(taxonomy.disciplines)[0] || "";
  const data = { date: today() };
  if (kind === "blog") data.type = taxonomy.types[lastType] ? lastType : Object.keys(taxonomy.types)[0] || "";
  if (kind === "problem") data.status = "unsolved";
  const initial = kind === "problem" ? PROBLEM_TEMPLATE : "";
  setDoc({ path: null, kind, folder, data, published: false, initial }, initial);
  if (kind === "problem") {   // 杂题不用起标题，光标直接放到「题目」下面
    view.dispatch({ selection: { anchor: initial.indexOf("\n") + 1 } });
    view.focus();
  } else F("title").focus();
}

$("#btn-list").addEventListener("click", () => openDrawer());
function openDrawer(tab) {
  if (drawer.open) return drawer.close();
  setTab(tab || ({ entry: "kb", diary: "diary" }[doc.kind] || localStorage.getItem("admin-drawer-tab") || "posts"));
  renderList();
  renderKbList();
  drawer.showModal();
  $("#filter").focus();
  if (drawer.dataset.tab === "kb") loadKb();   // 引用关系可能刚变过
  if (drawer.dataset.tab === "diary") loadDiary();
}
drawer.addEventListener("click", async e => {
  if (e.target === drawer) return drawer.close();   // 点到抽屉外的遮罩
  const tab = e.target.closest("[role=tab]");
  if (tab) { setTab(tab.dataset.tab); if (tab.dataset.tab === "kb") loadKb(); if (tab.dataset.tab === "diary") loadDiary(); $("#filter").focus(); return; }
  if (e.target.closest("#btn-kb-sync")) return openSync();
  const p = e.target.closest("[data-path]");
  const n = e.target.closest("[data-new]");
  const en = e.target.closest("[data-entry]");
  const ne = e.target.closest("[data-new-entry]");
  const op = e.target.closest("[data-open]");
  const day = e.target.closest("[data-day]");
  if (!p && !n && !en && !ne && !op && !day) return;
  const date = day && (day.dataset.day === "today" ? today() : $("#diary-date").value);
  if (day && !date) return $("#diary-date").focus();
  if (!confirmLeave()) return;
  drawer.close();
  if (day) await openDay(dayPath(date)).catch(openFailed);
  else if (p) await openAny(p.dataset.path).catch(openFailed);
  else if (en) await openEntry(en.dataset.entry).catch(openFailed);
  else if (ne) newEntry(ne.dataset.newEntry);
  else if (op) { await openAny(op.dataset.open).catch(openFailed); if (op.dataset.line) gotoLine(Number(op.dataset.line)); }
  else if (n.dataset.new === "entry") newEntry();
  else newPost(n.dataset.new);
});
$("#filter").addEventListener("input", () => { renderList(); renderKbList(); renderDiary(); });
$("#filter").addEventListener("keydown", e => {
  if (e.key !== "Enter") return;
  const first = $({ kb: "#kb-list [data-entry], #kb-list [data-new-entry]", diary: "#diary-list [data-path]" }[drawer.dataset.tab] || "#posts [data-path]");
  if (first) first.click();
});
$("#kb-discipline").addEventListener("change", renderKbList);
$("#kb-kind").addEventListener("change", renderKbList);
// 新条目：没写 id 时按英文名提示
form.addEventListener("input", e => {
  if (doc.kind === "entry" && e.target.name === "en" && !doc.path) F("kbid").placeholder = idFrom(F("en").value) || "如 gauss-sum，不写就按英文名生成";
});

// ============================================================
// 发布：挑文章 → 构建检查 → 提交 → 推送
//   只提交勾选的文章；没勾的留在本地，写坏了也不影响（检查和提交在 admin-store.mjs 的 tryPublish、publish）
// ============================================================
const dlg = $("#publish");
const dlgBody = $("#publish-body");
const dlgFoot = $("#publish-foot");
const CODE = { "??": "新", A: "新", M: "改", D: "删", R: "移", AM: "新", MM: "改" };
let picks = null;   // 这次发布挑的：{ paths, message, kbMessage, edited }；看过提示、出错以后退回来还在

async function openPublish() {
  // 总是先保存一次：自动保存不做「保存时自动规范」，发布前补上
  try { await save(); } catch { return; }
  dlgBody.innerHTML = `<p class="muted">正在检查改动…</p>`;
  dlgFoot.innerHTML = "";
  if (!dlg.open) dlg.showModal();
  let s;
  try { s = await api("status"); } catch (err) { return showPublishError(err.message); }

  if (!s.selectable) return showPublishError("后台刚更新过，请先关掉这个窗口，点顶栏的「刷新」，再发布。");
  if (s.branch !== s.expectedBranch) return showPublishError(`当前在分支「${s.branch}」，发布只能在 ${s.expectedBranch} 上进行。`);
  const k = s.kb || { changed: [], ahead: [] };
  const kbDirty = k.changed.length || k.ahead.length;
  const of = kind => s.publish.filter(c => c.kind === kind);
  const articles = of("article"), settings = of("setting");
  const more = settings.length || s.ahead.length || kbDirty || (!articles.length && of("snapshot").length);   // 一篇不勾也有东西要发布
  if (!articles.length && !more) {
    dlgBody.innerHTML = `<p>没有需要发布的改动：网站上已经是最新的。</p>`;
    dlgFoot.innerHTML = `<button type="button" class="btn" data-close>关闭</button>`;
    return;
  }

  const chosen = new Set(picks ? picks.paths : [doc.path]);   // 默认只勾正在写的这一篇
  const noteOf = c => {
    const live = c.gone || posts.find(p => p.path === c.path)?.published;
    return c.gone ? "从网站上删除" : !c.draft ? "" : live ? "改成了草稿，会从网站上撤下" : "草稿：网站上不显示，但源文件会公开";
  };
  const row = c => `<label class="pick"><input type="checkbox" value="${esc(c.path)}"${chosen.has(c.path) ? " checked" : ""}>` +
    `<span class="code">${c.gone ? "删" : CODE[c.code] || esc(c.code)}</span><span class="t" title="${esc(c.path)}">${c.name ? `${esc(c.name)}　` : ""}${esc(c.title)}` +
    `${noteOf(c) ? `<small>${noteOf(c)}</small>` : ""}</span></label>`;
  const names = { "content/_taxonomy.json": "学科和类型", "content/_writing.json": "写作偏好" };

  dlgBody.innerHTML =
    (articles.length ? `<div class="pick-head"><span>${kbDirty ? "<b>网站</b>（公开）：" : ""}勾选要上线的文章</span>` +
      (articles.length > 1 ? `<button type="button" class="btn ghost small" data-pick-all></button>` : "") + `</div>
      <div class="picks">${articles.map(row).join("")}</div>
      <p class="muted">没勾的留在本地。用到的图片会自动带上。</p>` : "") +
    (settings.length ? `<p class="muted">一起提交的设置：${settings.map(c => esc(names[c.path] || c.path)).join("、")}</p>` : "") +
    `<label class="msg">提交说明<input id="publish-msg"></label>` +
    (kbDirty ? kbGroup(k) : "") +
    (s.ahead.length ? `<p class="muted">另外有 ${s.ahead.length} 个本地提交还没推送，会一起推送：${s.ahead.map(esc).join("；")}</p>` : "") +
    (s.other.length ? `<details class="muted"><summary>还有 ${s.other.length} 个别的文件改过，不会发布</summary>${fileList(s.other)}</details>` : "") +
    `<p class="muted">发布前会先完整构建一遍，有错误就停下。</p>`;
  dlgFoot.innerHTML = `<button type="button" class="btn" data-close>取消</button><button type="button" class="btn primary" data-run>发布</button>`;

  // 提交说明跟着勾选变，自己改过就不动了
  const msg = $("#publish-msg"), boxes = [...dlgBody.querySelectorAll(".pick input")], all = dlgBody.querySelector("[data-pick-all]");
  const sync = () => {
    const on = articles.filter((_, i) => boxes[i].checked);
    const next = on.length > 1 ? `文章：更新 ${on.length} 篇` : !on.length ? (settings.length ? "更新设置" : "更新知识库快照")
      : on[0].name ? `${on[0].name}${on[0].gone ? "：删除" : on[0].title === on[0].name ? "" : `：${on[0].title}`}` : `${on[0].gone ? "删除文章" : "文章"}：${on[0].title}`;
    if (msg.value === (msg.dataset.auto || "")) msg.value = next;
    msg.dataset.auto = next;
    if (all) all.textContent = on.length === articles.length ? "全不选" : "全选";
    dlgFoot.querySelector("[data-run]").disabled = !on.length && !more;
  };
  dlgBody.querySelector(".picks")?.addEventListener("change", sync);
  all?.addEventListener("click", () => {
    const on = boxes.some(b => !b.checked);
    for (const b of boxes) b.checked = on;
    sync();
  });
  sync();
  if (picks) {
    if (picks.edited) msg.value = picks.message;
    if ($("#publish-kb-msg")) $("#publish-kb-msg").value = picks.kbMessage;
  }
  (boxes[0] || msg).focus();
}

// 知识库那一组：私有仓库，提交并推送只是备份；已公开的条目改了，网站上的快照在构建时一起更新
function kbGroup(k) {
  const entries = k.changed.filter(c => /^entries\/.+\.md$/.test(c.path));
  const titleOf = p => kbList.entries.find(e => e.path === p)?.title;
  const msg = entries.length === 1 ? `知识库：${titleOf(entries[0].path) || entries[0].path.split("/").pop().replace(/\.md$/, "")}`
    : entries.length ? `知识库：更新 ${entries.length} 个条目` : "知识库：更新";
  return `<p><b>知识库</b>（私有仓库，只是备份，不会公开）：</p>` +
    (k.changed.length ? `${fileList(k.changed)}<label class="msg">知识库提交说明<input id="publish-kb-msg" value="${esc(msg)}"></label>` : "") +
    (k.ahead.length ? `<p class="muted">知识库另有 ${k.ahead.length} 个本地提交还没推送，会一起推送。</p>` : "") +
    (k.publicChanged ? `<p class="muted">其中 ${k.publicChanged} 个条目已经公开：网站上的快照会在构建时一起更新。</p>` : "");
}
const fileList = list => `<ul class="files">${list.map(c => `<li><span class="code">${CODE[c.code] || esc(c.code)}</span>${esc(c.path)}</li>`).join("")}</ul>`;

// 同步：只提交、推送知识库（备份），不构建、不动网站
async function openSync() {
  if (drawer.open) drawer.close();
  if (doc.kind === "entry" && dirty()) { try { await save(); } catch { return; } }
  dlgBody.innerHTML = `<p class="muted">正在检查知识库的改动…</p>`;
  dlgFoot.innerHTML = "";
  dlg.showModal();
  let s;
  try { s = await api("status"); } catch (err) { return showPublishError(err.message); }
  const k = s.kb;
  if (!k.available) return showPublishError("找不到知识库仓库。");
  if (!k.changed.length && !k.ahead.length) {
    dlgBody.innerHTML = `<p>知识库没有改动，私有仓库里已经是最新的。</p>`;
    dlgFoot.innerHTML = `<button type="button" class="btn" data-close>关闭</button>`;
    return;
  }
  dlgBody.innerHTML = kbGroup(k) + `<p class="muted">只备份知识库，网站不会变化。要让文章里的条目更新到网站上，用「发布」。</p>`;
  dlgFoot.innerHTML = `<button type="button" class="btn" data-close>取消</button><button type="button" class="btn primary" data-sync>同步</button>`;
}
async function runSync() {
  const message = $("#publish-kb-msg")?.value.trim() || "知识库：更新";
  dlgBody.innerHTML = `<p class="muted">正在提交并推送知识库…</p>`;
  dlgFoot.innerHTML = "";
  try {
    const r = await api("kb-sync", { message });
    dlgBody.innerHTML = `<p class="good">已同步</p><pre>${esc(r.log.join("\n"))}</pre>`;
    dlgFoot.innerHTML = `<button type="button" class="btn primary" data-close>好的</button>`;
    await loadKb();
  } catch (err) { showPublishError(err.message); }
}

// back：退回去重新挑
function showPublishError(text, back) {
  dlgBody.innerHTML = `<p class="bad">发布没有完成</p><pre>${esc(text)}</pre>`;
  dlgFoot.innerHTML = (back ? `<button type="button" class="btn" data-back>返回</button>` : "") + `<button type="button" class="btn" data-close>关闭</button>`;
}

async function runPublish(force) {
  const msg = $("#publish-msg");
  if (!force) picks = {
    paths: [...dlgBody.querySelectorAll(".pick input:checked")].map(b => b.value),
    message: msg.value.trim() || msg.dataset.auto, edited: msg.value !== msg.dataset.auto,
    kbMessage: $("#publish-kb-msg")?.value.trim() || "知识库：更新",
  };
  const sent = picks;   // 等的时候窗口可能被关掉
  dlgBody.innerHTML = `<p class="muted">正在构建检查、提交并推送…</p>`;
  dlgFoot.innerHTML = "";
  let r;
  try { r = await api("publish", { ...sent, force }); } catch (err) { return showPublishError(err.message, true); }
  if (r.ok) {
    const live = sent.paths.includes(doc.path);
    const slug = F("slug").value.trim();   // 杂题这里是编号
    const url = `${$("#slug-prefix").textContent}${slug}/`;
    dlgBody.innerHTML = `<p class="good">已发布</p><pre>${esc(r.log.join("\n"))}</pre>` +
      (live && doc.kind !== "entry" && !readForm().data.draft && slug ? `<p class="muted">上线后可以在这里看到：<a href="${esc(r.site + url)}" target="_blank" rel="noopener">${esc(r.site + url)}</a></p>` : "");
    dlgFoot.innerHTML = `<button type="button" class="btn primary" data-close>好的</button>`;
    picks = null;
    await Promise.all([loadList(), loadKb(), loadXrefTargets()]);
    const now = posts.find(p => p.path === doc.path);
    if (now && now.published !== doc.published) { doc.published = now.published; fillForm(); }
  } else if (r.stage === "warnings") {
    dlgBody.innerHTML = `<p>构建通过了，但有 ${r.warnings.length} 条提示：</p><pre>${esc(r.warnings.join("\n"))}</pre><p class="muted">要不管这些提示继续发布吗？</p>`;
    dlgFoot.innerHTML = `<button type="button" class="btn" data-close>先去修改</button><button type="button" class="btn" data-back>返回</button><button type="button" class="btn primary" data-force>仍然发布</button>`;
  } else {
    showPublishError((r.stage === "build" ? "构建失败（网站上不会有任何变化）：\n" : "") + r.error, true);
  }
}

$("#btn-publish").addEventListener("click", () => openPublish());
dlg.addEventListener("close", () => { picks = null; });

// ============================================================
// 删除：只删本地文件；已发布的文章要再「发布」一次才会从网站上消失
// ============================================================
const delDlg = $("#delete");
let deleteRev = null;   // 发现别处改过、作者看过差别以后，再点删除时用的版本（只对看到的那一版有效）

function openDelete() {
  deleteRev = null;
  delDlg.querySelector("[data-confirm]").textContent = "删除";
  if (doc.kind === "entry") return openDeleteEntry();
  if (doc.kind === "diary") return openDeleteDiary();
  $("#delete-title").textContent = "删除文章";
  const title = F("title").value.trim() || (doc.kind === "problem" && doc.path ? `杂题 ${problemNo(doc.path)}` : "这篇文章");
  const slug = F("slug").value.trim();
  const url = `${$("#slug-prefix").textContent}${slug}/`;
  let text;
  if (!doc.path) {
    text = `<p>「${esc(title)}」还没有保存过，删除就是放弃现在写的内容。</p>`;
  } else if (doc.published) {
    text = `<p>「${esc(title)}」已经发布。</p>
      <p>删除后它不会马上从网站上消失：要再点一次「发布」才会下线，之后网址 <code>${esc(url)}</code> 会打不开。</p>
      <p class="muted">发布之前，都可以用 git 恢复这个文件。</p>`;
  } else if (doc.tracked) {
    text = `<p>「${esc(title)}」已经提交过，但还没有上线。</p>
      <p class="muted">删除会在下次「发布」时一起提交；在那之前可以用 git 恢复。</p>`;
  } else {
    text = `<p>「${esc(title)}」从来没有提交过，<b>删除后无法恢复</b>。</p>`;
  }
  $("#delete-body").innerHTML = text + (doc.path ? `<p class="muted">文件：${esc(doc.path)}</p>` : "");
  delDlg.showModal();
  delDlg.querySelector("[data-close]").focus();   // 默认焦点在「取消」，按回车不会误删
}

function openDeleteEntry() {
  const title = F("title").value.trim() || "这个条目";
  $("#delete-title").textContent = "删除条目";
  $("#delete-body").innerHTML = !doc.path ? `<p>「${esc(title)}」还没有保存过，删除就是放弃现在写的内容。</p>`
    : `<p>删除知识库条目「${esc(title)}」。</p>` +
      (doc.published ? `<p>它已经公开在网站上：文章里还有引用时不能删，先去掉那些引用。</p>` : "") +
      `<p class="muted">提交过（同步或发布过）的条目可以从知识库仓库的 git 恢复。</p><p class="muted">文件：Knowledge/${esc(doc.path)}</p>`;
  delDlg.showModal();
  delDlg.querySelector("[data-close]").focus();
}

function openDeleteDiary() {
  $("#delete-title").textContent = "删除日记";
  $("#delete-body").innerHTML = !doc.path ? "<p>这一天还没有保存过，删除就是放弃现在写的内容。</p>"
    : `<p>删除 ${esc(dayTitle(doc.data.date))}的日记，只有这一天用到的图片也一起删；冲突备份里还在用的会留着。</p>
      <p>日记只有这一份，<b>删除后无法恢复</b>。</p><p class="muted">文件：${esc(doc.path)}</p>`;
  delDlg.showModal();
  delDlg.querySelector("[data-close]").focus();
}

// 打开以后文件在别处改过：没有删，列出差别，看过了还可以删
function showDeleteConflict(out) {
  deleteRev = out.rev;
  const theirs = out.theirs.replace(/^---\n[\s\S]*?\n---\n+/, "").trimEnd(), mine = body().trimEnd();
  $("#delete-body").innerHTML = `<p>没有删除：这个文件在你打开以后被别处改过。</p>` + (theirs === mine
    ? "<p>正文和你这边一样，改的是标题、标签这些信息。</p>"
    : `<p><span class="bad">− 只在别处的版本里</span>，<span class="good">+ 只在你这边</span>。</p>${diffHtml(theirs, mine)}`) +
    `<p class="muted">仍然删除，别处改的内容也会一起删掉。</p>`;
  delDlg.querySelector("[data-confirm]").textContent = "仍然删除";
  delDlg.querySelector("[data-close]").focus();
}

async function confirmDelete() {
  const btn = delDlg.querySelector("[data-confirm]");
  btn.disabled = true;
  try {
    await idle();   // 等自动保存存完：版本变了，不等会当成别处改过
    clearTimeout(autosaveTimer);   // 免得刚删掉又被自动保存写回来
    if (doc.path) {
      const out = await api({ entry: "kb-delete", diary: "diary/delete" }[doc.kind] || "delete", { path: doc.path, rev: deleteRev ?? doc.rev });
      if (out.conflict) return showDeleteConflict(out);
    }
    delDlg.close();
    saved = snapshot();          // 已经删了，不再提示「有未保存的修改」
    if (doc.kind === "entry") {
      await Promise.all([loadKb(), loadXrefTargets()]);
      newEntry();
      openDrawer("kb");
      return;
    }
    if (doc.kind === "diary") {
      await openDay(dayPath(today()));
      openDrawer("diary");
      return;
    }
    await Promise.all([loadList(), loadXrefTargets()]);
    newPost(doc.kind);
    openDrawer();
  } catch (err) {
    $("#delete-body").insertAdjacentHTML("beforeend", `<p class="bad">删除失败：${esc(err.message)}</p>`);
  } finally {
    btn.disabled = false;
  }
}

$("#btn-delete").addEventListener("click", openDelete);
delDlg.addEventListener("click", e => {
  if (e.target.closest("[data-close]")) delDlg.close();
  else if (e.target.closest("[data-confirm]")) confirmDelete();
});
dlg.addEventListener("click", e => {
  if (e.target.closest("[data-close]")) dlg.close();
  else if (e.target.closest("[data-back]")) openPublish();
  else if (e.target.closest("[data-run]")) runPublish(false);
  else if (e.target.closest("[data-force]")) runPublish(true);
  else if (e.target.closest("[data-sync]")) runSync();
});

// ============================================================
// 导出 PDF、Markdown：在服务器上做（scripts/admin-pdf.mjs、admin-md.mjs），做好后直接下载
//   没有作图动画、没有引用的文章不显示对应的选项；原文没有选项
// ============================================================
const exportDlg = $("#export");
let exportUrl = "";   // 上一次导出的文件（blob），留着给「已导出」的链接用
const EXPORT_HINT = {
  pdf: "A4 白底，带页码。",
  md: "给 Typora、Obsidian 等软件看：定理块、引用换成普通写法，插图转成图片；有图时是一个 zip。",
  raw: "和网站仓库里的文件一样，带文件头，适合备份。",
};
function syncExport() {
  const text = body(), format = $("#export-form").elements.format.value;
  $("#export-steps").hidden = format === "raw" || !/^```figure[^\n]*\n(?:(?!```)[^\n]*\n)*?step\s/m.test(text);
  $("#export-refs").hidden = format === "raw" || !/\[\[[^#\]]/.test(text);
  $("#export-hint").textContent = `${EXPORT_HINT[format]}导出的是编辑器里现在的内容，没保存的也算。`;
}
$("#btn-export").addEventListener("click", () => {
  syncExport();
  if (!$("#export-run").disabled) $("#export-body").innerHTML = "";
  exportDlg.showModal();
});
$("#export-form").addEventListener("change", syncExport);
$("#export-form").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = $("#export-run"), out = $("#export-body"), opts = new FormData(e.target);
  const { kind, folder, data } = readForm();
  btn.disabled = true;
  out.innerHTML = `<p class="muted">正在生成，一般几秒钟……</p>`;
  try {
    const r = await api("export", { format: opts.get("format"), path: doc.path, kind, folder, data, body: body(), options: { steps: !!opts.get("steps"), appendix: !!opts.get("appendix") } });
    // 先取回来再存：直接点下载链接，zip 会被迅雷接走。大小对不上就是没取全，不能当成功
    const res = await fetch(r.url);
    if (!res.ok) throw new Error(await res.text());
    const file = await res.blob();
    if (file.size !== r.size) throw new Error("文件没有取全，可能被下载工具（比如迅雷）截走了，请重试");
    URL.revokeObjectURL(exportUrl);
    exportUrl = URL.createObjectURL(file);
    out.innerHTML = `<p class="good">已导出 <a href="${exportUrl}" download="${esc(r.name)}">${esc(r.name)}</a>（${kb(r.size)}），在浏览器的下载文件夹里。</p>` +
      r.notes.map(n => `<p class="muted">${esc(n)}</p>`).join("");
    out.querySelector("a").click();
  } catch (err) {
    out.innerHTML = `<p class="bad">${esc(err.message)}</p>`;
  } finally {
    btn.disabled = false;
  }
});
exportDlg.addEventListener("click", e => { if (e.target.closest("[data-close]")) exportDlg.close(); });

// ============================================================
// 清理无用图片：没有被任何文章引用的图片（正在编辑、还没保存的内容也算引用）
// ============================================================
const cleanDlg = $("#cleanup");
const cleanBody = $("#cleanup-body");
const cleanFoot = $("#cleanup-foot");
const kb = n => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
const ymd = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
let unused = [];

async function openCleanup() {
  if (drawer.open) drawer.close();
  cleanBody.innerHTML = `<p class="muted">正在查找没有被用到的图片…</p>`;
  cleanFoot.innerHTML = "";
  cleanDlg.showModal();
  try {
    unused = (await api("images/unused", { texts: [body()] })).images;
  } catch (err) {
    cleanBody.innerHTML = `<p class="bad">查找失败</p><pre>${esc(err.message)}</pre>`;
    cleanFoot.innerHTML = `<button type="button" class="btn" data-close>关闭</button>`;
    return;
  }
  if (!unused.length) {
    cleanBody.innerHTML = `<p>没有无用的图片：src/assets/img/ 里的每张图都有文章、知识库条目或冲突备份在用。</p>`;
    cleanFoot.innerHTML = `<button type="button" class="btn primary" data-close>好的</button>`;
    return;
  }
  const total = unused.reduce((s, i) => s + i.bytes, 0);
  cleanBody.innerHTML = `<p>找到 ${unused.length} 张没有被任何文章用到的图片，共 ${kb(total)}。</p>
    <label class="select-all"><input type="checkbox" id="clean-all" checked>全选</label>
    <ul class="imgs">${unused.map((img, i) => `<li><label>
      <input type="checkbox" data-i="${i}" checked>
      <img src="${esc(encodeURI(img.url))}" alt="" loading="lazy">
      <span class="name" title="${esc(img.path)}">${esc(img.path.split("/").pop())}
        <span class="info">${kb(img.bytes)} · ${ymd(img.mtime)} · ${img.tracked ? "发布前可以用 git 恢复" : '<span class="bad">没提交过，删除后无法恢复</span>'}</span></span>
    </label></li>`).join("")}</ul>
    <p class="muted">正在编辑、还没保存的内容里用到的图片不会出现在这里。删除会在下次「发布」时一起提交。</p>`;
  cleanFoot.innerHTML = `<button type="button" class="btn" data-close>取消</button><button type="button" class="btn primary danger-fill" data-clean></button>`;
  syncCleanup();
  cleanFoot.querySelector("[data-close]").focus();
}

function syncCleanup() {
  const boxes = [...cleanBody.querySelectorAll("[data-i]")];
  const n = boxes.filter(b => b.checked).length;
  const all = $("#clean-all");
  if (all) { all.checked = n === boxes.length; all.indeterminate = n > 0 && n < boxes.length; }
  const btn = cleanFoot.querySelector("[data-clean]");
  if (btn) { btn.textContent = n ? `删除选中的 ${n} 张` : "删除"; btn.disabled = !n; }
}

async function runCleanup() {
  const paths = [...cleanBody.querySelectorAll("[data-i]:checked")].map(b => unused[Number(b.dataset.i)].path);
  if (!paths.length) return;
  cleanFoot.querySelectorAll("button").forEach(b => { b.disabled = true; });
  try {
    const out = await api("images/delete", { paths, texts: [body()] });
    cleanBody.innerHTML = `<p class="good">已删除 ${out.deleted} 张图片。</p><p class="muted">下次「发布」时会一起提交。</p>`;
    cleanFoot.innerHTML = `<button type="button" class="btn primary" data-close>好的</button>`;
  } catch (err) {
    cleanBody.insertAdjacentHTML("beforeend", `<p class="bad">删除失败：${esc(err.message)}</p>`);
    cleanFoot.querySelectorAll("button").forEach(b => { b.disabled = false; });
    syncCleanup();
  }
}

$("#btn-cleanup").addEventListener("click", openCleanup);
cleanDlg.addEventListener("change", e => {
  if (e.target.id === "clean-all") cleanBody.querySelectorAll("[data-i]").forEach(b => { b.checked = e.target.checked; });
  syncCleanup();
});
cleanDlg.addEventListener("click", e => {
  if (e.target.closest("[data-close]")) cleanDlg.close();
  else if (e.target.closest("[data-clean]")) runCleanup();
});

// ============================================================
// 快捷键、离开提醒、启动
// ============================================================
window.addEventListener("keydown", e => {
  // F5、Ctrl R：整个后台刷新（服务器也重新启动），不只是重新载入页面
  if (e.key === "F5" || ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "r")) {
    e.preventDefault();
    refreshAdmin();
    return;
  }
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (writingDialog.open || taxonomyDialog.open) {
    if (k === "s" || k === "o") e.preventDefault();
    if (k === "s" && writingDialog.open) writingForm.requestSubmit();
    return;
  }
  if (compare.on()) {   // 编辑器看不见，不保存、不换文章
    if (/^[soe]$/.test(k)) e.preventDefault();
    if (k === "e") setCompare(false);
    return;
  }
  if (k === "s") { e.preventDefault(); save().catch(() => {}); }
  else if (k === "o") { e.preventDefault(); openDrawer(); }
  else if (k === "e") { e.preventDefault(); if (!document.querySelector("dialog[open]")) setBrowse(!browsing()); }
});
window.addEventListener("beforeunload", e => {
  if (dirty() && !refreshing) { e.preventDefault(); e.returnValue = ""; }
});

// ----- 刷新：保存 → 服务器重新启动（重新读代码、完整构建）→ 页面重新载入，回到同一篇、同一个位置 -----
const REFRESH_KEY = "admin-refresh";
let refreshing = false;
async function refreshAdmin() {
  if (refreshing || saving || $("#publish").open) return;
  if (dirty()) {
    if (doc.path || doc.kind === "diary") {
      await save({ auto: true }).catch(() => {});
      if (dirty()) { updateState("没能保存，这次没有刷新", "error"); return; }
    } else if (!confirm("这篇新文章还没保存，刷新后内容会丢失。仍然刷新吗？")) return;
  }
  refreshing = true;
  updateState("正在刷新后台……");
  sessionStorage.setItem(REFRESH_KEY, JSON.stringify({
    path: doc.path, head: view.state.selection.main.head, top: view.scrollDOM.scrollTop,
  }));
  let boot = "";
  try { boot = (await api("ping")).boot || ""; } catch { /* 连不上就直接重新载入 */ }
  try { await api("restart", {}); } catch { /* 旧版服务器没有这个接口：只重新载入页面 */ }
  // 等新的服务器起来（要完整构建一次，一般两三秒），最多等 60 秒
  for (let i = 0; boot && i < 120; i++) {
    await new Promise(r => setTimeout(r, 500));
    try {
      const p = await (await fetch(BASE + "api/ping", { cache: "no-store" })).json();
      if (p.boot && p.boot !== boot) break;
    } catch { /* 还在重启 */ }
  }
  location.reload();
}
$("#btn-refresh").addEventListener("click", refreshAdmin);
function restoreAfterRefresh() {
  const stash = JSON.parse(sessionStorage.getItem(REFRESH_KEY) || "null");
  sessionStorage.removeItem(REFRESH_KEY);
  if (!stash || !stash.path || stash.path !== doc.path) return;
  view.dispatch({ selection: { anchor: Math.min(stash.head, view.state.doc.length) } });
  view.focus();
  requestAnimationFrame(() => { view.scrollDOM.scrollTop = stash.top; });
}

// 每 45 秒告诉服务器「页面还开着」（用快捷方式启动时，页面都关掉后服务器会自动退出）
// 连不上时提示一下：写的内容还在编辑器里，重新双击「写作后台」后点保存就行
let serverDown = false;
setInterval(async () => {
  try {
    const res = await fetch(BASE + "api/ping", { cache: "no-store" });
    if (!res.ok) throw new Error(res.status);
    if (serverDown) { serverDown = false; updateState(); }
  } catch {
    serverDown = true;
    updateState("后台服务已停止：重新双击桌面上的「写作后台」，再保存", "error");
  }
}, 45 * 1000);

applyPrefs();
if (sessionStorage.getItem(BROWSE_KEY)) setBrowse(true);
await Promise.all([loadList(), loadSnippets(), loadWriting(), loadXrefTargets()]);
await loadKb();
refreshSnippets();
const start = decodeURIComponent(location.hash.slice(1));
if (start) {
  await openAny(start).catch(() => newPost("blog"));
  restoreAfterRefresh();
  compare.restore();
} else {
  newPost("blog");
  if (!compare.restore()) openDrawer();
}

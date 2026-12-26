/* ============================================================
   双文章：左右各选一篇，都看效果，或者都看源码，用来对比；两边都只能看，不能改（admin.js 里用 initCompare 接上）
     效果：compare/?path=… ，和预览同一套渲染，读硬盘上的文件；样子和网站上一样（补充收起来，见 preview.js 的 browsing）
     源码：只读的编辑器，行号和编辑时一样
   编辑器和原来的预览只是看不见（admin.css 的 .is-comparing），正在写的内容、滚动位置都不动
   选了哪两篇、看什么记在 sessionStorage：刷新后还在
   ============================================================ */
import { EditorView } from "codemirror";
import { EditorState } from "@codemirror/state";

const KEY = "admin-compare";
const $ = s => document.querySelector(s);

// posts()：能选的文章；current()：正在写的那篇的路径；extensions：源码的高亮、换行；prefs()：纸张和明暗
export function initCompare({ base, api, esc, posts, disciplines, current, extensions, prefs }) {
  const state = Object.assign({ on: false, left: "", right: "", view: "page" }, JSON.parse(sessionStorage.getItem(KEY) || "{}"));
  const remember = () => sessionStorage.setItem(KEY, JSON.stringify(state));
  const on = () => document.body.classList.contains("is-comparing");

  const sides = ["left", "right"].map(name => {
    const box = $(`#cmp-${name}`), frame = box.querySelector("iframe");
    const source = new EditorView({ parent: box.querySelector(".cmp-source") });
    // page、text：效果、源码里现在装的是哪一篇；ready：效果页已经能接收消息
    return { name, box, frame, source, select: $(`#pick-${name}`), page: "", text: "", ready: false, line: -1 };
  });
  const post = (side, msg) => side.frame.contentWindow.postMessage(msg, location.origin);

  // 读到第几行：-1 是最顶上（标题那里）
  function lineOf(side) {
    if (!state[side.name]) return -1;
    if (state.view === "page") {
      const w = side.frame.contentWindow;
      return side.ready && w.scrollY > 8 ? w.previewLine() : side.ready ? -1 : side.line;
    }
    if (side.text !== state[side.name]) return side.line;   // 还没读进来
    const v = side.source, s = v.scrollDOM;
    if (s.scrollTop < 8) return -1;
    const y = s.getBoundingClientRect().top - v.documentTop + 8;
    return v.state.doc.lineAt(v.lineBlockAtHeight(y).from).number - 1;
  }
  function goTo(side) {
    if (state.view === "page") { if (side.ready) post(side, { type: "scrollTo", line: side.line }); return; }
    const d = side.source.state.doc;
    if (side.line < 0) { side.source.scrollDOM.scrollTop = 0; return; }
    side.source.dispatch({ effects: EditorView.scrollIntoView(d.line(Math.min(d.lines, Math.floor(side.line + .01) + 1)).from, { y: "start", yMargin: 4 }) });
  }

  // 把选中的那篇放进来；要看的那一种（效果、源码）没装过才去读
  async function show(side) {
    const path = state[side.name];
    side.box.dataset.show = path ? state.view : "none";
    if (!path) return;
    if (state.view === "page") {
      if (side.page === path) return goTo(side);
      side.page = path;
      side.ready = false;
      side.frame.src = `${base}compare/?path=${encodeURIComponent(path)}&t=${Date.now()}`;
      return;
    }
    if (side.text === path) return goTo(side);
    let doc;
    try { doc = (await api("post?path=" + encodeURIComponent(path))).body; }
    catch (err) { doc = `打不开：${err.message}`; }
    if (state[side.name] !== path || !on()) return;   // 等的时候又换了一篇
    side.source.setState(EditorState.create({ doc, extensions: [extensions, EditorState.readOnly.of(true), EditorView.contentAttributes.of({ "aria-label": `${side.name === "left" ? "左" : "右"}边的源码，只读` })] }));
    side.text = path;
    if (state.view === "source") goTo(side);
  }

  function fillSelect(side) {
    const groups = new Map();
    for (const p of posts()) {
      const group = p.kind === "problem" ? "杂题" : disciplines()[p.folder] || p.folder;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(p);
    }
    const problems = groups.get("杂题");
    if (problems) { groups.delete("杂题"); groups.set("杂题", problems.sort((a, b) => a.number - b.number)); }
    const label = p => (p.kind === "problem" ? `${p.number}. ` : "") + p.title + (p.draft ? "（草稿）" : "");
    side.select.innerHTML = `<option value="">选一篇文章</option>` + [...groups].map(([name, list]) =>
      `<optgroup label="${esc(name)}">${list.map(p => `<option value="${esc(p.path)}">${esc(label(p))}</option>`).join("")}</optgroup>`).join("");
    if (!posts().some(p => p.path === state[side.name])) state[side.name] = "";   // 删掉了、改名了
    side.select.value = state[side.name];
  }

  function toggle(want, { keep = false } = {}) {
    if (want === on()) return;
    state.on = want;
    document.body.classList.toggle("is-comparing", want);
    const btn = $("#btn-compare");
    btn.textContent = want ? "编辑" : "对比";
    btn.title = want ? "回到编辑（Ctrl E）" : "左右同时看两篇文章的效果或源码";
    if (want) {
      if (!keep && posts().some(p => p.path === current())) state.left = current();   // 左边默认是正在写的这篇
      for (const side of sides) {
        Object.assign(side, { page: "", text: "", ready: false, line: -1 });   // 文件可能改过，重新读
        fillSelect(side);
        show(side);
      }
      syncView();
      if (!state.right) sides[1].select.focus();
    }
    remember();
  }
  const syncView = () => { for (const b of document.querySelectorAll("#seg-compare button")) b.setAttribute("aria-pressed", String(b.dataset.v === state.view)); };

  $("#seg-compare").addEventListener("click", e => {
    const v = e.target.closest("button")?.dataset.v;
    if (!v || v === state.view) return;
    for (const side of sides) side.line = lineOf(side);   // 换过去还停在同一行
    state.view = v;
    syncView();
    remember();
    sides.forEach(show);
  });
  for (const side of sides) {
    side.select.addEventListener("change", () => {
      state[side.name] = side.select.value;
      side.line = -1;
      remember();
      show(side);
    });
  }

  return {
    on, toggle,
    restore: () => { if (state.on) toggle(true, { keep: true }); return on(); },   // 刷新以后接着看
    // 两边的预览页发来的消息；是它们发的就返回 true
    message(e) {
      const side = sides.find(s => e.source === s.frame.contentWindow);
      if (!side) return false;
      if (e.data.type === "preview:ready") {
        side.ready = true;
        post(side, { type: "prefs", prefs: prefs() });
        if (side.line >= 0) goTo(side);
      }
      return e.data.type !== "preview:key";   // 快捷键交给后台
    },
    sendPrefs() { for (const side of sides) if (side.ready) post(side, { type: "prefs", prefs: prefs() }); },
  };
}

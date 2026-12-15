// ============================================================
// 画板的界面（board.html）。怎么把鼠标动作变成代码在 board-core.js，画图用网站的 figure.mjs
//   代码编辑器里的文字就是唯一的「文件」：工具、拖动、改样式都是改这份文字，撤销重做也用编辑器的
//   正在点的这一笔（picks + pend）不写进去，点完了一次写入；Esc 取消
// ============================================================
import { EditorView, keymap, lineNumbers, Decoration } from "@codemirror/view";
import { EditorState, StateField, StateEffect } from "@codemirror/state";
import { history, historyKeymap, defaultKeymap, undo, redo, undoDepth, redoDepth, isolateHistory } from "@codemirror/commands";
import katex from "katex";
import { renderFigure, evaluate, bounds, BUILTINS } from "../scripts/figure.mjs";
import { isGraph, isFormula } from "../scripts/figure-curves.mjs";
import { NAMES } from "./figure-tools.js";
import {
  boardSource, readScene, snap, hit, nearest, isLine, round, TOOLS, namer, crossLines, dragger, removeLine,
  readStyle, writeStyle, readText, writeText, setView, hasView, isRound, distTo, onBody, specialLines, endless, follow,
} from "./board-core.js";
import { addFormula, formulaRows, formulaTex, setNumber, setRange } from "./board-formula.js";

const BASE = window.ADMIN_BASE || "/";
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const embedded = window.parent !== window;
async function api(name, body) {
  const res = await fetch(BASE + "api/" + name, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json", "X-Admin": "1" }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status} ${res.statusText}`);
  return data;
}

// ---------- 状态 ----------
const START = { x: 0, y: 0, u: 1 / 90 };                // 画布中心、一个像素是多少单位
const cam = { ...START };
let tool = "select", picks = [], pend = [];              // pend：这一笔顺手新画的点
let selected = -1, selItem = null;                       // 选中的是第几行、哪个名字（一行循环会画出好几个）
let live = null;                                         // 拖动中：临时的代码（各行），松手才写进编辑器
let mouse = null, scene = null;
let drag = null, panning = null, down = null;
const opt = { radius: "", angle: "60" };
const pen = { color: "", weight: "", dash: "" };         // 接下来画的线用什么样式
let grid = true, magnet = true;
let savedName = "";
let editing = null;                                      // 正在改文章里的图：{ code, aside }，aside 是画板上原来那张，改完还原

// ---------- 代码编辑器 ----------
const markLine = StateEffect.define();
const selLine = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) if (e.is(markLine)) {
      deco = e.value >= 0 && e.value < tr.state.doc.lines
        ? Decoration.set([Decoration.line({ class: "b-selline" }).range(tr.state.doc.line(e.value + 1).from)]) : Decoration.none;
    }
    return deco;
  },
  provide: f => EditorView.decorations.from(f),
});
const editor = new EditorView({
  parent: $("#code"),
  state: EditorState.create({
    extensions: [
      lineNumbers(), history(), keymap.of([...defaultKeymap, ...historyKeymap]), EditorView.lineWrapping, selLine,
      EditorView.contentAttributes.of({ spellcheck: "false", "aria-label": "插图代码" }),
      EditorView.updateListener.of(u => { if (u.docChanged) codeChanged(); }),
    ],
  }),
});
const code = () => editor.state.doc.toString();
const lines = () => { const l = code().split("\n"); while (l.length && !l.at(-1).trim()) l.pop(); return l; };
// 写回代码：只替换真正变了的那一段，每次单独算一步撤销
function commit(next) {
  const a = code(), b = next.join("\n");
  if (a === b) return;
  let i = 0, j = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  editor.dispatch({ changes: { from: i, to: a.length - j, insert: b.slice(i, b.length - j) }, annotations: isolateHistory.of("full") });
}
// 拖动中把第 i 行换成 text；零点、交点跟着走
function setLive(i, text) {
  const now = live || lines();
  live = follow(now, readScene(now), cam.u).map((s, n) => n === i ? text : s);
}
function remember() {
  if (editing) return;
  try { localStorage.setItem("board-last", JSON.stringify({ code: code(), name: $("#name").value, savedName })); } catch { /* 存不了也不影响画 */ }
}
function codeChanged() {
  picks = []; pend = [];
  scene = readScene(lines());
  remember();
  render();
  renderFormulas();
  // 选中的那一行可能没了；编辑器正在更新，不能马上再改它
  queueMicrotask(() => { if (selected >= lines().length) select(-1); else syncStyle(); });
}

// ---------- 画面 ----------
const stage = $("#stage"), figBox = $("#fig"), paper = $("#paper");
let W = 800, H = 600;
const range = () => [cam.x - W / 2 * cam.u, cam.x + W / 2 * cam.u, cam.y - H / 2 * cam.u, cam.y + H / 2 * cam.u];
const toWorld = e => { const r = stage.getBoundingClientRect(); return { x: cam.x + (e.clientX - r.left - W / 2) * cam.u, y: cam.y - (e.clientY - r.top - H / 2) * cam.u }; };
const toScreen = p => ({ x: (p.x - cam.x) / cam.u + W / 2, y: (cam.y - p.y) / cam.u + H / 2 });
// 网格间距：1、2、5 × 10ⁿ，屏幕上至少 45 像素
function gridStep() {
  const raw = cam.u * 45, p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map(k => k * p).find(s => s >= raw * 0.999);
}
const gridSnap = () => magnet && grid ? gridStep() : 0;
// 第一个镜头的 view（没写是 null）
const fixedView = all => hasView(all) ? evaluate(all.slice(0, all.findIndex(s => /^\s*view\b/.test(s)) + 1).join("\n")).opts.view : null;

let queued = false;
function render() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; draw(); });
}
function draw() {
  const base = live || lines();
  const solid = [...base, ...pend];
  scene = readScene(solid);
  const g = tool !== "select" && mouse && !panning ? ghost(mouse) : { lines: [] };
  figBox.innerHTML = renderFigure(boardSource([...solid, ...g.lines]).join("\n"), { katex, fixedView: range() }).html;
  figBox.firstElementChild.style.setProperty("--fig-k", (640 / W).toFixed(4));
  const mark = (thing, cls) => { if (thing) for (const el of figBox.querySelectorAll(`[data-o="${thing.item.order}"]`)) el.classList.add(cls); };
  for (const p of picks) mark(scene.things.find(t => t.ref === p.ref) || p.thing, "is-picked");
  mark(g.hot, "is-hot");
  if (tool === "select") {
    mark(selectedThing(), "is-sel");
    if (mouse && !drag && !panning) {
      const h = hit(scene, mouse, cam.u);
      mark(h, "is-hot");
      stage.classList.toggle("is-grab", !!(h && dragger(base, scene, h)));
    }
  }
  drawGrid();
  $("#errors").innerHTML = evaluate(solid.join("\n")).errors.slice(0, 4).map(e => `第 ${e.line} 行：${esc(e.message)}`).join("<br>");
  // 固定了画面：画出边框
  const v = fixedView(base), f = $("#frame");
  f.hidden = !v;
  if (v) {
    const a = toScreen({ x: v[0], y: v[3] }), b = toScreen({ x: v[1], y: v[2] });
    Object.assign(f.style, { left: a.x + "px", top: a.y + "px", width: b.x - a.x + "px", height: b.y - a.y + "px" });
  }
  $("#fix").setAttribute("aria-pressed", String(!!v));
  $("#axes").setAttribute("aria-pressed", String(hasAxes()));
  $("#undo").disabled = !undoDepth(editor.state);
  $("#redo").disabled = !redoDepth(editor.state);
}
function drawGrid() {
  const dpr = devicePixelRatio || 1, c = paper.getContext("2d");
  const pw = Math.round(W * dpr), ph = Math.round(H * dpr);
  if (paper.width !== pw || paper.height !== ph) { paper.width = pw; paper.height = ph; }
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, W, H);
  if (!grid) return;
  const css = getComputedStyle(document.documentElement), rgb = css.getPropertyValue("--grid").trim().split(/\s+/).join(",");
  const [x0, x1, y0, y1] = range(), s = gridStep(), X = x => (x - x0) / cam.u, Y = y => (y1 - y) / cam.u;
  const rule = (v, vertical, alpha) => {
    const q = Math.round(vertical ? X(v) : Y(v)) + .5;
    c.strokeStyle = `rgba(${rgb},${alpha})`;
    c.beginPath();
    if (vertical) { c.moveTo(q, 0); c.lineTo(q, H); } else { c.moveTo(0, q); c.lineTo(W, q); }
    c.stroke();
  };
  c.lineWidth = 1;
  for (let i = Math.ceil(x0 / s); i * s <= x1; i++) rule(i * s, true, i ? .2 : .6);
  for (let i = Math.ceil(y0 / s); i * s <= y1; i++) rule(i * s, false, i ? .2 : .6);
  if (hasAxes()) return;   // 图里自己有坐标轴和刻度
  // 坐标数字：隔一格写一个，坐标轴移出画面时贴着边
  c.fillStyle = css.getPropertyValue("--muted");
  c.font = "11px system-ui, sans-serif";
  const label = v => String(+v.toFixed(6)).replace("-", "−");
  const ax = Math.min(W - 30, Math.max(4, X(0) + 4)), ay = Math.min(H - 36, Math.max(12, Y(0) + 13));
  for (let i = Math.ceil(x0 / s); i * s <= x1; i++) if (i && i % 2 === 0) c.fillText(label(i * s), X(i * s) + 3, ay);
  for (let i = Math.ceil(y0 / s); i * s <= y1; i++) if (i && i % 2 === 0) c.fillText(label(i * s), ax, Y(i * s) - 3);
}
new ResizeObserver(() => { W = stage.clientWidth || 800; H = stage.clientHeight || 600; render(); }).observe(stage);

function fit() {
  const all = lines(), { items } = evaluate(boardSource(all).join("\n")), v = fixedView(all);
  if (!v && !items.length) Object.assign(cam, START);
  else {
    const [a, b, c, d] = v || bounds(items);
    cam.x = (a + b) / 2; cam.y = (c + d) / 2;
    cam.u = b - a < 1e-4 ? START.u : Math.max((b - a) / (W * .86), (d - c) / (H * .82));
  }
  render();
}

// ---------- 提示 ----------
let hintTimer = 0;
const toolHint = () => hint(tool === "select" ? "点一下选中；拖动点和文字；拖空白处移动画面，滚轮缩放" : TOOLS[tool].hint);
function hint(text, warn = false) {
  clearTimeout(hintTimer);
  $("#hint").textContent = text;
  $("#hint").classList.toggle("warn", warn);
  if (warn) hintTimer = setTimeout(toolHint, 3000);
}

// ---------- 工具 ----------
const GROUPS = [
  ["", [["select", "选择 / 拖动", "V"]]],
  ["点", [["point", "点", "P"], ["mid", "中点"], ["intersect", "交点"], ["foot", "垂足"]]],
  ["线", [["seg", "线段", "S"], ["line", "直线", "L"], ["ray", "射线"], ["perp", "垂线"], ["parallel", "平行线"], ["bisector", "角平分线"], ["perpbisector", "垂直平分线"]]],
  ["圆和多边形", [["circle", "圆", "C"], ["circle3", "三点圆"], ["arc", "圆弧"], ["polygon", "多边形", "G"]]],
  ["函数", [["tangent", "切线"], ["root", "零点"], ["extremum", "极值点"]]],
  ["变换", [["rotate", "旋转"], ["reflect", "轴对称"]]],
  ["三角形", [["incenter", "内心"], ["circumcenter", "外心"], ["orthocenter", "垂心"], ["centroid", "重心"]]],
  ["标注", [["text", "文字", "T"], ["dim", "尺寸线"]]],
];
const KEYS = Object.fromEntries(GROUPS.flatMap(([, items]) => items.filter(i => i[2]).map(i => [i[2].toLowerCase(), i[0]])));
$("#tools").innerHTML = GROUPS.map(([name, items]) => (name ? `<h2>${name}</h2>` : "") + `<div>${items.map(([id, label, key]) =>
  `<button type="button" data-tool="${id}"${label.length > 4 ? ' class="wide"' : ""} title="${esc((TOOLS[id]?.hint || "选中、拖动、移动画面") + (key ? `（${key}）` : ""))}">${label}</button>`).join("")}</div>`).join("");
$("#tools").addEventListener("click", e => { const b = e.target.closest("[data-tool]"); if (b) setTool(b.dataset.tool); });

function setTool(id) {
  tool = id;
  picks = []; pend = [];
  if (id !== "select") select(-1);
  for (const b of document.querySelectorAll("[data-tool]")) b.setAttribute("aria-pressed", String(b.dataset.tool === id));
  stage.classList.toggle("is-select", id === "select");
  stage.classList.remove("is-grab");
  const o = TOOLS[id]?.opt;
  $("#opts").innerHTML = o === "radius" ? `<h2>圆</h2><div class="b-row"><label>半径 <input type="text" data-opt="radius" placeholder="不写就点圆上一点" value="${esc(opt.radius)}"></label></div>`
    : o === "angle" ? `<h2>旋转</h2><div class="b-row"><label>角度 <input type="number" data-opt="angle" value="${esc(opt.angle)}"></label>度，逆时针</div>` : "";
  toolHint();
  render();
  syncStyle();
}
$("#opts").addEventListener("input", e => { if (e.target.dataset.opt) { opt[e.target.dataset.opt] = e.target.value.trim(); render(); } });
function cancel() {
  const had = picks.length > 0;
  picks = []; pend = [];
  render();
  return had;
}

const argsOf = () => tool === "circle" && opt.radius ? ["pt"] : TOOLS[tool].args;
// 还差哪几种参数
function wants() {
  const left = [...argsOf()];
  for (const p of picks) left.splice(left.indexOf(p.kind), 1);
  return left;
}
// 鼠标在 p：这一下会选到什么。{ kind, ref, thing } 是已有的；{ kind: "pt", s } 是要新画的点；什么都不是时是空
function pickAt(p) {
  const u = cam.u, left = TOOLS[tool].many ? ["pt"] : wants();
  if (left.includes("curve")) {
    const c = nearest(tool === "root" || tool === "extremum" ? scene.curves.filter(o => isGraph(o.v)) : scene.curves, p, 8 * u);
    return c && { kind: "curve", ref: c.ref, thing: c };
  }
  const s = left.includes("pt") ? snap(scene, p, u, gridSnap()) : null;
  if (s?.ref) return { kind: "pt", ref: s.ref, thing: s.thing };
  if (left.includes("line")) {
    const l = nearest(scene.curves.filter(o => isLine(o.v)), p, 8 * u);
    if (l) return { kind: "line", ref: l.ref, thing: l };
  }
  return s && { kind: "pt", s };
}
const prefsFor = s => s.kind === "cross" ? NAMES.cross : tool === "circle" && !picks.length ? ["O", ...NAMES.free] : NAMES.free;
// 参数按工具要求的顺序排好
function ordered(list) {
  if (TOOLS[tool].many) return list.map(p => p.ref);
  const rest = [...list];
  return argsOf().map(k => rest.splice(rest.findIndex(p => p.kind === k), 1)[0].ref);
}
const CURVES = new Set(["seg", "line", "ray", "perp", "parallel", "perpbisector", "bisector", "circle", "circle3", "arc", "polygon", "tangent"]);
function makeLine(list, before) {
  const names = namer(before), args = ordered(list);
  const raw = tool === "circle" && opt.radius ? `${names.name(NAMES.circ)} = circle(${args[0]}, ${opt.radius})`
    : TOOLS[tool].make(args, { ...names, opt, u: cam.u });
  return CURVES.has(tool) ? writeStyle(raw, pen) : raw;
}

// 切线：点一下圆或曲线，切点和切线一起作；点在已有的点上就用那个点。返回要加的几行，不行是 null
function tangentLines(p, all) {
  const s = snap(scene, p, cam.u, gridSnap()), names = namer(all), round1 = scene.curves.filter(o => isRound(o.v) || isFormula(o.v));
  const c = s.ref ? round1.find(o => distTo(o.v, s.at, cam.u) < cam.u * .02) : nearest(round1, p, 9 * cam.u);
  if (!c) return null;
  const out = [];
  let P = s.ref;
  if (!P) {
    P = names.name(NAMES.free);
    out.push(s.kind === "cross" ? s.make(P) : `${P} = ${onBody(c.ref, c.v, p, cam.u, gridSnap())}`);
  }
  const line = `${names.name(NAMES.line)} = tangent(${P}, ${c.ref})`;
  if (evaluate(boardSource([...all, ...out, line]).join("\n")).errors.some(e => e.line > all.length)) return null;
  return [...out, writeStyle(line, pen)];
}
// 还没点下去时的预览：新点是灰的，点完会得到的东西用淡线画出来
function ghost(p) {
  if (tool === "text") return { lines: [] };
  const all = [...lines(), ...pend];
  if (tool === "tangent") {
    const t = tangentLines(p, all);
    return { lines: t ? t.map((s, i) => i === t.length - 1 ? writeStyle(s, { faint: true }) : s + " {gray nolabel}") : [] };
  }
  if (tool === "point" || (tool === "intersect" && !picks.length)) {
    const s = snap(scene, p, cam.u, gridSnap());
    if (s.ref) return { lines: [], hot: s.thing };
    if (tool === "point" || s.kind === "cross") return { lines: [s.make(namer(all).name(prefsFor(s))) + " {gray nolabel}"] };
  }
  const c = pickAt(p);
  if (!c) return { lines: [] };
  const out = [];
  let ref = c.ref;
  if (c.s) { ref = namer(all).name(prefsFor(c.s)); out.push(c.s.make(ref) + " {gray nolabel}"); }
  if (["intersect", "root", "extremum"].includes(tool) || picks.some(x => x.ref === ref)) return { lines: out, hot: c.thing };
  const list = [...picks, { kind: c.kind, ref }];
  if (TOOLS[tool].many ? list.length > 2 : list.length === argsOf().length) {
    const line = writeStyle(makeLine(list, [...all, ...out]), { faint: true });
    if (!evaluate(boardSource([...all, ...out, line]).join("\n")).errors.some(e => e.line > all.length)) out.push(line);
  } else {
    list.slice(1).forEach((b, i) => { if (b.kind === "pt" && list[i].kind === "pt") out.push(`seg(${list[i].ref}, ${b.ref}) {dotted faint}`); });
  }
  return { lines: out, hot: c.thing };
}

function click(p) {
  const all = [...lines(), ...pend];
  scene = readScene(all);
  if (tool === "text") { askText(p); return; }
  if (tool === "tangent") {
    const t = tangentLines(p, all);
    if (t) commit([...all, ...t]); else hint("没点到圆或曲线，或者这里作不出切线", true);
    return;
  }
  if (tool === "point" || (tool === "intersect" && !picks.length)) {
    const s = snap(scene, p, cam.u, gridSnap());
    if (s.ref && tool === "point") { hint("这里已经有点了", true); return; }
    if (tool === "point" || s.kind === "cross") { commit([...all, s.make(namer(all).name(prefsFor(s)))]); return; }
  }
  const c = pickAt(p);
  if (!c) { hint(tool === "root" || tool === "extremum" ? "没点到函数图像" : wants().includes("curve") ? "没点到线或圆" : "没点到直线", true); return; }
  if (TOOLS[tool].many && picks.length > 2 && c.ref === picks[0].ref) { finish(); return; }
  if (c.ref && picks.some(x => x.ref === c.ref)) { hint("已经点过它了", true); return; }
  if (c.s) { c.ref = namer(all).name(prefsFor(c.s)); pend.push(c.s.make(c.ref)); }
  picks.push({ kind: c.kind, ref: c.ref, thing: c.thing });
  if (!TOOLS[tool].many && !wants().length) finish();
  else render();
}
function finish() {
  const all = [...lines(), ...pend];
  if (tool === "intersect") {
    const add = crossLines(scene, picks[0].thing, picks[1].thing, namer(all).name, range(), cam.u);
    if (!add.length) { cancel(); hint("它们没有新的交点", true); return; }
    commit([...all, ...add]);
    return;
  }
  if (tool === "root" || tool === "extremum") {
    const add = specialLines(scene, picks[0].thing, tool, namer(all).name, range(), cam.u);
    if (add.length) commit([...all, ...add]);
    else { cancel(); hint(`画面里没有新的${tool === "root" ? "零点" : "极值点"}`, true); }
    return;
  }
  if (TOOLS[tool].many && picks.length < 3) { hint("多边形至少要三个顶点", true); return; }
  const line = makeLine(picks, all);
  const bad = evaluate(boardSource([...all, line]).join("\n")).errors.find(e => e.line === all.length + 1);
  if (bad) { cancel(); hint("作不出来：" + bad.message, true); return; }
  commit([...all, line]);
}
// 文字：在点的地方出现一个输入框
function askText(p) {
  const box = document.createElement("input"), at = toScreen(p);
  box.className = "b-text";
  box.placeholder = "文字，公式写 $x^2$";
  box.style.left = at.x + "px";
  box.style.top = at.y + "px";
  stage.append(box);
  let done = false;
  const end = ok => {
    if (done) return;
    done = true;
    const s = box.value.trim().replace(/"/g, "");
    box.remove();
    if (ok && s) commit([...lines(), `text((${round(p.x, cam.u)}, ${round(p.y, cam.u)}), "${s}")`]);
  };
  box.onkeydown = e => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === "Enter") end(true);
    if (e.key === "Escape") end(false);
  };
  box.onblur = () => end(true);
  setTimeout(() => box.focus());
}

// ---------- 鼠标 ----------
stage.addEventListener("pointerdown", e => {
  if (e.target.closest(".b-text") || (e.button !== 0 && e.button !== 1)) return;
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  stage.setPointerCapture(e.pointerId);
  const p = toWorld(e);
  down = { x: e.clientX, y: e.clientY, p, moved: false, cam: { ...cam }, button: e.button };
  if (tool === "select" && e.button === 0) {
    const h = hit(scene, p, cam.u);
    select(h ? h.line : -1, h ? h.item.name : null);
    const to = h && dragger(lines(), scene, h);
    if (to) drag = { line: h.line, to };
  }
});
stage.addEventListener("pointermove", e => {
  mouse = toWorld(e);
  $("#pos").textContent = `(${round(mouse.x, cam.u)}, ${round(mouse.y, cam.u)})`.replace(/-/g, "−");
  if (down && !down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) {
    down.moved = true;
    if (!drag) { panning = true; stage.classList.add("is-moving"); }
  }
  if (down?.moved) {
    if (drag) setLive(drag.line, drag.to(mouse, cam.u, gridSnap()));
    else { cam.x = down.cam.x - (e.clientX - down.x) * cam.u; cam.y = down.cam.y + (e.clientY - down.y) * cam.u; }
  }
  render();
});
function up(e) {
  if (!down) return;
  const was = down, moved = live;
  down = null; drag = null; panning = null; live = null;
  stage.classList.remove("is-moving");
  if (moved) commit(moved);
  else if (!was.moved && was.button === 0 && tool !== "select" && e.type === "pointerup") click(was.p);
  render();
}
stage.addEventListener("pointerup", up);
stage.addEventListener("pointercancel", up);
stage.addEventListener("pointerleave", () => { if (!down) { mouse = null; $("#pos").textContent = ""; render(); } });
stage.addEventListener("wheel", e => {
  e.preventDefault();
  const p = toWorld(e), k = Math.exp(Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 30 : 1))) * 0.003);
  const u = Math.min(1e3, Math.max(1e-5, cam.u * k)), f = u / cam.u;
  cam.x = p.x + (cam.x - p.x) * f; cam.y = p.y + (cam.y - p.y) * f; cam.u = u;
  render();
}, { passive: false });

// ---------- 选中、样式 ----------
function selectedThing() {
  if (selected < 0 || !scene) return null;
  const here = scene.things.filter(t => t.line === selected);
  return here.find(t => t.item.name === selItem) || here[0] || null;
}
function select(line, name = null) {
  if (line === selected && name === selItem) return;
  selected = line; selItem = name;
  editor.dispatch({ effects: markLine.of(line), ...(line >= 0 ? { selection: { anchor: editor.state.doc.line(line + 1).from }, scrollIntoView: true } : {}) });
  render();
  syncStyle();
}
const COLOR_NAMES = { "": "默认", red: "红", orange: "橙", yellow: "黄", green: "绿", blue: "蓝", purple: "紫", gray: "灰" };
const KIND_NAMES = { pt: "点", seg: "线段", line: "直线", ray: "射线", circ: "圆", arc: "圆弧", poly: "多边形", curve: "曲线", text: "文字", dim: "尺寸线" };
function syncStyle() {
  for (const el of document.querySelectorAll(".b-f")) el.classList.toggle("is-on", Number(el.dataset.line) === selected);
  const box = $("#style"), t = selectedThing();
  if (!t && !(selected < 0 && CURVES.has(tool))) { box.innerHTML = ""; return; }
  const raw = t ? lines()[selected] : "", st = t ? readStyle(raw) : pen, kind = t?.v.t;
  const seg = (key, items) => `<span class="seg">${items.map(([v, l]) => `<button type="button" data-set="${key}" data-v="${v}" aria-pressed="${st[key] === v}">${l}</button>`).join("")}</span>`;
  const check = (key, on, label) => `<label><input type="checkbox" data-check="${key}"${on ? " checked" : ""}>${label}</label>`;
  const field = (key, label, value, hintText = "") => `<div class="b-row"><label style="flex:1">${label} <input type="text" data-text="${key}" value="${esc(value)}" placeholder="${hintText}"></label></div>`;
  const words = t ? readText(raw) : null;
  box.innerHTML = `<h2>${t ? `选中：${isGraph(t.v) ? "函数图像" : isFormula(t.v) ? "方程曲线" : KIND_NAMES[kind] || ""}${t.item.name ? " " + esc(t.item.name) : ""}` : "接下来画的线"}</h2>
    <div class="b-row">${Object.entries(COLOR_NAMES).map(([c, l]) => `<button type="button" class="b-swatch" data-set="color" data-v="${c}" aria-pressed="${st.color === c}" aria-label="${l}" title="${l}" style="--c:var(--fig-${c || "ink"})"></button>`).join("")}</div>
    ${!["pt", "text"].includes(kind) ? `<div class="b-row">${seg("weight", [["thin", "细"], ["", "中"], ["thick", "粗"]])}${seg("dash", [["", "实线"], ["dashed", "虚线"], ["dotted", "点线"]])}</div>` : ""}
    ${t ? `<div class="b-row">${kind !== "text" ? check("faint", st.faint, "淡色辅助线") : ""}${["circ", "poly"].includes(kind) || t.v.box || st.fill ? check("fill", st.fill, "填色") : ""}${kind === "pt" ? check("name", !st.nolabel, "显示名字") : ""}</div>
      ${kind === "pt" && !st.nolabel ? field("label", "标注", st.label, "不写就是名字") : ""}${words !== null ? field("words", "文字", words) : ""}
      <div class="b-row"><button type="button" class="btn small danger" data-del title="删除（Delete）。用它作出来的东西会一起删掉">删除</button></div>` : ""}`;
}
const rewrite = f => commit(lines().map((s, i) => i === selected ? f(s) : s));
$("#style").addEventListener("click", e => {
  const b = e.target.closest("[data-set]");
  if (b) {
    const patch = { [b.dataset.set]: b.dataset.v };
    if (selected >= 0) rewrite(s => writeStyle(s, patch));
    else { Object.assign(pen, patch); syncStyle(); render(); }
  } else if (e.target.closest("[data-del]")) del();
});
$("#style").addEventListener("change", e => {
  const key = e.target.dataset.check || e.target.dataset.text, on = e.target.checked, v = e.target.value.trim();
  if (key === "faint") rewrite(s => writeStyle(s, { faint: on }));
  if (key === "fill") rewrite(s => writeStyle(s, { fill: on ? `${readStyle(s).color || "gray"}/0.2` : "" }));
  if (key === "name") rewrite(s => writeStyle(s, { nolabel: !on }));
  if (key === "label") rewrite(s => writeStyle(s, { label: v }));
  if (key === "words" && v) rewrite(s => writeText(s, v));
});
$("#style").addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches("input[type=text]")) e.target.blur(); });
function del() {
  if (selected < 0) return;
  const r = removeLine(lines(), selected);
  select(-1);
  commit(r.lines);
  if (r.removed > 1) hint(`一共删掉 ${r.removed} 行：用它作出来的也一起删了。撤销可以恢复`, true);
}

// ---------- 函数列表 ----------
const formulaList = $("#formula-list");
const LINE_COLORS = ["blue", "red", "green", "purple", "orange"];
function renderFormulas() {
  const all = lines(), rows = formulaRows(all), { vars, errors } = evaluate(boardSource(all).join("\n"));
  const isNum = n => !isGraph(vars.get(n)) && !BUILTINS.has(n), bad = new Map(errors.map(e => [e.line - 1, e.message]));
  const focus = document.activeElement?.closest?.(".b-f") && [document.activeElement.closest(".b-f").dataset.line, document.activeElement.dataset.num];
  formulaList.innerHTML = rows.map(r => {
    const del = `<button type="button" class="b-del" data-del aria-label="删除" title="删除">×</button>`;
    if (r.kind === "num") {
      return `<div class="b-f b-num" data-line="${r.line}"><span>${katex.renderToString(formulaTex({ kind: "eq", text: `${r.name} = 0` }, isNum)?.replace(/ = 0$/, " =") || r.name, { throwOnError: false, output: "html" })}<input type="number" data-num="box" step="any" value="${r.value}" aria-label="${r.name} 的值"></span><span></span>${del}
        <div><input type="text" data-end="min" value="${r.min}" aria-label="滑块最小值" title="滑块最小值"><input type="range" data-num="slide" min="${r.min}" max="${r.max}" step="${r.step}" value="${r.value}" aria-label="拖动改 ${r.name}"><input type="text" data-end="max" value="${r.max}" aria-label="滑块最大值" title="滑块最大值"></div></div>`;
    }
    const tex = formulaTex(r, isNum), error = bad.get(r.line);
    return `<div class="b-f" data-line="${r.line}"><button type="button" class="b-eye" data-eye aria-pressed="${!r.hidden}" title="${r.hidden ? "显示" : "隐藏"}" aria-label="显示这条曲线" style="--c:var(--fig-${readStyle(all[r.line]).color || "ink"})"></button>
      <button type="button" class="b-tex${error ? " bad" : ""}" data-edit title="${esc(error || "点一下修改")}">${tex ? katex.renderToString(tex, { throwOnError: false, output: "html" }) : esc(r.text)}</button>${del}</div>`;
  }).join("");
  if (focus?.[1]) formulaList.querySelector(`.b-f[data-line="${focus[0]}"] [data-num="${focus[1]}"]`)?.focus();
}
function formulaError(text) { $("#formula-error").textContent = text || ""; }
$("#formula").oninput = () => formulaError("");
$("#formula-add").onsubmit = e => {
  e.preventDefault();
  const input = $("#formula"), r = addFormula(lines(), input.value);
  if (r.error) { formulaError(r.error); return; }
  const isNew = r.lines.length > lines().length, row = formulaRows(r.lines).find(x => x.line === r.line);
  if (isNew && row?.kind !== "num") {
    const n = formulaRows(lines()).filter(x => x.kind !== "num").length;
    r.lines[r.line] = writeStyle(r.lines[r.line], { ...pen, color: pen.color || LINE_COLORS[n % LINE_COLORS.length] });
  }
  input.value = "";
  formulaError("");
  commit(r.lines);
  if (r.notes.length) hint(r.notes.join("；"), true);
};
const rowLine = e => Number(e.target.closest(".b-f").dataset.line);
formulaList.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  const i = rowLine(e), all = lines();
  if ("del" in b.dataset) { selected = i; selItem = null; del(); }
  else if ("eye" in b.dataset) commit(all.map((s, n) => n === i ? writeStyle(s, { hide: !readStyle(s).hide }) : s));
  else if ("edit" in b.dataset) {
    if (tool !== "select") setTool("select");
    select(i);
    const box = document.createElement("input"), old = formulaRows(all).find(r => r.line === i).text;
    box.type = "text"; box.value = old; box.dataset.edit = ""; box.spellcheck = false;
    box.setAttribute("aria-label", "修改式子");
    b.replaceWith(box);
    box.focus();
    let done = false;
    const end = ok => {
      if (done) return;
      if (!ok || box.value.trim() === old) { done = true; formulaError(""); renderFormulas(); syncStyle(); return; }
      const r = addFormula(lines(), box.value, i);
      if (r.error) { formulaError(r.error); return; }
      done = true;
      formulaError("");
      commit(r.lines);
      select(r.line);
      if (r.notes?.length) hint(r.notes.join("；"), true);
    };
    box.onkeydown = ev => { if (ev.isComposing) return; if (ev.key === "Enter") end(true); if (ev.key === "Escape") { ev.stopPropagation(); end(false); } };
    box.onblur = () => end(true);
  }
});
// 拖滑块时只临时改，松手才写进代码（一步撤销）。一下子拖得远时分几小步走，零点、交点才跟得上
function slideTo(i, v) {
  const raw = lines()[i], r = formulaRows(live || lines()).find(x => x.line === i);
  const n = Math.max(1, Math.min(24, Math.ceil(Math.abs(v - r.value) / (r.max - r.min) * 60)));
  for (let k = 1; k <= n; k++) setLive(i, setNumber(raw, k === n ? v : r.value + (v - r.value) * k / n));
}
formulaList.addEventListener("input", e => {
  if (!e.target.dataset.num || e.target.value === "") return;
  slideTo(rowLine(e), Number(e.target.value));
  for (const el of e.target.closest(".b-f").querySelectorAll("[data-num]")) if (el !== e.target) el.value = e.target.value;
  render();
});
formulaList.addEventListener("change", e => {
  const i = rowLine(e), all = lines(), { num, end } = e.target.dataset, v = Number(e.target.value);
  const moved = live;
  live = null;
  if (num && moved) commit(moved);
  else if (end) {
    const r = formulaRows(all).find(x => x.line === i);
    if (Number.isFinite(v) && e.target.value.trim() && (end === "min" ? v < r.max : v > r.min)) {
      const next = { min: r.min, max: r.max, [end]: v };
      commit(all.map((s, n) => n === i ? setNumber(setRange(s, next), Math.max(next.min, Math.min(next.max, r.value))) : s));
    } else renderFormulas();
  }
  render();
});

// ---------- 顶栏 ----------
$("#undo").onclick = () => undo(editor);
$("#redo").onclick = () => redo(editor);
$("#grid").onclick = e => { grid = !grid; e.currentTarget.setAttribute("aria-pressed", String(grid)); $("#magnet").disabled = !grid; render(); };
$("#magnet").onclick = e => { magnet = !magnet; e.currentTarget.setAttribute("aria-pressed", String(magnet)); };
$("#fit").onclick = fit;
$("#fix").onclick = () => { const all = lines(); commit(setView(all, hasView(all) ? null : range().map(v => round(v, cam.u * 4)))); };
// 坐标轴：写在最前面（有动画步骤时第一步就有），刻度按现在的缩放挑
const axesLine = () => lines().findIndex(s => /^\s*axes\b/.test(s));
function hasAxes() { return axesLine() >= 0; }
$("#axes").onclick = () => {
  const all = lines(), i = axesLine();
  if (i >= 0) { select(-1); commit(all.filter((_, n) => n !== i)); return; }
  const at = hasView(all) ? all.findIndex(s => /^\s*view\b/.test(s)) + 1 : 0;
  select(-1);
  commit([...all.slice(0, at), `axes {ticks=${+(gridStep() * 2).toPrecision(3)}}`, ...all.slice(at)]);
};
// 放进文章、导出用的代码：有画不完的曲线时，把现在看到的范围写上，出来的就是眼前这个样子
const finished = () => { const all = lines(); return endless(all) ? setView(all, range().map(v => round(v, cam.u * 4))) : all; };
$("#name").oninput = remember;
window.addEventListener("keydown", e => {
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (e.key === "F5" || (mod && k === "r")) { e.preventDefault(); return; }   // 画板开着时不刷新，免得丢东西
  if (mod && k === "s") { e.preventDefault(); saveDraft(); return; }
  if (draftDialog.open || e.target.closest?.("input, select, .cm-editor")) return;
  if (mod && k === "z") { e.preventDefault(); (e.shiftKey ? redo : undo)(editor); }
  else if (mod && k === "y") { e.preventDefault(); redo(editor); }
  else if (mod || e.altKey) return;
  else if (e.key === "Escape") { if (!cancel()) { if (tool === "select") select(-1); else setTool("select"); } }
  else if (e.key === "Enter" && TOOLS[tool]?.many) { e.preventDefault(); finish(); }
  else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); del(); }
  else if (k === "f") { e.preventDefault(); $("#formula").focus(); }
  else if (KEYS[k]) setTool(KEYS[k]);
});

// ---------- 草图 ----------
const draftDialog = $("#draft-dialog");
async function saveDraft() {
  const name = $("#name").value.trim();
  if (!lines().length) { hint("还没画东西", true); return; }
  if (!name) { $("#name").focus(); hint("先在上面写个图题，草图用它当名字", true); return; }
  try {
    let r = await api("figures/save", { name, code: code(), overwrite: name === savedName });
    if (r.exists) {
      if (!confirm(`已经有一张叫「${r.name}」的草图，要换掉它吗？`)) return;
      r = await api("figures/save", { name, code: code(), overwrite: true });
    }
    savedName = name;
    remember();
    hint(`已存成草图「${r.name}」`);
    hintTimer = setTimeout(toolHint, 3000);
  } catch (err) { hint("没存上：" + err.message, true); }
}
$("#save").onclick = saveDraft;
async function showDrafts() {
  let figures;
  try { ({ figures } = await api("figures")); } catch (err) { hint("读不出草图：" + err.message, true); return; }
  const list = $("#draft-list");
  list.innerHTML = figures.length ? "" : '<p class="muted">还没有草图。画好以后点「存草图」。</p>';
  for (const f of figures) {
    const el = document.createElement("div");
    el.className = "b-draft";
    el.innerHTML = `<button type="button" class="prose" aria-label="打开「${esc(f.name)}」">${renderFigure(f.code, { katex }).html}</button>` +
      `<div><span title="${esc(f.name)}">${esc(f.name)}</span><button type="button" class="btn ghost small danger">删除</button></div>`;
    const fig = el.querySelector(".fig");
    if (Number(fig?.dataset.w) > Number(fig?.dataset.h) * 1.3) el.classList.add("is-wide");
    fig?.style.setProperty("--fig-k", "4.5");
    const [open, remove] = el.querySelectorAll("button");
    open.onclick = () => { draftDialog.close(); load(f.code, f.name); savedName = f.name; remember(); };
    remove.onclick = async () => {
      if (!remove.dataset.sure) { remove.dataset.sure = "1"; remove.textContent = "确定删除"; return; }
      try { await api("figures/delete", { name: f.name }); } catch (err) { hint(err.message, true); }
      showDrafts();
    };
    list.append(el);
  }
  if (!draftDialog.open) draftDialog.showModal();
}
$("#drafts").onclick = showDrafts;
$("#draft-close").onclick = () => draftDialog.close();
// 换成另一张图：原来那张没存的话，撤销可以找回来
function load(text, name = "") {
  const other = lines().length > 0 && text.trim() !== code().trim();
  setTool("select"); select(-1);
  commit(text.split("\n"));
  $("#name").value = name;
  savedName = "";
  remember();
  fit();
  if (other) hint("换成了这张图；撤销可以回到刚才那张", true);
}

// ---------- 导出 ----------
// 独立的 SVG：图的样式、用到的公式字体都装在里面。公式标签是 HTML（foreignObject），浏览器里能看，
// Word、Illustrator 多半不认，所以插进别的软件用 PNG
async function exportSvg() {
  const box = document.createElement("div");
  box.innerHTML = renderFigure(finished().join("\n"), { katex }).html;
  const st = [...box.querySelectorAll(".fig-stage")].at(-1), svg = st.querySelector("svg"), labels = st.querySelector(".fig-labels");
  const [, , w, h] = svg.getAttribute("viewBox").split(" ").map(Number), pad = 28;
  const href = $("#katex-css").href;
  let kcss = await (await fetch(href)).text();
  const weight = v => ({ normal: "400", bold: "700" })[v] || v;
  const loaded = new Set([...document.fonts].filter(f => f.status === "loaded").map(f => `${f.family.replace(/["']/g, "")}|${weight(f.weight)}|${f.style}`));
  const faces = kcss.match(/@font-face\s*\{[^}]*\}/g) || [];
  kcss = kcss.replace(/@font-face\s*\{[^}]*\}/g, "");
  for (const face of faces) {
    const get = k => new RegExp(`${k}:\\s*"?([^;"}]+)`).exec(face)?.[1].trim();
    if (!loaded.has(`${get("font-family")}|${weight(get("font-weight") || "400")}|${get("font-style") || "normal"}`)) continue;
    const url = /url\(([^)]+)\)/.exec(face)[1].replace(/["']/g, "");
    const bytes = new Uint8Array(await (await fetch(new URL(url, href))).arrayBuffer());
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    kcss += face.replace(/src:[^;}]+/, `src:url(data:font/woff2;base64,${btoa(bin)}) format("woff2")`);
  }
  const fcss = await (await fetch(BASE + "figure.css")).text();
  const css = `${kcss}\n${fcss}\n:root{--ink:#2E2F2C;--muted:#686964;--f-ui:sans-serif;--fig-k:1}
.fig-labels{position:relative!important;inset:auto;width:${w}px;height:${h}px;font-size:17px;color:#2E2F2C}.fig-lb{font-size:16px!important}.fig-tick{font-size:12px!important}`;
  const xml = n => new XMLSerializer().serializeToString(n);
  const text = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}" width="${w + 2 * pad}" height="${h + 2 * pad}"><style><![CDATA[${css}]]></style>` +
    `${[...svg.childNodes].map(xml).join("")}<foreignObject x="0" y="0" width="${w}" height="${h}" style="overflow:visible">${xml(labels)}</foreignObject></svg>`;
  return { text, w: w + 2 * pad, h: h + 2 * pad };
}
async function exportPng() {
  const { text, w, h } = await exportSvg(), k = 3;
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(text);
  await img.decode();
  await new Promise(r => setTimeout(r, 150));   // 里面的字体要一点时间才用上
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error("图太大了")), "image/png"));
}
$("#export").onchange = async e => {
  const kind = e.target.value;
  e.target.value = "";
  if (!lines().length) { hint("还没画东西", true); return; }
  try {
    const blob = kind === "png" ? await exportPng() : new Blob([(await exportSvg()).text], { type: "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${$("#name").value.trim().replace(/[\\/:*?"<>|]/g, " ") || "插图"}.${kind}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (err) { hint("导出失败：" + err.message, true); }
};

// ---------- 和后台来往 ----------
const post = data => window.parent.postMessage(data, location.origin);
$("#insert").onclick = async () => {
  const all = finished();
  if (!all.length) { hint("还没画东西", true); return; }
  if (!embedded) { await navigator.clipboard.writeText(all.join("\n")); hint("代码已复制", true); return; }
  post({ type: "board:insert", code: all.join("\n"), name: $("#name").value.trim() });
  if (editing) putBack();
  else show({ code: "", name: "", savedName: "" });   // 已经在文章里了：下次打开是空白的
};
$("#close").onclick = () => {
  if (editing && code().trim() !== editing.code.trim() && !confirm("这张图的改动还没放回文章，要放弃吗？")) return;
  post({ type: "board:close" });
  if (editing) putBack();
};
function show(d) {
  setTool("select"); select(-1);
  commit(d.code.split("\n"));
  $("#name").value = d.name; savedName = d.savedName;
  remember();
  fit();
}
function putBack() {
  const { aside } = editing;
  editing = null;
  show(aside);
}
function setEdit(on) {
  $("#insert").textContent = !embedded ? "复制代码" : on ? "放回文章" : "放进文章";
  $("#name").placeholder = on ? "草图名（不改文章里的图题）" : "图题（可以不写）";
}
window.addEventListener("message", e => {
  if (e.origin !== location.origin || e.source !== window.parent || e.data?.type !== "board:open") return;
  Object.assign(document.documentElement.dataset, { mode: e.data.mode, paper: e.data.paper });
  if (e.data.code !== null) {
    const aside = { code: code(), name: $("#name").value, savedName };
    editing = { code: e.data.code, aside };
    show({ code: e.data.code, name: "", savedName: "" });
  }
  setEdit(e.data.code !== null);
  render();
});

setEdit(false);
$("#close").hidden = !embedded;
setTool("select");
try {
  const last = JSON.parse(localStorage.getItem("board-last") || "null");
  if (last?.code) {
    $("#name").value = last.name || ""; savedName = last.savedName || "";
    commit(last.code.split("\n"));
    setTimeout(fit, 60);
  }
} catch { /* 上次的记录坏了就从空白开始 */ }
if (embedded) post({ type: "board:ready" });
window.board = { code, cam, exportSvg, exportPng };   // 测试用

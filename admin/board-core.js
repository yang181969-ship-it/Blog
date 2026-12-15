// ============================================================
// 画板的核心（不碰页面；界面在 board.js，测试 admin/board-core.test.mjs）
//   画板的「文件」就是插图代码（scripts/figure.mjs 的语法）：每画一样东西 = 在末尾加一行代码，
//   改颜色、拖动 = 改写那一行。所以画完放进文章的就是普通插图，以后也能重新打开
//   这里负责：鼠标点到了什么（hit）、新点落在哪里（snap：已有的点、交点、线上、网格）、
//   每个工具写出哪一行（TOOLS）、样式的读写、连带删除
// ============================================================
import { evaluate, intersections, COLORS, EQ } from "../scripts/figure.mjs";
import { isGraph, isEquation, isFormula, zeros, extrema, meetAll, nearestOn } from "../scripts/figure-curves.mjs";
import { NAMES, freshName, primedName, usedNames } from "./figure-tools.js";

const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
export const isLine = v => v && (v.t === "line" || v.t === "seg" || v.t === "ray");
export const isRound = v => v && (v.t === "circ" || v.t === "arc");
const isCurve = v => isLine(v) || isRound(v) || isFormula(v);

// ---------- 代码行 ----------
// 画面、图宽、动画步骤和画板自己的镜头无关：显示时换成空行（行号不变）
export const boardSource = lines => lines.map(s => /^\s*(view|size|step)\b/.test(s) ? "" : s);

// 一行拆成：作法、样式、注释
export function splitLine(raw) {
  let q = false, cut = raw.length;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '"') q = !q;
    else if (raw[i] === "#" && !q && (i === 0 || /\s/.test(raw[i - 1]))) { cut = i; break; }
  }
  const text = raw.slice(0, cut).trimEnd(), comment = raw.slice(cut);
  q = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') q = !q;
    else if (text[i] === "{" && !q && text.endsWith("}")) return { body: text.slice(0, i).trimEnd(), style: text.slice(i + 1, -1), comment };
  }
  return { body: text, style: "", comment };
}
export const joinLine = ({ body, style, comment }) => body + (style ? ` {${style}}` : "") + (comment ? "   " + comment : "");
export const inLoop = raw => /^\s/.test(raw) || /^for\b/.test(raw);

// ---------- 样式 ----------
const WEIGHTS = ["thick", "thin"], DASHES = ["dashed", "dotted"];
const tokens = style => [...style.matchAll(/(\w+)=("[^"]*"|\S+)|(\S+)/g)].map(m => m[3] ? [m[3], true] : [m[1], m[2]]);
export function readStyle(raw) {
  const t = Object.fromEntries(tokens(splitLine(raw).style));
  return {
    color: [...COLORS].find(c => t[c]) || "", weight: WEIGHTS.find(w => t[w]) || "", dash: DASHES.find(d => t[d]) || "",
    faint: !!t.faint, fill: t.fill || "", nolabel: !!t.nolabel, hide: !!t.hide, label: (t.label || "").replace(/^"|"$/g, ""),
  };
}
// patch 里写了的才改：{ color: "red" }、{ color: "" } 是去掉颜色
export function writeStyle(raw, patch) {
  const line = splitLine(raw);
  let t = tokens(line.style);
  const swap = (names, value) => { t = t.filter(([k]) => !names.includes(k)); if (value) t.push([value, true]); };
  if ("color" in patch) {
    swap([...COLORS], patch.color);
    // 填色跟着线的颜色走
    t = t.map(([k, v]) => k === "fill" ? [k, `${patch.color || "gray"}${/\/.*/.exec(v)?.[0] || ""}`] : [k, v]);
  }
  if ("weight" in patch) swap(WEIGHTS, patch.weight);
  if ("dash" in patch) swap(DASHES, patch.dash);
  if ("faint" in patch) swap(["faint"], patch.faint && "faint");
  if ("nolabel" in patch) swap(["nolabel"], patch.nolabel && "nolabel");
  if ("hide" in patch) swap(["hide"], patch.hide && "hide");
  if ("fill" in patch) { t = t.filter(([k]) => k !== "fill"); if (patch.fill) t.push(["fill", patch.fill]); }
  if ("label" in patch) { t = t.filter(([k]) => k !== "label"); if (patch.label) t.push(["label", `"${patch.label.replace(/"/g, "")}"`]); }
  return joinLine({ ...line, style: t.map(([k, v]) => v === true ? k : `${k}=${v}`).join(" ") });
}
// text、dim 里的文字：最后一个引号里的内容
export const readText = raw => /"([^"]*)"\s*\)$/.exec(splitLine(raw).body)?.[1] ?? null;
export function writeText(raw, s) {
  const line = splitLine(raw);
  return joinLine({ ...line, body: line.body.replace(/"[^"]*"(\s*\))$/, (_, end) => `"${s.replace(/"/g, "")}"${end}`) });
}

// ---------- 画面里有什么 ----------
// 每样东西：item（evaluate 的结果）、v（几何）、ref（别的作法里怎么引用它；循环里没名字的引用不了，是 null）
export function readScene(lines) {
  const src = boardSource(lines);
  const ev = evaluate(src.join("\n"));
  const things = ev.items.map(item => ({
    item, v: item.obj, line: item.line,
    ref: item.name || (isCurve(item.obj) || item.obj.t === "pt" ? (inLoop(src[item.line]) || EQ.test(splitLine(src[item.line]).body) ? null : splitLine(src[item.line]).body) : null),
  }));
  const points = things.filter(o => o.v.t === "pt" && o.ref);
  const curves = things.filter(o => isCurve(o.v) && o.ref);
  // 多边形的边也能当线段用：顶点都有名字时写成 seg(A, B)
  for (const o of things) {
    if (o.v.t !== "poly") continue;
    const refs = o.v.pts.map(p => points.find(q => gap(p, q.v) < 1e-9)?.ref);
    o.v.pts.forEach((a, i) => {
      const j = (i + 1) % o.v.pts.length;
      if (refs[i] && refs[j]) curves.push({ item: o.item, line: o.line, ref: `seg(${refs[i]}, ${refs[j]})`, v: { t: "seg", a, b: o.v.pts[j] }, edge: true });
    });
  }
  return { things, points, curves, errors: ev.errors, vars: ev.vars, free: ev.free };
}

// ---------- 点到了什么 ----------
function inArc(v, p) {
  if (v.t !== "arc") return true;
  let a = Math.atan2(p.y - v.c.y, p.x - v.c.x);
  while (a < v.a0) a += 2 * Math.PI;
  return a <= v.a1 + 1e-9;
}
function segDist(p, a, b, lo = 0, hi = 1) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(lo, Math.min(hi, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
// reach：只关心这么远以内（函数图像、方程曲线只在附近找）
export function distTo(v, p, reach = 1) {
  switch (v.t) {
    case "pt": return gap(v, p);
    case "text": return gap(v.p, p);
    case "seg": case "dim": return segDist(p, v.a, v.b);
    case "ray": return segDist(p, v.a, v.b, 0, Infinity);
    case "line": return segDist(p, v.a, v.b, -Infinity, Infinity);
    case "circ": return Math.abs(gap(v.c, p) - v.r);
    case "arc": return inArc(v, p) ? Math.abs(gap(v.c, p) - v.r)
      : Math.min(...[v.a0, v.a1].map(a => gap(p, { x: v.c.x + v.r * Math.cos(a), y: v.c.y + v.r * Math.sin(a) })));
    case "poly": return Math.min(...v.pts.map((a, i) => segDist(p, a, v.pts[(i + 1) % v.pts.length])));
    case "curve": if (isFormula(v)) { const q = nearestOn(v, p, reach); return q ? gap(q, p) : Infinity; } return Math.min(...v.parts.map(q => Math.min(...q.slice(1).map((b, i) => segDist(p, q[i], b)))));
  }
  return Infinity;
}
function inside(v, p) {
  if (v.t === "circ") return gap(v.c, p) < v.r;
  if (v.box) {
    const [a, b, c, d] = v.box;
    return p.x > a && p.x < b && p.y > c && p.y < d && v.F(p.x, p.y) * v.F((a + b) / 2, (c + d) / 2) > 0;
  }
  if (v.t !== "poly") return false;
  let odd = false;
  v.pts.forEach((a, i) => {
    const b = v.pts[(i + 1) % v.pts.length];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) odd = !odd;
  });
  return odd;
}
export const nearest = (list, p, max) => list.reduce((best, o) => {
  const d = distTo(o.v, p, max);
  return d <= max && (!best || d < best.d - 1e-12) ? { o, d } : best;
}, null)?.o || null;

// 选取：点优先，其次文字、线，最后是填了色的图形内部。u：一个屏幕像素是多少单位
export function hit(scene, p, u) {
  const of = (...ts) => scene.things.filter(o => ts.includes(o.v.t));
  return nearest(of("pt"), p, 10 * u) || nearest(of("text"), p, 16 * u)
    || nearest(of("seg", "line", "ray", "circ", "arc", "poly", "curve", "dim"), p, 7 * u)
    || scene.things.findLast(o => o.item.style.fill && inside(o.v, p)) || null;
}

// ---------- 新点落在哪里 ----------
export const round = (v, u) => {                                  // 小数位数跟着缩放走：够精细，又不写一长串
  const d = Math.max(0, Math.min(6, Math.ceil(-Math.log10(u)) ));
  return String(+v.toFixed(d) || 0);
};
// 曲线上的点怎么写：on(c, 40deg)、on(f, 1.5)（横坐标，能对齐格点）、near(u, (1, 2))
export function onBody(ref, v, p, u, grid = 0) {
  if (isGraph(v)) { const q = nearestOn(v, p); return `on(${ref}, ${round(toGrid({ x: q ? q.x : p.x, y: 0 }, u, grid).x, u)})`; }
  if (isEquation(v)) { const q = nearestOn(v, p) || p; return `near(${ref}, (${round(q.x, u)}, ${round(q.y, u)}))`; }
  return `on(${ref}, ${onCurve(v, p)})`;
}
const hint = (q, u) => `(${round(q.x, u / 4)}, ${round(q.y, u / 4)})`;
export function onCurve(v, p) {                                   // 线、圆上离 p 最近的位置，写成 on 的第二个参数
  if (isRound(v)) {
    let a = Math.atan2(p.y - v.c.y, p.x - v.c.x) * 180 / Math.PI;
    if (v.t === "arc" && !inArc(v, p)) {
      const [s, e] = [v.a0, v.a1].map(r => ({ r, d: gap(p, { x: v.c.x + v.r * Math.cos(r), y: v.c.y + v.r * Math.sin(r) }) }));
      a = (s.d < e.d ? s : e).r * 180 / Math.PI;
    }
    return `${+a.toFixed(1) || 0}deg`;
  }
  const dx = v.b.x - v.a.x, dy = v.b.y - v.a.y;
  let t = ((p.x - v.a.x) * dx + (p.y - v.a.y) * dy) / (dx * dx + dy * dy);
  if (v.t !== "line") t = Math.max(0, t);
  if (v.t === "seg") t = Math.min(1, t);
  return String(+t.toFixed(3) || 0);
}
// 返回 { kind, ref?, make?, at }：已有的点给 ref；新点给 make(名字) → 那一行代码。grid：网格间距（不吸附时是 0）
export function snap(scene, p, u, grid = 0) {
  const old = nearest(scene.points, p, 10 * u);
  if (old) return { kind: "point", ref: old.ref, at: old.v, thing: old };
  const near = scene.curves.filter(o => distTo(o.v, p, 9 * u) < 9 * u);
  let best = null;
  for (let j = 1; j < near.length; j++) for (let i = 0; i < j; i++) {
    const a = near[i], b = near[j];
    if (isFormula(a.v) || isFormula(b.v)) {
      const R = 11 * u;
      for (const q of meetAll(a.v, b.v, [p.x - R, p.x + R, p.y - R, p.y + R], 160)) {
        const d = gap(q, p);
        if (d < R && (!best || d < best.d)) best = { d, q, code: `intersect(${a.ref}, ${b.ref}, ${hint(q, u)})` };
      }
      continue;
    }
    let all; try { all = intersections(a.v, b.v); } catch { continue; }
    all.forEach((q, k) => {
      const d = gap(q, p);
      if (d < 11 * u && (!best || d < best.d)) best = { d, q, code: `intersect(${a.ref}, ${b.ref}${isLine(a.v) && isLine(b.v) ? "" : `, ${k + 1}`})` };
    });
  }
  // 函数图像的零点、极值点
  if (!best) for (const o of near.filter(o => isGraph(o.v))) {
    for (const [f, find] of [["root", zeros], ["extremum", extrema]]) for (const x of find(o.v.fn, p.x - 11 * u, p.x + 11 * u, 60)) {
      const q = { x, y: f === "root" ? 0 : o.v.fn(x) }, d = gap(q, p);
      if (d < 11 * u && (!best || d < best.d)) best = { d, q, code: `${f}(${o.ref}, ${round(x, u / 4)})` };
    }
  }
  if (best) return { kind: "cross", at: best.q, make: n => `${n} = ${best.code}` };
  const c = nearest(scene.curves, p, 7 * u);
  if (c && isFormula(c.v)) return { kind: "on", at: nearestOn(c.v, p), thing: c, make: n => `${n} = ${onBody(c.ref, c.v, p, u, grid)}` };
  if (c) {
    const t = onCurve(c.v, p);
    const s = parseFloat(t), r = s * Math.PI / 180;
    const at = isRound(c.v) ? { x: c.v.c.x + c.v.r * Math.cos(r), y: c.v.c.y + c.v.r * Math.sin(r) }
      : { x: c.v.a.x + s * (c.v.b.x - c.v.a.x), y: c.v.a.y + s * (c.v.b.y - c.v.a.y) };
    return { kind: "on", at, make: n => `${n} = on(${c.ref}, ${t})` };
  }
  const at = toGrid(p, u, grid);
  return { kind: "free", at, make: n => `${n} = (${round(at.x, u)}, ${round(at.y, u)})` };
}
export function toGrid(p, u, grid) {
  const g = v => Math.round(v / grid) * grid;
  const q = grid && gap(p, { x: g(p.x), y: g(p.y) }) < 9 * u ? { x: +g(p.x).toFixed(9), y: +g(p.y).toFixed(9) } : p;
  return { x: Number(round(q.x, u)), y: Number(round(q.y, u)) };
}

// ---------- 工具 ----------
// args：依次要点什么（pt 点，line 线，curve 线或圆）；pt 和 line 混着时先点哪个都行
// make(参数, { name: 取名字, opt: 工具选项, u }) → 一行代码
const call = (f, kind) => (a, { name }) => `${name(NAMES[kind])} = ${f}(${a.join(", ")})`;
const pt2 = ["pt", "pt"], pt3 = ["pt", "pt", "pt"];
export const TOOLS = {
  point: { args: ["pt"], hint: "点一下画点。靠近线、圆、交点时自动吸附" },
  mid: { args: pt2, hint: "点两个点，作中点", make: call("mid", "mid") },
  intersect: { args: ["curve", "curve"], hint: "直接点交点，或者依次点两条线、圆、曲线" },
  tangent: { args: ["pt", "curve"], hint: "在圆或曲线上点一下，作那里的切线", make: call("tangent", "line") },
  root: { args: ["curve"], hint: "点一个函数图像，作出画面里的全部零点" },
  extremum: { args: ["curve"], hint: "点一个函数图像，作出画面里的全部极值点" },
  seg: { args: pt2, hint: "点两个端点", make: call("seg", "line") },
  line: { args: pt2, hint: "点两个点", make: call("line", "line") },
  ray: { args: pt2, hint: "先点端点，再点方向上的一点", make: call("ray", "line") },
  perp: { args: ["pt", "line"], hint: "点一个点和一条线，过这个点作垂线", make: call("perp", "line") },
  parallel: { args: ["pt", "line"], hint: "点一个点和一条线，过这个点作平行线", make: call("parallel", "line") },
  perpbisector: { args: pt2, hint: "点线段的两个端点，作垂直平分线", make: call("perpbisector", "line") },
  bisector: { args: pt3, hint: "依次点角的一边、顶点、另一边", make: call("bisector", "line") },
  foot: { args: ["pt", "line"], hint: "点一个点和一条线，作垂足", make: call("foot", "foot") },
  circle: { args: pt2, hint: "先点圆心，再点圆上一点；右边可以直接写半径", make: call("circle", "circ"), opt: "radius" },
  circle3: { args: pt3, hint: "点圆上的三个点", make: call("circle", "circ") },
  arc: { args: pt3, hint: "依次点圆心、起点、终点方向（逆时针）", make: call("arc", "circ") },
  polygon: { args: [], many: true, hint: "依次点顶点，最后点回第一个顶点（或按回车）完成", make: a => `polygon(${a.join(", ")})` },
  rotate: { args: pt2, hint: "先点要转的点，再点旋转中心", opt: "angle", make: ([p, o], { primed, opt }) => `${primed(p)} = rotate(${p}, ${o}, ${opt.angle || 60}deg)` },
  reflect: { args: ["pt", "line"], hint: "点一个点和对称轴", make: ([p, l], { primed }) => `${primed(p)} = reflect(${p}, ${l})` },
  incenter: { args: pt3, hint: "点三角形的三个顶点", make: call("incenter", "incenter") },
  circumcenter: { args: pt3, hint: "点三角形的三个顶点", make: call("circumcenter", "circumcenter") },
  orthocenter: { args: pt3, hint: "点三角形的三个顶点", make: call("orthocenter", "orthocenter") },
  centroid: { args: pt3, hint: "点三角形的三个顶点", make: call("centroid", "centroid") },
  dim: { args: pt2, hint: "点两个点，标出长度；选中它可以改文字", make: ([a, b], { u }) => `dim(${a}, ${b}, ${round(-28 * u, u)}, "$a$")` },
  text: { args: [], hint: "点一下要写字的位置；公式写在 $…$ 里" },
};
export const namer = lines => {
  const used = usedNames(boardSource(lines));
  return { name: prefs => freshName(prefs, used), primed: n => primedName(n, used) };
};
// 两条线、圆的全部交点里还没有点的那些：一行一个
export function crossLines(scene, a, b, name, range = [-5, 5, -5, 5], u = .01) {
  const out = [];
  if (isFormula(a.v) || isFormula(b.v)) {
    return meetAll(a.v, b.v, range).filter(q => !scene.points.some(p => gap(p.v, q) < u)).slice(0, 12)
      .map(q => `${name(NAMES.cross)} = intersect(${a.ref}, ${b.ref}, ${hint(q, u)})`);
  }
  let all; try { all = intersections(a.v, b.v); } catch { return out; }
  all.forEach((q, k) => {
    const eps = 1e-6 * (1 + Math.abs(q.x) + Math.abs(q.y));
    if (distTo(a.v, q) > eps || distTo(b.v, q) > eps || scene.points.some(p => gap(p.v, q) < eps)) return;
    if (k === 1 && gap(all[0], q) < eps) return;   // 相切
    out.push(`${name(NAMES.cross)} = intersect(${a.ref}, ${b.ref}${isLine(a.v) && isLine(b.v) ? "" : `, ${k + 1}`})`);
  });
  return out;
}

// 函数 f 在画面里的零点（root）或极值点（extremum），已经有点的跳过
export function specialLines(scene, f, kind, name, range = [-5, 5, -5, 5], u = .01) {
  return (kind === "root" ? zeros : extrema)(f.v.fn, range[0], range[1], 1600).map(x => ({ x, y: kind === "root" ? 0 : f.v.fn(x) }))
    .filter(q => !scene.points.some(p => gap(p.v, q) < u)).slice(0, 12).map(q => `${name(NAMES.cross)} = ${kind}(${f.ref}, ${round(q.x, u / 4)})`);
}
// 没写范围的函数图像、伸到画面外的方程曲线：自动框图猜不准，放进文章时要把看到的范围写上
export const endless = lines => !hasView(lines) && evaluate(boardSource(lines).join("\n")).items
  .some(({ obj: o }) => (isGraph(o) && !o.dom.every(Number.isFinite)) || (isEquation(o) && !o.box));

// ---------- 拖动 ----------
const NUM = "-?(?:\\d+(?:\\.\\d+)?|\\.\\d+)";
// 这样东西能不能拖：自由点、线和圆上的点、文字。返回 to(p, u, grid) → 改写后的那一行；拖不动是 null
export function dragger(lines, scene, thing) {
  const raw = lines[thing.line];
  if (inLoop(raw)) return null;
  if (thing.v.t === "pt") {
    const f = scene.free.find(x => x.line === thing.line && x.name === thing.item.name);
    if (f) return (p, u, grid) => { const q = toGrid(p, u, grid); return `${raw.slice(0, f.from)}(${round(q.x, u)}, ${round(q.y, u)})${raw.slice(f.to)}`; };
    const m = new RegExp(`^(\\s*[^=]+=\\s*)(?:on\\((.+),\\s*${NUM}(?:deg)?|near\\((.+),\\s*\\(${NUM},\\s*${NUM}\\))\\)$`).exec(splitLine(raw).body);
    if (!m) return null;
    const v = evaluate([...boardSource(lines.slice(0, thing.line)), `zz = ${m[2] || m[3]}`].join("\n")).vars.get("zz");
    if (!v) return null;
    return (p, u, grid) => joinLine({ ...splitLine(raw), body: m[1] + onBody(m[2] || m[3], v, p, u, grid) });
  }
  if (thing.v.t === "text") {
    const m = new RegExp(`^(\\s*text\\()\\(${NUM},\\s*${NUM}\\)`).exec(raw);
    if (m) return (p, u, grid) => { const q = toGrid(p, u, grid); return `${m[1]}(${round(q.x, u)}, ${round(q.y, u)})${raw.slice(m[0].length)}`; };
  }
  return null;
}

// 零点、极值点、曲线的交点写的是「离哪儿最近的那个」。曲线变了以后把「哪儿」改成变之前它所在的位置，
// 这样拖参数时两个零点不会跑成同一个。before：变之前的画面
export function follow(lines, before, u) {
  return lines.map(raw => {
    const l = splitLine(raw), m = new RegExp(`^(\\s*(\\S+)\\s*=\\s*(root|extremum|intersect)\\(.+,\\s*)(?:${NUM}|\\(${NUM},\\s*${NUM}\\))\\)$`).exec(l.body);
    if (!m || inLoop(raw)) return raw;
    if (m[3] === "intersect" && !/\(\s*-?[\d.]+,\s*-?[\d.]+\s*\)\)$/.test(l.body)) return raw;   // intersect(a, b, 2) 是第几个，不动
    const p = before.vars.get(m[2]);
    return p?.t === "pt" ? joinLine({ ...l, body: `${m[1]}${m[3] === "intersect" ? hint(p, u) : round(p.x, u / 4)})` }) : raw;
  });
}

// ---------- 删除 ----------
// 删掉第 i 行，以及因此作不出来的所有行（依赖它的线、圆、交点……）。返回剩下的代码和删掉的行数
export function removeLine(lines, i) {
  const out = [...lines], gone = new Set([i]);
  const bad = new Set(evaluate(boardSource(lines).join("\n")).errors.map(e => e.line - 1));   // 本来就有错的行不动
  out[i] = "";
  for (;;) {
    const more = evaluate(boardSource(out).join("\n")).errors.map(e => e.line - 1).filter(n => !bad.has(n) && !gone.has(n));
    if (!more.length) break;
    for (const n of more) { gone.add(n); out[n] = ""; }
  }
  return { lines: out.filter((_, n) => !gone.has(n)), removed: gone.size };
}

// ---------- 固定画面 ----------
// 第一个 step 之前的 view 行：range 是 null 就去掉，否则写上（没有就加在开头）
export function setView(lines, range) {
  const first = lines.findIndex(s => /^\s*step\b/.test(s)), end = first < 0 ? lines.length : first;
  const at = lines.findIndex((s, i) => i < end && /^\s*view\b/.test(s));
  const out = [...lines];
  if (at >= 0) out.splice(at, 1);
  if (range) out.splice(Math.max(0, at), 0, "view " + range.join(" "));
  return out;
}
export const hasView = lines => {
  const first = lines.findIndex(s => /^\s*step\b/.test(s));
  return lines.some((s, i) => (first < 0 || i < first) && /^\s*view\b/.test(s));
};

// ---------- 放进文章 ----------
// 在光标处插入一个插图块。光标在别的 ::: 块或代码块里时放到它后面（块不能嵌套）。
// 返回 { line, remove, text }：从第 line 行起换掉 remove 行（0 或 1 个空行）
export function placeFigure(lines, cursor, name, code) {
  let fence = null, open = null, after = -1;
  for (let i = 0; i < lines.length; i++) {
    if (i > cursor && !fence && open === null) break;
    const f = /^\s*(`{3,}|~{3,})/.exec(lines[i]);
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !lines[i].trim().slice(f[1].length)) { fence = null; if (open === null && i >= cursor) after = i; } }
    else if (f) fence = f[1];
    else if (/^:::\s*\w/.test(lines[i])) open = i;
    else if (/^:::\s*$/.test(lines[i]) && open !== null) { open = null; if (i >= cursor) after = i; }
    if (after >= 0) break;
  }
  const block = `::: figure${name ? " " + name : ""}\n\`\`\`figure\n${code}\n\`\`\`\n:::`;
  const at = after >= 0 ? after : cursor;
  const blank = after < 0 && !lines[at]?.trim();
  const before = blank ? (at > 0 && lines[at - 1].trim() ? "\n" : "") : "\n";
  const next = lines[at + 1];
  return { line: blank ? at : at + 1, remove: blank ? 1 : 0, text: before + block + (next !== undefined && next.trim() ? "\n" : "") };
}

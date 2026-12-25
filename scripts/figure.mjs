// ============================================================
// 插图：```figure 代码块 → SVG（build.mjs 的 createMarkdown 调用；不依赖 Node，KaTeX 由调用方传进来）
//   画面是构建时生成的 SVG + 一层 HTML 标签（KaTeX）；动画播放器、线宽换算在 app.js 的「插图」一节
//   写作后台的预览里自由点可以拖动（editable：点上带 data-src＝它在正文里的行和列，preview.js 改写那里的坐标）
//
// 写法：一行一步，和在几何画板里点菜单的顺序一样
//   A = (1, 2)                     自由点：只有这种点写坐标（后台预览里可以拖动）
//   I = incenter(A, B, C)          作出来的点、线、圆都写作法，自由点一动全跟着动
//   circle(I, D) {blue dashed}     行末 {…} 是样式：颜色、虚线、填色、标签位置……
//   for k in 0..16: P_k = polar(1, 2pi k/17)      循环；P_k、P_(k+1) 是带下标的名字
//   polygon(P_0..P_16)             P_0..P_16 是一串点
//   step 以 $O$ 为圆心作圆          作图动画：每个 step 是一步，后面一行文字是这一步的说明
//   view -2 2 -1.5 1.5             画面范围（不写就自动框住所有东西）
//                                  写在某个 step 后面：从这一步起换成这个范围（镜头拉远或推近，动画里有过渡）
//   size 60%                       图的宽度（占正文宽度的比例）
//   f(x) = x^2 - a x, -1 <= x <= 3    函数：画出图像，f(2) 是函数值；范围可以不写（画满画面）
//   c: x^2/4 + y^2 = 1             方程曲线（c: 是名字，可以不起）；直线和圆的方程作出来就是直线和圆
//   space 30deg 25deg             空间图形的视角：从 x 轴往 y 轴转多少看过去、从水平面往上抬多少（不写就是这两个数）
//   A = (1, 2, 3)                  空间里的点，平行投影到纸面；线段、多边形、文字、弧照常写
//   seg(O, A) {arrow}              末端带箭头（线段、射线、弧、曲线）
//   # 注释
// ============================================================

import {
  isGraph, isEquation, isFormula, quadratic, ellipseBox, zeroNear, extremumNear, meetNear, nearestOn, tangentAt, sampleCurve, curveBox,
} from "./figure-curves.mjs";
import { noBreakParts } from "./no-break.mjs";
import { halfWidthTex } from "./tex-chars.mjs";
import { texToHtml } from "./tex-html.mjs";

const W = 640;                       // SVG 宽度（用户单位）；线宽由页面脚本按实际显示宽度换算成屏幕像素

class FigError extends Error {}
const fail = msg => { throw new FigError(msg); };

// ---------- 词法 ----------
const IDENT = /^[A-Za-z][A-Za-z0-9]*(?:_(?:\([^()]*\)|[A-Za-z0-9]+))?'*/;
export function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    let m;
    if ((m = /^(?:\d+(?:\.\d+)?|\.\d+)/.exec(src.slice(i)))) { out.push({ t: "num", v: parseFloat(m[0]) }); i += m[0].length; continue; }
    if ((m = IDENT.exec(src.slice(i)))) { out.push({ t: "id", v: m[0] }); i += m[0].length; continue; }
    if (ch === '"') {
      const end = src.indexOf('"', i + 1);
      if (end < 0) fail("引号没有配对");
      out.push({ t: "str", v: src.slice(i + 1, end) }); i = end + 1; continue;
    }
    if (src.startsWith("..", i)) { out.push({ t: "op", v: ".." }); i += 2; continue; }
    if ("+-*/^(),[].".includes(ch)) { out.push({ t: "op", v: ch }); i++; continue; }
    fail(`看不懂的字符「${ch}」`);
  }
  return out;
}

// ---------- 语法：表达式 → 语法树 ----------
// isNum(名字)：这个名字是不是数。是数的话，后面的括号是乘法（a(x-1)），不是函数调用
export function parseExpr(src, isNum = () => false) {
  const toks = tokenize(src);
  let p = 0;
  const peek = v => toks[p] && toks[p].t === "op" && toks[p].v === v;
  const eat = v => { if (!peek(v)) fail(`这里应该是「${v}」`); p++; };

  function range() {
    const a = add();
    if (peek("..")) { p++; return { t: "range", a, b: add() }; }
    return a;
  }
  function add() {
    let n = mul();
    while (peek("+") || peek("-")) { const op = toks[p++].v; n = { t: "bin", op, a: n, b: mul() }; }
    return n;
  }
  // 乘法；数字后面紧跟名字或括号算乘（2pi、2pi k/17、3(x+1)）
  function mul() {
    let n = unary();
    for (;;) {
      if (peek("*") || peek("/")) { const op = toks[p++].v; n = { t: "bin", op, a: n, b: unary() }; continue; }
      const nx = toks[p];
      if (nx && (nx.t === "id" || nx.t === "num" || (nx.t === "op" && nx.v === "(")) && implicitOk(n)) { n = { t: "bin", op: "*", a: n, b: unary() }; continue; }
      return n;
    }
  }
  const implicitOk = n => n.t === "num" || (n.t === "bin" && (n.op === "*" || n.op === "^")) || n.t === "id" || n.t === "call" || n.paren || (n.t === "neg" && implicitOk(n.a));
  function unary() {
    if (peek("-")) { p++; return { t: "neg", a: unary() }; }
    if (peek("+")) { p++; return unary(); }
    return pow();
  }
  function pow() {
    const base = postfix();
    if (peek("^")) { p++; return { t: "bin", op: "^", a: base, b: unary() }; }
    return base;
  }
  function postfix() {
    let n = primary();
    while (peek(".") && toks[p + 1]?.t === "id") { p++; n = { t: "prop", a: n, k: toks[p++].v }; }
    return n;
  }
  function primary() {
    const tk = toks[p++];
    if (!tk) fail("表达式不完整");
    if (tk.t === "num") return { t: "num", v: tk.v };
    if (tk.t === "str") return { t: "str", v: tk.v };
    if (tk.t === "id") {
      if (peek("(") && !isNum(tk.v)) {
        p++;
        const args = [];
        if (!peek(")")) { do args.push(range()); while (peek(",") && ++p); }
        eat(")");
        return { t: "call", f: tk.v, args };
      }
      return { t: "id", v: tk.v };
    }
    if (tk.t === "op" && tk.v === "(") {
      const a = range();
      if (peek(",")) {
        p++;
        const b = range();
        if (peek(",")) { p++; const c = range(); eat(")"); return { t: "tuple", a, b, c }; }
        eat(")");
        return { t: "tuple", a, b };
      }
      eat(")");
      return { ...a, paren: true };
    }
    if (tk.t === "op" && tk.v === "[") {
      const items = [];
      if (!peek("]")) { do items.push(range()); while (peek(",") && ++p); }
      eat("]");
      return { t: "list", items };
    }
    fail(`这里不该有「${tk.v}」`);
  }
  const tree = range();
  if (p < toks.length) fail(`多出来的「${toks[p].v}」`);
  return tree;
}

// ---------- 几何 ----------
const pt = (x, y) => ({ t: "pt", x, y });
const isPt = v => v && v.t === "pt";
// ---------- 空间 ----------
// 空间里的点也是 pt：x、y 是投影到纸面的位置，p3 是真正的坐标。平行投影是线性的，点的加减、数乘、中点、比例点照样对；
// 要量距离、角度的作法（圆、垂线、旋转……）在投影上不对，SPACE_OK 以外的函数遇到空间点就报错
const camera = (az, el) => ({
  right: [-Math.sin(az), Math.cos(az), 0],
  up: [-Math.sin(el) * Math.cos(az), -Math.sin(el) * Math.sin(az), Math.cos(el)],
});
const dot3 = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const pt3 = (p3, cam) => ({ t: "pt", x: dot3(p3, cam.right), y: dot3(p3, cam.up), p3, cam });
// k a + m b
const comb = (a, k, b, m) => a.p3 && b.p3 ? pt3(a.p3.map((v, i) => k * v + m * b.p3[i]), a.cam) : pt(k * a.x + m * b.x, k * a.y + m * b.y);
const in3 = v => isPt(v) ? !!v.p3 : isLin(v) ? !!v.a.p3 : Array.isArray(v) ? v.some(in3) : false;
const SPACE_OK = new Set(["mid", "line", "seg", "ray", "arc", "polygon", "text", "centroid", "dist", "on"]);
// 空间里的弧：在 OAB 平面内，从 A 转到 OB 的方向，走小于 180° 的那一边
function arc3(O, A, B) {
  const u = A.p3.map((v, i) => v - O.p3[i]), v = B.p3.map((q, i) => q - O.p3[i]), r = Math.hypot(...u), k = dot3(u, v) / (r * r);
  const w = v.map((q, i) => q - k * u[i]), h = Math.hypot(...w);
  if (!(r > 1e-9) || !(h > 1e-9)) fail("arc 的三个点在一条直线上，定不出平面");
  const end = Math.atan2(h, k * r), n = 48;
  return { t: "curve", closed: false, parts: [Array.from({ length: n + 1 }, (_, i) => {
    const a = end * i / n;
    return pt3(O.p3.map((o, j) => o + Math.cos(a) * u[j] + Math.sin(a) * r / h * w[j]), O.cam);
  })] };
}
const isLin = v => v && (v.t === "line" || v.t === "seg" || v.t === "ray");
const isCirc = v => v && (v.t === "circ" || v.t === "arc");
const sub = (a, b) => pt(a.x - b.x, a.y - b.y);
const len = v => Math.hypot(v.x, v.y);
const unit = v => { const l = len(v); if (l < 1e-12) fail("两个点重合了"); return pt(v.x / l, v.y / l); };
const dist = (a, b) => len(sub(a, b));
const rot = (v, th) => pt(v.x * Math.cos(th) - v.y * Math.sin(th), v.x * Math.sin(th) + v.y * Math.cos(th));
const lineThrough = (a, b, t = "line") => ({ t, a, b });
const dirOf = l => unit(sub(l.b, l.a));
const needPt = (v, what = "点") => isPt(v) ? v : fail(`这里需要一个${what}`);
const needLin = v => isLin(v) ? v : fail("这里需要一条直线（line、seg 或 ray）");
const needNum = v => typeof v === "number" ? v : fail("这里需要一个数");

export function intersections(f, g) {
  if (isLin(f) && isLin(g)) {
    const d1 = dirOf(f), d2 = dirOf(g);
    const den = d1.x * d2.y - d1.y * d2.x;
    if (Math.abs(den) < 1e-12) fail("两条直线平行，没有交点");
    const w = sub(g.a, f.a);
    const t = (w.x * d2.y - w.y * d2.x) / den;
    return [pt(f.a.x + t * d1.x, f.a.y + t * d1.y)];
  }
  if (isCirc(f) && isLin(g)) return intersections(g, f);
  if (isLin(f) && isCirc(g)) {
    // 两个交点按直线方向（a → b）排：第 1 个在前，第 2 个在后
    const d = dirOf(f), w = sub(f.a, g.c);
    const b = w.x * d.x + w.y * d.y, c = w.x * w.x + w.y * w.y - g.r * g.r;
    const disc = b * b - c;
    if (disc < -1e-9) fail("直线和圆没有交点");
    const s = Math.sqrt(Math.max(0, disc));
    return [-b - s, -b + s].map(t => pt(f.a.x + t * d.x, f.a.y + t * d.y));
  }
  if (isCirc(f) && isCirc(g)) {
    // 两圆交点：从第一个圆心看向第二个圆心，左边的是第 1 个
    const dd = dist(f.c, g.c);
    if (dd < 1e-12) fail("两个圆同心，没有交点");
    const a = (f.r * f.r - g.r * g.r + dd * dd) / (2 * dd);
    const h2 = f.r * f.r - a * a;
    if (h2 < -1e-9) fail("两个圆没有交点");
    const h = Math.sqrt(Math.max(0, h2));
    const e = unit(sub(g.c, f.c)), m = pt(f.c.x + a * e.x, f.c.y + a * e.y);
    return [pt(m.x - h * e.y, m.y + h * e.x), pt(m.x + h * e.y, m.y - h * e.x)];
  }
  fail("intersect 只能求直线、圆、函数图像和方程曲线的交点");
}

function circumcenter(A, B, C) {
  const d = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y));
  if (Math.abs(d) < 1e-12) fail("三点共线，没有外心");
  const a2 = A.x ** 2 + A.y ** 2, b2 = B.x ** 2 + B.y ** 2, c2 = C.x ** 2 + C.y ** 2;
  return pt((a2 * (B.y - C.y) + b2 * (C.y - A.y) + c2 * (A.y - B.y)) / d, (a2 * (C.x - B.x) + b2 * (A.x - C.x) + c2 * (B.x - A.x)) / d);
}

// L 系统：F/G 画一步，f 走一步不画，+ 左转，- 右转，[ ] 存取位置
function lsystem(axiom, rules, angle, n) {
  const table = {};
  for (const r of String(rules).split(/[;,]/)) {
    const [k, v] = r.split("=").map(s => s.trim());
    if (k) table[k] = v || "";
  }
  let s = axiom;
  for (let i = 0; i < n; i++) {
    s = [...s].map(c => table[c] ?? c).join("");
    if (s.length > 400000) fail("L 系统展开得太长了，减少迭代次数");
  }
  let x = 0, y = 0, a = 0;
  const stack = [], parts = [[pt(0, 0)]];
  for (const c of s) {
    if (c === "F" || c === "G") { x += Math.cos(a); y += Math.sin(a); parts.at(-1).push(pt(x, y)); }
    else if (c === "f") { x += Math.cos(a); y += Math.sin(a); parts.push([pt(x, y)]); }
    else if (c === "+") a += angle;
    else if (c === "-") a -= angle;
    else if (c === "[") stack.push([x, y, a]);
    else if (c === "]") { [x, y, a] = stack.pop() || fail("L 系统的 [ ] 没有配对"); parts.push([pt(x, y)]); }
  }
  const pts = parts.filter(q => q.length > 1);
  const first = pts[0]?.[0], last = pts.at(-1)?.at(-1);
  return { t: "curve", parts: pts, closed: pts.length === 1 && first && dist(first, last) < 1e-6 };
}

// ---------- 求值 ----------
const GREEK = new Set("alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi rho sigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega".split(" "));
export const CONSTS = { pi: Math.PI, e: Math.E, deg: Math.PI / 180 };
const MATH = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
  sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10, floor: Math.floor, ceil: Math.ceil,
  min: Math.min, max: Math.max, round: Math.round,
};

const FUNCS = {
  point: (x, y) => pt(needNum(x), needNum(y)),
  polar: (r, th) => pt(needNum(r) * Math.cos(needNum(th)), r * Math.sin(th)),
  mid: (A, B) => comb(needPt(A), 0.5, needPt(B), 0.5),
  line: (A, B) => lineThrough(needPt(A), needPt(B)),
  seg: (A, B) => lineThrough(needPt(A), needPt(B), "seg"),
  ray: (A, B) => lineThrough(needPt(A), needPt(B), "ray"),
  circle(O, P, Q) {
    if (Q !== undefined) { const c = circumcenter(needPt(O), needPt(P), needPt(Q)); return { t: "circ", c, r: dist(c, O), start: O }; }
    needPt(O, "圆心");
    if (typeof P === "number") return { t: "circ", c: O, r: P, start: pt(O.x + P, O.y) };
    return { t: "circ", c: O, r: dist(O, needPt(P)), start: P };
  },
  // arc(O, A, B)：以 O 为圆心、从 A 逆时针画到 OB 方向（半径 OA）
  arc(O, A, B) {
    if ([O, A, B].every(p => isPt(p) && p.p3)) return arc3(O, A, B);
    const r = dist(needPt(O), needPt(A));
    const a0 = Math.atan2(A.y - O.y, A.x - O.x);
    let a1 = Math.atan2(needPt(B).y - O.y, B.x - O.x);
    while (a1 <= a0) a1 += 2 * Math.PI;
    return { t: "arc", c: O, r, a0, a1 };
  },
  // mark(O, P)：圆规留下的一小段弧（以 O 为圆心、经过 P）
  mark(O, P, half = 0.2) {
    const r = dist(needPt(O), needPt(P));
    const a = Math.atan2(P.y - O.y, P.x - O.x);
    return { t: "arc", c: O, r, a0: a - half, a1: a + half, mark: true };
  },
  // 第三个参数写点：离这个点最近的交点。函数图像、方程曲线只能这样写（不写就是离原点最近的）
  intersect(f, g, n) {
    if (isFormula(f) || isFormula(g)) {
      for (const v of [f, g]) if (!isFormula(v) && !isLin(v) && !isCirc(v)) fail("intersect 只能求直线、圆、函数图像和方程曲线的交点");
      if (typeof n === "number") fail("曲线的交点用位置选：intersect(f, g, (1, 2)) 是离 (1, 2) 最近的那个");
      return meetNear(f, g, n ? needPt(n) : pt(0, 0)) || fail("没有交点");
    }
    const all = intersections(f, g);
    if (isPt(n)) return all.reduce((best, q) => dist(q, n) < dist(best, n) ? q : best);
    n ??= 1;
    const k = needNum(n);
    if (k !== 1 && k !== 2) fail("intersect 的第三个参数只能是 1 或 2");
    if (all.length === 1 && k === 2) fail("两条直线只有一个交点");
    return all[k - 1];
  },
  // other(f, g, P)：f 和 g 的交点里不是 P 的那个
  other(f, g, P) {
    const all = intersections(f, g);
    needPt(P);
    return all.reduce((best, q) => dist(q, P) > dist(best, P) ? q : best);
  },
  // on(c, 40deg)：圆、弧上方向角是 40° 的点；on(l, 0.3)：直线、线段上从 A 到 B 十分之三处的点（画板里可以沿着它拖）
  on(f, t) {
    needNum(t);
    if (isGraph(f)) { const y = f.fn(t); return Number.isFinite(y) ? pt(t, y) : fail(`x = ${f2(t)} 时函数没有意义`); }
    if (isEquation(f)) fail("方程曲线上的点写 near(曲线, (x, y))");
    if (isCirc(f)) return pt(f.c.x + f.r * Math.cos(t), f.c.y + f.r * Math.sin(t));
    needLin(f);
    return comb(f.a, 1 - t, f.b, t);
  },
  // near(c, (1, 2))：曲线（线、圆也行）上离 (1, 2) 最近的点；画板里可以沿着曲线拖
  near(f, P) {
    needPt(P);
    if (isFormula(f)) return nearestOn(f, P) || fail("曲线上找不到这样的点");
    if (isLin(f)) return FUNCS.foot(P, f);
    if (!isCirc(f)) fail("near 的第一个参数是线、圆、函数图像或方程曲线");
    const d = unit(sub(P, f.c));
    return pt(f.c.x + f.r * d.x, f.c.y + f.r * d.y);
  },
  // root(f, 1)、extremum(f, 1)：离 x = 1 最近的零点、极值点（不写就是离 0 最近的）
  root(f, x = 0) {
    if (!isGraph(f)) fail("root 的第一个参数是函数");
    const r = zeroNear(f, needNum(x));
    return r === null ? fail("没有零点") : pt(r, 0);
  },
  extremum(f, x = 0) {
    if (!isGraph(f)) fail("extremum 的第一个参数是函数");
    const r = extremumNear(f, needNum(x));
    return r === null ? fail("没有极值点") : pt(r, f.fn(r));
  },
  // tangent(P, f)：过曲线上的点 P 作切线（圆也行）
  tangent(P, f) {
    needPt(P);
    if (!isFormula(f) && !isCirc(f)) fail("tangent 的第二个参数是圆、函数图像或方程曲线");
    const r = tangentAt(f, P) || fail("这里作不出切线");
    return lineThrough(r.p, pt(r.p.x + r.d.x, r.p.y + r.d.y));
  },
  foot(P, l) {
    needPt(P); needLin(l);
    const d = dirOf(l), w = sub(P, l.a), t = w.x * d.x + w.y * d.y;
    return pt(l.a.x + t * d.x, l.a.y + t * d.y);
  },
  perp(P, l) { const d = rot(dirOf(needLin(l)), Math.PI / 2); return lineThrough(needPt(P), pt(P.x + d.x, P.y + d.y)); },
  parallel(P, l) { const d = dirOf(needLin(l)); return lineThrough(needPt(P), pt(P.x + d.x, P.y + d.y)); },
  // bisector(A, B, C)：∠ABC 的平分线（从顶点 B 出发）
  bisector(A, B, C) {
    const u = unit(sub(needPt(A), needPt(B))), v = unit(sub(needPt(C), B));
    let d = pt(u.x + v.x, u.y + v.y);
    if (len(d) < 1e-9) d = rot(u, Math.PI / 2);
    return lineThrough(B, pt(B.x + d.x, B.y + d.y));
  },
  perpbisector(A, B) { const M = FUNCS.mid(A, B); return FUNCS.perp(M, lineThrough(A, B)); },
  incenter(A, B, C) {
    const a = dist(needPt(B), needPt(C)), b = dist(C, needPt(A)), c = dist(A, B), s = a + b + c;
    return pt((a * A.x + b * B.x + c * C.x) / s, (a * A.y + b * B.y + c * C.y) / s);
  },
  circumcenter: (A, B, C) => circumcenter(needPt(A), needPt(B), needPt(C)),
  orthocenter(A, B, C) { const O = circumcenter(needPt(A), needPt(B), needPt(C)); return pt(A.x + B.x + C.x - 2 * O.x, A.y + B.y + C.y - 2 * O.y); },
  centroid: (A, B, C) => comb(comb(needPt(A), 0.5, needPt(B), 0.5), 2 / 3, needPt(C), 1 / 3),
  rotate(P, O, th) { const v = rot(sub(needPt(P), needPt(O)), needNum(th)); return pt(O.x + v.x, O.y + v.y); },
  reflect(P, l) { const F = FUNCS.foot(P, l); return pt(2 * F.x - P.x, 2 * F.y - P.y); },
  dist: (A, B) => needPt(A).p3 && needPt(B).p3 ? Math.hypot(...A.p3.map((v, i) => v - B.p3[i])) : dist(A, B),
  polygon: (...args) => {
    const pts = args.flat(Infinity);
    if (pts.length < 2 || !pts.every(isPt)) fail("polygon 需要至少两个点");
    return { t: "poly", pts };
  },
  lsystem: (axiom, rules, angle, n) => lsystem(String(axiom), rules, needNum(angle), needNum(n)),
  text: (P, s) => ({ t: "text", p: needPt(P), s: String(s) }),
  // dim(A, B, d, "$a$")：标注 AB 的长度。尺寸线平移到 AB 旁边 d（正数在 A→B 的左边，负数在右边），两端带短竖线，标签在外侧
  dim(A, B, d, s = "") {
    needPt(A); needPt(B);
    if (typeof d === "string") { s = d; d = 0; }
    if (dist(A, B) < 1e-9) fail("dim 的两个点重合了");
    const n = rot(unit(sub(B, A)), Math.PI / 2), off = needNum(d);
    return { t: "dim", a: pt(A.x + n.x * off, A.y + n.y * off), b: pt(B.x + n.x * off, B.y + n.y * off), n, side: off < 0 ? -1 : 1, s: String(s) };
  },
};

// 函数名一览：作图速查（admin/figure-docs.js）的测试用来检查有没有漏写
export const BUILTINS = new Set([...Object.keys(FUNCS), "plot", ...Object.keys(MATH)]);
export const FUNC_NAMES = [...Object.keys(FUNCS), "plot"], MATH_NAMES = Object.keys(MATH);

// f(x) = …；c: x^2 + y^2 = 1；没名字的方程（y = x^2、x^2/4 + y^2 = 1：等号左边不是一个名字）
export const FN = /^([A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)?'*)\(\s*([a-z][A-Za-z0-9]*)\s*\)\s*=(?!=)\s*(.+)$/;
export const EQ = /^(?:([A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)?'*)\s*:\s*(?=.*=)|(?=[xy]\s*=)|(?![A-Za-z][A-Za-z0-9]*(?:_(?:\([^()]*\)|[A-Za-z0-9]+))?'*\s*=)(?=[^"]*=))(.+)$/;

export function evaluate(src) {
  const errors = [], items = [], captions = [], free = [];
  const vars = new Map(), loopVars = new Set();
  let cam = null;   // 空间图形的视角：space 写的，或者第一次用到空间点时的默认值
  const opts = { view: null, size: null, axes: null, scenes: [] };
  let step = 0, order = 0;
  const lines = src.replace(/\r/g, "").split("\n");

  function resolveName(raw) {
    const m = /^([A-Za-z][A-Za-z0-9]*)_(\(([^()]*)\)|[A-Za-z0-9]+)('*)$/.exec(raw);
    if (!m) return raw;
    const [, base, suf, inner, primes] = m;
    if (inner !== undefined) {
      const v = ev(parseExpr(inner));
      if (!Number.isInteger(v)) fail(`下标 (${inner}) 不是整数`);
      return `${base}_${v}${primes}`;
    }
    if (loopVars.has(suf)) return `${base}_${vars.get(suf)}${primes}`;
    return raw;
  }
  function lookup(raw) {
    const name = resolveName(raw);
    if (vars.has(name)) return vars.get(name);
    if (name in CONSTS) return CONSTS[name];
    if (BUILTINS.has(name)) fail(`「${name}」后面要写括号：${name}(x)`);
    const fn = Object.keys(MATH).find(k => k.length > 1 && name.startsWith(k) && name.length > k.length);
    if (fn) fail(`还没有定义「${name}」；函数要写括号：${fn}(${name.slice(fn.length)})`);
    if (/^[a-z]{2,3}$/.test(name)) fail(`还没有定义「${name}」；相乘要空开：${[...name].join(" ")}`);
    fail(`还没有定义「${name}」`);
  }
  function arith(op, a, b) {
    if (typeof a === "number" && typeof b === "number") {
      return op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : op === "/" ? a / b : a ** b;
    }
    if (isPt(a) && isPt(b) && (op === "+" || op === "-")) return comb(a, 1, b, op === "+" ? 1 : -1);
    if (op === "*" && typeof a === "number" && isPt(b)) return comb(b, a, b, 0);
    if ((op === "*" || op === "/") && isPt(a) && typeof b === "number") return comb(a, op === "*" ? b : 1 / b, a, 0);
    fail(`不能对这两样东西做「${op}」`);
  }
  function ev(n, local) {
    switch (n.t) {
      case "num": return n.v;
      case "str": return n.v;
      case "id": return local && n.v in local ? local[n.v] : lookup(n.v);
      case "neg": { const a = ev(n.a, local); return typeof a === "number" ? -a : isPt(a) ? comb(a, -1, a, 0) : fail("不能取负"); }
      case "bin": return arith(n.op, ev(n.a, local), ev(n.b, local));
      case "tuple":
        if (n.c) return pt3([n.a, n.b, n.c].map(a => needNum(ev(a, local))), cam ||= camera(30 * CONSTS.deg, 25 * CONSTS.deg));
        return pt(needNum(ev(n.a, local)), needNum(ev(n.b, local)));
      case "list": return n.items.map(i => ev(i, local));
      case "prop": {
        const a = ev(n.a, local);
        if (isPt(a) && a.p3 && "xyz".includes(n.k)) return a.p3["xyz".indexOf(n.k)];
        if (isPt(a) && (n.k === "x" || n.k === "y")) return a[n.k];
        if (isCirc(a) && n.k === "r") return a.r;
        if (isCirc(a) && n.k === "c") return a.c;
        fail(`没有 .${n.k}`);
      }
      case "range": {
        if (n.a.t === "id" && n.b.t === "id") {
          // P_0..P_16：同一个字母、下标连续的一串点
          const a = /^(.*)_(-?\d+)$/.exec(resolveName(n.a.v)), b = /^(.*)_(-?\d+)$/.exec(resolveName(n.b.v));
          if (!a || !b || a[1] !== b[1]) fail("「A_0..A_9」两端要是同一个字母加数字下标");
          const out = [];
          for (let i = +a[2]; i <= +b[2]; i++) out.push(lookup(`${a[1]}_${i}`));
          return out;
        }
        const a = needNum(ev(n.a, local)), b = needNum(ev(n.b, local)), out = [];
        for (let i = a; i <= b; i++) out.push(i);
        return out;
      }
      case "call": {
        if (n.f === "plot") return plot(n, local);
        if (MATH[n.f]) return MATH[n.f](...n.args.map(a => needNum(ev(a, local))));
        const own = vars.get(resolveName(n.f));
        if (isGraph(own)) {
          if (n.args.length !== 1) fail(`${n.f} 只有一个自变量`);
          const x = needNum(ev(n.args[0], local)), y = own.fn(x);
          return Number.isFinite(y) ? y : fail(`${n.f}(${f2(x)}) 没有意义`);
        }
        const f = FUNCS[n.f];
        if (!f) fail(`没有「${n.f}」这个函数`);
        const args = n.args.map(a => ev(a, local));
        if (args.some(in3)) {
          if (!SPACE_OK.has(n.f)) fail(`${n.f} 不能用在空间里的点上（投影以后距离和角度都变了）`);
          const pts = args.flat(Infinity).filter(isPt);
          if (!pts.every(p => p.p3)) fail("平面的点和空间的点不能混用，三个坐标都要写");
        }
        return f(...args);
      }
    }
    fail("看不懂这一句");
  }
  // plot(式子, a, b)：x 从 a 取到 b；不写范围就用画面的范围
  function plot(n, local) {
    const [expr, A, B] = n.args;
    if (!expr) fail("plot 需要一个关于 x 的式子");
    return graph(compile(expr, ["x"], local), A ? needNum(ev(A, local)) : -Infinity, B ? needNum(ev(B, local)) : Infinity);
  }
  function graph(f, a = -Infinity, b = Infinity) {
    if (a >= b) fail("范围写反了");
    return { t: "curve", dom: [a, b], fn: x => x >= a && x <= b ? f(x) : NaN };
  }
  // 把含自变量的式子变成普通函数（一条曲线要算几千次，不能每次都查一遍名字）。别的字母现在就代入，没定义的这里就报错
  function compile(n, args, local) {
    const uses = n => n.t === "id" ? args.includes(n.v) : n.t === "call" ? n.args.some(uses) : [n.a, n.b].some(k => k && uses(k));
    const go = n => {
      if (!uses(n)) { const v = needNum(ev(n, local)); return () => v; }
      if (n.t === "id") { const i = args.indexOf(n.v); return i ? (x, y) => y : x => x; }
      if (n.t === "neg") { const a = go(n.a); return (x, y) => -a(x, y); }
      if (n.t === "bin") {
        const a = go(n.a), b = go(n.b);
        switch (n.op) {
          case "+": return (x, y) => a(x, y) + b(x, y);
          case "-": return (x, y) => a(x, y) - b(x, y);
          case "*": return (x, y) => a(x, y) * b(x, y);
          case "/": return (x, y) => a(x, y) / b(x, y);
        }
        // x^(1/3)：分母是奇数的分数次幂，负数也有意义
        const e = n.b, odd = e.t === "bin" && e.op === "/" && e.a.t === "num" && e.b.t === "num" && e.b.v % 2 === 1 && Number.isInteger(e.a.v);
        if (odd) { const p = e.a.v, q = e.b.v; return (x, y) => { const v = a(x, y); return v < 0 ? (p % 2 ? -1 : 1) * (-v) ** (p / q) : v ** (p / q); }; }
        return (x, y) => a(x, y) ** b(x, y);
      }
      if (n.t === "call") {
        const list = n.args.map(go), own = vars.get(resolveName(n.f));
        if (isGraph(own)) { if (list.length !== 1) fail(`${n.f} 只有一个自变量`); const [a] = list; return (x, y) => own.fn(a(x, y)); }
        const f = MATH[n.f];
        if (!f) fail(FUNCS[n.f] ? `${n.f} 里不能有自变量` : `没有「${n.f}」这个函数`);
        if (!list.length) fail(`${n.f} 少了参数`);
        if (list.length === 1) { const [a] = list; return (x, y) => f(a(x, y)); }
        return (x, y) => f(...list.map(a => a(x, y)));
      }
      fail("自变量不能写在这里");
    };
    return go(n);
  }
  const isNum = (...more) => name => more.includes(name) || (name in CONSTS && !vars.has(name)) || typeof vars.get(resolveName(name)) === "number";
  // 后面的范围：x^2, 0 <= x <= 2 ；x^2, x >= 0
  function splitDomain(text, v) {
    const le = "(?:<=|<|≤)", m = new RegExp(`^(.*),\\s*(?:(.+?)\\s*${le}\\s*)?${v}\\s*(?:${le}\\s*(.+)|(?:>=|>|≥)\\s*(.+))?$`).exec(text);
    if (!m || (m[2] === undefined && m[3] === undefined && m[4] === undefined)) return [text, -Infinity, Infinity];
    const num = s => needNum(ev(parseExpr(s, isNum())));
    const lo = m[2] ?? m[4];
    return [m[1], lo === undefined ? -Infinity : num(lo), m[3] === undefined ? Infinity : num(m[3])];
  }
  function define(text, v) {
    const [expr, a, b] = splitDomain(text, v);
    return graph(compile(parseExpr(expr, isNum(v)), [v]), a, b);
  }
  // 方程：直线、圆作成真正的直线、圆（别的作法都能用），其余是 F(x, y) = 0
  function equation(text) {
    const at = text.indexOf("="), [left, right] = [text.slice(0, at), text.slice(at + 1)];
    if (/(^|[^<>])=/.test(right)) fail("方程里只能有一个等号");
    if (!left.trim() || !right.trim()) fail("等号两边都要有式子");
    // y = x^2 是函数图像；y = 2x + 1 还是作成直线（能作垂线、平行线），写了范围的除外
    if (left.trim() === "y" && !tokenize(splitDomain(right, "x")[0]).some(t => t.v === "y")) {
      const f = define(right, "x"), q = f.dom.every(v => !Number.isFinite(v)) && quadratic((x, y) => y - f.fn(x));
      if (!q || q.a) return f;
    }
    const go = s => compile(parseExpr(s, isNum("x", "y")), ["x", "y"]), l = go(left), r = go(right), F = (x, y) => l(x, y) - r(x, y);
    if (!tokenize(text.replace(/=/g, "+")).some(t => t.t === "id" && (t.v === "x" || t.v === "y"))) fail("方程里要有 x 或 y");
    const q = quadratic(F);
    if (q && !q.a && !q.b && !q.c) {
      if (!q.d && !q.e) fail(q.f ? "这个方程没有解" : "这个方程总是成立");
      const k = -q.f / (q.d * q.d + q.e * q.e), p = pt(k * q.d, k * q.e), s = q.e < 0 || (!q.e && q.d > 0) ? -1 : 1, L = Math.hypot(q.d, q.e);
      return lineThrough(p, pt(p.x + s * q.e / L, p.y - s * q.d / L));   // 方向朝右；竖直时朝上
    }
    const box = q && ellipseBox(q);
    if (box === "empty") fail("这个方程没有实数解");
    if (box && !q.b && Math.abs(q.a - q.c) < 1e-12 * Math.abs(q.a)) {
      const c = pt((box[0] + box[1]) / 2, (box[2] + box[3]) / 2), r = (box[1] - box[0]) / 2;
      return { t: "circ", c, r, start: pt(c.x + r, c.y) };
    }
    return { t: "curve", F, ...(box ? { box, closed: false } : {}) };
  }

  function parseStyle(text) {
    const style = {};
    for (const m of text.matchAll(/(\w+)=("([^"]*)"|\S+)|(\S+)/g)) {
      if (m[4]) style[m[4]] = true;
      else style[m[1]] = m[3] !== undefined ? m[3] : m[2];
    }
    return style;
  }
  // 行末的 {…}：第一个不在引号里的 {
  function splitStyle(line) {
    let q = false;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') q = !q;
      else if (line[i] === "{" && !q) {
        if (!line.trimEnd().endsWith("}")) fail("样式 { … } 要放在行末");
        return [line.slice(0, i).trim(), parseStyle(line.slice(i + 1, line.trimEnd().length - 1))];
      }
    }
    return [line.trim(), {}];
  }
  // 标签里的 {k} 换成循环变量当前的值：label="$\zeta^{k}$"
  const fillLoop = s => s.replace(/\{([A-Za-z]\w*)\}/g, (all, v) => loopVars.has(v) ? `{${vars.get(v)}}` : all);

  function add(obj, style, name, lineNo) {
    if (obj === undefined || typeof obj === "number" || typeof obj === "string" || Array.isArray(obj)) return;
    if (style.hide) return;
    const s = { ...style };
    for (const k of ["label"]) if (typeof s[k] === "string") s[k] = fillLoop(s[k]);
    items.push({ obj, style: s, name, step, order: order++, line: lineNo });
  }

  function runLine(text, lineNo) {
    const kw = /^(step|view|size|axes|space)\b\s*(.*)$/.exec(text);
    if (kw) {
      const [, k, rest] = kw;
      if (k === "step") { captions.push(rest.trim()); step = captions.length; order = 0; return; }
      if (k === "view") {
        const v = rest.split(/[\s,]+/).filter(Boolean).map(s => needNum(ev(parseExpr(s, isNum()))));
        if (v.length !== 4 || v[0] >= v[1] || v[2] >= v[3]) fail("view 要写四个数：xmin xmax ymin ymax");
        // 第一个 step 之前写的是整张图的范围；step 之后写的是从这一步起的新镜头
        if (step === 0) opts.view = v;
        else {
          const last = opts.scenes[opts.scenes.length - 1];
          if (last && last.from === step) last.view = v; else opts.scenes.push({ from: step, view: v });
        }
        return;
      }
      if (k === "size") { const m = /^(\d+(?:\.\d+)?)%$/.exec(rest.trim()); if (!m) fail("size 写成百分数，比如 size 60%"); opts.size = +m[1]; return; }
      if (k === "space") {
        if (cam) fail("space 要写在空间的点前面，只写一次");
        const v = rest.split(/[\s,]+/).filter(Boolean).map(s => needNum(ev(parseExpr(s, isNum()))));
        if (v.length !== 2) fail("space 要写两个角：space 30deg 25deg");
        cam = camera(...v);
        return;
      }
      if (k === "axes") { const [, st] = splitStyle("x" + rest); opts.axes = { style: st, step }; return; }
    }
    const [body, style] = splitStyle(text);
    const fn = FN.exec(body);
    if (fn && !loopVars.size) {
      if (BUILTINS.has(fn[1])) fail(`「${fn[1]}」是内置的函数，换个名字`);
      const f = define(fn[3], fn[2]);
      vars.set(fn[1], f);
      add(f, style, fn[1], lineNo);
      return;
    }
    const eq = EQ.exec(body);
    if (eq) {
      const c = equation(eq[2]);
      if (eq[1]) vars.set(resolveName(eq[1]), c);
      add(c, style, eq[1] ? resolveName(eq[1]) : null, lineNo);
      return;
    }
    const asg = /^([A-Za-z][A-Za-z0-9]*(?:_(?:\([^()]*\)|[A-Za-z0-9]+))?'*)\s*=(?!=)\s*(.+)$/.exec(body);
    if (asg) {
      const name = resolveName(asg[1]);
      const tree = parseExpr(asg[2], isNum());
      const val = ev(tree);
      vars.set(name, val);
      // 自由点：右边就是两个数（可以带负号）；记下位置，拖动时改写这里
      const lit = n => n.t === "num" || (n.t === "neg" && n.a.t === "num");
      if (tree.t === "tuple" && !tree.c && lit(tree.a) && lit(tree.b) && !loopVars.size) {
        const raw = lines[lineNo];
        const at = raw.indexOf(asg[2].trim().split("{")[0].trim());
        const m = /^\([^()]*\)/.exec(raw.slice(at));
        if (m) free.push({ name, line: lineNo, from: at, to: at + m[0].length });
      }
      add(val, style, name, lineNo);
      return;
    }
    add(ev(parseExpr(body, isNum())), style, null, lineNo);
  }

  // 去注释、记缩进
  const rows = lines.map((raw, i) => {
    let q = false, cut = raw.length;
    for (let j = 0; j < raw.length; j++) {
      if (raw[j] === '"') q = !q;
      else if (raw[j] === "#" && !q && (j === 0 || /\s/.test(raw[j - 1]))) { cut = j; break; }
    }
    const text = raw.slice(0, cut);
    return { i, text: text.trim(), indent: text.length - text.trimStart().length };
  }).filter(r => r.text);

  function runBlock(list) {
    for (let k = 0; k < list.length; k++) {
      const r = list[k];
      const loop = /^for\s+([A-Za-z]\w*)\s+in\s+(.+?):\s*(.*)$/.exec(r.text);
      if (!loop) { try { runLine(r.text, r.i); } catch (e) { report(e, r.i); } continue; }
      let body;
      if (loop[3]) body = [{ ...r, text: loop[3], indent: r.indent + 1 }];
      else {
        body = [];
        while (k + 1 < list.length && list[k + 1].indent > r.indent) body.push(list[++k]);
        if (!body.length) { report(new FigError("for 后面没有要重复的内容"), r.i); continue; }
      }
      let values;
      try { values = ev(parseExpr(loop[2])); if (!Array.isArray(values)) fail("for … in 后面要写 0..16 或 [1, 4, 13]"); }
      catch (e) { report(e, r.i); continue; }
      const v = loop[1], had = vars.has(v), old = vars.get(v);
      loopVars.add(v);
      for (const x of values) { vars.set(v, x); runBlock(body); }
      loopVars.delete(v);
      if (had) vars.set(v, old); else vars.delete(v);
    }
  }
  function report(e, i) {
    if (!(e instanceof FigError)) e = new FigError(e.message);
    if (!errors.some(x => x.line === i + 1)) errors.push({ line: i + 1, message: e.message });
  }
  runBlock(rows);
  return { items, captions, free, opts, errors, vars };
}

// ---------- 画面 ----------
export function bounds(items) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const take = p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); };
  for (const { obj: o } of items) {
    if (o.t === "pt") take(o);
    else if (o.t === "seg") { take(o.a); take(o.b); }
    else if (o.t === "circ") { take(pt(o.c.x - o.r, o.c.y - o.r)); take(pt(o.c.x + o.r, o.c.y + o.r)); }
    else if (o.t === "arc") for (let i = 0; i <= 16; i++) { const a = o.a0 + (o.a1 - o.a0) * i / 16; take(pt(o.c.x + o.r * Math.cos(a), o.c.y + o.r * Math.sin(a))); }
    else if (o.t === "poly") o.pts.forEach(take);
    else if (o.t === "curve" && o.parts) o.parts.forEach(q => q.forEach(take));
    else if (o.t === "text") take(o.p);
    else if (o.t === "dim") { take(o.a); take(o.b); }
  }
  // 函数图像、方程曲线：两头没完的只框一段，长短跟着别的东西走
  const rest = Number.isFinite(x0) && Math.max(x1 - x0, y1 - y0) > 1e-9 ? [x0, x1, y0, y1] : null;
  for (const { obj: o } of items) {
    const b = isFormula(o) && curveBox(o, rest);
    if (b) { take(pt(b[0], b[2])); take(pt(b[1], b[3])); }
  }
  if (!Number.isFinite(x0)) return [-1, 1, -1, 1];
  const span = Math.max(x1 - x0, y1 - y0, 1e-6), pad = span * 0.08;
  return [x0 - pad, x1 + pad, y0 - pad, y1 + pad];
}

const f2 = v => Math.round(v * 100) / 100;
export const COLORS = new Set(["red", "blue", "green", "orange", "purple", "yellow", "gray", "ink"]);
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// 名字 → 标签：A_1 → A_{1}，eta_0 → \eta_{0}；小写名字（辅助对象）默认不标
function autoLabel(name) {
  const m = /^([A-Za-z][A-Za-z0-9]*?)(?:_(\w+))?('*)$/.exec(name || "");
  if (!m) return null;
  const [, base, sub, primes] = m;
  const greek = GREEK.has(base);
  if (!greek && !/^[A-Z]/.test(base)) return null;
  return `$${greek ? "\\" + base : base}${sub ? `_{${sub}}` : ""}${primes}$`;
}

// 标签和步骤说明的文字：$…$ 里交给 KaTeX，其余原样
const texParts = s => String(s).split(/(\$[^$]+\$)/);   // [文字, 公式, 文字…]
function texPart(part, katex) {
  try { return texToHtml(katex, halfWidthTex(part.slice(1, -1)), { throwOnError: false }); }
  catch { return esc(part); }
}
const texHtml = (s, katex) => texParts(s).map((part, i) => i % 2 ? texPart(part, katex) : esc(part)).join("");
// 步骤说明会换行，公式和紧贴的标点不能分开；标签本来就不换行
const captionHtml = (s, katex) => noBreakParts(texParts(s), part => texPart(part, katex), esc);

// line：代码第一行在正文里的行号（从 0 数）；attrs：加在最外层的属性（后台的 data-line）
// label：读屏软件把整张图当成一幅画，念这个名字（「图 1：单位圆」），不会把图上的字母一个个念出来
export function renderFigure(src, { katex, editable = false, line = 0, attrs = "", fixedView = null, label = "插图" } = {}) {
  let ev;
  try { ev = evaluate(src); }
  catch (e) { return { html: `<div class="fig-err">${esc(e.message)}</div>`, errors: [{ line: 0, message: e.message }] }; }
  const { items, captions, free, opts, errors, vars } = ev;
  const N = captions.length;
  // 镜头：第一个从第 0 步起；step 后面写的 view 各开一个新镜头。每个镜头只画到它的最后一步为止的东西
  const cuts = opts.scenes.filter(c => c.from >= 1 && c.from <= N);
  const scenes = [{ from: 0, view: null }, ...cuts].map((c, i, all) => ({ ...c, to: i + 1 < all.length ? all[i + 1].from - 1 : N }));
  scenes.forEach((c, i) => {
    const mine = items.filter(it => it.step <= c.to);
    c.view = c.view || (i === 0 && (opts.view || fixedView)) || bounds(mine.length ? mine : items);
  });
  // 镜头之间高度不变：都补成最高的那个的长宽比（上下居中留白）
  if (scenes.length > 1) {
    const ratio = Math.max(...scenes.map(c => (c.view[3] - c.view[2]) / (c.view[1] - c.view[0])));
    scenes.forEach(c => {
      const [a, b, y0, y1] = c.view, want = (b - a) * ratio, pad = (want - (y1 - y0)) / 2;
      c.view = [a, b, y0 - pad, y1 + pad];
    });
  }
  const drawn = scenes.map((c, i) => drawScene(c, i, scenes.length > 1 ? items.filter(it => it.step <= c.to) : items));
  const H = drawn[0].H;
  const steps = N
    ? `<ol class="fig-steps" hidden>${captions.map(c => `<li>${captionHtml(c, katex)}</li>`).join("")}</ol>` : "";
  const errHtml = errors.length
    ? `<div class="fig-err">${errors.map(e => `第 ${e.line} 行：${esc(e.message)}`).join("<br>")}</div>` : "";
  const viewAttr = v => v.map(x => +x.toFixed(6)).join(",");
  // 只有一个镜头时 fig 上的 data-view 就是它的；有几个时，后台拖动用各自 .fig-stage 上的 data-view
  const data = `data-w="${W}" data-h="${H}" data-view="${viewAttr(scenes[scenes.length - 1].view)}"`;
  // 没写 size、又高又窄的图：按比例缩窄，高度不超过正文宽度
  const size = opts.size || (H > W ? Math.round(100 * W / H) : null);
  const edit = editable ? ` data-code-line="${line}"${opts.view ? " data-fixed" : ""}` : "";
  const stages = drawn.map((d, i) => {
    const c = scenes[i];
    const sc = scenes.length > 1 ? ` fig-scene" data-from="${c.from}" data-to="${c.to}" data-view="${viewAttr(c.view)}"${i < scenes.length - 1 ? " hidden" : ""}` : `"`;
    return `<div class="fig-stage${sc} role="img" aria-label="${esc(label)}" style="aspect-ratio:${W}/${d.H}">${d.svg}<div class="fig-labels">${d.labels}</div></div>`;
  }).join("");
  const body = scenes.length > 1 ? `<div class="fig-scenes">${stages}</div>` : stages;
  const html = `<div class="fig${N ? " fig-anim" : ""}"${attrs}${size ? ` style="--fig-w:${size}%;--fig-s:${size / 100}"` : ""} ${data}${edit} data-steps="${N}">` +
    `${body}${steps}${errHtml}</div>`;
  return { html, errors, free };

  function drawScene(scene, sceneIndex, items) {
  const [xmin, xmax, ymin, ymax] = scene.view;
  const s = W / (xmax - xmin), H = Math.round((ymax - ymin) * s * 10) / 10;
  const X = x => f2((x - xmin) * s), Y = y => f2((ymax - y) * s);
  const P = p => `${X(p.x)} ${Y(p.y)}`;
  const inView = (x, y) => x >= -1 && x <= W + 1 && y >= -1 && y <= H + 1;

  // 直线、射线裁到画面里
  function clip(o) {
    const d = dirOf(o);
    let t0 = -Infinity, t1 = Infinity;
    for (const [p, dd, lo, hi] of [[o.a.x, d.x, xmin, xmax], [o.a.y, d.y, ymin, ymax]]) {
      if (Math.abs(dd) < 1e-12) { if (p < lo || p > hi) return null; continue; }
      let a = (lo - p) / dd, b = (hi - p) / dd;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    }
    if (o.t === "ray") t0 = Math.max(t0, 0);
    if (t0 >= t1) return null;
    return [pt(o.a.x + t0 * d.x, o.a.y + t0 * d.y), pt(o.a.x + t1 * d.x, o.a.y + t1 * d.y)];
  }

  const shapes = [], dots = [], labels = [];
  const geom = [];   // 屏幕坐标里的几何，给标签避让用
  const cls = (st, kind) => {
    const c = ["fe", "fe-" + kind];
    const color = Object.keys(st).find(k => COLORS.has(k));
    if (color) c.push("fc-" + color);
    for (const k of ["dashed", "dotted", "faint", "thick", "thin"]) if (st[k]) c.push("f-" + k);
    return c.join(" ");
  };
  const fillStyle = st => {
    if (!st.fill) return "";
    const [c, a] = String(st.fill).split("/");
    return ` style="fill:var(--fig-${COLORS.has(c) ? c : "gray"});fill-opacity:${a ? +a : 0.22}"`;
  };
  // 箭头：尖在 tip，朝向按末端前面一小段（6 个单位）的方向；大小按屏幕像素算，和线宽一样（--fig-k）
  function head(line, it) {
    const q = line.map(p => [X(p.x), Y(p.y)]), [tx, ty] = q[q.length - 1];
    let from = q[0];
    for (let i = q.length - 2; i >= 0; i--) if (Math.hypot(tx - q[i][0], ty - q[i][1]) >= 6) { from = q[i]; break; }
    const a = f2(Math.atan2(ty - from[1], tx - from[0]) * 180 / Math.PI);
    return `<path class="${cls(it.style, "head")}" d="M1 0L-8.5 -3.6L-6.4 0L-8.5 3.6Z" style="transform:translate(${tx}px,${ty}px) rotate(${a}deg) scale(var(--fig-k))" ${itemAttrs(it)}/>`;
  }
  const itemAttrs = it => `data-s="${it.step}" data-o="${it.order}"`;

  for (const it of items) {
    const { obj: o, style: st } = it;
    let d = null, L = 0, kind = o.t, path = null;   // path：带箭头时用，从头到尾的点
    if (o.t === "seg" || o.t === "line" || o.t === "ray") {
      const ends = o.t === "seg" ? [o.a, o.b] : clip(o);
      if (!ends) continue;
      d = `M${P(ends[0])}L${P(ends[1])}`;
      path = ends;
      L = dist(ends[0], ends[1]) * s;
      geom.push({ t: "seg", a: [X(ends[0].x), Y(ends[0].y)], b: [X(ends[1].x), Y(ends[1].y)] });
    } else if (o.t === "circ") {
      const a = Math.atan2(o.start.y - o.c.y, o.start.x - o.c.x);
      const p0 = pt(o.c.x + o.r * Math.cos(a), o.c.y + o.r * Math.sin(a)), p1 = pt(2 * o.c.x - p0.x, 2 * o.c.y - p0.y), R = f2(o.r * s);
      d = `M${P(p0)}A${R} ${R} 0 1 0 ${P(p1)}A${R} ${R} 0 1 0 ${P(p0)}`;
      L = 2 * Math.PI * o.r * s;
      geom.push({ t: "circ", c: [X(o.c.x), Y(o.c.y)], r: o.r * s });
    } else if (o.t === "arc") {
      const R = f2(o.r * s), at = a => pt(o.c.x + o.r * Math.cos(a), o.c.y + o.r * Math.sin(a));
      d = `M${P(at(o.a0))}A${R} ${R} 0 ${o.a1 - o.a0 > Math.PI ? 1 : 0} 0 ${P(at(o.a1))}`;
      L = (o.a1 - o.a0) * o.r * s;
      kind = o.mark ? "mark" : "arc";
      path = Array.from({ length: 49 }, (_, i) => at(o.a0 + (o.a1 - o.a0) * i / 48));
      geom.push({ t: "circ", c: [X(o.c.x), Y(o.c.y)], r: o.r * s, arc: [o.a0, o.a1] });
    } else if (o.t === "poly") {
      d = `M${o.pts.map(P).join("L")}Z`;
      L = o.pts.reduce((acc, p, i) => acc + dist(p, o.pts[(i + 1) % o.pts.length]), 0) * s;
      o.pts.forEach((p, i) => { const q = o.pts[(i + 1) % o.pts.length]; geom.push({ t: "seg", a: [X(p.x), Y(p.y)], b: [X(q.x), Y(q.y)] }); });
    } else if (o.t === "curve") {
      const parts = sampleCurve(o, scene.view);
      if (!parts.length) continue;
      d = parts.map(q => `M${q.map(P).join("L")}`).join("") + (o.closed ? "Z" : "");
      if (!o.closed) path = parts[parts.length - 1];
      L = parts.reduce((acc, q) => acc + q.reduce((a2, p, i) => i ? a2 + dist(p, q[i - 1]) : 0, 0), 0) * s;
      if (parts.reduce((n, q) => n + q.length, 0) < 1500) {
        parts.forEach(q => q.forEach((p, i) => { if (i) geom.push({ t: "seg", a: [X(q[i - 1].x), Y(q[i - 1].y)], b: [X(p.x), Y(p.y)] }); }));
      }
    } else if (o.t === "pt") {
      const free1 = editable && free.find(f => f.name === it.name);
      const drag = free1 ? ` data-free="${esc(it.name)}" data-src="${line + free1.line}:${free1.from}:${free1.to}"` : "";
      dots.push(`<path class="${cls(st, "pt")}${free1 ? " fe-free" : ""}" d="M${P(o)}h0" ${itemAttrs(it)}${drag}/>`);
      geom.push({ t: "pt", c: [X(o.x), Y(o.y)] });
      const text = typeof st.label === "string" ? st.label : st.nolabel ? null : autoLabel(it.name);
      if (text) labels.push({ it, x: X(o.x), y: Y(o.y), text, st });
      continue;
    } else if (o.t === "text") {
      labels.push({ it, x: X(o.p.x), y: Y(o.p.y), text: o.s, st: { pos: "c", ...st }, free: true });
      continue;
    } else if (o.t === "dim") {
      // 尺寸线：两端的短竖线按屏幕像素算（±5px），标签放在尺寸线外侧
      const t = 5 / s, tk = c => `M${P(pt(c.x - o.n.x * t, c.y - o.n.y * t))}L${P(pt(c.x + o.n.x * t, c.y + o.n.y * t))}`;
      d = `M${P(o.a)}L${P(o.b)}${tk(o.a)}${tk(o.b)}`;
      L = dist(o.a, o.b) * s + 20;
      geom.push({ t: "seg", a: [X(o.a.x), Y(o.a.y)], b: [X(o.b.x), Y(o.b.y)] });
      if (o.s) {
        const v = [o.n.x * o.side, -o.n.y * o.side], m = Math.max(Math.abs(v[0]), Math.abs(v[1]));
        labels.push({ it, x: X((o.a.x + o.b.x) / 2), y: Y((o.a.y + o.b.y) / 2), text: o.s, st, dir: [v[0] / m, v[1] / m] });
      }
    }
    if (d) shapes.push({ it, html: `<path class="${cls(st, kind)}" d="${d}" data-len="${f2(L)}" ${itemAttrs(it)}${fillStyle(st)}/>${st.arrow && path ? head(path, it) : ""}`, fill: !!st.fill });
  }

  // 坐标轴
  let axesSvg = "";
  const axesLabels = [];
  if (opts.axes) {
    const st = opts.axes.style, step = opts.axes.step, at = `data-s="${step}" data-o="-1"`;
    const y0 = Y(0), x0 = X(0), ar = 7;
    if (y0 >= 0 && y0 <= H) axesSvg += `<path class="fe fe-axis" d="M0 ${y0}H${W - 1}" ${at} data-len="${W}"/><path class="fe fe-axis fe-arrow" d="M${W - 1 - ar} ${y0 - ar * .55}L${W - 1} ${y0}L${W - 1 - ar} ${y0 + ar * .55}" ${at}/>`;
    if (x0 >= 0 && x0 <= W) axesSvg += `<path class="fe fe-axis" d="M${x0} ${H}V1" ${at} data-len="${H}"/><path class="fe fe-axis fe-arrow" d="M${x0 - ar * .55} ${1 + ar}L${x0} 1L${x0 + ar * .55} ${1 + ar}" ${at}/>`;
    const tick = st.ticks ? Number(st.ticks) : 0;
    if (tick > 0) {
      for (let v = Math.ceil(xmin / tick) * tick; v <= xmax - tick / 2; v += tick) {
        if (Math.abs(v) < 1e-9) continue;
        axesSvg += `<path class="fe fe-tick" d="M${X(v)} ${y0 - 3}V${y0 + 3}" ${at}/>`;
        axesLabels.push({ x: X(v), y: y0, text: String(f2(v)).replace("-", "−"), dir: [0, 1], step });
      }
      for (let v = Math.ceil(ymin / tick) * tick; v <= ymax - tick / 2; v += tick) {
        if (Math.abs(v) < 1e-9) continue;
        axesSvg += `<path class="fe fe-tick" d="M${x0 - 3} ${Y(v)}H${x0 + 3}" ${at}/>`;
        axesLabels.push({ x: x0, y: Y(v), text: String(f2(v)).replace("-", "−"), dir: [-1, 0], step });
      }
    }
    geom.push({ t: "seg", a: [0, y0], b: [W, y0] }, { t: "seg", a: [x0, 0], b: [x0, H] });
  }

  // 标签位置：给了 pos / away 就照办；否则在 8 个方向里挑一个离线、圆、别的点和标签最远的
  const DIRS = { ne: [1, -1], nw: [-1, -1], se: [1, 1], sw: [-1, 1], n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0], c: [0, 0] };
  const distTo = (g, x, y) => {
    if (g.t === "pt") return Math.hypot(x - g.c[0], y - g.c[1]);
    if (g.t === "circ") return Math.abs(Math.hypot(x - g.c[0], y - g.c[1]) - g.r);
    const [ax, ay] = g.a, [bx, by] = g.b, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    return Math.hypot(x - ax - t * dx, y - ay - t * dy);
  };
  const placed = [];
  const lblHtml = [];
  for (const lb of labels) {
    let dir = lb.dir;
    if (!dir && lb.st.away) {
      const O = (() => { try { return evaluateRef(lb.st.away); } catch { return null; } })();
      if (O) { const v = [lb.x - X(O.x), lb.y - Y(O.y)], m = Math.max(Math.abs(v[0]), Math.abs(v[1])) || 1; dir = [v[0] / m, v[1] / m]; }
    }
    if (!dir && lb.st.pos && DIRS[lb.st.pos]) dir = DIRS[lb.st.pos];
    if (!dir) {
      let best = Infinity;
      Object.entries(DIRS).filter(([k]) => k !== "c").forEach(([, v], idx) => {
        const n = Math.hypot(v[0], v[1]), r = v[1] === 0 ? 17 : 14;
        const cx = lb.x + v[0] / n * r, cy = lb.y + v[1] / n * r;
        let pen = idx * 0.4 + (inView(cx, cy) ? 0 : 400);
        for (const g of geom) {
          if (g.t === "pt" && Math.hypot(g.c[0] - lb.x, g.c[1] - lb.y) < 0.5) continue;
          const dd = distTo(g, cx, cy), lim = g.t === "pt" ? 12 : 10;
          if (dd < lim) pen += (lim - dd) ** 2 * (g.t === "pt" ? 2 : 1);
        }
        for (const q of placed) { const dd = Math.hypot(q[0] - cx, q[1] - cy); if (dd < 22) pen += (22 - dd) ** 2 * 2; }
        if (pen < best) { best = pen; dir = v; }
      });
    }
    const n = Math.hypot(dir[0], dir[1]) || 1;
    placed.push([lb.x + dir[0] / n * 15, lb.y + dir[1] / n * 15]);
    const color = Object.keys(lb.st).find(k => COLORS.has(k));
    lblHtml.push(labelSpan(lb.x, lb.y, dir, texHtml(lb.text, katex), `data-s="${lb.it.step}" data-o="${lb.it.order}"`, (lb.free ? " fig-text" : "") + (color ? " fc-" + color : "")));
  }
  for (const a of axesLabels) lblHtml.push(labelSpan(a.x, a.y, a.dir, esc(a.text), `data-s="${a.step}" data-o="-1"`, " fig-tick"));

  function evaluateRef(name) {
    const v = vars.get(name);
    return isPt(v) ? v : null;
  }
  function labelSpan(x, y, dir, inner, at, extra) {
    const [ux, uy] = dir, gap = ux || uy ? 0.28 : 0;
    const tx = `calc(${f2(-50 + ux * 50)}% + ${f2(ux * gap)}em)`, ty = `calc(${f2(-50 + uy * 50)}% + ${f2(uy * gap)}em)`;
    return `<span class="fig-lb${extra}" style="left:${f2(x / W * 100)}%;top:${f2(y / H * 100)}%;transform:translate(${tx},${ty})" ${at}>${inner}</span>`;
  }

  // 线、圆、曲线裁在画面里（点和标签不裁，落在边上也看得全）
  let hash = 5381;
  for (let i = 0; i < src.length; i++) hash = (hash * 33 + src.charCodeAt(i)) >>> 0;
  const clipId = "figclip-" + hash.toString(36) + (sceneIndex ? "-" + sceneIndex : "");
  const svg = `<svg class="fig-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">` +
    `<defs><clipPath id="${clipId}"><rect x="-2" y="-2" width="${W + 4}" height="${H + 4}"/></clipPath></defs>` +
    `<g clip-path="url(#${clipId})">` + shapes.filter(x => x.fill).map(x => x.html).join("") + axesSvg +
    shapes.filter(x => !x.fill).map(x => x.html).join("") + `</g>` + dots.join("") + `</svg>`;
  return { svg, labels: lblHtml.join(""), H };
  }
}

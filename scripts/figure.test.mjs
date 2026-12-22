// 插图（scripts/figure.mjs）的测试：npm run test:figure
//   作图：交点、中点、垂线、旋转等算得对（用正十七边形的两种尺规作法核对）
//   语法：循环、带下标的名字、P_0..P_16、隐式乘法、样式
//   报错：写错的那一行有行号，其余照常画
//   输出：动画步骤、自由点的位置（后台拖动用）、画面范围
import test from "node:test";
import assert from "node:assert/strict";
import katex from "katex";
import { evaluate, renderFigure, FUNC_NAMES, MATH_NAMES, COLORS } from "./figure.mjs";
import { sampleCurve } from "./figure-curves.mjs";
import { exampleCode } from "./admin-figsheet.mjs";
import { FIGURE_DOCS } from "../admin/figure-docs.js";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const C = k => Math.cos(2 * Math.PI * k / 17);

const CARLYLE = `
O = (0, 0)
A = (1, 0)
u = circle(O, A)
xa = line(O, A)
ya = perp(O, xa)
B = intersect(ya, u, 2)
A' = intersect(xa, u, 1)
T = other(ya, circle(B, O), O)
M = mid(O, A')
c1 = circle(M, T)
eta_0 = intersect(xa, c1, 2)
eta_1 = intersect(xa, c1, 1)
c2 = circle(mid(O, eta_0), B)
xi_0 = intersect(xa, c2, 2)
c3 = circle(mid(O, eta_1), B)
xi_1 = intersect(xa, c3, 2)
Y = intersect(ya, circle(O, xi_1), 2)
S = intersect(perp(xi_0, xa), perp(Y, ya))
c4 = circle(mid(B, S), B)
R = intersect(xa, c4, 2)
K = mid(O, R)
P_1 = intersect(perp(K, xa), u, 2)
for k in 2..16: P_k = rotate(P_(k-1), O, 2pi/17)
`;

test("Carlyle 圆作法：作出 2cos(2π/17) 和正十七边形的顶点", () => {
  const { vars, errors } = evaluate(CARLYLE);
  assert.deepEqual(errors, []);
  near(vars.get("eta_0").x, (Math.sqrt(17) - 1) / 2);
  near(vars.get("eta_1").x, -(Math.sqrt(17) + 1) / 2);
  near(vars.get("xi_0").x, 2 * (C(1) + C(4)));
  near(vars.get("xi_1").x, 2 * (C(3) + C(5)));
  near(vars.get("R").x, 2 * C(1));
  near(vars.get("P_1").x, C(1));
  near(vars.get("P_1").y, Math.sin(2 * Math.PI / 17));
  near(Math.atan2(vars.get("P_16").y, vars.get("P_16").x), -2 * Math.PI / 17, 1e-9);
});

test("Richmond 作法：N3 = cos(6π/17)，N5 = cos(10π/17)", () => {
  const { vars, errors } = evaluate(`
O = (0, 0)
A = (1, 0)
u = circle(O, A)
xa = line(O, A)
ya = perp(O, xa)
B = intersect(ya, u, 2)
J = mid(O, mid(O, B))
W = intersect(bisector(O, J, A), xa)
E = intersect(bisector(O, J, W), xa)
G = rotate(E, J, -pi/2)
F = intersect(bisector(E, J, G), xa)
K = intersect(ya, circle(mid(A, F), A), 2)
c2 = circle(E, K)
N_3 = intersect(xa, c2, 2)
N_5 = intersect(xa, c2, 1)
`);
  assert.deepEqual(errors, []);
  near(vars.get("N_3").x, C(3));
  near(vars.get("N_5").x, C(5));
});

test("三角形的心", () => {
  const { vars } = evaluate(`
A = (0, 3)
B = (-2, 0)
C = (4, 0)
I = incenter(A, B, C)
H = orthocenter(A, B, C)
O = circumcenter(A, B, C)
G = centroid(A, B, C)
F = foot(A, line(B, C))
`);
  const I = vars.get("I"), H = vars.get("H"), O = vars.get("O"), G = vars.get("G");
  // 内心到三边距离相等：到 BC（y = 0）的距离 = 到 AB 的距离
  const dAB = Math.abs(3 * I.x - 2 * I.y + 6) / Math.hypot(3, 2);
  near(I.y, dAB);
  near(H.x, 0); near(H.y, 8 / 3);                       // 垂心：过 A 的高是 x = 0
  near(G.x, (2 * O.x + H.x) / 3); near(G.y, (2 * O.y + H.y) / 3);   // Euler 线
  near(vars.get("F").x, 0); near(vars.get("F").y, 0);
});

test("语法：隐式乘法、负号、下标、点串、列表循环", () => {
  const { vars, errors } = evaluate(`
a = 2pi/4
for k in [1, 3]: Q_k = polar(1, a k)
P_0 = (1, 0)
P_1 = (0, 1)
P_2 = (-1, 0)
L = polygon(P_0..P_2)
`);
  assert.deepEqual(errors, []);
  near(vars.get("a"), Math.PI / 2);
  near(vars.get("Q_3").x, Math.cos(3 * Math.PI / 2));
  assert.equal(vars.get("L").pts.length, 3);
  const r = evaluate("p = -2pi/17\nq = 3(1 + 1)\nz = 2^3^2\nw = -2^2");
  near(r.vars.get("p"), -2 * Math.PI / 17);
  near(r.vars.get("q"), 6);
  near(r.vars.get("z"), 512);
  near(r.vars.get("w"), -4);
});

test("报错：指出是第几行，其余照常", () => {
  const { errors, items } = evaluate("A = (0, 0)\nB = (1, 0\nC = mid(A, D)\nseg(A, (2, 2))\nE = intersect(line(A, (1, 0)), line((0, 1), (1, 1)))");
  assert.deepEqual(errors.map(e => e.line), [2, 3, 5]);
  assert.match(errors[1].message, /还没有定义「D」/);
  assert.match(errors[2].message, /平行/);
  assert.ok(items.some(i => i.obj.t === "seg"));
});

test("自由点：记下坐标在哪一行哪几个字符（后台拖动用）", () => {
  const src = "# 注释\n  A = (1.5, -2)   {red}\nB = mid(A, (0, 0))\nC=(3,4)";
  const { free } = evaluate(src);
  assert.deepEqual(free.map(f => f.name), ["A", "C"]);
  const lines = src.split("\n");
  for (const f of free) assert.match(lines[f.line].slice(f.from, f.to), /^\([^()]*\)$/);
  const { html } = renderFigure(src, { katex, editable: true, line: 10 });
  assert.match(html, /data-free="A" data-src="11:6:15"/);
  assert.match(html, /data-code-line="10"/);
});

test("输出：动画步骤、样式、标签、画面范围", () => {
  const { html, errors } = renderFigure(`view -2 2 -1 1
step 作 $O$
O = (0, 0)
step 作圆
circle(O, 1) {blue dashed}
P = polar(1, 0) {label="$\\zeta^{0}$" pos=e}`, { katex });
  assert.deepEqual(errors, []);
  assert.match(html, /data-steps="2"/);
  assert.match(html, /class="fe fe-circ fc-blue f-dashed"[^>]*data-s="2"/);
  assert.match(html, /data-view="-2,2,-1,1"/);
  assert.match(html, /<ol class="fig-steps" hidden><li>作 <span class="katex">/);
  assert.match(html, /class="fig-lb"[^>]*data-s="2"/);
  // 小写名字不标，大写和希腊字母自动标
  const auto = renderFigure("a = (0, 0)\nB = (1, 0)\neta_1 = (0, 1)", { katex }).html;
  assert.equal((auto.match(/class="fig-lb/g) || []).length, 2);
});

test("函数图像和 L 系统", () => {
  const { items, errors } = evaluate('plot(1/x, -1, 1)\nlsystem("F--F--F", "F=F+F--F+F", 60deg, 2)');
  assert.deepEqual(errors, []);
  assert.equal(sampleCurve(items[0].obj, [-1, 1, -5, 5]).length, 2);        // 1/x 在 0 处断开
  assert.equal(items[1].obj.closed, true);          // Koch 雪花是闭合的
  assert.equal(items[1].obj.parts[0].length, 3 * 16 + 1);
});

test("尺寸线 dim：平移到旁边、标签在外侧；size 换算标签字号", () => {
  const { items, errors } = evaluate('O = (0, 0)\nA = (2, 0)\ndim(O, A, -0.4, "$a$") {blue}\ndim(O, A, 0.5, "$b$")');
  assert.deepEqual(errors, []);
  const [down, up] = items.filter(i => i.obj.t === "dim").map(i => i.obj);
  assert.deepEqual([down.a.y, down.b.y, down.side], [-0.4, -0.4, -1]);   // 负数在 O→A 的右边（下方）
  assert.deepEqual([up.a.y, up.side], [0.5, 1]);
  const { html } = renderFigure('size 60%\nO = (0, 0)\nA = (2, 0)\ndim(O, A, -0.4, "$a$") {blue}', { katex });
  assert.match(html, /class="fe fe-dim fc-blue"/);
  assert.match(html, /--fig-w:60%;--fig-s:0.6/);
  // 标签朝下：translate 的纵向是 0%（标签顶边贴着尺寸线下方）
  assert.match(html, /class="fig-lb fc-blue" style="[^"]*translate\(calc\(-50% \+ 0em\),calc\(0% \+ 0\.28em\)\)/);
  assert.equal(evaluate("dim((0, 0), (0, 0), 1)").errors.length, 1);
});

test("分镜头：step 后面写 view，从那一步起换画面范围；各镜头高度相同", () => {
  const src = "view 0 4 -1 1\nstep 一\nA = (1, 0)\nstep 二\nview -10 10 -10 10\nu = circle((0, 0), 9)\nstep 三\nB = (5, 5)";
  const { html, errors } = renderFigure(src, { katex });
  assert.deepEqual(errors, []);
  const scenes = [...html.matchAll(/class="fig-stage fig-scene" data-from="(\d+)" data-to="(\d+)" data-view="([^"]+)"( hidden)?/g)];
  assert.equal(scenes.length, 2);
  assert.deepEqual(scenes.map(m => [m[1], m[2], !!m[4]]), [["0", "1", true], ["2", "3", false]]);
  // 第一个镜头补成和第二个一样的长宽比（4 宽 → 4 高，上下居中）
  assert.equal(scenes[0][3], "0,4,-2,2");
  assert.equal(scenes[1][3], "-10,10,-10,10");
  // 第一个镜头只画到第 1 步：没有第 2 步的圆
  const first = html.slice(html.indexOf('data-from="0"'), html.indexOf('data-from="2"'));
  assert.doesNotMatch(first, /fe-circ/);
  // 只有一个镜头时照旧
  assert.doesNotMatch(renderFigure("step 一\nA = (1, 0)", { katex }).html, /fig-scene/);
});

test("函数：定义、求值、零点、极值点、切线；参数和隐式乘法", () => {
  const { vars, items, errors } = evaluate(`a = 1
f(x) = x^2 - a x - 2
A = root(f, 1)
B = root(f, -1)
V = extremum(f)
P = on(f, 3)
t = tangent(P, f)
s = f(3)
g(x) = a(x - 1)^2(x + 1) e^x
r = g(2)
h(x) = x^(1/3), x >= -8
c = h(-8)
T = root(h, 5)`);
  assert.deepEqual(errors, []);
  near(vars.get("A").x, 2); near(vars.get("B").x, -1); near(vars.get("V").x, .5, 1e-6); near(vars.get("V").y, -2.25);
  near(vars.get("P").y, 4); near(vars.get("t").b.y - vars.get("t").a.y, 5, 1e-6);
  near(vars.get("s"), 4); near(vars.get("r"), 3 * Math.E ** 2); near(vars.get("c"), -2); near(vars.get("T").x, 0);
  assert.equal(items.filter(i => i.obj.t === "curve").length, 3);
});

test("函数：间断的地方不算零点、极值点，图像在那里断开", () => {
  const { vars, errors } = evaluate("f(x) = tan(x)\nA = root(f, 1.4)\nV = extremum(f)\ng(x) = 1/x\nB = root(g)\nh(x) = x^2\nC = root(h, 1)\nk(x) = sqrt(x)\nD = root(k, 1)");
  near(vars.get("A").x, 0); near(vars.get("C").x, 0, 1e-6); near(vars.get("D").x, 0);
  assert.deepEqual(errors.map(e => e.line), [3, 5]);
  assert.equal(sampleCurve(vars.get("f"), [-4, 4, -3, 3]).length, 4 - 1);
  assert.equal(sampleCurve(vars.get("k"), [-4, 4, -3, 3])[0][0].x < 1e-3, true);
});

test("方程：直线、圆作成真正的直线、圆；圆锥曲线的交点、最近点、切线", () => {
  const { vars, errors } = evaluate(`l: x + y = 1
c: x^2 + y^2 - 2x = 3
u: x^2/4 + y^2 = 1
v: x^2 - y^2 = 1
A = intersect(u, v, (1, 1))
B = intersect(l, u, (2, -1))
P = near(u, (3, 0))
t = tangent(P, u)
y = x^2, 0 <= x <= 2
Q = intersect(c, l, (3, -2))`);
  assert.deepEqual(errors, []);
  assert.equal(vars.get("l").t, "line");
  const c = vars.get("c"), A = vars.get("A"), B = vars.get("B"), t = vars.get("t");
  assert.equal(c.t, "circ"); near(c.c.x, 1); near(c.r, 2);
  near(A.x, Math.sqrt(1.6)); near(A.y, Math.sqrt(.6));
  near(B.x + B.y, 1); near(B.x ** 2 / 4 + B.y ** 2, 1);
  near(vars.get("P").x, 2, 1e-6); near(t.a.x, t.b.x, 1e-6);
  // 椭圆是一整圈，双曲线是两支
  assert.equal(sampleCurve(vars.get("u"), [-3, 3, -2, 2]).length, 1);
  assert.equal(sampleCurve(vars.get("v"), [-3, 3, -2, 2]).length, 2);
});

test("函数、方程写错时说清楚", () => {
  const { errors } = evaluate("f(x) = ax\ng(x) = sinx\nh(x) = sin x\nx^2 + y^2 = -1\n1 = 2\nsin(x) = x");
  assert.deepEqual(errors.map(e => e.line), [1, 2, 3, 4, 5, 6]);
  assert.match(errors[0].message, /a x/);
  assert.match(errors[1].message, /sin\(x\)/);
});

// ---------- 空间图形、箭头 ----------
test("空间的点：右手系的投影、加减、中点、比例点、距离", () => {
  const { vars, errors, free } = evaluate("space 25deg 20deg\nO = (0, 0, 0)\nX = (1, 0, 0)\nY = (0, 1, 0)\nZ = (0, 0, 1)\nM = mid(X, 2Y - Z)\nQ = on(seg(X, Y), 0.25)\nd = dist(X, Y)\nh = M.z");
  assert.deepEqual(errors, []);
  assert.deepEqual(free, [], "空间的点不能在预览里拖");
  const [X, Y, Z] = ["X", "Y", "Z"].map(n => vars.get(n));
  assert.ok(X.x < 0 && X.y < 0, "x 轴朝左下（朝读者）");
  assert.ok(Y.x > 0 && Math.abs(Y.y) < Y.x, "y 轴朝右");
  near(Z.x, 0); assert.ok(Z.y > 0, "z 轴朝上");
  assert.ok(X.x * Y.y - X.y * Y.x > 0, "从上面看，x 转到 y 是逆时针：右手系");
  assert.deepEqual(vars.get("M").p3, [0.5, 1, -0.5]);
  assert.deepEqual(vars.get("Q").p3, [0.75, 0.25, 0]);
  near(vars.get("d"), Math.SQRT2);
  near(vars.get("h"), -0.5);
});
test("空间的弧：在 OAB 平面里，半径不变，从 A 到 OB 的方向", () => {
  const { vars, errors } = evaluate("O = (1, 1, 1)\nA = (3, 1, 1)\nB = (1, 2, 2)\na = arc(O, A, B)");
  assert.deepEqual(errors, []);
  const pts = vars.get("a").parts[0].map(p => p.p3.map(v => v - 1));
  for (const p of pts) { near(Math.hypot(...p), 2); near(p[1], p[2]); }
  assert.deepEqual(pts[0], [2, 0, 0]);
  near(pts.at(-1)[0], 0); near(pts.at(-1)[1], Math.SQRT2);
});
test("空间的点用在平面作法里、和平面的点混用、space 写晚了：报错", () => {
  const { errors } = evaluate("O = (0, 0, 0)\nA = (1, 0, 0)\nP = (1, 1)\ncircle(O, A)\nseg(O, P)\nspace 1 1\narc(O, A, 2A)");
  assert.deepEqual(errors.map(e => e.line), [4, 5, 6, 7]);
});
test("箭头：线段、弧、空间的弧都有，朝向对；没写 arrow 的没有", () => {
  const heads = code => [...renderFigure(code, { katex }).html.matchAll(/fe-head[^>]*rotate\(([-\d.]+)deg\)/g)].map(m => +m[1]);
  assert.deepEqual(heads("view -2 2 -2 2\nseg((0, 0), (0, 1)) {arrow}\nseg((0, 0), (1, 0))"), [-90]);
  const [a] = heads("view -2 2 -2 2\narc((0, 0), (1, 0), (0, 1)) {arrow}");
  assert.ok(Math.abs(Math.abs(a) - 180) < 5, `逆时针的弧到顶上时朝左：${a}`);
  assert.equal(heads("O = (0, 0, 0)\narc(O, (1, 0, 0), (0, 1, 0)) {arrow}\npolygon((0, 0, 0), (1, 0, 0), (0, 1, 0)) {arrow}").length, 1);
});

// ---------- 作图速查（admin/figure-docs.js）：例子都能画，函数、样式没有漏 ----------
test("作图速查：每个例子都画得出来", () => {
  for (const [, , items] of FIGURE_DOCS) {
    for (const e of items) assert.deepEqual(evaluate(exampleCode(e)).errors, [], e.sig);
  }
});
test("作图速查：每个函数、颜色、线型都写到了", () => {
  const all = FIGURE_DOCS.flatMap(([, , items]) => items.map(e => `${e.sig}\n${e.note}\n${e.code}`)).join("\n");
  const missing = [...FUNC_NAMES, ...MATH_NAMES, ...COLORS, "dashed", "dotted", "thin", "thick", "faint", "hide", "nolabel", "step", "view", "size", "axes", "space", "arrow"]
    .filter(n => !new RegExp(`(^|[^A-Za-z])${n}(?![A-Za-z0-9])`).test(all));
  assert.deepEqual(missing, []);
});

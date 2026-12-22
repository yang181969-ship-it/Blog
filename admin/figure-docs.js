// ============================================================
// 插图代码（scripts/figure.mjs）的写法一览：「作图速查」页面 /figures/ 用（scripts/admin-figsheet.mjs）
//   每条：sig 写法、note 说明、pre 例子里的准备工作（灰色）、code 例子里的关键几行（点「复制」复制的就是它）
//   figure.mjs 加了新函数、新样式，这里也要补一条：npm run test:figure 会检查有没有漏、例子能不能画
// ============================================================
const AB = "A = (-1, 0)\nB = (1, 0.4)";
const ABC = "A = (-1.4, 0)\nB = (1.4, 0)\nC = (0.6, 1.8)";
const TRI = ABC + "\npolygon(A, B, C)";
const CIRC = "O = (0, 0)\nA = (1, 0)\nu = circle(O, A)";

export const FIGURE_DOCS = [
  ["点", "只有「自由点」直接写坐标，在预览里可以拖动；其余的点都由作图得到，自由点一动，它们跟着动。", [
    { sig: "A = (x, y)", note: "自由点。名字大写开头自动标上名字，`A_1` 标成 $A_1$，`A'` 标成 $A'$；小写开头的是辅助对象，不标。", code: "A = (-1, 0)\nB = (1, 0.6)" },
    { sig: "point(x, y)", note: "用算出来的坐标定点。括号里可以写式子，不能拖动。", code: "A = point(2cos(pi/3), sqrt(3))\nO = (0, 0)" },
    { sig: "polar(r, θ)", note: "极坐标：离原点 $r$，方向角 $\\theta$。角用弧度，或者写 `60deg`。", pre: "O = (0, 0)\ncircle(O, 1) {faint}", code: "P = polar(1, 60deg)\nseg(O, P)" },
    { sig: "mid(A, B)", note: "中点。", pre: AB + "\nseg(A, B)", code: "M = mid(A, B) {red}" },
    { sig: "foot(P, l)", note: "点 $P$ 到直线 $l$ 的垂足。", pre: "A = (-1.5, 0)\nB = (1.5, 0.5)\nP = (0.2, 1.5)\nl = line(A, B)", code: "H = foot(P, l) {red}\nseg(P, H) {dashed}" },
    { sig: "intersect(a, b, n)", note: "$a$、$b$ 的第 $n$ 个交点（不写就是第 1 个）。直线和圆：顺着直线的方向（从 $A$ 到 $B$）排。两圆：从第一个圆心看向第二个，左边的是 1，右边的是 2。", pre: "A = (-1, 0)\nB = (1, 0)\nc = circle(A, 1.4) {faint}\nd = circle(B, 1.4) {faint}", code: "P = intersect(c, d, 1) {red}\nQ = intersect(c, d, 2) {blue}" },
    { sig: "on(c, 40deg)、on(l, 0.3)", note: "圆或线上的点。圆、弧写方向角；直线、线段写比例：0 是 $A$，1 是 $B$，0.5 是中点。在画板里可以沿着圆或线拖动。", pre: CIRC + "\nB = (2.4, 0.8)\nl = seg(A, B)", code: "P = on(u, 130deg) {red}\nQ = on(l, 0.5) {blue}" },
    { sig: "other(a, b, P)", note: "两个交点里不是 $P$ 的那个。已经知道一个交点时，用它比数第几个更稳。", pre: CIRC + "\nl = line(A, (-1, 1)) {faint}", code: "P = other(u, l, A) {red}" },
    { sig: "rotate(P, O, θ)", note: "把 $P$ 绕 $O$ 逆时针转 $\\theta$；写负数就是顺时针。", pre: "O = (0, 0)\nP = (1.4, 0)\nseg(O, P)", code: "Q = rotate(P, O, 60deg) {red}\nseg(O, Q)" },
    { sig: "reflect(P, l)", note: "$P$ 关于直线 $l$ 的对称点。", pre: "A = (-1.5, 0)\nB = (1.5, 0.3)\nP = (0.2, 1)\nl = line(A, B)", code: "Q = reflect(P, l) {red}\nseg(P, Q) {dashed}" },
    { sig: "incenter(A, B, C)", note: "内心。配合 `foot` 画内切圆。", pre: TRI, code: "I = incenter(A, B, C) {red}\ncircle(I, foot(I, line(A, B))) {red}" },
    { sig: "circumcenter(A, B, C)", note: "外心。只要外接圆的话，直接写 `circle(A, B, C)`。", pre: TRI, code: "O = circumcenter(A, B, C) {red}\ncircle(O, A) {red}" },
    { sig: "orthocenter(A, B, C)", note: "垂心。", pre: TRI, code: "H = orthocenter(A, B, C) {red}\nseg(C, foot(C, line(A, B))) {dashed}\nseg(A, foot(A, line(B, C))) {dashed}" },
    { sig: "centroid(A, B, C)", note: "重心。", pre: TRI, code: "G = centroid(A, B, C) {red}\nseg(C, mid(A, B)) {dashed}\nseg(A, mid(B, C)) {dashed}" },
    { sig: "A + B、A - B、2A、A/2", note: "点当作向量计算，适合画平移、向量和。", pre: "O = (0, 0)\nA = (1.4, 0.3)\nB = (0.4, 1)\nseg(O, A)\nseg(O, B)", code: "S = A + B {red}\nseg(O, S) {red}\nseg(A, S) {dashed}\nseg(B, S) {dashed}" },
  ]],
  ["线", "直线、射线自动画到画面边上。", [
    { sig: "seg(A, B)", note: "线段。", pre: AB, code: "seg(A, B) {red}" },
    { sig: "line(A, B)", note: "直线，方向从 $A$ 到 $B$（`intersect` 排第几个交点时用到）。", pre: AB, code: "line(A, B) {red}" },
    { sig: "ray(A, B)", note: "从 $A$ 出发、经过 $B$ 的射线。", pre: AB, code: "ray(A, B) {red}" },
    { sig: "perp(P, l)", note: "过 $P$ 作 $l$ 的垂线。", pre: "A = (-1.5, 0)\nB = (1.5, 0.5)\nP = (0.2, 1.2)\nl = line(A, B)", code: "m = perp(P, l) {red}" },
    { sig: "parallel(P, l)", note: "过 $P$ 作 $l$ 的平行线。", pre: "A = (-1.5, 0)\nB = (1.5, 0.5)\nP = (0.2, 1.2)\nl = line(A, B)", code: "m = parallel(P, l) {red}" },
    { sig: "perpbisector(A, B)", note: "线段 $AB$ 的垂直平分线。", pre: "A = (-1, 0)\nB = (1, 0.4)\nP = (0, 1.2) {hide}\nseg(A, B)", code: "perpbisector(A, B) {red}" },
    { sig: "bisector(A, B, C)", note: "$\\angle ABC$ 的平分线，顶点写在中间。", pre: "A = (1.8, 0)\nB = (0, 0)\nC = (0.9, 1.5)\nray(B, A)\nray(B, C)", code: "bisector(A, B, C) {red}" },
  ]],
  ["圆", "", [
    { sig: "circle(O, A)", note: "以 $O$ 为圆心、经过 $A$ 的圆，像用圆规。", pre: "O = (0, 0)\nA = (1, 0.4)", code: "circle(O, A) {red}" },
    { sig: "circle(O, r)", note: "以 $O$ 为圆心、$r$ 为半径的圆。半径可以写式子，如 `dist(A, B)`。", pre: "O = (0, 0)\nA = (1.6, 0)\nB = (2.4, 0)\nseg(A, B)", code: "circle(O, dist(A, B)) {red}" },
    { sig: "circle(A, B, C)", note: "过三点的圆（外接圆）。", pre: TRI, code: "circle(A, B, C) {red}" },
    { sig: "arc(O, A, B)", note: "圆弧：以 $O$ 为圆心，从 $A$ 逆时针画到 $OB$ 的方向。", pre: "O = (0, 0)\nA = (1.2, 0)\nB = (0.3, 1.4)\nseg(O, A)\nseg(O, B)", code: "arc(O, A, B) {red}" },
    { sig: "mark(O, P)", note: "圆规截取留下的一小段弧：以 $O$ 为圆心，经过 $P$。", pre: "O = (0, 0)\nA = (1.6, 0)\nray(O, A)\nP = intersect(circle(O, 1.1), line(O, A), 2)", code: "mark(O, P) {red}" },
    { sig: "c.c、c.r、A.x、A.y", note: "圆的圆心、半径，点的坐标。", pre: TRI + "\nw = circle(A, B, C) {faint}", code: "O = w.c {red}\ncircle(O, w.r/2) {red}" },
  ]],
  ["多边形、曲线", "", [
    { sig: "polygon(A, B, C)", note: "多边形，首尾自动连上。`fill=颜色/透明度` 填色。", pre: ABC, code: "polygon(A, B, C) {thick fill=blue/0.15}" },
    { sig: "polygon(P_0..P_5)", note: "`P_0..P_5` 是下标连续的一串点。", pre: "O = (0, 0)\nfor k in 0..5: P_k = polar(1, 60k deg)", code: "polygon(P_0..P_5) {red}" },
    { sig: "plot(式子, a, b)", note: "只画图像、不起名字，自变量写 `x`。不写 $a$、$b$ 就画满整个画面。", pre: "view -2.5 2.5 -1.6 1.6\naxes {ticks=1}", code: "plot(x^3/3 - x) {red}\nplot(sin(x), -2, 2) {blue}" },
    { sig: "axes", note: "坐标轴。`ticks=1` 每隔 1 标一个刻度。", code: "view -2.5 2.5 -1.6 1.6\naxes {ticks=1}" },
    { sig: 'lsystem("公理", "规则", 角, 次数)', note: "L 系统画分形。`F` 走一步，`+`、`-` 左转、右转，`[`、`]` 记住和回到位置；几条规则用逗号分开。", code: 'lsystem("F--F--F", "F=F+F--F+F", 60deg, 3) {blue}' },
  ]],
  ["函数与方程", "零点、极值点、交点都是算出来的近似值。有好几个时，用「离哪儿最近」来选。在画板里点一下就能作出来，不用自己写。", [
    { sig: "f(x) = 式子", note: "定义函数并画出图像。`f(2)` 是函数值；只想用来计算、不画出来就加 `{hide}`。", pre: "view -3 3 -2 2.5\naxes {ticks=1}", code: "f(x) = x^3/3 - x {red}\ng(x) = f(x) + 1 {blue}" },
    { sig: "f(x) = 式子, 0 <= x <= 2", note: "只画一段。也可以只写一边：`x >= 0`。", pre: "view -1 3 -0.5 2\naxes {ticks=1}", code: "f(x) = sqrt(x), 0 <= x <= 2 {red}" },
    { sig: "a = 1", note: "参数。在画板里有滑块可以拖，`{min=0 max=3}` 是滑块的两头。", pre: "view -2 2 -1 2\naxes {ticks=1}", code: "a = 0.5 {min=0 max=3}\nf(x) = a x^2 {red}" },
    { sig: "c: x^2/4 + y^2 = 1", note: "方程表示的曲线，`c` 是名字。直线和圆的方程作出来就是直线和圆，可以作垂线、切线。`y = x^2` 这样的等于函数图像。", pre: "view -3 3 -1.8 1.8\naxes {ticks=1}", code: "c: x^2/4 + y^2 = 1 {red}\nd: x^2 - y^2 = 1 {blue}" },
    { sig: "root(f, 1)", note: "离 $x=1$ 最近的零点。", pre: "view -2.5 2.5 -1.5 1.5\naxes\nf(x) = x^3/3 - x {blue}", code: "A = root(f, 1.5) {red}\nB = root(f, -1.5) {red}" },
    { sig: "extremum(f, 1)", note: "离 $x=1$ 最近的极值点（极大或极小）。", pre: "view -2.5 2.5 -1.5 1.5\naxes\nf(x) = x^3/3 - x {blue}", code: "A = extremum(f, 1) {red}\nB = extremum(f, -1) {red}" },
    { sig: "intersect(f, g, (1, 2))", note: "离 $(1,2)$ 最近的交点。$f$、$g$ 可以是函数、方程、直线和圆。", pre: "view -2.5 2.5 -1 3\naxes\nf(x) = x^2 {blue}\nl: y = x + 1", code: "A = intersect(f, l, (2, 2)) {red}\nB = intersect(f, l, (-1, 0)) {red}" },
    { sig: "on(f, 1.5)、near(c, (1, 2))", note: "曲线上的点。函数图像写横坐标；方程曲线写「离哪儿最近」。在画板里可以沿着曲线拖动。", pre: "view -3 3 -1.8 1.8\nf(x) = x^2/2 - 1 {blue}\nc: x^2/4 + y^2 = 1", code: "P = on(f, 1.5) {red}\nQ = near(c, (-1, 2)) {red}" },
    { sig: "tangent(P, f)", note: "过曲线上的点 $P$ 作切线。$f$ 也可以是圆或方程曲线。", pre: "view -2.5 2.5 -1 2.5\naxes\nf(x) = x^2/2 {blue}\nP = on(f, 1)", code: "t = tangent(P, f) {red}" },
  ]],
  ["空间图形", "点写三个坐标，按固定的视角画到纸面上。能用的是线段、射线、弧、多边形、文字、中点这些；要量距离和角度的作法（圆、垂线、旋转）不能用。被挡住的线自己加 `dashed`。画板不支持。", [
    { sig: "A = (x, y, z)", note: "空间里的点。`A.x`、`A.y`、`A.z` 是坐标，点可以相加、数乘。", pre: "O = (0, 0, 0)", code: "A = (1, 1, 1) {red}\nB = (1, 1, 0)\nseg(O, A) {red}\nseg(O, B)\nseg(A, B) {dashed}" },
    { sig: "space 30deg 25deg", note: "视角：先从 $x$ 轴往 $y$ 轴转多少，再往上抬多少。写在空间的点前面，不写就是这两个数。", code: "space 40deg 35deg\nO = (0, 0, 0) {nolabel}\nseg(O, (1, 0, 0)) {red arrow}\nseg(O, (0, 1, 0)) {green arrow}\nseg(O, (0, 0, 1)) {blue arrow}" },
    { sig: "arc(O, A, B)", note: "空间里的弧：在 $OAB$ 平面内，从 $A$ 转到 $OB$ 的方向，走小于 $180^\\circ$ 的一边。加 `arrow` 表示转动的方向。", pre: "O = (0, 0, 0)\nA = (1, 0, 0) {nolabel}\nB = (0, 1, 0) {nolabel}\nseg(O, A)\nseg(O, B)", code: "arc(O, A, B) {red arrow}" },
  ]],
  ["文字与尺寸", "文字里的公式写在 `$…$` 里。", [
    { sig: 'text(P, "文字")', note: "在点 $P$ 的位置写字，默认居中；可以加 `pos`。", pre: TRI, code: 'text(centroid(A, B, C), "$S=12$")' },
    { sig: 'dim(A, B, d, "$a$")', note: "标 $AB$ 的长度。尺寸线平移 $d$：正数在 $A\\to B$ 的左边，负数在右边。", pre: "A = (-1, 0)\nB = (1, 0)\nseg(A, B) {thick}", code: 'dim(A, B, -0.3, "$a$")' },
    { sig: 'label="$\\zeta$"', note: "改标签。循环里 `{k}` 换成当前的值。", pre: "O = (0, 0)", code: 'for k in 0..4: P_k = polar(1, 72k deg) {label="$\\zeta^{k}$" away=O}' },
    { sig: "nolabel", note: "不标名字。", pre: "A = (-1, 0)", code: "B = (1, 0.4) {nolabel}" },
    { sig: "pos=ne", note: "标签放在哪边：`n`、`s`、`e`、`w`、`ne`、`nw`、`se`、`sw`，`c` 是压在点上。不写就自动挑离线最远的位置。", pre: "A = (-1, 0)\nB = (1, 0)\nseg(A, B)", code: "C = (0, 0) {pos=s red}" },
    { sig: "away=O", note: "标签朝远离点 $O$ 的方向，适合圆周上的一圈点。", pre: CIRC, code: "P = polar(1, 130deg) {away=O red}" },
  ]],
  ["样式", "写在行末的 `{…}` 里，可以写几个，用空格分开。", [
    { sig: "red blue green orange purple yellow gray ink", note: "颜色，明暗两种纸上自动换成合适的深浅。`ink` 是文字的颜色。", pre: "O = (0, 0) {hide}", code: "circle(O, 1) {red}\ncircle(O, 1.2) {orange}\ncircle(O, 1.4) {yellow}\ncircle(O, 1.6) {green}\ncircle(O, 1.8) {blue}\ncircle(O, 2) {purple}\ncircle(O, 2.2) {gray}\ncircle(O, 2.4) {ink}" },
    { sig: "thick thin dashed dotted faint", note: "粗线、细线、虚线、点线、淡色辅助线。", code: "seg((0, 4), (4, 4)) {thick}\nseg((0, 3), (4, 3)) {thin}\nseg((0, 2), (4, 2)) {dashed}\nseg((0, 1), (4, 1)) {dotted}\nseg((0, 0), (4, 0)) {faint}" },
    { sig: "arrow", note: "末端带箭头：线段、射线、弧、曲线。向量写 `seg(A, B) {arrow}`。", pre: "O = (0, 0)", code: "seg(O, (2, 1)) {red arrow}\narc(O, (1, 0), (0, 1)) {blue arrow}" },
    { sig: "fill=green/0.2", note: "填色和透明度（0 到 1）。圆、多边形、曲线都可以。", pre: "O = (0, 0)", code: "circle(O, 1) {green fill=green/0.2}" },
    { sig: "hide", note: "只参加计算，不画出来。", pre: "A = (-1, 0)\nB = (1, 0)", code: "C = rotate(B, A, 60deg) {hide}\npolygon(A, B, C)" },
  ]],
  ["循环与计算", "数字后面紧跟名字或括号就是乘法：`2pi/5`、`3(a+1)`。", [
    { sig: "for k in 1..4: …", note: "重复一行。`P_k` 是带下标的名字，算出来的下标要加括号：`P_(k-1)`。", pre: "O = (0, 0)\nP_0 = (1, 0)", code: "for k in 1..4: P_k = rotate(P_(k-1), O, 2pi/5)\npolygon(P_0..P_4) {red}" },
    { sig: "for k in [1, 4, 13]", note: "只取列出来的几个值。要重复好几行时，冒号后面换行，下面几行缩进。", pre: "O = (0, 0)\ncircle(O, 1) {faint}", code: "for k in [1, 4, 13]:\n  P_k = polar(1, 2pi k/17) {red}\n  seg(O, P_k) {red}" },
    { sig: "r = sqrt(5) - 1", note: "数也可以起名字。能用的函数：`sin cos tan asin acos atan atan2 sqrt abs exp ln log floor ceil round min max`，常数 `pi`、`e`、`deg`。", pre: "O = (0, 0)", code: "r = sqrt(5) - 1\ncircle(O, r)\ncircle(O, r/2) {red}" },
    { sig: "dist(A, B)", note: "两点的距离，是一个数。", pre: "A = (-1, 0)\nB = (0.2, 0)\nseg(A, B)", code: "C = B + (dist(A, B), 0) {red}\nseg(B, C) {red}" },
    { sig: "# 注释", note: "`#` 后面的字不画，给自己看。", code: "# 单位圆\nO = (0, 0)\ncircle(O, 1)   # 半径为 1" },
  ]],
  ["画面与动画", "", [
    { sig: "view xmin xmax ymin ymax", note: "画面的范围。不写就自动框住整张图。", pre: "O = (0, 0)\ncircle(O, 1)", code: "view -3 3 -1.5 1.5" },
    { sig: "size 60%", note: "图宽占正文宽度的比例。又高又窄的图不写也会自动缩窄。（这里的预览不按 `size` 缩放。）", pre: "O = (0, 0)", code: "size 60%\ncircle(O, 1)" },
    { sig: "step 说明", note: "作图动画：每个 `step` 是一步，后面的东西在这一步画出来，说明里可以写公式。", code: "step 任取线段 $AB$\nA = (-1, 0)\nB = (1, 0)\nseg(A, B) {thick}\nstep 分别以 $A$、$B$ 为圆心，$AB$ 为半径作圆\nc = circle(A, B) {faint}\nd = circle(B, A) {faint}\nstep 交点 $C$ 和 $A$、$B$ 组成正三角形\nC = intersect(c, d, 1)\npolygon(A, B, C) {red}" },
    { sig: "step 之后的 view", note: "从这一步起换镜头，播放时平滑地拉远或推近。", code: "view -1 3 -1.1 1.1\nstep 在直线上取 $OA_0=1$\nO = (0, 0)\nA_0 = (1, 0)\nl = line(O, A_0) {faint}\nstep 加倍一次\nc_0 = circle(A_0, O) {blue}\nA_1 = other(c_0, l, O)\nstep 再加倍一次\nview -2 6 -2.2 2.2\nc_1 = circle(A_1, O) {green}\nA_2 = other(c_1, l, O)" },
  ]],
];

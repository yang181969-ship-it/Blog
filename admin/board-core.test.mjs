// 画板核心（admin/board-core.js）的测试：跟着 npm run test:figure 跑
import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../scripts/figure.mjs";
import {
  readScene, snap, hit, TOOLS, namer, crossLines, dragger, removeLine, readStyle, writeStyle, readText, writeText, setView, hasView, placeFigure, specialLines, endless, follow,
} from "./board-core.js";
import { addFormula, formulaRows, formulaTex, rename, setNumber, setRange } from "./board-formula.js";

const U = 0.01;   // 1 像素 = 0.01 单位
const ok = lines => assert.deepEqual(evaluate(lines.join("\n")).errors, [], lines.join("\n"));
const BASE = ["O = (0, 0)", "A = (1, 0)", "c = circle(O, A)", "l = line(O, (1, 1))"];

test("新点的吸附：已有的点 → 交点 → 线上 → 网格 → 随便哪里", () => {
  const s = readScene(BASE);
  assert.equal(snap(s, { x: 1.05, y: 0.03 }, U).ref, "A");
  assert.equal(snap(s, { x: 0.7, y: 0.72 }, U).make("P"), "P = intersect(c, l, 1)".replace("1)", "2)"));
  assert.equal(snap(s, { x: 0.01, y: 1.03 }, U).make("P"), "P = on(c, 89.4deg)");
  assert.equal(snap(s, { x: -1.02, y: -1.0 }, U).make("P"), "P = on(l, -1.01)");
  assert.equal(snap(s, { x: 2.04, y: -0.96 }, U, 0.5).make("P"), "P = (2, -1)");
  assert.equal(snap(s, { x: 2.04, y: -0.96 }, U).make("P"), "P = (2.04, -0.96)");
});

test("没起名字的圆、多边形的边也能用来作图", () => {
  const lines = ["A = (0, 0)", "B = (2, 0)", "C = (0, 2)", "polygon(A, B, C) {red}", "circle(A, 1) {blue}"];
  const s = readScene(lines);
  assert.equal(snap(s, { x: 1.31, y: 0.69 }, U).make("P"), "P = on(seg(B, C), 0.345)");
  const p = snap(s, { x: 1.02, y: 0.01 }, U).make("P");
  assert.match(p, /^P = intersect\(circle\(A, 1\), seg\(A, B\), \d\)$/);
  ok([...lines, p]);
});

test("每个工具写出来的代码都能画，名字不重复", () => {
  let lines = [...BASE, "B = (0.3, 1.8)"];
  const refs = { pt: ["A", "B", "O"], line: ["l"], curve: ["c"] };
  for (const [id, t] of Object.entries(TOOLS)) {
    if (!t.make) continue;
    const n = { pt: 0, line: 0, curve: 0 };
    const args = t.many ? ["A", "B", "O"] : t.args.map(k => refs[k][n[k]++]);
    lines = [...lines, t.make(args, { ...namer(lines), opt: {}, u: U })];
    ok(lines);
  }
  const names = lines.map(l => /^([A-Za-z]\w*'*) =/.exec(l)?.[1]).filter(Boolean);
  assert.equal(new Set(names).size, names.length);
});

test("交点工具：给出全部还没有点的交点，线段外的不算", () => {
  const s = readScene([...BASE, "m = seg((0, -2), (0, 0.5))"]);
  const [c, l, m] = ["c", "l", "m"].map(r => s.curves.find(o => o.ref === r));
  assert.deepEqual(crossLines(s, c, l, namer(BASE).name), ["P = intersect(c, l, 1)", "Q = intersect(c, l, 2)"]);
  assert.deepEqual(crossLines(s, c, m, namer(BASE).name), ["P = intersect(c, m, 1)"]);
});

test("选取：点优先于线，填了色的图形点里面也行", () => {
  const s = readScene([...BASE, "B = (4, 0)", "circle(B, 1) {fill=red/0.2}"]);
  assert.equal(hit(s, { x: 1.02, y: 0 }, U).ref, "A");
  assert.equal(hit(s, { x: 0, y: -1.02 }, U).ref, "c");
  assert.equal(hit(s, { x: 0.3, y: -0.5 }, U), null);
  assert.equal(hit(s, { x: 4.3, y: 0.3 }, U).line, 5);
});

test("拖动：自由点改坐标，圆上的点改角度，文字改位置；作出来的点拖不动", () => {
  const lines = ["O = (0, 0) {red}   # 圆心", "c = circle(O, 1)", "P = on(c, 40deg) {blue}", "M = mid(O, P)", 'text((1, 1), "$S$")'];
  const s = readScene(lines), at = n => s.things.find(o => o.line === n);
  assert.equal(dragger(lines, s, at(0))({ x: 0.5, y: -0.256 }, U), "O = (0.5, -0.26) {red}   # 圆心");
  assert.equal(dragger(lines, s, at(2))({ x: 0, y: 3 }, U), "P = on(c, 90deg) {blue}");
  assert.equal(dragger(lines, s, at(3)), null);
  assert.equal(dragger(lines, s, at(4))({ x: 2, y: 0 }, U), 'text((2, 0), "$S$")');
});

test("删除：依赖它的一起删，别的不动；本来有错的行不动", () => {
  const lines = ["A = (0, 0)", "B = (1, 0)", "C = (0, 1)", "l = seg(A, B)", "M = mid(A, B)", "m = perp(M, l)", "x = 坏", "n = seg(A, C)"];
  assert.deepEqual(removeLine(lines, 1), { lines: ["A = (0, 0)", "C = (0, 1)", "x = 坏", "n = seg(A, C)"], removed: 4 });
});

test("样式的读写：只改要改的，标签、注释保留", () => {
  const raw = 'c = circle(O, A) {thick red label="$c {k}$" fill=red/0.1}   # 圆';
  assert.deepEqual(readStyle(raw), { color: "red", weight: "thick", dash: "", faint: false, fill: "red/0.1", nolabel: false, hide: false, label: "$c {k}$" });
  assert.equal(writeStyle(raw, { color: "blue", dash: "dashed" }), 'c = circle(O, A) {thick label="$c {k}$" fill=blue/0.1 blue dashed}   # 圆');
  assert.equal(writeStyle("l = line(A, B)", { weight: "thin" }), "l = line(A, B) {thin}");
  assert.equal(writeStyle("l = line(A, B) {thin}", { weight: "" }), "l = line(A, B)");
  assert.equal(readText('dim(A, B, -0.3, "$a$") {red}'), "$a$");
  assert.equal(writeText('dim(A, B, -0.3, "$a$") {red}', "$b$"), 'dim(A, B, -0.3, "$b$") {red}');
});

test("固定画面：写在第一个 step 前面，后面的镜头不动", () => {
  const lines = ["step 一", "A = (0, 0)", "step 二", "view -2 2 -1 1"];
  const fixed = setView(lines, [-1, 1, -1, 1]);
  assert.deepEqual(fixed, ["view -1 1 -1 1", ...lines]);
  assert.ok(hasView(fixed) && !hasView(lines));
  assert.deepEqual(setView(fixed, null), lines);
});

test("放进文章：空行直接用，正文后面另起一段，不插进别的块里", () => {
  const put = (text, cursor) => {
    const lines = text.split("\n"), r = placeFigure(lines, cursor, "圆", "O = (0, 0)");
    lines.splice(r.line, r.remove, ...r.text.split("\n"));
    return lines.join("\n");
  };
  const fig = "::: figure 圆\n```figure\nO = (0, 0)\n```\n:::";
  assert.equal(put("", 0), fig);
  assert.equal(put("甲\n\n乙", 1), `甲\n\n${fig}\n\n乙`);
  assert.equal(put("甲\n乙", 0), `甲\n\n${fig}\n\n乙`);
  assert.equal(put("::: theorem\n甲\n\n乙\n:::\n丙", 2), `::: theorem\n甲\n\n乙\n:::\n\n${fig}\n\n丙`);
  assert.equal(put("```js\n甲\n```", 1), `\`\`\`js\n甲\n\`\`\`\n\n${fig}`);
  assert.equal(put(`${fig}\n`, 2), `${fig}\n\n${fig}\n`);
});

// ---------- 函数 ----------
const add = (lines, text, at) => { const r = addFormula(lines, text, at); assert.equal(r.error, undefined, `${text}：${r.error}`); ok(r.lines); return r.lines; };
test("写式子：自动起名字、整理写法、补参数", () => {
  assert.deepEqual(add([], "x^2 - ax + 1"), ["a = 1", "f(x) = x^2 - a x + 1"]);
  assert.deepEqual(add(["f(x) = x"], "y = 2x²"), ["f(x) = x", "g(x) = 2x^2"]);
  assert.deepEqual(add([], "a(x-1)^2 + |x|"), ["a = 1", "f(x) = a(x-1)^2 + abs(x)"]);
  assert.deepEqual(add([], "sin^2(2πx), x ≥ 0"), ["f(x) = sin(2 pi x)^2, x >= 0"]);
  assert.deepEqual(add([], "x^2/a^2 + y^2/b^2 = 1"), ["a = 1", "b = 1", "u: x^2/a^2 + y^2/b^2 = 1"]);
  assert.deepEqual(add([], "x + y = 1"), ["u: x + y = 1"]);
  assert.deepEqual(add([], "y = kx + 1"), ["k = 1", "u: y = k x + 1"]);
  assert.deepEqual(add([], "y = k/x"), ["k = 1", "f(x) = k/x"]);
  assert.deepEqual(add(["a = 1", "f(x) = a x"], "a = 3"), ["a = 3", "f(x) = a x"]);
  assert.deepEqual(add(["f(x) = x"], "f(x) + 1"), ["f(x) = x", "g(x) = f(x) + 1"]);
  assert.deepEqual(add([], "e^x"), ["f(x) = e^x"]);
});
test("写式子：字母和圆重名时圆改名；改已有的式子留着样式", () => {
  const lines = ["O = (0, 0)", "c = circle(O, 1) {red}", "P = on(c, 40deg)", "D = w.c"];
  assert.deepEqual(addFormula(lines.slice(0, 3), "x^2 + bx + c").lines,
    ["O = (0, 0)", "d = circle(O, 1) {red}", "P = on(d, 40deg)", "b = 1", "c = 1", "f(x) = x^2 + b x + c"]);
  assert.deepEqual(rename(["a = w.c", "seg(c, c_1)", 'text(c, "c")', "c = c + 1 {away=c}"], "c", "k"), ["a = w.c", "seg(k, c_1)", 'text(k, "c")', "k = k + 1 {away=c}"]);
  assert.deepEqual(add(["f(x) = x {red}", "A = root(f, 0)"], "k x - 1", 0), ["k = 1", "f(x) = k x - 1 {red}", "A = root(f, 0)"]);
});
test("写式子：写错了说原因，不改图", () => {
  const err = (t, l = []) => addFormula(l, t).error;
  assert.match(err("x^2 + y"), /方程/);
  assert.match(err("sinx"), /sin\(x\)/);
  assert.match(err("f(x) = x", ["f(x) = 1"]), /已经有了/);
  assert.match(err("x^2 + y^2 = -1"), /没有实数解/);
  assert.match(err("x +"), /不完整/);
  assert.ok(err(""));
});
test("函数列表：种类、滑块范围、公式排版", () => {
  const lines = ["a = 1.5 {min=0 max=2}", "b = 12", "f(x) = x^2/2, 0 <= x <= 2 {red hide}", "u: x^2/4 + y^2 = 1", "A = (0, 0)", "plot(sin(x)^2)"];
  const rows = formulaRows(lines);
  assert.deepEqual(rows.map(r => r.kind), ["num", "num", "fn", "eq", "plot"]);
  assert.deepEqual([rows[0].min, rows[0].max, rows[0].step, rows[1].max, rows[2].hidden], [0, 2, 0.02, 24, true]);
  assert.equal(formulaTex(rows[2]), "f(x) = \\frac{x^{2}}{2},\\ 0 \\le x \\le 2");
  assert.equal(formulaTex(rows[3]), "\\frac{x^{2}}{4} + y^{2} = 1");
  assert.equal(formulaTex(rows[4]), "y = \\sin^{2}\\left(x\\right)");
  assert.equal(setNumber(lines[0], 0.3), "a = 0.3 {min=0 max=2}");
  assert.equal(setRange(lines[1], { min: 0, max: 20 }), "b = 12 {min=0 max=20}");
});
test("曲线：吸附零点、极值点、交点，沿曲线拖动", () => {
  const lines = ["f(x) = x^2 - 2", "u: x^2/4 + y^2 = 1"], s = readScene(lines), at = p => snap(s, p, U).make("P");
  assert.match(at({ x: 1.44, y: 0.03 }), /^P = root\(f, 1\.414\d*\)$/);
  assert.equal(at({ x: 0.02, y: -1.97 }), "P = extremum(f, 0)");
  assert.equal(at({ x: 2.2, y: 2.85 }), "P = on(f, 2.2)");
  assert.equal(at({ x: 2.03, y: 0.01 }), "P = near(u, (2, 0.01))".replace("0.01", at({ x: 2.03, y: 0.01 }).match(/, ([^,]+)\)\)$/)[1]));
  const x = at({ x: 1.6, y: 0.6 });
  assert.match(x, /^P = intersect\(f, u, \(1\.6\d*, 0\.5\d*\)\)$/);
  ok([...lines, x]);
  const all = [...lines, "P = on(f, 1)", "Q = near(u, (0, 3))"], t = readScene(all);
  assert.equal(dragger(all, t, t.things.find(o => o.line === 2))({ x: 2.03, y: 2.2 }, U, .5), "P = on(f, 2)");
  assert.match(dragger(all, t, t.things.find(o => o.line === 3))({ x: 5, y: 0 }, U), /^Q = near\(u, \(2, 0\)\)$/);
  assert.equal(specialLines(s, s.curves[0], "root", namer(lines).name).length, 2);
  assert.equal(crossLines(s, s.curves[0], s.curves[1], namer(lines).name).length, 4);
  assert.equal(endless(lines), true);
  assert.equal(endless(["f(x) = x, 0 <= x <= 1"]), false);
});

test("拖参数：零点、交点跟着原来的那个走", () => {
  let lines = ["a = 1", "f(x) = x^2 - a x - 1", "P = root(f, -0.618)", "Q = root(f, 1.618)", "l: y = x", "R = intersect(f, l, (2.41, 2.41))", "c = circle((0, 0), 1)", "S = intersect(c, l, 2)"];
  for (let a = 1.25; a <= 5; a += .25) lines = follow(lines, readScene(lines), U).map((s, i) => i ? s : setNumber(s, a));
  ok(lines);
  const v = evaluate(lines.join("\n")).vars;
  assert.ok(Math.abs(v.get("P").x - (5 - Math.sqrt(29)) / 2) < 1e-9 && Math.abs(v.get("Q").x - (5 + Math.sqrt(29)) / 2) < 1e-9);
  assert.ok(Math.abs(v.get("R").x - (3 + Math.sqrt(10))) < 1e-9);
  assert.equal(lines[7], "S = intersect(c, l, 2)");
});

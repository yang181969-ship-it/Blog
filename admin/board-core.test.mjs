// 画板核心（admin/board-core.js）的测试：跟着 npm run test:figure 跑
import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../scripts/figure.mjs";
import {
  readScene, snap, hit, TOOLS, namer, crossLines, dragger, removeLine, readStyle, writeStyle, readText, writeText, setView, hasView, placeFigure,
} from "./board-core.js";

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
    const n = { pt: 0, line: 0 };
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
  assert.deepEqual(readStyle(raw), { color: "red", weight: "thick", dash: "", faint: false, fill: "red/0.1", nolabel: false, label: "$c {k}$" });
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

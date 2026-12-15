// 作图按钮（admin/figure-tools.js）的测试：跟着 npm run test:figure 跑
import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../scripts/figure.mjs";
import { FIGURE_TOOLS, figureTool, findFigure, insertAt } from "./figure-tools.js";

const plain = t => t.replace(/#\{(?:\d+:)?([^{}]*)\}/g, "$1");
const use = (id, code) => { const r = figureTool(id, code, code.length); assert.ok(r.template, r.error); return plain(r.template); };
const ok = code => assert.deepEqual(evaluate(code.join("\n")).errors, [], code.join("\n"));

test("空白的图里点任何按钮（除了交点）都能画", () => {
  for (const [id] of FIGURE_TOOLS) {
    if (id === "intersect") { assert.ok(figureTool(id, [], 0).error); continue; }
    ok(use(id, []).split("\n"));
  }
});

test("把所有按钮连着点两遍：没有错误，名字不重复", () => {
  const code = [];
  for (const [id] of [...FIGURE_TOOLS, ...FIGURE_TOOLS]) {
    const r = figureTool(id, code, code.length);
    if (r.template) code.push(...plain(r.template).split("\n"));
    else assert.equal(id, "intersect");
    ok(code);
  }
  const names = code.map(l => /^([A-Za-z]\w*'*) =/.exec(l)?.[1]).filter(Boolean);
  assert.equal(new Set(names).size, names.length);
});

test("参数用最近的点，不够的先补自由点", () => {
  assert.equal(use("circle", []), "O = (-1, 0)\nA = (1, 0)\nc = circle(O, A)");
  assert.equal(use("seg", ["A = (0, 0)", "B = (1, 0)", "C = (0, 1)"]), "l = seg(B, C)");
  assert.match(use("seg", ["A = (0, 0)"]), /^B = \(.*\)\nl = seg\(A, B\)$/);
  const tri = use("polygon", ["A = (-1, 0)", "B = (1, 0)"]).split("\n");
  assert.ok(Math.abs(Number(/, (-?[\d.]+)\)/.exec(tri[0])[1])) > 0.1, "补的点不和 A、B 共线");
  assert.equal(use("perp", ["A = (0, 0)", "B = (1, 0)", "P = (0, 1)", "l = line(A, B)"]), "m = perp(P, l)");
  assert.equal(use("rotate", ["O = (0, 0)", "A = (1, 0)"]), "A' = rotate(A, O, 60deg)");
});

test("交点：第一个已经有了就给第二个；没起名字的圆直接引用；不相交时说明原因", () => {
  const code = ["A = (-1, 0)", "B = (1, 0)", "c = circle(A, B)", "d = circle(B, A) {faint}"];
  assert.equal(use("intersect", code), "P = intersect(c, d, 1)");
  code.push(use("intersect", code));
  assert.equal(use("intersect", code), "Q = intersect(c, d, 2)");
  code.push(use("intersect", code));
  assert.match(figureTool("intersect", code, code.length).error, /已经有点/);
  assert.equal(use("intersect", ["O = (0, 0)", "circle(O, 1) {red}", "l = line(O, (1, 1))"]), "P = intersect(circle(O, 1), l, 1)");
  assert.match(figureTool("intersect", ["O = (0, 0)", "c = circle(O, 1)", "d = circle(O, 2)"], 3).error, /没有相交/);
});

test("只用前面作出来的东西，但名字避开后面的", () => {
  const code = ["A = (0, 0)", "B = (1, 0)", "M = mid(A, B)", "C = (0, 1)"];
  assert.equal(plain(figureTool("mid", code, 2).template), "N = mid(A, B)");
});

test("找到光标所在的插图、插入的位置", () => {
  const doc = ["文字", "::: figure 名称", "```figure", "A = (0, 0)", "for k in 1..2:", "  P_k = (k, 1)", "", "```", ":::", "", "````markdown", "```figure", "```", "````"];
  for (const i of [1, 2, 3, 7, 8]) assert.deepEqual(findFigure(doc, i), { open: 2, close: 7 });
  for (const i of [0, 9, 11]) assert.equal(findFigure(doc, i), null);
  const fig = { open: 2, close: 7 };
  assert.deepEqual(insertAt(doc, fig, 3), { line: 4, replace: false });
  assert.deepEqual(insertAt(doc, fig, 4), { line: 6, replace: false });   // 不拆开循环体
  assert.deepEqual(insertAt(doc, fig, 1), { line: 6, replace: true });
  assert.deepEqual(insertAt(["```figure", "```"], { open: 0, close: 1 }, 0), { line: 1, replace: false });
});

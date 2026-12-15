// ============================================================
// 作图按钮（像简化的几何画板）：光标在插图代码里时，编辑器下面出现一排按钮，点一下在代码里加一行
//   这里只算「加什么、加在哪」，不碰编辑器（admin.js 调用；测试 admin/figure-tools.test.mjs，跟着 npm run test:figure 跑）
//   参数自动填最近作出来的点、线、圆；不够就先补自由点。新对象自动取没用过的名字
//   返回的 template 是 CodeMirror 片段：#{1:A} 是空位，Tab 跳到下一个
// ============================================================
import { evaluate, bounds } from "../scripts/figure.mjs";

// [id, 按钮文字, 提示, 放在「更多」里]
export const FIGURE_TOOLS = [
  ["point", "点", "自由点：A = (x, y)，预览里可以拖动"],
  ["mid", "中点", "mid(A, B)"],
  ["intersect", "交点", "intersect(a, b, n)：最近两条相交的线、圆的交点"],
  ["seg", "线段", "seg(A, B)"],
  ["line", "直线", "line(A, B)"],
  ["ray", "射线", "ray(A, B)"],
  ["perp", "垂线", "perp(P, l)：过 P 作 l 的垂线"],
  ["parallel", "平行线", "parallel(P, l)：过 P 作 l 的平行线"],
  ["circle", "圆", "circle(O, A)：以 O 为圆心、经过 A"],
  ["polygon", "多边形", "polygon(A, B, C)"],
  ["step", "步骤", "step 说明：作图动画的下一步"],
  ["foot", "垂足", "foot(P, l)", true],
  ["bisector", "角平分线", "bisector(A, B, C)：∠ABC", true],
  ["perpbisector", "垂直平分线", "perpbisector(A, B)", true],
  ["circle3", "过三点的圆", "circle(A, B, C)", true],
  ["arc", "圆弧", "arc(O, A, B)：从 A 逆时针到 OB", true],
  ["rotate", "旋转", "rotate(P, O, 60deg)", true],
  ["reflect", "轴对称", "reflect(P, l)", true],
  ["incenter", "内心", "incenter(A, B, C)", true],
  ["circumcenter", "外心", "circumcenter(A, B, C)", true],
  ["orthocenter", "垂心", "orthocenter(A, B, C)", true],
  ["centroid", "重心", "centroid(A, B, C)", true],
  ["text", "文字", 'text(P, "文字")', true],
  ["dim", "尺寸线", 'dim(A, B, d, "$a$")', true],
  ["fn", "函数图像", "f(x) = x^2", true],
  ["eq", "方程曲线", "u: x^2/4 + y^2 = 1", true],
  ["axes", "坐标轴", "axes {ticks=1}", true],
  ["view", "画面范围 / 换镜头", "view xmin xmax ymin ymax；写在 step 后面就是从这一步起换镜头", true],
];

// 光标（第 cursor 行，从 0 数）在哪个插图里：返回 ```figure 和结尾 ``` 的行号。
// 光标在 ::: figure 那一行、结尾的 ::: 上也算；````markdown 里展示的代码不算
export function findFigure(lines, cursor) {
  let fence = null, block = null, found = null;
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    if (fence) {
      if (new RegExp(`^\\s*${fence.mark[0]}{${fence.mark.length},}\\s*$`).test(text)) {
        if (fence.figure) {
          const hit = { open: fence.at, close: i };
          if (cursor >= fence.at && cursor <= i) return hit;
          if (block !== null) found = hit;
        }
        fence = null;
      }
      continue;
    }
    const m = /^\s*(`{3,}|~{3,})\s*(\S*)/.exec(text);
    if (m) { fence = { mark: m[1], figure: m[2] === "figure", at: i }; continue; }
    if (/^:::\s*figure\b/.test(text)) { block = i; found = null; }
    else if (block !== null && /^:::\s*$/.test(text)) {
      if (found && cursor >= block && cursor <= i) return found;
      block = null;
    }
    if (i > cursor && block === null) return null;
  }
  return null;
}

const isLine = v => v && (v.t === "line" || v.t === "seg" || v.t === "ray");
const isCurve = v => isLine(v) || (v && (v.t === "circ" || v.t === "arc"));
const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const offLine = (p, l) => {
  const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y;
  return Math.abs((p.x - l.a.x) * dy - (p.y - l.a.y) * dx) / Math.hypot(dx, dy) > 1e-6;
};
const bare = line => line.replace(/(^|\s)#.*$/, "").trim();

// 已经作出来的东西，按出现的顺序：{ expr: 怎么引用它, v }。没起名字的线、圆直接引用它的写法
function objects(code) {
  const { vars, items, opts } = evaluate(code.join("\n"));
  const named = [], seen = new Set();
  code.forEach((raw, i) => {
    const text = bare(raw);
    if (!text || /^\s/.test(raw) || /^(for|step|view|size|axes)\b/.test(text)) return;
    const name = /^([A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)?'*)\s*=(?!=)/.exec(text)?.[1];
    if (name) {
      if (vars.has(name) && !seen.has(name)) { seen.add(name); named.push({ expr: name, v: vars.get(name) }); }
      return;
    }
    const item = items.find(it => it.line === i && !it.name && isCurve(it.obj));
    const expr = text.replace(/\s*\{[^{}]*\}$/, "");
    if (item && !seen.has(expr)) { seen.add(expr); named.push({ expr, v: item.obj }); }
  });
  // 循环里作出来的（P_0、P_1……）放在最前面：要用时自己改
  const rest = [...vars].filter(([n]) => !seen.has(n)).map(([expr, v]) => ({ expr, v }));
  return { list: [...rest, ...named], items, opts };
}

const FREE = "ABCDEFGKLNPQRSTUVW".split("");
export const NAMES = {
  free: FREE, cross: ["P", "Q", "R", "S", "T", "U", "V", "W"], mid: ["M", "N", "K", "L"], foot: ["H", "D", "E", "F"],
  incenter: ["I"], circumcenter: ["O"], orthocenter: ["H"], centroid: ["G"],
  line: ["l", "m", "n", "p", "q", "s"], circ: ["c", "d", "w", "v"],
  fn: ["f", "g", "h"], eq: ["u", "v", "w", "z"],
};
const num = v => String(+v.toFixed(2));

// 代码里用过的全部名字（包括循环里的 P_0、P_1……）
export function usedNames(code) {
  const used = new Set(evaluate(code.join("\n")).vars.keys());
  for (const raw of code) { const m = /^\s*(?:for\b.*?:\s*)?([A-Za-z]\w*'*)\s*(?:\(\s*\w+\s*\)\s*)?[=:]/.exec(raw); if (m) used.add(m[1]); }
  return used;
}
// 取一个没用过的名字：先按顺序挑，挑完了加下标
export function freshName(prefs, used) {
  let name = prefs.find(n => !used.has(n));
  for (let i = 1; !name; i++) if (!used.has(`${prefs[0]}_${i}`)) name = `${prefs[0]}_${i}`;
  used.add(name);
  return name;
}
// 变换得到的点叫原来的名字加一撇：A → A'
export function primedName(name, used) {
  if (!/^[A-Za-z]\w*'*$/.test(name)) return freshName(NAMES.free, used);
  do name += "'"; while (used.has(name));
  used.add(name);
  return name;
}

// code：插图代码的全部行；at：新内容前面有几行。返回 { template } 或 { error }
export function figureTool(id, code, at) {
  const here = objects(code.slice(0, at));
  const used = usedNames(code);
  const before = [];   // 先补上的自由点、直线
  const points = here.list.filter(o => o.v?.t === "pt");
  const lines = here.list.filter(o => isLine(o.v));

  const fresh = prefs => freshName(prefs, used), primed = name => primedName(name, used);
  // 新自由点放在画面里离已有的点远一点的地方
  function spot(ok = () => true) {
    let [x0, x1, y0, y1] = here.opts.scenes.at(-1)?.view || here.opts.view || (here.items.length ? bounds(here.items) : [-2, 2, -1.5, 1.5]);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    if (x1 - x0 < 1) { x0 = cx - 2; x1 = cx + 2; }
    if (y1 - y0 < (x1 - x0) / 2) { y0 = cy - (x1 - x0) * .375; y1 = cy + (x1 - x0) * .375; }
    const all = [[-.5, 0], [.5, 0], [.1, .6], [-.3, -.6], [.6, .6], [-.7, .5], [.7, -.5], [0, -.2], [-.8, -.4], [.85, .2]]
      .map(([a, b]) => ({ x: +num(cx + a * (x1 - x0) / 2), y: +num(cy + b * (y1 - y0) / 2) })).filter(ok);
    // 不和最近两个点共线（不然接着作圆、三角形会退化）
    const [p1, p2] = points.slice(-2).map(o => o.v);
    const free = p => !p2 || gap(p1, p2) < 1e-9 || offLine(p, { a: p1, b: p2 });
    const far = p => Math.min(Infinity, ...points.map(q => gap(p, q.v)));
    return all.find(p => free(p) && far(p) > (x1 - x0) * .12) || all.sort((p, q) => far(q) - far(p))[0];
  }
  function newPoint(prefs = NAMES.free, ok) {
    const p = spot(ok), name = fresh(prefs);
    before.push(`${name} = (${num(p.x)}, ${num(p.y)})`);
    const o = { expr: name, v: { t: "pt", ...p } };
    points.push(o);
    return o;
  }
  // 最近的 n 个点（不重合）；不够就补
  function lastPoints(n, centre) {
    const pick = [];
    for (let i = points.length - 1; i >= 0 && pick.length < n; i--) {
      if (!pick.some(q => gap(q.v, points[i].v) < 1e-9)) pick.unshift(points[i]);
    }
    while (pick.length < n) pick.push(newPoint(centre && !points.length ? ["O", ...NAMES.free] : NAMES.free));
    return pick.map(o => o.expr);
  }
  // 一条直线和线外一点；还没有直线就用点作一条
  function pointAndLine() {
    let l = lines.at(-1);
    if (!l) {
      const all = lastPoints(points.length >= 3 ? 3 : 2);
      const [a, b] = all.map(e => points.find(p => p.expr === e));
      l = { expr: fresh(NAMES.line), v: { t: "line", a: a.v, b: b.v } };
      before.push(`${l.expr} = line(${a.expr}, ${b.expr})`);
    }
    const p = points.findLast(o => offLine(o.v, l.v)) || newPoint(["P", ...NAMES.free], q => offLine(q, l.v));
    return [p.expr, l.expr];
  }
  // name = f(参数)：每个参数一个空位
  const call = (name, f, args) => ({ template: [...before, `${name ? name + " = " : ""}${f}(${args.map((a, i) => `#{${i + 1}:${a}}`).join(", ")})`].join("\n") });

  switch (id) {
    case "point": { newPoint(); return { template: before.join("\n") + "#{}" }; }
    case "mid": { const a = lastPoints(2); return call(fresh(NAMES.mid), "mid", a); }
    case "seg": case "line": case "ray": { const a = lastPoints(2); return call(fresh(NAMES.line), id, a); }
    case "perpbisector": { const a = lastPoints(2); return call(fresh(NAMES.line), id, a); }
    case "bisector": { const a = lastPoints(3); return call(fresh(NAMES.line), id, a); }
    case "perp": case "parallel": { const a = pointAndLine(); return call(fresh(NAMES.line), id, a); }
    case "foot": { const a = pointAndLine(); return call(fresh(NAMES.foot), id, a); }
    case "reflect": { const a = pointAndLine(); return call(primed(a[0]), id, a); }
    case "rotate": { const [o, p] = lastPoints(2, true); return call(primed(p), id, [p, o, "60deg"]); }
    case "circle": { const a = lastPoints(2, true); return call(fresh(NAMES.circ), id, a); }
    case "circle3": { const a = lastPoints(3); return call(fresh(NAMES.circ), "circle", a); }
    case "arc": { const a = lastPoints(3, true); return call(fresh(NAMES.circ), id, a); }
    case "polygon": { const a = lastPoints(3); return call("", id, a); }
    case "incenter": case "circumcenter": case "orthocenter": case "centroid": { const a = lastPoints(3); return call(fresh(NAMES[id]), id, a); }
    case "intersect": return cross();
    case "text": { const p = spot(); return { template: `text((${num(p.x)}, ${num(p.y)}), "#{1:文字}")` }; }
    case "dim": {
      const a = lastPoints(2), [p, q] = a.map(e => points.find(o => o.expr === e).v);
      return call("", id, [...a, num(-Math.max(.01, gap(p, q) * .15)), '"$a$"']);
    }
    case "fn": return { template: `${fresh(NAMES.fn)}(x) = #{1:x^2}, #{2:-2} <= x <= #{3:2}` };
    case "eq": return { template: `${fresh(NAMES.eq)}: #{1:x^2/4 + y^2 = 1}` };
    case "axes": return { template: "axes {ticks=#{1:1}}" };
    case "view": return { template: "view " + bounds(here.items).map((v, i) => `#{${i + 1}:${num(v)}}`).join(" ") };
    case "step": return { template: "step #{1:说明}" };
  }
  return { error: `没有「${id}」这个工具` };

  // 交点：从最近的两条线、圆往前找，第一对相交的；已经有点的交点跳过（两个交点时给另一个）
  function cross() {
    const curves = here.list.filter(o => isCurve(o.v));
    let spare = null;
    for (let j = curves.length - 1; j > 0; j--) {
      for (let i = j - 1; i >= 0; i--) {
        const a = curves[i], b = curves[j], two = !(isLine(a.v) && isLine(b.v));
        for (const n of two ? [1, 2] : [1]) {
          const r = evaluate([...code.slice(0, at).filter(s => !/^\s*step\b/.test(s)), `zz = intersect(${a.expr}, ${b.expr}, ${n})`].join("\n")).vars.get("zz");
          if (!r) break;
          const hit = [a.expr, b.expr, ...(two ? [String(n)] : [])];
          if (!points.some(p => gap(p.v, r) < 1e-7)) return call(fresh(NAMES.cross), "intersect", hit);
          spare ||= hit;
        }
      }
    }
    return { error: spare ? "相交的地方都已经有点了" : curves.length < 2 ? "交点要先有两条线或圆" : "已有的线和圆没有相交的" };
  }
}

// 加在哪一行：光标在代码里就加在光标那行后面（空行直接用掉；循环体不拆开），否则加在代码末尾。
// 返回 { line, replace }：在第 line 行（正文行号）前面插入；replace 时把这一行（空行）换掉
export function insertAt(lines, { open, close }, cursor) {
  let i = cursor > open && cursor < close ? cursor : close - 1;
  if (i > open && !lines[i].trim()) return { line: i, replace: true };
  while (i + 1 < close && /^\s+\S/.test(lines[i + 1])) i++;
  return { line: i + 1, replace: false };
}

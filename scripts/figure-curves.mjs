// ============================================================
// 插图里的函数图像和方程曲线：取样、零点、极值、交点、最近点、切线（figure.mjs 调用；画板也用）
//   两种曲线：{ t: "curve", fn, dom } 是 y = fn(x)，dom = [a, b]（可以是 ±∞），范围外 fn 返回 NaN
//             { t: "curve", F } 是 F(x, y) = 0
//   都不先取样：画的时候才知道画面多大（sampleCurve），求交点、极值用函数本身算，和画面无关
//   「离哪儿最近的那个」代替「第几个」：无穷多个零点也说得清，参数变了也跟得住
// ============================================================
const pt = (x, y) => ({ t: "pt", x, y });
const ok = Number.isFinite;
export const isGraph = v => !!v && v.t === "curve" && !!v.fn;
export const isEquation = v => !!v && v.t === "curve" && !!v.F;
export const isFormula = v => isGraph(v) || isEquation(v);
const isLin = v => v && (v.t === "line" || v.t === "seg" || v.t === "ray");
const isCirc = v => v && (v.t === "circ" || v.t === "arc");
const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

// ---------- 一元：零点、极值 ----------
function bisect(h, a, b, ya) {
  for (let i = 0; i < 80; i++) {
    const m = (a + b) / 2, y = h(m);
    if (y === 0 || m === a || m === b) return m;
    if (y * ya > 0) a = m; else b = m;
  }
  return (a + b) / 2;
}
// 有定义和没定义的交界（sqrt(x) 的 0）：返回有定义那一侧
function edge(h, bad, good) {
  for (let i = 0; i < 60; i++) { const m = (bad + good) / 2; if (ok(h(m))) good = m; else bad = m; }
  const r = +good.toPrecision(12);
  return ok(h(r)) ? r : good;
}
// [a, b] 里 h 最小的地方（只有一个谷）
function valley(h, a, b) {
  const g = (Math.sqrt(5) - 1) / 2;
  let c = b - g * (b - a), d = a + g * (b - a), yc = h(c), yd = h(d);
  for (let i = 0; i < 70; i++) {
    if (yc < yd) { b = d; d = c; yd = yc; c = b - g * (b - a); yc = h(c); }
    else { a = c; c = d; yc = yd; d = a + g * (b - a); yd = h(d); }
  }
  return (a + b) / 2;
}
// h 在 [a, b] 里的零点：变号的、只碰一下的（x^2）、定义域边上的（sqrt(x)）。间断处的变号不算（tan、1/x）
export function zeros(h, a, b, n = 240) {
  const out = [], d = (b - a) / n;
  const add = x => { if (Math.abs(x) < 1e-9 && Math.abs(h(0)) < 1e-9) x = 0; if (!out.length || Math.abs(x - out.at(-1)) > 1e-7 * (1 + Math.abs(x))) out.push(x); };
  let x0 = a, y0 = h(a), px = NaN, py = NaN;
  for (let i = 1; i <= n; i++) {
    const x1 = i === n ? b : a + d * i, y1 = h(x1);
    if (y0 === 0) { if (!(py === 0 && y1 === 0)) add(x0); }
    else if (ok(y0) !== ok(y1)) {
      const e = ok(y0) ? edge(h, x1, x0) : edge(h, x0, x1), ye = h(e), y = ok(y0) ? y0 : y1;
      if (Math.abs(ye) < 1e-6 * (1 + Math.abs(y))) add(e);
      else if (ye * y < 0) { const r = bisect(h, e, ok(y0) ? x0 : x1, ye); if (Math.abs(h(r)) < 1e-6 * (1 + Math.abs(y))) add(r); }
    } else if (y0 * y1 < 0) {
      const r = bisect(h, x0, x1, y0);
      if (Math.abs(h(r)) < 1e-6 * (1 + Math.abs(y0) + Math.abs(y1))) add(r);
    } else if (py * y0 > 0 && y0 * y1 > 0 && Math.abs(y0) <= Math.abs(py) && Math.abs(y0) <= Math.abs(y1)) {
      const m = valley(x => Math.abs(h(x)), px, x1), near = +m.toPrecision(9);
      if (Math.abs(h(m)) < 1e-10 * (1 + Math.abs(py) + Math.abs(y1))) add(Math.abs(h(near)) <= Math.abs(h(m)) ? near : m);
    }
    px = x0; py = y0; x0 = x1; y0 = y1;
  }
  if (y0 === 0 && py !== 0) add(x0);
  return out;
}
// 极大、极小点的横坐标。间断、趋于无穷的地方不算
export function extrema(h, a, b, n = 240) {
  const out = [], d = (b - a) / n;
  let [x0, x1] = [a, a + d], [y0, y1] = [h(x0), h(x1)];
  for (let i = 2; i <= n; i++) {
    const x2 = a + d * i, y2 = h(x2);
    if (ok(y0) && ok(y1) && ok(y2) && (y1 - y0) * (y2 - y1) <= 0 && y0 !== y1) {
      const s = y1 > y0 ? -1 : 1;
      let m = valley(x => s * h(x), x0, x2);
      const near = +m.toPrecision(7);                       // 极值附近很平，最后几位是误差：1.00000002 → 1
      if (Math.abs(near - m) < 1e-6 * (1 + Math.abs(m)) && s * h(near) <= s * h(m) + 1e-12 * (1 + Math.abs(h(m)))) m = near;
      const size = Math.max(Math.abs(y0 - y1), Math.abs(y2 - y1)), e = (x2 - x0) * 1e-6, y = h(m);
      if (ok(y) && Math.abs(y - y1) <= 10 * size && [m - e, m + e].every(x => Math.abs(h(x) - y) <= .1 * size) &&
        (!out.length || m - out.at(-1) > d * .5)) out.push(m);
    }
    [x0, x1, y0, y1] = [x1, x2, y1, y2];
  }
  return out;
}
// 从 x0 往两边一圈圈找，返回最先找到的那一圈里的全部（find 是 zeros 或 extrema）
export function around(h, x0, find = zeros) {
  for (let R = 1e-3, r = 0; R < 300; r = R, R *= 4) {
    const s = (R - r) / 160;
    const got = r ? [...find(h, x0 - R, x0 - r + 2 * s, 160), ...find(h, x0 + r - 2 * s, x0 + R, 160)] : find(h, x0 - R, x0 + R, 160);
    if (got.length) return got;
  }
  return [];
}
const closest = (list, x) => list.reduce((best, v) => best === null || Math.abs(v - x) < Math.abs(best - x) ? v : best, null);
export const zeroNear = (f, x) => closest(around(f.fn, x), x);
export const extremumNear = (f, x) => closest(around(f.fn, x, extrema), x);

// ---------- 二元 ----------
export function grad(F, p) {
  const h = 1e-5 * (1 + Math.abs(p.x) + Math.abs(p.y));
  return pt((F(p.x + h, p.y) - F(p.x - h, p.y)) / (2 * h), (F(p.x, p.y + h) - F(p.x, p.y - h)) / (2 * h));
}
// 二次以下的方程：六个系数 a x² + b xy + c y² + d x + e y + f；不是就返回 null
export function quadratic(F) {
  const f = F(0, 0), px = F(1, 0), mx = F(-1, 0), py = F(0, 1), my = F(0, -1);
  const a = (px + mx) / 2 - f, d = (px - mx) / 2, c = (py + my) / 2 - f, e = (py - my) / 2, b = F(1, 1) - a - c - d - e - f;
  for (const [x, y] of [[2.3, -1.7], [-3.1, .6], [.37, 4.2], [-5.3, -2.9], [.11, .23]]) {
    const terms = [a * x * x, b * x * y, c * y * y, d * x, e * y, f];
    if (!(Math.abs(F(x, y) - terms.reduce((s, t) => s + t)) <= 1e-9 * (1 + terms.reduce((s, t) => s + Math.abs(t), 0)))) return null;
  }
  const big = Math.max(...[a, b, c, d, e, f].map(Math.abs));
  return Object.fromEntries(Object.entries({ a, b, c, d, e, f }).map(([k, v]) => [k, Math.abs(v) < 1e-12 * big ? 0 : v]));
}
// 椭圆的外接框 [x0, x1, y0, y1]；没有实点是 "empty"；不是椭圆是 null
export function ellipseBox({ a, b, c, d, e, f }) {
  const D = 4 * a * c - b * b;
  if (D <= 1e-12 * (a * a + b * b + c * c)) return null;
  const x = (b * e - 2 * c * d) / D, y = (b * d - 2 * a * e) / D, k = -(f + (d * x + e * y) / 2);
  if (k * a <= 0) return "empty";
  const w = Math.sqrt(4 * c * k / D), h = Math.sqrt(4 * a * k / D);
  return [x - w, x + w, y - h, y + h];
}

// 曲线写成 F(x, y) = 0；能用一个参数走遍的写成 at(t)
const asF = v => isEquation(v) ? v.F : isGraph(v) ? (x, y) => y - v.fn(x)
  : isLin(v) ? (x, y) => ((x - v.a.x) * (v.b.y - v.a.y) - (y - v.a.y) * (v.b.x - v.a.x)) / gap(v.a, v.b)
  : (x, y) => Math.hypot(x - v.c.x, y - v.c.y) - v.r;
function asPath(v, p) {
  if (isLin(v)) {
    const L = gap(v.a, v.b), dx = (v.b.x - v.a.x) / L, dy = (v.b.y - v.a.y) / L;
    return { at: t => pt(v.a.x + t * dx, v.a.y + t * dy), t0: (p.x - v.a.x) * dx + (p.y - v.a.y) * dy };
  }
  if (isCirc(v)) return { at: t => pt(v.c.x + v.r * Math.cos(t), v.c.y + v.r * Math.sin(t)), t0: Math.atan2(p.y - v.c.y, p.x - v.c.x), loop: true };
  if (isGraph(v)) return { at: t => pt(t, v.fn(t)), t0: p.x };
  return null;
}
function newton2(F, G, p) {
  let q = p;
  for (let i = 0; i < 40; i++) {
    const f = F(q.x, q.y), g = G(q.x, q.y), a = grad(F, q), b = grad(G, q), D = a.x * b.y - a.y * b.x;
    if (!ok(f) || !ok(g) || Math.abs(D) < 1e-14) return null;
    const dx = (f * b.y - g * a.y) / D, dy = (g * a.x - f * b.x) / D;
    q = pt(q.x - dx, q.y - dy);
    if (Math.hypot(dx, dy) < 1e-12 * (1 + Math.abs(q.x) + Math.abs(q.y))) return q;
    if (gap(q, p) > 1e4) return null;
  }
  const e = 1e-7;
  return Math.abs(F(q.x, q.y)) < e && Math.abs(G(q.x, q.y)) < e ? q : null;
}
const pathFirst = (f, g) => isLin(f) || (isCirc(f) && !isLin(g)) || (isGraph(f) && isEquation(g)) ? [f, g] : [g, f];
// f、g 离 p 最近的交点（至少一个是函数图像或方程曲线）；没有是 null
export function meetNear(f, g, p) {
  const best = list => list.filter(q => ok(q.x) && ok(q.y)).reduce((b, q) => !b || gap(q, p) < gap(b, p) ? q : b, null);
  const [one, other] = pathFirst(f, g), path = asPath(one, p);
  if (path) {
    const F = asF(other), h = t => { const q = path.at(t); return F(q.x, q.y); };
    return best((path.loop ? zeros(h, path.t0 - Math.PI, path.t0 + Math.PI, 720) : around(h, path.t0)).map(path.at));
  }
  const F = asF(f), G = asF(g);
  for (let R = .02; R < 60; R *= 3) {
    const got = [p];
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) got.push(pt(p.x + i * R / 3, p.y + j * R / 3));
    const q = best(got.map(s => newton2(F, G, s)).filter(q => q && gap(q, p) <= R * 1.5));
    if (q) return q;
  }
  return null;
}
// 画面里的全部交点，从左到右
export function meetAll(f, g, [x0, x1, y0, y1], n = 1600) {
  const mid = pt((x0 + x1) / 2, (y0 + y1) / 2), [one, other] = pathFirst(f, g), path = asPath(one, mid);
  let all = [];
  if (path) {
    const F = asF(other), h = t => { const q = path.at(t); return F(q.x, q.y); }, R = Math.hypot(x1 - x0, y1 - y0) / 2;
    const [a, b] = path.loop ? [path.t0 - Math.PI, path.t0 + Math.PI] : isGraph(one) ? [x0, x1] : [path.t0 - R, path.t0 + R];
    all = zeros(h, a, b, path.loop ? Math.max(n, 720) : n).map(path.at);
  } else {
    const F = asF(f), G = asF(g);
    const k = n > 400 ? 24 : 3;
    for (let i = 0; i <= k; i++) for (let j = 0; j <= k; j++) { const q = newton2(F, G, pt(x0 + (x1 - x0) * i / k, y0 + (y1 - y0) * j / k)); if (q) all.push(q); }
  }
  const e = (x1 - x0) * 1e-5;
  return all.filter((q, i) => q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1 && !all.slice(0, i).some(r => gap(r, q) < e)).sort((p, q) => p.x - q.x || p.y - q.y);
}
// 曲线上离 p 最近的点；reach：只在这么远以内找（画板判断鼠标有没有碰到）
export function nearestOn(v, p, reach = 0) {
  if (isGraph(v)) {
    const D = x => { const y = v.fn(x); return ok(y) ? (x - p.x) ** 2 + (y - p.y) ** 2 : NaN; };
    const up = D(p.x), list = reach ? [reach] : ok(up) ? [Math.sqrt(up) + 1e-9] : [1, 10, 100];
    for (const R of list) {
      const n = reach ? 24 : 400, d = 2 * R / n;
      let best = null;
      for (let i = 0; i <= n; i++) { const x = p.x - R + d * i, y = D(x); if (ok(y) && (!best || y < best.y)) best = { x, y }; }
      if (!best) continue;
      const m = valley(x => { const y = D(x); return ok(y) ? y : Infinity; }, best.x - d, best.x + d), x = D(m) <= best.y ? m : best.x;
      return pt(x, v.fn(x));
    }
    return null;
  }
  // 沿梯度走到曲线上，再沿切线往 p 靠，反复
  const go = s => {
    let q = s;
    for (let i = 0; i < 60; i++) {
      const f = v.F(q.x, q.y), g = grad(v.F, q), l2 = g.x * g.x + g.y * g.y;
      if (!ok(f) || !(l2 > 1e-24)) return null;
      const a = q, k = f / l2;
      q = pt(q.x - k * g.x, q.y - k * g.y);
      const t = ((p.x - q.x) * -g.y + (p.y - q.y) * g.x) / l2 * .5;
      if (i < 45) q = pt(q.x - t * g.y, q.y + t * g.x);
      if (gap(a, q) < 1e-12 * (1 + Math.abs(q.x) + Math.abs(q.y))) break;
      if (reach && gap(q, p) > 8 * reach) return null;
    }
    const f = v.F(q.x, q.y), g = grad(v.F, q);
    return Math.abs(f) <= 1e-8 * (1 + Math.hypot(g.x, g.y)) ? q : null;
  };
  const first = go(p);
  if (first || reach) return first;
  for (let R = .1; R < 100; R *= 3) {
    const got = [];
    for (let i = 0; i < 12; i++) { const q = go(pt(p.x + R * Math.cos(i * Math.PI / 6), p.y + R * Math.sin(i * Math.PI / 6))); if (q) got.push(q); }
    if (got.length) return got.reduce((b, q) => gap(q, p) < gap(b, p) ? q : b);
  }
  return null;
}
// 过曲线上离 p 最近的点（函数图像：横坐标相同的点）作切线：{ p, d } 切点和方向；作不出来是 null
export function tangentAt(v, p) {
  if (isCirc(v)) {
    const L = gap(v.c, p);
    if (L < 1e-12) return null;
    const x = (p.x - v.c.x) / L, y = (p.y - v.c.y) / L;
    return { p: pt(v.c.x + v.r * x, v.c.y + v.r * y), d: pt(-y, x) };
  }
  if (isGraph(v)) {
    const y = v.fn(p.x), h = 1e-5 * (1 + Math.abs(p.x)), a = v.fn(p.x - h), b = v.fn(p.x + h);
    const l = (y - a) / h, r = (b - y) / h, s = ok(l) && ok(r) ? (l + r) / 2 : ok(l) ? l : r;
    if (!ok(y) || !ok(s) || Math.abs(s) > 1e4 || (ok(l) && ok(r) && Math.abs(l - r) > .01 * (1 + Math.abs(s)))) return null;
    return { p: pt(p.x, y), d: pt(1, s) };
  }
  const q = nearestOn(v, p);
  if (!q) return null;
  const g = grad(v.F, q), L = Math.hypot(g.x, g.y);
  if (!(L > 1e-7)) return null;
  const k = g.y > 0 || (g.y === 0 && g.x < 0) ? 1 : -1;          // 方向朝右；竖直时朝上
  return { p: q, d: pt(k * g.y / L, -k * g.x / L) };
}

// ---------- 取样：画面 [x0, x1, y0, y1]，宽 640 ----------
const cache = new WeakMap();
export function sampleCurve(v, view) {
  if (v.parts) return v.parts;
  const key = view.join();
  if (cache.get(v)?.key !== key) {
    const px = (view[1] - view[0]) / 640;
    cache.set(v, { key, parts: (v.fn ? graphParts(v, view, px) : equationParts(v.F, view, px)).map(q => thin(q, px * .025)).filter(q => q.length > 1) });
  }
  return cache.get(v).parts;
}
function graphParts(v, [x0, x1, y0, y1], px) {
  const a = Math.max(x0, v.dom[0]), b = Math.min(x1, v.dom[1]), H = y1 - y0, parts = [[]];
  if (!(a < b)) return [];
  const at = x => { const y = v.fn(x); return pt(x, ok(y) ? Math.max(y0 - 2 * H, Math.min(y1 + 2 * H, y)) : y === Infinity ? y1 + 2 * H : y === -Infinity ? y0 - 2 * H : NaN); };
  let budget = 3000;                                                          // sin(1/x) 这样的不能一直分下去
  const cut = () => { if (parts.at(-1).length) parts.push([]); };
  // p 已经画了；接着画到 q。跳得太远就对半再看：变密了还是跳，就是断开的地方（tan、1/x、floor）
  function to(p, q, depth) {
    const bad = isNaN(p.y) || isNaN(q.y);
    if (bad && isNaN(p.y) && isNaN(q.y)) return;
    if (!bad && (Math.abs(p.y - q.y) < 12 * px || budget-- < 0)) { parts.at(-1).push(q); return; }
    if (depth > 22) { cut(); if (!isNaN(q.y)) parts.at(-1).push(q); return; }
    const m = at((p.x + q.x) / 2);
    to(p, m, depth + 1); to(m, q, depth + 1);
  }
  const n = Math.max(8, Math.ceil((b - a) / px / 1.5));
  let p = at(a);
  if (!isNaN(p.y)) parts[0].push(p);
  for (let i = 1; i <= n; i++) { const q = at(i === n ? b : a + (b - a) * i / n); to(p, q, 0); p = q; }
  return parts;
}
// 方格法：每个小方格看四角正负，曲线从变号的边穿过；交点在边上解准，再连成折线
function equationParts(F, [x0, x1, y0, y1], px) {
  const s = 4 * px, nx = Math.ceil((x1 - x0) / s) + 3, ny = Math.ceil((y1 - y0) / s) + 3;
  const X = i => x0 + (i - 1.3719) * s, Y = j => y0 + (j - 1.2843) * s;      // 错开一点，免得格点正好落在曲线上
  const V = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) V.push(F(X(i), Y(j)));
  const val = (i, j) => V[j * (nx + 1) + i];
  const pts = new Map(), links = new Map();
  function cross(i, j, up) {                                                 // 格点 (i, j) 往右或往上的那条边
    const key = 2 * (j * (nx + 1) + i) + up;
    if (pts.has(key)) return pts.get(key) && key;
    const a = val(i, j), b = up ? val(i, j + 1) : val(i + 1, j), h = up ? t => F(X(i), t) : t => F(t, Y(j));
    const [p, q] = up ? [Y(j), Y(j + 1)] : [X(i), X(i + 1)];
    let lo = p, hi = q, r = p;
    for (let k = 0; k < 26; k++) { r = (lo + hi) / 2; const y = h(r); if (y === 0) break; if (y * a > 0) lo = r; else hi = r; }
    const good = Math.abs(h(r)) <= 1e-3 * (Math.abs(a) + Math.abs(b));       // 变号但不经过 0：是断开的地方
    pts.set(key, good ? (up ? pt(X(i), r) : pt(r, Y(j))) : null);
    return good && key;
  }
  const link = (a, b) => { if (a === false || b === false || a === null || b === null) return; for (const [p, q] of [[a, b], [b, a]]) { if (!links.has(p)) links.set(p, []); links.get(p).push(q); } };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = [val(i, j), val(i + 1, j), val(i + 1, j + 1), val(i, j + 1)];
    if (!c.every(ok)) continue;
    const g = c.map(v => v >= 0), e = [];
    if (g[0] !== g[1]) e.push(cross(i, j, 0));
    if (g[1] !== g[2]) e.push(cross(i + 1, j, 1));
    if (g[2] !== g[3]) e.push(cross(i, j + 1, 0));
    if (g[3] !== g[0]) e.push(cross(i, j, 1));
    if (e.length === 2) link(e[0], e[1]);
    else if (e.length === 4) {
      if ((F((X(i) + X(i + 1)) / 2, (Y(j) + Y(j + 1)) / 2) >= 0) === g[0]) { link(e[0], e[1]); link(e[2], e[3]); }
      else { link(e[0], e[3]); link(e[1], e[2]); }
    }
  }
  const parts = [], left = k => links.get(k)?.length;
  const walk = start => {
    const out = [pts.get(start)];
    let k = start;
    while (left(k)) { const n = links.get(k).pop(), back = links.get(n); back.splice(back.indexOf(k), 1); out.push(pts.get(n)); k = n; }
    parts.push(out);
  };
  for (const k of links.keys()) if (left(k) === 1) walk(k);                  // 先走有头有尾的，剩下的是封闭的圈
  for (const k of links.keys()) while (left(k)) walk(k);
  return parts;
}
// 去掉几乎在直线上的点（误差不超过 tol）
function thin(q, tol) {
  if (q.length < 3) return q;
  const keep = new Uint8Array(q.length), todo = [[0, q.length - 1]];
  keep[0] = keep[q.length - 1] = 1;
  while (todo.length) {
    const [i, j] = todo.pop(), a = q[i], b = q[j], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
    let far = tol, at = -1;
    for (let k = i + 1; k < j; k++) {
      const d = L < tol ? gap(q[k], a) : Math.abs((q[k].x - a.x) * dy - (q[k].y - a.y) * dx) / L;
      if (d > far) { far = d; at = k; }
    }
    if (at > 0) { keep[at] = 1; todo.push([i, at], [at, j]); }
  }
  return q.filter((_, i) => keep[i]);
}

// 没写画面范围时，自动框图要用的范围。around：别的东西占的范围（没有是 null）
export function curveBox(v, around) {
  if (v.box) return v.box;
  const base = around || [-5, 5, -5, 5], w = Math.max(base[1] - base[0], 1e-6);
  if (v.fn) {
    const [a, b] = [ok(v.dom[0]) ? v.dom[0] : Math.min(base[0], ok(v.dom[1]) ? v.dom[1] - w : Infinity), ok(v.dom[1]) ? v.dom[1] : Math.max(base[1], ok(v.dom[0]) ? v.dom[0] + w : -Infinity)];
    const ys = [];
    for (let i = 0; i <= 480; i++) { const y = v.fn(a + (b - a) * i / 480); if (ok(y)) ys.push(y); }
    if (!ys.length) return null;
    let lo = Math.min(...ys), hi = Math.max(...ys);
    // 写了范围的整段都框住；没写范围、或者高得离谱（tan、1/x）就只框中间一段
    const whole = ok(v.dom[0]) && ok(v.dom[1]), lim = (b - a) * (whole ? 4 : 1);
    if (hi - lo > lim) {
      ys.sort((p, q) => p - q);
      const m = !whole && lo <= 0 && hi >= 0 ? Math.max(lo + (b - a) / 2, Math.min(hi - (b - a) / 2, 0)) : ys[ys.length >> 1];
      [lo, hi] = [Math.max(lo, m - (b - a) / 2), Math.min(hi, m + (b - a) / 2)];
    }
    return [a, b, lo, hi];
  }
  const view = [base[0] - w * .05, base[1] + w * .05, (base[2] + base[3]) / 2 - w * .55, (base[2] + base[3]) / 2 + w * .55];
  const all = sampleCurve(v, view).flat();
  return all.length ? [Math.min(...all.map(p => p.x)), Math.max(...all.map(p => p.x)), Math.min(...all.map(p => p.y)), Math.max(...all.map(p => p.y))] : null;
}

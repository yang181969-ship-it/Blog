// ============================================================
// 画板的函数列表（不碰页面；测试在 board-core.test.mjs）
//   输入框里的式子 → 插图代码（addFormula）：补名字、整理写法，没定义的字母自动加一行参数
//   代码 → 列表里的一行一行（formulaRows）、排好版的公式（formulaTex）
// ============================================================
import { evaluate, parseExpr, tokenize, BUILTINS, MATH_NAMES, CONSTS, FN, EQ } from "../scripts/figure.mjs";
import { isGraph, isEquation } from "../scripts/figure-curves.mjs";
import { NAMES, freshName, usedNames } from "./figure-tools.js";
import { boardSource, splitLine, joinLine, inLoop } from "./board-core.js";

const NAME = "[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)?'*";
const NUMBER = new RegExp(`^(${NAME})\\s*=\\s*(-?(?:\\d+(?:\\.\\d+)?|\\.\\d+))$`);
const GREEK = /^(alpha|beta|gamma|delta|epsilon|eta|theta|lambda|mu|rho|sigma|tau|phi|varphi|psi|omega)$/;

// 手写习惯 → 插图代码的写法：x² → x^2，× → *，|x| → abs(x)，sin^2(x) → sin(x)^2
export function tidy(text) {
  const sup = "⁰¹²³⁴⁵⁶⁷⁸⁹";
  return text.trim().replace(/[（）＋－＝，：]/g, c => "()+-=,:"["（）＋－＝，：".indexOf(c)])
    .replace(new RegExp(`[${sup}]+`, "g"), s => "^" + [...s].map(c => sup.indexOf(c)).join(""))
    .replace(/[−–]/g, "-").replace(/[×·∙]/g, "*").replace(/÷/g, "/").replace(/\*\*/g, "^").replace(/π/g, " pi ").replace(/θ/g, " theta ").replace(/≤/g, "<=").replace(/≥/g, ">=")
    .replace(/√\s*\(/g, "sqrt(").replace(/√\s*([A-Za-z0-9.]+)/g, "sqrt($1)")
    .replace(/\|([^|]+)\|/g, "abs($1)")
    .replace(/\b(sin|cos|tan|ln|log)\s*\^\s*(\d+)\s*(\((?:[^()]|\([^()]*\))*\))/g, "$1$3^$2")
    .replace(/\s+/g, " ").trim();
}
const idAt = /(?<![A-Za-z0-9_'.])[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)?'*/g;
// 连写的字母拆开：ax → a x，2pix → 2pi x。认识的名字、函数名开头的（sinx，交给报错）不动
function spread(s, known) {
  return s.replace(idAt, id => {
    if (known(id) || GREEK.test(id) || MATH_NAMES.some(f => f.length > 1 && id.startsWith(f))) return id;
    if (/^pi[a-z]{1,2}$/.test(id)) return "pi " + [...id.slice(2)].join(" ");
    return /^[a-z]{2,4}$/.test(id) ? [...id].join(" ") : id;
  });
}
// 给一个东西改名（引号里、样式里的字不动；w.c 的 c 是属性，也不动）
export function rename(lines, from, to) {
  const re = new RegExp(`(?<![A-Za-z0-9_'.])${from}(?![A-Za-z0-9_'(])`, "g");
  return lines.map(raw => {
    if (/^\s*step\b/.test(raw)) return raw;
    const l = splitLine(raw);
    return joinLine({ ...l, body: l.body.split(/("[^"]*")/).map((s, i) => i % 2 ? s : s.replace(re, to)).join("") });
  });
}

// 式子是不是 x 的一次式：字母先随便代个数试
function straight(text, known) {
  const s = spread(text, known), ids = [...new Set((s.match(idAt) || []).filter(id => id !== "x" && !BUILTINS.has(id) && !(id in CONSTS)))];
  const r = evaluate([...ids.map((id, i) => `${id} = ${(1.37 + i * .71).toFixed(2)}`), `zz: y = ${s}`].join("\n"));
  return r.vars.get("zz")?.t === "line";
}
// 加一个式子；at ≥ 0 时改第 at 行。返回 { lines, line, notes } 或 { error }
export function addFormula(lines, input, at = -1) {
  const scene = evaluate(boardSource(lines).join("\n")), vars = scene.vars, used = usedNames(boardSource(lines));
  const old = at >= 0 ? splitLine(lines[at]) : { body: "", style: "", comment: "" };
  const oldName = (FN.exec(old.body) || EQ.exec(old.body))?.[1] || "";
  let s = tidy(input);
  if (!s) return { error: "还没写式子" };
  const fnHead = FN.exec(s), arg = fnHead ? fnHead[2] : null;
  const known = id => id === "x" || id === "y" || id === arg || BUILTINS.has(id) || id in CONSTS || used.has(id);

  // 先定是哪一种，拆成「名字」和「式子」
  let name = "", head = "", body = s;
  const eqs = s.replace(/[<>]=/g, "  ").split("=").length - 1;
  const num = NUMBER.exec(s);
  if (num && num[1] !== "x" && num[1] !== "y") {
    const i = at >= 0 ? at : lines.findIndex(l => new RegExp(`^${num[1]}\\s*=`).test(l));
    if (i < 0 && used.has(num[1])) return { error: `「${num[1]}」已经是图里的东西，换个字母` };
    const line = i < 0 ? lines.length : i;
    return check([...lines.slice(0, line), joinLine({ ...(i < 0 ? { style: "", comment: "" } : splitLine(lines[i])), body: `${num[1]} = ${num[2]}` }), ...lines.slice(line + 1)], line, []);
  }
  if (fnHead) { name = fnHead[1]; head = `(${arg}) = `; body = fnHead[3]; }
  else if (!eqs) {
    if (/(?<![A-Za-z])y(?![A-Za-z(])/.test(s)) return { error: "带 y 的要写成方程，比如 x^2 + y^2 = 4" };
    head = "(x) = ";
  } else {
    const y = /^y\s*=\s*(.+)$/.exec(s), named = new RegExp(`^(${NAME})\\s*:\\s*(.+)$`).exec(s);
    // y = x^2 当函数 f(x)；y = 2x + 1、y = k x 当直线方程（次数不高于一次：没有 x^、函数、x 在分母或相乘）
    if (y && !/(?<![A-Za-z])y(?![A-Za-z])/.test(spread(y[1], known)) && !straight(y[1], known)) { head = "(x) = "; body = y[1]; }
    else if (named) { name = named[1]; head = ": "; body = named[2]; }
    else head = ": ";
  }
  body = spread(body, known);
  if (name && name !== oldName && used.has(name)) return { error: `「${name}」已经有了，换个名字，或者点它来改` };
  const isFn = head !== ": ";
  if (!name) name = oldName && (isFn ? isGraph(vars.get(oldName)) : !isGraph(vars.get(oldName))) ? oldName : freshName(isFn ? NAMES.fn : NAMES.eq, used);

  // 没定义的字母：加一行「a = 1」，列表里就有滑块。和线、圆重名时给线、圆改名
  let out = [...lines];
  const notes = [], params = [];
  let toks; try { toks = tokenize(body.replace(/[<>]=?|=/g, "+")); } catch (e) { return { error: e.message }; }
  toks.forEach((t, i) => {
    if (t.t !== "id" || t.v === arg || t.v === "x" || (!isFn && t.v === "y") || BUILTINS.has(t.v) || params.includes(t.v)) return;
    const v = vars.get(t.v), next = toks[i + 1]?.v;
    if (v === undefined) {
      if (t.v in CONSTS || !(/^[A-Za-z](_\w+)?$/.test(t.v) || GREEK.test(t.v))) return;
      params.push(t.v);
    } else if (typeof v === "object" && v.t !== "pt" && next !== "." && !(isGraph(v) && next === "(") && /^[a-z]$/.test(t.v)) {
      const to = freshName(isGraph(v) ? NAMES.fn : v.t === "circ" || v.t === "arc" ? NAMES.circ : isEquation(v) ? NAMES.eq : NAMES.line, used);
      out = rename(out, t.v, to);
      notes.push(`原来的 ${t.v} 改名叫 ${to}`);
      params.push(t.v);
    }
  });
  const line = at < 0 ? out.length : at;
  const text = joinLine({ ...old, body: name + head + body });
  return check([...out.slice(0, line), ...params.map(p => `${p} = 1`), text, ...out.slice(at < 0 ? line : line + 1)], line + params.length, notes);

  function check(next, n, notes) {
    const bad = evaluate(boardSource(next).join("\n")).errors.find(e => e.line === n + 1);
    return bad ? { error: bad.message } : { lines: next, line: n, notes };
  }
}

// 列表里的行：{ line, kind: fn | eq | plot | num, name, text（输入框里改的文字）, hidden, value, min, max, step }
export function formulaRows(lines) {
  return lines.flatMap((raw, line) => {
    if (inLoop(raw) || /^\s*(step|view|size|axes)\b/.test(raw)) return [];
    const { body, style } = splitLine(raw), hidden = /(^|\s)hide(\s|$)/.test(style);
    const num = NUMBER.exec(body);
    if (num && num[1] !== "x" && num[1] !== "y") {
      const opt = k => { const m = new RegExp(`(?:^|\\s)${k}=(-?[\\d.]+)`).exec(style); return m ? Number(m[1]) : null; };
      const value = Number(num[2]), far = Math.abs(value) > 5 ? Math.abs(value) * 2 : 5;
      const min = opt("min") ?? -far, max = opt("max") ?? far;
      return [{ line, kind: "num", name: num[1], value, min: Math.min(min, value), max: Math.max(max, value), step: opt("step") ?? nice((max - min) / 100) }];
    }
    const fn = FN.exec(body);
    if (fn) return [{ line, kind: "fn", name: fn[1], text: body, hidden }];
    if (/^(\w+'*\s*=\s*)?plot\(/.test(body)) return [{ line, kind: "plot", name: "", text: body, hidden }];
    const eq = EQ.exec(body);
    return eq ? [{ line, kind: "eq", name: eq[1] || "", text: eq[2], hidden }] : [];
  });
}
const nice = v => { const p = 10 ** Math.floor(Math.log10(v || 1)), m = v / p; return Number(((m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p).toPrecision(1)); };
// 滑块：改数值，或者改两头（写进样式里：a = 1 {min=0 max=2}）
export const setNumber = (raw, v) => { const l = splitLine(raw); return joinLine({ ...l, body: l.body.replace(/=\s*.*$/, `= ${+(+v).toFixed(6)}`) }); };
export function setRange(raw, patch) {
  const l = splitLine(raw), rest = l.style.split(/\s+/).filter(s => s && !Object.keys(patch).some(k => s.startsWith(k + "=")));
  return joinLine({ ...l, style: [...rest, ...Object.entries(patch).map(([k, v]) => `${k}=${v}`)].join(" ") });
}

// ---------- 排版 ----------
const TRIG = new Set(["sin", "cos", "tan", "ln", "log"]);
const idTex = s => { const [, b, sub, p] = /^([A-Za-z]+\d*)(?:_(\w+))?('*)$/.exec(s) || [null, s, "", ""]; return (GREEK.test(b) || b === "pi" ? `\\${b}` : b === "deg" ? "^\\circ" : b.length > 1 ? `\\mathrm{${b}}` : b) + (sub ? `_{${sub}}` : "") + p; };
const par = s => `\\left(${s}\\right)`;
const plus = n => (n.t === "bin" && (n.op === "+" || n.op === "-")) || n.t === "neg";
function tex(n) {
  switch (n.t) {
    case "num": return String(n.v);
    case "id": return idTex(n.v);
    case "neg": return "-" + (plus(n.a) ? par(tex(n.a)) : tex(n.a));
    case "prop": return `${tex(n.a)}.${n.k}`;
    case "tuple": return par([n.a, n.b, n.c].filter(Boolean).map(a => tex(a)).join(", "));
    case "call": {
      const a = n.args.map(tex).join(", ");
      if (n.f === "sqrt") return `\\sqrt{${a}}`;
      if (n.f === "abs") return `\\left|${a}\\right|`;
      if (n.f === "exp") return `e^{${a}}`;
      if (n.f === "floor") return `\\left\\lfloor ${a}\\right\\rfloor`;
      if (n.f === "ceil") return `\\left\\lceil ${a}\\right\\rceil`;
      return ({ sin: "\\sin", cos: "\\cos", tan: "\\tan", asin: "\\arcsin", acos: "\\arccos", atan: "\\arctan", ln: "\\ln", log: "\\lg", min: "\\min", max: "\\max" }[n.f] || idTex(n.f)) + par(a);
    }
    case "bin": {
      if (n.op === "/") return `\\frac{${tex(n.a)}}{${tex(n.b)}}`;
      if (n.op === "^") {
        if (n.a.t === "call" && TRIG.has(n.a.f)) return tex(n.a).replace(/^\\\w+/, f => `${f}^{${tex(n.b)}}`);
        return `${n.a.t === "num" || n.a.t === "id" || (n.a.t === "call" && n.a.f !== "exp") ? tex(n.a) : par(tex(n.a))}^{${tex(n.b)}}`;
      }
      if (n.op === "*") {
        const [a, b] = [n.a, n.b].map((k, i) => plus(k) && (i || k.t !== "neg") ? par(tex(k)) : tex(k));
        return a + (/^\d/.test(b) || (/\d$/.test(a) && b.startsWith("\\frac")) ? " \\cdot " : " ") + b;
      }
      return `${tex(n.a)} ${n.op} ${plus(n.b) ? par(tex(n.b)) : tex(n.b)}`;
    }
  }
  throw new Error("排不了");
}
export function formulaTex({ kind, text, name }, isNum) {
  const go = s => tex(parseExpr(s, isNum));
  const range = s => s.split(/(<=|>=|<|>|≤|≥)/).map((t, i) => i % 2 ? { "<=": "\\le", "≤": "\\le", ">=": "\\ge", "≥": "\\ge" }[t] || t : go(t)).join(" ");
  const cut = s => { const m = /^(.*),([^,()]*[<>≤≥].*)$/.exec(s); return m ? [m[1], `,\\ ${range(m[2])}`] : [s, ""]; };
  try {
    if (kind === "fn") { const [, f, v, rest] = FN.exec(text), [s, r] = cut(rest); return `${idTex(f)}(${idTex(v)}) = ${go(s)}${r}`; }
    if (kind === "plot") return `y = ${tex(parseExpr(text.replace(/^\w+'*\s*=\s*/, ""), isNum).args[0])}`;
    const [s, r] = cut(text), [a, b] = s.split("=");
    return `${go(a)} = ${go(b)}${r}`;
  } catch { return null; }
}

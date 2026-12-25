// 简单的公式 → 一行看得懂的文字：x^5+10x^3 → x⁵+10x³，\tan\frac{2\pi}{13} → tan(2π/13)
//   没写标题的杂题，浏览器标签、搜索里用它区分「解方程」和「解方程」。认不全的公式（矩阵、多行、没列在这里的命令）返回 ""，不写半截的
// 测试：scripts/problem.test.mjs
const SYMBOLS = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ",
  pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  infty: "∞", ldots: "…", dots: "…", cdots: "…", circ: "°", prime: "′", "{": "{", "}": "}", "%": "%",
};
const OPERATORS = {
  cdot: "·", times: "×", div: "÷", pm: "±", mp: "∓", le: "≤", leq: "≤", leqslant: "≤", ge: "≥", geq: "≥", geqslant: "≥", ne: "≠", neq: "≠", lt: "<", gt: ">",
  equiv: "≡", approx: "≈", in: "∈", notin: "∉", to: "→", mid: "|", iff: "⇔", implies: "⇒", bmod: " mod ", cap: "∩", cup: "∪", subset: "⊂",
};
const FUNCTIONS = new Set("sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh log ln lg exp gcd max min deg det".split(" "));
const DROP = new Set(["left", "right", "big", "Big", "bigl", "bigr", "Bigl", "Bigr", "displaystyle", "limits", ",", "!", ";", ":"]);
const SPACE = new Set([" ", "quad", "qquad"]);
const FONTS = new Set(["mathrm", "mathbf", "boldsymbol", "operatorname", "mathit"]);
const BB = { R: "ℝ", C: "ℂ", Q: "ℚ", Z: "ℤ", N: "ℕ", P: "ℙ" };
const SUP = Object.fromEntries([..."0123456789+−()ni"].map((c, i) => [c, [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁽⁾ⁿⁱ"][i]]));
const SUB = Object.fromEntries([..."0123456789+−()"].map((c, i) => [c, [..."₀₁₂₃₄₅₆₇₈₉₊₋₍₎"][i]]));
const ROOT = { "": "√", 3: "∛", 4: "∜" };

class Unreadable extends Error {}
const scripted = (table, s) => [...s].every(c => table[c]) ? [...s].map(c => table[c]).join("") : "";
const paren = s => `(${s})`;

function convert(src) {
  const tokens = src.match(/\\(?:[A-Za-z]+|[\s\S])|[\s\S]/g) || [];
  let i = 0;
  const skip = () => { while (/^\s$/.test(tokens[i] || "")) i++; };
  // 命令的参数：{…} 或紧跟着的一个记号
  function arg(raw = false) {
    skip();
    if (i >= tokens.length) throw new Unreadable();
    if (tokens[i] !== "{") return raw ? tokens[i++] : one();
    i++;
    if (!raw) return list("}");
    let s = "";
    while (tokens[i] !== "}") { if (i >= tokens.length || /^[\\${]/.test(tokens[i])) throw new Unreadable(); s += tokens[i++]; }
    i++;
    return s;
  }
  const operatorNext = () => { skip(); const t = tokens[i]; return t === undefined || /^[-+=<>.,;:)\]}|]$/.test(t) || (t[0] === "\\" && (has(OPERATORS, t.slice(1)) || SPACE.has(t.slice(1)) || t === "\\right")); };
  let fn = false;   // 前一个是 sin、log 这样的函数名
  function one() {
    const t = tokens[i++], after = fn;
    fn = false;
    if (t === "{") return list("}");
    if (t[0] !== "\\") {
      if (t === "-") return "−";
      if (t === "'") return "′";
      if (/^[\p{L}\p{N}+=<>()[\]|,.:;/!，。；：]$/u.test(t)) return (after && /[\p{L}\p{N}]/u.test(t) ? " " : "") + t;
      throw new Unreadable();
    }
    const name = t.slice(1);
    if (has(SYMBOLS, name)) return (after ? " " : "") + SYMBOLS[name];
    if (has(OPERATORS, name)) return OPERATORS[name];
    if (FUNCTIONS.has(name)) { fn = true; return (after ? " " : "") + name; }
    if (DROP.has(name)) { fn = after; if (/^(left|right)$/.test(name)) { skip(); if (tokens[i] === ".") i++; } return ""; }
    if (SPACE.has(name)) return " ";
    if (name === "text") return arg(true);
    if (name === "mathbb") { const s = BB[arg(true)]; if (!s) throw new Unreadable(); return s; }
    if (name === "pmod") return ` (mod ${arg()})`;
    if (FONTS.has(name)) return arg();
    if (/^[dt]?frac$/.test(name)) {
      const top = arg(), bottom = arg();
      const s = (/^[\p{L}\p{N}]+$/u.test(top) ? top : paren(top)) + "/" + (/^(\p{N}+|\p{L})$/u.test(bottom) ? bottom : paren(bottom));
      return after || !operatorNext() ? paren(s) : s;
    }
    if (name === "sqrt") {
      let n = "";
      skip();
      if (tokens[i] === "[") { i++; while (tokens[i] !== "]") { if (i >= tokens.length) throw new Unreadable(); n += tokens[i++]; } i++; }
      const inner = arg(), root = ROOT[n.trim()] || (scripted(SUP, n.trim()) && scripted(SUP, n.trim()) + "√");
      if (!root) throw new Unreadable();
      return (after ? " " : "") + root + (/^(\p{N}+|\p{L})$/u.test(inner) ? inner : paren(inner));
    }
    throw new Unreadable();
  }
  function list(end) {
    let s = "";
    for (;;) {
      skip();
      if (i >= tokens.length) { if (end) throw new Unreadable(); return s; }
      if (tokens[i] === end) { i++; return s; }
      if (tokens[i] === "^" || tokens[i] === "_") {
        const up = tokens[i++] === "^", was = fn;
        fn = false;
        const x = arg();
        fn = was;
        const small = scripted(up ? SUP : SUB, x);
        if (!small && !up && [...x].length > 1) throw new Unreadable();
        s += small || (up ? "^" : "_") + ([...x].length > 1 ? paren(x) : x);
      } else {
        const x = one();
        s += (/^[a-z]{2}/.test(x) && /\p{L}$/u.test(s) ? " " : "") + x;   // x cos y：函数名和前面的字母隔开
      }
    }
  }
  return list("");
}
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function readableTex(tex) {
  try { return convert(tex.trim()).replace(/\s+/g, " ").replace(/[\s.,;，。；]+$/, "").trim(); }
  catch (err) { if (err instanceof Unreadable) return ""; throw err; }
}

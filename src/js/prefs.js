/* 阅读设置：构建时内联进 <head>，在首屏绘制前执行，刷新时不会先闪出别的纸张或明暗。
   保存在 localStorage「blog-prefs」；读到的每一项都校验，存储不可用时按默认值正常显示。
   对外：window.blogPrefs.get() / set(patch) / reset()，变化时派发 prefs:change 事件。 */
(function () {
  var root = document.documentElement;
  var KEY = "blog-prefs";
  var DEFAULTS = { paper: "cotton", mode: "auto", size: 0, width: "standard" };
  var CHOICES = { paper: ["cotton", "graph"], mode: ["light", "dark", "auto"], width: ["narrow", "standard", "wide"], size: [-1, 0, 1, 2] };
  var WIDTH = { narrow: "44em", standard: "50em", wide: "57em" };
  var dark = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function valid(key, value) { return CHOICES[key].indexOf(value) !== -1; }
  function load() {
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { saved = {}; }
    var prefs = {};
    for (var k in DEFAULTS) prefs[k] = valid(k, saved[k]) ? saved[k] : DEFAULTS[k];
    return prefs;
  }
  var prefs = load();

  function apply() {
    var mode = prefs.mode === "auto" ? (dark && dark.matches ? "dark" : "light") : prefs.mode;
    root.setAttribute("data-mode", mode);
    root.setAttribute("data-paper", prefs.paper);
    root.style.setProperty("--fs-adj", prefs.size + "px");
    root.style.setProperty("--text-w", WIDTH[prefs.width]);
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* 只影响记忆，不影响显示 */ } }
  function changed() { apply(); save(); document.dispatchEvent(new CustomEvent("prefs:change", { detail: prefs })); }

  // 样式用：没有 JS 时补充的内容直接显示（_rnote.scss）
  //   app.js 没下载到、旧浏览器上中途出错时，补充点不开，也要当作没有 JS。app.js 是 defer 的，成不成功都在 DOMContentLoaded 之前
  root.classList.add("js");
  document.addEventListener("DOMContentLoaded", function () { if (!root.classList.contains("notes-ready")) root.classList.remove("js"); });
  apply();
  if (dark && dark.addEventListener) dark.addEventListener("change", function () { if (prefs.mode === "auto") changed(); });

  window.blogPrefs = {
    get: function () { var c = {}; for (var k in prefs) c[k] = prefs[k]; return c; },
    set: function (patch) { for (var k in patch) if (k in DEFAULTS && valid(k, patch[k])) prefs[k] = patch[k]; changed(); },
    reset: function () { for (var k in DEFAULTS) prefs[k] = DEFAULTS[k]; changed(); },
  };
})();

/* 预览页里的小助手：只在后台预览里加载（admin.mjs 插进页面），不会出现在网站上
   1. 更新：后台发来新渲染的页面，只替换正文里变了的段落，不整页刷新，滚动位置不动；
      目录或标题变了时，整页重新加载（网站的 app.js 在加载时记住了标题元素），加载后回到原来的位置
   2. 同步滚动：编辑器滚到第几行，预览跟到对应的段落；反过来也一样
   3. 预览里点站内链接不跳走（站外链接在新标签页打开）；双击段落，编辑器跳到那一行
   4. 插图：拖动自由点，编辑器里的坐标跟着改（见文末）
   5. 浏览模式（编辑板收起来）：和网站上一样，补充收起来，双击、拖动插图都不改编辑器
   和后台页面之间用 postMessage 通信（同源） */
(function () {
  "use strict";
  // 后台正在浏览模式（admin.js 的 setBrowse），或者是双文章里的一篇（compare.js）
  var browsing = !!sessionStorage.getItem("admin-browse") || /\/compare\/$/.test(location.pathname);
  document.documentElement.classList.toggle("is-preview", !browsing);   // 补充（::: note）在预览里展开，网站上点开才看得到
  var KEY = "admin-preview-scroll";
  var parentWin = window.parent;
  var origin = location.origin;
  var driven = 0;   // 最近一次「被编辑器带着滚动」的时间：这段时间里的滚动不回传，避免来回拉扯

  function post(msg) { parentWin.postMessage(msg, origin); }

  // ---------- 重新加载后回到原来的位置 ----------
  // 后台随后发来的 scrollTo / reveal（比如光标跟随）优先：之后就不再用存下的位置校正
  var steered = false;
  var saved = sessionStorage.getItem(KEY);
  if (saved !== null) {
    sessionStorage.removeItem(KEY);
    driven = Date.now() + 400;
    window.scrollTo(0, Number(saved));
    // 字体、公式排好后高度可能变，再校正一次
    document.fonts && document.fonts.ready.then(function () {
      if (steered) return;
      driven = Date.now() + 200; window.scrollTo(0, Number(saved));
    });
  }
  function reload() {
    sessionStorage.setItem(KEY, String(window.scrollY));
    location.reload();
  }

  // ---------- 更新 ----------
  // 比较的是「上一次的渲染结果」和「这一次的渲染结果」（都是服务器生成的原样 HTML），
  // 而不是页面现在的样子：网站的 app.js 会给目录加高亮、给标题加 tabindex 等，拿它们比会误判
  var prev = document.cloneNode(true);   // 这个脚本在 body 末尾、app.js（defer）之前执行，此刻页面还是原样
  var strip = function (s) { return s.replace(/ data-line="\d+"/g, ""); };
  var same = function (a, b) { return a.tagName === b.tagName && strip(a.outerHTML) === strip(b.outerHTML); };
  var hasHeading = function (el) { return el.matches("h1,h2,h3") || !!el.querySelector("h1[id],h2[id],h3[id]"); };
  var tocHtml = function (doc) {
    return Array.prototype.map.call(doc.querySelectorAll(".aside nav, #panel-toc"), function (n) { return n.outerHTML; }).join("");
  };
  var kidsOf = function (el) { return el ? Array.prototype.slice.call(el.children) : []; };

  function update(html) {
    var next = new DOMParser().parseFromString(html, "text/html");
    var prose = document.getElementById("prose");
    var oldProse = prev.getElementById("prose"), nextProse = next.getElementById("prose");
    if (!prose || !oldProse || !nextProse || next.body.className !== prev.body.className || tocHtml(next) !== tocHtml(prev)) return reload();

    // 第一次加上（或全部删掉）修订记录：右侧栏要重新准备
    var hasRev = function (doc) { return !!doc.querySelector("#rev-tpl"); };
    if (hasRev(next) !== hasRev(prev)) return reload();

    // 正文之外：分类、标题、日期、落款（article 里除正文以外的部分）、延伸阅读
    var live = kidsOf(document.querySelector("article"));
    var oldKids = kidsOf(prev.querySelector("article")), nextKids = kidsOf(next.querySelector("article"));
    if (live.length !== oldKids.length || nextKids.length !== oldKids.length) return reload();
    var a = kidsOf(oldProse), b = kidsOf(nextProse), liveProse = kidsOf(prose);
    if (liveProse.length !== a.length) return reload();

    // 正文：去掉头尾相同的段落，只替换中间变了的；变的部分涉及标题就整页重新加载
    var i = 0, j = 0;
    while (i < a.length && i < b.length && same(a[i], b[i])) i++;
    while (j < a.length - i && j < b.length - i && same(a[a.length - 1 - j], b[b.length - 1 - j])) j++;
    var removed = a.slice(i, a.length - j), added = b.slice(i, b.length - j);
    if (removed.concat(added).some(hasHeading)) return reload();

    document.title = next.title;
    for (var k = 0; k < live.length; k++) {
      if (live[k] !== prose && !same(oldKids[k], nextKids[k])) live[k].replaceWith(document.importNode(nextKids[k], true));
    }
    var after = document.querySelector(".main > .after");
    var oldAfter = prev.querySelector(".main > .after"), nextAfter = next.querySelector(".main > .after");
    if (after && !nextAfter) after.remove();
    else if (nextAfter && !after) document.querySelector("article").after(document.importNode(nextAfter, true));
    else if (after && !same(oldAfter, nextAfter)) after.replaceWith(document.importNode(nextAfter, true));

    // 没变的段落只更新行号
    for (var p = 0; p < i; p++) copyLine(liveProse[p], b[p]);
    for (var s = 1; s <= j; s++) copyLine(liveProse[liveProse.length - s], b[b.length - s]);
    var anchor = liveProse[liveProse.length - j] || null;
    liveProse.slice(i, liveProse.length - j).forEach(function (el) { el.remove(); });
    added.forEach(function (el) { prose.insertBefore(document.importNode(el, true), anchor); });
    prev = next;
    // 新放进来的插图：线宽、作图动画（网站的 app.js）
    if (window.blogFigures) window.blogFigures.init(document);
    if (window.blogFit) window.blogFit.init(document);
  }
  function copyLine(el, from) {
    var line = from.getAttribute("data-line");
    if (line === null) el.removeAttribute("data-line"); else el.setAttribute("data-line", line);
  }

  // ---------- 行号 ↔ 位置 ----------
  // 正文顶层段落和它们的起始行（代码块的行号在里面的 <code> 上）
  function blocks() {
    var prose = document.getElementById("prose");
    if (!prose) return [];
    return Array.prototype.map.call(prose.children, function (el) {
      var src = el.hasAttribute("data-line") ? el : el.querySelector("[data-line]");
      return src ? { el: el, line: Number(src.getAttribute("data-line")) } : null;
    }).filter(Boolean);
  }
  var top = function (el) { return el.getBoundingClientRect().top + window.scrollY; };
  var MARGIN = 24;

  // 源文件第 line 行（可以带小数）在预览页里的高度：落在哪一段，就按行数在这一段里按比例取
  function yForLine(line) {
    var list = blocks();
    if (!list.length) return null;
    if (line < list[0].line) return top(list[0].el) * Math.max(0, line) / Math.max(1, list[0].line);
    var k = 0;
    while (k + 1 < list.length && list[k + 1].line <= line) k++;
    var cur = list[k], nxt = list[k + 1];
    var y0 = top(cur.el);
    var y1 = nxt ? top(nxt.el) : y0 + cur.el.offsetHeight;
    var l1 = nxt ? nxt.line : cur.line + Math.max(1, Math.round(cur.el.offsetHeight / 28));
    return y0 + (y1 - y0) * Math.min(1, (line - cur.line) / Math.max(1, l1 - cur.line));
  }

  function scrollToLine(line, atBottom) {
    var y = yForLine(line);
    if (y === null) return;
    driven = Date.now() + 250;
    // 编辑器已经滚到底：预览也到底（预览比源文件高时，只对齐顶端会差一截）
    window.scrollTo(0, atBottom ? document.documentElement.scrollHeight : Math.max(0, y - MARGIN));
  }

  // 打字、移动光标时：光标所在的那段已经在视野里（上下各留 12%）就不动；
  // 不在就滚过去，放在和编辑器里光标差不多的高度（ratio：光标在编辑器可见区域里的比例）
  function reveal(line, ratio) {
    var y = yForLine(line);
    if (y === null) return;
    var h = window.innerHeight, rel = y - window.scrollY;
    if (rel > h * 0.12 && rel < h * 0.88) return;
    driven = Date.now() + 250;
    window.scrollTo(0, Math.max(0, y - ratio * h));
  }

  function lineAtTop() {
    var list = blocks();
    if (!list.length) return 0;
    var y = window.scrollY + MARGIN;
    if (y < top(list[0].el)) return list[0].line * Math.max(0, y) / Math.max(1, top(list[0].el));
    var k = 0;
    while (k + 1 < list.length && top(list[k + 1].el) <= y) k++;
    var cur = list[k], nxt = list[k + 1];
    var y0 = top(cur.el), y1 = nxt ? top(nxt.el) : y0 + cur.el.offsetHeight;
    var l1 = nxt ? nxt.line : cur.line + 1;
    return cur.line + (l1 - cur.line) * Math.min(1, (y - y0) / Math.max(1, y1 - y0));
  }

  window.previewLine = lineAtTop;   // 双文章换成源码时，停在同一行

  // 只有用户自己滚（滚轮、触摸、键盘、拖滚动条）才回传。内容变高变矮、出错重排、
  // 重新加载时浏览器自己调的滚动位置不算，否则编辑器会被带着跳（比如跳回顶部）。
  var userUntil = 0, held = false;
  function byUser() { userUntil = Date.now() + 700; }
  window.addEventListener("wheel", byUser, { passive: true });
  window.addEventListener("touchmove", byUser, { passive: true });
  window.addEventListener("keydown", function (e) {
    if (/^(PageUp|PageDown|ArrowUp|ArrowDown|Home|End| )$/.test(e.key)) byUser();
  });
  window.addEventListener("mousedown", function () { held = true; });
  window.addEventListener("mouseup", function () { held = false; byUser(); });

  var ticking = false;
  window.addEventListener("scroll", function () {
    if (Date.now() < driven || ticking) return;
    if (!held && Date.now() > userUntil) return;
    ticking = true;
    requestAnimationFrame(function () { ticking = false; post({ type: "preview:scroll", line: lineAtTop() }); });
  }, { passive: true });

  // 进出浏览模式（后台直接调用）：relayout 是后台改版面，前后读到的地方不变
  window.previewBrowse = function (on, relayout) {
    // 屏幕最上面的那一小段（长的证明往里找）；它在补充里、被收起来了，就用外面那一层
    var at = document.querySelector("article") || document.body, kid;
    var shown = function (el) { var r = el.getBoundingClientRect(); return r.height && r.bottom > MARGIN; };
    while (at.offsetHeight > 200 && (kid = Array.prototype.find.call(at.children, shown))) at = kid;
    var from = at.getBoundingClientRect().top, atTop = window.scrollY < 8;
    var back = function () {
      while (!at.getClientRects().length && at.parentElement) { at = at.parentElement; from = MARGIN; }
      driven = Date.now() + 250;
      if (atTop) window.scrollTo(0, 0); else window.scrollBy(0, at.getBoundingClientRect().top - from);
    };
    browsing = on;
    document.documentElement.classList.toggle("is-preview", !on);
    var close = document.querySelector("#rnote.is-open .rnote-close");
    if (close && !on) close.click();   // 编辑时地方小，侧栏会盖住正文
    relayout();
    back();
    requestAnimationFrame(function () { requestAnimationFrame(back); });   // 公式、插图按新的宽度排好以后再对一次
  };

  // 焦点在预览里时，后台的快捷键照样能用
  document.addEventListener("keydown", function (e) {
    var ctrl = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
    if (e.key !== "F5" && !(ctrl && /^[sore]$/i.test(e.key))) return;
    e.preventDefault();
    post({ type: "preview:key", key: e.key, ctrl: ctrl });
  });

  // 双击段落 → 编辑器跳到那一行
  document.addEventListener("dblclick", function (e) {
    if (browsing) return;
    var el = e.target.closest && e.target.closest("#prose > *");
    if (!el) return;
    var src = el.hasAttribute("data-line") ? el : el.querySelector("[data-line]");
    if (src) post({ type: "preview:goto", line: Number(src.getAttribute("data-line")) });
  });

  // 链接：页内锚点照常；站外新标签页；站内不跳（预览里没有别的页面）
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    var href = a.getAttribute("href");
    if (href.charAt(0) === "#") return;
    e.preventDefault();
    e.stopPropagation();
    if (/^https?:\/\//.test(href) && href.indexOf(origin) !== 0) window.open(href, "_blank", "noopener");
  }, true);

  // ---------- 插图：拖动自由点 ----------
  // 自由点（代码里直接写坐标的点）带 data-src="行:起:止"：正文第几行、(x, y) 在这一行的哪几个字符。
  // 拖动时把新坐标发给后台改写那里，后台重新渲染。图没写 view 时，先在代码第一行加一行 view
  // （就是现在的画面范围），免得拖的时候画面跟着缩放、点跑离鼠标
  var drag = null;
  var r2 = function (v) { return Math.round(v * 100) / 100; };
  function nearestFree(stage, e) {
    if (browsing) return null;
    var fig = stage.closest(".fig"), rect = stage.getBoundingClientRect();
    if (!fig || !rect.width) return null;
    var k = rect.width / Number(fig.dataset.w), best = null, bd = 14;
    Array.prototype.forEach.call(stage.querySelectorAll("[data-src]"), function (el) {
      var m = /M([-\d.]+) ([-\d.]+)/.exec(el.getAttribute("d") || "");
      if (!m) return;
      var d = Math.hypot(Number(m[1]) * k - (e.clientX - rect.left), Number(m[2]) * k - (e.clientY - rect.top));
      if (d < bd) { bd = d; best = el; }
    });
    return best;
  }
  document.addEventListener("pointerdown", function (e) {
    var stage = e.button === 0 && e.target.closest && e.target.closest(".fig-stage");
    var hit = stage && nearestFree(stage, e);
    if (!hit) return;
    e.preventDefault();
    var fig = stage.closest(".fig"), src = hit.getAttribute("data-src").split(":").map(Number);
    drag = {
      // 分镜头的图：用这个镜头自己的范围；不自动加 view（那一行只管第一个镜头）
      rect: stage.getBoundingClientRect(), view: (stage.dataset.view || fig.dataset.view).split(",").map(Number),
      line: src[0], from: src[1], to: src[2],
      fixed: fig.hasAttribute("data-fixed") || stage.classList.contains("fig-scene"), codeLine: Number(fig.getAttribute("data-code-line")),
    };
    stage.classList.add("dragging");
  });
  document.addEventListener("pointermove", function (e) {
    if (!drag) {
      var stage = e.target.closest && e.target.closest(".fig-stage");
      if (stage) stage.classList.toggle("drag-near", !!nearestFree(stage, e));
      return;
    }
    var v = drag.view, rect = drag.rect;
    var x = v[0] + (e.clientX - rect.left) / rect.width * (v[1] - v[0]);
    var y = v[3] - (e.clientY - rect.top) / rect.height * (v[3] - v[2]);
    var text = "(" + r2(x) + ", " + r2(y) + ")";
    // 第一次移动：同时在代码第一行加 view（后台在同一次修改里做，一次撤销全部回去）；从这一条起坐标在下一行
    var viewText = null;
    if (!drag.fixed) {
      viewText = "view " + v.map(r2).join(" ");
      drag.fixed = true;
      drag.line += 1;
    }
    var msg = { type: "preview:figmove", line: drag.line, from: drag.from, to: drag.to, text: text };
    if (viewText) { msg.viewLine = drag.codeLine; msg.viewText = viewText; }
    post(msg);
    drag.to = drag.from + text.length;
  });
  function endDrag() {
    if (!drag) return;
    drag = null;
    Array.prototype.forEach.call(document.querySelectorAll(".fig-stage.dragging"), function (s) { s.classList.remove("dragging"); });
  }
  document.addEventListener("pointerup", endDrag);
  document.addEventListener("pointercancel", endDrag);

  window.addEventListener("message", function (e) {
    if (e.origin !== origin || !e.data) return;
    var m = e.data;
    if (m.type === "update") update(m.html);
    else if (m.type === "scrollTo") { steered = true; scrollToLine(m.line, m.atBottom); }
    else if (m.type === "reveal") {
      steered = true;
      reveal(m.line, m.ratio);
      // 字体、公式排好后再跟一次（重新载入后的第一次，高度还会变）
      if (document.fonts) document.fonts.ready.then(function () { reveal(m.line, m.ratio); });
    }
    else if (m.type === "prefs" && window.blogPrefs) window.blogPrefs.set(m.prefs);
  });

  post({ type: "preview:ready" });
})();

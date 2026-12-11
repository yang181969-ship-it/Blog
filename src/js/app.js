/* 博客的全部交互（阅读设置见 prefs.js，已内联在 <head>）：
     浮层：打开 / 关闭 / 锚定 / Esc / 焦点归还
     设置：分段按钮 ↔ blogPrefs
     文章索引：分类 / 排序 写进地址栏（/category/math/?sort=old），前进后退可用；列表由页内 JSON 重新渲染
     正文：目录高亮、阅读进度、手机顶栏、按来源返回
     搜索：Ctrl / ⌘ K；全站（/search-index.json）或本文（直接搜正文段落，点击定位并高亮）
   没有 JS 时页面照常可读：列表、分类页、目录都是构建时生成的真实链接。 */
(function () {
  "use strict";
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var body = document.body;
  var isPost = body.classList.contains("page-post");
  if (isPost && body.classList.contains("has-aside")) {
    var paper = $(".paper");
    var syncMarginToc = function () {
      body.classList.toggle("with-margin-toc", paper.getBoundingClientRect().left >= 190);
    };
    syncMarginToc();
    new ResizeObserver(syncMarginToc).observe(paper);
    window.addEventListener("resize", syncMarginToc);
  }
  var isIndex = body.classList.contains("page-index");
  var phone = function () { return window.innerWidth < 700; };
  var motion = function () { return matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"; };
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };

  // ============================================================
  // 浮层
  // ============================================================
  var scrim = $("#scrim");
  var current = null;   // { panel, anchor }
  var FREE = { music: 1, search: 1 };   // 不锚定按钮的浮层（居中 / 顶部），背景压暗

  function openPanel(id, anchor) {
    var panel = $("#panel-" + id);
    if (!panel) return;
    if (current && current.panel === panel) { closePanel(); return; }
    var returnTo = current ? current.anchor : anchor;
    closePanel(true);

    panel.hidden = false;
    panel.style.left = panel.style.right = panel.style.top = panel.style.bottom = "";
    if (!FREE[id] && !phone() && anchor) {
      var r = anchor.getBoundingClientRect();
      var w = panel.offsetWidth;
      panel.style.left = Math.max(12, Math.min(window.innerWidth - w - 12, r.right - w)) + "px";
      if (r.top > window.innerHeight / 2) {
        panel.style.bottom = (window.innerHeight - r.top + 8) + "px";
        panel.style.setProperty("--origin", "bottom right");
      } else {
        panel.style.top = (r.bottom + 8) + "px";
        panel.style.setProperty("--origin", "top right");
      }
    }
    scrim.hidden = false;
    scrim.classList.toggle("is-dim", !!FREE[id] || phone());
    $$('[data-open="' + id + '"]').forEach(function (b) { b.setAttribute("aria-expanded", "true"); });
    current = { panel: panel, anchor: returnTo, id: id };
    requestAnimationFrame(function () { panel.classList.add("is-on"); scrim.classList.add("is-on"); });

    if (id === "search") { openSearch(); }
    else {
      // 焦点放在浮层本身（不画焦点框）；键盘用户按 Tab 进入里面的选项
      panel.setAttribute("tabindex", "-1");
      panel.focus({ preventScroll: true });
    }
  }

  function closePanel(instant) {
    if (!current) return;
    var c = current;
    current = null;
    c.panel.classList.remove("is-on");
    scrim.classList.remove("is-on");
    $$('[data-open="' + c.id + '"]').forEach(function (b) { b.setAttribute("aria-expanded", "false"); });
    var done = function () { if (current && current.panel === c.panel) return; c.panel.hidden = true; if (!current) scrim.hidden = true; };
    if (instant === true) done(); else setTimeout(done, 200);
    if (instant !== true && c.anchor && c.anchor.offsetParent !== null && !c.anchor.closest("[inert]")) c.anchor.focus({ preventScroll: true });
  }

  scrim.addEventListener("click", function () { closePanel(); });

  // 焦点留在浮层里（Tab 到头回到开头）
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && current) { e.preventDefault(); closePanel(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (current && current.id === "search") $("#search-input").select();
      else openPanel("search", document.activeElement);
      return;
    }
    if (e.key === "Tab" && current) {
      var f = $$('a[href], button:not([disabled]), input', current.panel).filter(function (el) { return el.offsetParent !== null; });
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      else if (!current.panel.contains(document.activeElement)) { e.preventDefault(); f[0].focus(); }
    }
  });

  // 只在宽度变化时关掉锚定浮层（手机弹出键盘也会触发 resize，不能关）
  var lastWidth = window.innerWidth;
  window.addEventListener("resize", function () {
    if (window.innerWidth === lastWidth) return;
    lastWidth = window.innerWidth;
    if (current && !FREE[current.id]) closePanel(true);
  });

  // ============================================================
  // 阅读设置
  // ============================================================
  function syncPrefs() {
    var p = window.blogPrefs ? window.blogPrefs.get() : {};
    $$("[data-pref]").forEach(function (seg) {
      $$("button", seg).forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.v === String(p[seg.dataset.pref]))); });
    });
    // 浏览器顶栏颜色跟画布一致
    var canvas = getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim();
    if (canvas) $$('meta[name="theme-color"]').forEach(function (m) { m.setAttribute("content", canvas); });
  }
  document.addEventListener("prefs:change", syncPrefs);
  syncPrefs();

  // ============================================================
  // 点击：一个总入口
  // ============================================================
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-open], [data-close], [data-pref] button, [data-reset], [data-cat], [data-sort], [data-toc], [data-back], [data-scope]");
    if (!t) return;
    var plain = !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button);

    if (t.matches("[data-open]")) { e.preventDefault(); openPanel(t.dataset.open, t); }
    else if (t.matches("[data-close]")) { closePanel(); }
    else if (t.matches("[data-pref] button")) {
      var key = t.parentElement.dataset.pref, patch = {};
      patch[key] = key === "size" ? Number(t.dataset.v) : t.dataset.v;
      window.blogPrefs.set(patch);
    }
    else if (t.matches("[data-reset]")) { window.blogPrefs.reset(); }
    else if (t.matches("[data-cat]") && isIndex && plain) { e.preventDefault(); setIndex({ cat: t.dataset.cat }, true); closePanel(); }
    else if (t.matches("[data-sort]") && isIndex) { e.preventDefault(); setIndex({ sort: t.dataset.sort }, true); closePanel(); }
    else if (t.matches("[data-toc]") && plain) { gotoHeading(e, t.dataset.toc); }
    else if (t.matches("[data-back]") && plain) { back(e); }
    else if (t.matches("[data-scope]")) { setScope(t.dataset.scope); }
  });

  // 目录跳转：只滚动并改写地址里的 #，不新增历史记录（否则「返回」会先退回上一个章节）
  function gotoHeading(e, id) {
    var target = document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    if (current) closePanel(true);
    target.scrollIntoView({ behavior: motion() });
    history.replaceState(history.state, "", "#" + encodeURIComponent(id));
    target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
  }

  // 返回：从本站的索引页点进来的，就退回去（保留筛选和滚动位置）；否则走链接本身
  function back(e) {
    var ref;
    try { ref = new URL(document.referrer); } catch (err) { return; }
    if (ref.origin !== location.origin || history.length < 2) return;
    if (!/^\/($|notes\/$|archive\/$|diary\/$|category\/)/.test(ref.pathname)) return;
    e.preventDefault();
    history.back();
  }

  // ============================================================
  // 文章索引
  // ============================================================
  var data = null, state = null;
  if (isIndex) {
    data = JSON.parse($("#index-data").textContent);
    state = readIndexState();
    if (state.sort !== "new") renderIndex();
    window.addEventListener("popstate", function () { state = readIndexState(); renderIndex(); });
  }

  function readIndexState() {
    var p = location.pathname, cat = "";
    var m = p.match(/^\/category\/(.+?)\/?$/);
    if (m) cat = decodeURIComponent(m[1]);
    else if (/^\/diary\/?$/.test(p)) cat = "diary";
    if (cat && cat !== "diary" && !has(data.cats, cat)) cat = "";
    var sort = new URLSearchParams(location.search).get("sort");
    return { cat: cat, sort: sort && has(data.sorts, sort) ? sort : "new" };
  }

  function indexUrl(s) {
    var path = s.cat === "" ? "/" : s.cat === "diary" ? "/diary/" : "/category/" + s.cat + "/";
    return path + (s.sort === "new" ? "" : "?sort=" + s.sort);
  }

  function setIndex(patch, push) {
    var next = { cat: "cat" in patch ? patch.cat : state.cat, sort: patch.sort || state.sort };
    if (next.cat === state.cat && next.sort === state.sort) return;
    state = next;
    if (push) history.pushState(null, "", indexUrl(state));
    renderIndex();
    var list = $("#list");
    if (list.getBoundingClientRect().top < 0) window.scrollTo({ top: Math.max(0, window.scrollY + list.getBoundingClientRect().top - 120) });
  }

  function catName(cat) { return cat === "diary" ? "日记" : data.cats[cat] || ""; }

  function inCat(post, cat) {
    if (cat === "diary") return post.k === "diary";
    if (post.k !== "blog") return false;
    return !cat || post.f === cat || post.f.indexOf(cat + "/") === 0;
  }

  function renderIndex() {
    var s = state;
    var list = data.posts.filter(function (p) { return inCat(p, s.cat); });
    var key = function (p) { return p.up || p.d; };
    list.sort(function (a, b) {
      if (s.sort === "title") return a.t.localeCompare(b.t, "zh");
      if (s.sort === "old") return a.d.localeCompare(b.d) || a.t.localeCompare(b.t, "zh");
      if (s.sort === "updated") return key(b).localeCompare(key(a)) || a.t.localeCompare(b.t, "zh");
      return b.d.localeCompare(a.d) || a.t.localeCompare(b.t, "zh");
    });

    var grouped = s.sort === "new" || s.sort === "old";
    var item = function (p) {
      var date = s.sort === "updated" ? key(p) : p.d;
      var label = s.cat === p.f || s.cat === "diary" ? "" : data.cats[p.f] || "";
      return '<li><a class="item" href="' + p.u + '"><span class="t">' + esc(p.t) + "</span>" +
        (p.s ? '<span class="s">' + p.s + "</span>" : "") +
        '<span class="d">' + (label ? '<span class="k">' + esc(label) + "</span>" : "") +
        '<time datetime="' + date + '">' + (grouped ? date.slice(5) : date).replace(/-/g, ".") + "</time></span></a></li>";
    };

    var html = "", years = [];
    if (!list.length) {
      html = '<p class="empty">' + (s.cat === "diary" ? "日记还没有文章。" : "这个分类还没有文章。") + "</p>";
    } else if (grouped) {
      var groups = [];
      list.forEach(function (p) {
        var y = p.d.slice(0, 4), g = groups[groups.length - 1];
        if (!g || g.y !== y) groups.push(g = { y: y, items: [] });
        g.items.push(p);
      });
      html = groups.map(function (g) {
        years.push(g);
        return '<section class="year"><h2 class="y" id="y' + g.y + '">' + g.y + '</h2><ul class="list">' + g.items.map(item).join("") + "</ul></section>";
      }).join("");
    } else {
      html = '<ul class="list flat">' + list.map(item).join("") + "</ul>";
    }
    $("#list").innerHTML = html;

    // 年份导航（左栏）
    var yg = $("[data-years-group]");
    if (yg) {
      yg.hidden = !years.length;
      $("[data-years]").innerHTML = years.map(function (g) {
        return '<li><a class="nav-link" href="#y' + g.y + '"><span>' + g.y + '</span><span class="n">' + g.items.length + "</span></a></li>";
      }).join("");
    }

    // 当前筛选
    var filter = $("#filter");
    filter.hidden = !s.cat;
    $("#filter-name").textContent = catName(s.cat);
    $("#filter-n").textContent = list.length;
    $("#count").textContent = "共 " + list.length + " 篇";

    // 导航高亮：当前分类 aria-current，祖先展开
    $$("[data-cat]").forEach(function (a) {
      if (a.closest("#filter")) return;
      if (a.dataset.cat === s.cat) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    $$("[data-folder]").forEach(function (li) {
      var f = li.dataset.folder;
      li.classList.toggle("is-open", s.cat === f || s.cat.indexOf(f + "/") === 0);
    });
    $$("[data-sort]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.sort === s.sort)); });

    var name = catName(s.cat);
    document.title = name ? name + " · " + data.site : data.site;
  }

  // ============================================================
  // 正文：目录高亮 + 阅读进度 + 手机顶栏
  // ============================================================
  var heads = isPost ? $$("#prose h1[id], #prose h2[id], #prose h3[id]").filter(function (h) { return $('[data-toc="' + h.id + '"]'); }) : [];
  var bar = $("#progress");
  var mbar = $("#mbar");
  var prose = $("#prose");
  var lastY = window.scrollY, ticking = false, spyKey = null;

  // 屏幕上能看到的章节全部高亮。一个章节从它的标题开始，到下一个同级或更高级标题为止，
  // 所以读到「Step 2」时，它所在的「1. 算法步骤」也一起亮着
  function visibleSections() {
    var top = 80, bottom = window.innerHeight - 60;   // 顶部留给手机顶栏，底部只露一点的不算
    var tops = heads.map(function (h) { return h.getBoundingClientRect().top; });
    var end = prose.getBoundingClientRect().bottom;
    return heads.filter(function (h, i) {
      var level = Number(h.tagName[1]), stop = end;
      for (var j = i + 1; j < heads.length; j++) if (Number(heads[j].tagName[1]) <= level) { stop = tops[j]; break; }
      return tops[i] < bottom && stop > top;
    }).map(function (h) { return h.id; });
  }

  function onScroll() {
    ticking = false;
    var y = window.scrollY;

    if (heads.length) {
      var ids = visibleSections(), key = ids.join("|");
      if (key !== spyKey) {
        spyKey = key;
        $$("[data-toc]").forEach(function (a) { a.classList.toggle("is-on", ids.indexOf(a.dataset.toc) !== -1); });
        // 左栏目录比屏幕长时，让亮着的最后一项（读到的最深处）保持可见
        var aside = $(".aside"), on = aside && ids.length && $('[data-toc="' + ids[ids.length - 1] + '"]', aside);
        if (on && aside.scrollHeight > aside.clientHeight) {
          var ar = aside.getBoundingClientRect(), or = on.getBoundingClientRect();
          if (or.top < ar.top + 40 || or.bottom > ar.bottom - 40) aside.scrollTop += or.top - ar.top - aside.clientHeight / 2;
        }
      }
    }

    if (bar) {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.transform = "scaleY(" + (max > 0 ? Math.min(1, y / max) : 0) + ")";
    }

    if (mbar) {
      var on2 = mbar.classList.contains("is-on");
      if (y <= 160 || y > lastY + 4) on2 = false;
      else if (y < lastY - 4) on2 = true;
      if (on2 !== mbar.classList.contains("is-on")) {
        mbar.classList.toggle("is-on", on2);
        if (on2) mbar.removeAttribute("inert"); else mbar.setAttribute("inert", "");
      }
    }
    lastY = y;
  }
  window.addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();

  // ============================================================
  // 搜索
  // ============================================================
  var input = $("#search-input"), results = $("#search-results"), note = $("#search-note");
  var scopeBox = $("#search-scope");
  var scope = isPost ? "post" : "site";
  var siteIndex = null, siteLoading = null, selected = -1, blocks = null;

  if (isPost && scopeBox) scopeBox.hidden = false;
  function setScope(s) {
    scope = s;
    $$("[data-scope]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.scope === s)); });
    input.placeholder = s === "post" ? "在这篇文章里搜索" : "搜索全站文章、章节和正文";
    runSearch();
    input.focus();
  }

  function openSearch() {
    setScope(scope);
    input.select();
    if (scope === "site") loadSite();
  }

  function loadSite() {
    if (siteIndex || siteLoading) return siteLoading;
    siteLoading = fetch("/search-index.json").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) { siteIndex = j; runSearch(); })
      .catch(function () { siteLoading = null; note.textContent = "搜索索引加载失败，请检查网络后重试。"; });
    return siteLoading;
  }

  var terms = function (q) { return q.toLowerCase().split(/\s+/).filter(Boolean); };

  // 高亮：先在原文上标出命中位置，再整体转义，避免把 &amp; 这类转义符拆开
  function mark(text, ts) {
    var out = text;
    ts.forEach(function (t) {
      var re = new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
      out = out.replace(re, function (m) { return "\u0001" + m + "\u0002"; });
    });
    return esc(out).replace(/\u0001/g, "<mark>").replace(/\u0002/g, "</mark>");
  }

  function snippet(text, ts) {
    var low = text.toLowerCase(), at = -1;
    ts.forEach(function (t) { var i = low.indexOf(t); if (i !== -1 && (at === -1 || i < at)) at = i; });
    if (at === -1) return text.slice(0, 80) + (text.length > 80 ? "…" : "");
    var start = Math.max(0, at - 30), end = Math.min(text.length, at + 70);
    return (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
  }

  // 正文里的可搜索段落：跳过公式和代码
  function textOf(el) {
    var s = "";
    el.childNodes.forEach(function (n) {
      if (n.nodeType === 3) s += n.nodeValue;
      else if (n.nodeType === 1 && !n.matches(".katex, ul, ol, pre, .formula, p")) s += textOf(n);
    });
    return s;
  }
  function postBlocks() {
    if (blocks) return blocks;
    var section = "";
    blocks = [];
    $$("#prose h1, #prose h2, #prose h3, #prose h4, #prose p, #prose li, #prose td, #prose th").forEach(function (el) {
      var text = textOf(el).replace(/\s+/g, " ").trim();
      if (/^H\d$/.test(el.tagName)) section = text;
      if (text) blocks.push({ el: el, text: text, section: /^H\d$/.test(el.tagName) ? "" : section });
    });
    return blocks;
  }

  function runSearch() {
    var q = input.value.trim(), ts = terms(q);
    selected = -1;
    if (!ts.length) { results.innerHTML = ""; note.textContent = ""; return; }
    var has = function (s) { s = s.toLowerCase(); return ts.every(function (t) { return s.indexOf(t) !== -1; }); };
    var html = [];

    if (scope === "post") {
      postBlocks().forEach(function (b, i) {
        if (has(b.text) && html.length < 40) {
          html.push('<li role="none"><a href="#" role="option" data-block="' + i + '"><span class="r-snip">' + mark(snippet(b.text, ts), ts) + "</span>" +
            (b.section ? '<span class="r-meta">' + esc(b.section) + "</span>" : "") + "</a></li>");
        }
      });
    } else {
      if (!siteIndex) { note.textContent = "正在加载索引…"; results.innerHTML = ""; loadSite(); return; }
      siteIndex.map(function (p) {
        var hit = has(p.title + " " + p.headings.map(function (h) { return h.text; }).join(" ") + " " + p.text);
        if (!hit) return null;
        var score = 0, low = p.title.toLowerCase();
        ts.forEach(function (t) { if (low.indexOf(t) !== -1) score += 10; });
        var head = null;
        p.headings.forEach(function (h) { if (!head && ts.some(function (t) { return h.text.toLowerCase().indexOf(t) !== -1; })) head = h; });
        if (head) score += 5;
        return { p: p, score: score, head: head };
      }).filter(Boolean).sort(function (a, b) { return b.score - a.score || b.p.date.localeCompare(a.p.date); }).slice(0, 30).forEach(function (r) {
        var p = r.p;
        var inTitle = ts.some(function (t) { return p.title.toLowerCase().indexOf(t) !== -1; });
        var snip = r.head && !inTitle ? "§ " + r.head.text : snippet(p.text || p.summary, ts);
        html.push('<li role="none"><a href="' + p.url + (r.head && !inTitle ? "#" + encodeURIComponent(r.head.id) : "") + '" role="option">' +
          '<span class="r-title">' + mark(p.title, ts) + '<span class="r-meta">' + esc(p.category) + " · " + p.date.replace(/-/g, ".") + "</span></span>" +
          '<span class="r-snip">' + mark(snip, ts) + "</span></a></li>");
      });
    }
    results.innerHTML = html.join("");
    note.textContent = html.length ? "" : "没有找到「" + q + "」" + (scope === "post" ? "，试试搜全站。" : "。");
  }

  function choose(a) {
    if (!a) return;
    if (a.dataset.block != null) {
      var el = blocks[Number(a.dataset.block)].el;
      closePanel(true);
      el.scrollIntoView({ block: "center", behavior: motion() });
      el.classList.remove("flash");
      void el.offsetWidth;
      el.classList.add("flash");
      setTimeout(function () { el.classList.remove("flash"); }, 1700);
    } else {
      location.href = a.href;
    }
  }

  if (input) {
    input.addEventListener("input", runSearch);
    input.addEventListener("keydown", function (e) {
      var items = $$("a", results);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!items.length) return;
        selected = (selected + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items.forEach(function (a, i) { a.setAttribute("aria-selected", String(i === selected)); });
        items[selected].scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") {
        e.preventDefault();
        choose(items[selected] || items[0]);
      }
    });
    results.addEventListener("click", function (e) {
      var a = e.target.closest("a");
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      choose(a);
    });
  }
})();

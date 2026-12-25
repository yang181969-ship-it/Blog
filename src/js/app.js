/* 博客的全部交互（阅读设置见 prefs.js，已内联在 <head>）：
     浮层：打开 / 关闭 / 锚定 / Esc / 焦点归还
     设置：分段按钮 ↔ blogPrefs
     文章索引：学科在路径里（/category/math/），类型 / 状态、标签、排序是地址参数（?type=topic&tags=数论,高斯和&sort=old），
    前进后退可用；列表由页内 JSON 重新渲染。标签多选是「同时包含」（AND）
     正文：目录高亮、阅读进度（画在目录左边的线上）、手机顶栏、按来源返回
     搜索：Ctrl / ⌘ K；全站（/search-index.json）或本文（直接搜正文段落，点击定位并高亮）
     键盘和读屏：重画、关闭以后焦点有去处（focusAt）；输入法拼字时的回车、方向键不接管（composing）
   没有 JS 时页面照常可读：列表、分类页、目录都是构建时生成的真实链接。 */
(function () {
  "use strict";
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var body = document.body;
  var isPost = body.classList.contains("page-post");
  // 大小变了就重算。旧浏览器没有 ResizeObserver：只跟着窗口变，别让后面的初始化跟着中断
  function onSize(el, fn) { if (window.ResizeObserver) new ResizeObserver(fn).observe(el); }
  if (isPost && body.classList.contains("has-aside")) {
    var paper = $(".paper");
    // 按纸张居中时的位置算（右侧栏打开时纸会左移，不能拿移动后的位置判断）
    var syncMarginToc = function () {
      body.classList.toggle("with-margin-toc", (document.documentElement.clientWidth - paper.offsetWidth) / 2 >= 190);
    };
    syncMarginToc();
    onSize(paper, syncMarginToc);
    window.addEventListener("resize", syncMarginToc);
  }
  var isIndex = body.classList.contains("page-index");
  var phone = function () { return window.innerWidth < 700; };
  var motion = function () { return matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"; };
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  // 把键盘焦点放到正文的某一处（标题、段落本来不能停留焦点）；不滚动，也不画焦点框
  function focusAt(el) {
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
  }
  // 输入法正在拼字：回车、方向键、Esc 都是给输入法的。Safari 确认拼音的那次回车 isComposing 已经是 false，要看 229
  var composing = function (e) { return e.isComposing || e.keyCode === 229; };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };

  // ============================================================
  // 浮层
  // ============================================================
  var scrim = $("#scrim");
  var current = null;   // { panel, anchor }
  var FREE = { search: 1 };   // 不锚定按钮的浮层（屏幕上方），背景压暗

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

  // 里面按 Tab 停得到的东西，按先后
  function tabStops(box) {
    return $$('a[href], button:not([disabled]), input, summary, [tabindex="0"]', box).filter(function (el) { return el.tabIndex >= 0 && el.offsetParent !== null; });
  }
  // 焦点留在浮层里（Tab 到头回到开头）
  document.addEventListener("keydown", function (e) {
    if (composing(e)) return;
    if (e.key === "Escape" && current) { e.preventDefault(); closePanel(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (current && current.id === "search") $("#search-input").select();
      else openPanel("search", document.activeElement);
      return;
    }
    if (e.key === "Tab" && current) {
      var f = tabStops(current.panel);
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
    var t = e.target.closest("[data-open], [data-close], [data-pref] button, [data-reset], [data-cat], [data-sort], [data-tag], [data-clear], [data-random], [data-toc], [data-back], [data-scope]");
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
    else if (t.matches("[data-cat]") && isIndex && plain) { e.preventDefault(); setIndex({ cat: t.dataset.cat, type: t.dataset.type || "" }, true); closePanel(); }
    else if (t.matches("[data-sort]") && isIndex) { e.preventDefault(); setIndex({ sort: t.dataset.sort }, true); closePanel(); }
    else if (t.matches("[data-tag]") && isIndex) { e.preventDefault(); toggleTag(t.dataset.tag); }
    else if (t.matches("[data-clear]") && isIndex && plain) { e.preventDefault(); clearFilter(); }
    else if (t.matches("[data-random]") && isIndex) { randomItem(); }
    else if (t.matches("[data-toc]") && plain) { gotoHeading(e, t.dataset.toc); }
    else if (t.matches("[data-back]") && plain) { back(e); }
    else if (t.matches("[data-scope]")) { setScope(t.dataset.scope); }
  });

  // ============================================================
  // 音乐：面板和播放都在 music-player.js（和主站共用，见 scripts/music.mjs）
  //   第一次点开时加载；刚才正在听的（主站或上一页，看 cookie），进来就加载，好接着放
  // ============================================================
  var music = { loading: false, ready: false, wanted: null };
  function loadMusic() {
    if (music.loading || !body.dataset.musicSrc) return;
    music.loading = true;
    var s = document.createElement("script");
    s.src = body.dataset.musicSrc;
    s.onload = function () { music.ready = true; if (music.wanted) music.wanted.click(); };
    s.onerror = function () { music.loading = false; s.remove(); musicFailed(); };
    document.head.append(s);
  }
  function musicFailed() {
    if (!music.wanted || $(".music-note")) return;
    body.insertAdjacentHTML("beforeend", '<p class="music-note" role="status">音乐加载失败，请再点一次</p>');
    setTimeout(function () { $(".music-note").remove(); }, 3000);
  }
  function resumeMusic() { if (/y181_music=[^;]*playing%22%3Atrue/.test(document.cookie)) loadMusic(); }
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-music-open]");
    if (!t) return;
    closePanel();   // 手机上从「⋯」菜单点进来的
    music.wanted = t;
    if (!music.ready) loadMusic();
  });
  window.addEventListener("music:error", musicFailed);
  window.addEventListener("pageshow", function (e) { if (e.persisted) resumeMusic(); });   // 按「后退」回来
  resumeMusic();

  // 目录跳转：只滚动并改写地址里的 #，不新增历史记录（否则「返回」会先退回上一个章节）
  function gotoHeading(e, id) {
    var target = document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    if (current) closePanel(true);
    target.scrollIntoView({ behavior: motion() });
    history.replaceState(history.state, "", "#" + encodeURIComponent(id));
    focusAt(target);
  }

  // 返回：从本站的索引页点进来的，就退回去（保留筛选和滚动位置）；否则走链接本身
  function back(e) {
    var ref;
    try { ref = new URL(document.referrer); } catch (err) { return; }
    if (ref.origin !== location.origin || history.length < 2) return;
    if (!/^\/($|notes\/$|archive\/$|problems\/$|category\/)/.test(ref.pathname)) return;
    e.preventDefault();
    history.back();
  }


  // ============================================================
  // 文章索引
  //   状态 { cat, type, tags, sort }：cat = "" 全部博客 / 学科键 / "problems" 杂题
  //   type：博客是类型（?type=），杂题是状态（?status=）
  // ============================================================
  var data = null, state = null;
  // 用 function 声明（会被提升）：下面的启动代码在这些函数之前就要调用它们
  function defaultSort(cat) { return cat === "problems" ? "num" : "new"; }
  function sortHidden(key, cat) { return key === (cat === "problems" ? "title" : "num"); }   // 「按编号」只给杂题，杂题没有「按标题」
  function typeParam(cat) { return cat === "problems" ? "status" : "type"; }
  function typeTable(cat) { return cat === "problems" ? data.statuses : data.types; }
  // 「区」：博客（全部 + 各学科）、杂题。标签只在同一区里切换时保留
  function area(cat) { return cat === "problems" ? cat : "blog"; }

  function readIndexState() {
    var p = location.pathname, cat = "", q = new URLSearchParams(location.search);
    var m = p.match(/^\/category\/([^/]+)\/?$/);
    if (m) cat = decodeURIComponent(m[1]);
    else if (/^\/problems\/?$/.test(p)) cat = "problems";
    if (cat && cat !== "problems" && !has(data.cats, cat)) cat = "";
    var type = q.get(typeParam(cat)) || "";
    if (!has(typeTable(cat), type)) type = "";
    var tags = (q.get("tags") || "").split(",").map(function (t) { return t.trim(); }).filter(Boolean);
    var sort = q.get("sort");
    if (!sort || !has(data.sorts, sort) || sortHidden(sort, cat)) sort = defaultSort(cat);
    return { cat: cat, type: type, tags: tags, sort: sort };
  }

  function indexUrl(s) {
    var path = s.cat === "" ? "/" : s.cat === "problems" ? "/problems/" : "/category/" + s.cat + "/";
    var q = [];
    if (s.type) q.push(typeParam(s.cat) + "=" + encodeURIComponent(s.type));
    if (s.tags.length) q.push("tags=" + s.tags.map(encodeURIComponent).join(","));
    if (s.sort !== defaultSort(s.cat)) q.push("sort=" + s.sort);
    return path + (q.length ? "?" + q.join("&") : "");
  }

  function setIndex(patch, push) {
    var cat = "cat" in patch ? patch.cat : state.cat;
    var sameArea = area(cat) === area(state.cat);
    var next = {
      cat: cat,
      type: "type" in patch ? patch.type : cat === state.cat ? state.type : "",
      tags: "tags" in patch ? patch.tags : sameArea ? state.tags : [],
      sort: patch.sort || (sameArea ? state.sort : defaultSort(cat)),
    };
    if (sortHidden(next.sort, cat)) next.sort = defaultSort(cat);
    if (indexUrl(next) === indexUrl(state)) return;
    state = next;
    if (push) history.pushState(null, "", indexUrl(state));
    renderIndex();
    var list = $("#list");
    if (list.getBoundingClientRect().top < 0) window.scrollTo({ top: Math.max(0, window.scrollY + list.getBoundingClientRect().top - 120) });
  }

  function toggleTag(tag) {
    var tags = state.tags.indexOf(tag) < 0 ? state.tags.concat(tag) : state.tags.filter(function (t) { return t !== tag; });
    setIndex({ tags: tags }, true);
  }

  // ×：先清掉类型和标签；只剩分类时回到全部博客
  function clearFilter() {
    if (state.type || state.tags.length) setIndex({ type: "", tags: [] }, true);
    else setIndex({ cat: "", type: "", tags: [] }, true);
  }

  function inCat(post, cat) {
    if (cat === "problems") return post.k === "problem";
    return post.k === "blog" && (!cat || post.f === cat);
  }
  function hasTags(post, tags) {
    return tags.every(function (t) { return (post.g || []).indexOf(t) >= 0; });
  }
  function visible(s) {
    return data.posts.filter(function (p) { return inCat(p, s.cat) && (!s.type || p.ty === s.type) && hasTags(p, s.tags); });
  }

  function catName(cat) { return cat === "problems" ? "杂题" : data.cats[cat] || ""; }

  function itemLabel(p, s) {
    if (p.k === "problem") return [s.type ? "" : data.statuses[p.ty] || "", data.cats[p.f] || ""].filter(Boolean).join(" · ");
    if (s.type) return s.cat ? "" : data.cats[p.f] || "";
    return s.cat ? data.types[p.ty] || "" : (data.cats[p.f] || "") + " · " + (data.types[p.ty] || "");
  }

  // 题目放不下时末尾渐隐（样式里限制了高度）；窗口变宽、字体加载完都会重新判断
  function markClamped(q) { q.classList.toggle("is-cut", q.scrollHeight > q.clientHeight + 2); }
  var clampSizer = window.ResizeObserver ? new ResizeObserver(function (entries) {
    entries.forEach(function (e) { markClamped(e.target); });
  }) : null;

  var currentList = [];
  function renderIndex() {
    var s = state;
    var list = visible(s);
    var key = function (p) { return p.up || p.d; };
    var tie = function (a, b) { return a.n && b.n ? a.n - b.n : a.t.localeCompare(b.t, "zh"); };   // 同一天的：杂题按编号，文章按标题
    list.sort(function (a, b) {
      if (s.sort === "num") return a.n - b.n;
      if (s.sort === "title") return a.t.localeCompare(b.t, "zh");
      if (s.sort === "old") return a.d.localeCompare(b.d) || tie(a, b);
      if (s.sort === "updated") return key(b).localeCompare(key(a)) || tie(a, b);
      return b.d.localeCompare(a.d) || tie(a, b);
    });
    currentList = list;

    var grouped = s.sort === "new" || s.sort === "old";
    var item = function (p) {
      var date = s.sort === "updated" ? key(p) : p.d;
      var label = itemLabel(p, s);
      var time = '<time datetime="' + date + '">' + (grouped ? date.slice(5) : date).replace(/-/g, ".") + "</time>";
      var k = label ? '<span class="k">' + esc(label) + "</span>" : "";
      // 杂题不显示标题，直接显示题目
      if (p.n) return '<li><a class="item prob" href="' + p.u + '"><span class="d"><span class="no">' + p.n + "</span>" + k + time + '</span><div class="q">' + p.s + "</div></a></li>";
      return '<li><a class="item" href="' + p.u + '"><span class="t">' + esc(p.t) + "</span>" +
        (p.s ? '<span class="s">' + p.s + "</span>" : "") +
        '<span class="d">' + k + time + "</span></a></li>";
    };

    var html = "", years = [];
    if (!list.length) {
      html = '<p class="empty">' + (s.tags.length || s.type ? "没有符合筛选条件的" + (s.cat === "problems" ? "杂题" : "文章") + "。"
        : s.cat === "problems" ? "还没有杂题。" : "这个分类还没有文章。") + "</p>";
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
    $$("#list .q").forEach(function (q) { if (clampSizer) clampSizer.observe(q); else markClamped(q); });

    // 年份导航（左栏）
    var yg = $("[data-years-group]");
    if (yg) {
      yg.hidden = !years.length;
      $("[data-years]").innerHTML = years.map(function (g) {
        return '<li><a class="nav-link" href="#y' + g.y + '"><span>' + g.y + '</span><span class="n">' + g.items.length + "</span></a></li>";
      }).join("");
    }

    renderTags(s);

    // 当前筛选：「数学 · 专题 · 数论、高斯和 · 3 篇 ×」
    var unit = s.cat === "problems" ? "题" : "篇";
    var parts = [catName(s.cat), s.type ? typeTable(s.cat)[s.type] : "", s.tags.join("、")].filter(Boolean);
    var clearing = $("#filter").contains(document.activeElement);
    $("#filter").hidden = !parts.length;
    if (clearing && !parts.length) focusAt($("#list"));   // 按 × 以后它自己也没了，焦点交给列表
    $("#filter-name").textContent = parts.join(" · ");
    $("#filter-n").textContent = list.length;
    $("#filter-unit").textContent = unit;
    var count = "共 " + list.length + " " + unit;
    if ($("#count").textContent !== count) $("#count").textContent = count;   // aria-live：数目变了才念
    var random = $(".random");
    if (random) random.hidden = !(s.cat === "problems" && list.length > 1);

    // 导航高亮：当前分类 / 类型 aria-current，所在分组展开
    $$("[data-cat]").forEach(function (a) {
      var on = a.dataset.cat === s.cat && (a.dataset.type || "") === s.type;
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    $$("[data-folder]").forEach(function (li) { li.classList.toggle("is-open", s.cat === li.dataset.folder); });
    $$("[data-sort]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.sort === s.sort));
      b.parentElement.hidden = sortHidden(b.dataset.sort, s.cat);
    });

    var name = parts.join(" · ");
    document.title = name ? name + " · " + data.site : data.site;
  }

  // 标签：列出当前分类 + 类型下出现过的标签；数字 = 再加上它之后剩几篇（AND 越选越少），选中的始终显示
  function renderTags(s) {
    var base = data.posts.filter(function (p) { return inCat(p, s.cat) && (!s.type || p.ty === s.type); });
    var counts = {};
    base.forEach(function (p) {
      if (!hasTags(p, s.tags)) return;
      (p.g || []).forEach(function (t) { counts[t] = (counts[t] || 0) + 1; });
    });
    var tags = Object.keys(counts);
    s.tags.forEach(function (t) { if (tags.indexOf(t) < 0) tags.push(t); });
    tags.sort(function (a, b) { return (counts[b] || 0) - (counts[a] || 0) || a.localeCompare(b, "zh"); });
    var html = tags.map(function (t) {
      return '<button type="button" class="tag" data-tag="' + esc(t) + '" aria-pressed="' + (s.tags.indexOf(t) >= 0) + '">' +
        esc(t) + '<span class="n">' + (counts[t] || 0) + "</span></button>";
    }).join("");
    // 按钮全部重画：焦点原来在哪个标签上，画完还给它
    var active = document.activeElement, from = active && active.closest("[data-tags]"), tag = from && active.dataset.tag;
    $$("[data-tags]").forEach(function (box) { box.innerHTML = html; });
    if (from) focusAt($$("[data-tag]", from).filter(function (b) { return b.dataset.tag === tag; })[0] || $("#list"));
    $$("[data-tags-group]").forEach(function (g) { g.hidden = !tags.length; });
  }

  // 随机一题：从当前筛选结果里挑一道（不是当前列表的第一道也没关系，纯随机）
  function randomItem() {
    if (!currentList.length) return;
    location.href = currentList[Math.floor(Math.random() * currentList.length)].u;
  }

  // 启动：放在索引的函数和变量都定义完之后
  if (isIndex) {
    data = JSON.parse($("#index-data").textContent);
    state = readIndexState();
    renderIndex();
    window.addEventListener("popstate", function () { state = readIndexState(); renderIndex(); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { $$("#list .q").forEach(markClamped); });
  }

  // ============================================================
  // 正文：目录高亮 + 阅读进度（目录左边的线，读过的部分变深）+ 手机顶栏
  // ============================================================
  var heads = isPost ? $$("#prose h1[id], #prose h2[id], #prose h3[id]").filter(function (h) { return $('[data-toc="' + h.id + '"]'); }) : [];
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

  // 左栏目录：读到哪里，左边的线就深到哪里；目录比屏幕长时让读到的地方保持可见，还能滚的一头渐隐
  //   读到的位置：页面开头在窗口顶端，结尾在窗口底端，中间按比例取，这样一头一尾正好是空的和满的
  var tocAside = heads.length ? $(".aside") : null, tocList = tocAside && $(".nav-list", tocAside), tocFill = null;
  if (tocList) {
    tocFill = document.createElement("li");
    tocFill.className = "toc-fill";
    tocFill.setAttribute("aria-hidden", "true");
    tocList.appendChild(tocFill);
    tocAside.addEventListener("scroll", fadeToc, { passive: true });
    onSize(tocAside, function () { syncTocFill(window.scrollY); });   // 窗口、字体变了，或者目录刚显示出来
  }
  function fadeToc() {
    var rest = tocAside.scrollHeight - tocAside.clientHeight - tocAside.scrollTop;
    tocAside.style.setProperty("--fade-top", Math.min(48, tocAside.scrollTop) + "px");
    tocAside.style.setProperty("--fade-bottom", Math.max(0, Math.min(48, rest)) + "px");
  }
  function syncTocFill(y) {
    if (!tocFill || !tocAside.offsetHeight) return;   // 窗口窄，左边没有目录
    var max = document.documentElement.scrollHeight - window.innerHeight;
    var line = max > 0 ? Math.min(1, Math.max(0, y / max)) * window.innerHeight : 0;
    var base = tocList.getBoundingClientRect().top, at = 0;
    var pts = heads.map(function (h) {
      var a = $('[data-toc="' + h.id + '"]', tocList).getBoundingClientRect();
      return { y: h.getBoundingClientRect().top, from: a.top - base, to: a.bottom - base };
    });
    var end = prose.getBoundingClientRect().bottom;
    pts.forEach(function (p, i) {
      var next = i + 1 < pts.length ? pts[i + 1].y : end;
      if (line >= p.y) at = p.from + (p.to - p.from) * Math.min(1, (line - p.y) / Math.max(1, next - p.y));
    });
    tocFill.style.height = at + "px";
    if (!tocAside.matches(":hover")) {
      var tip = base + at, box = tocAside.getBoundingClientRect();
      if (tip > box.bottom - 60) tocAside.scrollTop += tip - box.bottom + 60;
      else if (tip < box.top + 60) tocAside.scrollTop -= box.top + 60 - tip;
    }
    fadeToc();
  }

  function onScroll() {
    ticking = false;
    var y = window.scrollY;

    if (heads.length) {
      var ids = visibleSections(), key = ids.join("|");
      if (key !== spyKey) {
        spyKey = key;
        $$("[data-toc]").forEach(function (a) { a.classList.toggle("is-on", ids.indexOf(a.dataset.toc) !== -1); });
        syncRail(ids);
      }
    }
    syncTocFill(y);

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

  // ============================================================
  // 右侧栏：注解与引用（正文里的 [[…]]，由 build.mjs 的 crossRefs 生成；样式在 _rnote.scss）
  //   让位（shift）：侧栏放在纸张右边的空白里；空白不够时整张纸左移，只移需要的那么多，正文宽度不变；
  //     左边放不下完整目录时，目录收成竖线：一级标题 = 带序号的圆点，二级 = 小点，悬停显示标题
  //   窗口放不下「纸 + 最窄的侧栏」时改成从右边滑出的抽屉（drawer）；手机是底部卡片（sheet）
  //   侧栏里的引用可以接着点（查阅路径）；「在正文中定位」之后出现「返回阅读位置」（按 Esc 也行）
  //   键盘和读屏：打开、点进下一层以后焦点在侧栏上，关闭后回到入口。抽屉和底部卡片盖着正文，焦点留在里面；
  //     让位时正文照样能用，入口上按 Tab 进侧栏，侧栏走到头接着往后是入口后面的正文
  // ============================================================
  var RN = { MIN: 360, MAX: 460, GAP: 24, RAIL: 64 };
  var root = document.documentElement;
  var paperEl = $(".paper");
  var rnote = null, rnBody = null, rnCrumbs = null, rnReturn = null;
  var rail = null, railNodes = [];
  var rn = { stack: [], origin: null, saved: null, notice: "" };
  // 知识库条目、别的文章的块：构建时嵌在页面末尾（build.mjs 的 panelData），只有这一页点得到的
  var rnData = { kb: {}, ext: {} };
  try { var rnJson = $("#rn-data"); if (rnJson) rnData = JSON.parse(rnJson.textContent); } catch (err) {}

  function rnGeometry() {
    var vw = root.clientWidth, pw = paperEl.offsetWidth;
    var gutter = (vw - pw) / 2;
    var w = Math.max(RN.MIN, Math.min(RN.MAX, vw - pw - RN.RAIL - 2 * RN.GAP));
    var shift = Math.max(0, Math.ceil((vw + pw) / 2 - (vw - 2 * RN.GAP - w)));
    var aside = $(".aside");
    var tocNeed = aside ? 13 * parseFloat(getComputedStyle(aside).fontSize) + 40 : 0;
    return {
      mode: phone() ? "sheet" : vw >= pw + RN.MIN + 2 * RN.GAP + RN.RAIL ? "shift" : "drawer",
      w: w, shift: shift, left: (vw + pw) / 2 - shift + RN.GAP,
      rail: body.classList.contains("with-margin-toc") && gutter - shift < tocNeed,
      railX: Math.max(8, (gutter - shift) / 2),
    };
  }

  function rnLayout() {
    if (!rnote) return;
    var g = rnGeometry(), open = rnote.classList.contains("is-open");
    root.dataset.rnMode = g.mode;
    root.style.setProperty("--rn-w", g.w + "px");
    root.style.setProperty("--rn-left", g.left + "px");
    root.style.setProperty("--rn-shift", (open && g.mode === "shift" ? g.shift : 0) + "px");
    root.style.setProperty("--rn-rail-x", g.railX + "px");
    root.classList.toggle("rn-open", open);
    root.classList.toggle("rn-railed", open && g.mode === "shift" && g.rail && !!rail);
    fitRail();
    if (open && g.mode !== "shift") { rnote.setAttribute("role", "dialog"); rnote.setAttribute("aria-modal", "true"); }
    else { rnote.removeAttribute("role"); rnote.removeAttribute("aria-modal"); }
  }

  function buildRnote() {
    rnote = document.createElement("aside");
    rnote.className = "rnote";
    rnote.id = "rnote";
    rnote.setAttribute("aria-label", "注解与引用");
    rnote.setAttribute("tabindex", "-1");
    rnote.innerHTML = '<div class="rnote-top"><nav class="rnote-crumbs" aria-label="查阅路径"></nav>' +
      '<button type="button" class="ib rnote-close" aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
      '<div class="rnote-body"></div>';
    document.body.appendChild(rnote);
    rnBody = $(".rnote-body", rnote);
    rnCrumbs = $(".rnote-crumbs", rnote);

    rnReturn = document.createElement("button");
    rnReturn.type = "button";
    rnReturn.className = "rn-return";
    rnReturn.hidden = true;
    rnReturn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14l-4-4 4-4"/><path d="M5 10h9a5 5 0 0 1 0 10h-2"/></svg>返回阅读位置';
    document.body.appendChild(rnReturn);

    // 手机底部卡片：在顶栏上往下滑关闭
    var startY = null;
    $(".rnote-top", rnote).addEventListener("touchstart", function (e) { startY = e.touches[0].clientY; }, { passive: true });
    $(".rnote-top", rnote).addEventListener("touchend", function (e) {
      if (startY !== null && e.changedTouches[0].clientY - startY > 60 && root.dataset.rnMode === "sheet") rnClose();
      startY = null;
    });
  }

  // 竖线目录：节点来自左栏目录（一级 → 带序号的圆点，二级 → 小点，更深的不显示）
  //   窗口放不下时只显示正在读的那几章的小点（fitRail 加的 is-tight、syncRail 加的 is-near）
  function buildRail() {
    var links = $$(".aside [data-toc]");
    if (links.length < 2) return;
    rail = document.createElement("nav");
    rail.className = "rn-rail";
    rail.setAttribute("aria-label", "目录（简略）");
    var n = 0, chapter = "";
    links.forEach(function (a) {
      var level = Number((a.parentElement.className.match(/lv(\d)/) || [0, 9])[1]);
      if (level > 2) return;
      var b = document.createElement("button");
      b.type = "button";
      b.className = level === 1 ? "rn-node" : "rn-dot";
      b.dataset.id = a.dataset.toc;
      if (level === 1) chapter = a.dataset.toc;
      b.dataset.chapter = chapter;
      b.setAttribute("aria-label", shownText(a));
      b.innerHTML = (level === 1 ? String(++n) : "") + '<span class="rn-tip" aria-hidden="true">' + a.firstElementChild.innerHTML + "</span>";
      rail.appendChild(b);
      railNodes.push(b);
    });
    document.body.appendChild(rail);
    rail.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (b) gotoHeading({ preventDefault: function () {} }, b.dataset.id);
    });
  }

  function fitRail() {
    if (!rail) return;
    rail.classList.remove("is-tight");
    rail.classList.toggle("is-tight", rail.offsetTop + rail.offsetHeight > window.innerHeight - 16);
  }

  function syncRail(ids) {
    if (!railNodes.length) return;
    var first = -1;
    railNodes.forEach(function (b, i) { if (first < 0 && ids.indexOf(b.dataset.id) !== -1) first = i; });
    railNodes.forEach(function (b, i) {
      b.classList.toggle("is-on", ids.indexOf(b.dataset.id) !== -1);
      b.classList.toggle("is-passed", first !== -1 && i < first);
      b.classList.toggle("is-near", ids.indexOf(b.dataset.chapter) !== -1);
    });
  }

  // 看得见的文字：公式里给读屏软件的那一份不算，不然同一个公式出现两遍
  function shownText(el) {
    var c = el.cloneNode(true);
    $$(".katex-mathml", c).forEach(function (m) { m.parentNode.removeChild(m); });
    return c.textContent.trim();
  }
  // 补充块（::: note）→ 侧栏里的一项；标题就是入口上的名称
  function noteItem(section) {
    var name = $(".sb-note-name", section);
    return { kind: "note", id: section.id, title: name ? shownText(name) : "补充" };
  }
  // 一个引用 → 侧栏里的一项 { kind, id, key, name, title }
  function refItem(el) {
    var kind = el.dataset.xref;
    if (kind === "missing") return { kind: kind, name: el.dataset.name, title: el.dataset.name.replace(/^#/, "") };
    if (kind === "kb") {
      var entry = rnData.kb[el.dataset.kb];
      var name = shownText(el);
      return entry ? { kind: kind, key: el.dataset.kb, title: entry.title } : { kind: "missing", name: name, title: name };
    }
    if (kind === "rev") return { kind: kind, title: "修订记录" };
    if (kind === "note") {
      var own = el.closest(".sb-note[id]");
      return own && prose.contains(own) ? noteItem(own) : null;   // 侧栏里已经展开的补充，入口只是标题
    }
    if (kind === "ext") {
      var block = rnData.ext[el.dataset.key];
      return block ? { kind: kind, key: el.dataset.key, title: block.label } : null;   // 没有数据：当普通链接打开原文
    }
    var id;
    try { id = decodeURIComponent(el.getAttribute("href").slice(1)); } catch (err) { return null; }
    var target = document.getElementById(id);
    if (!target) return null;
    if (target.classList.contains("sb-note")) return noteItem(target);
    var label = kind === "block" ? $(".sb-label", target) : null;
    return { kind: kind, id: id, title: label ? label.textContent : textOf(target).trim() || shownText(target) };
  }
  function sameItem(a, b) { return a && b && a.kind === b.kind && a.id === b.id && a.key === b.key && a.name === b.name; }

  // 从正文复制一份（去掉 id、行号、高亮），里面的引用照样能点
  function cloneForPanel(el) {
    var c = el.cloneNode(true);
    [c].concat($$("[id], [data-line], .flash, .is-viewing", c)).forEach(function (x) {
      x.removeAttribute("id"); x.removeAttribute("data-line");
      x.classList.remove("flash", "is-viewing");
    });
    // 插图：去掉正文里那份的控制条和播放状态，放进侧栏后重新初始化（rnRender 末尾）
    $$(".fig-ctl, .fig-cap", c).forEach(function (x) { x.parentNode.removeChild(x); });
    $$(".fig-off", c).forEach(function (x) { x.classList.remove("fig-off"); });
    $$(".fig", c).forEach(function (x) { x.removeAttribute("data-ready"); });
    // 结论块的公式：在侧栏里按侧栏宽度重新缩放
    $$(".formula[data-fit]", c).forEach(function (x) { x.removeAttribute("data-fit"); x.removeAttribute("data-fit-w"); });
    return c;
  }

  function rnRender() {
    var item = rn.stack[rn.stack.length - 1];
    // 顶栏：只有一层时写这是什么；点进去以后是查阅路径
    var kind = item.kind === "missing" ? "知识库" : item.kind === "note" ? "本文 · 补充" : item.kind === "heading" ? "本文 · 章节" : item.kind === "rev" ? "本文 · 修订"
      : item.kind === "kb" ? "知识库 · " + rnData.kb[item.key].kind
      : (item.kind === "ext" ? "其他文章 · " : "本文 · ") + item.title.replace(/\s*\d+$/, "");
    rnCrumbs.innerHTML = rn.stack.length > 1 ? rn.stack.map(function (it, i) {
      return i === rn.stack.length - 1 ? '<span class="here">' + esc(it.title) + "</span>"
        : '<button type="button" data-crumb="' + i + '">' + esc(it.title) + "</button>";
    }).join('<span class="sep">›</span>') : '<span class="rnote-kind">' + esc(kind) + "</span>";
    var html = rn.notice ? '<p class="rnote-notice">' + esc(rn.notice) + "</p>" : "";
    var target = item.id ? document.getElementById(item.id) : null;
    if (item.kind === "missing") {
      html += '<h3 class="rnote-title">' + esc(item.title) + '</h3><p class="rnote-empty">条目整理中。</p>';
      rnBody.innerHTML = html;
    } else if (item.kind === "kb") {
      rnBody.innerHTML = html + rnData.kb[item.key].panel;   // 条目的排版由 build.mjs 的 kbPanelHtml 生成
    } else if (item.kind === "rev") {
      rnBody.innerHTML = html + $("#rev-tpl").innerHTML;
    } else if (item.kind === "ext") {
      var x = rnData.ext[item.key];
      rnBody.innerHTML = html + '<div class="prose rnote-prose">' + x.html + "</div>" +
        '<div class="rnote-actions"><span class="rnote-from">出自《' + esc(x.title) + '》</span>' +
        '<a href="' + esc(x.url + "#" + encodeURIComponent(item.key.slice(item.key.indexOf("#") + 1))) + '">打开原文 ›</a></div>';
    } else {
      var noteName = item.kind === "note" ? $(".sb-note-name", target) : null;
      html += (noteName ? '<h3 class="rnote-title">' + noteName.innerHTML + "</h3>" : item.kind === "heading" ? '<h3 class="rnote-title">' + esc(item.title) + "</h3>" : "") +
        '<div class="prose rnote-prose"></div>' +
        '<div class="rnote-actions"><button type="button" data-locate>在正文中定位 ›</button></div>';
      rnBody.innerHTML = html;
      var box = $(".rnote-prose", rnBody);
      if (item.kind === "block") box.appendChild(cloneForPanel(target));
      else if (item.kind === "note") {
        var copy = cloneForPanel($(".sb-note-body", target));
        while (copy.firstChild) box.appendChild(copy.firstChild);
      }
      else {
        // 章节：标题后面的第一块内容
        var next = target.nextElementSibling;
        while (next && /^H[1-6]$/.test(next.tagName)) next = next.nextElementSibling;
        if (next) box.appendChild(cloneForPanel(next));
      }
    }
    rnote.setAttribute("aria-label", "注解与引用：" + item.title);
    initFigures(rnBody);
    initFit(rnBody);
    rnBody.scrollTop = 0;
  }

  // 入口的状态：哪一个引用正开着
  function markOrigin(el) {
    $$(".xref.is-viewing").forEach(function (x) { x.classList.remove("is-viewing"); x.setAttribute("aria-expanded", "false"); });
    if (el) { el.classList.add("is-viewing"); el.setAttribute("aria-expanded", "true"); }
  }

  function rnOpen(item, origin) {
    rn.notice = "";
    if (origin) {
      if (rnote.classList.contains("is-open") && rn.origin === origin && rn.stack.length === 1) { rnClose(); return; }
      rn.stack = [item];
      markOrigin(origin);
      rn.origin = origin;
    } else {
      var at = -1;
      rn.stack.forEach(function (it, i) { if (sameItem(it, item)) at = i; });
      if (at >= 0) { rn.stack = rn.stack.slice(0, at + 1); rn.notice = "「" + item.title + "」已经在查阅路径里，回到了这一层。"; }
      else rn.stack.push(item);
    }
    if (current) closePanel(true);
    rnote.classList.add("is-open");
    rnLayout();
    rnRender();
  }

  function rnClose(keepFocus) {
    if (!rnote || !rnote.classList.contains("is-open")) return;
    var inside = rnote.contains(document.activeElement);
    rnote.classList.remove("is-open");
    rnLayout();
    markOrigin(null);
    if (!keepFocus && inside && rn.origin) rn.origin.focus({ preventScroll: true });
  }

  function rnLocate(el) {
    if (!el) return;
    rn.saved = window.scrollY;
    if (root.dataset.rnMode !== "shift") rnClose(true);
    el.scrollIntoView({ block: "center", behavior: motion() });
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    setTimeout(function () { el.classList.remove("flash"); }, 1700);
    rnReturn.hidden = false;
    focusAt(el);
  }
  function rnGoBack() {
    window.scrollTo({ top: rn.saved, behavior: motion() });
    if (rn.origin) {
      rn.origin.classList.remove("flash"); void rn.origin.offsetWidth; rn.origin.classList.add("flash");
      rn.origin.focus({ preventScroll: true });
    }
    rnReturn.hidden = true;
  }

  // Tab：盖着正文时在侧栏里打转；让位时入口 → 侧栏 → 入口后面的正文，倒着走也一样
  function rnTab(e) {
    var at = document.activeElement, stops = tabStops(rnote), first = stops[0], last = stops[stops.length - 1];
    var inside = rnote.contains(at), leaving = e.shiftKey ? at === rnote || at === first : at === last;
    if (root.dataset.rnMode !== "shift") {
      if (!inside || leaving) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    } else if (inside && leaving) {
      rn.origin.focus({ preventScroll: true });   // 往后走时浏览器接着从入口移到下一个
      if (e.shiftKey) e.preventDefault();
    } else if (!inside && !e.shiftKey && at === rn.origin) { e.preventDefault(); rnote.focus({ preventScroll: true }); }
  }

  if (isPost && prose && ($("[data-xref]", prose) || $("#rev-tpl"))) {
    buildRnote();
    buildRail();
    rnLayout();
    onScroll();
    $$("[data-xref]").forEach(function (x) {
      if (rnote.contains(x) || !refItem(x)) return;   // 没有数据的当普通链接
      x.setAttribute("aria-controls", "rnote");
      x.setAttribute("aria-expanded", "false");
    });

    document.addEventListener("click", function (e) {
      var plain = !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button);
      var ref = e.target.closest("[data-xref]");
      if (ref && plain) {
        var item = refItem(ref);
        if (!item) return;
        e.preventDefault();
        var fromPanel = rnote.contains(ref);
        rnOpen(item, fromPanel ? null : ref);
        // 焦点移到侧栏。让位时用鼠标点开的留在入口上：空格、PageDown 还是翻正文，按 Tab 就进侧栏（rnTab）
        if (rnote.classList.contains("is-open") && (fromPanel || e.detail === 0 || root.dataset.rnMode !== "shift")) rnote.focus({ preventScroll: true });
        return;
      }
      var go = e.target.closest("[data-rev-go]");   // 修订记录里写到的章节：直接跳过去
      if (go && plain) { e.preventDefault(); rnLocate(document.getElementById(decodeURIComponent(go.getAttribute("href").slice(1)))); return; }
      if (e.target.closest(".rnote-close")) { rnClose(); return; }
      var crumb = e.target.closest("[data-crumb]");
      if (crumb) { rn.stack = rn.stack.slice(0, Number(crumb.dataset.crumb) + 1); rn.notice = ""; rnRender(); rnote.focus({ preventScroll: true }); return; }
      if (e.target.closest("[data-locate]")) { rnLocate(document.getElementById(rn.stack[rn.stack.length - 1].id)); return; }
      if (e.target.closest(".rn-return")) { rnGoBack(); return; }
      // 抽屉、底部卡片：点外面关闭（让位时侧栏是固定的一栏，不因为点正文关闭）
      if (root.dataset.rnMode !== "shift" && rnote.classList.contains("is-open") && !rnote.contains(e.target) && !e.target.closest(".utils, .panel, .scrim")) rnClose();
    });
    // 没写的条目是 <span role="button">：回车、空格也能打开
    document.addEventListener("keydown", function (e) {
      if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("span[data-xref]")) { e.preventDefault(); e.target.click(); }
      if (current || e.defaultPrevented || composing(e)) return;   // 浮层开着：按键是给浮层的
      var open = rnote.classList.contains("is-open");
      if (e.key === "Tab" && open) rnTab(e);
      else if (e.key === "Escape" && open) { e.preventDefault(); rnClose(); }
      else if (e.key === "Escape" && !rnReturn.hidden) { e.preventDefault(); rnGoBack(); }
    });
    onSize(paperEl, rnLayout);
    window.addEventListener("resize", rnLayout);
  }
  // 补充的内容从这里开始才收起来：脚本没加载成、中途出错时一直显示在正文里（prefs.js、_rnote.scss）
  root.classList.add("notes-ready");

  onScroll();

  // ============================================================
  // 搜索
  //   比对前把两边的写法统一（norm）：全角半角、大小写、中文和西文之间有没有空格都一样，「Euler公式」=「Euler 公式」
  //   排序：标题里有整个短语 → 小标题、段落里有 → 所有的词在同一段里 → 标题和标签凑齐 → 分散在各处
  //   本文搜索在网页上取文字，全站搜索用构建时取好的（scripts/search-text.mjs），取法一样，两边要一起改
  // ============================================================
  var input = $("#search-input"), results = $("#search-results"), note = $("#search-note"), statusBox = $("#search-status"), more = $("#search-more");
  var scopeBox = $("#search-scope");
  var scope = isPost ? "post" : "site";
  var siteIndex = null, siteLoading = null, selected = -1, blocks = null;
  var PAGE = { post: 40, site: 30 }, found = [], limit = 0, query = null;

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
      .then(function (j) {
        siteIndex = j.map(function (p) {
          var tags = p.tags || [];
          // 小标题和段落一起比，按出现的先后
          var units = p.headings.map(function (h, i) { return { text: h.text, n: norm(h.text), head: i, isHead: true }; })
            .concat(p.blocks.map(function (b) { return { text: b[1], n: norm(b[1]), head: b[0] }; }));
          return { p: p, title: norm(p.title), tags: tags.map(function (t) { return norm(t).s; }), units: units,
            all: [norm(p.title).s, norm(tags.join("、")).s].concat(units.map(function (u) { return u.n.s; })).join("\n") };
        });
        runSearch();
      })
      .catch(function () { siteLoading = null; if (scope === "site") say("搜索索引加载失败，请检查网络后重试。"); });
    return siteLoading;
  }

  // 统一写法，同时记着每个字在原文的哪里（标出命中、截摘录都在原文上做，原文不改）
  var HAN = /[\u3400-\u9fff\uf900-\ufaff]/, WORD = /[0-9a-z\u00c0-\u024f\u0370-\u03ff]/, SIGN = /[=+\-\u2212<>\u2264\u2265]/;
  function norm(text) {
    var s = "", at = [], gap = -1;
    for (var i = 0; i < text.length; i++) {
      if (/\s/.test(text[i])) { if (s && gap < 0) gap = i; continue; }
      var c = (text[i].normalize ? text[i].normalize("NFKC") : text[i]).toLowerCase();
      if (gap >= 0) {
        // 中文和西文之间、等号加号两边的空格去掉；别处的空格留一个，英文单词才分得开
        var l = s[s.length - 1], r = c[0];
        if (!(HAN.test(l) && WORD.test(r)) && !(WORD.test(l) && HAN.test(r)) && !SIGN.test(l) && !SIGN.test(r)) { s += " "; at.push(gap); }
        gap = -1;
      }
      for (var j = 0; j < c.length; j++) { s += c[j]; at.push(i); }
    }
    return { s: s, at: at };
  }
  // 搜的话 → 整个短语 + 拆开的词（空格处、中文和西文相接处断开；只有标点的不算词）
  function parseQuery(q) {
    var phrase = norm(q).s, pieces = phrase.match(/[\u3400-\u9fff\uf900-\ufaff]+|[^\s\u3400-\u9fff\uf900-\ufaff]+/g) || [];
    var ts = pieces.filter(function (t) { return /[0-9a-z]|[^\x00-\x7f\u3000-\u303f]/.test(t); });
    if (!ts.length) ts = pieces;
    return { phrase: phrase, terms: ts.filter(function (t, i) { return ts.indexOf(t) === i; }) };
  }
  function count(s, q) { return q.terms.filter(function (t) { return s.indexOf(t) !== -1; }).length; }
  // 3 有整个短语，2 所有的词都有，不到 1 只有一部分，0 没有
  function rate(s, q) {
    if (s.indexOf(q.phrase) !== -1) return 3;
    var n = count(s, q);
    return n === q.terms.length ? 2 : n / q.terms.length;
  }

  // 命中的位置（原文里的 [起, 止]）：有整个短语就只标短语，不然标各个词
  function hits(n, q) {
    var list = [];
    (n.s.indexOf(q.phrase) !== -1 ? [q.phrase] : q.terms).forEach(function (t) {
      for (var i = n.s.indexOf(t); i !== -1; i = n.s.indexOf(t, i + t.length)) list.push([n.at[i], n.at[i + t.length - 1] + 1, t]);
    });
    return list.sort(function (a, b) { return a[0] - b[0] || b[1] - a[1]; });
  }
  // 高亮。from、to：只取原文的这一段
  function mark(text, list, from, to) {
    var html = "", pos = from || 0, end = to == null ? text.length : to;
    list.forEach(function (h) {
      var a = Math.max(pos, h[0]), b = Math.min(end, h[1]);
      if (b <= a) return;
      html += esc(text.slice(pos, a)) + "<mark>" + esc(text.slice(a, b)) + "</mark>";
      pos = b;
    });
    return html + esc(text.slice(pos, end));
  }
  // 摘录：截命中的词最齐的那一段
  function snippet(text, n, q) {
    var list = hits(n, q), at = 0, best = 0;
    list.forEach(function (h, i) {
      var seen = {}, k = 0;
      for (var j = i; j < list.length && list[j][0] < h[0] + 70; j++) if (!has(seen, list[j][2])) { seen[list[j][2]] = 1; k++; }
      if (k > best) { best = k; at = h[0]; }
    });
    var from = Math.max(0, at - 30), to = Math.min(text.length, Math.max(at + 70, 80));
    return (from > 0 ? "…" : "") + mark(text, list, from, to) + (to < text.length ? "…" : "");
  }

  // 正文里的可搜索段落：跳过代码、插图和公式；只有数字、字母和简单符号的公式（年份、n = 17）留下
  function mathText(el) {
    var m = $("math", el);   // 被标点拆开的公式只有第一段有，不会取两遍
    if (!m || $("msup, msub, msubsup, mfrac, msqrt, mroot, mover, munder, munderover, mtable, menclose", m)) return "";
    var s = m.textContent.replace(/[\u2061\u200b\u00a0]/g, "");
    return /^[A-Za-z0-9 .,+=()/:!'%]+$/.test(s) ? s : "";
  }
  function textOf(el) {
    var s = "";
    el.childNodes.forEach(function (n) {
      if (n.nodeType === 3) s += n.nodeValue;
      else if (n.nodeType !== 1) return;
      else if (n.matches(".katex, .katex-error")) s += mathText(n);
      else if (!n.matches("ul, ol, pre, .formula, p, .fig, .fig-err")) s += textOf(n) + (n.matches(".sb-head") ? " " : "");
    });
    return s;
  }
  function postBlocks() {
    if (blocks) return blocks;
    var section = "";
    blocks = [];
    $$("#prose h1, #prose h2, #prose h3, #prose h4, #prose p, #prose li, #prose td, #prose th").forEach(function (el) {
      if (el.closest(".fig")) return;   // 插图里的步骤说明不算正文
      var isHead = /^H[1-3]$/.test(el.tagName), text = textOf(el).replace(/\s+/g, " ").trim();
      if (isHead) section = text;
      if (text) blocks.push({ el: el, text: text, n: norm(text), section: isHead ? "" : section });
    });
    return blocks;
  }

  function searchPost(q) {
    // 有整个短语的在前，其余按正文的先后
    var list = [[], []];
    postBlocks().forEach(function (b, i) {
      var r = rate(b.n.s, q);
      if (r >= 2) list[r === 3 ? 0 : 1].push({ block: i });
    });
    return list[0].concat(list[1]);
  }
  function searchSite(q) {
    return siteIndex.map(function (x) {
      if (count(x.all, q) < q.terms.length) return null;
      var title = rate(x.title.s, q), tag = x.tags.indexOf(q.phrase) !== -1, near = rate(x.title.s + "\n" + x.tags.join("\n"), q);
      var best = null, value = 0, many = 0;
      x.units.forEach(function (u) {
        var r = rate(u.n.s, q);
        if (r >= 2) many++;
        if (r > value) { value = r; best = u; }
      });
      var tier = title === 3 ? 6 : value === 3 ? 5 : title === 2 || value === 2 ? 4 : near >= 2 ? 3 : 1;
      var bonus = (tag ? .4 : 0) + (value >= 2 && best.isHead ? .3 : 0) + Math.min(many, 29) / 100;
      return { x: x, best: best, value: value, inTitle: title >= 2, tier: tier, score: tier + bonus };
    }).filter(Boolean).sort(function (a, b) { return b.score - a.score || b.x.p.date.localeCompare(a.x.p.date); });
  }

  function postRow(r) {
    var b = blocks[r.block];
    return 'href="#" data-block="' + r.block + '"><span class="r-snip">' + snippet(b.text, b.n, query) + "</span>" +
      (b.section ? '<span class="r-meta">' + esc(b.section) + "</span>" : "");
  }
  function siteRow(r) {
    var p = r.x.p, u = r.best, tags = (p.tags || []).join("、");
    // 命中在正文里：链到那一节。标题就对上了、或者词分散在各处：链到开头，不跳到不相干的小标题
    var head = !r.inTitle && r.value >= 2 && u.head >= 0 ? p.headings[u.head] : null;
    var snip = u && r.value >= 2 ? (u.isHead ? "§ " : "") + snippet(u.text, u.n, query)
      : r.tier === 3 && !r.inTitle ? "标签：" + mark(tags, hits(norm(tags), query))
      : u && !r.inTitle ? snippet(u.text, u.n, query) : esc(p.summary.slice(0, 80)) + (p.summary.length > 80 ? "…" : "");
    return 'href="' + esc(p.url + (head ? "#" + encodeURIComponent(head.id) : "")) + '">' +
      '<span class="r-title">' + mark(p.title, hits(r.x.title, query)) + '<span class="r-meta">' + esc(p.category) + " · " + p.date.replace(/-/g, ".") + "</span></span>" +
      '<span class="r-snip">' + snip + "</span>";
  }

  // 一句话：看得见的写在结果上面；读屏软件听的在 #search-status（aria-live）
  function say(text, heard) { note.textContent = text; statusBox.textContent = heard || text; }
  function select(i) {
    selected = i;
    $$("a", results).forEach(function (a, k) { a.setAttribute("aria-selected", String(k === i)); });
    var a = i < 0 ? null : $("#sr-" + i);
    if (a) { input.setAttribute("aria-activedescendant", a.id); a.scrollIntoView({ block: "nearest" }); }
    else input.removeAttribute("aria-activedescendant");
  }
  function renderResults() {
    var shown = found.slice(0, limit), row = scope === "post" ? postRow : siteRow, unit = scope === "post" ? " 处" : " 篇", rest = found.length - shown.length;
    // 焦点一直在输入框里，用方向键选；结果不占 Tab
    results.innerHTML = shown.map(function (r, i) { return '<li role="none"><a role="option" id="sr-' + i + '" tabindex="-1" aria-selected="false" ' + row(r) + "</a></li>"; }).join("");
    input.setAttribute("aria-expanded", String(!!shown.length));
    more.hidden = rest <= 0;
    if (rest > 0) {
      $("span", more).textContent = "共 " + found.length + unit + "，先显示 " + shown.length + unit;
      $("button", more).textContent = "再显示 " + Math.min(rest, PAGE[scope]) + unit;
    }
    select(-1);
    say("", found.length ? "共 " + found.length + unit + (rest > 0 ? "，先显示 " + shown.length + unit : "") : "");
  }
  function runSearch() {
    var q = input.value.trim();
    query = parseQuery(q);
    found = [];
    limit = PAGE[scope];
    if (query.terms.length && scope === "site" && !siteIndex) { renderResults(); say("正在加载索引…"); loadSite(); return; }
    if (query.terms.length) found = scope === "post" ? searchPost(query) : searchSite(query);
    renderResults();
    results.scrollTop = 0;
    if (query.terms.length && !found.length) say("没有找到「" + q + "」" + (scope === "post" ? "，试试搜全站。" : "。"));
  }

  function choose(a) {
    if (!a) return;
    if (a.dataset.block != null) {
      var el = blocks[Number(a.dataset.block)].el;
      closePanel(true);
      // 在补充里：滚到入口，在侧栏里打开
      var inNote = el.closest(".sb-note"), entry = inNote && $(".xref--note", inNote);
      if (entry && rnote) {
        if (!(rnote.classList.contains("is-open") && rn.origin === entry && rn.stack.length === 1)) rnOpen(noteItem(inNote), entry);
        el = entry;
      }
      el.scrollIntoView({ block: "center", behavior: motion() });
      el.classList.remove("flash");
      void el.offsetWidth;
      el.classList.add("flash");
      setTimeout(function () { el.classList.remove("flash"); }, 1700);
      focusAt(entry && rnote && root.dataset.rnMode !== "shift" ? rnote : el);
    } else {
      location.href = a.href;
    }
  }

  if (input) {
    // 拼音还没选字时不搜，选好了再搜
    input.addEventListener("input", function (e) { if (!e.isComposing) runSearch(); });
    input.addEventListener("compositionend", runSearch);
    input.addEventListener("keydown", function (e) {
      if (composing(e)) return;
      var items = $$("a", results);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!items.length) return;
        select(e.key === "ArrowDown" ? (selected + 1) % items.length : (selected <= 0 ? items.length : selected) - 1);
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
    $("button", more).addEventListener("click", function () {
      var next = limit, top = results.scrollTop;
      limit += PAGE[scope];
      renderResults();
      results.scrollTop = top;
      input.focus({ preventScroll: true });
      select(next);   // 接着从新出来的第一条往下选
    });
  }

  // ============================================================
  // 插图（scripts/figure.mjs 生成，样式见 _figure.scss）
  //   线宽：--fig-k = SVG 宽度 / 显示宽度，线和点按屏幕像素画
  //   作图动画（.fig-anim）：一开始显示画完的图；▶ 从头一步一步画，‹ › 单步，进度格可以直接点
  //     每一步新出现的东西按代码顺序画：线、圆一笔画出来（描边动画），点、标签、填色淡入
  //   右侧栏、后台预览里新放进来的图调用 window.blogFigures.init(容器)
  // ============================================================
  var figSizer = window.ResizeObserver ? new ResizeObserver(function (entries) {
    entries.forEach(function (e) {
      var fig = e.target.closest(".fig"), w = e.contentRect.width;
      if (!fig || !w) return;
      if (e.target === fig) { if (Number(fig.dataset.fitW) !== fig.clientWidth) fitFigure(fig); }
      else fig.style.setProperty("--fig-k", (Number(fig.dataset.w) / w).toFixed(3));
    });
  }) : null;
  var FIG_ICON = {
    restart: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5a5.5 5.5 0 1 1-5.3 7h1.6A4 4 0 1 0 8 4v2L4.8 3.3 8 .5z"/></svg>',
    prev: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 3 5.5 8l5 5V3z"/></svg>',
    next: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3l5 5-5 5V3z"/></svg>',
    play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.5v11L13 8z"/></svg>',
    pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z"/></svg>'
  };

  // 标签有最小字号，图缩得太窄时标签会互相压住：压住 3 对以上的静态图加 .fig-wide，
  // 保持 FIG_WIDE 的宽度（和电脑上的比例一样），在自己的区域里横向滑动（_figure.scss）
  var FIG_WIDE = 480;
  function fitFigure(fig) {
    var stage = $(".fig-stage", fig), w = fig.clientWidth;
    if (!stage || !w || fig.classList.contains("fig-anim")) return;
    fig.dataset.fitW = w;
    fig.classList.remove("fig-wide");
    if (w >= FIG_WIDE * (parseFloat(getComputedStyle(fig).getPropertyValue("--fig-s")) || 1)) return;
    var r = $$(".fig-lb", stage).map(function (e) { return e.getBoundingClientRect(); }), hit = 0;
    for (var i = 0; i < r.length; i++) for (var j = i + 1; j < r.length; j++) {
      if (Math.min(r[i].right, r[j].right) - Math.max(r[i].left, r[j].left) > 1 &&
          Math.min(r[i].bottom, r[j].bottom) - Math.max(r[i].top, r[j].top) > 1) hit++;
    }
    if (hit >= 3) fig.classList.add("fig-wide");
  }

  function initFigures(root) {
    $$(".fig", root).forEach(function (fig) {
      if (fig.dataset.ready) return;
      fig.dataset.ready = "1";
      if (figSizer) $$(".fig-stage", fig).forEach(function (stage) { figSizer.observe(stage); });
      if (Number(fig.dataset.steps)) figPlayer(fig);
      fitFigure(fig);
      if (figSizer) figSizer.observe(fig);   // 转屏、拖宽窗口后重新判断
    });
  }
  window.blogFigures = { init: initFigures };

  function figPlayer(fig) {
    var N = Number(fig.dataset.steps);
    var caps = $$(".fig-steps li", fig).map(function (li) { return li.innerHTML; });
    var els = $$("[data-s]", fig);
    var bar = document.createElement("div");
    bar.className = "fig-ctl";
    var dotsHtml = "";
    for (var k = 1; k <= N; k++) dotsHtml += '<button type="button" data-k="' + k + '" aria-label="第 ' + k + ' 步"></button>';
    bar.innerHTML =
      '<button type="button" data-a="restart" aria-label="回到开头" title="回到开头">' + FIG_ICON.restart + "</button>" +
      '<button type="button" data-a="prev" aria-label="上一步" title="上一步">' + FIG_ICON.prev + "</button>" +
      '<button type="button" data-a="play" class="fig-play" aria-label="播放" title="播放">' + FIG_ICON.play + "</button>" +
      '<button type="button" data-a="next" aria-label="下一步" title="下一步">' + FIG_ICON.next + "</button>" +
      '<div class="fig-dots" role="group" aria-label="步骤">' + dotsHtml + "</div>";
    var cap = document.createElement("div");
    cap.className = "fig-cap";
    cap.setAttribute("aria-live", "polite");
    fig.appendChild(bar);
    fig.appendChild(cap);
    var btn = function (a) { return $('[data-a="' + a + '"]', bar); };
    var dots = $$(".fig-dots button", bar);
    var state = N, playing = false, timer = 0, anims = [];
    // 分镜头（step 后面写了 view）：每个 .fig-scene 管一段步骤，往后播到新镜头时从旧画面拉远／推近过去
    var scenes = $$(".fig-scene", fig), curScene = scenes.length - 1, ZOOM = 1100;
    function sceneAt(i) {
      for (var k = 0; k < scenes.length; k++) if (i <= Number(scenes[k].dataset.to)) return k;
      return scenes.length - 1;
    }
    function viewOf(el) { return el.dataset.view.split(",").map(Number); }
    function zoomScenes(from, to) {
      var a = viewOf(scenes[from]), b = viewOf(scenes[to]);
      var k = (a[1] - a[0]) / (b[1] - b[0]);
      var tx = (a[0] - b[0]) / (b[1] - b[0]) * 100, ty = (b[3] - a[3]) / (b[3] - b[2]) * 100;
      var shrink = "translate(" + tx + "%, " + ty + "%) scale(" + k + ")";
      var grow = "scale(" + 1 / k + ") translate(" + -tx + "%, " + -ty + "%)";
      var old = scenes[from];
      old.hidden = false;
      var o = old.animate([{ transform: "none", opacity: 1 }, { transform: shrink, opacity: 0 }], { duration: ZOOM, easing: "ease-in-out" });
      o.onfinish = function () { old.hidden = true; };
      anims.push(o);
      anims.push(scenes[to].animate([{ transform: grow, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: ZOOM, easing: "ease-in-out" }));
    }

    function setPlaying(on) {
      playing = on;
      btn("play").innerHTML = on ? FIG_ICON.pause : FIG_ICON.play;
      btn("play").setAttribute("aria-label", on ? "暂停" : "播放");
      btn("play").title = on ? "暂停" : "播放";
    }
    function stop() {
      clearTimeout(timer);
      anims.forEach(function (a) { a.cancel(); });
      anims = [];
    }
    function isStroke(e) {
      return e.tagName.toLowerCase() === "path" && Number(e.dataset.len) > 0 && !e.classList.contains("fe-pt") &&
        !e.classList.contains("f-dashed") && !e.classList.contains("f-dotted");
    }
    function show(i, animate) {
      stop();
      state = i;
      els.forEach(function (e) { e.classList.toggle("fig-off", Number(e.dataset.s) > i); });
      var zoom = false;
      if (scenes.length) {
        var sc = sceneAt(i);
        zoom = !!(animate && motion() === "smooth" && scenes[0].animate && sc > curScene);
        scenes.forEach(function (el, k) { el.hidden = k !== sc; });
        if (zoom) zoomScenes(curScene, sc);
        curScene = sc;
      }
      dots.forEach(function (d, k) {
        d.classList.toggle("on", k < i); d.classList.toggle("cur", k === i - 1);
        if (k === i - 1) d.setAttribute("aria-current", "step"); else d.removeAttribute("aria-current");
      });
      btn("prev").disabled = i === 0;
      btn("next").disabled = i === N;
      cap.innerHTML = i === 0 ? '<span class="n">共 ' + N + " 步</span>点 ▶ 开始作图"
        : '<span class="n">第 ' + i + " 步 / 共 " + N + " 步</span>" + (caps[i - 1] || "");
      return animate && motion() === "smooth" && els[0] && els[0].animate ? animateStep(i, zoom ? ZOOM * 0.8 : 0) : 300;
    }
    function animateStep(i, t0) {
      var groups = {}, keys = [];
      els.forEach(function (e) {
        if (Number(e.dataset.s) !== i) return;
        var o = Number(e.dataset.o);
        if (!groups[o]) { groups[o] = []; keys.push(o); }
        groups[o].push(e);
      });
      keys.sort(function (a, b) { return a - b; });
      var strokes = keys.filter(function (k) { return groups[k].some(isStroke); }).length;
      var per = Math.max(240, Math.min(850, 2600 / Math.max(1, strokes)));
      var t = t0 || 0;
      keys.forEach(function (k) {
        var drawn = groups[k].some(isStroke);
        groups[k].forEach(function (e) {
          if (isStroke(e)) {
            var L = Number(e.dataset.len);
            anims.push(e.animate([{ strokeDasharray: L + " " + L, strokeDashoffset: L }, { strokeDasharray: L + " " + L, strokeDashoffset: 0 }],
              { duration: per, delay: t, easing: "ease-in-out", fill: "backwards" }));
            if (e.style.fill) anims.push(e.animate([{ fillOpacity: 0 }, {}], { duration: per * 0.8, delay: t + per * 0.6, fill: "backwards" }));
          } else {
            anims.push(e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: t + (drawn ? per * 0.7 : 0), fill: "backwards" }));
          }
        });
        t += drawn ? per * 0.85 : 170;
      });
      return t + per * 0.3;
    }
    function playFrom(i) {
      setPlaying(true);
      (function run(k) {
        if (!fig.isConnected) return;   // 侧栏换了内容，这张图已经不在页面上
        var dur = show(k, true);
        if (k >= N) { timer = setTimeout(function () { setPlaying(false); }, dur); return; }
        timer = setTimeout(function () { run(k + 1); }, dur + 900);
      })(i);
    }
    bar.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.k) { setPlaying(false); show(Number(b.dataset.k), false); return; }
      var a = b.dataset.a;
      if (a === "play") {
        if (playing) { stop(); setPlaying(false); return; }
        if (state >= N) { show(0, false); setPlaying(true); timer = setTimeout(function () { playFrom(1); }, 500); }
        else playFrom(state + 1);
      } else if (a === "restart") { setPlaying(false); show(0, false); }
      else if (a === "prev") { setPlaying(false); show(Math.max(0, state - 1), false); }
      else if (a === "next") { setPlaying(false); show(Math.min(N, state + 1), true); }
    });
    show(N, false);
    cap.innerHTML = '<span class="n">共 ' + N + " 步</span>点 ▶ 从头播放作图过程";
  }

  // ============================================================
  // 结论块（.sb-result）里的长公式：缩小到放得下，最小 70%，再长就照常横向滚动
  // 带编号的公式（.numbered）：只差一点放不下（不到 15%）时缩小，再长就保持原大小横向滚动
  //   先恢复原大小量出公式宽度，放不下就按比例缩小整段公式（.formula 的字号）
  //   只在容器宽度变了、字体加载完时重算；右侧栏、后台预览里新放进来的调用 window.blogFit.init(容器)
  // ============================================================
  var FIT_MIN = 0.7, FIT_NUMBERED = 0.85;
  function fitFormula(f) {
    var d = $(".katex-display", f), avail = f.clientWidth;
    if (!d || !avail) return;
    f.style.fontSize = "";
    var w = d.offsetWidth;   // .katex-display 是 min-width: max-content，放不下时就是公式本身的宽度
    var k = Math.floor(avail / w * 1000) / 1000;
    if (w > avail && (k >= FIT_NUMBERED || f.closest(".sb-result"))) f.style.fontSize = Math.max(FIT_MIN, k) + "em";
    f.dataset.fitW = avail;
  }
  var fitSizer = window.ResizeObserver ? new ResizeObserver(function (entries) {
    entries.forEach(function (e) {
      var f = e.target;
      if (Number(f.dataset.fitW) !== f.clientWidth) fitFormula(f);
    });
  }) : null;
  function initFit(root) {
    $$(".sb-result .formula, .formula.numbered", root).forEach(function (f) {
      if (f.dataset.fit) return;
      f.dataset.fit = "1";
      if (fitSizer) fitSizer.observe(f); else fitFormula(f);
    });
  }
  window.blogFit = { init: initFit };

  initFigures(document);
  initFit(document);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () {
      $$(".formula[data-fit]").forEach(fitFormula);
      $$(".fig[data-ready]").forEach(fitFigure);
    });
  }
})();

// 导出 PDF 的页面脚本（scripts/admin-pdf.mjs），代替网站的 app.js：
//   1. 打印样式直接当成屏幕样式用，下面量到的尺寸就是纸上的尺寸
//   2. 作图动画展开成一步一格（或只留画完的图）
//   3. 放不下的公式、表格缩小到纸宽
//   4. 站内链接补全域名；有附录时，引用链到附录
// 导出 Markdown 的插图页也用它：排好以后每一步的位置放在 window.exportResult，由 shootPage 截图
// 做完请求一次 done，服务器据此知道排版跑完了（没跑完的 PDF 不会交出去）
(async function () {
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const opts = JSON.parse(document.getElementById("export-opts").textContent);
  const notes = [];

  try {
    document.documentElement.dataset.mode = "light";
    usePrintStyles();
    await fontsReady();
    links();
    for (const fig of $$(".fig")) opts.steps && Number(fig.dataset.steps) ? expand(fig) : still(fig);
    await fontsReady();   // 展开后可能用到新的字体切片
    $$(".formula").forEach(fitFormula);
    $$(".table-wrap").forEach(fitTable);
    window.exportResult = { shots: shots() };
    await fetch("done", { method: "GET", headers: { "X-Notes": encodeURIComponent(JSON.stringify(notes)) } });
  } catch (err) {
    window.exportResult = { error: err.message };
    await fetch("done?error=" + encodeURIComponent(err.message));
  }

  async function fontsReady() {
    document.body.offsetHeight;   // 先排一次版，浏览器才知道要下载哪些字体
    await document.fonts.ready;
  }

  function usePrintStyles() {
    const walk = rules => {
      for (const r of rules) {
        if (r instanceof CSSMediaRule) {
          if (r.media.mediaText === "print") r.media.mediaText = "all";
          else if (r.media.mediaText === "screen") r.media.mediaText = "not all";
        }
        if (r.cssRules) walk(r.cssRules);
      }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
  }

  function links() {
    for (const el of $$("[data-kb], [data-key]")) {
      const id = `pdf-ref-${el.dataset.kb ? "kb" : "key"}:${el.dataset.kb || el.dataset.key}`;
      if (!document.getElementById(id) || el.closest(".pdf-appendix")) continue;
      const a = document.createElement("a");
      a.className = el.className;
      a.href = "#" + encodeURIComponent(id);
      a.append(...el.childNodes);
      el.replaceWith(a);
    }
    for (const a of $$('a[href^="/"]')) a.href = opts.site + a.getAttribute("href");
  }

  // ----- 插图 -----
  // 要截图的格子：「第几张图」或「第几张图-第几步」。标签可能伸出画面，一起算进去
  function shots() {
    return $$("[data-fig] .fig-stage").map(stage => {
      const r = [stage, ...$$(".fig-lb", stage)].map(e => e.getBoundingClientRect()), pad = 4;
      const left = Math.max(0, Math.min(...r.map(b => b.left)) - pad), top = Math.min(...r.map(b => b.top)) - pad;
      return {
        name: [stage.closest("[data-fig]").dataset.fig, stage.dataset.step].filter(Boolean).join("-"),
        x: left + scrollX, y: top + scrollY,
        width: Math.max(...r.map(b => b.right)) + pad - left, height: Math.max(...r.map(b => b.bottom)) + pad - top,
      };
    });
  }

  // 不展开的图：分镜头的只留最后一个镜头；线宽按纸上的宽度换算
  function still(fig) {
    const stages = $$(".fig-stage", fig);
    stages.slice(0, -1).forEach(s => s.remove());
    const last = stages.at(-1);
    if (last) fig.style.setProperty("--fig-k", (Number(fig.dataset.w) / last.clientWidth).toFixed(3));
  }

  function expand(fig) {
    const N = Number(fig.dataset.steps), W = Number(fig.dataset.w), H = Number(fig.dataset.h);
    const caps = $$(".fig-steps li", fig).map(li => li.innerHTML);
    fig.closest(".sb-figure")?.classList.add("pdf-long");   // 先加：下面按它的版心宽度排
    const box = document.createElement("div");
    fig.before(box);
    const full = box.clientWidth, half = Math.floor((full - 22) / 2);

    // 每一步放多大：同一个镜头里大小一样，按这个镜头的最后一步定
    const probe = document.createElement("div");
    probe.className = "pdf-row";
    box.append(probe);
    const steps = [];
    for (const scene of $$(".fig-stage", fig)) {
      const from = Math.max(1, Number(scene.dataset.from) || 1), to = Number(scene.dataset.to) || N;
      const size = layout(scene, to, probe);
      for (let i = from; i <= to; i++) steps.push({ i, scene, ...size });
    }
    probe.remove();

    for (let at = 0; at < steps.length;) {
      const cells = steps.slice(at, at + (steps[at].width <= half && steps[at + 1]?.width <= half ? 2 : 1));
      at += cells.length;
      const row = document.createElement("div");
      row.className = "pdf-row";
      box.append(row);
      const made = cells.map(({ i, scene, width, label }) => cell(scene, i, width, label));
      row.append(...made);
      made.forEach(spread);
      // 上下空白按行裁：同一个镜头的两格裁得一样，位置才对得上；不同镜头的各裁各的，矮的那张上面垫高
      const crops = made.map(cropOf);
      if (cells.length === 2 && cells[0].scene === cells[1].scene) {
        const y = Math.min(...crops.map(c => c.y)), end = Math.max(...crops.map(c => c.y + c.h));
        crops[0] = crops[1] = { y, h: end - y };
      }
      const heights = cells.map((c, n) => crops[n].h * c.width / W), tallest = Math.max(...heights);
      made.forEach((c, n) => {
        cropTo(c, crops[n]);
        c.firstChild.style.marginTop = `${tallest - heights[n]}px`;
        const cap = document.createElement("div"), { i } = cells[n];
        c.firstChild.dataset.step = i;
        cap.className = "pdf-cap";
        cap.innerHTML = `<b>第 ${i} 步</b>${caps[i - 1] || ""}`;
        c.append(cap);
      });
      if (cells.length === 1 && cells[0].width <= half) {   // 剩下单独一格：靠左，和上面对齐
        const blank = document.createElement("div");
        blank.className = "pdf-step";
        blank.style.width = `${cells[0].width}px`;
        row.append(blank);
      }
    }

    // 一行两格；标签太挤就缩小字号，最小 8.5px（约 6.4pt），还压住就一行一格
    function layout(scene, step, probe) {
      const put = (width, label) => { probe.replaceChildren(cell(scene, step, width, label)); return overlaps(probe); };
      const ok = put(full, 15);   // 原图放到最大时就压住的，不算
      for (const label of [11, 10, 9, 8.5]) if (put(half, label) <= ok) return { width: half, label };
      const width = Math.round(full * 0.64);
      put(width, 11);
      return { width, label: 11 };
    }

    // 画到第 i 步的样子
    function cell(scene, i, width, label) {
      const c = document.createElement("div");
      c.className = "pdf-step";
      c.style.cssText = `width:${width}px;--fig-k:${(W / width).toFixed(3)};--fig-s:1;--pdf-lb:${label}px`;
      const stage = scene.cloneNode(true);
      stage.hidden = false;
      stage.classList.remove("fig-scene");
      for (const e of $$("[data-s]", stage)) if (Number(e.dataset.s) > i) e.remove();
      // 同一页里 id 不能重复
      for (const clip of $$("clipPath", stage)) {
        const old = clip.id;
        clip.id = `${old}-p${i}`;
        for (const g of $$(`[clip-path="url(#${old})"]`, stage)) g.setAttribute("clip-path", `url(#${clip.id})`);
      }
      c.append(stage);
      return c;
    }

    function overlaps(root) {
      const r = $$(".fig-lb", root).map(e => e.getBoundingClientRect());
      let n = 0;
      for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
        if (Math.min(r[i].right, r[j].right) - Math.max(r[i].left, r[j].left) > 1 &&
            Math.min(r[i].bottom, r[j].bottom) - Math.max(r[i].top, r[j].top) > 1) n++;
      }
      return n;
    }

    // 还压着的标签推开：高低差不多的左右推，否则上下推。点的标签各挪一半，最多 6px，免得离开它标的点；
    // 单独放的文字（text）和点的标签碰上时，只挪文字，上下最多 12px
    function spread(c) {
      const list = $$(".fig-lb", c).map(e => ({ e, x: 0, y: 0, r: e.getBoundingClientRect(), text: e.classList.contains("fig-text") }));
      const push = (l, axis, v) => { const max = l.text ? 12 : 6; l[axis] = Math.max(-max, Math.min(max, l[axis] + v)); };
      const mid = (l, axis) => axis === "x" ? l.r.left + l.r.width / 2 + l.x : l.r.top + l.r.height / 2 + l.y;
      for (let pass = 0; pass < 4; pass++) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const over = {
          x: Math.min(a.r.right + a.x, b.r.right + b.x) - Math.max(a.r.left + a.x, b.r.left + b.x),
          y: Math.min(a.r.bottom + a.y, b.r.bottom + b.y) - Math.max(a.r.top + a.y, b.r.top + b.y),
        };
        if (over.x <= 0 || over.y <= 0) continue;
        const axis = a.text !== b.text || Math.abs(mid(a, "y") - mid(b, "y")) > 2 ? "y" : "x";
        const sign = mid(a, axis) < mid(b, axis) ? -1 : 1, move = over[axis] + 1;
        const share = a.text === b.text ? 0.5 : a.text ? 1 : 0;
        push(a, axis, sign * move * share);
        push(b, axis, -sign * move * (1 - share));
      }
      for (const { e, x, y } of list) if (x || y) e.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    }

    // 实际画了东西的上下范围（SVG 单位）：线裁在画面里，标签可以伸出去
    function cropOf(c) {
      const stage = c.querySelector(".fig-stage"), rect = stage.getBoundingClientRect(), k = W / rect.width;
      let top = Infinity, bottom = -Infinity;
      for (const p of $$("svg path", stage)) {
        const b = p.getBBox();
        if (b.y > H || b.y + b.height < 0) continue;
        top = Math.min(top, Math.max(0, b.y));
        bottom = Math.max(bottom, Math.min(H, b.y + b.height));
      }
      for (const e of $$(".fig-lb", stage)) {
        const b = e.getBoundingClientRect();
        top = Math.min(top, (b.top - rect.top) * k);
        bottom = Math.max(bottom, (b.bottom - rect.top) * k);
      }
      if (!(bottom > top)) return { y: 0, h: H };
      const pad = 5 * k;
      return { y: top - pad, h: bottom - top + 2 * pad };
    }
    function cropTo(c, { y, h }) {
      const stage = c.querySelector(".fig-stage");
      stage.style.aspectRatio = `${W} / ${h}`;
      stage.querySelector("svg").setAttribute("viewBox", `0 ${y} ${W} ${h}`);
      for (const e of $$(".fig-lb", stage)) e.style.top = `${(parseFloat(e.style.top) / 100 * H - y) / h * 100}%`;
    }

    fig.remove();
  }

  // ----- 公式、表格 -----
  function fitFormula(f) {
    const d = f.querySelector(".katex-display");
    if (!d) return;
    f.style.fontSize = "";
    let k = 1;
    for (let n = 0; n < 4 && d.offsetWidth > f.clientWidth; n++) {
      k *= f.clientWidth / d.offsetWidth * 0.995;
      f.style.fontSize = k + "em";
    }
    if (k < 0.6) notes.push(`有一行公式太长，缩到了 ${Math.round(k * 100)}%：${(f.querySelector("annotation")?.textContent || f.textContent).trim().slice(0, 40)}`);
  }
  function fitTable(w) {
    const t = w.querySelector("table");
    if (!t) return;
    for (let k = 1; k > 0.5 && t.offsetWidth > w.clientWidth; k -= 0.05) t.style.fontSize = k + "em";
  }
})();

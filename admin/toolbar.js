// ============================================================
// 编辑器上方的工具栏：字号、字体、颜色、快捷方式、插入块
//   先选中再点，选中的内容就变成那个样子（改什么由 style-tools.js 算）；没选中就放一个空壳，光标停在里面
//   菜单里的示例由后台用 KaTeX 渲染（api/tool-samples，和网站一样）；选中内容现在的样式前面打勾
//   键盘：Tab 到按钮，Enter / ↓ 打开，方向键选，Enter 确定，Esc 回到编辑器
// ============================================================
import { ensureSyntaxTree } from "@codemirror/language";
import { mathLanguage, inFormula } from "./autocorrect.js";
import { styleContext } from "./style-context.js";
import { applyStyle, applyWrap, currentStyle } from "./style-tools.js";
import { symbolTex } from "./writing.js";
import { MENUS } from "./toolbar-items.js";

export function initToolbar(box, { view, prefs, samples, insertBlock }) {
  const hint = box.querySelector(".tool-hint");
  let openMenu = null, rendered = null, hintTimer = 0;

  function say(text) {
    clearTimeout(hintTimer);
    hint.textContent = text;
    if (text) hintTimer = setTimeout(() => { hint.textContent = ""; }, 6000);
  }
  function context() {
    const { state } = view, { from, to } = state.selection.main;
    const tree = ensureSyntaxTree(state, state.doc.length, 200) || mathLanguage.language.parser.parse(state.doc.toString());
    const ctx = { ...styleContext(state.doc.toString(), tree), from, to };
    ctx.open = !ctx.math.some(m => from > m.from && to < m.to) && inFormula(state, from);
    return ctx;
  }
  function dispatch(r) {
    if (r.error) { say(r.error); view.focus(); return; }
    say("");
    view.dispatch({ changes: r.changes, selection: { anchor: r.from, head: r.to }, scrollIntoView: true, userEvent: "input" });
    view.focus();
  }
  function insertSymbol(key) {
    const at = view.state.selection.main.to, inside = inFormula(view.state, at);
    const tex = symbolTex(key, prefs());
    const before = view.state.sliceDoc(at - 1, at), after = view.state.sliceDoc(at, at + 1);
    let s = inside ? tex : `$${tex}$`;
    if (inside && /\\[a-z]+$/.test(tex)) s += " ";
    if (inside && /^[A-Za-z]/.test(s) && /\\[A-Za-z]+$/.test(view.state.sliceDoc(Math.max(0, at - 30), at)) && /[A-Za-z]/.test(before)) s = " " + s;
    if (after === " " && s.endsWith(" ")) s = s.slice(0, -1);
    view.dispatch({ changes: { from: at, insert: s }, selection: { anchor: at + s.length }, scrollIntoView: true, userEvent: "input" });
    view.focus();
  }
  function act(item) {
    close();
    if (item.block) insertBlock(item.block);
    else if (item.symbol) insertSymbol(item.symbol);
    else if (item.wrap) dispatch(applyWrap(context(), item));
    else if (item.matrix) dispatch(applyStyle(context(), { font: prefs().matrix }));
    else dispatch(applyStyle(context(), item.patch));
  }

  // ----- 菜单 -----
  for (const menu of MENUS) {
    const wrap = document.createElement("div");
    wrap.className = "tool-menu";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn small";
    button.textContent = menu.label;
    button.title = menu.title;
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    const pop = document.createElement("div");
    pop.className = `tool-pop tool-pop--${menu.id}`;
    pop.setAttribute("role", "menu");
    pop.setAttribute("aria-label", menu.label);
    pop.hidden = true;
    wrap.append(button, pop);
    box.insertBefore(wrap, box.querySelector("[data-after-menus]"));

    const items = [];
    for (const group of menu.groups) {
      if (group.title) {
        const h = document.createElement("div");
        h.className = "tool-group";
        h.textContent = group.title;
        pop.append(h);
      }
      const list = document.createElement("div");
      list.className = group.grid ? "tool-grid" : "tool-list";
      pop.append(list);
      for (const item of group.items) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "tool-item";
        b.tabIndex = -1;
        b.setAttribute("role", item.is ? "menuitemradio" : "menuitem");
        if (item.title) b.title = item.title;
        const s = document.createElement("span");
        s.className = "tool-sample" + (item.sampleClass ? " " + item.sampleClass : "");
        s.setAttribute("aria-hidden", "true");
        if (item.tex) s.dataset.tex = item.tex;
        else s.textContent = item.sample || "";
        const l = document.createElement("span");
        l.className = "tool-label";
        l.textContent = item.label;
        b.append(s, l);
        b.addEventListener("click", () => act(item));
        list.append(b);
        items.push({ item, b });
      }
    }

    const show = focusFirst => {
      close();
      openMenu = { pop, button };
      const cur = currentStyle(context());
      for (const { item, b } of items) if (item.is) b.setAttribute("aria-checked", String(item.is(cur)));
      if (menu.onOpen) menu.onOpen({ items, cur, prefs: prefs() });
      pop.hidden = false;
      button.setAttribute("aria-expanded", "true");
      // 靠右的菜单不要伸出纸外
      pop.style.maxWidth = `${box.clientWidth - 24}px`;
      pop.style.left = "0";
      const over = pop.getBoundingClientRect().right - box.getBoundingClientRect().right + 12;
      if (over > 0) pop.style.left = `${-over}px`;
      if (focusFirst) (items.find(x => x.b.getAttribute("aria-checked") === "true") || items[0]).b.focus();
      loadSamples();
    };
    button.addEventListener("click", e => { if (openMenu?.pop === pop) close(); else show(e.detail === 0); });   // detail 0：键盘按的
    button.addEventListener("keydown", e => { if (e.key === "ArrowDown") { e.preventDefault(); show(true); } });
    pop.addEventListener("keydown", e => {
      const i = items.findIndex(x => x.b === document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); view.focus(); return; }
      if (e.key === "Tab") { close(); return; }
      let to = -1;
      if (e.key === "Home") to = 0;
      else if (e.key === "End") to = items.length - 1;
      else if (e.key === "ArrowRight") to = i + 1;
      else if (e.key === "ArrowLeft") to = i - 1;
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        // 格子里上下走：找下一行里离得最近的
        const dir = e.key === "ArrowDown" ? 1 : -1, r = items[i].b.getBoundingClientRect();
        let best = Infinity;
        items.forEach(({ b }, k) => {
          const q = b.getBoundingClientRect(), dy = (q.top - r.top) * dir;
          const d = dy * 4 + Math.abs(q.left - r.left);
          if (dy > 4 && d < best) { best = d; to = k; }
        });
        if (to < 0) to = dir > 0 ? 0 : items.length - 1;
      } else return;
      e.preventDefault();
      items[(to + items.length) % items.length].b.focus();
    });
  }
  function close() {
    if (!openMenu) return;
    openMenu.pop.hidden = true;
    openMenu.button.setAttribute("aria-expanded", "false");
    openMenu = null;
  }
  async function loadSamples() {
    rendered ??= samples().catch(() => { rendered = null; return {}; });
    const html = await rendered;
    for (const el of box.querySelectorAll("[data-tex]")) if (html[el.dataset.tex]) { el.innerHTML = html[el.dataset.tex]; el.removeAttribute("data-tex"); }
  }
  // 点工具栏时选中的内容不丢
  box.addEventListener("mousedown", e => { if (e.target.closest("button, .tool-pop")) e.preventDefault(); });
  document.addEventListener("mousedown", e => { if (openMenu && !e.target.closest(".tool-menu")) close(); });
  window.addEventListener("blur", close);
}

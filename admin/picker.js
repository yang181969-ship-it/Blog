// ============================================================
// 文件头里「点一下从已有的里面选」的输入框：标签、相关、延伸阅读、成文
//   点进输入框就在下面列出已有的，点一项加入、再点去掉（单选的选完收起）；打字时按光标所在的那一项筛选
//   ↑ ↓ 选，Enter 加入或去掉，Esc 收起。输入框里仍然是逗号分开的文字，手写也行
//
//   attachPicker(input, { single, chips, empty, options })
//     options()  → [{ value, label, detail, group, search }]，每次打开时重新取
//     single     只能选一个
//     chips      排成一片小标签（标签用），不写就一行一个
//     empty      没有可选的、或筛选不到时的说明
// ============================================================
export const splitList = v => String(v || "").split(/[,，、]/).map(s => s.trim()).filter(Boolean);

// 光标所在的那一项：{ from, to, text }
export function tokenAt(value, pos) {
  const seps = /[,，、]/;
  let from = pos, to = pos;
  while (from > 0 && !seps.test(value[from - 1])) from--;
  while (to < value.length && !seps.test(value[to])) to++;
  return { from, to, text: value.slice(from, to).trim() };
}

// 加入或去掉一项。typed：正在打、用来筛选的那一段，选中后换成这一项
export function toggleValue(value, item, { typed = null, single = false } = {}) {
  if (single) return value.trim() === item ? "" : item;
  let index = -1;
  if (typed) {
    index = splitList(value.slice(0, typed.from)).length;
    value = value.slice(0, typed.from) + value.slice(typed.to);
  }
  const list = splitList(value);
  if (list.includes(item)) return typed ? list.join(", ") : list.filter(x => x !== item).join(", ");
  list.splice(index < 0 ? list.length : index, 0, item);
  return list.join(", ");
}

// 筛选：空格隔开的几个词都要出现
export function matches(option, query) {
  const text = [option.value, option.label, option.detail, option.search].filter(Boolean).join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every(w => text.includes(w));
}

let serial = 0;
export function attachPicker(input, { options, single = false, chips = false, empty = "没有可以选的" }) {
  const id = `picker-${++serial}`;
  const menu = document.createElement("div");
  menu.className = "picker" + (chips ? " picker--chips" : "");
  menu.id = id;
  menu.hidden = true;
  menu.setAttribute("role", "listbox");
  menu.setAttribute("aria-label", "已有的内容");
  if (!single) menu.setAttribute("aria-multiselectable", "true");
  const host = input.form;
  host.append(menu);
  for (const [k, v] of Object.entries({ role: "combobox", "aria-expanded": "false", "aria-controls": id, "aria-autocomplete": "list" })) input.setAttribute(k, v);

  let all = [];        // 这次打开时的全部选项（顺序不随点选变动）
  let typed = null;    // 正在打的那一段；null = 没在筛选，全部列出
  let active = -1;

  const chosen = () => new Set(single ? [input.value.trim()].filter(Boolean) : splitList(input.value));

  function open() {
    if (input.readOnly || input.disabled) return;
    const on = chosen();
    const list = options();
    const known = new Set(list.map(o => o.value));
    // 手写的、列表里没有的也列出来，方便去掉；已经选上的排在最前面
    all = [...[...on].filter(v => !known.has(v)).map(v => ({ value: v, label: v, detail: chips ? "" : "手写的" })), ...list];
    all = [...all.filter(o => on.has(o.value)).map(o => ({ ...o, group: "已选" })), ...all.filter(o => !on.has(o.value))];
    typed = null;
    active = -1;
    menu.hidden = false;
    input.setAttribute("aria-expanded", "true");
    draw();
    menu.scrollTop = 0;
  }
  function close() {
    if (menu.hidden) return;
    menu.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }
  function place() {
    const a = input.getBoundingClientRect(), h = host.getBoundingClientRect();
    menu.style.left = `${a.left - h.left - host.clientLeft}px`;
    menu.style.top = `${a.bottom - h.top - host.clientTop + 4}px`;
    menu.style.width = `${Math.max(a.width, Math.min(320, h.right - a.left - 16))}px`;
  }

  function draw() {
    const on = chosen();
    const shown = typed?.text ? all.filter(o => matches(o, typed.text)) : all;
    menu.textContent = "";
    active = Math.min(active, shown.length - 1);
    let group = null;
    shown.forEach((o, i) => {
      if (!chips && !typed?.text && o.group && o.group !== group) {
        const g = document.createElement("div");
        g.className = "picker-group";
        g.setAttribute("role", "presentation");
        g.textContent = group = o.group;
        menu.append(g);
      }
      const el = document.createElement("div");
      el.className = "picker-item" + (i === active ? " is-active" : "");
      el.id = `${id}-${i}`;
      el.dataset.value = o.value;
      el.setAttribute("role", "option");
      el.setAttribute("aria-selected", String(on.has(o.value)));
      const label = document.createElement("span");
      label.className = "picker-label";
      label.textContent = o.label || o.value;
      el.append(label);
      if (o.detail) {
        const d = document.createElement("span");
        d.className = "picker-detail";
        d.textContent = o.detail;
        el.append(d);
      }
      menu.append(el);
    });
    if (!shown.length) {
      const p = document.createElement("p");
      p.className = "picker-empty";
      p.textContent = typeof empty === "function" ? empty(typed?.text || "") : empty;
      menu.append(p);
    }
    if (active >= 0) input.setAttribute("aria-activedescendant", `${id}-${active}`);
    else input.removeAttribute("aria-activedescendant");
    place();
  }

  function pick(value) {
    let next = toggleValue(input.value, value, { typed: typed?.text ? typed : null, single });
    if (!single && next) next += ", ";   // 接着打字就是下一项；离开输入框时去掉末尾的逗号
    input.value = next;
    input.setSelectionRange(next.length, next.length);
    typed = null;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    if (single) close(); else draw();
  }
  function move(step) {
    const n = menu.querySelectorAll(".picker-item").length;
    if (!n) return;
    active = active < 0 ? (step > 0 ? 0 : n - 1) : (active + step + n) % n;
    draw();
    menu.querySelector(".is-active")?.scrollIntoView({ block: "nearest" });
  }

  input.addEventListener("focus", open);
  input.addEventListener("click", () => { if (menu.hidden) open(); });
  input.addEventListener("input", e => {
    if (!e.isTrusted) return;   // 自己改的值
    if (menu.hidden) open();
    typed = single ? { from: 0, to: input.value.length, text: input.value.trim() } : tokenAt(input.value, input.selectionStart);
    active = -1;
    draw();
    if (typed.text && menu.querySelector(".picker-item")) { active = 0; draw(); }
  });
  input.addEventListener("keydown", e => {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (menu.hidden) open(); else move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" && !menu.hidden && active >= 0) {
      e.preventDefault();
      pick(menu.querySelector(".is-active").dataset.value);
    } else if (e.key === "Escape" && !menu.hidden) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });
  input.addEventListener("blur", () => {
    close();
    if (!single) input.value = input.value.replace(/[,，、\s]+$/, "");
  });
  // 点菜单、拖菜单的滚动条时，光标留在输入框里
  menu.addEventListener("mousedown", e => e.preventDefault());
  menu.addEventListener("click", e => {
    const el = e.target.closest(".picker-item");
    if (el) pick(el.dataset.value);
  });
}

// 外部链接显示成什么：页面名（网址最后一段）+ 网站，如 Root of unity（wikipedia）
//   网址里看不出页面名（首页、纯数字、一长串编号）时 name 为空，只显示网站
//   网站侧栏（build.mjs 的 kbPanelHtml）和后台的选择列表（admin.js）共用
export function linkLabel(url) {
  let u;
  try { u = new URL(url); } catch { return { name: "", site: url, text: url }; }   // 不是网址就原样显示
  const host = u.hostname.replace(/^www\./, "");
  const site = /(^|\.)wikipedia\.org$/.test(host) ? "wikipedia" : host;
  let name = u.pathname.split("/").filter(Boolean).pop() || "";
  try { name = decodeURIComponent(name); } catch { /* 编码坏了：用原样 */ }
  name = name.replace(/\.(html?|php|aspx?|pdf)$/i, "").replace(/_/g, " ").trim();
  const opaque = !/\p{L}{2}/u.test(name) || /^(index|default|home)$/i.test(name) || name.length > 60 || /^[0-9a-f-]{16,}$/i.test(name);
  if (opaque) name = "";
  return { name, site, text: name ? `${name}（${site}）` : site };
}

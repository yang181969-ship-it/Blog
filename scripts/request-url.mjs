// ============================================================
// 解析请求地址（写作后台 admin.mjs、本地预览 dev.mjs 共用）
//   返回 { url, pathname }，pathname 已经解码；地址写坏了（/%、//）返回 null，由服务器回 400。
//   别的网页放一张 <img src="http://localhost:4322/%"> 就能发来这种请求：不能让它抛错，否则整个服务器会退出
// ============================================================
export function parseRequest(raw) {
  try {
    const url = new URL(raw, "http://localhost");
    return { url, pathname: decodeURIComponent(url.pathname) };
  } catch { return null; }
}

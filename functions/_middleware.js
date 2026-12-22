// 正式網址是 https://ccc.onplanxtrade.com（2026-12-22 起，掛在 OnPlan X 的網域底下）
// 舊網址 ccc-community-site.pages.dev 打開網頁 → 永久轉到新網址（路徑、參數一起帶；# 後面瀏覽器自己會帶）
// 不轉：/api/（Discord 互動、OAuth 轉回、排程、金流通知都還登記在舊網址），分支預覽網址（xxx.ccc-community-site.pages.dev）
export const CANONICAL_HOST = "ccc.onplanxtrade.com";
export const OLD_HOST = "ccc-community-site.pages.dev";

export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (url.hostname === OLD_HOST && (request.method === "GET" || request.method === "HEAD") && !url.pathname.startsWith("/api/")) {
    url.hostname = CANONICAL_HOST;
    url.protocol = "https:";
    url.port = "";
    return Response.redirect(url.toString(), 301);
  }
  return next();
}

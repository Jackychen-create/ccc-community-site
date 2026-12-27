// 部署時幫網站程式和樣式的網址加上版本號（?v=commit），研究員一打開就是新版，不用等快取或強制重新整理。
// 原因：自訂網域在 Cloudflare 的「瀏覽器快取時間」把 /assets/* 設成存 4 小時，蓋過 _headers 的 no-cache。
// 只在 Cloudflare Pages 建置時跑（Build command 是 npm install，會觸發 postinstall）；本機、測試不會改檔案。
// 手動試跑：STAMP_FORCE=1 STAMP_VERSION=test node scripts/stamp-assets.mjs <資料夾>
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";

if (process.env.CF_PAGES !== "1" && process.env.STAMP_FORCE !== "1") process.exit(0);

const root = process.argv[2] || "public";
const v = (process.env.STAMP_VERSION || process.env.CF_PAGES_COMMIT_SHA || String(Date.now())).slice(0, 12);
const q = `?v=${v}`;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "vendor" || name === "node_modules") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

let files = 0, refs = 0;
const bump = (s, re, fn) => s.replace(re, (...m) => { refs++; return fn(...m); });

for (const f of walk(root)) {
  const ext = extname(f);
  let s = readFileSync(f, "utf8"), t = s;
  if (ext === ".html") {
    // <script src="/assets/…js"> <link href="/start/…css">（不含 /config.js、/vendor/）
    t = bump(t, /((?:src|href)=")(\/(?:assets|start)\/[^"?#]+\.(?:js|css))(")/g, (_, a, u, b) => a + u + q + b);
  } else if (ext === ".js" && (f.includes(join("assets", "js")) || f.includes(`${root}/start`) || f.includes(join(root, "start")))) {
    // import … from "./x.js"、import("../core/x.js")、export … from "./x.js"、import "./x.js"
    t = bump(t, /((?:\bfrom|\bimport)\s*\(?\s*)(["'])(\.{1,2}\/[^"'?#]+\.js)\2/g, (_, a, qt, u) => a + qt + u + q + qt);
  } else if (ext === ".css") {
    t = bump(t, /(@import\s+(?:url\()?\s*)(["'])([^"'?#]+\.css)\2/g, (_, a, qt, u) => a + qt + u + q + qt);
  }
  if (t !== s) { writeFileSync(f, t); files++; }
}
console.log(`stamp-assets：${files} 個檔案、${refs} 個網址加上 ${q}`);

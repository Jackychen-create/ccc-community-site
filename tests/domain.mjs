// 正式網址換成 ccc.onplanxtrade.com（v1.41.0）：舊網址的網頁永久轉過去，/api/ 和分支預覽不轉
import assert from "node:assert/strict";
import { onRequest } from "../functions/_middleware.js";
let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name + "：" + e.message); } }
const run = (url, method = "GET") => onRequest({ request: new Request(url, { method }), next: async () => new Response("next") });

await test("舊網址的網頁 → 新網址，路徑和參數一起帶", async () => {
  const r = await run("https://ccc-community-site.pages.dev/lab?invite=ABC");
  assert.equal(r.status, 301); assert.equal(r.headers.get("Location"), "https://ccc.onplanxtrade.com/lab?invite=ABC");
  assert.equal((await run("https://ccc-community-site.pages.dev/")).headers.get("Location"), "https://ccc.onplanxtrade.com/");
  assert.equal((await run("https://ccc-community-site.pages.dev/assets/xmas.js", "HEAD")).status, 301);
});
await test("不轉：/api/（Discord、OAuth、排程、金流）、POST、新網址、分支預覽", async () => {
  for (const u of ["https://ccc-community-site.pages.dev/api/discord/interactions", "https://ccc-community-site.pages.dev/api/discord-oauth/callback?code=x", "https://ccc.onplanxtrade.com/lab", "https://abc123.ccc-community-site.pages.dev/lab"]) {
    assert.equal(await (await run(u)).text(), "next", u);
  }
  assert.equal(await (await run("https://ccc-community-site.pages.dev/lab", "POST")).text(), "next");
});
console.log(`\n${pass} 項通過，${fail} 項失敗`);
process.exit(fail ? 1 : 0);

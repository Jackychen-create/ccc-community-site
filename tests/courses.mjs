// 課程牆（v1.44.0）：設定的檢查、公開 API 開放前後給什麼
import assert from "node:assert/strict";
import { DEFAULT_COURSES, cleanCourses, payUrlOk, priceText, courseState } from "../public/assets/js/shared/courses.js";
let fail = 0;
async function test(name, fn) { try { await fn(); console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name + "：" + e.message); } }
const real = (over = {}) => ({ id: "a1", kind: "paid", title: "假突破", price: 2980, currency: "TWD", payUrl: "https://whop.com/checkout/plan_x", tone: "hot", ...over });

await test("付款連結只收 whop.com 的 https", () => {
  for (const u of ["https://whop.com/checkout/plan_1", "https://www.whop.com/x"]) assert.equal(payUrlOk(u), true, u);
  for (const u of ["http://whop.com/x", "https://whop.com.evil.com/x", "https://evilwhop.com/", "https://a@whop.com/", "javascript:alert(1)", "whop.com/x", ""]) assert.equal(payUrlOk(u), false, u);
});
await test("還有範例不能開放，沒開放可以存", () => {
  assert.match(cleanCourses({ ...DEFAULT_COURSES, on: true }).error, /範例/);
  assert.equal(cleanCourses(DEFAULT_COURSES).value.items.length, DEFAULT_COURSES.items.length);
  assert.equal(cleanCourses({ on: true, items: [real()] }).value.on, true);
  assert.ok(cleanCourses({ on: true, items: [] }).error);
});
await test("價格、名稱、重複編號、付款連結不對都擋", () => {
  for (const c of [real({ price: 0 }), real({ price: "x" }), real({ title: " " }), real({ payUrl: "https://evil.com" }), real({ id: "../x" })]) assert.ok(cleanCourses({ items: [c] }).error);
  assert.ok(cleanCourses({ items: [real(), real()] }).error);
  assert.ok(cleanCourses({}).error);
});
await test("免費卡不留價格和連結；奇怪的顏色、幣別換回預設", () => {
  const [c] = cleanCourses({ items: [real({ kind: "share", tone: "constructor", currency: "toString" })] }).value.items;
  assert.deepEqual([c.price, c.payUrl, c.tone, c.currency], [0, "", "basic", "TWD"]);
});
await test("卡片狀態和價格文字", () => {
  assert.equal(courseState(real()), "buy"); assert.equal(courseState(real({ payUrl: "" })), "soon"); assert.equal(courseState({ kind: "share" }), "open");
  assert.equal(priceText(real()), "NT$2,980"); assert.equal(priceText(real({ currency: "USD", price: 99 })), "US$99");
});

// 公開 API：用假的 Supabase 回應跑真的 server/courses.js
const { setEnv } = await import("../server/lib/index.js");
let stored = null;
globalThis.fetch = async (u) => {
  const url = String(u?.url || u);
  const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });
  if (url.includes("/auth/v1/user")) return json({ id: "00000000-0000-4000-8000-000000000001", email: "boss@gmail.com", email_confirmed_at: "2026-01-01" });
  if (url.includes("/rest/v1/settings") && url.includes("eq.courses")) return json(stored ? [{ value: stored }] : []);
  return json([]);
};
setEnv({ SUPABASE_URL: "http://sb.test", SUPABASE_SERVICE_ROLE_KEY: "k", ADMIN_EMAILS: "boss@gmail.com" });
const handler = (await import("../server/courses.js")).default;
async function call(headers = {}) {
  const r = { code: 200, body: null, setHeader() { return r; }, status(c) { r.code = c; return r; }, json(d) { r.body = d; return r; }, end() { return r; } };
  await handler({ method: "GET", headers, query: {}, route: "courses" }, r);
  return r;
}
await test("沒開放：沒登入的人拿不到任何課程", async () => {
  const r = await call();
  assert.deepEqual(r.body, { on: false, preview: false, items: [] });
});
await test("沒開放：管理員拿得到預覽", async () => {
  const r = await call({ authorization: "Bearer t" });
  assert.equal(r.body.preview, true); assert.equal(r.body.items.length, DEFAULT_COURSES.items.length);
});
await test("開放後：沒登入也看得到", async () => {
  stored = cleanCourses({ on: true, items: [real()] }).value;
  const r = await call();
  assert.equal(r.body.on, true); assert.equal(r.body.items[0].title, "假突破");
});
process.exit(fail ? 1 : 0);

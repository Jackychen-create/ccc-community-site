// Discord 頻道整理、聖誕佈置（v1.40.0）：用 CCC 伺服器現在的頻道名字跑整理計畫，再用假的 Discord 跑一次開聖誕、改回去
import assert from "node:assert/strict";
import http from "node:http";
process.env.CCC_SEASON = "";
const { setEnv } = await import("../server/lib/env.js");
const { tidyPlan, wikiName, xmasPayload, isXmasSeason, xmasOver, applyTidy, applyXmas, revertXmas, runSeason, applyArt, EVENT_CATEGORY, WIKI_CATEGORY } = await import("../server/lib/discord-season.js");

let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name + "：" + e.message); } }
const listen = (srv) => new Promise((r) => srv.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${srv.address().port}`)));
const readJson = (req) => new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { try { r(b ? JSON.parse(b) : null); } catch { r(null); } }); });

const G = "700000000000000001", ROLE = "1560542923173400596";
let n = 100;
const id = () => String(800000000000000000n + BigInt(++n));
const cat = (name, position) => ({ id: id(), type: 4, name, position, parent_id: null });
const ch = (name, parent, position) => ({ id: id(), type: 0, name, position, parent_id: parent.id });
function server() {
  const lab = cat("💎｜實驗室培訓房-入口", 0), hall = cat("大廳", 1), sci = cat("🔬實驗室-科技服務🔬", 2), basic = cat("📚基礎認知", 3), sys = cat("⚗️交易系統", 4);
  return [lab, hall, sci, basic, sys,
    ch("實驗室培訓房-成為『實驗室研究員』", lab, 0), ch("研究員-專屬公告", lab, 1), ch("研究員-每日回顧", lab, 2),
    ch("💬｜實驗大廳『交流區』", hall, 0), ch("🪎加密貨幣-實驗室彙報", sci, 0),
    ch("什麼是_散戶🖊️", basic, 0), ch("什麼是_市價單＆限價單🖊️", basic, 1),
    ch("交易系統_是什麼❔", sys, 0), ch("交易系統_為什麼有效❔", sys, 1),
    { id: id(), type: 0, name: "onplan-x", position: 9, parent_id: null }];
}

await test("百科單篇改名", async () => {
  assert.equal(wikiName("什麼是_散戶🖊️"), "🖊️｜什麼是散戶");
  assert.equal(wikiName("什麼是_保證金＆槓桿＆倉位價值＆止損🖊️"), "🖊️｜什麼是保證金＆槓桿＆倉位價值＆止損");
  assert.equal(wikiName("交易系統_交易者思想世界❔"), "❔｜交易系統交易者思想世界");
  assert.equal(wikiName("🖊️｜什麼是散戶"), null, "改過的不再改");
  assert.equal(wikiName("隨便一個頻道"), null);
});
await test("整理計畫：只改對得上的名字、交易系統搬進交易百科、刪空分類、onplan-x 不動", async () => {
  const chans = server();
  const p = tidyPlan(chans);
  const to = Object.fromEntries(p.changes.map((c) => [c.from, c.to]));
  assert.equal(to["研究員-專屬公告"], "📢｜研究員專屬公告");
  assert.equal(to["📚基礎認知"], WIKI_CATEGORY);
  assert.equal(to["🔬實驗室-科技服務🔬"], "🔬｜實驗室科技服務");
  assert.equal(to["交易系統_是什麼❔"], "❔｜交易系統是什麼");
  assert.ok(!("💬｜實驗大廳『交流區』" in to) && !("onplan-x" in to) && !("大廳" in to), "格式對的、沒列的不動");
  assert.equal(p.moves.length, 2); assert.equal(p.removeCategory.name, "⚗️交易系統");
  // 整理過一次後再算：沒有要改的
  const after = chans.map((c) => ({ ...c, name: to[c.name] || c.name, parent_id: p.moves.find((m) => m.id === c.id)?.parent_id || c.parent_id })).filter((c) => c.id !== p.removeCategory.id);
  const again = tidyPlan(after);
  assert.equal(again.changes.length + again.moves.length, 0, JSON.stringify(again));
});
await test("聖誕期間：金色訊息換聖誕紅、頁尾加 🎄；其他顏色和 12 月以外不動", async () => {
  const dec = Date.parse("2026-12-20T04:00:00Z"), jan = Date.parse("2027-01-03T04:00:00Z");
  assert.ok(isXmasSeason(dec) && !isXmasSeason(jan) && !isXmasSeason(Date.parse("2026-12-26T16:30:00Z")));
  assert.ok(xmasOver(Date.parse("2026-12-26T16:30:00Z")) && !xmasOver(dec));
  const p = { content: "hi", embeds: [{ color: 0xcda45e, footer: { text: "CCC 交易實驗室" } }, { color: 0x5fa285 }] };
  const x = xmasPayload(p, dec);
  assert.equal(x.embeds[0].color, 0xb8453b); assert.equal(x.embeds[0].footer.text, "🎄 CCC 交易實驗室");
  assert.equal(x.embeds[1].color, 0x5fa285);
  assert.equal(xmasPayload(x, dec).embeds[0].footer.text, "🎄 CCC 交易實驗室", "不會加兩次");
  assert.deepEqual(xmasPayload(p, jan), p);
  assert.deepEqual(xmasPayload({ content: "x" }, dec), { content: "x" });
});

// ── 假的 Discord、Supabase ──
let chans = server();
const roles = [{ id: ROLE, name: "實驗室研究員", color: 0xcda45e }];
const settings = [];
const guild = { id: G, icon: "abc123", banner: null, premium_tier: 1 };
const guildPatches = [];
const disc = http.createServer(async (req, res) => {
  const body = await readJson(req); const u = req.url;
  const send = (d, s = 200) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
  if (req.method === "GET" && u === `/guilds/${G}/channels`) return send(chans);
  if (req.method === "GET" && u === `/guilds/${G}/roles`) return send(roles);
  if (req.method === "GET" && u === `/guilds/${G}`) return send(guild);
  if (req.method === "PATCH" && u === `/guilds/${G}`) { guildPatches.push(body); return send(guild); }
  if (req.method === "PATCH" && u === `/guilds/${G}/roles/${ROLE}`) { Object.assign(roles[0], body); return send(roles[0]); }
  if (req.method === "POST" && u === `/guilds/${G}/channels`) { const c = { id: id(), position: 99, parent_id: null, ...body }; chans.push(c); return send(c); }
  if (req.method === "PATCH" && u === `/guilds/${G}/channels`) { if (body.filter((p) => "parent_id" in p).length > 1) return send({ code: 40009, message: "Only one channel can have a parent_id modified at a time" }, 400); for (const p of body) Object.assign(chans.find((c) => c.id === p.id), p); return send(null, 204); }
  const m = /^\/channels\/(\d+)$/.exec(u);
  if (m && req.method === "PATCH") { const c = chans.find((x) => x.id === m[1]); if (!c) return send({ message: "Unknown Channel" }, 404); Object.assign(c, body); return send(c); }
  if (m && req.method === "DELETE") { chans = chans.filter((x) => x.id !== m[1]); return send({}); }
  send({ message: "not found" }, 404);
});
const supa = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"); const body = await readJson(req);
  const one = /vnd\.pgrst\.object/.test(req.headers.accept || "");
  const key = (u.searchParams.get("key") || "").replace(/^eq\./, "");
  res.writeHead(200, { "Content-Type": "application/json" });
  if (req.method === "GET") { const r = settings.filter((s) => s.key === key); return res.end(JSON.stringify(one ? r[0] ?? null : r)); }
  const i = settings.findIndex((s) => s.key === body.key); if (i >= 0) settings[i] = body; else settings.push(body);
  res.end("[]");
});
const [DISC, SUPA] = await Promise.all([listen(disc), listen(supa)]);
setEnv({ SUPABASE_URL: SUPA, SUPABASE_SERVICE_ROLE_KEY: "service-test", DISCORD_APP_ID: "111111111111111111", DISCORD_PUBLIC_KEY: "a".repeat(64), DISCORD_BOT_TOKEN: "bot", DISCORD_API_BASE: DISC });
const byName = (n) => chans.find((c) => c.name === n);

await test("整理：改名、搬交易系統、刪空分類，改之前的名字存起來", async () => {
  const r = await applyTidy(G);
  assert.equal(r.failed.length, 0, r.failed.join("；"));
  assert.ok(byName("📢｜研究員專屬公告") && byName(WIKI_CATEGORY) && !byName("⚗️交易系統"));
  assert.equal(byName("❔｜交易系統是什麼").parent_id, byName(WIKI_CATEGORY).id);
  assert.equal(byName("onplan-x").name, "onplan-x");
  const bk = settings.find((s) => s.key === "discord_season").value.tidyBackup;
  assert.equal(Object.values(bk).filter((b) => b.name === "研究員-專屬公告").length, 1);
});
await test("開聖誕：活動分類排最上面、抽獎頻道只有機器人能發言、分類加小圖、研究員換聖誕紅", async () => {
  const r = await applyXmas(G, { labRoleId: ROLE });
  assert.equal(r.failed.length, 0, r.failed.join("；"));
  const ev = byName(EVENT_CATEGORY); assert.equal(ev.position, 0);
  const gw = chans.find((c) => c.id === r.giveawayChannelId);
  assert.equal(gw.parent_id, ev.id);
  const everyone = gw.permission_overwrites.find((o) => o.id === G);
  assert.ok((BigInt(everyone.deny) & (1n << 11n)) !== 0n, "大家不能在抽獎頻道發言");
  assert.ok(gw.permission_overwrites.some((o) => o.id === "111111111111111111" && (BigInt(o.allow) & (1n << 11n)) !== 0n), "機器人可以");
  assert.ok(byName("大廳 ❄️") || chans.some((c) => c.type === 4 && /^大廳 /.test(c.name)), "分類加小圖");
  assert.equal(roles[0].color, 0xb8453b);
  // 再按一次不會重複開、不會加兩次小圖
  await applyXmas(G, { labRoleId: ROLE });
  assert.equal(chans.filter((c) => c.name === EVENT_CATEGORY).length, 1);
  assert.ok(!chans.some((c) => / .+ .+$/u.test(c.name) && c.type === 4 && c.name.split(" ").length > 2), "小圖只加一次");
});
await test("12/26 以前排程不動，12/27 自動改回：名字、顏色恢復，活動分類收起來", async () => {
  assert.equal(await runSeason(G, Date.parse("2026-12-25T10:00:00Z")), null);
  const r = await runSeason(G, Date.parse("2026-12-26T16:30:00Z"));
  assert.equal(r.failed.length, 0, r.failed.join("；"));
  assert.ok(byName("大廳") && byName(WIKI_CATEGORY), "分類名字改回整理後的名字");
  assert.equal(roles[0].color, 0xcda45e);
  const ev = byName(EVENT_CATEGORY);
  assert.ok((BigInt(ev.permission_overwrites[0].deny) & (1n << 10n)) !== 0n, "活動分類對大家隱藏");
  assert.equal(await runSeason(G, Date.parse("2026-12-27T10:00:00Z")), null, "改回去之後不再動");
  assert.equal((await revertXmas(G)).skipped, true);
});

await test("聖誕期間再整理：分類名字有小圖也對得上，小圖保留", async () => {
  chans = server(); settings.length = 0;
  await applyXmas(G, { labRoleId: ROLE });
  const r = await applyTidy(G);
  assert.equal(r.failed.length, 0, r.failed.join("；"));
  assert.ok(chans.some((c) => c.type === 4 && c.name.startsWith(WIKI_CATEGORY + " ")), "交易百科保留小圖");
  assert.ok(!chans.some((c) => c.name.startsWith("⚗️交易系統")), "空分類刪掉");
  await revertXmas(G);
  assert.ok(byName(WIKI_CATEGORY) && byName("🔬｜實驗室科技服務"), "改回去是整理後的名字");
});

await test("伺服器頭像換聖誕版：原本的圖先存起來，加成不到 2 級不換橫幅，12/27 換回去", async () => {
  chans = server(); settings.length = 0; guildPatches.length = 0;
  const seen = [];
  const fetcher = async (url) => { seen.push(url); return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": url.includes("cdn") ? "image/png" : "image/png" } }); };
  await applyXmas(G, { labRoleId: ROLE });
  const r = await applyArt(G, { fetcher, assets: "https://site.test/assets/xmas" });
  assert.equal(r.failed.length, 0, r.failed.join("；"));
  assert.ok(seen.some((u) => u.includes(`/icons/${G}/abc123.png`)), "先存原本的頭像");
  assert.equal(guildPatches.length, 1); assert.match(guildPatches[0].icon, /^data:image\/png;base64,/);
  assert.ok(r.done.some((x) => /加成/.test(x)));
  await applyArt(G, { fetcher, assets: "https://site.test/assets/xmas" });
  assert.equal(seen.filter((u) => u.includes("/icons/")).length, 1, "原本的圖只存一次");
  guildPatches.length = 0;
  const rv = await runSeason(G, Date.parse("2026-12-26T16:30:00Z"));
  assert.equal(rv.failed.length, 0, rv.failed.join("；"));
  assert.equal(guildPatches.length, 1); assert.equal(guildPatches[0].icon, "data:image/png;base64,AQID", "換回原本的頭像");
});

console.log(`\n${pass} 項通過，${fail} 項失敗`);
process.exit(fail ? 1 : 0);

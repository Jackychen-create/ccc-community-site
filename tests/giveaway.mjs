// Discord 抽獎（v1.39.0）：後台建立 → 貼到 Discord → Discord 裡的人按「參加抽獎」→ 排程到時間開獎、公布 → 網站橫幅
// 用假的 Supabase（PostgREST）和假的 Discord，直接跑真的伺服器程式
import assert from "node:assert/strict";
import http from "node:http";
import { setEnv } from "../server/lib/env.js";
import adminGiveaways from "../server/admin/giveaways.js";
import event from "../server/event.js";
import { joinGiveaway, runGiveaways, pickWinners, giveawayMessage, whenTW, JOIN_PREFIX } from "../server/lib/giveaway.js";

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name + "：" + e.message); }
}
const listen = (srv) => new Promise((r) => srv.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${srv.address().port}`)));
const readJson = (req) => new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { try { r(b ? JSON.parse(b) : null); } catch { r(null); } }); });

// ── 假的 Supabase ──
const GUILD = "700000000000000001", CH = "800000000000000009";
const db = { giveaways: [], giveaway_entries: [], members: [], settings: [{ key: "discord", value: { guildId: GUILD, roleId: "1560542923173400596" } }] };
let seq = 0;
const tokens = {
  "tok-admin": { id: "admin-1", email: "boss@gmail.com", email_confirmed_at: "2026-01-01T00:00:00Z" },
  "tok-oc": { id: "admin-2", email: "oc@gmail.com", email_confirmed_at: "2026-01-01T00:00:00Z" },
};
db.settings.push({ key: "admin_roles", value: { "oc@gmail.com": "editor" } });
const parse = (sp) => [...sp].filter(([k]) => !["select", "order", "limit", "on_conflict", "columns"].includes(k)).map(([col, v]) => {
  const i = v.indexOf(".");
  return { col, op: v.slice(0, i), val: v.slice(i + 1) };
});
const match = (row, fs) => fs.every(({ col, op, val }) => {
  const x = row[col] == null ? null : String(row[col]);
  if (op === "eq") return x === val;
  if (op === "in") return val.replace(/^\(|\)$/g, "").split(",").map((s) => s.replace(/^"|"$/g, "")).includes(x);
  if (op === "is") return val === "null" ? x === null : true;
  return true;
});
const supa = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/auth/v1/user") {
    const user = tokens[(req.headers.authorization || "").replace("Bearer ", "")];
    res.writeHead(user ? 200 : 401, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(user || { message: "invalid" }));
  }
  const table = u.pathname.split("/").pop();
  const rows = db[table];
  const fs = parse(u.searchParams);
  if (req.method === "HEAD") { const n = (rows || []).filter((r) => match(r, fs)).length; res.writeHead(200, { "Content-Range": `0-${Math.max(0, n - 1)}/${n}` }); return res.end(); }
  const one = /vnd\.pgrst\.object/.test(req.headers.accept || "");
  const send = (data, status = 200) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(one ? data[0] ?? null : data)); };
  if (!rows) return send([], 404);
  if (req.method === "GET") {
    let out = rows.filter((r) => match(r, fs));
    const ord = u.searchParams.get("order");
    if (ord) { const [c, dir] = ord.split("."); out = [...out].sort((a, b) => (dir === "desc" ? -1 : 1) * String(a[c]).localeCompare(String(b[c]))); }
    const lim = Number(u.searchParams.get("limit")); if (lim) out = out.slice(0, lim);
    return send(out);
  }
  const body = await readJson(req);
  if (req.method === "POST") {
    const ignore = /ignore-duplicates/.test(req.headers.prefer || "");
    const out = [];
    for (const it of Array.isArray(body) ? body : [body]) {
      if (table === "giveaway_entries" && rows.some((r) => r.giveaway_id === it.giveaway_id && r.discord_user_id === it.discord_user_id)) { if (ignore) continue; return send([], 409); }
      if (table === "settings") { const had = rows.find((r) => r.key === it.key); if (had) { Object.assign(had, it); out.push(had); continue; } }
      const row = table === "giveaways" ? { id: ++seq, message_id: null, winner_ids: [], drawn_at: null, note: null, created_at: new Date().toISOString(), ...it } : { at: new Date().toISOString(), ...it };
      rows.push(row); out.push(row);
    }
    return send(out, 201);
  }
  if (req.method === "PATCH") {
    const hit = rows.filter((r) => match(r, fs));
    for (const r of hit) Object.assign(r, body);
    return send(hit);
  }
  if (req.method === "DELETE") { const keep = rows.filter((r) => !match(r, fs)); db[table] = keep; return send([]); }
  send([], 405);
});

// ── 假的 Discord ──
const calls = [];
let msgSeq = 0;
const disc = http.createServer(async (req, res) => {
  const body = await readJson(req);
  calls.push({ method: req.method, path: req.url, body });
  res.writeHead(200, { "Content-Type": "application/json" });
  if (req.method === "GET" && /\/guilds\/\d+\/channels/.test(req.url)) return res.end(JSON.stringify([
    { id: "900000000000000001", type: 4, name: "活動", position: 0 },
    { id: CH, type: 0, name: "抽獎", parent_id: "900000000000000001", position: 1 },
    { id: "900000000000000003", type: 2, name: "語音", position: 2 },
  ]));
  res.end(JSON.stringify({ id: String(950000000000000000n + BigInt(++msgSeq)) }));
});

const [SUPA, DISC] = await Promise.all([listen(supa), listen(disc)]);
if (!globalThis.WebSocket) globalThis.WebSocket = class {};
setEnv({
  SUPABASE_URL: SUPA, SUPABASE_SERVICE_ROLE_KEY: "service-test", ADMIN_EMAILS: "boss@gmail.com,oc@gmail.com",
  DISCORD_APP_ID: "111111111111111111", DISCORD_PUBLIC_KEY: "a".repeat(64), DISCORD_BOT_TOKEN: "bot", DISCORD_API_BASE: DISC,
});

async function call(handler, { method = "GET", body, token = "tok-admin", route = "admin/giveaways" } = {}) {
  const res = { statusCode: 200, body: null, headersSent: false, headers: {} };
  res.status = (c) => ((res.statusCode = c), res);
  res.setHeader = (k, v) => ((res.headers[k] = v), res);
  res.json = (d) => ((res.body = d), (res.headersSent = true), res);
  res.end = () => ((res.headersSent = true), res);
  await handler({ method, route, headers: { authorization: `Bearer ${token}` }, query: {}, body }, res);
  return res;
}
const inMin = (m) => new Date(Date.now() + m * 60e3).toISOString();
const user = (n) => ({ id: String(600000000000000000n + BigInt(n)), username: `u${n}`, global_name: `研究員${n}` });

await test("洗牌抽獎：不重複、人數不足時全中、同一個人登記兩次只算一次", async () => {
  const w = pickWinners(["a", "b", "c", "d", "e"], 3);
  assert.equal(w.length, 3); assert.equal(new Set(w).size, 3);
  assert.deepEqual(pickWinners(["b", "a", "a"], 5).sort(), ["a", "b"]);
  assert.deepEqual(pickWinners([], 3), []);
  // 固定亂數：結果只看名單，不看登記順序
  assert.deepEqual(pickWinners(["c", "a", "b"], 2, () => 0), pickWinners(["a", "b", "c"], 2, () => 0));
  const seen = new Set(); for (let i = 0; i < 300; i++) seen.add(pickWinners(["a", "b", "c", "d"], 1)[0]);
  assert.equal(seen.size, 4, "每個人都要有機會");
});
await test("台灣時間和抽獎訊息", async () => {
  assert.equal(whenTW("2026-12-25T13:00:00Z"), "12/25（五）21:00");
  const m = giveawayMessage({ id: 7, title: "CCC 聖誕抽獎", prize: "", winners: 3, status: "open", ends_at: "2026-12-25T13:00:00Z" }, 12);
  assert.match(m.embeds[0].description, /獎品稍後公布/); assert.match(m.embeds[0].footer.text, /12 人/);
  assert.equal(m.components[0].components[0].custom_id, JOIN_PREFIX + 7); assert.equal(m.components[0].components[0].disabled, false);
  const d = giveawayMessage({ id: 7, title: "x", prize: "p", winners: 1, status: "drawn", ends_at: "2026-12-25T13:00:00Z", winner_ids: ["123456789012345678"] }, 5);
  assert.match(d.embeds[0].description, /<@123456789012345678>/); assert.equal(d.components[0].components[0].disabled, true);
});

let gid;
await test("協作管理員不能辦抽獎", async () => {
  assert.equal((await call(adminGiveaways, { token: "tok-oc" })).statusCode, 403);
});
await test("後台列出可以貼的文字頻道", async () => {
  const r = await call(adminGiveaways);
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.channels, [{ id: CH, name: "抽獎", category: "活動" }]);
});
await test("表單檢查：名稱、名額、過去的時間、沒選頻道", async () => {
  assert.match((await call(adminGiveaways, { method: "POST", body: { title: "", winners: 1, endsAt: inMin(60), channelId: CH } })).body.error, /名稱/);
  assert.match((await call(adminGiveaways, { method: "POST", body: { title: "x", winners: 0, endsAt: inMin(60), channelId: CH } })).body.error, /名額/);
  assert.match((await call(adminGiveaways, { method: "POST", body: { title: "x", winners: 1, endsAt: inMin(-5), channelId: CH } })).body.error, /之後/);
  assert.match((await call(adminGiveaways, { method: "POST", body: { title: "x", winners: 1, endsAt: inMin(60) } })).body.error, /頻道/);
  assert.equal(db.giveaways.length, 0);
});
await test("建立 → 貼到選的頻道，記下訊息 ID", async () => {
  const before = calls.length;
  const r = await call(adminGiveaways, { method: "POST", body: { title: "CCC 聖誕抽獎", prize: "", winners: 2, endsAt: inMin(60), channelId: CH } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  const post = calls.slice(before).find((c) => c.method === "POST" && c.path === `/channels/${CH}/messages`);
  assert.ok(post, "沒有貼到頻道");
  assert.match(post.body.embeds[0].title, /聖誕抽獎/);
  gid = db.giveaways[0].id;
  assert.ok(db.giveaways[0].message_id); assert.equal(db.giveaways[0].created_by, "boss@gmail.com");
  assert.match(r.body.giveaways[0].url, new RegExp(`discord.com/channels/${GUILD}/${CH}/`));
});
await test("改獎品 → Discord 訊息跟著改", async () => {
  const before = calls.length;
  const r = await call(adminGiveaways, { method: "PATCH", body: { id: gid, prize: "OnPlan X 一個月" } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  const edit = calls.slice(before).find((c) => c.method === "PATCH" && c.path.startsWith(`/channels/${CH}/messages/`));
  assert.ok(edit); assert.match(edit.body.embeds[0].description, /OnPlan X 一個月/);
});
await test("Discord 的人按參加：一人一次，機器人不行", async () => {
  assert.match(await joinGiveaway(gid, user(1)), /登記好了/);
  assert.match(await joinGiveaway(gid, user(1)), /已經登記過/);
  assert.match(await joinGiveaway(gid, { ...user(9), bot: true }), /機器人/);
  for (let n = 2; n <= 5; n++) await joinGiveaway(gid, user(n));
  assert.equal(db.giveaway_entries.length, 5);
  assert.equal(db.giveaway_entries[0].name, "研究員1");
  assert.match(await joinGiveaway(999, user(1)), /不存在/);
});
await test("網站橫幅：進行中顯示獎品、人數、Discord 連結", async () => {
  const r = await call(event, { route: "event" });
  const ev = r.body.event;
  assert.equal(ev.status, "open"); assert.equal(ev.entries, 5); assert.equal(ev.prize, "OnPlan X 一個月");
  assert.match(ev.url, /discord.com\/channels/); assert.deepEqual(ev.winnerNames, []);
  assert.ok(!JSON.stringify(ev).includes("600000000000000001"), "不給 Discord ID");
});
await test("排程：還沒到時間只更新人數", async () => {
  const before = calls.length;
  const r = await runGiveaways();
  assert.deepEqual(r, { drawn: 0, refreshed: 1 });
  assert.equal(db.giveaways[0].entries, 5);
  assert.equal((await runGiveaways()).refreshed, 0, "人數沒變就不改訊息");
  assert.ok(calls.slice(before).some((c) => c.method === "PATCH"));
});
await test("時間到 → 抽出 2 位、公布並標記、按鈕關掉，再跑一次不會重抽", async () => {
  db.giveaways[0].ends_at = inMin(-1);
  const before = calls.length;
  const r = await runGiveaways();
  assert.equal(r.drawn, 1);
  const g = db.giveaways[0];
  assert.equal(g.status, "drawn"); assert.equal(g.winner_ids.length, 2); assert.equal(g.entries, 5);
  const posts = calls.slice(before);
  const ann = posts.find((c) => c.method === "POST" && c.path === `/channels/${CH}/messages`);
  assert.ok(ann, "要在頻道公布"); assert.match(ann.body.content, /開獎了/);
  for (const w of g.winner_ids) assert.ok(ann.body.content.includes(`<@${w}>`));
  assert.deepEqual(ann.body.allowed_mentions, { users: g.winner_ids });
  const edit = posts.find((c) => c.method === "PATCH");
  assert.equal(edit.body.components[0].components[0].disabled, true);
  assert.match(await joinGiveaway(gid, user(7)), /截止/);
  assert.equal((await runGiveaways()).drawn, 0);
});
await test("網站橫幅：開獎後顯示得獎者的 Discord 名稱", async () => {
  const ev = (await call(event, { route: "event" })).body.event;
  assert.equal(ev.status, "drawn"); assert.equal(ev.winnerNames.length, 2);
  assert.ok(ev.winnerNames.every((n) => /^研究員\d$/.test(n)));
});
await test("得獎者讓出獎品 → 原名次重抽，讓出的人和其他得獎者不會再中", async () => {
  const g = () => db.giveaways.find((x) => x.id === gid);
  const [first, keep] = g().winner_ids;
  const re = (userId) => call(adminGiveaways, { method: "POST", body: { id: gid, action: "reroll", userId } });
  assert.equal((await re("999")).statusCode, 409, "不在名單裡");
  assert.equal(g().status, "drawn");
  const before = calls.length, gone = new Set([first]);
  for (let k = 0; k < 3; k++) { // 5 人、2 位得獎：最多重抽 3 次
    const cur = g().winner_ids[0];
    const r = await re(cur); gone.add(cur);
    assert.equal(r.statusCode, 200, JSON.stringify(r.body)); assert.equal(r.body.result.place, 1);
    assert.equal(g().winner_ids[1], keep); assert.ok(!gone.has(g().winner_ids[0]) && g().winner_ids[0] !== keep);
  }
  assert.equal((await re(g().winner_ids[0])).statusCode, 409, "沒人可以抽了");
  assert.equal(g().status, "drawn"); assert.equal(g().winner_ids.length, 2);
  const ann = calls.slice(before).find((c) => c.method === "POST" && c.path === `/channels/${CH}/messages`);
  assert.match(ann.body.content, /遞補第 1 位/); assert.equal(ann.body.allowed_mentions.users.length, 1);
});
await test("現在開獎、取消", async () => {
  const r = await call(adminGiveaways, { method: "POST", body: { title: "加碼", prize: "USDT", winners: 1, endsAt: inMin(30), channelId: CH } });
  const g2 = r.body.giveaways.find((g) => g.title === "加碼").id;
  await joinGiveaway(g2, user(3));
  const d = await call(adminGiveaways, { method: "POST", body: { id: g2, action: "draw" } });
  assert.equal(d.statusCode, 200, JSON.stringify(d.body)); assert.equal(d.body.result.winners.length, 1);
  assert.equal((await call(adminGiveaways, { method: "POST", body: { id: g2, action: "draw" } })).statusCode, 409, "不能抽兩次");
  const r3 = await call(adminGiveaways, { method: "POST", body: { title: "取消的", winners: 1, endsAt: inMin(30), channelId: CH } });
  const g3 = r3.body.giveaways.find((g) => g.title === "取消的").id;
  assert.equal((await call(adminGiveaways, { method: "POST", body: { id: g3, action: "cancel" } })).statusCode, 200);
  assert.equal(db.giveaways.find((g) => g.id === g3).status, "cancelled");
  assert.equal((await call(adminGiveaways, { method: "PATCH", body: { id: g3, prize: "x" } })).statusCode, 409);
});

console.log(`\n${pass} 項通過，${fail} 項失敗`);
process.exit(fail ? 1 : 0);

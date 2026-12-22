// Discord 頻道整理和節日佈置（v1.40.0，2026-12-22）。後台「活動」按鈕觸發，程式不會自己跑整理。
//
// 整理（永久，不刪任何有訊息的頻道）：
//   ‧ 名稱統一成「表情｜名稱」（TIDY_NAMES，照現在的名字一個一個對，對不到的不動）
//   ‧ 📚基礎認知、⚗️交易系統兩區的單篇頻道收到同一個分類「📖｜交易百科」，空下來的⚗️交易系統分類刪掉（分類本身沒有訊息）
//   ‧ 改之前的名字和位置存在 settings.discord_season.tidyBackup，要退回可以照著改回去
// 聖誕（12/27 台灣時間 00:00 起，排程自動改回）：
//   ‧ 最上面開「🎄｜聖誕活動」分類：#🎁｜聖誕抽獎（只有機器人能發言，大家按按鈕參加）、#🎄｜聖誕祝福（大家聊天）；結束後整個分類對大家隱藏，不刪
//   ‧ 每個分類名稱後面加一個聖誕小圖（🎄❄️🎁⛄🔔 輪流），原本的名字存起來，結束時改回
//   ‧ 研究員身分組暫時換成聖誕紅，結束時改回原本的顏色
//   ‧ 機器人訊息：12/1–12/26 金色的訊息換成聖誕紅、頁尾加 🎄（xmasPayload，在 discord.js 的 sendMessage/editMessage 套用）
import { supabaseAdmin, env } from "./env.js";
import { discordApi } from "./discord.js";
import { isXmasSeason, xmasOver, xmasPayload, XMAS_RED } from "./season.js";
export { isXmasSeason, xmasOver, xmasPayload };

const KEY = "discord_season";
const P = { VIEW: 1n << 10n, SEND: 1n << 11n, EMBED: 1n << 14n, HISTORY: 1n << 16n, ADD_REACTIONS: 1n << 6n, THREADS: (1n << 35n) | (1n << 36n) | (1n << 38n) };
const bits = (...xs) => String(xs.reduce((a, b) => a | b, 0n));
const DECOR = ["🎄", "❄️", "🎁", "⛄", "🔔"];
export const EVENT_CATEGORY = "🎄｜聖誕活動";
export const GIVEAWAY_CHANNEL = { name: "🎁｜聖誕抽獎", topic: "聖誕抽獎：按訊息下面的「參加抽獎」就登記好了，一人一次。12/25（五）21:00 開獎，機器人會在這裡公布、標記得獎者。" };
export const WISH_CHANNEL = { name: "🎄｜聖誕祝福", topic: "聖誕快樂！這幾天的交易心得、祝福、想說的話都可以丟這裡。" };
export const WIKI_CATEGORY = "📖｜交易百科";

// 現在的名字 → 統一後的名字（只對得上的才改）
export const TIDY_NAMES = {
  "🔬實驗室-科技服務🔬": "🔬｜實驗室科技服務",
  "實驗室培訓房-成為『實驗室研究員』": "🔑｜成為『實驗室研究員』",
  "研究員-大廳『交流區』": "💬｜研究員大廳『交流區』",
  "研究員-專屬公告": "📢｜研究員專屬公告",
  "研究員-每日回顧": "🧪｜研究員每日回顧",
  "研究員-直播精華": "🎬｜研究員直播精華",
  "📈台股美股-實驗室彙報": "📈｜台股美股-實驗室彙報",
  "🪎加密貨幣-實驗室彙報": "🪙｜加密貨幣-實驗室彙報",
  "📚基礎認知": WIKI_CATEGORY,
};
const WIKI_FROM = ["📚基礎認知", "⚗️交易系統"];
// 百科單篇：什麼是_散戶🖊️ → 🖊️｜什麼是散戶；交易系統_是什麼❔ → ❔｜交易系統是什麼
export function wikiName(name) {
  const m = /^(.+?)(🖊️|🖊|❔)$/u.exec(name);
  if (!m || name.includes("｜")) return null;
  return `${m[2]}｜${m[1].replace(/_/g, "")}`;
}
// 分類加／去聖誕小圖
export const decorate = (name, i) => `${name} ${DECOR[i % DECOR.length]}`;

// ── 狀態 ──
export async function getSeason() {
  const { data } = await supabaseAdmin.from("settings").select("value").eq("key", KEY).maybeSingle();
  return data?.value || {};
}
async function saveSeason(v) {
  const { error } = await supabaseAdmin.from("settings").upsert({ key: KEY, value: v });
  if (error) throw error;
}

const listChannels = (g) => discordApi("GET", `/guilds/${g}/channels`);

// 整理：先算出要改什麼（preview 只回清單，apply 才真的改）
// 聖誕期間分類名字後面有小圖，比對時先拿掉
export const plainName = (name) => String(name || "").replace(/ (🎄|❄️|🎁|⛄|🔔)$/u, "");
export function tidyPlan(channels0) {
  const channels = channels0.map((c) => (c.type === 4 ? { ...c, name: plainName(c.name) } : c));
  const byId = new Map(channels.map((c) => [c.id, c]));
  const cats = channels.filter((c) => c.type === 4);
  const changes = [];
  for (const c of channels) {
    const next = TIDY_NAMES[c.name] || (c.type !== 4 && WIKI_FROM.includes(byId.get(c.parent_id)?.name) ? wikiName(c.name) : null);
    if (next && next !== c.name) changes.push({ id: c.id, kind: c.type === 4 ? "分類" : "頻道", from: c.name, to: next });
  }
  const wiki = cats.find((c) => c.name === "📚基礎認知" || c.name === WIKI_CATEGORY);
  const sys = cats.find((c) => c.name === "⚗️交易系統");
  const moves = [];
  if (wiki && sys) {
    const kids = channels.filter((c) => c.parent_id === sys.id).sort((a, b) => a.position - b.position);
    for (const c of kids) moves.push({ id: c.id, name: c.name, to: WIKI_CATEGORY, parent_id: wiki.id });
  }
  return { changes, moves, removeCategory: wiki && sys ? { id: sys.id, name: sys.name } : null };
}

export async function applyTidy(guildId) {
  const channels = await listChannels(guildId);
  const plan = tidyPlan(channels);
  const s = await getSeason();
  const backup = { ...(s.tidyBackup || {}) };
  for (const c of channels) if (!backup[c.id]) backup[c.id] = { name: c.name, parent_id: c.parent_id || null, position: c.position };
  await saveSeason({ ...s, tidyBackup: backup, tidyAt: new Date().toISOString() });
  const done = [], failed = [];
  const raw = new Map(channels.map((c) => [c.id, c.name]));
  for (const ch of plan.changes) {
    const deco = ch.kind === "分類" ? (raw.get(ch.id) || "").slice(plainName(raw.get(ch.id)).length) : "";
    try {
      await discordApi("PATCH", `/channels/${ch.id}`, { name: ch.to + deco }); done.push(`${ch.from} → ${ch.to}`);
      if (deco) { const cur = await getSeason(); if (cur.xmas?.categoryNames?.[ch.id]) { cur.xmas.categoryNames[ch.id] = ch.to; await saveSeason(cur); } }
    }
    catch (e) { failed.push(`${ch.from}：${e.message}`); }
  }
  if (plan.moves.length) {
    // Discord 一次只能改一個頻道的分類，所以一個一個搬
    let moved = 0;
    for (const m of plan.moves) {
      try { await discordApi("PATCH", `/channels/${m.id}`, { parent_id: m.parent_id, lock_permissions: false }); moved++; }
      catch (e) { failed.push(`搬 ${m.name}：${e.message}`); }
    }
    if (moved) done.push(`${moved} 個交易系統頻道移到 ${WIKI_CATEGORY}`);
  }
  if (plan.removeCategory && !failed.length) {
    const left = (await listChannels(guildId)).filter((c) => c.parent_id === plan.removeCategory.id);
    if (!left.length) { try { await discordApi("DELETE", `/channels/${plan.removeCategory.id}`); done.push(`刪掉空的分類 ${plan.removeCategory.name}`); } catch (e) { failed.push(`刪分類：${e.message}`); } }
  }
  return { done, failed };
}

// 聖誕：開活動分類和頻道、分類加小圖、研究員身分組換聖誕紅
export async function applyXmas(guildId, { labRoleId } = {}) {
  const s = await getSeason();
  const x = { ...(s.xmas || {}) };
  const done = [], failed = [];
  let channels = await listChannels(guildId);
  const exists = (id) => id && channels.some((c) => c.id === id);
  const everyone = guildId, bot = env.DISCORD_APP_ID;
  // 1. 活動分類和兩個頻道（已經有就沿用，隱藏過的打開）
  try {
    const open = [{ id: everyone, type: 0, allow: bits(P.VIEW, P.HISTORY), deny: "0" }];
    if (exists(x.categoryId)) await discordApi("PATCH", `/channels/${x.categoryId}`, { permission_overwrites: open });
    else { x.categoryId = (await discordApi("POST", `/guilds/${guildId}/channels`, { name: EVENT_CATEGORY, type: 4, permission_overwrites: open })).id; done.push(`開分類 ${EVENT_CATEGORY}`); }
    if (!exists(x.giveawayChannelId)) {
      x.giveawayChannelId = (await discordApi("POST", `/guilds/${guildId}/channels`, { ...GIVEAWAY_CHANNEL, type: 0, parent_id: x.categoryId, permission_overwrites: [
        { id: everyone, type: 0, allow: bits(P.VIEW, P.HISTORY, P.ADD_REACTIONS), deny: bits(P.SEND, P.THREADS) },
        ...(bot ? [{ id: bot, type: 1, allow: bits(P.VIEW, P.SEND, P.EMBED, P.HISTORY), deny: "0" }] : []),
      ] })).id;
      done.push(`開頻道 #${GIVEAWAY_CHANNEL.name}（只有機器人能發言）`);
    } else await discordApi("PATCH", `/channels/${x.giveawayChannelId}`, { lock_permissions: false });
    if (!exists(x.wishChannelId)) {
      x.wishChannelId = (await discordApi("POST", `/guilds/${guildId}/channels`, { ...WISH_CHANNEL, type: 0, parent_id: x.categoryId })).id;
      done.push(`開頻道 #${WISH_CHANNEL.name}`);
    }
    // 分類排到最上面
    channels = await listChannels(guildId);
    const cats = channels.filter((c) => c.type === 4 && c.id !== x.categoryId).sort((a, b) => a.position - b.position);
    await discordApi("PATCH", `/guilds/${guildId}/channels`, [{ id: x.categoryId, position: 0 }, ...cats.map((c, i) => ({ id: c.id, position: i + 1 }))]);
  } catch (e) { failed.push(`活動分類：${e.message}`); }
  // 2. 分類名稱加小圖（記住原本的名字）
  channels = await listChannels(guildId);
  x.categoryNames = { ...(x.categoryNames || {}) };
  const cats = channels.filter((c) => c.type === 4 && c.id !== x.categoryId).sort((a, b) => a.position - b.position);
  let i = 0;
  for (const c of cats) {
    if (x.categoryNames[c.id]) { i++; continue; }
    try { await discordApi("PATCH", `/channels/${c.id}`, { name: decorate(c.name, i) }); x.categoryNames[c.id] = c.name; i++; }
    catch (e) { failed.push(`分類 ${c.name}：${e.message}`); }
  }
  if (cats.length) done.push(`${Object.keys(x.categoryNames).length} 個分類加上聖誕小圖`);
  // 3. 研究員身分組換聖誕紅
  if (labRoleId) {
    try {
      const roles = await discordApi("GET", `/guilds/${guildId}/roles`);
      const r = roles.find((y) => y.id === labRoleId);
      if (r && x.roleColor === undefined) x.roleColor = r.color;
      if (r) { await discordApi("PATCH", `/guilds/${guildId}/roles/${labRoleId}`, { color: XMAS_RED }); done.push(`身分組「${r.name}」換成聖誕紅`); }
    } catch (e) { failed.push(`身分組顏色：${e.message}（機器人的身分組要排在研究員上面）`); }
  }
  x.on = true; x.at = new Date().toISOString(); x.roleId = labRoleId || x.roleId || null;
  await saveSeason({ ...s, xmas: x });
  return { done, failed, giveawayChannelId: x.giveawayChannelId, wishChannelId: x.wishChannelId };
}

// ── 伺服器頭像、橫幅（聖誕版圖檔放在網站 /assets/xmas/，原本的圖先存起來，結束時換回去）──
const SITE_ASSETS = "https://ccc-community-site.pages.dev/assets/xmas";
const CDN = "https://cdn.discordapp.com";
async function asDataUri(url, fetcher = fetch) {
  const r = await fetcher(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`讀不到圖片（${r.status}）`);
  const type = r.headers.get("content-type") || "image/png";
  const bytes = new Uint8Array(await r.arrayBuffer());
  let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${type.split(";")[0]};base64,${btoa(bin)}`;
}
export async function applyArt(guildId, { fetcher = fetch, assets = SITE_ASSETS } = {}) {
  const s = await getSeason();
  const art = { ...(s.art || {}) };
  const done = [], failed = [];
  const g = await discordApi("GET", `/guilds/${guildId}`);
  // 原本的圖只存一次（再按一次不會把聖誕版當成原本的）
  if (!art.saved) {
    try {
      art.prevIcon = g.icon ? await asDataUri(`${CDN}/icons/${guildId}/${g.icon}.${g.icon.startsWith("a_") ? "gif" : "png"}?size=1024`, fetcher) : null;
      art.prevBanner = g.banner ? await asDataUri(`${CDN}/banners/${guildId}/${g.banner}.${g.banner.startsWith("a_") ? "gif" : "png"}?size=2048`, fetcher) : null;
      art.saved = true;
    } catch (e) { failed.push(`先存原本的頭像失敗，沒有換：${e.message}`); return { done, failed }; }
    await saveSeason({ ...s, art });
  }
  try { await discordApi("PATCH", `/guilds/${guildId}`, { icon: await asDataUri(`${assets}/discord-icon.png`, fetcher) }); art.iconOn = true; done.push("伺服器頭像換成聖誕版"); }
  catch (e) { failed.push(`換頭像：${e.message}${e.status === 403 ? "（機器人要有「管理伺服器」權限）" : ""}`); }
  if ((g.premium_tier || 0) >= 2) {
    try { await discordApi("PATCH", `/guilds/${guildId}`, { banner: await asDataUri(`${assets}/discord-banner.jpg`, fetcher) }); art.bannerOn = true; done.push("伺服器橫幅換成聖誕版"); }
    catch (e) { failed.push(`換橫幅：${e.message}`); }
  } else done.push("伺服器加成還沒到第 2 級，沒辦法設橫幅，只換頭像");
  await saveSeason({ ...(await getSeason()), art });
  return { done, failed };
}
async function revertArt(guildId, s) {
  const art = s.art || {};
  if (!art.saved) return [];
  const out = [];
  if (art.iconOn) { await discordApi("PATCH", `/guilds/${guildId}`, { icon: art.prevIcon || null }); out.push("伺服器頭像換回原本的"); }
  if (art.bannerOn) { await discordApi("PATCH", `/guilds/${guildId}`, { banner: art.prevBanner || null }); out.push("伺服器橫幅換回原本的"); }
  return out;
}

// 結束：分類名字改回去、身分組顏色改回去、活動分類對大家隱藏
export async function revertXmas(guildId) {
  const s = await getSeason();
  const x = { ...(s.xmas || {}) };
  if (!x.on && !s.art?.saved) return { done: [], failed: [], skipped: true };
  const done = [], failed = [];
  try { done.push(...(await revertArt(guildId, s))); s.art = {}; } catch (e) { failed.push(`頭像／橫幅換回去：${e.message}`); }
  for (const [id, name] of Object.entries(x.categoryNames || {})) {
    try { await discordApi("PATCH", `/channels/${id}`, { name }); } catch (e) { if (e.status !== 404) failed.push(`分類 ${name}：${e.message}`); }
  }
  done.push("分類名字改回原本的");
  if (x.roleId && x.roleColor !== undefined) {
    try { await discordApi("PATCH", `/guilds/${guildId}/roles/${x.roleId}`, { color: x.roleColor }); done.push("研究員身分組顏色改回原本的"); }
    catch (e) { failed.push(`身分組顏色：${e.message}`); }
  }
  if (x.categoryId) {
    try { await discordApi("PATCH", `/channels/${x.categoryId}`, { permission_overwrites: [{ id: guildId, type: 0, allow: "0", deny: bits(P.VIEW) }] }); done.push(`${EVENT_CATEGORY} 收起來（大家看不到，訊息都留著）`); }
    catch (e) { if (e.status !== 404) failed.push(`收活動分類：${e.message}`); }
  }
  const next = { ...x, on: false, categoryNames: failed.length ? x.categoryNames : {}, roleColor: failed.length ? x.roleColor : undefined, revertedAt: new Date().toISOString() };
  await saveSeason({ ...s, xmas: next, art: s.art });
  return { done, failed };
}

// 排程：12/27 以後還開著就自動改回
export async function runSeason(guildId, now = Date.now()) {
  if (!guildId || !xmasOver(now)) return null;
  const s = await getSeason();
  if (!s.xmas?.on && !s.art?.saved) return null;
  return revertXmas(guildId);
}

// 後台預覽
export async function seasonPreview(guildId) {
  const channels = await listChannels(guildId);
  const s = await getSeason();
  return { tidy: tidyPlan(channels), art: { on: !!(s.art?.iconOn || s.art?.bannerOn) }, xmas: { on: !!s.xmas?.on, giveawayChannelId: s.xmas?.giveawayChannelId || null, categories: channels.filter((c) => c.type === 4).length }, tidyAt: s.tidyAt || null };
}

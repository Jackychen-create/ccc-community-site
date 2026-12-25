// Discord 抽獎（2026-12-21 起，第一場是聖誕抽獎）
// 後台「活動」建立一場 → 機器人在選的頻道貼一則抽獎訊息，下面一顆「🎁 參加抽獎」按鈕
// → Discord 裡的任何人按一下就登記（一人一次，再按只會告訴他已經登記了）
// → 截止時間到了，排程（server/cron/lives.js，每 5 分鐘）公開抽出得獎者：在同一個頻道公布、標記得獎者，原本的訊息改成「已開獎」
// 抽法：登記名單照 Discord ID 排好，用 crypto.getRandomValues 洗牌取前 N 個；抽出來的順序和參加人數記在資料庫（表 giveaways）
import { supabaseAdmin } from "./env.js";
import { sendMessage, editMessage, getDiscordSettings } from "./discord.js";

export const JOIN_PREFIX = "gw_join:";
export const TITLE_MAX = 60, PRIZE_MAX = 300, NOTE_MAX = 500, WINNERS_MAX = 50;
const GREEN = 0x2f7d5b, RED = 0xb3443a;

const pad = (n) => String(n).padStart(2, "0");
// 12/25（四）21:00，台灣時間
export function whenTW(iso) {
  const d = new Date(Date.parse(iso) + 8 * 3600e3);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${"日一二三四五六"[d.getUTCDay()]}）${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
export const messageUrl = (g, guildId) => (guildId && g.channel_id && g.message_id ? `https://discord.com/channels/${guildId}/${g.channel_id}/${g.message_id}` : null);

// 抽獎訊息（進行中／已開獎／已取消）
export function giveawayMessage(g, entries = 0) {
  const open = g.status === "open";
  const lines = [];
  lines.push(`**獎品**\n${g.prize || "獎品稍後公布"}`);
  lines.push(`**名額**　${g.winners} 位`);
  if (g.note) lines.push(g.note);
  if (open) {
    lines.push(`**開獎**　${whenTW(g.ends_at)}，時間到機器人會在這個頻道公開抽出、標記得獎者。`);
    lines.push("按下面的按鈕就登記好了，一人一次。");
  } else if (g.status === "drawn") {
    const w = g.winner_ids || [];
    lines.push(w.length ? `**得獎者**　${w.map((id) => `<@${id}>`).join("、")}` : "**這次沒有人參加，沒有抽出得獎者。**");
  } else lines.push("**這場抽獎取消了。**");
  return {
    embeds: [{
      title: `🎄 ${g.title}`,
      description: lines.join("\n\n"),
      color: open ? GREEN : RED,
      footer: { text: open ? `已經有 ${entries} 人參加` : `共 ${entries} 人參加${g.status === "drawn" ? `｜${whenTW(g.drawn_at || g.ends_at)} 開獎` : ""}` },
    }],
    components: [{ type: 1, components: [{ type: 2, style: open ? 3 : 2, custom_id: JOIN_PREFIX + g.id, label: open ? "參加抽獎" : "已截止", emoji: { name: "🎁" }, disabled: !open }] }],
    allowed_mentions: { parse: [] },
  };
}

// 洗牌取前 n 個；rand(k) 回 0..k-1（測試可以換成固定的）
export function cryptoRand(k) {
  if (k <= 1) return 0;
  const lim = Math.floor(0x100000000 / k) * k; const a = new Uint32Array(1);
  for (;;) { crypto.getRandomValues(a); if (a[0] < lim) return a[0] % k; }
}
export function pickWinners(ids, n, rand = cryptoRand) {
  const pool = [...new Set(ids)].sort();
  for (let i = pool.length - 1; i > 0; i--) { const j = rand(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, Math.max(0, n));
}

export async function countEntries(id) {
  const { count, error } = await supabaseAdmin.from("giveaway_entries").select("discord_user_id", { count: "exact", head: true }).eq("giveaway_id", id);
  if (error) throw error;
  return count || 0;
}
export async function getGiveaway(id) {
  const { data, error } = await supabaseAdmin.from("giveaways").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}

// 有人按「參加抽獎」：回一段只有他看得到的文字
export async function joinGiveaway(id, user) {
  const g = await getGiveaway(id).catch(() => null);
  if (!g) return "這場抽獎已經不存在了。";
  if (g.status !== "open" || Date.parse(g.ends_at) <= Date.now()) return "這場抽獎已經截止了，謝謝你的參與！";
  if (user.bot) return "機器人不能參加。";
  const name = String(user.global_name || user.username || "").slice(0, 80);
  const { data, error } = await supabaseAdmin.from("giveaway_entries")
    .upsert({ giveaway_id: g.id, discord_user_id: user.id, name }, { onConflict: "giveaway_id,discord_user_id", ignoreDuplicates: true })
    .select("discord_user_id");
  if (error) throw error;
  const fresh = Array.isArray(data) && data.length > 0;
  return fresh
    ? `🎁 登記好了！${whenTW(g.ends_at)} 開獎，得獎會在抽獎訊息下面標記你。`
    : `你已經登記過了，不用再按 🙂 ${whenTW(g.ends_at)} 開獎。`;
}

// 更新 Discord 上那則訊息（人數、狀態）
export async function refreshMessage(g, entries) {
  if (!g.channel_id || !g.message_id) return false;
  await editMessage(g.channel_id, g.message_id, giveawayMessage(g, entries ?? await countEntries(g.id)));
  return true;
}

// 開獎：先把狀態改成 drawing 搶到這一場（排程重疊時不會抽兩次），抽完寫回去、公布
export async function drawGiveaway(id) {
  const { data: g } = await supabaseAdmin.from("giveaways").update({ status: "drawing" }).eq("id", id).eq("status", "open").select("*").maybeSingle();
  if (!g) return { ok: false, error: "這場不是進行中" };
  try {
    const { data: rows, error } = await supabaseAdmin.from("giveaway_entries").select("discord_user_id").eq("giveaway_id", g.id).limit(100000);
    if (error) throw error;
    const ids = (rows || []).map((r) => r.discord_user_id);
    const winners = pickWinners(ids, g.winners);
    const done = { status: "drawn", winner_ids: winners, entries: ids.length, drawn_at: new Date().toISOString() };
    await supabaseAdmin.from("giveaways").update(done).eq("id", g.id);
    const fin = { ...g, ...done };
    let announced = false;
    if (g.channel_id) {
      await refreshMessage(fin, ids.length).catch((e) => console.error("giveaway edit failed", e?.message));
      const text = winners.length
        ? `🎉 **${g.title}** 開獎了！共 ${ids.length} 人參加，恭喜 ${winners.map((w) => `<@${w}>`).join("、")} 抽中「${g.prize || "獎品"}」！\n得獎的研究員請在 3 天內開客服單或私訊管理員領獎。`
        : `**${g.title}** 截止了，這次沒有人參加，沒有抽出得獎者。`;
      await sendMessage(g.channel_id, { content: text, allowed_mentions: { users: winners }, ...(g.message_id ? { message_reference: { message_id: g.message_id, fail_if_not_exists: false } } : {}) })
        .then(() => (announced = true)).catch((e) => console.error("giveaway announce failed", e?.message));
    }
    return { ok: true, winners, entries: ids.length, announced };
  } catch (e) {
    await supabaseAdmin.from("giveaways").update({ status: "open" }).eq("id", g.id).eq("status", "drawing"); // 讓下一輪排程再試
    throw e;
  }
}

// 排程（每 5 分鐘）：時間到的開獎；進行中的把訊息上的人數更新
export async function runGiveaways(now = Date.now()) {
  const { data, error } = await supabaseAdmin.from("giveaways").select("*").eq("status", "open");
  if (error) throw error;
  const out = { drawn: 0, refreshed: 0 };
  for (const g of data || []) {
    if (Date.parse(g.ends_at) <= now) { const r = await drawGiveaway(g.id); if (r.ok) out.drawn++; continue; }
    const n = await countEntries(g.id);
    if (n !== g.entries) {
      await supabaseAdmin.from("giveaways").update({ entries: n }).eq("id", g.id);
      if (await refreshMessage(g, n).catch(() => false)) out.refreshed++;
    }
  }
  return out;
}

// 網站橫幅用：最近一場（進行中，或開獎後 3 天內），只給公開資訊（得獎者只給 Discord 顯示名稱）
export async function currentEvent(now = Date.now()) {
  const { data, error } = await supabaseAdmin.from("giveaways").select("*").in("status", ["open", "drawing", "drawn"]).order("ends_at", { ascending: false }).limit(5);
  if (error) throw error;
  const g = (data || []).find((x) => x.status !== "drawn" || Date.parse(x.drawn_at || x.ends_at) > now - 3 * 86400e3);
  if (!g) return null;
  const s = await getDiscordSettings().catch(() => ({}));
  const entries = g.status === "open" ? await countEntries(g.id).catch(() => g.entries || 0) : g.entries || 0;
  let winners = [];
  if (g.status === "drawn" && g.winner_ids?.length) {
    const { data: rows } = await supabaseAdmin.from("giveaway_entries").select("discord_user_id, name").eq("giveaway_id", g.id).in("discord_user_id", g.winner_ids);
    const byId = new Map((rows || []).map((r) => [r.discord_user_id, r.name]));
    winners = g.winner_ids.map((id) => byId.get(id) || "得獎者");
  }
  return { id: g.id, title: g.title, prize: g.prize || "", winners: g.winners, endsAt: g.ends_at, status: g.status === "drawing" ? "open" : g.status, entries, winnerNames: winners, url: messageUrl(g, s.guildId) };
}

// 網站橫幅用：接下來 7 天內最近的一場直播（直播預告排的，取消的不算），開播後 3 小時內也算「直播中」
export async function nextLive(now = Date.now()) {
  const { data, error } = await supabaseAdmin.from("lives").select("id, title, starts_at, hosts, status")
    .eq("status", "scheduled").gte("starts_at", new Date(now - 3 * 3600e3).toISOString()).lte("starts_at", new Date(now + 7 * 86400e3).toISOString())
    .order("starts_at", { ascending: true }).limit(1);
  if (error) throw error;
  const l = data?.[0];
  return l ? { id: l.id, title: l.title, startsAt: l.starts_at, hosts: l.hosts || [], live: Date.parse(l.starts_at) <= now } : null;
}

// 有得獎者把獎讓出來 → 從其他參加者重抽 1 位，補在同一個名次（獎品照名次算）
// 已經得獎的、讓出來過的（settings 的 giveaway_declined）都不會再被抽到
const DECLINED_KEY = "giveaway_declined";
export async function rerollWinner(id, userId) {
  const { data: g } = await supabaseAdmin.from("giveaways").update({ status: "drawing" }).eq("id", id).eq("status", "drawn").select("*").maybeSingle();
  if (!g) return { ok: false, error: "只有已經開獎的抽獎可以重抽" };
  const back = () => supabaseAdmin.from("giveaways").update({ status: "drawn" }).eq("id", g.id).eq("status", "drawing");
  try {
    const old = g.winner_ids || [];
    const at = old.indexOf(userId);
    if (at < 0) { await back(); return { ok: false, error: "這個人不在得獎名單裡" }; }
    const { data: st, error: e1 } = await supabaseAdmin.from("settings").select("value").eq("key", DECLINED_KEY).maybeSingle();
    if (e1) throw e1;
    const all = st?.value || {};
    const declined = [...new Set([...(all[g.id] || []), userId])];
    const { data: rows, error } = await supabaseAdmin.from("giveaway_entries").select("discord_user_id").eq("giveaway_id", g.id).limit(100000);
    if (error) throw error;
    const out = new Set([...old, ...declined]);
    const [winner] = pickWinners((rows || []).map((r) => r.discord_user_id).filter((x) => !out.has(x)), 1);
    if (!winner) { await back(); return { ok: false, error: "沒有其他參加的人可以抽了" }; }
    const { error: e2 } = await supabaseAdmin.from("settings").upsert({ key: DECLINED_KEY, value: { ...all, [g.id]: declined } }, { onConflict: "key" });
    if (e2) throw e2;
    const winners = old.map((x, i) => (i === at ? winner : x));
    const { error: e3 } = await supabaseAdmin.from("giveaways").update({ status: "drawn", winner_ids: winners }).eq("id", g.id);
    if (e3) throw e3;
    let announced = false;
    if (g.channel_id) {
      await refreshMessage({ ...g, status: "drawn", winner_ids: winners }, g.entries).catch((e) => console.error("giveaway edit failed", e?.message));
      const text = `🎁 **${g.title}** 有一位得獎者把獎讓出來，重新抽出 1 位：恭喜 <@${winner}> 遞補第 ${at + 1} 位！\n獎品：${g.prize || "獎品稍後公布"}\n請在 3 天內開客服單或私訊管理員領獎。`;
      await sendMessage(g.channel_id, { content: text, allowed_mentions: { users: [winner] }, ...(g.message_id ? { message_reference: { message_id: g.message_id, fail_if_not_exists: false } } : {}) })
        .then(() => (announced = true)).catch((e) => console.error("giveaway announce failed", e?.message));
    }
    return { ok: true, winner, place: at + 1, announced };
  } catch (e) { await back(); throw e; }
}

// 後台：活動（Discord 抽獎），只有主要管理員
// GET    /api/admin/giveaways?entries=1        直播開獎畫面用：這場的參加名單（Discord 顯示名稱）
// GET    /api/admin/giveaways                 所有抽獎（新的在前，附參加人數、Discord 訊息連結）＋ 可以貼的文字頻道
// POST   /api/admin/giveaways { title, prize, note, winners, endsAt, channelId }   建立並貼到 Discord
// PATCH  /api/admin/giveaways { id, title?, prize?, note?, winners?, endsAt? }      修改進行中的那場（Discord 訊息跟著改）
// POST   /api/admin/giveaways { id, action: "draw" }     現在就開獎
// POST   /api/admin/giveaways { id, action: "cancel" }   取消（訊息改成已取消，按鈕關掉）
import { supabaseAdmin, requireAdmin, readBody, route, toInt, cleanText, discordConfigured, getDiscordSettings, discordApi, sendMessage, isSnowflake } from "../lib/index.js";
import { giveawayMessage, countEntries, refreshMessage, drawGiveaway, rerollWinner, messageUrl, TITLE_MAX, PRIZE_MAX, NOTE_MAX, WINNERS_MAX } from "../lib/giveaway.js";

const DAY = 86400e3;

function clean(b, { partial = false } = {}) {
  const out = {};
  if (!partial || b.title !== undefined) { out.title = cleanText(b.title, TITLE_MAX); if (!out.title) return { error: "要填活動名稱" }; }
  if (!partial || b.prize !== undefined) out.prize = String(b.prize || "").trim().slice(0, PRIZE_MAX);
  if (!partial || b.note !== undefined) out.note = String(b.note || "").trim().slice(0, NOTE_MAX) || null;
  if (!partial || b.winners !== undefined) {
    const n = toInt(b.winners);
    if (!(n >= 1 && n <= WINNERS_MAX)) return { error: `名額要在 1 到 ${WINNERS_MAX} 之間` };
    out.winners = n;
  }
  if (!partial || b.endsAt !== undefined) {
    const t = Date.parse(b.endsAt);
    if (!Number.isFinite(t)) return { error: "開獎時間格式不正確" };
    if (t < Date.now() + 60e3) return { error: "開獎時間要在現在之後" };
    if (t > Date.now() + 120 * DAY) return { error: "開獎時間只能排在 120 天內" };
    out.ends_at = new Date(t).toISOString();
  }
  return { row: out };
}

async function channels(guildId) {
  if (!guildId || !discordConfigured()) return [];
  const list = await discordApi("GET", `/guilds/${guildId}/channels`).catch(() => []);
  const cats = new Map((list || []).filter((c) => c.type === 4).map((c) => [c.id, c.name]));
  return (list || []).filter((c) => c.type === 0 || c.type === 5)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((c) => ({ id: c.id, name: c.name, category: cats.get(c.parent_id) || "" }));
}

async function list() {
  const s = await getDiscordSettings();
  const { data, error } = await supabaseAdmin.from("giveaways").select("*").order("created_at", { ascending: false }).limit(30);
  if (error) throw error;
  const rows = await Promise.all((data || []).map(async (g) => {
    const entries = g.status === "open" ? await countEntries(g.id).catch(() => g.entries || 0) : g.entries || 0;
    let winnerNames = [];
    if (g.winner_ids?.length) {
      const { data: w } = await supabaseAdmin.from("giveaway_entries").select("discord_user_id, name").eq("giveaway_id", g.id).in("discord_user_id", g.winner_ids);
      const m = new Map((w || []).map((r) => [r.discord_user_id, r.name]));
      winnerNames = g.winner_ids.map((id) => m.get(id) || id);
    }
    return { ...g, entries, winnerNames, url: messageUrl(g, s.guildId) };
  }));
  return { giveaways: rows, discord: { configured: discordConfigured(), guildId: s.guildId || null }, channels: await channels(s.guildId) };
}

export default route({
  async GET(req, res) {
    if (!(await requireAdmin(req, res))) return;
    // 直播開獎畫面：這場的參加名單（Discord 顯示名稱），畫面上跑名字用
    if (req.query?.entries) {
      const id = toInt(req.query.entries);
      const { data: g } = await supabaseAdmin.from("giveaways").select("*").eq("id", id).maybeSingle();
      if (!g) return res.status(404).json({ error: "找不到這場抽獎" });
      const { data: rows, error } = await supabaseAdmin.from("giveaway_entries").select("discord_user_id, name").eq("giveaway_id", id).limit(5000);
      if (error) throw error;
      const names = (rows || []).map((r) => r.name || "研究員");
      let winnerNames = [];
      if (g.winner_ids?.length) { const m = new Map((rows || []).map((r) => [r.discord_user_id, r.name])); winnerNames = g.winner_ids.map((x) => m.get(x) || "得獎者"); }
      return res.status(200).json({ giveaway: { id: g.id, title: g.title, prize: g.prize, winners: g.winners, status: g.status, endsAt: g.ends_at }, names, winnerNames });
    }
    return res.status(200).json(await list());
  },

  async POST(req, res) {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const b = readBody(req);
    if (b.action) {
      const id = toInt(b.id);
      const { data: g } = await supabaseAdmin.from("giveaways").select("*").eq("id", id).maybeSingle();
      if (!g) return res.status(404).json({ error: "找不到這場抽獎" });
      if (b.action === "draw") {
        const r = await drawGiveaway(id);
        if (!r.ok) return res.status(409).json({ error: r.error });
        return res.status(200).json({ ...(await list()), result: r });
      }
      if (b.action === "reroll") {
        const r = await rerollWinner(id, String(b.userId || ""));
        if (!r.ok) return res.status(409).json({ error: r.error });
        const out = await list();
        const i = out.giveaways.find((x) => x.id === id)?.winnerNames?.[r.place - 1];
        return res.status(200).json({ ...out, result: { ...r, name: i || "" } });
      }
      if (b.action === "cancel") {
        if (g.status !== "open") return res.status(409).json({ error: "只能取消進行中的抽獎" });
        const entries = await countEntries(id).catch(() => g.entries || 0);
        await supabaseAdmin.from("giveaways").update({ status: "cancelled", entries }).eq("id", id);
        await refreshMessage({ ...g, status: "cancelled" }, entries).catch(() => {});
        return res.status(200).json(await list());
      }
      return res.status(400).json({ error: "不認得的操作" });
    }
    const { row, error: bad } = clean(b);
    if (bad) return res.status(400).json({ error: bad });
    const channelId = String(b.channelId || "");
    if (!discordConfigured()) return res.status(409).json({ error: "Discord 機器人還沒設定，沒辦法貼抽獎訊息" });
    if (!isSnowflake(channelId)) return res.status(400).json({ error: "要選一個 Discord 頻道" });
    const { data: g, error } = await supabaseAdmin.from("giveaways")
      .insert({ ...row, status: "open", channel_id: channelId, entries: 0, created_by: ctx.user.email || null }).select("*").single();
    if (error) throw error;
    try {
      const msg = await sendMessage(channelId, giveawayMessage(g, 0));
      await supabaseAdmin.from("giveaways").update({ message_id: msg.id }).eq("id", g.id);
    } catch (e) {
      await supabaseAdmin.from("giveaways").delete().eq("id", g.id);
      return res.status(502).json({ error: `貼到 Discord 失敗：${String(e?.message || e).slice(0, 120)}（機器人要能在那個頻道發訊息）` });
    }
    return res.status(200).json(await list());
  },

  async PATCH(req, res) {
    if (!(await requireAdmin(req, res))) return;
    const b = readBody(req);
    const id = toInt(b.id);
    const { data: g } = await supabaseAdmin.from("giveaways").select("*").eq("id", id).maybeSingle();
    if (!g) return res.status(404).json({ error: "找不到這場抽獎" });
    if (g.status !== "open") return res.status(409).json({ error: "已經開獎或取消的抽獎不能改" });
    const { row, error: bad } = clean(b, { partial: true });
    if (bad) return res.status(400).json({ error: bad });
    const { data: next, error } = await supabaseAdmin.from("giveaways").update(row).eq("id", id).select("*").single();
    if (error) throw error;
    await refreshMessage(next).catch((e) => console.error("giveaway edit failed", e?.message));
    return res.status(200).json(await list());
  },
});

// GET /api/videos          已發布影片清單＋我的觀看進度
// GET /api/videos?id=12    單支影片的播放連結、教材下載連結、上次看到哪
import { tradeShareIds, liveSystemIds, offListIds } from "./lib/trade-share.js";
import { SECTION_LOCKS } from "../public/assets/js/shared/rules.js";
import { supabaseAdmin, requireMember, signGet, toInt, route, todayTW, twDate, courseUnlockDate } from "./lib/index.js";
import { SITE_TIER, courseTierOk, courseSkipSchedule, tierRuleText, unitPartOpen, UNIT_USDT, fmtAmount, paidPartOpen } from "../public/assets/js/shared/rules.js";
import { pointTimesOf } from "./lib/search.js";

// 三級制度：直播紀錄要第二級；系統分享第一級看得到每位主講的第 1 份
const needTier2 = (res) => res.status(403).json({ error: `這個內容要第二級（這一輪 ${tierRuleText(SITE_TIER)}）`, code: "tier" });

export default route({
  async GET(req, res) {
    const ctx = await requireMember(req, res, { minTier: 1 });
    if (!ctx) return;
    const { user, isAdmin } = ctx;
    const tier = ctx.member ? ctx.tier.tier : Infinity;

    if (req.query?.id === undefined) {
      if (ctx.tier?.paid && tier < SITE_TIER) return res.status(403).json({ error: "直播紀錄要訂閱月費會員才能看", code: "paid_sub" });
      return tier < SITE_TIER ? needTier2(res) : list(res, user);
    }

    const id = toInt(req.query.id);
    if (id === null) return res.status(400).json({ error: "影片編號不正確" });
    return detail(res, ctx, id, tier);
  },
});

async function list(res, user) {
  const [{ data: videos, error }, { data: progress }, { data: atts }] = await Promise.all([
    supabaseAdmin
      .from("videos")
      .select("id, title, description, published_at, duration_sec, thumb_key, hosts, chapters, created_at")
      .eq("is_published", true)
      .is("course_host", null) // 系統分享另外列在 /api/course
      .eq("is_public", false) // 公開影片（培訓計畫介紹）不放進直播紀錄列表
      .order("published_at", { ascending: false })
      .order("id", { ascending: false }),
    supabaseAdmin
      .from("watch_progress")
      .select("video_id, position_sec, duration_sec, updated_at")
      .eq("user_id", user.id),
    supabaseAdmin.from("attachments").select("video_id"),
  ]);
  if (error) throw error;
  // v1.37.0：交易分享的影片另外列在 /api/course，不放進直播紀錄
  const share = await offListIds(); // v1.43.9：直播紀錄（交易系統）也另外列
  if (share.size) videos.splice(0, videos.length, ...videos.filter((v) => !share.has(v.id)));

  const prog = new Map((progress || []).map((p) => [p.video_id, p]));
  const attCount = new Map();
  for (const a of atts || []) attCount.set(a.video_id, (attCount.get(a.video_id) || 0) + 1);

  const out = await Promise.all(
    (videos || []).map(async (v) => {
      const p = prog.get(v.id);
      return {
        id: v.id,
        title: v.title,
        description: v.description,
        published_at: v.published_at,
        duration_sec: v.duration_sec ?? p?.duration_sec ?? null,
        thumb_url: v.thumb_key ? await signGet(v.thumb_key, { expiresIn: 12 * 60 * 60 }) : null,
        position_sec: p?.position_sec ?? 0,
        watched_at: p?.updated_at ?? null,
        attachment_count: attCount.get(v.id) || 0,
        hosts: v.hosts || [],
        chapters: v.chapters || [],
      };
    })
  );
  return res.status(200).json({ videos: out });
}

async function detail(res, ctx, id, tier) {
  const { user, isAdmin, member } = ctx;
  const { data: v, error } = await supabaseAdmin
    .from("videos")
    .select("id, title, description, published_at, duration_sec, r2_key, thumb_key, is_published, hosts, chapters, course_host, course_part")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  // 草稿只有管理員看得到（方便發布前先預覽）
  if (!v || (!v.is_published && !isAdmin)) {
    return res.status(404).json({ error: "找不到這支影片" });
  }
  // v1.43.9：交易系統分享、直播紀錄（交易系統）暫時未公開，研究員打不開（管理員可以預覽）
  if (!isAdmin && (SECTION_LOCKS.tradeShare || SECTION_LOCKS.liveSystem)) {
    const [ts, ls] = await Promise.all([tradeShareIds(), liveSystemIds()]);
    if ((SECTION_LOCKS.tradeShare && ts.has(v.id)) || (SECTION_LOCKS.liveSystem && ls.has(v.id))) {
      return res.status(403).json({ error: "暫時未公開", code: "hidden" });
    }
  }
  // 等級不夠：直播紀錄要第二級；系統分享第一級只看得到第 1 份
  // 付費制：直播紀錄要月費；系統分享要買那一集（不用等排程）
  const pd = !isAdmin ? ctx.tier?.paid : null;
  if (pd) {
    if (v.course_host && !paidPartOpen(pd, v.course_part)) return res.status(403).json({ error: `系統分享第 ${v.course_part} 集還沒買，到「方案」購買就能看`, code: "paid_part", part: v.course_part });
    if (!v.course_host && !pd.sub) return res.status(403).json({ error: "直播紀錄要訂閱月費會員才能看", code: "paid_sub" });
  }
  const u = !isAdmin && !pd ? ctx.tier?.unit : null;
  if (u && v.course_host && !unitPartOpen(u, v.course_part)) {
    return res.status(403).json({ error: `這一份系統分享累計交易量 ${fmtAmount("", v.course_part * UNIT_USDT)} USDT 解鎖`, code: "tier" });
  }
  if (!isAdmin && !u && !pd && (v.course_host ? !courseTierOk(tier, v.course_part) : tier < SITE_TIER)) return needTier2(res);
  // 系統分享：從加入那天起每週解鎖，還沒到的不給播放連結
  if (v.course_host && !isAdmin && !u && !pd && !courseSkipSchedule(tier)) { // 第三級不用等排程
    const unlock = courseUnlockDate(twDate(member.created_at), v.course_host, v.course_part);
    if (unlock > todayTW()) return res.status(403).json({ error: `這一份課程 ${unlock} 解鎖`, code: "locked", unlock_on: unlock });
  }

  const [{ data: atts }, { data: p }, { data: hl }] = await Promise.all([
    supabaseAdmin
      .from("attachments")
      .select("id, title, r2_key, size_bytes")
      .eq("video_id", id)
      .order("id"),
    supabaseAdmin
      .from("watch_progress")
      .select("position_sec")
      .eq("user_id", user.id)
      .eq("video_id", id)
      .maybeSingle(),
    // 直播精華（AI 整理的摘要、重點、標的、章節）
    supabaseAdmin.from("video_highlights").select("status, summary, points, point_times, tickers, chapters").eq("video_id", id).maybeSingle(),
  ]);

  // 舊的精華還沒有重點的時間：用逐字稿對一次，存起來（只會做一次）
  if (hl?.summary && hl.points?.length && (hl.point_times || []).length !== hl.points.length) {
    const { data: c } = await supabaseAdmin.from("video_highlights").select("chunks").eq("video_id", id).maybeSingle();
    hl.point_times = pointTimesOf(hl.points, c?.chunks || {}, [], v.duration_sec || 0);
    await supabaseAdmin.from("video_highlights").update({ point_times: hl.point_times }).eq("video_id", id);
  }

  const attachments = await Promise.all(
    (atts || []).map(async (a) => ({
      id: a.id,
      title: a.title,
      size_bytes: a.size_bytes,
      url: await signGet(a.r2_key, { downloadName: fileNameFor(a) }),
    }))
  );

  return res.status(200).json({
    id: v.id,
    title: v.title,
    description: v.description,
    published_at: v.published_at,
    duration_sec: v.duration_sec,
    is_published: v.is_published,
    hosts: v.hosts || [],
    chapters: v.chapters || [],
    course_host: v.course_host || null,
    course_part: v.course_part || null,
    trade_share: (await tradeShareIds()).has(v.id), // v1.37.0：交易分享（返回連到交易分享頁）
    live_system: (await liveSystemIds()).has(v.id), // v1.43.9：直播紀錄（交易系統）
    thumb_url: v.thumb_key ? await signGet(v.thumb_key, { expiresIn: 12 * 60 * 60 }) : null,
    url: await signGet(v.r2_key),
    position_sec: p?.position_sec ?? 0,
    attachments,
    // 重做時（排隊、處理中）先顯示上一次的結果
    highlight: hl?.summary ? { summary: hl.summary, points: hl.points || [], point_times: hl.point_times || [], tickers: hl.tickers || [], chapters: hl.chapters || [] } : null,
  });
}

function fileNameFor(a) {
  const ext = (a.r2_key.match(/\.[a-z0-9]{1,8}$/i) || [""])[0];
  const base = a.title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "教材";
  return base.toLowerCase().endsWith(ext.toLowerCase()) ? base : base + ext;
}

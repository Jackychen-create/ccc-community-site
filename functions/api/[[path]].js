// Cloudflare Pages Functions：所有 /api/* 都進到這裡，再依路徑交給 server/ 裡對應的程式。
// server/ 的程式沿用 (req, res) 的寫法，這裡負責把 Cloudflare 的 Request 轉過去、把結果轉回 Response。
import { setEnv } from "../../server/lib/index.js";
import me from "../../server/me.js";
import progress from "../../server/progress.js";
import register from "../../server/register.js";
import invite from "../../server/invite.js";
import badges from "../../server/badges.js";
import quests from "../../server/quests.js";
import oneonone from "../../server/oneonone.js";
import adminOneonone from "../../server/admin/oneonone.js";
import stats from "../../server/stats.js";
import videos from "../../server/videos.js";
import publicVideo from "../../server/public-video.js";
import event from "../../server/event.js";
import adminGiveaways from "../../server/admin/giveaways.js";
import adminDiscordSeason from "../../server/admin/discord-season.js";
import publicMembership from "../../server/public-membership.js";
import publicMarket from "../../server/public-market.js";
import publicStats from "../../server/public-stats.js";
import discordRebrand from "../../server/discord-rebrand.js";
import notes from "../../server/notes.js";
import course from "../../server/course.js";
import feedback from "../../server/feedback.js";
import report from "../../server/report.js";
import exchangeLink from "../../server/exchange-link.js";
import adminSync from "../../server/admin/sync.js";
import adminMembership from "../../server/admin/membership.js";
import adminDiscord from "../../server/admin/discord.js";
import discordInteractions from "../../server/discord/interactions.js";
import cronSync from "../../server/cron/sync.js";
import cronLives from "../../server/cron/lives.js";
import cronChatlog from "../../server/cron/chatlog.js";
import cronHighlights from "../../server/cron/highlights.js";
import adminHighlights from "../../server/admin/highlights.js";
import share from "../../server/share.js";
import search from "../../server/search.js";
import discordLink from "../../server/discord-link.js";
import discordOauth, { callback as discordOauthCallback } from "../../server/discord-oauth.js";
import join, { login as joinLogin, contact as joinContact } from "../../server/join.js";
import adminReviews from "../../server/admin/reviews.js";
import adminOnboarding from "../../server/admin/onboarding.js";
import adminChatlog from "../../server/admin/chatlog.js";
import adminBots from "../../server/admin/bots.js";
import adminLives from "../../server/admin/lives.js";
import adminFeedback from "../../server/admin/feedback.js";
import adminErrors from "../../server/admin/errors.js";
import adminFollowup from "../../server/admin/followup.js";
import adminStats from "../../server/admin/stats.js";
import adminNotify from "../../server/admin/notify.js";
import adminVolumes from "../../server/admin/volumes.js";
import adminAttachments from "../../server/admin/attachments.js";
import adminInvites from "../../server/admin/invites.js";
import adminMembers from "../../server/admin/members.js";
import adminUploadUrl from "../../server/admin/upload-url.js";
import adminUploadMultipart from "../../server/admin/upload-multipart.js";
import adminVideos from "../../server/admin/videos.js";
import courses from "../../server/courses.js";
import adminCourses from "../../server/admin/courses.js";
import pay from "../../server/pay.js";
import { notify as payNotify, period as payPeriod } from "../../server/pay-notify.js";
import adminPay from "../../server/admin/pay.js";
import cronPay from "../../server/cron/pay.js";

const ROUTES = {
  "me": me,
  "progress": progress,
  "register": register,
  "invite": invite,
  "badges": badges,
  "quests": quests,
  "oneonone": oneonone,
  "admin/oneonone": adminOneonone,
  "stats": stats,
  "videos": videos,
  "public-video": publicVideo,
  "event": event,
  "admin/giveaways": adminGiveaways,
  "admin/discord-season": adminDiscordSeason,
  "public-membership": publicMembership,
  "public-market": publicMarket,
  "public-stats": publicStats,
  "discord-rebrand": discordRebrand,
  "notes": notes,
  "course": course,
  "feedback": feedback,
  "report": report,
  "exchange-link": exchangeLink,
  "admin/sync": adminSync,
  "admin/membership": adminMembership,
  "cron/sync": cronSync,
  "cron/lives": cronLives,
  "cron/chatlog": cronChatlog,
  "cron/highlights": cronHighlights,
  "admin/highlights": adminHighlights,
  "share": share,
  "search": search,
  "discord-link": discordLink,
  "discord-oauth": discordOauth,
  "discord-oauth/callback": discordOauthCallback,
  "join": join,
  "join/login": joinLogin,
  "join/contact": joinContact,
  "admin/reviews": adminReviews,
  "admin/onboarding": adminOnboarding,
  "admin/chatlog": adminChatlog,
  "admin/bots": adminBots,
  "admin/lives": adminLives,
  "discord/interactions": discordInteractions,
  "admin/discord": adminDiscord,
  "cron/bingx": cronSync, // 舊網址，保留給還沒更新的排程
  "admin/feedback": adminFeedback,
  "admin/errors": adminErrors,
  "admin/followup": adminFollowup,
  "admin/stats": adminStats,
  "admin/notify": adminNotify,
  "admin/volumes": adminVolumes,
  "admin/attachments": adminAttachments,
  "admin/invites": adminInvites,
  "admin/members": adminMembers,
  "admin/upload-url": adminUploadUrl,
  "admin/upload-multipart": adminUploadMultipart,
  "admin/videos": adminVideos,
  "courses": courses,
  "admin/courses": adminCourses,
  "pay": pay,
  "pay/notify": payNotify,
  "pay/period": payPeriod,
  "admin/pay": adminPay,
  "cron/pay": cronPay,
};

const MAX_BODY = 64 * 1024; // API 只收小小的 JSON，檔案一律直傳 R2
// 例外：直播精華的聲音（GitHub Actions 一段一段送，每段 10 分鐘的 mp3）
const RAW_ROUTES = { "cron/highlights": 8 * 1024 * 1024 };
// 綠界的通知是表單（application/x-www-form-urlencoded），不是 JSON
const FORM_ROUTES = new Set(["pay/notify", "pay/period"]);

// 讀到上限就停：超過回 null
async function readLimited(stream, max) {
  if (!stream) return new ArrayBuffer(0);
  const reader = stream.getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { await reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out.buffer;
}

function json(status, data, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

// 模擬 Node 的 res：status().json()、status().end()、setHeader()
function makeRes() {
  const r = { statusCode: 200, headers: {}, body: null, headersSent: false };
  r.status = (c) => {
    r.statusCode = c;
    return r;
  };
  r.setHeader = (k, v) => {
    r.headers[k] = String(v);
    return r;
  };
  r.json = (data) => {
    r.headers["Content-Type"] = "application/json; charset=utf-8";
    r.body = JSON.stringify(data);
    r.headersSent = true;
    return r;
  };
  // 純文字（綠界要的 1|OK）
  r.send = (text) => {
    r.headers["Content-Type"] ??= "text/plain; charset=utf-8";
    r.body = String(text);
    r.headersSent = true;
    return r;
  };
  r.end = () => {
    r.headersSent = true;
    return r;
  };
  return r;
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const path = (Array.isArray(params.path) ? params.path : [params.path]).filter(Boolean).join("/");
  const handler = ROUTES[path];
  if (!handler) return json(404, { error: "找不到這個 API" });

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error("缺少環境變數 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY");
    return json(500, { error: "網站設定還沒完成，請聯絡管理員" });
  }
  setEnv(env);

  const url = new URL(request.url);
  let body = {};
  let rawText = "";
  let rawBytes = null;
  if (request.method === "PUT" && RAW_ROUTES[path]) {
    // 沒帶驗證的不讀內容；一定要有 content-length；邊讀邊算，超過上限就停（不會整包讀進記憶體）
    if (!request.headers.get("authorization") && !request.headers.get("x-cron-secret")) return json(401, { error: "unauthorized" });
    const len = Number(request.headers.get("content-length"));
    if (!Number.isFinite(len) || len <= 0) return json(411, { error: "要有 content-length" });
    if (len > RAW_ROUTES[path]) return json(413, { error: "資料太大" });
    rawBytes = await readLimited(request.body, RAW_ROUTES[path]);
    if (!rawBytes) return json(413, { error: "資料太大" });
  } else if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "DELETE") {
    const text = await request.text();
    rawText = text;
    if (text.length > MAX_BODY) return json(413, { error: "資料太大" });
    if (text && FORM_ROUTES.has(path)) {
      body = Object.fromEntries(new URLSearchParams(text));
    } else if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        return json(400, { error: "資料格式不正確" });
      }
    }
  }

  const headers = {};
  request.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
  const req = {
    method: request.method,
    headers,
    query: Object.fromEntries(url.searchParams),
    body,
    rawBody: rawText, // Discord 驗簽要用原始內容
    rawBytes, // 直播精華的聲音
    route: path, // 例如 admin/videos；管理員權限用
    waitUntil: (p) => context.waitUntil(p), // 先回應、背景繼續做（Discord 3 秒內要回）
  };
  const res = makeRes();
  await handler(req, res);
  const status = res.statusCode;
  const nobody = status === 204 || status === 304;
  return new Response(nobody ? null : res.body ?? "", { status, headers: res.headers });
}

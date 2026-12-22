// 一鍵連結 Discord（v1.35.0）：研究員在網站按「用 Discord 連結」→ Discord 授權頁按同意 → 回到網站
// 回來的時候：記下 Discord 帳號（member_discord）＋不在伺服器的話直接把他加進去、在的話補「實驗室研究員」身分組
// 要設定：Cloudflare 的 DISCORD_CLIENT_SECRET（Discord Developer Portal → OAuth2 → Client Secret），
//         Discord Developer Portal → OAuth2 → Redirects 加上 https://ccc-community-site.pages.dev/api/discord-oauth/callback
// state 不存資料庫：用 Client Secret 簽「研究員 ID.到期時間」，10 分鐘內有效
import { env, supabaseAdmin } from "./env.js";
import { getDiscordSettings, discordApi, addRole, isSnowflake } from "./discord.js";
import { linkedUserOfDiscord } from "./discord-link.js";
import { roleWanted } from "./pay.js";

export const OAUTH_TTL_MS = 10 * 60e3;
// Discord 開發者後台登記的 OAuth 轉回網址還是舊網域；/api/ 不會被轉到新網域（functions/_middleware.js），所以照用
// 之後在 Discord Developer Portal 加上 https://ccc.onplanxtrade.com/api/discord-oauth/callback，再設環境變數 DISCORD_OAUTH_REDIRECT 就能換
const SITE = "https://ccc-community-site.pages.dev";
export const redirectUri = () => (env.DISCORD_OAUTH_REDIRECT || `${SITE}/api/discord-oauth/callback`);
export const oauthConfigured = () => !!(env.DISCORD_APP_ID && env.DISCORD_CLIENT_SECRET && env.DISCORD_BOT_TOKEN);

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function hmac(text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.DISCORD_CLIENT_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
}
export async function makeState(userId, now = Date.now()) {
  const body = `${userId}.${now + OAUTH_TTL_MS}`;
  return `${body}.${await hmac(body)}`;
}
export async function readState(state, now = Date.now()) {
  const m = String(state || "").match(/^([0-9a-f-]{36})\.(\d{13})\.([A-Za-z0-9_-]{20,})$/);
  if (!m) return null;
  if (Number(m[2]) < now) return null;
  const want = await hmac(`${m[1]}.${m[2]}`);
  return want === m[3] ? m[1] : null;
}
export async function authorizeUrl(userId) {
  return discordAuthorizeUrl("identify guilds.join", await makeState(userId));
}
// v1.36.0：「加入培訓計畫」「用 Discord 登入」也走同一個回網站的網址，靠 state 開頭分辨
//   j.交易所.UID.到期.簽章 ＝ 剛在網站確認好 UID、要用 Discord 開通的新研究員
//   l.到期.簽章           ＝ 用 Discord 登入
// 這兩種多要 email（研究員名單、寄直播通知）
export const discordAuthorizeUrl = (scope, state) =>
  `https://discord.com/oauth2/authorize?${new URLSearchParams({ client_id: env.DISCORD_APP_ID, response_type: "code", redirect_uri: redirectUri(), scope, state, prompt: "none" })}`;
export async function makeJoinState(exchange, uid, now = Date.now()) {
  const body = `j.${exchange}.${uid}.${now + OAUTH_TTL_MS}`;
  return `${body}.${await hmac(body)}`;
}
export async function makeLoginState(now = Date.now()) {
  const body = `l.${now + OAUTH_TTL_MS}`;
  return `${body}.${await hmac(body)}`;
}
// 回傳 { kind: "link", userId } / { kind: "join", exchange, uid } / { kind: "login" }；不對、過期回 null
export async function readAnyState(state, now = Date.now()) {
  const s = String(state || "");
  const j = s.match(/^(j\.([A-Za-z]{2,10})\.(\d{5,20})\.(\d{13}))\.([A-Za-z0-9_-]{20,})$/);
  if (j) return Number(j[4]) >= now && (await hmac(j[1])) === j[5] ? { kind: "join", exchange: j[2], uid: j[3] } : null;
  const l = s.match(/^(l\.(\d{13}))\.([A-Za-z0-9_-]{20,})$/);
  if (l) return Number(l[2]) >= now && (await hmac(l[1])) === l[3] ? { kind: "login" } : null;
  const userId = await readState(s, now);
  return userId ? { kind: "link", userId } : null;
}

// 拿 code 換 token、讀 Discord 帳號（含 email，有給 email 權限的話）
export async function discordUserFromCode(code) {
  const base = env.DISCORD_API_BASE || "https://discord.com/api/v10";
  const tr = await fetch(`${base}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.DISCORD_APP_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: "authorization_code", code, redirect_uri: redirectUri() }),
    signal: AbortSignal.timeout(10000),
  });
  const tok = await tr.json().catch(() => null);
  if (!tr.ok || !tok?.access_token) return { error: "Discord 授權沒有完成，請再試一次" };
  const ur = await fetch(`${base}/users/@me`, { headers: { Authorization: `Bearer ${tok.access_token}` }, signal: AbortSignal.timeout(10000) });
  const du = await ur.json().catch(() => null);
  if (!ur.ok || !isSnowflake(du?.id || "")) return { error: "拿不到你的 Discord 帳號，請再試一次" };
  return { token: tok.access_token, user: du, name: String(du.global_name || du.username || "").slice(0, 80) || null, email: du.verified && du.email ? String(du.email).toLowerCase() : null };
}

// 加進伺服器（不在的話）＋給「實驗室研究員」身分組（付費制看有沒有月費；照舊的研究員一律給）
export async function joinGuild(userId, discordId, accessToken) {
  const { data: m } = await supabaseAdmin.from("members").select("banned").eq("user_id", userId).maybeSingle();
  const want = await roleWanted(userId).catch(() => null);
  const giveRole = !m?.banned && (want === true || want === null);
  const s = await getDiscordSettings();
  let joined = "skip";
  if (s.guildId) {
    const roles = giveRole && isSnowflake(s.roleId || "") ? [s.roleId] : [];
    try {
      // 不在伺服器：直接加進去（同時帶身分組，回 201）；已經在：回 204，身分組要另外補
      const r = await discordApi("PUT", `/guilds/${s.guildId}/members/${discordId}`, { access_token: accessToken, roles });
      joined = r ? "joined" : "already";
      if (!r && roles.length) await addRole(s.guildId, discordId, roles[0]);
    } catch (e) {
      console.error("discord oauth join failed", e?.status, e?.message);
      joined = "error";
    }
  }
  // 研究員頻道：Discord 設定裡有 labChannelId 就直接開到那個頻道
  const channel = s.guildId ? `https://discord.com/channels/${s.guildId}${isSnowflake(s.labChannelId || "") ? `/${s.labChannelId}` : ""}` : "https://discord.com/channels/@me";
  return { joined, role: giveRole, channel };
}

// 回來之後（連結現有的網站帳號）：換 token → 拿 Discord 帳號 → 記下來 → 加進伺服器／補身分組
export async function finishOAuth(userId, code) {
  const d = await discordUserFromCode(code);
  if (d.error) return { ok: false, error: d.error };
  const other = await linkedUserOfDiscord(d.user.id);
  if (other && other !== userId) return { ok: false, error: "這個 Discord 帳號已經連在別的研究員帳號上了，有問題請開客服單" };
  const { error } = await supabaseAdmin.from("member_discord").upsert({ user_id: userId, discord_user_id: d.user.id, discord_name: d.name, linked_at: new Date().toISOString() });
  if (error) throw error;
  const j = await joinGuild(userId, d.user.id, d.token);
  return { ok: true, name: d.name, joined: j.joined, role: j.role };
}

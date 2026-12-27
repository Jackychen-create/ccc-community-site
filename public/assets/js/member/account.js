// 三級制度：等級提醒橫幅、右欄「我的等級」（這一輪交易量）、升級恭喜（規則在 shared/rules.js 的 TIERS）
import { $, el, icons, fmtRel, api, sb, modal, confirmDialog, setBusy, toast, cfg } from "../core/index.js";
import { state } from "./state.js";
import { emblem, levelUp } from "./levelup.js";
import { DAY, md } from "./format.js";
import { UNIT_USDT, ONE_ON_ONE_USDT, COURSE_PARTS, AUTO_EXCHANGES, TIERS, MAX_TIER, SITE_TIER, tierName, tierInfo, tierRuleText, goalFor, fmtAmount, gapTo, progressTo, isLots, addDays, TRADFI_NOTE, cleanExId, exIdOk, exIdError, VOLUME_TIERS_ON, gateGap, gateRuleText } from "../shared/rules.js";

const twToday = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
const withUnit = (ex, n) => `${fmtAmount(ex, n)}${isLots(ex) ? "" : " USDT"}`;
// 右欄進度條要比哪一級：這一輪還沒保住現在的等級 → 比現在的等級；保住了 → 比下一級
export const targetTier = (v) => (v.cycleTier < v.tier ? v.tier : Math.min(MAX_TIER, v.cycleTier + 1));

// 上方提醒：沒有等級；或這一輪還沒保住現在的等級、7 天內就會降級
export function renderAccessBanner() {
  const v = state.me?.volume;
  const box = $("#accessBanner");
  if (v?.gate && !state.me.free) return gateBanner(box, v); // v1.43.0：登入門檻
  if (!VOLUME_TIERS_ON && !v?.paid) return (box.hidden = true); // v1.37.0：沒有交易量門檻，不用提醒
  if (!v || state.me.free || v.unit || v.paid) return (box.hidden = true); // 單位制只會往上、付費制看「我的方案」，不用提醒
  if (v.tier === 0) {
    box.hidden = false;
    return box.replaceChildren(el("span", { html: icons.clock }),
      el("span", { text: "你目前沒有等級。" }),
      el("span", { class: "muted", text: `這一輪（${md(v.periodStart)}～${md(v.periodEnd)}）${tierRuleText(1)}，就能恢復研究員身分和會員直播；${tierRuleText(SITE_TIER)} 解鎖網站。` }));
  }
  const days = v.tierUntil ? Math.round((Date.parse(v.tierUntil) - Date.parse(twToday())) / DAY) : Infinity;
  if (v.cycleTier >= v.tier || days > 7) return (box.hidden = true);
  box.hidden = false;
  box.replaceChildren(el("span", { html: icons.clock }),
    el("span", { text: days <= 0 ? `你的${tierName(v.tier)}今天（${md(v.tierUntil)}）到期。` : `你的${tierName(v.tier)}到 ${md(v.tierUntil)}，還有 ${days} 天。` }),
    el("span", { class: "muted", text: `這一輪${gapTo(v.amounts || {}, v.tier, v.exchanges)}就能保住；沒達到的話，${md(addDays(v.tierUntil, 1))} 起是${tierName(v.cycleTier)}。` }));
}

// 登入門檻（v1.43.0）：這一輪還沒達到、7 天內網站就會鎖起來 → 上方提醒（已經鎖起來的看首頁的說明）
function gateBanner(box, v) {
  const g = v.gate;
  if (!g.open || g.reached || !v.tierUntil) return (box.hidden = true);
  const days = Math.round((Date.parse(v.tierUntil) - Date.parse(twToday())) / DAY);
  if (days > 7) return (box.hidden = true);
  box.hidden = false;
  box.replaceChildren(el("span", { html: icons.clock }),
    el("span", { text: days <= 0 ? `研究員網站今天（${md(v.tierUntil)}）是最後一天。` : `研究員網站可以用到 ${md(v.tierUntil)}，還有 ${days} 天。` }),
    el("span", { class: "muted", text: `這一輪（${md(v.periodEnd)} 前）還差 ${fmtAmount("", gateGap(v.amounts || {}, g.usdt))} USDT，達到就能用到 ${md(v.nextEnd)}。` }));
}

// 右欄最上面：登入門檻（v1.43.0；v1.43.4 移到右欄最上面、加圖示，講清楚沒達到會被移出）——這一輪的交易量、還差多少、交易所 UID
function gatePanel(v) {
  const g = v.gate;
  const gap = gateGap(v.amounts || {}, g.usdt);
  const best = Math.max(0, ...v.exchanges.filter((ex) => !isLots(ex)).map((ex) => Number(v.amounts?.[ex] || 0)));
  const goal = fmtAmount("", g.usdt);
  // 狀態：已達標／還沒達標（會被移出）／已經被移出
  const warn = g.reached
    ? el("div", { class: "gate-msg ok" }, el("span", { html: icons.check }),
        el("span", null, el("b", { text: "這一輪已達標" }), el("span", { text: `研究員網站可以用到 ${md(v.nextEnd)}。` })))
    : g.open
    ? el("div", { class: "gate-msg warn" }, el("span", { html: icons.alert }),
        el("span", null, el("b", { text: `${md(v.periodEnd)} 前還差 ${fmtAmount("", gap)} USDT` }),
          el("span", { text: `沒達到 ${goal} USDT，${md(addDays(v.tierUntil || v.periodEnd, 1))} 起會被移出研究員網站，直播紀錄、交易分享都看不到。達到就自動恢復。` })))
    : el("div", { class: "gate-msg lock" }, el("span", { html: icons.lock }),
        el("span", null, el("b", { text: "已被移出研究員網站" }), el("span", { text: `這一輪還差 ${fmtAmount("", gap)} USDT，達到 ${goal} USDT 就自動恢復。` })));
  return [
    el("div", { class: "panel-head", style: { padding: "14px 18px" } },
      el("div", { class: "gate-title" }, el("span", { class: "gate-ico", html: icons.coins }),
        el("div", null, el("h2", { text: "我的交易量" }), el("div", { class: "small muted num vol-range", text: `這一輪 ${md(v.periodStart)}～${md(v.periodEnd)}` }))),
      el("span", { class: "pill" + (g.open ? " good" : "") }, el("span", { class: "dot" }), g.open ? "可以使用" : "已鎖起來")),
    el("div", { class: "gate-big" + (g.reached ? " ok" : "") },
      el("b", { class: "num", text: fmtAmount("", best) }), el("span", { class: "num", text: `／ ${goal} USDT` })),
    el("div", { class: "track gate-track" + (g.reached ? " ok" : "") }, el("i", { style: { width: Math.min(100, (best / g.usdt) * 100) + "%" } })),
    warn,
    el("div", { class: "vol-rows" },
      ...v.exchanges.map((ex) => {
        const n = Number(v.amounts?.[ex] || 0);
        return el("div", { class: "vol-row" + (n >= g.usdt ? " ok" : "") },
          el("span", { class: "vol-ex", text: ex }),
          el("span", { class: "num vol-n", text: `${fmtAmount(ex, n)}／${fmtAmount(ex, g.usdt)}` }),
          el("span", { class: "track" }, el("i", { style: { width: Math.min(100, (n / g.usdt) * 100) + "%" } })));
      })),
    linkRows(),
    el("p", { class: "small muted vol-note", text: `從加入那天起算，每一輪一個月；這一輪${gateRuleText(g.usdt, v.exchanges)}，下一輪就能繼續用。` + (v.updatedAt ? `上次更新：${fmtRel(v.updatedAt)}。` : "交易量每天自動更新。") + (v.exchanges.includes("Bybit") ? TRADFI_NOTE : "") }),
  ];
}

// 管理員看的「我的交易量」：有自己的交易量就用自己的；沒有就用範例數字，讓管理員看得到研究員那邊長怎樣
function adminGatePreview(v) {
  const today = twToday();
  const start = v?.periodStart || today.slice(0, 8) + "01";
  const end = v?.periodEnd || addDays(start, 30);
  const sample = !v?.amounts;
  const pv = {
    ...(v || {}),
    periodStart: start, periodEnd: end, nextEnd: v?.nextEnd || addDays(end, 30), tierUntil: end,
    exchanges: v?.exchanges?.length ? v.exchanges : ["OKX", "Bybit", "BingX"],
    amounts: v?.amounts || { OKX: 0, Bybit: 3200, BingX: 0 },
    gate: { usdt: v?.gate?.usdt || 10000, from: v?.gate?.from || null, open: true, reached: false },
  };
  pv.gate.reached = pv.exchanges.some((ex) => !isLots(ex) && Number(pv.amounts[ex] || 0) >= pv.gate.usdt);
  const parts = gatePanel(pv);
  parts.splice(1, 0, el("p", { class: "gate-admin" }, el("span", { html: icons.shield }),
    el("span", { text: `管理員預覽：研究員看到的就是這一塊。你是管理員，不受交易量門檻限制，沒達標也不會被移出。${sample ? "下面是範例數字。" : ""}` })));
  return parts.filter(Boolean);
}

// 右欄：我的等級＋這一輪的交易量（每人從加入那天起算，一輪一個月；OKX、Bybit、BingX 綁定 UID 後每天自動更新）
export function renderVolPanel() {
  const box = $("#volPanel");
  const v = state.me?.volume;
  // v1.43.5 管理員：也顯示「我的交易量」，標成預覽（管理員不受門檻限制，不會被移出）
  if (state.me?.isAdmin) { box.hidden = false; return box.replaceChildren(...adminGatePreview(v)); }
  if (!v) return (box.hidden = true);
  if (v.gate && !state.me.free) { box.hidden = false; return box.replaceChildren(...gatePanel(v).filter(Boolean)); } // v1.43.0：登入門檻
  if (!VOLUME_TIERS_ON && !v.paid) return (box.hidden = true); // v1.37.0：沒有等級、交易量，右欄不放「我的等級」
  box.hidden = false;
  // 贈送名額：一直是第二級；交易所 UID 想填再填
  if (state.me.free) {
    return box.replaceChildren(...[
      el("div", { class: "panel-head", style: { padding: "14px 18px" } },
        el("div", null, el("h2", { text: "我的資格" })),
        el("span", { class: "pill good" }, el("span", { class: "dot" }), "贈送名額")),
      el("p", { class: "small muted vol-note", text: "你是贈送名額，不用綁交易所、不分等級，網站內容都看得到，不限期。" }),
      state.me.links?.some((l) => l.uid) ? linkRows() : null,
    ].filter(Boolean));
  }
  if (v.paid) return box.replaceChildren(...paidPanel(v.paid));
  if (v.unit) return box.replaceChildren(...unitPanel(v));
  const target = targetTier(v);
  const keep = v.cycleTier < v.tier; // 這一輪還沒保住現在的等級
  const status = v.tier === 0
    ? `你目前沒有等級。這一輪${tierRuleText(1)}，就是第一級。`
    : `你現在是${tierName(v.tier)}，${v.tierUntil ? `至少到 ${md(v.tierUntil)}` : "不限期"}。` + (keep
      ? `這一輪還沒保住：${gapTo(v.amounts || {}, v.tier, v.exchanges)}（${md(v.periodEnd)} 前）。`
      : v.cycleTier >= MAX_TIER ? "已經是最高級。" : `再升一級：${tierName(target)}${gapTo(v.amounts || {}, target, v.exchanges)}（${tierInfo(target).perks[0]}）。`);
  box.replaceChildren(...[
    el("div", { class: "panel-head", style: { padding: "14px 18px" } },
      el("div", null, el("h2", { text: "我的等級" }), el("div", { class: "small muted num vol-range", text: `這一輪 ${md(v.periodStart)}～${md(v.periodEnd)}` })),
      el("span", { class: "tier-head-em" }, emblem(v.tier, 24, false), el("span", { class: "pill" + (v.tier >= SITE_TIER ? " good" : "") }, tierName(v.tier)))),
    tierLadder(v),
    el("p", { class: "small tier-status", text: status }),
    // 還沒填數字就不放空的進度條
    !v.amounts ? null : el("div", { class: "vol-rows" },
      ...v.exchanges.map((ex) => {
        const n = Number(v.amounts?.[ex] || 0);
        const goal = goalFor(ex, target);
        return el("div", { class: "vol-row" + (n >= goal ? " ok" : "") },
          el("span", { class: "vol-ex", text: ex }),
          el("span", { class: "num vol-n", text: `${fmtAmount(ex, n)}／${fmtAmount(ex, goal)}` }),
          el("span", { class: "track" }, el("i", { style: { width: Math.min(100, (n / goal) * 100) + "%" } })));
      })),
    linkRows(),
    el("p", { class: "small muted vol-note", text: "從加入那天起算，每一輪一個月；這一輪達到第幾級，下一輪就是第幾級（任一間交易所達到就算）。" + (v.updatedAt ? `上次更新：${fmtRel(v.updatedAt)}。` : `${v.exchanges.filter((ex) => !AUTO_EXCHANGES.includes(ex)).join("、")} 由管理員更新。`) + (v.exchanges.includes("Bybit") ? TRADFI_NOTE : "") }),
  ].filter(Boolean));
}

// ── 付費制（v1.28.0）：月費到哪天、買了哪幾集 ──
function paidPanel(p) {
  return [
    el("div", { class: "panel-head", style: { padding: "14px 18px" } },
      el("div", null, el("h2", { text: "我的方案" }), el("div", { class: "small muted num vol-range", text: p.sub ? `月費會員到 ${md(p.subUntil || "")}` : "還沒訂閱月費" })),
      el("span", { class: "pill" + (p.sub ? " good" : "") }, p.sub ? "月費會員" : "未訂閱")),
    el("ol", { class: "unit-cells", "aria-label": `系統分享已買 ${p.parts.length}／${COURSE_PARTS} 集` },
      ...Array.from({ length: COURSE_PARTS }, (_, i) => el("li", { class: p.parts.includes(i + 1) ? "on" : "", title: `系統分享第 ${i + 1} 集${p.parts.includes(i + 1) ? "（已買）" : ""}` },
        el("b", { class: "num", text: String(i + 1) }),
        el("span", { text: p.parts.includes(i + 1) ? "已買" : "—" })))),
    el("p", { class: "small tier-status", text: p.sub ? "直播紀錄、會員直播都打開了。" : "訂閱月費就能看直播和直播紀錄；系統分享可以一集一集買。" }),
    el("div", { style: { padding: "0 18px 16px" } }, el("a", { class: "btn block", href: "#/plans", text: p.sub ? "管理方案" : "看方案" })),
  ];
}

// ── 單位制：累計交易量，每 20 萬解鎖一份系統分享、100 萬可以一對一 ──
function unitPanel(v) {
  const u = v.unit;
  const pct = (n, goal) => Math.min(100, (n / goal) * 100) + "%";
  const status = u.units >= COURSE_PARTS
    ? "系統分享全部解鎖了。"
    : `已解鎖 ${u.units}／${COURSE_PARTS} 份，再累計 ${fmtAmount("", u.nextAt - u.cum)} 解鎖第 ${u.units + 1} 份。`;
  return [
    el("div", { class: "panel-head", style: { padding: "14px 18px" } },
      el("div", null, el("h2", { text: "我的累計交易量" }), el("div", { class: "small muted num vol-range", text: "從加入那天起" })),
      el("span", { class: "pill good num", text: `${fmtAmount("", u.cum)} USDT` })),
    el("ol", { class: "unit-cells", "aria-label": `系統分享解鎖 ${u.units}／${COURSE_PARTS}` },
      ...Array.from({ length: COURSE_PARTS }, (_, i) => el("li", { class: u.units > i ? "on" : "", title: `第 ${i + 1} 份：累計 ${fmtAmount("", (i + 1) * UNIT_USDT)}` },
        el("b", { class: "num", text: String(i + 1) }),
        el("span", { class: "num", text: fmtAmount("", (i + 1) * UNIT_USDT) })))),
    el("p", { class: "small tier-status", text: status }),
    el("div", { class: "vol-rows" },
      el("div", { class: "vol-row" + (u.units >= COURSE_PARTS ? " ok" : "") },
        el("span", { class: "vol-ex", text: "下一份" }),
        el("span", { class: "num vol-n", text: u.nextAt ? `${fmtAmount("", u.cum)}／${fmtAmount("", u.nextAt)}` : "全部解鎖" }),
        el("span", { class: "track" }, el("i", { style: { width: u.nextAt ? pct(u.cum - (u.nextAt - UNIT_USDT), UNIT_USDT) : "100%" } }))),
      el("div", { class: "vol-row" + (u.oneOnOne ? " ok" : "") },
        el("span", { class: "vol-ex", text: "一對一" }),
        el("span", { class: "num vol-n", text: u.oneOnOne ? "可以預約" : `${fmtAmount("", u.cum)}／${fmtAmount("", ONE_ON_ONE_USDT)}` }),
        el("span", { class: "track" }, el("i", { style: { width: pct(u.cum, ONE_ON_ONE_USDT) } })))),
    linkRows(),
    el("p", { class: "small muted vol-note", text: `每累計 ${fmtAmount("", UNIT_USDT)} USDT 解鎖一份系統分享，解鎖了就不會再鎖；各交易所加起來算。直播紀錄加入就能看。` + (v.updatedAt ? `上次更新：${fmtRel(v.updatedAt)}。` : "") + (v.exchanges.includes("Bybit") ? TRADFI_NOTE : "") }),
  ].filter(Boolean);
}

// ── 三級的階梯：這一輪達到哪一級就亮到哪一級，下面寫門檻 ──
function tierLadder(v) {
  return el("ol", { class: "ms-strip tiers", "aria-label": `這一輪達到：${tierName(v.cycleTier)}` },
    ...TIERS.map((t) => el("li", { class: "ms-step" + (v.cycleTier >= t.tier ? " on" : "") + (v.cycleTier === t.tier ? " now" : ""), title: t.perks.join("、") },
      emblem(t.tier, 26, false),
      el("span", { class: "ms-label", text: tierName(t.tier) }),
      el("span", { class: "ms-goal num", text: `${fmtAmount("", t.usdt)} USDT` }))));
}

// 這一輪升級了：首頁跳一次遊戲式的升級畫面（Discord 也會私訊一份）
export function celebrateMilestone() {
  const v = state.me?.volume;
  const ms = v?.milestone;
  if (!ms || state.me.isAdmin || !VOLUME_TIERS_ON) return;
  let tries = 0;
  const open = () => {
    if (document.querySelector(".modal-back, .lvl-back")) return ++tries < 120 && setTimeout(open, 1000);
    levelUp({
      level: ms.level, prev: ms.level - 1, amounts: v.amounts || {}, exchanges: v.exchanges, until: v.nextEnd, oneOnOne: ms.level >= MAX_TIER, share: !!ms.share,
      onClose: () => api("/api/me", { method: "PATCH", body: { milestoneSeen: true } }).catch(() => {}),
    });
    v.milestone = null;
  };
  setTimeout(open, 600);
}

// ── Bybit、BingX：綁定 UID 後每天自動更新交易量 ──
const LINK_INFO = {
  OKX: { hint: "UID 在 OKX 的個人中心。填了之後，管理員才對得到你的交易量。", invite: "", lag: "" },
  Bybit: { hint: "UID 在 Bybit 的個人頁面，請填主帳號的 UID。要用 CCC 的 Bybit 邀請連結註冊的帳號才能綁定。", invite: "BYBIT_INVITE_URL", lag: "Bybit 的數字隔天才會更新。" },
  BingX: { hint: "UID 在 BingX 的個人頁面。要用 CCC 的 BingX 邀請連結註冊的帳號才能綁定。", invite: "BINGX_INVITE_URL", lag: "" },
};
const uidLabel = (ex) => LINK_INFO[ex]?.label || "UID";

// 我的交易所 UID：Bybit、BingX、OKX 綁定後每天自動更新
function linkRows() {
  const links = (state.me?.links || []).filter((l) => l.enabled);
  if (!links.length) return null;
  const none = !links.some((l) => l.uid);
  return el("div", { class: "bx-rows" + (none ? " empty" : "") },
    el("div", { class: "bx-title small", text: "我的交易所 UID" }),
    none ? el("p", { class: "bx-nudge small", text: "請填你用 CCC 邀請連結註冊的交易所 UID，管理員才對得到你的交易量。" }) : null,
    ...links.map((l) => el("div", { class: "bx-row" },
      el("span", { class: "bx-ex", text: l.exchange }),
      l.uid
        ? el("span", { class: "bx-text" }, el("b", { class: "num", text: l.uid }), l.auto ? el("span", { class: "muted", text: "・每天自動更新" }) : null)
        : el("span", { class: "bx-text muted", text: l.auto ? "綁定後每天自動更新" : `還沒填${uidLabel(l.exchange)}` }),
      l.uid
        ? el("button", { class: "btn sm ghost", type: "button", text: "解除", "aria-label": `解除 ${l.exchange}`, onclick: () => unbindLink(l.exchange, l.auto) })
        : el("button", { class: "btn sm", type: "button", text: l.auto ? "綁定" : "填寫", "aria-label": `${l.auto ? "綁定" : "填寫"} ${l.exchange}`, onclick: () => bindLink(l.exchange, l.auto) }))));
}

async function refreshMe() {
  try {
    state.me = await api("/api/me");
  } catch {}
  renderAccessBanner();
  renderVolPanel();
}

// 填交易所 UID 的視窗；ex 沒給就讓他先選交易所（登入後提醒補填用）
function bindLink(ex = null, auto = true, { title, intro, uid: prefill = "", required = false, onClose } = {}) {
  const opts = (state.me?.links || []).filter((l) => l.enabled);
  let cur = ex || "";
  const isAuto = () => opts.find((l) => l.exchange === cur)?.auto ?? auto;
  const pick = ex ? null : el("select", { class: "select", "aria-label": "交易所" },
    el("option", { value: "", text: "選擇交易所" }), ...opts.map((l) => el("option", { value: l.exchange, text: l.exchange })));
  const input = el("input", { class: "input num", type: "text", inputmode: "numeric", autocomplete: "off", maxlength: "30", placeholder: "例如 12345678" });
  input.value = prefill;
  const label = el("span", { class: "label" });
  const hint = el("span", { class: "hint" });
  const inviteBox = el("p", { class: "small", style: { marginTop: "12px" }, hidden: true });
  const err = el("div", { class: "form-error", role: "alert", hidden: true });
  const save = el("button", { class: "btn primary", type: "button", text: ex && auto ? "綁定" : "儲存" });
  const refresh = () => {
    const info = LINK_INFO[cur] || { hint: "先選你用 CCC 邀請連結註冊的交易所。", invite: "" };
    label.textContent = cur ? `你的 ${cur} ${uidLabel(cur)}` : "UID";
    hint.textContent = info.hint;
    const invite = cfg[info.invite];
    inviteBox.hidden = !invite;
    inviteBox.replaceChildren(...(invite ? [`還沒有 ${cur} 帳號？`, el("a", { href: invite, target: "_blank", rel: "noopener", text: "用邀請連結註冊" })] : []));
  };
  pick?.addEventListener("change", () => { cur = pick.value; refresh(); });
  const m = modal({
    title: title || (isAuto() ? `綁定 ${cur}` : `填寫 ${cur} ${uidLabel(cur)}`),
    body: el("div", null,
      intro ? el("p", { class: "small", style: { marginTop: "12px" }, text: intro }) : null,
      pick ? el("label", { class: "field" }, el("span", { class: "label", text: "交易所" }), pick) : null,
      el("label", { class: "field" }, label, input, hint),
      inviteBox,
      err),
    // 一定要填（還沒填任何 UID）：不能關掉，只能填或登出
    actions: [required
      ? el("button", { class: "btn", type: "button", text: "登出", onclick: () => { m.close(); sb.auth.signOut(); } })
      : el("button", { class: "btn", type: "button", text: ex ? "取消" : "之後再說", onclick: () => m.close() }), save],
    locked: required,
    onClose,
  });
  refresh();
  const fail = (t) => { err.textContent = t; err.hidden = false; };
  input.addEventListener("keydown", (e) => e.key === "Enter" && save.click());
  save.addEventListener("click", async () => {
    if (!cur) return fail("請先選交易所");
    const uid = cleanExId(cur, input.value);
    if (!exIdOk(cur, uid)) return fail(exIdError(cur));
    const a = isAuto();
    setBusy(save, true, a ? `向 ${cur} 確認中…` : "儲存中…");
    try {
      const r = await api("/api/exchange-link", { method: "POST", body: { exchange: cur, uid } });
      m.close();
      toast(!a ? `已記下你的 ${cur} ${uidLabel(cur)}` : r.synced ? `已綁定，這個月的 ${cur} 交易量已經更新。${LINK_INFO[cur]?.lag || ""}` : "已綁定，交易量稍後自動更新");
      refreshMe();
    } catch (e) {
      setBusy(save, false);
      fail(e.message);
    }
  });
}

// 登入後：一間交易所 UID 都還沒填，就跳出視窗一定要填（不能關，只能填或登出；有別的視窗開著就等它關掉）
// 只填過已經撤掉的交易所（UM）的人（legacyLink）不強制跳出來，右欄「我的交易所 UID」可以自己補填
let uidRequiredOpen = false; // 一定要填的視窗已經開了（或在等），不要重複開
export function promptUidIfMissing() {
  const me = state.me;
  if (!me?.links || me.isAdmin || me.free || me.volume?.paid) return; // 贈送名額、付費制（v1.28.0）不用填
  if (!VOLUME_TIERS_ON && !me.volume?.gate) return; // v1.37.0：交易量不影響什麼，不再追著要 UID（v1.43.0 登入門檻開著就要）
  const missing = !me.links.some((l) => l.uid) && !me.legacyLink;
  if (!missing) return;
  try {
    // uidPrompted：本機測試用它跳過這個視窗
    const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    if (sessionStorage.getItem("uidPrompted") && local) return;
    sessionStorage.setItem("uidPrompted", "1");
  } catch {}
  if (uidRequiredOpen) return;
  uidRequiredOpen = true;
  const open = () => {
    if (document.querySelector(".modal-back, .lvl-back")) return setTimeout(open, 1000); // 一定要填的會一直等
    if ((state.me?.links || []).some((l) => l.uid)) return void (uidRequiredOpen = false);
    bindLink(null, false, { required: true, onClose: () => (uidRequiredOpen = false), title: "填寫你的交易所 UID", intro: "請先填你用 CCC 邀請連結註冊的交易所 UID 才能開始使用，管理員才對得到你的交易量。用好幾間的話，之後可以在「我的等級」再加。" });
  };
  setTimeout(open, 800);
}

async function unbindLink(ex, auto = true) {
  const ok = await confirmDialog({
    title: auto ? `解除綁定 ${ex}` : `刪除 ${ex} ${uidLabel(ex)}`,
    message: auto ? `解除後就不會再自動更新 ${ex} 交易量，已經記下的數字會保留。確定要解除嗎？` : `刪除後管理員就對不到你的 ${ex} 交易量。確定要刪除嗎？`,
    confirmText: auto ? "解除綁定" : "刪除", danger: true,
  });
  if (!ok) return;
  try {
    await api(`/api/exchange-link?exchange=${encodeURIComponent(ex)}`, { method: "DELETE" });
    toast(auto ? "已解除綁定" : "已刪除");
    refreshMe();
  } catch (e) {
    toast(e.message, "err");
  }
}

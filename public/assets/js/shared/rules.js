// 規則：前台、後台、伺服器、測試用的假伺服器都讀這一份，改一次就全部一致。
// 規則改了要一起更新 docs/功能說明.md 和 PRODUCT.md。

// ── 日期（YYYY-MM-DD）──
export function addDays(date, n) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// 從這天起一個月（含當天），例如 10/15 → 11/14；1/31 → 2/27（2 月沒有 31 號就用月底）
export function cycleEnd(date) {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const next = new Date(Date.UTC(y, m, Math.min(d, last)));
  return addDays(next.toISOString().slice(0, 10), -1);
}

// ── 每人的一輪（2026-10-17 起）──
// 從加入那天起算，每一輪剛好一個月：10/16 加入 → 第一輪 10/16～11/15、第二輪 11/16～12/15…
// 這一輪達到第幾級 → 下一輪就是第幾級（三級制度在下面 TIERS）
// 1/31 加入：1/31～2/27、2/28～3/30、3/31～4/29…（沒有 31 號的月份用月底，之後回到 31 號）
export function addMonths(date, n) {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}
// anchor（加入那天）＋某一天 → 那天所在的一輪 { index, start, end }（加入之前的日子算第一輪）
export function periodOf(anchor, date) {
  const [ay, am] = anchor.split("-").map(Number);
  const [y, m] = date.split("-").map(Number);
  let k = Math.max(0, (y - ay) * 12 + (m - am));
  while (k > 0 && addMonths(anchor, k) > date) k--;
  return { index: k, start: addMonths(anchor, k), end: addDays(addMonths(anchor, k + 1), -1) };
}
// 下一輪
export const nextPeriod = (anchor, period) => periodOf(anchor, addDays(period.end, 1));
// 上一輪（第一輪就沒有上一輪，回傳 null）
export const prevPeriod = (anchor, period) => (period.index > 0 ? periodOf(anchor, addDays(period.start, -1)) : null);

// ── 交易量 ──
// 交易所：OKX、Bybit、BingX，網站每天自動抓（研究員綁定 UID 後；OKX 2026-11-10 起）
// UM（Ultima Markets）2026-11-16 起撤掉：不再列入交易所、不能報名、不算交易量（資料庫裡的舊紀錄保留）
export const EXCHANGES = ["OKX", "Bybit", "BingX"];
export const AUTO_EXCHANGES = ["Bybit", "BingX", "OKX"];
// 自動同步，但管理員還是可以手動填：OKX 只給累計交易量，這一輪開始前沒記到累計的人，這一輪的數字由管理員填
export const EDITABLE_AUTO = ["OKX"];
export const LOCKED_AUTO = AUTO_EXCHANGES.filter((ex) => !EDITABLE_AUTO.includes(ex));
// 用「手」算的交易所（目前沒有）
export const LOT_EXCHANGES = [];
export const isLots = (ex) => LOT_EXCHANGES.includes(ex);
// 交易所帳號：都填 UID（一串數字）
export const idLabel = () => "UID";
export const cleanExId = (ex, v) => String(v ?? "").normalize("NFKC").replace(/\s/g, "");
export const exIdOk = (ex, v) => /^\d{5,20}$/.test(v);
export const exIdError = () => "UID 是一串數字，請再確認一次";
// 要另外填開戶姓名的交易所（目前沒有；原本是 UM）
export const NEEDS_NAME = [];
export const needsName = (ex) => NEEDS_NAME.includes(ex);
// 姓名：去掉前後空白、多個空白變一個，英文轉大寫
export const cleanAccountName = (v) => String(v ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toUpperCase();
export const accountNameOk = (v) => /^[^\r\n`<>@]{2,60}$/u.test(v);
export const ACCOUNT_NAME_ERROR = "請填開戶的英文姓名（跟護照一樣，例如 WANG XIAO MING）";
// Bybit 的 TradFi（黃金、股票等）交易量打一折算：100 萬 TradFi ≈ 10 萬加密貨幣（2026-10-17 確定）
export const TRADFI_WEIGHT = 0.1;
export const TRADFI_NOTE = "Bybit 的 TradFi（黃金、股票等）交易量以十分之一計算。";
export const unitOf = (ex) => (isLots(ex) ? "手" : "USDT");

// ── 三級制度（2026-10-18，取代原本的單一門檻 100 萬／10 手）──
// 每人從加入那天起算，一輪一個月（periodOf）。這一輪內任一間交易所達到某一級 → 這一輪剩下的時間和「下一輪」都是那一級
// 下一輪的等級＝這一輪達到的等級（可升可降）；不到第一級 → 下一輪沒有等級
// 新研究員的第一輪先給第二級（FIRST_CYCLE_TIER，2026-10-19 從第一級改）；管理員可以手動給「至少第幾級到哪天」（members.min_tier、min_tier_until）
// 贈送名額不分級：網站內容照第二級開，但不顯示等級、不升降級、不收升級通知
export const TIERS = [
  { tier: 1, usdt: 10000, lots: 0.01, perks: ["Discord 研究員身分組", "會員直播（不提供留檔）", "每一組系統分享的第 1 份"] },
  { tier: 2, usdt: 200000, lots: 2, perks: ["全部交易系統分享影音（之後的更新）", "直播紀錄", "研究員專屬網站"] },
  { tier: 3, usdt: 1500000, lots: 15, perks: ["系統分享全部直接解鎖，不用等排程", "每個月一次一對一交流（CCC、X 二選一）"] },
];
export const MAX_TIER = TIERS.length;
export const SITE_TIER = 2; // 網站內容（直播紀錄、系統分享、教材、筆記）要第二級
// 第一級也看得到系統分享每位主講的第 1 份（每位主講各一部，照原本的解鎖時間），第 2 份以後的更新要第二級（2026-10-18）
export const TIER1_COURSE_PARTS = 1;
export const courseTierOk = (tier, part) => tier >= SITE_TIER || (tier >= 1 && part <= TIER1_COURSE_PARTS);
// 第三級：系統分享全部直接解鎖，不用等每週的排程（2026-10-18）
export const courseSkipSchedule = (tier) => tier >= MAX_TIER;
export const tierName = (t) => (t ? `第${"零一二三"[t]}級` : "沒有等級");
export const tierInfo = (t) => TIERS.find((x) => x.tier === t) || null;
export const goalFor = (ex, tier) => (isLots(ex) ? tierInfo(tier).lots : tierInfo(tier).usdt);
// 這些交易量達到第幾級（任一間交易所達到就算；0 ＝ 不到第一級）
export function tierOf(amounts) {
  let t = 0;
  for (const x of TIERS) if (EXCHANGES.some((ex) => Number(amounts?.[ex] || 0) >= goalFor(ex, x.tier))) t = x.tier;
  return t;
}
// 往某一級的進度：各交易所「交易量 ÷ 那一級的門檻」最高的那間，回傳 { ex, n, goal, ratio }
export function progressTo(amounts, tier, exchanges = EXCHANGES) {
  let best = { ex: exchanges[0], n: 0, goal: goalFor(exchanges[0], tier), ratio: 0 };
  for (const ex of exchanges) {
    const n = Number(amounts?.[ex] || 0);
    const goal = goalFor(ex, tier);
    if (n / goal > best.ratio) best = { ex, n, goal, ratio: n / goal };
  }
  return best;
}
// 顯示用：USDT「120 萬」（不到 1 萬就直接寫數字）
export function fmtAmount(ex, n) {
  n = Number(n) || 0;
  if (isLots(ex)) return `${Math.round(n * 100) / 100} 手`;
  return n >= 1e4 ? `${Math.round((n / 1e4) * 10) / 10} 萬` : n.toLocaleString("en-US");
}
// 到某一級「還差 18 萬」
export function gapTo(amounts, tier, exchanges = EXCHANGES) {
  const b = progressTo(amounts, tier, exchanges);
  return `${isLots(b.ex) ? b.ex + " " : ""}還差 ${fmtAmount(b.ex, Math.max(0, b.goal - b.n))}`;
}
// 「OKX、Bybit、BingX 任一間 20 萬 USDT」
export function tierRuleText(tier, exchanges = EXCHANGES) {
  const usdt = exchanges.filter((ex) => !isLots(ex));
  const lots = exchanges.filter(isLots);
  const t = tierInfo(tier);
  const parts = [];
  if (usdt.length) parts.push(`${usdt.join("、")}${usdt.length > 1 ? " 任一間" : ""} ${fmtAmount("", t.usdt)} USDT`);
  for (const ex of lots) parts.push(`${ex} ${t.lots} 手`);
  return parts.join("，或 ");
}
// 某位研究員今天的等級
//   anchor：加入那天；amountsOf(periodStart) → 那一輪的交易量；override：{ tier, until }（until 空白＝不限）
//   回傳 { tier, until, cycleTier, period }：tier 今天的等級、until 這個等級至少到哪天、cycleTier 這一輪自己達到的等級（＝下一輪的等級）
export const FIRST_CYCLE_TIER = 2; // 第一輪先給第幾級（不管公告前後加入都一樣）
// 2026-11-23（v1.37.0）拿掉交易量門檻：VOLUME_TIERS_ON = false → 加入就是第二級（網站內容全開），不看交易量、不升降級
//   一對一交流（第三級）先拿掉，所以等級一律第二級。伺服器在 server/lib/tier.js 照這個決定（openTier）；
//   下面三級制度、單位制的算法先留著（之後要恢復，把 VOLUME_TIERS_ON 改回 true）
// 測試用：舊的等級測試在載入前設 globalThis.__CCC_TIERS_ON = true（tests/tiers-on.mjs），驗證留著的算法還是對的
export const VOLUME_TIERS_ON = globalThis.__CCC_TIERS_ON === true;
export const openTier = (anchor, today) => ({ tier: SITE_TIER, until: null, cycleTier: SITE_TIER, period: periodOf(anchor, today) });
export function tierStatus({ anchor, today, amountsOf, override = null }) {
  const period = periodOf(anchor, today);
  const prev = prevPeriod(anchor, period);
  const next = nextPeriod(anchor, period);
  const cycleTier = tierOf(amountsOf(period.start));
  const carried = prev ? tierOf(amountsOf(prev.start)) : FIRST_CYCLE_TIER; // 第一輪先給第二級
  const ov = override?.tier && (!override.until || override.until >= today) ? override.tier : 0;
  const tier = Math.max(cycleTier, carried, ov);
  // 至少到哪天：這一輪自己達到的撐到下一輪結束；上一輪帶來的撐到這一輪結束；管理員給的撐到他設的日期
  const ends = [];
  if (cycleTier >= tier && tier) ends.push(next.end);
  if (carried >= tier && tier) ends.push(period.end);
  if (ov >= tier && tier) ends.push(override.until || null);
  const until = ends.includes(null) ? null : ends.sort().pop() || null;
  return { tier, until, cycleTier, period };
}

// ── 單位制（2026-11-11 規劃；後台「交易量」設定開始日期，那天起取代三級制度）──
// 不分一輪一輪：從加入那天起的交易量全部累計（各交易所加起來），只會往上
//   每 20 萬解鎖一份系統分享（第 N 份＝CCC、X 的第 N 份一起開，6 份全開要 120 萬），解鎖了就永久，不用等每週排程
//   直播紀錄、研究員專區：加入就能看（等級一律當第二級）
//   一對一交流：累計 100 萬（等級當第三級）
// 管理員手動給第三級＝系統分享全開、可以一對一；贈送名額＝系統分享全開（不能一對一）
export const UNIT_USDT = 200000;
export const LOT_USDT = 100000;
export const ONE_ON_ONE_USDT = 1000000;
// 2026-11-23（v1.37.0）停用：交易量不再解鎖任何東西（後台設了日期也不會開）
export const isUnitOn = (unitFrom, today) => VOLUME_TIERS_ON && /^\d{4}-\d\d-\d\d$/.test(String(unitFrom || "")) && today >= unitFrom;
// 一筆交易量換算成 USDT（用手算的交易所 × LOT_USDT；目前沒有）
export function usdtEquiv(amounts) {
  let s = 0;
  for (const ex of EXCHANGES) s += (Number(amounts?.[ex]) || 0) * (isLots(ex) ? LOT_USDT : 1);
  return Math.round(s * 100) / 100;
}
// 累計交易量 → 解鎖到第幾份、能不能一對一、下一份要累計到多少
export function unitStatus(cum, { allCourse = false, oneOnOne = false } = {}) {
  cum = Number(cum) || 0;
  const units = allCourse ? COURSE_PARTS : Math.min(COURSE_PARTS, Math.floor(cum / UNIT_USDT));
  return { cum, units, oneOnOne: oneOnOne || cum >= ONE_ON_ONE_USDT, nextAt: units < COURSE_PARTS ? (units + 1) * UNIT_USDT : null };
}
export const unitTier = (u) => (u.oneOnOne ? MAX_TIER : SITE_TIER);
// 系統分享第 part 份開了沒（單位制）
export const unitPartOpen = (u, part) => !!u && u.units >= part;

// ── 付費制（2026-11-16）──
// 後台「付費」設定 paidFrom（日期）：那天起「新加入」的研究員改成付費；之前加入的照原本的規則（三級制度／單位制），不用付錢
//   legacyUntil：舊研究員照舊到哪天（空白＝一直照舊）；過了那天舊研究員也改成付費。贈送名額一直照舊
// 付費的研究員：
//   月費（信用卡定期定額，每月自動扣）→ 直播紀錄、研究員專區、Discord 研究員身分組（會員直播）
//   系統分享單集購買 → 第 N 集＝CCC、X 的第 N 份一起開，一次付清、永久看，不用等每週排程，也不用訂月費
//   沒訂月費也能登入、看自己買的集數、記筆記、提問；直播紀錄要月費
//   扣款失敗：到期後寬限 PAY_GRACE_DAYS 天
//   管理員手動給第二級＝等於有月費；第三級＝系統分享全開＋可以一對一
// 價格存在後台設定（預設下面兩個）
export const PAY_MONTHLY = 66;
export const PAY_PART = 666;
export const PAY_GRACE_DAYS = 3;
const isYmd = (v) => /^\d{4}-\d\d-\d\d$/.test(String(v || ""));
export const isPaidOn = (paidFrom, today) => isYmd(paidFrom) && today >= paidFrom;
// 這位研究員是不是照舊（不用付費）：joined＝加入那天（台灣日期）
export function isLegacyMember({ joined, free = false }, { paidFrom, legacyUntil } = {}, today) {
  if (!isPaidOn(paidFrom, today) || free) return true;
  if (joined >= paidFrom) return false;
  return !isYmd(legacyUntil) || today <= legacyUntil;
}
// 付費研究員的狀態：subUntil 月費付到哪天（含寬限）、parts 買了哪幾集、override 管理員手動給的等級
export function paidStatus({ subUntil = null, parts = [], override = 0, today }) {
  const sub = (!!subUntil && subUntil >= today) || override >= SITE_TIER;
  const all = override >= MAX_TIER;
  const owned = all ? Array.from({ length: COURSE_PARTS }, (_, i) => i + 1) : [...new Set(parts.map(Number))].filter((n) => n >= 1 && n <= COURSE_PARTS).sort((a, b) => a - b);
  return { sub, subUntil: subUntil || null, parts: owned, oneOnOne: all, tier: all ? MAX_TIER : sub ? SITE_TIER : 1 };
}
export const paidPartOpen = (p, part) => !!p && p.parts.includes(Number(part));
// 綠界的訂單編號：英數字 20 字以內
export const PAY_ITEMS = { monthly: "月費（直播、直播紀錄）", part: (n) => `系統分享第 ${n} 集（CCC、X）` };

// ── 登入門檻（2026-12-25，v1.43.0）──
// 後台「交易量」設定 gateFrom（日期）和 gateUsdt（預設 1 萬）：那天起研究員網站要交易量才能用，取代三級制度（只有一個門檻）
// 每人從加入那天起算一輪一個月（periodOf）：這一輪任一間交易所達到 gateUsdt → 這一輪剩下的時間和「下一輪」都能用
//   上一輪有達到 → 這一輪能用；都沒達到 → 鎖起來，首頁只剩「這一輪還差多少」（交易量一達到就自動打開）
// 不用達標也能用：第一輪（剛加入）、贈送名額、管理員手動給等級的人（members.min_tier，到 min_tier_until）
// 開始那天所在的那一輪照舊能用（大家先有一輪的時間累積），下一輪起才看上一輪的交易量
// 能用＝等級當第二級（SITE_TIER，網站內容全開）；鎖起來＝0
export const GATE_USDT = 10000;
export const isGateOn = (gate, today) => !!gate && isYmd(gate.from) && today >= gate.from;
export const gateUsdtOf = (gate) => (Number(gate?.usdt) > 0 ? Number(gate.usdt) : GATE_USDT);
// 任一間交易所達到門檻
export const gateReached = (amounts, usdt) => EXCHANGES.some((ex) => !isLots(ex) && Number(amounts?.[ex] || 0) >= usdt);
// 離門檻最近的那間還差多少（USDT）
export function gateGap(amounts, usdt) {
  const best = Math.max(0, ...EXCHANGES.filter((ex) => !isLots(ex)).map((ex) => Number(amounts?.[ex] || 0)));
  return Math.max(0, usdt - best);
}
export const gateRuleText = (usdt, exchanges = EXCHANGES) => `${exchanges.filter((ex) => !isLots(ex)).join("、")} 任一間 ${fmtAmount("", usdt)} USDT`;
//   回傳 { tier, until, cycleTier, period, gate: { usdt, from, reached, open } }
export function gateStatus({ anchor, today, amountsOf, override = null, gate }) {
  const usdt = gateUsdtOf(gate);
  const period = periodOf(anchor, today);
  const prev = prevPeriod(anchor, period);
  const next = nextPeriod(anchor, period);
  const reached = gateReached(amountsOf(period.start), usdt);
  const carried = !prev || period.start <= gate.from || gateReached(amountsOf(prev.start), usdt);
  const ov = !!override?.tier && (!override.until || override.until >= today);
  const open = reached || carried || ov;
  const ends = [];
  if (reached) ends.push(next.end);
  if (carried) ends.push(period.end);
  if (ov) ends.push(override.until || null);
  const until = !open ? null : ends.includes(null) ? null : ends.sort().pop();
  const tier = open ? SITE_TIER : 0;
  return { tier, until, cycleTier: reached ? SITE_TIER : 0, period, gate: { usdt, from: gate.from, reached, open } };
}

// ── 一對一交流（第三級，2026-10-18）──
// 第三級的研究員每個月（台灣時間的月份）從主講裡選一位（OC 2026-11-09 停止合作後是 CCC、X 二選一）；每位主講一個月最多 5 位
// 選同一位的超過 5 位 → 照這一輪的交易量排（換算成「到第三級門檻的幾倍」），前 5 位確定、其他候補（可以改選別位）
// 管理員按「已約好」的人一定算確定，不會被擠掉
// OC 2026-11-09 停止合作：一對一只剩 CCC、X（他的系統分享影片照舊留在課程裡）
export const ONE_ON_ONE_HOSTS = ["CCC", "X"];
export const ONE_ON_ONE_CAP = 5;
export const oneOnOneScore = (amounts) => progressTo(amounts || {}, MAX_TIER).ratio;
// entries: [{ user_id, host, score, booked, created_at }] → 同一位主講的排好順序，加上 rank（第幾位）、confirmed（確定）
export function rankOneOnOne(entries, host) {
  const list = entries.filter((e) => e.host === host)
    .sort((a, b) => (b.booked === true) - (a.booked === true) || b.score - a.score || String(a.created_at).localeCompare(String(b.created_at)));
  return list.map((e, i) => ({ ...e, rank: i + 1, confirmed: e.booked === true || i < ONE_ON_ONE_CAP }));
}

// ── 連續打卡、每週任務（2026-10-19）──
// 打卡：一天（台灣日期）打開網站一次就算；連續幾天到今天為止（今天還沒開的話，昨天以前連著的也算，不會一過午夜就歸零）
export function streakOf(days, today) {
  const set = new Set(days);
  let d = set.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (set.has(d)) { n++; d = addDays(d, -1); }
  return n;
}
export function bestStreakOf(days) {
  const sorted = [...new Set(days)].sort();
  let best = 0, run = 0, prev = null;
  for (const d of sorted) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}
// 每週從星期一開始（台灣日期）
export function weekOf(date) {
  const dow = new Date(date + "T00:00:00Z").getUTCDay(); // 0＝星期日
  const start = addDays(date, -((dow + 6) % 7));
  return { start, end: addDays(start, 6) };
}
// 本週小目標（選做，不要讓人覺得被要求；2026-10-19 改輕）：三個都完成算完成一週
// v1.37.7：「本週小目標」和頁首的連續打卡（🔥）先收起來（跟等級、徽章一起，舊的測試打開等級時一起打開）
export const QUESTS_ON = VOLUME_TIERS_ON;
export const STREAK_ON = VOLUME_TIERS_ON;
export const QUESTS = [
  { id: "watch", icon: "📺", name: "看完 1 部影片", target: 1 },
  { id: "notes", icon: "✍️", name: "記 1 則筆記", target: 1 },
  { id: "days", icon: "☀️", name: "這週打開網站 3 天", target: 3 },
];

// ── 系統分享 ──
// CCC、X 的系統分享影片各 6 份，共 12 份。每位研究員從加入那天起：
// 每 3 週為一輪，前 2 週依序解鎖 CCC、X 各一份，第 3 週休息（2026-11-10 起，原本三位主講、每 4 週一輪；改了之後每一份只會比原本早解鎖）。
export const COURSE_HOSTS = ["CCC", "X"]; // 解鎖順序
export const COURSE_PARTS = 6;
export const COURSE_CYCLE_WEEKS = COURSE_HOSTS.length + 1;
export const COURSE_TOTAL = COURSE_HOSTS.length * COURSE_PARTS;
export function courseWeek(host, part) {
  return (part - 1) * COURSE_CYCLE_WEEKS + COURSE_HOSTS.indexOf(host); // 從 0 起算：第 0 週＝加入當天
}
export function courseUnlockDate(startDate, host, part) {
  return addDays(startDate, courseWeek(host, part) * 7);
}

// ── 觀看分段：每 30 秒一格（後台「觀看曲線」用）──
export const BUCKET_SEC = 30;

// ── 徽章（2026-10-18）──
// 伺服器整理每位研究員的「事實」（facts），用 earnedBadges 算出拿到哪些徽章；拿到的記在 badges 表，第一次拿到會跳恭喜
// facts：traded 有交易量、bestPct 單輪往第二級的最高進度（%）、qualified 幾輪到第二級以上、maxTier 單輪最高等級、
//        streak 最多連續幾輪第二級以上、hostsDone 看完全部 6 份的主講（陣列）、courseDone 看完幾份課程、
//        liveDone 看完幾場直播紀錄、notes 寫了幾則筆記、questions 提問幾次、questWeeks 完成幾週小目標、bestStreak 最長連續打卡幾天
// 「看完」＝看到片長的 95%（跟後台觀看統計一樣）
export const ALL_BADGES = [
  { id: "first_trade", icon: "🌱", name: "第一筆", desc: "第一次有交易量", test: (f) => f.traded },
  { id: "half", icon: "⛰️", name: "半山腰", desc: "單輪交易量到第二級的一半", test: (f) => f.bestPct >= 50 },
  { id: "qualified", icon: "🏅", name: "第二級", desc: "第一次在一輪內升到第二級", test: (f) => f.qualified >= 1 },
  { id: "tier3", icon: "🏆", name: "第三級", desc: "第一次在一輪內升到第三級", test: (f) => f.maxTier >= 3 },
  { id: "streak3", icon: "🔥", name: "連續三輪", desc: "連續 3 輪第二級以上", test: (f) => f.streak >= 3 },
  { id: "live10", icon: "📺", name: "全勤觀眾", desc: "看完 10 場直播紀錄", test: (f) => f.liveDone >= 10 },
  { id: "host6", icon: "🎓", name: "學完一位", desc: "看完任一位主講的 6 份課程", test: (f) => f.hostsDone.length >= 1 },
  { id: "course18", icon: "🧠", name: "全部修完", desc: "看完全部系統分享", test: (f) => f.courseDone >= COURSE_TOTAL }, // id 沿用（已經拿到的人記錄在資料庫）
  { id: "notes10", icon: "✍️", name: "筆記達人", desc: "寫了 10 則筆記", test: (f) => f.notes >= 10 },
  { id: "question", icon: "🙋", name: "勇於發問", desc: "第一次提問", test: (f) => f.questions >= 1 },
  { id: "quests4", icon: "🗓️", name: "小目標達人", desc: "累積 4 週完成本週小目標", test: (f) => (f.questWeeks || 0) >= 4 },
  { id: "streak7", icon: "⚡", name: "七日連登", desc: "連續 7 天打開網站", test: (f) => (f.bestStreak || 0) >= 7 },
];
// v1.37.0：拿掉交易量門檻、系統分享改成交易分享 → 跟交易量、等級、系統分享有關的徽章先收起來（已經拿到的記錄還在資料庫）
const VOLUME_BADGES = ["first_trade", "half", "qualified", "tier3", "streak3", "host6", "course18"];
export const BADGES = VOLUME_TIERS_ON ? ALL_BADGES : ALL_BADGES.filter((b) => !VOLUME_BADGES.includes(b.id));
export const badgeById = (id) => ALL_BADGES.find((b) => b.id === id) || null;
// v1.37.2：徽章整個收起來（右欄「我的徽章」、拿到新徽章的恭喜都不顯示；已經拿到的記錄還在資料庫）
// 跟等級一起：舊的測試打開等級時徽章也一起打開
export const BADGES_ON = VOLUME_TIERS_ON;
export const earnedBadges = (f) => BADGES.filter((b) => b.test(f)).map((b) => b.id);

// ── 外觀主題（2026-10-18）──
// 前三個大家都能用；後面三個要先拿到對應的徽章（unlock）。管理員全部都能用
export const THEMES = [
  { id: "space", name: "深空", desc: "全黑底、米白數字（預設）", swatch: ["#000000", "#151515", "#E6DAC4"] },
  { id: "board", name: "營業廳", desc: "墨綠灰底、琥珀數字", swatch: ["#0F1412", "#141B18", "#CDA45E"] },
  { id: "night", name: "夜盤", desc: "深藍底、冷藍數字", swatch: ["#0E121A", "#131925", "#7FB2E5"] },
  { id: "paper", name: "晨報", desc: "米白紙色的淺色主題", swatch: ["#F4F1EA", "#FFFDF8", "#875B14"] },
  { id: "vault", name: "金庫", desc: "黑金", unlock: "qualified", swatch: ["#0D0C0A", "#15130F", "#E2B65C"] },
  { id: "aurora", name: "極光", desc: "深紫底、青綠數字", unlock: "streak3", swatch: ["#100F1A", "#161524", "#8FD3C1"] },
  { id: "chalk", name: "黑板", desc: "教室黑板綠、粉筆黃", unlock: "course18", swatch: ["#17241F", "#1C2C26", "#F0D27A"] },
];
export const DEFAULT_THEME = "space";
export const themeById = (id) => THEMES.find((t) => t.id === id) || null;
// 這個人能不能用這個主題：earned = 已經拿到的徽章 id
export const themeUnlocked = (id, earned = [], isAdmin = false) => {
  const t = themeById(id);
  return !!t && (isAdmin || !t.unlock || !VOLUME_TIERS_ON || earned.includes(t.unlock)); // v1.37.0：解鎖用的徽章收起來了，主題全部開放
};

// v1.43.9 研究員網站三個欄位：直播紀錄（非交易系統）／直播紀錄（交易系統）／交易系統分享
// 後兩個先鎖起來：研究員（含管理員在研究員網站）看到「暫時未公開」；改成 false 就開放
export const SECTION_LOCKS = { liveSystem: true, tradeShare: true };
export const SECTION_NAMES = { live: "直播紀錄（非交易系統）", liveSystem: "直播紀錄（交易系統）", tradeShare: "交易系統分享" };

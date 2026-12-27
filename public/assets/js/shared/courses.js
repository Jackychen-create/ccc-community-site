// 課程牆（v1.44.0）：卡片的欄位規則，伺服器、後台、前台、測試都讀這一份
// 存在 settings 的 courses：{ on, items: [...] }。on = false 時只有管理員看得到（一般人照舊看「交易分享」清單）
//   kind：share＝免費，點進「交易分享」清單；paid＝付費，點「解鎖」到付款頁
//   payUrl：Whop 的結帳連結（只收 whop.com）；還沒填的付費課顯示「即將開放」
//   sample：範例卡片，還有範例就不能對外開放（後台改過、存檔後就不算範例）
export const COURSE_MAX = 24;
export const TONES = { free: "米白（免費）", basic: "綠（入門）", pro: "金（進階）", hot: "紅（主打）" };
export const CURRENCIES = { TWD: "NT$", USD: "US$" };

export const DEFAULT_COURSES = {
  on: false,
  items: [
    { id: "share", kind: "share", tone: "free", cover: "交易分享", coverSub: "加入就能看", title: "交易分享", desc: "平常的交易紀錄和想法，研究員免費看。", price: 0, currency: "TWD", payUrl: "", sample: false },
    { id: "s1", kind: "paid", tone: "basic", cover: "停損去哪了", coverSub: "新手入門", title: "停損去哪了", desc: "停損單碰到之後變成什麼、為什麼大家都擠在同一個位置。", price: 990, currency: "TWD", payUrl: "", sample: true },
    { id: "s2", kind: "paid", tone: "hot", cover: "假突破", coverSub: "實戰班", title: "假突破實戰班", desc: "突破之後先看什麼、哪些情況不要追，用走完的盤一段一段拆。", price: 2980, currency: "TWD", payUrl: "", sample: true },
    { id: "s3", kind: "paid", tone: "pro", cover: "掛單與成交", coverSub: "訂單流進階", title: "掛單與成交", desc: "盤上那面牆是真的嗎？從掛單、撤單看到實際成交。", price: 4980, currency: "TWD", payUrl: "", sample: true },
    { id: "s4", kind: "paid", tone: "basic", cover: "盤後檢討", coverSub: "把一天看完", title: "盤後檢討班", desc: "收盤後怎麼整理一天的交易，找出一直重複的錯。", price: 1980, currency: "TWD", payUrl: "", sample: true },
    { id: "s5", kind: "paid", tone: "pro", cover: "全套", coverSub: "四門一次拿", title: "全套課程", desc: "上面四門課一次打包。", price: 8800, currency: "TWD", payUrl: "", sample: true },
  ],
};

// 只收 whop.com 的 https 連結，免得貼錯把人帶到別的地方
export function payUrlOk(u) {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && !x.username && !x.port && (x.hostname === "whop.com" || x.hostname.endsWith(".whop.com"));
  } catch {
    return false;
  }
}
export const priceText = (c) => `${CURRENCIES[c.currency] || CURRENCIES.TWD}${Number(c.price).toLocaleString("en-US")}`;
// 卡片現在的狀態：open＝點進去看、buy＝可以買、soon＝還沒放付款連結
export const courseState = (c) => (c.kind === "share" ? "open" : c.payUrl ? "buy" : "soon");

const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// 後台送來的整份設定 → { value } 或 { error }
export function cleanCourses(b) {
  if (!Array.isArray(b?.items) || b.items.length > COURSE_MAX) return { error: `課程最多 ${COURSE_MAX} 張` };
  const seen = new Set();
  const items = [];
  for (const r of b.items) {
    const id = String(r?.id || "");
    if (!/^[a-z0-9]{1,20}$/.test(id) || seen.has(id)) return { error: "課程編號不對，重新整理後再試" };
    seen.add(id);
    const title = text(r.title, 40);
    if (!title) return { error: "每門課都要有名稱" };
    const kind = r.kind === "share" ? "share" : "paid";
    const price = kind === "share" ? 0 : Math.round(Number(r.price));
    if (kind === "paid" && !(price >= 1 && price <= 1000000)) return { error: `「${title}」的價格要在 1 到 1,000,000 之間` };
    const payUrl = kind === "share" ? "" : String(r.payUrl || "").trim();
    if (payUrl && !payUrlOk(payUrl)) return { error: `「${title}」的付款連結要是 https://whop.com/ 開頭的網址` };
    items.push({
      id, kind, title, price, payUrl,
      tone: Object.hasOwn(TONES, r.tone) ? r.tone : "basic",
      cover: text(r.cover, 12) || title.slice(0, 12), coverSub: text(r.coverSub, 20), desc: text(r.desc, 120),
      currency: Object.hasOwn(CURRENCIES, r.currency) ? r.currency : "TWD", sample: r.sample === true,
    });
  }
  const on = b.on === true;
  if (on && !items.length) return { error: "還沒有課程，不能開放" };
  if (on && items.some((c) => c.sample)) return { error: "還有範例課程，先改成真的或刪掉，才能對外開放" };
  return { value: { on, items } };
}

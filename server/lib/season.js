// 節日判斷（不依賴其他模組，discord.js 也用得到）
// 聖誕：每年 12/1–12/26（台灣時間）；12/27 起排程把 Discord 的聖誕佈置改回去（discord-season.js）
export const XMAS_RED = 0xb8453b, XMAS_GREEN = 0x2f6b4f, BRAND_GOLD = 0xcda45e;
const tw = (ms) => new Date(ms + 8 * 3600e3);
// 自動測試跑在 12 月也不要變聖誕版（tests/run.sh 設 CCC_SEASON=off）
const off = () => typeof process !== "undefined" && process.env?.CCC_SEASON === "off";
export const isXmasSeason = (now = Date.now()) => { if (off()) return false; const d = tw(now); return d.getUTCMonth() === 11 && d.getUTCDate() <= 26; };
export const xmasOver = (now = Date.now()) => { const d = tw(now); return d.getUTCMonth() === 11 && d.getUTCDate() >= 27; };

// 機器人訊息聖誕版：品牌金色的換成聖誕紅、頁尾前面加 🎄（其他顏色有意思，不動）
export function xmasPayload(payload, now = Date.now()) {
  if (!isXmasSeason(now) || !payload || !Array.isArray(payload.embeds) || !payload.embeds.length) return payload;
  return { ...payload, embeds: payload.embeds.map((e) => {
    if (!e || typeof e !== "object") return e;
    const out = { ...e };
    if (e.color === BRAND_GOLD) out.color = XMAS_RED;
    if (e.footer?.text && !e.footer.text.startsWith("🎄")) out.footer = { ...e.footer, text: `🎄 ${e.footer.text}`.slice(0, 2048) };
    return out;
  }) };
}


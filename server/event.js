// GET /api/event   網站上方的活動橫幅（不用登入）：最近一場 Discord 抽獎（開獎後再顯示 3 天），和 7 天內的下一場直播
// 只給公開資訊：名稱、獎品、名額、開獎時間、參加人數、得獎者的 Discord 顯示名稱、抽獎訊息連結
import { route } from "./lib/index.js";
import { currentEvent, nextLive } from "./lib/giveaway.js";

export default route({
  async GET(req, res) {
    res.setHeader("Cache-Control", "public, max-age=60");
    const [event, live] = await Promise.all([currentEvent().catch(() => null), nextLive().catch(() => null)]);
    return res.status(200).json({ event, live });
  },
});

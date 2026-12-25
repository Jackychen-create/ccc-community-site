// 後台：會員制度（主要管理員）
// GET /api/admin/membership              { unitFrom, on, gateFrom, gateUsdt, gateOn }
// PUT /api/admin/membership { unitFrom } 單位制開始日期（YYYY-MM-DD；空白＝取消，維持三級制度）
// PUT /api/admin/membership { gateFrom, gateUsdt } 登入門檻（v1.43.0）：那天起每一輪要達到 gateUsdt 才能用網站（空白＝取消）
import { requireAdmin, readBody, route, todayTW, getMembership, saveMembership } from "../lib/index.js";
import { isUnitOn, isGateOn, GATE_USDT } from "../../public/assets/js/shared/rules.js";

const ymd = (v) => /^\d{4}-\d\d-\d\d$/.test(v);
const view = (m) => {
  const today = todayTW();
  const gateUsdt = Number(m.gateUsdt) > 0 ? Number(m.gateUsdt) : GATE_USDT;
  return { unitFrom: m.unitFrom || null, on: isUnitOn(m.unitFrom, today), gateFrom: m.gateFrom || null, gateUsdt, gateOn: isGateOn({ from: m.gateFrom }, today), today };
};

export default route({
  async GET(req, res) {
    if (!(await requireAdmin(req, res))) return;
    return res.status(200).json(view(await getMembership()));
  },
  async PUT(req, res) {
    if (!(await requireAdmin(req, res))) return;
    const b = readBody(req);
    const m = await getMembership();
    const next = { ...m, updatedAt: new Date().toISOString() };
    if (b.unitFrom !== undefined) {
      const v = String(b.unitFrom || "");
      if (v && !ymd(v)) return res.status(400).json({ error: "日期格式不對" });
      next.unitFrom = v || null;
    }
    if (b.gateFrom !== undefined) {
      const v = String(b.gateFrom || "");
      if (v && !ymd(v)) return res.status(400).json({ error: "日期格式不對" });
      next.gateFrom = v || null;
    }
    if (b.gateUsdt !== undefined) {
      const n = Math.round(Number(b.gateUsdt));
      if (!(n >= 100 && n <= 100000000)) return res.status(400).json({ error: "門檻要在 100 到 1 億 USDT 之間" });
      next.gateUsdt = n;
    }
    await saveMembership(next);
    return res.status(200).json(view(next));
  },
});

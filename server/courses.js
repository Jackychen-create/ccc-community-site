// GET /api/courses   課程牆（v1.44.0），不用登入
// 還沒對外開放：一般人只拿到 { on: false }；管理員登入拿得到內容（preview: true），可以先看樣子
import { route, isAdminRequest } from "./lib/index.js";
import { getCourses } from "./lib/courses.js";

export default route({
  async GET(req, res) {
    res.setHeader("Cache-Control", "no-store");
    const c = await getCourses();
    if (c.on) return res.status(200).json({ on: true, preview: false, items: c.items });
    if (await isAdminRequest(req)) return res.status(200).json({ on: false, preview: true, items: c.items });
    return res.status(200).json({ on: false, preview: false, items: [] });
  },
});

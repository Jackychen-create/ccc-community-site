// 後台：課程牆（主要管理員，v1.44.0）
// GET /api/admin/courses                { on, items }
// PUT /api/admin/courses { on, items }  整份存；還有範例課程時不能開放
import { requireAdmin, readBody, route } from "../lib/index.js";
import { getCourses, saveCourses } from "../lib/courses.js";
import { cleanCourses } from "../../public/assets/js/shared/courses.js";

export default route({
  async GET(req, res) {
    if (!(await requireAdmin(req, res))) return;
    return res.status(200).json(await getCourses());
  },
  async PUT(req, res) {
    if (!(await requireAdmin(req, res))) return;
    const { value, error } = cleanCourses(readBody(req));
    if (error) return res.status(400).json({ error });
    return res.status(200).json(await saveCourses(value));
  },
});

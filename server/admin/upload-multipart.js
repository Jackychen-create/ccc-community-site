// POST /api/admin/upload-multipart  分段上傳大檔（影片、大教材）
// 一個大檔切成很多段，每段各自直傳 R2；某一段斷線只要重傳那一段，不用整個檔案重來。
//   { action: "start", filename, contentType, kind, size } → { key, uploadId, partSize, parts, contentType }
//   { action: "sign", key, uploadId, parts: [1,2,3] }       → { urls: { 1: "...", ... } }
//   { action: "complete", key, uploadId, size, parts }      → { key }
//   { action: "abort", key, uploadId }                      → { ok: true }
import { requireAdmin, readBody, route, isIssuedKey, r2Multipart } from "../lib/index.js";
import { planUpload } from "./upload-url.js";

const MB = 1024 ** 2;
// 每段 16 MB（R2 規定除了最後一段，每段至少 5 MB、最多 10000 段）
export function partSizeFor(size) {
  return Math.max(16 * MB, Math.ceil(size / 9000 / MB) * MB);
}
const PREFIXES = ["videos", "files"];
const okKey = (key) => PREFIXES.some((p) => isIssuedKey(key, p));
const okId = (id) => typeof id === "string" && id.length > 0 && id.length < 1024 && !/[\s<>&]/.test(id);

export default route({
  async POST(req, res) {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const body = readBody(req);

    if (body.action === "start") {
      const plan = planUpload(body);
      if (plan.error) return res.status(400).json({ error: plan.error });
      if (!PREFIXES.includes(plan.prefix)) return res.status(400).json({ error: "這種檔案不用分段上傳" });
      const uploadId = await r2Multipart.create(plan.key, plan.contentType);
      const partSize = partSizeFor(plan.size);
      return res.status(200).json({ key: plan.key, uploadId, partSize, parts: Math.ceil(plan.size / partSize), contentType: plan.contentType });
    }

    if (!okKey(body.key) || !okId(body.uploadId)) return res.status(400).json({ error: "上傳資料不正確，請重新上傳" });

    if (body.action === "sign") {
      const nums = Array.isArray(body.parts) ? body.parts.map(Number) : [];
      if (!nums.length || nums.length > 50 || nums.some((n) => !Number.isInteger(n) || n < 1 || n > 10000)) {
        return res.status(400).json({ error: "上傳資料不正確，請重新上傳" });
      }
      const urls = {};
      for (const n of nums) urls[n] = await r2Multipart.signPart(body.key, body.uploadId, n);
      return res.status(200).json({ urls });
    }

    if (body.action === "complete") {
      const want = Number(body.parts);
      // 每一段都要到齊、大小加起來要跟原檔一樣，才合併
      const isComplete = (parts) =>
        parts.length === want && parts.every((p, i) => p.n === i + 1) && parts.reduce((s, p) => s + p.size, 0) === Number(body.size);
      let parts = await r2Multipart.list(body.key, body.uploadId);
      // 最後一段剛傳完時，R2 的清單偶爾還沒更新：等一下再看一次
      if (!isComplete(parts)) {
        await new Promise((r) => setTimeout(r, 2000));
        parts = await r2Multipart.list(body.key, body.uploadId);
      }
      if (!isComplete(parts)) {
        return res.status(409).json({ error: `還有幾段沒傳完（收到 ${parts.length} / ${want} 段），請重新上傳`, received: parts.map((p) => p.n) });
      }
      await r2Multipart.complete(body.key, body.uploadId, parts);
      return res.status(200).json({ key: body.key });
    }

    if (body.action === "abort") {
      await r2Multipart.abort(body.key, body.uploadId);
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: "不支援的動作" });
  },
});

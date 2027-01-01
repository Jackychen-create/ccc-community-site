// 筆記本（v1.43.14）：研究員自己的筆記，可以分資料夾、放圖片，只有本人看得到
// GET    /api/notebook                 我的全部筆記（清單：標題、資料夾、摘要、更新時間）
// GET    /api/notebook?id=3            一則筆記的內容（圖片換成 1 小時有效的網址）
// POST   /api/notebook  { folder, title }                 開新筆記
// POST   /api/notebook?image=1  { contentType, size }     要一個圖片上傳網址（瀏覽器直傳 R2）
// PATCH  /api/notebook?id=3  { folder?, title?, body? }   存檔（自動存）
// DELETE /api/notebook?id=3            刪掉（連同裡面的圖片）
import { supabaseAdmin, requireMember, readBody, toInt, route, signPut, signGet, deleteObject, randomHex } from "./lib/index.js";

const MAX_NOTES = 500;
const MAX_BODY = 200_000; // 字元（圖片不算在裡面，只存圖片的位置）
const MAX_IMAGE = 8 * 1024 * 1024;
const IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
const COLS = "id, folder, title, body_text, created_at, updated_at";

const imgPrefix = (userId) => `notebook/${userId}/`;
const keyRe = /data-key="([^"]+)"/g;
const keysOf = (html) => [...String(html || "").matchAll(keyRe)].map((m) => m[1]);
const isMyKey = (key, userId) =>
  typeof key === "string" && !key.includes("..") && new RegExp(`^notebook/${userId}/\\d{4}/\\d{2}/[0-9a-f]{12}\\.(jpg|png|webp|gif)$`).test(key);

// 只留下筆記需要的標籤；圖片只留 data-key（網址每次讀的時候才簽）
const TAGS = new Set(["p", "div", "br", "b", "strong", "i", "em", "u", "s", "ul", "ol", "li", "h2", "h3", "blockquote", "img", "span", "hr"]);
export function cleanHtml(html, userId) {
  let s = String(html || "").slice(0, MAX_BODY);
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<(script|style|iframe|object|embed|svg|math|template)[\s\S]*?<\/\1\s*>/gi, "");
  return s.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (all, tag, attrs) => {
    const t = tag.toLowerCase();
    if (!TAGS.has(t)) return "";
    if (all.startsWith("</")) return `</${t}>`;
    if (t === "img") {
      const k = (attrs.match(/data-key="([^"]+)"/) || [])[1];
      return isMyKey(k, userId) ? `<img data-key="${k}">` : "";
    }
    return `<${t}>`;
  });
}
const textOf = (html) => String(html || "").replace(/<(br|\/p|\/div|\/li|\/h2|\/h3)[^>]*>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\n{3,}/g, "\n\n").trim();
const cleanFolder = (v) => String(v || "").replace(/\s+/g, " ").trim().slice(0, 30);
const cleanTitle = (v) => String(v || "").replace(/\s+/g, " ").trim().slice(0, 120);

const out = (n) => ({ id: n.id, folder: n.folder, title: n.title, snippet: String(n.body_text || "").slice(0, 120), text: String(n.body_text || "").slice(0, 5000), created_at: n.created_at, updated_at: n.updated_at });

async function signBody(html) {
  const keys = [...new Set(keysOf(html))];
  const urls = Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await signGet(k)])));
  return String(html || "").replace(keyRe, (all, k) => `data-key="${k}" src="${urls[k]}"`);
}

const mine = (ctx, id) => supabaseAdmin.from("notebook_notes").select(`${COLS}, body`).eq("id", id).eq("user_id", ctx.user.id).maybeSingle();

// 資料庫還沒套用 v1.43.14（沒有 notebook_notes 表）時，回一句看得懂的話，不要回「系統錯誤」
const notReady = (e) => e && (e.code === "42P01" || e.code === "PGRST205" || /notebook_notes/.test(e.message || ""));
const wrap = (fn) => async (req, res) => {
  try {
    return await fn(req, res);
  } catch (e) {
    if (notReady(e)) return res.status(503).json({ error: "筆記本還在準備中，請稍後再來" });
    throw e;
  }
};

const handlers = {
  async GET(req, res) {
    const ctx = await requireMember(req, res, { minTier: 1 });
    if (!ctx) return;
    if (req.query?.id !== undefined) {
      const id = toInt(req.query.id);
      if (id === null) return res.status(400).json({ error: "筆記編號不正確" });
      const { data, error } = await mine(ctx, id);
      if (error) throw error;
      if (!data) return res.status(404).json({ error: "找不到這則筆記" });
      return res.status(200).json({ note: { ...out(data), body: await signBody(data.body) } });
    }
    const { data, error } = await supabaseAdmin.from("notebook_notes").select(COLS).eq("user_id", ctx.user.id).order("updated_at", { ascending: false }).limit(MAX_NOTES);
    if (error) throw error;
    return res.status(200).json({ notes: (data || []).map(out) });
  },

  async POST(req, res) {
    const ctx = await requireMember(req, res, { minTier: 1 });
    if (!ctx) return;
    const b = readBody(req);
    if (req.query?.image !== undefined) {
      const type = String(b.contentType || "").toLowerCase();
      const size = Number(b.size);
      if (!IMAGE_TYPES[type]) return res.status(400).json({ error: "只能放 JPG、PNG、WebP、GIF 圖片" });
      if (!Number.isInteger(size) || size <= 0 || size > MAX_IMAGE) return res.status(400).json({ error: "圖片太大了（最大 8 MB）" });
      const now = new Date();
      const key = `${imgPrefix(ctx.user.id)}${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomHex(6)}.${IMAGE_TYPES[type]}`;
      return res.status(200).json({ key, url: await signPut(key, type, size, { expiresIn: 10 * 60 }), src: await signGet(key) });
    }
    const { count, error: ce } = await supabaseAdmin.from("notebook_notes").select("id", { count: "exact", head: true }).eq("user_id", ctx.user.id);
    if (ce) throw ce;
    if ((count || 0) >= MAX_NOTES) return res.status(400).json({ error: `筆記已經滿 ${MAX_NOTES} 則，請先刪掉一些` });
    const { data, error } = await supabaseAdmin
      .from("notebook_notes")
      .insert({ user_id: ctx.user.id, folder: cleanFolder(b.folder), title: cleanTitle(b.title), body: "", body_text: "" })
      .select(COLS)
      .single();
    if (error) throw error;
    return res.status(200).json({ note: { ...out(data), body: "" } });
  },

  async PATCH(req, res) {
    const ctx = await requireMember(req, res, { minTier: 1 });
    if (!ctx) return;
    const id = toInt(req.query?.id);
    if (id === null) return res.status(400).json({ error: "筆記編號不正確" });
    const b = readBody(req);
    const { data: old, error: e1 } = await mine(ctx, id);
    if (e1) throw e1;
    if (!old) return res.status(404).json({ error: "找不到這則筆記" });
    const patch = { updated_at: new Date().toISOString() };
    if (b.folder !== undefined) patch.folder = cleanFolder(b.folder);
    if (b.title !== undefined) patch.title = cleanTitle(b.title);
    if (b.body !== undefined) {
      if (String(b.body).length > MAX_BODY) return res.status(400).json({ error: "這則筆記太長了，請分成兩則" });
      patch.body = cleanHtml(b.body, ctx.user.id);
      patch.body_text = textOf(patch.body).slice(0, 20000);
    }
    const { data, error } = await supabaseAdmin.from("notebook_notes").update(patch).eq("id", id).eq("user_id", ctx.user.id).select(COLS).single();
    if (error) throw error;
    // 拿掉的圖片從 R2 刪掉
    if (patch.body !== undefined) {
      const keep = new Set(keysOf(patch.body));
      await Promise.all(keysOf(old.body).filter((k) => !keep.has(k)).map(deleteObject));
    }
    return res.status(200).json({ note: out(data) });
  },

  async DELETE(req, res) {
    const ctx = await requireMember(req, res, { minTier: 1 });
    if (!ctx) return;
    const id = toInt(req.query?.id);
    if (id === null) return res.status(400).json({ error: "筆記編號不正確" });
    const { data: old } = await mine(ctx, id);
    const { error } = await supabaseAdmin.from("notebook_notes").delete().eq("id", id).eq("user_id", ctx.user.id);
    if (error) throw error;
    if (old) await Promise.all(keysOf(old.body).map(deleteObject));
    return res.status(200).json({ ok: true });
  },
};
export default route(Object.fromEntries(Object.entries(handlers).map(([k, fn]) => [k, wrap(fn)])));

// Cloudflare R2：簽名網址（讀取、上傳）、刪除檔案
import { presign, signRequest } from "../sigv4.js";
import { env } from "./env.js";

const creds = () => ({
  accountId: env.R2_ACCOUNT_ID,
  accessKeyId: env.R2_ACCESS_KEY_ID,
  secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  bucket: env.R2_BUCKET,
});
function r2(o) {
  return presign({ ...creds(), ...o });
}

// 讀取用的簽名網址（預設 1 小時；過期時播放器會自動換新連結，從原位置繼續）
export function signGet(key, { expiresIn = 60 * 60, downloadName } = {}) {
  const query = downloadName
    ? { "response-content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}` }
    : undefined;
  return r2({ method: "GET", key, expiresIn, query });
}

// 上傳用的簽名網址（後台瀏覽器直傳 R2，不經過伺服器）
// 簽進檔案大小和格式，上傳的檔案必須跟申請時一樣
export function signPut(key, contentType, size, { expiresIn = 2 * 60 * 60 } = {}) {
  return r2({ method: "PUT", key, expiresIn, headers: { "content-type": contentType, "content-length": String(size) } });
}

// 只接受 upload-url 產生的格式，例如 videos/2026/10/0a1b2c3d4e5f-live.mp4
export function isIssuedKey(key, prefix) {
  return (
    typeof key === "string" &&
    !key.includes("..") &&
    new RegExp(`^${prefix}/\\d{4}/\\d{2}/[0-9a-f]{12}-[A-Za-z0-9._-]{1,80}$`).test(key)
  );
}

export async function deleteObject(key) {
  if (!key) return;
  try {
    const url = await r2({ method: "DELETE", key, expiresIn: 60 });
    const r = await fetch(url, { method: "DELETE" });
    if (!r.ok && r.status !== 404) console.error("R2 delete failed", key, r.status);
  } catch (err) {
    console.error("R2 delete failed", key, err?.message);
  }
}

// 分段上傳（大檔）：建立、每段的上傳網址、列出已收到的段、合併、放棄
// 建立和合併由伺服器直接跟 R2 講（用標頭簽名：R2 的簽名網址不支援 POST）；每一段由瀏覽器直傳
async function r2Call(method, key, query, body, extraHeaders) {
  const { url, headers } = await signRequest({ ...creds(), method, key, query, headers: extraHeaders });
  const r = await fetch(url, { method, headers, body });
  const text = await r.text();
  if (!r.ok || /<Error>/.test(text)) {
    const code = (text.match(/<Code>([^<]*)<\/Code>/) || [, r.status])[1];
    throw new Error(`R2 ${method} ${Object.keys(query).join(",")} failed: ${code}`);
  }
  return text;
}
const tag = (xml, name) => (xml.match(new RegExp(`<${name}>([^<]*)</${name}>`)) || [, ""])[1];

export const r2Multipart = {
  async create(key, contentType) {
    const text = await r2Call("POST", key, { uploads: "" }, undefined, { "content-type": contentType });
    const id = tag(text, "UploadId");
    if (!id) throw new Error("R2 create multipart failed: no UploadId");
    return id;
  },
  signPart(key, uploadId, partNumber, { expiresIn = 6 * 60 * 60 } = {}) {
    return r2({ method: "PUT", key, expiresIn, query: { partNumber: String(partNumber), uploadId } });
  },
  // 已收到的段（照段號排好），ETag 保留 R2 給的原樣
  async list(key, uploadId) {
    const parts = [];
    let marker = "";
    for (let i = 0; i < 20; i++) {
      const xml = await r2Call("GET", key, { uploadId, "max-parts": "1000", ...(marker ? { "part-number-marker": marker } : {}) });
      for (const m of xml.matchAll(/<Part>([\s\S]*?)<\/Part>/g)) {
        parts.push({ n: Number(tag(m[1], "PartNumber")), etag: tag(m[1], "ETag"), size: Number(tag(m[1], "Size")) });
      }
      if (tag(xml, "IsTruncated") !== "true") break;
      marker = tag(xml, "NextPartNumberMarker");
      if (!marker) break;
    }
    return parts.sort((a, b) => a.n - b.n);
  },
  async complete(key, uploadId, parts) {
    const xml = `<CompleteMultipartUpload>${parts.map((p) => `<Part><PartNumber>${p.n}</PartNumber><ETag>${p.etag}</ETag></Part>`).join("")}</CompleteMultipartUpload>`;
    await r2Call("POST", key, { uploadId }, xml, { "content-type": "application/xml" });
  },
  async abort(key, uploadId) {
    try {
      await r2Call("DELETE", key, { uploadId });
    } catch (err) {
      console.error("R2 abort multipart failed", key, err?.message);
    }
  },
};

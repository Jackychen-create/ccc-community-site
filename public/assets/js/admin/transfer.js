// 上傳到 R2 的基本工具：猜檔案格式、上傳進度列、直傳 R2、讀影片片長和封面
import * as A from "../core/index.js";
const { el, icon } = A;

export function guessType(name) {
  const ext = (name.match(/\.([a-z0-9]+)$/i) || [, ""])[1].toLowerCase();
  return {
    mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska",
    pdf: "application/pdf", zip: "application/zip", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
    txt: "text/plain", csv: "text/csv",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    doc: "application/msword", xls: "application/vnd.ms-excel", ppt: "application/vnd.ms-powerpoint",
  }[ext];
}

// 一個檔案的上傳列：圖示、檔名、大小和進度、狀態、操作；失敗時顯示白話原因和「重新上傳」
// file 可以是 File（會顯示格式和大小）或檔名字串
export function uploadRow(file, box) {
  const name = typeof file === "string" ? file : file.name;
  const ext = (name.match(/\.([a-z0-9]{1,5})$/i) || [, ""])[1].toUpperCase();
  const base = ext ? name.slice(0, -(ext.length + 1)) : name;
  const facts = [ext, typeof file === "string" ? "" : A.fmtBytes(file.size)].filter(Boolean).join(" · ");

  const bar = el("i");
  const prog = el("div", { class: "progress active" }, bar);
  const state = el("span", { class: "pill", text: "準備中" });
  const live = el("span", { class: "up-live num" });
  const cancel = el("button", { class: "btn sm ghost", type: "button", text: "取消" });
  const actions = el("span", { class: "up-actions" }, cancel);
  const note = el("p", { class: "up-note", hidden: true });
  const msg = el("div", { class: "up-msg", role: "alert", hidden: true });
  const ico = el("span", { class: "up-ico", "aria-hidden": "true" }, icon("film"));
  const row = el("div", { class: "upload" },
    el("div", { class: "up-head" },
      ico,
      el("div", { class: "up-main" },
        el("div", { class: "up-name", title: name }, el("span", { class: "up-base", text: base })),
        el("div", { class: "up-meta" }, facts ? el("span", { class: "num", text: facts }) : null, live)),
      state, actions),
    prog, note, msg);
  box.prepend(row);
  let abort = null;
  cancel.addEventListener("click", () => {
    if (abort) abort();
    else row.remove();
  });
  return {
    setAbort(fn) { abort = fn; },
    status(t) { state.textContent = t; },
    progress(p, text) {
      bar.style.width = Math.round(p * 100) + "%";
      if (text) live.textContent = text;
    },
    note(t) { note.replaceChildren(icon("alert"), el("span", { text: t })); note.hidden = !t; },
    done(t) {
      row.classList.add("is-done");
      prog.className = "progress done";
      bar.style.width = "100%";
      live.textContent = "";
      state.className = "pill good";
      state.replaceChildren(el("span", { class: "dot" }), t || "完成");
      ico.replaceChildren(icon("check"));
      cancel.remove();
    },
    // onRetry 有給就多一顆「重新上傳」
    fail(t, onRetry) {
      abort = null;
      row.classList.add("is-fail");
      prog.hidden = true;
      live.textContent = "";
      state.className = "pill warn";
      state.replaceChildren(el("span", { class: "dot" }), "上傳失敗");
      ico.replaceChildren(icon("alert"));
      msg.replaceChildren(
        el("b", { text: "這個檔案沒有傳上去" }),
        el("span", { text: t || "請稍後再試一次。" }));
      msg.hidden = false;
      actions.replaceChildren(...[
        onRetry ? el("button", { class: "btn sm", type: "button", text: "重新上傳", onclick: () => { row.remove(); onRetry(); } }) : null,
        el("button", { class: "btn sm ghost", type: "button", "aria-label": `移除 ${name}`, onclick: () => row.remove() }, icon("trash"), "移除"),
      ].filter(Boolean));
    },
    remove() { row.remove(); },
  };
}

// 上傳進度的文字：百分比、已傳 / 全部、剩幾分鐘
function progressText(loaded, total, started) {
  const p = loaded / total;
  const secs = (Date.now() - started) / 1000;
  const speed = secs > 1 ? loaded / secs : 0;
  const left = speed ? (total - loaded) / speed : 0;
  return `${Math.floor(p * 100)}%　${A.fmtBytes(loaded)} / ${A.fmtBytes(total)}${speed ? `　剩 ${left > 90 ? Math.ceil(left / 60) + " 分" : Math.ceil(left) + " 秒"}` : ""}`;
}

const NO_CONN = "連不上影片空間（R2）。網路正常的話，通常是 R2 的 CORS 設定還沒允許這個網址。";
const DROPPED = "上傳到一半連線斷了，重試幾次都沒接上。網路穩定後按「重新上傳」。";

// 一次 PUT 一個檔案（或一段）到簽好的網址；onBytes 回報這次已送出的位元組
function putOnce(url, body, { contentType, onBytes, setAbort }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let sent = 0;
    xhr.open("PUT", url);
    if (contentType) xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => {
      sent = e.loaded;
      onBytes?.(e.loaded);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(Object.assign(new Error(`影片空間（R2）拒絕了這次上傳（代碼 ${xhr.status}）。通常是 R2 金鑰設定不對（例如換了金鑰，但 Cloudflare 還沒重新部署）。`), { status: xhr.status }));
    xhr.onerror = () => reject(Object.assign(new Error(navigator.onLine === false ? "網路斷線了，連上網路後按「重新上傳」。" : NO_CONN), { network: true, sent }));
    xhr.onabort = () => reject(Object.assign(new Error("已取消"), { aborted: true }));
    setAbort?.(() => xhr.abort());
    xhr.send(body);
  });
}

// 直接 PUT 到 R2，回報進度、速度、剩餘時間（小檔用；大檔走 sendFile 的分段上傳）
export function putFile(url, file, contentType, ui) {
  const started = Date.now();
  return putOnce(url, file, {
    contentType,
    onBytes: (n) => ui.progress(n / file.size, progressText(n, file.size, started)),
    setAbort: (fn) => ui.setAbort(fn),
  }).catch((e) => {
    // 傳了一部分才斷，就不是 CORS 的問題
    if (e.network && e.sent > 0 && navigator.onLine !== false) e.message = DROPPED;
    throw e;
  });
}

// 超過這個大小就分段上傳（測試可以用 window.__cccPartMin 調小）
const PART_MIN = 64 * 1024 * 1024;
const PARALLEL = 3;
const RETRY_WAIT = [2, 5, 10, 20, 30]; // 每一段最多重試 5 次（秒）
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 斷線時等網路回來再重試（最多等 2 分鐘）
async function waitOnline() {
  for (let i = 0; i < 120 && navigator.onLine === false; i++) await sleep(1000);
}

// 上傳一個檔案到 R2，回傳存放路徑 key。
// 大檔切成 16 MB 一段、同時傳 3 段，哪一段斷線就只重傳那一段。
export async function sendFile(file, { kind, contentType, filename = file.name, ui }) {
  const min = (typeof window !== "undefined" && window.__cccPartMin) || PART_MIN;
  if (kind === "thumb" || file.size <= min) {
    const t = await A.api("/api/admin/upload-url", { method: "POST", body: { kind, filename, contentType, size: file.size } });
    await putFile(t.url, file, t.contentType, ui);
    return t.key;
  }

  const mp = "/api/admin/upload-multipart";
  const job = await A.api(mp, { method: "POST", body: { action: "start", kind, filename, contentType, size: file.size } });
  const { key, uploadId, partSize, parts } = job;
  const started = Date.now();
  const done = new Array(parts + 1).fill(0); // 每段已送出的位元組
  const aborts = new Set();
  let cancelled = false;
  let anySent = false;
  const report = () => {
    const n = done.reduce((a, b) => a + b, 0);
    ui.progress(n / file.size, progressText(n, file.size, started));
  };
  ui.setAbort(() => {
    cancelled = true;
    for (const fn of aborts) fn();
  });

  const urls = {};
  async function urlFor(n) {
    if (!urls[n]) {
      const batch = [];
      for (let i = n; i <= parts && batch.length < 20; i++) if (!urls[i]) batch.push(i);
      Object.assign(urls, (await A.api(mp, { method: "POST", body: { action: "sign", key, uploadId, parts: batch } })).urls);
    }
    return urls[n];
  }

  async function sendPart(n) {
    const blob = file.slice((n - 1) * partSize, Math.min(n * partSize, file.size));
    for (let attempt = 0; ; attempt++) {
      if (cancelled) throw Object.assign(new Error("已取消"), { aborted: true });
      let abortThis;
      try {
        await putOnce(await urlFor(n), blob, {
          onBytes: (b) => {
            if (b > 0) anySent = true;
            done[n] = b;
            report();
          },
          setAbort: (fn) => { abortThis = fn; aborts.add(fn); },
        });
        done[n] = blob.size;
        report();
        return;
      } catch (e) {
        if (e.aborted || cancelled) throw Object.assign(new Error("已取消"), { aborted: true });
        done[n] = 0;
        report();
        // 一開始就一個位元組都送不出去：多半是 CORS 沒設好，重試也沒用
        if (e.network && !anySent && n === 1 && attempt === 0 && navigator.onLine !== false) throw new Error(NO_CONN);
        // 網址過期（403）就重新簽一次；其他 4xx 不重試
        if (e.status === 403) delete urls[n];
        else if (e.status && e.status < 500) throw e;
        if (attempt >= RETRY_WAIT.length) throw new Error(e.network ? DROPPED : e.message);
        ui.status(`連線不穩，重試第 ${attempt + 1} 次`);
        await waitOnline();
        await sleep(RETRY_WAIT[attempt] * (window.__cccRetryFast ? 20 : 1000));
        ui.status("上傳中");
      } finally {
        if (abortThis) aborts.delete(abortThis);
      }
    }
  }

  try {
    let next = 1;
    const worker = async () => {
      while (next <= parts && !cancelled) await sendPart(next++);
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, parts) }, worker));
    if (cancelled) throw Object.assign(new Error("已取消"), { aborted: true });
    // 合併前 R2 說還缺哪幾段，就只補傳那幾段再合併（最多補 2 次）
    for (let round = 0; ; round++) {
      ui.status("合併檔案");
      try {
        await A.api(mp, { method: "POST", body: { action: "complete", key, uploadId, size: file.size, parts } });
        return key;
      } catch (e) {
        const got = new Set((e.data?.received || []).map(Number));
        const missing = [];
        for (let n = 1; n <= parts; n++) if (!got.has(n)) missing.push(n);
        if (e.status !== 409 || round >= 2 || !e.data?.received || !missing.length) throw e;
        ui.status("補傳缺少的段");
        for (const n of missing) { delete urls[n]; done[n] = 0; }
        report();
        for (const n of missing) await sendPart(n);
      }
    }
  } catch (e) {
    // 有一段失敗就停掉其他段
    cancelled = true;
    for (const fn of aborts) fn();
    // 沒傳完就跟 R2 說放棄，免得殘留的段占空間
    A.api(mp, { method: "POST", body: { action: "abort", key, uploadId } }).catch(() => {});
    throw e;
  }
}

// 在瀏覽器裡讀片長、擷取一張封面（不支援的格式就跳過）

export function probeVideo(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "metadata";
    v.playsInline = true;
    let finished = false;
    const finish = (out) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      v.removeAttribute("src");
      v.load();
      resolve(out);
    };
    const timer = setTimeout(() => finish({ duration: isFinite(v.duration) ? v.duration : null, thumb: null, playable: false }), 15000);
    v.onerror = () => finish({ duration: null, thumb: null, playable: false });
    v.onloadedmetadata = () => {
      const d = v.duration;
      if (!isFinite(d) || !v.videoWidth) return finish({ duration: isFinite(d) ? d : null, thumb: null, playable: false });
      v.currentTime = Math.max(1, Math.min(d * 0.1, 120));
    };
    v.onseeked = () => {
      try {
        const w = 640;
        const h = Math.round((w * v.videoHeight) / v.videoWidth) || 360;
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        c.getContext("2d").drawImage(v, 0, 0, w, h);
        c.toBlob((blob) => finish({ duration: v.duration, thumb: blob, playable: true }), "image/jpeg", 0.82);
      } catch {
        finish({ duration: v.duration, thumb: null, playable: true });
      }
    };
    v.src = url;
  });
}

// 筆記本（v1.43.14）#/notebook：研究員自己的筆記，分資料夾、可以放圖片、自動儲存
// 左：新筆記＋資料夾；中：搜尋＋筆記清單；右：標題、資料夾、內文（粗體、重點、步驟、標題、圖片）
import { $, el, api, icon, toast, modal, confirmDialog } from "../core/index.js";
import { SITE } from "./state.js";
import { showPage, handleErr, onLeavePage } from "./views.js";

const ALL = "__all__";
const NONE = "__none__";
let notes = []; // 清單（沒有內文）
let folder = ALL;
let query = "";
let cur = null; // 正在編輯的 { id, title, folder, body }
let saveTimer = null;
let dirty = {};
let saving = null;

const view = () => $("#notebookView");
const when = (iso) => {
  const d = new Date(iso);
  const now = new Date();
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === now.toDateString()) return `今天 ${hm}`;
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

// ── 儲存（打字停 0.8 秒自動存；離開頁面、換筆記前先存）──
function setStatus(t) {
  const s = $("#nbStatus");
  if (s) s.textContent = t;
}
function queueSave(part) {
  if (!cur) return;
  Object.assign(dirty, part);
  setStatus("編輯中…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 800);
}
async function flush() {
  clearTimeout(saveTimer);
  if (!cur || !Object.keys(dirty).length) return saving;
  const id = cur.id;
  const body = { ...dirty };
  dirty = {};
  setStatus("儲存中…");
  saving = api(`/api/notebook?id=${id}`, { method: "PATCH", body })
    .then((r) => {
      const i = notes.findIndex((n) => n.id === id);
      if (i >= 0) notes[i] = r.note;
      notes.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
      if (cur?.id === id) setStatus("已自動儲存");
      renderSide();
      renderList();
    })
    .catch((e) => {
      Object.assign(dirty, body, dirty); // 沒存到的留著，下次再送
      setStatus("還沒存到，" + e.message);
      toast(e.message, "err");
    });
  return saving;
}
onLeavePage(() => flush());
window.addEventListener("beforeunload", () => {
  if (cur && Object.keys(dirty).length) {
    api(`/api/notebook?id=${cur.id}`, { method: "PATCH", body: dirty, keepalive: true }).catch(() => {});
  }
});

// 內文：存的時候拿掉圖片網址（伺服器只存 data-key，網址每次讀才簽）
const bodyHtml = () => $("#nbBody").innerHTML.replace(/ src="[^"]*"/g, "");

// ── 畫面 ──
export async function openNotebook() {
  showPage("notebookView", { nav: "notebook", title: `筆記本｜${SITE}`, scrollTop: false });
  try {
    notes = (await api("/api/notebook")).notes || [];
  } catch (e) {
    return handleErr(e, () => $("#nbList").replaceChildren(el("p", { class: "nb-empty", text: "讀不到筆記本：" + e.message })));
  }
  renderSide();
  renderList();
  if (cur && notes.some((n) => n.id === cur.id)) return;
  if (notes.length && matchMedia("(min-width: 901px)").matches) openNote(filtered()[0]?.id ?? notes[0].id);
  else renderEditor();
}

const folders = () => [...new Set(notes.map((n) => n.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh-Hant"));
function filtered() {
  const q = query.trim().toLowerCase();
  return notes.filter((n) =>
    (folder === ALL || (folder === NONE ? !n.folder : n.folder === folder)) &&
    (!q || `${n.title}\n${n.text || n.snippet}`.toLowerCase().includes(q)));
}

function renderSide() {
  const row = (key, label, count) =>
    el("button", { class: "nb-folder", type: "button", "aria-current": folder === key ? "true" : null, onclick: () => { folder = key; renderSide(); renderList(); } },
      el("span", { text: label }), el("span", { class: "nb-n num", text: String(count) }));
  const none = notes.filter((n) => !n.folder).length;
  $("#nbFolders").replaceChildren(
    row(ALL, "全部", notes.length),
    ...folders().map((f) => row(f, f, notes.filter((n) => n.folder === f).length)),
    none && folders().length ? row(NONE, "未分類", none) : null,
    el("button", { class: "nb-folder nb-add", type: "button", onclick: newFolder }, icon("plus"), el("span", { text: "新資料夾" })));
}

function renderList() {
  const list = filtered();
  const box = $("#nbList");
  if (!notes.length) {
    box.replaceChildren(el("div", { class: "nb-empty" },
      el("p", { text: "還沒有筆記。" }),
      el("button", { class: "btn primary", type: "button", onclick: () => newNote() }, icon("plus"), "寫第一則筆記")));
    return;
  }
  if (!list.length) return box.replaceChildren(el("p", { class: "nb-empty", text: query ? "找不到符合的筆記" : "這個資料夾還沒有筆記" }));
  box.replaceChildren(...list.map((n) =>
    el("button", { class: "nb-item", type: "button", "aria-current": cur?.id === n.id ? "true" : null, onclick: () => openNote(n.id) },
      el("span", { class: "nb-item-t", text: n.title || "未命名" }),
      el("span", { class: "nb-item-s" }, el("span", { class: "num", text: when(n.updated_at) }), n.folder ? ` · ${n.folder}` : "", n.snippet ? ` · ${n.snippet}` : ""))));
}

async function openNote(id) {
  await flush();
  view().classList.add("editing");
  $("#nbEditor").replaceChildren(el("p", { class: "nb-empty", text: "讀取中…" }));
  try {
    const r = await api(`/api/notebook?id=${id}`);
    cur = { id: r.note.id, title: r.note.title, folder: r.note.folder, body: r.note.body };
  } catch (e) {
    return $("#nbEditor").replaceChildren(el("p", { class: "nb-empty", text: "讀不到這則筆記：" + e.message }));
  }
  renderList();
  renderEditor();
}

function folderSelect() {
  const s = el("select", { class: "nb-fsel", "aria-label": "資料夾" },
    el("option", { value: "", text: "未分類" }),
    ...folders().map((f) => el("option", { value: f, text: f })),
    el("option", { value: "__new__", text: "＋ 新資料夾…" }));
  s.value = cur.folder || "";
  s.addEventListener("change", async () => {
    if (s.value === "__new__") {
      const name = await askName();
      if (!name) return (s.value = cur.folder || "");
      cur.folder = name;
      s.replaceWith(folderSelect());
    } else cur.folder = s.value;
    queueSave({ folder: cur.folder });
  });
  return s;
}

function tool(label, title, fn) {
  return el("button", { class: "nb-tool", type: "button", title, "aria-label": title, onmousedown: (e) => e.preventDefault(), onclick: fn }, label);
}

function renderEditor() {
  const box = $("#nbEditor");
  if (!cur) {
    box.replaceChildren(el("div", { class: "nb-empty nb-pick" },
      el("p", { text: notes.length ? "從左邊選一則筆記，或開一則新的。" : "開一則新筆記，邊看直播邊記重點。" }),
      el("button", { class: "btn primary", type: "button", onclick: () => newNote() }, icon("plus"), "新筆記")));
    return;
  }
  const title = el("input", { class: "nb-title", type: "text", maxlength: "120", placeholder: "標題", value: cur.title || "" });
  title.addEventListener("input", () => queueSave({ title: title.value }));
  const body = el("div", { id: "nbBody", class: "nb-body", contenteditable: "true", role: "textbox", "aria-multiline": "true", "aria-label": "筆記內容", "data-placeholder": "開始寫…可以直接貼上或拖進圖片" });
  body.innerHTML = cleanForView(cur.body);
  body.addEventListener("input", () => queueSave({ body: bodyHtml() }));
  body.addEventListener("paste", onPaste);
  body.addEventListener("drop", onDrop);
  const file = el("input", { type: "file", accept: "image/jpeg,image/png,image/webp,image/gif", multiple: true, hidden: true });
  file.addEventListener("change", () => { [...file.files].forEach(insertImage); file.value = ""; });
  const cmd = (c, v) => () => { document.execCommand(c, false, v); body.focus(); queueSave({ body: bodyHtml() }); };
  box.replaceChildren(
    el("div", { class: "nb-ebar" },
      el("button", { class: "btn sm ghost nb-back", type: "button", onclick: () => { flush(); view().classList.remove("editing"); } }, icon("back"), "筆記"),
      folderSelect(),
      el("span", { class: "nb-status small muted", id: "nbStatus", text: "已自動儲存" }),
      el("button", { class: "btn sm ghost icon", type: "button", "aria-label": "刪除這則筆記", title: "刪除", onclick: deleteNote }, icon("trash"))),
    title,
    el("div", { class: "nb-tools" },
      tool(el("b", { text: "B" }), "粗體", cmd("bold")),
      tool("標題", "標題", cmd("formatBlock", "h3")),
      tool("• 重點", "重點清單", cmd("insertUnorderedList")),
      tool("1. 步驟", "步驟清單", cmd("insertOrderedList")),
      tool("內文", "一般文字", cmd("formatBlock", "p")),
      tool([icon("image"), "圖片"], "放圖片", () => file.click()),
      file),
    body);
  if (!cur.title && !cur.body) title.focus();
}

// 顯示前再過濾一次：只留筆記用得到的標籤（內容只有本人看得到，這裡是多一層保險）
function cleanForView(html) {
  const doc = new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html");
  const ok = new Set(["P", "DIV", "BR", "B", "STRONG", "I", "EM", "U", "S", "UL", "OL", "LI", "H2", "H3", "BLOCKQUOTE", "IMG", "SPAN", "HR"]);
  const walk = (node) => {
    for (const c of [...node.children]) {
      if (!ok.has(c.tagName)) { c.replaceWith(...(c.tagName === "SCRIPT" || c.tagName === "STYLE" ? [] : c.childNodes)); continue; }
      for (const a of [...c.attributes]) {
        const keep = c.tagName === "IMG" && (a.name === "data-key" || (a.name === "src" && /^(https:|\/r2\/)/.test(a.value)));
        if (!keep) c.removeAttribute(a.name);
      }
      walk(c);
    }
  };
  walk(doc.body.firstChild);
  return doc.body.firstChild.innerHTML;
}

// ── 圖片：縮到 1600px 以內再傳（GIF 不動），瀏覽器直傳 R2 ──
function onPaste(e) {
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/"));
  if (files.length) {
    e.preventDefault();
    files.forEach(insertImage);
    return;
  }
  // 貼上文字：只貼純文字，不帶別的網站的格式
  const text = e.clipboardData?.getData("text/plain");
  if (text !== undefined) {
    e.preventDefault();
    document.execCommand("insertText", false, text);
  }
}
function onDrop(e) {
  const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith("image/"));
  if (!files.length) return;
  e.preventDefault();
  files.forEach(insertImage);
}
async function shrink(file) {
  if (file.type === "image/gif") return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 1.5 * 1024 * 1024) return file;
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const type = file.type === "image/png" && file.size < 3 * 1024 * 1024 ? "image/png" : "image/jpeg";
    return await new Promise((r) => c.toBlob((b) => r(b || file), type, 0.86));
  } catch {
    return file;
  }
}
async function insertImage(file) {
  if (!cur) return;
  const body = $("#nbBody");
  body.focus();
  const ph = el("span", { class: "nb-uploading", contenteditable: "false", text: "圖片上傳中…" });
  insertNode(ph);
  try {
    const blob = await shrink(file);
    const type = blob.type || file.type;
    const r = await api("/api/notebook?image=1", { method: "POST", body: { contentType: type, size: blob.size } });
    const put = await fetch(r.url, { method: "PUT", headers: { "content-type": type }, body: blob });
    if (!put.ok) throw new Error("圖片上傳失敗，請再試一次");
    const img = el("img", { "data-key": r.key, src: r.src, alt: "" });
    ph.replaceWith(img);
    queueSave({ body: bodyHtml() });
  } catch (e) {
    ph.remove();
    toast(e.message, "err");
  }
}
function insertNode(node) {
  const body = $("#nbBody");
  const sel = getSelection();
  if (sel.rangeCount && body.contains(sel.anchorNode)) {
    const r = sel.getRangeAt(0);
    r.deleteContents();
    r.insertNode(node);
    r.setStartAfter(node);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  } else body.append(node);
}

// ── 新增、刪除 ──
async function newNote() {
  await flush();
  try {
    const r = await api("/api/notebook", { method: "POST", body: { folder: folder === ALL || folder === NONE ? "" : folder, title: "" } });
    notes.unshift(r.note);
    cur = { id: r.note.id, title: "", folder: r.note.folder, body: "" };
    view().classList.add("editing");
    query = "";
    $("#nbSearch").value = "";
    renderSide();
    renderList();
    renderEditor();
  } catch (e) {
    toast(e.message, "err");
  }
}

function askName() {
  return new Promise((resolve) => {
    const input = el("input", { class: "input", type: "text", maxlength: "30", placeholder: "例如：訂單流、交易心理" });
    let done = false;
    const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
    const ok = () => finish(input.value.replace(/\s+/g, " ").trim().slice(0, 30) || null);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") ok(); });
    const m = modal({
      title: "新資料夾",
      body: el("div", { style: { marginTop: "14px" } }, input),
      actions: [el("button", { class: "btn", type: "button", text: "取消", onclick: () => finish(null) }), el("button", { class: "btn primary", type: "button", text: "建立", onclick: ok })],
      onClose: () => finish(null),
    });
  });
}

async function newFolder() {
  const name = await askName();
  if (!name) return;
  folder = name;
  // 資料夾跟著筆記走：直接開一則放在這個資料夾的新筆記
  await newNote();
}

async function deleteNote() {
  if (!cur) return;
  const ok = await confirmDialog({ title: "刪除這則筆記？", message: `「${cur.title || "未命名"}」和裡面的圖片會一起刪掉，刪了不能復原。`, confirmText: "刪除", danger: true });
  if (!ok) return;
  clearTimeout(saveTimer);
  dirty = {};
  try {
    await api(`/api/notebook?id=${cur.id}`, { method: "DELETE" });
    notes = notes.filter((n) => n.id !== cur.id);
    cur = null;
    view().classList.remove("editing");
    if (folder !== ALL && !notes.some((n) => (folder === NONE ? !n.folder : n.folder === folder))) folder = ALL;
    renderSide();
    renderList();
    renderEditor();
    toast("已刪除");
  } catch (e) {
    toast(e.message, "err");
  }
}

$("#nbNew").addEventListener("click", () => newNote());
$("#nbSearch").addEventListener("input", (e) => { query = e.target.value; renderList(); });

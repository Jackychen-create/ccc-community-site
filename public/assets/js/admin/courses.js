// 後台「課程」（v1.44.0）：課程牆的卡片、順序、價格、Whop 付款連結、對外開放
import * as A from "../core/index.js";
const { $, el, api, icon } = A;
import { TONES, CURRENCIES, COURSE_MAX, payUrlOk } from "../shared/courses.js";
import { wallCard } from "../shared/wall.js";

let data = null;

export async function loadCourses() {
  const box = $("#coursesBox");
  try {
    data = await api("/api/admin/courses");
  } catch (e) {
    return box.replaceChildren(el("p", { class: "form-error", text: e.message }));
  }
  paint();
}

// 整份存；失敗就維持原本的樣子
async function put(next, msg) {
  data = await api("/api/admin/courses", { method: "PUT", body: next });
  paint();
  A.toast(msg);
}
const tryPut = (next, msg) => put(next, msg).catch((e) => A.toast(e.message, "err"));

function paint() {
  const { on, items } = data;
  const samples = items.filter((c) => c.sample).length;
  const nolink = items.filter((c) => c.kind === "paid" && !c.payUrl).length;
  const state = on
    ? "已對外開放，任何人不用登入都看得到。"
    : samples ? `還沒對外開放，只有管理員看得到。還有 ${samples} 張範例，改成真的或刪掉之後才能開放。` : "還沒對外開放，只有管理員看得到。";
  const toggle = el("button", { class: "btn" + (on ? "" : " primary"), type: "button", id: "cwToggle", text: on ? "先收起來" : "對外開放", disabled: !on && samples > 0 });
  toggle.addEventListener("click", async () => {
    const ok = await A.confirmDialog(on
      ? { title: "把課程牆收起來？", message: "外面的人會看不到課程，研究員的「課程」變回「交易分享」。設定都會留著。", confirmText: "收起來" }
      : { title: "對外開放課程牆？", message: nolink ? `有 ${nolink} 門課還沒放付款連結，會顯示「即將開放」、不能買。` : "任何人都看得到，按解鎖就會到 Whop 付款。", confirmText: "開放" });
    if (ok) tryPut({ on: !on, items }, on ? "已收起來" : "課程牆開放了");
  });
  const move = (i, d) => {
    const next = [...items];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    tryPut({ on, items: next }, "順序已更新");
  };
  $("#coursesBox").replaceChildren(
    el("div", { class: "panel cw-top" },
      el("div", null, el("p", { id: "cwState", text: state }),
        el("p", { class: "small muted", text: "付款後網站還不會自動打開課程內容，先到 Whop 看訂單。" })),
      el("div", { class: "cw-acts" },
        el("a", { class: "btn", href: "/courses", target: "_blank", rel: "noopener" }, icon("ext"), "看公開頁"),
        el("button", { class: "btn", type: "button", id: "cwAdd", disabled: items.length >= COURSE_MAX, onclick: () => edit(null) }, icon("plus"), "新增課程"), toggle)),
    el("div", { class: "wall", id: "cwList" }, ...items.map((c, i) => el("div", { class: "cw-cell" }, wallCard(c, i, { dead: true }),
      el("div", { class: "cw-tools" },
        el("button", { class: "btn sm", type: "button", "aria-label": `編輯 ${c.title}`, onclick: () => edit(c) }, icon("edit"), "編輯"),
        el("span", { class: "grow" }),
        el("button", { class: "btn sm", type: "button", "aria-label": `${c.title} 往前`, disabled: i === 0, text: "往前", onclick: () => move(i, -1) }),
        el("button", { class: "btn sm", type: "button", "aria-label": `${c.title} 往後`, disabled: i === items.length - 1, text: "往後", onclick: () => move(i, 1) }))))));
}

function edit(c) {
  const v = c || { id: Date.now().toString(36), kind: "paid", tone: "basic", cover: "", coverSub: "", title: "", desc: "", price: "", currency: "TWD", payUrl: "" };
  const input = (k, max, attrs = {}) => el("input", { class: "input", type: "text", maxlength: String(max), value: String(v[k] ?? ""), id: `cw-${k}`, ...attrs });
  const select = (k, opts) => { const s = el("select", { class: "input", id: `cw-${k}` }, ...Object.entries(opts).map(([a, b]) => el("option", { value: a, text: b }))); s.value = v[k]; return s; };
  const f = {
    title: input("title", 40), cover: input("cover", 12), coverSub: input("coverSub", 20), desc: el("textarea", { class: "textarea", rows: "3", maxlength: "120", id: "cw-desc" }),
    tone: select("tone", TONES), price: input("price", 7, { inputmode: "numeric" }), currency: select("currency", CURRENCIES), payUrl: input("payUrl", 300, { inputmode: "url", placeholder: "https://whop.com/checkout/…" }),
  };
  f.desc.value = v.desc;
  const field = (label, node, hint) => el("label", { class: "field" }, el("span", { class: "label", text: label }), node, hint ? el("div", { class: "hint", text: hint }) : null);
  const paid = v.kind === "paid";
  const err = el("div", { class: "form-error", role: "alert", hidden: true });
  const save = el("button", { class: "btn primary", type: "button", id: "cwSave", text: "儲存" });
  const m = A.modal({
    title: c ? "編輯課程" : "新增課程",
    body: el("div", null,
      field("課程名稱", f.title),
      el("div", { class: "cw-two" }, field("封面大字", f.cover, "最多 12 個字，越短越有力"), field("封面小字", f.coverSub)),
      field("說明", f.desc),
      field("顏色", f.tone),
      paid ? el("div", { class: "cw-two" }, field("價格", f.price), field("幣別", f.currency)) : null,
      paid ? field("Whop 付款連結", f.payUrl, "空白的話會顯示「即將開放」。這裡的價格只是顯示用，實際扣款照 Whop 上設定的，兩邊要一樣。") : null,
      err),
    actions: [
      c && paid ? el("button", { class: "btn danger", type: "button", style: { marginRight: "auto" }, onclick: async () => {
        if (!(await A.confirmDialog({ title: "刪除這門課？", message: `「${c.title}」的卡片會拿掉，Whop 上的商品不受影響。`, confirmText: "刪除", danger: true }))) return;
        m.close();
        tryPut({ on: data.on, items: data.items.filter((x) => x.id !== c.id) }, "已刪除");
      } }, icon("trash"), "刪除") : null,
      el("button", { class: "btn", type: "button", text: "取消", onclick: () => m.close() }), save].filter(Boolean),
  });
  save.addEventListener("click", async () => {
    const next = { ...v, sample: false };
    for (const k of Object.keys(f)) next[k] = f[k].value.trim();
    if (paid && next.payUrl && !payUrlOk(next.payUrl)) { err.textContent = "付款連結要是 https://whop.com/ 開頭的網址"; err.hidden = false; return; }
    next.price = Number(String(next.price).replace(/,/g, ""));
    A.setBusy(save, true, "儲存中…");
    try {
      await put({ on: data.on, items: c ? data.items.map((x) => (x.id === c.id ? next : x)) : [...data.items, next] }, "已儲存");
      m.close();
    } catch (e) {
      A.setBusy(save, false);
      err.textContent = e.message;
      err.hidden = false;
    }
  });
}

// 活動：Discord 抽獎（server/admin/giveaways.js、server/lib/giveaway.js）
// 建立 → 機器人在選的頻道貼抽獎訊息和「參加抽獎」按鈕；進行中可以改獎品、名額、時間（Discord 訊息跟著改）、現在就開獎、取消
import * as A from "../core/index.js";
const { el, $, api, icon } = A;
import { fail, loadingBox } from "./common.js";

let data = null; // { giveaways, discord: { configured, guildId }, channels }
let loaded = false;
let editing = null;

export async function loadEvents() {
  if (!loaded) $("#gwTableBox").replaceChildren(loadingBox());
  try {
    data = await api("/api/admin/giveaways");
    loaded = true;
    render();
  } catch (e) {
    fail(e);
  }
}

const WEEK = "日一二三四五六";
const pad = (n) => String(n).padStart(2, "0");
const when = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const toInput = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const STATUS = { open: ["進行中", "good"], drawing: ["開獎中", ""], drawn: ["已開獎", ""], cancelled: ["已取消", "warn"] };

function render() {
  const list = data.giveaways || [];
  $("#cEvents").textContent = list.filter((g) => g.status === "open").length || "";
  renderChannels();
  const box = $("#gwTableBox");
  if (!list.length) {
    box.replaceChildren(el("div", { class: "empty" }, el("h2", { text: "還沒有辦過抽獎" }),
      el("p", { class: "small", style: { marginTop: "6px" }, text: "在右邊填好獎品和開獎時間、選頻道，按下去就會貼到 Discord。網站首頁也會出現活動橫幅。" })));
    return;
  }
  box.replaceChildren(el("div", { class: "table-wrap" },
    el("table", { class: "table stack" },
      el("thead", null, el("tr", null, el("th", { text: "活動" }), el("th", { text: "開獎" }), el("th", { text: "參加" }), el("th", { text: "狀態" }), el("th", null, el("span", { class: "sr-only", text: "操作" })))),
      el("tbody", null, list.map((g) => {
        const st = STATUS[g.status] || [g.status, ""];
        const open = g.status === "open";
        return el("tr", { "data-gw": g.id },
          el("td", { "data-label": "活動" }, el("b", { text: g.title }),
            el("div", { class: "small", text: `獎品：${g.prize || "還沒填"}｜${g.winners} 名` }),
            g.winnerNames?.length ? el("div", { class: "small", text: `得獎：${g.winnerNames.join("、")}` }) : null,
            g.url ? el("a", { class: "small", href: g.url, target: "_blank", rel: "noopener", text: "打開 Discord 訊息" }) : null),
          el("td", { "data-label": "開獎" }, el("span", { class: "num", text: when(g.drawn_at || g.ends_at) })),
          el("td", { "data-label": "參加" }, el("b", { class: "num", text: String(g.entries || 0) }), " 人"),
          el("td", { "data-label": "狀態" }, el("span", { class: "pill " + st[1] }, el("span", { class: "dot" }), st[0])),
          el("td", null, open ? el("div", { class: "actions" },
            el("button", { class: "btn sm", type: "button", onclick: () => startEdit(g) }, icon("edit"), "修改"),
            el("button", { class: "btn sm", type: "button", text: "現在開獎", onclick: () => drawNow(g) }),
            el("button", { class: "btn sm ghost danger", type: "button", text: "取消", onclick: () => cancel(g) })) : null));
      })))));
}

function renderChannels() {
  const sel = $("#gwChannel");
  const keep = sel.value;
  const chans = data.channels || [];
  sel.replaceChildren(el("option", { value: "", text: chans.length ? "選一個頻道" : "讀不到頻道" }),
    ...chans.map((c) => el("option", { value: c.id, text: c.category ? `${c.category}／#${c.name}` : `#${c.name}` })));
  if (keep) sel.value = keep;
  $("#gwHint").textContent = !data.discord.configured ? "Discord 機器人還沒設定，沒辦法辦抽獎。"
    : "Discord 所有人都能按「參加抽獎」，一人一次。時間到後幾分鐘內自動開獎，在同一個頻道標記得獎者。";
}

function resetForm() {
  editing = null;
  $("#gwFormTitle").textContent = "辦一場抽獎";
  $("#gwSave").textContent = "貼到 Discord 開始抽獎";
  $("#gwCancelEdit").hidden = true;
  $("#gwChannelRow").hidden = false;
  $("#gwPrize").value = ""; $("#gwNote").value = "";
}

function startEdit(g) {
  editing = g;
  $("#gwFormTitle").textContent = "修改抽獎";
  $("#gwSave").textContent = "儲存，Discord 訊息一起改";
  $("#gwCancelEdit").hidden = false;
  $("#gwChannelRow").hidden = true;
  $("#gwTitle").value = g.title; $("#gwPrize").value = g.prize || ""; $("#gwNote").value = g.note || "";
  $("#gwWinners").value = g.winners; $("#gwEnds").value = toInput(g.ends_at);
  $("#gwFormBox").scrollIntoView({ block: "start", behavior: A.reduceMotion() ? "auto" : "smooth" });
  $("#gwPrize").focus({ preventScroll: true });
}

async function drawNow(g) {
  const ok = await A.confirmDialog({ title: "現在就開獎？", message: `「${g.title}」目前 ${g.entries || 0} 人參加，會馬上抽出 ${g.winners} 位，在 Discord 公布並標記得獎者。開獎後不能重來。`, confirmText: "開獎", cancelText: "先不要" });
  if (!ok) return;
  try {
    data = await api("/api/admin/giveaways", { method: "POST", body: { id: g.id, action: "draw" } });
    render();
    const r = data.result;
    A.toast(r?.winners?.length ? `開獎了，抽出 ${r.winners.length} 位${r.announced ? "，已在 Discord 公布" : "，但 Discord 公布失敗"}` : "開獎了，但沒有人參加");
  } catch (e) { fail(e); }
}

async function cancel(g) {
  const ok = await A.confirmDialog({ title: "取消這場抽獎", message: `「${g.title}」的 Discord 訊息會改成已取消，按鈕關掉，不會抽出得獎者。`, confirmText: "取消抽獎", cancelText: "先不要", danger: true });
  if (!ok) return;
  try {
    data = await api("/api/admin/giveaways", { method: "POST", body: { id: g.id, action: "cancel" } });
    if (editing?.id === g.id) resetForm();
    render();
    A.toast("已取消");
  } catch (e) { fail(e); }
}

$("#gwCancelEdit").addEventListener("click", resetForm);
$("#gwSave").addEventListener("click", async () => {
  const btn = $("#gwSave");
  const title = $("#gwTitle").value.trim();
  const ends = $("#gwEnds").value;
  if (!title) return A.toast("要填活動名稱", "err");
  if (!ends) return A.toast("要選開獎時間", "err");
  const body = { title, prize: $("#gwPrize").value, note: $("#gwNote").value, winners: Number($("#gwWinners").value), endsAt: new Date(ends).toISOString() };
  if (!editing && !$("#gwChannel").value) return A.toast("要選貼在哪個頻道", "err");
  A.setBusy(btn, true, editing ? "儲存中…" : "貼到 Discord…");
  try {
    if (editing) data = await api("/api/admin/giveaways", { method: "PATCH", body: { id: editing.id, ...body } });
    else data = await api("/api/admin/giveaways", { method: "POST", body: { ...body, channelId: $("#gwChannel").value } });
    A.setBusy(btn, false);
    A.toast(editing ? "已儲存，Discord 訊息也改了" : `抽獎開始了，${when(body.endsAt)} 開獎`);
    resetForm();
    render();
  } catch (e) {
    A.setBusy(btn, false);
    fail(e);
  }
});

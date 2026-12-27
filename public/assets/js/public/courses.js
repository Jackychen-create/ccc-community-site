// 課程牆公開頁（/courses，不用登入）。還沒開放時，管理員登入過的瀏覽器看得到預覽
import { $, el, api } from "../core/index.js";
import { renderWall } from "../shared/wall.js";

const box = $("#wallBox");
const note = (title, text, btn) => box.replaceChildren(el("div", { class: "wall-empty" }, el("h2", { text: title }), el("p", { text }), btn));

async function load() {
  let wall;
  try {
    wall = await api("/api/courses");
  } catch {
    return note("讀不到課程", "請稍後再試。", el("button", { class: "btn", type: "button", text: "重新整理", onclick: load }));
  }
  if (!wall.items.length) return note("課程還在準備", "開放後會放在這一頁。", el("a", { class: "btn", href: "/", text: "回首頁" }));
  $("#wallSub").textContent = wall.preview ? "還沒對外開放，現在只有管理員看得到。" : "";
  renderWall(box, wall);
}
load();

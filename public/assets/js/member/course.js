// 交易分享（v1.37.0，取代系統分享）：右欄小卡、#/course 分頁
// 後台標成「交易分享」的影片，加入就能看，沒有解鎖排程；伺服器在 /api/course 整理好
import { $, el, api, icons, fmtDur } from "../core/index.js";
import { state, SITE } from "./state.js";
import { showPage } from "./views.js";
import { md, isWatched } from "./format.js";
import { renderWall } from "../shared/wall.js";
import { statusOf, coverThumb, emptyBox, skelRow } from "./widgets.js";

export async function loadCourse() {
  try {
    state.course = await api("/api/course");
  } catch {
    state.course = null;
  }
  renderCoursePanel();
  if (state.course?.items && !$("#courseView").hidden) renderCourse();
  return state.course;
}

// 右欄：最新一部交易分享（還沒有就不顯示）
function renderCoursePanel() {
  const items = state.course?.items || [];
  const box = $("#coursePanel");
  if (!items.length) return (box.hidden = true);
  const latest = items[0];
  box.hidden = false;
  box.replaceChildren(
    el("div", { class: "panel-head", style: { padding: "14px 18px" } },
      el("h2", { text: "交易分享" }),
      el("span", { class: "small muted num", text: `${items.length} 部` })),
    el("div", { class: "course-mini" },
      el("a", { class: "course-latest", href: latest.locked ? "#/course/share" : `#/v/${latest.id}` },
        el("span", { class: "grow" },
          el("div", { class: "small muted", text: `最新・${md(latest.published_at)}` }),
          el("div", { class: "vtitle", text: latest.title })),
        latest.locked ? null : el("span", { class: "dl", html: icons.play })),
      el("a", { class: "btn block", href: "#/course/share" }, "看全部交易分享"))
  );
}

// #/course：課程牆有開放（或管理員預覽）就是課程牆，不然照舊是交易分享清單
export async function openCourse() {
  if (!state.wall) await loadWall();
  if (!wallOn()) return openShare();
  showPage("wallView", { nav: "course", title: `課程｜${SITE}` });
  $("#wallSub").textContent = state.wall.preview ? "還沒對外開放，現在只有管理員看得到。" : "";
  const paint = () => renderWall($("#wallBox"), state.wall, { share: "#/course/share", progress: sharePct() });
  paint();
  await loadCourse();
  paint();
}
export const wallOn = () => !!state.wall?.items?.length;
export async function loadWall() {
  try {
    state.wall = await api("/api/courses");
  } catch {
    state.wall = { on: false, items: [] }; // 讀不到就照舊顯示交易分享
  }
  $("#navCourse").textContent = wallOn() ? "課程" : "交易分享";
  $("#courseBack").href = wallOn() ? "#/course" : "#/";
  $("#courseBack").lastElementChild.textContent = wallOn() ? "課程" : "直播紀錄";
  return state.wall;
}
// 交易分享看完幾成（卡片下面那條）
function sharePct() {
  const items = state.course?.items || [];
  return items.length ? Math.round((items.filter(isWatched).length / items.length) * 100) : 0;
}

export async function openShare() {
  showPage("courseView", { nav: "course", title: `交易分享｜${SITE}` });
  if (state.course?.items) renderCourse();
  else $("#courseList").replaceChildren(skelRow());
  await loadCourse();
  if (!state.course) $("#courseList").replaceChildren(emptyBox("讀不到交易分享", "請稍後再試。", openShare));
}

function renderCourse() {
  const items = state.course?.items;
  if (!items) return;
  $("#courseCount").textContent = items.length ? String(items.length) : "";
  if (!items.length) return $("#courseList").replaceChildren(el("div", { class: "empty-share" },
    el("p", { class: "empty-share-t", text: "還沒有交易分享" }),
    el("p", { class: "small muted", text: "上架之後會出現在這裡，加入的研究員都看得到。" })));
  $("#courseList").replaceChildren(...items.map((v) => {
    const body = el("span", { class: "vmain" }, coverThumb(v, { locked: !!v.locked }), el("span", { class: "vtext" },
      el("div", { class: "vtitle" }, (v.hosts || []).length ? el("span", { class: "host", text: v.hosts.join("・") }) : null, " ", el("span", { class: "course-title", text: v.title })),
      v.description && !v.locked ? el("div", { class: "vdesc", text: v.description }) : null,
      !v.locked && v.duration_sec ? el("div", { class: "vm" }, el("span", { text: fmtDur(v.duration_sec) })) : null));
    const kids = [
      el("span", { class: "vdate" }, md(v.published_at)),
      body,
      el("span", { class: "vfig r" + (v.duration_sec && !v.locked ? "" : " dim"), text: v.duration_sec && !v.locked ? fmtDur(v.duration_sec) : "—" }),
      el("span", { class: "vfig r" + (v.attachment_count ? "" : " dim"), text: v.attachment_count ? String(v.attachment_count) : "—" }),
      el("span", { class: "r" }, v.locked ? el("a", { class: "btn sm", href: "#/plans", text: "訂閱月費" }) : statusOf(v)),
    ];
    const cls = "vrow course-row" + (v.locked ? " locked static" : "");
    return v.locked ? el("div", { class: cls }, ...kids) : el("a", { class: cls, href: `#/v/${v.id}` }, ...kids);
  }));
}

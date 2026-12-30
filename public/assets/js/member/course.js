// 交易系統分享（v1.37.0 交易分享，v1.44.0 改名）：右欄小卡、#/course 分頁
// v1.44.0：直播紀錄（交易系統）#/system-live 也用這一頁；兩個都先鎖起來，顯示「暫時未公開」（rules.js 的 SECTION_LOCKS）
// 後台標成「交易分享」的影片，加入就能看，沒有解鎖排程；伺服器在 /api/course 整理好
import { $, el, api, icons, fmtDur } from "../core/index.js";
import { state, SITE } from "./state.js";
import { showPage } from "./views.js";
import { md } from "./format.js";
import { statusOf, coverThumb, emptyBox, skelRow } from "./widgets.js";
import { SECTION_LOCKS, SECTION_NAMES } from "../shared/rules.js";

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
  if (SECTION_LOCKS.tradeShare || !items.length) return (box.hidden = true);
  const latest = items[0];
  box.hidden = false;
  box.replaceChildren(
    el("div", { class: "panel-head", style: { padding: "14px 18px" } },
      el("h2", { text: "交易系統分享" }),
      el("span", { class: "small muted num", text: `${items.length} 部` })),
    el("div", { class: "course-mini" },
      el("a", { class: "course-latest", href: latest.locked ? "#/course" : `#/v/${latest.id}` },
        el("span", { class: "grow" },
          el("div", { class: "small muted", text: `最新・${md(latest.published_at)}` }),
          el("div", { class: "vtitle", text: latest.title })),
        latest.locked ? null : el("span", { class: "dl", html: icons.play })),
      el("a", { class: "btn block", href: "#/course" }, "看全部交易系統分享"))
  );
}

// 暫時未公開的欄位：鎖頭＋一句話
function showHidden(nav, name) {
  showPage("courseView", { nav, title: `${name}｜${SITE}` });
  $("#courseTitle").textContent = name;
  $("#courseCount").textContent = "";
  $("#courseSub").textContent = "";
  $("#courseList").replaceChildren(el("div", { class: "empty-share section-hidden" },
    el("span", { class: "section-lock", "aria-hidden": "true", html: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>' }),
    el("p", { class: "empty-share-t", text: "暫時未公開" })));
}

export function openSystemLive() {
  showHidden("system", SECTION_NAMES.liveSystem);
}

export async function openCourse() {
  if (SECTION_LOCKS.tradeShare) return showHidden("course", SECTION_NAMES.tradeShare);
  showPage("courseView", { nav: "course", title: `交易系統分享｜${SITE}` });
  $("#courseTitle").textContent = SECTION_NAMES.tradeShare;
  $("#courseSub").textContent = "CCC、X 的交易系統分享，加入就能看。";
  if (state.course?.items) renderCourse();
  else $("#courseList").replaceChildren(skelRow());
  await loadCourse();
  if (!state.course) $("#courseList").replaceChildren(emptyBox("讀不到交易系統分享", "請稍後再試。", openCourse));
}

function renderCourse() {
  const items = state.course?.items;
  if (!items) return;
  $("#courseCount").textContent = items.length ? String(items.length) : "";
  if (!items.length) return $("#courseList").replaceChildren(el("div", { class: "empty-share" },
    el("p", { class: "empty-share-t", text: "還沒有交易系統分享" }),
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

// 課程牆的畫面（v1.44.0）：研究員專區 #/course、公開頁 /courses、後台預覽共用
import { el, icons } from "../core/index.js";
import { priceText, courseState } from "./courses.js";

const NS = "http://www.w3.org/2000/svg";
const svg = (tag, attrs, ...kids) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};
// 同一門課每次畫出來都一樣
function seeded(id) {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}
// 封面圖樣：盤面上真的看得到的四種東西
const ART = {
  // 價位成交量：右邊一排長短不一的橫條
  profile(r) {
    const a = 0.25 + r() * 0.2, b = 0.62 + r() * 0.15;
    return Array.from({ length: 30 }, (_, i) => {
      const y = i / 29;
      const w = 40 + 250 * Math.exp(-((y - a) ** 2) / 0.012) * (0.75 + r() * 0.25) + 170 * Math.exp(-((y - b) ** 2) / 0.02) * (0.7 + r() * 0.3) + r() * 26;
      return svg("rect", { x: 640 - w, y: 6 + i * 11.7, width: w, height: 8, opacity: (0.2 + (w / 330) * 0.7).toFixed(2) });
    });
  },
  // 一排 K 棒，最後一根衝出去又收回來
  wick(r) {
    let p = 250;
    const out = [];
    for (let i = 0; i < 13; i++) {
      const o = p, last = i === 11;
      p = Math.max(120, Math.min(300, p - 13 + (r() - 0.5) * 46));
      if (last) p = o + 40;
      const top = Math.min(o, p), h = Math.max(7, Math.abs(o - p)), x = 300 + i * 26;
      out.push(svg("rect", { x: x + 6, y: last ? 28 : top - 8 - r() * 16, width: 2.5, height: last ? top + h - 10 : h + 20 + r() * 20, opacity: last ? 1 : 0.5 }));
      out.push(svg("rect", { x, y: top, width: 14, height: h, opacity: last ? 1 : 0.5 }));
    }
    out.push(svg("line", { x1: 290, x2: 640, y1: 104, y2: 104, stroke: "currentColor", "stroke-width": 1.5, "stroke-dasharray": "5 7", opacity: 0.55 }));
    return out;
  },
  // 掛單熱圖：一格一格的明暗，中間一道亮牆突然斷掉
  heat(r) {
    const out = [];
    for (let y = 0; y < 15; y++) for (let x = 0; x < 20; x++) {
      const wall = y === 4 && x < 13;
      const o = wall ? 0.95 : Math.max(0, r() * 0.42 - 0.08 - Math.abs(y - 8) * 0.012);
      if (o > 0.05) out.push(svg("rect", { x: 270 + x * 19, y: 6 + y * 24, width: 18, height: wall ? 16 : 23, opacity: o.toFixed(2) }));
    }
    return out;
  },
  // 走完的一天：一條價格線和下面的量
  day(r) {
    let y = 210;
    const pts = [];
    const out = [];
    for (let i = 0; i <= 48; i++) {
      y = Math.max(50, Math.min(260, y + (r() - 0.54) * 38));
      pts.push(`${270 + i * 8},${y.toFixed(1)}`);
      const h = 10 + (Math.abs(i - 24) / 24) ** 2 * 50 + r() * 22;
      out.push(svg("rect", { x: 268 + i * 8, y: 354 - h, width: 5, height: h, opacity: 0.35 }));
    }
    out.push(svg("polyline", { points: pts.join(" "), fill: "none", stroke: "currentColor", "stroke-width": 3, "stroke-linejoin": "round" }));
    return out;
  },
};
const ART_KEYS = Object.keys(ART);

export function coverArt(c, i = 0) {
  const s = svg("svg", { viewBox: "0 0 640 360", preserveAspectRatio: "xMaxYMid slice", fill: "currentColor", "aria-hidden": "true" });
  s.append(...ART[ART_KEYS[i % ART_KEYS.length]](seeded(c.id)));
  // 字數多就小一點，封面大字不換行
  const n = [...c.cover].length;
  const big = el("div", { class: "wall-big", text: c.cover });
  big.style.setProperty("--n", String(Math.max(3, n)));
  return el("div", { class: "wall-cover" }, el("div", { class: "wall-art" }, s),
    el("div", { class: "wall-words" },
      big,
      c.coverSub ? el("div", { class: "wall-small", text: c.coverSub }) : null));
}

export function wallCard(c, i, { share = "/lab#/course/share", progress = null, dead = false } = {}) {
  const st = courseState(c);
  const cover = coverArt(c, i);
  if (st !== "open") cover.append(el("div", { class: "wall-lock" }, el("span", { html: icons.lock }), el("b", { text: st === "buy" ? `以 ${priceText(c)} 解鎖` : priceText(c) }), st === "soon" ? el("span", { class: "wall-soon", text: "即將開放" }) : null));
  const kids = [cover, el("div", { class: "wall-body" },
    el("h2", { text: c.title }),
    c.desc ? el("p", { text: c.desc }) : null,
    st === "open" && progress !== null ? el("div", { class: "wall-bar", role: "img", "aria-label": `看完 ${progress}%` }, el("i", { style: { width: `${progress}%` } }), el("span", { class: "num", text: `${progress}%` })) : null,
    c.sample ? el("span", { class: "wall-sample", text: "範例" }) : null)];
  const cls = `wall-card tone-${c.tone} is-${st}`;
  if (dead || st === "soon") return el("article", { class: cls }, ...kids);
  // 解鎖：直接到 Whop 付款頁
  return el("a", { class: cls, href: st === "open" ? share : c.payUrl, rel: st === "buy" ? "noopener" : null }, ...kids);
}

export function renderWall(box, wall, opts) {
  box.replaceChildren(el("div", { class: "wall" }, ...wall.items.map((c, i) => wallCard(c, i, opts))));
}

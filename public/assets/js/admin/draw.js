// 直播開獎畫面（/draw.html?id=抽獎編號）：只有主要管理員能開
// 按「開獎」→ 伺服器真的開獎（Discord 公布、標記得獎者）→ 畫面跑名字 → 一個一個揭曉伺服器抽出的得獎者
import { sb } from "../core/config.js";
import { api } from "../core/api.js";

const $ = (s) => document.querySelector(s);
const id = Number(new URLSearchParams(location.search).get("id"));
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
let names = [], g = null, busy = false;

function msg(t) { const m = $("#msg"); m.textContent = t; m.hidden = !t; }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pick = () => names[Math.floor(Math.random() * names.length)] || "研究員";

function renderInfo(entries) {
  $("#title").textContent = g.title;
  $("#prize").replaceChildren();
  const p = $("#prize");
  p.append("獎品　"); const b = document.createElement("b"); b.textContent = g.prize || "獎品稍後公布"; p.append(b, `　·　${g.winners} 位`);
  $("#meta").innerHTML = "";
  const n = document.createElement("span"); n.className = "num"; n.textContent = String(entries);
  $("#meta").append("共 ", n, " 位在 Discord 按了參加");
}

async function load() {
  const { data } = await sb.auth.getSession();
  if (!data.session) return location.replace("/lab?next=admin");
  if (!id) return msg("網址少了抽獎編號：請從後台「活動」打開直播開獎畫面");
  try {
    const r = await api(`/api/admin/giveaways?entries=${id}`);
    g = r.giveaway; names = r.names;
    renderInfo(names.length);
    if (g.status !== "open") { await reveal(r.winnerNames, true); document.body.classList.add("done"); $("#name").textContent = g.status === "drawn" ? "已開獎" : "這場已取消"; }
  } catch (e) { msg(e.status === 403 ? "只有主要管理員能開這個畫面" : e.message || "讀不到抽獎"); $("#go").disabled = true; }
}

async function roll(ms) {
  const reel = $("#reel"); reel.classList.add("rolling"); reel.classList.remove("hit");
  if (calm || names.length < 2) { await wait(400); reel.classList.remove("rolling"); return; }
  const end = Date.now() + ms; let gap = 45;
  while (Date.now() < end) { $("#name").textContent = pick(); await wait(gap); if (end - Date.now() < 1200) gap = Math.min(260, gap * 1.18); }
  reel.classList.remove("rolling");
}

async function reveal(list, instant = false) {
  const ol = $("#winners"); ol.replaceChildren();
  for (const [i, w] of list.entries()) {
    if (!instant) await roll(i === 0 ? 4200 : 2600);
    const reel = $("#reel"); $("#name").textContent = w; reel.classList.add("hit");
    const li = document.createElement("li"); li.textContent = w; ol.append(li);
    if (!instant) await wait(1400);
  }
}

async function go() {
  if (busy || !g || g.status !== "open") return;
  busy = true; $("#go").disabled = true; msg("");
  try {
    const r = await api("/api/admin/giveaways", { method: "POST", body: { id, action: "draw" } });
    const mine = r.giveaways.find((x) => x.id === id) || {};
    g.status = "drawn";
    const winners = mine.winnerNames || [];
    if (!winners.length) { $("#name").textContent = "這次沒有人參加"; document.body.classList.add("done"); return; }
    await reveal(winners);
    $("#name").textContent = "恭喜！";
    document.body.classList.add("done");
    if (r.result && !r.result.announced) msg("Discord 公布失敗，請到抽獎頻道手動公布");
  } catch (e) { msg(e.message || "開獎失敗"); $("#go").disabled = false; }
  busy = false;
}

$("#go").addEventListener("click", go);
addEventListener("keydown", (e) => { if (e.code === "Space" && !e.repeat) { e.preventDefault(); go(); } });

// 落雪
(function snow() {
  if (calm) return;
  const c = $("#snow"), ctx = c.getContext("2d"); let w, h; const fl = [];
  const size = () => { const d = Math.min(2, devicePixelRatio || 1); w = innerWidth; h = innerHeight; c.width = w * d; c.height = h * d; ctx.setTransform(d, 0, 0, d, 0, 0);
    const n = Math.round(Math.min(160, w * h / 12000)); while (fl.length < n) fl.push(mk(true)); fl.length = n; };
  const mk = (any) => ({ x: Math.random() * w, y: any ? Math.random() * h : -8, r: .8 + Math.random() * 2.4, v: .3 + Math.random() * .8, s: Math.random() * 6.28, a: .2 + Math.random() * .55 });
  size(); addEventListener("resize", size);
  (function tick() {
    requestAnimationFrame(tick);
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < fl.length; i++) {
      const f = fl[i]; f.y += f.v; f.s += .012; f.x += Math.sin(f.s) * .35;
      if (f.y > h + 8) fl[i] = mk(false);
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fillStyle = `rgba(245,242,232,${f.a})`; ctx.fill();
    }
  })();
})();

load();

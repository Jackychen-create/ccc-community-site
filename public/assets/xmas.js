// 聖誕節裝飾和活動橫幅（介紹頁、實驗室培訓房共用，不靠其他程式）
//   每年 12/1–12/26（台灣時間）：html 加 data-season="xmas"，很淡的落雪、品牌旁一顆星
//   有抽獎（/api/event）：頁首下面一條橫幅，進行中顯示獎品、倒數、參加人數和「到 Discord 參加」，開獎後 3 天顯示得獎者
//   測試可以用網址 ?season=xmas 強制打開
(function () {
  var root = document.documentElement;
  var now = new Date(Date.now() + 8 * 3600e3); // 台灣時間
  var forced = /[?&]season=xmas\b/.test(location.search);
  var season = forced || (now.getUTCMonth() === 11 && now.getUTCDate() <= 26);
  if (season) root.setAttribute("data-season", "xmas");

  function ready(fn) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn); else fn(); }
  function h(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  var pad = function (n) { return String(n).padStart(2, "0"); };
  function whenTW(iso) {
    var d = new Date(Date.parse(iso) + 8 * 3600e3);
    return (d.getUTCMonth() + 1) + "/" + d.getUTCDate() + "（" + "日一二三四五六"[d.getUTCDay()] + "）" + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes());
  }
  function left(ms) {
    if (ms <= 0) return "開獎中";
    var m = Math.floor(ms / 60000), d = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60), mm = m % 60;
    return d > 0 ? "還有 " + d + " 天 " + hh + " 小時" : hh > 0 ? "還有 " + hh + " 小時 " + mm + " 分" : "還有 " + Math.max(1, mm) + " 分鐘";
  }

  function snow() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var c = h("canvas", "xmas-snow"); c.setAttribute("aria-hidden", "true");
    document.body.prepend(c);
    var ctx = c.getContext("2d"), w = 0, hgt = 0, dpr = Math.min(2, window.devicePixelRatio || 1), flakes = [];
    var light = root.getAttribute("data-theme") === "paper";
    function size() {
      w = innerWidth; hgt = innerHeight; c.width = w * dpr; c.height = hgt * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round(Math.min(70, w * hgt / 22000));
      while (flakes.length < n) flakes.push(flake(true));
      flakes.length = n;
    }
    function flake(any) { return { x: Math.random() * w, y: any ? Math.random() * hgt : -6, r: .6 + Math.random() * 1.6, v: .18 + Math.random() * .45, s: Math.random() * 6.28, a: .18 + Math.random() * .35 }; }
    size(); addEventListener("resize", size);
    var last = 0;
    function tick(t) {
      requestAnimationFrame(tick);
      if (document.hidden || t - last < 33) return; // 約 30 fps 就夠
      last = t;
      ctx.clearRect(0, 0, w, hgt);
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        f.y += f.v; f.s += .012; f.x += Math.sin(f.s) * .25;
        if (f.y > hgt + 6) flakes[i] = f = flake(false);
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283);
        ctx.fillStyle = light ? "rgba(120,110,95," + f.a + ")" : "rgba(240,236,226," + f.a + ")";
        ctx.fill();
      }
    }
    requestAnimationFrame(tick);
  }

  function star() {
    var b = document.querySelector(".topbar .brand, header.top .brand");
    if (!b || b.querySelector(".xmas-star")) return;
    var s = h("span", "xmas-star", "✦"); s.setAttribute("aria-hidden", "true");
    b.appendChild(s);
  }

  function banner(ev) {
    if (!ev || document.querySelector(".xmas-bar")) return;
    var bar = h("aside", "xmas-bar"); bar.setAttribute("aria-label", "活動");
    var inn = h("div", "xmas-bar-in"); bar.appendChild(inn);
    inn.appendChild(h("span", "xmas-seg ttl", ev.title));
    var open = ev.status === "open";
    if (open) {
      if (ev.prize) { var p = h("span", "xmas-seg prize muted"); p.textContent = "獎品：" + ev.prize + "（" + ev.winners + " 位）"; inn.appendChild(p); }
      var t = h("span", "xmas-seg"); t.appendChild(h("span", "num", whenTW(ev.endsAt))); t.appendChild(document.createTextNode(" 開獎"));
      var cd = h("span", "muted", ""); t.appendChild(document.createTextNode("　")); t.appendChild(cd); inn.appendChild(t);
      cd.className = "muted xmas-left";
      var tickCd = function () { document.querySelectorAll(".xmas-left").forEach(function (x) { x.textContent = left(Date.parse(ev.endsAt) - Date.now()); }); };
      setTimeout(tickCd, 0); setInterval(tickCd, 30000);
      var n = h("span", "xmas-seg muted"); n.appendChild(document.createTextNode("已經 ")); n.appendChild(h("span", "num", String(ev.entries || 0))); n.appendChild(document.createTextNode(" 人參加")); inn.appendChild(n);
      if (ev.url) { var a = h("a", "go", "到 Discord 按參加 →"); a.href = ev.url; a.target = "_blank"; a.rel = "noopener"; inn.appendChild(a); }
    } else {
      var w = ev.winnerNames || [];
      inn.appendChild(h("span", "xmas-seg muted", "開獎了！共 " + (ev.entries || 0) + " 人參加"));
      if (w.length) { var ws = h("span", "xmas-seg"); ws.textContent = "恭喜 " + w.join("、"); inn.appendChild(ws); }
      if (ev.url) { var a2 = h("a", "go", "看開獎結果 →"); a2.href = ev.url; a2.target = "_blank"; a2.rel = "noopener"; inn.appendChild(a2); }
    }
    // 實驗室培訓房有兩個頁首（登入前、登入後），每個下面都放一條；倒數用同一個計時器更新
    var heads = document.querySelectorAll("body > header.top, header.topbar");
    if (!heads.length) return document.body.prepend(bar);
    heads.forEach(function (hd, i) {
      var b = i ? bar.cloneNode(true) : bar;
      hd.parentNode.insertBefore(b, hd.nextSibling);
    });
  }

  // 直播預告：7 天內的下一場（/api/event 的 live），倒數到開播，開播後 3 小時顯示「直播中」
  function liveBar(lv) {
    if (!lv || document.querySelector(".xmas-live")) return;
    var bar = h("aside", "xmas-bar xmas-live"); bar.setAttribute("aria-label", "直播預告");
    var inn = h("div", "xmas-bar-in"); bar.appendChild(inn);
    var t = h("span", "xmas-seg ttl live-dot"); t.textContent = lv.title; inn.appendChild(t);
    var w = h("span", "xmas-seg"); w.appendChild(h("span", "num", whenTW(lv.startsAt))); w.appendChild(document.createTextNode(" Discord 直播")); inn.appendChild(w);
    var cd = h("span", "xmas-seg muted xmas-live-left"); inn.appendChild(cd);
    var note = h("span", "xmas-seg muted", "完整錄影和講義研究員專屬"); inn.appendChild(note);
    var tick = function () {
      var ms = Date.parse(lv.startsAt) - Date.now();
      document.querySelectorAll(".xmas-live-left").forEach(function (x) { x.textContent = ms > 0 ? left(ms).replace("開獎中", "") : "直播中"; });
      document.querySelectorAll(".xmas-live .live-dot").forEach(function (x) { x.classList.toggle("on", ms <= 0); });
    };
    var heads = document.querySelectorAll("body > header.top, header.topbar");
    if (!heads.length) document.body.prepend(bar);
    heads.forEach(function (hd, i) { var b = i ? bar.cloneNode(true) : bar; var after = hd.nextElementSibling && hd.nextElementSibling.classList.contains("xmas-bar") ? hd.nextElementSibling : hd; after.parentNode.insertBefore(b, after.nextSibling); });
    tick(); setInterval(tick, 30000);
  }

  ready(function () {
    if (season) { snow(); star(); }
    fetch("/api/event", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.event) banner(j.event); if (j && j.live) liveBar(j.live); })
      .catch(function () {});
  });
})();

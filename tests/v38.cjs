// 執行方式：npm test（會自動開模擬伺服器）
// v1.38.10：大影片分段上傳。某一段斷線只重傳那一段；一開始就完全連不上才說是 CORS
const { chromium } = require("playwright");
const path = require("path");
const BASE = "http://localhost:4321";
const VIDEO = path.join(__dirname, "fixtures", "live.webm"); // 約 3.5 MB，模擬伺服器每段 64 KB
const FONT_CSS = ["noto-sans-tc/400","noto-sans-tc/500","noto-sans-tc/700","sofia-sans-semi-condensed/500","sofia-sans-semi-condensed/600","sofia-sans-semi-condensed/700"].map((f) => `@import url("${BASE}/__fonts/${f}.css");`).join("\n");
const out = []; const check = (n, ok, d = "") => out.push(`${ok ? "PASS" : "FAIL"}  ${n}${d ? "  — " + d : ""}`);
const errs = [];

(async () => {
  const b = await chromium.launch();
  const ctx = async () => {
    const c = await b.newContext({ viewport: { width: 1280, height: 900 } });
    await c.addInitScript(() => { window.__cccPartMin = 1024 * 1024; try { localStorage.setItem("tutorialOffered", "true"); localStorage.setItem("seenVersion", "\"9.9.9\""); } catch {} });
    await c.route(/fonts\.googleapis\.com/, (r) => r.fulfill({ contentType: "text/css", body: FONT_CSS }));
    const p = await c.newPage(); p.on("pageerror", (e) => errs.push(e.message));
    return [c, p];
  };
  const login = async (p) => { await p.goto(BASE + "/"); await p.waitForSelector("#email", { state: "visible" }); await p.fill("#email", "boss@gmail.com"); await p.fill("#password", "password1"); await p.click("#authSubmit"); await p.waitForSelector("#appView:not([hidden])"); await p.goto(BASE + "/admin#videos"); await p.waitForSelector("#videoTableBox table"); await p.waitForTimeout(400); for (let i = 0; i < 4 && (await p.locator(".modal-back").count()); i++) { await p.keyboard.press("Escape"); await p.waitForTimeout(250); } };
  const logOf = async (p) => (await (await p.request.get(BASE + "/__log")).json());

  // 1. 分段上傳，第 2 段第一次斷線 → 只重傳第 2 段，最後合併成一支草稿
  {
    const [c, p] = await ctx();
    await login(p); await logOf(p);
    await p.setInputFiles("#videoInput", VIDEO);
    await p.waitForSelector(".upload");
    await p.waitForSelector(".modal:has-text('上傳完成')", { timeout: 60000 });
    const log = await logOf(p);
    const parts = log.filter((l) => /^PUT \/r2\/video\/.*partNumber=/.test(l));
    const n = (k) => parts.filter((l) => l.includes(`partNumber=${k}&`)).length;
    const want = Math.ceil(require("fs").statSync(VIDEO).size / (64 * 1024));
    check("大影片分段上傳（每段各自直傳 R2）", n(1) === 1 && parts.length >= want, `${parts.length} 次 / ${want} 段`);
    check("第 2 段斷線後只重傳那一段", n(2) === 2 && n(3) === 1, `第 2 段 ${n(2)} 次`);
    check("全部傳完才合併", log.some((l) => l.startsWith("POST /api/admin/upload-multipart")) && !log.some((l) => /^PUT \/r2\/video\/[^?]*$/.test(l)));
    check("合併後建成草稿", log.some((l) => l.startsWith("POST /api/admin/videos")));
    await c.close();
  }

  // 2. 第一段就完全送不出去 → 提示 CORS（不是「傳到一半斷線」）
  {
    const [c, p] = await ctx();
    await c.route(/\/r2\/video\/.*partNumber=/, (r) => r.abort("failed"));
    await login(p);
    await p.setInputFiles("#videoInput", VIDEO);
    await p.waitForSelector(".upload.is-fail", { timeout: 20000 });
    const msg = await p.textContent(".upload.is-fail .up-msg");
    check("完全連不上：說是 CORS 設定", msg.includes("CORS"), msg);
    check("失敗時有「重新上傳」", (await p.locator(".upload.is-fail .btn:has-text('重新上傳')").count()) === 1);
    await p.waitForTimeout(500);
    check("失敗後跟 R2 說放棄這次上傳", (await logOf(p)).some((l) => l.startsWith("POST /api/admin/upload-multipart")));
    await c.close();
  }

  // 3. 傳到一半一直斷 → 說「傳到一半連線斷了」，不是 CORS
  {
    const [c, p] = await ctx();
    await c.addInitScript(() => { window.__cccRetryFast = true; });
    let ok = 0;
    await c.route(/\/r2\/video\/.*partNumber=/, (r) => (ok++ < 3 ? r.continue() : r.abort("failed")));
    await login(p);
    await p.setInputFiles("#videoInput", VIDEO);
    await p.waitForSelector(".upload.is-fail", { timeout: 30000 });
    const msg = await p.textContent(".upload.is-fail .up-msg");
    check("傳到一半斷線：不說是 CORS", msg.includes("連線斷了") && !msg.includes("CORS"), msg);
    await c.close();
  }

  // 4. v1.38.14：最後一段 R2 回 200 卻沒記到（合併時說缺 1 段）→ 只補傳那一段，再合併成功
  {
    const [c, p] = await ctx();
    const want = Math.ceil(require("fs").statSync(VIDEO).size / (64 * 1024));
    let lost = false;
    await c.route(/\/r2\/video\/.*partNumber=/, (r) => {
      if (!lost && r.request().url().includes(`partNumber=${want}&`)) { lost = true; return r.fulfill({ status: 200, body: "" }); }
      return r.continue();
    });
    await login(p); await logOf(p);
    await p.setInputFiles("#videoInput", VIDEO);
    await p.waitForSelector(".modal:has-text('上傳完成'), .upload.is-fail", { timeout: 60000 });
    const failed = await p.locator(".upload.is-fail").count();
    const log = await logOf(p);
    const last = log.filter((l) => l.startsWith("PUT /r2/video/") && l.includes(`partNumber=${want}&`)).length;
    const first = log.filter((l) => l.startsWith("PUT /r2/video/") && l.includes("partNumber=1&")).length;
    check("合併時缺一段：自動補傳後上傳成功", lost && !failed, failed ? await p.textContent(".upload.is-fail .up-msg") : "");
    check("只補傳缺的那一段", last === 1 && first === 1, `最後一段送到伺服器 ${last} 次、第 1 段 ${first} 次`);
    await c.close();
  }

  check("沒有頁面錯誤", !errs.length, errs.join(" | "));
  console.log(out.join("\n")); await b.close();
})().catch((e) => { console.log(out.join("\n")); console.log("TEST CRASHED:", e.message); process.exit(1); });

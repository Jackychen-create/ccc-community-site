// 執行方式：npm test（會自動開模擬伺服器）
// v1.44.0：課程牆（後台編輯、開放前後誰看得到、解鎖到 Whop）
const { chromium } = require("playwright");
const BASE = "http://localhost:4321";
const FONT_CSS = ["noto-sans-tc/400","noto-sans-tc/500","noto-sans-tc/700","sofia-sans-semi-condensed/500","sofia-sans-semi-condensed/600","sofia-sans-semi-condensed/700"].map((f) => `@import url("${BASE}/__fonts/${f}.css");`).join("\n");
const out = []; const check = (n, ok, d = "") => out.push(`${ok ? "PASS" : "FAIL"}  ${n}${d ? "  — " + d : ""}`);
const errs = [];
const SHOTS = require("path").join(__dirname, "output", "shots");
(async () => {
  const b = await chromium.launch();
  const ctx = async (vp = { width: 1280, height: 900 }) => {
    const c = await b.newContext({ viewport: vp, reducedMotion: "reduce" });
    await c.addInitScript(() => { try { localStorage.setItem("tutorialOffered", "true"); localStorage.setItem("seenVersion", "\"9.9.9\""); } catch {} });
    await c.route(/fonts\.googleapis\.com/, (r) => r.fulfill({ contentType: "text/css", body: FONT_CSS }));
    await c.route(/whop\.com/, (r) => r.fulfill({ contentType: "text/html", body: "<h1>Whop</h1>" }));
    const p = await c.newPage(); p.on("pageerror", (e) => errs.push(e.message)); return [c, p];
  };
  const [c, p] = await ctx();
  await p.goto(BASE + "/courses"); await p.waitForSelector(".wall-empty");
  check("沒開放：公開頁只說還在準備", /還在準備/.test(await p.innerText("#wallBox")) && !(await p.locator(".wall-card").count()));
  await p.goto(BASE + "/"); await p.waitForSelector("#email", { state: "visible" });
  await p.fill("#email", "boss@gmail.com"); await p.fill("#password", "password1"); await p.click("#authSubmit");
  await p.waitForSelector("#appView:not([hidden])");
  await p.goto(BASE + "/admin#courses"); await p.waitForSelector("#cwList .wall-card");
  check("後台：六張範例卡、還有範例不能開放", (await p.locator("#cwList .wall-card").count()) === 6 && (await p.isDisabled("#cwToggle")) && /5 張範例/.test(await p.innerText("#cwState")));
  await p.screenshot({ path: `${SHOTS}/v41-admin.png`, fullPage: true });
  await p.goto(BASE + "/#/course"); await p.waitForSelector("#wallView .wall-card");
  check("管理員在研究員專區看得到預覽、導覽變成「課程」", /只有管理員看得到/.test(await p.innerText("#wallSub")) && (await p.innerText("#navCourse")) === "課程");
  await p.screenshot({ path: `${SHOTS}/v41-wall.png`, fullPage: true });
  await p.click('#wallView a.is-open'); await p.waitForSelector("#courseView:not([hidden])");
  check("免費的交易分享點進去是原本的清單、返回到課程", (await p.innerText("#courseBack")).trim() === "課程" && /交易分享/.test(await p.innerText("#courseView h1")));
  // 刪掉後面四張範例，把第一張改成真的
  await p.goto(BASE + "/admin#courses"); await p.waitForSelector("#cwList .wall-card");
  for (let n = 5; n > 1; n--) {
    await p.locator('#cwList .cw-cell').nth(n).locator('button:has-text("編輯")').click();
    await p.click('.modal button:has-text("刪除")'); await p.locator('.modal button:has-text("刪除")').last().click();
    await p.waitForFunction((k) => document.querySelectorAll("#cwList .cw-cell").length === k, n);
  }
  await p.locator('#cwList .cw-cell').nth(1).locator('button:has-text("編輯")').click();
  await p.fill("#cw-title", "假突破實戰班"); await p.fill("#cw-cover", "假突破"); await p.fill("#cw-price", "2,980"); await p.fill("#cw-payUrl", "https://evil.com/x");
  await p.click("#cwSave");
  check("後台：不是 Whop 的付款連結擋下來", /whop\.com/.test(await p.innerText(".modal .form-error")));
  await p.fill("#cw-payUrl", "https://whop.com/checkout/plan_test"); await p.click("#cwSave");
  await p.waitForFunction(() => !document.querySelector("#cwToggle").disabled);
  await p.click("#cwToggle"); await p.click('.modal button:has-text("開放")');
  await p.waitForFunction(() => /已對外開放/.test(document.querySelector("#cwState").textContent));
  await c.close();
  const [c2, q] = await ctx({ width: 390, height: 844 });
  await q.goto(BASE + "/courses"); await q.waitForSelector(".wall-card.is-buy");
  check("開放後：沒登入也看得到、有價格", /以 NT\$2,980 解鎖/.test(await q.innerText(".wall-card.is-buy")));
  check("手機不會左右捲", await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await q.screenshot({ path: `${SHOTS}/v41-phone.png`, fullPage: true });
  await q.click(".wall-card.is-buy"); await q.waitForURL(/whop\.com/);
  check("按解鎖直接到 Whop 付款頁", q.url() === "https://whop.com/checkout/plan_test");
  await c2.close();
  await b.close();
  for (const e of errs) out.push("FAIL  頁面錯誤  — " + e);
  console.log(out.join("\n"));
})().catch((e) => { console.log(out.join("\n")); console.log("TEST CRASHED", e.message); process.exit(1); });

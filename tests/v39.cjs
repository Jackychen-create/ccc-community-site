// 執行方式：npm test（會自動開模擬伺服器）
// v1.39.0：聖誕節裝飾、活動橫幅、後台「活動」（Discord 抽獎）
const { chromium } = require("playwright");
const BASE = "http://localhost:4321";
const FONT_CSS = ["noto-sans-tc/400","noto-sans-tc/500","noto-sans-tc/700","sofia-sans-semi-condensed/500","sofia-sans-semi-condensed/600","sofia-sans-semi-condensed/700"].map((f) => `@import url("${BASE}/__fonts/${f}.css");`).join("\n");
const out = []; const check = (n, ok, d = "") => out.push(`${ok ? "PASS" : "FAIL"}  ${n}${d ? "  — " + d : ""}`);
const errs = [];
const SHOTS = require("path").join(__dirname, "output", "shots");

(async () => {
  const b = await chromium.launch();
  const ctx = async (vp = { width: 1280, height: 900 }) => {
    const c = await b.newContext({ viewport: vp });
    await c.addInitScript(() => { try { localStorage.setItem("tutorialOffered", "true"); localStorage.setItem("seenVersion", "\"9.9.9\""); } catch {} });
    await c.route(/fonts\.googleapis\.com/, (r) => r.fulfill({ contentType: "text/css", body: FONT_CSS }));
    const p = await c.newPage(); p.on("pageerror", (e) => errs.push(e.message));
    return [c, p];
  };
  const closeModals = async (p) => { for (let i = 0; i < 4 && (await p.locator(".modal-back").count()); i++) { await p.keyboard.press("Escape"); await p.waitForTimeout(250); } };

  // 1. 實驗室登入頁：聖誕節（?season=xmas 強制打開）落雪、星、活動橫幅
  {
    const [c, p] = await ctx();
    await p.goto(BASE + "/?season=xmas");
    await p.waitForSelector(".xmas-bar:visible");
    check("聖誕節：html 加上 data-season", (await p.getAttribute("html", "data-season")) === "xmas");
    check("落雪畫在最底層、不擋點擊", await p.evaluate(() => { const c = document.querySelector(".xmas-snow"); return !!c && getComputedStyle(c).pointerEvents === "none"; }));
    check("品牌旁有星", (await p.locator(".xmas-star").count()) >= 1);
    const t = await p.locator(".xmas-bar:visible").first().innerText();
    check("橫幅：活動名稱、獎品、開獎時間、人數、倒數", /CCC 聖誕抽獎/.test(t) && /OnPlan X 一個月/.test(t) && /開獎/.test(t) && /42/.test(t) && /還有/.test(t), t.replace(/\n/g, " "));
    check("橫幅：到 Discord 參加的連結", /discord\.com\/channels\//.test(await p.locator(".xmas-bar:visible").locator("a.go").first().getAttribute("href")));
    await p.screenshot({ path: `${SHOTS}/v39-lab-login.png` });
    await c.close();
  }
  // 2. 手機：橫幅不擠出橫向捲動
  {
    const [c, p] = await ctx({ width: 375, height: 812 });
    await p.goto(BASE + "/?season=xmas");
    await p.waitForSelector(".xmas-bar:visible");
    check("手機：沒有橫向捲動", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await p.screenshot({ path: `${SHOTS}/v39-lab-mobile.png` });
    await c.close();
  }
  // 3. 介紹頁也有橫幅
  {
    const [c, p] = await ctx();
    await p.goto(BASE + "/start/index.html");
    await p.waitForSelector(".xmas-bar:visible");
    check("介紹頁：頁首下面有活動橫幅", (await p.locator("header.top + .xmas-bar").count()) === 1);
    await p.screenshot({ path: `${SHOTS}/v39-intro.png` });
    await c.close();
  }
  // 4. 後台「活動」：列出、辦一場、現在開獎
  {
    const [c, p] = await ctx();
    await p.goto(BASE + "/"); await p.waitForSelector("#email", { state: "visible" });
    await p.fill("#email", "boss@gmail.com"); await p.fill("#password", "password1"); await p.click("#authSubmit");
    await p.waitForSelector("#appView:not([hidden])");
    await p.goto(BASE + "/admin#events"); await p.waitForSelector("#gwTableBox table"); await p.waitForTimeout(300); await closeModals(p);
    check("後台：側欄有「活動」，列出進行中的抽獎", (await p.locator('.nav a[data-view="events"]').count()) === 1 && /CCC 聖誕抽獎/.test(await p.innerText("#gwTableBox")));
    check("後台：頻道下拉有文字頻道", /活動／#抽獎/.test(await p.innerText("#gwChannel")));
    await p.screenshot({ path: `${SHOTS}/v39-admin-events.png` });
    await p.fill("#gwTitle", "跨年加碼抽"); await p.fill("#gwPrize", "100 USDT"); await p.selectOption("#gwChannel", "800000000000000009");
    await p.fill("#gwEnds", "2027-01-01T00:00");
    await p.click("#gwSave");
    await p.waitForSelector("#gwTableBox :text('跨年加碼抽')");
    check("後台：辦一場新的抽獎", true);
    p.once("dialog", (d) => d.accept());
    await p.locator('tr[data-gw="1"] button:has-text("現在開獎")').click();
    await p.locator(".modal button:has-text('開獎')").click();
    await p.waitForSelector('tr[data-gw="1"] :text("已開獎")');
    check("後台：現在開獎後顯示得獎者", /研究員A/.test(await p.innerText('tr[data-gw="1"]')));
    // v1.40.0：Discord 佈置
    await p.waitForSelector("#dsPreview li");
    check("Discord 佈置：預覽整理清單", /研究員-專屬公告 → 📢｜研究員專屬公告/.test(await p.innerText("#dsPreview")));
    await p.click("#dsXmas"); await p.locator(".modal button:has-text('開始')").click();
    await p.waitForSelector("#dsResult:has-text('聖誕活動')");
    check("Discord 佈置：開聖誕後按鈕變成可以改回去", await p.isEnabled("#dsRevert") && !(await p.isEnabled("#dsXmas")));
    await c.close();
  }

  await b.close();
  for (const e of errs) out.push("FAIL  頁面錯誤  — " + e);
  console.log(out.join("\n"));
})().catch((e) => { console.log("TEST CRASHED", e.message); process.exit(1); });

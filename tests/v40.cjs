// 執行方式：npm test（會自動開模擬伺服器）
// v1.42.0：網站直播預告列、後台「直播開獎畫面」（跑名字、揭曉得獎者、同步 Discord 開獎）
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
    const p = await c.newPage(); p.on("pageerror", (e) => errs.push(e.message)); return [c, p];
  };
  {
    const [c, p] = await ctx();
    await p.goto(BASE + "/?season=xmas"); await p.waitForSelector(".xmas-live:visible");
    const t = await p.locator(".xmas-live:visible").first().innerText();
    check("網站：直播預告列（主題、時間、Discord、倒數、研究員專屬）", /訂單流3 VWAP/.test(t) && /Discord 直播/.test(t) && /還有/.test(t) && /研究員專屬/.test(t), t.replace(/\n/g, " "));
    check("網站：抽獎橫幅還在、直播列接在下面", (await p.locator(".xmas-bar:visible + .xmas-live:visible").count()) >= 1);
    await p.screenshot({ path: `${SHOTS}/v40-live-bar.png` });
    await c.close();
  }
  {
    const [c, p] = await ctx({ width: 1920, height: 1080 });
    await p.goto(BASE + "/"); await p.waitForSelector("#email", { state: "visible" });
    await p.fill("#email", "boss@gmail.com"); await p.fill("#password", "password1"); await p.click("#authSubmit");
    await p.waitForSelector("#appView:not([hidden])");
    await p.goto(BASE + "/admin#events"); await p.waitForSelector('#gwTableBox a:has-text("直播開獎畫面")');
    check("後台：每場進行中的抽獎有「直播開獎畫面」", /\/draw\.html\?id=1$/.test(await p.locator('#gwTableBox a:has-text("直播開獎畫面")').first().getAttribute("href")));
    await p.goto(BASE + "/draw.html?id=1"); await p.waitForSelector("#meta .num");
    check("開獎畫面：活動名稱、獎品、參加人數", (await p.innerText("#title")) === "CCC 聖誕抽獎" && /OnPlan X 一個月/.test(await p.innerText("#prize")) && (await p.innerText("#meta .num")) === "5");
    await p.screenshot({ path: `${SHOTS}/v40-draw-before.png` });
    await p.keyboard.press("Space");
    await p.waitForSelector("body.done", { timeout: 15000 });
    check("開獎畫面：空白鍵開獎、揭曉伺服器抽出的得獎者", (await p.innerText("#winners")).includes("研究員A"));
    await p.screenshot({ path: `${SHOTS}/v40-draw-after.png` });
    await p.reload(); await p.waitForSelector("body.done");
    check("開獎畫面：已開獎的再打開直接顯示結果、不能再開", (await p.innerText("#winners")).includes("研究員A") && !(await p.isVisible("#go")));
    await c.close();
  }
  await b.close();
  for (const e of errs) out.push("FAIL  頁面錯誤  — " + e);
  console.log(out.join("\n"));
})().catch((e) => { console.log("TEST CRASHED", e.message); process.exit(1); });

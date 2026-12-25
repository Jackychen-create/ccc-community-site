// 登入門檻（v1.43.0）：每人每一輪任一間交易所達到門檻，這一輪剩下的時間和下一輪都能用網站
import assert from "node:assert/strict";
import { gateStatus, isGateOn, gateGap, gateReached, GATE_USDT, SITE_TIER } from "../public/assets/js/shared/rules.js";
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name + "：" + e.message); } }

const gate = { from: "2026-12-25", usdt: 10000 };
// 10/16 加入：一輪 10/16～11/15、11/16～12/15、12/16～1/15、1/16～2/15…
const anchor = "2026-10-16";
const st = (today, vols = {}, override = null) => gateStatus({ anchor, today, amountsOf: (s) => vols[s] || {}, override, gate });

test("沒設日期、還沒到開始那天 → 門檻不算開著", () => {
  assert.equal(isGateOn({ from: null }, "2026-12-25"), false);
  assert.equal(isGateOn(gate, "2026-12-24"), false);
  assert.equal(isGateOn(gate, "2026-12-25"), true);
  assert.equal(GATE_USDT, 10000);
});

test("開始那天所在的那一輪照舊能用，到這一輪結束", () => {
  const s = st("2026-12-25");
  assert.equal(s.tier, SITE_TIER);
  assert.equal(s.until, "2027-01-15");
  assert.equal(s.gate.reached, false);
});

test("那一輪沒達到 → 下一輪鎖起來", () => {
  const s = st("2027-01-20", { "2026-12-16": { Bybit: 9999 } });
  assert.equal(s.tier, 0);
  assert.equal(s.gate.open, false);
  assert.equal(s.until, null);
});

test("那一輪達到 → 下一輪能用；這一輪也達到 → 再多一輪", () => {
  const a = st("2027-01-20", { "2026-12-16": { OKX: 12000 } });
  assert.equal(a.tier, SITE_TIER); assert.equal(a.until, "2027-02-15"); assert.equal(a.gate.reached, false);
  const b = st("2027-01-20", { "2026-12-16": { OKX: 12000 }, "2027-01-16": { BingX: 10000 } });
  assert.equal(b.until, "2027-03-15"); assert.equal(b.gate.reached, true);
});

test("鎖起來之後，這一輪一達到就馬上打開", () => {
  const s = st("2027-01-20", { "2027-01-16": { Bybit: 10000 } });
  assert.equal(s.tier, SITE_TIER);
  assert.equal(s.until, "2027-03-15");
});

test("任一間交易所達到才算，不是加總", () => {
  assert.equal(gateReached({ Bybit: 6000, OKX: 5000 }, 10000), false);
  assert.equal(gateGap({ Bybit: 6000, OKX: 5000 }, 10000), 4000);
  assert.equal(gateGap({}, 10000), 10000);
  assert.equal(gateGap({ OKX: 20000 }, 10000), 0);
});

test("第一輪（剛加入）不用達標", () => {
  const s = gateStatus({ anchor: "2027-01-10", today: "2027-01-20", amountsOf: () => ({}), gate });
  assert.equal(s.tier, SITE_TIER);
  assert.equal(s.until, "2027-02-09");
});

test("管理員手動給的到期前都能用，不限期就一直能用", () => {
  assert.equal(st("2027-01-20", {}, { tier: 2, until: "2027-01-31" }).until, "2027-01-31");
  assert.equal(st("2027-02-01", {}, { tier: 2, until: "2027-01-31" }).tier, 0);
  assert.equal(st("2027-03-01", {}, { tier: 1, until: null }).until, null);
});

test("門檻金額沒設就用預設 1 萬", () => {
  const s = gateStatus({ anchor, today: "2027-01-20", amountsOf: (p) => (p === "2026-12-16" ? { Bybit: 10000 } : {}), gate: { from: "2026-12-25" } });
  assert.equal(s.gate.usdt, 10000); assert.equal(s.tier, SITE_TIER);
});

console.log(`\n${pass} 項通過，${fail} 項失敗`);
if (fail) process.exit(1);

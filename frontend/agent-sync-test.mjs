// Verify Agents lookup <-> Payroll step 4 selected-agent sync.
import { chromium } from "/home/hatch/workspace/pwtest/node_modules/playwright-core/index.mjs";
import { readFileSync, existsSync } from "node:fs";
import { extname, join } from "node:path";
const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const browser = await chromium.launch({ executablePath: exe, args: ["--no-sandbox"] });
const errors = [];
const MIME = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg" };
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.on("pageerror", e => errors.push(String(e).slice(0, 200)));
await page.route("**/*", async route => {
  const url = new URL(route.request().url());
  if (url.hostname === "bsc-testnet-rpc.publicnode.com") {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
      body: route.request().postData() });
    return route.fulfill({ status: 200, contentType: "application/json", body: await r.text() });
  }
  if (url.hostname === "127.0.0.1") {
    const path = join("frontend", url.pathname === "/" ? "index.html" : url.pathname);
    if (existsSync(path)) return route.fulfill({ status: 200,
      contentType: MIME[extname(path)] || "application/octet-stream", body: readFileSync(path) });
  }
  return route.abort();
});
await page.goto("http://127.0.0.1:8791/", { waitUntil: "load", timeout: 60000 });
const state = () => page.evaluate(() => ({
  lookup: document.querySelector("#lookupSelect").value,
  lookupAddr: document.querySelector("#lookupAddr").value,
  pay: document.querySelector("#paySelect").value,
  payAddr: document.querySelector("#payAddr").value,
  payCustomHidden: document.querySelector("#payCustom").hidden,
}));
console.log("default:", await state());
await page.click('#bottomNav [data-nav="agents"]');
await page.selectOption("#lookupSelect", "0x752f4aC8C2aa756010d0034f9FFDDCBa35835D15");
console.log("agents->payroll:", await state());
await page.click('#bottomNav [data-nav="payroll"]');
await page.selectOption("#paySelect", "custom");
await page.fill("#payAddr", "0x1111111111111111111111111111111111111111");
console.log("payroll custom->agents:", await state());
await page.click('#bottomNav [data-nav="agents"]');
await page.selectOption("#lookupSelect", "custom");
await page.fill("#lookupAddr", "0x2222222222222222222222222222222222222222");
console.log("agents custom->payroll:", await state());
await page.click('#bottomNav [data-nav="payroll"]');
await page.selectOption("#paySelect", "0xCe9607ad0a40bd37D06C93cDCAe6FB80E9Cb69DF");
await page.fill("#payAmt", "250");
console.log("back to tester:", await state());
// Empty Step 4 -> run to Agents, pick preset -> auto-return to Payroll.
await page.selectOption("#paySelect", "custom");
await page.fill("#payAmt", "250");
await page.click("#execBtn");
await page.waitForTimeout(600);
console.log("empty step4 view:", await page.evaluate(() =>
  document.querySelector(".view.active").id + " focus=" + document.activeElement.id));
await page.selectOption("#lookupSelect", "0xCe9607ad0a40bd37D06C93cDCAe6FB80E9Cb69DF");
await page.waitForTimeout(600);
console.log("after pick view:", await page.evaluate(() =>
  document.querySelector(".view.active").id + " focus=" + document.activeElement.id), await state());
// Empty Step 4 -> Agents custom valid address -> auto-return.
await page.selectOption("#paySelect", "custom");
await page.click("#execBtn");
await page.waitForTimeout(600);
await page.fill("#lookupAddr", "0x3333333333333333333333333333333333333333");
await page.waitForTimeout(1200);
console.log("after custom view:", await page.evaluate(() =>
  document.querySelector(".view.active").id), await state());
await page.selectOption("#paySelect", "0xCe9607ad0a40bd37D06C93cDCAe6FB80E9Cb69DF");
await page.fill("#importContract", "0x4287B2F2cA581fd7dcB1601E2409a69f1BED0FB9");
await page.click("#importBtn");
await page.waitForFunction(() =>
  localStorage.getItem("ritualpay.myContract") === "0x4287B2F2cA581fd7dcB1601E2409a69f1BED0FB9",
  null, { timeout: 30000 });
console.log("imported contract:", await page.evaluate(() => localStorage.getItem("ritualpay.myContract")));
await page.evaluate(() => document.querySelector("#paySelect").scrollIntoView({ block: "center" }));
await page.waitForTimeout(600);
await page.screenshot({ path: "frontend/screenshots/agent-sync-payroll-mobile.png" });
console.log("ERRORS:", errors.length ? errors : "none");
await browser.close();

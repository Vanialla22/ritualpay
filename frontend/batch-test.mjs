// Verify Step 4b batch pay UI validation (no wallet, no tx).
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
await page.goto("http://127.0.0.1:8792/", { waitUntil: "load", timeout: 60000 });
await page.click('#bottomNav [data-nav="payroll"]');
await page.fill("#batchList", "0x752f4aC8C2aa756010d0034f9FFDDCBa35835D15, 250");
await page.click("#batchBtn");
await page.waitForTimeout(800);
console.log("one row toast:", await page.evaluate(() => document.querySelector("#toast")?.textContent));
await page.fill("#batchList", "bukan-alamat, 250\n0xCe9607ad0a40bd37D06C93cDCAe6FB80E9Cb69DF, 250");
await page.click("#batchBtn");
await page.waitForTimeout(800);
console.log("bad line toast:", await page.evaluate(() => document.querySelector("#toast")?.textContent));
await page.fill("#batchList",
  "0x752f4aC8C2aa756010d0034f9FFDDCBa35835D15, 250\n0xCe9607ad0a40bd37D06C93cDCAe6FB80E9Cb69DF, 250");
await page.click("#batchBtn");
await page.waitForTimeout(1500);
console.log("valid rows toast:", await page.evaluate(() => document.querySelector("#toast")?.textContent));
await page.screenshot({ path: "frontend/screenshots/batch-pay-mobile.png", fullPage: true });
console.log("page errors:", errors.length, errors);
await browser.close();

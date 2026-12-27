// Local verification: real Chromium viewport + mock injected wallet (read-only).
// VM egress proxy breaks browser->localhost/RPC, so routes are fulfilled by Node:
// static files from disk, BSC RPC forwarded with the same JSON-RPC payload.
import { chromium } from "/home/hatch/workspace/pwtest/node_modules/playwright-core/index.mjs";
import { readFileSync, existsSync } from "node:fs";
import { extname, join } from "node:path";
const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const browser = await chromium.launch({ executablePath: exe, args: ["--no-sandbox"] });
const errors = [];
const MIME = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg" };
async function shot(name, w, h, fn) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on("console", m => { if (m.type() === "error") errors.push(name + ": " + m.text().slice(0, 200)); });
  page.on("pageerror", e => errors.push(name + " pageerror: " + String(e).slice(0, 200)));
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
  await page.addInitScript(() => {
    const acct = "0xCe9607ad0a40bd37D06C93cDCAe6FB80E9Cb69DF";
    window.ethereum = { isMetaMask: true, on() {},
      request: async ({ method }) => {
        if (method === "eth_accounts" || method === "eth_requestAccounts") return [acct];
        if (method === "eth_chainId") return "0x61";
        throw new Error("mock wallet: " + method + " not implemented (no tx in test)");
      } };
  });
  await page.goto("http://127.0.0.1:8791/", { waitUntil: "load", timeout: 60000 });
  await page.waitForTimeout(2500);
  console.log(name, "payCount=", await page.textContent("#payCount"),
              "connect=", await page.textContent("#connectBtn"));
  if (fn) await fn(page);
  await page.screenshot({ path: `frontend/screenshots/${name}.png` });
  await page.close();
}
await shot("ritualpay-onchain-desktop", 1440, 1000);
await shot("ritualpay-onchain-mobile", 390, 844);
await shot("ritualpay-onchain-payroll", 1440, 1400, async page => {
  await page.click('#sideNav [data-nav="payroll"]');
  await page.click("#connectBtn");
  await page.waitForTimeout(8000);
  console.log("after connect:", await page.textContent("#connectBtn"));
  console.log("chainStatus:", (await page.textContent("#chainStatus")).slice(0, 500));
  await page.click('#sideNav [data-nav="agents"]');
  await page.fill("#lookupAddr", "0xCe9607ad0a40bd37D06C93cDCAe6FB80E9Cb69DF");
  await page.click("#lookupBtn");
  await page.waitForTimeout(3000);
  console.log("lookup:", (await page.textContent("#lookupOut")).slice(0, 300));
  await page.click('#sideNav [data-nav="payroll"]'); await page.waitForTimeout(600);
});
console.log("ERRORS:", errors.length ? errors : "none");
await browser.close();

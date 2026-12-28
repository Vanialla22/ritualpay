// Verify premium tx-flow popup: pending recovery after restart + activity restore.
import { chromium } from "/home/hatch/workspace/pwtest/node_modules/playwright-core/index.mjs";
import { readFileSync, existsSync } from "node:fs";
import { extname, join } from "node:path";
const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const browser = await chromium.launch({ executablePath: exe, args: ["--no-sandbox"] });
const errors = [];
const MIME = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg" };
const KNOWN_TX = "0x96fdd4ea69d2347177819f3f97173f06da70ae8aeaf1e71fe5aec50347fdfdbc";

async function pageWith(pendingHash) {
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
  await page.addInitScript(hash => {
    if (hash) localStorage.setItem("ritualpay.pendingTx",
      JSON.stringify({ label: "Pay agent (encrypted)", hash, ts: Date.now() }));
    else localStorage.setItem("ritualpay.timeouts", JSON.stringify({ wallet: 2000 }));
    localStorage.setItem("ritualpay.activity", JSON.stringify([
      { label: "Set encrypted cap", hash: "0xef65dc4e0000000000000000000000000000000000000000000000000000f763", block: 151068102, ts: Date.now() }]));
    window.ethereum = { isMetaMask: true, on() {},
      request: async ({ method, params }) => {
        if (method === "eth_accounts" || method === "eth_requestAccounts")
          return ["0xCe9607ad0a40bd37D06C93cDCAe6FB80E9Cb69DF"];
        if (method === "eth_chainId") return "0x61";
        if (method === "eth_sendTransaction") return new Promise(() => {}); // wallet hangs
        const r = await fetch("https://bsc-testnet-rpc.publicnode.com", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: params || [] }) });
        const j = await r.json();
        if (j.error) throw new Error(j.error.message);
        return j.result;
      } };
  }, pendingHash);
  await page.goto("http://127.0.0.1:8791/", { waitUntil: "load", timeout: 60000 });
  return page;
}

// 1) Pending tx that is already mined -> popup recovers to Confirmed, activity restored.
let page = await pageWith(KNOWN_TX);
await page.waitForSelector("#txFlow.show.success", { timeout: 30000 });
console.log("recovered:", (await page.textContent("#txFlow")).replace(/\s+/g, " ").slice(0, 260));
console.log("activity rows:", await page.locator("#liveActivity .act").count());
await page.screenshot({ path: "frontend/screenshots/txflow-mobile-success.png" });
await page.close();

// 2) Pending tx not mined -> popup stays in waiting state, no close button.
page = await pageWith("0x" + "11".repeat(32));
await page.waitForSelector("#txFlow.show", { timeout: 30000 });
await page.waitForTimeout(2500);
console.log("waiting:", (await page.textContent("#txFlow")).replace(/\s+/g, " ").slice(0, 260));
console.log("close visible while processing:",
  await page.evaluate(() => getComputedStyle(document.querySelector(".tx-close")).display));
await page.screenshot({ path: "frontend/screenshots/txflow-mobile-waiting.png" });
await page.close();

// 3) Wallet hangs -> timeout card with Try again; tapping it retries.
page = await pageWith(null);
await page.click('#bottomNav [data-nav="payroll"]');
await page.click("#deployBtn");
await page.waitForSelector(".tx-action:not([hidden])", { timeout: 30000 });
console.log("timeout card:", (await page.textContent("#txFlow")).replace(/\s+/g, " ").slice(0, 300));
await page.screenshot({ path: "frontend/screenshots/txflow-mobile-timeout.png" });
await page.click(".tx-action");
await page.waitForFunction(() =>
  document.querySelector(".tx-status").textContent.includes("Confirm in your wallet"),
  null, { timeout: 10000 });
console.log("after Try again:", await page.textContent(".tx-status"));
await page.close();

console.log("ERRORS:", errors.length ? errors : "none");
await browser.close();

import { chromium } from "/home/hatch/workspace/pwtest/node_modules/playwright-core/index.mjs";
import { readFileSync, existsSync } from "node:fs";
import { extname, join } from "node:path";
const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const browser = await chromium.launch({ executablePath: exe, args: ["--no-sandbox"] });
const MIME = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg" };
const page = await browser.newPage({ viewport: { width: 430, height: 932 } });
const errors=[]; page.on("console",m=>console.log("console",m.type(),m.text().slice(0,200))); page.on("pageerror",e=>errors.push(String(e).slice(0,200)));
await page.route("**/*", async route => {
  const url = new URL(route.request().url());
  if (url.hostname === "127.0.0.1") {
    const path = join("frontend", url.pathname === "/" ? "index.html" : url.pathname);
    if (existsSync(path)) return route.fulfill({ status: 200, contentType: MIME[extname(path)] || "application/octet-stream", body: readFileSync(path) });
  }
  return route.abort();
});
await page.goto("http://127.0.0.1:8791/", { waitUntil: "load", timeout: 60000 });
await page.waitForTimeout(2000);
await page.evaluate(()=>document.querySelector('[data-nav="payroll"]')?.click());
await page.waitForTimeout(600);
console.log("rows initial", await page.locator("#batchRows .batch-row").count());
await page.locator("#batchRows .batch-row").nth(1).locator(".batch-amt").fill("100"); await page.keyboard.press("Enter"); await page.click("#batchAdd"); await page.click("#batchAdd");
console.log("rows after 3 adds (cap 5)", await page.locator("#batchRows .batch-row").count());
await page.locator("#batchRows .batch-row").nth(4).locator(".batch-del").click();
console.log("rows after delete", await page.locator("#batchRows .batch-row").count());
await page.locator("#batchRows").scrollIntoViewIfNeeded();
await page.waitForTimeout(400);
await page.screenshot({ path: "frontend/screenshots/batch-rows-mobile.png" });
await page.evaluate(()=>{const r=document.querySelectorAll("#batchRows .batch-row");r[1].querySelector(".batch-addr").value="";r[1].querySelector(".batch-amt").value="";r[2].remove();r[3].remove();r[0].querySelector(".batch-amt").value="100";});
await page.click("#batchBtn"); await page.waitForTimeout(6000);
console.log("toast", await page.textContent("#toast"));
await page.screenshot({ path: "frontend/screenshots/batch-single-toast.png" });
await page.click("#toast .toast-action"); await page.waitForTimeout(800);
console.log("paySelect", await page.inputValue("#paySelect"), "payAddr", await page.inputValue("#payAddr"), "payAmt", await page.inputValue("#payAmt"));
console.log("errors", errors.length?errors:"none");
await browser.close();

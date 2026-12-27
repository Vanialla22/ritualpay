// E2E browser test: real Chromium + injected provider backed by Node signer.
// Key stays in Node (mode-600 file), never in page/frontend. Page sees a
// MetaMask-like window.ethereum; signing/sending happens in this harness.
import { chromium } from "/home/hatch/workspace/pwtest/node_modules/playwright-core/index.mjs";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { ethers } from "ethers";

const RPC = "https://bsc-testnet-rpc.publicnode.com";
const provider = new ethers.JsonRpcProvider(RPC);
const key = readFileSync(process.env.HOME + "/.config/ritualpay/demo-employer.key", "utf8").trim();
const wallet = new ethers.Wallet(key.startsWith("0x") ? key : "0x" + key, provider);
const TESTER = "0xCe9607ad0a40bd37D06C93cDCAe6FB80E9Cb69DF";
console.log("employer", wallet.address, "tBNB", ethers.formatEther(await provider.getBalance(wallet.address)));

const sent = [];
async function rpc(method, params) {
  const r = await fetch(RPC, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) { const e = new Error(j.error.message || "rpc error"); e.code = j.error.code; e.data = j.error.data; throw e; }
  return j.result;
}
async function handleRequest(method, params = []) {
  console.log("  wallet req:", method);
  switch (method) {
    case "eth_accounts": case "eth_requestAccounts": return [wallet.address];
    case "eth_chainId": return "0x61";
    case "wallet_switchEthereumChain": case "wallet_addEthereumChain": return null;
    case "eth_sendTransaction": {
      const t = params[0];
      const tx = await wallet.sendTransaction({
        to: t.to || undefined, data: t.data, value: t.value ? BigInt(t.value) : 0n,
        gasLimit: t.gas ? BigInt(t.gas) : undefined,
      });
      sent.push(tx.hash); console.log("  TX sent", tx.hash);
      return tx.hash;
    }
    case "personal_sign": {
      const [msg] = params;
      return wallet.signMessage(ethers.getBytes(msg));
    }
    case "eth_signTypedData_v4": case "eth_signTypedData": {
      const data = typeof params[1] === "string" ? JSON.parse(params[1]) : params[1];
      const { EIP712Domain, ...types } = data.types;
      return wallet.signTypedData(data.domain, types, data.message);
    }
    default: return rpc(method, params);
  }
}

const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const browser = await chromium.launch({ executablePath: exe, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("console", m => { if (["error","warning"].includes(m.type())) console.log("console", m.type(), m.text().slice(0,300)); });
page.on("pageerror", e => { errors.push(String(e)); console.log("PAGEERROR", String(e).slice(0,300)); });

await page.exposeFunction("__walletRequest", async (method, paramsJson) => {
  try { return { ok: true, result: await handleRequest(method, JSON.parse(paramsJson || "[]")) }; }
  catch (e) { return { ok: false, error: { message: e.shortMessage || e.message, code: e.code, data: e.data } }; }
});
const MIME = { ".html":"text/html", ".js":"text/javascript", ".png":"image/png", ".jpg":"image/jpeg", ".wasm":"application/wasm", ".json":"application/json" };
await page.route("**/*", async route => {
  const req = route.request(); const url = new URL(req.url());
  if (url.hostname === "127.0.0.1") {
    const path = join("frontend", url.pathname === "/" ? "index.html" : url.pathname);
    if (existsSync(path)) return route.fulfill({ status: 200, contentType: MIME[extname(path)] || "application/octet-stream", body: readFileSync(path) });
    return route.fulfill({ status: 404, body: "nf" });
  }
  // external (RPC, Zama relayer): forward via Node (proxy-aware)
  try {
    const headers = { ...req.headers() }; delete headers.host; delete headers["content-length"];
    const r = await fetch(url, { method: req.method(), headers,
      body: ["GET","HEAD"].includes(req.method()) ? undefined : req.postDataBuffer() });
    const body = Buffer.from(await r.arrayBuffer());
    const rh = {}; r.headers.forEach((v,k)=>{ if(!["content-encoding","content-length","transfer-encoding"].includes(k)) rh[k]=v; });
    rh["access-control-allow-origin"] = "*";
    rh["access-control-allow-headers"] = "*";
    rh["access-control-allow-methods"] = "*";
    return route.fulfill({ status: r.status, headers: rh, body });
  } catch (e) {
    console.log("route fetch fail", url.hostname, String(e).slice(0,200));
    return route.fulfill({ status: 502, headers: {"access-control-allow-origin":"*"}, body: String(e) });
  }
});
await page.addInitScript((acct) => {
  const listeners = {};
  window.ethereum = { isMetaMask: true,
    on(ev, fn) { (listeners[ev] ||= []).push(fn); },
    removeListener() {},
    request: async ({ method, params }) => {
      const r = await window.__walletRequest(method, JSON.stringify(params || []));
      if (!r.ok) { const e = new Error(r.error.message); e.code = r.error.code; e.data = r.error.data; throw e; }
      return r.result;
    } };
}, wallet.address);

mkdirSync("frontend/screenshots", { recursive: true });
const shot = async n => { await page.screenshot({ path: `frontend/screenshots/demo-${n}.png` }); console.log("shot", n); };
const toastText = () => page.textContent("#toast").catch(()=> "");
const clearToast = () => page.evaluate(()=>{const t=document.querySelector("#toast"); if(t) t.textContent="";});
async function waitToast(substr, timeout=240000) {
  const t0 = Date.now();
  while (Date.now()-t0 < timeout) {
    const t = await toastText();
    if (t && t.includes(substr)) { console.log("toast ok:", t.slice(0,160)); return t; }
    if (t && /failed|rejected|error|⚠/i.test(t) && !/Encrypting|confirm|waiting|sent/i.test(t)) console.log("toast warn:", t.slice(0,200));
    await page.waitForTimeout(1500);
  }
  throw new Error("timeout waiting toast: " + substr + " last=" + await toastText());
}

await page.goto("http://127.0.0.1:8791/", { waitUntil: "load", timeout: 60000 });
await page.waitForTimeout(3000);
console.log("payCount", await page.textContent("#payCount"));
await shot("01-dashboard");

// connect
await page.click("#connectBtn");
await page.waitForTimeout(4000);
console.log("connectBtn", await page.textContent("#connectBtn"));
console.log("chainStatus", (await page.textContent("#chainStatus")).slice(0,400));
await shot("02-connected");

// payroll view
await page.click('#sideNav [data-nav="payroll"]');
await page.waitForTimeout(800);

// step1 deploy own
await clearToast(); await page.click("#deployBtn");
await waitToast("Your RitualPay is live");
await page.waitForTimeout(2000);
console.log("after deploy", (await page.textContent("#chainStatus")).slice(0,400));
await shot("03-deployed");

// step2 wrap 1000
await page.fill("#wrapAmt", "1000");
await clearToast(); await page.click("#wrapBtn");
await waitToast("Funded & authorized");
await page.waitForTimeout(2000);
await shot("04-wrapped");

// step3 cap 500
await page.fill("#capAmt", "500");
await clearToast(); await page.click("#capBtn");
await waitToast("mined block");
await page.waitForTimeout(2000);
console.log("after cap", (await page.textContent("#chainStatus")).slice(0,400));
await shot("05-cap");

// step4 pay tester 250
await page.fill("#payAddr", TESTER);
await page.fill("#payAmt", "250");
await clearToast(); await page.click("#execBtn");
await waitToast("Settled");
await page.waitForTimeout(2000);
console.log("after pay payCount", await page.textContent("#payCount"));
console.log("chainStatus", (await page.textContent("#chainStatus")).slice(0,500));
await shot("06-paid");

// over-cap 900 -> 0
await page.fill("#payAmt", "900");
await clearToast(); await page.click("#execBtn");
await waitToast("Settled");
await page.waitForTimeout(2000);
console.log("after overcap payCount", await page.textContent("#payCount"));
await shot("07-overcap");

// decrypt eye (dashboard)
await page.click('#sideNav [data-nav="dashboard"]');
await page.waitForTimeout(800);
await page.click("#eyeBtn");
await page.waitForTimeout(600);
await shot("08-decrypt-modal");
await clearToast(); await page.click("#signDecrypt");
await waitToast("Decrypted", 240000);
await page.waitForTimeout(1000);
console.log("balanceAmt", await page.textContent("#balanceAmt"));
console.log("balanceSub", await page.textContent("#balanceSub"));
await shot("09-decrypted");

// activity
await page.click('#sideNav [data-nav="activity"]');
await page.waitForTimeout(800);
await shot("10-activity");

const myContract = await page.evaluate(() => localStorage.getItem("ritualpay.myContract"));
const result = { employer: wallet.address, tester: TESTER, myContract, txs: sent,
  payCount: await page.textContent("#payCount"), errors };
console.log("RESULT", JSON.stringify(result, null, 2));
writeFileSync("frontend/e2e-result.json", JSON.stringify(result, null, 2));
await browser.close();

// RitualPay on-chain frontend — BSC testnet (97), Zama FHE, ERC-7984.
// No keys here: every write is signed by the user's injected wallet.
// Canonical contract employer is the demo agent wallet, so a connected
// user who is not that employer deploys their OWN RitualPay instance
// (same bytecode) and becomes its employer. Reads work without a wallet.
import { ethers } from "ethers";
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { web } from "@zama-fhe/sdk/web";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import { RITUALPAY_ABI, RITUALPAY_BYTECODE } from "./ritualpay-artifact.js";

const RPC = "https://bsc-testnet.bnbchain.org";
const CHAIN_ID = 97, CHAIN_HEX = "0x61";
const CANONICAL = "0x9C0D64EcAE4e95e78B91a8Fa40895d355F6Ee1Be"; // v3: batch 2-10 + payslips
const CUSDC = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const USDC = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
const ZERO_HANDLE = "0x" + "0".repeat(64);
const M = 10n ** 6n;
const LS_KEY = "ritualpay.myContract";
const LS_ACTIVITY = "ritualpay.activity";
const LS_PENDING = "ritualpay.pendingTx";

const $ = s => document.querySelector(s);
const short = a => a ? a.slice(0, 6) + "…" + a.slice(-4) : "—";
const lang = () => document.documentElement.lang === "id" ? "id" : "en";
const L = (en, id) => lang() === "id" ? id : en;
const toast = m => window.RP ? window.RP.toast(m) : console.log(m);
const toastAction = (m, label, fn) => window.RP?.toastAction ? window.RP.toastAction(m, label, fn) : toast(m);
const fmt6 = v => (Number(v) / 1e6).toLocaleString(lang() === "id" ? "id-ID" : "en-US",
  { minimumFractionDigits: 2, maximumFractionDigits: 6 });

/* RPC fallback (Vanilla, 31 Dec): one public RPC dying (publicnode
   403) must not take the whole app down. First healthy wins. */
const RPCS = [RPC,
  "https://data-seed-prebsc-1-s1.bnbchain.org:8545",
  "https://data-seed-prebsc-2-s1.bnbchain.org:8545",
  "https://bsc-testnet-dataseed.bnbchain.org"];
/* Single provider with static network: FallbackProvider in browser
   threw "no runners?!" on getBlockNumber (31 Dec). RPC fallback is
   handled by trying RPCS in order for raw reads where needed. */
const readProvider = new ethers.JsonRpcProvider(RPC, CHAIN_ID, { staticNetwork: true });
let ethereum = null, signer = null, account = null, sdk = null;
let myContract = localStorage.getItem(LS_KEY) || null;
const activeContract = () => myContract || CANONICAL;

const ritualRead = () => new ethers.Contract(activeContract(), RITUALPAY_ABI, readProvider);
const cusdcRead = new ethers.Contract(CUSDC, [
  "function isOperator(address,address) view returns(bool)",
  "function confidentialBalanceOf(address) view returns(bytes32)"], readProvider);
const usdcRead = new ethers.Contract(USDC, [
  "function balanceOf(address) view returns(uint256)"], readProvider);

function setStatus(html) { const el = $("#chainStatus"); if (el) el.innerHTML = html; }
function busy(btn, on, label) {
  if (!btn) return;
  if (on) {
    if (!btn.dataset.old) btn.dataset.old = btn.innerHTML;
    btn.disabled = true; btn.style.opacity = ".65"; btn.innerHTML = "⏳ " + label;
  } else {
    btn.disabled = false; btn.style.opacity = "";
    if (btn.dataset.old) { btn.innerHTML = btn.dataset.old; delete btn.dataset.old; }
  }
}
function errText(e) {
  let m = String(e?.shortMessage || e?.reason || e?.message || e);
  const cause = e?.cause?.message || e?.cause || e?.data?.message;
  if (cause && !m.includes(String(cause))) m += " — " + String(cause);
  if (/user rejected|denied|4001/i.test(m)) return L("Signature rejected in wallet", "Tanda tangan ditolak di wallet");
  return m.slice(0, 220);
}
/* ---------- premium transaction flow popup ---------- */
let flowTimer = null, flowStartedAt = 0, flowHideTimer = null;
function ensureTxFlow() {
  let el = $("#txFlow");
  if (el) return el;
  el = document.createElement("div");
  el.id = "txFlow"; el.className = "tx-flow"; el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.innerHTML = `
    <div class="tx-head">
      <div class="tx-icon"><span class="tx-spinner"></span></div>
      <div class="tx-copy">
        <div class="tx-title"></div>
        <div class="tx-status"></div>
        <div class="tx-detail"></div>
      </div>
      <button class="tx-close" type="button" aria-label="Close">×</button>
    </div>
    <div class="tx-steps"><span class="tx-step"></span><span class="tx-step"></span><span class="tx-step"></span><span class="tx-step"></span></div>
    <div class="tx-labels"></div>
    <div class="tx-meta"><span class="tx-elapsed"></span><a target="_blank" rel="noopener" hidden></a></div>
    <button class="tx-action" type="button" hidden></button>`;
  document.body.appendChild(el);
  el.querySelector(".tx-close").addEventListener("click", () => hideTxFlow());
  return el;
}
function hideTxFlow() {
  const el = $("#txFlow"); if (el) el.classList.remove("show");
  clearInterval(flowTimer); flowTimer = null;
  clearTimeout(flowHideTimer); flowHideTimer = null;
}
function timeoutMs(key, def) {
  try {
    const v = JSON.parse(localStorage.getItem("ritualpay.timeouts") || "{}")[key];
    return Number(v) > 0 ? Number(v) : def;
  } catch { return def; }
}
function raceTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(message), { code: "RP_TIMEOUT" })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
const isTimeout = e => e?.code === "RP_TIMEOUT";
function showTxFlow({ title, stage, status, detail = "", hash = null, actionLabel = null, onAction = null }) {
  const el = ensureTxFlow();
  clearTimeout(flowHideTimer); flowHideTimer = null;
  const stageIndex = { prepare: 0, encrypt: 0, wallet: 1, pending: 2, success: 3, error: 2 }[stage] ?? 0;
  el.className = "tx-flow show" + (stage === "success" ? " success" : stage === "error" ? " error" : "");
  el.querySelector(".tx-close").style.display =
    stage === "success" || stage === "error" ? "grid" : "none";
  el.querySelector(".tx-title").textContent = title;
  el.querySelector(".tx-status").textContent = status;
  el.querySelector(".tx-detail").textContent = detail;
  el.querySelector(".tx-icon").innerHTML =
    stage === "success" ? "✓" : stage === "error" ? "!" : '<span class="tx-spinner"></span>';
  const labels = [
    L("Prepare", "Siapkan"), L("Wallet", "Wallet"),
    L("Confirming", "Konfirmasi"), L("Done", "Selesai")];
  el.querySelector(".tx-labels").innerHTML = labels.map((x, i) =>
    `<span class="${i <= stageIndex ? "active" : ""}"></span>`).join("");
  [...el.querySelectorAll(".tx-labels span")].forEach((x, i) => x.textContent = labels[i]);
  [...el.querySelectorAll(".tx-step")].forEach((x, i) => {
    x.className = "tx-step" + (i < stageIndex || stage === "success" ? " done" : i === stageIndex ? " active" : "");
  });
  const link = el.querySelector(".tx-meta a");
  if (hash) {
    link.hidden = false;
    link.href = "https://testnet.bscscan.com/tx/" + hash;
    link.textContent = short(hash) + " · BscScan ↗";
  } else link.hidden = true;
  const action = el.querySelector(".tx-action");
  if (actionLabel && onAction) {
    action.hidden = false;
    action.textContent = actionLabel;
    action.onclick = () => { action.disabled = true; action.textContent = "⏳"; onAction(); };
  } else { action.hidden = true; action.onclick = null; }
  action.disabled = false;
  const elapsed = el.querySelector(".tx-elapsed");
  if (stage === "success" || stage === "error") {
    clearInterval(flowTimer); flowTimer = null;
    elapsed.textContent = stage === "success"
      ? L("Confirmed on BSC testnet", "Terkonfirmasi di BSC testnet")
      : L("No transaction was completed", "Tidak ada transaksi yang selesai");
    if (stage === "success") flowHideTimer = setTimeout(hideTxFlow, 9000);
  } else {
    if (!flowTimer || !flowStartedAt) flowStartedAt = Date.now();
    const tick = () => {
      const s = Math.floor((Date.now() - flowStartedAt) / 1000);
      elapsed.textContent = L(`Processing · ${s}s · keep this page open`, `Memproses · ${s} dtk · jangan tutup halaman ini`);
    };
    tick();
    clearInterval(flowTimer); flowTimer = setInterval(tick, 1000);
  }
}
function resetFlowClock() { flowStartedAt = Date.now(); }

// Explicit gasLimit on every write: wallet eth_estimateGas can hang on
// FHE calls in some mobile wallets (observed OKX, 181s stuck at Wallet).
async function sendTx(label, btn, makeTx) {
  busy(btn, true, label);
  try {
    showTxFlow({
      title: label, stage: "wallet",
      status: L("Confirm in your wallet", "Konfirmasi di wallet kamu"),
      detail: L("Check the network and gas, then approve. Nothing moves until you sign.",
                "Cek jaringan dan gas, lalu setujui. Tidak ada yang bergerak sebelum kamu tanda tangan."),
    });
    const makePromise = Promise.resolve().then(makeTx);
    let tx;
    try {
      tx = await raceTimeout(makePromise, timeoutMs("wallet", 60000),
        L("Wallet timed out after 60s", "Wallet timeout setelah 60 detik"));
    } catch (e) {
      if (isTimeout(e)) {
        // If the abandoned wallet request later broadcasts, record it so it
        // is never a silent duplicate.
        makePromise.then(async lateTx => {
          localStorage.setItem(LS_PENDING, JSON.stringify({ label, hash: lateTx.hash, ts: Date.now() }));
          toast(L("Late wallet transaction sent — check Activity before retrying",
                  "Transaksi wallet yang terlambat terkirim — cek Activity sebelum coba lagi"));
          const rc = await lateTx.wait();
          if (rc.status === 1) addActivity(label, lateTx.hash, rc.blockNumber);
          const p = JSON.parse(localStorage.getItem(LS_PENDING) || "null");
          if (p?.hash === lateTx.hash) localStorage.removeItem(LS_PENDING);
        }).catch(() => {});
        showTxFlow({
          title: label, stage: "error",
          status: L("Wallet timed out — try again", "Wallet timeout — coba lagi"),
          detail: L("No hash yet, so nothing was sent from this attempt. If a wallet popup from this attempt appears later, reject it so you do not pay twice.",
                    "Belum ada hash, jadi percobaan ini belum mengirim apa-apa. Kalau popup wallet dari percobaan ini muncul belakangan, tolak saja biar tidak bayar dobel."),
          actionLabel: L("Try again", "Coba lagi"),
          onAction: () => btn?.click(),
        });
      }
      throw e;
    }
    localStorage.setItem(LS_PENDING, JSON.stringify({ label, hash: tx.hash, ts: Date.now() }));
    showTxFlow({
      title: label, stage: "pending", hash: tx.hash,
      status: L("Transaction submitted — waiting for confirmation",
                "Transaksi terkirim — menunggu konfirmasi"),
      detail: L("BSC testnet is confirming it. Do not tap the button again.",
                "BSC testnet sedang mengonfirmasi. Jangan pencet tombolnya lagi."),
    });
    const waitPromise = tx.wait();
    const showStillPending = () => showTxFlow({
      title: label, stage: "pending", hash: tx.hash,
      status: L("Still confirming — do not resend", "Masih konfirmasi — jangan kirim ulang"),
      detail: L("This transaction is already on its way. Checking again is safe; sending again could pay twice.",
                "Transaksi ini sudah jalan. Cek lagi aman; kirim ulang bisa bayar dobel."),
      actionLabel: L("Check again", "Cek lagi"),
      onAction: async () => {
        const receipt = await readProvider.getTransactionReceipt(tx.hash).catch(() => null);
        toast(receipt
          ? L("Confirmed in block ", "Terkonfirmasi di blok ") + receipt.blockNumber
          : L("Still pending on BSC testnet…", "Masih pending di BSC testnet…"));
        if (!receipt) showStillPending();
      },
    });
    let rc;
    while (true) {
      try {
        rc = await raceTimeout(waitPromise, timeoutMs("pending", 120000), "pending-timeout");
        break;
      } catch (e) {
        if (!isTimeout(e)) throw e;
        showStillPending();
      }
    }
    localStorage.removeItem(LS_PENDING);
    if (rc.status !== 1) throw new Error(label + " reverted");
    showTxFlow({
      title: label, stage: "success", hash: tx.hash,
      status: L("Confirmed ✓", "Terkonfirmasi ✓"),
      detail: L(`Mined in block ${rc.blockNumber}.`, `Masuk blok ${rc.blockNumber}.`),
    });
    addActivity(label, tx.hash, rc.blockNumber);
    return rc;
  } catch (e) {
    if (!isTimeout(e)) showTxFlow({
      title: label, stage: "error",
      status: L("Transaction not completed", "Transaksi tidak selesai"),
      detail: errText(e),
      actionLabel: L("Try again", "Coba lagi"),
      onAction: () => btn?.click(),
    });
    throw e;
  } finally { busy(btn, false); }
}

function loadActivity() {
  try { return JSON.parse(localStorage.getItem(LS_ACTIVITY) || "[]"); }
  catch { return []; }
}
function renderActivity(item, prepend = true) {
  const box = $("#liveActivity"); if (!box) return;
  if (box.querySelector(`[data-hash="${item.hash}"]`)) return;
  const d = document.createElement("div"); d.className = "act"; d.dataset.hash = item.hash;
  d.innerHTML = `<div class="ic ok">✓</div><div><b></b><span><a target="_blank" rel="noopener"></a></span></div><time></time>`;
  d.querySelector("b").textContent = item.label;
  const a = d.querySelector("a");
  a.href = "https://testnet.bscscan.com/tx/" + item.hash;
  a.textContent = item.hash.slice(0, 10) + "…" + item.hash.slice(-4) + " ↗";
  d.querySelector("time").textContent = "#" + item.block;
  if (prepend) box.prepend(d); else box.appendChild(d);
}
function addActivity(label, hash, block) {
  const items = loadActivity().filter(x => x.hash !== hash);
  items.unshift({ label, hash, block, ts: Date.now() });
  localStorage.setItem(LS_ACTIVITY, JSON.stringify(items.slice(0, 20)));
  renderActivity(items[0], true);
}
async function recoverPendingTx() {
  let pending;
  try { pending = JSON.parse(localStorage.getItem(LS_PENDING) || "null"); } catch { pending = null; }
  if (!pending?.hash) return;
  resetFlowClock();
  showTxFlow({
    title: pending.label || L("Transaction", "Transaksi"), stage: "pending", hash: pending.hash,
    status: L("Recovered pending transaction — checking confirmation",
              "Transaksi pending ditemukan — mengecek konfirmasi"),
    detail: L("You restarted the page, so RitualPay picked the transaction back up from this device.",
              "Kamu me-restart halaman, jadi RitualPay mengambil lagi transaksinya dari perangkat ini."),
  });
  for (let i = 0; i < 90; i++) {
    try {
      const rc = await readProvider.getTransactionReceipt(pending.hash);
      if (rc) {
        localStorage.removeItem(LS_PENDING);
        if (rc.status === 1) {
          showTxFlow({
            title: pending.label, stage: "success", hash: pending.hash,
            status: L("Confirmed ✓", "Terkonfirmasi ✓"),
            detail: L(`Mined in block ${rc.blockNumber}.`, `Masuk blok ${rc.blockNumber}.`),
          });
          addActivity(pending.label, pending.hash, rc.blockNumber);
          refreshReads();
        } else {
          showTxFlow({
            title: pending.label, stage: "error", hash: pending.hash,
            status: L("Transaction reverted", "Transaksi revert"),
            detail: L(`It was mined in block ${rc.blockNumber} but did not succeed.`,
                      `Masuk blok ${rc.blockNumber}, tapi tidak berhasil.`),
          });
        }
        return;
      }
    } catch { /* RPC hiccup: keep checking */ }
    await new Promise(r => setTimeout(r, 4000));
  }
}


/* Activity from chain (Vanilla, 31 Dec): read the active contract's
   events via RPC logs — same source BscScan shows, no API key.
   PayrollSent per agent row, SalaryCapSet, AuditorGranted. */

/* Chunked eth_getLogs: public RPCs reject 200k-block ranges
   ("missing response for request", real phone 31 Dec). */
async function queryEvents(contract, filter, head, span = 60000) {
  const out = [];
  for (let to = head; to > Math.max(0, head - span); to -= 5000) {
    const from = Math.max(0, to - 4999);
    try { out.push(...await contract.queryFilter(filter, from, to)); }
    catch (_) { /* one chunk failing must not kill the list */ }
    if (out.length >= 40) break;
  }
  return out.sort((a, b) => b.blockNumber - a.blockNumber);
}

async function refreshChainActivity() {
  try {
    const r = ritualRead();
    const head = await readProvider.getBlockNumber();
    const from = Math.max(0, head - 200000);
    const [pays, caps, audits] = await Promise.all([
      queryEvents(r, r.filters.PayrollSent(), head),
      queryEvents(r, r.filters.SalaryCapSet(), head),
      queryEvents(r, r.filters.AuditorGranted(), head)]);
    const rows = [];
    const byTx = {};
    for (const e of pays) (byTx[e.transactionHash] ??= []).push(e);
    for (const [hash, evs] of Object.entries(byTx))
      rows.push({ hash, block: evs[0].blockNumber,
        label: evs.length > 1
          ? L(`Batch pay — ${evs.length} agents (encrypted)`, `Batch pay — ${evs.length} agen (terenkripsi)`)
          : L(`Pay agent ${short(evs[0].args[0])} (encrypted)`, `Bayar agen ${short(evs[0].args[0])} (terenkripsi)`) });
    for (const e of caps) rows.push({ hash: e.transactionHash, block: e.blockNumber,
      label: L("Set encrypted cap", "Pasang batas terenkripsi") });
    for (const e of audits) rows.push({ hash: e.transactionHash, block: e.blockNumber,
      label: L(`Auditor granted ${short(e.args[1])}`, `Auditor diberi izin ${short(e.args[1])}`) });
    rows.sort((a, b) => b.block - a.block);
    const box = $("#liveActivity"); if (!box) return;
    box.innerHTML = "";
    rows.slice(0, 20).forEach(item => renderActivity(item, false));
    const home = $("#homeActivity");
    if (home && rows.length) {
      home.innerHTML = "";
      rows.slice(0, 3).forEach(item => {
        const d = document.createElement("div"); d.className = "act";
        d.innerHTML = `<div class="ic ok">✓</div><div><b></b><span><a target="_blank" rel="noopener"></a></span></div><time></time>`;
        d.querySelector("b").textContent = item.label;
        const a = d.querySelector("a");
        a.href = "https://testnet.bscscan.com/tx/" + item.hash;
        a.textContent = item.hash.slice(0, 10) + "…" + item.hash.slice(-4) + " ↗";
        d.querySelector("time").textContent = "#" + item.block;
        home.appendChild(d);
      });
    }
  } catch { /* RPC hiccup: keep local activity */ }
}

/* ---------- live reads (no wallet needed) ---------- */
export async function refreshReads(announce = false) {
  try {
    const r = ritualRead();
    const [count, employer, capHandle] = await Promise.all([
      r.paymentCount(), r.employer(), r.salaryCap()]);
    $("#payCount").textContent = count.toString();
    const mine = myContract && myContract.toLowerCase() !== CANONICAL.toLowerCase();
    let extra = "";
    if (account) {
      const [tbnb, usdcBal, balHandle, totalHandle, lastHandle, isOp] = await Promise.all([
        readProvider.getBalance(account), usdcRead.balanceOf(account),
        cusdcRead.confidentialBalanceOf(account),
        r.totalPaid(account).catch(() => ZERO_HANDLE),
        r.lastPaid(account).catch(() => ZERO_HANDLE),
        cusdcRead.isOperator(account, activeContract()).catch(() => false)]);
      extra = `<br>${L("Wallet", "Wallet")} <code>${short(account)}</code> · ${ethers.formatEther(tbnb).slice(0, 8)} tBNB · USDCMock ${fmt6(usdcBal)}` +
        `<br>cUSDCMock ${L("balance handle", "handle saldo")} <code>${short(balHandle)}</code>` +
        (totalHandle !== ZERO_HANDLE ? `<br>totalPaid(${L("you", "kamu")}) <code>${short(totalHandle)}</code> · lastPaid <code>${short(lastHandle)}</code>` : "") +
        `<br>${L("Operator for this contract", "Operator kontrak ini")}: <b>${isOp ? "✓" : "✗"}</b>`;
      const isEmployer = account.toLowerCase() === employer.toLowerCase();
      extra += `<br>${isEmployer
        ? "✓ " + L("You are the employer of the active contract — cap & pay enabled.", "Kamu employer kontrak aktif — batas & bayar aktif.")
        : "⚠ " + L("You are not the employer of the active contract. Deploy your own below to pay; you can still decrypt your own balance/totals.", "Kamu bukan employer kontrak aktif. Deploy milikmu di bawah untuk membayar; saldo/totalmu tetap bisa didekripsi.")}`;
    }
    setStatus(
      `${L("Active contract", "Kontrak aktif")} <code>${activeContract()}</code>${mine ? " (" + L("yours", "milikmu") + ")" : " (" + L("canonical proof", "bukti kanonis") + ")"}` +
      `<br>employer <code>${short(employer)}</code> · paymentCount <b>${count}</b> · ` +
      `${L("salary cap", "batas gaji")} ${capHandle === ZERO_HANDLE ? L("not set", "belum dipasang") : "<code>" + short(capHandle) + "</code> 🔒"}` + extra);
    refreshChainActivity();
    if (announce) toast(L(`Live: ${count} payments settled ✓`, `Live: ${count} pembayaran selesai ✓`));
    return { count, employer, capHandle };
  } catch (e) {
    setStatus("⚠ RPC: " + errText(e));
    if (announce) toast("RPC: " + errText(e));
  }
}

/* ---------- wallet connect: one button, dropdown choice ----------
   Browser wallet (injected) OR WalletConnect (Reown, lazy bundle).
   Both feed the same ethereum/signer/account so every feature below
   works identically through either provider. */
function pickInjected() {
  if (!window.ethereum) return null;
  const list = window.ethereum.providers;
  if (Array.isArray(list) && list.length)
    return list.find(p => p.isMetaMask) || list.find(p => p.isTrust) || list[0];
  return window.ethereum;
}
const CHAIN_PARAMS = {
  chainId: CHAIN_HEX, chainName: "BNB Smart Chain Testnet",
  nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
  rpcUrls: [RPC], blockExplorerUrls: ["https://testnet.bscscan.com"] };
const isUserRejection = e =>
  e?.code === 4001 ||
  /user reject|rejected the request|denied|user cancel/i.test(String(e?.message || e));
async function currentChainId() {
  const id = await ethereum.request({ method: "eth_chainId" });
  return parseInt(id, 16);
}
const onTestnet = async () => {
  // WalletConnect: eth_chainId is answered locally from the session's
  // current chain and can stay stale after a successful switch prompt
  // ("chain still not 97 after switch", real MetaMask 31 Dec). If the
  // session grants eip155:97, writes route on 97 — that is the truth
  // that matters, same as Veil Duel which never re-checks eth_chainId.
  if (wcProvider && ethereum === wcProvider && wcSessionGrantsTestnet()) return true;
  return await currentChainId().catch(() => null) === CHAIN_ID;
};
/* Error kinds so the final toast tells the truth:
   "manual"  = chain unknown to the wallet AND add-chain failed
               -> manual params + copy button is the right help.
   "session" = chain exists (or may exist) but the WalletConnect
               session/switch failed, incl. "Connection request
               reset" -> Try again repeats the connect stage;
               NEVER tell the user to add a network that is
               already in their wallet. */
function chainError(kind, cause) {
  const e = new Error(errText(cause));
  e.rpKind = kind; e.rpCause = cause;
  return e;
}
function manualChainHelp(cause) {
  const msg = L(
    "BSC testnet is not in this wallet yet and could not be added automatically — add it manually in the wallet app (chain 97, RPC " + RPC + ", symbol tBNB), then tap Connect again. (" + errText(cause) + ")",
    "BSC testnet belum ada di wallet ini dan tidak bisa ditambah otomatis — tambahkan manual di aplikasi wallet (chain 97, RPC " + RPC + ", simbol tBNB), lalu ketuk Connect lagi. (" + errText(cause) + ")");
  // Re-show as an action toast after the caller's error toast, so the
  // copy button is not overwritten; manual add is never a dead end.
  setTimeout(() => toastAction(msg, L("Copy network params", "Salin parameter jaringan"), async () => {
    try {
      await navigator.clipboard.writeText(
        "Network: BNB Smart Chain Testnet\nChain ID: 97\nRPC: " + RPC +
        "\nSymbol: tBNB\nExplorer: https://testnet.bscscan.com");
      toast(L("Network params copied ✓", "Parameter jaringan disalin ✓"));
    } catch (_) { toast(RPC); }
  }), 80);
  return chainError("manual", new Error(msg));
}
async function trySwitch() {
  try {
    const ns = wcProvider?.session?.namespaces?.eip155;
    const route = ns?.chains?.[0] ||
      ns?.accounts?.[0]?.split(":").slice(0, 2).join(":");
    if (wcProvider && ethereum === wcProvider && route &&
        !wcSessionGrantsTestnet() && wcProvider.signer?.request)
      await wcProvider.signer.request(
        { method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] }, route);
    else
      await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] });
  } catch (e) { return e; }
  return await onTestnet() ? null : new Error("chain still not 97 after switch");
}
/* How we tell WHY a switch failed (switch-first principle: if the
   network already exists, the wallet must only switch — calling
   wallet_addEthereumChain on an existing network is what made OKX
   answer "Jaringan sudah ada" / "User Reject"):
   1. Session namespace evidence: if the WalletConnect session
      granted eip155:97, the wallet HAS the network. A switch
      failure then is a session/switch problem, never a missing
      network -> do NOT add; repair the session instead.
   2. Error evidence: code 4902 or an unrecognized/unknown-chain
      message means the wallet does not know chain 97 -> add-chain
      is correct.
   3. No eip155:97 grant + no unknown-chain error: the wallet most
      likely lacks the network (it could not grant what it does not
      have), so add-chain is the probe; if the wallet then refuses
      as already-exists / "User Reject", fall through to session
      repair, not manual instructions. */
const isUnknownChain = e =>
  e?.code === 4902 ||
  /unrecognized chain|unknown chain|chain (id )?(is )?(not|un)(added|found|supported|recognized)|network (is )?not (found|added|supported)|4902/i
    .test(String(e?.message || e));
const isAlreadyExists = e =>
  /already (exists|added)|jaringan sudah ada/i.test(String(e?.message || e));
let wcProvider = null, wcConnecting = false, wcAccounts = null;
const wcSessionGrantsTestnet = () => {
  const ns = wcProvider?.session?.namespaces?.eip155;
  return !!(ns?.chains?.includes("eip155:" + CHAIN_ID) ||
            ns?.accounts?.some(a => a.startsWith("eip155:" + CHAIN_ID + ":")));
};
/* Session repair WITHOUT the round-3 trap: disconnect() first and
   then connect({pairingTopic}) reused a pairing the disconnect had
   just torn down, the modal closed with no session, and the
   provider rejected "Connection request reset". Instead: drop the
   old session, then connect() with NO pairingTopic so a fresh
   pairing + the normal wallet-picker modal runs (the exact flow
   that worked for the first connect on the real phone), now with
   97 required because the network is known to exist in the wallet
   by this point. The user taps their wallet app once more and
   approves; no manual QR scan on the same phone. */
async function repairWcSessionOnTestnet() {
  toast(L("BSC testnet is in your wallet — pick your wallet app once more and approve to finish on testnet…",
          "BSC testnet sudah ada di wallet kamu — pilih aplikasi wallet sekali lagi dan setujui untuk menyelesaikan koneksi testnet…"));
  await wcProvider.disconnect().catch(() => {});
  // Veil Duel pattern: plain re-enable with the SAME provider config.
  // connect({chains:[97]}) with a changed proposal is what produced
  // "Connection request reset" on the real phone.
  wcAccounts = await wcProvider.enable();
  ethereum = wcProvider;
}
async function ensureChain() {
  if (await onTestnet()) return;
  const isWc = !!(wcProvider && ethereum === wcProvider);
  // 1) SWITCH FIRST. With the optional [97, 56] proposal a wallet
  //    that already has BSC testnet granted eip155:97 up front, so
  //    this is the only prompt such a wallet ever sees.
  toast(L("Switching to BSC testnet — approve in your wallet…",
          "Pindah ke BSC testnet — setujui di wallet kamu…"));
  let lastErr = await trySwitch();
  if (!lastErr) return;
  if (isUserRejection(lastErr) && (!isWc || wcSessionGrantsTestnet()))
    throw chainError("cancelled", lastErr);
  // 2) Decide add vs session-repair from the evidence above.
  const grants97 = isWc && wcSessionGrantsTestnet();
  if (!grants97) {
    // No 97 grant (or injected wallet): switch failure indicates
    // the network is unknown/missing -> add-chain is correct here.
    toast(L("Adding BSC testnet to your wallet — approve in your wallet app…",
            "Menambah BSC testnet ke wallet kamu — setujui di aplikasi wallet…"));
    let addErr = null;
    try {
      // Veil Duel pattern (31 Dec): when the session does not cover 97,
      // provider.request() dies locally ("Missing or invalid chainId")
      // before reaching the wallet. Route add-chain through the
      // universal signer on a chain the session DOES cover.
      const ns = wcProvider?.session?.namespaces?.eip155;
      const route = ns?.chains?.[0] ||
        ns?.accounts?.[0]?.split(":").slice(0, 2).join(":");
      if (isWc && route && wcProvider.signer?.request)
        await wcProvider.signer.request(
          { method: "wallet_addEthereumChain", params: [CHAIN_PARAMS] }, route);
      else
        await ethereum.request({ method: "wallet_addEthereumChain", params: [CHAIN_PARAMS] });
      // Give the session a moment to learn the new chain.
      for (let i = 0; i < 10 && isWc && !wcSessionGrantsTestnet(); i++)
        await new Promise(r => setTimeout(r, 1000));
    } catch (e) { addErr = e; }
    if (await onTestnet()) { toast(L("BSC testnet ready ✓", "BSC testnet siap ✓")); return; }
    lastErr = await trySwitch() || addErr || lastErr;
    if (!lastErr || await onTestnet()) { toast(L("BSC testnet ready ✓", "BSC testnet siap ✓")); return; }
    if (!isWc) throw manualChainHelp(addErr || lastErr);
    if (addErr && !isAlreadyExists(addErr) && !isUserRejection(addErr) &&
        isUnknownChain(lastErr))
      throw manualChainHelp(addErr);
    // Add refused as already-exists/"User Reject", or added fine but
    // the session still cannot switch: network exists, session is
    // the blocker -> repair the session below.
    lastErr = addErr || lastErr;
  }
  // 3) Network exists, session/switch is the problem. Never add.
  if (isWc) {
    try {
      await repairWcSessionOnTestnet();
    } catch (e) { throw chainError("session", e); }
    if (await onTestnet()) { toast(L("BSC testnet ready ✓", "BSC testnet siap ✓")); return; }
    lastErr = await trySwitch() || lastErr;
    if (!lastErr || await onTestnet()) { toast(L("BSC testnet ready ✓", "BSC testnet siap ✓")); return; }
    throw chainError("session", lastErr);
  }
  throw manualChainHelp(lastErr);
}

/* Connected state: menu shows address + copy, tBNB balance, disconnect
   instead of Browser wallet / WalletConnect options (Vanilla, 31 Dec). */
async function updateConnectUI() {
  const panel = $("#accountPanel"), inj = $("#connectInjected"), wc = $("#connectWC");
  const cb = $("#connectBtn");
  if (!panel) return;
  const on = !!account;
  panel.hidden = !on;
  if (inj) inj.style.display = on ? "none" : "";
  if (wc) wc.style.display = on ? "none" : "";
  if (cb) cb.textContent = on ? "● " + short(account) + " ▾" : "Connect wallet ▾";
  if (!on) return;
  const addrEl = $("#accountAddr");
  if (addrEl) addrEl.textContent = account;
  refreshNetworkLabel();
  const balEl = $("#accountTbnb");
  if (balEl) {
    balEl.textContent = "tBNB: …";
    try {
      const wei = await readProvider.getBalance(account);
      balEl.textContent = "tBNB: " + Number(ethers.formatEther(wei)).toFixed(4);
    } catch (_) { balEl.textContent = "tBNB: —"; }
  }
}

/* Network label in connected menu (Vanilla, 31 Dec): shows BSC
   testnet 97 when right, "Wrong network" in red when not; tapping
   it switches (injected + WalletConnect, rewel handled by
   ensureChain switch-first / session repair). */
async function refreshNetworkLabel() {
  const el = $("#networkLabel");
  let cid = null;
  try { cid = (await onTestnet()) ? CHAIN_ID : await currentChainId().catch(() => null); } catch (_) {}
  const pill = $("#netPillText"), dot = $("#netPillDot");
  const pillBtn = $("#netPill"); if (pillBtn) pillBtn.hidden = !account;
  if (!account || cid === CHAIN_ID) {
    if (el) { el.textContent = L("Connected · BSC testnet (97) ✓", "Tersambung · BSC testnet (97) ✓"); el.style.color = "var(--muted)"; }
    if (pill) pill.textContent = "BNB Smart Chain Testnet";
    if (dot) { dot.style.background = "var(--green)"; dot.style.boxShadow = "0 0 10px var(--green)"; }
  } else {
    if (el) { el.textContent = L("⚠ Wrong network — tap to switch to BSC testnet (97)",
                       "⚠ Jaringan salah — ketuk untuk pindah ke BSC testnet (97)");
      el.style.color = "#ff6b6b"; el.style.fontWeight = "800"; }
    if (pill) pill.textContent = L("⚠ Wrong network — tap to switch", "⚠ Jaringan salah — ketuk untuk pindah");
    if (dot) { dot.style.background = "#ff6b6b"; dot.style.boxShadow = "0 0 10px #ff6b6b"; }
  }
}
document.addEventListener("click", async e => {
  if (!e.target.closest("#networkLabel, #netPill")) return;
  if (!account) { toast(L("Connect wallet first", "Sambungkan wallet dulu")); return; }
  try { await ensureChain(); toast(L("BSC testnet ✓", "BSC testnet ✓")); }
  catch (err) { toast(errText(err)); }
  refreshNetworkLabel();
});

document.addEventListener("click", async e => {
  if (e.target.closest("#copyAccountBtn") && account) {
    try { await navigator.clipboard.writeText(account); toast(L("Address copied ✓", "Alamat disalin ✓")); }
    catch (_) { toast(account); }
  }
  if (e.target.closest("#disconnectBtn")) {
    try { await wcProvider?.disconnect(); } catch (_) {}
    account = null; signer = null; sdk = null; wcAccounts = null;
    updateConnectUI();
    toast(L("Wallet disconnected", "Wallet terputus"));
  }
});

/* OKX in-app provider returns nonstandard errors for eth_call /
   eth_estimateGas ("could not coalesce error", real phone 31 Dec),
   which killed every write while decrypt (sign only) worked.
   Route reads to public RPC, answer estimateGas locally (every
   write already carries an explicit gasLimit), send the rest to
   the wallet untouched. */
function wrappedEthereum() {
  return {
    request: async ({ method, params }) => {
      if (method === "eth_estimateGas") return "0x1e8480"; // 2,000,000
      if (method === "eth_call") {
        const [tx, block] = params || [];
        return await readProvider.call({ to: tx.to, data: tx.data, from: tx.from, value: tx.value });
      }
      if (method === "eth_chainId") return CHAIN_HEX;
      const READ_METHODS = ["eth_gasPrice", "eth_maxPriorityFeePerGas",
        "eth_feeHistory", "eth_getTransactionCount", "eth_getBlockByNumber",
        "eth_getBlockByHash", "eth_getTransactionReceipt",
        "eth_getTransactionByHash", "eth_getBalance", "eth_blockNumber",
        "net_version", "eth_getCode", "eth_getStorageAt"];
      if (READ_METHODS.includes(method)) {
        for (const u of RPCS) {
          try {
            const r = await fetch(u, { method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: params || [] }) });
            const j = await r.json();
            if (j && "result" in j) return j.result;
          } catch (_) {}
        }
        throw new Error("RPC unavailable for " + method);
      }
      return ethereum.request({ method, params });
    },
    on: (...a) => ethereum.on?.(...a),
    removeListener: (...a) => ethereum.removeListener?.(...a),
  };
}
async function connect(btn) {
  ethereum = pickInjected();
  if (!ethereum) {
    toast(L("No browser wallet found — pick WalletConnect in the Connect menu to scan with your wallet app.",
            "Wallet browser tidak ditemukan — pilih WalletConnect di menu Connect untuk scan pakai aplikasi wallet."));
    return null;
  }
  busy(btn, true, L("Connecting…", "Menyambung…"));
  try {
    const accounts = await ethereum.request({ method: "eth_requestAccounts" });
    await ensureChain();
    account = ethers.getAddress(accounts[0]);
    const bp = new ethers.BrowserProvider(wrappedEthereum(), CHAIN_ID);
    signer = await bp.getSigner();
    sdk = null; // rebuilt lazily with this wallet
    const cb = $("#connectBtn");
    if (cb) cb.textContent = "● " + short(account);
    updateConnectUI();
    toast(L("Wallet connected", "Wallet tersambung") + " " + short(account) + " · BSC testnet ✓");
    ethereum.on?.("accountsChanged", () => location.reload());
    ethereum.on?.("chainChanged", () => location.reload());
    await refreshReads();
    return account;
  } catch (e) { toast(errText(e)); return null; }
  finally { busy(btn, false);
    if (account) { const cb = $("#connectBtn"); if (cb) cb.textContent = "● " + short(account); } }
}
async function connectWalletConnect(btn) {
  if (wcConnecting) return null;
  wcConnecting = true;
  const cb = $("#connectBtn");
  busy(cb, true, L("WalletConnect…", "WalletConnect…"));
  toast(L("Opening WalletConnect — scan the QR or pick your wallet app…",
          "Membuka WalletConnect — scan QR atau pilih aplikasi wallet…"));
  try {
    if (!wcProvider) {
      // Separate lazy bundle; only downloaded on this click.
      const mod = await import(new URL("./walletconnect.js", import.meta.url).href);
      wcProvider = await mod.createWalletConnectProvider();
    }
    wcAccounts = await wcProvider.enable(); // QR / deep-link modal; rejects if user closes it
    if (!wcAccounts?.length) throw new Error(L("No account returned by wallet", "Wallet tidak mengembalikan akun"));
    ethereum = wcProvider;
    await ensureChain(); // switch-first; may repair the session on 97, wcAccounts refreshes there
    account = ethers.getAddress(wcAccounts[0]);
    signer = await new ethers.BrowserProvider(wrappedEthereum(), CHAIN_ID).getSigner();
    sdk = null; // rebuilt lazily with this wallet
    if (cb) cb.textContent = "● " + short(account);
    updateConnectUI();
    toast(L("WalletConnect connected", "WalletConnect tersambung") + " " + short(account) + " · BSC testnet ✓");
    // NO reload on chain/accounts change for WalletConnect: the wallet
    // app switch fires these, and reloading dropped the connected
    // state mid-sign (real OKX test 31 Dec: decrypt sign -> back to
    // web disconnected). Veil Duel restores the session instead.
    ethereum.on?.("disconnect", () => {
      account = null; signer = null;
      const b = $("#connectBtn"); if (b) b.textContent = "Connect wallet ▾";
    });
    await refreshReads();
    return account;
  } catch (e) {
    const m = String(e?.message || e);
    if (e?.rpKind === "manual") {
      toast(errText(e)); // manualChainHelp re-shows with Copy params
    } else if (e?.rpKind === "session" || /connection request reset/i.test(m)) {
      // Session/switch failure (incl. modal reset): the network may
      // already be in the wallet, so NEVER say "add it manually".
      // Try again repeats the whole WalletConnect stage for real.
      setTimeout(() => toastAction(
        L("WalletConnect session did not finish switching to BSC testnet (" + errText(e) + "). The network is already in your wallet — just try again and approve in the wallet app.",
          "Sesi WalletConnect belum selesai pindah ke BSC testnet (" + errText(e) + "). Jaringannya sudah ada di wallet kamu — coba lagi saja dan setujui di aplikasi wallet."),
        L("Try again", "Coba lagi"),
        () => connectWalletConnect(cb)), 80);
      toast(L("WalletConnect session needs another try…",
              "Sesi WalletConnect perlu dicoba lagi…"));
    } else if (e?.rpKind === "cancelled" ||
               /modal closed|user reject|denied/i.test(m))
      toast(L("WalletConnect cancelled — tap Connect to try again.",
              "WalletConnect dibatalkan — ketuk Connect untuk coba lagi."));
    else toast(L("WalletConnect failed: ", "WalletConnect gagal: ") + errText(e));
    // Drop a half-open session so the next attempt starts clean;
    // keep the provider instance (modal web components) reusable.
    if (wcProvider && !wcProvider.session) { try { await wcProvider.disconnect(); } catch (_) {} }
    return null;
  } finally {
    wcConnecting = false;
    busy(cb, false);
    if (account && cb) cb.textContent = "● " + short(account);
  }
}
async function restoreWalletConnect() {
  try {
    const has = Object.keys(localStorage).some(k => k.startsWith("wc@2:"));
    if (!has) return false;
    if (!wcProvider) {
      const mod = await import(new URL("./walletconnect.js", import.meta.url).href);
      wcProvider = await mod.createWalletConnectProvider();
    }
    if (!wcProvider.session || !wcProvider.accounts?.length) return false;
    ethereum = wcProvider;
    wcAccounts = wcProvider.accounts;
    account = ethers.getAddress(wcAccounts[0]);
    signer = await new ethers.BrowserProvider(wrappedEthereum(), CHAIN_ID).getSigner();
    sdk = null;
    const cb = $("#connectBtn");
    updateConnectUI();
    return true;
  } catch (_) { return false; }
}
async function requireWallet(btn) {
  if (account && signer) { await ensureChain(); return true; }
  if (await restoreWalletConnect()) { await ensureChain(); return true; }
  if (pickInjected()) return !!(await connect(btn));
  // No injected wallet: open the one-button dropdown so the user can
  // pick WalletConnect instead of hitting a dead end.
  const menu = $("#connectMenu");
  if (menu) menu.hidden = false;
  toast(L("Pick WalletConnect to connect your wallet app.",
          "Pilih WalletConnect untuk menyambungkan aplikasi wallet."));
  $("#connectBtn")?.scrollIntoView({ behavior: "smooth", block: "center" });
  return false;
}
let sdkOffload = false;
function getSdk() {
  if (!sdk) sdk = new ZamaSDK(createConfig({
    chains: [{ ...bscTestnet, network: RPC,
      // SDK default key-verification RPC is Sepolia publicnode,
      // now behind Cloudflare (encryption died 31 Dec). Override.
      keyVerification: { ...bscTestnet.keyVerification,
        chain: { ...bscTestnet.keyVerification.chain,
          network: "https://sepolia.drpc.org" } } }],
    ethereum: wrappedEthereum(),
    relayers: { [bscTestnet.id]: web({ offloadEncrypt: sdkOffload, timeout: 5 * 60_000 }) },
  }));
  return sdk;
}
/* Encryption failed instantly 3x in OKX webview (31 Dec) while VM
   Chromium worked: retry once with a fresh SDK in offload mode. */
async function sdkEncrypt(values, contractAddress) {
  const args = { values: values.map(value => ({ value, type: "euint64" })),
    contractAddress, userAddress: account };
  try { return await getSdk().encrypt(args); }
  catch (e) {
    sdk = null; sdkOffload = !sdkOffload;
    return await getSdk().encrypt(args);
  }
}
async function encryptValues(values, contractAddress, title, btn) {
  resetFlowClock();
  showTxFlow({
    title, stage: "encrypt",
    status: L(`Encrypting ${values.length} salaries with Zama FHE…`,
              `Mengenkripsi ${values.length} gaji pakai Zama FHE…`),
    detail: L("All amounts are encrypted in one proof before they reach the chain.",
              "Semua nominal dienkripsi dalam satu proof sebelum sampai ke chain."),
  });
  try {
    const { encryptedValues, inputProof } = await raceTimeout(sdkEncrypt(values, contractAddress),
      timeoutMs("encrypt", 120000),
      L("Encryption timed out after 120s", "Enkripsi timeout setelah 120 detik"));
    return { handles: encryptedValues.map(h => ethers.hexlify(h)),
             proof: ethers.hexlify(inputProof) };
  } catch (e) {
    showTxFlow({
      title, stage: "error",
      status: isTimeout(e)
        ? L("Encryption timed out — try again", "Enkripsi timeout — coba lagi")
        : L("Encryption did not finish", "Enkripsi tidak selesai"),
      detail: errText(e) + L(" Nothing was sent yet.", " Belum ada yang terkirim."),
      actionLabel: L("Try again", "Coba lagi"),
      onAction: () => btn?.click(),
    });
    throw e;
  }
}
async function encryptValue(value, contractAddress, title, btn) {
  resetFlowClock();
  showTxFlow({
    title, stage: "encrypt",
    status: L("Encrypting with Zama FHE…", "Mengenkripsi pakai Zama FHE…"),
    detail: L("The amount is encrypted before it reaches the chain. This can take a little while on mobile.",
              "Nominal dienkripsi sebelum sampai ke chain. Di HP ini bisa makan waktu sebentar."),
  });
  try {
    const { encryptedValues, inputProof } = await raceTimeout(sdkEncrypt([value], contractAddress),
      timeoutMs("encrypt", 120000),
      L("Encryption timed out after 120s", "Enkripsi timeout setelah 120 detik"));
    return { handle: ethers.hexlify(encryptedValues[0]), proof: ethers.hexlify(inputProof) };
  } catch (e) {
    showTxFlow({
      title, stage: "error",
      status: isTimeout(e)
        ? L("Encryption timed out — try again", "Enkripsi timeout — coba lagi")
        : L("Encryption did not finish", "Enkripsi tidak selesai"),
      detail: errText(e) + L(" Nothing was sent yet.", " Belum ada yang terkirim."),
      actionLabel: L("Try again", "Coba lagi"),
      onAction: () => btn?.click(),
    });
    throw e;
  }
}
const parseAmt = v => {
  const n = String(v).trim().replace(",", ".");
  if (!/^\d+(\.\d{1,6})?$/.test(n)) return null;
  return ethers.parseUnits(n, 6);
};

/* ---------- writes (user wallet signs everything) ---------- */
async function deployMine(btn) {
  if (!await requireWallet(btn)) return;
  resetFlowClock();
  try {
    const factory = new ethers.ContractFactory(RITUALPAY_ABI, RITUALPAY_BYTECODE, signer);
    let deployed;
    await sendTx(L("Deploy my RitualPay", "Deploy RitualPay-ku"), btn, async () => {
      deployed = await factory.deploy({ gasLimit: 1_200_000n });
      return deployed.deploymentTransaction();
    });
    myContract = await deployed.getAddress();
    localStorage.setItem(LS_KEY, myContract);
    toast(L("Your RitualPay is live", "RitualPay-mu live") + " " + short(myContract) + " ✓");
    await refreshReads();
  } catch (e) { toast(errText(e)); }
}
async function importContract(btn) {
  const addr = $("#importContract")?.value.trim() || "";
  if (!ethers.isAddress(addr))
    return toast(L("Paste your RitualPay contract address (0x…)", "Tempel alamat kontrak RitualPay-mu (0x…)"));
  busy(btn, true, L("Importing…", "Mengimpor…"));
  try {
    const code = await readProvider.getCode(addr);
    if (code === "0x") return toast(L("No contract at that address on BSC testnet", "Tidak ada kontrak di alamat itu di BSC testnet"));
    const c = new ethers.Contract(addr, RITUALPAY_ABI, readProvider);
    const employer = await c.employer();
    myContract = ethers.getAddress(addr);
    localStorage.setItem(LS_KEY, myContract);
    toast(L("Contract imported ✓ employer ", "Kontrak diimpor ✓ employer ") + short(employer));
    await refreshReads();
  } catch (e) { toast(errText(e)); }
  finally { busy(btn, false); }
}
async function fundWrap(btn) {
  if (!await requireWallet(btn)) return;
  const amt = parseAmt($("#wrapAmt")?.value || "1000");
  if (!amt || amt === 0n) return toast(L("Enter a wrap amount", "Isi nominal wrap"));
  const usdc = new ethers.Contract(USDC, [
    "function mint(address,uint256)", "function approve(address,uint256) returns(bool)",
    "function balanceOf(address) view returns(uint256)"], signer);
  const cusdc = new ethers.Contract(CUSDC, [
    "function wrap(address,uint256) returns(bytes32)",
    "function setOperator(address,uint48)",
    "function isOperator(address,address) view returns(bool)"], signer);
  resetFlowClock();
  try {
    if ((await usdc.connect(readProvider).balanceOf(account)) < amt)
      await sendTx(L("Mint USDCMock (free)", "Mint USDCMock (gratis)"), btn, () => usdc.mint(account, amt, { gasLimit: 120_000n }));
    await sendTx(L("Approve wrap", "Setujui wrap"), btn, () => usdc.approve(CUSDC, amt, { gasLimit: 100_000n }));
    await sendTx(L("Wrap → cUSDCMock", "Wrap → cUSDCMock"), btn, () => cusdc.wrap(account, amt, { gasLimit: 650_000n }));
    if (!(await cusdc.connect(readProvider).isOperator(account, activeContract()))) {
      const until = Math.floor(Date.now() / 1000) + 7 * 86400;
      await sendTx(L("Authorize RitualPay operator (7d)", "Izinkan operator RitualPay (7 hari)"), btn,
        () => cusdc.setOperator(activeContract(), until, { gasLimit: 120_000n }));
    }
    toast(L("Funded & authorized ✓", "Terisi & terizinkan ✓"));
    await refreshReads();
  } catch (e) { toast(errText(e)); }
}
async function setCap(btn) {
  if (!await requireWallet(btn)) return;
  const amt = parseAmt($("#capAmt")?.value || "");
  if (!amt || amt === 0n) return toast(L("Enter the salary cap", "Isi batas gaji"));
  const label = L("Set encrypted cap", "Pasang batas terenkripsi");
  busy(btn, true, label);
  try {
    const { employer } = await refreshReads();
    if (account.toLowerCase() !== employer.toLowerCase())
      return toast(L("Only the employer can set the cap — deploy your own contract first.",
                     "Hanya employer yang bisa pasang batas — deploy kontrakmu dulu."));
    const enc = await encryptValue(amt, activeContract(), label, btn);
    const r = new ethers.Contract(activeContract(), RITUALPAY_ABI, signer);
    await sendTx(label, btn, () => r.setSalaryCap(enc.handle, enc.proof, { gasLimit: 1_100_000n }));
    await refreshReads();
  } catch (e) { toast(errText(e)); }
  finally { busy(btn, false); }
}
async function pay(btn) {
  const to = $("#payAddr").value.trim();
  const amt = parseAmt($("#payAmt").value);
  if (!ethers.isAddress(to)) {
    window.RP?.go("agents");
    toast(L("Choose an agent first — you'll return to Step 4a automatically",
            "Pilih agen dulu bro — nanti balik otomatis ke Step 4a"));
    setTimeout(() => $("#lookupSelect")?.focus(), 350);
    return;
  }
  if (!amt || amt === 0n) { toast(L("Enter the salary amount", "Isi nominal gaji")); $("#payAmt")?.focus(); return; }
  if (!await requireWallet(btn)) return;
  const label = L("Pay agent (encrypted)", "Bayar agen (terenkripsi)");
  busy(btn, true, label);
  try {
    const { employer, capHandle } = await refreshReads();
    if (account.toLowerCase() !== employer.toLowerCase())
      return toast(L("Only the employer can pay from this contract — deploy your own first (step 1).",
                     "Hanya employer yang bisa bayar dari kontrak ini — deploy milikmu dulu (langkah 1)."));
    if (capHandle === ZERO_HANDLE)
      return toast(L("Set the encrypted salary cap first (step 3).", "Pasang batas gaji terenkripsi dulu (langkah 3)."));
    if (!(await cusdcRead.isOperator(account, activeContract()).catch(() => false))) {
      showTxFlow({
        title: label, stage: "error",
        status: L("RitualPay is not authorized yet", "RitualPay belum diizinkan"),
        detail: L("Run Step 2 (Mint + wrap + authorize) for this contract first, then pay again.",
                  "Jalankan Langkah 2 (Mint + wrap + izinkan) untuk kontrak ini dulu, lalu bayar lagi."),
      });
      return toast(L("Authorize RitualPay first (step 2).", "Izinkan RitualPay dulu (langkah 2)."));
    }
    const enc = await encryptValue(amt, activeContract(), label, btn);
    const r = new ethers.Contract(activeContract(), RITUALPAY_ABI, signer);
    await sendTx(label, btn, () => r.pay(to, enc.handle, enc.proof, { gasLimit: 1_200_000n }));
    toast(L("Settled. Amount stays encrypted — over-cap settles as 0.",
            "Selesai. Nominal tetap terenkripsi — lewat batas jadi 0."));
    await refreshReads();
  } catch (e) { toast(errText(e)); }
  finally { busy(btn, false); }
}
const BATCH_PRESETS = [
  "0x752f4aC8C2aa756010d0034f9FFDDCBa35835D15",
  "0xCe9607ad0a40bd37D06C93cDCAe6FB80E9Cb69DF",
];
function addBatchRow(addr = "", amt = "") {
  const wrap = $("#batchRows"); if (!wrap) return;
  if (wrap.children.length >= 5)
    return toast(L("Multi pay is max 10 agents per transaction",
                   "Multi pay maksimal 5 agen per transaksi"));
  const row = document.createElement("div");
  row.className = "batch-row";
  row.innerHTML = `<input class="batch-addr" placeholder="0x… agent address" autocomplete="off" spellcheck="false" value="${addr}">
    <input class="batch-amt" type="number" min="0" step="any" placeholder="250" value="${amt}">
    <button type="button" class="batch-del" aria-label="Remove agent">×</button>`;
  row.querySelector(".batch-del").addEventListener("click", () => {
    if (wrap.children.length <= 2)
      return toast(L("Multi pay needs at least 2 agents — use Step 4 for a single pay",
                     "Multi pay minimal 2 agen — pakai Langkah 4 buat bayar satu"));
    row.remove();
  });
  wrap.appendChild(row);
}
async function batchPay(btn) {
  const inputs = [...document.querySelectorAll("#batchRows .batch-row")];
  const filled = inputs.map(r => ({
    addr: r.querySelector(".batch-addr").value.trim(),
    amtStr: r.querySelector(".batch-amt").value.trim(),
  })).filter(r => r.addr || r.amtStr);
  if (filled.length === 1) {
    const one = filled[0];
    return toastAction(
      L("Multi pay needs at least 2 agents. Paying just one? Use Step 4a.",
        "Multi pay minimal 2 agen. Cuma bayar satu? Pakai Langkah 4a."),
      L("Go to Step 4a →", "Ke Langkah 4a →"),
      () => {
        const sel = $("#paySelect");
        if (sel && one.addr) {
          sel.value = "custom"; sel.dispatchEvent(new Event("change"));
          const pa = $("#payAddr"); if (pa) pa.value = one.addr;
          const pm = $("#payAmt"); if (pm && one.amtStr) pm.value = one.amtStr;
        }
        $("#execBtn")?.scrollIntoView({ behavior: "smooth", block: "center" });
        $("#payAmt")?.focus();
      });
  }
  if (filled.length < 2 || filled.length > 10)
    return toast(L("Multi pay needs 2-10 agents — fill address + amount per row",
                   "Multi pay butuh 2-10 agen — isi alamat + nominal tiap baris"));
  const rows = [];
  for (const { addr, amtStr } of filled) {
    const amt = parseAmt(amtStr || "");
    if (!ethers.isAddress(addr || "") || !amt || amt === 0n)
      return toast(L("Check this row: ", "Cek baris ini: ") + (addr || amtStr));
    rows.push({ to: addr, amt });
  }
  if (!await requireWallet(btn)) return;
  const label = L("Batch pay (encrypted)", "Bayar batch (terenkripsi)");
  busy(btn, true, label);
  let done = 0;
  try {
    const { employer, capHandle } = await refreshReads();
    if (account.toLowerCase() !== employer.toLowerCase())
      return toast(L("Only the employer can pay from this contract — deploy your own first (step 1).",
                     "Hanya employer yang bisa bayar dari kontrak ini — deploy milikmu dulu (langkah 1)."));
    if (capHandle === ZERO_HANDLE)
      return toast(L("Set the encrypted salary cap first (step 3).", "Pasang batas gaji terenkripsi dulu (langkah 3)."));
    if (!(await cusdcRead.isOperator(account, activeContract()).catch(() => false)))
      return toast(L("Authorize RitualPay first (step 2).", "Izinkan RitualPay dulu (langkah 2)."));
    const r = new ethers.Contract(activeContract(), RITUALPAY_ABI, signer);
    const enc = await encryptValues(rows.map(row => row.amt), activeContract(), label, btn);
    try {
      await sendTx(label, btn, () => r.payBatch(
        rows.map(row => row.to), enc.handles, enc.proof,
        { gasLimit: BigInt(700_000 + rows.length * 800_000) }));
    } catch (e) {
      if (/payBatch|CALL_EXCEPTION|missing revert/i.test(String(e?.message || e)))
        throw new Error(L("This contract has no payBatch (old version) — deploy a fresh RitualPay in Step 1, then multi pay works in one tx.",
                          "Kontrak ini belum punya payBatch (versi lama) — deploy RitualPay baru di Langkah 1, multi pay langsung 1 tx."));
      throw e;
    }
    done = rows.length;
    toast(L(`Payday settled ✓ ${done} agents paid in ONE transaction, amounts encrypted.`,
            `Gajian selesai ✓ ${done} agen dibayar dalam SATU transaksi, nominal terenkripsi.`));
    await refreshReads();
  } catch (e) {
    toast(L("Multi pay did not finish: ", "Multi pay tidak selesai: ") + errText(e));
  }
  finally { busy(btn, false); }
}
async function grantAuditor(btn) {
  if (!await requireWallet(btn)) return;
  const agent = $("#audAgent")?.value.trim(), auditor = $("#audAddr")?.value.trim();
  if (!ethers.isAddress(agent || "") || !ethers.isAddress(auditor || ""))
    return toast(L("Fill agent + auditor addresses (0x…)", "Isi alamat agen + auditor (0x…)"));
  resetFlowClock();
  try {
    const r = new ethers.Contract(activeContract(), RITUALPAY_ABI, signer);
    await sendTx(L("Grant auditor", "Beri izin auditor"), btn, () => r.grantAuditor(agent, auditor, { gasLimit: 400_000n }));
  } catch (e) { toast(errText(e)); }
}


/* Encrypted payslips (Vanilla, 31 Dec): receipt icon opens the
   payslip panel; rows come from PayrollSent events on the active
   contract, amounts stay encrypted, eye button decrypts lastPaid
   + totalPaid for the connected wallet (employer/agent/auditor). */
async function refreshPayslips() {
  const list = $("#payslipList"); if (!list) return;
  if (!account) { list.innerHTML = `<p style="color:var(--muted);font-size:13px">${L("Connect wallet to load your payslips.", "Sambungkan wallet untuk memuat nota gajimu.")}</p>`; return; }
  try {
    const r = ritualRead();
    let evs = [];
    try {
      const head = await readProvider.getBlockNumber();
      evs = await queryEvents(r, r.filters.PayrollSent(), head);
    } catch (_) { evs = []; }
    if (!evs.length) {
      // Public RPCs rate-limit eth_getLogs ("limit exceeded", 31 Dec):
      // fall back to this device's recorded pay transactions.
      evs = loadActivity()
        .filter(x => /^(pay agent|batch pay)/i.test(x.label))
        .map((x, i) => ({ args: [account, BigInt(i + 1)], blockNumber: x.block,
          transactionHash: x.hash, label: x.label }));
    }
    const mine = evs.filter(e => e.args[0].toLowerCase() === account.toLowerCase());
    const rows = (mine.length ? mine : evs).slice(0, 8); // newest first
    const stamps = {};
    await Promise.all([...new Set(rows.map(e => e.blockNumber))].map(async b => {
      try { stamps[b] = (await readProvider.getBlock(b)).timestamp; } catch (_) {}
    }));
    if (!rows.length) { list.innerHTML = `<p style="color:var(--muted);font-size:13px">${L("No payslips yet on this contract.", "Belum ada nota di kontrak ini.")}</p>`; return; }
    list.innerHTML = "";
    let lastDay = "";
    for (const e of rows) {
      const day = stamps[e.blockNumber]
        ? new Date(stamps[e.blockNumber] * 1000).toLocaleDateString(lang() === "id" ? "id-ID" : "en-GB",
            { weekday: "short", day: "numeric", month: "short", year: "numeric" })
        : "";
      if (day && day !== lastDay) {
        lastDay = day;
        const h = document.createElement("div");
        h.style.cssText = "color:var(--muted);font-size:12px;font-weight:800;margin:14px 0 2px";
        h.textContent = day;
        list.appendChild(h);
      }
      const d = document.createElement("div");
      d.style.cssText = "display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid #2a2a22";
      d.innerHTML = `<div style="flex:1;min-width:0">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">
          <b style="font-size:15px">${e.label || L("Payroll", "Gaji")}</b>
          <span class="payslip-amt" style="font-weight:800;color:#ff6b6b;white-space:nowrap">-•••••• cUSDCMock</span>
        </div>
        <div style="display:flex;justify-content:space-between;color:var(--muted);font-size:12px;margin-top:2px">
          <span>${stamps[e.blockNumber] ? new Date(stamps[e.blockNumber] * 1000).toLocaleString("sv-SE") : "#" + e.blockNumber}</span>
          <span>${L("Completed", "Selesai")} · <a target="_blank" rel="noopener" href="https://testnet.bscscan.com/tx/${e.transactionHash}">${e.transactionHash.slice(0, 8)}… ↗</a></span>
        </div>
        <div class="payslip-slip"></div></div>
        <button class="icon-btn payslip-eye" aria-label="Decrypt payslip" title="Decrypt">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg></button>`;
      d.querySelector(".payslip-eye").addEventListener("click", async ev => {
        const btn = ev.currentTarget, amt = d.querySelector(".payslip-slip");
        if (!await requireWallet(btn)) return;
        busy(btn, true, "…");
        try {
          // v3: resolve THIS tx's paymentId from its receipt logs, so
          // slip id + block + amount all belong to the same payment.
          let who = e.args[0], last = ZERO_HANDLE, total = ZERO_HANDLE, slipAmount = null;
          let slipId = e.args[1], slipItems = [];
          try {
            const rc = await readProvider.getTransactionReceipt(e.transactionHash);
            const topic = ethers.id("PayrollSent(address,uint256)");
            const logs = (rc?.logs || []).filter(l =>
              l.address.toLowerCase() === activeContract().toLowerCase() && l.topics[0] === topic);
            if (logs.length) {
              const parsed = logs.map(l => r.interface.parseLog(l));
              slipId = parsed[0].args[1]; who = parsed[0].args[0];
              for (const x of parsed) {
                const sl = await r.payslip(x.args[1]);
                if (sl[2] !== ZERO_HANDLE)
                  slipItems.push({ id: x.args[1], agent: sl[0], amount: sl[2] });
              }
            }
            const slip = await r.payslip(slipId);
            if (slip[2] !== ZERO_HANDLE) { who = slip[0]; slipAmount = slip[2]; }
          } catch (_) { /* v2 contract: totals fallback below */ }
          [last, total] = await Promise.all([
            r.lastPaid(who).catch(() => ZERO_HANDLE),
            r.totalPaid(who).catch(() => ZERO_HANDLE)]);
          const inputs = [];
          for (const it of slipItems) inputs.push({ encryptedValue: it.amount, contractAddress: activeContract() });
          if (slipAmount && !slipItems.length) inputs.push({ encryptedValue: slipAmount, contractAddress: activeContract() });
          if (last !== ZERO_HANDLE) inputs.push({ encryptedValue: last, contractAddress: activeContract() });
          if (total !== ZERO_HANDLE) inputs.push({ encryptedValue: total, contractAddress: activeContract() });
          if (!inputs.length) { amt.textContent = L("Nothing to decrypt for this wallet", "Tidak ada yang didekripsi untuk wallet ini"); return; }
          toast(L("Sign the decrypt permission in your wallet", "Tanda tangani izin dekripsi di wallet kamu"));
          const clear = await raceTimeout(getSdk().decryption.decryptValues(inputs),
            timeoutMs("decrypt", 90000), L("Decrypt timed out after 90s", "Dekripsi timeout setelah 90 detik"));
          const slipHtml =
            `<div style="background:#fff8e1;color:#1a1a12;border-radius:16px;padding:22px;font-weight:600;max-width:420px;width:100%">
               🧾 <b>${L("Salary slip", "Slip gaji")} #${slipId}</b><br>
               ${slipItems.length ? slipItems.map(it =>
                 `<div style="display:flex;justify-content:space-between;border-top:1px dashed #c9c2a3;padding:8px 0">
                    <span>#${it.id} · ${short(it.agent)}</span>
                    <b>${clear[it.amount] !== undefined ? fmt6(BigInt(clear[it.amount])) : "••••••"} cUSDCMock</b></div>`).join("")
                 : (slipAmount && clear[slipAmount] !== undefined ? `<span style="font-size:26px">${L("This payment", "Pembayaran ini")}: <b>${fmt6(BigInt(clear[slipAmount]))} cUSDCMock</b></span><br>` : "")}
               ${L("Agent", "Agen")}: ${short(who)}<br>
               ${L("Block", "Blok")}: <b>#${e.blockNumber}</b>${stamps[e.blockNumber] ? " · " + new Date(stamps[e.blockNumber] * 1000).toLocaleString("sv-SE") : ""}<br>
               <span style="color:#6b6b55;font-size:13px">${clear[total] !== undefined ? `${L("Agent total paid (current)", "Total dibayar agen (saat ini)")}: ${fmt6(BigInt(clear[total]))} cUSDCMock` : ""}</span><br>
               <span style="color:#6b6b55;font-size:12px">${L("Decrypted for you only · auto-hides in 10s", "Didekripsi untukmu saja · sembunyi 10 dtk")}</span>
               <button id="slipClose" style="display:block;width:100%;margin-top:16px;padding:12px;border:0;border-radius:12px;background:#1a1a12;color:#ffd60a;font-weight:800">← ${L("Back", "Kembali")} / Close</button>
             </div>`;
          let ov = document.getElementById("slipOverlay");
          if (!ov) { ov = document.createElement("div"); ov.id = "slipOverlay";
            ov.style.cssText = "position:fixed;inset:0;z-index:200;background:rgba(0,0,0,.88);display:flex;align-items:center;justify-content:center;padding:20px";
            document.body.appendChild(ov); }
          ov.innerHTML = slipHtml; ov.style.display = "flex";
          const closeSlip = () => { ov.style.display = "none"; };
          ov.querySelector("#slipClose").addEventListener("click", closeSlip);
          ov.addEventListener("click", ev2 => { if (ev2.target === ov) closeSlip(); });
          setTimeout(closeSlip, 10000);
          toast(L("Decrypted ✓ only you see this", "Terdekripsi ✓ hanya kamu yang lihat"));
          setTimeout(() => { amt.innerHTML = "•••••• cUSDCMock 🔒"; }, 10000);
        } catch (err) { toast(L("Decrypt failed: ", "Dekripsi gagal: ") + errText(err)); }
        finally { busy(btn, false); }
      });
      list.appendChild(d);
    }
  } catch (e) { list.innerHTML = `<p style="color:var(--muted);font-size:13px">RPC: ${errText(e)}</p>`; }
}
document.addEventListener("click", e => {
  if (e.target.closest("#bellBtn")) refreshPayslips();
});

/* ---------- decrypt with wallet signature (the eye) ---------- */
let hideTimer = null;
function hideBalance() {
  $("#balanceAmt").textContent = "••••••";
  const sub = $("#balanceSub"); sub.textContent = sub.dataset[lang()];
  clearTimeout(hideTimer);
}
async function decryptMine(btn) {
  if (!await requireWallet(btn)) return;
  busy(btn, true, L("Decrypting…", "Mendekripsi…"));
  try {
    const r = ritualRead();
    const [balHandle, totalHandle] = await Promise.all([
      cusdcRead.confidentialBalanceOf(account), r.totalPaid(account).catch(() => ZERO_HANDLE)]);
    const inputs = [];
    if (balHandle !== ZERO_HANDLE) inputs.push({ encryptedValue: balHandle, contractAddress: CUSDC });
    if (totalHandle !== ZERO_HANDLE) inputs.push({ encryptedValue: totalHandle, contractAddress: activeContract() });
    if (!inputs.length)
      return toast(L("No confidential balance/total for this wallet yet — nothing to decrypt.",
                     "Belum ada saldo/total rahasia untuk wallet ini — tidak ada yang didekripsi."));
    resetFlowClock();
    showTxFlow({
      title: L("Decrypt balance", "Dekripsi saldo"), stage: "wallet",
      status: L("Sign the decrypt permission in your wallet",
                "Tanda tangani izin dekripsi di wallet kamu"),
      detail: L("Signature only — no gas. After you sign, the Zama relayer decrypts for you alone; keep this page open until it finishes.",
                "Tanda tangan saja — tanpa gas. Setelah tanda tangan, relayer Zama mendekripsi untukmu saja; jangan tutup halaman ini sampai selesai."),
    });
    const clear = await raceTimeout(getSdk().decryption.decryptValues(inputs),
      timeoutMs("decrypt", 90000),
      L("Decrypt timed out after 90s", "Dekripsi timeout setelah 90 detik"));
    const bal = balHandle !== ZERO_HANDLE ? clear[balHandle] : undefined;
    const tot = totalHandle !== ZERO_HANDLE ? clear[totalHandle] : undefined;
    if (bal !== undefined)
      $("#balanceAmt").innerHTML = fmt6(BigInt(bal)) + " <small>cUSDCMock</small>";
    $("#balanceSub").textContent =
      (tot !== undefined ? `totalPaid ${fmt6(BigInt(tot))} cUSDCMock · ` : "") +
      L("decrypted for you only · auto-hides in 10s", "didekripsi untukmu saja · sembunyi 10 dtk");
    showTxFlow({
      title: L("Decrypt balance", "Dekripsi saldo"), stage: "success",
      status: L("Decrypted ✓ only you see this", "Terdekripsi ✓ hanya kamu yang lihat"),
      detail: L("The balance auto-hides in 10 seconds.", "Saldo sembunyi otomatis dalam 10 detik."),
    });
    toast(L("Decrypted ✓ only you see this", "Terdekripsi ✓ hanya kamu yang lihat"));
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { hideBalance(); toast(L("Balance hidden again 🔒", "Saldo disembunyikan lagi 🔒")); }, 10000);
  } catch (e) {
    showTxFlow({
      title: L("Decrypt balance", "Dekripsi saldo"), stage: "error",
      status: isTimeout(e)
        ? L("Decrypt timed out — try again", "Dekripsi timeout — coba lagi")
        : L("Decrypt did not finish", "Dekripsi tidak selesai"),
      detail: errText(e),
      actionLabel: L("Try again", "Coba lagi"),
      onAction: () => btn?.click(),
    });
    toast(L("Decrypt failed: ", "Dekripsi gagal: ") + errText(e));
  }
  finally { busy(btn, false); }
}
async function lookupAgent(btn) {
  const a = $("#lookupAddr")?.value.trim();
  if (!ethers.isAddress(a || "")) return toast(L("Enter an agent address (0x…)", "Isi alamat agen (0x…)"));
  busy(btn, true, L("Reading…", "Membaca…"));
  try {
    const r = ritualRead();
    const [total, last, bal] = await Promise.all([
      r.totalPaid(a), r.lastPaid(a), cusdcRead.confidentialBalanceOf(a)]);
    const handle = h => h === ZERO_HANDLE
      ? L("not paid yet on the active contract", "belum dibayar di kontrak aktif")
      : `<code>${short(h)}</code> 🔒`;
    $("#lookupOut").innerHTML =
      `totalPaid ${handle(total)}<br>lastPaid ${handle(last)}<br>` +
      `cUSDCMock ${handle(bal)}<br>` +
      L("Handles are public; values decrypt only for employer / agent / granted auditor.",
        "Handle publik; nilai hanya didekripsi employer / agen / auditor berizin.");
    toast(L("Handles read live ✓", "Handle dibaca live ✓"));
  } catch (e) { toast(errText(e)); }
  finally { busy(btn, false); }
}

/* ---------- wiring ---------- */
function wire() {
  $("#connectInjected")?.addEventListener("click", e => connect(e.currentTarget));
  $("#connectWC")?.addEventListener("click", e => connectWalletConnect(e.currentTarget));
  $("#deployBtn")?.addEventListener("click", e => deployMine(e.currentTarget));
  $("#importBtn")?.addEventListener("click", e => importContract(e.currentTarget));
  $("#wrapBtn")?.addEventListener("click", e => fundWrap(e.currentTarget));
  $("#capBtn")?.addEventListener("click", e => setCap(e.currentTarget));
  $("#execBtn")?.addEventListener("click", e => pay(e.currentTarget));
  $("#batchBtn")?.addEventListener("click", e => batchPay(e.currentTarget));
  $("#auditorBtn")?.addEventListener("click", e => grantAuditor(e.currentTarget));
  $("#lookupBtn")?.addEventListener("click", e => lookupAgent(e.currentTarget));
  $("#useCanonicalBtn")?.addEventListener("click", () => {
    myContract = null; localStorage.removeItem(LS_KEY);
    toast(L("Back to canonical proof contract", "Kembali ke kontrak bukti kanonis"));
    refreshReads();
  });
  let revealed = false;
  $("#signDecrypt")?.addEventListener("click", async e => {
    $("#overlay")?.classList.remove("open");
    await decryptMine(e.currentTarget);
    revealed = $("#balanceAmt").textContent !== "••••••";
  });
  $("#refreshBtn")?.addEventListener("click", () => refreshReads(true));
  loadActivity().forEach(item => renderActivity(item, false));
  refreshReads();
  recoverPendingTx();
  // Silent reconnect if wallet already authorized this site.
  const inj = pickInjected();
  if (inj) inj.request({ method: "eth_accounts" }).then(async accs => {
    if (accs?.length) { ethereum = inj; account = ethers.getAddress(accs[0]);
      signer = await new ethers.BrowserProvider(wrappedEthereum(), CHAIN_ID).getSigner();
      const cb = $("#connectBtn"); if (cb) cb.textContent = "● " + short(account);
      refreshReads(); }
  }).catch(() => {});
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
else wire();

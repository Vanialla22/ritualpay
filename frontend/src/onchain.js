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

const RPC = "https://bsc-testnet-rpc.publicnode.com";
const CHAIN_ID = 97, CHAIN_HEX = "0x61";
const CANONICAL = "0x4287B2F2cA581fd7dcB1601E2409a69f1BED0FB9";
const CUSDC = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const USDC = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
const ZERO_HANDLE = "0x" + "0".repeat(64);
const M = 10n ** 6n;
const LS_KEY = "ritualpay.myContract";

const $ = s => document.querySelector(s);
const short = a => a ? a.slice(0, 6) + "…" + a.slice(-4) : "—";
const lang = () => document.documentElement.lang === "id" ? "id" : "en";
const L = (en, id) => lang() === "id" ? id : en;
const toast = m => window.RP ? window.RP.toast(m) : console.log(m);
const fmt6 = v => (Number(v) / 1e6).toLocaleString(lang() === "id" ? "id-ID" : "en-US",
  { minimumFractionDigits: 2, maximumFractionDigits: 6 });

const readProvider = new ethers.JsonRpcProvider(RPC);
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
  if (on) { btn.dataset.old = btn.innerHTML; btn.disabled = true; btn.style.opacity = ".65"; btn.innerHTML = "⏳ " + label; }
  else { btn.disabled = false; btn.style.opacity = ""; if (btn.dataset.old) btn.innerHTML = btn.dataset.old; }
}
function errText(e) {
  const m = String(e?.shortMessage || e?.reason || e?.message || e);
  if (/user rejected|denied|4001/i.test(m)) return L("Signature rejected in wallet", "Tanda tangan ditolak di wallet");
  return m.slice(0, 220);
}
async function sendTx(label, btn, makeTx) {
  busy(btn, true, label);
  try {
    toast(label + " — " + L("confirm in your wallet…", "konfirmasi di wallet…"));
    const tx = await makeTx();
    toast(label + " " + L("sent", "terkirim") + " " + short(tx.hash) + " — " + L("waiting…", "menunggu…"));
    const rc = await tx.wait();
    if (rc.status !== 1) throw new Error(label + " reverted");
    toast(label + " ✓ " + L("mined block", "blok") + " " + rc.blockNumber);
    addActivity(label, tx.hash, rc.blockNumber);
    return rc;
  } finally { busy(btn, false); }
}
function addActivity(label, hash, block) {
  const box = $("#liveActivity"); if (!box) return;
  const d = document.createElement("div"); d.className = "act";
  d.innerHTML = `<div class="ic ok">✓</div><div><b></b><span><a target="_blank" rel="noopener"></a></span></div><time></time>`;
  d.querySelector("b").textContent = label;
  const a = d.querySelector("a");
  a.href = "https://testnet.bscscan.com/tx/" + hash;
  a.textContent = hash.slice(0, 10) + "…" + hash.slice(-4) + " ↗";
  d.querySelector("time").textContent = "#" + block;
  box.prepend(d);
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
    if (announce) toast(L(`Live: ${count} payments settled ✓`, `Live: ${count} pembayaran selesai ✓`));
    return { count, employer, capHandle };
  } catch (e) {
    setStatus("⚠ RPC: " + errText(e));
    if (announce) toast("RPC: " + errText(e));
  }
}

/* ---------- wallet connect (injected only, no Reown) ---------- */
function pickInjected() {
  if (!window.ethereum) return null;
  const list = window.ethereum.providers;
  if (Array.isArray(list) && list.length)
    return list.find(p => p.isMetaMask) || list.find(p => p.isTrust) || list[0];
  return window.ethereum;
}
async function ensureChain() {
  const id = await ethereum.request({ method: "eth_chainId" });
  if (parseInt(id, 16) === CHAIN_ID) return;
  try {
    await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] });
  } catch (e) {
    if (e.code === 4902) await ethereum.request({ method: "wallet_addEthereumChain", params: [{
      chainId: CHAIN_HEX, chainName: "BNB Smart Chain Testnet",
      nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
      rpcUrls: [RPC], blockExplorerUrls: ["https://testnet.bscscan.com"] }] });
    else throw e;
  }
}
async function connect(btn) {
  ethereum = pickInjected();
  if (!ethereum) {
    toast(L("No injected wallet found — open in MetaMask/Trust browser or install a wallet extension.",
            "Wallet injected tidak ditemukan — buka di browser MetaMask/Trust atau pasang ekstensi wallet."));
    return null;
  }
  busy(btn, true, L("Connecting…", "Menyambung…"));
  try {
    const accounts = await ethereum.request({ method: "eth_requestAccounts" });
    await ensureChain();
    account = ethers.getAddress(accounts[0]);
    const bp = new ethers.BrowserProvider(ethereum);
    signer = await bp.getSigner();
    sdk = null; // rebuilt lazily with this wallet
    const cb = $("#connectBtn");
    if (cb) cb.textContent = "● " + short(account);
    toast(L("Wallet connected", "Wallet tersambung") + " " + short(account) + " · BSC testnet ✓");
    ethereum.on?.("accountsChanged", () => location.reload());
    ethereum.on?.("chainChanged", () => location.reload());
    await refreshReads();
    return account;
  } catch (e) { toast(errText(e)); return null; }
  finally { busy(btn, false);
    if (account) { const cb = $("#connectBtn"); if (cb) cb.textContent = "● " + short(account); } }
}
async function requireWallet(btn) {
  if (account && signer) { await ensureChain(); return true; }
  return !!(await connect(btn));
}
function getSdk() {
  if (!sdk) sdk = new ZamaSDK(createConfig({
    chains: [{ ...bscTestnet, network: RPC }],
    ethereum,
    relayers: { [bscTestnet.id]: web({ offloadEncrypt: false, timeout: 5 * 60_000 }) },
  }));
  return sdk;
}
async function encryptValue(value, contractAddress) {
  toast(L("Encrypting with Zama FHE (relayer)…", "Mengenkripsi pakai Zama FHE (relayer)…"));
  const { encryptedValues, inputProof } = await getSdk().encrypt({
    values: [{ value, type: "euint64" }], contractAddress, userAddress: account });
  return { handle: ethers.hexlify(encryptedValues[0]), proof: ethers.hexlify(inputProof) };
}
const parseAmt = v => {
  const n = String(v).trim().replace(",", ".");
  if (!/^\d+(\.\d{1,6})?$/.test(n)) return null;
  return ethers.parseUnits(n, 6);
};

/* ---------- writes (user wallet signs everything) ---------- */
async function deployMine(btn) {
  if (!await requireWallet(btn)) return;
  try {
    const factory = new ethers.ContractFactory(RITUALPAY_ABI, RITUALPAY_BYTECODE, signer);
    let deployed;
    await sendTx(L("Deploy my RitualPay", "Deploy RitualPay-ku"), btn, async () => {
      deployed = await factory.deploy();
      return deployed.deploymentTransaction();
    });
    myContract = await deployed.getAddress();
    localStorage.setItem(LS_KEY, myContract);
    toast(L("Your RitualPay is live", "RitualPay-mu live") + " " + short(myContract) + " ✓");
    await refreshReads();
  } catch (e) { toast(errText(e)); }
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
  try {
    if ((await usdc.balanceOf(account)) < amt)
      await sendTx(L("Mint USDCMock (free)", "Mint USDCMock (gratis)"), btn, () => usdc.mint(account, amt));
    await sendTx(L("Approve wrap", "Setujui wrap"), btn, () => usdc.approve(CUSDC, amt));
    await sendTx(L("Wrap → cUSDCMock", "Wrap → cUSDCMock"), btn, () => cusdc.wrap(account, amt));
    if (!(await cusdc.isOperator(account, activeContract()))) {
      const until = Math.floor(Date.now() / 1000) + 7 * 86400;
      await sendTx(L("Authorize RitualPay operator (7d)", "Izinkan operator RitualPay (7 hari)"), btn,
        () => cusdc.setOperator(activeContract(), until));
    }
    toast(L("Funded & authorized ✓", "Terisi & terizinkan ✓"));
    await refreshReads();
  } catch (e) { toast(errText(e)); }
}
async function setCap(btn) {
  if (!await requireWallet(btn)) return;
  const amt = parseAmt($("#capAmt")?.value || "");
  if (!amt || amt === 0n) return toast(L("Enter the salary cap", "Isi batas gaji"));
  try {
    const { employer } = await refreshReads();
    if (account.toLowerCase() !== employer.toLowerCase())
      return toast(L("Only the employer can set the cap — deploy your own contract first.",
                     "Hanya employer yang bisa pasang batas — deploy kontrakmu dulu."));
    const enc = await encryptValue(amt, activeContract());
    const r = new ethers.Contract(activeContract(), RITUALPAY_ABI, signer);
    await sendTx(L("Set encrypted cap", "Pasang batas terenkripsi"), btn,
      () => r.setSalaryCap(enc.handle, enc.proof));
    await refreshReads();
  } catch (e) { toast(errText(e)); }
}
async function pay(btn) {
  if (!await requireWallet(btn)) return;
  const to = $("#payAddr").value.trim();
  const amt = parseAmt($("#payAmt").value);
  if (!ethers.isAddress(to)) return toast(L("Agent address must be 0x… (42 chars)", "Alamat agen harus 0x… (42 karakter)"));
  if (!amt || amt === 0n) return toast(L("Enter the salary amount", "Isi nominal gaji"));
  try {
    const { employer, capHandle } = await refreshReads();
    if (account.toLowerCase() !== employer.toLowerCase())
      return toast(L("Only the employer can pay from this contract — deploy your own first (step 1).",
                     "Hanya employer yang bisa bayar dari kontrak ini — deploy milikmu dulu (langkah 1)."));
    if (capHandle === ZERO_HANDLE)
      return toast(L("Set the encrypted salary cap first (step 3).", "Pasang batas gaji terenkripsi dulu (langkah 3)."));
    const enc = await encryptValue(amt, activeContract());
    const r = new ethers.Contract(activeContract(), RITUALPAY_ABI, signer);
    await sendTx(L("Pay agent (encrypted)", "Bayar agen (terenkripsi)"), btn,
      () => r.pay(to, enc.handle, enc.proof));
    toast(L("Settled. Amount stays encrypted — over-cap settles as 0.",
            "Selesai. Nominal tetap terenkripsi — lewat batas jadi 0."));
    await refreshReads();
  } catch (e) { toast(errText(e)); }
}
async function grantAuditor(btn) {
  if (!await requireWallet(btn)) return;
  const agent = $("#audAgent")?.value.trim(), auditor = $("#audAddr")?.value.trim();
  if (!ethers.isAddress(agent || "") || !ethers.isAddress(auditor || ""))
    return toast(L("Fill agent + auditor addresses (0x…)", "Isi alamat agen + auditor (0x…)"));
  try {
    const r = new ethers.Contract(activeContract(), RITUALPAY_ABI, signer);
    await sendTx(L("Grant auditor", "Beri izin auditor"), btn, () => r.grantAuditor(agent, auditor));
  } catch (e) { toast(errText(e)); }
}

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
    toast(L("Sign the decrypt permission in your wallet…", "Tanda tangani izin dekripsi di wallet…"));
    const clear = await getSdk().decryption.decryptValues(inputs);
    const bal = balHandle !== ZERO_HANDLE ? clear[balHandle] : undefined;
    const tot = totalHandle !== ZERO_HANDLE ? clear[totalHandle] : undefined;
    if (bal !== undefined)
      $("#balanceAmt").innerHTML = fmt6(BigInt(bal)) + " <small>cUSDCMock</small>";
    $("#balanceSub").textContent =
      (tot !== undefined ? `totalPaid ${fmt6(BigInt(tot))} cUSDCMock · ` : "") +
      L("decrypted for you only · auto-hides in 10s", "didekripsi untukmu saja · sembunyi 10 dtk");
    toast(L("Decrypted ✓ only you see this", "Terdekripsi ✓ hanya kamu yang lihat"));
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { hideBalance(); toast(L("Balance hidden again 🔒", "Saldo disembunyikan lagi 🔒")); }, 10000);
  } catch (e) { toast(L("Decrypt failed: ", "Dekripsi gagal: ") + errText(e)); }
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
    $("#lookupOut").innerHTML =
      `totalPaid <code>${short(total)}</code> 🔒<br>lastPaid <code>${short(last)}</code> 🔒<br>` +
      `cUSDCMock <code>${short(bal)}</code> 🔒<br>` +
      L("Handles are public; values decrypt only for employer / agent / granted auditor.",
        "Handle publik; nilai hanya didekripsi employer / agen / auditor berizin.");
    toast(L("Handles read live ✓", "Handle dibaca live ✓"));
  } catch (e) { toast(errText(e)); }
  finally { busy(btn, false); }
}

/* ---------- wiring ---------- */
function wire() {
  $("#connectBtn")?.addEventListener("click", e => connect(e.currentTarget));
  $("#deployBtn")?.addEventListener("click", e => deployMine(e.currentTarget));
  $("#wrapBtn")?.addEventListener("click", e => fundWrap(e.currentTarget));
  $("#capBtn")?.addEventListener("click", e => setCap(e.currentTarget));
  $("#execBtn")?.addEventListener("click", e => pay(e.currentTarget));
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
  refreshReads();
  // Silent reconnect if wallet already authorized this site.
  const inj = pickInjected();
  if (inj) inj.request({ method: "eth_accounts" }).then(async accs => {
    if (accs?.length) { ethereum = inj; account = ethers.getAddress(accs[0]);
      signer = await new ethers.BrowserProvider(inj).getSigner();
      const cb = $("#connectBtn"); if (cb) cb.textContent = "● " + short(account);
      refreshReads(); }
  }).catch(() => {});
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
else wire();

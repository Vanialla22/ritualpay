// RitualPay retry: encrypt -> setSalaryCap(500) -> pay(250) -> pay over-cap(900)
// -> decrypt totalPaid. NO deploy/mint/wrap/setOperator (already done on-chain).
// Idempotent-ish: skips steps already reflected in on-chain state.
// Key read from ~/.config/ritualpay/agent.key (mode 600), never printed.
import { ethers } from "ethers";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet } from "@zama-fhe/sdk/chains";

// NOTE: do NOT override undici dispatcher - breaks TLS through egress proxy
// (ERR_SSL_WRONG_VERSION_NUMBER on SDK viem fetch, verified 27 Dec 2026).

const RPC = "https://bsc-testnet-rpc.publicnode.com";
const RITUAL = "0x4287B2F2cA581fd7dcB1601E2409a69f1BED0FB9";
const CUSDC = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const provider = new ethers.JsonRpcProvider(RPC);
const key = readFileSync(`${homedir()}/.config/ritualpay/agent.key`, "utf8").trim();
const wallet = new ethers.Wallet(key, provider);
const employer = wallet.address;
const agent = ethers.computeAddress(ethers.keccak256(ethers.toUtf8Bytes("ritualpay-demo-agent")));
const artifact = JSON.parse(readFileSync("artifacts/contracts/RitualPay.sol/RitualPay.json", "utf8"));
const ritual = new ethers.Contract(RITUAL, artifact.abi, wallet);
const cusdc = new ethers.Contract(CUSDC, [
  "function isOperator(address,address) view returns(bool)",
  "function confidentialBalanceOf(address) view returns(bytes32)"], wallet);

const OUT = "retry-pay-result.json";
const out = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { txs: {} };
out.employer = employer; out.agent = agent; out.ritualPay = RITUAL; out.chainId = 97;
const save = () => writeFileSync(OUT, JSON.stringify(out, null, 2));
const ts = () => new Date().toISOString();
const log = (...a) => console.log(ts(), ...a);

async function send(label, txPromise) {
  const tx = await txPromise;
  log(label, "sent", tx.hash);
  const rc = await tx.wait();
  out.txs[label] = { hash: tx.hash, gasUsed: rc.gasUsed.toString(), block: rc.blockNumber, status: rc.status };
  save();
  log(label, "mined block", rc.blockNumber, "gas", rc.gasUsed.toString(), "status", rc.status);
  if (rc.status !== 1) throw new Error(label + " reverted");
  return rc;
}

log("employer", employer, "agent", agent);
log("tBNB", ethers.formatEther(await provider.getBalance(employer)),
    "nonce", await provider.getTransactionCount(employer));
let pc = Number(await ritual.paymentCount());
log("paymentCount before", pc, "isOperator", await cusdc.isOperator(employer, RITUAL),
    "capHandle", await ritual.salaryCap());
if (!(await cusdc.isOperator(employer, RITUAL))) throw new Error("operator expired/false - stop");

const config = createConfig({
  chains: [{ ...bscTestnet, network: RPC }],
  provider, signer: wallet,
  relayers: { [bscTestnet.id]: node() },
});
const sdk = new ZamaSDK(config);

async function enc(label, value) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const t0 = Date.now();
    try {
      log(`encrypt ${label} attempt ${attempt} value=${value}`);
      const { encryptedValues, inputProof } = await sdk.encrypt({
        values: [{ value, type: "euint64" }],
        contractAddress: RITUAL, userAddress: employer,
      });
      log(`encrypt ${label} OK in ${((Date.now() - t0) / 1000).toFixed(1)}s handle=${ethers.hexlify(encryptedValues[0])}`);
      return { handle: ethers.hexlify(encryptedValues[0]), proof: ethers.hexlify(inputProof) };
    } catch (e) {
      log(`encrypt ${label} attempt ${attempt} FAILED after ${((Date.now() - t0) / 1000).toFixed(1)}s:`,
          String(e.message || e).slice(0, 400), e.cause ? "| cause: " + String(e.cause.message || e.cause).slice(0, 200) : "");
      if (attempt === 3) throw e;
      await new Promise(r => setTimeout(r, 10_000));
    }
  }
}

const M = 10n ** 6n;
const ZERO = "0x" + "0".repeat(64);

// 1. Salary cap 500 (skip if already set)
if ((await ritual.salaryCap()) === ZERO) {
  const cap = await enc("cap500", 500n * M);
  await send("setSalaryCap500", ritual.setSalaryCap(cap.handle, cap.proof));
} else log("cap already set, skip");

// 2. Pay 250 (skip if paymentCount >= 1)
pc = Number(await ritual.paymentCount());
if (pc < 1) {
  const sal = await enc("salary250", 250n * M);
  await send("payAgent250", ritual.pay(agent, sal.handle, sal.proof));
} else log("pay250 already done, skip");
log("paymentCount", (await ritual.paymentCount()).toString(),
    "agentHandle", await cusdc.confidentialBalanceOf(agent),
    "lastPaidHandle", await ritual.lastPaid(agent),
    "totalPaidHandle", await ritual.totalPaid(agent));

// 3. Over-cap 900 -> encrypted 0 transfer (skip if paymentCount >= 2)
pc = Number(await ritual.paymentCount());
if (pc < 2) {
  const over = await enc("overCap900", 900n * M);
  await send("payOverCap900", ritual.pay(agent, over.handle, over.proof));
} else log("over-cap already done, skip");
out.paymentCountAfter = (await ritual.paymentCount()).toString();
out.agentHandle = await cusdc.confidentialBalanceOf(agent);
out.totalPaidHandle = await ritual.totalPaid(agent);
out.lastPaidHandle = await ritual.lastPaid(agent);
out.employerHandle = await cusdc.confidentialBalanceOf(employer);
save();
log("paymentCount after", out.paymentCountAfter);

// 4. Decrypt totalPaid + lastPaid + cap (employer ACL)
for (const [label, handle] of [["totalPaid", out.totalPaidHandle], ["lastPaid", out.lastPaidHandle],
                               ["salaryCap", await ritual.salaryCap()]]) {
  const t0 = Date.now();
  try {
    const clear = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: RITUAL }]);
    const vals = Object.values(clear).map(String);
    out["decrypted_" + label] = vals;
    log(`decrypt ${label} OK in ${((Date.now() - t0) / 1000).toFixed(1)}s =`, vals,
        vals.length ? `(= ${Number(BigInt(vals[0])) / 1e6} cUSDC)` : "");
  } catch (e) {
    out["decryptError_" + label] = String(e.message || e).slice(0, 400);
    log(`decrypt ${label} FAILED:`, out["decryptError_" + label]);
  }
  save();
}

out.tBNBremaining = ethers.formatEther(await provider.getBalance(employer));
out.nonceAfter = await provider.getTransactionCount(employer);
save();
log("DONE tBNB", out.tBNBremaining, "nonce", out.nonceAfter);
console.log(JSON.stringify(out, null, 2));

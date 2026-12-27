// RitualPay test demo: pay confidential salary to "tester" (own key, mode 600),
// over-cap attempt, then decrypt from BOTH employer and tester sides.
// Cap 500 already set on-chain. Keys never printed.
import { ethers } from "ethers";
import { readFileSync, writeFileSync, existsSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet } from "@zama-fhe/sdk/chains";

const RPC = "https://bsc-testnet-rpc.publicnode.com";
const RITUAL = "0x4287B2F2cA581fd7dcB1601E2409a69f1BED0FB9";
const CUSDC = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const provider = new ethers.JsonRpcProvider(RPC);
const dir = `${homedir()}/.config/ritualpay`;
const employerWallet = new ethers.Wallet(readFileSync(`${dir}/agent.key`, "utf8").trim(), provider);
const employer = employerWallet.address;

// tester: create once, key mode 600
let testerWallet;
if (existsSync(`${dir}/tester.key`)) {
  testerWallet = new ethers.Wallet(readFileSync(`${dir}/tester.key`, "utf8").trim(), provider);
} else {
  testerWallet = ethers.Wallet.createRandom().connect(provider);
  writeFileSync(`${dir}/tester.key`, testerWallet.privateKey, { mode: 0o600 });
  chmodSync(`${dir}/tester.key`, 0o600);
}
const tester = testerWallet.address;
writeFileSync(`${dir}/tester.address`, tester + "\n");
console.log("tester address (public, for faucet):", tester);
console.log("tester tBNB:", ethers.formatEther(await provider.getBalance(tester)));

const artifact = JSON.parse(readFileSync("artifacts/contracts/RitualPay.sol/RitualPay.json", "utf8"));
const ritual = new ethers.Contract(RITUAL, artifact.abi, employerWallet);
const cusdc = new ethers.Contract(CUSDC, [
  "function isOperator(address,address) view returns(bool)",
  "function confidentialBalanceOf(address) view returns(bytes32)"], employerWallet);

const OUT = "pay-tester-result.json";
const out = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { txs: {} };
out.employer = employer; out.tester = tester; out.ritualPay = RITUAL; out.chainId = 97;
const save = () => writeFileSync(OUT, JSON.stringify(out, null, 2));
const log = (...a) => console.log(new Date().toISOString(), ...a);
save();

log("paymentCount before", (await ritual.paymentCount()).toString(),
    "isOperator", await cusdc.isOperator(employer, RITUAL),
    "employer tBNB", ethers.formatEther(await provider.getBalance(employer)));
if (!(await cusdc.isOperator(employer, RITUAL))) throw new Error("operator false - stop");

function makeSdk(signer) {
  return new ZamaSDK(createConfig({
    chains: [{ ...bscTestnet, network: RPC }],
    provider, signer,
    relayers: { [bscTestnet.id]: node() },
  }));
}
const sdkEmployer = makeSdk(employerWallet);
const sdkTester = makeSdk(testerWallet);

async function enc(label, value) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const t0 = Date.now();
    try {
      log(`encrypt ${label} attempt ${attempt}`);
      const { encryptedValues, inputProof } = await sdkEmployer.encrypt({
        values: [{ value, type: "euint64" }], contractAddress: RITUAL, userAddress: employer,
      });
      log(`encrypt ${label} OK ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      return { handle: ethers.hexlify(encryptedValues[0]), proof: ethers.hexlify(inputProof) };
    } catch (e) {
      log(`encrypt ${label} attempt ${attempt} FAILED:`, String(e.message || e).slice(0, 300));
      if (attempt === 3) throw e;
      await new Promise(r => setTimeout(r, 10_000));
    }
  }
}
async function send(label, txPromise) {
  const tx = await txPromise;
  log(label, "sent", tx.hash);
  const rc = await tx.wait();
  out.txs[label] = { hash: tx.hash, gasUsed: rc.gasUsed.toString(), block: rc.blockNumber, status: rc.status };
  save();
  log(label, "mined block", rc.blockNumber, "gas", rc.gasUsed.toString(), "status", rc.status);
  if (rc.status !== 1) throw new Error(label + " reverted");
}

const M = 10n ** 6n;
if (!out.txs.payTester250) {
  const sal = await enc("testerSalary250", 250n * M);
  await send("payTester250", ritual.pay(tester, sal.handle, sal.proof));
} else log("payTester250 already done, skip");
log("paymentCount", (await ritual.paymentCount()).toString(),
    "testerHandle", await cusdc.confidentialBalanceOf(tester));

if (!out.txs.payTesterOverCap900) {
  const over = await enc("testerOverCap900", 900n * M);
  await send("payTesterOverCap900", ritual.pay(tester, over.handle, over.proof));
} else log("over-cap already done, skip");

out.paymentCountAfter = (await ritual.paymentCount()).toString();
out.testerBalanceHandle = await cusdc.confidentialBalanceOf(tester);
out.totalPaidHandle = await ritual.totalPaid(tester);
out.lastPaidHandle = await ritual.lastPaid(tester);
save();
log("paymentCount after", out.paymentCountAfter);

async function decrypt(label, sdk, handle, contractAddress) {
  const t0 = Date.now();
  try {
    const clear = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress }]);
    const vals = Object.values(clear).map(String);
    out["decrypted_" + label] = vals;
    log(`decrypt ${label} OK ${((Date.now() - t0) / 1000).toFixed(1)}s =`, vals,
        vals.length ? `(= ${Number(BigInt(vals[0])) / 1e6} cUSDC)` : "");
  } catch (e) {
    out["decryptError_" + label] = String(e.message || e).slice(0, 400);
    log(`decrypt ${label} FAILED:`, out["decryptError_" + label]);
  }
  save();
}
await decrypt("employer_totalPaidTester", sdkEmployer, out.totalPaidHandle, RITUAL);
await decrypt("tester_totalPaid", sdkTester, out.totalPaidHandle, RITUAL);
await decrypt("tester_lastPaid", sdkTester, out.lastPaidHandle, RITUAL);
await decrypt("tester_cUSDCBalance", sdkTester, out.testerBalanceHandle, CUSDC);

out.employerTBNBremaining = ethers.formatEther(await provider.getBalance(employer));
out.testerTBNB = ethers.formatEther(await provider.getBalance(tester));
save();
log("DONE employer tBNB", out.employerTBNBremaining, "tester tBNB", out.testerTBNB);
console.log(JSON.stringify(out, null, 2));

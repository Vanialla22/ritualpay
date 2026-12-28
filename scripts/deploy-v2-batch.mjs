// RitualPay v2: deploy payBatch contract, set cap 500, ONE batch tx paying
// AGENT-01 100 + TESTER 100 + AGENT-01 over-cap 900 (->0), decrypt totals.
// Employer = demo wallet (key mode 600, never printed). BSC testnet only.
import { ethers } from "ethers";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet } from "@zama-fhe/sdk/chains";

const RPC = "https://bsc-testnet-rpc.publicnode.com";
const CUSDC = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const AGENT = "0x752f4aC8C2aa756010d0034f9FFDDCBa35835D15";
const TESTER = "0xCe9607ad0a40bd37D06C93cDCAe6FB80E9Cb69DF";
const provider = new ethers.JsonRpcProvider(RPC);
const dir = `${homedir()}/.config/ritualpay`;
const wallet = new ethers.Wallet(readFileSync(`${dir}/agent.key`, "utf8").trim(), provider);
const employer = wallet.address;
const artifact = JSON.parse(readFileSync("artifacts/contracts/RitualPay.sol/RitualPay.json", "utf8"));
const OUT = "deploy-v2-batch-result.json";
const out = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { txs: {} };
const save = () => writeFileSync(OUT, JSON.stringify(out, null, 2));
const log = (...a) => console.log(new Date().toISOString(), ...a);
out.employer = employer; out.chainId = 97; save();
log("employer", employer, "tBNB", ethers.formatEther(await provider.getBalance(employer)));

let ritual;
if (!out.ritualPayV2) {
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
  ritual = await factory.deploy({ gasLimit: 1_400_000n });
  const tx = ritual.deploymentTransaction();
  log("deploy sent", tx.hash);
  const rc = await tx.wait();
  out.ritualPayV2 = await ritual.getAddress();
  out.txs.deploy = { hash: tx.hash, gasUsed: rc.gasUsed.toString(), block: rc.blockNumber, status: rc.status };
  save(); log("deployed", out.ritualPayV2, "gas", rc.gasUsed.toString());
} else {
  ritual = new ethers.Contract(out.ritualPayV2, artifact.abi, wallet);
  log("reuse deployed", out.ritualPayV2);
}
const RITUAL = out.ritualPayV2;
const cusdc = new ethers.Contract(CUSDC, [
  "function isOperator(address,address) view returns(bool)",
  "function setOperator(address,uint48)",
  "function confidentialBalanceOf(address) view returns(bytes32)"], wallet);

async function send(label, txPromise) {
  const tx = await txPromise;
  log(label, "sent", tx.hash);
  const rc = await tx.wait();
  out.txs[label] = { hash: tx.hash, gasUsed: rc.gasUsed.toString(), block: rc.blockNumber, status: rc.status };
  save();
  log(label, "mined", rc.blockNumber, "gas", rc.gasUsed.toString(), "status", rc.status);
  if (rc.status !== 1) throw new Error(label + " reverted");
}
if (!(await cusdc.isOperator(employer, RITUAL))) {
  const until = Math.floor(Date.now() / 1000) + 7 * 86400;
  await send("setOperator", cusdc.setOperator(RITUAL, until, { gasLimit: 120_000n }));
} else log("operator already true");

const sdk = new ZamaSDK(createConfig({
  chains: [{ ...bscTestnet, network: RPC }],
  provider, signer: wallet,
  relayers: { [bscTestnet.id]: node() },
}));
async function encMany(label, values) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      log(`encrypt ${label} attempt ${attempt} (${values.length} values, one proof)`);
      const { encryptedValues, inputProof } = await sdk.encrypt({
        values: values.map(value => ({ value, type: "euint64" })),
        contractAddress: RITUAL, userAddress: employer,
      });
      log(`encrypt ${label} OK`);
      return { handles: encryptedValues.map(h => ethers.hexlify(h)), proof: ethers.hexlify(inputProof) };
    } catch (e) {
      log(`encrypt ${label} attempt ${attempt} FAILED:`, String(e.message || e).slice(0, 300));
      if (attempt === 3) throw e;
      await new Promise(r => setTimeout(r, 10_000));
    }
  }
}
const M = 10n ** 6n;
if (!out.txs.setCap500) {
  const cap = await encMany("cap500", [500n * M]);
  await send("setCap500", ritual.setSalaryCap(cap.handles[0], cap.proof, { gasLimit: 1_100_000n }));
} else log("cap already set, skip");

if (!out.txs.payBatch3) {
  const batch = await encMany("batch100_100_900", [100n * M, 100n * M, 900n * M]);
  await send("payBatch3", ritual.payBatch([AGENT, TESTER, AGENT], batch.handles, batch.proof,
    { gasLimit: 4_500_000n }));
} else log("batch already done, skip");

out.paymentCountAfter = (await ritual.paymentCount()).toString();
out.agentTotalHandle = await ritual.totalPaid(AGENT);
out.testerTotalHandle = await ritual.totalPaid(TESTER);
out.agentLastHandle = await ritual.lastPaid(AGENT);
save();
log("paymentCount", out.paymentCountAfter);
for (const [label, handle] of [["agentTotal", out.agentTotalHandle],
                               ["testerTotal", out.testerTotalHandle],
                               ["agentLast", out.agentLastHandle]]) {
  try {
    const clear = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: RITUAL }]);
    const vals = Object.values(clear).map(String);
    out["decrypted_" + label] = vals;
    log("decrypt", label, vals, vals.length ? `= ${Number(BigInt(vals[0])) / 1e6} cUSDC` : "");
  } catch (e) {
    out["decryptError_" + label] = String(e.message || e).slice(0, 400);
    log("decrypt", label, "FAILED", out["decryptError_" + label]);
  }
  save();
}
out.employerTBNBremaining = ethers.formatEther(await provider.getBalance(employer));
save();
log("DONE", JSON.stringify(out, null, 2));

// RitualPay deploy + end-to-end confidential payroll on BSC testnet (97).
// Zero modal: tBNB from official faucet, USDCMock minted free, wrapped to
// cUSDCMock (ERC-7984), salary paid encrypted under an encrypted cap.
// Key read from ~/.config/ritualpay/agent.key (mode 600), never printed.
import { ethers } from "ethers";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet } from "@zama-fhe/sdk/chains";

const RPC = "https://bsc-testnet-rpc.publicnode.com";
const CUSDC = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const USDC = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
const provider = new ethers.JsonRpcProvider(RPC);
const key = readFileSync(`${homedir()}/.config/ritualpay/agent.key`, "utf8").trim();
const wallet = new ethers.Wallet(key, provider);
const employer = wallet.address;
// Demo agent recipient: deterministic throwaway address (no key needed to receive)
const agent = ethers.computeAddress(ethers.keccak256(ethers.toUtf8Bytes("ritualpay-demo-agent")));
const out = { employer, agent, chainId: 97, txs: {} };
const log = (...a) => console.log(...a);
async function send(label, txPromise) {
  const tx = await txPromise;
  const rc = await tx.wait();
  out.txs[label] = { hash: tx.hash, gasUsed: rc.gasUsed.toString(), block: rc.blockNumber };
  log(label, tx.hash, "gas", rc.gasUsed.toString());
  return rc;
}

log("employer", employer, "tBNB", ethers.formatEther(await provider.getBalance(employer)));

// 1. Deploy RitualPay
const artifact = JSON.parse(readFileSync("artifacts/contracts/RitualPay.sol/RitualPay.json", "utf8"));
const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
const ritual = await factory.deploy();
await ritual.waitForDeployment();
out.ritualPay = await ritual.getAddress();
const depRc = await ritual.deploymentTransaction().wait();
out.txs.deploy = { hash: ritual.deploymentTransaction().hash, gasUsed: depRc.gasUsed.toString(), block: depRc.blockNumber };
log("RitualPay deployed", out.ritualPay, out.txs.deploy.hash, "gas", depRc.gasUsed.toString());

// 2. Mint 1000 USDCMock (free, open mint) -> approve -> wrap to cUSDCMock
const usdc = new ethers.Contract(USDC, [
  "function mint(address,uint256)", "function approve(address,uint256) returns(bool)",
  "function balanceOf(address) view returns(uint256)"], wallet);
const cusdc = new ethers.Contract(CUSDC, [
  "function wrap(address,uint256) returns(bytes32)",
  "function setOperator(address,uint48)",
  "function isOperator(address,address) view returns(bool)",
  "function confidentialBalanceOf(address) view returns(bytes32)"], wallet);
const AMT = 1000n * 10n ** 6n;
await send("mintUSDCMock", usdc.mint(employer, AMT));
log("USDCMock balance", (await usdc.balanceOf(employer)).toString());
await send("approveWrap", usdc.approve(CUSDC, AMT));
await send("wrap", cusdc.wrap(employer, AMT));
log("employer cUSDC handle", await cusdc.confidentialBalanceOf(employer));

// 3. Authorize RitualPay as ERC-7984 operator (1 day)
const until = Math.floor(Date.now() / 1000) + 86400;
await send("setOperator", cusdc.setOperator(out.ritualPay, until));
log("isOperator", await cusdc.isOperator(employer, out.ritualPay));

// 4. Zama SDK encrypt: cap 500, salary 250 (6 decimals)
const config = createConfig({
  chains: [{ ...bscTestnet, network: RPC }],
  provider, signer: wallet,
  relayers: { [bscTestnet.id]: node() },
});
const sdk = new ZamaSDK(config);
async function enc(value) {
  const { encryptedValues, inputProof } = await sdk.encrypt({
    values: [{ value, type: "euint64" }],
    contractAddress: out.ritualPay, userAddress: employer,
  });
  return { handle: ethers.hexlify(encryptedValues[0]), proof: ethers.hexlify(inputProof) };
}
const cap = await enc(500n * 10n ** 6n);
await send("setSalaryCap", ritual.setSalaryCap(cap.handle, cap.proof));

const sal = await enc(250n * 10n ** 6n);
await send("payAgent250", ritual.pay(agent, sal.handle, sal.proof));
log("agent cUSDC handle", await cusdc.confidentialBalanceOf(agent));
log("paymentCount", (await ritual.paymentCount()).toString());
log("lastPaid handle", await ritual.lastPaid(agent));

// 5. Over-cap attempt: 900 > cap 500 -> encrypted 0, no revert
const over = await enc(900n * 10n ** 6n);
await send("payOverCap900", ritual.pay(agent, over.handle, over.proof));
log("paymentCount", (await ritual.paymentCount()).toString());

// 6. Employer decrypts totalPaid(agent) via relayer (selective disclosure)
try {
  const totalHandle = await ritual.totalPaid(agent);
  const clear = await sdk.decryption.decryptValues([{ encryptedValue: totalHandle, contractAddress: out.ritualPay }]);
  out.decryptedTotalPaid = Object.values(clear).map(String);
  log("decrypted totalPaid(agent)", out.decryptedTotalPaid);
} catch (e) {
  out.decryptError = String(e.message || e).slice(0, 300);
  log("decrypt failed:", out.decryptError);
}

out.tBNBremaining = ethers.formatEther(await provider.getBalance(employer));
writeFileSync("deployments-bsc-testnet.json", JSON.stringify(out, null, 2));
log("DONE", JSON.stringify(out, null, 2));

#!/usr/bin/env node
// RitualPay MCP server (stdio, zero extra deps).
// Additive feature: lets an AI agent run confidential payroll by prompt.
// Employer key stays local (env RITUALPAY_KEY_FILE, default ~/.config/ritualpay/agent.key).
// BSC testnet only. Amounts encrypted via Zama relayer, cap enforced on-chain.
import { ethers } from "ethers";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { createInterface } from "node:readline";
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet } from "@zama-fhe/sdk/chains";

const RPC = process.env.RITUALPAY_RPC || "https://bsc-testnet.bnbchain.org";
const RITUAL = process.env.RITUALPAY_CONTRACT || "0x9C0D64EcAE4e95e78B91a8Fa40895d355F6Ee1Be";
const KEY_FILE = process.env.RITUALPAY_KEY_FILE || `${homedir()}/.config/ritualpay/agent.key`;
const M = 10n ** 6n;
const USDC = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
const CUSDC = "0xbD875FBC6048461f703691793049Da082CeF9e78";

const provider = new ethers.JsonRpcProvider(RPC);
const artifact = JSON.parse(readFileSync(new URL("./ritualpay-abi.json", import.meta.url), "utf8"));
const ritualRead = new ethers.Contract(RITUAL, artifact.abi, provider);
let _wallet = null, _ritual = null;
function wallet() { // lazy: key only read when a paying tool runs
  if (!_wallet) {
    let key;
    try { key = readFileSync(KEY_FILE, "utf8").trim(); }
    catch { throw new Error("Employer key file not readable"); }
    try { _wallet = new ethers.Wallet(key, provider); }
    catch { throw new Error("Employer key file is not a valid private key"); }
    _ritual = new ethers.Contract(RITUAL, artifact.abi, _wallet);
  }
  return _wallet;
}
function ritual() { wallet(); return _ritual; }
async function assertCap() {
  const cap = await ritualRead.salaryCap();
  if (!cap || /^0x0+$/.test(cap)) throw new Error("Salary cap not set yet — run ritualpay_set_cap first");
}
async function assertEmployer() {
  const employer = await ritualRead.employer();
  if (wallet().address.toLowerCase() !== employer.toLowerCase())
    throw new Error(`Key file ${wallet().address} is not the employer of contract ${RITUAL} (employer ${employer}). ` +
      "For paying tools, deploy your own RitualPay contract and set RITUALPAY_CONTRACT to it and " +
      "RITUALPAY_KEY_FILE to that contract employer's local key file. The default canonical contract is for status/read-only demo.");
}
function parseAmount(v, label = "Amount") {
  if (typeof v === "number" && !Number.isFinite(v)) throw new Error(`${label} must be a finite number`);
  let micro;
  try { micro = ethers.parseUnits(String(v), 6); }
  catch { throw new Error(`${label} is not a valid amount: ${v}`); }
  if (micro <= 0n) throw new Error(`${label} must be > 0`);
  return micro;
}
let sdk = null;
function getSdk() {
  if (!sdk) sdk = new ZamaSDK(createConfig({
    chains: [{ ...bscTestnet, network: RPC,
      keyVerification: { ...bscTestnet.keyVerification,
        chain: { ...bscTestnet.keyVerification.chain,
          network: "https://sepolia.drpc.org" } } }],
    provider, signer: wallet(),
    relayers: { [bscTestnet.id]: node() },
  }));
  return sdk;
}
async function encrypt(amounts) {
  const { encryptedValues, inputProof } = await getSdk().encrypt({
    values: amounts.map(v => ({ value: v, type: "euint64" })),
    contractAddress: RITUAL, userAddress: wallet().address,
  });
  return { handles: encryptedValues.map(h => ethers.hexlify(h)), proof: ethers.hexlify(inputProof) };
}
function checkRow(addr, amt) {
  if (!ethers.isAddress(addr || "")) throw new Error(`Invalid EVM address: ${addr}`);
  return parseAmount(amt, `Amount for ${addr}`);
}
const TOOLS = [
  { name: "ritualpay_status", description: "RitualPay contract, employer, payment count, tBNB balance (BSC testnet)",
    inputSchema: { type: "object", properties: {} } },
  { name: "ritualpay_pay_agent", description: "Pay ONE agent a confidential salary (encrypted, cap enforced, over-cap settles 0)",
    inputSchema: { type: "object", required: ["address", "amount"], properties: {
      address: { type: "string", description: "Agent EVM address 0x..." },
      amount: { type: ["number", "string"], description: "Salary in cUSDCMock units, e.g. 250" } } } },
  { name: "ritualpay_multi_pay", description: "Payday: pay 2-10 agents in ONE transaction, all salaries encrypted, same encrypted cap per row",
    inputSchema: { type: "object", required: ["rows"], properties: {
      rows: { type: "array", minItems: 2, maxItems: 10, items: { type: "object",
        required: ["address", "amount"], properties: {
          address: { type: "string" }, amount: { type: ["number", "string"] } } } } } } },
  { name: "ritualpay_mint_wrap", description: "Mint free USDCMock and wrap to confidential cUSDCMock, authorize RitualPay operator",
    inputSchema: { type: "object", properties: { amount: { type: ["number", "string"], description: "Amount, default 1000" } } } },
  { name: "ritualpay_set_cap", description: "Set encrypted salary cap (over-cap payments settle 0)",
    inputSchema: { type: "object", required: ["amount"], properties: { amount: { type: ["number", "string"] } } } },
];
async function callTool(name, args = {}) {
  if (name === "ritualpay_status") {
    const employer = await ritualRead.employer();
    return { contract: RITUAL, employer, chainId: 97,
      paymentCount: (await ritualRead.paymentCount()).toString(),
      tBNB: ethers.formatEther(await provider.getBalance(employer)) };
  }
  if (name === "ritualpay_pay_agent") {
    const micro = checkRow(args.address, args.amount);
    await assertEmployer(); await assertCap();
    const enc = await encrypt([micro]);
    const tx = await ritual().pay(args.address, enc.handles[0], enc.proof, { gasLimit: 1_200_000n });
    const rc = await tx.wait();
    return { tx: tx.hash, status: rc.status, block: rc.blockNumber,
      note: "Amount encrypted; over-cap settles 0" };
  }
  if (name === "ritualpay_multi_pay") {
    const rows = args.rows || [];
    if (rows.length < 2 || rows.length > 10) throw new Error("Multi pay needs 2-10 agents");
    const micros = rows.map(r => checkRow(r.address, r.amount));
    await assertEmployer(); await assertCap();
    const enc = await encrypt(micros);
    const tx = await ritual().payBatch(rows.map(r => r.address), enc.handles, enc.proof,
      { gasLimit: BigInt(700_000 + rows.length * 800_000) });
    const rc = await tx.wait();
    return { tx: tx.hash, status: rc.status, block: rc.blockNumber, agents: rows.length,
      note: "One tx, amounts encrypted, over-cap rows settle 0" };
  }
  if (name === "ritualpay_mint_wrap") {
    const amt = parseAmount(args.amount ?? 1000, "Mint amount");
    const usdc = new ethers.Contract(USDC, ["function mint(address,uint256)","function approve(address,uint256) returns(bool)"], wallet());
    const cusdc = new ethers.Contract(CUSDC, ["function wrap(address,uint256) returns(bytes32)","function isOperator(address,address) view returns(bool)","function setOperator(address,uint48)"], wallet());
    const txs = {};
    txs.mint = (await (await usdc.mint(wallet().address, amt, { gasLimit: 120_000n })).wait()).hash;
    txs.approve = (await (await usdc.approve(CUSDC, amt, { gasLimit: 100_000n })).wait()).hash;
    txs.wrap = (await (await cusdc.wrap(wallet().address, amt, { gasLimit: 650_000n })).wait()).hash;
    if (!(await cusdc.isOperator(wallet().address, RITUAL))) {
      const until = Math.floor(Date.now() / 1000) + 7 * 86400;
      txs.setOperator = (await (await cusdc.setOperator(RITUAL, until, { gasLimit: 120_000n })).wait()).hash;
    }
    return { amount: ethers.formatUnits(amt, 6), txs, note: "Free testnet mock, wrapped confidential" };
  }
  if (name === "ritualpay_set_cap") {
    const micro = parseAmount(args.amount, "Cap");
    await assertEmployer();
    const enc = await encrypt([micro]);
    const tx = await ritual().setSalaryCap(enc.handles[0], enc.proof, { gasLimit: 1_100_000n });
    const rc = await tx.wait();
    return { tx: tx.hash, status: rc.status, note: "Cap encrypted on-chain" };
  }
  throw new Error(`Unknown tool ${name}`);
}
const send = obj => process.stdout.write(JSON.stringify(obj) + "\n");
const rl = createInterface({ input: process.stdin });
let queue = Promise.resolve();
rl.on("close", () => { queue.then(() => process.exit(0)); });
async function handle(line) {
  if (!line.trim()) return;
  let req; try { req = JSON.parse(line); } catch { return; }
  const { id, method, params } = req;
  try {
    if (method === "initialize") send({ jsonrpc: "2.0", id, result: {
      protocolVersion: params?.protocolVersion || "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "ritualpay-mcp", version: "0.1.2" } } });
    else if (method === "ping") send({ jsonrpc: "2.0", id, result: {} });
    else if (method === "tools/list") send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    else if (method === "tools/call") {
      const out = await callTool(params.name, params.arguments);
      send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(out, null, 2) }] } });
    }
    else if (id !== undefined) send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found ${method}` } });
  } catch (e) {
    if (id !== undefined) send({ jsonrpc: "2.0", id, result: {
      isError: true, content: [{ type: "text", text: String(e.message || e) }] } });
  }
}
rl.on("line", line => { queue = queue.then(() => handle(line)); });

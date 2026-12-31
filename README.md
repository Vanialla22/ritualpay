<p align="center"><img src="frontend/assets/logo-mark.png" width="180" alt="RitualPay logo"></p>

# RitualPay

**Confidential AI-agent payroll on BNB Chain, powered by Zama FHE.**

AI agents can do real work. But when it is time to pay them, should everyone on a public blockchain be able to see their salaries?

RitualPay explores a more private way to pay AI agents: salary amounts, payroll caps, totals, and balances are encrypted with Fully Homomorphic Encryption (FHE), while the smart contract can still enforce payment rules.

> Still building, still learning, and occasionally negotiating with bugs at 2 AM. 😂

**Live demo:** https://ritualpay.vercel.app  
**Judge quick path:** https://ritualpay.vercel.app/?judge=1  
**Backup demo:** https://vanialla22.github.io/ritualpay/  
**HackQuest:** https://hackquest.io/projects/RitualPay  
**Demo video:** https://youtu.be/SJG2V6KKDhE  
**X introduction:** https://x.com/Vaniabona1/status/2137557452166221990

---

## Feature by feature

| Feature | What it does | Proof |
|---|---|---|
| Multi pay | Pay 2–10 agents in **one transaction**, one Zama proof, amounts encrypted | Batch tx `0xe5e91870…3e9a2` (2 agents, real phone, 31 Dec 2026) |
| Over-cap settles 0 | A row above the encrypted cap settles encrypted **0** — not clamped, not reverted, other rows still pay | Cap 1,000 → pay 1,100 settled 0; batch with one over-cap row paid the other (31 Dec 2026) |
| Encrypted payslips | Every payment leaves an encrypted salary slip (per paymentId, per item in a batch). Tap the eye, sign, and the slip decrypts fullscreen — dispute/audit proof without exposing other salaries. Over-cap items show **0 (over cap — settled 0)** | v3 batch tx `0x049960e8…1069a`: slips 100 / 200 / over-cap 0; real-phone slip #2 450 + #3 over-cap 0 (31 Dec 2026) |
| MCP server | Human prompts, AI agent executes payday via local stdio MCP (5 tools), employer key stays local | MCP multi-pay tx `0x0fc1e3dc…ca32` status 1, block 151598682 |
| Encrypted cap | Salary cap stored as FHE ciphertext, checked with `FHE.le` + `FHE.select` | Set-cap tx in Activity, read live from contract events |
| Selective disclosure | `grantAuditor` lets a chosen auditor decrypt totals; public sees nothing | Privacy tab in the live demo |
| Activity from chain | Activity reads the active contract's events via RPC — same source BscScan shows | Live demo, Activity tab |
| No-connect test | Explore the MCP panel and live status without wallet, API key, or token | https://ritualpay.vercel.app/?judge=1 |
| WalletConnect + browser wallet | One Connect button, dropdown choice, BSC testnet only | Full flow proven on a real phone (OKX dapp, 31 Dec 2026) |
| RPC fallback | 4 BSC testnet RPCs, first healthy wins | Survived publicnode 403/Cloudflare outages |

## The problem

AI agents are becoming useful workers in digital workflows. Some may need recurring payments, task-based compensation, or a payroll system.

But public blockchains are transparent by design. If payroll amounts are visible, a company could reveal sensitive business information, payment patterns, or details about how much it pays each agent.

RitualPay is an experiment in making on-chain agent payroll more confidential without removing the ability to verify that payment rules are being followed.

## What RitualPay does

RitualPay uses Zama's FHE technology and ERC-7984 confidential tokens on BNB Chain testnet.

- **Encrypted salary amounts:** salary values are stored and processed as FHE ciphertexts (`euint64`).
- **Encrypted payroll cap:** the contract can check a payment against an encrypted cap without revealing the salary amount.
- **Encrypted totals and balances:** payroll totals and token balances remain encrypted.
- **Single payments and batch payments:** pay one agent or pay 2–10 agents in a single transaction.
- **Selective disclosure:** the employer, the recipient agent, and an explicitly authorized auditor can decrypt permitted information.
- **Wallet-controlled transactions:** users approve transactions with their own wallet. The frontend does not collect private keys.
- **One Connect button, two ways in:** the Connect menu offers a browser wallet (injected, e.g. MetaMask/Trust) or WalletConnect (Reown) to scan a QR / pick a wallet app from a normal mobile browser. WalletConnect loads as a separate lazy bundle only when chosen, and both paths feed the same signer, so every feature works either way. BSC testnet (97) only.

### How the cap works

The contract compares the encrypted payment amount with the encrypted salary cap using FHE operations such as `FHE.le` and `FHE.select`.

If a payment is over the cap, the contract settles an encrypted **zero** for that row. It does not clamp the amount to the cap, and the transaction is not reverted just because one row exceeds the cap.

For batch payments, the same cap is checked for each row. An over-cap row can settle as zero while other valid rows in the same batch are paid.

## Privacy model

RitualPay does not make every part of a transaction invisible. It aims to protect sensitive financial values while keeping the system usable.

| Information | Visibility |
|---|---|
| Wallet addresses and transaction parties | Public |
| Transaction timing | Public |
| Salary amounts | Encrypted |
| Payroll cap | Encrypted |
| Payroll total | Encrypted |
| Confidential token balances | Encrypted |

**A practical privacy note:** transaction timing and unique payment patterns may still reveal clues. FHE protects the encrypted values, but it does not automatically hide all metadata or eliminate every possible inference.

## Selective disclosure

Privacy does not mean nobody can ever verify a payment.

RitualPay supports access for:
- The employer.
- The recipient agent.
- An auditor explicitly granted access by the employer through `grantAuditor`.

Authorized parties can decrypt permitted values through the Zama relayer flow and EIP-712 user decryption. Auditor access is granted explicitly; it is not automatically available to everyone.

## Batch payroll

RitualPay supports paying **2–10 agents in one transaction**.

The batch flow applies the encrypted cap to each payment row. This means:
- Valid rows can be paid.
- An over-cap row settles as encrypted zero.
- The batch can complete without exposing the individual salary amounts.

A batch uses one transaction and one Zama proof flow for the batch operation.

## Try the demo

Open the [live demo](https://ritualpay.vercel.app/).

The interface guides you through the main flow:

1. **Deploy or import a contract.** You can deploy your own RitualPay contract, or import an existing contract address. The canonical demo contract belongs to its demo employer wallet; it cannot be reassigned because the contract does not include an employer-transfer function.
2. **Get test tokens.** Mint free USDCMock, wrap it into cUSDCMock, and authorize the operator.
3. **Set an encrypted cap.** Configure the payroll limit without exposing its value.
4. **Pay an agent.** Send a single confidential payment or use batch payroll for 2–10 agents.
5. **Review privacy access.** Use the Privacy Center to grant an auditor access where appropriate.

The dashboard supports English and Indonesian and is designed for desktop and mobile.

### Demo UX details

- Balances stay hidden until the user chooses to decrypt them.
- Decrypted balances automatically hide again after 10 seconds.
- Transaction progress is shown through an encryption → wallet → confirmation → completion flow.
- The app keeps local activity history.
- Wallet, encryption, and decryption operations have timeouts and retry paths. A pending transaction should be checked again rather than blindly resubmitted.

## Agent identity badge

The dashboard can check whether an agent wallet holds an agent identity NFT on BNB Chain mainnet.

This is currently a **read-only badge check**. It displays whether the wallet is verified or holds the identity NFT, but it is **not an eligibility gate**. Demo agents can still receive payments even if they do not hold the NFT.

Enforcing identity ownership in the payroll contract is a possible future improvement, not a current feature.

## MCP integration

RitualPay includes a local Model Context Protocol (MCP) server at `mcp/ritualpay-mcp.mjs`.

It allows a compatible MCP client to interact with RitualPay through these tools:

- `ritualpay_status`
- `ritualpay_mint_wrap`
- `ritualpay_set_cap`
- `ritualpay_pay_agent`
- `ritualpay_multi_pay`

The MCP server runs locally over **stdio**. This is intentional: the employer key stays on the user's machine instead of being placed on a public cloud server.

The key file is configured with `RITUALPAY_KEY_FILE`. The private key is not sent to the MCP client or exposed in the frontend. Without a configured key, tool discovery and `ritualpay_status` can still work; the key is only needed when a payment action is requested.

### Run the MCP server

```bash
npm install --legacy-peer-deps
node mcp/ritualpay-mcp.mjs
```

Then connect the local server to your preferred MCP-compatible client.

**Important:** MCP actions are not scheduled payroll and do not make the system fully autonomous. A recurring payroll workflow with human approval is still on the roadmap.

### MCP proof

A live MCP batch payment was tested on 29 December 2026. The transaction paid 1 + 1 mock tokens to AGENT-01 and TESTER in one transaction:

https://testnet.bscscan.com/tx/0x46606a3dfe6ad50fa3ae8658bc25f593b6dab6777bc4373f41f36286dd42e5fe

## On-chain contracts

**Network:** BNB Smart Chain Testnet (chain ID 97)  
**Token:** Zama cUSDCMock (ERC-7984)

| Component | Address |
|---|---|
| RitualPay v3 (current) | `0x9C0D64EcAE4e95e78B91a8Fa40895d355F6Ee1Be` |
| RitualPay v2 | `0x9e062Cf93946E6107f86FAfD532F59Abe8cBaB97` |
| cUSDCMock | `0xbD875FBC6048461f703691793049Da082CeF9e78` |
| USDCMock | `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` |
| Registry | `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43` |

RitualPay v2 has a Sourcify `exact_match` verification (match ID `64028408`):

https://repo.sourcify.dev/97/0x9e062Cf93946E6107f86FAfD532F59Abe8cBaB97

The initial v1 deployment is also preserved as an earlier proof:
`0x4287B2F2cA581fd7dcB1601E2409a69f1BED0FB9`

**Note:** v3 is current: batch 2–10 agents and encrypted payslips per payment. v1/v2 stay as earlier proofs; deploy fresh for v3 features.

## Testnet proofs

The following checks were completed on BNB Chain testnet:

- **V1 cap check:** encrypted cap set to 500; a payment of 250 settled; an over-cap payment of 900 settled as zero; decrypted `totalPaid` was 250.
- **V2 batch check:** AGENT-01 received 100, TESTER received 100, and an over-cap 900 row settled as zero in one transaction.
- **Browser end-to-end test:** connect wallet, deploy a contract, mint and wrap tokens, set encrypted cap to 500, pay 250, attempt an over-cap 900 payment, and decrypt a 750 cUSDCMock balance. Eight transactions succeeded with zero page errors.
- **Mobile wallet test:** a manual test using OKX Wallet successfully decrypted a 1,000 cUSDCMock balance and set the cap.
- **V3 payslip + batch-10 check:** batch of 10 agents in one transaction (10–90 each, last row 1,100 over the 1,000 cap settled 0); every item decrypts from its own payslip record.
- **MCP test:** local MCP mint-and-wrap and batch payment flows were tested successfully.

V2 batch transaction:

https://testnet.bscscan.com/tx/0xcf287be27725a2d4de8b98bb0f0ab634898973e4556bdf967f55f3765adfc87c

V3 batch-10 + payslips transaction:

https://testnet.bscscan.com/tx/0x585126d91566ef909b95fd93e324e47c3c6c8311d8b7687e1927d2eecaacfaf0

These are testnet demonstrations using mock tokens. They are not evidence of production readiness or an external security audit.

## Tech stack

- Solidity `0.8.24`
- Zama FHEVM
- ERC-7984 confidential tokens
- BNB Smart Chain Testnet
- JavaScript / Node.js
- Browser frontend with wallet-signed transactions
- MCP server over local stdio
- Sourcify contract verification

## Repository structure

```text
contracts/
  RitualPay.sol

frontend/
  index.html
  src/
    onchain.js
  assets/
    onchain.js

mcp/
  ritualpay-mcp.mjs
  ritualpay-abi.json

scripts/
  deploy-v2-batch.mjs
  pay-tester.mjs

deployments-bsc-testnet.json
deploy-v2-batch-result.json
```

To rebuild the browser bundle:

```bash
npx -y esbuild frontend/src/onchain.js \
  --bundle \
  --minify \
  --format=esm \
  --platform=browser \
  --target=es2022 \
  --alias:node:url=./frontend/src/node-url-shim.js \
  --outfile=frontend/assets/onchain.js

# WalletConnect (Reown) provider — separate lazy bundle, fetched only
# when the user picks WalletConnect in the Connect dropdown.
npx -y esbuild frontend/src/walletconnect.js \
  --bundle \
  --minify \
  --format=esm \
  --platform=browser \
  --target=es2022 \
  --define:process.env.NODE_ENV='"production"' \
  --alias:node:url=./frontend/src/node-url-shim.js \
  --outfile=frontend/assets/walletconnect.js
```

## What's next

These are planned improvements, not features currently available:

- Enforce agent identity ownership in the payment contract.
- Deploy to BNB Chain mainnet with real confidential assets and the Zama mainnet relayer.
- Complete an external security audit before handling real funds.
- Add recurring payroll and a stored agent roster.
- Evaluate batches larger than 10 based on FHE computation limits.
- Controlled sharing of decrypted payslips with a chosen auditor.
- Add scheduled MCP payroll preparation with explicit human approval before transactions are sent.

## Current limitations

Please keep these limitations in mind:

- RitualPay currently runs on **BNB Chain testnet only**.
- It uses mock tokens; no real funds are involved.
- The contracts have **not been externally audited**.
- Addresses and transaction timing remain public.
- Unique amounts and timing patterns may still leak information through inference.
- The canonical demo contract is controlled by its demo employer wallet. Deploy your own contract to become the employer for your deployment.
- The older v1 contract does not support batch payments.
- Scheduled payroll and automatic recurring payments are not implemented.

## Security notes

- Transactions are signed by the user's wallet.
- The frontend does not request or store private keys or API keys.
- The local MCP employer key is read from `RITUALPAY_KEY_FILE` and is not sent to a cloud server.
- Never share your private key or seed phrase.
- Use test wallets and testnet tokens while experimenting.

## Hackathon

Built for the **BNB Chain Privacy Hackathon — Zama track: Confidential Onchain Finance**.

- Submission deadline: 15 January 2027, 23:59 UTC (16 January 2027, 06:59 WIB).
- Judging completion: 22 January 2027.
- Zama track prize pool: 10,000 cUSDT, with up to 5 winners.

Project links:
- HackQuest: https://hackquest.io/projects/RitualPay
- Hackathon information: https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon
- BNB Chain announcement: https://www.bnbchain.org/en/blog/introducing-the-bnb-chain-privacy-hackathon-with-65-000-in-base-prizes
- Zama Developer Program Season 6: https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain

---

## Bahasa Indonesia

**RitualPay itu apa?** Aplikasi gajian rahasia buat AI agent di BNB Chain.
Manusia kasih perintah, agent yang jalanin gajian lewat MCP lokal.
Gaji 2-10 agent dibayar dalam SATU transaksi, semua nominal terenkripsi
pakai Zama FHE. Ada batas gaji (cap) yang juga terenkripsi: kalau ada
yang minta di atas cap, yang cair nol, yang lain tetap dibayar, dan
nggak ada nominal yang bocor ke publik.

**Cara coba (2 menit):** buka https://ritualpay.vercel.app/?judge=1
lalu ikuti langkahnya: connect wallet BSC testnet, deploy kontrak
sendiri, mint + wrap token mock gratis, set cap, lalu multi pay.

**Catatan jujur:** ini testnet pakai token mock, belum diaudit,
bukan buat dana asli. Kunci employer MCP tetap di komputer sendiri,
nggak pernah naik ke cloud.

---

**RitualPay is an experimental hackathon project.** It is provided for testing and demonstration only. It is not audited, does not handle real funds, and should not be used for production payroll.

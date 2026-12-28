# RitualPay — Confidential AI-Agent Payroll (Zama × BNB Chain)

**BNB Chain Privacy Hackathon — Zama track (Confidential Onchain Finance)**
Deadline submit: **15 Jan 2027 23:59 UTC = 16 Jan 2027 06:59 WIB** · Judging selesai 22 Jan 2027
Hadiah track: 10.000 cUSDT, s.d. 5 pemenang (3.500 / 2.500 / 2.000 / 1.000 / 1.000)

Identitas: GitHub **Vanialla22** · email navamulya@gmail.com · presenter video demo: **Vanilla**
**Nol modal, testnet saja.** Tidak ada mainnet, tidak ada dana asli.

## Ide

Payroll untuk AI agent yang nominalnya terenkripsi end-to-end:

- Employer membayar agent dalam **cUSDCMock (ERC-7984)** di BSC testnet — nominal gaji
  adalah ciphertext `euint64`, tidak terbaca publik maupun agent lain.
- Kontrak `RitualPay` memeriksa **cap gaji terenkripsi** dengan FHE (`FHE.le` + `FHE.select`):
  pembayaran di atas cap otomatis jadi transfer terenkripsi 0, tanpa revert yang membocorkan nominal.
- **Selective disclosure:** hanya employer + agent penerima (+ auditor yang di-grant ACL)
  yang bisa decrypt nominalnya lewat relayer Zama (EIP-712 user decryption).
- Agent penerima diverifikasi identitasnya (AgentRitual NFT, read-only check) sebelum payroll jalan.
- Yang tetap publik: alamat, timing, kontrak token — sesuai desain Zama, KYT/AML tetap bisa jalan.

Kenapa confidentiality esensial: gaji agent = data sensitif bisnis. Di chain publik biasa
semua nominal terbaca; di sini kontrak tetap bisa menegakkan aturan (cap, budget) tanpa
pernah melihat angkanya.

## Spike terverifikasi (22 Des 2026)

Jalankan sendiri: `python3 scripts/spike-check.py` (read-only, tanpa key, tanpa tx)

| Cek | Hasil |
|---|---|
| RPC BSC testnet | chainId **97** ✓ (publicnode), block 149.907.241 saat cek |
| cUSDCMock | `0xbD875FBC6048461f703691793049Da082CeF9e78` hidup, `symbol=cUSDCMock`, `decimals=6` ✓ |
| Confidential registry | `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43` hidup ✓ |
| Relayer testnet | `https://relayer.testnet.zama.org` terjangkau (403 di root = butuh path API) ✓ |
| **Relayer API key** | **TIDAK perlu di testnet.** Preset `bscTestnet` jalan apa adanya, `auth` dikosongkan. Key hanya untuk relayer mainnet Zama. (docs SDK resmi) |
| SDK | `@zama-fhe/sdk` 3.x, preset `bscTestnet` dari `@zama-fhe/sdk/chains`; Solidity `@fhevm/solidity`; token ERC-7984 via `@openzeppelin/confidential-contracts` |
| Faucet tBNB | Resmi BNB Chain: 0,3 tBNB/24 jam — **tapi syarat hold 0,002 BNB mainnet** (anti-bot, hanya dibaca). Alternatif nol-syarat-mainnet: Discord/Telegram resmi BNB Chain (ticket/bot, s.d. 0,3 tBNB/hari), thirdweb 0,01 tBNB/hari connect wallet. |

Catatan jujur spike:
- Bytecode cUSDCMock/registry kecil (212/176 byte) = proxy, normal.
- Alamat USDCMock (underlying buat wrap/unwrap) belum terverifikasi langsung — ambil dari
  registry on-chain / docs Zama saat build, jangan tebak alamat.
- Cara dapat saldo cUSDCMock untuk demo (faucet mock vs wrap USDCMock) perlu dikonfirmasi
  di docs/tutorial Zama saat spike build minggu pertama.
- Faucet resmi butuh saldo mainnet kecil sebagai anti-bot — **keputusan Vanilla**; jalur
  Discord/Telegram resmi tidak butuh itu. Tidak ada modal yang dikeluarkan tanpa persetujuan.

## Rencana build

1. **Minggu 1 (23–29 Des):** daftar HackQuest (Vanilla, GitHub Vanialla22) → clone
   `zama-ai/fhevm-hardhat-template`, tambah network BSC testnet (97) → kontrak `RitualPay`
   (cap terenkripsi + confidentialTransfer cUSDCMock) → test mock lokal → deploy testnet.
2. **Minggu 2 (30 Des–5 Jan):** frontend demo (employer bayar, agent decrypt gaji sendiri,
   publik lihat ciphertext) pakai `@zama-fhe/sdk` preset `bscTestnet`, relayer `web()`.
3. **Minggu 3 (6–13 Jan):** polish, selective-disclosure auditor view, README final,
   video demo 3 menit presenter **Vanilla** (Bahasa Indonesia, subtitle Inggris), post X.
4. **Target submit internal 13 Jan**, deadline resmi 16 Jan 06:59 WIB.

Submit wajib (Zama track): app berfungsi di BSC testnet, kode kontrak + frontend,
website demo jalan, dokumentasi, video demo 3 menit, thread/artikel X.

## Struktur

```
contracts/RitualPay.sol   # sketsa kontrak (belum deploy)
scripts/spike-check.py    # cek read-only chain/token/relayer
docs/spike-findings.md    # temuan + sumber
package.json              # dependensi rencana (belum di-install)
.env.example              # variabel testnet saja — key TIDAK pernah di-commit
```

## Sumber

- Zama multichain BNB: https://www.zama.org/post/zama-is-now-multichain-bringing-confidentiality-to-the-bnb-chain-ecosystem
- Zama Developer Program Season 6: https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain
- BNB Privacy Hackathon: https://www.bnbchain.org/en/blog/introducing-the-bnb-chain-privacy-hackathon-with-65-000-in-base-prizes
- SDK config (relayer tanpa key di testnet): https://raw.githubusercontent.com/zama-ai/sdk/main/docs/gitbook/src/guides/configuration.md
- Faucet tBNB: https://docs.bnbchain.org/bnb-smart-chain/developers/faucet/
- Daftar: https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon

## Deployment BSC testnet (terverifikasi 27 Des 2026)

- RitualPay v2 (kanonis, payBatch): `0x9e062Cf93946E6107f86FAfD532F59Abe8cBaB97`
  (chain 97) — **source verified exact_match di Sourcify** (28 Des 2026),
  verifikasi BscScan diteruskan Sourcify:
  https://repo.sourcify.dev/97/0x9e062Cf93946E6107f86FAfD532F59Abe8cBaB97
- RitualPay v1 (bukti awal): `0x4287B2F2cA581fd7dcB1601E2409a69f1BED0FB9`,
  exact_match Sourcify matchId 64018689.
- **Multi pay / payday 1 tx:** `payBatch` bayar 2-5 agen dalam SATU transaksi
  (semua gaji dienkripsi satu proof Zama, cap terenkripsi sama, baris over-cap
  settle 0). Bukti 28 Des 2026: batch AGENT-01 100 + TESTER 100 + over-cap 900
  dalam 1 hash `0xcf287be27725a2d4de8b98bb0f0ab634898973e4556bdf967f55f3765adfc87c`,
  decrypt total 100 / 100 / lastPaid over-cap 0, paymentCount 3.
  Detail di `deploy-v2-batch-result.json`. UI: Step 4 single pay, Step 4b multi pay.
- Project owner: Vanilla — wallet utama `0x1e36017ea5f1785f7969237cb5b7eb2811b79d03`.
  Employer on-chain kontrak kanonis adalah wallet demo deployer; employer tidak
  bisa diganti di kontrak yang sudah live (tidak ada fungsi transfer), jadi
  wallet utama Vanilla menjadi employer di deployment RitualPay miliknya sendiri
  lewat Step 1 frontend (bytecode v2, langsung dapat payBatch).
- cUSDCMock (ERC-7984): `0xbD875FBC6048461f703691793049Da082CeF9e78`
- Bukti end-to-end: cap terenkripsi 500, bayar tester 250 masuk, bayar 900 lewat cap jadi 0,
  decrypt totalPaid = 250, paymentCount = 4. Detail tx di `deployments-bsc-testnet.json`.
- Live demo: https://ritualpay.vercel.app (Vercel, auto-deploy dari `master`,
  header COOP/COEP aktif untuk Zama SDK).
- Frontend on-chain: `frontend/index.html` + `frontend/src/onchain.js` (bundle
  `frontend/assets/onchain.js`, lazy-load saat aksi wallet pertama). Connect wallet
  injected (tanpa Reown), chain 97, baca paymentCount/handle live, deploy RitualPay
  milik user (employer kanonis = wallet demo), mint+wrap USDCMock→cUSDCMock,
  setOperator, encrypt cap/gaji via relayer Zama, setSalaryCap, pay, grantAuditor,
  decrypt saldo/totalPaid pakai tanda tangan izin (tombol mata). Semua write
  ditandatangani wallet user; tidak ada key di frontend.
  Rebuild bundle: `npx -y esbuild frontend/src/onchain.js --bundle --minify
  --format=esm --platform=browser --target=es2022
  --alias:node:url=./frontend/src/node-url-shim.js
  --outfile=frontend/assets/onchain.js`
  Terverifikasi 28 Des 2026 end-to-end dari browser Chromium (localhost):
  connect, deploy RitualPay sendiri, mint+wrap, encrypt cap 500, pay 250,
  over-cap 900 -> 0, decrypt mata tampil 750 cUSDCMock. 8 tx BSC testnet
  sukses, nol page error.

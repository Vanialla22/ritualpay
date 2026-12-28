# RitualPay — Confidential AI-Agent Payroll (Zama × BNB Chain)

> **AI agents paid in ONE transaction — salaries encrypted, over-cap settles
> exactly 0. Not clamped, not reverted, not leaked.**

**BNB Chain Privacy Hackathon — Zama track (Confidential Onchain Finance)**
Deadline submit: 15 Jan 2027 23:59 UTC = 16 Jan 2027 06:59 WIB · Judging selesai 22 Jan 2027
Hadiah track: 10.000 cUSDT, s.d. 5 pemenang.

Project owner: **Vanilla** (GitHub Vanialla22 · navamulya@gmail.com ·
wallet utama `0x1e36017ea5f1785f7969237cb5b7eb2811b79d03`) ·
Live demo: https://ritualpay.vercel.app · Backup: https://vanialla22.github.io/ritualpay/

Dokumen ini memisahkan tegas **yang sudah real** dan **roadmap**. Tidak ada klaim
fitur yang belum jalan.

## Masalah & ide

Gaji AI agent adalah data sensitif bisnis. Di chain publik biasa semua nominal
terbaca siapa pun. RitualPay membayar agent dalam **cUSDCMock (ERC-7984)** di BSC
testnet: nominal gaji adalah ciphertext `euint64` Zama FHE. Kontrak tetap bisa
menegakkan aturan — cap gaji terenkripsi — tanpa pernah melihat angkanya.
Yang publik hanya alamat dan timing; nominal, cap, total, dan saldo terenkripsi.

## Pembeda (kenapa bukan payroll biasa)

| Pendekatan | Over-cap | Batch | Nominal bocor? |
|---|---|---|---|
| Payroll publik biasa | — | satu-satu | Ya, semua terbaca |
| Cap dengan clamp | Dibayar sebesar cap | — | Sebagian (cap ketahuan) |
| Cap dengan revert | Tx gagal | Baris lain ikut gagal | Ya, dari kegagalan tx |
| **RitualPay** | **Settle terenkripsi 0** | **2–5 agen, 1 tx, 1 hash** | **Tidak** |

Bukti satu hash multi pay (100 + 100 + over-cap 900 → 0):
https://testnet.bscscan.com/tx/0xcf287be27725a2d4de8b98bb0f0ab634898973e4556bdf967f55f3765adfc87c

```mermaid
flowchart LR
  E[Employer browser] -->|encrypt salary + cap| R[Zama relayer]
  R -->|ciphertext + proof| C[RitualPay BSC testnet]
  C -->|FHE.le + FHE.select| C
  C -->|confidentialTransferFrom| T[cUSDCMock ERC-7984]
  T --> A1[Agent 1 encrypted]
  T --> A2[Agent 2 encrypted]
  C -.->|EIP-712 decrypt| D[Employer / agent / granted auditor]
```

Juri mau coba cepat: buka https://ritualpay.vercel.app/?judge=1

## ✅ Sudah real (live + terbukti on-chain)

### Kontrak
- **RitualPay v2 kanonis:** `0x9e062Cf93946E6107f86FAfD532F59Abe8cBaB97` (BSC testnet, chain 97)
  — source **verified exact_match di Sourcify** (matchId 64028408, creation + runtime),
  verifikasi BscScan diteruskan Sourcify:
  https://repo.sourcify.dev/97/0x9e062Cf93946E6107f86FAfD532F59Abe8cBaB97
- RitualPay v1 (bukti awal): `0x4287B2F2cA581fd7dcB1601E2409a69f1BED0FB9`,
  exact_match Sourcify matchId 64018689.
- Token: cUSDCMock ERC-7984 resmi Zama `0xbD875FBC6048461f703691793049Da082CeF9e78`
  (underlying USDCMock `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`, registry
  `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43`).
- **Encrypted salary cap:** `FHE.le` + `FHE.select` — pembayaran di atas cap settle
  sebagai transfer terenkripsi 0, tanpa revert yang membocorkan nominal.
- **Single pay** (`pay`) dan **multi pay / payday** (`payBatch`): 2–5 agen dibayar
  dalam **satu transaksi**, semua gaji dienkripsi dalam satu proof Zama, cap yang
  sama berlaku per baris, baris over-cap settle 0 dan baris lain tetap dibayar.
- **Selective disclosure:** employer, agent penerima, dan auditor yang di-grant
  (`grantAuditor`, ACL FHE) bisa decrypt nominal lewat relayer Zama
  (EIP-712 user decryption). Pihak lain hanya melihat handle ciphertext.

### Bukti on-chain (28 Des 2026, BSC testnet)
- Cap terenkripsi 500 dipasang; bayar 250 masuk; bayar 900 lewat cap settle 0;
  decrypt totalPaid = 250 (v1, paymentCount 4, detail `deployments-bsc-testnet.json`).
- **Multi pay 1 hash:** AGENT-01 100 + TESTER 100 + over-cap 900→0 dalam satu tx
  `0xcf287be27725a2d4de8b98bb0f0ab634898973e4556bdf967f55f3765adfc87c`;
  decrypt total 100 / 100 / lastPaid over-cap 0, paymentCount 3
  (detail `deploy-v2-batch-result.json`).
- End-to-end dari browser Chromium: connect wallet, deploy RitualPay sendiri,
  mint+wrap, encrypt cap 500, pay 250, over-cap 900→0, decrypt saldo 750
  cUSDCMock — 8 tx sukses, nol page error. Juga dites manual dari HP
  (OKX Wallet): decrypt saldo 1.000 cUSDCMock + pasang cap berhasil.

### Frontend (live)
- Dashboard premium hitam-kuning, EN/ID, mobile + desktop, saldo tersembunyi
  di balik tombol mata (decrypt pakai tanda tangan izin, auto-hide 10 detik).
- Step 1 deploy RitualPay milik user sendiri (employer = wallet user; kontrak
  kanonis employer-nya wallet demo dan tidak bisa diganti — tidak ada fungsi
  transfer employer) atau impor kontrak yang sudah dideploy di domain lain.
- Step 2 mint USDCMock gratis → wrap cUSDCMock → authorize operator 7 hari.
- Step 3 pasang cap terenkripsi. Step 4 single pay. Step 4b multi pay 2–5 agen
  satu transaksi. Agents lookup handle live. Privacy Center + grant auditor.
- Popup proses premium: encrypt → wallet → confirming → done, tidak hilang
  sebelum sukses, pulih sesudah restart, timeout + Try again
  (wallet 60 dtk, encrypt 120 dtk, decrypt 90 dtk; tx pending = Check again,
  bukan kirim ulang). Activity tersimpan lokal.
- **Badge identitas agen (read-only, live):** frontend mengecek kepemilikan
  NFT identitas agen di BSC mainnet dan menampilkan badge terverifikasi /
  belum pegang. Cek nyata, **bukan gate**: agen demo tetap bisa dibayar.
  Penegakan gate-nya roadmap (di bawah).
- Semua write ditandatangani wallet user (injected, tanpa Reown). Tidak ada
  private key / API key di frontend. Relayer Zama testnet tanpa API key.

### Video & submit
- Video demo final 2:23 (narasi Inggris, subtitle Mandarin) live di YouTube:
  https://youtu.be/SJG2V6KKDhE
- **SUBMITTED** ke BNB Privacy Hackathon di HackQuest 28 Des 2026 (Info
  Complete 100): https://hackquest.io/projects/RitualPay · Thread X:
  https://x.com/Vaniabona1/status/2137557452166221990

### MCP server — agen AI yang bayar (human + agent)
- `mcp/ritualpay-mcp.mjs`: MCP server stdio gratis, nol dependensi tambahan.
  Tool: `ritualpay_status`, `ritualpay_mint_wrap` (mint USDCMock gratis +
  wrap cUSDCMock + operator), `ritualpay_set_cap`, `ritualpay_pay_agent`,
  `ritualpay_multi_pay`. Mint+wrap terbukti live 29 Des 2026 (10 mock).
  Key employer tetap lokal (`RITUALPAY_KEY_FILE`), tidak pernah ke cloud.
- Terbukti live 29 Des 2026: multi pay via MCP 1+1 ke AGENT-01 + TESTER,
  satu tx status 1:
  https://testnet.bscscan.com/tx/0x46606a3dfe6ad50fa3ae8658bc25f593b6dab6777bc4373f41f36286dd42e5fe
- Jalanin: `npm install --legacy-peer-deps && node mcp/ritualpay-mcp.mjs`
  lalu sambungkan client MCP favoritmu. ABI ikut ter-commit
  (`mcp/ritualpay-abi.json`), tidak perlu compile. Tanpa key pun
  `tools/list` + `ritualpay_status` jalan; key baru dibaca saat tool
  bayar dipanggil, employer dibaca dari kontrak.
- Desain lokal stdio itu pilihan keamanan, bukan keterbatasan: private
  key payroll memang tidak seharusnya ditaruh di server cloud publik.

## 🗺️ Roadmap (belum dibangun — jangan dianggap fitur)

- **Gate identitas di kontrak:** `pay`/`payBatch` menolak agen yang tidak
  terverifikasi identitasnya di mainnet (sekarang belum ditegakkan kontrak).
- **Mainnet:** deploy di BSC mainnet dengan cUSDT asli + relayer mainnet Zama
  (butuh API key relayer), audit keamanan eksternal sebelum dana asli.
- **Payroll terjadwal:** gaji berulang otomatis per periode + daftar agen
  tersimpan (nama, jadwal, cap per agen).
- **Batch lebih besar** dari 5 agen (perlu ukur batas HCU FHE per tx) dan
  payslip terenkripsi yang bisa dibagikan agen ke pihak ketiga.
- **MCP terjadwal + approval manusia:** payroll berulang yang disiapkan agen
  AI via MCP, manusia menyetujui sebelum tx dikirim.

## Struktur repo

```
contracts/RitualPay.sol        # kontrak v2 (pay + payBatch + cap + grantAuditor)
frontend/index.html            # UI premium EN/ID
frontend/src/onchain.js        # logika on-chain (Zama SDK, wallet, tx flow)
frontend/assets/onchain.js     # bundle hasil esbuild (lazy-load)
mcp/ritualpay-mcp.mjs          # MCP server: agen AI menjalankan payroll
scripts/deploy-v2-batch.mjs    # deploy v2 + bukti multi pay 1 tx
scripts/pay-tester.mjs         # bukti bayar tester + decrypt dua sisi
deployments-bsc-testnet.json   # bukti v1
deploy-v2-batch-result.json    # bukti v2 multi pay
```

Rebuild bundle frontend:
`npx -y esbuild frontend/src/onchain.js --bundle --minify --format=esm
--platform=browser --target=es2022
--alias:node:url=./frontend/src/node-url-shim.js
--outfile=frontend/assets/onchain.js`

## Batasan jujur

- Testnet saja, token mock, tidak ada dana asli. Belum diaudit eksternal.
- Alamat dan timing pembayaran publik; nominal/cap/total/saldo terenkripsi.
  Nominal unik dan jadwal tetap masih bisa membocorkan pola dari timing.
- Employer kontrak kanonis adalah wallet demo; user deploy kontraknya sendiri
  untuk menjadi employer. Kontrak lama (v1) tidak punya `payBatch` — deploy
  ulang dari Step 1 untuk multi pay.

## Sumber

- BNB Privacy Hackathon: https://www.bnbchain.org/en/blog/introducing-the-bnb-chain-privacy-hackathon-with-65-000-in-base-prizes
- Zama Developer Program Season 6: https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain
- HackQuest: https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon
- Faucet tBNB: https://docs.bnbchain.org/bnb-smart-chain/developers/faucet/

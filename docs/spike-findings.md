# Spike findings — 22 Des 2026

## Terverifikasi langsung (scripts/spike-check.py, read-only)
- RPC https://bsc-testnet-rpc.publicnode.com → chainId 97, block 149907241
- cUSDCMock 0xbD875FBC6048461f703691793049Da082CeF9e78 → bytecode 212B (proxy),
  symbol()="cUSDCMock", decimals()=6
- Registry 0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43 → bytecode 176B (proxy)
  (alamat registry dari docs proyek peserta lain — verifikasi ulang ke docs Zama saat build)
- Relayer https://relayer.testnet.zama.org → HTTP 403 di root (terjangkau)

## Dari docs resmi
- Relayer testnet bersama TIDAK butuh API key; preset bscTestnet jalan apa adanya.
  Key hanya relayer mainnet. (zama-ai/sdk configuration.md)
- SDK: @zama-fhe/sdk 3.x, createConfig + web()/node()/cleartext(),
  preset bscTestnet (97) dari @zama-fhe/sdk/chains.
- Solidity: @fhevm/solidity (library FHE, bukan TFHE lama),
  ERC-7984 via @openzeppelin/confidential-contracts.
- Template: zama-ai/fhevm-hardhat-template (mock lokal; tambah network 97 sendiri).
- Track: 10.000 cUSDT s.d. 5 pemenang; app BSC testnet + kontrak/frontend +
  demo web + docs + video 3 menit + thread X. Deadline 15 Jan 2027 23:59 UTC.

## Faucet tBNB
- Resmi BNB Chain: 0,3/24 jam, syarat hold 0,002 BNB mainnet (anti-bot).
- Discord/Telegram resmi: s.d. 0,3/hari, tanpa syarat mainnet (docs faucet).
- thirdweb: 0,01/hari connect wallet. QuickNode/Chainstack: syarat mainnet/API key.
- Estimasi deploy kontrak sekelas ini ~0,0002 tBNB (dari laporan peserta lain) —
  0,01 tBNB pun cukup untuk banyak deploy testnet.

## Belum terverifikasi (jangan dianggap beres)
- Alamat USDCMock BSC testnet + cara mint/faucet mock untuk saldo demo.
- Apakah @fhevm/hardhat-plugin mock mendukung chain 97 langsung atau perlu config manual.
- Gas/HCU per confidentialTransfer di testnet nyata.
- Brief per-track di HackQuest (di balik login) — Vanilla screenshot setelah daftar.

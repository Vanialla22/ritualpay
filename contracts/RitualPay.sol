// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

// SKETSA — belum compile/deploy. Pola mengikuti @fhevm/solidity (FHE)
// + ERC-7984 cUSDCMock di BSC testnet (chain 97).
// TODO build: import persis dari template zama-ai/fhevm-hardhat-template,
// config chain 97 (ZamaEthereumConfig hanya mainnet/Sepolia/local —
// cek config BSC testnet di docs Zama sebelum deploy).

interface IConfidentialToken {
    function confidentialTransfer(address to, bytes32 encryptedAmount, bytes calldata proof)
        external returns (bytes32);
}

contract RitualPay {
    // cUSDCMock BSC testnet (terverifikasi hidup 22 Des 2026, decimals 6)
    IConfidentialToken public constant TOKEN =
        IConfidentialToken(0xbD875FBC6048461f703691793049Da082CeF9e78);

    address public employer;
    // euint64 salaryCap;        // cap gaji terenkripsi per agent
    // mapping(address => euint64) public totalPaid; // akumulasi terenkripsi

    event PayrollSent(address indexed agent); // nominal TIDAK di-event

    constructor(address _employer) {
        employer = _employer;
    }

    // Alur rencana:
    // 1. employer encrypt nominal via @zama-fhe/sdk (preset bscTestnet, tanpa API key)
    // 2. pay(agent, encAmount, proof):
    //    amount = FHE.fromExternal(encAmount, proof)
    //    ok     = FHE.le(amount, salaryCap)
    //    paid   = FHE.select(ok, amount, FHE.asEuint64(0)) // gagal = 0, bukan revert
    //    TOKEN.confidentialTransfer(agent, paid)  // via operator/allowance ERC-7984
    //    FHE.allow(paid, employer); FHE.allow(paid, agent); // selective disclosure
    // 3. agent decrypt gajinya sendiri via relayer (EIP-712); publik hanya lihat handle.
}

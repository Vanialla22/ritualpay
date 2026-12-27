/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.27",
    settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun" },
  },
  networks: {
    bscTestnet: { url: "https://bsc-testnet-rpc.publicnode.com", chainId: 97 },
  },
};

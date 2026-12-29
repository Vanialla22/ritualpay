// RitualPay WalletConnect (Reown) provider — lazy-loaded bundle.
// Only fetched when the user picks WalletConnect in the Connect dropdown,
// so the initial page load stays light. The project ID is a public
// frontend identifier, not a secret.
//
// Session shape (add-chain fix): BSC mainnet (56) is the required anchor
// chain because virtually every wallet already has it, so the session can
// form even when the wallet does NOT have BSC testnet (97) yet. Chain 97
// is optional in the proposal; after connect, ensureChain() in onchain.js
// requests wallet_addEthereumChain + wallet_switchEthereumChain. If the
// anchor session namespace does not cover eip155:97 (real OKX test:
// switch fails, add refused as "User Reject" because the network already
// exists), ensureChain reopens the session on the same pairing with 97
// required — one extra approve prompt, no QR rescan. No transaction is ever sent on
// 56: every write path runs ensureChain() and verifies eth_chainId == 97
// first. wallet_switch/add stay optionalMethods (not required) so a
// wallet that cannot add chains remotely still gets a session and the
// manual-params fallback, instead of the whole connection being rejected.
import { EthereumProvider } from "@walletconnect/ethereum-provider";

const PROJECT_ID = "e95fc89b0a43c173e350e8f48ee3fcee";
const RPC = "https://bsc-testnet-rpc.publicnode.com";

export async function createWalletConnectProvider() {
  return EthereumProvider.init({
    projectId: PROJECT_ID,
    chains: [56],
    optionalChains: [97],
    rpcMap: { 56: "https://bsc-dataseed.bnbchain.org", 97: RPC },
    showQrModal: true,
    qrModalOptions: {
      themeMode: "dark",
      themeVariables: { "--wcm-accent-color": "#f0b90b", "--wcm-z-index": "200" },
    },
    // Required methods stay minimal so wallets accept the session;
    // everything else RitualPay may call is requested as optional.
    methods: ["eth_sendTransaction", "personal_sign"],
    optionalMethods: [
      "eth_accounts", "eth_requestAccounts", "eth_call", "eth_getBalance",
      "eth_signTypedData", "eth_signTypedData_v3", "eth_signTypedData_v4",
      "wallet_switchEthereumChain", "wallet_addEthereumChain",
    ],
    events: ["accountsChanged", "chainChanged"],
    optionalEvents: ["message", "disconnect", "connect"],
    metadata: {
      name: "RitualPay",
      description: "Confidential AI-agent payroll on BNB Smart Chain testnet, powered by Zama FHE.",
      url: window.location.origin,
      icons: [window.location.origin + "/assets/logo-mark.png"],
    },
  });
}

// RitualPay WalletConnect (Reown) provider — lazy-loaded bundle.
// Only fetched when the user picks WalletConnect in the Connect dropdown,
// so the initial page load stays light. The project ID is a public
// frontend identifier, not a secret.
//
// Session shape (switch-first fix, real OKX tests 30 Dec): BOTH BSC
// testnet (97) and BSC mainnet (56) are OPTIONAL chains in the first
// proposal, 97 listed first, with no required chain. A wallet that
// already has BSC testnet (Vanilla's OKX does) grants the eip155:97
// namespace in the very first session, so wallet_switchEthereumChain
// to 97 works immediately — switch only, no add-chain prompt, no
// session reopen. A wallet without 97 still forms a session through
// 56, and ensureChain() in onchain.js then offers
// wallet_addEthereumChain, but ONLY when the switch failure actually
// indicates the network is unknown to the wallet. Calling add-chain
// on a wallet that already has the network is what produced OKX's
// "Jaringan sudah ada" + "User Reject" in the earlier rounds, so the
// order is: switch first, add only on proof the chain is missing.
//
// Because there is no required chain, getRpcConfig() in
// @walletconnect/ethereum-provider zeroes the required methods/events,
// so EVERY method/event RitualPay may call must be listed in
// optionalMethods/optionalEvents — including eth_sendTransaction and
// personal_sign. No transaction is ever sent on 56: every write path
// runs ensureChain() and verifies eth_chainId == 97 first.
import { EthereumProvider } from "@walletconnect/ethereum-provider";

const PROJECT_ID = "e95fc89b0a43c173e350e8f48ee3fcee";
const RPC = "https://bsc-testnet-rpc.publicnode.com";

export async function createWalletConnectProvider() {
  return EthereumProvider.init({
    projectId: PROJECT_ID,
    // 97 REQUIRED (31 Dec, real MetaMask test): with 97 merely optional,
    // MetaMask granted only its currently-active chain, so the session
    // could never switch to testnet and connect hung. RitualPay only
    // ever writes on BSC testnet, so the session must include 97 up
    // front; a wallet that has the network (chain 0x61) grants it in
    // the first approval and no switch/add prompt follows.
    chains: [97],
    optionalChains: [97, 56, 1],
    rpcMap: { 97: RPC, 56: "https://bsc-dataseed.bnbchain.org" },
    showQrModal: true,
    qrModalOptions: {
      themeMode: "dark",
      themeVariables: { "--wcm-accent-color": "#f0b90b", "--wcm-z-index": "200" },
    },
    methods: [
      "eth_sendTransaction", "personal_sign",
      "eth_accounts", "eth_requestAccounts", "eth_call", "eth_getBalance",
      "eth_signTypedData", "eth_signTypedData_v3", "eth_signTypedData_v4",
      "wallet_switchEthereumChain", "wallet_addEthereumChain",
    ],
    optionalMethods: [
      "eth_sendTransaction", "personal_sign",
      "eth_accounts", "eth_requestAccounts", "eth_call", "eth_getBalance",
      "eth_signTypedData", "eth_signTypedData_v3", "eth_signTypedData_v4",
      "wallet_switchEthereumChain", "wallet_addEthereumChain",
    ],
    events: ["accountsChanged", "chainChanged", "disconnect"],
    optionalEvents: [
      "accountsChanged", "chainChanged", "message", "disconnect", "connect",
    ],
    metadata: {
      name: "RitualPay",
      description: "Confidential AI-agent payroll on BNB Smart Chain testnet, powered by Zama FHE.",
      url: window.location.origin,
      icons: [window.location.origin + "/assets/logo-mark.png"],
    },
  });
}

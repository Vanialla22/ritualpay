// RitualPay WalletConnect (Reown) provider — lazy-loaded bundle.
// Only fetched when the user picks WalletConnect in the Connect dropdown,
// so the initial page load stays light. BSC testnet (97) only.
// The project ID is a public frontend identifier, not a secret.
import { EthereumProvider } from "@walletconnect/ethereum-provider";

const PROJECT_ID = "e95fc89b0a43c173e350e8f48ee3fcee";
const RPC = "https://bsc-testnet-rpc.publicnode.com";

export async function createWalletConnectProvider() {
  return EthereumProvider.init({
    projectId: PROJECT_ID,
    chains: [97],
    rpcMap: { 97: RPC },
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

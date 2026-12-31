import { ethers } from "ethers";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet } from "@zama-fhe/sdk/chains";
const RPC="https://bsc-testnet.bnbchain.org";
const CUSDC="0xbD875FBC6048461f703691793049Da082CeF9e78";
const USDCM="0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
const AGENT="0x752f4aC8C2aa756010d0034f9FFDDCBa35835D15";
const TESTER="0xCe9607ad0a40bd37D06C93cDCAe6FB80E9Cb69DF";
const provider=new ethers.JsonRpcProvider(RPC,97);
const dir=`${homedir()}/.config/ritualpay`;
const wallet=new ethers.Wallet(readFileSync(`${dir}/demo-employer.key`,"utf8").trim(),provider);
console.log("employer",wallet.address,"tBNB",ethers.formatEther(await provider.getBalance(wallet.address)));
const artifact=JSON.parse(readFileSync("artifacts/contracts/RitualPay.sol/RitualPay.json","utf8"));
const addr="0x9C0D64EcAE4e95e78B91a8Fa40895d355F6Ee1Be";
const ritual=new ethers.Contract(addr,artifact.abi,wallet);
console.log("v3 deployed",addr);
const sdk=new ZamaSDK(createConfig({chains:[{...bscTestnet,network:RPC,
  keyVerification:{...bscTestnet.keyVerification,chain:{...bscTestnet.keyVerification.chain,network:"https://sepolia.drpc.org"}}}],
  provider,signer:wallet,relayers:{[bscTestnet.id]:node()}}));
const enc=async vals=>{const {encryptedValues,inputProof}=await sdk.encrypt({
  values:vals.map(v=>({value:BigInt(v)*1000000n,type:"euint64"})),
  contractAddress:addr,userAddress:wallet.address});
  return {handles:encryptedValues.map(h=>ethers.hexlify(h)),proof:ethers.hexlify(inputProof)};};
const erc20=new ethers.Contract(USDCM,["function mint(address,uint256)","function approve(address,uint256) returns(bool)"],wallet);
const cusdc=new ethers.Contract(CUSDC,["function wrap(address,uint256)","function setOperator(address,uint48)"],wallet);
await (await erc20.mint(wallet.address,10000n*1000000n,{gasLimit:120000n})).wait();
await (await erc20.approve(CUSDC,10000n*1000000n,{gasLimit:100000n})).wait();
await (await cusdc.wrap(wallet.address,10000n*1000000n,{gasLimit:650000n})).wait();
await (await cusdc.setOperator(addr,Math.floor(Date.now()/1000)+7*86400,{gasLimit:120000n})).wait();
console.log("funded+operator");
let e=await enc([1000]);
await (await ritual.setSalaryCap(e.handles[0],e.proof,{gasLimit:1_100_000n})).wait();
console.log("cap 1000");
// batch 3: AGENT 100, TESTER 200, AGENT over-cap 1100 -> 0
const be=await enc([100,200,1100]);
const tx=await ritual.payBatch([AGENT,TESTER,AGENT],be.handles,be.proof,{gasLimit:700000n+3n*800000n});
const rc=await tx.wait();
console.log("batch tx",tx.hash,"block",rc.blockNumber,"status",rc.status);
for(const id of [1,2,3]){
  const [agent,block,amount]=await ritual.payslip(id);
  const clear=await sdk.decryption.decryptValues([{encryptedValue:amount,contractAddress:addr}]);
  console.log("payslip",id,agent,"block",block.toString(),"amount",Number(BigInt(clear[amount]))/1e6);
}
writeFileSync("deploy-v3-result.json",JSON.stringify({contract:addr,employer:wallet.address,batchTx:tx.hash,block:rc.blockNumber},null,2));

import { ethers } from "ethers";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet } from "@zama-fhe/sdk/chains";
const RPC="https://bsc-testnet.bnbchain.org";
const CONTRACT="0x9C0D64EcAE4e95e78B91a8Fa40895d355F6Ee1Be";
const provider=new ethers.JsonRpcProvider(RPC,97);
const dir=`${homedir()}/.config/ritualpay`;
const wallet=new ethers.Wallet(readFileSync(`${dir}/demo-employer.key`,"utf8").trim(),provider);
const agents=Array.from({length:8},()=>ethers.Wallet.createRandom().address);
const rows=[...agents,
 "0x752f4aC8C2aa756010d0034f9FFDDCBa35835D15",
 "0xCe9607ad0a40bd37D06C93cDCAe6FB80E9Cb69DF"];
const amounts=[10,20,30,40,50,60,70,80,90,1100]; // last over cap 1000 -> 0
const artifact=JSON.parse(readFileSync("artifacts/contracts/RitualPay.sol/RitualPay.json","utf8"));
const ritual=new ethers.Contract(CONTRACT,artifact.abi,wallet);
const sdk=new ZamaSDK(createConfig({chains:[{...bscTestnet,network:RPC,
  keyVerification:{...bscTestnet.keyVerification,chain:{...bscTestnet.keyVerification.chain,network:"https://sepolia.drpc.org"}}}],
  provider,signer:wallet,relayers:{[bscTestnet.id]:node()}}));
const {encryptedValues,inputProof}=await sdk.encrypt({
  values:amounts.map(v=>({value:BigInt(v)*1000000n,type:"euint64"})),
  contractAddress:CONTRACT,userAddress:wallet.address});
const tx=await ritual.payBatch(rows,encryptedValues.map(h=>ethers.hexlify(h)),ethers.hexlify(inputProof),
  {gasLimit:700000n+10n*800000n});
const rc=await tx.wait();
console.log("batch10 tx",tx.hash,"block",rc.blockNumber,"status",rc.status,"gas",rc.gasUsed.toString());
const count=Number(await ritual.paymentCount());
for(let id=count-9;id<=count;id++){
  const [agent,block,amount]=await ritual.payslip(id);
  const clear=await sdk.decryption.decryptValues([{encryptedValue:amount,contractAddress:CONTRACT}]);
  console.log("slip",id,agent.slice(0,10),"amount",Number(BigInt(clear[amount]))/1e6);
}
writeFileSync("batch10-result.json",JSON.stringify({tx:tx.hash,block:rc.blockNumber,agents:rows,amounts},null,2));

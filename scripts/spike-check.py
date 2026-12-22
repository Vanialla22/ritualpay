#!/usr/bin/env python3
"""RitualPay Zama spike — read-only checks on BSC testnet (chain 97).

No keys, no transactions, no modal. Verifies:
- RPC chain id == 97
- cUSDCMock + confidential registry have bytecode
- cUSDCMock symbol()/decimals() if exposed
- Zama testnet relayer reachable (HTTP)
"""
import json, urllib.request, urllib.error

RPCS = [
    "https://bsc-testnet-rpc.publicnode.com",
    "https://data-seed-prebsc-1-s1.bnbchain.org:8545",
    "https://bsc-testnet-dataseed.bnbchain.org",
]
CUSDCMOCK = "0xbD875FBC6048461f703691793049Da082CeF9e78"
REGISTRY = "0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43"
RELAYER = "https://relayer.testnet.zama.org"

def rpc(url, method, params):
    req = urllib.request.Request(url, data=json.dumps(
        {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
        headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())

def main():
    ok_rpc = None
    for url in RPCS:
        try:
            cid = rpc(url, "eth_chainId", [])["result"]
            print(f"RPC {url} chainId={int(cid,16)}")
            if int(cid, 16) == 97:
                ok_rpc = url; break
        except Exception as e:
            print(f"RPC {url} FAIL {e}")
    if not ok_rpc:
        print("VERDICT: no BSC testnet RPC reachable"); return 1
    block = rpc(ok_rpc, "eth_blockNumber", [])["result"]
    print(f"block={int(block,16)}")
    for name, addr in [("cUSDCMock", CUSDCMOCK), ("registry", REGISTRY)]:
        code = rpc(ok_rpc, "eth_getCode", [addr, "latest"])["result"]
        print(f"{name} {addr} bytecode_bytes={(len(code)-2)//2}")
    # symbol() 0x95d89b41, decimals() 0x313ce567
    for label, data in [("symbol", "0x95d89b41"), ("decimals", "0x313ce567")]:
        try:
            res = rpc(ok_rpc, "eth_call", [{"to": CUSDCMOCK, "data": data}, "latest"])
            print(f"cUSDCMock.{label} raw={res.get('result')}")
        except Exception as e:
            print(f"cUSDCMock.{label} FAIL {e}")
    try:
        req = urllib.request.Request(RELAYER, method="GET")
        with urllib.request.urlopen(req, timeout=20) as r:
            print(f"relayer {RELAYER} HTTP {r.status}")
    except urllib.error.HTTPError as e:
        print(f"relayer {RELAYER} HTTP {e.code} (reachable, endpoint may need path)")
    except Exception as e:
        print(f"relayer {RELAYER} FAIL {e}")
    print("VERDICT: read-only spike done — no tx sent, no key used")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())

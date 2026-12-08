// Saves the runtime code of the deployed contracts to test/fixtures/deployed-code.json.
// test/deployed.test.js runs that code on a local chain under Constantinople (VBC today)
// and Istanbul (VBC from Miche, block 6,300,000).
// Usage: node scripts/fetch-deployed-code.js [rpc-url]
import { writeFileSync } from "node:fs";

const RPC = process.argv[2] ?? "https://rpc.virbicoin.com";
const DEPLOYED = {
  SimpleFactoryV2: "0x663B1b42B79077AaC918515D3f57FED6820Dad63",
  SimpleRouterV2: "0xdD1Ae4345252FFEA67fE844296fbd6C973B98c18",
  WVBC: "0x52CB9F0d65D9d4De08CF103153C7A1A97567Bb9b",
  MasterChefV2: "0x12A656c2DeE0EA2685398d52AcF78974fCD67B27",
  VBCGold: "0xac7F60af25C5c4E23d1008C46511e265A8c9B6cF",
  USDT: "0xdf136683B118E95c04A61FEC091c65736d9de059",
  TokenFactory: "0x5721a3A9fc168a8Ac1c8A2Cfca9c61C8189d8618",
  TokenFactoryV2: "0x5B6c68456d8E79194C63514390884E8B541298c4",
  // The launchpad's previous factory: an earlier TokenFactoryV2.sol, without the VBCG payment
  TokenFactoryV2Previous: "0xE2008c44Bc077eFc1c6B5A3274ACC805c7F03b73",
};

const rpc = async (method, params) => {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const { result, error } = await res.json();
  if (error) throw new Error(`${method}: ${error.message}`);
  return result;
};

if (Number(await rpc("eth_chainId", [])) !== 329) throw new Error(`${RPC} is not VirBiCoin (chain 329)`);
const block = await rpc("eth_getBlockByNumber", ["latest", false]);
const contracts = {};
for (const [name, address] of Object.entries(DEPLOYED)) {
  const code = await rpc("eth_getCode", [address, block.number]);
  if (code === "0x") throw new Error(`no code at ${address} (${name})`);
  contracts[name] = { address, code };
}
const fixture = { chainId: 329, block: Number(block.number), blockHash: block.hash, contracts };
writeFileSync(new URL("../test/fixtures/deployed-code.json", import.meta.url), JSON.stringify(fixture, null, 2) + "\n");
console.log(`Saved the code of ${Object.keys(contracts).length} contracts at block ${fixture.block}.`);

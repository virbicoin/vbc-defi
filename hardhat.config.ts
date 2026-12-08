import { defineConfig } from "hardhat/config";
import hardhatEthers from "@nomicfoundation/hardhat-ethers";
import hardhatEthersChaiMatchers from "@nomicfoundation/hardhat-ethers-chai-matchers";
import hardhatMocha from "@nomicfoundation/hardhat-mocha";
import hardhatNetworkHelpers from "@nomicfoundation/hardhat-network-helpers";

export default defineConfig({
  // Only the plugins the tests use (the toolbox also brings Ignition, TypeChain, verify and the keystore)
  plugins: [hardhatEthers, hardhatEthersChaiMatchers, hardhatMocha, hardhatNetworkHelpers],
  solidity: {
    // VirBiCoin (chain 329) runs Constantinople until block 6,300,000 (Miche), where Petersburg and Istanbul
    // activate. A paris build compiles address(this).balance to SELFBALANCE, an invalid opcode on VBC today:
    // that is why the deployed WVBC.totalSupply() and the factories' withdrawFees() and getBalance() revert.
    version: "0.8.30",
    settings: { evmVersion: "constantinople", optimizer: { enabled: true, runs: 200 } },
  },
  networks: {
    // The tests run on both: VBC today, and VBC from Miche.
    constantinople: { type: "edr-simulated", chainType: "l1", chainId: 329, hardfork: "constantinople" },
    istanbul: { type: "edr-simulated", chainType: "l1", chainId: 329, hardfork: "istanbul" },
  },
});

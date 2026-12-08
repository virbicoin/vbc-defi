import { readFileSync } from "node:fs";
import { expect } from "chai";
import { network } from "hardhat";
import { FORKS, failure, gained } from "./helpers.js";

// The runtime code of the deployed contracts, read from VBC by scripts/fetch-deployed-code.js. It was built
// for paris, so address(this).balance is SELFBALANCE, an opcode VBC only gets at Miche (Istanbul).
const fixture = JSON.parse(readFileSync(new URL("./fixtures/deployed-code.json", import.meta.url), "utf8"));
const deployed = fixture.contracts;

for (const fork of FORKS) {
  const today = fork === "constantinople";

  describe(`The code deployed on VBC, as of block ${fixture.block} (${fork})`, function () {
    let ethers, networkHelpers, owner, alice, bob, ONE;

    before(async function () {
      ({ ethers, networkHelpers } = await network.create(fork));
      [owner, alice, bob] = await ethers.getSigners();
      ONE = ethers.parseEther("1");
    });

    // Deploys from source, so that the constructor fills in the storage, then puts the deployed code in its place
    async function withDeployedCode(name, args = [], source = name) {
      const contract = await ethers.deployContract(source, args);
      await networkHelpers.setCode(await contract.getAddress(), deployed[name].code);
      return contract;
    }
    const expectSelfbalance = async (promise) => expect(await failure(promise)).to.match(/invalid opcode/);

    it(`WVBC: wraps, moves and unwraps; totalSupply() ${today ? "fails (SELFBALANCE)" : "works"}`, async function () {
      const wvbc = await withDeployedCode("WVBC");
      await wvbc.connect(alice).deposit({ value: 2n * ONE });
      await wvbc.connect(alice).transfer(bob, ONE);
      expect(await gained(ethers, bob, () => wvbc.connect(bob).withdraw(ONE))).to.equal(ONE);
      if (today) await expectSelfbalance(wvbc.totalSupply());
      else expect(await wvbc.totalSupply()).to.equal(ONE);
    });

    // [the deployed code, the source that fills in its storage]. The launchpad's previous factory runs an earlier
    // TokenFactoryV2.sol: the same storage up to creationFee, the same LaunchpadTokenV2, and no VBCG payment.
    for (const [name, source] of [
      ["TokenFactory", "TokenFactory"],
      ["TokenFactoryV2", "TokenFactoryV2"],
      ["TokenFactoryV2Previous", "TokenFactoryV2"],
    ]) {
      it(`${name}: creates tokens; getBalance() and withdrawFees() ${today ? "fail (SELFBALANCE)" : "work"}`, async function () {
        const fee = 10n * ONE;
        const factory = await withDeployedCode(name, [fee], source);
        expect(await gained(ethers, alice, () =>
          factory.connect(alice).createToken("Cat", "CAT", 18, ONE, { value: 15n * ONE }))).to.equal(-fee);
        const [address] = await factory.getTokensByCreator(alice);
        const cat = await ethers.getContractAt(source === "TokenFactory" ? "LaunchpadToken" : "LaunchpadTokenV2", address);
        await expect(cat.connect(alice).transfer(bob, ONE)).to.changeTokenBalance(ethers, cat, bob, ONE);

        if (today) {
          await expectSelfbalance(factory.getBalance());
          await expectSelfbalance(factory.withdrawFees(bob));
          expect(await ethers.provider.getBalance(factory)).to.equal(fee);
        } else {
          expect(await factory.getBalance()).to.equal(fee);
          await expect(factory.withdrawFees(bob)).to.changeEtherBalances(ethers, [factory, bob], [-fee, fee]);
        }
      });
    }

    it("DEX: adds liquidity, swaps both ways and removes liquidity, in VBC too", async function () {
      // The router's factory and WVBC are immutables in its code, so all three go to their real addresses
      for (const name of ["SimpleFactoryV2", "SimpleRouterV2", "WVBC"]) {
        await networkHelpers.setCode(deployed[name].address, deployed[name].code);
      }
      const router = await ethers.getContractAt("SimpleRouterV2", deployed.SimpleRouterV2.address);
      const factory = await ethers.getContractAt("SimpleFactoryV2", deployed.SimpleFactoryV2.address);
      const wvbc = deployed.WVBC.address;
      expect([await router.factory(), await router.WVBC()]).to.deep.equal([deployed.SimpleFactoryV2.address, wvbc]);

      const token = await ethers.deployContract("VBCGold");
      await token.approve(router, ethers.MaxUint256);
      await router.addLiquidityVBC(token, 10_000n * ONE, 0, 0, owner, { value: 1_000n * ONE });
      const [, tokensOut] = await router.getAmountsOut(ONE, [wvbc, token]);
      await expect(router.connect(alice).swapExactVBCForTokens(0, [wvbc, token], alice, { value: ONE }))
        .to.changeTokenBalance(ethers, token, alice, tokensOut);
      // WVBC pays the router with transfer(): the router's receive() fits in 2,300 gas under both rule sets
      await token.connect(alice).approve(router, ethers.MaxUint256);
      const [, vbcOut] = await router.getAmountsOut(tokensOut, [token, wvbc]);
      expect(await gained(ethers, alice, () =>
        router.connect(alice).swapExactTokensForVBC(tokensOut, 0, [token, wvbc], alice))).to.equal(vbcOut);

      const pair = await ethers.getContractAt("SimplePairV2", await factory.getPair(token, wvbc));
      await pair.approve(router, ethers.MaxUint256);
      const lp = await pair.balanceOf(owner);
      const vbcBack = (lp * (await ethers.provider.getBalance(wvbc))) / (await pair.totalSupply());
      expect(await gained(ethers, owner, () => router.removeLiquidityVBC(token, lp, 0, 0, owner))).to.equal(vbcBack);
    });

    it("MasterChefV2: stakes and pays VBCG rewards", async function () {
      // VBCG is an immutable in the farm's code, so the deployed VBCG goes to its real address
      const vbcgAddress = deployed.VBCGold.address;
      await networkHelpers.setCode(vbcgAddress, deployed.VBCGold.code);
      const rate = ethers.parseEther("0.01");
      const chef = await withDeployedCode("MasterChefV2", [vbcgAddress, rate, 0]);
      // 1,000 VBCG for the farm: balanceOf is VBCGold's third storage slot (totalSupply, owner, balanceOf)
      const slot = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "uint256"], [await chef.getAddress(), 2]));
      await networkHelpers.setStorageAt(vbcgAddress, slot, 1_000n * ONE);
      const vbcg = await ethers.getContractAt("VBCGold", vbcgAddress);
      expect(await chef.rewardBalance()).to.equal(1_000n * ONE);

      const lp = await ethers.deployContract("VBCGold");
      await chef.add(100, lp, false, "LP");
      await lp.approve(chef, ethers.MaxUint256);
      const joined = (await (await chef.deposit(0, ONE)).wait()).blockNumber;
      await networkHelpers.mine(4);
      const harvested = (await (await chef.harvest(0)).wait()).blockNumber;
      expect(await vbcg.balanceOf(owner)).to.equal(BigInt(harvested - joined) * rate);
    });

    it("USDT and VBCGold: move, mint and airdrop", async function () {
      const usdt = await withDeployedCode("USDT", [1_000n]);
      await usdt.transfer(alice, 10n);
      await usdt.mint(bob, 5n);
      expect([await usdt.balanceOf(alice), await usdt.balanceOf(bob), await usdt.totalSupply()]).to.deep.equal([10n, 5n, 1_005n]);

      const vbcg = await withDeployedCode("VBCGold");
      await vbcg.airdrop([alice, bob], ONE);
      expect(await vbcg.balanceOf(bob)).to.equal(ONE);
    });
  });
}

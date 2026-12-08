import { expect } from "chai";
import { network } from "hardhat";
import { FORKS } from "./helpers.js";

for (const fork of FORKS) {
  describe(`MasterChefV2 (${fork})`, function () {
    let ethers, networkHelpers, owner, alice, bob, ONE, RATE;

    before(async function () {
      ({ ethers, networkHelpers } = await network.create(fork));
      [owner, alice, bob] = await ethers.getSigners();
      ONE = ethers.parseEther("1");
      RATE = ethers.parseEther("0.01"); // VBCG per block, as on VBC
    });

    const blockOf = async (tx) => BigInt((await (await tx).wait()).blockNumber);

    async function deployFarm() {
      const vbcg = await ethers.deployContract("VBCGold");
      const chef = await ethers.deployContract("MasterChefV2", [vbcg, RATE, 0]);
      await vbcg.transfer(chef, 100_000n * ONE);
      const lps = [];
      for (let i = 0; i < 2; i++) {
        const lp = await ethers.deployContract("VBCGold"); // stands in for an LP token
        for (const user of [alice, bob]) {
          await lp.transfer(user, 1_000n * ONE);
          await lp.connect(user).approve(chef, ethers.MaxUint256);
        }
        lps.push(lp);
      }
      return { vbcg, chef, lpA: lps[0], lpB: lps[1] };
    }

    it("lets only the owner add pools and change the rates", async function () {
      const { chef, lpA, lpB } = await networkHelpers.loadFixture(deployFarm);
      for (const call of [
        () => chef.connect(alice).add(100, lpA, false, "A"),
        () => chef.connect(alice).set(0, 1, false),
        () => chef.connect(alice).setRewardPerBlock(1n),
        () => chef.connect(alice).emergencyRewardWithdraw(1n),
      ]) await expect(call()).to.be.revertedWithCustomError(chef, "OwnableUnauthorizedAccount").withArgs(alice.address);

      await expect(chef.add(100, lpA, false, "A")).to.emit(chef, "PoolAdded").withArgs(0n, await lpA.getAddress(), 100n, "A");
      await chef.add(300, lpB, true, "B");
      expect(await chef.poolLength()).to.equal(2n);
      expect(await chef.totalAllocPoint()).to.equal(400n);
      const [lpToken, allocPoint, , , name, totalStaked] = await chef.getPoolInfo(1);
      expect([lpToken, allocPoint, name, totalStaked]).to.deep.equal([await lpB.getAddress(), 300n, "B", 0n]);

      await expect(chef.set(1, 100, true)).to.emit(chef, "PoolSet").withArgs(1n, 100n);
      expect(await chef.totalAllocPoint()).to.equal(200n);
    });

    it("pays each pool its share of the block reward, and each staker their share of the pool", async function () {
      const { vbcg, chef, lpA, lpB } = await networkHelpers.loadFixture(deployFarm);
      await chef.add(100, lpA, false, "A");
      await chef.add(300, lpB, false, "B");
      const poolA = (RATE * 100n) / 400n;

      const joinedA = await blockOf(chef.connect(alice).deposit(0, 100n * ONE));
      await networkHelpers.mine(5);
      const latest = BigInt(await ethers.provider.getBlockNumber());
      expect(await chef.pendingReward(0, alice)).to.equal((latest - joinedA) * poolA);

      // bob stakes three times as much from here on
      const joinedB = await blockOf(chef.connect(bob).deposit(0, 300n * ONE));
      await networkHelpers.mine(3);
      const harvestA = await blockOf(chef.connect(alice).harvest(0));
      const harvestB = await blockOf(chef.connect(bob).harvest(0));
      expect(await vbcg.balanceOf(alice)).to.equal((joinedB - joinedA) * poolA + ((harvestA - joinedB) * poolA) / 4n);
      expect(await vbcg.balanceOf(bob)).to.equal(((harvestB - joinedB) * poolA * 3n) / 4n);
      expect(await chef.pendingReward(0, alice)).to.equal(((harvestB - harvestA) * poolA) / 4n);
    });

    it("pays out on withdraw(), and nothing on emergencyWithdraw()", async function () {
      const { vbcg, chef, lpA } = await networkHelpers.loadFixture(deployFarm);
      await chef.add(100, lpA, false, "A");
      const joined = await blockOf(chef.connect(alice).deposit(0, 100n * ONE));
      await expect(chef.connect(alice).withdraw(0, 101n * ONE)).to.be.revertedWith("withdraw: insufficient balance");
      const left = await blockOf(chef.connect(alice).withdraw(0, 40n * ONE));
      expect(await vbcg.balanceOf(alice)).to.equal((left - joined) * RATE);
      expect(await lpA.balanceOf(alice)).to.equal(940n * ONE);
      expect(await chef.getUserInfo(0, alice)).to.deep.equal([60n * ONE, (60n * ONE * (left - joined) * RATE) / (100n * ONE)]);

      await networkHelpers.mine(10);
      await expect(chef.connect(alice).emergencyWithdraw(0))
        .to.emit(chef, "EmergencyWithdraw").withArgs(alice.address, 0n, 60n * ONE);
      expect(await lpA.balanceOf(alice)).to.equal(1_000n * ONE);
      expect(await vbcg.balanceOf(alice)).to.equal((left - joined) * RATE);
      expect((await chef.getPoolInfo(0)).totalStaked).to.equal(0n);
      await expect(chef.connect(alice).emergencyWithdraw(0)).to.be.revertedWith("emergencyWithdraw: nothing to withdraw");
      await expect(chef.connect(alice).harvest(0)).to.be.revertedWith("harvest: nothing to harvest");
    });

    it("harvests several pools in one transfer", async function () {
      const { vbcg, chef, lpA, lpB } = await networkHelpers.loadFixture(deployFarm);
      await chef.add(100, lpA, false, "A");
      await chef.add(100, lpB, false, "B");
      const joinedA = await blockOf(chef.connect(alice).deposit(0, ONE));
      const joinedB = await blockOf(chef.connect(alice).deposit(1, ONE));
      await networkHelpers.mine(4);
      const tx = chef.connect(alice).harvestMultiple([0, 1]);
      const harvested = await blockOf(tx);
      const fromA = ((harvested - joinedA) * RATE) / 2n;
      const fromB = ((harvested - joinedB) * RATE) / 2n;
      await expect(tx).to.emit(chef, "Harvest").withArgs(alice.address, 0n, fromA)
        .and.to.emit(chef, "Harvest").withArgs(alice.address, 1n, fromB);
      expect(await vbcg.balanceOf(alice)).to.equal(fromA + fromB);
    });

    it("applies a new reward rate only to blocks after the change", async function () {
      const { vbcg, chef, lpA } = await networkHelpers.loadFixture(deployFarm);
      await chef.add(100, lpA, false, "A");
      const joined = await blockOf(chef.connect(alice).deposit(0, ONE));
      await networkHelpers.mine(4);
      const changed = await blockOf(chef.setRewardPerBlock(2n * RATE));
      await networkHelpers.mine(4);
      const harvested = await blockOf(chef.connect(alice).harvest(0));
      expect(await vbcg.balanceOf(alice)).to.equal((changed - joined) * RATE + (harvested - changed) * 2n * RATE);
    });

    it("pays no reward before the start block", async function () {
      const { vbcg, lpA } = await networkHelpers.loadFixture(deployFarm);
      const start = BigInt(await ethers.provider.getBlockNumber()) + 20n;
      const chef = await ethers.deployContract("MasterChefV2", [vbcg, RATE, start]);
      await vbcg.transfer(chef, 1_000n * ONE);
      await chef.add(100, lpA, false, "A");
      await lpA.connect(alice).approve(chef, ethers.MaxUint256);
      await chef.connect(alice).deposit(0, ONE);
      await networkHelpers.mine(5);
      expect(await chef.pendingReward(0, alice)).to.equal(0n);
      await networkHelpers.mine(20);
      const harvested = await blockOf(chef.connect(alice).harvest(0));
      expect(await vbcg.balanceOf(alice)).to.equal((harvested - start) * RATE);
    });

    it("pays only what it holds when it runs short, and the rest is lost", async function () {
      const { vbcg, chef, lpA } = await networkHelpers.loadFixture(deployFarm);
      await chef.add(100, lpA, false, "A");
      // the owner takes back all but 0.02 VBCG (two blocks' worth)
      await chef.emergencyRewardWithdraw(100_000n * ONE - 2n * RATE);
      expect(await chef.rewardBalance()).to.equal(2n * RATE);
      await chef.connect(alice).deposit(0, ONE);
      await networkHelpers.mine(9);
      const harvested = await blockOf(chef.connect(alice).harvest(0));
      expect(await vbcg.balanceOf(alice)).to.equal(2n * RATE);

      // refilling does not pay the 8 blocks it could not pay (the user's reward debt already counts them),
      // only the blocks since the harvest
      await vbcg.transfer(chef, 1_000n * ONE);
      const latest = BigInt(await ethers.provider.getBlockNumber());
      expect(await chef.pendingReward(0, alice)).to.equal((latest - harvested) * RATE);
      // emergencyRewardWithdraw() caps at what the farm holds
      await expect(chef.emergencyRewardWithdraw(10_000n * ONE)).to.changeTokenBalance(ethers, vbcg, owner, 1_000n * ONE);
    });
  });
}

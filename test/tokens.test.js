import { expect } from "chai";
import { network } from "hardhat";
import { FORKS } from "./helpers.js";

for (const fork of FORKS) {
  describe(`USDT (${fork})`, function () {
    let ethers, owner, alice, bob, usdt;
    const USD = (n) => BigInt(n) * 10n ** 6n;

    before(async function () {
      ({ ethers } = await network.create(fork));
      [owner, alice, bob] = await ethers.getSigners();
    });

    beforeEach(async function () {
      usdt = await ethers.deployContract("USDT", [USD(1_000_000)]);
    });

    it("mints the initial supply to the deployer, with 6 decimals", async function () {
      await expect(usdt.deploymentTransaction()).to.emit(usdt, "Mint").withArgs(owner.address, USD(1_000_000));
      expect(await usdt.name()).to.equal("Tether USD");
      expect(await usdt.symbol()).to.equal("USDT");
      expect(await usdt.decimals()).to.equal(6n);
      expect(await usdt.totalSupply()).to.equal(USD(1_000_000));
      expect(await usdt.balanceOf(owner)).to.equal(USD(1_000_000));
      expect(await usdt.owner()).to.equal(owner.address);
    });

    it("moves tokens, never to the zero address", async function () {
      await expect(usdt.transfer(alice, USD(10)))
        .to.emit(usdt, "Transfer").withArgs(owner.address, alice.address, USD(10));
      await expect(usdt.transfer(ethers.ZeroAddress, 1n)).to.be.revertedWith("USDT: transfer to zero address");
      await expect(usdt.connect(alice).transfer(bob, USD(11))).to.be.revertedWith("USDT: insufficient balance");

      await usdt.connect(alice).approve(bob, USD(4));
      await usdt.connect(bob).transferFrom(alice, bob, USD(3));
      expect(await usdt.allowance(alice, bob)).to.equal(USD(1));
      await expect(usdt.connect(bob).transferFrom(alice, bob, USD(2))).to.be.revertedWith("USDT: insufficient allowance");
      await expect(usdt.connect(bob).transferFrom(alice, ethers.ZeroAddress, 1n))
        .to.be.revertedWith("USDT: transfer to zero address");

      await usdt.connect(alice).approve(bob, ethers.MaxUint256);
      await usdt.connect(bob).transferFrom(alice, bob, USD(1));
      expect(await usdt.allowance(alice, bob)).to.equal(ethers.MaxUint256);
    });

    it("lets only the owner mint, and anyone burn their own", async function () {
      await expect(usdt.connect(alice).mint(alice, 1n)).to.be.revertedWith("USDT: caller is not the owner");
      await expect(usdt.mint(alice, USD(5))).to.emit(usdt, "Mint").withArgs(alice.address, USD(5));
      await expect(usdt.connect(alice).burn(USD(2)))
        .to.emit(usdt, "Burn").withArgs(alice.address, USD(2))
        .and.to.emit(usdt, "Transfer").withArgs(alice.address, ethers.ZeroAddress, USD(2));
      expect(await usdt.totalSupply()).to.equal(USD(1_000_003));
      await expect(usdt.connect(alice).burn(USD(4))).to.be.revertedWith("USDT: insufficient balance");
    });

    it("hands the owner role over in one step", async function () {
      await expect(usdt.transferOwnership(ethers.ZeroAddress)).to.be.revertedWith("USDT: new owner is zero address");
      await expect(usdt.transferOwnership(alice))
        .to.emit(usdt, "OwnershipTransferred").withArgs(owner.address, alice.address);
      await expect(usdt.mint(owner, 1n)).to.be.revertedWith("USDT: caller is not the owner");
      await usdt.connect(alice).mint(alice, 1n);
    });
  });

  describe(`VBCGold (${fork})`, function () {
    let ethers, owner, alice, bob, carol, vbcg, ONE;

    before(async function () {
      ({ ethers } = await network.create(fork));
      [owner, alice, bob, carol] = await ethers.getSigners();
      ONE = ethers.parseEther("1");
    });

    beforeEach(async function () {
      vbcg = await ethers.deployContract("VBCGold");
    });

    it("has a fixed supply of 1,000,000 VBCG, all minted to the deployer", async function () {
      expect(await vbcg.name()).to.equal("VBC-Gold");
      expect(await vbcg.symbol()).to.equal("VBCG");
      expect(await vbcg.decimals()).to.equal(18n);
      expect(await vbcg.totalSupply()).to.equal(1_000_000n * ONE);
      expect(await vbcg.balanceOf(owner)).to.equal(1_000_000n * ONE);
      // The deployed VBCG has no mint() or burn(): TokenFactoryV2 sends VBCG fees to a dead address instead.
      expect(vbcg.interface.getFunction("mint")).to.equal(null);
      expect(vbcg.interface.getFunction("burn")).to.equal(null);
    });

    it("moves tokens with transfer() and transferFrom()", async function () {
      await expect(vbcg.transfer(alice, 3n * ONE))
        .to.emit(vbcg, "Transfer").withArgs(owner.address, alice.address, 3n * ONE);
      await expect(vbcg.connect(alice).transfer(bob, 4n * ONE)).to.be.revertedWith("Insufficient balance");
      await vbcg.connect(alice).approve(bob, ONE);
      await vbcg.connect(bob).transferFrom(alice, carol, ONE);
      await expect(vbcg.connect(bob).transferFrom(alice, carol, 1n)).to.be.revertedWith("Insufficient allowance");
      expect(await vbcg.balanceOf(carol)).to.equal(ONE);
    });

    it("airdrops the same amount to each address (owner only, all or nothing)", async function () {
      await expect(vbcg.connect(alice).airdrop([bob], 1n)).to.be.revertedWith("Not owner");
      await expect(vbcg.airdrop([alice, bob, carol], 10n * ONE)).to.changeTokenBalances(
        ethers, vbcg, [owner, alice, bob, carol], [-30n * ONE, 10n * ONE, 10n * ONE, 10n * ONE]);
      await expect(vbcg.airdrop([alice, bob], 600_000n * ONE)).to.be.revertedWith("Insufficient balance for airdrop");
    });

    it("airdrops different amounts (owner only, all or nothing)", async function () {
      await expect(vbcg.connect(alice).airdropVariableAmounts([bob], [1n])).to.be.revertedWith("Not owner");
      await expect(vbcg.airdropVariableAmounts([alice], [1n, 2n])).to.be.revertedWith("Length mismatch");
      await vbcg.airdropVariableAmounts([alice, bob], [ONE, 2n * ONE]);
      await expect(vbcg.airdropVariableAmounts([alice, bob], [ONE, 1_000_000n * ONE])).to.be.revertedWith("Insufficient balance");
      expect(await vbcg.balanceOf(alice)).to.equal(ONE);
      expect(await vbcg.balanceOf(bob)).to.equal(2n * ONE);
    });
  });
}

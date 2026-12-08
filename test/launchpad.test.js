import { expect } from "chai";
import { network } from "hardhat";
import { FORKS, gained } from "./helpers.js";

const BAD_TOKENS = [
  [["", "CAT", 18, 1n], "Name cannot be empty"],
  [["Cat", "", 18, 1n], "Symbol must be 1-11 characters"],
  [["Cat", "ABCDEFGHIJKL", 18, 1n], "Symbol must be 1-11 characters"],
  [["Cat", "CAT", 19, 1n], "Decimals must be <= 18"],
  [["Cat", "CAT", 18, 0n], "Total supply must be > 0"],
];

for (const fork of FORKS) {
  describe(`TokenFactory (${fork})`, function () {
    let ethers, owner, alice, bob, factory, FEE, ONE;

    before(async function () {
      ({ ethers } = await network.create(fork));
      [owner, alice, bob] = await ethers.getSigners();
      ONE = ethers.parseEther("1");
      FEE = 10n * ONE;
    });

    beforeEach(async function () {
      factory = await ethers.deployContract("TokenFactory", [FEE]);
    });

    it("creates an ERC-20 for the fee and refunds what was sent above it", async function () {
      const supply = 1_000_000n * 10n ** 9n;
      expect(await gained(ethers, alice, () =>
        factory.connect(alice).createToken("Cat", "CAT", 9, supply, { value: 15n * ONE }))).to.equal(-FEE);

      const [address] = await factory.getTokensByCreator(alice);
      const cat = await ethers.getContractAt("LaunchpadToken", address);
      expect([await cat.name(), await cat.symbol(), await cat.decimals()]).to.deep.equal(["Cat", "CAT", 9n]);
      expect(await cat.balanceOf(alice)).to.equal(supply);
      expect(await factory.isFactoryToken(address)).to.equal(true);
      expect(await factory.getAllTokens()).to.deep.equal([address]);
      expect(await factory.getTokenCount()).to.equal(1n);
      const info = await factory.tokenInfo(address);
      expect([info.creator, info.name, info.symbol, info.decimals, info.totalSupply])
        .to.deep.equal([alice.address, "Cat", "CAT", 9n, supply]);
      expect(await factory.getBalance()).to.equal(FEE);

      await expect(factory.connect(bob).createToken("Dog", "DOG", 18, ONE, { value: FEE }))
        .to.emit(factory, "TokenCreated");
    });

    it("refuses bad parameters and a short fee", async function () {
      for (const [args, reason] of BAD_TOKENS) {
        await expect(factory.createToken(...args, { value: FEE })).to.be.revertedWith(reason);
      }
      await expect(factory.createToken("Cat", "CAT", 18, 1n, { value: FEE - 1n })).to.be.revertedWith("Insufficient creation fee");
    });

    it("lets only the owner change the fee and withdraw the fees", async function () {
      await expect(factory.connect(alice).setCreationFee(0n))
        .to.be.revertedWithCustomError(factory, "OwnableUnauthorizedAccount").withArgs(alice.address);
      await expect(factory.setCreationFee(ONE)).to.emit(factory, "CreationFeeUpdated").withArgs(FEE, ONE);

      await expect(factory.withdrawFees(bob)).to.be.revertedWith("No fees to withdraw");
      await factory.connect(alice).createToken("Cat", "CAT", 18, 1n, { value: ONE });
      await alice.sendTransaction({ to: factory, value: ONE });
      await expect(factory.withdrawFees(ethers.ZeroAddress)).to.be.revertedWith("Invalid recipient");
      await expect(factory.connect(alice).withdrawFees(alice))
        .to.be.revertedWithCustomError(factory, "OwnableUnauthorizedAccount");
      await expect(factory.withdrawFees(bob)).to.changeEtherBalances(ethers, [factory, bob], [-2n * ONE, 2n * ONE]);
      expect(await factory.getBalance()).to.equal(0n);
    });
  });

  describe(`TokenFactoryV2 (${fork})`, function () {
    let ethers, owner, alice, bob, factory, vbcg, FEE, ONE, VBCG_FEE;
    const DEAD = "0x000000000000000000000000000000000000dEaD";

    before(async function () {
      ({ ethers } = await network.create(fork));
      [owner, alice, bob] = await ethers.getSigners();
      ONE = ethers.parseEther("1");
      FEE = 10n * ONE;
      VBCG_FEE = 1_000n * ONE; // the constructor's default
    });

    beforeEach(async function () {
      factory = await ethers.deployContract("TokenFactoryV2", [FEE]);
      vbcg = await ethers.deployContract("VBCGold");
      await vbcg.transfer(alice, 5_000n * ONE);
    });

    const tokenOf = async (creator, index = 0) =>
      ethers.getContractAt("LaunchpadTokenV2", (await factory.getTokensByCreator(creator))[index]);

    it("creates a token owned by its creator, with or without metadata", async function () {
      await expect(factory.connect(alice).createToken("Cat", "CAT", 18, ONE, { value: FEE }))
        .to.emit(factory, "TokenCreated").and.not.to.emit(factory, "TokenCreatedWithMetadata");
      const cat = await tokenOf(alice);
      expect(await cat.owner()).to.equal(alice.address);
      expect(await cat.getMetadata()).to.deep.equal(["", "", "", "", "", ""]);

      await expect(factory.connect(alice).createTokenWithMetadata(
        "Dog", "DOG", 6, 100n, "https://example.com/dog.png", "A dog", "https://example.com", { value: FEE }))
        .to.emit(factory, "TokenCreatedWithMetadata");
      const dog = await tokenOf(alice, 1);
      expect(await dog.decimals()).to.equal(6n);
      expect(await dog.logoUrl()).to.equal("https://example.com/dog.png");
      const details = await factory.getTokenDetails(dog);
      expect([details.creator, details.name, details.symbol, details.tokenDecimals, details.totalSupply, details.description])
        .to.deep.equal([alice.address, "Dog", "DOG", 6n, 100n, "A dog"]);

      for (const [args, reason] of BAD_TOKENS) {
        await expect(factory.createToken(...args, { value: FEE })).to.be.revertedWith(reason);
      }
      await expect(factory.createToken("Cat", "CAT", 18, 1n, { value: FEE - 1n })).to.be.revertedWith("Insufficient creation fee");
    });

    it("takes the VBCG fee instead of VBC, and sends it to the dead address", async function () {
      await expect(factory.connect(alice).createTokenWithVBCG("Cat", "CAT", 18, ONE)).to.be.revertedWith("VBCG token not configured");
      await expect(factory.setVBCGToken(ethers.ZeroAddress)).to.be.revertedWith("Invalid VBCG address");
      await expect(factory.connect(alice).setVBCGToken(vbcg))
        .to.be.revertedWithCustomError(factory, "OwnableUnauthorizedAccount");
      await expect(factory.setVBCGToken(vbcg))
        .to.emit(factory, "VBCGTokenUpdated").withArgs(ethers.ZeroAddress, await vbcg.getAddress());

      await expect(factory.connect(alice).createTokenWithVBCG("Cat", "CAT", 18, ONE)).to.be.revertedWith("Insufficient allowance");
      await vbcg.connect(alice).approve(factory, ethers.MaxUint256);
      await expect(factory.connect(alice).createTokenWithVBCG("Cat", "CAT", 18, ONE))
        .to.changeTokenBalances(ethers, vbcg, [alice, DEAD], [-VBCG_FEE, VBCG_FEE]);
      await expect(factory.connect(alice).createTokenWithVBCGAndMetadata("Dog", "DOG", 18, ONE, "", "", "https://example.com"))
        .to.emit(factory, "TokenCreatedWithVBCG").and.to.emit(factory, "TokenCreatedWithMetadata");
      expect(await factory.getVBCGFeeInfo()).to.deep.equal([await vbcg.getAddress(), VBCG_FEE, 2n * VBCG_FEE]);
      expect(await factory.getBalance()).to.equal(0n);

      await expect(factory.setVBCGCreationFee(0n)).to.emit(factory, "VBCGFeeUpdated").withArgs(VBCG_FEE, 0n);
      await expect(factory.connect(alice).createTokenWithVBCG("Cat", "CAT", 18, ONE)).to.be.revertedWith("VBCG fee not set");
    });

    it("lists the newest tokens first", async function () {
      for (const symbol of ["A", "B", "C"]) await factory.connect(alice).createToken(symbol, symbol, 18, ONE, { value: FEE });
      const all = await factory.getAllTokens();
      expect(await factory.getLatestTokens(2)).to.deep.equal([all[2], all[1]]);
      expect(await factory.getLatestTokens(10)).to.deep.equal([...all].reverse());
    });

    it("gives the token's owner pause, burn and metadata controls", async function () {
      await factory.connect(alice).createToken("Cat", "CAT", 18, 100n * ONE, { value: FEE });
      const cat = await tokenOf(alice);

      // A paused token cannot move at all, in a DEX pair or anywhere else
      await expect(cat.connect(bob).pause()).to.be.revertedWithCustomError(cat, "OwnableUnauthorizedAccount");
      await cat.connect(alice).pause();
      await expect(cat.connect(alice).transfer(bob, ONE)).to.be.revertedWithCustomError(cat, "EnforcedPause");
      await cat.connect(alice).unpause();
      await cat.connect(alice).transfer(bob, 10n * ONE);

      await cat.connect(bob).burn(ONE);
      await cat.connect(bob).approve(alice, ONE);
      await cat.connect(alice).burnFrom(bob, ONE);
      expect(await cat.totalSupply()).to.equal(98n * ONE);

      await expect(cat.connect(bob).setTwitter("x")).to.be.revertedWithCustomError(cat, "OwnableUnauthorizedAccount");
      await expect(cat.connect(alice).setTwitter("https://x.com/cat")).to.emit(cat, "MetadataUpdated").withArgs("twitter", "https://x.com/cat");
      await cat.connect(alice).setAllMetadata("logo", "about", "web", "x", "tg", "dc");
      expect(await cat.getMetadata()).to.deep.equal(["logo", "about", "web", "x", "tg", "dc"]);
    });

    it("lets only the owner withdraw the VBC fees", async function () {
      await factory.connect(alice).createToken("Cat", "CAT", 18, ONE, { value: FEE });
      await expect(factory.connect(alice).withdrawFees(alice))
        .to.be.revertedWithCustomError(factory, "OwnableUnauthorizedAccount");
      await expect(factory.withdrawFees(ethers.ZeroAddress)).to.be.revertedWith("Invalid recipient");
      expect(await factory.getBalance()).to.equal(FEE);
      await expect(factory.withdrawFees(bob)).to.changeEtherBalances(ethers, [factory, bob], [-FEE, FEE]);
      await expect(factory.withdrawFees(bob)).to.be.revertedWith("No fees to withdraw");
    });
  });
}

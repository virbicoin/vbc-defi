import { expect } from "chai";
import { network } from "hardhat";
import { FORKS, gained } from "./helpers.js";

for (const fork of FORKS) {
  describe(`WVBC (${fork})`, function () {
    let ethers, alice, bob, carol, wvbc, ONE;

    before(async function () {
      ({ ethers } = await network.create(fork));
      [alice, bob, carol] = await ethers.getSigners();
      ONE = ethers.parseEther("1");
    });

    beforeEach(async function () {
      wvbc = await ethers.deployContract("WVBC");
    });

    it("has the WETH9-style metadata", async function () {
      expect(await wvbc.name()).to.equal("Wrapped VBC");
      expect(await wvbc.symbol()).to.equal("WVBC");
      expect(await wvbc.decimals()).to.equal(18n);
    });

    it("wraps VBC sent with deposit() or sent directly", async function () {
      await expect(wvbc.connect(alice).deposit({ value: 3n * ONE }))
        .to.emit(wvbc, "Deposit").withArgs(alice.address, 3n * ONE);
      await expect(alice.sendTransaction({ to: wvbc, value: 2n * ONE }))
        .to.emit(wvbc, "Deposit").withArgs(alice.address, 2n * ONE);
      expect(await wvbc.balanceOf(alice)).to.equal(5n * ONE);
    });

    it("reports the VBC it holds as the total supply (built for Constantinople)", async function () {
      await wvbc.connect(alice).deposit({ value: 3n * ONE });
      await wvbc.connect(bob).deposit({ value: ONE });
      expect(await wvbc.totalSupply()).to.equal(4n * ONE);
    });

    it("unwraps back to VBC", async function () {
      await wvbc.connect(alice).deposit({ value: 3n * ONE });
      expect(await gained(ethers, alice, () => wvbc.connect(alice).withdraw(ONE))).to.equal(ONE);
      expect(await ethers.provider.getBalance(wvbc)).to.equal(2n * ONE);
      await expect(wvbc.connect(alice).withdraw(ONE))
        .to.emit(wvbc, "Withdrawal").withArgs(alice.address, ONE);
      expect(await wvbc.balanceOf(alice)).to.equal(ONE);
      await expect(wvbc.connect(alice).withdraw(2n * ONE)).to.be.revertedWith("WVBC: insufficient balance");
    });

    it("moves wrapped VBC with transfer() and transferFrom()", async function () {
      await wvbc.connect(alice).deposit({ value: 3n * ONE });
      await expect(wvbc.connect(alice).transfer(bob, ONE))
        .to.emit(wvbc, "Transfer").withArgs(alice.address, bob.address, ONE);
      await expect(wvbc.connect(alice).transfer(bob, 5n * ONE)).to.be.revertedWith("WVBC: insufficient balance");

      await expect(wvbc.connect(alice).approve(carol, ONE))
        .to.emit(wvbc, "Approval").withArgs(alice.address, carol.address, ONE);
      await wvbc.connect(carol).transferFrom(alice, bob, ONE);
      expect(await wvbc.allowance(alice, carol)).to.equal(0n);
      await expect(wvbc.connect(carol).transferFrom(alice, bob, 1n)).to.be.revertedWith("WVBC: insufficient allowance");
      expect(await wvbc.balanceOf(bob)).to.equal(2n * ONE);
    });

    it("does not spend an unlimited allowance, nor need one to move the caller's own balance", async function () {
      await wvbc.connect(alice).deposit({ value: 3n * ONE });
      await wvbc.connect(alice).approve(carol, ethers.MaxUint256);
      await wvbc.connect(carol).transferFrom(alice, bob, ONE);
      expect(await wvbc.allowance(alice, carol)).to.equal(ethers.MaxUint256);
      await wvbc.connect(alice).transferFrom(alice, bob, ONE);
      expect(await wvbc.balanceOf(bob)).to.equal(2n * ONE);
    });
  });
}

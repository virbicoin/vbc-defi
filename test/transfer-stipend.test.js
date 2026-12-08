import { expect } from "chai";
import { network } from "hardhat";
import { FORKS, failure } from "./helpers.js";

// WVBC.withdraw(), the router's VBC payouts and the factories' refunds and withdrawFees() all pay with
// transfer(), which gives the receiver 2,300 gas. An account without code always takes the payment.
// A contract wallet whose receive() reads storage takes it under Constantinople, where SLOAD costs 200 gas,
// and no longer from Miche, where Istanbul's EIP-1884 raises SLOAD to 800.
for (const fork of FORKS) {
  const fromMiche = fork === "istanbul";

  describe(`VBC paid with transfer() to a contract wallet (${fork})`, function () {
    let ethers, owner, wallet, ONE;
    const pays = fromMiche ? "no longer pays" : "pays";

    before(async function () {
      ({ ethers } = await network.create(fork));
      [owner] = await ethers.getSigners();
      ONE = ethers.parseEther("1");
    });

    beforeEach(async function () {
      wallet = await ethers.deployContract("DepositableWallet");
    });

    // Runs `method` of `contract` with the wallet as the caller; returns the failure message ("" on success)
    const fromWallet = (contract, method, args) =>
      failure(wallet.execute(contract, contract.interface.encodeFunctionData(method, args)));
    // From Miche the wallet's receive() runs out of its 2,300 gas, and the whole transaction reverts
    const expectPaid = (result) => (fromMiche ? expect(result).to.match(/reverted/) : expect(result).to.equal(""));

    it("takes VBC sent in a plain transaction, which carries all the gas it needs", async function () {
      await expect(owner.sendTransaction({ to: wallet, value: ONE })).to.emit(wallet, "Deposit");
    });

    it(`WVBC.withdraw() ${pays} the wallet`, async function () {
      const wvbc = await ethers.deployContract("WVBC");
      await wvbc.deposit({ value: ONE });
      await wvbc.transfer(wallet, ONE);
      expectPaid(await fromWallet(wvbc, "withdraw", [ONE]));
      expect(await ethers.provider.getBalance(wallet)).to.equal(fromMiche ? 0n : ONE);
    });

    it(`TokenFactory.withdrawFees() ${pays} the wallet`, async function () {
      const factory = await ethers.deployContract("TokenFactory", [ONE]);
      await factory.createToken("Cat", "CAT", 18, 1n, { value: ONE });
      expectPaid(await failure(factory.withdrawFees(wallet)));
      expect(await ethers.provider.getBalance(wallet)).to.equal(fromMiche ? 0n : ONE);
    });

    it(`the router's swapExactTokensForVBC() ${pays} the wallet`, async function () {
      const wvbc = await ethers.deployContract("WVBC");
      const factory = await ethers.deployContract("SimpleFactoryV2");
      const router = await ethers.deployContract("SimpleRouterV2", [factory, wvbc]);
      const token = await ethers.deployContract("VBCGold");
      await token.approve(router, ethers.MaxUint256);
      await router.addLiquidityVBC(token, 1_000n * ONE, 0, 0, owner, { value: 100n * ONE });
      const vbcOut = (await router.getAmountsOut(10n * ONE, [token, wvbc]))[1];
      expectPaid(await failure(router.swapExactTokensForVBC(10n * ONE, 0, [token, wvbc], wallet)));
      expect(await ethers.provider.getBalance(wallet)).to.equal(fromMiche ? 0n : vbcOut);
    });
  });
}

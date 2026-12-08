import { expect } from "chai";
import { network } from "hardhat";
import { FORKS, gained } from "./helpers.js";

for (const fork of FORKS) {
  describe(`SimpleDEXV2 (${fork})`, function () {
    let ethers, networkHelpers, owner, alice, ONE;

    before(async function () {
      ({ ethers, networkHelpers } = await network.create(fork));
      [owner, alice] = await ethers.getSigners();
      ONE = ethers.parseEther("1");
    });

    // owner provides liquidity, alice trades
    async function deployDex() {
      const wvbc = await ethers.deployContract("WVBC");
      const factory = await ethers.deployContract("SimpleFactoryV2");
      const router = await ethers.deployContract("SimpleRouterV2", [factory, wvbc]);
      const tokens = [];
      for (let i = 0; i < 3; i++) {
        const token = await ethers.deployContract("VBCGold"); // any 18-decimal ERC-20
        await token.approve(router, ethers.MaxUint256);
        await token.transfer(alice, 100_000n * ONE);
        await token.connect(alice).approve(router, ethers.MaxUint256);
        tokens.push(token);
      }
      const [tokenA, tokenB, tokenC] = tokens;
      const pairOf = async (x, y) => ethers.getContractAt("SimplePairV2", await factory.getPair(x, y));
      return { wvbc, factory, router, tokenA, tokenB, tokenC, pairOf };
    }

    it("creates one pair per two tokens, with the tokens sorted", async function () {
      const { factory, tokenA, tokenB, pairOf } = await networkHelpers.loadFixture(deployDex);
      const [a, b] = [await tokenA.getAddress(), await tokenB.getAddress()];
      const [token0, token1] = BigInt(a) < BigInt(b) ? [a, b] : [b, a];

      await expect(factory.createPair(b, a)).to.emit(factory, "PairCreated");
      const pair = await pairOf(a, b);
      expect(await pair.token0()).to.equal(token0);
      expect(await pair.token1()).to.equal(token1);
      expect(await pair.factory()).to.equal(await factory.getAddress());
      expect(await factory.getPair(b, a)).to.equal(await pair.getAddress());
      expect(await factory.allPairs(0)).to.equal(await pair.getAddress());
      expect(await factory.allPairsLength()).to.equal(1n);

      await expect(factory.createPair(a, b)).to.be.revertedWith("PAIR_EXISTS");
      await expect(factory.createPair(a, a)).to.be.revertedWith("IDENTICAL_ADDRESSES");
      await expect(factory.createPair(a, ethers.ZeroAddress)).to.be.revertedWith("ZERO_ADDRESS");
      await expect(pair.initialize(a, b)).to.be.revertedWith("FORBIDDEN");
    });

    it("mints sqrt(a*b) LP for the first liquidity and locks 1,000 of it", async function () {
      const { router, tokenA, tokenB, pairOf } = await networkHelpers.loadFixture(deployDex);
      await expect(router.addLiquidity(tokenA, tokenB, 1000n, 1000n, 0, 0, owner))
        .to.be.revertedWith("INSUFFICIENT_LIQUIDITY_MINTED");

      await router.addLiquidity(tokenA, tokenB, 10_000n * ONE, 40_000n * ONE, 0, 0, owner);
      const pair = await pairOf(tokenA, tokenB);
      expect(await pair.totalSupply()).to.equal(20_000n * ONE);
      expect(await pair.balanceOf(owner)).to.equal(20_000n * ONE - 1000n);
      expect(await pair.balanceOf(ethers.ZeroAddress)).to.equal(1000n);
      expect(await router.getReserves(tokenA, tokenB)).to.deep.equal([10_000n * ONE, 40_000n * ONE]);
      expect(await router.getReserves(tokenB, tokenA)).to.deep.equal([40_000n * ONE, 10_000n * ONE]);
    });

    it("adds later liquidity at the pool's ratio and honours the minimums", async function () {
      const { router, tokenA, tokenB, pairOf } = await networkHelpers.loadFixture(deployDex);
      await router.addLiquidity(tokenA, tokenB, 10_000n * ONE, 40_000n * ONE, 0, 0, owner);
      const pair = await pairOf(tokenA, tokenB);

      // 1,000 A offered with up to 10,000 B: the pool's 1:4 ratio takes 4,000 B and mints 10% more LP
      await expect(router.addLiquidity(tokenA, tokenB, 1_000n * ONE, 10_000n * ONE, 0, 0, owner))
        .to.changeTokenBalance(ethers, tokenB, owner, -4_000n * ONE);
      expect(await pair.balanceOf(owner)).to.equal(22_000n * ONE - 1000n);

      await expect(router.addLiquidity(tokenA, tokenB, 1_000n * ONE, 10_000n * ONE, 0, 4_001n * ONE, owner))
        .to.be.revertedWith("INSUFFICIENT_B_AMOUNT");
      // 10,000 A with only 4,000 B: B is the limit, so it takes 1,000 A
      await expect(router.addLiquidity(tokenA, tokenB, 10_000n * ONE, 4_000n * ONE, 1_001n * ONE, 0, owner))
        .to.be.revertedWith("INSUFFICIENT_A_AMOUNT");
    });

    it("swaps exact tokens for tokens at a 0.3% fee, over one pair or more", async function () {
      const { router, tokenA, tokenB, tokenC } = await networkHelpers.loadFixture(deployDex);
      await router.addLiquidity(tokenA, tokenB, 10_000n * ONE, 40_000n * ONE, 0, 0, owner);
      await router.addLiquidity(tokenB, tokenC, 40_000n * ONE, 40_000n * ONE, 0, 0, owner);

      const amountIn = 100n * ONE;
      const out = await router.getAmountOut(amountIn, 10_000n * ONE, 40_000n * ONE);
      expect(out).to.equal((amountIn * 997n * 40_000n * ONE) / (10_000n * ONE * 1000n + amountIn * 997n));
      await expect(router.connect(alice).swapExactTokensForTokens(amountIn, out + 1n, [tokenA, tokenB], alice))
        .to.be.revertedWith("INSUFFICIENT_OUTPUT_AMOUNT");
      await expect(router.connect(alice).swapExactTokensForTokens(amountIn, out, [tokenA, tokenB], alice))
        .to.changeTokenBalance(ethers, tokenB, alice, out);

      const amounts = await router.getAmountsOut(amountIn, [tokenA, tokenB, tokenC]);
      await expect(router.connect(alice).swapExactTokensForTokens(amountIn, 0, [tokenA, tokenB, tokenC], alice))
        .to.changeTokenBalances(ethers, tokenC, [alice], [amounts[2]]);
      await expect(router.getAmountsOut(amountIn, [tokenA])).to.be.revertedWith("INVALID_PATH");
    });

    it("trades VBC through WVBC, and refunds VBC above the pool's ratio", async function () {
      const { wvbc, router, tokenA } = await networkHelpers.loadFixture(deployDex);
      await router.addLiquidityVBC(tokenA, 10_000n * ONE, 0, 0, owner, { value: 1_000n * ONE });
      // 1,000 A needs 100 VBC at 10:1; of the 500 sent, 400 come back
      expect(await gained(ethers, owner, () =>
        router.addLiquidityVBC(tokenA, 1_000n * ONE, 0, 0, owner, { value: 500n * ONE }))).to.equal(-100n * ONE);

      await expect(router.connect(alice).swapExactVBCForTokens(0, [tokenA, wvbc], alice, { value: ONE }))
        .to.be.revertedWith("INVALID_PATH");
      const [, tokensOut] = await router.getAmountsOut(ONE, [wvbc, tokenA]);
      await expect(router.connect(alice).swapExactVBCForTokens(0, [wvbc, tokenA], alice, { value: ONE }))
        .to.changeTokenBalance(ethers, tokenA, alice, tokensOut);

      // The router unwraps WVBC: WVBC pays the router with transfer() (2,300 gas), then the router pays alice
      await expect(router.connect(alice).swapExactTokensForVBC(ONE, 0, [wvbc, tokenA], alice))
        .to.be.revertedWith("INVALID_PATH");
      const [, vbcOut] = await router.getAmountsOut(100n * ONE, [tokenA, wvbc]);
      expect(await gained(ethers, alice, () =>
        router.connect(alice).swapExactTokensForVBC(100n * ONE, 0, [tokenA, wvbc], alice))).to.equal(vbcOut);
    });

    it("removes liquidity pro rata, as tokens or with VBC", async function () {
      const { wvbc, router, tokenA, tokenB, tokenC, pairOf } = await networkHelpers.loadFixture(deployDex);
      await expect(router.removeLiquidity(tokenA, tokenB, 1n, 0, 0, owner)).to.be.revertedWith("PAIR_NOT_FOUND");
      await router.addLiquidity(tokenA, tokenB, 10_000n * ONE, 40_000n * ONE, 0, 0, owner);
      const pair = await pairOf(tokenA, tokenB);
      await pair.approve(router, ethers.MaxUint256);

      const half = (await pair.balanceOf(owner)) / 2n;
      const supply = await pair.totalSupply();
      const [outA, outB] = [(half * 10_000n * ONE) / supply, (half * 40_000n * ONE) / supply];
      await expect(router.removeLiquidity(tokenA, tokenB, half, outA + 1n, 0, owner)).to.be.revertedWith("INSUFFICIENT_A_AMOUNT");
      await expect(router.removeLiquidity(tokenA, tokenB, half, 0, outB + 1n, owner)).to.be.revertedWith("INSUFFICIENT_B_AMOUNT");
      await expect(router.removeLiquidity(tokenA, tokenB, half, outA, outB, owner))
        .to.changeTokenBalances(ethers, tokenB, [owner, pair], [outB, -outB]);

      await router.addLiquidityVBC(tokenC, 1_000n * ONE, 0, 0, owner, { value: 100n * ONE });
      const vbcPair = await pairOf(tokenC, wvbc);
      await vbcPair.approve(router, ethers.MaxUint256);
      const lp = await vbcPair.balanceOf(owner);
      const vbcOut = (lp * 100n * ONE) / (await vbcPair.totalSupply());
      await expect(router.removeLiquidityVBC(tokenC, lp, 0, vbcOut + 1n, owner)).to.be.revertedWith("INSUFFICIENT_VBC_AMOUNT");
      expect(await gained(ethers, owner, () => router.removeLiquidityVBC(tokenC, lp, 0, vbcOut, owner))).to.equal(vbcOut);
    });

    it("keeps x*y=k after the 0.3% fee when the pair is called directly", async function () {
      const { router, tokenA, tokenB, pairOf } = await networkHelpers.loadFixture(deployDex);
      await router.addLiquidity(tokenA, tokenB, 10_000n * ONE, 40_000n * ONE, 0, 0, owner);
      const pair = await pairOf(tokenA, tokenB);
      const aIsToken0 = (await pair.token0()) === (await tokenA.getAddress());
      const outB = (amount) => (aIsToken0 ? [0n, amount] : [amount, 0n]);

      const out = await router.getAmountOut(100n * ONE, 10_000n * ONE, 40_000n * ONE);
      await tokenA.connect(alice).transfer(pair, 100n * ONE);
      await expect(pair.connect(alice).swap(...outB(out + 1n), alice)).to.be.revertedWith("K");
      await expect(pair.connect(alice).swap(...outB(out), alice)).to.emit(pair, "Swap");

      await expect(pair.swap(0n, 0n, alice)).to.be.revertedWith("INSUFFICIENT_OUTPUT_AMOUNT");
      await expect(pair.swap(...outB(ONE), alice)).to.be.revertedWith("INSUFFICIENT_INPUT_AMOUNT");
      await expect(pair.swap(...outB(50_000n * ONE), alice)).to.be.revertedWith("INSUFFICIENT_LIQUIDITY");
    });

    it("issues LP tokens that a farm can pull with transferFrom()", async function () {
      const { router, tokenA, tokenB, pairOf } = await networkHelpers.loadFixture(deployDex);
      await router.addLiquidity(tokenA, tokenB, 10_000n * ONE, 40_000n * ONE, 0, 0, owner);
      const pair = await pairOf(tokenA, tokenB);

      await expect(pair.transfer(ethers.ZeroAddress, 1n)).to.be.revertedWith("TRANSFER_TO_ZERO");
      await expect(pair.approve(alice, ethers.MaxUint256))
        .to.emit(pair, "Approval").withArgs(owner.address, alice.address, ethers.MaxUint256);
      await pair.connect(alice).transferFrom(owner, alice, ONE);
      expect(await pair.allowance(owner, alice)).to.equal(ethers.MaxUint256);
      await pair.approve(alice, 5n);
      await expect(pair.connect(alice).transferFrom(owner, alice, 6n)).to.be.revertedWith("INSUFFICIENT_ALLOWANCE");
      // Unlike the other tokens here, the LP token wants an allowance even to move the caller's own balance
      await expect(pair.transferFrom(owner, alice, 1n)).to.be.revertedWith("INSUFFICIENT_ALLOWANCE");
    });

    it("lets the router take VBC only from WVBC", async function () {
      const { router } = await networkHelpers.loadFixture(deployDex);
      await expect(owner.sendTransaction({ to: router, value: 1n })).to.be.revertedWith("ONLY_WVBC");
    });
  });
}

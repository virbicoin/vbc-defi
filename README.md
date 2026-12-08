<p align="center">
  <img src="https://raw.githubusercontent.com/virbicoin/vbc-stats/main/public/VBC.svg" alt="VirBiCoin Logo" width="120" height="120">
</p>

<h1 align="center">VBC DeFi</h1>

<p align="center">
  <strong>The DEX, farm, launchpad and token contracts deployed on VirBiCoin, tested under the chain's rules today and from the Miche fork</strong>
</p>

<p align="center">
  <a href="https://github.com/virbicoin/vbc-defi/actions/workflows/ci.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/virbicoin/vbc-defi/ci.yml?style=flat-square&label=CI" alt="CI">
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT License">
  </a>
</p>

## Contracts

The files in [`contracts/`](contracts) are, byte for byte, the sources verified on the
[VirBiCoin explorer](https://explorer.virbicoin.com) for these contracts on VirBiCoin
(chain ID 329):

| Contract | Address |
| --- | --- |
| `SimpleFactoryV2` ([SimpleDEXV2.sol](contracts/SimpleDEXV2.sol)) | `0x663B1b42B79077AaC918515D3f57FED6820Dad63` |
| `SimpleRouterV2` (SimpleDEXV2.sol) | `0xdD1Ae4345252FFEA67fE844296fbd6C973B98c18` |
| `SimplePairV2` (SimpleDEXV2.sol) | One per pair, created by the factory |
| `WVBC` ([WVBC.sol](contracts/WVBC.sol)) | `0x52CB9F0d65D9d4De08CF103153C7A1A97567Bb9b` |
| `MasterChefV2` ([MasterChefV2.sol](contracts/MasterChefV2.sol)) | `0x12A656c2DeE0EA2685398d52AcF78974fCD67B27` |
| `VBCGold`, VBCG ([VBCGold.sol](contracts/VBCGold.sol)) | `0xac7F60af25C5c4E23d1008C46511e265A8c9B6cF` |
| `USDT`, vUSDT ([USDT.sol](contracts/USDT.sol)) | `0xdf136683B118E95c04A61FEC091c65736d9de059` |
| `TokenFactory`, `LaunchpadToken` ([TokenFactory.sol](contracts/TokenFactory.sol)) | `0x5721a3A9fc168a8Ac1c8A2Cfca9c61C8189d8618` |
| `TokenFactoryV2`, `LaunchpadTokenV2` ([TokenFactoryV2.sol](contracts/TokenFactoryV2.sol)) | `0x5B6c68456d8E79194C63514390884E8B541298c4` |
| `TokenFactoryV2`, the launchpad's previous factory | `0xE2008c44Bc077eFc1c6B5A3274ACC805c7F03b73` |

The deployed code was compiled with solc 0.8.30 (0.8.28 for `SimpleRouterV2` and
`VBCGold`), the optimizer on with 200 runs, EVM version `paris`, and OpenZeppelin Contracts
5.4.0. `WVBC.sol` keeps its CRLF line endings ([`.gitattributes`](.gitattributes)).

The launchpad's previous factory runs an earlier version of `TokenFactoryV2.sol`, without the
payment in VBCG, and creates the same `LaunchpadTokenV2`. Its source is not in this repository:
it is [verified on the explorer](https://explorer.virbicoin.com/contract/0xE2008c44Bc077eFc1c6B5A3274ACC805c7F03b73).
`deployed.test.js` tests its deployed code.

vUSDT is a USDT-denominated token issued on VirBiCoin, not by Tether. It is in a liquidity
test period and is not fully backed: see §3.6 of the
[whitepaper](https://www.virbicoin.com/whitepaper).

## Build and test

```sh
npm ci
npm run build   # solc 0.8.30, EVM version constantinople
npm test
```

Node.js 22.12 or later is required (`.nvmrc`: 24).

The build targets `constantinople`, the EVM that VirBiCoin runs until block 6,300,000. A
contract compiled for `paris` deploys, but fails when a call reaches an opcode that VirBiCoin
does not have yet ([below](#selfbalance-before-miche)); one compiled for `shanghai` or later
does not deploy at all (`PUSH0`). The
[smart contract guide](https://www.virbicoin.com/docs/smart-contracts) explains the EVM rules.

Every test runs twice, on two simulated networks with chain ID 329
([`hardhat.config.ts`](hardhat.config.ts)):

- `constantinople`: VirBiCoin today.
- `istanbul`: VirBiCoin from block 6,300,000, the Miche fork, where the Petersburg and
  Istanbul rules activate.

One difference from the real chain: VirBiCoin has metered `SSTORE` with EIP-1283 since its
genesis block, while the simulated `constantinople` network meters it as Petersburg does. No
test here depends on the gas cost of a storage write.

| Test file | What it covers |
| --- | --- |
| [`wvbc.test.js`](test/wvbc.test.js) | Wrapping and unwrapping VBC, the ERC-20 functions |
| [`tokens.test.js`](test/tokens.test.js) | vUSDT and VBCG |
| [`dex.test.js`](test/dex.test.js) | Pairs, the factory and the router, with tokens and with VBC |
| [`masterchef.test.js`](test/masterchef.test.js) | Pools, reward shares, rate changes, a farm that runs short |
| [`launchpad.test.js`](test/launchpad.test.js) | Both token factories and their tokens, the VBCG fee |
| [`transfer-stipend.test.js`](test/transfer-stipend.test.js) | VBC paid with `transfer()` to a contract wallet |
| [`deployed.test.js`](test/deployed.test.js) | The runtime code deployed on VirBiCoin |

`deployed.test.js` runs the code read from the chain at block 3,490,822
([`test/fixtures/deployed-code.json`](test/fixtures/deployed-code.json)). To read it again:

```sh
npm run fetch-deployed-code                # from https://rpc.virbicoin.com
npm run fetch-deployed-code -- <rpc-url>   # from another VirBiCoin node
```

## Known behaviour of the deployed contracts

### SELFBALANCE before Miche

The deployed contracts were compiled for `paris`, where `address(this).balance` is the
`SELFBALANCE` opcode. VirBiCoin has it from block 6,300,000. Until then, these calls fail
with an invalid opcode:

- `WVBC.totalSupply()`. The VBC balance of the WVBC contract (`eth_getBalance`) is the same
  number.
- `getBalance()` and `withdrawFees()` of the token factories. The creation fees paid in VBC
  stay in the factories until block 6,300,000.

From that block the same calls work, without a new deployment. Everything else works under
both rule sets. `deployed.test.js` checks both cases on the deployed code.

### VBC paid with transfer()

These functions pay VBC with Solidity's `transfer()`, which gives the receiver 2,300 gas:

- `WVBC.withdraw()`
- `SimpleRouterV2`: `swapExactTokensForVBC()`, `removeLiquidityVBC()` and the refund of
  `addLiquidityVBC()`
- The token factories: the refund of a payment above the creation fee, and `withdrawFees()`

An account without code always receives the payment. A contract receives it only if its
`receive()` or `fallback()` function fits in 2,300 gas. One that only emits an event fits
under both rule sets. One that reads storage fits today, but not from block 6,300,000, where
EIP-1884 raises the cost of `SLOAD` from 200 to 800 gas. A contract wallet that unwraps WVBC,
or takes VBC from the router or a factory, should be checked before that block
(`transfer-stipend.test.js`). It can still move its WVBC to an account without code and
unwrap it there.

### Other things to know

- A pair takes a 0.3% fee on swaps, which stays in the pool for its liquidity providers.
  There is no protocol fee: the factory records its deployer as `owner`, and no function uses
  it.
- The pair's interface differs from Uniswap V2: `getReserves()` returns
  `(reserve0, reserve1)` without a timestamp, the event is `Sync(uint256,uint256)`, `swap()`
  takes no `data` argument (no flash swaps), and there is no `skim()` or `sync()`. The router
  names its functions for the coin `…VBC` instead of `…ETH`, returns the wrapped coin from
  `WVBC()`, and takes no deadline: a transaction can be mined later than it was sent, still
  within its minimum amounts.
- Pairs are meant for plain ERC-20 tokens. They have no reentrancy lock, and they expect a
  transfer to move exactly the amount sent (no fee-on-transfer or rebasing tokens).
- `MasterChefV2` pays rewards from the VBCG it holds, which its owner tops up. When it holds
  less than a harvest is due, it pays what it holds and the rest of that reward is lost: the
  staker's reward debt already counts it. The owner can also take VBCG out of it with
  `emergencyRewardWithdraw()`, up to what it holds.
- The creator of a `LaunchpadTokenV2` owns it, and can edit its metadata and pause all
  transfers until they unpause it. A paused token also stops moving in DEX pairs and farms.
  `LaunchpadToken` (V1) has no owner.
- VBCG has a fixed supply of 1,000,000, minted to its deployer. Its owner can airdrop from
  their own balance. The owner of vUSDT can mint it, and every holder can burn their own.

## Related

- [VBC Explorer](https://explorer.virbicoin.com) ([source](https://github.com/virbicoin/vbc-explorer)):
  its DEX, farm and launchpad pages use these contracts.
- [Smart contract guide](https://www.virbicoin.com/docs/smart-contracts): compiler settings
  and the EVM rules of VirBiCoin.
- [go-virbicoin](https://github.com/virbicoin/go-virbicoin) and
  [open-virbicoin](https://github.com/virbicoin/open-virbicoin): the two node clients.

## Security

Report vulnerabilities privately: see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)

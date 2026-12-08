# CLAUDE.md — vbc-defi

VirBiCoin（chain ID 329）に配備済みの DEX・ファーム・ローンチパッド・トークンのコントラクトのソースと、その試験。公開リポジトリ。

## 言語

表向きの文字列（README・SECURITY.md・コードのコメント・試験の名前・コミットメッセージ）はすべて英語。日本語はこのファイルだけ。

## コマンド

```bash
npm ci
npm run build                               # solc 0.8.30、evmVersion constantinople
npm test                                    # 全試験を constantinople と istanbul の両方で
npm run fetch-deployed-code [-- <rpc-url>]  # 配備済みのコードを読み直す（読むだけ）
```

## 守ること

- **`contracts/*.sol`（`contracts/test/` を除く）は、エクスプローラーで検証済みのソースとバイト単位で同じ。書き換えない。** 直すなら別の名前の新しいコントラクトとして、新しく配備するとき。`WVBC.sol` は CRLF で、末尾に改行がない（`.gitattributes` の `-text` で守っている）
- 試験はすべて `FORKS`（`test/helpers.js`）の 2 つのネットワークで流す。`constantinople` が今の VBC、`istanbul` が Miche（ブロック 6,300,000）からの VBC。ネットワークは `hardhat.config.ts` にだけ書く
- ビルドは `constantinople` のまま（Miche まで）。`paris` 以降でビルドすると、`address(this).balance` が SELFBALANCE になり、今の VBC では落ちる（配備済みの WVBC とファクトリーがそう）
- シミュレーターの `constantinople` は EIP-1283 を持たない（VBC は創世から EIP-1283）。SSTORE のガスに依存する試験を書かない
- 送り手の VBC の増減は `gained()`（`test/helpers.js`）で量る。pre-London のレシートには effectiveGasPrice がなく、`changeEtherBalance(s)` は送り手の手数料を戻さない（受け手だけなら使ってよい）
- `test/deployed.test.js` は `test/fixtures/deployed-code.json`（チェーンから読んだコード）で動く。アドレスを足すときは `scripts/fetch-deployed-code.js` の `DEPLOYED` と README の表を一緒に直す
- オンチェーンの操作（配備・owner の関数・手数料の引き出し）のスクリプトは置かない
- 公開リポジトリなので、private のリポジトリと運用の設定を書かない

## 配備済みのコントラクトの既知の動き

README の「Known behaviour of the deployed contracts」に書いた: SELFBALANCE（Miche まで `WVBC.totalSupply()` と 3 つのファクトリーの `getBalance()` / `withdrawFees()` が落ちる。ローンチパッドの前のファクトリー `0xE200…` はソースを置かず、配備済みのコードだけで試す）、`transfer()` の 2,300 ガス（storage を読む `receive()` のコントラクトは Miche から受け取れない）、ペアの作り（手数料 0.3%、ロック・skim / sync・deadline なし）、ファームの資金切れ、ローンチパッドのトークンの停止。

## コミット署名（GPG）

このリポジトリのコミットは GPG 署名する。AI エージェントはパスフレーズや PIN を代理入力できないので、署名が要るときはユーザーに頼む。パスフレーズと PIN は秘密情報で、AI エージェントへ渡したりディスクへ保存したりしない。

## 関連リポジトリ

| リポジトリ | 役割 |
|---|---|
| [vbc-explorer](https://github.com/virbicoin/vbc-explorer) | エクスプローラー。DEX・ファーム・ローンチパッドの画面がこれらのコントラクトを使う |
| [go-virbicoin](https://github.com/virbicoin/go-virbicoin) / [open-virbicoin](https://github.com/virbicoin/open-virbicoin) | ノードのクライアント（Gvbc / Ovbc）。Miche（6,300,000）で Petersburg と Istanbul が有効になる |
| [virbicoin.com](https://www.virbicoin.com) | 公式サイト。`/docs/smart-contracts` に EVM の決まり |
